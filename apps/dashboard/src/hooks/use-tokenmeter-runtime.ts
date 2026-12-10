import { useCallback, useEffect, useRef, useState } from "react";
import type { ProviderScope, UsageOverview } from "@tokenmeter/core";

import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  applyThemeMode,
} from "@/lib/app-settings";
import {
  type AppUpdateState,
  createInitialAppUpdateState,
} from "@/lib/app-updates";
import {
  checkForAppUpdates,
  getAppUpdateState,
  getProviderOverview,
  getAppSettings,
  getDesktopWindowVisibility,
  getRuntimeKind,
  listenForAntigravityQuotaUpdates,
  listenForAppUpdateStateChanges,
  listenForAppSettingsUpdates,
  listenForDesktopWindowVisibility,
  openExternalUrl,
  openDashboardView,
  openDashboardSettingsView,
  saveAppSettings,
} from "@/lib/provider-overview";

const DASHBOARD_REFRESH_INTERVAL_MS = 15_000;
const PANEL_REFRESH_INTERVAL_MS = 60_000;
const MIN_OVERVIEW_SPINNER_MS = 450;
const REPOSITORY_URL = "https://github.com/lteawoo/TokenMeter";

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

function isDocumentVisible() {
  if (typeof document === "undefined") {
    return true;
  }

  return document.visibilityState === "visible";
}

export function useTokenMeterRuntime() {
  const [overview, setOverview] = useState<UsageOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [providerError, setProviderError] = useState<string | null>(null);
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
  const overviewRef = useRef<UsageOverview | null>(null);
  const requestInFlightRef = useRef<symbol | null>(null);
  const pendingQuotaReloadRef = useRef(false);
  const settingsRef = useRef<AppSettings>(DEFAULT_APP_SETTINGS);
  const persistedSettingsRef = useRef<AppSettings>(DEFAULT_APP_SETTINGS);
  const pendingSettingsSaveRef = useRef<Promise<AppSettings> | null>(null);
  const manualRefreshTimerRef = useRef<number | null>(null);
  const surfaceVisible = isDesktop ? windowVisible && documentVisible : documentVisible;

  const activeProvider = settings.activeProvider;
  const activeCodexRoot = activeProvider !== "antigravity" ? settings.codexRootPath : null;
  const activeAntigravityRoot = activeProvider !== "codex" ? settings.antigravityRootPath : null;

  const applySettings = useCallback((nextSettings: AppSettings) => {
    const previousSettings = settingsRef.current;
    if (
      previousSettings.activeProvider !== nextSettings.activeProvider ||
      (nextSettings.activeProvider !== "antigravity" &&
        previousSettings.codexRootPath !== nextSettings.codexRootPath) ||
      (nextSettings.activeProvider !== "codex" &&
        previousSettings.antigravityRootPath !== nextSettings.antigravityRootPath)
    ) {
      requestInFlightRef.current = null;
      pendingQuotaReloadRef.current = false;
      overviewRef.current = null;
      setOverview(null);
      setError(null);
      setLoading(true);
      setOverviewPending(false);
    }
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
  }, []);

  const persistDesktopSettings = useCallback((update: (saved: AppSettings) => AppSettings) => {
    // Serialize writes so a slower selection cannot replace a newer selection on disk.
    const previousSave = pendingSettingsSaveRef.current?.catch(() => undefined);
    const save = Promise.resolve(previousSave)
      .then(() => saveAppSettings(update(persistedSettingsRef.current)))
      .then((savedSettings) => {
        persistedSettingsRef.current = savedSettings;
        if (pendingSettingsSaveRef.current === save) {
          applySettings(savedSettings);
        }
        return savedSettings;
      })
      .finally(() => {
        if (pendingSettingsSaveRef.current === save) {
          pendingSettingsSaveRef.current = null;
        }
      });

    pendingSettingsSaveRef.current = save;
    return save;
  }, [applySettings]);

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

  useEffect(() => {
    let cancelled = false;

    async function hydrateSettings() {
      try {
        if (isDesktop) {
          const payload = await getAppSettings();
          if (!cancelled) {
            persistedSettingsRef.current = payload;
            applySettings(payload);
            setSettingsDraft(payload);
          }
        }
      } catch (requestError) {
        if (!cancelled) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : "Failed to load TokenMeter settings.",
          );
        }
      } finally {
        if (!cancelled) {
          setSettingsLoaded(true);
        }
      }
    }

    void hydrateSettings();
    return () => {
      cancelled = true;
    };
  }, [applySettings, isDesktop]);

  const loadOverview = useCallback(async (forceQuotaRefresh = false) => {
    if (requestInFlightRef.current !== null) {
      return;
    }

    const request = Symbol();
    requestInFlightRef.current = request;
    setOverviewPending(true);
    const startedAt = Date.now();
    const provider = settingsRef.current.activeProvider;

    if (overviewRef.current === null) {
      setLoading(true);
    }

    try {
      const payload = forceQuotaRefresh
        ? await getProviderOverview(provider, undefined, true)
        : await getProviderOverview(provider);
      if (requestInFlightRef.current === request) {
        overviewRef.current = payload;
        setOverview(payload);
        setError(null);
      }
    } catch (requestError) {
      if (requestInFlightRef.current === request) {
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Failed to load TokenMeter data.",
        );
      }
    } finally {
      const remainingSpinnerMs = MIN_OVERVIEW_SPINNER_MS - (Date.now() - startedAt);
      if (requestInFlightRef.current === request && remainingSpinnerMs > 0) {
        await new Promise((resolve) => {
          window.setTimeout(resolve, remainingSpinnerMs);
        });
      }

      if (requestInFlightRef.current === request) {
        requestInFlightRef.current = null;
        setOverviewPending(false);
        setLoading(false);
        if (pendingQuotaReloadRef.current) {
          pendingQuotaReloadRef.current = false;
          void loadOverview(false);
        }
      }
    }
  }, []);

  const selectProvider = useCallback(async (provider: ProviderScope) => {
    const currentSettings = settingsRef.current;
    if (provider === currentSettings.activeProvider) {
      return;
    }

    const nextSettings = { ...currentSettings, activeProvider: provider };
    setProviderError(null);
    applySettings(nextSettings);
    void loadOverview();
    if (!isDesktop) {
      return;
    }

    try {
      await persistDesktopSettings((saved) => ({ ...saved, activeProvider: provider }));
    } catch (requestError) {
      if (pendingSettingsSaveRef.current === null && settingsRef.current === nextSettings) {
        applySettings(persistedSettingsRef.current);
        void loadOverview();
        setProviderError(
          requestError instanceof Error
            ? requestError.message
            : "Failed to save the selected provider.",
        );
      }
    }
  }, [applySettings, isDesktop, loadOverview, persistDesktopSettings]);

  const triggerManualOverviewRefresh = useCallback(async () => {
    if (manualRefreshTimerRef.current !== null) {
      window.clearTimeout(manualRefreshTimerRef.current);
      manualRefreshTimerRef.current = null;
    }

    setManualRefreshFeedback(true);
    await loadOverview(true);

    manualRefreshTimerRef.current = window.setTimeout(() => {
      setManualRefreshFeedback(false);
      manualRefreshTimerRef.current = null;
    }, MIN_OVERVIEW_SPINNER_MS);
  }, [loadOverview]);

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
      if (cancelled || pendingSettingsSaveRef.current !== null) {
        return;
      }

      persistedSettingsRef.current = nextSettings;
      setProviderError(null);
      applySettings(nextSettings);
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
  }, [applySettings, isDesktop]);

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

  const openSettings = useCallback(() => {
    setSettingsDraft(settingsRef.current);
    setSettingsError(null);
    setSettingsOpen(true);
  }, []);

  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
    setSettingsError(null);
  }, []);

  useEffect(() => {
    if (isDesktopPanel || !openSettingsFromQuery || !settingsLoaded) {
      return;
    }

    openSettings();

    const url = new URL(window.location.href);
    url.searchParams.delete("settings");
    window.history.replaceState({}, "", url.toString());
  }, [isDesktopPanel, openSettings, openSettingsFromQuery, settingsLoaded]);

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
  }, [activeProvider, activeCodexRoot, activeAntigravityRoot, isDesktopPanel, loadOverview, settingsLoaded, surfaceVisible]);

  useEffect(() => {
    if (!isDesktop || !settingsLoaded || !surfaceVisible) {
      return;
    }

    let cancelled = false;
    let detach: (() => void) | undefined;

    void listenForAntigravityQuotaUpdates(() => {
      if (!cancelled && settingsRef.current.activeProvider !== "codex") {
        if (requestInFlightRef.current !== null) {
          pendingQuotaReloadRef.current = true;
        } else {
          void loadOverview(false);
        }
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
  }, [isDesktop, loadOverview, settingsLoaded, surfaceVisible]);

  const handleSaveSettings = useCallback(
    async (nextSettings: AppSettings) => {
      setSettingsError(null);
      setSettingsSaving(true);

      try {
        const draft = { ...nextSettings, activeProvider: settingsRef.current.activeProvider };
        if (isDesktop) {
          await persistDesktopSettings(() => draft);
        } else {
          applySettings(draft);
        }

        setProviderError(null);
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
    [applySettings, isDesktop, loadOverview, persistDesktopSettings],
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

  return {
    runtimeKind,
    isDesktop,
    isDesktopPanel,
    desktopWindowView,
    surfaceVisible,
    overview,
    loading,
    error: providerError ?? error,
    activeProvider,
    selectProvider,
    settingsLoaded,
    refreshControlPending: overviewPending || manualRefreshFeedback,
    triggerManualOverviewRefresh,
    settings,
    settingsDraft,
    setSettingsDraft,
    settingsOpen,
    openSettings,
    closeSettings,
    settingsSaving,
    settingsError,
    handleSaveSettings,
    appUpdateState,
    copiedHomebrewCommand,
    handleCheckForUpdates,
    handleOpenLatestRelease,
    handleOpenRepository,
    handleCopyHomebrewCommand,
    openDashboardView,
    openDashboardSettingsView,
  } as const;
}
