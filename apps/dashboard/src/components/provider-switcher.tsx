import type { ProviderScope } from "@tokenmeter/core";

import { ProviderIcon } from "@/components/provider-icon";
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
      className="inline-flex w-fit gap-1"
      role="group"
    >
      {PROVIDER_SCOPES.map((provider) => {
        const selected = provider === activeProvider;
        return (
          <Button
            aria-pressed={selected}
            className="h-7 gap-1.5 px-2 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground aria-pressed:bg-secondary aria-pressed:text-foreground"
            disabled={disabled}
            key={provider}
            onClick={() => onSelect(provider)}
            type="button"
            variant="ghost"
          >
            <ProviderIcon className="size-3.5 shrink-0" provider={provider} />
            {getProviderLabel(provider)}
          </Button>
        );
      })}
    </div>
  );
}
