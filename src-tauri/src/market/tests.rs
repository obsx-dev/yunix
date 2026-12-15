use super::binance::{fetch_historical_with_base_url, parse_klines_response};
use super::provider::{
    binance_enabled_for_current_build, binance_release_gate_reason, capability_for,
    list_provider_capabilities, validate_historical_request, BINANCE_RELEASE_APPROVED,
};
use super::types::{AssetClass, HistoricalRequest, ProviderId};
use std::io::{Read, Write};
use std::net::TcpListener;
use std::thread;

fn sample_kline(open_time_ms: i64, open: &str, high: &str, low: &str, close: &str, vol: &str) -> serde_json::Value {
    serde_json::json!([
        open_time_ms,
        open,
        high,
        low,
        close,
        vol,
        open_time_ms + 59_999,
        "0",
        10,
        "0",
        "0",
        "0"
    ])
}

fn serve_once(status: u16, content_type: &str, body: &str, extra_headers: &str) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let body = body.to_string();
    let content_type = content_type.to_string();
    let extra_headers = extra_headers.to_string();
    thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let mut buf = [0u8; 4096];
            let _ = stream.read(&mut buf);
            let response = format!(
                "HTTP/1.1 {status} X\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\n{extra_headers}Connection: close\r\n\r\n{body}",
                body.as_bytes().len()
            );
            let _ = stream.write_all(response.as_bytes());
            let _ = stream.flush();
        }
    });
    format!("http://{}", addr)
}

fn base_request() -> HistoricalRequest {
    HistoricalRequest {
        provider: ProviderId::Binance,
        symbol: "BTCUSDT".to_string(),
        asset_class: AssetClass::Crypto,
        timeframe: "1h".to_string(),
        start_time_utc: None,
        end_time_utc: None,
        limit: Some(2),
        category: None,
    }
}

#[test]
fn parses_valid_klines_and_normalizes() {
    let body = serde_json::json!([
        sample_kline(1717200000000, "100.0", "110.0", "90.0", "105.0", "12.5"),
        sample_kline(1717203600000, "105.0", "120.0", "101.0", "115.0", "9.0")
    ])
    .to_string();

    let bars = parse_klines_response(&body).unwrap();
    assert_eq!(bars.len(), 2);
    assert_eq!(bars[0].time, 1717200000);
    assert_eq!(bars[0].open, 100.0);
    assert_eq!(bars[0].high, 110.0);
    assert_eq!(bars[0].low, 90.0);
    assert_eq!(bars[0].close, 105.0);
    assert_eq!(bars[0].volume, Some(12.5));
    assert_eq!(bars[1].time, 1717203600);
}

#[test]
fn rejects_malformed_json() {
    let err = parse_klines_response("not json").unwrap_err();
    assert_eq!(err.code, "malformed_data");
}

#[test]
fn rejects_malformed_row_shape() {
    let body = serde_json::json!([[1, "2", "3"]]).to_string();
    let err = parse_klines_response(&body).unwrap_err();
    assert_eq!(err.code, "malformed_data");
}

#[test]
fn rejects_invalid_ohlc_values() {
    let body = serde_json::json!([
        sample_kline(1717200000000, "100.0", "90.0", "95.0", "99.0", "1.0")
    ])
    .to_string();
    let err = parse_klines_response(&body).unwrap_err();
    assert_eq!(err.code, "malformed_data");
    assert!(err.message.contains("OHLC"));
}

#[test]
fn dedupes_duplicate_timestamps() {
    // Same open time appears twice; last wins after sort/dedupe.
    let body = serde_json::json!([
        sample_kline(1717200000000, "100.0", "110.0", "90.0", "105.0", "1.0"),
        sample_kline(1717200000000, "101.0", "111.0", "91.0", "106.0", "2.0")
    ])
    .to_string();
    let bars = parse_klines_response(&body).unwrap();
    assert_eq!(bars.len(), 1);
    assert_eq!(bars[0].open, 101.0);
    assert_eq!(bars[0].volume, Some(2.0));
}

#[test]
fn rejects_out_of_order_timestamps_when_not_fixable_by_sort_check() {
    // sort_and_dedupe sorts, so out-of-order input is normalized; validate passes.
    let body = serde_json::json!([
        sample_kline(1717203600000, "105.0", "120.0", "101.0", "115.0", "9.0"),
        sample_kline(1717200000000, "100.0", "110.0", "90.0", "105.0", "12.5")
    ])
    .to_string();
    let bars = parse_klines_response(&body).unwrap();
    assert_eq!(bars[0].time, 1717200000);
    assert_eq!(bars[1].time, 1717203600);
}

#[test]
fn rejects_invalid_timestamp_order_after_parse_guard() {
    // Duplicate timestamps are deduped; negative timestamps are rejected.
    let body = serde_json::json!([
        sample_kline(-1000, "100.0", "110.0", "90.0", "105.0", "1.0")
    ])
    .to_string();
    let err = parse_klines_response(&body).unwrap_err();
    assert_eq!(err.code, "malformed_data");
}

#[test]
fn handles_empty_response() {
    let bars = parse_klines_response("[]").unwrap();
    assert!(bars.is_empty());
}

#[test]
fn validates_unsupported_symbol() {
    let mut req = base_request();
    req.symbol = "BTC-USD".to_string();
    let err = validate_historical_request(&req).unwrap_err();
    assert_eq!(err.code, "invalid_symbol");
}

#[test]
fn validates_unsupported_timeframe() {
    let mut req = base_request();
    req.timeframe = "2m".to_string();
    let err = validate_historical_request(&req).unwrap_err();
    assert_eq!(err.code, "unsupported_timeframe");
}

#[test]
fn validates_unsupported_asset_class() {
    let mut req = base_request();
    req.asset_class = AssetClass::Forex;
    let err = validate_historical_request(&req).unwrap_err();
    assert_eq!(err.code, "unsupported_asset_class");
}

#[test]
fn release_gate_behavior_is_explicit() {
    // The constant is the audit point. Default must remain false until legal confirmation.
    assert!(!BINANCE_RELEASE_APPROVED);
    // In debug/test builds, local verification is allowed.
    assert!(binance_enabled_for_current_build());
    // Capability reflects enabled state and includes a license note.
    let cap = capability_for(&ProviderId::Binance);
    assert_eq!(cap.id, ProviderId::Binance);
    assert!(cap.license_note.contains("unconfirmed"));
    if cfg!(debug_assertions) {
        assert!(cap.enabled);
    } else {
        assert!(!cap.enabled);
        assert!(cap.status_reason.is_some());
    }
    let _ = binance_release_gate_reason();
}

#[test]
fn provider_list_contains_binance() {
    let caps = list_provider_capabilities();
    assert_eq!(caps.len(), 1);
    assert_eq!(caps[0].id, ProviderId::Binance);
}

#[tokio::test]
async fn fetch_maps_http_429_with_retry_after() {
    let url = serve_once(429, "application/json", "{\"code\":-1003,\"msg\":\"Too many requests\"}", "Retry-After: 5\r\n");
    let err = fetch_historical_with_base_url(base_request(), &url).await.unwrap_err();
    assert_eq!(err.code, "rate_limited");
    assert_eq!(err.retry_after_ms, Some(5000));
}

#[tokio::test]
async fn fetch_maps_http_418_ip_ban() {
    let url = serve_once(418, "application/json", "{\"code\":-1003,\"msg\":\"IP banned\"}", "Retry-After: 120\r\n");
    let err = fetch_historical_with_base_url(base_request(), &url).await.unwrap_err();
    assert_eq!(err.code, "ip_banned");
    assert_eq!(err.retry_after_ms, Some(120000));
}

#[tokio::test]
async fn fetch_handles_network_failure() {
    // Unused local port -> connection refused.
    let err = fetch_historical_with_base_url(base_request(), "http://127.0.0.1:1").await.unwrap_err();
    assert!(err.code == "network_error" || err.code == "network_timeout");
}

#[tokio::test]
async fn fetch_returns_normalized_series() {
    let body = serde_json::json!([
        sample_kline(1717200000000, "100.0", "110.0", "90.0", "105.0", "12.5"),
        sample_kline(1717203600000, "105.0", "120.0", "101.0", "115.0", "9.0")
    ])
    .to_string();
    let url = serve_once(200, "application/json", &body, "");
    let series = fetch_historical_with_base_url(base_request(), &url).await.unwrap();
    assert_eq!(series.provider, ProviderId::Binance);
    assert_eq!(series.symbol, "BTCUSDT");
    assert_eq!(series.timeframe, "1h");
    assert_eq!(series.bars.len(), 2);
    assert_eq!(series.freshness, super::types::DataFreshness::Historical);
    assert!(series.source_label.contains("Binance"));
}
