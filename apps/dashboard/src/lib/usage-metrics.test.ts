import { PROVIDER_CAPABILITIES, type DailyUsageSummary } from "@tokenmeter/core";
import { describe, expect, it } from "vitest";

import {
  aggregateWorkspaceUsage,
  buildScopedUsageMetrics,
  buildUsagePeriodMetrics,
  filterDailyUsageByPeriod,
  formatCompactTokenNumber,
  formatRateLimitRemainingPercent,
  formatRateLimitUsedPercent,
  getProviderLabel,
} from "@/lib/usage-metrics";
import { ALL_WORKSPACES_VALUE } from "@/lib/workspace-scope";

const todayKey = "2026-03-22";

function dailyUsage(date: string, totalTokens: number, cwd: string | null = "/work/alpha"): DailyUsageSummary {
  return {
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

  it("labels Codex and Antigravity providers", () => {
    expect(getProviderLabel("codex")).toBe("Codex");
    expect(getProviderLabel("antigravity")).toBe("Antigravity");
    expect(getProviderLabel(undefined)).toBe("Codex");
  });

  it("preserves Codex percentages and displays N/A when limits are unavailable", () => {
    const { codex, antigravity } = PROVIDER_CAPABILITIES;
    expect(formatRateLimitUsedPercent(codex, 25.5)).toBe("26%");
    expect(formatRateLimitRemainingPercent(codex, 25.5)).toBe("74%");
    expect(formatRateLimitUsedPercent(codex, undefined)).toBe("0%");
    expect(formatRateLimitRemainingPercent(codex, null)).toBe("100%");
    expect(formatRateLimitRemainingPercent(codex, 125)).toBe("0%");
    expect(formatRateLimitUsedPercent(antigravity, 25.5)).toBe("N/A");
    expect(formatRateLimitRemainingPercent(antigravity, undefined)).toBe("N/A");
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
});
