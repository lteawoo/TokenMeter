import type { ComponentProps } from "react";
import { ArrowRight, RefreshCw, Settings2 } from "lucide-react";

import { ProviderSwitcher } from "@/components/provider-switcher";
import { APP_VERSION_LABEL, UpdateActionCard } from "@/components/update-action-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PanelWorkspaceSelector } from "@/components/workspace-scope-selectors";
import type { useTokenMeterRuntime } from "@/hooks/use-tokenmeter-runtime";
import { getAppUpdateStatusLabel, shouldShowCompactUpdateCard } from "@/lib/app-updates";
import {
  formatCompactTokenNumber,
  formatModelLabel,
  getProviderLabel,
  formatRateLimitRemainingPercent,
  type ScopedUsageMetrics,
} from "@/lib/usage-metrics";

function CompactStatTile({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-2xl border border-border/70 bg-secondary/30 px-3 py-3">
      <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
        {label}
      </p>
      <p className="mt-2 font-mono text-lg font-semibold text-foreground">
        {value}
      </p>
    </div>
  );
}

type CompactMetricProps = {
  label: string;
  value: string;
};

function CompactMetric({ label, value }: CompactMetricProps) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-secondary/20 px-3 py-2.5">
      <span className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
        {label}
      </span>
      <span className="max-w-[11rem] truncate text-right font-mono text-xs font-semibold text-foreground">
        {value}
      </span>
    </div>
  );
}

type CompactPanelViewProps = {
  runtime: Pick<
    ReturnType<typeof useTokenMeterRuntime>,
    | "error"
    | "refreshControlPending"
    | "triggerManualOverviewRefresh"
    | "openDashboardSettingsView"
    | "openDashboardView"
  >;
  metrics: ScopedUsageMetrics;
  providerSwitcher: ComponentProps<typeof ProviderSwitcher>;
  workspaceSelector: ComponentProps<typeof PanelWorkspaceSelector>;
  updateAction: ComponentProps<typeof UpdateActionCard>;
};

export function CompactPanelView({
  runtime,
  metrics,
  providerSwitcher,
  workspaceSelector,
  updateAction,
}: CompactPanelViewProps) {
  const {
    error,
    refreshControlPending,
    triggerManualOverviewRefresh,
    openDashboardSettingsView,
    openDashboardView,
  } = runtime;
  const {
    latest,
    latestRateLimitSession,
    todayDailyUsage,
    todayUsage,
    dailyAverage,
    peakDay,
    selectedWorkspaceScopeDetail,
  } = metrics;
  const appUpdateState = updateAction.state;
  const { activeProvider } = providerSwitcher;
  const providerLabel = getProviderLabel(activeProvider);
  const compactUpdateCardVisible = shouldShowCompactUpdateCard(appUpdateState);

  return (
    <TooltipProvider delayDuration={120}>
      <main className="min-h-screen bg-transparent p-1.5">
        <div
          className="mx-auto flex min-h-[calc(100vh-0.75rem)] w-full max-w-md flex-col gap-2.5 rounded-[22px] border border-border/80 p-3 shadow-2xl shadow-black/20 backdrop-blur"
          style={{ background: "var(--panel-shell-background)" }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <img
                alt="TokenMeter logo"
                className="h-8 w-8 object-contain"
                src="/logo-icon.png"
              />
              <div className="space-y-0.5">
                <p className="font-mono text-[12px] font-semibold uppercase tracking-[0.12em] text-foreground">
                  TokenMeter
                </p>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                  <Badge className="h-5 rounded-full bg-accent px-1.5 text-[9px] text-accent-foreground hover:bg-accent">
                    {providerLabel}
                  </Badge>
                  <span className="font-mono uppercase tracking-[0.08em]">
                    {APP_VERSION_LABEL} · {getAppUpdateStatusLabel(appUpdateState.status)}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex flex-col items-end gap-1">
              <Button
                aria-label="Refresh"
                className="h-7 w-7 rounded-xl border-border/80 bg-background/55"
                onClick={() => {
                  void triggerManualOverviewRefresh();
                }}
                disabled={refreshControlPending}
                size="icon"
                type="button"
                variant="outline"
              >
                <RefreshCw className={`size-4 ${refreshControlPending ? "animate-spin" : ""}`} />
              </Button>
            </div>
          </div>

          <ProviderSwitcher {...providerSwitcher} />

          {compactUpdateCardVisible ? (
            <UpdateActionCard {...updateAction} compact />
          ) : null}

          {error ? (
            <Card className="border-destructive/40 bg-destructive/10">
              <CardContent className="p-3 text-sm text-destructive">
                {error}
              </CardContent>
            </Card>
          ) : null}

          {workspaceSelector.summaries.length ? (
            <PanelWorkspaceSelector {...workspaceSelector} />
          ) : null}

          <div className="rounded-2xl border border-border/70 bg-secondary/30 p-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                  Today
                </p>
                <p className="mt-2 font-mono text-3xl font-semibold text-foreground">
                  {formatCompactTokenNumber(todayUsage)}
                </p>
              </div>
              <div className="grid gap-1 text-right font-mono text-[10px] text-muted-foreground">
                <span>Avg {formatCompactTokenNumber(dailyAverage)}</span>
                <span>
                  Peak {formatCompactTokenNumber(peakDay.totalTokens)}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(activeProvider !== "all" || latestRateLimitSession?.primaryRateLimit) && (
              <CompactStatTile
                label="5h left"
                value={formatRateLimitRemainingPercent(latestRateLimitSession?.primaryRateLimit?.usedPercent)}
              />
            )}
            {(activeProvider !== "all" || latestRateLimitSession?.secondaryRateLimit) && (
              <CompactStatTile
                label="Week left"
                value={formatRateLimitRemainingPercent(latestRateLimitSession?.secondaryRateLimit?.usedPercent)}
              />
            )}
            <CompactStatTile
              label="Input today"
              value={formatCompactTokenNumber(todayDailyUsage.inputTokens)}
            />
            <CompactStatTile
              label="Output today"
              value={formatCompactTokenNumber(todayDailyUsage.outputTokens)}
            />
          </div>

          <div className="grid gap-2">
            <CompactMetric label="Scope" value={selectedWorkspaceScopeDetail} />
            <CompactMetric label="Model" value={formatModelLabel(latest)} />
          </div>

          <div className="mt-auto flex items-center gap-2">
            <Button
              aria-label="Open settings"
              className="h-9 w-9 shrink-0 rounded-xl border-border/80 bg-background/55"
              onClick={() => {
                void openDashboardSettingsView();
              }}
              size="icon"
              type="button"
              variant="outline"
            >
              <Settings2 className="size-4" />
            </Button>
            <Button
              className="h-9 flex-1 justify-between rounded-xl bg-accent px-3 font-mono text-accent-foreground hover:bg-accent/90"
              onClick={() => {
                void openDashboardView();
              }}
            >
              Open Dashboard
              <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      </main>
    </TooltipProvider>
  );
}
