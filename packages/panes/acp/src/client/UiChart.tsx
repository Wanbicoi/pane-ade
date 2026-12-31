import {
  AreaChartCondensed,
  BarChartCondensed,
  LineChartCondensed,
  PieChart,
} from "@openuidev/react-ui/Charts";
import "@openuidev/react-ui/styles/charts.css";
import type { ReactElement } from "react";
import type { z } from "zod";
import type { UI_PARTS } from "../shared/ui-catalog.ts";

/** Chart colours: the theme's six hues, so a chart follows the theme as the rest of the chat does. */
const PALETTE = ["blue", "green", "yellow", "magenta", "cyan", "red"].map(
  (hue) => `var(--pane-ade-hue-${hue})`,
);
const CHART_HEIGHT = 220;

interface Series {
  props: { category: string; values: readonly number[] };
}

/**
 * One row per label, with each series' value under its own name, as the charts take them. A
 * series shorter than the labels leaves its key out of the rest, which a chart draws as a gap.
 */
function chartRows(
  labels: readonly string[],
  series: readonly Series[],
): Record<string, string | number>[] {
  return labels.map((label, index) => ({
    category: label,
    ...Object.fromEntries(
      series.flatMap((one) => {
        const value = one.props.values[index];
        return value === undefined ? [] : [[one.props.category, value]];
      }),
    ),
  }));
}

type Part<Name extends keyof typeof UI_PARTS> = z.infer<(typeof UI_PARTS)[Name]["props"]>;

/** Which chart to draw, with the card part's props. */
type UiChartSpec =
  | { kind: "bar"; part: Part<"BarChart"> }
  | { kind: "line"; part: Part<"LineChart"> }
  | { kind: "area"; part: Part<"AreaChart"> }
  | { kind: "pie"; part: Part<"PieChart"> };

interface Props {
  chart: UiChartSpec;
}

// @unit acp.ui-charts Draw a card's chart with OpenUI's charts, in the theme's hues
// This module and the chart stylesheet are loaded only when a card first draws a chart.
export function UiChart({ chart }: Props): ReactElement {
  if (chart.kind === "pie") {
    const { part } = chart;
    return (
      <PieChart
        data={part.labels.map((label, index) => ({
          category: label,
          value: part.values[index] ?? 0,
        }))}
        categoryKey="category"
        dataKey="value"
        customPalette={PALETTE}
        height={CHART_HEIGHT}
        isAnimationActive={false}
      />
    );
  }
  const common = {
    data: chartRows(chart.part.labels, chart.part.series),
    categoryKey: "category",
    customPalette: PALETTE,
    xAxisLabel: chart.part.xLabel,
    yAxisLabel: chart.part.yLabel,
    height: CHART_HEIGHT,
    isAnimationActive: false,
  };
  if (chart.kind === "bar") {
    return <BarChartCondensed {...common} variant={chart.part.variant ?? "grouped"} />;
  }
  if (chart.kind === "line") return <LineChartCondensed {...common} />;
  return <AreaChartCondensed {...common} />;
}
