import type { DailyUsageSummary, SessionSummary } from "@tokenmeter/core";
import { describe, expect, it } from "vitest";

import {
  aggregateProviderUsage,
  aggregateWorkspaceUsage,
  buildScopedUsageMetrics,
  buildUsagePeriodMetrics,
  filterDailyUsageByPeriod,
  formatCompactTokenNumber,
  formatPercent,
  formatRateLimitRemainingPercent,
  formatResetCountdown,
  getProviderLabel,
} from "@/lib/usage-metrics";
import { ALL_WORKSPACES_VALUE, buildWorkspaceScopeSummaries } from "@/lib/workspace-scope";

const todayKey = "2026-03-22";

function dailyUsage(date: string, totalTokens: number, cwd: string | null = "/work/alpha"): DailyUsageSummary {
  return {
    provider: "codex",
    date,
    cwd,
    filePath: null,
    sessionCount: 1,
    usage: {
      inputTokens: totalTokens,
      cachedInputTokens: 0,
      outputTokens: 0,
      reasoningOutputTokens: 0,
      totalTokens,
    },
  };
}

describe("usage metrics", () => {
  it("includes both rolling window boundaries and keeps all records for All", () => {
    const records = [
      dailyUsage("2026-02-20", 30),
      dailyUsage("2026-02-21", 40),
      dailyUsage("2026-03-15", 50),
      dailyUsage("2026-03-16", 60),
      dailyUsage(todayKey, 80),
      dailyUsage("2026-03-23", 100),
    ];

    expect(filterDailyUsageByPeriod(records, todayKey, "7d")).toEqual(records.slice(3, 5));
    expect(filterDailyUsageByPeriod(records, todayKey, "30d")).toEqual(records.slice(1, 5));
    expect(filterDailyUsageByPeriod(records, todayKey, "all")).toEqual(records);
  });

  it("groups same-day records, zero-fills the window, and averages only active days", () => {
    const records = [dailyUsage(todayKey, 80), dailyUsage(todayKey, 20), dailyUsage("2026-03-16", 50)];
    const metrics = buildUsagePeriodMetrics(records, todayKey, "7d");

    expect(metrics.usageChartData.map(({ date, totalTokens }) => [date, totalTokens])).toEqual([
      ["2026-03-16", 50],
      ["2026-03-17", 0],
      ["2026-03-18", 0],
      ["2026-03-19", 0],
      ["2026-03-20", 0],
      ["2026-03-21", 0],
      [todayKey, 100],
    ]);
    expect(metrics.usagePeriodTotals.totalTokens).toBe(150);
    expect(metrics.usageActiveDays).toBe(2);
    expect(metrics.usagePeriodAverage).toBe(75);
    expect(metrics.usagePeakDay.date).toBe(todayKey);
  });

  it("ranks workspaces by cumulative tokens and keeps file path and unknown fallbacks", () => {
    const records = [
      dailyUsage(todayKey, 80, "/work/beta"),
      dailyUsage(todayKey, 60),
      dailyUsage("2026-03-21", 50),
      { ...dailyUsage(todayKey, 40, null), filePath: "/logs/session.jsonl" },
      dailyUsage(todayKey, 10, null),
    ];

    expect(aggregateWorkspaceUsage(records).map(({ label, sessionCount, usage }) =>
      [label, sessionCount, usage.totalTokens],
    )).toEqual([
      ["work/alpha", 2, 110],
      ["work/beta", 1, 80],
      ["logs/session.jsonl", 1, 40],
      ["Unknown", 1, 10],
    ]);
  });

  it("ranks provider totals and session counts while combining shared workspaces and days", () => {
    const records: DailyUsageSummary[] = [
      dailyUsage(todayKey, 60),
      { ...dailyUsage(todayKey, 120), provider: "antigravity", sessionCount: 3 },
      dailyUsage("2026-03-21", 20),
      { ...dailyUsage("2026-03-01", 200), provider: "antigravity" },
    ];
    const recent = buildUsagePeriodMetrics(records, todayKey, "7d", "all");

    expect(recent.providerUsageRanking).toEqual(aggregateProviderUsage(records.slice(0, 3)));
    expect(recent.providerUsageRanking).toMatchObject([
      { provider: "antigravity", label: "Antigravity", sessionCount: 3, usage: { totalTokens: 120 } },
      { provider: "codex", label: "Codex", sessionCount: 2, usage: { totalTokens: 80 } },
    ]);
    expect(recent.workspaceUsageRanking).toMatchObject([
      { value: "/work/alpha", sessionCount: 5, usage: { totalTokens: 200 } },
    ]);
    expect(recent.usageChartData.at(-1)?.totalTokens).toBe(180);
    expect(buildUsagePeriodMetrics(records, todayKey, "30d", "all").providerUsageRanking[0])
      .toMatchObject({ provider: "antigravity", sessionCount: 4, usage: { totalTokens: 320 } });
  });

  it("finds the latest rate-limit snapshot within the selected workspace", () => {
    const newest: SessionSummary = {
      id: "shared",
      provider: "antigravity",
      cwd: "/work/alpha",
      filePath: "/logs/antigravity.jsonl",
      fileName: "antigravity.jsonl",
      updatedAt: `${todayKey}T10:00:00Z`,
      status: "active",
      model: null,
      effort: null,
      totalUsage: null,
      lastUsage: null,
      primaryRateLimit: null,
      secondaryRateLimit: null,
    };
    const otherWorkspace: SessionSummary = {
      ...newest,
      cwd: "/work/beta",
      updatedAt: `${todayKey}T09:00:00Z`,
    };
    const codex: SessionSummary = {
      ...newest,
      provider: "codex",
      filePath: "/logs/codex.jsonl",
      updatedAt: `${todayKey}T08:00:00Z`,
      secondaryRateLimit: { usedPercent: 0, windowMinutes: 10080, resetsAt: null },
    };
    const sessions = [newest, otherWorkspace, codex];
    const workspaceSummaries = buildWorkspaceScopeSummaries(sessions);
    expect(workspaceSummaries.map(({ value, sessionCount }) => [value, sessionCount]))
      .toEqual([["/work/alpha", 2], ["/work/beta", 1]]);

    const scope = (selectedWorkspace: string) => buildScopedUsageMetrics({
      sessions,
      dailyUsageRecords: [],
      workspaceSummaries,
      selectedWorkspace,
      todayKey,
    });
    const shared = scope("/work/alpha");
    expect(shared.latest).toBe(newest);
    expect(shared.latestRateLimitSession).toBe(codex);
    expect(formatRateLimitRemainingPercent(shared.latestRateLimitSession?.primaryRateLimit?.usedPercent))
      .toBe("N/A");
    expect(formatRateLimitRemainingPercent(shared.latestRateLimitSession?.secondaryRateLimit?.usedPercent))
      .toBe("100%");
    expect(scope("/work/beta").latestRateLimitSession).toBe(otherWorkspace);
  });

  it("preserves rolling buckets and All fallbacks for empty inputs", () => {
    const scope = buildScopedUsageMetrics({
      sessions: [],
      dailyUsageRecords: [],
      workspaceSummaries: [],
      selectedWorkspace: ALL_WORKSPACES_VALUE,
      todayKey,
    });
    expect(scope.dailyChartData).toHaveLength(7);
    expect(scope.todayDailyUsage).toMatchObject({ date: todayKey, totalTokens: 0 });
    expect(scope.peakDay).toMatchObject({ date: "2026-03-16", totalTokens: 0 });
    expect(scope.latest).toBeNull();
    expect(scope.topSessionChartData).toEqual([]);

    expect(buildUsagePeriodMetrics([], todayKey, "all")).toMatchObject({
      usageChartData: [],
      usagePeriodTotals: { totalTokens: 0 },
      usageActiveDays: 0,
      usagePeriodAverage: 0,
      usagePeakDay: { date: todayKey, totalTokens: 0 },
      workspaceUsageRanking: [],
    });
  });

  it("labels All, Codex, and Antigravity provider scopes", () => {
    expect(getProviderLabel("all")).toBe("All");
    expect(getProviderLabel("codex")).toBe("Codex");
    expect(getProviderLabel("antigravity")).toBe("Antigravity");
    expect(getProviderLabel(undefined)).toBe("Codex");
  });

  it("preserves Codex percentages and displays N/A when limits are unavailable", () => {
    expect(formatPercent(25.5)).toBe("26%");
    expect(formatRateLimitRemainingPercent(25.5)).toBe("74%");
    expect(formatRateLimitRemainingPercent(0)).toBe("100%");
    expect(formatRateLimitRemainingPercent(125)).toBe("0%");
    expect(formatRateLimitRemainingPercent(null)).toBe("N/A");
    expect(formatRateLimitRemainingPercent(undefined)).toBe("N/A");
  });

  it.each([
    [undefined, "0"],
    [999, "999"],
    [1_250, "1.3K"],
    [10_000, "10K"],
    [2_500_000, "2.5M"],
    [10_000_000, "10M"],
    [-10_000, "-10.0K"],
  ])("formats %s tokens as %s", (tokens, label) => {
    expect(formatCompactTokenNumber(tokens)).toBe(label);
  });

  it("formats reset countdowns in Korean with day/hour and hour/minute transitions", () => {
    const nowMs = Date.parse("2026-12-11T00:00:00Z");
    expect(formatResetCountdown("2026-12-13T05:30:00Z", nowMs)).toBe("2일 5시간 후 초기화");
    expect(formatResetCountdown("2026-12-13T00:00:00Z", nowMs)).toBe("2일 후 초기화");
    expect(formatResetCountdown("2026-12-11T03:20:00Z", nowMs)).toBe("3시간 20분 후 초기화");
    expect(formatResetCountdown("2026-12-11T03:00:00Z", nowMs)).toBe("3시간 후 초기화");
    expect(formatResetCountdown("2026-12-11T00:45:00Z", nowMs)).toBe("45분 후 초기화");
    expect(formatResetCountdown("2026-12-11T00:00:30Z", nowMs)).toBe("1분 미만 후 초기화");
    expect(formatResetCountdown("2026-12-10T23:59:00Z", nowMs)).toBe("초기화됨");
    expect(formatResetCountdown(null, nowMs)).toBeNull();
    expect(formatResetCountdown("invalid", nowMs)).toBeNull();
  });
});
