#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod legacy;
mod monitor;
mod terminal;
fn main() {
    let pty = terminal::handlers();
    let legacy = legacy::handlers();
    let host = harness_desktop::handlers();
    harness_desktop::builder("harness-desk", terminal::while_idle)
        .manage(hd_pty::TerminalManager::default())
        .manage(monitor::Feed::default())
        .invoke_handler(monitor::guard(move |invoke| {
            let command = invoke.message.command();
            if command.starts_with("pty_") {
                pty(invoke)
            } else if command == "legacy_apps" {
                legacy(invoke)
            } else {
                host(invoke)
            }
        }))
        .run(tauri::generate_context!())
        .expect("无法启动 Harness Desk");
}
