use crate::market::provider::{
    bybit_interval, freshness_for_historical, normalize_symbol, sort_and_dedupe_bars, validate_bars,
    validate_historical_request,
};
use crate::market::types::{
    HistoricalRequest, HistoricalSeries, OhlcBar, ProviderError, ProviderId,
};
use reqwest::StatusCode;
use std::time::{SystemTime, UNIX_EPOCH};

pub const BYBIT_KLINES_URL: &str = "https://api.bybit.com/v5/market/kline";
const MAX_LIMIT: u32 = 1000;
const DEFAULT_LIMIT: u32 = 200;

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn parse_f64(s: &str, field: &str) -> Result<f64, ProviderError> {
    let n: f64 = s.parse().map_err(|_| ProviderError::new("malformed_data", format!("Bybit field {field} is not a valid number"), Some(ProviderId::Bybit)))?;
    if !n.is_finite() { return Err(ProviderError::new("malformed_data", format!("Bybit field {field} is not finite"), Some(ProviderId::Bybit))); }
    Ok(n)
}

fn parse_row(row: &serde_json::Value) -> Result<OhlcBar, ProviderError> {
    let arr = row.as_array().ok_or_else(|| ProviderError::new("malformed_data", "Bybit kline row must be an array".to_string(), Some(ProviderId::Bybit)))?;
    if arr.len() < 6 { return Err(ProviderError::new("malformed_data", "Bybit kline row too short".to_string(), Some(ProviderId::Bybit))); }
    let get = |i: usize, name: &str| -> Result<String, ProviderError> {
        arr.get(i).and_then(|v| v.as_str()).map(|s| s.to_string()).ok_or_else(|| ProviderError::new("malformed_data", format!("Missing Bybit field {name}"), Some(ProviderId::Bybit)))
    };
    let start_ms: i64 = get(0, "start")?.parse().map_err(|_| ProviderError::new("malformed_data", "Invalid Bybit start time".to_string(), Some(ProviderId::Bybit)))?;
    let open = parse_f64(&get(1, "open")?, "open")?;
    let high = parse_f64(&get(2, "high")?, "high")?;
    let low = parse_f64(&get(3, "low")?, "low")?;
    let close = parse_f64(&get(4, "close")?, "close")?;
    let volume = parse_f64(&get(5, "volume")?, "volume")?;
    if volume < 0.0 { return Err(ProviderError::new("malformed_data", "Bybit volume must be non-negative".to_string(), Some(ProviderId::Bybit))); }
    let bar = OhlcBar { time: start_ms / 1000, open, high, low, close, volume: Some(volume) };
    if bar.high < bar.low || bar.high < bar.open || bar.high < bar.close || bar.low > bar.open || bar.low > bar.close {
        return Err(ProviderError::new("malformed_data", format!("Invalid OHLC relationship at {}", bar.time), Some(ProviderId::Bybit)));
    }
    Ok(bar)
}

pub fn parse_klines_response(body: &str) -> Result<Vec<OhlcBar>, ProviderError> {
    let value: serde_json::Value = serde_json::from_str(body).map_err(|e| ProviderError::new("malformed_data", format!("Invalid JSON response: {e}"), Some(ProviderId::Bybit)))?;
    let ret_code = value.get("retCode").and_then(|v| v.as_i64()).unwrap_or(-1);
    if ret_code != 0 {
        let msg = value.get("retMsg").and_then(|v| v.as_str()).unwrap_or("Bybit API error");
        return Err(ProviderError::new("provider_error", format!("Bybit error {ret_code}: {msg}"), Some(ProviderId::Bybit)));
    }
    let list = value.get("result").and_then(|r| r.get("list")).and_then(|l| l.as_array())
        .ok_or_else(|| ProviderError::new("malformed_data", "Bybit response missing result.list".to_string(), Some(ProviderId::Bybit)))?;
    let mut bars = Vec::with_capacity(list.len());
    for row in list { bars.push(parse_row(row)?); }
    let bars = sort_and_dedupe_bars(bars);
    validate_bars(&bars).map_err(|e| ProviderError::new("malformed_data", e, Some(ProviderId::Bybit)))?;
    Ok(bars)
}

async fn fetch_page(client: &reqwest::Client, base_url: &str, category: &str, symbol: &str, interval: &str, start_ms: Option<i64>, end_ms: Option<i64>, limit: u32) -> Result<Vec<OhlcBar>, ProviderError> {
    let mut query: Vec<(String, String)> = vec![
        ("category".to_string(), category.to_string()),
        ("symbol".to_string(), symbol.to_string()),
        ("interval".to_string(), interval.to_string()),
        ("limit".to_string(), limit.to_string()),
    ];
    if let Some(s) = start_ms { query.push(("start".to_string(), s.to_string())); }
    if let Some(e) = end_ms { query.push(("end".to_string(), e.to_string())); }
    let resp = client.get(base_url).query(&query).send().await.map_err(|e| {
        if e.is_timeout() { ProviderError::new("network_timeout", "Bybit request timed out.".to_string(), Some(ProviderId::Bybit)) }
        else if e.is_connect() { ProviderError::new("network_error", "Could not connect to Bybit market data endpoint.".to_string(), Some(ProviderId::Bybit)) }
        else { ProviderError::new("network_error", format!("Bybit request failed: {e}"), Some(ProviderId::Bybit)) }
    })?;
    let status = resp.status();
    let body = resp.text().await.map_err(|e| ProviderError::new("network_error", format!("Failed to read Bybit response: {e}"), Some(ProviderId::Bybit)))?;
    if status == StatusCode::TOO_MANY_REQUESTS { return Err(ProviderError::new("rate_limited", "Bybit rate limit exceeded (HTTP 429).".to_string(), Some(ProviderId::Bybit))); }
    if !status.is_success() { return Err(ProviderError::new("provider_http_error", format!("Bybit HTTP {}.", status.as_u16()), Some(ProviderId::Bybit))); }
    parse_klines_response(&body)
}

fn interval_ms(interval: &str) -> Option<i64> {
    match interval { "1" => Some(60_000), "5" => Some(5*60_000), "15" => Some(15*60_000), "60" => Some(60*60_000), "240" => Some(240*60_000), "D" => Some(24*60*60_000), _ => None }
}

pub async fn fetch_historical(req: HistoricalRequest) -> Result<HistoricalSeries, ProviderError> {
    fetch_historical_with_base_url(req, BYBIT_KLINES_URL).await
}

pub async fn fetch_historical_with_base_url(req: HistoricalRequest, base_url: &str) -> Result<HistoricalSeries, ProviderError> {
    validate_historical_request(&req)?;
    let symbol = normalize_symbol(&req.symbol);
    let timeframe = req.timeframe.trim().to_string();
    let interval = bybit_interval(&timeframe).ok_or_else(|| ProviderError::new("unsupported_timeframe", format!("Unsupported timeframe '{timeframe}'"), Some(ProviderId::Bybit)))?;
    let interval_ms = interval_ms(interval).ok_or_else(|| ProviderError::new("unsupported_timeframe", format!("Unsupported interval '{interval}'"), Some(ProviderId::Bybit)))?;
    let category = req.category.clone().unwrap_or_else(|| "linear".to_string());
    let category = if category == "spot" || category == "linear" || category == "inverse" { category } else { "linear".to_string() };

    let requested_limit = req.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let start_ms = req.start_time_utc.map(|s| s.saturating_mul(1000));
    let end_ms = req.end_time_utc.map(|s| s.saturating_mul(1000));

    let client = reqwest::Client::builder().timeout(std::time::Duration::from_secs(15)).user_agent("YunixDesktop/0.1 (local backtest historical fetch)").build()
        .map_err(|e| ProviderError::new("internal_error", format!("Failed to build HTTP client: {e}"), Some(ProviderId::Bybit)))?;

    let mut all: Vec<OhlcBar> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();

    // Bybit returns newest-first and uses end/start windows. Simple approach: single page when no range; paged backward by end when range.
    if start_ms.is_none() && end_ms.is_none() {
        let mut bars = fetch_page(&client, base_url, &category, &symbol, interval, None, None, requested_limit).await?;
        all.append(&mut bars);
    } else {
        let mut cursor_end = end_ms;
        let mut remaining = requested_limit as usize;
        for _ in 0..10 {
            let page_limit = (remaining.min(MAX_LIMIT as usize)) as u32;
            let mut bars = fetch_page(&client, base_url, &category, &symbol, interval, start_ms, cursor_end, page_limit).await?;
            if bars.is_empty() { break; }
            // Bybit newest-first; normalize sorts ascending.
            let oldest = bars.iter().map(|b| b.time).min().unwrap_or(0);
            all.append(&mut bars);
            if let Some(sms) = start_ms { if oldest * 1000 <= sms { break; } }
            if remaining <= page_limit as usize { break; }
            remaining -= page_limit as usize;
            let next_end = (oldest * 1000) - interval_ms;
            if next_end <= 0 { break; }
            cursor_end = Some(next_end);
            if let Some(s) = start_ms { if cursor_end.unwrap_or(0) < s { break; } }
        }
        if all.len() >= (requested_limit as usize) { warnings.push("Result may be truncated by limit/pagination cap.".to_string()); }
    }

    let mut bars = sort_and_dedupe_bars(all);
    if bars.len() > requested_limit as usize { bars = bars.split_off(bars.len() - requested_limit as usize); }
    validate_bars(&bars).map_err(|e| ProviderError::new("malformed_data", e, Some(ProviderId::Bybit)))?;

    Ok(HistoricalSeries {
        provider: ProviderId::Bybit,
        symbol,
        timeframe,
        freshness: freshness_for_historical(),
        source_label: format!("Bybit public market data (V5 kline, {category})"),
        bars,
        fetched_at_ms: now_ms(),
        warnings,
        rate_limit: None,
    })
}
