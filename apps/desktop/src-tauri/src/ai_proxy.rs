use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::Write;
use std::process::{Command, Stdio};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiHttpRequest {
    pub url: String,
    pub method: String,
    pub headers: HashMap<String, String>,
    pub body: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiHttpResponse {
    pub ok: bool,
    pub status: u16,
    pub text: String,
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
        "90",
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

    let raw = String::from_utf8_lossy(&output.stdout).to_string();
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

    Ok(AiHttpResponse {
        ok: (200..300).contains(&status),
        status,
        text,
    })
}
