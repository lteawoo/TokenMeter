mod antigravity;
mod antigravity_quota;
mod codex;

pub(crate) use antigravity::resolve_antigravity_brain_dir;

use std::{collections::BTreeMap, fs, time::UNIX_EPOCH};

use chrono::{DateTime, Local, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Runtime};

use crate::settings::{self, AppSettings, TrayMetricMode, TrayPresentationMode};

const DEFAULT_LIMIT: usize = 12;
const MIN_LIMIT: usize = 1;
const MAX_LIMIT: usize = 25;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "kebab-case")]
pub enum ProviderId {
    Codex,
    Antigravity,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ProviderScope {
    All,
    #[default]
    Codex,
    Antigravity,
}

impl ProviderId {
    fn capabilities(self) -> ProviderCapabilities {
        ProviderCapabilities {
            rate_limits: true,
            reasoning_tokens: self == Self::Codex,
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

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RateLimitSnapshot {
    pub used_percent: f64,
    pub window_minutes: Option<u64>,
    pub resets_at: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub disabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RateLimitGroup {
    pub provider: ProviderId,
    pub id: String,
    pub label: String,
    pub five_hour: Option<RateLimitSnapshot>,
    pub weekly: Option<RateLimitSnapshot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummary {
    provider: ProviderId,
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
    provider: ProviderId,
    date: String,
    cwd: Option<String>,
    file_path: Option<String>,
    session_count: u64,
    #[serde(default)]
    model_tokens: BTreeMap<String, u64>,
    usage: UsageTotals,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageOverview {
    provider: ProviderScope,
    capabilities: ProviderCapabilities,
    generated_at: String,
    sessions_dir: String,
    #[serde(default)]
    rate_limit_groups: Vec<RateLimitGroup>,
    latest_session: Option<SessionSummary>,
    latest_rate_limit_session: Option<SessionSummary>,
    sessions: Vec<SessionSummary>,
    daily_usage: Vec<DailyUsageSummary>,
    totals: UsageTotals,
    last_turn_totals: UsageTotals,
}

pub(crate) fn get_provider_overview<R: Runtime>(
    app: &AppHandle<R>,
    settings: &AppSettings,
    provider: ProviderScope,
    limit: usize,
    force_quota_refresh: bool,
) -> Result<UsageOverview, String> {
    match provider {
        ProviderScope::All => {
            let mut overviews = Vec::new();
            if let Ok(root) = settings::expand_home_path(settings.codex_root_path.trim()) {
                let sessions_dir = settings::resolve_codex_sessions_dir(&root);
                if root.is_dir() && sessions_dir.is_dir() {
                    overviews.push(codex::get_overview(app, &sessions_dir, limit)?);
                }
            }
            if let Ok(root) = settings::expand_home_path(settings.antigravity_root_path.trim()) {
                if root.is_dir() && resolve_antigravity_brain_dir(&root).is_dir() {
                    overviews.push(antigravity::get_overview(app, &root, limit, force_quota_refresh));
                }
            }
            Ok(merge_provider_overviews(overviews, limit))
        }
        ProviderScope::Codex => {
            let root = settings::expand_home_path(&settings.codex_root_path)?;
            codex::get_overview(app, &settings::resolve_codex_sessions_dir(&root), limit)
        }
        ProviderScope::Antigravity => {
            let root = settings::expand_home_path(&settings.antigravity_root_path)?;
            Ok(antigravity::get_overview(app, &root, limit, force_quota_refresh))
        }
    }
}

fn merge_provider_overviews(overviews: Vec<UsageOverview>, limit: usize) -> UsageOverview {
    let mut sessions = Vec::new();
    let mut daily_usage = BTreeMap::new();
    let mut sessions_dirs = Vec::new();
    let mut rate_limit_groups = Vec::new();

    for overview in overviews {
        sessions_dirs.push(overview.sessions_dir);
        sessions.extend(overview.sessions);
        rate_limit_groups.extend(overview.rate_limit_groups);
        for record in overview.daily_usage {
            add_daily_usage_record(&mut daily_usage, &record);
        }
    }

    sessions.sort_by_cached_key(|session| {
        std::cmp::Reverse(DateTime::parse_from_rfc3339(&session.updated_at).ok())
    });
    let latest_rate_limit_session = sessions
        .iter()
        .find(|s| s.primary_rate_limit.is_some() || s.secondary_rate_limit.is_some())
        .cloned();
    sessions.truncate(limit);

    let mut totals = UsageTotals::default();
    let mut last_turn_totals = UsageTotals::default();
    for session in &sessions {
        add_usage(&mut totals, &session.total_usage);
        add_usage(&mut last_turn_totals, &session.last_usage);
    }

    UsageOverview {
        provider: ProviderScope::All,
        capabilities: ProviderCapabilities {
            rate_limits: !rate_limit_groups.is_empty() || latest_rate_limit_session.is_some(),
            reasoning_tokens: true,
        },
        generated_at: Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true),
        sessions_dir: sessions_dirs.join(", "),
        rate_limit_groups,
        latest_rate_limit_session,
        latest_session: sessions.first().cloned(),
        sessions,
        daily_usage: daily_usage.into_values().collect(),
        totals,
        last_turn_totals,
    }
}

pub(crate) fn format_tray_status(
    overview: &UsageOverview,
    tray_metric_mode: TrayMetricMode,
    tray_presentation_mode: TrayPresentationMode,
) -> Option<String> {
    if tray_metric_mode != TrayMetricMode::Today {
        if let Some(status) = format_rate_limit_tray_status(overview, tray_metric_mode) {
            return Some(status);
        }
        if overview.provider != ProviderScope::Antigravity {
            return None;
        }
    }

    let today = Local::now().format("%Y-%m-%d").to_string();
    let total = overview
        .daily_usage
        .iter()
        .filter(|record| record.date == today)
        .map(|record| record.usage.total_tokens)
        .sum();
    let compact = compact_tokens(total);
    match tray_presentation_mode {
        TrayPresentationMode::IconAndText => Some(compact),
        TrayPresentationMode::TextOnly => {
            let prefix = match overview.provider {
                ProviderScope::All => "ALL",
                ProviderScope::Codex => "CDX",
                ProviderScope::Antigravity => "AGY",
            };
            Some(format!("{prefix} {compact}"))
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
    snapshot
        .filter(|value| !value.disabled)
        .map(|value| (100_i64 - value.used_percent.round() as i64).max(0) as u64)
}

fn select_tray_rate_limits(
    overview: &UsageOverview,
) -> (Option<&RateLimitSnapshot>, Option<&RateLimitSnapshot>) {
    match overview.provider {
        ProviderScope::Antigravity => {
            let latest_model = overview
                .latest_session
                .as_ref()
                .and_then(|session| session.model.as_deref());
            if let Some(group) =
                antigravity_quota::select_tray_group(&overview.rate_limit_groups, latest_model)
            {
                return (group.five_hour.as_ref(), group.weekly.as_ref());
            }
            (None, None)
        }
        ProviderScope::Codex => {
            if let Some(group) = overview
                .rate_limit_groups
                .iter()
                .find(|group| group.provider == ProviderId::Codex)
            {
                return (group.five_hour.as_ref(), group.weekly.as_ref());
            }
            let latest = overview.latest_rate_limit_session.as_ref();
            (
                latest.and_then(|session| session.primary_rate_limit.as_ref()),
                latest.and_then(|session| session.secondary_rate_limit.as_ref()),
            )
        }
        ProviderScope::All => {
            if let Some(latest) = overview.latest_session.as_ref() {
                if latest.provider == ProviderId::Antigravity {
                    if let Some(group) = antigravity_quota::select_tray_group(
                        &overview.rate_limit_groups,
                        latest.model.as_deref(),
                    ) {
                        return (group.five_hour.as_ref(), group.weekly.as_ref());
                    }
                } else if let Some(group) = overview
                    .rate_limit_groups
                    .iter()
                    .find(|group| group.provider == ProviderId::Codex)
                {
                    return (group.five_hour.as_ref(), group.weekly.as_ref());
                }
            }
            if let Some(latest) = overview.latest_rate_limit_session.as_ref() {
                return (
                    latest.primary_rate_limit.as_ref(),
                    latest.secondary_rate_limit.as_ref(),
                );
            }
            if let Some(group) = overview.rate_limit_groups.first() {
                return (group.five_hour.as_ref(), group.weekly.as_ref());
            }
            (None, None)
        }
    }
}

fn format_rate_limit_tray_status(
    overview: &UsageOverview,
    tray_metric_mode: TrayMetricMode,
) -> Option<String> {
    let (primary, secondary) = select_tray_rate_limits(overview);
    let five_hour_remaining = remaining_percent(primary);
    let weekly_remaining = remaining_percent(secondary);

    match tray_metric_mode {
        TrayMetricMode::FiveHour => five_hour_remaining
            .map(|value| format!("5H {value}"))
            .or_else(|| {
                primary
                    .is_some_and(|snapshot| snapshot.disabled)
                    .then(|| weekly_remaining.map(|value| format!("W {value}")))
                    .flatten()
            }),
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
        TrayMetricMode::Today => None,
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

type DailyUsageKey = (String, Option<String>, Option<String>, ProviderId);

fn daily_usage_key(
    date: &str,
    cwd: Option<&str>,
    file_path: Option<&str>,
    provider: ProviderId,
) -> DailyUsageKey {
    (
        date.to_string(),
        cwd.map(str::to_owned),
        file_path.filter(|_| cwd.is_none()).map(str::to_owned),
        provider,
    )
}

fn add_daily_usage_record(
    entries: &mut BTreeMap<DailyUsageKey, DailyUsageSummary>,
    record: &DailyUsageSummary,
) {
    let key = daily_usage_key(
        &record.date,
        record.cwd.as_deref(),
        record.file_path.as_deref(),
        record.provider,
    );

    if let Some(existing) = entries.get_mut(&key) {
        for (model, tokens) in &record.model_tokens {
            *existing.model_tokens.entry(model.clone()).or_default() += tokens;
        }
        existing.session_count += record.session_count;
        add_usage_value(&mut existing.usage, &record.usage);
        return;
    }

    entries.insert(key, record.clone());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn provider_overview(provider: ProviderId, updated_at: &str, tokens: u64) -> UsageOverview {
        let date = Local::now().format("%Y-%m-%d").to_string();
        let usage = UsageTotals {
            total_tokens: tokens,
            ..UsageTotals::default()
        };
        let session = SessionSummary {
            provider,
            id: "session".into(),
            file_path: "/tmp/session.jsonl".into(),
            file_name: "session.jsonl".into(),
            model: None,
            effort: None,
            cwd: Some("/tmp/workspace".into()),
            updated_at: updated_at.into(),
            total_usage: Some(usage.clone()),
            last_usage: Some(UsageTotals {
                total_tokens: 1,
                ..UsageTotals::default()
            }),
            primary_rate_limit: (provider == ProviderId::Codex).then(RateLimitSnapshot::default),
            secondary_rate_limit: None,
            status: "idle".into(),
        };
        UsageOverview {
            provider: match provider {
                ProviderId::Codex => ProviderScope::Codex,
                ProviderId::Antigravity => ProviderScope::Antigravity,
            },
            capabilities: provider.capabilities(),
            generated_at: updated_at.into(),
            sessions_dir: "/tmp".into(),
            rate_limit_groups: if provider == ProviderId::Codex {
                vec![RateLimitGroup {
                    provider: ProviderId::Codex,
                    id: "codex".into(),
                    label: "Codex".into(),
                    five_hour: session.primary_rate_limit.clone(),
                    weekly: session.secondary_rate_limit.clone(),
                }]
            } else {
                Vec::new()
            },
            latest_rate_limit_session: (provider == ProviderId::Codex).then(|| session.clone()),
            latest_session: Some(session.clone()),
            sessions: vec![session],
            daily_usage: vec![DailyUsageSummary {
                provider,
                date,
                cwd: Some("/tmp/workspace".into()),
                file_path: None,
                session_count: 1,
                model_tokens: BTreeMap::new(),
                usage,
            }],
            totals: UsageTotals::default(),
            last_turn_totals: UsageTotals::default(),
        }
    }

    #[test]
    fn all_merges_provider_records_and_limits_only_recent_sessions() {
        let codex = provider_overview(ProviderId::Codex, "2026-05-01T00:30:00Z", 1000);
        let antigravity =
            provider_overview(ProviderId::Antigravity, "2026-05-01T00:30:00.500Z", 200);
        let overview = merge_provider_overviews(vec![codex.clone(), antigravity.clone()], 2);

        assert_eq!(overview.provider, ProviderScope::All);
        assert_eq!(
            overview.latest_session.unwrap().provider,
            ProviderId::Antigravity
        );
        assert_eq!(overview.totals.total_tokens, 1200);
        assert_eq!(overview.last_turn_totals.total_tokens, 2);
        assert!(overview.capabilities.rate_limits);
        assert!(overview.capabilities.reasoning_tokens);
        assert_eq!(overview.daily_usage.len(), 2);

        let limited = merge_provider_overviews(vec![codex, antigravity], 1);
        assert_eq!(limited.totals.total_tokens, 200);
        assert_eq!(limited.daily_usage.len(), 2);
        assert!(limited.capabilities.rate_limits);
        assert_eq!(
            format_tray_status(
                &limited,
                TrayMetricMode::FiveHour,
                TrayPresentationMode::TextOnly
            )
            .as_deref(),
            Some("5H 100")
        );
        assert_eq!(
            format_tray_status(
                &limited,
                TrayMetricMode::Today,
                TrayPresentationMode::IconAndText
            )
            .as_deref(),
            Some("1.2K")
        );
    }

    #[test]
    fn codex_today_uses_presentation_mode() {
        let mut overview = provider_overview(ProviderId::Codex, "2026-05-01T00:30:00Z", 5050);
        let mut yesterday = overview.daily_usage[0].clone();
        yesterday.date = Local::now()
            .date_naive()
            .pred_opt()
            .unwrap()
            .format("%Y-%m-%d")
            .to_string();
        overview.daily_usage.push(yesterday);

        assert_eq!(
            format_tray_status(
                &overview,
                TrayMetricMode::Today,
                TrayPresentationMode::TextOnly
            )
            .as_deref(),
            Some("CDX 5.1K")
        );
        assert_eq!(
            format_tray_status(
                &overview,
                TrayMetricMode::Today,
                TrayPresentationMode::IconAndText
            )
            .as_deref(),
            Some("5.1K")
        );
    }
}
