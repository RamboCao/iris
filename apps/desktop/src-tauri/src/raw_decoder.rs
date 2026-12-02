use base64::{engine::general_purpose::STANDARD, Engine as _};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::process::Command;
use walkdir::WalkDir;

const RAW_EXTS: &[&str] = &["arw", "dng", "cr3", "cr2", "nef", "raf", "orf", "rw2"];
const STD_EXTS: &[&str] = &["jpg", "jpeg", "png", "webp", "heic", "heif", "tif", "tiff"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedPhoto {
    pub id: String,
    pub path: String,
    pub name: String,
    pub ext: String,
    pub is_raw: bool,
    pub size_bytes: u64,
    pub camera: String,
    pub lens: String,
    pub focal_length: String,
    pub aperture: String,
    pub shutter: String,
    pub iso: String,
    pub captured_at_ms: i64,
    pub group_id: String,
    pub thumb_data_url: Option<String>,
}

fn hash_path(path: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(path.as_bytes());
    format!("{:x}", hasher.finalize())[..16].to_string()
}

pub fn cache_dir() -> PathBuf {
    let base = dirs::cache_dir().unwrap_or_else(|| PathBuf::from("/tmp"));
    let dir = base.join("com.rambocao.iris").join("previews");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn read_exif_summary(path: &Path) -> (String, String, String, String, String, String, i64) {
    let mut camera = String::from("Camera");
    let mut lens = String::new();
    let mut focal = String::new();
    let mut aperture = String::new();
    let mut shutter = String::new();
    let mut iso = String::new();
    let mut captured_ms = fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);

    if let Ok(file) = File::open(path) {
        let mut reader = BufReader::new(file);
        if let Ok(exif) = exif::Reader::new().read_from_container(&mut reader) {
            if let Some(f) = exif.get_field(exif::Tag::Model, exif::In::PRIMARY) {
                camera = f.display_value().to_string().trim_matches('"').to_string();
            }
            if let Some(f) = exif.get_field(exif::Tag::LensModel, exif::In::PRIMARY) {
                lens = f.display_value().to_string().trim_matches('"').to_string();
            }
            if let Some(f) = exif.get_field(exif::Tag::FocalLength, exif::In::PRIMARY) {
                focal = format!("{}mm", f.display_value());
            }
            if let Some(f) = exif.get_field(exif::Tag::FNumber, exif::In::PRIMARY) {
                aperture = format!("f/{}", f.display_value());
            }
            if let Some(f) = exif.get_field(exif::Tag::ExposureTime, exif::In::PRIMARY) {
                shutter = format!("{}s", f.display_value());
            }
            if let Some(f) = exif.get_field(exif::Tag::PhotographicSensitivity, exif::In::PRIMARY) {
                iso = format!("ISO {}", f.display_value());
            }
            if let Some(f) = exif.get_field(exif::Tag::DateTimeOriginal, exif::In::PRIMARY) {
                let raw_dt = f.display_value().to_string();
                if let Some(parsed) = parse_exif_timestamp_ms(&raw_dt) {
                    captured_ms = parsed;
                }
            }
        }
    }

    (camera, lens, focal, aperture, shutter, iso, captured_ms)
}

fn parse_exif_timestamp_ms(s: &str) -> Option<i64> {
    // Format: "YYYY-MM-DD HH:MM:SS" or "YYYY:MM:DD HH:MM:SS"
    let cleaned = s.trim().trim_matches('"').replace(':', "-");
    let parts: Vec<&str> = cleaned.split_whitespace().collect();
    if parts.len() < 2 {
        return None;
    }
    let d: Vec<i64> = parts[0].split('-').filter_map(|p| p.parse().ok()).collect();
    let t: Vec<i64> = parts[1].split('-').filter_map(|p| p.parse().ok()).collect();
    if d.len() == 3 && t.len() == 3 {
        // Monotonic sortable pseudo-epoch in milliseconds for fast time-gap clustering
        let approx_days = (d[0] - 1970) * 365 + d[1] * 30 + d[2];
        let secs = approx_days * 86_400 + t[0] * 3600 + t[1] * 60 + t[2];
        return Some(secs * 1000);
    }
    None
}

/// Decodes a RAW/HEIC/Standard photo into a cached JPEG preview at `max_edge` px.
/// Priority: LibRaw (`dcraw_emu`) -> macOS native `sips` (Apple ImageIO: supports Sony ARW + iPhone HEIC/DNG) -> direct pass.
pub fn decode_cached_preview(path: &Path, max_edge: u32) -> Result<PathBuf, String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    let key = format!("{}_{}.jpg", hash_path(&path.to_string_lossy()), max_edge);
    let out_path = cache_dir().join(key);
    if out_path.exists() {
        return Ok(out_path);
    }

    let is_raw = RAW_EXTS.contains(&ext.as_str());
    if is_raw {
        // 1. Try LibRaw dcraw_emu if available on PATH (cross-platform macOS/Windows)
        if let Ok(status) = Command::new("dcraw_emu")
            .args(["-w", "-q", "3", "-T", "-Z", "-"])
            .arg(path)
            .status()
        {
            if status.success() && out_path.exists() {
                return Ok(out_path);
            }
        }
    }

    // 2. macOS Apple ImageIO via `/usr/bin/sips` natively decodes Sony full-lineup .ARW + iPhone .HEIC / ProRAW .DNG
    #[cfg(target_os = "macos")]
    {
        let status = Command::new("/usr/bin/sips")
            .args([
                "-Z",
                &max_edge.to_string(),
                "-s",
                "format",
                "jpeg",
                "-s",
                "formatOptions",
                "86",
            ])
            .arg(path)
            .arg("--out")
            .arg(&out_path)
            .status()
            .map_err(|e| format!("sips invocation failed: {e}"))?;
        if status.success() && out_path.exists() {
            return Ok(out_path);
        }
    }

    // 3. Fallback for standard web-displayable formats
    if matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "webp") {
        fs::copy(path, &out_path).map_err(|e| format!("copy failed: {e}"))?;
        return Ok(out_path);
    }

    Err(format!(
        "无法解码文件 {}（请确认已安装 LibRaw 或使用 macOS 原生解码）",
        path.display()
    ))
}

pub fn file_to_data_url(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    Ok(format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes)))
}

/// Zero-copy folder scan: reads metadata & generates cached thumbnails in parallel,
/// never writing any hidden sidecar files into the user's source directory.
pub fn scan_directory(dir_path: &str) -> Result<Vec<ScannedPhoto>, String> {
    let root = Path::new(dir_path);
    if !root.is_dir() {
        return Err(format!("目录不存在: {dir_path}"));
    }

    let entries: Vec<PathBuf> = WalkDir::new(root)
        .max_depth(2)
        .into_iter()
        .filter_map(|e| e.ok())
        .map(|e| e.into_path())
        .filter(|p| {
            if !p.is_file() {
                return false;
            }
            let ext = p
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_lowercase();
            RAW_EXTS.contains(&ext.as_str()) || STD_EXTS.contains(&ext.as_str())
        })
        .collect();

    let mut photos: Vec<ScannedPhoto> = entries
        .par_iter()
        .map(|p| {
            let path_str = p.to_string_lossy().to_string();
            let ext = p
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_lowercase();
            let is_raw = RAW_EXTS.contains(&ext.as_str());
            let size_bytes = fs::metadata(p).map(|m| m.len()).unwrap_or(0);
            let (camera, lens, focal, aperture, shutter, iso, captured_ms) = read_exif_summary(p);
            let thumb_data_url = decode_cached_preview(p, 320)
                .ok()
                .and_then(|tp| file_to_data_url(&tp).ok());

            ScannedPhoto {
                id: hash_path(&path_str),
                path: path_str,
                name: p
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("unknown")
                    .to_string(),
                ext: ext.to_uppercase(),
                is_raw,
                size_bytes,
                camera,
                lens,
                focal_length: focal,
                aperture,
                shutter,
                iso,
                captured_at_ms: captured_ms,
                group_id: String::from("group_1"),
                thumb_data_url,
            }
        })
        .collect();

    // Sort by capture time and auto-cluster into scene groups when time gap > 20 minutes
    photos.sort_by_key(|p| (p.captured_at_ms, p.name.clone()));
    let mut group_idx = 1usize;
    let mut prev_ts: Option<i64> = None;
    for photo in &mut photos {
        if let Some(prev) = prev_ts {
            if (photo.captured_at_ms - prev).abs() > 20 * 60 * 1000 {
                group_idx += 1;
            }
        }
        photo.group_id = format!("group_{group_idx}");
        prev_ts = Some(photo.captured_at_ms);
    }

    Ok(photos)
}
