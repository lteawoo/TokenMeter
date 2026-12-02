import type { ComponentProps, ReactNode } from "react";
import {
  Activity,
  ArrowDownToLine,
  ArrowUpFromLine,
  Bot,
  Clock3,
  FolderCode,
  Gauge,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { ReleaseStatusBadge } from "@/components/update-action-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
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
  formatPercent,
  formatRateLimitRemainingPercent,
  formatSharePercent,
  formatShortDateKey,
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
  lastTurnShare: {
    label: "Last Turn Share",
    color: "var(--chart-2)",
  },
  lastTurnTokens: {
    label: "Last Turn",
    color: "var(--chart-2)",
  },
  dailyTokens: {
    label: "Daily Tokens",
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

type StatCardProps = {
  icon: ReactNode;
  label: string;
  value: string;
  detail: string;
};

function StatCard({ icon, label, value, detail }: StatCardProps) {
  return (
    <Card className="border-border/70 bg-card/80 backdrop-blur">
      <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-3">
        <div className="space-y-1">
          <CardDescription>{label}</CardDescription>
          <CardTitle className="font-mono text-3xl tracking-tight">
            {value}
          </CardTitle>
        </div>
        <div className="rounded-full border border-border/70 bg-secondary/70 p-2.5 text-accent">
          {icon}
        </div>
      </CardHeader>
      <CardContent className="pt-0 text-sm text-muted-foreground">
        {detail}
      </CardContent>
    </Card>
  );
}

function SessionDetailRow({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/50 py-3 last:border-b-0">
      <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
        {label}
      </p>
      <div className="min-w-0 text-right font-mono text-sm font-medium text-foreground">
        {value}
      </div>
    </div>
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
    latest,
    latestRateLimitSession,
    dailyChartData,
    todayUsage,
    sevenDayTotal,
    dailyAverage,
    peakDay,
    selectedWorkspaceLabel,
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
  const providerLabel = getProviderLabel(activeProvider);
  const supportsRateLimits = overview?.capabilities.rateLimits ?? activeProvider === "codex";
  const isAll = overview?.provider === "all";
  const rateLimitSuffix = isAll ? " (Codex)" : "";
  const sessionLimitColumns = ([
    { key: "primaryRateLimit", label: "5h usage" },
    { key: "secondaryRateLimit", label: "Weekly usage" },
  ] as const).filter(({ key }) => filteredSessions.some((session) => session[key]));

  return (
    <TooltipProvider delayDuration={120}>
      <main
        className="min-h-screen px-4 py-6 md:px-8 md:py-8"
        style={{ background: "var(--app-shell-background)" }}
      >
        <div className="relative mx-auto flex w-full max-w-7xl flex-col gap-6">
          <div
            className="absolute right-0 top-0 z-10"
            style={{ transform: "translateY(calc(-100% + 2px))" }}
          >
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  aria-label="Open GitHub repository"
                  className="h-[26px] w-[26px] rounded-full border-white/10 bg-transparent p-0 text-white/90 hover:bg-white/8 hover:text-white"
                  onClick={() => {
                    void handleOpenRepository();
                  }}
                  size="icon"
                  type="button"
                  variant="ghost"
                >
                  <GitHubIcon className="size-[24px]" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="left">
                Open GitHub repository
              </TooltipContent>
            </Tooltip>
          </div>
          <section className="overflow-hidden rounded-3xl border border-border/70 bg-card/75 p-6 shadow-2xl shadow-black/20 backdrop-blur md:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1 space-y-3">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2.5 md:gap-3">
                    <img
                      alt="TokenMeter logo"
                      className="h-11 w-11 shrink-0 object-contain md:h-14 md:w-14"
                      src="/logo-icon.png"
                    />
                    <div className="flex flex-wrap items-center gap-2 md:gap-2.5">
                      <h1 className="font-mono text-4xl font-semibold tracking-tight text-foreground md:text-6xl">
                        TokenMeter
                      </h1>
                      <ReleaseStatusBadge
                        className="h-6 rounded-full border-border/70 bg-background/45 px-2 font-mono text-[10px] tracking-normal text-muted-foreground md:h-7 md:px-2.5 md:text-[11px]"
                        state={appUpdateState}
                      />
                    </div>
                  </div>
                  <p className="max-w-2xl text-sm leading-7 text-muted-foreground md:text-base">
                    {supportsRateLimits
                      ? `Monitor local ${providerLabel} activity, including session usage, plan-limit headroom, and token flow across your workspaces.`
                      : `Monitor local ${providerLabel} sessions and token flow across your workspaces.`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge className="bg-accent text-accent-foreground hover:bg-accent">
                    Provider: {providerLabel}
                  </Badge>
                  <Badge
                    variant="secondary"
                    className="bg-secondary/80 text-secondary-foreground"
                  >
                    Sessions: {formatNumber(filteredSessions.length)}
                  </Badge>
                  <Badge
                    variant="outline"
                    className="border-border/80 bg-background/60"
                  >
                    Scope: {selectedWorkspaceLabel}
                  </Badge>
                </div>
                <ProviderSwitcher {...providerSwitcher} />
              </div>

              <div className="flex shrink-0 flex-col items-end gap-4">
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    className="h-9 gap-2 border-border/80 bg-background/55 font-mono sm:col-span-1"
                    onClick={() => {
                      void triggerManualOverviewRefresh();
                    }}
                    disabled={refreshControlPending}
                  >
                    Refresh
                    <RefreshCw className={`size-4 ${refreshControlPending ? "animate-spin" : ""}`} />
                  </Button>
                  <Button
                    variant="outline"
                    className="h-9 gap-2 border-border/80 bg-background/55 font-mono sm:col-span-1"
                    onClick={openSettings}
                    type="button"
                  >
                    Settings
                    <Settings className="size-4" />
                  </Button>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  {latestRateLimitSession?.primaryRateLimit && (
                    <Card className="border-border/80 bg-secondary/60">
                      <CardContent className="flex items-center gap-3 p-4">
                        <div className="rounded-full border border-border/80 bg-background/60 p-2 text-accent">
                          <ShieldCheck className="size-4" />
                        </div>
                        <div>
                          <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
                            5h plan limit{rateLimitSuffix}
                          </p>
                          <p className="font-mono text-xl font-semibold">
                            {formatRateLimitRemainingPercent(
                              latestRateLimitSession.primaryRateLimit.usedPercent,
                            )}
                          </p>
                        </div>
                      </CardContent>
                    </Card>
                  )}
                  {latestRateLimitSession?.secondaryRateLimit && (
                    <Card className="border-border/80 bg-secondary/60">
                      <CardContent className="flex items-center gap-3 p-4">
                        <div className="rounded-full border border-border/80 bg-background/60 p-2 text-accent">
                          <Clock3 className="size-4" />
                        </div>
                        <div>
                          <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
                            Weekly plan limit{rateLimitSuffix}
                          </p>
                          <p className="font-mono text-xl font-semibold">
                            {formatRateLimitRemainingPercent(
                              latestRateLimitSession.secondaryRateLimit.usedPercent,
                            )}
                          </p>
                        </div>
                      </CardContent>
                    </Card>
                  )}
                </div>
              </div>
            </div>
            {workspaceSelector.summaries.length ? (
              <div className="mt-4 max-w-md"><WorkspaceSelector {...workspaceSelector} /></div>
            ) : null}
          </section>

          {error ? (
            <Card className="border-destructive/40 bg-destructive/10">
              <CardContent className="flex items-center gap-3 p-4 text-sm text-destructive">
                <Activity className="size-4" />
                {error}
              </CardContent>
            </Card>
          ) : null}

          <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {loading && overview === null ? (
              Array.from({ length: 4 }, (_, index) => (
                <Card
                  className="border-border/70 bg-card/80 backdrop-blur"
                  key={index}
                >
                  <CardHeader className="space-y-3">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-10 w-32" />
                  </CardHeader>
                  <CardContent>
                    <Skeleton className="h-3 w-40" />
                  </CardContent>
                </Card>
              ))
            ) : (
              <>
                <StatCard
                  icon={<Gauge className="size-4" />}
                  label="Today tokens"
                  value={formatNumber(todayUsage)}
                  detail="Token usage bucketed to today's local date from session token-count deltas."
                />
                <StatCard
                  icon={<Sparkles className="size-4" />}
                  label="7-day total"
                  value={formatNumber(sevenDayTotal)}
                  detail="Rolling local-date total from the latest seven daily buckets."
                />
                <StatCard
                  icon={<ArrowDownToLine className="size-4" />}
                  label="Daily average"
                  value={formatNumber(dailyAverage)}
                  detail="Average daily token volume across the current 7-day window."
                />
                <StatCard
                  icon={<ArrowUpFromLine className="size-4" />}
                  label="Peak day"
                  value={formatNumber(peakDay.totalTokens)}
                  detail={`Highest day in the 7-day window: ${formatShortDateKey(peakDay.date)}.`}
                />
                <StatCard
                  icon={<Bot className="size-4" />}
                  label="Latest model"
                  value={formatModelLabel(latest)}
                  detail="Most recently active model detected from the session logs."
                />
                <StatCard
                  icon={<FolderCode className="size-4" />}
                  label="Latest workspace"
                  value={latest ? getWorkspaceLabel(getWorkspaceValue(latest)) : "-"}
                  detail="Current working directory summary for the newest session."
                />
              </>
            )}
          </section>

          <Tabs defaultValue="overview" className="space-y-4">
            <TabsList className="w-full justify-start overflow-x-auto overflow-y-hidden rounded-2xl bg-card/55">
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
              <section className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
                <Card className="border-border/70 bg-card/80 backdrop-blur">
                  <CardHeader className="flex flex-row items-start justify-between space-y-0">
                    <div>
                      <CardTitle className="font-mono text-xl">
                        Daily usage
                      </CardTitle>
                      <CardDescription>
                        Local-date token usage from token-count deltas.
                      </CardDescription>
                    </div>
                    <Badge
                      variant="outline"
                      className="border-border/80 bg-background/60 font-mono text-xs"
                    >
                      last 7 days
                    </Badge>
                  </CardHeader>
                  <CardContent>
                    {dailyChartData.length ? (
                      <ChartContainer
                        config={CHART_CONFIG}
                        className="h-[320px] w-full"
                      >
                        <AreaChart data={dailyChartData}>
                          <defs>
                            <linearGradient
                              id="fillDailyTokens"
                              x1="0"
                              y1="0"
                              x2="0"
                              y2="1"
                            >
                              <stop
                                offset="5%"
                                stopColor="var(--color-dailyTokens)"
                                stopOpacity={0.34}
                              />
                              <stop
                                offset="95%"
                                stopColor="var(--color-dailyTokens)"
                                stopOpacity={0}
                              />
                            </linearGradient>
                          </defs>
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
                          <ChartTooltip
                            content={
                              <ChartTooltipContent
                                indicator="line"
                                formatter={(value, name, item) => (
                                  <>
                                    <div
                                      className="w-1 shrink-0 rounded-[2px]"
                                      style={{
                                        backgroundColor:
                                          item.payload.fill ?? item.color ?? "currentColor",
                                      }}
                                    />
                                    <div className="flex flex-1 items-center justify-between leading-none">
                                      <span className="text-muted-foreground">
                                        {name}
                                      </span>
                                      <span className="font-mono font-medium tabular-nums text-foreground">
                                        {name === "Last Turn Share"
                                          ? formatSharePercent(Number(value))
                                          : formatNumber(Number(value))}
                                      </span>
                                    </div>
                                  </>
                                )}
                              />
                            }
                          />
                          <ChartLegend content={<ChartLegendContent />} />
                          <Area
                            dataKey="dailyTokens"
                            fill="url(#fillDailyTokens)"
                            fillOpacity={1}
                            stroke="var(--color-dailyTokens)"
                            strokeWidth={2}
                            type="monotone"
                          />
                        </AreaChart>
                      </ChartContainer>
                    ) : (
                      <div className="flex h-[320px] items-center justify-center text-sm text-muted-foreground">
                        No daily usage found.
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card className="border-border/70 bg-card/80 backdrop-blur">
                  <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
                    <div>
                      <CardTitle className="font-mono text-xl">
                        Latest session
                      </CardTitle>
                      <CardDescription>
                        Highest signal details from the most recent run.
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {isAll && latest ? <Badge variant="outline">{getProviderLabel(latest.provider)}</Badge> : null}
                      <Badge
                        className={
                          latest?.status === "active"
                            ? "bg-accent text-accent-foreground hover:bg-accent"
                            : "bg-secondary text-secondary-foreground"
                        }
                      >
                        {latest?.status ?? "none"}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {latest ? (
                      <div className="rounded-2xl border border-border/70 bg-background/35 px-4">
                        <SessionDetailRow
                          label="Model"
                          value={formatModelLabel(latest)}
                        />
                        <SessionDetailRow
                          label="Updated"
                          value={formatTime(latest.updatedAt)}
                        />
                        <SessionDetailRow
                          label="Last turn"
                          value={formatNumber(latest.lastUsage?.totalTokens)}
                        />
                        <SessionDetailRow
                          label="Session total"
                          value={formatNumber(latest.totalUsage?.totalTokens)}
                        />
                        <SessionDetailRow
                          label="Workspace"
                          value={
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <p className="max-w-[15rem] truncate text-right">
                                  {getWorkspaceValue(latest)}
                                </p>
                              </TooltipTrigger>
                              <TooltipContent className="max-w-sm font-mono text-xs">
                                {getWorkspaceValue(latest)}
                              </TooltipContent>
                            </Tooltip>
                          }
                        />
                      </div>
                    ) : (
                      <div className="text-sm text-muted-foreground">
                        No recent session detected yet.
                      </div>
                    )}
                  </CardContent>
                </Card>
              </section>
            </TabsContent>

            <TabsContent value="usage" className="space-y-4">
              <Card className="border-border/70 bg-card/80 backdrop-blur">
                <CardHeader className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                  <div>
                    <CardTitle className="font-mono text-xl">
                      Usage dashboard
                    </CardTitle>
                    <CardDescription>
                      Token flow, workspace concentration, and heavy sessions.
                    </CardDescription>
                  </div>
                  <div className="flex w-fit rounded-2xl border border-border/70 bg-background/45 p-1">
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
                </CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                  {[
                    ["Total tokens", formatCompactTokenNumber(usagePeriodTotals.totalTokens)],
                    ["Avg / active day", formatCompactTokenNumber(usagePeriodAverage)],
                    ["Peak day", formatCompactTokenNumber(usagePeakDay.totalTokens)],
                    ["Active days", formatNumber(usageActiveDays)],
                  ].map(([label, value]) => (
                    <div className="rounded-2xl border border-border/70 bg-secondary/30 px-3 py-3" key={label}>
                      <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                        {label}
                      </p>
                      <p className="mt-2 font-mono text-lg font-semibold text-foreground">
                        {value}
                      </p>
                    </div>
                  ))}
                </CardContent>
              </Card>

              {isAll ? (
                <Card aria-labelledby="provider-mix-title" className="border-border/70 bg-card/80 backdrop-blur" role="region">
                  <CardHeader>
                    <CardTitle className="font-mono text-xl" id="provider-mix-title">Provider mix</CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-4 sm:grid-cols-2">
                    {providerUsageRanking.map(({ provider, label, usage }) => {
                      const share = usagePeriodTotals.totalTokens > 0
                        ? (usage.totalTokens / usagePeriodTotals.totalTokens) * 100
                        : 0;
                      return (
                        <div className="grid gap-2 rounded-2xl border border-border/70 bg-secondary/35 px-4 py-3" key={provider}>
                          <div className="flex items-center justify-between gap-3">
                            <span className="font-medium">{label}</span>
                            <span className="text-right font-mono text-sm">
                              {formatNumber(usage.totalTokens)} tokens · {formatSharePercent(share)}
                            </span>
                          </div>
                          <div
                            aria-label={`${label} token share`}
                            aria-valuenow={share}
                            className="h-1.5 overflow-hidden rounded-full bg-background/70"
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
                  </CardContent>
                </Card>
              ) : null}

              <section className="grid gap-4 xl:grid-cols-[1.55fr_1fr]">
                <Card className="border-border/70 bg-card/80 backdrop-blur">
                  <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
                    <div>
                      <CardTitle className="font-mono text-xl">
                        Token flow
                      </CardTitle>
                      <CardDescription>
                        Input, cached input, output, and reasoning output by local date.
                      </CardDescription>
                    </div>
                    <Badge
                      variant="outline"
                      className="border-border/80 bg-background/60 font-mono text-xs"
                    >
                      {USAGE_PERIOD_OPTIONS.find((option) => option.value === usagePeriod)?.label}
                    </Badge>
                  </CardHeader>
                  <CardContent>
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
                  </CardContent>
                </Card>

                <Card className="border-border/70 bg-card/80 backdrop-blur">
                  <CardHeader>
                    <CardTitle className="font-mono text-xl">
                      Token mix
                    </CardTitle>
                    <CardDescription>
                      Composition across the selected usage period.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="grid gap-3">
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
                        className="flex items-center justify-between rounded-2xl border border-border/70 bg-secondary/45 px-4 py-3"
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
                  </CardContent>
                </Card>
              </section>

              <section className="grid gap-4 lg:grid-cols-[1fr_1.15fr]">
                <Card className="border-border/70 bg-card/80 backdrop-blur">
                  <CardHeader>
                    <CardTitle className="font-mono text-xl">
                      Workspace usage
                    </CardTitle>
                    <CardDescription>
                      Ranked token totals for the selected scope and period.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="grid gap-3">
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
                            className="grid gap-2 rounded-2xl border border-border/70 bg-secondary/35 px-4 py-3"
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
                            <div className="h-1.5 overflow-hidden rounded-full bg-background/70">
                              <div
                                className="h-full rounded-full bg-accent"
                                style={{ width: `${share}%` }}
                              />
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <div className="rounded-2xl border border-border/70 bg-secondary/35 px-4 py-8 text-center text-sm text-muted-foreground">
                        No workspace usage found.
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card className="border-border/70 bg-card/80 backdrop-blur">
                  <CardHeader>
                    <CardTitle className="font-mono text-xl">
                      Top sessions
                    </CardTitle>
                    <CardDescription>
                      Largest session totals in the selected workspace scope.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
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
                  </CardContent>
                </Card>
              </section>
            </TabsContent>

            <TabsContent value="sessions">
              <Card className="border-border/70 bg-card/80 backdrop-blur">
                <CardHeader className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
                  <div>
                    <CardTitle className="font-mono text-xl">
                      Session ledger
                    </CardTitle>
                    <CardDescription>
                      {supportsRateLimits
                        ? `Recent ${providerLabel} sessions with model, status, token usage, and rate-limit load.`
                        : `Recent ${providerLabel} sessions with model, status, and token usage.`}
                    </CardDescription>
                  </div>
                  <Badge
                    variant="outline"
                    className="w-fit border-border/80 bg-background/60 font-mono text-xs"
                  >
                    updated every 15 seconds
                  </Badge>
                </CardHeader>
                <CardContent>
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
                                {isAll ? <Badge variant="outline">{getProviderLabel(session.provider)}</Badge> : null}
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
                                {session[key] && formatPercent(session[key].usedPercent)}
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
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>
        {settingsSheet}
      </main>
    </TooltipProvider>
  );
}
