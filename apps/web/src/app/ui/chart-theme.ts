import type { BarSeriesOption, EChartsOption, LineSeriesOption, XAXisComponentOption, YAXisComponentOption } from 'echarts';
import { kg, kgCompact } from '../split';

export const CHART_COLORS = {
  freighter: '#1F3A5F',
  belly: '#6C8EBF',
  unknown: '#C5CBD3',
} as const;

const TEXT = '#111827';
const MUTED = '#5B6472';
const GRID = '#E3E6EB';
const FONT = "'IBM Plex Sans', 'Segoe UI', sans-serif";

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export type BodyCategory = keyof typeof CHART_COLORS;

export const BODY_LABELS: Record<BodyCategory, string> = {
  freighter: 'Freighter',
  belly: 'Belly',
  unknown: 'Unknown type',
};

/** Colour for a body category; falls back to the accent navy. */
export function categoryColor(category: string): string {
  return CHART_COLORS[category as BodyCategory] ?? CHART_COLORS.freighter;
}

/** Axis label formatter: 1234567 -> "1.2M kg". */
export const kgAxisLabel = (value: number) => kgCompact(value);
/** Tooltip value formatter: full precision, e.g. "1,234,567 kg". */
export const kgTooltipValue = (value: unknown) => (typeof value === 'number' ? `${kg(value)} kg` : '—');

export function categoryAxis(data: string[], name = ''): XAXisComponentOption {
  return {
    type: 'category',
    data,
    name,
    nameLocation: 'middle',
    nameGap: 32,
    nameTextStyle: { color: MUTED, fontSize: 12 },
    axisLine: { lineStyle: { color: GRID } },
    axisTick: { show: false },
    axisLabel: { color: MUTED, fontSize: 12, hideOverlap: true },
    splitLine: { show: false },
  };
}

/** Value axis in kg with compact labels and dashed horizontal gridlines. */
export function kgValueAxis(name = 'Estimated payload (kg)'): YAXisComponentOption {
  return {
    type: 'value',
    name,
    nameLocation: 'end',
    nameGap: 12,
    nameTextStyle: { color: MUTED, fontSize: 12, align: 'left' },
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { color: MUTED, fontSize: 12, formatter: kgAxisLabel },
    splitLine: { show: true, lineStyle: { color: GRID, type: 'dashed' } },
  };
}

/**
 * Shared base: transparent background, no borders, legend on top, axis tooltip,
 * grid with containLabel so y-axis labels never clip.
 * Merge page-specific axes and series on top: `{ ...chartBase(), xAxis, yAxis, series }`.
 */
export function chartBase(options: { legend?: boolean; tooltipFormatter?: (value: unknown) => string } = {}): EChartsOption {
  const { legend = true, tooltipFormatter = kgTooltipValue } = options;
  return {
    backgroundColor: 'transparent',
    textStyle: { fontFamily: FONT, color: TEXT },
    animation: !prefersReducedMotion(),
    animationDuration: 150,
    grid: { left: 8, right: 16, top: legend ? 48 : 32, bottom: 8, containLabel: true },
    legend: legend
      ? { show: true, top: 0, left: 0, icon: 'rect', itemWidth: 10, itemHeight: 10, itemGap: 16, textStyle: { color: TEXT, fontSize: 12 } }
      : { show: false },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(17, 24, 39, 0.04)' } },
      backgroundColor: '#FFFFFF',
      borderColor: GRID,
      borderWidth: 1,
      padding: [8, 12],
      textStyle: { color: TEXT, fontSize: 12, fontFamily: FONT },
      extraCssText: 'box-shadow: 0 4px 12px rgba(17,24,39,0.08); border-radius: 6px;',
      valueFormatter: tooltipFormatter as never,
    },
  };
}

export interface LiftSeries {
  /** Body category key ('freighter' | 'belly' | 'unknown') or any label. */
  name: string;
  data: Array<number | null>;
  /** Overrides the category colour. */
  color?: string;
  /** Stack id for stacked bars. */
  stack?: string;
}

/**
 * Ready-made kg chart over categories (periods, airports, ...).
 * Series named freighter/belly/unknown get their category colour and a readable legend label.
 */
export function liftChart(config: {
  categories: string[];
  series: LiftSeries[];
  type?: 'bar' | 'line';
  xAxisName?: string;
  yAxisName?: string;
  legend?: boolean;
  measure?: 'kg' | 'count';
}): EChartsOption {
  const { categories, series, type = 'bar', xAxisName = '', yAxisName, legend = true, measure = 'kg' } = config;
  const tooltipFormatter = measure === 'count' ? (value: unknown) => (typeof value === 'number' ? kg(value) : '—') : kgTooltipValue;
  return {
    ...chartBase({ legend, tooltipFormatter }),
    grid: { left: 8, right: 16, top: legend ? 48 : 32, bottom: xAxisName ? 32 : 8, containLabel: true },
    xAxis: categoryAxis(categories, xAxisName),
    yAxis: measure === 'count' ? countValueAxis(yAxisName ?? 'Flights') : kgValueAxis(yAxisName),
    series: series.map((s) => liftSeries(s, type)),
  };
}

function countValueAxis(name: string): YAXisComponentOption {
  return {
    ...kgValueAxis(name),
    axisLabel: { color: MUTED, fontSize: 12, formatter: (value: number) => kg(value) },
  };
}

export function liftSeries(s: LiftSeries, type: 'bar' | 'line' = 'bar'): BarSeriesOption | LineSeriesOption {
  const color = s.color ?? categoryColor(s.name);
  const name = BODY_LABELS[s.name as BodyCategory] ?? s.name;
  if (type === 'line') {
    return { type: 'line', name, data: s.data, stack: s.stack, symbol: 'circle', symbolSize: 6, lineStyle: { width: 2, color }, itemStyle: { color } };
  }
  return { type: 'bar', name, data: s.data, stack: s.stack, barMaxWidth: 32, itemStyle: { color } };
}
