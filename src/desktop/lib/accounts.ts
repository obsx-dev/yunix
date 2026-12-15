export type AccountType = "personal" | "prop" | "demo";
export type AccountStatus = "active" | "waiting" | "failed" | "tournament";
export type AccountMarketType = "cfds" | "futures" | "perpetuals";

export interface PropRules {
  profitTargetPct?: number | null;
  maxDailyLossPct?: number | null;
  maxTotalDrawdownPct?: number | null;
  minTradingDays?: number | null;
  consistencyPct?: number | null; // max % of total profit from one day/trade (optional)
}

export interface TradingAccount {
  id: string;
  name: string;
  type: AccountType;
  currency: string;
  startingBalance: number;
  currentBalance?: number | null; // optional manual override; else derived
  createdAt: number;
  updatedAt: number;
  notes?: string;
  propRules?: PropRules;
  // Extended UI fields (backward-compatible)
  status?: AccountStatus;
  marketType?: AccountMarketType;
  accountNumber?: string;
  platform?: string;
  phase?: string;
  startDate?: string;
}

export function createAccountId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `a_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
}

function asStatus(v: unknown): AccountStatus {
  return v === "waiting" || v === "failed" || v === "tournament" ? v : "active";
}
function asMarketType(v: unknown): AccountMarketType {
  return v === "futures" || v === "perpetuals" ? v : "cfds";
}

export function normalizeAccount(raw: unknown): TradingAccount | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === "string" ? r.name.trim() : "";
  if (!name) return null;
  const type = (r.type === "prop" || r.type === "demo" || r.type === "personal") ? r.type : "personal";
  const startingBalance = typeof r.startingBalance === "number" && Number.isFinite(r.startingBalance) ? r.startingBalance
    : typeof r.startingBalance === "string" && r.startingBalance.trim() ? Number(r.startingBalance) : 0;
  const currentBalance = typeof r.currentBalance === "number" && Number.isFinite(r.currentBalance) ? r.currentBalance : null;
  const pr = (typeof r.propRules === "object" && r.propRules !== null) ? r.propRules as Record<string, unknown> : {};
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() ? (Number.isFinite(Number(v)) ? Number(v) : null) : null;
  return {
    id: typeof r.id === "string" && r.id ? r.id : createAccountId(),
    name,
    type,
    currency: typeof r.currency === "string" && r.currency.trim() ? r.currency.trim().toUpperCase() : "USD",
    startingBalance: Number.isFinite(startingBalance) ? startingBalance : 0,
    currentBalance,
    createdAt: typeof r.createdAt === "number" ? r.createdAt : Date.now(),
    updatedAt: typeof r.updatedAt === "number" ? r.updatedAt : Date.now(),
    notes: typeof r.notes === "string" ? r.notes : "",
    propRules: type === "prop" ? {
      profitTargetPct: num(pr.profitTargetPct),
      maxDailyLossPct: num(pr.maxDailyLossPct),
      maxTotalDrawdownPct: num(pr.maxTotalDrawdownPct),
      minTradingDays: num(pr.minTradingDays),
      consistencyPct: num(pr.consistencyPct),
    } : undefined,
    status: asStatus(r.status),
    marketType: asMarketType(r.marketType),
    accountNumber: typeof r.accountNumber === "string" ? r.accountNumber : "",
    platform: typeof r.platform === "string" ? r.platform : "",
    phase: typeof r.phase === "string" ? r.phase : "",
    startDate: typeof r.startDate === "string" ? r.startDate : "",
  };
}

export function normalizeAccounts(raw: unknown): TradingAccount[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeAccount).filter((a): a is TradingAccount => a !== null);
}
