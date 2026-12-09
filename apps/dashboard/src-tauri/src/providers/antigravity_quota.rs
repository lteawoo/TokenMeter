use std::{
    env, fs,
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, Runtime};

use super::{ProviderId, RateLimitGroup, RateLimitSnapshot};

const QUOTA_CACHE_FILE_NAME: &str = "antigravity-quota-cache.json";
const QUOTA_CACHE_VERSION: u32 = 1;
const QUOTA_REFRESH_COOLDOWN_MS: i64 = 180_000;
const AGY_USAGE_TIMEOUT: Duration = Duration::from_secs(15);
const AGY_POLL_INTERVAL: Duration = Duration::from_millis(50);
const FIVE_HOUR_WINDOW_MINUTES: u64 = 300;
const WEEKLY_WINDOW_MINUTES: u64 = 10_080;
pub(crate) const ANTIGRAVITY_QUOTA_UPDATED_EVENT: &str = "antigravity-quota-updated";

#[derive(Default)]
struct QuotaRuntimeState {
    hydrated_from_disk: bool,
    groups: Vec<RateLimitGroup>,
    fetched_at_ms: Option<i64>,
    last_attempt_ms: Option<i64>,
    refreshing: bool,
}

static QUOTA_STATE: Mutex<QuotaRuntimeState> = Mutex::new(QuotaRuntimeState {
    hydrated_from_disk: false,
    groups: Vec::new(),
    fetched_at_ms: None,
    last_attempt_ms: None,
    refreshing: false,
});

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersistedQuotaCache {
    version: u32,
    fetched_at_ms: i64,
    groups: Vec<RateLimitGroup>,
}

#[derive(Deserialize)]
struct AgyUsageEnvelope {
    status: Option<String>,
    command: Option<AgyUsageCommand>,
}

#[derive(Deserialize)]
struct AgyUsageCommand {
    data: Option<AgyUsageData>,
}

#[derive(Deserialize)]
struct AgyUsageData {
    #[serde(default)]
    groups: Vec<AgyQuotaGroup>,
}

#[derive(Deserialize)]
struct AgyQuotaGroup {
    name: String,
    #[serde(default)]
    buckets: Vec<AgyQuotaBucket>,
}

#[derive(Deserialize)]
struct AgyQuotaBucket {
    id: Option<String>,
    window: Option<String>,
    remaining_fraction: Option<f64>,
    reset_time: Option<String>,
    disabled: Option<bool>,
}

fn infer_group_id(name: &str, buckets: &[AgyQuotaBucket]) -> String {
    for bucket in buckets {
        if let Some(id) = bucket.id.as_deref() {
            if id.starts_with("gemini") {
                return "gemini".to_string();
            }
            if id.starts_with("3p") {
                return "3p".to_string();
            }
        }
    }

    let lower = name.to_ascii_lowercase();
    if lower.contains("gemini") {
        "gemini".to_string()
    } else if lower.contains("claude") || lower.contains("gpt") {
        "3p".to_string()
    } else {
        lower
            .chars()
            .map(|ch| if ch.is_ascii_alphanumeric() { ch } else { '-' })
            .collect()
    }
}

pub(crate) fn parse_agy_usage_json(raw: &str) -> Result<Vec<RateLimitGroup>, String> {
    let envelope: AgyUsageEnvelope =
        serde_json::from_str(raw).map_err(|error| format!("invalid agy usage JSON: {error}"))?;
    if envelope.status.as_deref() != Some("SUCCESS") {
        return Err(format!(
            "agy usage returned non-success status: {:?}",
            envelope.status
        ));
    }

    let groups = envelope
        .command
        .and_then(|command| command.data)
        .map(|data| data.groups)
        .unwrap_or_default();

    let mut parsed = Vec::new();
    for group in groups {
        let mut five_hour = None;
        let mut weekly = None;

        for bucket in &group.buckets {
            let disabled = bucket.disabled.unwrap_or(false);
            let remaining = bucket.remaining_fraction.unwrap_or(0.0).clamp(0.0, 1.0);
            let used_percent = ((1.0 - remaining) * 100.0).clamp(0.0, 100.0);

            match bucket.window.as_deref() {
                Some("5h") => {
                    five_hour = Some(RateLimitSnapshot {
                        used_percent,
                        window_minutes: Some(FIVE_HOUR_WINDOW_MINUTES),
                        resets_at: bucket.reset_time.clone(),
                        disabled,
                    });
                }
                Some("weekly") => {
                    weekly = Some(RateLimitSnapshot {
                        used_percent,
                        window_minutes: Some(WEEKLY_WINDOW_MINUTES),
                        resets_at: bucket.reset_time.clone(),
                        disabled,
                    });
                }
                _ => {}
            }
        }

        if five_hour.is_some() || weekly.is_some() {
            parsed.push(RateLimitGroup {
                provider: ProviderId::Antigravity,
                id: infer_group_id(&group.name, &group.buckets),
                label: group.name,
                five_hour,
                weekly,
            });
        }
    }

    Ok(parsed)
}

fn is_executable_file(path: &Path) -> bool {
    let Ok(metadata) = fs::metadata(path) else {
        return false;
    };
    if !metadata.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        metadata.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

pub(crate) fn resolve_agy_binary() -> Option<PathBuf> {
    if let Some(override_bin) = env::var_os("TOKENMETER_AGY_BIN") {
        let path = PathBuf::from(override_bin);
        if !path.as_os_str().is_empty() {
            return is_executable_file(&path).then_some(path);
        }
    }

    if let Some(path_var) = env::var_os("PATH") {
        for dir in env::split_paths(&path_var) {
            let candidate = dir.join("agy");
            if is_executable_file(&candidate) {
                return Some(candidate);
            }
        }
    }

    // macOS GUI apps do not inherit shell PATH entries such as ~/.local/bin.
    let mut fallbacks = Vec::new();
    if let Some(home) = env::var_os("HOME") {
        let home = PathBuf::from(home);
        fallbacks.push(home.join(".local/bin/agy"));
        fallbacks.push(home.join(".gemini/antigravity-cli/bin/agy"));
    }
    fallbacks.push(PathBuf::from("/opt/homebrew/bin/agy"));
    fallbacks.push(PathBuf::from("/usr/local/bin/agy"));

    fallbacks.into_iter().find(|path| is_executable_file(path))
}

fn fetch_agy_quota_with_binary(bin: &Path, timeout: Duration) -> Result<Vec<RateLimitGroup>, String> {
    let mut child = Command::new(bin)
        .args(["usage", "--json"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| format!("failed to launch agy: {error}"))?;

    let mut stdout = child
        .stdout
        .take()
        .ok_or_else(|| "failed to capture agy stdout".to_string())?;
    let reader = thread::spawn(move || {
        let mut buffer = String::new();
        let _ = stdout.read_to_string(&mut buffer);
        buffer
    });

    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() >= timeout => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = reader.join();
                return Err("agy usage timed out".to_string());
            }
            Ok(None) => thread::sleep(AGY_POLL_INTERVAL),
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = reader.join();
                return Err(format!("failed waiting for agy: {error}"));
            }
        }
    };

    let output = reader.join().unwrap_or_default();
    if !status.success() {
        return Err(format!("agy usage exited with status {status}"));
    }

    parse_agy_usage_json(&output)
}

fn load_disk_cache(path: &Path) -> Option<PersistedQuotaCache> {
    let bytes = fs::read(path).ok()?;
    let cache: PersistedQuotaCache = serde_json::from_slice(&bytes).ok()?;
    (cache.version == QUOTA_CACHE_VERSION).then_some(cache)
}

fn save_disk_cache(path: &Path, fetched_at_ms: i64, groups: &[RateLimitGroup]) {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let payload = PersistedQuotaCache {
        version: QUOTA_CACHE_VERSION,
        fetched_at_ms,
        groups: groups.to_vec(),
    };
    if let Ok(bytes) = serde_json::to_vec(&payload) {
        let _ = fs::write(path, bytes);
    }
}

fn quota_cache_path<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    app.path()
        .app_data_dir()
        .or_else(|_| app.path().app_config_dir())
        .ok()
        .map(|dir| dir.join(QUOTA_CACHE_FILE_NAME))
}

pub(crate) fn get_cached_groups_and_maybe_refresh<R: Runtime>(
    app: &AppHandle<R>,
    force: bool,
) -> Vec<RateLimitGroup> {
    let cache_path = quota_cache_path(app);
    let now_ms = Utc::now().timestamp_millis();

    let (groups, should_spawn) = {
        let mut state = QUOTA_STATE
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if !state.hydrated_from_disk {
            state.hydrated_from_disk = true;
            if let Some(disk_cache) = cache_path.as_deref().and_then(load_disk_cache) {
                state.groups = disk_cache.groups;
                state.fetched_at_ms = Some(disk_cache.fetched_at_ms);
            }
        }

        let cooldown_elapsed = state
            .last_attempt_ms
            .is_none_or(|last| now_ms - last >= QUOTA_REFRESH_COOLDOWN_MS);
        let stale_cache = state
            .fetched_at_ms
            .is_none_or(|fetched| now_ms - fetched >= QUOTA_REFRESH_COOLDOWN_MS);
        let should_spawn = !state.refreshing && (force || (cooldown_elapsed && stale_cache));
        if should_spawn {
            state.refreshing = true;
            state.last_attempt_ms = Some(now_ms);
        }

        (state.groups.clone(), should_spawn)
    };

    if should_spawn {
        let app_handle = app.clone();
        thread::spawn(move || {
            let result = resolve_agy_binary()
                .ok_or_else(|| "agy binary not found".to_string())
                .and_then(|bin| fetch_agy_quota_with_binary(&bin, AGY_USAGE_TIMEOUT));

            let changed = {
                let mut state = QUOTA_STATE
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                state.refreshing = false;
                match result {
                    Ok(next_groups) => {
                        let fetched_at_ms = Utc::now().timestamp_millis();
                        let changed = state.groups != next_groups;
                        state.groups = next_groups.clone();
                        state.fetched_at_ms = Some(fetched_at_ms);
                        if let Some(path) = cache_path.as_deref() {
                            save_disk_cache(path, fetched_at_ms, &next_groups);
                        }
                        changed || force
                    }
                    Err(error) => {
                        log::debug!("Antigravity quota refresh skipped or failed: {error}");
                        false
                    }
                }
            };

            if changed {
                let _ = crate::refresh_tray_from_source(&app_handle);
                let _ = app_handle.emit(ANTIGRAVITY_QUOTA_UPDATED_EVENT, ());
            }
        });
    }

    groups
}

pub(crate) fn select_tray_group<'a>(
    groups: &'a [RateLimitGroup],
    latest_model: Option<&str>,
) -> Option<&'a RateLimitGroup> {
    let ag_groups: Vec<&RateLimitGroup> = groups
        .iter()
        .filter(|group| group.provider == ProviderId::Antigravity)
        .collect();
    if ag_groups.is_empty() {
        return None;
    }

    let prefer_third_party = latest_model.is_some_and(|model| {
        let lower = model.to_ascii_lowercase();
        lower.contains("claude") || lower.contains("gpt") || lower.starts_with("o1") || lower.starts_with("o3") || lower.starts_with("o4")
    });

    if prefer_third_party {
        if let Some(group) = ag_groups
            .iter()
            .copied()
            .find(|group| group.id == "3p" || group.label.to_ascii_lowercase().contains("claude"))
        {
            return Some(group);
        }
    }

    ag_groups
        .iter()
        .copied()
        .find(|group| group.id == "gemini" || group.label.to_ascii_lowercase().contains("gemini"))
        .or_else(|| ag_groups.first().copied())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    const SAMPLE_AGY_JSON: &str = r#"{
        "status": "SUCCESS",
        "command": {
            "name": "usage",
            "data": {
                "groups": [
                    {
                        "name": "Gemini Models",
                        "buckets": [
                            {
                                "id": "gemini-weekly",
                                "window": "weekly",
                                "remaining_fraction": 0.934,
                                "reset_time": "2026-12-16T16:21:20Z"
                            },
                            {
                                "id": "gemini-5h",
                                "window": "5h",
                                "remaining_fraction": 0.742,
                                "reset_time": "2026-12-09T21:21:20Z"
                            }
                        ]
                    },
                    {
                        "name": "Claude and GPT models",
                        "buckets": [
                            {
                                "id": "3p-weekly",
                                "window": "weekly",
                                "remaining_fraction": 0,
                                "reset_time": "2026-12-11T17:50:41Z"
                            },
                            {
                                "id": "3p-5h",
                                "window": "5h",
                                "disabled": true,
                                "remaining_fraction": 1
                            }
                        ]
                    }
                ]
            }
        }
    }"#;

    fn unique_temp_dir(label: &str) -> PathBuf {
        static COUNTER: AtomicUsize = AtomicUsize::new(0);
        let id = COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = env::temp_dir().join(format!("tokenmeter-ag-quota-{label}-{}-{id}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn parses_agy_usage_json_groups_and_disabled_buckets() {
        let groups = parse_agy_usage_json(SAMPLE_AGY_JSON).unwrap();
        assert_eq!(groups.len(), 2);

        let gemini = &groups[0];
        assert_eq!(gemini.id, "gemini");
        assert_eq!(gemini.label, "Gemini Models");
        let g5h = gemini.five_hour.as_ref().unwrap();
        assert!((g5h.used_percent - 25.8).abs() < 0.01);
        assert_eq!(g5h.window_minutes, Some(300));
        assert_eq!(g5h.resets_at.as_deref(), Some("2026-12-09T21:21:20Z"));
        assert!(!g5h.disabled);

        let gw = gemini.weekly.as_ref().unwrap();
        assert!((gw.used_percent - 6.6).abs() < 0.01);
        assert_eq!(gw.window_minutes, Some(10_080));

        let third_party = &groups[1];
        assert_eq!(third_party.id, "3p");
        assert_eq!(third_party.weekly.as_ref().unwrap().used_percent, 100.0);
        let tp5h = third_party.five_hour.as_ref().unwrap();
        assert!(tp5h.disabled);
    }

    #[test]
    fn rejects_non_success_or_invalid_json() {
        assert!(parse_agy_usage_json("{not json").is_err());
        assert!(parse_agy_usage_json(r#"{"status":"ERROR"}"#).is_err());
    }

    #[test]
    fn selects_tray_group_from_latest_model_and_falls_back_to_gemini() {
        let groups = parse_agy_usage_json(SAMPLE_AGY_JSON).unwrap();
        assert_eq!(select_tray_group(&groups, Some("Gemini 4 Neon")).unwrap().id, "gemini");
        assert_eq!(select_tray_group(&groups, Some("Claude Opus 5.5")).unwrap().id, "3p");
        assert_eq!(select_tray_group(&groups, Some("gpt-5.4")).unwrap().id, "3p");
        assert_eq!(select_tray_group(&groups, None).unwrap().id, "gemini");
    }

    #[test]
    fn disk_cache_round_trips_and_ignores_corrupt_files() {
        let dir = unique_temp_dir("cache");
        let path = dir.join(QUOTA_CACHE_FILE_NAME);
        let groups = parse_agy_usage_json(SAMPLE_AGY_JSON).unwrap();

        save_disk_cache(&path, 1_700_000_000_000, &groups);
        let loaded = load_disk_cache(&path).unwrap();
        assert_eq!(loaded.fetched_at_ms, 1_700_000_000_000);
        assert_eq!(loaded.groups, groups);

        fs::write(&path, "corrupted").unwrap();
        assert!(load_disk_cache(&path).is_none());
        let _ = fs::remove_dir_all(dir);
    }

    #[cfg(unix)]
    #[test]
    fn subprocess_fetch_handles_success_failure_and_timeout() {
        use std::os::unix::fs::PermissionsExt;

        let dir = unique_temp_dir("subproc");
        let ok_script = dir.join("agy-ok");
        fs::write(
            &ok_script,
            format!("#!/bin/sh\ncat <<'EOF'\n{SAMPLE_AGY_JSON}\nEOF\n"),
        )
        .unwrap();
        fs::set_permissions(&ok_script, fs::Permissions::from_mode(0o755)).unwrap();

        let groups = fetch_agy_quota_with_binary(&ok_script, Duration::from_secs(5)).unwrap();
        assert_eq!(groups.len(), 2);

        let fail_script = dir.join("agy-fail");
        fs::write(&fail_script, "#!/bin/sh\nexit 1\n").unwrap();
        fs::set_permissions(&fail_script, fs::Permissions::from_mode(0o755)).unwrap();
        assert!(fetch_agy_quota_with_binary(&fail_script, Duration::from_secs(5)).is_err());

        let slow_script = dir.join("agy-slow");
        fs::write(&slow_script, "#!/bin/sh\nexec sleep 5\n").unwrap();
        fs::set_permissions(&slow_script, fs::Permissions::from_mode(0o755)).unwrap();
        let timeout_err =
            fetch_agy_quota_with_binary(&slow_script, Duration::from_millis(150)).unwrap_err();
        assert!(timeout_err.contains("timed out"));

        let _ = fs::remove_dir_all(dir);
    }
}
