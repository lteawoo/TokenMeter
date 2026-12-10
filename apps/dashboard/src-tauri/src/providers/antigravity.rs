use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs::{self, File},
    io::{self, BufRead, BufReader},
    path::{Path, PathBuf},
    sync::Mutex,
};

use chrono::{DateTime, Duration, Local, SecondsFormat, Utc};
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime, Url};

use super::{
    add_daily_usage_record, add_usage, add_usage_value, antigravity_quota, modified_unix_ms,
    DailyUsageSummary, ProviderCapabilities, ProviderId, ProviderScope, RateLimitGroup,
    SessionSummary, UsageOverview, UsageTotals,
};

const TRANSCRIPT_NAME: &str = "transcript.jsonl";
const CACHE_FILE_NAME: &str = "antigravity-session-summary-cache.json";
const SESSION_SUMMARY_CACHE_VERSION: u32 = 3;
static CACHE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Default)]
struct ConversationMetadata {
    cwd: Option<String>,
    parent_id: Option<String>,
    running: bool,
}

#[derive(Deserialize)]
struct TranscriptEvent {
    #[serde(rename = "type")]
    kind: String,
    created_at: Option<String>,
    input_tokens: Option<u64>,
    cache_read_tokens: Option<u64>,
    output_tokens: Option<u64>,
    model: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct TranscriptSummary {
    model: Option<String>,
    updated_at_ms: i64,
    total_usage: Option<UsageTotals>,
    last_usage: Option<UsageTotals>,
    daily_usage: BTreeMap<String, UsageTotals>,
    model_tokens_by_date: BTreeMap<String, BTreeMap<String, u64>>,
}

#[derive(Serialize, Deserialize)]
struct CachedTranscript {
    modified_unix_ms: u64,
    size_bytes: u64,
    summary: TranscriptSummary,
}

#[derive(Serialize, Deserialize)]
struct TranscriptCache {
    version: u32,
    entries: BTreeMap<PathBuf, CachedTranscript>,
}

pub(crate) fn resolve_antigravity_brain_dir(root: &Path) -> PathBuf {
    if root.file_name().is_some_and(|name| name == "brain") {
        root.to_path_buf()
    } else {
        root.join("brain")
    }
}

fn workspace_path(workspace_uris: &str) -> Option<String> {
    let uris = serde_json::from_str::<Vec<serde_json::Value>>(workspace_uris).ok()?;
    let uri = uris
        .iter()
        .filter_map(|value| value.as_str())
        .find(|uri| uri.starts_with("file://"))?;
    let path = Url::parse(uri).ok()?.to_file_path().ok()?;
    path.into_os_string().into_string().ok()
}

fn read_conversation_metadata(
    root: &Path,
) -> rusqlite::Result<HashMap<String, ConversationMetadata>> {
    let db = Connection::open_with_flags(
        root.join("conversation_summaries.db"),
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    let mut statement = db.prepare(
        "SELECT conversation_id, workspace_uris, parent_conversation_id, status FROM conversation_summaries",
    )?;
    let rows = statement.query_map([], |row| {
        let workspace_uris: Option<String> = row.get(1)?;
        let parent_id: Option<String> = row.get(2)?;
        let status: Option<String> = row.get(3)?;
        Ok((
            row.get(0)?,
            ConversationMetadata {
                cwd: workspace_uris.as_deref().and_then(workspace_path),
                parent_id: parent_id.filter(|id| !id.is_empty()),
                running: status.as_deref() == Some("CASCADE_RUN_STATUS_RUNNING"),
            },
        ))
    })?;

    rows.collect()
}

fn parse_transcript(path: &Path, fallback: DateTime<Utc>) -> io::Result<TranscriptSummary> {
    let mut summary = TranscriptSummary {
        model: None,
        updated_at_ms: fallback.timestamp_millis(),
        total_usage: None,
        last_usage: None,
        daily_usage: BTreeMap::new(),
        model_tokens_by_date: BTreeMap::new(),
    };
    let mut updated_at = None;
    let mut last_usage_at = None;

    for line in BufReader::new(File::open(path)?).lines() {
        let line = line?;
        let Ok(event) = serde_json::from_str::<TranscriptEvent>(&line) else {
            continue;
        };
        let timestamp = event
            .created_at
            .as_deref()
            .and_then(|value| DateTime::parse_from_rfc3339(value).ok())
            .map(|value| value.with_timezone(&Utc));
        updated_at = updated_at.max(timestamp);
        if event.kind != "PLANNER_RESPONSE" {
            continue;
        }

        let step_time = timestamp.unwrap_or(fallback);
        updated_at = updated_at.max(Some(step_time));
        let input_tokens = event.input_tokens.unwrap_or_default();
        let cached_input_tokens = event.cache_read_tokens.unwrap_or_default();
        let output_tokens = event.output_tokens.unwrap_or_default();
        let usage = UsageTotals {
            input_tokens,
            cached_input_tokens,
            output_tokens,
            reasoning_output_tokens: 0,
            total_tokens: input_tokens + cached_input_tokens + output_tokens,
        };

        add_usage_value(
            summary.total_usage.get_or_insert_with(UsageTotals::default),
            &usage,
        );
        let date = step_time
            .with_timezone(&Local)
            .format("%Y-%m-%d")
            .to_string();
        let model = event
            .model
            .as_deref()
            .filter(|value| !value.is_empty())
            .unwrap_or("Unknown");
        *summary
            .model_tokens_by_date
            .entry(date.clone())
            .or_default()
            .entry(model.to_owned())
            .or_default() += usage.total_tokens;
        add_usage_value(summary.daily_usage.entry(date).or_default(), &usage);
        if Some(step_time) >= last_usage_at {
            last_usage_at = Some(step_time);
            summary.last_usage = Some(usage);
            summary.model = event.model.or(summary.model);
        }
    }

    summary.updated_at_ms = updated_at.unwrap_or(fallback).timestamp_millis();
    Ok(summary)
}

fn load_cache(path: Option<&Path>) -> BTreeMap<PathBuf, CachedTranscript> {
    path.and_then(|path| fs::read(path).ok())
        .and_then(|bytes| serde_json::from_slice::<TranscriptCache>(&bytes).ok())
        .filter(|cache| cache.version == SESSION_SUMMARY_CACHE_VERSION)
        .map(|cache| cache.entries)
        .unwrap_or_default()
}

fn save_cache(path: &Path, cache: TranscriptCache) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, serde_json::to_vec(&cache)?)
}

fn root_conversation_id<'a>(
    id: &'a str,
    metadata: &'a HashMap<String, ConversationMetadata>,
    sessions: &HashMap<String, SessionSummary>,
) -> &'a str {
    let mut visited = HashSet::from([id]);
    let mut root = id;
    let mut current = id;
    while let Some(parent) = metadata
        .get(current)
        .and_then(|entry| entry.parent_id.as_deref())
    {
        if !visited.insert(parent) {
            return id;
        }
        if sessions.contains_key(parent) {
            root = parent;
        }
        current = parent;
    }
    root
}

fn roll_up_sessions(
    sessions: HashMap<String, SessionSummary>,
    metadata: &HashMap<String, ConversationMetadata>,
    limit: usize,
) -> Vec<SessionSummary> {
    let mut roots = HashMap::new();
    for (id, session) in &sessions {
        let root_id = root_conversation_id(id, metadata, &sessions);
        let root = roots
            .entry(root_id)
            .or_insert_with(|| sessions[root_id].clone());
        if root_id == id {
            continue;
        }

        if let Some(usage) = &session.total_usage {
            add_usage_value(
                root.total_usage.get_or_insert_with(UsageTotals::default),
                usage,
            );
        }
        if session.updated_at > root.updated_at {
            root.updated_at.clone_from(&session.updated_at);
        }
        if session.status == "active" {
            root.status.clone_from(&session.status);
        }
    }

    let mut roots: Vec<_> = roots.into_values().collect();
    roots.sort_by(|left, right| {
        right
            .updated_at
            .cmp(&left.updated_at)
            .then_with(|| left.id.cmp(&right.id))
    });
    roots.truncate(limit);
    roots
}

fn overview_from_root(
    root: &Path,
    cache_path: Option<&Path>,
    limit: usize,
    now: DateTime<Utc>,
    rate_limit_groups: Vec<RateLimitGroup>,
) -> UsageOverview {
    let brain_dir = resolve_antigravity_brain_dir(root);
    let data_dir = if brain_dir == root {
        root.parent().unwrap_or(root)
    } else {
        root
    };
    let metadata = read_conversation_metadata(data_dir).unwrap_or_default();
    let mut sessions = HashMap::new();
    let mut daily_usage = BTreeMap::new();
    let _cache_guard = CACHE_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut previous_cache = load_cache(cache_path);
    let mut next_cache = BTreeMap::new();
    let mut cache_changed = false;

    for dir in fs::read_dir(&brain_dir).into_iter().flatten().flatten() {
        if !dir.file_type().is_ok_and(|kind| kind.is_dir()) {
            continue;
        }
        let Some(id) = dir.file_name().into_string().ok() else {
            continue;
        };
        let path = dir
            .path()
            .join(".system_generated/logs")
            .join(TRANSCRIPT_NAME);
        let Ok(stat) = fs::metadata(&path) else {
            continue;
        };
        if !stat.is_file() {
            continue;
        }

        let modified = stat.modified().map(DateTime::<Utc>::from).unwrap_or(now);
        let modified_unix_ms = modified_unix_ms(&stat).unwrap_or_default();
        let size_bytes = stat.len();
        let entry = match previous_cache.remove(&path) {
            Some(entry)
                if entry.modified_unix_ms == modified_unix_ms && entry.size_bytes == size_bytes =>
            {
                entry
            }
            _ => {
                let Ok(summary) = parse_transcript(&path, modified) else {
                    cache_changed = true;
                    continue;
                };
                cache_changed = true;
                CachedTranscript {
                    modified_unix_ms,
                    size_bytes,
                    summary,
                }
            }
        };
        let summary = &entry.summary;
        let cwd = metadata.get(&id).and_then(|entry| entry.cwd.clone());
        let file_path = path.display().to_string();

        for (date, usage) in &summary.daily_usage {
            add_daily_usage_record(
                &mut daily_usage,
                &DailyUsageSummary {
                    provider: ProviderId::Antigravity,
                    date: date.clone(),
                    cwd: cwd.clone(),
                    file_path: cwd.is_none().then(|| file_path.clone()),
                    session_count: 1,
                    model_tokens: summary
                        .model_tokens_by_date
                        .get(date)
                        .cloned()
                        .unwrap_or_default(),
                    usage: usage.clone(),
                },
            );
        }

        let updated_at = DateTime::from_timestamp_millis(summary.updated_at_ms).unwrap_or(modified);
        let running = metadata.get(&id).is_some_and(|entry| entry.running);
        let active = running || now.signed_duration_since(updated_at) < Duration::minutes(15);
        sessions.insert(
            id.clone(),
            SessionSummary {
                provider: ProviderId::Antigravity,
                id,
                file_path,
                file_name: TRANSCRIPT_NAME.into(),
                model: summary.model.clone(),
                effort: None,
                cwd,
                updated_at: updated_at.to_rfc3339_opts(SecondsFormat::Millis, true),
                total_usage: summary.total_usage.clone(),
                last_usage: summary.last_usage.clone(),
                primary_rate_limit: None,
                secondary_rate_limit: None,
                status: if active { "active" } else { "idle" }.into(),
            },
        );
        next_cache.insert(path, entry);
    }

    if let Some(path) = cache_path {
        if cache_changed || !previous_cache.is_empty() {
            let cache = TranscriptCache {
                version: SESSION_SUMMARY_CACHE_VERSION,
                entries: next_cache,
            };
            if let Err(error) = save_cache(path, cache) {
                log::warn!("failed to persist Antigravity session summary cache: {error}");
            }
        }
    }
    drop(_cache_guard);

    let sessions = roll_up_sessions(sessions, &metadata, limit);
    let mut totals = UsageTotals::default();
    let mut last_turn_totals = UsageTotals::default();
    for session in &sessions {
        add_usage(&mut totals, &session.total_usage);
        add_usage(&mut last_turn_totals, &session.last_usage);
    }

    UsageOverview {
        provider: ProviderScope::Antigravity,
        capabilities: ProviderCapabilities {
            rate_limits: !rate_limit_groups.is_empty(),
            reasoning_tokens: false,
        },
        generated_at: now.to_rfc3339_opts(SecondsFormat::Secs, true),
        sessions_dir: brain_dir.display().to_string(),
        rate_limit_groups,
        latest_rate_limit_session: None,
        latest_session: sessions.first().cloned(),
        sessions,
        daily_usage: daily_usage.into_values().collect(),
        totals,
        last_turn_totals,
    }
}

pub(super) fn get_overview<R: Runtime>(
    app: &AppHandle<R>,
    root: &Path,
    limit: usize,
    force_quota_refresh: bool,
) -> UsageOverview {
    let cache_path = app
        .path()
        .app_data_dir()
        .or_else(|_| app.path().app_config_dir())
        .ok()
        .map(|dir| dir.join(CACHE_FILE_NAME));
    let rate_limit_groups =
        antigravity_quota::get_cached_groups_and_maybe_refresh(app, force_quota_refresh);
    overview_from_root(root, cache_path.as_deref(), limit, Utc::now(), rate_limit_groups)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{providers::format_tray_status, settings::{TrayMetricMode, TrayPresentationMode}};
    use chrono::TimeZone;
    use rusqlite::params;
    use serde_json::json;
    use std::{
        env,
        sync::atomic::{AtomicUsize, Ordering},
    };

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> Self {
            static NEXT_ID: AtomicUsize = AtomicUsize::new(0);
            let unique = NEXT_ID.fetch_add(1, Ordering::Relaxed);
            let root = env::temp_dir().join(format!(
                "tokenmeter-antigravity-{}-{unique}",
                std::process::id()
            ));
            fs::create_dir(&root).unwrap();
            fs::create_dir(root.join("brain")).unwrap();
            Self(root)
        }

        fn write_transcript(&self, id: &str, lines: &[serde_json::Value]) -> PathBuf {
            let path = self
                .0
                .join("brain")
                .join(id)
                .join(".system_generated/logs")
                .join(TRANSCRIPT_NAME);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            let contents = lines
                .iter()
                .map(ToString::to_string)
                .collect::<Vec<_>>()
                .join("\n");
            fs::write(&path, contents).unwrap();
            path
        }

        fn database(&self) -> Connection {
            let db = Connection::open(self.0.join("conversation_summaries.db")).unwrap();
            db.execute_batch(
                "CREATE TABLE conversation_summaries (
                    conversation_id TEXT PRIMARY KEY,
                    workspace_uris TEXT,
                    parent_conversation_id TEXT,
                    status TEXT
                );",
            )
            .unwrap();
            db
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn step(timestamp: &str, input: u64, cached: u64, output: u64) -> serde_json::Value {
        json!({
            "type": "PLANNER_RESPONSE",
            "created_at": timestamp,
            "input_tokens": input,
            "cache_read_tokens": cached,
            "output_tokens": output,
            "model": "gemini",
        })
    }

    fn local_timestamp(day: u32, hour: u32) -> String {
        Local
            .with_ymd_and_hms(2025, 8, day, hour, 0, 0)
            .single()
            .unwrap()
            .to_rfc3339()
    }

    #[test]
    fn sums_step_deltas_by_local_day_and_decodes_workspace_uri() {
        let fixture = Fixture::new();
        fixture.write_transcript(
            "root",
            &[
                step(&local_timestamp(10, 23), 10, 20, 3),
                step(&local_timestamp(11, 1), 4, 5, 6),
                step(&local_timestamp(11, 2), 1, 2, 3),
                json!({ "type": "USER_INPUT", "input_tokens": 999 }),
            ],
        );
        let db = fixture.database();
        db.execute(
            "INSERT INTO conversation_summaries VALUES (?1, ?2, '', '')",
            params![
                "root",
                r#"["ssh://example/work", "file:///tmp/My%20workspace%20%EC%9E%91%EC%97%85"]"#
            ],
        )
        .unwrap();

        let overview = overview_from_root(&fixture.0.join("brain"), None, 12, Utc::now(), Vec::new());
        let session = &overview.sessions[0];
        assert_eq!(session.cwd.as_deref(), Some("/tmp/My workspace 작업"));
        assert_eq!(session.model.as_deref(), Some("gemini"));
        assert_eq!(session.last_usage.as_ref().unwrap().total_tokens, 6);
        assert!(session.primary_rate_limit.is_none());
        assert!(session.secondary_rate_limit.is_none());
        assert!(!overview.capabilities.rate_limits);
        assert!(!overview.capabilities.reasoning_tokens);
        assert_eq!(overview.totals.input_tokens, 15);
        assert_eq!(overview.totals.cached_input_tokens, 27);
        assert_eq!(overview.totals.output_tokens, 12);
        assert_eq!(overview.totals.reasoning_output_tokens, 0);
        assert_eq!(overview.totals.total_tokens, 54);
        assert_eq!(overview.daily_usage.len(), 2);
        assert_eq!(overview.daily_usage[0].date, "2025-08-10");
        assert_eq!(overview.daily_usage[0].usage.total_tokens, 33);
        assert_eq!(overview.daily_usage[1].date, "2025-08-11");
        assert_eq!(overview.daily_usage[1].usage.total_tokens, 21);
        assert_eq!(overview.daily_usage[1].session_count, 1);
    }

    #[test]
    fn rolls_up_all_descendants_and_includes_every_conversation_in_daily_usage() {
        let fixture = Fixture::new();
        fixture.write_transcript("root", &[step(&local_timestamp(10, 1), 1, 0, 0)]);
        fixture.write_transcript("child", &[step(&local_timestamp(10, 2), 2, 0, 0)]);
        fixture.write_transcript("grandchild", &[step(&local_timestamp(10, 3), 3, 0, 0)]);
        fixture.write_transcript("other", &[step(&local_timestamp(10, 2), 9, 0, 0)]);
        let db = fixture.database();
        for (id, parent, status) in [
            ("root", "", ""),
            ("child", "root", ""),
            ("grandchild", "child", "CASCADE_RUN_STATUS_RUNNING"),
            ("other", "", ""),
        ] {
            db.execute(
                "INSERT INTO conversation_summaries VALUES (?1, '[\"file:///tmp/work\"]', ?2, ?3)",
                params![id, parent, status],
            )
            .unwrap();
        }
        let overview = overview_from_root(&fixture.0, None, 1, Utc::now(), Vec::new());
        assert_eq!(overview.sessions.len(), 1);
        let root = &overview.sessions[0];
        assert_eq!(root.id, "root");
        let newest = DateTime::parse_from_rfc3339(&local_timestamp(10, 3))
            .unwrap()
            .with_timezone(&Utc)
            .to_rfc3339_opts(SecondsFormat::Millis, true);
        assert_eq!(root.updated_at, newest);
        assert_eq!(root.status, "active");
        assert_eq!(overview.totals.total_tokens, 6);
        assert_eq!(overview.daily_usage[0].usage.total_tokens, 15);
        assert_eq!(overview.daily_usage[0].session_count, 4);
    }

    #[test]
    fn preserves_usage_when_parent_metadata_contains_a_cycle() {
        let fixture = Fixture::new();
        fixture.write_transcript("a", &[step(&local_timestamp(10, 1), 1, 0, 0)]);
        fixture.write_transcript("b", &[step(&local_timestamp(10, 1), 2, 0, 0)]);
        let db = fixture.database();
        db.execute_batch(
            "INSERT INTO conversation_summaries VALUES ('a', NULL, 'b', NULL), ('b', NULL, 'a', NULL);",
        ).unwrap();

        let overview = overview_from_root(&fixture.0, None, 12, Utc::now(), Vec::new());
        assert_eq!(overview.sessions.len(), 2);
        assert_eq!(overview.totals.total_tokens, 3);
    }

    #[test]
    fn falls_back_to_mtime_and_refreshes_freshness_without_a_database() {
        let fixture = Fixture::new();
        let path = fixture.write_transcript("root", &[step("invalid timestamp", 4, 0, 0)]);
        let modified = DateTime::<Utc>::from(fs::metadata(&path).unwrap().modified().unwrap());
        let date = modified
            .with_timezone(&Local)
            .format("%Y-%m-%d")
            .to_string();
        let cache_path = fixture.0.join(CACHE_FILE_NAME);
        let overview = overview_from_root(&fixture.0, Some(&cache_path), 12, modified, Vec::new());
        assert_eq!(overview.sessions[0].status, "active");
        assert!(overview.sessions[0].cwd.is_none());
        assert_eq!(overview.daily_usage[0].date, date);
        assert_eq!(overview.daily_usage[0].file_path.as_deref(), path.to_str());
        assert_eq!(overview.daily_usage[0].usage.total_tokens, 4);

        let later = overview_from_root(
            &fixture.0,
            Some(&cache_path),
            12,
            modified + Duration::minutes(15),
            Vec::new(),
        );
        assert_eq!(later.sessions[0].status, "idle");
        assert!(!fixture.0.join("conversation_summaries.db").exists());
    }

    #[test]
    fn reuses_cached_transcript_refreshes_db_metadata_and_invalidates_changed_files() {
        let fixture = Fixture::new();
        let path = fixture.write_transcript("root", &[step(&local_timestamp(10, 1), 1, 0, 0)]);
        let cache_path = fixture.0.join(CACHE_FILE_NAME);
        let now = Utc::now();
        let first = overview_from_root(&fixture.0, Some(&cache_path), 12, now, Vec::new());
        assert_eq!(first.totals.total_tokens, 1);
        assert_eq!(first.sessions[0].status, "idle");

        let mut entries = load_cache(Some(&cache_path));
        entries
            .get_mut(&path)
            .unwrap()
            .summary
            .total_usage
            .as_mut()
            .unwrap()
            .total_tokens = 99;
        save_cache(
            &cache_path,
            TranscriptCache {
                version: SESSION_SUMMARY_CACHE_VERSION,
                entries,
            },
        )
        .unwrap();
        let db = fixture.database();
        db.execute_batch(
            "INSERT INTO conversation_summaries VALUES ('root', '[\"file:///tmp/work\"]', '', 'CASCADE_RUN_STATUS_RUNNING');",
        ).unwrap();

        let hit = overview_from_root(&fixture.0, Some(&cache_path), 12, now, Vec::new());
        assert_eq!(hit.totals.total_tokens, 99);
        assert_eq!(hit.sessions[0].status, "active");
        assert_eq!(hit.daily_usage[0].cwd.as_deref(), Some("/tmp/work"));

        fixture.write_transcript("root", &[step(&local_timestamp(10, 1), 444, 0, 0)]);
        let changed = overview_from_root(&fixture.0, Some(&cache_path), 12, now, Vec::new());
        assert_eq!(changed.totals.total_tokens, 444);
        assert_eq!(
            load_cache(Some(&cache_path))[&path]
                .summary
                .total_usage
                .as_ref()
                .unwrap()
                .total_tokens,
            444
        );
    }

    #[test]
    fn tray_formats_todays_total_including_sessions_outside_the_limit() {
        let fixture = Fixture::new();
        let now = Utc::now();
        let today = now.to_rfc3339();
        fixture.write_transcript(
            "yesterday",
            &[step(&(now - Duration::days(1)).to_rfc3339(), 200_000, 0, 0)],
        );
        for (total, expected) in [
            (0, "AGY 0"),
            (420, "AGY 420"),
            (120_000, "AGY 120K"),
            (1_500_000, "AGY 1.5M"),
        ] {
            fixture.write_transcript("first", &[step(&today, total / 2, 0, 0)]);
            fixture.write_transcript("second", &[step(&today, total / 2, 0, 0)]);
            let overview = overview_from_root(&fixture.0, None, 1, now, Vec::new());
            assert_eq!(
                format_tray_status(&overview, TrayMetricMode::Weekly, TrayPresentationMode::TextOnly).as_deref(),
                Some(expected)
            );
        }
    }

    #[test]
    fn tray_formats_antigravity_rate_limits_by_active_model_group_and_handles_disabled_5h() {
        let fixture = Fixture::new();
        let now = Utc::now();
        let today = now.to_rfc3339();
        let groups = vec![
            RateLimitGroup {
                provider: ProviderId::Antigravity,
                id: "gemini".into(),
                label: "Gemini Models".into(),
                five_hour: Some(crate::providers::RateLimitSnapshot {
                    used_percent: 26.0,
                    window_minutes: Some(300),
                    resets_at: None,
                    disabled: false,
                }),
                weekly: Some(crate::providers::RateLimitSnapshot {
                    used_percent: 7.0,
                    window_minutes: Some(10_080),
                    resets_at: None,
                    disabled: false,
                }),
            },
            RateLimitGroup {
                provider: ProviderId::Antigravity,
                id: "3p".into(),
                label: "Claude and GPT models".into(),
                five_hour: Some(crate::providers::RateLimitSnapshot {
                    used_percent: 0.0,
                    window_minutes: Some(300),
                    resets_at: None,
                    disabled: true,
                }),
                weekly: Some(crate::providers::RateLimitSnapshot {
                    used_percent: 100.0,
                    window_minutes: Some(10_080),
                    resets_at: None,
                    disabled: false,
                }),
            },
        ];

        fixture.write_transcript("gem", &[step(&today, 100, 0, 0)]);
        let gemini_overview = overview_from_root(&fixture.0, None, 12, now, groups.clone());
        assert!(gemini_overview.capabilities.rate_limits);
        assert_eq!(
            format_tray_status(&gemini_overview, TrayMetricMode::Both, TrayPresentationMode::IconAndText).as_deref(),
            Some("5H 74 W 93")
        );

        fixture.write_transcript(
            "claude",
            &[json!({
                "type": "PLANNER_RESPONSE",
                "created_at": (now + Duration::seconds(10)).to_rfc3339(),
                "input_tokens": 100,
                "cache_read_tokens": 0,
                "output_tokens": 0,
                "model": "Claude Opus 5.5",
            })],
        );
        let claude_overview = overview_from_root(&fixture.0, None, 12, now, groups);
        assert_eq!(
            format_tray_status(&claude_overview, TrayMetricMode::FiveHour, TrayPresentationMode::IconAndText).as_deref(),
            Some("W 0")
        );
        assert_eq!(
            format_tray_status(&claude_overview, TrayMetricMode::Both, TrayPresentationMode::IconAndText).as_deref(),
            Some("W 0")
        );
    }
}
