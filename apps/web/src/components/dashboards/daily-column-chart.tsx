import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

export interface DailyValue {
  /** UTC calendar day, `YYYY-MM-DD`. */
  day: string;
  value: number;
}

interface DailyColumnChartProps {
  /** What one unit is, singular and plural: ["view", "views"]. */
  unit: [string, string];
  title: string;
  data: DailyValue[];
}

/*
 * One series per chart, so one hue (palette slot 1, validated: lightness band, chroma, >= 3:1 on white)
 * and no legend: the title says what is plotted. Views and Bids get a chart each (never two y-scales).
 */
const SERIES = "#257de0";
const SERIES_HOVER = "#1b64be";
const GRID = "#e2e8e7";
const TEXT = "#5b6b6a";

const HEIGHT = 180;
const MARGIN = { top: 20, right: 8, bottom: 24, left: 32 };
const MAX_COLUMN = 24;
const RADIUS = 4;

const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });

const plural = (n: number, [one, many]: [string, string]) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** Clean ticks from 0: steps of 1, 2 or 5 times a power of ten, about three of them. */
function ticksFor(max: number): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? power * 10);
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let t = 0; t <= top; t += step) ticks.push(t);
  return ticks;
}

/** A column rising from the baseline: square at the bottom, 4px rounded at its data end. */
function columnPath(x: number, width: number, top: number, bottom: number): string {
  const r = Math.min(RADIUS, width / 2, bottom - top);
  return [
    `M${x},${bottom}`,
    `V${top + r}`,
    `Q${x},${top} ${x + r},${top}`,
    `H${x + width - r}`,
    `Q${x + width},${top} ${x + width},${top + r}`,
    `V${bottom}`,
    "Z",
  ].join(" ");
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry?.contentRect.width ?? 0)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/**
 * Columns per day with a hover/focus tooltip (arrow keys move it), the peak labelled on its cap, and a
 * table view of every value.
 */
export function DailyColumnChart({ unit, title, data }: DailyColumnChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const titleId = useId();

  const total = data.reduce((sum, point) => sum + point.value, 0);
  const max = Math.max(0, ...data.map((point) => point.value));
  const peak = data.findIndex((point) => point.value === max && max > 0);
  const ticks = ticksFor(max);
  const top = ticks.at(-1) ?? 1;

  const plotWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const plotBottom = HEIGHT - MARGIN.bottom;
  const plotHeight = plotBottom - MARGIN.top;
  const band = data.length > 0 ? plotWidth / data.length : 0;
  // Leave air in each band; the 2px surface gap between touching columns is the minimum.
  const columnWidth = Math.max(1, Math.min(MAX_COLUMN, band * 0.6, band - 2));
  const y = (value: number) => plotBottom - (value / top) * plotHeight;
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotWidth / 56))));

  const summary =
    total === 0
      ? `${title}: none yet`
      : `${title}: ${plural(total, unit)} over ${plural(data.length, ["day", "days"])}, most on ${dayLabel(data[peak]?.day ?? "")} (${max.toLocaleString()})`;

  function onKeyDown(event: KeyboardEvent) {
    if (data.length === 0) return;
    const moves: Record<string, (index: number) => number> = {
      ArrowRight: (index) => Math.min(data.length - 1, index + 1),
      ArrowLeft: (index) => Math.max(0, index - 1),
      Home: () => 0,
      End: () => data.length - 1,
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    setActive((index) => move(index ?? data.length - 1));
  }

  const point = active === null ? undefined : data[active];

  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <figcaption id={titleId} className="text-sm font-medium">
        {title}
      </figcaption>
      <div ref={ref} className="relative">
        {width > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-labelledby={titleId}
            aria-description={summary}
            tabIndex={data.length > 0 ? 0 : -1}
            onKeyDown={onKeyDown}
            onBlur={() => setActive(null)}
            onPointerLeave={() => setActive(null)}
            className="block rounded-md focus-visible:outline-2 focus-visible:outline-ring"
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(tick)} y2={y(tick)} stroke={GRID} strokeWidth={1} />
                <text x={MARGIN.left - 6} y={y(tick)} dy="0.32em" textAnchor="end" fontSize={11} fill={TEXT}>
                  {tick.toLocaleString()}
                </text>
              </g>
            ))}
            {data.map((datum, index) => {
              const x = MARGIN.left + index * band;
              const columnX = x + (band - columnWidth) / 2;
              return (
                <g key={datum.day}>
                  {datum.value > 0 && (
                    <path
                      d={columnPath(columnX, columnWidth, y(datum.value), plotBottom)}
                      fill={active === index ? SERIES_HOVER : SERIES}
                    />
                  )}
                  {index === peak && active === null && (
                    <text x={columnX + columnWidth / 2} y={y(datum.value) - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill="#10201f">
                      {datum.value.toLocaleString()}
                    </text>
                  )}
                  {index % labelEvery === 0 && (
                    <text x={x + band / 2} y={HEIGHT - 6} textAnchor="middle" fontSize={11} fill={TEXT}>
                      {dayLabel(datum.day)}
                    </text>
                  )}
                  {/* The whole band, full height, is the hover target: bigger than the column. */}
                  <rect x={x} y={MARGIN.top} width={band} height={plotHeight} fill="transparent" onPointerEnter={() => setActive(index)} />
                </g>
              );
            })}
          </svg>
        )}
        {point && active !== null && (
          <div
            role="status"
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md"
            style={{ left: Math.min(Math.max(MARGIN.left + (active + 0.5) * band, 48), width - 48) }}
          >
            <p className="font-semibold">{plural(point.value, unit)}</p>
            <p className="text-muted-foreground">{dayLabel(point.day)}</p>
          </div>
        )}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Show as table</summary>
        <table className="mt-2 w-full max-w-xs text-left">
          <thead>
            <tr className="border-b">
              <th scope="col" className="py-1 font-medium">
                Day
              </th>
              <th scope="col" className="py-1 text-right font-medium">
                {unit[1].charAt(0).toUpperCase() + unit[1].slice(1)}
              </th>
            </tr>
          </thead>
          <tbody>
            {data.map((datum) => (
              <tr key={datum.day} className="border-b last:border-0">
                <td className="py-1">{dayLabel(datum.day)}</td>
                <td className="py-1 text-right tabular-nums">{datum.value.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
