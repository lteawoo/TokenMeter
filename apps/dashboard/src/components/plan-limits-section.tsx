import type { ProviderId, RateLimitGroup, RateLimitSnapshot } from "@tokenmeter/core";

import { ProviderIcon } from "@/components/provider-icon";
import { Badge } from "@/components/ui/badge";
import {
  formatRateLimitSnapshotValue,
  formatTime,
  getProviderLabel,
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
  title,
  snapshot,
}: {
  groupLabel: string;
  provider: ProviderId;
  title: string;
  snapshot: RateLimitSnapshot;
}) {
  const remaining = remainingPercent(snapshot);
  const value = formatRateLimitSnapshotValue(snapshot);

  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs text-muted-foreground">{title}</span>
        <div className="flex items-baseline gap-2">
          <span className={`font-mono text-sm font-semibold tabular-nums ${valueTone(snapshot)}`}>
            {value}
          </span>
          {!snapshot.disabled ? (
            <span className="text-[11px] text-muted-foreground">left</span>
          ) : null}
        </div>
      </div>
      <div
        aria-label={`${groupLabel} ${title}`}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={remaining}
        className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"
        role="progressbar"
      >
        <div
          className={`h-full rounded-full transition-all ${progressTone(provider, snapshot)}`}
          style={{ width: `${remaining}%` }}
        />
      </div>
      {snapshot.resetsAt ? (
        <p className="text-right font-mono text-[11px] text-muted-foreground">
          Resets {formatTime(snapshot.resetsAt)}
        </p>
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
    <section aria-label="Plan limits" className="grid gap-2.5">
      <h2 className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
        Plan limits
      </h2>
      <div
        className={
          singleGroup
            ? "grid grid-cols-1 gap-3"
            : groups.length === 2
              ? "grid gap-3 md:grid-cols-2"
              : "grid gap-3 md:grid-cols-2 xl:grid-cols-3"
        }
      >
        {groups.map((group) => {
          const providerLabel = getProviderLabel(group.provider);
          const showProviderBadge = group.label !== providerLabel;
          const windows: Array<{ key: string; title: string; snapshot: RateLimitSnapshot }> = [];
          if (group.fiveHour) {
            windows.push({ key: "fiveHour", title: "5h limit", snapshot: group.fiveHour });
          }
          if (group.weekly) {
            windows.push({ key: "weekly", title: "Weekly limit", snapshot: group.weekly });
          }

          return (
            <div
              className="grid gap-3 rounded-xl border border-border/70 bg-card/55 p-4"
              key={`${group.provider}:${group.id}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <ProviderIcon className="size-4 shrink-0 text-foreground" provider={group.provider} />
                  <h3 className="truncate text-sm font-semibold text-foreground">
                    {group.label}
                  </h3>
                </div>
                {showProviderBadge ? (
                  <Badge variant="outline" className="shrink-0 text-[10px] font-normal">
                    {providerLabel}
                  </Badge>
                ) : null}
              </div>

              <div className={singleGroup && windows.length > 1 ? "grid gap-4 sm:grid-cols-2" : "grid gap-3"}>
                {windows.map(({ key, title, snapshot }) => (
                  <LimitRow
                    groupLabel={group.label}
                    key={key}
                    provider={group.provider}
                    snapshot={snapshot}
                    title={title}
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
