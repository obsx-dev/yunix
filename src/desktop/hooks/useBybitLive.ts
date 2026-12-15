import { useEffect, useRef, useState } from "react";
import type { MarketTimeframe, OhlcVolumePoint } from "../lib/marketTypes";
import { bybitWsInterval, bybitWsUrl, parseBybitWsKline, type BybitCategory } from "../lib/bybitPublic";

export type LiveStatus = "off" | "connecting" | "live" | "error" | "fallback";

interface Opts {
  enabled: boolean;
  category: BybitCategory;
  symbol: string;
  timeframe: MarketTimeframe;
  onBar: (bar: OhlcVolumePoint) => void;
}

export function useBybitLive({ enabled, category, symbol, timeframe, onBar }: Opts) {
  const [status, setStatus] = useState<LiveStatus>("off");
  const [detail, setDetail] = useState<string>("Live updates off.");
  const onBarRef = useRef(onBar);
  onBarRef.current = onBar;

  useEffect(() => {
    if (!enabled) {
      setStatus("off");
      setDetail("Live updates paused (replay mode or disabled).");
      return;
    }

    let ws: WebSocket | null = null;
    let pingTimer: number | null = null;
    let reconnectTimer: number | null = null;
    let closedByUs = false;
    let attempt = 0;

    const url = bybitWsUrl(category);
    const topic = `kline.${bybitWsInterval(timeframe)}.${symbol.toUpperCase()}`;

    const clearTimers = () => {
      if (pingTimer) { window.clearInterval(pingTimer); pingTimer = null; }
      if (reconnectTimer) { window.clearTimeout(reconnectTimer); reconnectTimer = null; }
    };

    const scheduleReconnect = (reason: string) => {
      if (closedByUs) return;
      attempt += 1;
      const delay = Math.min(15000, 1000 * Math.pow(2, Math.min(attempt, 4)));
      setStatus("fallback");
      setDetail(`${reason} Reconnecting in ${Math.ceil(delay / 1000)}s...`);
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delay);
    };

    const connect = () => {
      if (closedByUs) return;
      setStatus("connecting");
      setDetail(`Connecting ${category} ${symbol} ${timeframe}...`);
      try {
        ws = new WebSocket(url);
      } catch (err) {
        setStatus("error");
        setDetail(`WebSocket unavailable: ${err instanceof Error ? err.message : String(err)}`);
        scheduleReconnect("WebSocket unavailable.");
        return;
      }

      ws.onopen = () => {
        if (closedByUs) { try { ws?.close(); } catch { /* ignore */ } return; }
        attempt = 0;
        try {
          ws?.send(JSON.stringify({ op: "subscribe", args: [topic] }));
          setStatus("live");
          setDetail(`Live Bybit ${category} ${symbol} ${timeframe}`);
        } catch (err) {
          setStatus("error");
          setDetail(`Subscribe failed: ${err instanceof Error ? err.message : String(err)}`);
        }
        pingTimer = window.setInterval(() => {
          try { ws?.send(JSON.stringify({ op: "ping" })); } catch { /* ignore */ }
        }, 20000);
      };

      ws.onmessage = (ev) => {
        if (closedByUs) return;
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg?.op === "pong" || msg?.op === "subscribe") return;
          // Only accept messages for the subscribed topic.
          const msgTopic = typeof msg?.topic === "string" ? msg.topic : "";
          if (msgTopic && msgTopic !== topic) return;
          const bar = parseBybitWsKline(msg);
          if (bar) onBarRef.current(bar);
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        if (closedByUs) return;
        // Let onclose handle reconnect to avoid double scheduling.
        setStatus("error");
        setDetail("Live stream error. Falling back to historical/polling.");
      };

      ws.onclose = () => {
        if (pingTimer) { window.clearInterval(pingTimer); pingTimer = null; }
        if (closedByUs) return;
        scheduleReconnect("Live stream disconnected.");
      };
    };

    connect();

    return () => {
      closedByUs = true;
      clearTimers();
      const socket = ws;
      ws = null;
      try {
        if (socket && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ op: "unsubscribe", args: [topic] }));
        }
      } catch { /* ignore */ }
      try { socket?.close(); } catch { /* ignore */ }
    };
  }, [enabled, category, symbol, timeframe]);

  return { status, detail };
}
