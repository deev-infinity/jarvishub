use std::fs;
use std::path::PathBuf;
use std::process::Command;

use chrono::Utc;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenCaptureResult {
    pub mime_type: String,
    pub base64: String,
    pub width: u32,
    pub height: u32,
    pub size_bytes: usize,
    pub mode: String,
    pub captured_at: String,
}

pub fn normalize_capture_mode(mode: Option<&str>) -> &'static str {
    match mode.map(|s| s.trim().to_lowercase()).as_deref() {
        Some("active_window") | Some("window") => "active_window",
        _ => "screen",
    }
}

pub fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] =
        b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);

    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;

        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }

    out
}

pub fn parse_image_dimensions(bytes: &[u8]) -> (u32, u32) {
    // PNG IHDR: 8-byte signature + 4-byte chunk len + "IHDR" + 4-byte width + 4-byte height
    const PNG_SIG: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    if bytes.len() >= 24 && bytes[0..8] == PNG_SIG && &bytes[12..16] == b"IHDR" {
        let w = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
        let h = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
        return (w, h);
    }

    // JPEG SOF markers
    if bytes.len() >= 4 && bytes[0] == 0xFF && bytes[1] == 0xD8 {
        let mut i = 2usize;
        while i + 3 < bytes.len() {
            if bytes[i] != 0xFF {
                i += 1;
                continue;
            }
            while i < bytes.len() && bytes[i] == 0xFF {
                i += 1;
            }
            if i >= bytes.len() {
                break;
            }
            let marker = bytes[i];
            i += 1;

            // Standalone markers without length
            if marker == 0xD8 || marker == 0xD9 || marker == 0x00 || (0xD0..=0xD7).contains(&marker)
            {
                continue;
            }
            if i + 1 >= bytes.len() {
                break;
            }
            let seg_len = u16::from_be_bytes([bytes[i], bytes[i + 1]]) as usize;
            if seg_len < 2 || i + seg_len > bytes.len() {
                break;
            }

            let is_sof = matches!(
                marker,
                0xC0..=0xC3 | 0xC5..=0xC7 | 0xC9..=0xCB | 0xCD..=0xCF
            );
            if is_sof && seg_len >= 7 && i + 6 < bytes.len() {
                let h = u16::from_be_bytes([bytes[i + 3], bytes[i + 4]]) as u32;
                let w = u16::from_be_bytes([bytes[i + 5], bytes[i + 6]]) as u32;
                return (w, h);
            }

            i += seg_len;
        }
    }

    (0, 0)
}

fn make_temp_capture_path() -> PathBuf {
    let nanos = Utc::now().timestamp_nanos_opt().unwrap_or(0);
    std::env::temp_dir().join(format!(
        "jarvishub_vision_{}_{}.jpg",
        std::process::id(),
        nanos
    ))
}

#[allow(dead_code)]
pub fn is_excluded_self_window_owner(owner_name: &str) -> bool {
    let lower = owner_name.trim().to_lowercase();
    lower.is_empty()
        || lower.contains("jarvishub")
        || lower == "dock"
        || lower == "window server"
        || lower == "control center"
        || lower == "notification center"
        || lower == "spotlight"
        || lower == "progman"
        || lower == "shell_traywnd"
}

#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGRequestScreenCaptureAccess() -> bool;
}

#[cfg(target_os = "macos")]
struct MacWindowLookup {
    id: Option<u32>,
    region: Option<String>,
    owner: String,
    title: String,
}

#[cfg(target_os = "macos")]
fn lookup_target_window_mac() -> Option<MacWindowLookup> {
    // Use CoreGraphics Z-order window list to pick the topmost visible app window that is NOT JarvisHub itself
    let current_pid = std::process::id();
    let jxa = format!(
        r#"
ObjC.import("CoreGraphics");
ObjC.import("AppKit");
ObjC.import("Foundation");
const raw = $.CGWindowListCopyWindowInfo(
  $.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements,
  $.kCGNullWindowID
);
const wins = ObjC.deepUnwrap(ObjC.castRefToObject(raw)) || [];
const selfPid = {current_pid};
let result = "";
for (const w of wins) {{
  if (w.kCGWindowLayer !== 0) continue;
  if ((w.kCGWindowAlpha ?? 1) <= 0.05) continue;
  if (w.kCGWindowOwnerPID === selfPid) continue;
  const owner = String(w.kCGWindowOwnerName || "");
  if (!owner || /jarvishub|dock|window server|control center|notification center|spotlight/i.test(owner)) continue;
  const b = w.kCGWindowBounds || {{}};
  const width = Math.round(b.Width || 0);
  const height = Math.round(b.Height || 0);
  if (width <= 80 || height <= 80) continue;
  const x = Math.round(b.X || 0);
  const y = Math.round(b.Y || 0);
  const wid = Number(w.kCGWindowNumber || 0);
  const title = String(w.kCGWindowName || "");
  result = JSON.stringify({{ id: wid, region: x + "," + y + "," + width + "," + height, owner, title }});
  break;
}}
if (!result) {{
  const front = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  if (front) {{
    const owner = ObjC.unwrap(front.localizedName) || "";
    const fpid = Number(front.processIdentifier || 0);
    if (fpid !== selfPid && owner && !/jarvishub|dock/i.test(owner)) {{
      result = JSON.stringify({{ id: null, region: null, owner, title: "" }});
    }}
  }}
}}
result;
"#,
    );

    if let Ok(output) = Command::new("/usr/bin/osascript")
        .args(["-l", "JavaScript", "-e", &jxa])
        .output()
    {
        if output.status.success() {
            let txt = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&txt) {
                return Some(MacWindowLookup {
                    id: val.get("id").and_then(|v| v.as_u64()).map(|v| v as u32),
                    region: val
                        .get("region")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string()),
                    owner: val
                        .get("owner")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    title: val
                        .get("title")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                });
            }
        }
    }

    None
}

#[allow(dead_code)]
pub fn format_macos_capture_error(
    has_preflight: bool,
    exit_code: Option<i32>,
    stderr_msg: &str,
) -> String {
    let clean_err = stderr_msg.trim();
    let code_label = exit_code
        .map(|c| format!(" (код {})", c))
        .unwrap_or_default();
    if !has_preflight {
        format!(
            "macOS отклонила доступ к захвату экрана для этой сборки (CGPreflightScreenCaptureAccess=false{}){}. После обновления JarvisHub.app откройте «Системные настройки → Конфиденциальность и безопасность → Запись экрана и системного звука», выключите и снова включите тумблер JarvisHub (либо удалите кнопкой «−» и добавьте /Applications/JarvisHub.app заново) и перезапустите приложение.",
            code_label,
            if clean_err.is_empty() {
                String::new()
            } else {
                format!(": {}", clean_err)
            }
        )
    } else {
        format!(
            "Не удалось сделать снимок экрана macOS{}{}. Проверьте разрешение «Запись экрана» в Системных настройках.",
            code_label,
            if clean_err.is_empty() {
                String::new()
            } else {
                format!(": {}", clean_err)
            }
        )
    }
}

#[cfg(target_os = "macos")]
fn get_target_window_mac() -> (Option<u32>, Option<String>) {
    match lookup_target_window_mac() {
        Some(info) if info.id.is_some() || info.region.is_some() => (info.id, info.region),
        _ => (None, None),
    }
}

#[cfg(target_os = "macos")]
fn capture_to_file_os(temp_path: &PathBuf, mode: &str) -> Result<(), String> {
    let has_preflight = unsafe { CGPreflightScreenCaptureAccess() };
    if !has_preflight {
        let _ = unsafe { CGRequestScreenCaptureAccess() };
    }

    let mut captured = false;

    if mode == "active_window" {
        let (window_id, region) = get_target_window_mac();
        if let Some(wid) = window_id {
            if let Ok(status) = Command::new("/usr/sbin/screencapture")
                .args(["-x", "-o", "-l", &wid.to_string(), "-t", "jpg"])
                .arg(temp_path)
                .status()
            {
                if status.success() && temp_path.exists() {
                    captured = true;
                }
            }
        }
        if !captured {
            if let Some(reg) = region {
                if let Ok(status) = Command::new("/usr/sbin/screencapture")
                    .args(["-x", "-t", "jpg", "-R", &reg])
                    .arg(temp_path)
                    .status()
                {
                    if status.success() && temp_path.exists() {
                        captured = true;
                    }
                }
            }
        }
    }

    if !captured {
        let output = Command::new("/usr/sbin/screencapture")
            .args(["-x", "-t", "jpg"])
            .arg(temp_path)
            .output()
            .map_err(|e| format!("Не удалось запустить screencapture: {}", e))?;

        if !output.status.success() || !temp_path.exists() {
            let err_txt = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(format_macos_capture_error(
                has_preflight,
                output.status.code(),
                &err_txt,
            ));
        }
    }

    if !has_preflight {
        if let Ok(meta) = fs::metadata(temp_path) {
            if meta.len() == 0 {
                return Err(format_macos_capture_error(has_preflight, Some(0), "получен пустой кадр"));
            }
        }
    }

    // Cap maximum edge at 1920px so Retina screenshots remain responsive in Vision/Live
    if let Ok(raw) = fs::read(temp_path) {
        let (w, h) = parse_image_dimensions(&raw);
        if w > 1920 || h > 1920 {
            let _ = Command::new("/usr/bin/sips")
                .args(["-Z", "1920"])
                .arg(temp_path)
                .args(["--out"])
                .arg(temp_path)
                .output();
        }
    }

    Ok(())
}

#[cfg(target_os = "windows")]
fn capture_to_file_os(temp_path: &PathBuf, mode: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let escaped_path = temp_path.to_string_lossy().replace('\'', "''");
    let use_active = if mode == "active_window" { "$true" } else { "$false" };

    let ps_script = format!(
        r#"
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public struct JRect {{ public int Left; public int Top; public int Right; public int Bottom; }}
public class JWin32 {{
    [DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out JRect rect);
}}
"@
$bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
$x = $bounds.Left; $y = $bounds.Top; $w = $bounds.Width; $h = $bounds.Height
if ({use_active}) {{
    $hwnd = [JWin32]::GetTopWindow([IntPtr]::Zero)
    while ($hwnd -ne [IntPtr]::Zero) {{
        if ([JWin32]::IsWindowVisible($hwnd) -and -not [JWin32]::IsIconic($hwnd)) {{
            [uint32]$procId = 0
            [void][JWin32]::GetWindowThreadProcessId($hwnd, [ref]$procId)
            $procName = ""
            try {{ $procName = (Get-Process -Id $procId -ErrorAction SilentlyContinue).ProcessName }} catch {{}}
            if ($procName -and $procName -notmatch 'jarvishub|progman|shellexperiencehost|searchhost') {{
                $r = New-Object JRect
                if ([JWin32]::GetWindowRect($hwnd, [ref]$r)) {{
                    $rw = $r.Right - $r.Left; $rh = $r.Bottom - $r.Top
                    if ($rw -gt 80 -and $rh -gt 80) {{
                        $x = $r.Left; $y = $r.Top; $w = $rw; $h = $rh
                        break
                    }}
                }}
            }}
        }}
        $hwnd = [JWin32]::GetWindow($hwnd, 2)
    }}
}}
$bmp = New-Object System.Drawing.Bitmap($w, $h)
$gfx = [System.Drawing.Graphics]::FromImage($bmp)
$gfx.CopyFromScreen($x, $y, 0, 0, $bmp.Size)
$jpeg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object {{ $_.MimeType -eq 'image/jpeg' }}
$encParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
$encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]85)
$bmp.Save('{escaped_path}', $jpeg, $encParams)
$gfx.Dispose()
$bmp.Dispose()
"#
    );

    let output = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &ps_script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Не удалось запустить захват экрана Windows: {}", e))?;

    if !output.status.success() || !temp_path.exists() {
        let err_txt = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(format!("Ошибка снимка экрана Windows: {}", err_txt));
    }
    Ok(())
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn capture_to_file_os(_temp_path: &PathBuf, _mode: &str) -> Result<(), String> {
    Err("Захват экрана поддерживается только на macOS и Windows.".to_string())
}

#[tauri::command]
pub async fn capture_screen(mode: Option<String>) -> Result<ScreenCaptureResult, String> {
    let normalized_mode = normalize_capture_mode(mode.as_deref()).to_string();
    let mode_clone = normalized_mode.clone();

    tokio::task::spawn_blocking(move || {
        let temp_path = make_temp_capture_path();
        let capture_res = capture_to_file_os(&temp_path, &mode_clone);

        if let Err(err) = capture_res {
            let _ = fs::remove_file(&temp_path);
            return Err(err);
        }

        let bytes = fs::read(&temp_path).map_err(|e| {
            let _ = fs::remove_file(&temp_path);
            format!("Не удалось прочитать файл скриншота: {}", e)
        })?;
        let _ = fs::remove_file(&temp_path);

        if bytes.is_empty() {
            return Err("Получен пустой скриншот экрана.".to_string());
        }

        let (width, height) = parse_image_dimensions(&bytes);
        let size_bytes = bytes.len();
        let base64 = encode_base64(&bytes);

        Ok(ScreenCaptureResult {
            mime_type: "image/jpeg".to_string(),
            base64,
            width,
            height,
            size_bytes,
            mode: mode_clone,
            captured_at: Utc::now().to_rfc3339(),
        })
    })
    .await
    .map_err(|e| format!("Ошибка потока захвата экрана: {}", e))?
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveWindowContext {
    pub owner_name: String,
    pub window_title: String,
}

/// Lightweight foreground application/window context without taking any screenshot.
#[tauri::command]
pub async fn get_active_window_context() -> Result<ActiveWindowContext, String> {
    tokio::task::spawn_blocking(|| {
        #[cfg(target_os = "macos")]
        {
            if let Some(info) = lookup_target_window_mac() {
                return Ok(ActiveWindowContext {
                    owner_name: info.owner,
                    window_title: info.title,
                });
            }
            return Ok(ActiveWindowContext {
                owner_name: String::new(),
                window_title: String::new(),
            });
        }

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            let script = r#"
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class WinCtx {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
}
"@
$h = [WinCtx]::GetForegroundWindow()
if ($h -ne [IntPtr]::Zero) {
  $sb = New-Object System.Text.StringBuilder 512
  [void][WinCtx]::GetWindowText($h, $sb, 512)
  $pid = 0
  [void][WinCtx]::GetWindowThreadProcessId($h, [ref]$pid)
  $p = Get-Process -Id $pid -ErrorAction SilentlyContinue
  Write-Output "$($p.ProcessName)`t$($sb.ToString())"
}
"#;
            if let Ok(out) = Command::new("powershell")
                .args(["-NoProfile", "-Command", script])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
            {
                let line = String::from_utf8_lossy(&out.stdout).trim().to_string();
                let mut parts = line.splitn(2, '\t');
                let owner = parts.next().unwrap_or("").trim().to_string();
                let title = parts.next().unwrap_or("").trim().to_string();
                if !is_excluded_self_window_owner(&owner) {
                    return Ok(ActiveWindowContext {
                        owner_name: owner,
                        window_title: title,
                    });
                }
            }
            return Ok(ActiveWindowContext {
                owner_name: String::new(),
                window_title: String::new(),
            });
        }

        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            Ok(ActiveWindowContext {
                owner_name: String::new(),
                window_title: String::new(),
            })
        }
    })
    .await
    .map_err(|e| format!("Ошибка чтения контекста активного окна: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::{encode_base64, normalize_capture_mode, parse_image_dimensions};

    #[test]
    fn base64_encoding_matches_rfc4648_vectors() {
        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(encode_base64(b"foo"), "Zm9v");
        assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");
        assert_eq!(encode_base64(&[0xFF, 0xD8, 0xFF]), "/9j/");
    }

    #[test]
    fn parses_png_and_jpeg_dimensions() {
        let mut png = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
        png.extend_from_slice(&13u32.to_be_bytes());
        png.extend_from_slice(b"IHDR");
        png.extend_from_slice(&1920u32.to_be_bytes());
        png.extend_from_slice(&1080u32.to_be_bytes());
        assert_eq!(parse_image_dimensions(&png), (1920, 1080));

        // Minimal JPEG with SOI + SOF0 (1440 x 900)
        let jpeg = vec![
            0xFF, 0xD8, // SOI
            0xFF, 0xC0, // SOF0
            0x00, 0x0B, // segment length = 11
            0x08,       // precision
            0x03, 0x84, // height = 900
            0x05, 0xA0, // width = 1440
            0x03, 0x01, 0x11, 0x00,
        ];
        assert_eq!(parse_image_dimensions(&jpeg), (1440, 900));
    }

    #[test]
    fn normalizes_capture_modes() {
        assert_eq!(normalize_capture_mode(None), "screen");
        assert_eq!(normalize_capture_mode(Some("")), "screen");
        assert_eq!(normalize_capture_mode(Some("screen")), "screen");
        assert_eq!(normalize_capture_mode(Some("active_window")), "active_window");
        assert_eq!(normalize_capture_mode(Some("WINDOW")), "active_window");
        assert!(super::is_excluded_self_window_owner("JarvisHub"));
        assert!(super::is_excluded_self_window_owner("jarvishub"));
        assert!(!super::is_excluded_self_window_owner("Google Chrome"));
        let msg = super::format_macos_capture_error(false, Some(1), "could not create image");
        assert!(msg.contains("CGPreflightScreenCaptureAccess=false"));
        assert!(msg.contains("could not create image"));
    }
}
