use std::collections::HashSet;
use std::process::Command;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use starship_battery::State as BatteryState;
use sysinfo::{Disks, Pid, ProcessesToUpdate, System};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskTelemetryDto {
    pub mount_point: String,
    pub name: String,
    pub free_gb: f64,
    pub total_gb: f64,
    pub used_percent: f32,
    pub is_removable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessTelemetryDto {
    pub pid: u32,
    pub name: String,
    pub cpu_percent: f32,
    pub ram_mb: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareStats {
    pub cpu_percent: f32,
    pub ram_used_gb: f64,
    pub ram_total_gb: f64,
    pub disk_free_gb: f64,
    pub disk_total_gb: f64,
    pub battery_percent: Option<f32>,
    pub is_charging: Option<bool>,
    pub has_battery: bool,
    pub low_battery_warning: bool,
    #[serde(default)]
    pub gpu_percent: Option<f32>,
    #[serde(default)]
    pub gpu_name: Option<String>,
    #[serde(default)]
    pub uptime_seconds: u64,
    #[serde(default)]
    pub disks: Vec<DiskTelemetryDto>,
    #[serde(default)]
    pub top_processes: Vec<ProcessTelemetryDto>,
    #[serde(default)]
    pub tailscale_ip: Option<String>,
}

struct GpuSampleCache {
    sampled_at: Instant,
    gpu_percent: Option<f32>,
    gpu_name: Option<String>,
}

pub struct HardwareMonitor {
    system: Mutex<System>,
    gpu_cache: Mutex<Option<GpuSampleCache>>,
}

impl HardwareMonitor {
    pub fn new() -> Self {
        let mut sys = System::new_all();
        sys.refresh_cpu_usage();
        sys.refresh_processes(ProcessesToUpdate::All, true);
        Self {
            system: Mutex::new(sys),
            gpu_cache: Mutex::new(None),
        }
    }

    pub fn snapshot(&self) -> HardwareStats {
        let (cpu_percent, ram_used_gb, ram_total_gb, top_processes) = {
            let mut sys = self.system.lock().unwrap_or_else(|e| e.into_inner());
            sys.refresh_cpu_usage();
            sys.refresh_memory();
            sys.refresh_processes(ProcessesToUpdate::All, true);

            let cpu = sys.global_cpu_usage();
            let used = sys.used_memory() as f64 / (1024.0 * 1024.0 * 1024.0);
            let total = sys.total_memory() as f64 / (1024.0 * 1024.0 * 1024.0);
            let cpu_count = sys.cpus().len().max(1) as f32;

            let mut procs: Vec<ProcessTelemetryDto> = sys
                .processes()
                .values()
                .filter_map(|p| {
                    let pid = p.pid().as_u32();
                    if pid <= 1 {
                        return None;
                    }
                    let name = p.name().to_string_lossy().trim().to_string();
                    if name.is_empty() {
                        return None;
                    }
                    let norm_cpu = ((p.cpu_usage() / cpu_count).clamp(0.0, 100.0) * 10.0).round() / 10.0;
                    let ram_mb = round1(p.memory() as f64 / (1024.0 * 1024.0));
                    Some(ProcessTelemetryDto {
                        pid,
                        name,
                        cpu_percent: norm_cpu,
                        ram_mb,
                    })
                })
                .collect();

            procs.sort_by(|a, b| {
                b.cpu_percent
                    .partial_cmp(&a.cpu_percent)
                    .unwrap_or(std::cmp::Ordering::Equal)
                    .then_with(|| {
                        b.ram_mb
                            .partial_cmp(&a.ram_mb)
                            .unwrap_or(std::cmp::Ordering::Equal)
                    })
            });
            procs.truncate(5);

            (cpu, round1(used), round1(total), procs)
        };

        let disks_list = Disks::new_with_refreshed_list();
        let (disk_free_gb, disk_total_gb) = select_primary_disk(&disks_list);
        let disks = collect_disk_telemetry(&disks_list);
        let (battery_percent, is_charging, has_battery) = read_battery_status();
        let (gpu_percent, gpu_name) = self.read_gpu_cached();
        let uptime_seconds = System::uptime();
        let tailscale_ip = detect_tailscale_ip();

        let low_battery_warning = match (battery_percent, is_charging) {
            (Some(pct), Some(false)) => pct < 15.0,
            _ => false,
        };

        HardwareStats {
            cpu_percent: (cpu_percent * 10.0).round() / 10.0,
            ram_used_gb,
            ram_total_gb,
            disk_free_gb,
            disk_total_gb,
            battery_percent,
            is_charging,
            has_battery,
            low_battery_warning,
            gpu_percent,
            gpu_name,
            uptime_seconds,
            disks,
            top_processes,
            tailscale_ip,
        }
    }

    fn read_gpu_cached(&self) -> (Option<f32>, Option<String>) {
        let mut guard = self.gpu_cache.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(cached) = guard.as_ref() {
            if cached.sampled_at.elapsed() < Duration::from_secs(4) {
                return (cached.gpu_percent, cached.gpu_name.clone());
            }
        }
        let (gpu_percent, gpu_name) = probe_gpu_telemetry();
        *guard = Some(GpuSampleCache {
            sampled_at: Instant::now(),
            gpu_percent,
            gpu_name: gpu_name.clone(),
        });
        (gpu_percent, gpu_name)
    }
}

fn select_primary_disk(disks: &Disks) -> (f64, f64) {
    let primary = disks
        .list()
        .iter()
        .find(|d| {
            let mp = d.mount_point().to_string_lossy();
            mp == "/" || mp.eq_ignore_ascii_case("C:\\")
        })
        .or_else(|| disks.list().first());

    match primary {
        Some(d) => {
            let free = d.available_space() as f64 / (1024.0 * 1024.0 * 1024.0);
            let total = d.total_space() as f64 / (1024.0 * 1024.0 * 1024.0);
            (round1(free), round1(total))
        }
        None => (0.0, 0.0),
    }
}

fn collect_disk_telemetry(disks: &Disks) -> Vec<DiskTelemetryDto> {
    let mut seen_mounts = HashSet::new();
    let mut out = Vec::new();

    for d in disks.list() {
        let mp = d.mount_point().to_string_lossy().to_string();
        if mp.is_empty() || seen_mounts.contains(&mp) {
            continue;
        }
        // Skip macOS APFS internal helper volumes
        if mp.starts_with("/System/Volumes/") && mp != "/System/Volumes/Data" {
            continue;
        }
        let total_bytes = d.total_space();
        if total_bytes < 512 * 1024 * 1024 {
            continue;
        }
        seen_mounts.insert(mp.clone());

        let free_gb = round1(d.available_space() as f64 / (1024.0 * 1024.0 * 1024.0));
        let total_gb = round1(total_bytes as f64 / (1024.0 * 1024.0 * 1024.0));
        let used_pct = if total_gb > 0.0 {
            (((total_gb - free_gb) / total_gb) * 100.0).clamp(0.0, 100.0) as f32
        } else {
            0.0
        };
        let raw_name = d.name().to_string_lossy().trim().to_string();
        let name = if raw_name.is_empty() {
            mp.clone()
        } else {
            raw_name
        };

        out.push(DiskTelemetryDto {
            mount_point: mp,
            name,
            free_gb,
            total_gb,
            used_percent: (used_pct * 10.0).round() / 10.0,
            is_removable: d.is_removable(),
        });
    }

    out.sort_by(|a, b| a.mount_point.cmp(&b.mount_point));
    out
}

fn read_battery_status() -> (Option<f32>, Option<bool>, bool) {
    let Ok(manager) = starship_battery::Manager::new() else {
        return (None, None, false);
    };
    let Ok(mut batteries) = manager.batteries() else {
        return (None, None, false);
    };

    if let Some(Ok(bat)) = batteries.next() {
        let pct = (bat.state_of_charge().value * 100.0).clamp(0.0, 100.0);
        let charging = matches!(
            bat.state(),
            BatteryState::Charging | BatteryState::Full
        );
        return (Some((pct * 10.0).round() / 10.0), Some(charging), true);
    }

    (None, None, false)
}

fn probe_gpu_telemetry() -> (Option<f32>, Option<String>) {
    #[cfg(target_os = "macos")]
    {
        if let Ok(output) = Command::new("/usr/sbin/ioreg")
            .args(["-r", "-d", "1", "-w", "0", "-c", "IOAccelerator"])
            .output()
        {
            if output.status.success() {
                let text = String::from_utf8_lossy(&output.stdout);
                let util = extract_ioreg_number(&text, "Device Utilization %")
                    .or_else(|| extract_ioreg_number(&text, "Renderer Utilization %"))
                    .map(|v| v.clamp(0.0, 100.0));
                let model = extract_ioreg_string(&text, "model")
                    .or_else(|| Some(format!("Apple GPU ({})", std::env::consts::ARCH)));
                return (util, model);
            }
        }
        return (None, Some(format!("Apple GPU ({})", std::env::consts::ARCH)));
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        if let Ok(output) = Command::new("nvidia-smi")
            .args([
                "--query-gpu=name,utilization.gpu",
                "--format=csv,noheader,nounits",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            if output.status.success() {
                let stdout = String::from_utf8_lossy(&output.stdout);
                if let Some(line) = stdout.lines().next() {
                    let mut parts = line.split(',');
                    let name = parts.next().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
                    let util = parts
                        .next()
                        .and_then(|s| s.trim().parse::<f32>().ok())
                        .map(|v| v.clamp(0.0, 100.0));
                    return (util, name);
                }
            }
        }
        return (None, None);
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        (None, None)
    }
}

#[cfg(target_os = "macos")]
fn extract_ioreg_number(text: &str, key: &str) -> Option<f32> {
    let pattern = format!("\"{}\"=", key);
    let idx = text.find(&pattern)?;
    let tail = &text[idx + pattern.len()..];
    let num_str: String = tail
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect();
    num_str.parse::<f32>().ok()
}

#[cfg(target_os = "macos")]
fn extract_ioreg_string(text: &str, key: &str) -> Option<String> {
    let pattern = format!("\"{}\" = \"", key);
    let alt_pattern = format!("\"{}\"=\"", key);
    let (idx, len) = if let Some(i) = text.find(&pattern) {
        (i, pattern.len())
    } else if let Some(i) = text.find(&alt_pattern) {
        (i, alt_pattern.len())
    } else {
        return None;
    };
    let tail = &text[idx + len..];
    let val: String = tail.chars().take_while(|c| *c != '"').collect();
    let trimmed = val.trim().to_string();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

pub fn detect_tailscale_ip() -> Option<String> {
    let Ok(ifaces) = local_ip_address::list_afinet_netifas() else {
        return None;
    };
    for (_name, ip) in ifaces {
        if let std::net::IpAddr::V4(v4) = ip {
            let octets = v4.octets();
            // Tailscale CGNAT 100.64.0.0/10
            if octets[0] == 100 && (64..=127).contains(&octets[1]) {
                return Some(v4.to_string());
            }
        }
    }
    None
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

#[tauri::command]
pub fn get_hardware_stats(
    monitor: tauri::State<'_, std::sync::Arc<HardwareMonitor>>,
) -> HardwareStats {
    monitor.snapshot()
}

#[tauri::command]
pub fn kill_local_process(pid: u32) -> Result<String, String> {
    if pid <= 1 || pid == std::process::id() {
        return Err("Системный процесс или сам JarvisHub нельзя завершить.".to_string());
    }

    let mut sys = System::new();
    sys.refresh_processes(ProcessesToUpdate::All, true);
    let target_pid = Pid::from_u32(pid);
    let Some(proc_ref) = sys.process(target_pid) else {
        return Err(format!("Процесс PID {} не найден.", pid));
    };
    let name = proc_ref.name().to_string_lossy().to_string();
    if proc_ref.kill() {
        Ok(format!("Процесс {} (PID {}) завершён.", name, pid))
    } else {
        Err(format!(
            "Не удалось завершить процесс {} (PID {}). Возможно, требуются права администратора.",
            name, pid
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hardware_monitor_returns_valid_extended_telemetry() {
        let monitor = HardwareMonitor::new();
        let snap = monitor.snapshot();
        assert!(snap.ram_total_gb > 0.0);
        assert!(snap.uptime_seconds > 0);
        assert!(snap.top_processes.len() <= 5);
        assert!(kill_local_process(0).is_err());
        assert!(kill_local_process(std::process::id()).is_err());
    }
}
