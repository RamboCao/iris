use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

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

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelapseFramesRequest {
    pub frames: Vec<String>,
    pub fps: u32,
    pub resolution: String,
    pub codec: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelapseFramesResult {
    pub video_base64: String,
    pub mime_type: String,
    pub bytes: u64,
}

fn find_ffmpeg_binary() -> &'static str {
    for candidate in ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"] {
        if std::path::Path::new(candidate).exists() {
            return candidate;
        }
    }
    "ffmpeg"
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

    let output = Command::new(find_ffmpeg_binary())
        .args(&args)
        .output()
        .map_err(|e| format!("无法启动本机 ffmpeg（请确认已安装 ffmpeg）: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "ffmpeg 编码失败: {}",
            stderr.chars().take(240).collect::<String>()
        ));
    }

    let meta = fs::metadata(&req.output_path)
        .map_err(|e| format!("读取输出视频文件失败: {e}"))?;

    Ok(TimelapseSynthResult {
        output_path: req.output_path,
        bytes: meta.len(),
    })
}

/// Accepts base64 JPEG data URLs from WebGL2 canvas, writes temp sequence, runs FFmpeg, returns base64 video.
pub fn synthesize_timelapse_from_frames(req: TimelapseFramesRequest) -> Result<TimelapseFramesResult, String> {
    if req.frames.is_empty() {
        return Err("没有可用于合成的帧".to_string());
    }

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let work_dir = std::env::temp_dir().join(format!("iris_tl_{stamp}"));
    fs::create_dir_all(&work_dir).map_err(|e| format!("创建临时目录失败: {e}"))?;

    let result = (|| {
        for (idx, frame) in req.frames.iter().enumerate() {
            let b64 = frame
                .split_once(",")
                .map(|(_, data)| data)
                .unwrap_or(frame.as_str());
            let bytes = STANDARD
                .decode(b64)
                .map_err(|e| format!("解码第 {} 帧失败: {e}", idx + 1))?;
            let frame_path = work_dir.join(format!("frame_{:05}.jpg", idx + 1));
            fs::write(&frame_path, bytes).map_err(|e| format!("写入临时帧失败: {e}"))?;
        }

        let is_mov = req.codec == "prores_mov";
        let out_ext = if is_mov { "mov" } else { "mp4" };
        let out_path = work_dir.join(format!("output.{out_ext}"));

        synthesize_timelapse_video(TimelapseSynthRequest {
            frame_dir: work_dir.to_string_lossy().to_string(),
            output_path: out_path.to_string_lossy().to_string(),
            fps: req.fps,
            resolution: req.resolution,
            codec: req.codec,
        })?;

        let video_bytes = fs::read(&out_path).map_err(|e| format!("读取合成视频失败: {e}"))?;
        let len = video_bytes.len() as u64;
        Ok(TimelapseFramesResult {
            video_base64: STANDARD.encode(video_bytes),
            mime_type: if is_mov {
                "video/quicktime".to_string()
            } else {
                "video/mp4".to_string()
            },
            bytes: len,
        })
    })();

    let _ = fs::remove_dir_all(&work_dir);
    result
}
