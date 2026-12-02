import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { autoUpdate, flip, offset, shift, size, useFloating } from "@floating-ui/react-dom";
import { Check, ChevronDown, Folder } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ALL_WORKSPACES_VALUE, type WorkspaceScopeSummary } from "@/lib/workspace-scope";

const menuPosition = [
  offset(5),
  flip({ padding: 8 }),
  shift({ padding: 8 }),
  size({
    padding: 8,
    apply({ availableHeight, elements }) {
      elements.floating.style.maxHeight = Math.max(0, Math.min(288, availableHeight)) + "px";
    },
  }),
];

type WorkspaceSelectorProps = {
  summaries: WorkspaceScopeSummary[];
  selectedValue: string;
  onSelect: (value: string) => void;
  totalSessionCount: number;
};

export function WorkspaceSelector({ summaries, selectedValue, onSelect, totalSessionCount }: WorkspaceSelectorProps) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const { refs, floatingStyles, isPositioned } = useFloating<HTMLButtonElement>({
    open,
    placement: "bottom-end",
    strategy: "fixed",
    middleware: menuPosition,
    whileElementsMounted: autoUpdate,
  });
  const options = useMemo(() => [
    { value: ALL_WORKSPACES_VALUE, label: "All workspaces", path: "", sessionCount: totalSessionCount },
    ...summaries,
  ], [summaries, totalSessionCount]);
  const selected = options.find(option => option.value === selectedValue) ?? options[0];

  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: Event) {
      const target = event.target;
      if (target instanceof Node && !refs.reference.current?.contains(target) && !refs.floating.current?.contains(target)) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
    };
  }, [open, refs]);

  useEffect(() => {
    if (!open || !isPositioned) return;
    const option = buttons.current.get(selected.value);
    option?.focus({ preventScroll: true });
    option?.scrollIntoView({ block: "nearest" });
  }, [open, isPositioned, selected.value]);

  function close() {
    refs.reference.current?.focus({ preventScroll: true });
    setOpen(false);
  }

  function handleOptionKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") event.preventDefault();
      close();
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.currentTarget.click();
      return;
    }
    let next: number;
    switch (event.key) {
      case "ArrowDown": next = (index + 1) % options.length; break;
      case "ArrowUp": next = (index + options.length - 1) % options.length; break;
      case "Home": next = 0; break;
      case "End": next = options.length - 1; break;
      default: return;
    }
    event.preventDefault();
    buttons.current.get(options[next].value)?.focus();
  }

  return <>
    <Button
      ref={refs.setReference}
      aria-controls={open ? menuId : undefined}
      aria-expanded={open}
      aria-haspopup="listbox"
      aria-label={`Workspace scope: ${selected.label}`}
      className="h-8 min-w-0 max-w-52 justify-start gap-2 px-2 text-sm font-normal hover:bg-secondary hover:text-foreground aria-expanded:bg-secondary"
      onClick={() => setOpen(value => !value)}
      onKeyDown={event => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          setOpen(true);
        } else if (event.key === "Escape" && open) close();
      }}
      title={selected.path || selected.label}
      type="button"
      variant="ghost"
    >
      <Folder aria-hidden className="size-4 text-muted-foreground" />
      <span className="truncate">{selected.label}</span>
      <ChevronDown aria-hidden className="size-3 text-muted-foreground" />
    </Button>
    {open && createPortal(
      <div
        ref={refs.setFloating}
        aria-label="Workspace scope"
        className="z-50 w-72 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-lg bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-border"
        id={menuId}
        role="listbox"
        style={{ ...floatingStyles, visibility: isPositioned ? "visible" : "hidden" }}
      >
        {options.map((option, index) => <button
          key={option.value}
          ref={element => {
            if (element) buttons.current.set(option.value, element);
            else buttons.current.delete(option.value);
          }}
          aria-selected={option.value === selected.value}
          className="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none"
          onClick={() => { close(); onSelect(option.value); }}
          onKeyDown={event => handleOptionKey(event, index)}
          role="option"
          tabIndex={-1}
          title={option.path || option.label}
          type="button"
        >
          <span className="min-w-0 flex-1 truncate">{option.label}</span>
          <small className="shrink-0 tabular-nums text-muted-foreground">{option.sessionCount} {option.sessionCount === 1 ? "session" : "sessions"}</small>
          <span className="w-4">{option.value === selected.value && <Check aria-hidden className="size-4" />}</span>
        </button>)}
      </div>, document.body,
    )}
  </>;
}
