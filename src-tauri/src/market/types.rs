use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ProviderId {
    Binance,
    Bybit,
}

impl ProviderId {
    pub fn as_str(&self) -> &'static str {
        match self {
            ProviderId::Binance => "binance",
            ProviderId::Bybit => "bybit",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AssetClass {
    Crypto,
    Forex,
    Commodity,
    Equity,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DataFreshness {
    Historical,
    Delayed,
    Realtime,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProviderCapability {
    pub id: ProviderId,
    pub display_name: String,
    pub asset_classes: Vec<AssetClass>,
    pub supported_timeframes: Vec<String>,
    pub supports_historical: bool,
    pub supports_live: bool,
    pub requires_api_key: bool,
    pub free_tier: bool,
    /// Whether this provider is enabled for the current build/release gate.
    pub enabled: bool,
    /// Explicit reason when disabled (licensing/release gate/etc).
    pub status_reason: Option<String>,
    pub license_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OhlcBar {
    /// Unix seconds UTC.
    pub time: i64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub volume: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RateLimitState {
    pub limited: bool,
    pub retry_after_ms: Option<u64>,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HistoricalSeries {
    pub provider: ProviderId,
    pub symbol: String,
    pub timeframe: String,
    pub freshness: DataFreshness,
    pub source_label: String,
    pub bars: Vec<OhlcBar>,
    pub fetched_at_ms: i64,
    pub warnings: Vec<String>,
    pub rate_limit: Option<RateLimitState>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HistoricalRequest {
    pub provider: ProviderId,
    pub symbol: String,
    pub asset_class: AssetClass,
    pub timeframe: String,
    /// Optional start time (unix seconds UTC).
    pub start_time_utc: Option<i64>,
    /// Optional end time (unix seconds UTC).
    pub end_time_utc: Option<i64>,
    /// Optional max bars requested by caller (provider may clamp).
    pub limit: Option<u32>,
    /// Optional market category (e.g. "linear" or "spot" for Bybit).
    pub category: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProviderError {
    pub code: String,
    pub message: String,
    pub provider: Option<ProviderId>,
    pub retry_after_ms: Option<u64>,
}

impl ProviderError {
    pub fn new(code: impl Into<String>, message: impl Into<String>, provider: Option<ProviderId>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            provider,
            retry_after_ms: None,
        }
    }

    pub fn with_retry_after(mut self, retry_after_ms: Option<u64>) -> Self {
        self.retry_after_ms = retry_after_ms;
        self
    }
}

impl std::fmt::Display for ProviderError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for ProviderError {}
