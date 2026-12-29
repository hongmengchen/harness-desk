//! The activity window has no event-listen capability and receives no plugin payload.
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{Emitter, Manager, State, WebviewWindow};

const LABEL: &str = "activity";
const MAIN: &str = "main";

#[derive(Default)]
pub struct Feed(Mutex<BTreeMap<String, (String, u64)>>);

fn allowed(id: &str, status: &str) -> bool {
    matches!(
        (id, status),
        ("harness-sessions", "attention" | "waiting" | "clear")
            | ("git-branch-manager", "sync-error" | "clear")
            | ("harness-local", "service-error" | "clear")
            | (
                "argo-token" | "kube-token" | "npm-token",
                "credential" | "clear"
            )
    )
}

fn check(window: &WebviewWindow, label: &str) -> Result<(), String> {
    if window.label() != label {
        return Err("此窗口无权操作".into());
    }
    Ok(())
}

// Enforce this before dispatch to the legacy, PTY and desktop handlers. App
// commands are not restricted by Tauri plugin capability lists by default.
pub fn permitted(label: &str, command: &str) -> bool {
    match (label, command) {
        (LABEL, "monitor_read" | "monitor_focus" | "monitor_pin" | "monitor_close") => true,
        (LABEL, _) => false,
        (MAIN, "monitor_open" | "monitor_record") => true,
        (_, name) => !name.starts_with("monitor_"),
    }
}

#[tauri::command]
async fn monitor_open(window: WebviewWindow) -> Result<(), String> {
    check(&window, MAIN)?;
    let app = window.app_handle();
    if let Some(side) = app.get_webview_window(LABEL) {
        side.unminimize().map_err(|e| e.to_string())?;
        side.show().map_err(|e| e.to_string())?;
        return side.set_focus().map_err(|e| e.to_string());
    }
    let side = tauri::WebviewWindowBuilder::new(
        app,
        LABEL,
        tauri::WebviewUrl::App("index.html?activity=1".into()),
    )
    .title("动态 · Harness Desk")
    .inner_size(316., 408.)
    .min_inner_size(278., 232.)
    .always_on_top(true)
    .disable_drag_drop_handler()
    .focused(false)
    .build()
    .map_err(|e| e.to_string())?;
    if let Ok(Some(display)) = window.current_monitor() {
        let area = display.work_area();
        if let Ok(size) = side.outer_size() {
            let _ = side.set_position(tauri::PhysicalPosition::new(
                area.position.x + area.size.width.saturating_sub(size.width + 16) as i32,
                area.position.y + 16,
            ));
        }
    }
    Ok(())
}

#[tauri::command]
fn monitor_record(
    window: WebviewWindow,
    feed: State<'_, Feed>,
    id: String,
    status: String,
) -> Result<(), String> {
    check(&window, MAIN)?;
    if !allowed(&id, &status) {
        return Err("未知动态".into());
    }
    let mut entries = feed.0.lock().map_err(|_| "动态不可用")?;
    if status == "clear" {
        entries.remove(&id);
    } else {
        let at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        entries.insert(id, (status, at));
    }
    Ok(())
}

#[tauri::command]
fn monitor_read(window: WebviewWindow, feed: State<'_, Feed>) -> Result<Vec<Value>, String> {
    check(&window, LABEL)?;
    let entries = feed.0.lock().map_err(|_| "动态不可用")?;
    Ok(entries
        .iter()
        .map(|(id, (status, at))| json!({"id":id,"status":status,"at":at}))
        .collect())
}

#[tauri::command]
fn monitor_focus(window: WebviewWindow, feed: State<'_, Feed>, id: String) -> Result<(), String> {
    check(&window, LABEL)?;
    if !feed.0.lock().map_err(|_| "动态不可用")?.contains_key(&id) {
        return Err("动态已更新".into());
    }
    let main = window.get_webview_window(MAIN).ok_or("主窗口不可用")?;
    main.unminimize().map_err(|e| e.to_string())?;
    main.show().map_err(|e| e.to_string())?;
    main.set_focus().map_err(|e| e.to_string())?;
    main.emit_to(MAIN, "hd-monitor-focus", id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn monitor_pin(window: WebviewWindow, pinned: bool) -> Result<(), String> {
    check(&window, LABEL)?;
    window.set_always_on_top(pinned).map_err(|e| e.to_string())
}

#[tauri::command]
fn monitor_close(window: WebviewWindow) -> Result<(), String> {
    check(&window, LABEL)?;
    window.close().map_err(|e| e.to_string())
}

/// Apply the same window checks before every host handler, including commands
/// added later. Tests supply isolated host responses behind the same gate.
pub fn guard(
    host: impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static,
) -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    let signals = handlers();
    move |invoke| {
        let command = invoke.message.command();
        if !permitted(invoke.message.webview().label(), command) {
            invoke.resolver.reject("此窗口无权操作");
            true
        } else if command.starts_with("monitor_") {
            signals(invoke)
        } else {
            host(invoke)
        }
    }
}

fn handlers() -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        monitor_open,
        monitor_record,
        monitor_read,
        monitor_pin,
        monitor_focus,
        monitor_close
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn permissions_are_positive_lists() {
        for cmd in [
            "hd_call",
            "hd_route",
            "hd_focus",
            "legacy_apps",
            "pty_open",
            "hd_install",
            "hd_settings",
            "monitor_record",
            "monitor_open",
            "tool_call",
            "future_command",
        ] {
            assert!(!permitted(LABEL, cmd));
        }
        for cmd in [
            "monitor_read",
            "monitor_pin",
            "monitor_focus",
            "monitor_close",
        ] {
            assert!(permitted(LABEL, cmd));
            assert!(!permitted(MAIN, cmd));
            assert!(!permitted("pet", cmd));
        }
        assert!(permitted(MAIN, "monitor_record"));
        assert!(permitted(MAIN, "pty_open"));
        assert!(!permitted("pet", "monitor_open"));
    }
    #[test]
    fn arbitrary_data_never_enters_the_feed() {
        assert!(allowed("harness-local", "service-error"));
        assert!(!allowed("harness-local", "free text"));
        assert!(!allowed("harness-local", "credential"));
        assert!(!allowed("anything", "clear"));
        assert!(!allowed("harness-terminal", "attention"));
    }
}
