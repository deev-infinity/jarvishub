use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use starship_battery::State as BatteryState;
use sysinfo::{Disks, System};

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
}

pub struct HardwareMonitor {
    system: Mutex<System>,
}

impl HardwareMonitor {
    pub fn new() -> Self {
        let mut sys = System::new_all();
        sys.refresh_cpu_usage();
        Self {
            system: Mutex::new(sys),
        }
    }

    pub fn snapshot(&self) -> HardwareStats {
        let (cpu_percent, ram_used_gb, ram_total_gb) = {
            let mut sys = self.system.lock().unwrap_or_else(|e| e.into_inner());
            sys.refresh_cpu_usage();
            sys.refresh_memory();

            let cpu = sys.global_cpu_usage();
            let used = sys.used_memory() as f64 / (1024.0 * 1024.0 * 1024.0);
            let total = sys.total_memory() as f64 / (1024.0 * 1024.0 * 1024.0);
            (cpu, round1(used), round1(total))
        };

        let disks = Disks::new_with_refreshed_list();
        let (disk_free_gb, disk_total_gb) = select_primary_disk(&disks);
        let (battery_percent, is_charging, has_battery) = read_battery_status();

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
        }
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

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

#[tauri::command]
pub fn get_hardware_stats(
    monitor: tauri::State<'_, std::sync::Arc<HardwareMonitor>>,
) -> HardwareStats {
    monitor.snapshot()
}
