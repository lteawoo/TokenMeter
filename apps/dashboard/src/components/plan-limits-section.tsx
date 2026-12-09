import type { ProviderId, RateLimitGroup, RateLimitSnapshot } from "@tokenmeter/core";

import { ProviderIcon } from "@/components/provider-icon";
import {
  formatRateLimitSnapshotValue,
  formatTime,
} from "@/lib/usage-metrics";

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
}: {
  groupLabel: string;
  provider: ProviderId;
  label: string;
  ariaLabel: string;
  snapshot: RateLimitSnapshot;
}) {
  const remaining = remainingPercent(snapshot);
  const value = formatRateLimitSnapshotValue(snapshot);
  const resetText = snapshot.resetsAt ? formatTime(snapshot.resetsAt) : null;

  return (
    <div
      className="flex items-center gap-2 text-xs"
      title={resetText ? `Resets ${resetText}` : undefined}
    >
      <span className="w-10 shrink-0 text-[11px] text-muted-foreground">{label}</span>
      <div
        aria-label={`${groupLabel} ${ariaLabel}`}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={remaining}
        className="h-1 flex-1 overflow-hidden rounded-full bg-secondary"
        role="progressbar"
      >
        <div
          className={`h-full rounded-full transition-all ${progressTone(provider, snapshot)}`}
          style={{ width: `${remaining}%` }}
        />
      </div>
      <span className={`min-w-10 shrink-0 text-right font-mono text-xs font-semibold tabular-nums ${valueTone(snapshot)}`}>
        {value}
      </span>
      {resetText ? (
        <span className="hidden shrink-0 font-mono text-[10px] text-muted-foreground sm:inline">
          {resetText}
        </span>
      ) : null}
    </div>
  );
}

export function PlanLimitsSection({ groups }: { groups: RateLimitGroup[] }) {
  if (groups.length === 0) {
    return null;
  }

  const singleGroup = groups.length === 1;

  return (
    <section aria-label="Plan limits">
      <div
        className={
          singleGroup
            ? "grid grid-cols-1 gap-2"
            : groups.length === 2
              ? "grid gap-2 md:grid-cols-2"
              : "grid gap-2 md:grid-cols-3"
        }
      >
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
              className="grid gap-1.5 rounded-lg border border-border/60 bg-card/45 px-3 py-2"
              key={`${group.provider}:${group.id}`}
            >
              <div className="flex items-center gap-1.5">
                <ProviderIcon className="size-3.5 shrink-0 text-foreground" provider={group.provider} />
                <h3 className="truncate text-xs font-semibold text-foreground">
                  {group.label}
                </h3>
              </div>

              <div className={singleGroup && windows.length > 1 ? "grid gap-x-5 gap-y-1 sm:grid-cols-2" : "grid gap-1"}>
                {windows.map(({ key, label, ariaLabel, snapshot }) => (
                  <LimitRow
                    ariaLabel={ariaLabel}
                    groupLabel={group.label}
                    key={key}
                    label={label}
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
