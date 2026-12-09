import type {
  DailyUsageSummary,
  ProviderId,
  RateLimitGroup,
  SessionSummary,
  UsageOverview,
  UsageTotals,
} from "./models.js";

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

function dailyUsageKey(record: Pick<DailyUsageSummary, "date" | "cwd" | "filePath" | "provider">) {
  return JSON.stringify([record.date, record.cwd, record.cwd === null ? record.filePath : null, record.provider]);
}

export function addDailyUsage(
  dailyUsageByKey: Map<string, DailyUsageSummary>,
  options: {
    provider: ProviderId;
    date: string;
    cwd: string | null;
    filePath: string;
    model: string | null;
    usage: UsageTotals;
  },
) {
  const key = dailyUsageKey(options);
  const existing = dailyUsageByKey.get(key);

  const model = options.model || "Unknown";
  if (existing) {
    const tokens = existing.modelTokens ??= Object.create(null);
    tokens[model] = (tokens[model] ?? 0) + options.usage.totalTokens;
    existing.usage = addUsage(existing.usage, options.usage);
    return;
  }

  dailyUsageByKey.set(key, {
    provider: options.provider,
    date: options.date,
    cwd: options.cwd,
    filePath: options.cwd ? null : options.filePath,
    modelTokens: Object.assign(Object.create(null), { [model]: options.usage.totalTokens }),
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
    const key = dailyUsageKey(record);
    const existing = dailyUsageByKey.get(key);

    if (existing) {
      const tokens = existing.modelTokens ??= Object.create(null);
      for (const [model, value] of Object.entries(record.modelTokens ?? {})) {
        tokens[model] = (tokens[model] ?? 0) + value;
      }
      existing.sessionCount += record.sessionCount;
      existing.usage = addUsage(existing.usage, record.usage);
      return;
    }

    dailyUsageByKey.set(key, {
      ...record,
      modelTokens: Object.assign(Object.create(null), record.modelTokens),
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

export function mergeProviderOverviews(
  overviews: Array<{
    provider: ProviderId;
    sessionsDir: string;
    rateLimitGroups?: RateLimitGroup[];
    sessions: SessionSummary[];
    dailyUsage: DailyUsageSummary[];
  }>,
  limit: number,
): UsageOverview {
  const combinedSessions = overviews.flatMap((overview) => overview.sessions)
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
  const latestRateLimitSession = combinedSessions.find((s) => s.primaryRateLimit || s.secondaryRateLimit) ?? null;
  const rateLimitGroups = overviews.flatMap((overview) => overview.rateLimitGroups ?? []);
  const sessions = combinedSessions.slice(0, limit);
  const dailyUsage = aggregateDailyUsage(overviews.flatMap((overview) => overview.dailyUsage));

  return {
    provider: "all",
    rateLimitGroups,
    latestRateLimitSession,
    capabilities: {
      rateLimits: rateLimitGroups.length > 0 || latestRateLimitSession !== null,
      reasoningTokens: true,
    },
    generatedAt: new Date().toISOString(),
    sessionsDir: overviews.map((overview) => overview.sessionsDir).join(", "),
    ...summariseUsageSessions(sessions, dailyUsage),
  };
}
