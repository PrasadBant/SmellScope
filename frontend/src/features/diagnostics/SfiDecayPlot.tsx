import React from "react";
import { chartColors, useTheme } from "@/utils/theme";
import Plotly from "plotly.js-dist-min";
// @ts-ignore
import createPlotlyComponent from "react-plotly.js/factory.js";

const Plot = createPlotlyComponent(Plotly);

interface SfiDecayPlotProps {
  deltas: number[];
  recallTop: (number | null)[];
  recallNullMean: (number | null)[];
  topFeatureName: string;
}

export const SfiDecayPlot: React.FC<SfiDecayPlotProps> = ({
  deltas,
  recallTop,
  recallNullMean,
  topFeatureName,
}) => {
  // Re-read colours when the theme changes. Missing values stay null (gaps), never 0.
  const { resolved } = useTheme();
  const c = React.useMemo(() => chartColors(), [resolved]);

  return (
    <div className="w-full h-80 rounded-xl overflow-hidden border border-border bg-bg-card p-3 shadow-inner">
      <Plot
        data={[
          {
            x: deltas,
            y: recallTop,
            type: "scatter",
            mode: "lines+markers",
            name: `Candidate (${topFeatureName})`,
            line: { color: c.series, width: 2.5 },
            marker: { color: c.series, size: 6 },
            connectgaps: false,
          },
          {
            x: deltas,
            y: recallNullMean,
            type: "scatter",
            mode: "lines",
            name: "Monte Carlo Null Mean",
            line: { color: c.reference, width: 2, dash: "dash" },
            connectgaps: false,
          },
        ]}
        layout={{
          autosize: true,
          margin: { l: 45, r: 25, t: 30, b: 40 },
          paper_bgcolor: "transparent",
          plot_bgcolor: "transparent",
          font: { color: c.text, size: 11, family: "Inter Variable, Inter, sans-serif" },
          xaxis: {
            title: { text: "Perturbation Delta (δ)", font: { color: c.axisTitle, size: 11 } },
            gridcolor: c.grid,
            zerolinecolor: c.grid,
            tickvals: [0, 0.25, 0.5, 0.75, 1.0],
            ticktext: ["0.0 (Clean)", "0.25", "0.50", "0.75", "1.0 (Full)"],
            tickfont: { color: c.text },
          },
          yaxis: {
            title: { text: "Recall Response", font: { color: c.axisTitle, size: 11 } },
            range: [-0.05, 1.05],
            gridcolor: c.grid,
            zerolinecolor: c.grid,
            tickfont: { color: c.text },
          },
          legend: {
            orientation: "h",
            y: 1.15,
            x: 0.05,
            font: { color: c.textStrong, size: 11 },
          },
          hovermode: "x unified",
        }}
        useResizeHandler
        style={{ width: "100%", height: "100%" }}
        config={{
          displayModeBar: true,
          displaylogo: false,
          modeBarButtonsToRemove: ["lasso2d", "select2d"],
          responsive: true,
        }}
      />
    </div>
  );
};
