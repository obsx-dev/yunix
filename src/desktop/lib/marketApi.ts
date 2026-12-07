import { invoke, isTauri } from "@tauri-apps/api/core";
import type { HistoricalRequest, HistoricalSeries, ProviderCapability, ProviderError } from "./marketTypes";

function toProviderError(err: unknown): ProviderError {
  if (typeof err === "object" && err !== null && "code" in err && "message" in err) {
    const e = err as Record<string, unknown>;
    return {
      code: String(e.code),
      message: String(e.message),
      provider: (e.provider as ProviderError["provider"]) ?? null,
      retryAfterMs: typeof e.retryAfterMs === "number" ? e.retryAfterMs : null,
    };
  }
  if (err instanceof Error) return { code: "unknown_error", message: err.message };
  return { code: "unknown_error", message: String(err) };
}

export async function listMarketProviders(): Promise<ProviderCapability[]> {
  if (!isTauri()) return [];
  return invoke<ProviderCapability[]>("market_list_providers");
}

export async function fetchHistoricalSeries(req: HistoricalRequest): Promise<HistoricalSeries> {
  if (!isTauri()) {
    throw { code: "desktop_only", message: "Market data is available in the Yunix desktop app only." } satisfies ProviderError;
  }
  try {
    return await invoke<HistoricalSeries>("market_fetch_historical", { req });
  } catch (err) {
    throw toProviderError(err);
  }
}
