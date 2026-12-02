use crate::models::DeviceInfo;

#[tauri::command]
pub fn get_device_info() -> Result<DeviceInfo, String> {
    let hostname = hostname::get()
        .ok()
        .and_then(|os_str| os_str.into_string().ok())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Unknown-Device".to_string());

    let os = detect_os();

    let local_ip = local_ip_address::local_ip()
        .map(|ip| ip.to_string())
        .unwrap_or_else(|_| "127.0.0.1".to_string());

    Ok(DeviceInfo {
        hostname,
        os,
        local_ip,
    })
}

fn detect_os() -> String {
    #[cfg(target_os = "macos")]
    {
        "macos".to_string()
    }
    #[cfg(target_os = "windows")]
    {
        "windows".to_string()
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        std::env::consts::OS.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn get_device_info_returns_valid_fields() {
        let info = get_device_info().expect("get_device_info should succeed");
        assert!(!info.hostname.is_empty());
        assert!(!info.os.is_empty());
        assert!(!info.local_ip.is_empty());
    }
}
