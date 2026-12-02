mod antigravity;
mod codex;

pub(crate) use antigravity::resolve_antigravity_brain_dir;

use std::{collections::BTreeMap, fs, time::UNIX_EPOCH};

use chrono::Local;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Runtime};

use crate::settings::{self, AppSettings, TrayMetricMode};

const DEFAULT_LIMIT: usize = 12;
const MIN_LIMIT: usize = 1;
const MAX_LIMIT: usize = 25;

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ProviderId {
    #[default]
    Codex,
    Antigravity,
}

impl ProviderId {
    fn capabilities(self) -> ProviderCapabilities {
        let supported = self == Self::Codex;
        ProviderCapabilities {
            rate_limits: supported,
            reasoning_tokens: supported,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderCapabilities {
    rate_limits: bool,
    reasoning_tokens: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageTotals {
    input_tokens: u64,
    cached_input_tokens: u64,
    output_tokens: u64,
    reasoning_output_tokens: u64,
    total_tokens: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RateLimitSnapshot {
    used_percent: f64,
    window_minutes: Option<u64>,
    resets_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummary {
    id: String,
    file_path: String,
    file_name: String,
    model: Option<String>,
    effort: Option<String>,
    cwd: Option<String>,
    updated_at: String,
    total_usage: Option<UsageTotals>,
    last_usage: Option<UsageTotals>,
    primary_rate_limit: Option<RateLimitSnapshot>,
    secondary_rate_limit: Option<RateLimitSnapshot>,
    status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyUsageSummary {
    date: String,
    cwd: Option<String>,
    file_path: Option<String>,
    session_count: u64,
    usage: UsageTotals,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageOverview {
    provider: ProviderId,
    capabilities: ProviderCapabilities,
    generated_at: String,
    sessions_dir: String,
    latest_session: Option<SessionSummary>,
    sessions: Vec<SessionSummary>,
    daily_usage: Vec<DailyUsageSummary>,
    totals: UsageTotals,
    last_turn_totals: UsageTotals,
}

pub(crate) fn get_provider_overview<R: Runtime>(
    app: &AppHandle<R>,
    settings: &AppSettings,
    provider: ProviderId,
    limit: usize,
) -> Result<UsageOverview, String> {
    match provider {
        ProviderId::Codex => {
            let root = settings::expand_home_path(&settings.codex_root_path)?;
            codex::get_overview(app, &settings::resolve_codex_sessions_dir(&root), limit)
        }
        ProviderId::Antigravity => {
            let root = settings::expand_home_path(&settings.antigravity_root_path)?;
            Ok(antigravity::get_overview(app, &root, limit))
        }
    }
}

pub(crate) fn format_tray_status(
    overview: &UsageOverview,
    tray_metric_mode: TrayMetricMode,
) -> Option<String> {
    match overview.provider {
        ProviderId::Codex => format_codex_tray_status(overview, tray_metric_mode),
        ProviderId::Antigravity => {
            let today = Local::now().format("%Y-%m-%d").to_string();
            let total = overview
                .daily_usage
                .iter()
                .filter(|record| record.date == today)
                .map(|record| record.usage.total_tokens)
                .sum();
            Some(format!("AGY {}", compact_tokens(total)))
        }
    }
}

fn compact_tokens(total: u64) -> String {
    for (divisor, suffix) in [
        (1_000_000_000_000, "T"),
        (1_000_000_000, "B"),
        (1_000_000, "M"),
        (1_000, "K"),
    ] {
        let tenths = (u128::from(total) * 10 + divisor / 2) / divisor;
        if u128::from(total) >= divisor {
            let whole = tenths / 10;
            let fraction = tenths % 10;
            return if fraction == 0 {
                format!("{whole}{suffix}")
            } else {
                format!("{whole}.{fraction}{suffix}")
            };
        }
    }

    total.to_string()
}

pub fn clamp_limit(limit: Option<usize>) -> usize {
    limit.unwrap_or(DEFAULT_LIMIT).clamp(MIN_LIMIT, MAX_LIMIT)
}

fn remaining_percent(snapshot: Option<&RateLimitSnapshot>) -> Option<u64> {
    snapshot.map(|value| (100_i64 - value.used_percent.round() as i64).max(0) as u64)
}

fn format_codex_tray_status(
    overview: &UsageOverview,
    tray_metric_mode: TrayMetricMode,
) -> Option<String> {
    let latest_session = overview.latest_session.as_ref();
    let five_hour_remaining =
        remaining_percent(latest_session.and_then(|session| session.primary_rate_limit.as_ref()));
    let weekly_remaining =
        remaining_percent(latest_session.and_then(|session| session.secondary_rate_limit.as_ref()));

    match tray_metric_mode {
        TrayMetricMode::FiveHour => five_hour_remaining.map(|value| format!("5H {value}")),
        TrayMetricMode::Weekly => weekly_remaining.map(|value| format!("W {value}")),
        TrayMetricMode::Both => {
            let parts = [
                five_hour_remaining.map(|value| format!("5H {value}")),
                weekly_remaining.map(|value| format!("W {value}")),
            ]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>();

            (!parts.is_empty()).then(|| parts.join(" "))
        }
    }
}

fn modified_unix_ms(metadata: &fs::Metadata) -> Option<u64> {
    metadata
        .modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()?
        .as_millis()
        .try_into()
        .ok()
}

fn add_usage(left: &mut UsageTotals, right: &Option<UsageTotals>) {
    if let Some(value) = right {
        add_usage_value(left, value);
    }
}

fn add_usage_value(left: &mut UsageTotals, right: &UsageTotals) {
    left.input_tokens += right.input_tokens;
    left.cached_input_tokens += right.cached_input_tokens;
    left.output_tokens += right.output_tokens;
    left.reasoning_output_tokens += right.reasoning_output_tokens;
    left.total_tokens += right.total_tokens;
}

fn daily_usage_key(date: &str, cwd: &Option<String>, file_path: &str) -> (String, String) {
    (
        date.to_string(),
        cwd.clone().unwrap_or_else(|| file_path.to_string()),
    )
}

fn add_daily_usage_record(
    entries: &mut BTreeMap<(String, String), DailyUsageSummary>,
    record: &DailyUsageSummary,
) {
    let key = daily_usage_key(
        &record.date,
        &record.cwd,
        record.file_path.as_deref().unwrap_or_default(),
    );

    if let Some(existing) = entries.get_mut(&key) {
        existing.session_count += record.session_count;
        add_usage_value(&mut existing.usage, &record.usage);
        return;
    }

    entries.insert(key, record.clone());
}
