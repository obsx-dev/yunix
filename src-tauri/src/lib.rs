pub mod market;
pub mod storage;

use storage::LocalStorage;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let base = app.path().app_data_dir()?;
            std::fs::create_dir_all(&base)?;
            app.manage(LocalStorage::new(base));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            storage::load_data,
            storage::save_data,
            market::commands::market_list_providers,
            market::commands::market_fetch_historical
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
