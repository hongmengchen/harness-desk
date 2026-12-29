#![cfg(windows)]
// Real WebView2 and the packaged HTML on two origins. No real services,
// updater, tray, profile, network or external windows are started by this test.
#[path = "../src/monitor.rs"]
mod monitor;
use serde_json::{json, Value};
use std::{path::PathBuf, time::Duration};
use tauri::{AppHandle, Manager, WebviewWindow};

#[tauri::command]
fn hd_state(window: WebviewWindow) -> Value {
    // Desk ships ZIPs in resources/packages. Load the exact UI directory
    // that pack.cjs archived and audit.cjs compares to the standalone app.
    let desk = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let dir = desk
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .join("skill-stats/v2/out/package/ui");
    assert!(dir.join("index.html").is_file());
    assert!(dir.join("bridge-v2.js").is_file());
    window
        .asset_protocol_scope()
        .allow_directory(&dir, true)
        .unwrap();
    json!({"settings":{"theme":"system","pet":false,"autostart":false},"home":"",
 "plugins":[{"id":"skill-stats","name":"Skill Stats","enabled":true,"locked":false,"version":"2.0.0-beta.2","builtin":false,
 "gui":dir.join("index.html"),"contributes":{"label":"技能统计"},"permissions":[]}]})
}
#[tauri::command]
fn hd_catalog() -> Value {
    json!([])
}
#[tauri::command]
fn hd_linked() -> Value {
    Value::Null
}
#[tauri::command]
fn trace(note: String) {
    println!("webview: {note}")
}
#[tauri::command]
fn hd_call(app: AppHandle, id: String, method: String, args: Vec<Value>) -> Value {
    assert_eq!(id, "skill-stats");
    println!("native {method}");
    match method.as_str() {
        "LoadSettings" => json!({"Theme":"system","Codex":"","Claude":"","Antigravity":""}),
        "Scan" => json!({"Failed":0,"Sessions":1}),
        "GetStats" => {
            json!({"Total":1,"Days":1,"Ranks":[{"Skill":"fixture","Count":1,"Last":"2026-01-01T00:00:00Z","Sessions":1,"Codex":1,"Claude":0,"Antigravity":0}]})
        }
        "GetHistory" => {
            if args[1] == "fixture" {
                let main = app.get_webview_window("main").unwrap();
                main.eval(r#"
                    window.__TAURI__.core.invoke('monitor_record', {id:'harness-local',status:'service-error'})
                      .then(()=>window.__TAURI__.core.invoke('test_activity'))
                      .catch(()=>window.__TAURI__.core.invoke('trace',{note:'activity setup failed'}))
                "#).unwrap();
            }
            json!([])
        }
        _ => Value::Null,
    }
}
#[test]
#[ignore = "requires staged HD and a Windows WebView2 runtime"]
fn hidden_stats_frame_and_activity_window() {
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    let root = test_profile();
    std::fs::create_dir(&root).unwrap();
    let app = tauri::Builder::default()
        .any_thread()
        .manage(monitor::Feed::default())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(monitor::guard(tauri::generate_handler![
            hd_state, hd_catalog, hd_call, hd_linked, trace, test_activity
        ]))
        .setup(move |app| {
            let w=tauri::WebviewWindowBuilder::new(
                app, "main", tauri::WebviewUrl::App("index.html".into())
            )
            .data_directory(root)
            .visible(false)
            .focused(false)
            .skip_taskbar(true)
            .initialization_script(r#"if(window===window.top){
 const report=note=>window.__TAURI__?.core.invoke('trace',{note})
 addEventListener('error',e=>report(e.message||'error'))
 addEventListener('securitypolicyviolation',e=>report(e.violatedDirective))
 setTimeout(()=>report(document.body.innerText.slice(0,120)+' / '+document.querySelector('iframe')?.src?.split('/').at(-1)),4500)
 }"#)
            .build()?;
            assert!(!w.is_visible()?);
            let a = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_secs(25));
                a.exit(2);
            });
            Ok(())
        })
        .build(context)
        .unwrap();
    assert_eq!(
        app.run_return(|_, _| {}),
        0,
        "Stats or activity round trip did not complete"
    )
}

// Never call monitor_open here, because it would show and focus the window.
// Use the actual monitor commands and bundled UI inside another hidden WebView.
fn test_profile() -> PathBuf {
    std::env::temp_dir().join(format!("hd-wv2-test-{}", std::process::id()))
}

#[tauri::command]
async fn test_activity(window: WebviewWindow) -> Result<(), String> {
    assert_eq!(window.label(), "main");
    let side=tauri::WebviewWindowBuilder::new(
        window.app_handle(), "activity", tauri::WebviewUrl::App("index.html?activity=1".into()),
    )
    .data_directory(test_profile())
    .inner_size(316.,408.)
    .visible(false)
    .focused(false)
    .skip_taskbar(true)
    .disable_drag_drop_handler()
    .initialization_script(r#"
if (window === window.top) {
  addEventListener('DOMContentLoaded', async () => {
    const invoke = window.__TAURI__.core.invoke
    const denied = async (name, args) => {
      try { await invoke(name,args) } catch (error) { return String(error).includes('此窗口无权操作') }
      return false
    }
    try {
      if (!await denied('hd_state') ||
          !await denied('monitor_record',{id:'harness-local',status:'clear'})) {
        document.title='test-denial-failed'
        return
      }
      const rows=await invoke('monitor_read')
      if(rows.length!==1 || Object.keys(rows[0]).sort().join(',')!=='at,id,status' ||
         rows[0].id!=='harness-local' || rows[0].status!=='service-error' || !(rows[0].at>0)) {
        document.title='test-payload-failed'
        return
      }
      const observer=new MutationObserver(check)
      observer.observe(document.body,{childList:true,subtree:true})
      function check(){
        const row=document.querySelector('.hd-signal')
        if(!row) return
        observer.disconnect()
        document.title=row.textContent.includes('本地服务') &&
          row.textContent.includes('服务异常') && row.querySelector('time')?.textContent
          ? 'test-activity-ready' : 'test-render-failed'
      }
      check()
    } catch { document.title='test-read-failed' }
  },{once:true})
}"#)
    .on_document_title_changed(|webview, title|{
        if title.starts_with("test-") {
            println!("activity: {title}");
            assert!(!webview.is_visible().unwrap());
            webview.app_handle().exit(if title=="test-activity-ready" {0} else {3});
        }
    })
    .build().map_err(|e|e.to_string())?;
    assert!(!side.is_visible().map_err(|e| e.to_string())?);
    Ok(())
}
