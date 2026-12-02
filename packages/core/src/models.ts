export type ProviderId = "codex" | "antigravity";

export type ProviderCapabilities = {
  rateLimits: boolean;
  reasoningTokens: boolean;
};

export const PROVIDER_CAPABILITIES: Record<ProviderId, ProviderCapabilities> = {
  codex: { rateLimits: true, reasoningTokens: true },
  antigravity: { rateLimits: false, reasoningTokens: false },
};

export function isProviderId(value: string): value is ProviderId {
  return value === "codex" || value === "antigravity";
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
};

export type SessionSummary = {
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
  date: string;
  cwd: string | null;
  filePath: string | null;
  sessionCount: number;
  usage: UsageTotals;
};

export type UsageOverview = {
  provider: ProviderId;
  capabilities: ProviderCapabilities;
  generatedAt: string;
  sessionsDir: string;
  latestSession: SessionSummary | null;
  sessions: SessionSummary[];
  dailyUsage: DailyUsageSummary[];
  totals: UsageTotals;
  lastTurnTotals: UsageTotals;
};
