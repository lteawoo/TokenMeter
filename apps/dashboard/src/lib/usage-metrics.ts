import type {
  CodexOverview,
  CodexSessionSummary,
  DailyUsageSummary,
} from "@tokenmeter/core";

import {
  ALL_WORKSPACES_VALUE,
  getWorkspaceLabel,
  getWorkspaceValue,
  type WorkspaceScopeSummary,
} from "@/lib/workspace-scope";

export function formatNumber(value: number | null | undefined) {
  return (value ?? 0).toLocaleString();
}

export function formatCompactTokenNumber(value: number | null | undefined) {
  const numericValue = value ?? 0;
  const absValue = Math.abs(numericValue);

  if (absValue >= 1_000_000) {
    const compactValue = numericValue / 1_000_000;
    return `${compactValue >= 10 ? compactValue.toFixed(0) : compactValue.toFixed(1)}M`;
  }

  if (absValue >= 1_000) {
    const compactValue = numericValue / 1_000;
    return `${compactValue >= 10 ? compactValue.toFixed(0) : compactValue.toFixed(1)}K`;
  }

  return numericValue.toLocaleString();
}

export function formatPercent(value: number | null | undefined) {
  return `${Math.round(value ?? 0)}%`;
}

export function formatRemainingPercent(value: number | null | undefined) {
  return `${Math.max(0, 100 - Math.round(value ?? 0))}%`;
}

export function formatSharePercent(value: number | null | undefined) {
  return `${(value ?? 0).toFixed(1)}%`;
}

export function getRemainingPercent(value: number | null | undefined) {
  return Math.max(0, 100 - Math.round(value ?? 0));
}

export function formatTime(value: string | null | undefined) {
  if (!value) {
    return "-";
  }

  return new Intl.DateTimeFormat("ko-KR", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

export function formatDateKey(value: Date) {
  const year = value.getFullYear();
  const month = `${value.getMonth() + 1}`.padStart(2, "0");
  const day = `${value.getDate()}`.padStart(2, "0");

  return `${year}-${month}-${day}`;
}

export function getDateKeyFromIso(value: string | null | undefined) {
  const parsed = value ? new Date(value) : new Date();

  return formatDateKey(Number.isNaN(parsed.getTime()) ? new Date() : parsed);
}

export function getDateWindowKeys(todayKey: string, dayCount: number) {
  const today = new Date(`${todayKey}T00:00:00`);

  return Array.from({ length: dayCount }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (dayCount - 1 - index));
    return formatDateKey(date);
  });
}

export function formatShortDateKey(value: string) {
  const [, month, day] = value.split("-");

  return month && day ? `${month}/${day}` : value;
}

export function formatModelLabel(session: Pick<CodexSessionSummary, "model" | "effort"> | null) {
  if (!session?.model) {
    return "-";
  }

  if (!session.effort) {
    return session.model;
  }

  return `${session.model} · ${session.effort}`;
}

export function getProviderLabel(provider: CodexOverview["provider"] | null | undefined) {
  if (!provider) {
    return "Codex";
  }

  return provider.charAt(0).toUpperCase() + provider.slice(1);
}

export type UsagePeriod = "7d" | "30d" | "all";

export const USAGE_PERIOD_OPTIONS: Array<{ label: string; value: UsagePeriod }> = [
  { label: "7D", value: "7d" },
  { label: "30D", value: "30d" },
  { label: "All", value: "all" },
];

export type DailyChartPoint = CodexOverview["totals"] & {
  date: string;
  label: string;
  dailyTokens: number;
};

export type WorkspaceUsageSummary = {
  value: string;
  label: string;
  sessionCount: number;
  usage: CodexOverview["totals"];
};

export type TopSessionChartPoint = {
  label: string;
  totalTokens: number;
  lastTurnTokens: number;
  lastTurnShare: number;
};

export type ScopedUsageMetrics = {
  filteredSessions: CodexSessionSummary[];
  latest: CodexSessionSummary | null;
  filteredDailyUsageRecords: DailyUsageSummary[];
  dailyChartData: DailyChartPoint[];
  todayDailyUsage: DailyChartPoint;
  todayUsage: number;
  sevenDayTotal: number;
  dailyAverage: number;
  peakDay: DailyChartPoint;
  selectedWorkspaceLabel: string;
  selectedWorkspaceScopeDetail: string;
  topSessionChartData: TopSessionChartPoint[];
};

const ZERO_USAGE_TOTALS: CodexOverview["totals"] = {
  inputTokens: 0,
  cachedInputTokens: 0,
  outputTokens: 0,
  reasoningOutputTokens: 0,
  totalTokens: 0,
};

function addUsageTotals(
  left: CodexOverview["totals"],
  right: CodexSessionSummary["totalUsage"] | CodexSessionSummary["lastUsage"],
) {
  if (!right) {
    return left;
  }

  return {
    inputTokens: left.inputTokens + right.inputTokens,
    cachedInputTokens: left.cachedInputTokens + right.cachedInputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
    reasoningOutputTokens:
      left.reasoningOutputTokens + right.reasoningOutputTokens,
    totalTokens: left.totalTokens + right.totalTokens,
  };
}

function getDailyWorkspaceValue(record: DailyUsageSummary) {
  return record.cwd ?? record.filePath ?? "";
}

function getUsagePeriodStartDate(todayKey: string, period: UsagePeriod) {
  if (period === "all") {
    return null;
  }

  const dayCount = period === "30d" ? 30 : 7;
  return getDateWindowKeys(todayKey, dayCount)[0] ?? todayKey;
}

export function filterDailyUsageByPeriod(
  records: DailyUsageSummary[],
  todayKey: string,
  period: UsagePeriod,
) {
  const startDate = getUsagePeriodStartDate(todayKey, period);

  if (!startDate) {
    return records;
  }

  return records.filter(
    (record) => record.date >= startDate && record.date <= todayKey,
  );
}

function createEmptyDailyUsagePoint(todayKey: string): DailyChartPoint {
  return {
    date: todayKey,
    label: formatShortDateKey(todayKey),
    dailyTokens: 0,
    totalTokens: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningOutputTokens: 0,
  };
}

export function aggregateDailyUsageForPeriod(
  records: DailyUsageSummary[],
  todayKey: string,
  period: UsagePeriod,
): DailyChartPoint[] {
  const usageByDate = new Map<string, CodexOverview["totals"]>();

  records.forEach((record) => {
    usageByDate.set(
      record.date,
      addUsageTotals(usageByDate.get(record.date) ?? ZERO_USAGE_TOTALS, record.usage),
    );
  });

  const dateKeys =
    period === "all"
      ? Array.from(usageByDate.keys()).sort()
      : getDateWindowKeys(todayKey, period === "30d" ? 30 : 7);

  return dateKeys.map((date) => ({
    date,
    label: formatShortDateKey(date),
    dailyTokens: usageByDate.get(date)?.totalTokens ?? 0,
    totalTokens: usageByDate.get(date)?.totalTokens ?? 0,
    inputTokens: usageByDate.get(date)?.inputTokens ?? 0,
    cachedInputTokens: usageByDate.get(date)?.cachedInputTokens ?? 0,
    outputTokens: usageByDate.get(date)?.outputTokens ?? 0,
    reasoningOutputTokens: usageByDate.get(date)?.reasoningOutputTokens ?? 0,
  }));
}

export function aggregateWorkspaceUsage(records: DailyUsageSummary[]): WorkspaceUsageSummary[] {
  const usageByWorkspace = new Map<
    string,
    Omit<WorkspaceUsageSummary, "value">
  >();

  records.forEach((record) => {
    const workspaceValue = getDailyWorkspaceValue(record);
    const key = workspaceValue || "unknown";
    const existing = usageByWorkspace.get(key);

    if (existing) {
      usageByWorkspace.set(key, {
        ...existing,
        sessionCount: existing.sessionCount + record.sessionCount,
        usage: addUsageTotals(existing.usage, record.usage),
      });
      return;
    }

    usageByWorkspace.set(key, {
      label: workspaceValue ? getWorkspaceLabel(workspaceValue) : "Unknown",
      sessionCount: record.sessionCount,
      usage: addUsageTotals(ZERO_USAGE_TOTALS, record.usage),
    });
  });

  return Array.from(usageByWorkspace.entries())
    .map(([value, summary]) => ({ value, ...summary }))
    .sort((left, right) => right.usage.totalTokens - left.usage.totalTokens);
}

function getPeakDay(chartData: DailyChartPoint[], todayKey: string) {
  return chartData.reduce(
    (peak, record) => (record.totalTokens > peak.totalTokens ? record : peak),
    chartData[0] ?? createEmptyDailyUsagePoint(todayKey),
  );
}

export function buildScopedUsageMetrics({
  sessions,
  dailyUsageRecords,
  workspaceSummaries,
  selectedWorkspace,
  todayKey,
}: {
  sessions: CodexSessionSummary[];
  dailyUsageRecords: DailyUsageSummary[];
  workspaceSummaries: WorkspaceScopeSummary[];
  selectedWorkspace: string;
  todayKey: string;
}): ScopedUsageMetrics {
  const allWorkspaces = selectedWorkspace === ALL_WORKSPACES_VALUE;
  const filteredSessions = allWorkspaces
    ? sessions
    : sessions.filter((session) => getWorkspaceValue(session) === selectedWorkspace);
  const filteredDailyUsageRecords = allWorkspaces
    ? dailyUsageRecords
    : dailyUsageRecords.filter((record) => getDailyWorkspaceValue(record) === selectedWorkspace);

  const dailyChartData = aggregateDailyUsageForPeriod(filteredDailyUsageRecords, todayKey, "7d");
  const todayDailyUsage = dailyChartData.at(-1) ?? createEmptyDailyUsagePoint(todayKey);
  const sevenDayTotal = dailyChartData.reduce(
    (total, record) => total + record.totalTokens,
    0,
  );
  const selectedWorkspaceSummary = allWorkspaces
    ? null
    : workspaceSummaries.find((summary) => summary.value === selectedWorkspace) ?? null;
  const selectedWorkspaceLabel = allWorkspaces
    ? "All workspaces"
    : selectedWorkspaceSummary?.label ?? "Workspace";
  const selectedWorkspaceScopeDetail =
    selectedWorkspaceSummary === null
      ? `${workspaceSummaries.length} workspace${workspaceSummaries.length === 1 ? "" : "s"}`
      : `${selectedWorkspaceSummary.label} · ${selectedWorkspaceSummary.sessionCount} session${selectedWorkspaceSummary.sessionCount === 1 ? "" : "s"}`;

  const topSessionChartData = [...filteredSessions]
    .sort(
      (left, right) =>
        (right.totalUsage?.totalTokens ?? 0) -
        (left.totalUsage?.totalTokens ?? 0),
    )
    .slice(0, 8)
    .reverse()
    .map((session) => {
      const totalTokens = session.totalUsage?.totalTokens ?? 0;
      const lastTurnTokens = session.lastUsage?.totalTokens ?? 0;

      return {
        label: getWorkspaceLabel(getWorkspaceValue(session)),
        totalTokens,
        lastTurnTokens,
        lastTurnShare: totalTokens > 0 ? (lastTurnTokens / totalTokens) * 100 : 0,
      };
    });

  return {
    filteredSessions,
    latest: filteredSessions[0] ?? null,
    filteredDailyUsageRecords,
    dailyChartData,
    todayDailyUsage,
    todayUsage: todayDailyUsage.totalTokens,
    sevenDayTotal,
    dailyAverage: Math.round(sevenDayTotal / dailyChartData.length),
    peakDay: getPeakDay(dailyChartData, todayKey),
    selectedWorkspaceLabel,
    selectedWorkspaceScopeDetail,
    topSessionChartData,
  };
}

export function buildUsagePeriodMetrics(
  filteredDailyUsageRecords: DailyUsageSummary[],
  todayKey: string,
  usagePeriod: UsagePeriod,
) {
  const usagePeriodRecords = filterDailyUsageByPeriod(filteredDailyUsageRecords, todayKey, usagePeriod);
  const usageChartData = aggregateDailyUsageForPeriod(usagePeriodRecords, todayKey, usagePeriod);
  const usagePeriodTotals = usagePeriodRecords.reduce(
    (acc, record) => addUsageTotals(acc, record.usage),
    ZERO_USAGE_TOTALS,
  );
  const usageActiveDays = new Set(
    usagePeriodRecords
      .filter((record) => record.usage.totalTokens > 0)
      .map((record) => record.date),
  ).size;

  return {
    usageChartData,
    usagePeriodTotals,
    usageActiveDays,
    usagePeriodAverage: Math.round(usagePeriodTotals.totalTokens / Math.max(usageActiveDays, 1)),
    usagePeakDay: getPeakDay(usageChartData, todayKey),
    workspaceUsageRanking: aggregateWorkspaceUsage(usagePeriodRecords),
  };
}
