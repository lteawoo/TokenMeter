import type { DailyUsageSummary, SessionSummary, UsageTotals } from "./models.js";

export const ZERO_USAGE: UsageTotals = {
  inputTokens: 0,
  cachedInputTokens: 0,
  outputTokens: 0,
  reasoningOutputTokens: 0,
  totalTokens: 0,
};

export function toUsageNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

export function formatLocalDateKey(value: Date) {
  const year = value.getFullYear();
  const month = `${value.getMonth() + 1}`.padStart(2, "0");
  const day = `${value.getDate()}`.padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function dailyUsageKey(date: string, cwd: string | null, filePath: string) {
  return `${date}\u0000${cwd ?? filePath}`;
}

export function addDailyUsage(
  dailyUsageByKey: Map<string, DailyUsageSummary>,
  options: {
    date: string;
    cwd: string | null;
    filePath: string;
    usage: UsageTotals;
  },
) {
  const key = dailyUsageKey(options.date, options.cwd, options.filePath);
  const existing = dailyUsageByKey.get(key);

  if (existing) {
    existing.usage = addUsage(existing.usage, options.usage);
    return;
  }

  dailyUsageByKey.set(key, {
    date: options.date,
    cwd: options.cwd,
    filePath: options.cwd ? null : options.filePath,
    sessionCount: 1,
    usage: { ...options.usage },
  });
}

export function addUsage(left: UsageTotals, right: UsageTotals | null): UsageTotals {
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

export function aggregateDailyUsage(records: DailyUsageSummary[]): DailyUsageSummary[] {
  const dailyUsageByKey = new Map<string, DailyUsageSummary>();

  records.forEach((record) => {
    const key = dailyUsageKey(record.date, record.cwd, record.filePath ?? "");
    const existing = dailyUsageByKey.get(key);

    if (existing) {
      existing.sessionCount += record.sessionCount;
      existing.usage = addUsage(existing.usage, record.usage);
      return;
    }

    dailyUsageByKey.set(key, {
      ...record,
      usage: { ...record.usage },
    });
  });

  return Array.from(dailyUsageByKey.values()).sort((left, right) => {
    const dateComparison = left.date.localeCompare(right.date);
    if (dateComparison !== 0) {
      return dateComparison;
    }

    return (left.cwd ?? left.filePath ?? "").localeCompare(
      right.cwd ?? right.filePath ?? "",
    );
  });
}

export function summariseUsageSessions(
  sessions: SessionSummary[],
  dailyUsage: DailyUsageSummary[] = [],
) {
  return {
    latestSession: sessions[0] ?? null,
    sessions,
    dailyUsage,
    totals: sessions.reduce(
      (acc, session) => addUsage(acc, session.totalUsage),
      ZERO_USAGE,
    ),
    lastTurnTotals: sessions.reduce(
      (acc, session) => addUsage(acc, session.lastUsage),
      ZERO_USAGE,
    ),
  };
}
