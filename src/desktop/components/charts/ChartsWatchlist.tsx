import React from "react";

interface Props {
  symbols: readonly string[];
  selected: string;
  onSelect: (symbol: string) => void;
}

export default function ChartsWatchlist({ symbols, selected, onSelect }: Props) {
  return (
    <aside className="charts-watchlist bt-watchlist-rail" aria-label="Watchlist">
      <div className="charts-watchlist-head">
        <span className="charts-watchlist-title">Watchlist</span>
        <span className="charts-watchlist-meta">{symbols.length}</span>
      </div>
      <div className="charts-watchlist-list">
        {symbols.map((s) => {
          const active = s === selected;
          return (
            <button
              key={s}
              type="button"
              className={`charts-watchlist-item${active ? " active" : ""}`}
              onClick={() => onSelect(s)}
              aria-pressed={active}
            >
              <span className="charts-watchlist-symbol">{s}</span>
              <span className="charts-watchlist-sub">Crypto</span>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
