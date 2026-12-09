import type { ComponentProps } from "react";
import { ArrowRight, RefreshCw, Settings } from "lucide-react";

import { ProviderSwitcher } from "@/components/provider-switcher";
import { APP_VERSION_LABEL, UpdateActionCard } from "@/components/update-action-card";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WorkspaceSelector } from "@/components/workspace-scope-selectors";
import type { useTokenMeterRuntime } from "@/hooks/use-tokenmeter-runtime";
import { getAppUpdateStatusLabel, shouldShowCompactUpdateCard } from "@/lib/app-updates";
import {
  formatCompactTokenNumber,
  formatModelLabel,
  formatRateLimitSnapshotValue,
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
    <div className="px-1 py-1">
      <p className="text-xs text-muted-foreground">
        {label}
      </p>
      <p className="font-mono text-lg font-semibold text-foreground">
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
    <div className="flex items-center justify-between gap-3 px-1 py-1">
      <span className="text-xs text-muted-foreground">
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
  workspaceSelector: ComponentProps<typeof WorkspaceSelector>;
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
    rateLimitGroups,
    primaryRateLimitGroup,
    todayDailyUsage,
    todayUsage,
    dailyAverage,
    peakDay,
    selectedWorkspaceScopeDetail,
  } = metrics;
  const appUpdateState = updateAction.state;
  const compactUpdateCardVisible = shouldShowCompactUpdateCard(appUpdateState);

  return (
    <TooltipProvider delayDuration={120}>
      <main className="flex h-dvh w-full flex-col gap-2 overflow-hidden bg-background px-4 pt-3 text-foreground">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <img
              alt="TokenMeter logo"
              className="size-6 object-contain"
              src="/logo-icon.png"
            />
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-foreground">
                TokenMeter
              </p>
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                <span className="tabular-nums">
                  {APP_VERSION_LABEL} · {getAppUpdateStatusLabel(appUpdateState.status)}
                </span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Button
              aria-label="Refresh"
              className="size-8 text-muted-foreground hover:bg-secondary hover:text-foreground"
              onClick={() => {
                void triggerManualOverviewRefresh();
              }}
              disabled={refreshControlPending}
              size="icon"
              type="button"
              variant="ghost"
            >
              <RefreshCw className={`size-4 ${refreshControlPending ? "animate-spin" : ""}`} />
            </Button>
            <Button
              aria-label="Open settings"
              title="Settings"
              className="size-8 shrink-0 text-muted-foreground hover:bg-secondary hover:text-foreground"
              onClick={() => {
                void openDashboardSettingsView();
              }}
              size="icon"
              type="button"
              variant="ghost"
            >
              <Settings className="size-4" />
            </Button>
          </div>
        </div>

        <ProviderSwitcher {...providerSwitcher} />

        <div className="panel-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          <div className="grid auto-cols-fr grid-flow-col gap-2">
            <CompactStatTile label="Today" value={formatCompactTokenNumber(todayUsage)} />
            {primaryRateLimitGroup?.fiveHour && (
              <CompactStatTile
                label="5h left"
                value={formatRateLimitSnapshotValue(primaryRateLimitGroup.fiveHour)}
              />
            )}
            {primaryRateLimitGroup?.weekly && (
              <CompactStatTile
                label="Week left"
                value={formatRateLimitSnapshotValue(primaryRateLimitGroup.weekly)}
              />
            )}
          </div>
          {rateLimitGroups.length > 1 ? (
            <div className="grid gap-1 border-y border-border/50 py-1.5">
              {rateLimitGroups.map((group) => {
                const parts = [
                  group.fiveHour ? `5H ${formatRateLimitSnapshotValue(group.fiveHour)}` : null,
                  group.weekly ? `W ${formatRateLimitSnapshotValue(group.weekly)}` : null,
                ].filter(Boolean);
                return (
                  <CompactMetric
                    key={`${group.provider}:${group.id}`}
                    label={group.label}
                    value={parts.join(" · ")}
                  />
                );
              })}
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <CompactStatTile
              label="Input today"
              value={formatCompactTokenNumber(todayDailyUsage.inputTokens)}
            />
            <CompactStatTile
              label="Output today"
              value={formatCompactTokenNumber(todayDailyUsage.outputTokens)}
            />
          </div>

          {compactUpdateCardVisible ? (
            <UpdateActionCard {...updateAction} compact />
          ) : null}

          {error ? (
            <p role="alert" className="text-xs text-destructive">{error}</p>
          ) : null}

          {workspaceSelector.summaries.length ? (
            <WorkspaceSelector {...workspaceSelector} />
          ) : null}

          <div className="grid gap-2">
            <CompactMetric label="Scope" value={selectedWorkspaceScopeDetail} />
            <CompactMetric label="Model" value={formatModelLabel(latest)} />
          </div>

          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Avg {formatCompactTokenNumber(dailyAverage)}</span>
            <span>Peak {formatCompactTokenNumber(peakDay.totalTokens)}</span>
          </div>
        </div>
        <div className="shrink-0 border-t border-border/60 py-1">
          <Button
            variant="ghost"
            className="h-8 w-full justify-between px-1 text-sm hover:bg-secondary hover:text-foreground"
            onClick={() => {
              void openDashboardView();
            }}
          >
            Open Dashboard
            <ArrowRight className="size-4" />
          </Button>
        </div>
      </main>
    </TooltipProvider>
  );
}
