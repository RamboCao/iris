mod ai_proxy;
mod raw_decoder;
mod store;
mod timelapse;

use ai_proxy::{
    execute_ai_http, execute_ai_image_edit, AiHttpRequest, AiHttpResponse, AiImageEditHttpRequest,
};
use raw_decoder::{decode_cached_preview, file_to_data_url, scan_directory, ScannedPhoto};
use std::path::Path;
use store::{load_folder_edits, save_photo_edit, PersistedPhotoEdit};
use timelapse::{
    synthesize_timelapse_from_frames, synthesize_timelapse_video, TimelapseFramesRequest,
    TimelapseFramesResult, TimelapseSynthRequest, TimelapseSynthResult,
};

#[tauri::command]
fn scan_folder(dir_path: String) -> Result<Vec<ScannedPhoto>, String> {
    scan_directory(&dir_path)
}

#[tauri::command]
fn decode_preview(file_path: String, max_edge: Option<u32>) -> Result<String, String> {
    let preview = decode_cached_preview(Path::new(&file_path), max_edge.unwrap_or(1600))?;
    file_to_data_url(&preview)
}

#[tauri::command]
fn persist_photo_edit(edit: PersistedPhotoEdit) -> Result<(), String> {
    save_photo_edit(&edit)
}

#[tauri::command]
fn get_folder_edits(folder_path: String) -> Result<Vec<PersistedPhotoEdit>, String> {
    load_folder_edits(&folder_path)
}

#[tauri::command]
fn synthesize_timelapse(req: TimelapseSynthRequest) -> Result<TimelapseSynthResult, String> {
    synthesize_timelapse_video(req)
}

#[tauri::command]
fn synthesize_timelapse_frames(req: TimelapseFramesRequest) -> Result<TimelapseFramesResult, String> {
    synthesize_timelapse_from_frames(req)
}

#[tauri::command]
async fn ai_http_request(req: AiHttpRequest) -> Result<AiHttpResponse, String> {
    tauri::async_runtime::spawn_blocking(move || execute_ai_http(req))
        .await
        .map_err(|e| format!("后台网络任务异常: {e}"))?
}

#[tauri::command]
async fn ai_image_edit_request(req: AiImageEditHttpRequest) -> Result<AiHttpResponse, String> {
    tauri::async_runtime::spawn_blocking(move || execute_ai_image_edit(req))
        .await
        .map_err(|e| format!("后台图像编辑任务异常: {e}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            scan_folder,
            decode_preview,
            persist_photo_edit,
            get_folder_edits,
            synthesize_timelapse,
            synthesize_timelapse_frames,
            ai_http_request,
            ai_image_edit_request
        ])
        .run(tauri::generate_context!())
        .expect("error while running Iris desktop application");
}
