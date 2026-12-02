import { Copy, ExternalLink, RefreshCw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getAppUpdateStatusLabel, type AppUpdateState } from "@/lib/app-updates";
import { formatTime } from "@/lib/usage-metrics";

export const APP_VERSION_LABEL = `v${__TOKENMETER_VERSION__}`;

export function ReleaseStatusBadge({
  state,
  className,
}: {
  state: AppUpdateState;
  className?: string;
}) {
  const statusLabel = getAppUpdateStatusLabel(state.status);
  const stateToneClassName =
    state.status === "update-available"
      ? "border-accent/60 text-accent"
      : state.status === "offline"
        ? "border-destructive/40 text-destructive"
        : "";

  return (
    <Badge
      variant="outline"
      className={[stateToneClassName, className].filter(Boolean).join(" ")}
    >
      {APP_VERSION_LABEL} · {statusLabel}
    </Badge>
  );
}

export function UpdateActionCard({
  compact = false,
  copiedHomebrewCommand,
  onCheck,
  onCopyHomebrew,
  onOpenRelease,
  state,
}: {
  compact?: boolean;
  copiedHomebrewCommand: boolean;
  onCheck: () => void;
  onCopyHomebrew: () => void;
  onOpenRelease: () => void;
  state: AppUpdateState;
}) {
  const statusLabel = getAppUpdateStatusLabel(state.status);

  return (
    <Card
      className={
        compact
          ? "rounded-none border-0 bg-transparent shadow-none"
          : "border-border/70 bg-secondary/25"
      }
    >
      <CardContent className={compact ? "grid gap-2 px-1 py-2" : "grid gap-4 p-4"}>
        <div className="grid gap-1.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <p className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                Updates
              </p>
              <Badge
                variant="outline"
                className={
                  state.status === "update-available"
                    ? "h-5 rounded-full border-accent/40 bg-accent/10 px-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-accent"
                    : state.status === "offline"
                      ? "h-5 rounded-full border-destructive/40 bg-destructive/10 px-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-destructive"
                      : "h-5 rounded-full border-border/70 bg-background/55 px-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground"
                }
              >
                {statusLabel}
              </Badge>
            </div>
            <Button
              aria-label="Check for updates"
              className={compact ? "h-7 w-7 rounded-lg border-border/70 bg-background/55" : "h-8 w-8 rounded-xl border-border/70 bg-background/55"}
              disabled={state.status === "checking"}
              onClick={onCheck}
              size="icon"
              type="button"
              variant="outline"
            >
              <RefreshCw className={`size-3.5 ${state.status === "checking" ? "animate-spin" : ""}`} />
            </Button>
          </div>
          <p className="font-mono text-[11px] text-muted-foreground">
            Current {APP_VERSION_LABEL}
            {state.latestVersion ? ` · Latest v${state.latestVersion}` : ""}
          </p>
          {state.checkedAt ? (
            <p className="text-[11px] text-muted-foreground">
              Last checked {formatTime(state.checkedAt)}
            </p>
          ) : null}
          {state.message ? (
            <p className="text-[11px] text-destructive">
              {state.message}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            className={compact ? "h-8 rounded-lg px-3 text-xs" : "h-9 rounded-xl px-3 text-sm"}
            onClick={onOpenRelease}
            type="button"
            variant="outline"
          >
            <ExternalLink />
            Open Latest Release
          </Button>
          <Button
            className={compact ? "h-8 rounded-lg px-3 text-xs" : "h-9 rounded-xl px-3 text-sm"}
            onClick={onCopyHomebrew}
            type="button"
            variant="outline"
          >
            <Copy />
            {copiedHomebrewCommand ? "Copied Homebrew Command" : "Homebrew Upgrade"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
