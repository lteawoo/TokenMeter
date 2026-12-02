import { useEffect, useMemo, useState } from "react";
import type { CodexSessionSummary, DailyUsageSummary } from "@tokenmeter/core";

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

const EMPTY_SESSIONS: CodexSessionSummary[] = [];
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

  useEffect(() => {
    if (
      selectedWorkspace !== ALL_WORKSPACES_VALUE &&
      !workspaceSummaries.some((summary) => summary.value === selectedWorkspace)
    ) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset the selection after a workspace disappears.
      setSelectedWorkspace(ALL_WORKSPACES_VALUE);
    }
  }, [selectedWorkspace, workspaceSummaries]);

  const todayKey = getDateKeyFromIso(runtime.overview?.generatedAt);
  const dailyUsageRecords = runtime.overview?.dailyUsage ?? EMPTY_DAILY_USAGE;
  const metrics = useMemo(
    () => buildScopedUsageMetrics({
      sessions,
      dailyUsageRecords,
      workspaceSummaries,
      selectedWorkspace,
      todayKey,
    }),
    [sessions, dailyUsageRecords, workspaceSummaries, selectedWorkspace, todayKey],
  );
  const { filteredDailyUsageRecords } = metrics;
  const usageMetrics = useMemo(
    () => buildUsagePeriodMetrics(filteredDailyUsageRecords, todayKey, usagePeriod),
    [filteredDailyUsageRecords, todayKey, usagePeriod],
  );
  const workspaceSelector = {
    summaries: workspaceSummaries,
    selectedValue: selectedWorkspace,
    onSelect: setSelectedWorkspace,
    totalSessionCount: sessions.length,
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
