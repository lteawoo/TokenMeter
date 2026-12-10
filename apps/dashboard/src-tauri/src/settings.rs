use std::{
    env, fs,
    path::{Path, PathBuf},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime};

use crate::providers::{resolve_antigravity_brain_dir, ProviderScope};

const SETTINGS_FILE_NAME: &str = "settings.json";

#[cfg(test)]
pub(crate) static SETTINGS_ENV_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ThemeMode {
    System,
    Dark,
    Light,
}

impl Default for ThemeMode {
    fn default() -> Self {
        Self::Dark
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum TrayMetricMode {
    FiveHour,
    Weekly,
    Both,
    Today,
}

impl Default for TrayMetricMode {
    fn default() -> Self {
        Self::Weekly
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum TrayPresentationMode {
    IconAndText,
    TextOnly,
}

impl Default for TrayPresentationMode {
    fn default() -> Self {
        Self::IconAndText
    }
}

fn default_tray_show_reset_time() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_codex_root_path_string")]
    pub codex_root_path: String,
    #[serde(default)]
    pub active_provider: ProviderScope,
    #[serde(default)]
    pub tray_provider: ProviderScope,
    #[serde(default = "default_antigravity_root_path_string")]
    pub antigravity_root_path: String,
    #[serde(default)]
    pub theme_mode: ThemeMode,
    #[serde(default)]
    pub tray_metric_mode: TrayMetricMode,
    #[serde(default)]
    pub tray_presentation_mode: TrayPresentationMode,
    #[serde(default = "default_tray_show_reset_time")]
    pub tray_show_reset_time: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            codex_root_path: default_codex_root_path_string(),
            active_provider: ProviderScope::default(),
            tray_provider: ProviderScope::default(),
            antigravity_root_path: default_antigravity_root_path_string(),
            theme_mode: ThemeMode::default(),
            tray_metric_mode: TrayMetricMode::default(),
            tray_presentation_mode: TrayPresentationMode::default(),
            tray_show_reset_time: default_tray_show_reset_time(),
        }
    }
}

fn default_codex_root_path() -> PathBuf {
    env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("~"))
        .join(".codex")
}

fn default_codex_root_path_string() -> String {
    default_codex_root_path().display().to_string()
}

fn default_antigravity_root_path_string() -> String {
    env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("~"))
        .join(".gemini")
        .join("antigravity-cli")
        .display()
        .to_string()
}

fn settings_file_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let config_dir = app
        .path()
        .app_config_dir()
        .map_err(|error| error.to_string())?;
    Ok(config_dir.join(SETTINGS_FILE_NAME))
}

pub(crate) fn expand_home_path(value: &str) -> Result<PathBuf, String> {
    if value == "~" {
        return env::var_os("HOME")
            .map(PathBuf::from)
            .ok_or_else(|| "HOME is not set.".to_string());
    }

    if let Some(suffix) = value.strip_prefix("~/") {
        let home = env::var_os("HOME").ok_or_else(|| "HOME is not set.".to_string())?;
        return Ok(PathBuf::from(home).join(suffix));
    }

    Ok(PathBuf::from(value))
}

pub(crate) fn resolve_codex_sessions_dir(root: &Path) -> PathBuf {
    if root
        .file_name()
        .and_then(|value| value.to_str())
        .is_some_and(|value| value == "sessions")
    {
        return root.to_path_buf();
    }

    root.join("sessions")
}

fn validate_root_path(
    value: &str,
    label: &str,
    data_dir_name: &str,
    resolve_data_dir: fn(&Path) -> PathBuf,
) -> Result<String, String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(format!("{label} root path is required."));
    }

    let expanded = expand_home_path(trimmed)?;
    let canonical = expanded
        .canonicalize()
        .map_err(|_| format!("{label} root path must point to an existing directory."))?;

    if !canonical.is_dir() {
        return Err(format!("{label} root path must point to a directory."));
    }

    if !resolve_data_dir(&canonical).is_dir() {
        return Err(format!(
            "{label} root path must contain a {data_dir_name} directory."
        ));
    }

    Ok(canonical.display().to_string())
}

pub fn validate_codex_root_path(value: &str) -> Result<String, String> {
    validate_root_path(value, "Codex", "sessions", resolve_codex_sessions_dir)
}

fn validate_antigravity_root_path(value: &str) -> Result<String, String> {
    validate_root_path(value, "Antigravity", "brain", resolve_antigravity_brain_dir)
}

fn retain_inactive_root(value: &str, default: fn() -> String) -> String {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        default()
    } else {
        trimmed.to_string()
    }
}

fn sanitize_loaded_settings(settings: AppSettings) -> AppSettings {
    let codex_root_path =
        validate_codex_root_path(&settings.codex_root_path).unwrap_or_else(|_| {
            if settings.active_provider == ProviderScope::Codex {
                default_codex_root_path_string()
            } else {
                retain_inactive_root(&settings.codex_root_path, default_codex_root_path_string)
            }
        });
    let antigravity_root_path = validate_antigravity_root_path(&settings.antigravity_root_path)
        .unwrap_or_else(|_| {
            if settings.active_provider == ProviderScope::Antigravity {
                default_antigravity_root_path_string()
            } else {
                retain_inactive_root(
                    &settings.antigravity_root_path,
                    default_antigravity_root_path_string,
                )
            }
        });

    AppSettings {
        codex_root_path,
        antigravity_root_path,
        ..settings
    }
}

fn normalize_settings_for_save(settings: AppSettings) -> Result<AppSettings, String> {
    let codex_root = validate_codex_root_path(&settings.codex_root_path);
    let antigravity_root = validate_antigravity_root_path(&settings.antigravity_root_path);
    for scope in [settings.active_provider, settings.tray_provider] {
        match scope {
            ProviderScope::Codex => { codex_root.as_ref()?; }
            ProviderScope::Antigravity => { antigravity_root.as_ref()?; }
            ProviderScope::All if codex_root.is_err() && antigravity_root.is_err() => {
                return Err("All requires a valid Codex or Antigravity root path.".to_string());
            }
            ProviderScope::All => {}
        }
    }
    Ok(AppSettings {
        codex_root_path: codex_root.unwrap_or_else(|_| {
            retain_inactive_root(&settings.codex_root_path, default_codex_root_path_string)
        }),
        antigravity_root_path: antigravity_root.unwrap_or_else(|_| {
            retain_inactive_root(&settings.antigravity_root_path, default_antigravity_root_path_string)
        }),
        ..settings
    })
}

fn load_settings_from_path(path: &Path) -> Result<AppSettings, String> {
    if !path.exists() {
        return Ok(AppSettings::default());
    }

    let contents = fs::read_to_string(path).map_err(|error| error.to_string())?;
    let parsed = serde_json::from_str::<AppSettings>(&contents).unwrap_or_default();
    Ok(sanitize_loaded_settings(parsed))
}

fn save_settings_to_path(path: &Path, settings: &AppSettings) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }

    let payload = serde_json::to_string_pretty(settings).map_err(|error| error.to_string())?;
    fs::write(path, payload).map_err(|error| error.to_string())
}

pub fn load_app_settings<R: Runtime>(app: &AppHandle<R>) -> Result<AppSettings, String> {
    load_settings_from_path(&settings_file_path(app)?)
}

pub fn save_app_settings<R: Runtime>(
    app: &AppHandle<R>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let normalized = normalize_settings_for_save(settings)?;
    save_settings_to_path(&settings_file_path(app)?, &normalized)?;
    Ok(normalized)
}

#[cfg(test)]
mod tests {
    use super::{
        default_codex_root_path_string, load_settings_from_path, resolve_codex_sessions_dir,
        save_settings_to_path, validate_codex_root_path, AppSettings, ThemeMode, TrayMetricMode,
        TrayPresentationMode,
    };
    use std::{
        env, fs,
        path::PathBuf,
        time::{SystemTime, UNIX_EPOCH},
    };

    fn unique_temp_dir(name: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("time works")
            .as_nanos();
        let path = env::temp_dir().join(format!("tokenmeter-{name}-{unique}"));
        fs::create_dir_all(&path).expect("temp dir should be created");
        path
    }

    #[test]
    fn validate_codex_root_path_rejects_missing_dir() {
        let missing = env::temp_dir().join("tokenmeter-missing-dir");
        let result = validate_codex_root_path(&missing.display().to_string());

        assert!(result.is_err());
    }

    #[test]
    fn validate_codex_root_path_rejects_root_without_sessions_dir() {
        let root = unique_temp_dir("codex-root-no-sessions");

        let result = validate_codex_root_path(&root.display().to_string());

        assert_eq!(
            result.expect_err("root without sessions should fail"),
            "Codex root path must contain a sessions directory."
        );
    }

    #[test]
    fn save_and_load_settings_round_trip() {
        let root = unique_temp_dir("codex-root");
        fs::create_dir_all(resolve_codex_sessions_dir(&root)).expect("sessions dir should exist");
        let settings_file = unique_temp_dir("settings").join("settings.json");
        let settings = AppSettings {
            codex_root_path: root
                .canonicalize()
                .expect("temp dir should canonicalize")
                .display()
                .to_string(),
            theme_mode: ThemeMode::Light,
            tray_metric_mode: TrayMetricMode::Both,
            tray_presentation_mode: TrayPresentationMode::TextOnly,
            tray_show_reset_time: false,
            ..AppSettings::default()
        };

        save_settings_to_path(&settings_file, &settings).expect("settings should save");
        let loaded = load_settings_from_path(&settings_file).expect("settings should load");

        assert_eq!(loaded, settings);
    }

    #[test]
    fn load_settings_falls_back_to_default_root_when_saved_root_is_invalid() {
        let _env_lock = super::SETTINGS_ENV_LOCK.lock().unwrap();
        let settings_file = unique_temp_dir("fallback").join("settings.json");
        let invalid = AppSettings {
            codex_root_path: "/definitely/invalid/tokenmeter/root".into(),
            theme_mode: ThemeMode::Dark,
            tray_metric_mode: TrayMetricMode::Weekly,
            tray_presentation_mode: TrayPresentationMode::IconAndText,
            ..AppSettings::default()
        };

        save_settings_to_path(&settings_file, &invalid).expect("invalid fixture should write");
        let loaded = load_settings_from_path(&settings_file).expect("settings should load");

        assert_eq!(loaded.codex_root_path, default_codex_root_path_string());
    }

    #[test]
    fn legacy_settings_get_codex_provider_and_default_antigravity_root() {
        let _env_lock = super::SETTINGS_ENV_LOCK.lock().unwrap();
        let settings_file = unique_temp_dir("legacy-settings").join("settings.json");
        let codex_root = unique_temp_dir("legacy-codex");
        fs::create_dir(codex_root.join("sessions")).unwrap();
        fs::write(
            &settings_file,
            serde_json::json!({ "codexRootPath": codex_root, "themeMode": "light" }).to_string(),
        )
        .unwrap();

        let loaded = load_settings_from_path(&settings_file).unwrap();
        assert_eq!(loaded.active_provider, super::ProviderScope::Codex);
        assert_eq!(loaded.tray_provider, super::ProviderScope::Codex);
        assert_eq!(loaded.tray_presentation_mode, TrayPresentationMode::IconAndText);
        assert!(loaded.tray_show_reset_time);
        assert_eq!(
            loaded.antigravity_root_path,
            super::default_antigravity_root_path_string()
        );
        assert_eq!(
            loaded.codex_root_path,
            codex_root.canonicalize().unwrap().display().to_string()
        );
        assert_eq!(loaded.theme_mode, ThemeMode::Light);

        fs::write(&settings_file, r#"{"activeProvider":"antigravity","trayPresentationMode":"text-only"}"#)
            .unwrap();
        let loaded = load_settings_from_path(&settings_file).unwrap();
        assert_eq!(loaded.active_provider, super::ProviderScope::Antigravity);
        assert_eq!(loaded.tray_provider, super::ProviderScope::Codex);
        assert_eq!(loaded.tray_presentation_mode, TrayPresentationMode::TextOnly);
    }

    #[test]
    fn save_validates_selected_roots_and_keeps_inactive_paths() {
        let root = unique_temp_dir("antigravity-root");
        let brain = root.join("brain");
        fs::create_dir(&brain).unwrap();

        for path in [&root, &brain] {
            let settings = AppSettings {
                active_provider: super::ProviderScope::Antigravity,
                tray_provider: super::ProviderScope::All,
                codex_root_path: "  /missing/codex  ".into(),
                antigravity_root_path: path.display().to_string(),
                ..AppSettings::default()
            };
            let normalized = super::normalize_settings_for_save(settings.clone()).unwrap();
            assert_eq!(normalized.codex_root_path, "/missing/codex");
            assert_eq!(
                normalized.antigravity_root_path,
                path.canonicalize().unwrap().display().to_string()
            );
            assert!(super::normalize_settings_for_save(AppSettings {
                active_provider: super::ProviderScope::Codex,
                ..settings
            })
            .is_err());
        }

        let codex = root.join("codex");
        fs::create_dir_all(codex.join("sessions")).unwrap();
        let normalized = super::normalize_settings_for_save(AppSettings {
            codex_root_path: codex.display().to_string(),
            antigravity_root_path: "  /missing/antigravity  ".into(),
            ..AppSettings::default()
        })
        .unwrap();
        assert_eq!(normalized.antigravity_root_path, "/missing/antigravity");
        assert!(super::normalize_settings_for_save(AppSettings {
            active_provider: super::ProviderScope::Antigravity,
            ..normalized.clone()
        })
        .is_err());
        assert!(super::normalize_settings_for_save(AppSettings {
            tray_provider: super::ProviderScope::Antigravity,
            ..normalized
        })
        .is_err());
    }

    #[test]
    fn all_accepts_either_valid_root_and_rejects_two_invalid_roots() {
        let root = unique_temp_dir("all-roots");
        assert!(super::normalize_settings_for_save(AppSettings {
            active_provider: super::ProviderScope::All,
            tray_provider: super::ProviderScope::All,
            codex_root_path: root.join("missing").display().to_string(),
            antigravity_root_path: root.display().to_string(),
            ..AppSettings::default()
        }).is_err());
        fs::create_dir(root.join("brain")).unwrap();
        let settings = AppSettings {
            active_provider: super::ProviderScope::All,
            tray_provider: super::ProviderScope::All,
            codex_root_path: root.join("missing").display().to_string(),
            antigravity_root_path: root.display().to_string(),
            tray_metric_mode: TrayMetricMode::Today,
            ..AppSettings::default()
        };
        assert!(super::normalize_settings_for_save(settings).is_ok());
        fs::remove_dir_all(root).unwrap();
    }
}
