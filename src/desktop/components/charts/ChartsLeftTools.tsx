import React from "react";
import { Crosshair, Minus, TrendingUp, Eraser } from "lucide-react";
import type { DrawingTool } from "../../lib/marketTypes";

interface Props {
  activeTool: DrawingTool;
  onSelectTool: (tool: DrawingTool) => void;
  onClear: () => void;
  drawingCount: number;
}

const TOOLS: { id: DrawingTool; label: string; icon: React.ElementType }[] = [
  { id: "crosshair", label: "Crosshair", icon: Crosshair },
  { id: "hline", label: "Horizontal line", icon: Minus },
  { id: "trendline", label: "Trendline", icon: TrendingUp },
];

export default function ChartsLeftTools({ activeTool, onSelectTool, onClear, drawingCount }: Props) {
  return (
    <aside className="charts-tools" aria-label="Drawing tools">
      <div className="charts-tools-label">Tools</div>
      {TOOLS.map((t) => {
        const Icon = t.icon;
        const active = activeTool === t.id;
        return (
          <button
            key={t.id}
            type="button"
            className={`charts-tool-btn${active ? " active" : ""}`}
            aria-pressed={active}
            aria-label={t.label}
            title={t.label}
            onClick={() => onSelectTool(t.id)}
          >
            <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        );
      })}
      <div className="charts-tools-sep" />
      <button
        type="button"
        className="charts-tool-btn"
        aria-label="Clear drawings"
        title={drawingCount > 0 ? `Clear drawings (${drawingCount})` : "Clear drawings"}
        onClick={onClear}
        disabled={drawingCount === 0}
      >
        <Eraser size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>
      {activeTool === "hline" ? <div className="charts-tools-hint">Click chart to place line</div> : null}
      {activeTool === "trendline" ? <div className="charts-tools-hint">Click two points</div> : null}
    </aside>
  );
}
