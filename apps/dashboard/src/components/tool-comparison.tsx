import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { DailyUsageSummary, ProviderScope } from "@tokenmeter/core";
import { Area, AreaChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from "recharts";
import { ProviderIcon } from "@/components/provider-icon";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { formatCompactTokenNumber, formatNumber, formatShortDateKey, getProviderLabel, type DailyChartPoint } from "@/lib/usage-metrics";

const tools = ["codex", "antigravity"] as const;
const config = {
  codex: { label: "Codex", color: "var(--chart-1)" },
  antigravity: { label: "Antigravity", color: "var(--chart-2)" },
};

export function ToolComparison({ days, records, scope, periodLabel }: {
  days: DailyChartPoint[];
  records: DailyUsageSummary[];
  scope: ProviderScope;
  periodLabel: string;
}) {
  const [selection, setSelection] = useState("");
  const selected = days.some(day => day.date === selection) ? selection : "";
  const { chart, models } = useMemo(() => {
    const chart = days.map(day => ({ ...day, codex: 0, antigravity: 0 }));
    const byDate = new Map(chart.map(day => [day.date, day]));
    const totals = { codex: new Map<string, number>(), antigravity: new Map<string, number>() };
    for (const record of records) {
      const day = byDate.get(record.date);
      if (!day) continue;
      day[record.provider] += record.usage.totalTokens;
      if (selected && record.date !== selected) continue;
      const models = totals[record.provider];
      let attributed = 0;
      for (const [name, tokens] of Object.entries(record.modelTokens ?? {})) {
        models.set(name, (models.get(name) ?? 0) + tokens);
        attributed += tokens;
      }
      const unknown = record.usage.totalTokens - attributed;
      if (unknown > 0) models.set("Unknown", (models.get("Unknown") ?? 0) + unknown);
    }
    const models = tools.flatMap(tool => Array.from(totals[tool], ([name, tokens]) => ({ tool, name, tokens })))
      .filter(row => row.tokens > 0).sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));
    return { chart, models };
  }, [days, records, selected]);

  return <section className="grid gap-6 md:grid-cols-[3fr_2fr]">
    <div className="min-w-0">
      <h2 className="mb-3 font-semibold">Daily tokens by tool</h2>
      <ChartContainer config={config} className="h-56 w-full">
        <AreaChart data={chart} onClick={state => {
          if (typeof state.activeLabel === "string") setSelection(state.activeLabel);
        }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="date" tickLine={false} minTickGap={15} tickFormatter={formatShortDateKey}
            tick={({ x, y, payload }) => <text x={x} y={y + 13} textAnchor="middle"
              fill="currentColor" textDecoration={payload.value === selected ? "underline" : undefined}>
              {formatShortDateKey(payload.value)}
            </text>} />
          <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={formatCompactTokenNumber} />
          <ChartTooltip content={<ChartTooltipContent />} />
          <ChartLegend content={<ChartLegendContent />} />
          {selected && <ReferenceLine x={selected} stroke="currentColor" />}
          {tools.filter(tool => scope === "all" || scope === tool).map(tool =>
            <Area key={tool} dataKey={tool} stroke={config[tool].color} fill="none" strokeWidth={2}
              strokeDasharray={tool === "antigravity" ? "5 4" : undefined} isAnimationActive={false} />)}
        </AreaChart>
      </ChartContainer>
    </div>
    <div className="min-w-0 md:pl-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Model tokens</h2>
        <div className="relative text-muted-foreground">
          <select
            aria-label="Model ranking date"
            className={`h-8 cursor-pointer appearance-none rounded-md bg-transparent pl-2 pr-7 text-sm hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring ${selected ? "text-foreground underline underline-offset-4" : ""}`}
            value={selected}
            onChange={event => setSelection(event.target.value)}
          >
            <option value="">{periodLabel}</option>
            {days.map(day => <option key={day.date} value={day.date}>{formatShortDateKey(day.date)} · {day.date.slice(0, 4)}</option>)}
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute right-2 top-1/2 size-3 -translate-y-1/2" />
        </div>
      </div>
      <p className="my-2 text-sm text-muted-foreground">Total <strong className="text-foreground">{formatNumber(models.reduce((sum, row) => sum + row.tokens, 0))}</strong></p>
      <ul className="max-h-44 space-y-3 overflow-auto">
        {models.map(({ tool, name, tokens }) => <li key={JSON.stringify([tool, name])}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="inline-flex min-w-0 flex-wrap items-center gap-1 break-all">
              <span>{name}</span>
              <small className="inline-flex items-center gap-1 text-muted-foreground">
                · <ProviderIcon className="size-3 shrink-0" provider={tool} />
                {getProviderLabel(tool)}
              </small>
            </span>
            <span className="font-mono">{formatCompactTokenNumber(tokens)}</span>
          </div>
          <div className="mt-1 h-1 rounded bg-secondary"><div className="h-full rounded"
            style={{ width: (tokens / models[0].tokens * 100) + "%", backgroundColor: config[tool].color }} /></div>
        </li>)}
      </ul>
      {!models.length && <p className="text-sm text-muted-foreground">No usage in this period.</p>}
    </div>
  </section>;
}
