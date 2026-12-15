import React from "react";
import { PanelRight, RefreshCw } from "lucide-react";
import {
  TIMEFRAME_OPTIONS,
  type MarketChartType,
  type MarketTimeframe,
  type ProviderCapability,
} from "../../lib/marketTypes";

interface Props {
  symbols: readonly string[];
  symbol: string;
  onSymbolChange: (v: string) => void;
  timeframe: MarketTimeframe;
  onTimeframeChange: (v: MarketTimeframe) => void;
  chartType: MarketChartType;
  onChartTypeChange: (v: MarketChartType) => void;
  rangeStart?: string;
  rangeEnd?: string;
  onRangeStartChange?: (v: string) => void;
  onRangeEndChange?: (v: string) => void;
  provider: ProviderCapability | null;
  providers?: ProviderCapability[];
  onProviderChange?: (id: ProviderCapability["id"]) => void;
  statusLabel: string;
  statusState: string;
  watchlistOpen: boolean;
  onToggleWatchlist: () => void;
  onLoad: () => void;
  loading: boolean;
  canLoad: boolean;
}

export default function ChartsToolbar(props: Props) {
  const {
    symbols, symbol, onSymbolChange,
    timeframe, onTimeframeChange,
    chartType, onChartTypeChange,
    rangeStart, rangeEnd, onRangeStartChange, onRangeEndChange,
    provider, providers, onProviderChange, statusLabel, statusState,
    watchlistOpen, onToggleWatchlist,
    onLoad, loading, canLoad,
  } = props;

  return (
    <div className="charts-toolbar">
      <div className="charts-toolbar-left">
        {providers && providers.length > 1 && (
          <label className="charts-toolbar-field">
            <span className="field-label">Provider</span>
            <select className="input market-select" value={provider?.id ?? ""} onChange={(e) => onProviderChange?.(e.target.value)} aria-label="Provider">
              {providers.map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}
            </select>
          </label>
        )}
        <label className="charts-toolbar-field">
          <span className="field-label">Symbol</span>
          <select className="input market-select" value={symbol} onChange={(e) => onSymbolChange(e.target.value)} aria-label="Symbol">
            {symbols.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>

        <label className="charts-toolbar-field">
          <span className="field-label">Timeframe</span>
          <select className="input market-select" value={timeframe} onChange={(e) => onTimeframeChange(e.target.value as MarketTimeframe)} aria-label="Timeframe">
            {TIMEFRAME_OPTIONS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </label>

        <div className="charts-toolbar-field">
          <span className="field-label">Chart</span>
          <div className="segmented" role="group" aria-label="Chart type">
            {(["candlestick", "line", "bar"] as MarketChartType[]).map((t) => (
              <button
                key={t}
                type="button"
                className={`segmented-btn${chartType === t ? " active" : ""}`}
                aria-pressed={chartType === t}
                onClick={() => onChartTypeChange(t)}
              >
                {t === "candlestick" ? "Candles" : t === "line" ? "Line" : "Bars"}
              </button>
            ))}
          </div>
        </div>

        <label className="charts-toolbar-field">
          <span className="field-label">From (UTC)</span>
          <input
            type="date"
            className="input market-select"
            value={rangeStart ?? ""}
            onChange={(e) => onRangeStartChange?.(e.target.value)}
            aria-label="Start date"
          />
        </label>

        <label className="charts-toolbar-field">
          <span className="field-label">To (UTC)</span>
          <input
            type="date"
            className="input market-select"
            value={rangeEnd ?? ""}
            onChange={(e) => onRangeEndChange?.(e.target.value)}
            aria-label="End date"
          />
        </label>

        <div className="charts-toolbar-field">
          <span className="field-label">&nbsp;</span>
          <button type="button" className="btn" onClick={onLoad} disabled={loading || !canLoad} aria-label="Load historical data">
            <RefreshCw size={13} strokeWidth={1.6} aria-hidden="true" />
            {loading ? "Loading..." : "Load data"}
          </button>
        </div>
      </div>

      <div className="charts-toolbar-right">
        <div className="charts-toolbar-status">
          <span className="charts-toolbar-provider">{provider?.displayName ?? "No provider"}</span>
          <span className="market-status-pill" data-state={statusState}>{statusLabel}</span>
        </div>
        <button
          type="button"
          className={`btn${watchlistOpen ? " active" : ""}`}
          onClick={onToggleWatchlist}
          aria-pressed={watchlistOpen}
          aria-label={watchlistOpen ? "Hide watchlist" : "Show watchlist"}
          title={watchlistOpen ? "Hide watchlist" : "Show watchlist"}
        >
          <PanelRight size={14} strokeWidth={1.5} aria-hidden="true" />
          Watchlist
        </button>
      </div>
    </div>
  );
}
