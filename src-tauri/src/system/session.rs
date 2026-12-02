use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use chrono::Utc;
use serde::{Deserialize, Serialize};

static KIDS_TIMER_GEN: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionControlRequest {
    pub action: String,
    pub duration_minutes: Option<u64>,
    pub kids_username: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionControlResult {
    pub ok: bool,
    pub action: String,
    pub message: String,
    pub lock_at: Option<String>,
}

pub fn lock_screen() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let status = Command::new("rundll32.exe")
            .args(["user32.dll,LockWorkStation"])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("Не удалось заблокировать экран Windows: {}", e))?;

        if !status.success() {
            return Err("LockWorkStation завершился с ошибкой".to_string());
        }
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        let status = Command::new("pmset")
            .arg("displaysleepnow")
            .status()
            .map_err(|e| format!("Не удалось заблокировать экран macOS: {}", e))?;

        if !status.success() {
            return Err("pmset displaysleepnow завершился с ошибкой".to_string());
        }
        return Ok(());
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Command::new("loginctl")
            .arg("lock-session")
            .status()
            .map_err(|e| format!("Не удалось заблокировать сессию: {}", e))?;
        Ok(())
    }
}

pub fn sleep_system() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        Command::new("rundll32.exe")
            .args(["powrprof.dll,SetSuspendState", "0,1,0"])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Не удалось перевести Windows в сон: {}", e))?;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("pmset")
            .arg("sleepnow")
            .spawn()
            .map_err(|e| format!("Не удалось перевести macOS в сон: {}", e))?;
        return Ok(());
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Command::new("systemctl")
            .arg("suspend")
            .spawn()
            .map_err(|e| format!("Не удалось перевести систему в сон: {}", e))?;
        Ok(())
    }
}

pub fn shutdown_system() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        Command::new("shutdown")
            .args(["/s", "/t", "5"])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Не удалось запланировать выключение Windows: {}", e))?;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("osascript")
            .args(["-e", "tell application \"System Events\" to shut down"])
            .spawn()
            .map_err(|e| format!("Не удалось выключить macOS: {}", e))?;
        return Ok(());
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Command::new("shutdown")
            .args(["-h", "now"])
            .spawn()
            .map_err(|e| format!("Не удалось выключить систему: {}", e))?;
        Ok(())
    }
}

#[cfg(target_os = "windows")]
fn switch_to_kids_session_windows(kids_user: &str) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let output = Command::new("query")
        .arg("session")
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Не удалось выполнить query session: {}", e))?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let target_lower = kids_user.to_lowercase();

    for line in stdout.lines() {
        let lower = line.to_lowercase();
        if lower.contains(&target_lower) {
            let tokens: Vec<&str> = line.split_whitespace().collect();
            for token in tokens {
                if let Ok(session_id) = token.parse::<u32>() {
                    let res = Command::new("tscon")
                        .args([&session_id.to_string(), "/dest:console"])
                        .creation_flags(CREATE_NO_WINDOW)
                        .status()
                        .map_err(|e| format!("Ошибка tscon: {}", e))?;
                    if res.success() {
                        return Ok(format!(
                            "Сессия '{}' (ID {}) переключена на консоль",
                            kids_user, session_id
                        ));
                    }
                }
            }
        }
    }

    // Fallback: trigger scheduled task named JarvisKidsLogin if configured
    let task_res = Command::new("schtasks")
        .args(["/Run", "/TN", "JarvisKidsLogin"])
        .creation_flags(CREATE_NO_WINDOW)
        .status();

    if let Ok(st) = task_res {
        if st.success() {
            return Ok(format!("Запущена задача входа в аккаунт '{}'", kids_user));
        }
    }

    Err(format!(
        "Активная сессия '{}' не найдена (войдите в аккаунт '{}' один раз или создайте задачу JarvisKidsLogin)",
        kids_user, kids_user
    ))
}

pub async fn execute_session_control(
    req: SessionControlRequest,
) -> Result<SessionControlResult, String> {
    let action = req.action.trim().to_lowercase();
    match action.as_str() {
        "lock" => {
            KIDS_TIMER_GEN.fetch_add(1, Ordering::SeqCst);
            tokio::task::spawn_blocking(lock_screen)
                .await
                .map_err(|e| e.to_string())??;
            Ok(SessionControlResult {
                ok: true,
                action,
                message: "Экран заблокирован".to_string(),
                lock_at: None,
            })
        }
        "sleep" => {
            tokio::task::spawn_blocking(sleep_system)
                .await
                .map_err(|e| e.to_string())??;
            Ok(SessionControlResult {
                ok: true,
                action,
                message: "Система переводится в спящий режим".to_string(),
                lock_at: None,
            })
        }
        "shutdown" => {
            tokio::task::spawn_blocking(shutdown_system)
                .await
                .map_err(|e| e.to_string())??;
            Ok(SessionControlResult {
                ok: true,
                action,
                message: "Запущено выключение компьютера".to_string(),
                lock_at: None,
            })
        }
        "unlock_kids" => {
            let kids_user = req
                .kids_username
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("Kids")
                .to_string();

            #[cfg(target_os = "windows")]
            let switch_note = tokio::task::spawn_blocking(move || {
                switch_to_kids_session_windows(&kids_user)
            })
            .await
            .map_err(|e| e.to_string())??;

            #[cfg(not(target_os = "windows"))]
            let switch_note = format!(
                "Детская сессия '{}' активирована (на Windows выполняется tscon к консоли)",
                kids_user
            );

            let gen = KIDS_TIMER_GEN.fetch_add(1, Ordering::SeqCst) + 1;
            let lock_at = if let Some(mins) = req.duration_minutes.filter(|m| *m > 0) {
                let target_time = Utc::now() + chrono::Duration::minutes(mins as i64);
                tokio::spawn(async move {
                    tokio::time::sleep(Duration::from_secs(mins * 60)).await;
                    if KIDS_TIMER_GEN.load(Ordering::SeqCst) == gen {
                        let _ = tokio::task::spawn_blocking(lock_screen).await;
                    }
                });
                Some(target_time.to_rfc3339())
            } else {
                None
            };

            let msg = match req.duration_minutes.filter(|m| *m > 0) {
                Some(m) => format!("{} • Таймер блокировки: {} мин", switch_note, m),
                None => format!("{} • Без таймера", switch_note),
            };

            Ok(SessionControlResult {
                ok: true,
                action,
                message: msg,
                lock_at,
            })
        }
        other => Err(format!(
            "Неизвестное действие сессии '{}'. Используйте lock, sleep, shutdown или unlock_kids.",
            other
        )),
    }
}
