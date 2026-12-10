export type ProviderId = "codex" | "antigravity";
export type ProviderScope = "all" | ProviderId;

export type ProviderCapabilities = {
  rateLimits: boolean;
  reasoningTokens: boolean;
};

export const PROVIDER_CAPABILITIES: Record<ProviderId, ProviderCapabilities> = {
  codex: { rateLimits: true, reasoningTokens: true },
  antigravity: { rateLimits: true, reasoningTokens: false },
};

export function isProviderId(value: string): value is ProviderId {
  return value === "codex" || value === "antigravity";
}

export function isProviderScope(value: string): value is ProviderScope {
  return value === "all" || isProviderId(value);
}

export type UsageTotals = {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningOutputTokens: number;
  totalTokens: number;
};

export type RateLimitSnapshot = {
  usedPercent: number;
  windowMinutes: number | null;
  resetsAt: string | null;
  disabled?: boolean;
};

export type RateLimitGroup = {
  provider: ProviderId;
  id: string;
  label: string;
  fiveHour: RateLimitSnapshot | null;
  weekly: RateLimitSnapshot | null;
};

export type SessionSummary = {
  provider: ProviderId;
  id: string;
  filePath: string;
  fileName: string;
  model: string | null;
  effort: string | null;
  cwd: string | null;
  updatedAt: string;
  totalUsage: UsageTotals | null;
  lastUsage: UsageTotals | null;
  primaryRateLimit: RateLimitSnapshot | null;
  secondaryRateLimit: RateLimitSnapshot | null;
  status: "active" | "idle";
};

export type DailyUsageSummary = {
  provider: ProviderId;
  date: string;
  cwd: string | null;
  filePath: string | null;
  sessionCount: number;
  modelTokens?: Record<string, number>;
  usage: UsageTotals;
};

export type UsageOverview = {
  provider: ProviderScope;
  capabilities: ProviderCapabilities;
  generatedAt: string;
  sessionsDir: string;
  rateLimitGroups?: RateLimitGroup[];
  latestRateLimitSession?: SessionSummary | null;
  latestSession: SessionSummary | null;
  sessions: SessionSummary[];
  dailyUsage: DailyUsageSummary[];
  totals: UsageTotals;
  lastTurnTotals: UsageTotals;
};
