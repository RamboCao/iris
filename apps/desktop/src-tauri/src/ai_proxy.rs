use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiHttpRequest {
    pub url: String,
    pub method: String,
    pub headers: HashMap<String, String>,
    pub body: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiImageEditHttpRequest {
    pub url: String,
    pub api_key: String,
    pub model: String,
    pub prompt: String,
    pub image_base64: String,
    pub image_mime_type: String,
    pub size: String,
    pub quality: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiHttpResponse {
    pub ok: bool,
    pub status: u16,
    pub text: String,
}

fn parse_curl_response(raw: String) -> AiHttpResponse {
    let marker = "\n__IRIS_HTTP_STATUS__:";
    let (text, status) = match raw.rfind(marker) {
        Some(idx) => {
            let body_part = raw[..idx].to_string();
            let code_str = raw[idx + marker.len()..].trim();
            let code = code_str.parse::<u16>().unwrap_or(0);
            (body_part, code)
        }
        None => (raw, 0),
    };
    AiHttpResponse {
        ok: (200..300).contains(&status),
        status,
        text,
    }
}

/// Native HTTP transport executed from Rust so macOS WKWebView never suffers from CORS preflight blocks
/// on OpenAI, Google Gemini, or custom API gateways.
pub fn execute_ai_http(req: AiHttpRequest) -> Result<AiHttpResponse, String> {
    let url = req.url.trim();
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("仅支持 http:// 或 https:// API 地址".to_string());
    }

    let curl_bin = if std::path::Path::new("/usr/bin/curl").exists() {
        "/usr/bin/curl"
    } else {
        "curl"
    };

    let mut cmd = Command::new(curl_bin);
    cmd.args([
        "-sS",
        "-X",
        &req.method,
        "--connect-timeout",
        "20",
        "--max-time",
        "120",
        "-w",
        "\n__IRIS_HTTP_STATUS__:%{http_code}",
    ]);

    for (k, v) in &req.headers {
        cmd.arg("-H").arg(format!("{k}: {v}"));
    }

    if req.body.is_some() {
        cmd.args(["--data-binary", "@-"]);
    }

    cmd.arg(url);
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("无法发起本机网络请求 (curl): {e}"))?;

    if let Some(body) = req.body {
        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(body.as_bytes())
                .map_err(|e| format!("写入请求体失败: {e}"))?;
        }
    }

    let output = child
        .wait_with_output()
        .map_err(|e| format!("等待 AI 接口响应失败: {e}"))?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!("网络连接失败：{}", err.trim()));
    }

    Ok(parse_curl_response(
        String::from_utf8_lossy(&output.stdout).to_string(),
    ))
}

/// Native multipart/form-data transport for OpenAI `/v1/images/edits` (gpt-image-2 / gpt-image-1).
pub fn execute_ai_image_edit(req: AiImageEditHttpRequest) -> Result<AiHttpResponse, String> {
    let url = req.url.trim();
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("仅支持 http:// 或 https:// API 地址".to_string());
    }

    let bytes = STANDARD
        .decode(&req.image_base64)
        .map_err(|e| format!("解码待编辑图像失败: {e}"))?;

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let is_png = req.image_mime_type.contains("png");
    let ext = if is_png { "png" } else { "jpg" };
    let mime = if is_png { "image/png" } else { "image/jpeg" };
    let tmp_path = std::env::temp_dir().join(format!("iris_img_edit_{stamp}.{ext}"));

    fs::write(&tmp_path, bytes).map_err(|e| format!("写入临时图像失败: {e}"))?;

    let curl_bin = if std::path::Path::new("/usr/bin/curl").exists() {
        "/usr/bin/curl"
    } else {
        "curl"
    };

    let image_field = format!("image=@{};type={}", tmp_path.to_string_lossy(), mime);
    let output_res = Command::new(curl_bin)
        .args([
            "-sS",
            "-X",
            "POST",
            "--connect-timeout",
            "20",
            "--max-time",
            "180",
            "-w",
            "\n__IRIS_HTTP_STATUS__:%{http_code}",
            "-H",
            &format!("Authorization: Bearer {}", req.api_key),
            "-F",
            &format!("model={}", req.model),
            "-F",
            &format!("prompt={}", req.prompt),
            "-F",
            &format!("size={}", req.size),
            "-F",
            &format!("quality={}", req.quality),
            "-F",
            &image_field,
            url,
        ])
        .output();

    let _ = fs::remove_file(&tmp_path);

    let output = output_res.map_err(|e| format!("无法发起图像编辑请求 (curl): {e}"))?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!("图像编辑网络失败：{}", err.trim()));
    }

    Ok(parse_curl_response(
        String::from_utf8_lossy(&output.stdout).to_string(),
    ))
}
