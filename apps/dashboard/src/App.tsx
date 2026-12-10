import { useMemo, useState } from "react";
import type { SessionSummary, DailyUsageSummary } from "@tokenmeter/core";

import { CompactPanelView } from "@/components/compact-panel-view";
import { DashboardView } from "@/components/dashboard-view";
import { SettingsSheet } from "@/components/settings-sheet";
import { UpdateActionCard } from "@/components/update-action-card";
import { useTokenMeterRuntime } from "@/hooks/use-tokenmeter-runtime";
import {
  buildScopedUsageMetrics,
  buildUsagePeriodMetrics,
  getDateKeyFromIso,
  type UsagePeriod,
} from "@/lib/usage-metrics";
import { ALL_WORKSPACES_VALUE, buildWorkspaceScopeSummaries } from "@/lib/workspace-scope";

const EMPTY_SESSIONS: SessionSummary[] = [];
const EMPTY_DAILY_USAGE: DailyUsageSummary[] = [];

function App() {
  const runtime = useTokenMeterRuntime();
  const [selectedWorkspace, setSelectedWorkspace] = useState(ALL_WORKSPACES_VALUE);
  const [usagePeriod, setUsagePeriod] = useState<UsagePeriod>("7d");

  const sessions = runtime.overview?.sessions ?? EMPTY_SESSIONS;
  const workspaceSummaries = useMemo(
    () => buildWorkspaceScopeSummaries(sessions),
    [sessions],
  );

  const activeWorkspace =
    selectedWorkspace !== ALL_WORKSPACES_VALUE &&
    !workspaceSummaries.some((summary) => summary.value === selectedWorkspace)
      ? ALL_WORKSPACES_VALUE
      : selectedWorkspace;

  const todayKey = getDateKeyFromIso(runtime.overview?.generatedAt);
  const dailyUsageRecords = runtime.overview?.dailyUsage ?? EMPTY_DAILY_USAGE;
  const overviewRateLimitGroups = runtime.overview?.rateLimitGroups;
  const overviewRateLimitSession = runtime.overview?.latestRateLimitSession;
  const metrics = useMemo(
    () => buildScopedUsageMetrics({
      sessions,
      overviewRateLimitGroups,
      overviewRateLimitSession,
      dailyUsageRecords,
      workspaceSummaries,
      selectedWorkspace: activeWorkspace,
      todayKey,
    }),
    [overviewRateLimitGroups, overviewRateLimitSession, sessions, dailyUsageRecords, workspaceSummaries, activeWorkspace, todayKey],
  );
  const { filteredDailyUsageRecords } = metrics;
  const providerScope = runtime.overview?.provider;
  const usageMetrics = useMemo(
    () => buildUsagePeriodMetrics(filteredDailyUsageRecords, todayKey, usagePeriod, providerScope),
    [filteredDailyUsageRecords, todayKey, usagePeriod, providerScope],
  );
  const workspaceSelector = {
    summaries: workspaceSummaries,
    selectedValue: activeWorkspace,
    onSelect: setSelectedWorkspace,
    totalSessionCount: sessions.length,
  };
  const providerSwitcher = {
    activeProvider: runtime.activeProvider,
    disabled: !runtime.settingsLoaded,
    onSelect: runtime.selectProvider,
  };
  const updateAction = {
    state: runtime.appUpdateState,
    copiedHomebrewCommand: runtime.copiedHomebrewCommand,
    onCheck: () => void runtime.handleCheckForUpdates(),
    onCopyHomebrew: () => void runtime.handleCopyHomebrewCommand(),
    onOpenRelease: () => void runtime.handleOpenLatestRelease(),
  };

  if (runtime.isDesktopPanel) {
    return (
      <CompactPanelView
        metrics={metrics}
        providerSwitcher={providerSwitcher}
        runtime={runtime}
        updateAction={updateAction}
        workspaceSelector={workspaceSelector}
      />
    );
  }

  return (
    <DashboardView
      metrics={metrics}
      onUsagePeriodChange={setUsagePeriod}
      providerSwitcher={providerSwitcher}
      runtime={runtime}
      settingsSheet={
        <SettingsSheet
          error={runtime.settingsError}
          onChange={runtime.setSettingsDraft}
          onClose={runtime.closeSettings}
          onSave={runtime.handleSaveSettings}
          open={runtime.settingsOpen}
          runtimeKind={runtime.runtimeKind}
          saving={runtime.settingsSaving}
          settings={runtime.settingsDraft}
          supplementaryContent={<UpdateActionCard {...updateAction} />}
        />
      }
      usageMetrics={usageMetrics}
      usagePeriod={usagePeriod}
      workspaceSelector={workspaceSelector}
    />
  );
}

export default App;
