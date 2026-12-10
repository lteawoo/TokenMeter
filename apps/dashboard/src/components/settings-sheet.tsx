import { type ReactNode, useEffect } from "react";

import {
  PROVIDER_SCOPES,
  type AppSettings,
  type ThemeMode,
  type TrayMetricMode,
  type TrayPresentationMode,
} from "@/lib/app-settings";
import { getProviderLabel } from "@/lib/usage-metrics";

import { ProviderIcon } from "@/components/provider-icon";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type SettingsSheetProps = {
  open: boolean;
  runtimeKind: "web" | "desktop";
  saving: boolean;
  error: string | null;
  compact?: boolean;
  settings: AppSettings;
  onChange: (settings: AppSettings) => void;
  onClose: () => void;
  onSave: (settings: AppSettings) => Promise<void>;
  supplementaryContent?: ReactNode;
};

const THEME_OPTIONS: Array<{ label: string; value: ThemeMode }> = [
  { label: "System", value: "system" },
  { label: "Dark", value: "dark" },
  { label: "Light", value: "light" },
];

const TRAY_METRIC_OPTIONS: Array<{ label: string; value: TrayMetricMode }> = [
  { label: "5H", value: "five-hour" },
  { label: "Weekly", value: "weekly" },
  { label: "Both", value: "both" },
  { label: "Today", value: "today" },
];

const TRAY_SOURCE_OPTIONS = PROVIDER_SCOPES.map((value) => ({
  label: getProviderLabel(value),
  value,
  icon: <ProviderIcon className="size-3.5 shrink-0" provider={value} />,
}));

const TRAY_PRESENTATION_OPTIONS: Array<{ label: string; value: TrayPresentationMode }> = [
  { label: "Icon + text", value: "icon-and-text" },
  { label: "Text only", value: "text-only" },
];

const TRAY_RESET_TIME_OPTIONS: Array<{ label: string; value: "show" | "hide" }> = [
  { label: "Show", value: "show" },
  { label: "Hide", value: "hide" },
];

function OptionGroup<T extends string>({
  legend,
  options,
  onChange,
  value,
  description,
}: {
  legend: string;
  options: Array<{ label: string; value: T; disabled?: boolean; icon?: ReactNode }>;
  onChange: (value: T) => void;
  value: T;
  description?: string;
}) {
  const columnsClass =
    options.length === 2
      ? "grid gap-2 sm:grid-cols-2"
      : options.length === 4
        ? "grid gap-2 sm:grid-cols-4"
        : "grid gap-2 sm:grid-cols-3";

  return (
    <fieldset className="grid gap-2">
      <legend className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
        {legend}
      </legend>
      <div className={columnsClass}>
        {options.map((option) => (
          <label
            className="flex cursor-pointer items-center gap-2 rounded-xl border border-border/70 bg-secondary/35 px-3 py-2 text-sm text-foreground has-disabled:cursor-default has-disabled:opacity-50"
            key={option.value}
          >
            <input
              checked={value === option.value}
              className="accent-[var(--accent)]"
              disabled={option.disabled}
              name={legend}
              onChange={() => onChange(option.value)}
              type="radio"
            />
            {option.icon}
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
    </fieldset>
  );
}

export function SettingsSheet({
  open,
  runtimeKind,
  saving,
  error,
  compact = false,
  settings,
  onChange,
  onClose,
  onSave,
  supplementaryContent,
}: SettingsSheetProps) {
  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, open]);

  if (!open) {
    return null;
  }

  return (
    <div
      className={
        compact
          ? "fixed inset-0 z-50 bg-black/35 p-1.5 backdrop-blur-sm"
          : "fixed inset-0 z-50 flex items-center justify-center bg-black/45 px-4 py-6 backdrop-blur-sm"
      }
    >
      <Card
        aria-labelledby="settings-title"
        aria-modal="true"
        className={
          compact
            ? "flex h-full w-full flex-col overflow-hidden rounded-[22px] border-border/80 bg-card/95 shadow-2xl"
            : "flex max-h-full w-full max-w-2xl flex-col overflow-hidden border-border/80 bg-card/95 shadow-2xl"
        }
        role="dialog"
      >
        <CardHeader className={compact ? "gap-2 pb-3" : "gap-2"}>
          <CardTitle className={compact ? "font-mono text-xl" : "font-mono text-2xl"} id="settings-title">
            Settings
          </CardTitle>
          <CardDescription>
            Configure provider data paths, app theme, and menu bar display.
          </CardDescription>
        </CardHeader>
        <CardContent
          className={
            compact
              ? "flex min-h-0 flex-1 flex-col gap-4 overflow-hidden"
              : "flex min-h-0 flex-col gap-6 overflow-hidden"
          }
        >
          <div className={compact ? "grid gap-4 overflow-y-auto pr-1" : "grid gap-6 overflow-y-auto pr-1"}>
            <OptionGroup
              legend="Tray source"
              onChange={(trayProvider) =>
                onChange({
                  ...settings,
                  trayProvider,
                })
              }
              options={TRAY_SOURCE_OPTIONS}
              value={settings.trayProvider}
            />

            <OptionGroup
              legend="Tray presentation"
              onChange={(trayPresentationMode) => onChange({ ...settings, trayPresentationMode })}
              options={TRAY_PRESENTATION_OPTIONS}
              value={settings.trayPresentationMode}
            />

            <OptionGroup
              legend="Tray metric"
              onChange={(trayMetricMode) =>
                onChange({
                  ...settings,
                  trayMetricMode,
                })
              }
              options={TRAY_METRIC_OPTIONS}
              value={settings.trayMetricMode}
            />

            <OptionGroup
              description="Show reset countdown on a second line below 5H / Weekly limits in the menu bar."
              legend="Tray reset time"
              onChange={(nextValue) =>
                onChange({
                  ...settings,
                  trayShowResetTime: nextValue === "show",
                })
              }
              options={TRAY_RESET_TIME_OPTIONS}
              value={settings.trayShowResetTime ? "show" : "hide"}
            />

            <OptionGroup
              legend="Theme"
              onChange={(themeMode) =>
                onChange({
                  ...settings,
                  themeMode,
                })
              }
              options={THEME_OPTIONS}
              value={settings.themeMode}
            />

            <details className="rounded-xl border border-border/70 p-3">
              <summary className="cursor-pointer text-sm font-medium">Data paths</summary>
              <div className="mt-4 grid gap-4">
                <div className="grid gap-2">
                  <label
                    className="text-xs uppercase tracking-[0.18em] text-muted-foreground"
                    htmlFor="codex-root-path"
                  >
                    Codex root
                  </label>
                  <input
                    className="h-11 rounded-xl border border-border/70 bg-background px-3 text-sm text-foreground outline-none transition focus:border-ring"
                    disabled={runtimeKind !== "desktop"}
                    id="codex-root-path"
                    onChange={(event) =>
                      onChange({
                        ...settings,
                        codexRootPath: event.target.value,
                      })
                    }
                    placeholder="~/.codex"
                    value={settings.codexRootPath}
                  />
                  <p className="text-xs text-muted-foreground">
                    {runtimeKind === "desktop"
                      ? "Choose the Codex data directory or its sessions subdirectory."
                      : "Browser preview does not persist this path. Use TOKENMETER_CODEX_ROOT as the Codex root in the local server environment instead."}
                  </p>
                </div>

                <div className="grid gap-2">
                  <label
                    className="text-xs uppercase tracking-[0.18em] text-muted-foreground"
                    htmlFor="antigravity-root-path"
                  >
                    Antigravity root
                  </label>
                  <input
                    aria-describedby="antigravity-root-path-help"
                    className="h-11 rounded-xl border border-border/70 bg-background px-3 text-sm text-foreground outline-none transition focus:border-ring"
                    disabled={runtimeKind !== "desktop"}
                    id="antigravity-root-path"
                    onChange={(event) =>
                      onChange({
                        ...settings,
                        antigravityRootPath: event.target.value,
                      })
                    }
                    placeholder="~/.gemini/antigravity-cli"
                    value={settings.antigravityRootPath}
                  />
                  <p className="text-xs text-muted-foreground" id="antigravity-root-path-help">
                    {runtimeKind === "desktop"
                      ? "Choose the Antigravity data directory or its brain subdirectory."
                      : "Set TOKENMETER_ANTIGRAVITY_ROOT in the local server environment."}
                  </p>
                </div>
              </div>
            </details>

            {error ? (
              <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </div>
            ) : null}

            {supplementaryContent}
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border/70 pt-3">
            <Button onClick={onClose} type="button" variant="ghost">
              Cancel
            </Button>
            <Button
              disabled={saving}
              onClick={() => {
                void onSave(settings);
              }}
              type="button"
            >
              {saving ? "Saving..." : "Save settings"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
