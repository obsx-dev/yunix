import React from "react";
import { formatMoney } from "../lib/tradeTypes";

export interface CurvePoint {
  date: string;
  value: number;
  id: string;
}

const CHART_W = 1000;
const CHART_H = 180;
const CHART_PAD_Y = 16;
const CHART_PAD_X = 10;

/**
 * One line, one baseline, one marked end point. Hand-drawn SVG so the chart
 * carries the detail instead of a stack of decorative bars.
 */
export default function EquityChart({ curve }: { curve: CurvePoint[] }) {
  if (curve.length < 2) return null;

  const values = curve.map((p) => p.value);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const span = max - min || 1;
  const x = (i: number) => CHART_PAD_X + (i / (curve.length - 1)) * (CHART_W - CHART_PAD_X * 2);
  const y = (v: number) => CHART_H - CHART_PAD_Y - ((v - min) / span) * (CHART_H - CHART_PAD_Y * 2);
  const path = curve.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(2)},${y(p.value).toFixed(2)}`).join(" ");
  const last = curve[curve.length - 1];
  const zeroY = y(0);
  const showHits = curve.length <= 80;

  return (
    <div style={{ position: "relative" }}>
      <svg
        className="chart"
        viewBox={`0 0 ${CHART_W} ${CHART_H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Equity curve over ${curve.length} closed trades, ending at ${formatMoney(last.value)}`}
      >
        {min < 0 && max > 0 && (
          <line className="chart-baseline" x1={0} x2={CHART_W} y1={zeroY} y2={zeroY} vectorEffect="non-scaling-stroke" />
        )}
        <path className="chart-line" d={path} vectorEffect="non-scaling-stroke" />
        {showHits &&
          curve.map((p, i) => (
            <circle key={p.id + i} className="chart-hit" cx={x(i)} cy={y(p.value)} r={8}>
              <title>{`${p.date}: ${formatMoney(p.value)}`}</title>
            </circle>
          ))}
      </svg>
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          left: `${(x(curve.length - 1) / CHART_W) * 100}%`,
          top: `${(y(last.value) / CHART_H) * 100}%`,
          width: 7,
          height: 7,
          boxSizing: "border-box",
          borderRadius: "50%",
          background: "var(--desktop-accent)",
          border: "2px solid var(--desktop-surface)",
          transform: "translate(-50%, -50%)",
          pointerEvents: "none",
        }}
      />
    </div>
  );
}
