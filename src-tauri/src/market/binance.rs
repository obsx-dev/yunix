use crate::market::provider::{
    binance_interval, freshness_for_historical, normalize_symbol, normalize_timeframe,
    sort_and_dedupe_bars, validate_bars, validate_historical_request,
};
use crate::market::types::{
    HistoricalRequest, HistoricalSeries, OhlcBar, ProviderError, ProviderId, RateLimitState,
};
use reqwest::StatusCode;
use std::time::{SystemTime, UNIX_EPOCH};

pub const BINANCE_KLINES_URL: &str = "https://data-api.binance.vision/api/v3/klines";
const MAX_LIMIT: u32 = 1000;
const DEFAULT_LIMIT: u32 = 500;

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn parse_retry_after_ms(headers: &reqwest::header::HeaderMap) -> Option<u64> {
    let value = headers.get("retry-after")?.to_str().ok()?.trim();
    // Binance/HTTP Retry-After is seconds.
    let secs: u64 = value.parse().ok()?;
    Some(secs.saturating_mul(1000))
}

fn parse_f64_field(v: &serde_json::Value, field: &str, index: usize) -> Result<f64, ProviderError> {
    let raw = v.get(index).ok_or_else(|| {
        ProviderError::new("malformed_data", format!("Missing kline field {field} at index {index}"), Some(ProviderId::Binance))
    })?;
    let s = raw.as_str().ok_or_else(|| {
        ProviderError::new("malformed_data", format!("Kline field {field} must be a string"), Some(ProviderId::Binance))
    })?;
    let n: f64 = s.parse().map_err(|_| {
        ProviderError::new("malformed_data", format!("Kline field {field} is not a valid number"), Some(ProviderId::Binance))
    })?;
    if !n.is_finite() {
        return Err(ProviderError::new("malformed_data", format!("Kline field {field} is not finite"), Some(ProviderId::Binance)));
    }
    Ok(n)
}

fn parse_i64_field(v: &serde_json::Value, field: &str, index: usize) -> Result<i64, ProviderError> {
    let raw = v.get(index).ok_or_else(|| {
        ProviderError::new("malformed_data", format!("Missing kline field {field} at index {index}"), Some(ProviderId::Binance))
    })?;
    let n = raw.as_i64().ok_or_else(|| {
        ProviderError::new("malformed_data", format!("Kline field {field} must be an integer"), Some(ProviderId::Binance))
    })?;
    Ok(n)
}

fn parse_kline_row(row: &serde_json::Value) -> Result<OhlcBar, ProviderError> {
    let arr = row.as_array().ok_or_else(|| {
        ProviderError::new("malformed_data", "Kline row must be an array".to_string(), Some(ProviderId::Binance))
    })?;
    if arr.len() < 6 {
        return Err(ProviderError::new(
            "malformed_data",
            format!("Kline row has {} fields, expected at least 6", arr.len()),
            Some(ProviderId::Binance),
        ));
    }
    let open_time_ms = parse_i64_field(row, "open_time", 0)?;
    if open_time_ms < 0 {
        return Err(ProviderError::new("malformed_data", "open_time must be non-negative".to_string(), Some(ProviderId::Binance)));
    }
    let open = parse_f64_field(row, "open", 1)?;
    let high = parse_f64_field(row, "high", 2)?;
    let low = parse_f64_field(row, "low", 3)?;
    let close = parse_f64_field(row, "close", 4)?;
    let volume = parse_f64_field(row, "volume", 5)?;
    if volume < 0.0 {
        return Err(ProviderError::new("malformed_data", "volume must be non-negative".to_string(), Some(ProviderId::Binance)));
    }
    let time = open_time_ms / 1000;
    let bar = OhlcBar {
        time,
        open,
        high,
        low,
        close,
        volume: Some(volume),
    };
    // Basic OHLC sanity
    if bar.high < bar.low || bar.high < bar.open || bar.high < bar.close || bar.low > bar.open || bar.low > bar.close {
        return Err(ProviderError::new(
            "malformed_data",
            format!("Invalid OHLC relationship at timestamp {time}"),
            Some(ProviderId::Binance),
        ));
    }
    Ok(bar)
}

pub fn parse_klines_response(body: &str) -> Result<Vec<OhlcBar>, ProviderError> {
    let value: serde_json::Value = serde_json::from_str(body).map_err(|e| {
        ProviderError::new("malformed_data", format!("Invalid JSON response: {e}"), Some(ProviderId::Binance))
    })?;
    let rows = value.as_array().ok_or_else(|| {
        // Binance error payloads are objects; surface a clean error.
        if let Some(msg) = value.get("msg").and_then(|m| m.as_str()) {
            let code = value.get("code").and_then(|c| c.as_i64()).unwrap_or_default();
            return ProviderError::new("provider_error", format!("Binance error {code}: {msg}"), Some(ProviderId::Binance));
        }
        ProviderError::new("malformed_data", "Expected JSON array of klines".to_string(), Some(ProviderId::Binance))
    })?;

    let mut bars = Vec::with_capacity(rows.len());
    for row in rows {
        bars.push(parse_kline_row(row)?);
    }
    let bars = sort_and_dedupe_bars(bars);
    validate_bars(&bars).map_err(|e| ProviderError::new("malformed_data", e, Some(ProviderId::Binance)))?;
    Ok(bars)
}

async fn fetch_klines_page(
    client: &reqwest::Client,
    base_url: &str,
    symbol: &str,
    interval: &str,
    start_ms: Option<i64>,
    end_ms: Option<i64>,
    limit: u32,
) -> Result<Vec<OhlcBar>, ProviderError> {
    let mut query: Vec<(String, String)> = vec![
        ("symbol".to_string(), symbol.to_string()),
        ("interval".to_string(), interval.to_string()),
        ("limit".to_string(), limit.to_string()),
    ];
    if let Some(s) = start_ms {
        query.push(("startTime".to_string(), s.to_string()));
    }
    if let Some(e) = end_ms {
        query.push(("endTime".to_string(), e.to_string()));
    }

    let resp = client
        .get(base_url)
        .query(&query)
        .send()
        .await
        .map_err(|e| map_reqwest_error(e))?;

    let status = resp.status();
    let headers = resp.headers().clone();
    let body = resp.text().await.map_err(|e| {
        ProviderError::new("network_error", format!("Failed to read Binance response: {e}"), Some(ProviderId::Binance))
    })?;

    if status == StatusCode::TOO_MANY_REQUESTS || status.as_u16() == 418 {
        let retry_after_ms = parse_retry_after_ms(&headers);
        let code = if status.as_u16() == 418 { "ip_banned" } else { "rate_limited" };
        let msg = if status.as_u16() == 418 {
            "Binance rate limit/IP ban response (HTTP 418). Back off before retrying.".to_string()
        } else {
            "Binance rate limit exceeded (HTTP 429). Back off before retrying.".to_string()
        };
        return Err(ProviderError::new(code, msg, Some(ProviderId::Binance)).with_retry_after(retry_after_ms));
    }

    if !status.is_success() {
        // Try to surface Binance JSON error message without leaking internals.
        let detail = serde_json::from_str::<serde_json::Value>(&body)
            .ok()
            .and_then(|v| v.get("msg").and_then(|m| m.as_str()).map(|s| s.to_string()));
        let msg = match detail {
            Some(d) => format!("Binance HTTP {}: {}", status.as_u16(), d),
            None => format!("Binance HTTP {}.", status.as_u16()),
        };
        let code = if status.as_u16() == 400 { "invalid_request" } else { "provider_http_error" };
        return Err(ProviderError::new(code, msg, Some(ProviderId::Binance)));
    }

    parse_klines_response(&body)
}

fn map_reqwest_error(e: reqwest::Error) -> ProviderError {
    if e.is_timeout() {
        return ProviderError::new("network_timeout", "Binance request timed out.".to_string(), Some(ProviderId::Binance));
    }
    if e.is_connect() {
        return ProviderError::new("network_error", "Could not connect to Binance market data endpoint.".to_string(), Some(ProviderId::Binance));
    }
    ProviderError::new("network_error", format!("Binance request failed: {e}"), Some(ProviderId::Binance))
}

fn interval_ms(interval: &str) -> Option<i64> {
    match interval {
        "1m" => Some(60_000),
        "5m" => Some(5 * 60_000),
        "15m" => Some(15 * 60_000),
        "1h" => Some(60 * 60_000),
        "4h" => Some(4 * 60 * 60_000),
        "1d" => Some(24 * 60 * 60_000),
        _ => None,
    }
}

pub async fn fetch_historical(req: HistoricalRequest) -> Result<HistoricalSeries, ProviderError> {
    fetch_historical_with_base_url(req, BINANCE_KLINES_URL).await
}

pub async fn fetch_historical_with_base_url(
    req: HistoricalRequest,
    base_url: &str,
) -> Result<HistoricalSeries, ProviderError> {
    validate_historical_request(&req)?;

    let symbol = normalize_symbol(&req.symbol);
    let timeframe = req.timeframe.trim().to_string();
    let interval = binance_interval(&timeframe).ok_or_else(|| {
        ProviderError::new(
            "unsupported_timeframe",
            format!("Unsupported timeframe '{timeframe}'"),
            Some(ProviderId::Binance),
        )
    })?;
    let limit = req.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .user_agent("YunixDesktop/0.1")
        .build()
        .map_err(|e| {
            ProviderError::new(
                "network_error",
                format!("Failed to create HTTP client: {e}"),
                Some(ProviderId::Binance),
            )
        })?;

    let mut all: Vec<OhlcBar> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();
    let rate_limit: Option<RateLimitState> = None;

    let start_ms = req.start_time_utc.map(|s| s.saturating_mul(1000));
    let end_ms = req.end_time_utc.map(|s| s.saturating_mul(1000));

    // If no explicit range is provided, single request is enough.
    if start_ms.is_none() && end_ms.is_none() {
        let bars = fetch_klines_page(&client, base_url, &symbol, interval, None, None, limit).await?;
        all = bars;
    } else {
        let step = interval_ms(interval).ok_or_else(|| {
            ProviderError::new(
                "unsupported_timeframe",
                format!("Unsupported interval '{interval}'"),
                Some(ProviderId::Binance),
            )
        })?;
        let mut cursor = start_ms.unwrap_or(0);
        let end_bound = end_ms.unwrap_or_else(|| now_ms());
        let mut page_count = 0u32;
        // Safety cap to avoid runaway loops.
        let max_pages = 20u32;
        while cursor <= end_bound && page_count < max_pages {
            let bars = fetch_klines_page(
                &client,
                base_url,
                &symbol,
                interval,
                Some(cursor),
                Some(end_bound),
                MAX_LIMIT,
            )
            .await?;
            let count = bars.len();
            if count == 0 {
                break;
            }
            let last_time_ms = bars
                .last()
                .map(|b| b.time.saturating_mul(1000))
                .unwrap_or(cursor);
            all.extend(bars);
            page_count += 1;
            if count < MAX_LIMIT as usize {
                break;
            }
            let next = last_time_ms.saturating_add(step);
            if next <= cursor {
                break;
            }
            cursor = next;
        }
        if page_count >= max_pages {
            warnings.push(
                "Result was truncated at the pagination safety limit; narrow the time range."
                    .to_string(),
            );
        }
        // Respect caller limit as a final cap (most recent bars).
        if req.limit.is_some() && all.len() > limit as usize {
            let start = all.len() - limit as usize;
            all = all[start..].to_vec();
        }
    }

    let mut bars = sort_and_dedupe_bars(all);
    // Final validation and ordering/timestamp checks.
    validate_bars(&bars).map_err(|e| ProviderError::new("malformed_data", e, Some(ProviderId::Binance)))?;

    // If user gave an explicit limit and no range, Binance already honored it; keep deterministic.
    if req.start_time_utc.is_none() && req.end_time_utc.is_none() && bars.len() > limit as usize {
        let start = bars.len() - limit as usize;
        bars = bars[start..].to_vec();
    }

    if bars.is_empty() {
        warnings.push("No candles returned for the requested symbol/timeframe.".to_string());
    }

    let normalized_timeframe = normalize_timeframe(&timeframe).unwrap_or(interval).to_string();

    Ok(HistoricalSeries {
        provider: ProviderId::Binance,
        symbol,
        timeframe: normalized_timeframe,
        freshness: freshness_for_historical(),
        source_label: "Binance public market data (data-api.binance.vision)".to_string(),
        bars,
        fetched_at_ms: now_ms(),
        warnings,
        rate_limit,
    })
}
