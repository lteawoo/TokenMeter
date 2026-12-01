import {
  useCallback,
  startTransition,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  CodexOverview,
  CodexSessionSummary,
  DailyUsageSummary,
} from "@tokenmeter/core";
import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  Bot,
  Clock3,
  Copy,
  ExternalLink,
  FolderCode,
  Gauge,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from "recharts";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SettingsSheet } from "@/components/settings-sheet";
import {
  DashboardWorkspaceSelector,
  PanelWorkspaceSelector,
} from "@/components/workspace-scope-selectors";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  applyThemeMode,
} from "@/lib/app-settings";
import {
  type AppUpdateState,
  createInitialAppUpdateState,
  getAppUpdateStatusLabel,
  shouldShowCompactUpdateCard,
} from "@/lib/app-updates";
import {
  checkForAppUpdates,
  getAppUpdateState,
  getCodexOverview,
  getAppSettings,
  getDesktopWindowVisibility,
  getRuntimeKind,
  listenForAppUpdateStateChanges,
  listenForAppSettingsUpdates,
  listenForDesktopWindowVisibility,
  openExternalUrl,
  openDashboardView,
  openDashboardSettingsView,
  saveAppSettings,
} from "@/lib/codex-overview";
import {
  ALL_WORKSPACES_VALUE,
  buildWorkspaceScopeSummaries,
  getWorkspaceLabel,
  getWorkspaceValue,
} from "@/lib/workspace-scope";

function formatNumber(value: number | null | undefined) {
  return (value ?? 0).toLocaleString();
}

function formatCompactTokenNumber(value: number | null | undefined) {
  const numericValue = value ?? 0;
  const absValue = Math.abs(numericValue);

  if (absValue >= 1_000_000) {
    const compactValue = numericValue / 1_000_000;
    return `${compactValue >= 10 ? compactValue.toFixed(0) : compactValue.toFixed(1)}M`;
  }

  if (absValue >= 1_000) {
    const compactValue = numericValue / 1_000;
    return `${compactValue >= 10 ? compactValue.toFixed(0) : compactValue.toFixed(1)}K`;
  }

  return numericValue.toLocaleString();
}

function formatPercent(value: number | null | undefined) {
  return `${Math.round(value ?? 0)}%`;
}

function formatRemainingPercent(value: number | null | undefined) {
  return `${Math.max(0, 100 - Math.round(value ?? 0))}%`;
}

function formatSharePercent(value: number | null | undefined) {
  return `${(value ?? 0).toFixed(1)}%`;
}

function getRemainingPercent(value: number | null | undefined) {
  return Math.max(0, 100 - Math.round(value ?? 0));
}

function formatTime(value: string | null | undefined) {
  if (!value) {
    return "-";
  }

  return new Intl.DateTimeFormat("ko-KR", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function formatDateKey(value: Date) {
  const year = value.getFullYear();
  const month = `${value.getMonth() + 1}`.padStart(2, "0");
  const day = `${value.getDate()}`.padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function getDateKeyFromIso(value: string | null | undefined) {
  const parsed = value ? new Date(value) : new Date();

  return formatDateKey(Number.isNaN(parsed.getTime()) ? new Date() : parsed);
}

function getLastSevenDateKeys(todayKey: string) {
  const today = new Date(`${todayKey}T00:00:00`);

  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (6 - index));
    return formatDateKey(date);
  });
}

function getDateWindowKeys(todayKey: string, dayCount: number) {
  const today = new Date(`${todayKey}T00:00:00`);

  return Array.from({ length: dayCount }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (dayCount - 1 - index));
    return formatDateKey(date);
  });
}

function formatShortDateKey(value: string) {
  const [, month, day] = value.split("-");

  return month && day ? `${month}/${day}` : value;
}

function formatModelLabel(session: Pick<CodexSessionSummary, "model" | "effort"> | null) {
  if (!session?.model) {
    return "-";
  }

  if (!session.effort) {
    return session.model;
  }

  return `${session.model} · ${session.effort}`;
}

function getDesktopView() {
  if (typeof window === "undefined") {
    return "dashboard";
  }

  return new URLSearchParams(window.location.search).get("view") ?? "dashboard";
}

function shouldOpenSettingsFromQuery() {
  if (typeof window === "undefined") {
    return false;
  }

  return new URLSearchParams(window.location.search).get("settings") === "1";
}

function getProviderLabel(provider: CodexOverview["provider"] | null | undefined) {
  if (!provider) {
    return "Codex";
  }

  return provider.charAt(0).toUpperCase() + provider.slice(1);
}

const LOGO_ICON_SRC = "/logo-icon.png";
const DASHBOARD_REFRESH_INTERVAL_MS = 15_000;
const PANEL_REFRESH_INTERVAL_MS = 60_000;
const MIN_OVERVIEW_SPINNER_MS = 450;
const APP_VERSION_LABEL = `v${__TOKENMETER_VERSION__}`;
const REPOSITORY_URL = "https://github.com/lteawoo/TokenMeter";

function isDocumentVisible() {
  if (typeof document === "undefined") {
    return true;
  }

  return document.visibilityState === "visible";
}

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

function ReleaseStatusBadge({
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

function UpdateActionCard({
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
          ? "border-border/70 bg-secondary/20"
          : "border-border/70 bg-secondary/25"
      }
    >
      <CardContent className={compact ? "grid gap-3 p-3" : "grid gap-4 p-4"}>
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

type UsagePeriod = "7d" | "30d" | "all";

const USAGE_PERIOD_OPTIONS: Array<{ label: string; value: UsagePeriod }> = [
  { label: "7D", value: "7d" },
  { label: "30D", value: "30d" },
  { label: "All", value: "all" },
];

const ZERO_USAGE_TOTALS: CodexOverview["totals"] = {
  inputTokens: 0,
  cachedInputTokens: 0,
  outputTokens: 0,
  reasoningOutputTokens: 0,
  totalTokens: 0,
};
const EMPTY_SESSIONS: CodexSessionSummary[] = [];
const EMPTY_DAILY_USAGE: DailyUsageSummary[] = [];

function addUsageTotals(
  left: CodexOverview["totals"],
  right: CodexSessionSummary["totalUsage"] | CodexSessionSummary["lastUsage"],
) {
  if (!right) {
    return left;
  }

  return {
    inputTokens: left.inputTokens + right.inputTokens,
    cachedInputTokens: left.cachedInputTokens + right.cachedInputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
    reasoningOutputTokens:
      left.reasoningOutputTokens + right.reasoningOutputTokens,
    totalTokens: left.totalTokens + right.totalTokens,
  };
}

function getDailyWorkspaceValue(record: DailyUsageSummary) {
  return record.cwd ?? record.filePath ?? "";
}

function getUsagePeriodStartDate(todayKey: string, period: UsagePeriod) {
  if (period === "all") {
    return null;
  }

  const dayCount = period === "30d" ? 30 : 7;
  return getDateWindowKeys(todayKey, dayCount)[0] ?? todayKey;
}

function filterDailyUsageByPeriod(
  records: DailyUsageSummary[],
  todayKey: string,
  period: UsagePeriod,
) {
  const startDate = getUsagePeriodStartDate(todayKey, period);

  if (!startDate) {
    return records;
  }

  return records.filter(
    (record) => record.date >= startDate && record.date <= todayKey,
  );
}

function aggregateDailyUsageByDate(
  records: DailyUsageSummary[],
  todayKey: string,
) {
  const usageByDate = new Map<string, CodexOverview["totals"]>();

  records.forEach((record) => {
    usageByDate.set(
      record.date,
      addUsageTotals(usageByDate.get(record.date) ?? ZERO_USAGE_TOTALS, record.usage),
    );
  });

  return getLastSevenDateKeys(todayKey).map((date) => ({
    date,
    label: formatShortDateKey(date),
    dailyTokens: usageByDate.get(date)?.totalTokens ?? 0,
    totalTokens: usageByDate.get(date)?.totalTokens ?? 0,
    inputTokens: usageByDate.get(date)?.inputTokens ?? 0,
    cachedInputTokens: usageByDate.get(date)?.cachedInputTokens ?? 0,
    outputTokens: usageByDate.get(date)?.outputTokens ?? 0,
    reasoningOutputTokens: usageByDate.get(date)?.reasoningOutputTokens ?? 0,
  }));
}

function aggregateDailyUsageForPeriod(
  records: DailyUsageSummary[],
  todayKey: string,
  period: UsagePeriod,
) {
  const usageByDate = new Map<string, CodexOverview["totals"]>();

  records.forEach((record) => {
    usageByDate.set(
      record.date,
      addUsageTotals(usageByDate.get(record.date) ?? ZERO_USAGE_TOTALS, record.usage),
    );
  });

  const dateKeys =
    period === "all"
      ? Array.from(usageByDate.keys()).sort()
      : getDateWindowKeys(todayKey, period === "30d" ? 30 : 7);

  return dateKeys.map((date) => ({
    date,
    label: formatShortDateKey(date),
    dailyTokens: usageByDate.get(date)?.totalTokens ?? 0,
    totalTokens: usageByDate.get(date)?.totalTokens ?? 0,
    inputTokens: usageByDate.get(date)?.inputTokens ?? 0,
    cachedInputTokens: usageByDate.get(date)?.cachedInputTokens ?? 0,
    outputTokens: usageByDate.get(date)?.outputTokens ?? 0,
    reasoningOutputTokens: usageByDate.get(date)?.reasoningOutputTokens ?? 0,
  }));
}

function aggregateWorkspaceUsage(records: DailyUsageSummary[]) {
  const usageByWorkspace = new Map<
    string,
    { label: string; sessionCount: number; usage: CodexOverview["totals"] }
  >();

  records.forEach((record) => {
    const workspaceValue = getDailyWorkspaceValue(record);
    const key = workspaceValue || "unknown";
    const existing = usageByWorkspace.get(key);

    if (existing) {
      usageByWorkspace.set(key, {
        ...existing,
        sessionCount: existing.sessionCount + record.sessionCount,
        usage: addUsageTotals(existing.usage, record.usage),
      });
      return;
    }

    usageByWorkspace.set(key, {
      label: workspaceValue ? getWorkspaceLabel(workspaceValue) : "Unknown",
      sessionCount: record.sessionCount,
      usage: addUsageTotals(ZERO_USAGE_TOTALS, record.usage),
    });
  });

  return Array.from(usageByWorkspace.entries())
    .map(([value, summary]) => ({ value, ...summary }))
    .sort((left, right) => right.usage.totalTokens - left.usage.totalTokens);
}

function App() {
  const [overview, setOverview] = useState<CodexOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [overviewPending, setOverviewPending] = useState(false);
  const [manualRefreshFeedback, setManualRefreshFeedback] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [appUpdateState, setAppUpdateState] = useState<AppUpdateState>(() =>
    createInitialAppUpdateState(__TOKENMETER_VERSION__),
  );
  const [copiedHomebrewCommand, setCopiedHomebrewCommand] = useState(false);
  const [selectedWorkspace, setSelectedWorkspace] = useState(ALL_WORKSPACES_VALUE);
  const [usagePeriod, setUsagePeriod] = useState<UsagePeriod>("7d");
  const runtimeKind = getRuntimeKind();
  const desktopView = getDesktopView();
  const openSettingsFromQuery = shouldOpenSettingsFromQuery();
  const isDesktop = runtimeKind === "desktop";
  const isDesktopPanel = isDesktop && desktopView === "panel";
  const desktopWindowView = isDesktopPanel ? "panel" : "dashboard";
  const [windowVisible, setWindowVisible] = useState(() =>
    isDesktop ? true : isDocumentVisible(),
  );
  const [documentVisible, setDocumentVisible] = useState(() => isDocumentVisible());
  const overviewRef = useRef<CodexOverview | null>(null);
  const requestInFlightRef = useRef(false);
  const settingsRef = useRef<AppSettings>(DEFAULT_APP_SETTINGS);
  const manualRefreshTimerRef = useRef<number | null>(null);
  const surfaceVisible = isDesktop ? windowVisible && documentVisible : documentVisible;

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    return () => {
      if (manualRefreshTimerRef.current !== null) {
        window.clearTimeout(manualRefreshTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!copiedHomebrewCommand) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setCopiedHomebrewCommand(false);
    }, 1_800);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [copiedHomebrewCommand]);

  useEffect(() => {
    const applyResolvedTheme = () => {
      applyThemeMode(settings.themeMode);
    };

    applyResolvedTheme();

    if (settings.themeMode !== "system") {
      return;
    }

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    mediaQuery.addEventListener("change", applyResolvedTheme);

    return () => {
      mediaQuery.removeEventListener("change", applyResolvedTheme);
    };
  }, [settings.themeMode]);

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }

    const handleVisibilityChange = () => {
      setDocumentVisible(isDocumentVisible());
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (!isDesktop) {
      return;
    }

    let cancelled = false;
    let detach: (() => void) | undefined;

    void getDesktopWindowVisibility().then((visible) => {
      if (!cancelled) {
        setWindowVisible(visible);
      }
    });

    void listenForDesktopWindowVisibility(desktopWindowView, (visible) => {
      if (!cancelled) {
        setWindowVisible(visible);
      }
    }).then((unlisten) => {
      if (cancelled) {
        unlisten();
        return;
      }

      detach = unlisten;
    });

    return () => {
      cancelled = true;
      detach?.();
    };
  }, [desktopWindowView, isDesktop]);

  const hydrateSettings = useCallback(async () => {
    if (!isDesktop) {
      setSettingsLoaded(true);
      return;
    }

    try {
      const payload = await getAppSettings();
      startTransition(() => {
        settingsRef.current = payload;
        setSettings(payload);
        setSettingsDraft(payload);
      });
    } catch (requestError) {
      startTransition(() => {
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Failed to load TokenMeter settings.",
        );
      });
    } finally {
      setSettingsLoaded(true);
    }
  }, [isDesktop]);

  const loadOverview = useCallback(async () => {
    if (requestInFlightRef.current) {
      return;
    }

    requestInFlightRef.current = true;
    setOverviewPending(true);
    const startedAt = Date.now();
    const initialLoad = overviewRef.current === null;

    if (initialLoad) {
      setLoading(true);
    }

    try {
      const payload = await getCodexOverview();
      startTransition(() => {
        overviewRef.current = payload;
        setOverview(payload);
        setError(null);
      });
    } catch (requestError) {
      startTransition(() => {
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Failed to load TokenMeter data.",
        );
      });
    } finally {
      const elapsedMs = Date.now() - startedAt;
      const remainingSpinnerMs = Math.max(0, MIN_OVERVIEW_SPINNER_MS - elapsedMs);
      if (remainingSpinnerMs > 0) {
        await new Promise((resolve) => {
          window.setTimeout(resolve, remainingSpinnerMs);
        });
      }

      requestInFlightRef.current = false;
      setOverviewPending(false);
      setLoading(false);
    }
  }, []);

  const triggerManualOverviewRefresh = useCallback(async () => {
    if (manualRefreshTimerRef.current !== null) {
      window.clearTimeout(manualRefreshTimerRef.current);
      manualRefreshTimerRef.current = null;
    }

    setManualRefreshFeedback(true);
    await loadOverview();

    manualRefreshTimerRef.current = window.setTimeout(() => {
      setManualRefreshFeedback(false);
      manualRefreshTimerRef.current = null;
    }, MIN_OVERVIEW_SPINNER_MS);
  }, [loadOverview]);

  useEffect(() => {
    void hydrateSettings();
  }, [hydrateSettings]);

  useEffect(() => {
    if (!settingsOpen) {
      setSettingsDraft(settings);
    }
  }, [settings, settingsOpen]);

  useEffect(() => {
    if (!isDesktop) {
      return;
    }

    let cancelled = false;
    let detach: (() => void) | undefined;

    void listenForAppSettingsUpdates((nextSettings) => {
      if (cancelled) {
        return;
      }

      startTransition(() => {
        settingsRef.current = nextSettings;
        setSettings(nextSettings);
        if (!settingsOpen) {
          setSettingsDraft(nextSettings);
        }
      });
    }).then((unlisten) => {
      if (cancelled) {
        unlisten();
        return;
      }

      detach = unlisten;
    });

    return () => {
      cancelled = true;
      detach?.();
    };
  }, [isDesktop, settingsOpen]);

  useEffect(() => {
    if (!isDesktop) {
      return;
    }

    let cancelled = false;
    let detach: (() => void) | undefined;

    void getAppUpdateState()
      .then((state) => {
        if (!cancelled) {
          setAppUpdateState(state);
        }
      })
      .catch(() => {
        // Keep the local fallback state when desktop update state isn't ready yet.
      });

    void listenForAppUpdateStateChanges((state) => {
      if (!cancelled) {
        setAppUpdateState(state);
      }
    }).then((unlisten) => {
      if (cancelled) {
        unlisten();
        return;
      }

      detach = unlisten;
    });

    return () => {
      cancelled = true;
      detach?.();
    };
  }, [isDesktop]);

  useEffect(() => {
    if (!isDesktop || !surfaceVisible) {
      return;
    }

    void checkForAppUpdates(false)
      .then((state) => {
        setAppUpdateState(state);
      })
      .catch(() => {
        // Keep the current update state if the auto-check fails to start.
      });
  }, [isDesktop, surfaceVisible]);

  useEffect(() => {
    if (isDesktopPanel || !openSettingsFromQuery) {
      return;
    }

    setSettingsDraft(settingsRef.current);
    setSettingsError(null);
    setSettingsOpen(true);

    const url = new URL(window.location.href);
    url.searchParams.delete("settings");
    window.history.replaceState({}, "", url.toString());
  }, [isDesktopPanel, openSettingsFromQuery]);

  useEffect(() => {
    if (!settingsLoaded || !surfaceVisible) {
      return;
    }

    void loadOverview();
    const refreshIntervalMs = isDesktopPanel
      ? PANEL_REFRESH_INTERVAL_MS
      : DASHBOARD_REFRESH_INTERVAL_MS;
    const intervalId = window.setInterval(() => {
      void loadOverview();
    }, refreshIntervalMs);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isDesktopPanel, loadOverview, settingsLoaded, surfaceVisible]);

  const handleSaveSettings = useCallback(
    async (nextSettings: AppSettings) => {
      setSettingsError(null);
      setSettingsSaving(true);

      try {
        const savedSettings = isDesktop
          ? await saveAppSettings(nextSettings)
          : nextSettings;

        startTransition(() => {
          settingsRef.current = savedSettings;
          setSettings(savedSettings);
        });

        await loadOverview();
        setSettingsOpen(false);
      } catch (requestError) {
        setSettingsError(
          requestError instanceof Error
            ? requestError.message
            : "Failed to save settings.",
        );
      } finally {
        setSettingsSaving(false);
      }
    },
    [isDesktop, loadOverview],
  );

  const handleCheckForUpdates = useCallback(async () => {
    setAppUpdateState((currentState) => ({
      ...currentState,
      status: "checking",
      message: null,
    }));

    if (!isDesktop) {
      setAppUpdateState((currentState) => ({
        ...currentState,
        status: "offline",
        message: "Update checks are only available in the desktop app.",
      }));
      return;
    }

    try {
      const nextState = await checkForAppUpdates(true);
      setAppUpdateState(nextState);
    } catch (requestError) {
      setAppUpdateState((currentState) => ({
        ...currentState,
        status: "offline",
        message:
          requestError instanceof Error
            ? requestError.message
            : "Failed to check for updates.",
      }));
    }
  }, [isDesktop]);

  const handleOpenLatestRelease = useCallback(async () => {
    try {
      await openExternalUrl(appUpdateState.releaseUrl);
    } catch (requestError) {
      setAppUpdateState((currentState) => ({
        ...currentState,
        message:
          requestError instanceof Error
            ? requestError.message
            : "Failed to open the latest release.",
      }));
    }
  }, [appUpdateState.releaseUrl]);

  const handleOpenRepository = useCallback(async () => {
    try {
      await openExternalUrl(REPOSITORY_URL);
    } catch (requestError) {
      setAppUpdateState((currentState) => ({
        ...currentState,
        message:
          requestError instanceof Error
            ? requestError.message
            : "Failed to open the GitHub repository.",
      }));
    }
  }, []);

  const handleCopyHomebrewCommand = useCallback(async () => {
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard) {
        throw new Error("Clipboard access is unavailable.");
      }

      await navigator.clipboard.writeText(appUpdateState.homebrewUpgradeCommand);
      setCopiedHomebrewCommand(true);
    } catch {
      setAppUpdateState((currentState) => ({
        ...currentState,
        message: "Failed to copy the Homebrew upgrade command.",
      }));
    }
  }, [appUpdateState.homebrewUpgradeCommand]);

  const sessions = overview?.sessions ?? EMPTY_SESSIONS;
  const workspaceSummaries = useMemo(
    () => buildWorkspaceScopeSummaries(sessions),
    [sessions],
  );

  useEffect(() => {
    if (
      selectedWorkspace !== ALL_WORKSPACES_VALUE &&
      !workspaceSummaries.some((summary) => summary.value === selectedWorkspace)
    ) {
      setSelectedWorkspace(ALL_WORKSPACES_VALUE);
    }
  }, [selectedWorkspace, workspaceSummaries]);

  const filteredSessions = useMemo(() => {
    if (selectedWorkspace === ALL_WORKSPACES_VALUE) {
      return sessions;
    }

    return sessions.filter(
      (session) => getWorkspaceValue(session) === selectedWorkspace,
    );
  }, [selectedWorkspace, sessions]);

  const latest = filteredSessions[0] ?? null;
  const todayKey = getDateKeyFromIso(overview?.generatedAt);
  const dailyUsageRecords = overview?.dailyUsage ?? EMPTY_DAILY_USAGE;
  const filteredDailyUsageRecords = useMemo(() => {
    if (selectedWorkspace === ALL_WORKSPACES_VALUE) {
      return dailyUsageRecords;
    }

    return dailyUsageRecords.filter(
      (record) => getDailyWorkspaceValue(record) === selectedWorkspace,
    );
  }, [dailyUsageRecords, selectedWorkspace]);
  const dailyChartData = useMemo(
    () => aggregateDailyUsageByDate(filteredDailyUsageRecords, todayKey),
    [filteredDailyUsageRecords, todayKey],
  );
  const usagePeriodRecords = useMemo(
    () =>
      filterDailyUsageByPeriod(
        filteredDailyUsageRecords,
        todayKey,
        usagePeriod,
      ),
    [filteredDailyUsageRecords, todayKey, usagePeriod],
  );
  const usageChartData = useMemo(
    () =>
      aggregateDailyUsageForPeriod(
        usagePeriodRecords,
        todayKey,
        usagePeriod,
      ),
    [todayKey, usagePeriod, usagePeriodRecords],
  );
  const usagePeriodTotals = useMemo(
    () =>
      usagePeriodRecords.reduce(
        (acc, record) => addUsageTotals(acc, record.usage),
        ZERO_USAGE_TOTALS,
      ),
    [usagePeriodRecords],
  );
  const usageActiveDays = useMemo(
    () =>
      new Set(
        usagePeriodRecords
          .filter((record) => record.usage.totalTokens > 0)
          .map((record) => record.date),
      ).size,
    [usagePeriodRecords],
  );
  const usagePeriodAverage = Math.round(
    usagePeriodTotals.totalTokens / Math.max(usageActiveDays, 1),
  );
  const usagePeakDay = usageChartData.reduce(
    (peak, record) => (record.totalTokens > peak.totalTokens ? record : peak),
    usageChartData[0] ?? {
      date: todayKey,
      label: formatShortDateKey(todayKey),
      dailyTokens: 0,
      totalTokens: 0,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      reasoningOutputTokens: 0,
    },
  );
  const workspaceUsageRanking = useMemo(
    () => aggregateWorkspaceUsage(usagePeriodRecords),
    [usagePeriodRecords],
  );
  const todayDailyUsage = dailyChartData.at(-1) ?? {
    date: todayKey,
    label: formatShortDateKey(todayKey),
    dailyTokens: 0,
    totalTokens: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningOutputTokens: 0,
  };
  const todayUsage = todayDailyUsage.totalTokens;
  const sevenDayTotal = dailyChartData.reduce(
    (total, record) => total + record.totalTokens,
    0,
  );
  const dailyAverage = Math.round(sevenDayTotal / dailyChartData.length);
  const peakDay = dailyChartData.reduce(
    (peak, record) => (record.totalTokens > peak.totalTokens ? record : peak),
    dailyChartData[0] ?? {
      date: todayKey,
      label: formatShortDateKey(todayKey),
      dailyTokens: 0,
      totalTokens: 0,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      reasoningOutputTokens: 0,
    },
  );
  const providerLabel = getProviderLabel(overview?.provider);
  const refreshControlPending = overviewPending || manualRefreshFeedback;
  const compactUpdateCardVisible = shouldShowCompactUpdateCard(appUpdateState);
  const primaryRemaining = getRemainingPercent(latest?.primaryRateLimit?.usedPercent);
  const secondaryRemaining = getRemainingPercent(
    latest?.secondaryRateLimit?.usedPercent,
  );
  const selectedWorkspaceSummary =
    selectedWorkspace === ALL_WORKSPACES_VALUE
      ? null
      : workspaceSummaries.find((summary) => summary.value === selectedWorkspace) ?? null;
  const selectedWorkspaceLabel =
    selectedWorkspace === ALL_WORKSPACES_VALUE
      ? "All workspaces"
      : selectedWorkspaceSummary?.label ??
        "Workspace";
  const selectedWorkspaceScopeDetail =
    selectedWorkspaceSummary === null
      ? `${workspaceSummaries.length} workspace${workspaceSummaries.length === 1 ? "" : "s"}`
      : `${selectedWorkspaceSummary.label} · ${selectedWorkspaceSummary.sessionCount} session${selectedWorkspaceSummary.sessionCount === 1 ? "" : "s"}`;

  const topSessionChartData = useMemo(
    () =>
      [...filteredSessions]
        .sort(
          (left, right) =>
            (right.totalUsage?.totalTokens ?? 0) -
            (left.totalUsage?.totalTokens ?? 0),
        )
        .slice(0, 8)
        .reverse()
        .map((session) => ({
          label: getWorkspaceLabel(getWorkspaceValue(session)),
          totalTokens: session.totalUsage?.totalTokens ?? 0,
          lastTurnTokens: session.lastUsage?.totalTokens ?? 0,
          lastTurnShare:
            (session.totalUsage?.totalTokens ?? 0) > 0
              ? (((session.lastUsage?.totalTokens ?? 0) /
                  (session.totalUsage?.totalTokens ?? 0)) *
                  100)
              : 0,
        })),
    [filteredSessions],
  );

  const chartConfig = {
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

  if (isDesktopPanel) {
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
		                  src={LOGO_ICON_SRC}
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

            {compactUpdateCardVisible ? (
              <UpdateActionCard
                compact
                copiedHomebrewCommand={copiedHomebrewCommand}
                onCheck={() => {
                  void handleCheckForUpdates();
                }}
                onCopyHomebrew={() => {
                  void handleCopyHomebrewCommand();
                }}
                onOpenRelease={() => {
                  void handleOpenLatestRelease();
                }}
                state={appUpdateState}
              />
            ) : null}

	            {error ? (
	              <Card className="border-destructive/40 bg-destructive/10">
                <CardContent className="p-3 text-sm text-destructive">
                  {error}
                </CardContent>
              </Card>
            ) : null}

            {workspaceSummaries.length ? (
              <PanelWorkspaceSelector
                onSelect={setSelectedWorkspace}
                selectedValue={selectedWorkspace}
                summaries={workspaceSummaries}
                totalSessionCount={sessions.length}
              />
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
              <CompactStatTile
                label="5h left"
                value={`${primaryRemaining}%`}
              />
              <CompactStatTile
                label="Week left"
                value={`${secondaryRemaining}%`}
              />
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
            <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
              <div className="max-w-3xl space-y-5">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2.5 md:gap-3">
                    <img
                      alt="TokenMeter logo"
                      className="h-11 w-11 shrink-0 object-contain md:h-14 md:w-14"
                      src={LOGO_ICON_SRC}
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
                    Monitor local Codex activity in one place, including recent
                    session usage, plan-limit headroom, and token flow across
                    your active workspaces.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge className="bg-accent text-accent-foreground hover:bg-accent">
                    Provider: Codex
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
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:w-[22rem]">
                <Card className="border-border/80 bg-secondary/60">
                  <CardContent className="flex items-center gap-3 p-4">
                    <div className="rounded-full border border-border/80 bg-background/60 p-2 text-accent">
                      <ShieldCheck className="size-4" />
                    </div>
                    <div>
                      <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
                        5h plan limit
                      </p>
                      <p className="font-mono text-xl font-semibold">
                        {formatRemainingPercent(
                          latest?.primaryRateLimit?.usedPercent,
                        )}
                      </p>
                    </div>
                  </CardContent>
                </Card>
                <Card className="border-border/80 bg-secondary/60">
                  <CardContent className="flex items-center gap-3 p-4">
                    <div className="rounded-full border border-border/80 bg-background/60 p-2 text-accent">
                      <Clock3 className="size-4" />
                    </div>
                    <div>
                      <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
                        Weekly plan limit
                      </p>
                      <p className="font-mono text-xl font-semibold">
                        {formatRemainingPercent(
                          latest?.secondaryRateLimit?.usedPercent,
                        )}
                      </p>
                    </div>
                  </CardContent>
                </Card>
                <Button
                  variant="outline"
                  className="h-11 justify-between border-border/80 bg-background/55 font-mono sm:col-span-1"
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
                  className="h-11 justify-between border-border/80 bg-background/55 font-mono sm:col-span-1"
                  onClick={() => {
                    setSettingsDraft(settingsRef.current);
                    setSettingsError(null);
                    setSettingsOpen(true);
                  }}
                  type="button"
                >
                  Settings
                  <Settings2 className="size-4" />
                </Button>
              </div>
            </div>
            {workspaceSummaries.length ? (
              <DashboardWorkspaceSelector
                onSelect={setSelectedWorkspace}
                selectedValue={selectedWorkspace}
                summaries={workspaceSummaries}
                totalSessionCount={sessions.length}
              />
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
                        config={chartConfig}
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
                    <Badge
                      className={
                        latest?.status === "active"
                          ? "bg-accent text-accent-foreground hover:bg-accent"
                          : "bg-secondary text-secondary-foreground"
                      }
                    >
                      {latest?.status ?? "none"}
                    </Badge>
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
                        onClick={() => {
                          setUsagePeriod(option.value);
                        }}
                        type="button"
                        variant={usagePeriod === option.value ? "secondary" : "ghost"}
                      >
                        {option.label}
                      </Button>
                    ))}
                  </div>
                </CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                  <CompactStatTile
                    label="Total tokens"
                    value={formatCompactTokenNumber(usagePeriodTotals.totalTokens)}
                  />
                  <CompactStatTile
                    label="Avg / active day"
                    value={formatCompactTokenNumber(usagePeriodAverage)}
                  />
                  <CompactStatTile
                    label="Peak day"
                    value={formatCompactTokenNumber(usagePeakDay.totalTokens)}
                  />
                  <CompactStatTile
                    label="Active days"
                    value={formatNumber(usageActiveDays)}
                  />
                </CardContent>
              </Card>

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
                        config={chartConfig}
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
                        config={chartConfig}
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
                      Recent Codex sessions with model, status, token usage, and
                      rate-limit load.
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
                        <TableHead className="text-right">Primary usage</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredSessions.length ? (
                        filteredSessions.map((session) => (
                          <TableRow key={session.id}>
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
                              {formatModelLabel(session)}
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
                            <TableCell className="text-right font-mono">
                              {formatPercent(session.primaryRateLimit?.usedPercent)}
                            </TableCell>
                          </TableRow>
                        ))
                      ) : (
                        <TableRow>
                          <TableCell
                            className="h-24 text-center text-muted-foreground"
                            colSpan={6}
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
      <SettingsSheet
        error={settingsError}
        onChange={setSettingsDraft}
        onClose={() => {
          setSettingsOpen(false);
          setSettingsError(null);
        }}
        onSave={handleSaveSettings}
        open={settingsOpen}
        runtimeKind={runtimeKind}
        saving={settingsSaving}
        settings={settingsDraft}
        supplementaryContent={
          <UpdateActionCard
            copiedHomebrewCommand={copiedHomebrewCommand}
            onCheck={() => {
              void handleCheckForUpdates();
            }}
            onCopyHomebrew={() => {
              void handleCopyHomebrewCommand();
            }}
            onOpenRelease={() => {
              void handleOpenLatestRelease();
            }}
            state={appUpdateState}
          />
        }
      />
      </main>
    </TooltipProvider>
  );
}

export default App;
