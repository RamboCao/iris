use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Command;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelapseSynthRequest {
    pub frame_dir: String,
    pub output_path: String,
    pub fps: u32,
    pub resolution: String, // "1080p" | "4k"
    pub codec: String,      // "h264_mp4" | "h265_mp4" | "prores_mov"
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelapseSynthResult {
    pub output_path: String,
    pub bytes: u64,
}

/// Invokes local FFmpeg to assemble rendered timelapse frames into H.264/H.265/ProRes video.
pub fn synthesize_timelapse_video(req: TimelapseSynthRequest) -> Result<TimelapseSynthResult, String> {
    let fps = req.fps.clamp(12, 60);
    let (w, h) = if req.resolution == "4k" {
        (3840, 2160)
    } else {
        (1920, 1080)
    };
    let pattern = PathBuf::from(&req.frame_dir).join("frame_%05d.jpg");
    let scale_filter = format!(
        "scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:black"
    );

    let mut args = vec![
        "-y".to_string(),
        "-framerate".to_string(),
        fps.to_string(),
        "-i".to_string(),
        pattern.to_string_lossy().to_string(),
        "-vf".to_string(),
        scale_filter,
    ];

    match req.codec.as_str() {
        "h265_mp4" => args.extend(
            ["-c:v", "libx265", "-crf", "20", "-pix_fmt", "yuv420p", "-tag:v", "hvc1", "-movflags", "+faststart"]
                .iter()
                .map(|s| s.to_string()),
        ),
        "prores_mov" => args.extend(
            ["-c:v", "prores_ks", "-profile:v", "2", "-pix_fmt", "yuv422p10le"]
                .iter()
                .map(|s| s.to_string()),
        ),
        _ => args.extend(
            ["-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart"]
                .iter()
                .map(|s| s.to_string()),
        ),
    }

    args.push(req.output_path.clone());

    let output = Command::new("ffmpeg")
        .args(&args)
        .output()
        .map_err(|e| format!("无法启动本机 ffmpeg: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("ffmpeg 编码失败: {}", stderr.chars().take(240).collect::<String>()));
    }

    let meta = std::fs::metadata(&req.output_path)
        .map_err(|e| format!("读取输出视频文件失败: {e}"))?;

    Ok(TimelapseSynthResult {
        output_path: req.output_path,
        bytes: meta.len(),
    })
}
