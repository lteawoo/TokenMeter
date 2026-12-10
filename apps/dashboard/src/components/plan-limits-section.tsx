import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import type { ProviderId, RateLimitGroup, RateLimitSnapshot } from "@tokenmeter/core";

import { ProviderIcon } from "@/components/provider-icon";
import {
  formatRateLimitSnapshotValue,
  formatResetCountdown,
  formatTime,
} from "@/lib/usage-metrics";

const RESET_COUNTDOWN_TICK_MS = 30_000;

function remainingPercent(snapshot: RateLimitSnapshot) {
  if (snapshot.disabled) {
    return 0;
  }
  return Math.max(0, Math.min(100, 100 - Math.round(snapshot.usedPercent)));
}

function progressTone(provider: ProviderId, snapshot: RateLimitSnapshot) {
  if (snapshot.disabled) {
    return "bg-muted-foreground/25";
  }
  const remaining = remainingPercent(snapshot);
  if (remaining <= 10) {
    return "bg-destructive";
  }
  if (remaining <= 25) {
    return "bg-amber-500";
  }
  return provider === "codex" ? "bg-[var(--chart-1)]" : "bg-[var(--chart-2)]";
}

function valueTone(snapshot: RateLimitSnapshot) {
  if (snapshot.disabled) {
    return "text-muted-foreground";
  }
  const remaining = remainingPercent(snapshot);
  if (remaining <= 10) {
    return "text-destructive";
  }
  if (remaining <= 25) {
    return "text-amber-500";
  }
  return "text-foreground";
}

function LimitRow({
  groupLabel,
  provider,
  label,
  ariaLabel,
  snapshot,
  compact,
  nowMs,
}: {
  groupLabel: string;
  provider: ProviderId;
  label: string;
  ariaLabel: string;
  snapshot: RateLimitSnapshot;
  compact: boolean;
  nowMs: number;
}) {
  const remaining = remainingPercent(snapshot);
  const value = formatRateLimitSnapshotValue(snapshot);
  const exactResetText =
    !snapshot.disabled && snapshot.resetsAt ? formatTime(snapshot.resetsAt) : null;
  const resetCountdown =
    !snapshot.disabled && snapshot.resetsAt
      ? formatResetCountdown(snapshot.resetsAt, nowMs)
      : null;

  return (
    <div
      className={compact ? "grid gap-1 text-xs" : "grid gap-1.5 text-xs"}
      title={exactResetText ? `초기화 시각: ${exactResetText}` : undefined}
    >
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
          {label}
        </span>
        {resetCountdown ? (
          <span
            className={
              compact
                ? "inline-flex min-w-0 items-center gap-1 rounded-md border border-border/70 bg-secondary/75 px-1.5 py-0.5 text-[10px] font-medium text-foreground/90 tabular-nums"
                : "inline-flex min-w-0 items-center gap-1 rounded-md border border-border/70 bg-secondary/75 px-1.5 py-0.5 text-[11px] font-medium text-foreground/90 tabular-nums"
            }
          >
            <Clock className="size-2.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{resetCountdown}</span>
          </span>
        ) : null}
        <span className={`ml-auto shrink-0 text-right font-mono text-xs font-semibold tabular-nums ${valueTone(snapshot)}`}>
          {value}
        </span>
      </div>
      <div
        aria-label={`${groupLabel} ${ariaLabel}`}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={remaining}
        className="h-1 w-full overflow-hidden rounded-full bg-secondary"
        role="progressbar"
      >
        <div
          className={`h-full rounded-full transition-all ${progressTone(provider, snapshot)}`}
          style={{ width: `${remaining}%` }}
        />
      </div>
    </div>
  );
}

export function PlanLimitsSection({
  groups,
  compact = false,
}: {
  groups: RateLimitGroup[];
  compact?: boolean;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (groups.length === 0) {
      return;
    }

    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, RESET_COUNTDOWN_TICK_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [groups.length]);

  if (groups.length === 0) {
    return null;
  }

  const singleGroup = groups.length === 1;
  const gridClass = compact
    ? "grid grid-cols-1 gap-1.5"
    : singleGroup
      ? "grid grid-cols-1 gap-2"
      : groups.length === 2
        ? "grid gap-2 md:grid-cols-2"
        : "grid gap-2 md:grid-cols-3";

  return (
    <section aria-label="Plan limits">
      <div className={gridClass}>
        {groups.map((group) => {
          const windows: Array<{
            key: string;
            label: string;
            ariaLabel: string;
            snapshot: RateLimitSnapshot;
          }> = [];
          if (group.fiveHour) {
            windows.push({
              key: "fiveHour",
              label: "5h",
              ariaLabel: "5h limit",
              snapshot: group.fiveHour,
            });
          }
          if (group.weekly) {
            windows.push({
              key: "weekly",
              label: "Week",
              ariaLabel: "Weekly limit",
              snapshot: group.weekly,
            });
          }

          return (
            <div
              className={
                compact
                  ? "grid gap-1.5 rounded-lg border border-border/60 bg-card/45 px-2.5 py-2"
                  : "grid gap-2 rounded-lg border border-border/60 bg-card/45 px-3 py-2.5"
              }
              key={`${group.provider}:${group.id}`}
            >
              <div className="flex items-center gap-1.5">
                <ProviderIcon
                  className={compact ? "size-3 shrink-0 text-foreground" : "size-3.5 shrink-0 text-foreground"}
                  provider={group.provider}
                />
                <h3 className={compact ? "truncate text-[11px] font-semibold text-foreground" : "truncate text-xs font-semibold text-foreground"}>
                  {group.label}
                </h3>
              </div>

              <div
                className={
                  !compact && singleGroup && windows.length > 1
                    ? "grid gap-x-5 gap-y-2 sm:grid-cols-2"
                    : compact
                      ? "grid gap-1.5"
                      : "grid gap-2"
                }
              >
                {windows.map(({ key, label, ariaLabel, snapshot }) => (
                  <LimitRow
                    ariaLabel={ariaLabel}
                    compact={compact}
                    groupLabel={group.label}
                    key={key}
                    label={label}
                    nowMs={nowMs}
                    provider={group.provider}
                    snapshot={snapshot}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
