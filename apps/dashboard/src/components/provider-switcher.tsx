import type { ProviderScope } from "@tokenmeter/core";

import { Button } from "@/components/ui/button";
import { PROVIDER_SCOPES } from "@/lib/app-settings";
import { getProviderLabel } from "@/lib/usage-metrics";

type ProviderSwitcherProps = {
  activeProvider: ProviderScope;
  disabled: boolean;
  onSelect: (provider: ProviderScope) => void;
};

export function ProviderSwitcher({ activeProvider, disabled, onSelect }: ProviderSwitcherProps) {
  return (
    <div
      aria-label="Provider"
      className="inline-flex w-fit gap-1 rounded-xl border border-border/70 bg-background/55 p-1"
      role="group"
    >
      {PROVIDER_SCOPES.map((provider) => {
        const selected = provider === activeProvider;
        return (
          <Button
            aria-pressed={selected}
            className="h-7 rounded-lg px-2.5 font-mono text-xs aria-pressed:bg-accent aria-pressed:text-accent-foreground"
            disabled={disabled}
            key={provider}
            onClick={() => onSelect(provider)}
            type="button"
            variant="ghost"
          >
            {getProviderLabel(provider)}
          </Button>
        );
      })}
    </div>
  );
}
