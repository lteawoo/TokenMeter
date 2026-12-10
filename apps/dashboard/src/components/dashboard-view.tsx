import type { ComponentProps, ReactNode } from "react";
import {
  Activity,
  RefreshCw,
  Settings,
} from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { PlanLimitsSection } from "@/components/plan-limits-section";
import { ProviderIcon } from "@/components/provider-icon";
import { ToolComparison } from "@/components/tool-comparison";
import { ReleaseStatusBadge } from "@/components/update-action-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ProviderSwitcher } from "@/components/provider-switcher";
import { WorkspaceSelector } from "@/components/workspace-scope-selectors";
import type { useTokenMeterRuntime } from "@/hooks/use-tokenmeter-runtime";
import {
  type buildUsagePeriodMetrics,
  formatCompactTokenNumber,
  formatModelLabel,
  formatNumber,
  formatRateLimitSnapshotValue,
  formatSharePercent,
  formatTime,
  getProviderLabel,
  USAGE_PERIOD_OPTIONS,
  type ScopedUsageMetrics,
  type UsagePeriod,
} from "@/lib/usage-metrics";
import { getWorkspaceLabel, getWorkspaceValue } from "@/lib/workspace-scope";

const CHART_CONFIG = {
  totalTokens: {
    label: "Session Total",
    color: "var(--chart-1)",
  },
  inputTokens: {
    label: "Input",
    color: "var(--chart-1)",
  },
  cachedInputTokens: {
    label: "Cached Input",
    color: "var(--chart-2)",
  },
  outputTokens: {
    label: "Output",
    color: "var(--chart-3)",
  },
  reasoningOutputTokens: {
    label: "Reasoning Output",
    color: "var(--chart-4)",
  },
} satisfies ChartConfig;

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="currentColor"
      viewBox="0 0 19 19"
    >
      <path
        clipRule="evenodd"
        d="M9.356 1.85C5.05 1.85 1.57 5.356 1.57 9.694a7.84 7.84 0 0 0 5.324 7.44c.387.079.528-.168.528-.376 0-.182-.013-.805-.013-1.454-2.165.467-2.616-.935-2.616-.935-.349-.91-.864-1.143-.864-1.143-.71-.48.051-.48.051-.48.787.051 1.2.805 1.2.805.695 1.194 1.817.857 2.268.649.064-.507.27-.857.49-1.052-1.728-.182-3.545-.857-3.545-3.87 0-.857.31-1.558.8-2.104-.078-.195-.349-1 .077-2.078 0 0 .657-.208 2.14.805a7.5 7.5 0 0 1 1.946-.26c.657 0 1.328.092 1.946.26 1.483-1.013 2.14-.805 2.14-.805.426 1.078.155 1.883.078 2.078.502.546.799 1.247.799 2.104 0 3.013-1.818 3.675-3.558 3.87.284.247.528.714.528 1.454 0 1.052-.012 1.896-.012 2.156 0 .208.142.455.528.377a7.84 7.84 0 0 0 5.324-7.441c.013-4.338-3.48-7.844-7.773-7.844"
        fillRule="evenodd"
      />
    </svg>
  );
}

type DashboardViewProps = {
  runtime: Pick<
    ReturnType<typeof useTokenMeterRuntime>,
    | "overview"
    | "loading"
    | "error"
    | "refreshControlPending"
    | "triggerManualOverviewRefresh"
    | "openSettings"
    | "appUpdateState"
    | "handleOpenRepository"
  >;
  metrics: ScopedUsageMetrics;
  providerSwitcher: ComponentProps<typeof ProviderSwitcher>;
  workspaceSelector: ComponentProps<typeof WorkspaceSelector>;
  usagePeriod: UsagePeriod;
  usageMetrics: ReturnType<typeof buildUsagePeriodMetrics>;
  onUsagePeriodChange: (period: UsagePeriod) => void;
  settingsSheet: ReactNode;
};

export function DashboardView({
  runtime,
  metrics,
  providerSwitcher,
  workspaceSelector,
  usagePeriod,
  usageMetrics,
  onUsagePeriodChange,
  settingsSheet,
}: DashboardViewProps) {
  const {
    overview,
    loading,
    error,
    refreshControlPending,
    triggerManualOverviewRefresh,
    openSettings,
    appUpdateState,
    handleOpenRepository,
  } = runtime;
  const {
    filteredSessions,
    rateLimitGroups,
    topSessionChartData,
  } = metrics;
  const {
    usageChartData,
    usagePeriodTotals,
    usageActiveDays,
    usagePeriodAverage,
    usagePeakDay,
    workspaceUsageRanking,
    providerUsageRanking,
  } = usageMetrics;
  const { activeProvider } = providerSwitcher;

  const isAll = overview?.provider === "all";
  const sessionLimitColumns = ([
    { key: "primaryRateLimit", label: "5h left" },
    { key: "secondaryRateLimit", label: "Week left" },
  ] as const).filter(({ key }) => filteredSessions.some((session) => session[key]));

  return (
    <TooltipProvider delayDuration={120}>
      <main
        className="min-h-screen bg-background px-4 py-4 md:px-8 md:py-6"
      >
        <div className="relative mx-auto flex w-full max-w-7xl flex-col gap-6">
          <header className="mb-3 flex flex-wrap items-center gap-3 border-b pb-3">
            <img alt="" className="size-7" src="/logo-icon.png" />
            <h1 className="mr-auto text-lg font-semibold">TokenMeter</h1>
            <ReleaseStatusBadge state={appUpdateState} />
            <ProviderSwitcher {...providerSwitcher} />
            {workspaceSelector.summaries.length > 0 && <WorkspaceSelector {...workspaceSelector} />}
            <Button aria-label="Refresh" variant="ghost" size="icon" disabled={refreshControlPending} onClick={() => void triggerManualOverviewRefresh()}><RefreshCw /></Button>
            <Button aria-label="Settings" variant="ghost" size="icon" onClick={openSettings}><Settings /></Button>
            <Button aria-label="Open GitHub repository" variant="ghost" size="icon" onClick={() => void handleOpenRepository()}><GitHubIcon className="size-4" /></Button>
          </header>
          {loading && !overview && <p role="status" className="text-sm text-muted-foreground">Loading usage…</p>}
          {error ? (
            <section role="alert">
              <div className="flex items-center gap-3 p-4 text-sm text-destructive">
                <Activity className="size-4" />
                {error}
              </div>
            </section>
          ) : null}

          <Tabs defaultValue="overview" className="space-y-4">
            <TabsList className="w-full justify-start overflow-x-auto overflow-y-hidden">
              <TabsTrigger value="overview" className="font-mono">
                Overview
              </TabsTrigger>
              <TabsTrigger value="usage" className="font-mono">
                Usage
              </TabsTrigger>
              <TabsTrigger value="sessions" className="font-mono">
                Sessions
              </TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
                <div className="flex flex-wrap items-center gap-6">
                  {[
                    ["Total tokens", formatNumber(usagePeriodTotals.totalTokens)],
                    usagePeriod === "all"
                      ? ["Avg / active day", formatNumber(usagePeriodAverage)]
                      : ["Daily average", formatNumber(Math.round(usagePeriodTotals.totalTokens / Math.max(usageChartData.length, 1)))],
                    ["Peak day", formatNumber(usagePeakDay.totalTokens)],
                  ].map(([label, value]) => <div key={label}>
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <strong className="font-mono text-xl">{value}</strong>
                  </div>)}
                </div>
                <div className="flex gap-1" aria-label="Usage period" role="group">
                  {USAGE_PERIOD_OPTIONS.map(option => <Button key={option.value} size="sm"
                    aria-pressed={usagePeriod === option.value} variant={usagePeriod === option.value ? "secondary" : "ghost"}
                    onClick={() => onUsagePeriodChange(option.value)}>{option.label}</Button>)}
                </div>
              </div>
              <PlanLimitsSection groups={rateLimitGroups} />
              <ToolComparison key={JSON.stringify([activeProvider, workspaceSelector.selectedValue, usagePeriod])}
                days={usageChartData} records={metrics.filteredDailyUsageRecords} scope={overview?.provider ?? activeProvider}
                periodLabel={usagePeriod === "all" ? "All dates" : usagePeriod === "7d" ? "Last 7 days" : "Last 30 days"} />
              <section aria-label="Recent sessions" className="border-t pt-3">
                <h2 className="mb-2 font-semibold">Recent sessions</h2>
                {filteredSessions.length ? <Table>
                  <TableHeader><TableRow>
                    {["Workspace", "Model", "Updated", "Tokens"].map(label =>
                      <TableHead className="last:text-right" key={label}>{label}</TableHead>)}
                  </TableRow></TableHeader>
                  <TableBody>{filteredSessions.slice(0, 3).map(session =>
                    <TableRow key={JSON.stringify([session.provider, session.filePath])}>
                      <TableCell title={getWorkspaceValue(session)}>{getWorkspaceLabel(getWorkspaceValue(session))}</TableCell>
                      <TableCell>
                        <div className="inline-flex items-center gap-1.5">
                          {formatModelLabel(session)}
                          {isAll && (
                            <small className="inline-flex items-center gap-1 text-muted-foreground">
                              <ProviderIcon className="size-3 shrink-0" provider={session.provider} />
                              {getProviderLabel(session.provider)}
                            </small>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>{formatTime(session.updatedAt)}</TableCell>
                      <TableCell className="text-right font-mono">{formatNumber(session.totalUsage?.totalTokens)}</TableCell>
                    </TableRow>)}</TableBody>
                </Table> : <p className="text-sm text-muted-foreground">No recent session detected yet.</p>}
              </section>
            </TabsContent>

            <TabsContent value="usage" className="space-y-7">
              <section className="min-w-0">
                <header className="mb-3 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                  <div>
                    <h2 className="text-base font-semibold">
                      Usage summary
                    </h2>
                  </div>
                  <div className="flex w-fit gap-1">
                    {USAGE_PERIOD_OPTIONS.map((option) => (
                      <Button
                        className="h-8 rounded-xl px-3 font-mono text-xs"
                        key={option.value}
                        onClick={() => onUsagePeriodChange(option.value)}
                        type="button"
                        variant={usagePeriod === option.value ? "secondary" : "ghost"}
                      >
                        {option.label}
                      </Button>
                    ))}
                  </div>
                </header>
                <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                  {[
                    ["Total tokens", formatCompactTokenNumber(usagePeriodTotals.totalTokens)],
                    ["Avg / active day", formatCompactTokenNumber(usagePeriodAverage)],
                    ["Peak day", formatCompactTokenNumber(usagePeakDay.totalTokens)],
                    ["Active days", formatNumber(usageActiveDays)],
                  ].map(([label, value]) => (
                    <div className="py-1" key={label}>
                      <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                        {label}
                      </p>
                      <p className="mt-2 font-mono text-lg font-semibold text-foreground">
                        {value}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              {isAll ? (
                <section aria-labelledby="provider-mix-title">
                  <header className="mb-3">
                    <h2 className="text-base font-semibold" id="provider-mix-title">Provider mix</h2>
                  </header>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {providerUsageRanking.map(({ provider, label, usage }) => {
                      const share = usagePeriodTotals.totalTokens > 0
                        ? (usage.totalTokens / usagePeriodTotals.totalTokens) * 100
                        : 0;
                      return (
                        <div className="grid gap-2 py-1" key={provider}>
                          <div className="flex items-center justify-between gap-3">
                            <span className="inline-flex items-center gap-1.5 font-medium">
                              <ProviderIcon className="size-3.5 shrink-0" provider={provider} />
                              {label}
                            </span>
                            <span className="text-right font-mono text-sm">
                              {formatNumber(usage.totalTokens)} tokens · {formatSharePercent(share)}
                            </span>
                          </div>
                          <div
                            aria-label={`${label} token share`}
                            aria-valuenow={share}
                            className="h-1 overflow-hidden rounded-full bg-secondary"
                            role="progressbar"
                          >
                            <div
                              className={`h-full rounded-full ${provider === "codex" ? "bg-[var(--chart-1)]" : "bg-[var(--chart-2)]"}`}
                              style={{ width: `${share}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              <section className="grid gap-8 lg:grid-cols-[1.55fr_1fr]">
                <section className="min-w-0">
                  <header className="mb-3 flex flex-row items-start justify-between gap-4 space-y-0">
                    <div>
                      <h2 className="text-base font-semibold">
                        Token flow
                      </h2>
                    </div>
                    <Badge
                      variant="outline"
                      className="border-border/80 bg-background/60 font-mono text-xs"
                    >
                      {USAGE_PERIOD_OPTIONS.find((option) => option.value === usagePeriod)?.label}
                    </Badge>
                  </header>
                  <div>
                    {usageChartData.length ? (
                      <ChartContainer
                        config={CHART_CONFIG}
                        className="h-[340px] w-full"
                      >
                        <AreaChart data={usageChartData}>
                          <CartesianGrid vertical={false} />
                          <YAxis
                            axisLine={false}
                            tickLine={false}
                            tickMargin={12}
                            width={72}
                            tickFormatter={(value) =>
                              formatCompactTokenNumber(Number(value))
                            }
                          />
                          <XAxis
                            axisLine={false}
                            dataKey="label"
                            minTickGap={24}
                            tickLine={false}
                            tickMargin={12}
                          />
                          <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
                          <ChartLegend content={<ChartLegendContent />} />
                          <Area
                            dataKey="inputTokens"
                            fill="var(--color-inputTokens)"
                            fillOpacity={0.28}
                            stackId="tokens"
                            stroke="var(--color-inputTokens)"
                            strokeWidth={2}
                            type="monotone"
                          />
                          <Area
                            dataKey="cachedInputTokens"
                            fill="var(--color-cachedInputTokens)"
                            fillOpacity={0.24}
                            stackId="tokens"
                            stroke="var(--color-cachedInputTokens)"
                            strokeWidth={2}
                            type="monotone"
                          />
                          <Area
                            dataKey="outputTokens"
                            fill="var(--color-outputTokens)"
                            fillOpacity={0.3}
                            stackId="tokens"
                            stroke="var(--color-outputTokens)"
                            strokeWidth={2}
                            type="monotone"
                          />
                          <Area
                            dataKey="reasoningOutputTokens"
                            fill="var(--color-reasoningOutputTokens)"
                            fillOpacity={0.34}
                            stackId="tokens"
                            stroke="var(--color-reasoningOutputTokens)"
                            strokeWidth={2}
                            type="monotone"
                          />
                        </AreaChart>
                      </ChartContainer>
                    ) : (
                      <div className="flex h-[340px] items-center justify-center text-sm text-muted-foreground">
                        No usage data available for this period.
                      </div>
                    )}
                  </div>
                </section>

                <section className="min-w-0">
                  <header className="mb-3">
                    <h2 className="text-base font-semibold">
                      Token mix
                    </h2>
                  </header>
                  <div className="grid gap-3">
                    {[
                      ["Input", usagePeriodTotals.inputTokens],
                      ["Cached input", usagePeriodTotals.cachedInputTokens],
                      ["Output", usagePeriodTotals.outputTokens],
                      [
                        "Reasoning output",
                        usagePeriodTotals.reasoningOutputTokens,
                      ],
                    ].map(([label, value]) => (
                      <div
                        className="flex items-center justify-between py-1"
                        key={label}
                      >
                        <span className="text-sm text-muted-foreground">
                          {label}
                        </span>
                        <span className="font-mono text-base font-semibold">
                          {formatNumber(value as number | null | undefined)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              </section>

              <section className="grid gap-8 lg:grid-cols-[1fr_1.15fr]">
                <section className="min-w-0">
                  <header className="mb-3">
                    <h2 className="text-base font-semibold">
                      Workspace usage
                    </h2>
                  </header>
                  <div className="grid gap-3">
                    {workspaceUsageRanking.length ? (
                      workspaceUsageRanking.slice(0, 6).map((workspace) => {
                        const share =
                          usagePeriodTotals.totalTokens > 0
                            ? Math.round(
                                (workspace.usage.totalTokens /
                                  usagePeriodTotals.totalTokens) *
                                  100,
                              )
                            : 0;

                        return (
                          <div
                            className="grid gap-2 py-1"
                            key={workspace.value}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="truncate font-medium">
                                  {workspace.label}
                                </p>
                                <p className="font-mono text-xs text-muted-foreground">
                                  {formatNumber(workspace.sessionCount)} session
                                  {workspace.sessionCount === 1 ? "" : "s"}
                                </p>
                              </div>
                              <div className="text-right font-mono">
                                <p className="font-semibold">
                                  {formatCompactTokenNumber(workspace.usage.totalTokens)}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {share}%
                                </p>
                              </div>
                            </div>
                            <div className="h-1 overflow-hidden rounded-full bg-secondary">
                              <div
                                className="h-full rounded-full bg-accent"
                                style={{ width: `${share}%` }}
                              />
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <div className="py-8 text-center text-sm text-muted-foreground">
                        No workspace usage found.
                      </div>
                    )}
                  </div>
                </section>

                <section className="min-w-0">
                  <header className="mb-3">
                    <h2 className="text-base font-semibold">
                      Top sessions
                    </h2>
                  </header>
                  <div>
                    {topSessionChartData.length ? (
                      <ChartContainer
                        config={CHART_CONFIG}
                        className="h-[320px] w-full"
                      >
                        <BarChart data={topSessionChartData}>
                          <CartesianGrid vertical={false} />
                          <YAxis
                            axisLine={false}
                            tickLine={false}
                            tickMargin={12}
                            width={64}
                            tickFormatter={(value) =>
                              formatCompactTokenNumber(Number(value))
                            }
                          />
                          <XAxis
                            axisLine={false}
                            dataKey="label"
                            minTickGap={24}
                            tickLine={false}
                            tickMargin={12}
                          />
                          <ChartTooltip content={<ChartTooltipContent indicator="dashed" />} />
                          <Bar
                            dataKey="totalTokens"
                            fill="var(--color-totalTokens)"
                            radius={8}
                          />
                        </BarChart>
                      </ChartContainer>
                    ) : (
                      <div className="flex h-[320px] items-center justify-center text-sm text-muted-foreground">
                        No session comparison data available.
                      </div>
                    )}
                  </div>
                </section>
              </section>
            </TabsContent>

            <TabsContent value="sessions">
              <section className="min-w-0">
                <header className="mb-3 flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
                  <div>
                    <h2 className="text-base font-semibold">
                      Session ledger
                    </h2>

                  </div>
                  <Badge
                    variant="outline"
                    className="border-0 bg-transparent px-0 text-xs font-normal text-muted-foreground"
                  >
                    updated every 15 seconds
                  </Badge>
                </header>
                <div>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Workspace</TableHead>
                        <TableHead>Model</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Last turn</TableHead>
                        <TableHead className="text-right">Session total</TableHead>
                        {sessionLimitColumns.map(({ key, label }) => (
                          <TableHead key={key} className="text-right">{label}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredSessions.length ? (
                        filteredSessions.map((session) => (
                          <TableRow key={`${session.provider}:${session.id}`}>
                            <TableCell className="max-w-[18rem]">
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <div>
                                    <p className="truncate font-medium text-foreground">
                                      {getWorkspaceLabel(getWorkspaceValue(session))}
                                    </p>
                                    <p className="truncate font-mono text-xs text-muted-foreground">
                                      {getWorkspaceValue(session)}
                                    </p>
                                  </div>
                                </TooltipTrigger>
                                <TooltipContent className="max-w-sm font-mono text-xs">
                                  {getWorkspaceValue(session)}
                                </TooltipContent>
                              </Tooltip>
                            </TableCell>
                            <TableCell className="font-mono">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {formatModelLabel(session)}
                                {isAll ? (
                                  <Badge variant="outline" className="gap-1">
                                    <ProviderIcon className="size-3 shrink-0" provider={session.provider} />
                                    {getProviderLabel(session.provider)}
                                  </Badge>
                                ) : null}
                              </div>
                            </TableCell>
                            <TableCell>
                              <Badge
                                className={
                                  session.status === "active"
                                    ? "bg-accent text-accent-foreground hover:bg-accent"
                                    : "bg-secondary text-secondary-foreground"
                                }
                              >
                                {session.status}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right font-mono">
                              {formatNumber(session.lastUsage?.totalTokens)}
                            </TableCell>
                            <TableCell className="text-right font-mono">
                              {formatNumber(session.totalUsage?.totalTokens)}
                            </TableCell>
                            {sessionLimitColumns.map(({ key }) => (
                              <TableCell key={key} className="text-right font-mono">
                                {session[key] && formatRateLimitSnapshotValue(session[key])}
                              </TableCell>
                            ))}
                          </TableRow>
                        ))
                      ) : (
                        <TableRow>
                          <TableCell
                            className="h-24 text-center text-muted-foreground"
                            colSpan={5 + sessionLimitColumns.length}
                          >
                            No sessions found for the selected workspace.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </section>
            </TabsContent>
          </Tabs>

        </div>
        {settingsSheet}
      </main>
    </TooltipProvider>
  );
}
