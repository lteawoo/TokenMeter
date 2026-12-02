import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MutableRefObject,
} from "react";
import { Check, ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  ALL_WORKSPACES_VALUE,
  type WorkspaceScopeSummary,
} from "@/lib/workspace-scope";

function formatTime(value: string | null | undefined) {
  if (!value) {
    return "-";
  }

  return new Intl.DateTimeFormat("ko-KR", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatSessionCount(value: number) {
  return `${value} session${value === 1 ? "" : "s"}`;
}

function buildWorkspaceDescription(summary: WorkspaceScopeSummary) {
  const parts = [formatSessionCount(summary.sessionCount)];

  if (summary.hasActiveSession) {
    parts.push("Active");
  } else if (summary.isLatest) {
    parts.push("Latest");
  }

  parts.push(`Updated ${formatTime(summary.latestUpdatedAt)}`);

  return parts.join(" · ");
}

function moveFocusByArrowKey(
  event: ReactKeyboardEvent,
  values: string[],
  refs: MutableRefObject<Record<string, HTMLButtonElement | null>>,
  currentValue: string,
) {
  if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].includes(event.key)) {
    return;
  }

  event.preventDefault();

  const currentIndex = values.indexOf(currentValue);
  if (currentIndex === -1) {
    return;
  }

  let nextIndex = currentIndex;

  if (event.key === "Home") {
    nextIndex = 0;
  } else if (event.key === "End") {
    nextIndex = values.length - 1;
  } else {
    const direction = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
    nextIndex = (currentIndex + direction + values.length) % values.length;
  }

  refs.current[values[nextIndex]]?.focus();
}

type WorkspaceSelectorProps = {
  summaries: WorkspaceScopeSummary[];
  selectedValue: string;
  onSelect: (value: string) => void;
  totalSessionCount: number;
};

export function WorkspaceSelector({
  summaries,
  selectedValue,
  onSelect,
  totalSessionCount,
}: WorkspaceSelectorProps) {
  const [open, setOpen] = useState(false);
  const selectorId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const options = useMemo(() => {
    const allOption: WorkspaceScopeSummary = {
      value: ALL_WORKSPACES_VALUE,
      label: "All workspaces",
      path: "Aggregate scope",
      sessionCount: totalSessionCount,
      latestUpdatedAt: summaries[0]?.latestUpdatedAt ?? "",
      hasActiveSession: summaries.some((summary) => summary.hasActiveSession),
      isLatest: selectedValue === ALL_WORKSPACES_VALUE,
    };

    return [allOption, ...summaries];
  }, [selectedValue, summaries, totalSessionCount]);

  const selectedOption =
    options.find((option) => option.value === selectedValue) ?? options[0];

  useEffect(() => {
    if (!open) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        triggerRef.current?.focus();
        setOpen(false);
      }
    };

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    optionRefs.current[selectedOption.value]?.focus();
  }, [open, selectedOption.value]);

  const handleOptionKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentValue: string,
  ) => {
    const optionValues = options.map((option) => option.value);

    if (["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
      moveFocusByArrowKey(event, optionValues, optionRefs, currentValue);
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      triggerRef.current?.focus();
      onSelect(currentValue);
      setOpen(false);
    }
  };

  return (
    <div className="relative" ref={rootRef}>
      <Button
        ref={triggerRef}
        aria-controls={selectorId}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="h-9 w-full items-center justify-between rounded-2xl border-border/80 bg-background/55 px-3 py-3 text-left font-normal hover:bg-background/65"
        onClick={() => {
          setOpen((current) => !current);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setOpen(true);
          }
        }}
        type="button"
        variant="outline"
      >
        <span className="shrink-0 text-xs text-muted-foreground">Workspace scope</span>
        <span className="ml-auto truncate font-mono text-xs">{selectedOption.label}</span>
        <ChevronDown
          className={cn(
            "size-4 shrink-0 transition-transform",
            open ? "rotate-180" : "",
          )}
        />
      </Button>

      {open ? (
        <div className="relative z-20 mt-1.5 overflow-hidden rounded-2xl border border-border/80 bg-popover/95 shadow-2xl shadow-black/20 backdrop-blur">
          <div
            aria-label="Workspace scope"
            className="max-h-64 overflow-y-auto p-1.5"
            id={selectorId}
            role="listbox"
          >
            {options.map((option) => {
              const selected = option.value === selectedValue;

              return (
                <button
                  key={option.value}
                  ref={(element) => {
                    optionRefs.current[option.value] = element;
                  }}
                  aria-selected={selected}
                  className={cn(
                    "flex w-full items-start justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                    selected ? "bg-accent/12" : "hover:bg-secondary/45",
                  )}
                  onClick={() => {
                    triggerRef.current?.focus();
                    onSelect(option.value);
                    setOpen(false);
                  }}
                  onKeyDown={(event) => {
                    handleOptionKeyDown(event, option.value);
                  }}
                  role="option"
                  type="button"
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-semibold text-foreground">
                      {option.label}
                    </p>
                    <p className="mt-1 truncate text-[11px] text-muted-foreground">
                      {option.value === ALL_WORKSPACES_VALUE
                        ? `${summaries.length} workspace${summaries.length === 1 ? "" : "s"} · ${formatSessionCount(totalSessionCount)}`
                        : buildWorkspaceDescription(option)}
                    </p>
                    <p className="mt-1 truncate text-[11px] text-muted-foreground/80">
                      {option.path}
                    </p>
                  </div>
                  {selected ? (
                    <Check className="mt-0.5 size-4 shrink-0 text-accent" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
