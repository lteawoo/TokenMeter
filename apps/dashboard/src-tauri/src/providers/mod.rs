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

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TrayMetricColumn {
    pub(crate) primary: String,
    pub(crate) secondary: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TrayStatusSegment {
    pub(crate) provider: ProviderId,
    pub(crate) text: String,
    pub(crate) columns: Vec<TrayMetricColumn>,
}

pub(crate) fn provider_prefix(provider: ProviderId) -> &'static str {
    match provider {
        ProviderId::Codex => "CDX",
        ProviderId::Antigravity => "AGY",
    }
}

pub(crate) fn format_tray_reset_countdown(
    resets_at: Option<&str>,
    now: DateTime<Utc>,
) -> Option<String> {
    let parsed = resets_at
        .and_then(|value| DateTime::parse_from_rfc3339(value).ok())?
        .with_timezone(&Utc);
    let total_seconds = parsed.signed_duration_since(now).num_seconds();
    if total_seconds <= 0 {
        return Some("Reset".to_string());
    }
    if total_seconds < 60 {
        return Some("<1m".to_string());
    }

    let total_minutes = total_seconds / 60;
    let days = total_minutes / (24 * 60);
    let hours = (total_minutes % (24 * 60)) / 60;
    let minutes = total_minutes % 60;

    if days >= 1 {
        Some(if hours > 0 {
            format!("{days}d {hours}h")
        } else {
            format!("{days}d")
        })
    } else if hours >= 1 {
        Some(if minutes > 0 {
            format!("{hours}h {minutes}m")
        } else {
            format!("{hours}h")
        })
    } else {
        Some(format!("{minutes}m"))
    }
}

fn segment_from_columns(
    provider: ProviderId,
    columns: Vec<TrayMetricColumn>,
) -> Option<TrayStatusSegment> {
    if columns.is_empty() {
        return None;
    }

    let text = columns
        .iter()
        .map(|column| column.primary.as_str())
        .collect::<Vec<_>>()
        .join(" ");

    Some(TrayStatusSegment {
        provider,
        text,
        columns,
    })
}

fn single_line_segment(provider: ProviderId, text: String) -> TrayStatusSegment {
    TrayStatusSegment {
        provider,
        columns: vec![TrayMetricColumn {
            primary: text.clone(),
            secondary: None,
        }],
        text,
    }
}

fn today_tokens_for_provider(overview: &UsageOverview, provider: Option<ProviderId>) -> u64 {
    let today = Local::now().format("%Y-%m-%d").to_string();
    overview
        .daily_usage
        .iter()
        .filter(|record| record.date == today && provider.is_none_or(|p| record.provider == p))
        .map(|record| record.usage.total_tokens)
        .sum()
}

fn has_provider_data(overview: &UsageOverview, provider: ProviderId) -> bool {
    overview.sessions.iter().any(|s| s.provider == provider)
        || overview.daily_usage.iter().any(|d| d.provider == provider)
        || overview.rate_limit_groups.iter().any(|g| g.provider == provider)
        || overview
            .latest_rate_limit_session
            .as_ref()
            .is_some_and(|s| s.provider == provider)
}

fn format_provider_rate_limit_columns(
    overview: &UsageOverview,
    provider: ProviderId,
    tray_metric_mode: TrayMetricMode,
    now: DateTime<Utc>,
) -> Vec<TrayMetricColumn> {
    let (primary, secondary) = match provider {
        ProviderId::Codex => {
            if let Some(group) = overview
                .rate_limit_groups
                .iter()
                .find(|group| group.provider == ProviderId::Codex)
            {
                (group.five_hour.as_ref(), group.weekly.as_ref())
            } else if let Some(latest) = overview
                .latest_rate_limit_session
                .as_ref()
                .filter(|s| s.provider == ProviderId::Codex)
            {
                (
                    latest.primary_rate_limit.as_ref(),
                    latest.secondary_rate_limit.as_ref(),
                )
            } else {
                (None, None)
            }
        }
        ProviderId::Antigravity => {
            let latest_model = overview
                .sessions
                .iter()
                .find(|s| s.provider == ProviderId::Antigravity)
                .and_then(|s| s.model.as_deref())
                .or_else(|| {
                    overview
                        .latest_session
                        .as_ref()
                        .filter(|s| s.provider == ProviderId::Antigravity)
                        .and_then(|s| s.model.as_deref())
                });
            if let Some(group) =
                antigravity_quota::select_tray_group(&overview.rate_limit_groups, latest_model)
            {
                (group.five_hour.as_ref(), group.weekly.as_ref())
            } else {
                (None, None)
            }
        }
    };

    format_window_columns(primary, secondary, tray_metric_mode, now)
}

fn format_window_columns(
    primary: Option<&RateLimitSnapshot>,
    secondary: Option<&RateLimitSnapshot>,
    tray_metric_mode: TrayMetricMode,
    now: DateTime<Utc>,
) -> Vec<TrayMetricColumn> {
    let five_hour_column = remaining_percent(primary).map(|value| TrayMetricColumn {
        primary: format!("5H {value}"),
        secondary: format_tray_reset_countdown(
            primary.and_then(|snapshot| snapshot.resets_at.as_deref()),
            now,
        ),
    });
    let weekly_column = remaining_percent(secondary).map(|value| TrayMetricColumn {
        primary: format!("W {value}"),
        secondary: format_tray_reset_countdown(
            secondary.and_then(|snapshot| snapshot.resets_at.as_deref()),
            now,
        ),
    });

    match tray_metric_mode {
        TrayMetricMode::FiveHour => five_hour_column
            .or_else(|| {
                primary
                    .is_some_and(|snapshot| snapshot.disabled)
                    .then_some(weekly_column)
                    .flatten()
            })
            .into_iter()
            .collect(),
        TrayMetricMode::Weekly => weekly_column.into_iter().collect(),
        TrayMetricMode::Both => [five_hour_column, weekly_column]
            .into_iter()
            .flatten()
            .collect(),
        TrayMetricMode::Today => Vec::new(),
    }
}

pub(crate) fn format_tray_segments(
    overview: &UsageOverview,
    tray_metric_mode: TrayMetricMode,
) -> Vec<TrayStatusSegment> {
    format_tray_segments_at(overview, tray_metric_mode, Utc::now())
}

pub(crate) fn format_tray_segments_at(
    overview: &UsageOverview,
    tray_metric_mode: TrayMetricMode,
    now: DateTime<Utc>,
) -> Vec<TrayStatusSegment> {
    match overview.provider {
        ProviderScope::Codex => {
            if tray_metric_mode == TrayMetricMode::Today {
                return vec![single_line_segment(
                    ProviderId::Codex,
                    compact_tokens(today_tokens_for_provider(overview, None)),
                )];
            }
            segment_from_columns(
                ProviderId::Codex,
                format_provider_rate_limit_columns(overview, ProviderId::Codex, tray_metric_mode, now),
            )
            .into_iter()
            .collect()
        }
        ProviderScope::Antigravity => {
            if tray_metric_mode == TrayMetricMode::Today {
                return vec![single_line_segment(
                    ProviderId::Antigravity,
                    compact_tokens(today_tokens_for_provider(overview, None)),
                )];
            }
            vec![segment_from_columns(
                ProviderId::Antigravity,
                format_provider_rate_limit_columns(
                    overview,
                    ProviderId::Antigravity,
                    tray_metric_mode,
                    now,
                ),
            )
            .unwrap_or_else(|| {
                single_line_segment(
                    ProviderId::Antigravity,
                    compact_tokens(today_tokens_for_provider(overview, None)),
                )
            })]
        }
        ProviderScope::All => {
            let mut segments = Vec::new();
            for provider in [ProviderId::Codex, ProviderId::Antigravity] {
                if !has_provider_data(overview, provider) {
                    continue;
                }
                let segment = if tray_metric_mode == TrayMetricMode::Today {
                    Some(single_line_segment(
                        provider,
                        compact_tokens(today_tokens_for_provider(overview, Some(provider))),
                    ))
                } else {
                    segment_from_columns(
                        provider,
                        format_provider_rate_limit_columns(overview, provider, tray_metric_mode, now),
                    )
                    .or_else(|| {
                        (provider == ProviderId::Antigravity).then(|| {
                            single_line_segment(
                                provider,
                                compact_tokens(today_tokens_for_provider(overview, Some(provider))),
                            )
                        })
                    })
                };
                if let Some(segment) = segment {
                    segments.push(segment);
                }
            }
            segments
        }
    }
}

pub(crate) fn format_tray_status(
    overview: &UsageOverview,
    tray_metric_mode: TrayMetricMode,
    tray_presentation_mode: TrayPresentationMode,
) -> Option<String> {
    let segments = format_tray_segments(overview, tray_metric_mode);
    if segments.is_empty() {
        return None;
    }

    if overview.provider == ProviderScope::All {
        if segments.len() > 1 {
            return Some(
                segments
                    .iter()
                    .map(|segment| format!("{} {}", provider_prefix(segment.provider), segment.text))
                    .collect::<Vec<_>>()
                    .join(" · "),
            );
        }
        let only = &segments[0];
        return match tray_presentation_mode {
            TrayPresentationMode::IconAndText => Some(only.text.clone()),
            TrayPresentationMode::TextOnly => {
                Some(format!("{} {}", provider_prefix(only.provider), only.text))
            }
        };
    }

    let only = &segments[0];
    if tray_metric_mode == TrayMetricMode::Today
        || (overview.provider == ProviderScope::Antigravity
            && format_provider_rate_limit_columns(
                overview,
                ProviderId::Antigravity,
                tray_metric_mode,
                Utc::now(),
            )
            .is_empty())
    {
        return match tray_presentation_mode {
            TrayPresentationMode::IconAndText => Some(only.text.clone()),
            TrayPresentationMode::TextOnly => {
                Some(format!("{} {}", provider_prefix(only.provider), only.text))
            }
        };
    }

    Some(only.text.clone())
}

pub(crate) fn format_tray_tooltip_text(
    segments: &[TrayStatusSegment],
    scope: ProviderScope,
    tray_show_reset_time: bool,
) -> Option<String> {
    if segments.is_empty() {
        return None;
    }

    let include_prefix = scope == ProviderScope::All && segments.len() > 1;
    let formatted = segments
        .iter()
        .map(|segment| {
            let body = segment
                .columns
                .iter()
                .map(|column| match (tray_show_reset_time, column.secondary.as_deref()) {
                    (true, Some(reset)) => format!("{} ({reset})", column.primary),
                    _ => column.primary.clone(),
                })
                .collect::<Vec<_>>()
                .join(" ");
            if include_prefix {
                format!("{} {body}", provider_prefix(segment.provider))
            } else {
                body
            }
        })
        .collect::<Vec<_>>()
        .join(" · ");

    Some(format!("TokenMeter · {formatted}"))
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
            Some("CDX 5H 100 · AGY 200")
        );
        assert_eq!(
            format_tray_segments(&limited, TrayMetricMode::Today),
            vec![
                TrayStatusSegment {
                    provider: ProviderId::Codex,
                    text: "1K".into(),
                    columns: vec![TrayMetricColumn {
                        primary: "1K".into(),
                        secondary: None,
                    }],
                },
                TrayStatusSegment {
                    provider: ProviderId::Antigravity,
                    text: "200".into(),
                    columns: vec![TrayMetricColumn {
                        primary: "200".into(),
                        secondary: None,
                    }],
                },
            ]
        );
        assert_eq!(
            format_tray_status(
                &limited,
                TrayMetricMode::Today,
                TrayPresentationMode::IconAndText
            )
            .as_deref(),
            Some("CDX 1K · AGY 200")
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

    #[test]
    fn formats_tray_reset_countdowns_and_attaches_per_column_secondary_text() {
        let now = DateTime::parse_from_rfc3339("2026-12-11T00:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        assert_eq!(
            format_tray_reset_countdown(Some("2026-12-15T12:30:00Z"), now).as_deref(),
            Some("4d 12h")
        );
        assert_eq!(
            format_tray_reset_countdown(Some("2026-12-13T00:00:00Z"), now).as_deref(),
            Some("2d")
        );
        assert_eq!(
            format_tray_reset_countdown(Some("2026-12-11T03:20:00Z"), now).as_deref(),
            Some("3h 20m")
        );
        assert_eq!(
            format_tray_reset_countdown(Some("2026-12-11T03:00:00Z"), now).as_deref(),
            Some("3h")
        );
        assert_eq!(
            format_tray_reset_countdown(Some("2026-12-11T00:45:00Z"), now).as_deref(),
            Some("45m")
        );
        assert_eq!(
            format_tray_reset_countdown(Some("2026-12-11T00:00:30Z"), now).as_deref(),
            Some("<1m")
        );
        assert_eq!(
            format_tray_reset_countdown(Some("2026-12-10T23:59:00Z"), now).as_deref(),
            Some("Reset")
        );
        assert_eq!(format_tray_reset_countdown(None, now), None);

        let mut overview = provider_overview(ProviderId::Codex, "2026-12-11T00:00:00Z", 100);
        overview.rate_limit_groups = vec![RateLimitGroup {
            provider: ProviderId::Codex,
            id: "codex".into(),
            label: "Codex".into(),
            five_hour: Some(RateLimitSnapshot {
                used_percent: 10.0,
                window_minutes: Some(300),
                resets_at: Some("2026-12-11T03:20:00Z".into()),
                disabled: false,
            }),
            weekly: Some(RateLimitSnapshot {
                used_percent: 20.0,
                window_minutes: Some(10_080),
                resets_at: Some("2026-12-15T12:00:00Z".into()),
                disabled: false,
            }),
        }];

        let segments = format_tray_segments_at(&overview, TrayMetricMode::Both, now);
        assert_eq!(
            segments,
            vec![TrayStatusSegment {
                provider: ProviderId::Codex,
                text: "5H 90 W 80".into(),
                columns: vec![
                    TrayMetricColumn {
                        primary: "5H 90".into(),
                        secondary: Some("3h 20m".into()),
                    },
                    TrayMetricColumn {
                        primary: "W 80".into(),
                        secondary: Some("4d 12h".into()),
                    },
                ],
            }]
        );
        assert_eq!(
            format_tray_tooltip_text(&segments, ProviderScope::Codex, true).as_deref(),
            Some("TokenMeter · 5H 90 (3h 20m) W 80 (4d 12h)")
        );
        assert_eq!(
            format_tray_tooltip_text(&segments, ProviderScope::Codex, false).as_deref(),
            Some("TokenMeter · 5H 90 W 80")
        );
    }
}
