import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { mergeProviderOverviews } from "@tokenmeter/core";
import type {
  DailyUsageSummary,
  ProviderScope,
  SessionSummary,
  UsageOverview,
  UsageTotals,
} from "@tokenmeter/core";
import type { AppSettings } from "@/lib/app-settings";
import type { AppUpdateState } from "@/lib/app-updates";

import App from "./App";

async function openDashboardTab(name: string) {
  const tab = screen.getByRole("tab", { name });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);

  return within(await screen.findByRole("tabpanel", { name }));
}

function expectMetric(label: HTMLElement, value: string) {
  expect(within(label.parentElement!).getByText(value, { exact: true })).toBeVisible();
}

const getProviderOverviewMock = vi.hoisted(() => vi.fn());
const checkForAppUpdatesMock = vi.hoisted(() => vi.fn());
const getAppUpdateStateMock = vi.hoisted(() => vi.fn());
const getDesktopWindowVisibilityMock = vi.hoisted(() => vi.fn());
const getRuntimeKindMock = vi.hoisted(() => vi.fn());
const getAppSettingsMock = vi.hoisted(() => vi.fn());
const listenForAntigravityQuotaUpdatesMock = vi.hoisted(() => vi.fn());
const listenForAppUpdateStateChangesMock = vi.hoisted(() => vi.fn());
const listenForAppSettingsUpdatesMock = vi.hoisted(() => vi.fn());
const listenForDesktopWindowVisibilityMock = vi.hoisted(() => vi.fn());
const openExternalUrlMock = vi.hoisted(() => vi.fn());
const openDashboardViewMock = vi.hoisted(() => vi.fn());
const openDashboardSettingsViewMock = vi.hoisted(() => vi.fn());
const saveAppSettingsMock = vi.hoisted(() => vi.fn());

let settingsUpdateListener:
  | ((settings: AppSettings) => void)
  | null = null;
let antigravityQuotaListener: (() => void) | null = null;
let desktopWindowVisibilityListener:
  | ((visible: boolean) => void)
  | null = null;
let documentVisibilityState: DocumentVisibilityState = "visible";

vi.mock("@/lib/provider-overview", () => ({
  checkForAppUpdates: checkForAppUpdatesMock,
  getProviderOverview: getProviderOverviewMock,
  getAppUpdateState: getAppUpdateStateMock,
  getDesktopWindowVisibility: getDesktopWindowVisibilityMock,
  getAppSettings: getAppSettingsMock,
  getRuntimeKind: getRuntimeKindMock,
  listenForAntigravityQuotaUpdates: listenForAntigravityQuotaUpdatesMock,
  listenForAppUpdateStateChanges: listenForAppUpdateStateChangesMock,
  listenForAppSettingsUpdates: listenForAppSettingsUpdatesMock,
  listenForDesktopWindowVisibility: listenForDesktopWindowVisibilityMock,
  openExternalUrl: openExternalUrlMock,
  openDashboardView: openDashboardViewMock,
  openDashboardSettingsView: openDashboardSettingsViewMock,
  saveAppSettings: saveAppSettingsMock,
}));

vi.mock("@/components/ui/chart", () => ({
  ChartContainer: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  ChartLegend: () => null,
  ChartLegendContent: () => null,
  ChartTooltip: () => null,
  ChartTooltipContent: () => null,
}));

vi.mock("recharts", () => ({
  AreaChart: ({ data }: { data: unknown }) => (
    <div data-chart={JSON.stringify(data)} data-testid="area-chart" />
  ),
  BarChart: ({ data }: { data: unknown }) => (
    <div data-chart={JSON.stringify(data)} data-testid="bar-chart" />
  ),
  ReferenceLine: () => null,
  Area: () => null,
  Bar: () => null,
  CartesianGrid: () => null,
  XAxis: () => null,
  YAxis: () => null,
}));

function createUsageTotals(totalTokens: number): UsageTotals {
  return {
    inputTokens: totalTokens,
    cachedInputTokens: 0,
    outputTokens: Math.floor(totalTokens / 10),
    reasoningOutputTokens: Math.floor(totalTokens / 20),
    totalTokens,
  };
}

function createSession(
  overrides: Partial<SessionSummary> & Pick<SessionSummary, "id" | "cwd" | "updatedAt">,
): SessionSummary {
  return {
    provider: overrides.provider ?? "codex",
    id: overrides.id,
    filePath: `/tmp/${overrides.id}.jsonl`,
    fileName: `${overrides.id}.jsonl`,
    model: "gpt-5.4",
    effort: "high",
    cwd: overrides.cwd,
    updatedAt: overrides.updatedAt,
    totalUsage: overrides.totalUsage ?? createUsageTotals(1000),
    lastUsage: overrides.lastUsage ?? createUsageTotals(100),
    primaryRateLimit: overrides.primaryRateLimit ?? {
      usedPercent: 10,
      windowMinutes: 300,
      resetsAt: "2026-03-22T12:00:00.000Z",
    },
    secondaryRateLimit: overrides.secondaryRateLimit ?? {
      usedPercent: 20,
      windowMinutes: 10080,
      resetsAt: "2026-03-25T12:00:00.000Z",
    },
    status: overrides.status ?? "idle",
  };
}

function createDailyUsage(
  overrides: Pick<DailyUsageSummary, "date" | "cwd"> &
    Partial<DailyUsageSummary>,
): DailyUsageSummary {
  return {
    provider: overrides.provider ?? "codex",
    date: overrides.date,
    cwd: overrides.cwd,
    filePath: overrides.filePath ?? null,
    sessionCount: overrides.sessionCount ?? 1,
    usage: overrides.usage ?? createUsageTotals(1000),
  };
}

const overview: UsageOverview = {
  provider: "codex",
  capabilities: { rateLimits: true, reasoningTokens: true },
  generatedAt: "2026-03-22T08:40:00.000Z",
  sessionsDir: "/Users/twlee/.codex/sessions",
  sessions: [
    createSession({
      id: "projects-1",
      cwd: "/Users/twlee/projects",
      updatedAt: "2026-03-22T08:39:00.000Z",
      totalUsage: createUsageTotals(4000),
      lastUsage: createUsageTotals(400),
      status: "active",
    }),
    createSession({
      id: "memeplate-1",
      cwd: "/Users/twlee/projects/memeplate",
      updatedAt: "2026-03-22T08:37:00.000Z",
      totalUsage: createUsageTotals(2000),
      lastUsage: createUsageTotals(200),
      status: "active",
    }),
    createSession({
      id: "memeplate-2",
      cwd: "/Users/twlee/projects/memeplate",
      updatedAt: "2026-03-22T08:35:00.000Z",
      totalUsage: createUsageTotals(1500),
      lastUsage: createUsageTotals(150),
    }),
    createSession({
      id: "skills-1",
      cwd: "/Users/twlee/projects/my-skills",
      updatedAt: "2026-03-22T08:33:00.000Z",
      totalUsage: createUsageTotals(900),
      lastUsage: createUsageTotals(90),
    }),
  ],
  dailyUsage: [
    createDailyUsage({
      date: "2026-03-20",
      cwd: "/Users/twlee/projects",
      usage: createUsageTotals(500),
    }),
    createDailyUsage({
      date: "2026-03-21",
      cwd: "/Users/twlee/projects/memeplate",
      usage: createUsageTotals(1200),
    }),
    createDailyUsage({
      date: "2026-03-22",
      cwd: "/Users/twlee/projects/memeplate",
      sessionCount: 2,
      usage: createUsageTotals(3500),
    }),
    createDailyUsage({
      date: "2026-03-22",
      cwd: "/Users/twlee/projects/my-skills",
      usage: createUsageTotals(900),
    }),
  ],
  latestSession: null,
  totals: createUsageTotals(8400),
  lastTurnTotals: createUsageTotals(840),
};

overview.latestSession = overview.sessions[0];

const antigravityUsage = {
  inputTokens: 224,
  cachedInputTokens: 80,
  outputTokens: 25,
  reasoningOutputTokens: 0,
  totalTokens: 329,
};
const antigravityLastUsage: UsageTotals = {
  inputTokens: 40,
  cachedInputTokens: 0,
  outputTokens: 4,
  reasoningOutputTokens: 0,
  totalTokens: 44,
};
const antigravitySession: SessionSummary = {
  ...createSession({
    provider: "antigravity",
    id: "antigravity-session",
    cwd: "/Users/twlee/projects/gemini-work",
    updatedAt: "2026-03-22T08:38:00.000Z",
    totalUsage: antigravityUsage,
    lastUsage: antigravityLastUsage,
  }),
  model: "gemini-3.1-pro",
  effort: null,
  primaryRateLimit: null,
  secondaryRateLimit: null,
};
const antigravityOverview: UsageOverview = {
  provider: "antigravity",
  capabilities: { rateLimits: false, reasoningTokens: false },
  generatedAt: overview.generatedAt,
  sessionsDir: "/Users/twlee/.gemini/antigravity-cli/brain",
  latestSession: antigravitySession,
  sessions: [antigravitySession],
  dailyUsage: [
    createDailyUsage({
      provider: "antigravity",
      date: "2026-03-22",
      cwd: antigravitySession.cwd,
      usage: antigravityUsage,
    }),
  ],
  totals: antigravityUsage,
  lastTurnTotals: antigravityLastUsage,
};

const sharedWorkspace = "/Users/twlee/projects/memeplate";
const sharedCodexSession = createSession({
  id: "shared-session",
  cwd: sharedWorkspace,
  updatedAt: "2026-03-22T08:37:00.000Z",
  totalUsage: createUsageTotals(3_000),
});
const sharedAntigravitySession: SessionSummary = {
  ...antigravitySession,
  id: sharedCodexSession.id,
  filePath: "/tmp/shared-antigravity-session.jsonl",
  cwd: sharedWorkspace,
  updatedAt: "2026-03-22T08:39:00.000Z",
  totalUsage: createUsageTotals(3_000),
};
const allOverview: UsageOverview = {
  ...mergeProviderOverviews([
    {
      provider: "codex",
      sessionsDir: overview.sessionsDir,
      sessions: [sharedCodexSession],
      dailyUsage: [
        createDailyUsage({ date: "2026-03-22", cwd: sharedWorkspace, usage: createUsageTotals(3_000) }),
      ],
    },
    {
      provider: "antigravity",
      sessionsDir: antigravityOverview.sessionsDir,
      sessions: [sharedAntigravitySession, antigravitySession],
      dailyUsage: [
        createDailyUsage({ date: "2026-03-07", cwd: sharedWorkspace, provider: "antigravity", usage: createUsageTotals(2_000) }),
        createDailyUsage({ date: "2026-03-22", cwd: sharedWorkspace, provider: "antigravity" }),
        createDailyUsage({ date: "2026-03-22", cwd: antigravitySession.cwd, provider: "antigravity" }),
      ],
    },
  ], 12),
  generatedAt: overview.generatedAt,
};

function mockProviderOverviews() {
  const overviews: Record<ProviderScope, UsageOverview> = {
    all: allOverview,
    codex: overview,
    antigravity: antigravityOverview,
  };
  getProviderOverviewMock.mockImplementation(async (provider: ProviderScope) => overviews[provider]);
}

function setDocumentVisibilityState(nextState: DocumentVisibilityState) {
  documentVisibilityState = nextState;
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
}

function emitDesktopWindowVisibility(visible: boolean) {
  act(() => { desktopWindowVisibilityListener?.(visible); });
}

const desktopSettings: AppSettings = {
  codexRootPath: "/Users/twlee/.codex",
  activeProvider: "codex",
  trayProvider: "codex",
  antigravityRootPath: "/Users/twlee/.gemini/antigravity-cli",
  themeMode: "light" as const,
  trayMetricMode: "both" as const,
  trayPresentationMode: "text-only" as const,
  trayShowResetTime: true,
};

const latestAppUpdateState: AppUpdateState = {
  status: "latest",
  currentVersion: "0.1.2",
  latestVersion: "0.1.2",
  releaseUrl: "https://github.com/lteawoo/TokenMeter/releases/tag/v0.1.2",
  checkedAt: "2026-03-22T08:30:00.000Z",
  message: null,
  homebrewUpgradeCommand: "brew update && brew upgrade --cask tokenmeter",
};

describe("App workspace scope selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getProviderOverviewMock.mockResolvedValue(overview);
    checkForAppUpdatesMock.mockResolvedValue(latestAppUpdateState);
    getAppUpdateStateMock.mockResolvedValue(latestAppUpdateState);
    getDesktopWindowVisibilityMock.mockResolvedValue(true);
    getAppSettingsMock.mockResolvedValue(desktopSettings);
    getRuntimeKindMock.mockReturnValue("web");
    openExternalUrlMock.mockResolvedValue(undefined);
    saveAppSettingsMock.mockImplementation(async (settings) => settings);
    settingsUpdateListener = null;
    antigravityQuotaListener = null;
    desktopWindowVisibilityListener = null;
    documentVisibilityState = "visible";
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => documentVisibilityState,
    });
    listenForAppSettingsUpdatesMock.mockImplementation(async (listener) => {
      settingsUpdateListener = listener;
      return () => {
        settingsUpdateListener = null;
      };
    });
    listenForAntigravityQuotaUpdatesMock.mockImplementation(async (listener) => {
      antigravityQuotaListener = listener;
      return () => {
        antigravityQuotaListener = null;
      };
    });
    listenForAppUpdateStateChangesMock.mockImplementation(async (listener) => {
      return () => {
        void listener;
      };
    });
    listenForDesktopWindowVisibilityMock.mockImplementation(async (_view, listener) => {
      desktopWindowVisibilityListener = listener;
      return () => {
        desktopWindowVisibilityListener = null;
      };
    });
    openDashboardSettingsViewMock.mockResolvedValue(undefined);
    window.history.replaceState({}, "", "/");
    document.documentElement.dataset.theme = "dark";
  });

  it("filters dashboard summaries, charts, and session ledger by selected workspace", async () => {
    render(<App />);

    expect(screen.getByText(/v\d+\.\d+\.\d+ · CHECK UPDATES/)).toBeInTheDocument();

    const scope = await screen.findByRole("button", { name: /Workspace scope/ });
    fireEvent.click(scope);
    fireEvent.click(await screen.findByRole("option", { name: /projects\/memeplate/i }));

    expect(scope).toHaveAccessibleName(/projects\/memeplate/);
    expect(screen.getAllByText("3,500").length).toBeGreaterThan(0);

    const areaChart = screen.getByTestId("area-chart");
    expect(areaChart.dataset.chart).toContain("\"dailyTokens\":3500");
    expect(areaChart.dataset.chart).not.toContain("\"dailyTokens\":900");

    const usageTab = screen.getByRole("tab", { name: "Usage" });
    fireEvent.mouseDown(usageTab);
    fireEvent.click(usageTab);

    await waitFor(() => {
      expect(usageTab).toHaveAttribute("aria-selected", "true");
    });

    const usageAreaChart = screen.getByTestId("area-chart");
    const barChart = screen.getByTestId("bar-chart");
    expect(usageAreaChart.dataset.chart).toContain("\"totalTokens\":3500");
    expect(usageAreaChart.dataset.chart).not.toContain("\"totalTokens\":900");
    expect(barChart.dataset.chart).toContain("projects/memeplate");
    expect(barChart.dataset.chart).not.toContain("my-skills");

    const sessionsTab = screen.getByRole("tab", { name: "Sessions" });
    fireEvent.mouseDown(sessionsTab);
    fireEvent.click(sessionsTab);

    await waitFor(() => {
      expect(sessionsTab).toHaveAttribute("aria-selected", "true");
    });

    expect(screen.getAllByText("/Users/twlee/projects/memeplate").length).toBeGreaterThan(0);
    const ledgerTable = screen.getByRole("table");
    expect(within(ledgerTable).getAllByRole("row")).toHaveLength(3);
    expect(
      within(ledgerTable).queryByText("/Users/twlee/projects/my-skills"),
    ).not.toBeInTheDocument();
  });

  it("shows the models for the selected day and restores the period ranking", async () => {
    getProviderOverviewMock.mockResolvedValue({
      ...overview,
      dailyUsage: [
        { ...createDailyUsage({ date: "2026-03-21", cwd: "/work", usage: createUsageTotals(90) }), modelTokens: { alpha: 90 } },
        { ...createDailyUsage({ date: "2026-03-22", cwd: "/work", usage: createUsageTotals(10) }), modelTokens: { beta: 10 } },
      ],
    });
    render(<App />);
    const date = await screen.findByRole("combobox", { name: "Model ranking date" });
    await screen.findByText(/alpha/);
    fireEvent.change(date, { target: { value: "2026-03-22" } });
    expect(screen.queryByText(/alpha/)).toBeNull();
    expect(screen.getByText(/beta/)).toBeVisible();
    fireEvent.change(date, { target: { value: "" } });
    expect(screen.getByText(/alpha/)).toBeVisible();
  });

  it("describes the session ledger in the Sessions tab", async () => {
    render(<App />);

    const sessionsTab = await screen.findByRole("tab", { name: "Sessions" });
    fireEvent.mouseDown(sessionsTab);
    fireEvent.click(sessionsTab);

    const sessionsPanel = within(await screen.findByRole("tabpanel", { name: "Sessions" }));
    expect(sessionsPanel.getByText("Session ledger")).toBeInTheDocument();
    expect(sessionsPanel.queryByText(/shadcn Table/)).not.toBeInTheDocument();
    expect(sessionsPanel.getByRole("columnheader", { name: "Session total" })).toBeVisible();
  });

  it("updates usage metrics, workspace ranks, and chart data for each period", async () => {
    const usageByDateAndWorkspace: [date: string, workspace: string, totalTokens: number][] = [
      ["2026-02-08", "legacy", 10_000],
      ["2026-02-21", "alpha", 6_000],
      ["2026-03-15", "beta", 500],
      ["2026-03-16", "alpha", 1_000],
      ["2026-03-22", "alpha", 1_000],
      ["2026-03-22", "beta", 3_000],
    ];
    const dailyUsage = usageByDateAndWorkspace.map(([date, workspace, totalTokens]) =>
      createDailyUsage({
        date,
        cwd: `/projects/${workspace}`,
        usage: {
          totalTokens,
          inputTokens: totalTokens * 0.8,
          cachedInputTokens: totalTokens * 0.2,
          outputTokens: totalTokens * 0.15,
          reasoningOutputTokens: totalTokens * 0.05,
        },
      }),
    );
    getProviderOverviewMock.mockResolvedValue({ ...overview, dailyUsage });
    render(<App />);
    await screen.findByRole("button", { name: /Workspace scope/ });
    const usagePanel = await openDashboardTab("Usage");

    const periods = [
      {
        button: "7D",
        total: "5.0K",
        average: "2.5K",
        peak: "4.0K",
        active: "2",
        mix: [4000, 1000, 750, 250],
        ranking: [["beta", "3.0K"], ["alpha", "2.0K"]],
        points: 7,
        start: "2026-03-16",
        activePoints: [["2026-03-16", 1000], ["2026-03-22", 4000]],
      },
      {
        button: "30D",
        total: "12K",
        average: "2.9K",
        peak: "6.0K",
        active: "4",
        mix: [9200, 2300, 1725, 575],
        ranking: [["alpha", "8.0K"], ["beta", "3.5K"]],
        points: 30,
        start: "2026-02-21",
        activePoints: [
          ["2026-02-21", 6000],
          ["2026-03-15", 500],
          ["2026-03-16", 1000],
          ["2026-03-22", 4000],
        ],
      },
      {
        button: "All",
        total: "22K",
        average: "4.3K",
        peak: "10K",
        active: "5",
        mix: [17200, 4300, 3225, 1075],
        ranking: [["legacy", "10K"], ["alpha", "8.0K"], ["beta", "3.5K"]],
        points: 5,
        start: "2026-02-08",
        activePoints: [
          ["2026-02-08", 10000],
          ["2026-02-21", 6000],
          ["2026-03-15", 500],
          ["2026-03-16", 1000],
          ["2026-03-22", 4000],
        ],
      },
    ];

    for (const period of periods) {
      fireEvent.click(usagePanel.getByRole("button", { name: period.button }));
      expectMetric(usagePanel.getByText("Total tokens"), period.total);
      expectMetric(usagePanel.getByText("Avg / active day"), period.average);
      expectMetric(usagePanel.getByText("Peak day"), period.peak);
      expectMetric(usagePanel.getByText("Active days"), period.active);

      const mix = within(usagePanel.getByText("Token mix").parentElement!.parentElement!);
      ["Input", "Cached input", "Output", "Reasoning output"].forEach((label, index) => {
        expectMetric(mix.getByText(label), period.mix[index].toLocaleString());
      });

      const ranking = within(usagePanel.getByText("Workspace usage").parentElement!.parentElement!);
      const rankedLabels = ranking.getAllByText(/^projects\//);
      expect(rankedLabels.map((label) => label.textContent)).toEqual(
        period.ranking.map(([workspace]) => `projects/${workspace}`),
      );
      rankedLabels.forEach((label, index) => {
        const row = within(label.parentElement!.parentElement!);
        expect(row.getByText(period.ranking[index][1])).toBeVisible();
      });

      const chart = JSON.parse(usagePanel.getByTestId("area-chart").dataset.chart!) as {
        date: string;
        totalTokens: number;
      }[];
      expect(chart).toHaveLength(period.points);
      expect(chart[0].date).toBe(period.start);
      expect(chart.filter((point) => point.totalTokens > 0).map((point) => [point.date, point.totalTokens]))
        .toEqual(period.activePoints);
      expect(chart.at(-1)).toMatchObject({
        date: "2026-03-22",
        inputTokens: 3200,
        cachedInputTokens: 800,
        outputTokens: 600,
        reasoningOutputTokens: 200,
      });
    }
  });

  it("shows zero-filled overview metrics and empty Usage and Sessions states", async () => {
    getProviderOverviewMock.mockResolvedValue({
      ...overview,
      sessions: [],
      dailyUsage: [],
      latestSession: null,
      totals: createUsageTotals(0),
      lastTurnTotals: createUsageTotals(0),
    });
    render(<App />);

    expectMetric(await screen.findByText("Total tokens"), "0");
    expectMetric(screen.getByText("Daily average"), "0");
    expectMetric(screen.getByText("Peak day"), "0");
    expect(screen.getByText("No usage in this period.")).toBeVisible();
    expect(screen.getByText("No recent session detected yet.")).toBeVisible();

    const overviewChart = JSON.parse(screen.getByTestId("area-chart").dataset.chart!);
    expect(overviewChart).toHaveLength(7);
    expect(overviewChart).toEqual(Array.from({ length: 7 }, () => expect.objectContaining({ dailyTokens: 0 })));
    expect(screen.queryByText("No daily usage found.")).not.toBeInTheDocument();

    const usagePanel = await openDashboardTab("Usage");
    fireEvent.click(usagePanel.getByRole("button", { name: "All" }));
    for (const label of ["Total tokens", "Avg / active day", "Peak day", "Active days"]) {
      expectMetric(usagePanel.getByText(label), "0");
    }
    expect(usagePanel.getByText("No usage data available for this period.")).toBeVisible();
    expect(usagePanel.getByText("No workspace usage found.")).toBeVisible();
    expect(usagePanel.getByText("No session comparison data available.")).toBeVisible();

    const sessionsPanel = await openDashboardTab("Sessions");
    expect(sessionsPanel.getByText("No sessions found for the selected workspace.")).toBeVisible();
  });

  it("uses a narrow-width listbox selector in panel mode and keeps the active scope visible", async () => {
    getRuntimeKindMock.mockReturnValue("desktop");
    window.history.replaceState({}, "", "/?view=panel");

    render(<App />);

    const trigger = await screen.findByRole("button", {
      name: /all workspaces/i,
    });

    fireEvent.keyDown(trigger, { key: "ArrowDown" });

    const listbox = await screen.findByRole("listbox", {
      name: /workspace scope/i,
    });
    expect(listbox).toBeInTheDocument();

    const skillsOption = await screen.findByRole("option", {
      name: /projects\/my-skills/i,
    });
    fireEvent.keyDown(skillsOption, { key: "Enter" });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /projects\/my-skills/i }),
      ).toBeInTheDocument();
    });

    expect(screen.getByText("projects/my-skills · 1 session")).toBeInTheDocument();
    expect(screen.getAllByText("900").length).toBeGreaterThan(0);
    expect(screen.getByText("Input today")).toBeInTheDocument();
    expect(screen.getByText("Output today")).toBeInTheDocument();
    expect(screen.getByText("90")).toBeInTheDocument();
  });

  it("shows only weekly limits for a weekly-only Codex session with zero usage", async () => {
    const session = {
      ...overview.sessions[0],
      primaryRateLimit: null,
      secondaryRateLimit: { usedPercent: 0, windowMinutes: 10080, resetsAt: null },
    };
    getProviderOverviewMock.mockResolvedValue({ ...overview, sessions: [session], latestSession: session });
    render(<App />);

    expectMetric(await screen.findByText("Week"), "100%");
    expect(screen.queryByText("5h")).not.toBeInTheDocument();
    const sessions = await openDashboardTab("Sessions");
    expect(sessions.getByRole("columnheader", { name: "Week left" })).toBeVisible();
    expect(sessions.queryByRole("columnheader", { name: "5h left" })).not.toBeInTheDocument();
    expect(sessions.getByRole("cell", { name: "100%" })).toBeVisible();
  });

  it("switches the dashboard to Antigravity and hides unavailable plan limits", async () => {
    getRuntimeKindMock.mockReturnValue("desktop");
    mockProviderOverviews();
    render(<App />);

    await screen.findByText("90%", { exact: true });
    expectMetric(screen.getByText("5h"), "90%");
    expectMetric(screen.getByText("Week"), "80%");

    const switcher = within(screen.getByRole("group", { name: "Provider" }));
    expect(switcher.getByRole("button", { name: "Codex", pressed: true })).toBeVisible();
    fireEvent.click(switcher.getByRole("button", { name: "Antigravity", pressed: false }));

    expect(switcher.getByRole("button", { name: "Antigravity", pressed: true })).toBeVisible();
    expect(within(screen.getByRole("group", { name: "Provider" })).getByRole("button", { name: "Antigravity", pressed: true })).toBeVisible();
    expect(screen.queryByRole("region", { name: "Plan limits" })).not.toBeInTheDocument();
    expect(screen.queryByText("100%", { exact: true })).not.toBeInTheDocument();

    const sessions = await openDashboardTab("Sessions");
    const row = await sessions.findByRole("row", { name: /gemini-3\.1-pro/ });
    expect(within(row).getByRole("cell", { name: "329" })).toBeVisible();
    expect(sessions.queryByRole("columnheader", { name: /5h usage|weekly usage/i })).not.toBeInTheDocument();
    expect(getProviderOverviewMock).toHaveBeenLastCalledWith("antigravity");
    await waitFor(() => {
      expect(saveAppSettingsMock).toHaveBeenCalledWith({
        ...desktopSettings,
        activeProvider: "antigravity",
      });
    });
  });

  it("switches the compact panel to Antigravity and saves the selection", async () => {
    getRuntimeKindMock.mockReturnValue("desktop");
    window.history.replaceState({}, "", "/?view=panel");
    mockProviderOverviews();
    render(<App />);

    await screen.findByText("90%", { exact: true });
    const switcher = within(screen.getByRole("group", { name: "Provider" }));
    fireEvent.click(switcher.getByRole("button", { name: "Antigravity" }));

    expect(switcher.getByRole("button", { name: "Antigravity", pressed: true })).toBeVisible();
    expect(screen.getAllByText("Antigravity")).toHaveLength(1);
    expect(await screen.findByText("gemini-3.1-pro")).toBeVisible();
    expectMetric(screen.getByText("Today"), "329");
    expect(screen.queryByText("5h left")).not.toBeInTheDocument();
    expect(screen.queryByText("Week left")).not.toBeInTheDocument();
    expect(screen.queryByText("100%", { exact: true })).not.toBeInTheDocument();
    expect(getProviderOverviewMock).toHaveBeenLastCalledWith("antigravity");
    await waitFor(() => {
      expect(saveAppSettingsMock).toHaveBeenCalledWith({
        ...desktopSettings,
        activeProvider: "antigravity",
      });
    });
  });

  it("combines the dashboard by workspace and period while retaining provider attribution", async () => {
    mockProviderOverviews();
    render(<App />);

    const switcher = within(screen.getByRole("group", { name: "Provider" }));
    expect(switcher.getAllByRole("button").map((button) => button.textContent))
      .toEqual(["All", "Codex", "Antigravity"]);
    await screen.findByText("90%");
    fireEvent.click(switcher.getByRole("button", { name: "All" }));

    const planLimits = within(await screen.findByRole("region", { name: "Plan limits" }));
    expect(getProviderOverviewMock).toHaveBeenLastCalledWith("all");
    expect(within(screen.getByRole("group", { name: "Provider" })).getByRole("button", { name: "All", pressed: true })).toBeVisible();
    expect(planLimits.getByRole("heading", { name: "Codex" })).toBeVisible();
    expectMetric(planLimits.getByText("5h"), "90%");
    expectMetric(planLimits.getByText("Week"), "80%");
    const recent = within(screen.getByRole("region", { name: "Recent sessions" }));
    expect(recent.getAllByText("Antigravity").length).toBeGreaterThan(0);
    expect(recent.getAllByText(/gemini-3.1-pro/)[0]).toBeVisible();

    const scope = screen.getByRole("button", { name: /Workspace scope/ });
    fireEvent.click(scope);
    const sharedOption = await screen.findByRole("option", { name: /projects\/memeplate/ });
    expect(within(sharedOption).getByText(/^2 sessions/)).toBeVisible();
    fireEvent.click(sharedOption);
    expect(screen.getByTestId("area-chart").dataset.chart).toContain('"dailyTokens":4000');

    const usage = await openDashboardTab("Usage");
    const mix = within(usage.getByRole("region", { name: "Provider mix" }));
    expect(mix.getByText("3,000 tokens · 75.0%")).toBeVisible();
    expect(mix.getByText("1,000 tokens · 25.0%")).toBeVisible();
    expect(mix.getByRole("progressbar", { name: "Codex token share", value: { now: 75 } })).toBeVisible();
    expect(mix.getByRole("progressbar", { name: "Antigravity token share", value: { now: 25 } })).toBeVisible();

    fireEvent.click(usage.getByRole("button", { name: "30D" }));
    expect(mix.getAllByText("3,000 tokens · 50.0%")).toHaveLength(2);

    fireEvent.click(scope);
    const otherOption = await screen.findByRole("option", { name: /projects\/gemini-work/ });
    fireEvent.click(otherOption);
    expect(mix.getByText("1,000 tokens · 100.0%")).toBeVisible();
    expect(mix.getByText("0 tokens · 0.0%")).toBeVisible();
    expect(screen.queryByRole("region", { name: "Plan limits" })).toBeNull();

    fireEvent.click(scope);
    fireEvent.click(await screen.findByRole("option", { name: /projects\/memeplate/ }));
    const sessions = await openDashboardTab("Sessions");
    const antigravityRow = within(sessions.getByRole("row", { name: /gemini-3\.1-pro/ }));
    const codexRow = within(sessions.getByRole("row", { name: /gpt-5\.4/ }));
    expect(antigravityRow.getByText("Antigravity")).toBeVisible();
    expect(antigravityRow.queryByText("N/A")).not.toBeInTheDocument();
    expect(codexRow.getByText("Codex")).toBeVisible();
    expect(codexRow.getByRole("cell", { name: "90%" })).toBeVisible();
  });

  it("switches the compact panel to All and uses the latest rate limits for its workspace scope", async () => {
    getRuntimeKindMock.mockReturnValue("desktop");
    window.history.replaceState({}, "", "/?view=panel");
    mockProviderOverviews();
    render(<App />);

    await screen.findByText("90%");
    const switcher = within(screen.getByRole("group", { name: "Provider" }));
    fireEvent.click(switcher.getByRole("button", { name: "All" }));
    expect(await screen.findByText("gemini-3.1-pro")).toBeVisible();
    expect(getProviderOverviewMock).toHaveBeenLastCalledWith("all");
    expect(switcher.getByRole("button", { name: "All", pressed: true })).toBeVisible();
    expectMetric(screen.getByText("Today"), "5.0K");
    const panelLimits = within(screen.getByRole("region", { name: "Plan limits" }));
    expectMetric(panelLimits.getByText("5h"), "90%");
    expectMetric(panelLimits.getByText("Week"), "80%");

    fireEvent.click(screen.getByRole("button", { name: /Workspace scope/ }));
    const sharedOption = await screen.findByRole("option", { name: /projects\/memeplate.*2 sessions/ });
    fireEvent.click(sharedOption);
    expectMetric(screen.getByText("Today"), "4.0K");
    expectMetric(within(screen.getByRole("region", { name: "Plan limits" })).getByText("5h"), "90%");

    fireEvent.click(screen.getByRole("button", { name: /Workspace scope/ }));
    fireEvent.click(await screen.findByRole("option", { name: /projects\/gemini-work/ }));
    expectMetric(screen.getByText("Today"), "1.0K");
    expect(screen.queryByRole("region", { name: "Plan limits" })).toBeNull();
    await waitFor(() => {
      expect(saveAppSettingsMock).toHaveBeenCalledWith({ ...desktopSettings, activeProvider: "all" });
    });
  });

  it("discards a Codex response that arrives after switching providers in the browser", async () => {
    mockProviderOverviews();
    let resolveCodex!: (payload: UsageOverview) => void;
    getProviderOverviewMock.mockImplementationOnce(() => new Promise<UsageOverview>((resolve) => {
      resolveCodex = resolve;
    }));
    render(<App />);
    await waitFor(() => {
      expect(getProviderOverviewMock).toHaveBeenCalledWith("codex");
    });

    const switcher = within(screen.getByRole("group", { name: "Provider" }));
    fireEvent.click(switcher.getByRole("button", { name: "Antigravity" }));
    const sessions = await openDashboardTab("Sessions");
    expect(await sessions.findByRole("row", { name: /gemini-3\.1-pro/ })).toBeVisible();

    await act(async () => {
      resolveCodex(overview);
    });

    expect(sessions.getByRole("row", { name: /gemini-3\.1-pro/ })).toBeVisible();
    expect(sessions.queryByRole("row", { name: /gpt-5\.4/ })).not.toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Provider" })).getByRole("button", { name: "Antigravity", pressed: true })).toBeVisible();
    expect(saveAppSettingsMock).not.toHaveBeenCalled();
  });

  it("persists rapid desktop switches in selection order", async () => {
    getRuntimeKindMock.mockReturnValue("desktop");
    mockProviderOverviews();
    let finishFirstSave!: (settings: AppSettings) => void;
    saveAppSettingsMock.mockImplementationOnce(() => new Promise<AppSettings>((resolve) => {
      finishFirstSave = resolve;
    }));
    render(<App />);
    await screen.findByText("90%", { exact: true });

    const switcher = within(screen.getByRole("group", { name: "Provider" }));
    fireEvent.click(switcher.getByRole("button", { name: "Antigravity" }));
    fireEvent.click(switcher.getByRole("button", { name: "Codex" }));
    expect(switcher.getByRole("button", { name: "Codex", pressed: true })).toBeVisible();

    const antigravitySettings = { ...desktopSettings, activeProvider: "antigravity" } as const;
    await waitFor(() => {
      expect(saveAppSettingsMock).toHaveBeenCalledExactlyOnceWith(antigravitySettings);
    });
    await act(async () => {
      settingsUpdateListener?.(antigravitySettings);
      finishFirstSave(antigravitySettings);
    });

    expect(saveAppSettingsMock).toHaveBeenCalledTimes(2);
    expect(saveAppSettingsMock).toHaveBeenLastCalledWith(desktopSettings);
    expect(within(screen.getByRole("group", { name: "Provider" })).getByRole("button", { name: "Codex", pressed: true })).toBeVisible();
    expect(getProviderOverviewMock).toHaveBeenLastCalledWith("codex");
  });

  it("saves both provider roots while retaining the active Antigravity provider", async () => {
    getRuntimeKindMock.mockReturnValue("desktop");
    getAppSettingsMock.mockResolvedValue({ ...desktopSettings, activeProvider: "antigravity" });
    mockProviderOverviews();
    render(<App />);

    await within(screen.getByRole("group", { name: "Provider" })).findByRole("button", { name: "Antigravity", pressed: true });
    expect(getProviderOverviewMock).toHaveBeenCalledExactlyOnceWith("antigravity");
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    const settings = within(screen.getByRole("dialog", { name: "Settings" }));
    const antigravityRoot = settings.getByLabelText("Antigravity root");
    expect(antigravityRoot).toHaveValue(desktopSettings.antigravityRootPath);
    fireEvent.change(antigravityRoot, { target: { value: "/work/.gemini/antigravity-cli" } });
    fireEvent.change(settings.getByLabelText("Codex root"), {
      target: { value: "/work/.codex" },
    });
    fireEvent.click(settings.getByRole("button", { name: "Save settings" }));

    await waitFor(() => {
      expect(saveAppSettingsMock).toHaveBeenCalledExactlyOnceWith({
        ...desktopSettings,
        activeProvider: "antigravity",
        antigravityRootPath: "/work/.gemini/antigravity-cli",
        codexRootPath: "/work/.codex",
      });
      expect(getProviderOverviewMock).toHaveBeenNthCalledWith(2, "antigravity");
    });
  });

  it("explains Antigravity root configuration in the browser settings", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    const settings = within(screen.getByRole("dialog", { name: "Settings" }));
    expect(settings.getByLabelText("Antigravity root")).not.toBeVisible();
    fireEvent.click(settings.getByText("Data paths"));
    expect(settings.getByLabelText("Antigravity root")).toBeDisabled();
    expect(settings.getByText(/TOKENMETER_ANTIGRAVITY_ROOT/)).toBeVisible();
    await screen.findByText("90%", { exact: true });
  });

  it("hydrates desktop settings, applies the light theme, and saves updated tray preferences", async () => {
    getRuntimeKindMock.mockReturnValue("desktop");

    render(<App />);

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("light");
    });

    const [settingsButton] = await screen.findAllByRole("button", { name: "Settings" });
    fireEvent.click(settingsButton);

    fireEvent.click(screen.getByLabelText("5H"));

    fireEvent.click(screen.getByText("Data paths"));
    const codexRootInput = screen.getByLabelText("Codex root");
    fireEvent.change(codexRootInput, {
      target: { value: "/Users/twlee/projects/.codex" },
    });

    fireEvent.click(screen.getByRole("button", { name: /save settings/i }));

    await waitFor(() => {
      expect(saveAppSettingsMock).toHaveBeenCalledWith({
        ...desktopSettings,
        codexRootPath: "/Users/twlee/projects/.codex",
        themeMode: "light",
        trayMetricMode: "five-hour",
        trayPresentationMode: "text-only",
      });
    });
  });

  it.each([
    { label: "All", trayProvider: "all", trayPresentationMode: "icon-and-text", presentationLabel: "Icon + text" },
    { label: "Antigravity", trayProvider: "antigravity", trayPresentationMode: "text-only", presentationLabel: "Text only" },
  ] as const)("saves independent tray preferences for $label", async ({
    label,
    trayProvider,
    trayPresentationMode,
    presentationLabel,
  }) => {
    getRuntimeKindMock.mockReturnValue("desktop");
    getAppSettingsMock.mockResolvedValue({
      ...desktopSettings,
      trayPresentationMode: trayPresentationMode === "text-only" ? "icon-and-text" : "text-only",
    });
    render(<App />);

    await screen.findByText("90%");
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    const settings = within(screen.getByRole("dialog", { name: "Settings" }));
    const source = within(settings.getByRole("group", { name: "Tray source" }));
    const metric = within(settings.getByRole("group", { name: "Tray metric" }));
    const presentation = within(settings.getByRole("group", { name: "Tray presentation" }));
    expect(metric.getByRole("radio", { name: "Both", checked: true })).toBeEnabled();

    fireEvent.click(source.getByRole("radio", { name: label }));
    expect(metric.getByRole("radio", { name: "Both", checked: true })).toBeEnabled();
    for (const name of ["5H", "Weekly", "Both", "Today"]) {
      expect(metric.getByRole("radio", { name })).toBeEnabled();
    }
    fireEvent.click(metric.getByRole("radio", { name: trayProvider === "all" ? "Weekly" : "5H" }));
    fireEvent.click(presentation.getByRole("radio", { name: presentationLabel }));
    const resetTime = within(settings.getByRole("group", { name: "Tray reset time" }));
    fireEvent.click(resetTime.getByRole("radio", { name: "Hide" }));
    fireEvent.click(settings.getByRole("button", { name: "Save settings" }));

    await waitFor(() => {
      expect(saveAppSettingsMock).toHaveBeenCalledWith({
        ...desktopSettings,
        activeProvider: "codex",
        trayProvider,
        trayMetricMode: trayProvider === "all" ? "weekly" : "five-hour",
        trayPresentationMode,
        trayShowResetTime: false,
      });
    });
    expect(getProviderOverviewMock).toHaveBeenLastCalledWith("codex");
  });

  it("renders multi-group Antigravity plan limits in the dashboard footer and compact panel", async () => {
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-11T00:00:00Z"));
    try {
      const antigravityQuotaOverview: UsageOverview = {
        ...antigravityOverview,
        capabilities: { rateLimits: true, reasoningTokens: false },
        rateLimitGroups: [
          {
            provider: "antigravity",
            id: "gemini",
            label: "Gemini Models",
            fiveHour: {
              usedPercent: 26,
              windowMinutes: 300,
              resetsAt: "2026-12-09T21:21:20Z",
            },
            weekly: {
              usedPercent: 7,
              windowMinutes: 10080,
              resetsAt: "2026-12-16T16:21:20Z",
            },
          },
          {
            provider: "antigravity",
            id: "3p",
            label: "Claude and GPT models",
            fiveHour: {
              usedPercent: 0,
              windowMinutes: 300,
              resetsAt: null,
              disabled: true,
            },
            weekly: {
              usedPercent: 100,
              windowMinutes: 10080,
              resetsAt: "2026-12-11T17:50:41Z",
            },
          },
        ],
      };
      getRuntimeKindMock.mockReturnValue("desktop");
      getAppSettingsMock.mockResolvedValue({
        ...desktopSettings,
        activeProvider: "antigravity",
      });
      getProviderOverviewMock.mockResolvedValue(antigravityQuotaOverview);

      const { unmount } = render(<App />);
      const limits = within(await screen.findByRole("region", { name: "Plan limits" }));
      expect(limits.getByRole("heading", { name: "Gemini Models" })).toBeVisible();
      expect(limits.getByRole("progressbar", { name: "Gemini Models 5h limit" })).toHaveAttribute("aria-valuenow", "74");
      expect(limits.getByRole("progressbar", { name: "Gemini Models Weekly limit" })).toHaveAttribute("aria-valuenow", "93");
      expect(limits.getByText("초기화됨")).toBeVisible();
      expect(limits.getByText("5일 16시간 후 초기화")).toBeVisible();
      expect(limits.getByText("17시간 50분 후 초기화")).toBeVisible();
      expect(limits.getByRole("heading", { name: "Claude and GPT models" })).toBeVisible();
      expect(limits.getByText("Disabled")).toBeVisible();
      expect(limits.getByRole("progressbar", { name: "Claude and GPT models Weekly limit" })).toHaveAttribute("aria-valuenow", "0");

      act(() => {
        antigravityQuotaListener?.();
      });
      await waitFor(() => {
        expect(getProviderOverviewMock).toHaveBeenCalledTimes(2);
      });
      unmount();

      window.history.replaceState({}, "", "/?view=panel");
      render(<App />);
      const compactLimits = within(await screen.findByRole("region", { name: "Plan limits" }));
      expect(compactLimits.getByRole("heading", { name: "Gemini Models" })).toBeVisible();
      expect(compactLimits.getByRole("progressbar", { name: "Gemini Models 5h limit" })).toHaveAttribute("aria-valuenow", "74");
      expect(compactLimits.getByRole("progressbar", { name: "Gemini Models Weekly limit" })).toHaveAttribute("aria-valuenow", "93");
      expect(compactLimits.getByText("초기화됨")).toBeVisible();
      expect(compactLimits.getByText("5일 16시간 후 초기화")).toBeVisible();
      expect(compactLimits.getByText("17시간 50분 후 초기화")).toBeVisible();
      expect(compactLimits.getByRole("heading", { name: "Claude and GPT models" })).toBeVisible();
      expect(compactLimits.getByText("Disabled")).toBeVisible();
      expect(compactLimits.getByRole("progressbar", { name: "Claude and GPT models Weekly limit" })).toHaveAttribute("aria-valuenow", "0");
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("waits for hydrated desktop settings before opening settings from the query string", async () => {
    let resolveSettings!: (value: AppSettings) => void;
    getRuntimeKindMock.mockReturnValue("desktop");
    getAppSettingsMock.mockImplementationOnce(
      () => new Promise<AppSettings>((resolve) => { resolveSettings = resolve; }),
    );
    window.history.replaceState({}, "", "/?view=dashboard&settings=1");
    render(<App />);

    expect(screen.queryByRole("dialog", { name: "Settings" })).not.toBeInTheDocument();

    act(() => {
      resolveSettings({
        ...desktopSettings,
        activeProvider: "all",
        trayProvider: "all",
        trayMetricMode: "both",
        trayPresentationMode: "icon-and-text",
      });
    });

    const settings = within(await screen.findByRole("dialog", { name: "Settings" }));
    const source = within(settings.getByRole("group", { name: "Tray source" }));
    expect(source.getByRole("radio", { name: "All", checked: true })).toBeVisible();
  });

  it("routes the panel settings button to dashboard settings and the primary action to the dashboard", async () => {
    getRuntimeKindMock.mockReturnValue("desktop");
    window.history.replaceState({}, "", "/?view=panel");

    render(<App />);

    const settingsButton = await screen.findByRole("button", {
      name: "Open settings",
    });
    fireEvent.click(settingsButton);
    expect(openDashboardSettingsViewMock).toHaveBeenCalledTimes(1);

    const dashboardButton = screen.getByRole("button", { name: "Open Dashboard" });
    fireEvent.click(dashboardButton);
    expect(openDashboardViewMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "Settings" })).not.toBeInTheDocument();
  });

  it("updates the popover theme when desktop settings change in another window", async () => {
    getRuntimeKindMock.mockReturnValue("desktop");
    window.history.replaceState({}, "", "/?view=panel");

    render(<App />);

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("light");
    });

    expect(settingsUpdateListener).not.toBeNull();

    settingsUpdateListener?.({
      ...desktopSettings,
      themeMode: "dark",
    });

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("dark");
    });
  });

  it("shows the desktop update status and actions inside settings", async () => {
    getRuntimeKindMock.mockReturnValue("desktop");

    render(<App />);

    const [settingsButton] = await screen.findAllByRole("button", { name: "Settings" });
    fireEvent.click(settingsButton);

    expect(await screen.findByText("LATEST")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /check for updates/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /open latest release/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /homebrew upgrade/i })).toBeInTheDocument();
  });

  it("opens the GitHub repository from the dashboard header", async () => {
    render(<App />);

    const repositoryButton = await screen.findByRole("button", {
      name: /open github repository/i,
    });
    fireEvent.click(repositoryButton);

    await waitFor(() => {
      expect(openExternalUrlMock).toHaveBeenCalledWith(
        "https://github.com/lteawoo/TokenMeter",
      );
    });
  });

  it("polls the dashboard only while the document is visible", async () => {
    vi.useFakeTimers();
    try {
      render(<App />);

      await vi.advanceTimersByTimeAsync(0);
      expect(getProviderOverviewMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(15_000);
      expect(getProviderOverviewMock).toHaveBeenCalledTimes(2);

      setDocumentVisibilityState("hidden");
      await vi.advanceTimersByTimeAsync(45_000);

      expect(getProviderOverviewMock).toHaveBeenCalledTimes(2);

      setDocumentVisibilityState("visible");
      await vi.advanceTimersByTimeAsync(0);

      expect(getProviderOverviewMock).toHaveBeenCalledTimes(3);

      await vi.advanceTimersByTimeAsync(15_000);
      expect(getProviderOverviewMock).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it("polls the desktop dashboard only while desktop visibility is true", async () => {
    getRuntimeKindMock.mockReturnValue("desktop");
    vi.useFakeTimers();

    try {
      render(<App />);

      await vi.advanceTimersByTimeAsync(0);
      expect(getProviderOverviewMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(15_000);
      expect(getProviderOverviewMock).toHaveBeenCalledTimes(2);

      setDocumentVisibilityState("hidden");
      await vi.advanceTimersByTimeAsync(30_000);
      expect(getProviderOverviewMock).toHaveBeenCalledTimes(2);

      setDocumentVisibilityState("visible");
      await vi.advanceTimersByTimeAsync(0);
      expect(getProviderOverviewMock).toHaveBeenCalledTimes(3);

      emitDesktopWindowVisibility(false);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(getProviderOverviewMock).toHaveBeenCalledTimes(3);

      emitDesktopWindowVisibility(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(getProviderOverviewMock).toHaveBeenCalledTimes(4);

      await vi.advanceTimersByTimeAsync(15_000);
      expect(getProviderOverviewMock).toHaveBeenCalledTimes(5);
    } finally {
      vi.useRealTimers();
    }
  });

  it("polls the compact panel only while desktop visibility is true", async () => {
    getRuntimeKindMock.mockReturnValue("desktop");
    window.history.replaceState({}, "", "/?view=panel");

    const setIntervalSpy = vi.spyOn(window, "setInterval");
    const clearIntervalSpy = vi.spyOn(window, "clearInterval");

    try {
      render(<App />);

      await waitFor(() => {
        expect(getProviderOverviewMock).toHaveBeenCalledTimes(1);
      });

      await waitFor(() => {
        expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 60_000);
      });

      const intervalHandle = setIntervalSpy.mock.results.at(-1)?.value;

      emitDesktopWindowVisibility(false);

      await waitFor(() => {
        expect(clearIntervalSpy).toHaveBeenCalledWith(intervalHandle);
      });

      setIntervalSpy.mockClear();
      emitDesktopWindowVisibility(true);

      await waitFor(() => {
        expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 60_000);
      });
    } finally {
      setIntervalSpy.mockRestore();
      clearIntervalSpy.mockRestore();
    }
  });
});
