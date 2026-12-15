use crate::market::binance;
use crate::market::provider::list_provider_capabilities;
use crate::market::types::{HistoricalRequest, HistoricalSeries, ProviderCapability, ProviderError};

#[tauri::command]
pub async fn market_list_providers() -> Vec<ProviderCapability> {
    list_provider_capabilities()
}

#[tauri::command]
pub async fn market_fetch_historical(req: HistoricalRequest) -> Result<HistoricalSeries, ProviderError> {
    match req.provider {
        crate::market::types::ProviderId::Binance => binance::fetch_historical(req).await,
        crate::market::types::ProviderId::Bybit => crate::market::bybit::fetch_historical(req).await,
    }
}
