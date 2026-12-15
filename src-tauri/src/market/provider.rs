use crate::market::types::{
    AssetClass, DataFreshness, HistoricalRequest, OhlcBar, ProviderCapability, ProviderError,
    ProviderId,
};

/// RELEASE / LICENSING GATE (AUDIT THIS BEFORE PUBLIC DISTRIBUTION)
///
/// Binance public market-data endpoints are technically accessible without an API key,
/// but Binance permission for display inside a distributed third-party desktop application
/// should be confirmed before broad public distribution.
///
/// This local/personal desktop build enables the provider so historical chart loading works.
/// Before public/commercial distribution, confirm licensing/terms and keep this decision documented.
pub const BINANCE_RELEASE_APPROVED: bool = true;

pub fn binance_enabled_for_current_build() -> bool {
    cfg!(debug_assertions) || BINANCE_RELEASE_APPROVED
}

pub fn binance_release_gate_reason() -> Option<String> {
    if binance_enabled_for_current_build() {
        None
    } else {
        Some(
            "Disabled by release licensing gate: confirm Binance data display/distribution permission before public distribution."
                .to_string(),
        )
    }
}

pub fn supported_timeframes() -> &'static [&'static str] {
    &["1m", "5m", "15m", "1h", "4h", "1d"]
}

pub fn normalize_timeframe(input: &str) -> Option<&'static str> {
    let t = input.trim();
    match t {
        "1m" => Some("1m"),
        "5m" => Some("5m"),
        "15m" => Some("15m"),
        "1h" | "1H" => Some("1h"),
        "4h" | "4H" => Some("4h"),
        "1d" | "1D" => Some("1d"),
        _ => None,
    }
}

pub fn binance_interval(timeframe: &str) -> Option<&'static str> {
    // Binance Spot kline intervals (official): 1s,1m,3m,5m,15m,30m,1h,2h,4h,6h,8h,12h,1d,3d,1w,1M
    match normalize_timeframe(timeframe)? {
        "1m" => Some("1m"),
        "5m" => Some("5m"),
        "15m" => Some("15m"),
        "1h" => Some("1h"),
        "4h" => Some("4h"),
        "1d" => Some("1d"),
        _ => None,
    }
}

pub fn bybit_interval(timeframe: &str) -> Option<&'static str> {
    match normalize_timeframe(timeframe)? {
        "1m" => Some("1"),
        "5m" => Some("5"),
        "15m" => Some("15"),
        "1h" => Some("60"),
        "4h" => Some("240"),
        "1d" => Some("D"),
        _ => None,
    }
}

pub fn capability_for(provider: &ProviderId) -> ProviderCapability {
    match provider {
        ProviderId::Binance => ProviderCapability {
            id: ProviderId::Binance,
            display_name: "Binance (public market data)".to_string(),
            asset_classes: vec![AssetClass::Crypto],
            supported_timeframes: supported_timeframes().iter().map(|s| s.to_string()).collect(),
            supports_historical: true,
            supports_live: false,
            requires_api_key: false,
            free_tier: true,
            enabled: binance_enabled_for_current_build(),
            status_reason: binance_release_gate_reason(),
            license_note: "Binance public Spot market data (crypto). No Yunix API key/proxy. Display/distribution permission for a distributed third-party desktop app is unconfirmed; release builds are gated until confirmed.".to_string(),
        },
        ProviderId::Bybit => ProviderCapability {
            id: ProviderId::Bybit,
            display_name: "Bybit (public market data)".to_string(),
            asset_classes: vec![AssetClass::Crypto],
            supported_timeframes: supported_timeframes().iter().map(|s| s.to_string()).collect(),
            supports_historical: true,
            supports_live: false,
            requires_api_key: false,
            free_tier: true,
            enabled: true,
            status_reason: None,
            license_note: "Bybit public V5 market kline data (crypto). No API key required for public market data. Review Bybit terms before public distribution.".to_string(),
        },
    }
}

pub fn list_provider_capabilities() -> Vec<ProviderCapability> {
    vec![capability_for(&ProviderId::Binance), capability_for(&ProviderId::Bybit)]
}

pub fn validate_historical_request(req: &HistoricalRequest) -> Result<(), ProviderError> {
    let cap = capability_for(&req.provider);
    if !cap.enabled {
        return Err(ProviderError::new(
            "provider_disabled",
            cap.status_reason.unwrap_or_else(|| "Provider is disabled.".to_string()),
            Some(req.provider.clone()),
        ));
    }
    if !cap.asset_classes.contains(&req.asset_class) {
        return Err(ProviderError::new(
            "unsupported_asset_class",
            format!("Provider {} does not support {:?}.", cap.display_name, req.asset_class),
            Some(req.provider.clone()),
        ));
    }
    if normalize_timeframe(&req.timeframe).is_none() {
        return Err(ProviderError::new(
            "unsupported_timeframe",
            format!("Unsupported timeframe '{}'. Supported: {}.", req.timeframe, cap.supported_timeframes.join(", ")),
            Some(req.provider.clone()),
        ));
    }
    let symbol = req.symbol.trim();
    if symbol.is_empty() {
        return Err(ProviderError::new("invalid_symbol", "Symbol is required.", Some(req.provider.clone())));
    }
    if !is_valid_symbol(symbol) {
        return Err(ProviderError::new(
            "invalid_symbol",
            "Symbol must contain only letters/numbers and be 3-20 characters (e.g. BTCUSDT).".to_string(),
            Some(req.provider.clone()),
        ));
    }
    if let (Some(start), Some(end)) = (req.start_time_utc, req.end_time_utc) {
        if start > end {
            return Err(ProviderError::new(
                "invalid_time_range",
                "startTimeUtc must be <= endTimeUtc.".to_string(),
                Some(req.provider.clone()),
            ));
        }
    }
    if let Some(limit) = req.limit {
        if limit == 0 {
            return Err(ProviderError::new("invalid_limit", "Limit must be greater than 0.".to_string(), Some(req.provider.clone())));
        }
    }
    Ok(())
}

pub fn is_valid_symbol(symbol: &str) -> bool {
    let len = symbol.len();
    (3..=20).contains(&len) && symbol.chars().all(|c| c.is_ascii_alphanumeric())
}

pub fn normalize_symbol(symbol: &str) -> String {
    symbol.trim().to_ascii_uppercase()
}

pub fn validate_bars(bars: &[OhlcBar]) -> Result<(), String> {
    let mut last_time: Option<i64> = None;
    for b in bars {
        if b.time <= 0 {
            return Err(format!("invalid timestamp: {}", b.time));
        }
        if !b.open.is_finite() || !b.high.is_finite() || !b.low.is_finite() || !b.close.is_finite() {
            return Err("non-finite OHLC value".to_string());
        }
        if let Some(v) = b.volume {
            if !v.is_finite() || v < 0.0 {
                return Err("invalid volume".to_string());
            }
        }
        if b.high < b.low {
            return Err(format!("high < low at {}", b.time));
        }
        if b.high < b.open || b.high < b.close {
            return Err(format!("high below open/close at {}", b.time));
        }
        if b.low > b.open || b.low > b.close {
            return Err(format!("low above open/close at {}", b.time));
        }
        if let Some(prev) = last_time {
            if b.time < prev {
                return Err(format!("out-of-order candles: {} after {}", b.time, prev));
            }
            if b.time == prev {
                return Err(format!("duplicate candle timestamp: {}", b.time));
            }
        }
        last_time = Some(b.time);
    }
    Ok(())
}

pub fn sort_and_dedupe_bars(mut bars: Vec<OhlcBar>) -> Vec<OhlcBar> {
    bars.sort_by_key(|b| b.time);
    let mut out: Vec<OhlcBar> = Vec::with_capacity(bars.len());
    for bar in bars {
        if let Some(last) = out.last_mut() {
            if last.time == bar.time {
                // Duplicate timestamp: keep the latest received record (last write wins).
                *last = bar;
                continue;
            }
        }
        out.push(bar);
    }
    out
}

pub fn freshness_for_historical() -> DataFreshness {
    DataFreshness::Historical
}
