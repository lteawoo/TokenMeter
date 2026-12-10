import type { ProviderScope } from "@tokenmeter/core";

export const PROVIDER_SCOPES = ["all", "codex", "antigravity"] as const satisfies readonly ProviderScope[];

export type ThemeMode = "system" | "dark" | "light";
export type TrayMetricMode = "five-hour" | "weekly" | "both" | "today";
export type TrayPresentationMode = "icon-and-text" | "text-only";

export type AppSettings = {
  codexRootPath: string;
  activeProvider: ProviderScope;
  trayProvider: ProviderScope;
  antigravityRootPath: string;
  themeMode: ThemeMode;
  trayMetricMode: TrayMetricMode;
  trayPresentationMode: TrayPresentationMode;
  trayShowResetTime: boolean;
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  codexRootPath: "~/.codex",
  activeProvider: "codex",
  trayProvider: "codex",
  antigravityRootPath: "~/.gemini/antigravity-cli",
  themeMode: "dark",
  trayMetricMode: "weekly",
  trayPresentationMode: "icon-and-text",
  trayShowResetTime: true,
};

export function resolveThemeMode(themeMode: ThemeMode) {
  if (themeMode !== "system") {
    return themeMode;
  }

  if (typeof window === "undefined") {
    return "dark";
  }

  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export function applyThemeMode(themeMode: ThemeMode) {
  const resolvedTheme = resolveThemeMode(themeMode);
  const root = document.documentElement;
  root.dataset.theme = resolvedTheme;
  root.style.colorScheme = resolvedTheme;
  return resolvedTheme;
}
