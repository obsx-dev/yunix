import React from "react";
import {
  Crosshair,
  Minus,
  TrendingUp,
  Eraser,
  GitBranch,
  Scaling,
  Square,
  Ruler,
  Magnet,
  Lock,
} from "lucide-react";
import type { DrawingTool } from "../../lib/marketTypes";

interface Props {
  activeTool: DrawingTool;
  onSelectTool: (tool: DrawingTool) => void;
  onClear: () => void;
  drawingCount: number;
  magnet?: boolean;
  onToggleMagnet?: () => void;
  locked?: boolean;
  onToggleLock?: () => void;
}

const TOOLS: { id: DrawingTool; label: string; icon: React.ElementType }[] = [
  { id: "crosshair", label: "Crosshair / Select", icon: Crosshair },
  { id: "trendline", label: "Trendline", icon: TrendingUp },
  { id: "hline", label: "Horizontal line", icon: Minus },
  { id: "fib", label: "Fib retracement", icon: GitBranch },
  { id: "risk_reward", label: "Long/Short risk-reward", icon: Scaling },
  { id: "rectangle", label: "Rectangle / Zone", icon: Square },
  { id: "measure", label: "Measure", icon: Ruler },
];

export default function ChartsLeftTools({
  activeTool,
  onSelectTool,
  onClear,
  drawingCount,
  magnet = false,
  onToggleMagnet,
  locked = false,
  onToggleLock,
}: Props) {
  return (
    <aside className="charts-tools bt-tools-dock" aria-label="Drawing tools">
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
        className={`charts-tool-btn${magnet ? " active" : ""}`}
        aria-pressed={magnet}
        aria-label="Magnet"
        title={magnet ? "Magnet: on" : "Magnet: off"}
        onClick={onToggleMagnet}
      >
        <Magnet size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`charts-tool-btn${locked ? " active" : ""}`}
        aria-pressed={locked}
        aria-label="Lock drawings"
        title={locked ? "Drawings locked" : "Lock drawings"}
        onClick={onToggleLock}
      >
        <Lock size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>

      <div className="charts-tools-sep" />

      <button
        type="button"
        className="charts-tool-btn charts-tool-danger"
        aria-label="Delete all drawings"
        title={drawingCount > 0 ? `Delete all drawings (${drawingCount})` : "Delete all drawings"}
        onClick={onClear}
        disabled={drawingCount === 0}
      >
        <Eraser size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>

      <div className="charts-tools-hint">
        {activeTool === "hline" ? "Click chart to place" : activeTool === "trendline" ? "Click 2 points" : activeTool === "crosshair" ? "" : "Tool selected"}
      </div>
    </aside>
  );
}
