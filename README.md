# JarvisHub

Кроссплатформенный виртуальный файловый проводник, P2P-мост между **macOS (Apple Silicon)** и **Windows 11**, голосовой AI-ассистент с **Jarvis Neural Core** и встроенный **Мобильный пульт (PWA)** для iPhone/iPad.

## Стек
- **Desktop**: Tauri v2, Rust (`axum`, `tokio`, `sqlx`, `sysinfo`, `starship-battery`, `arboard`)
- **Frontend**: React, TypeScript, Tailwind CSS, Zustand, Lucide Icons, `qrcode.react`
- **Database**: SQLite через `tauri-plugin-sql` (автоинициализация в нативной `app_data_dir`)

## Быстрый старт (Development)

```bash
npm install
npm run tauri dev
```

> На macOS с несколькими версиями Node.js убедитесь, что используется Node 20/22+ (`export PATH="/opt/homebrew/opt/node@22/bin:$PATH"`).

## Сборка для продакшена

```bash
npm run tauri build
```

## Сетевой мост P2P Mesh и Мобильный пульт (PWA)
- При запуске поднимается локальный сервер `axum` на порту **`47821`** и UDP-маяк автообнаружения на порту **`47822`**.
- При первом старте в `app_settings` генерируется криптостойкий `pairing_secret` (`jh-...`) и начальный мобильный профиль `Admin` (`jhm-...`).
- При закрытии окна крестиком JarvisHub сворачивается в системный трей / Menu Bar, чтобы HTTP-сервер и PWA продолжали работать 24/7.
- Мобильный пульт доступен по адресу `http://<IP_ВАШЕГО_ХАБА>:47821/mobile` (через QR-код в окне **«Мобильный пульт (QR)»**) с поддержкой ролей **Admin** и **Guest** и HTTP `Range`-стримингом медиа для iOS Safari.

## Установка автозапуска на Windows 11 (до входа в систему)

Запустите PowerShell **от имени Администратора** и выполните:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-windows-service.ps1 -ExePath "C:\Path\To\jarvishub.exe"
```

Скрипт:
1. Создаст задачу планировщика `JarvisHubBackgroundNode` с триггером `AtStartup` от имени `SYSTEM` (запуск до входа пользователя).
2. Откроет входящие порты TCP `47821` (HTTP/WebSocket/PWA) и UDP `47822` (LAN Discovery) в Windows Defender Firewall.

### Подготовка Wake-on-LAN и детского аккаунта `Kids` (Windows)
- Для Wake-on-LAN включите **Wake on Magic Packet** в настройках сетевого адаптера Windows и BIOS/UEFI, а затем укажите MAC-адрес ПК в окне настроек пира JarvisHub.
- Для удалённого переключения в гостевую/детскую учётную запись создайте на Windows стандартного пользователя `Kids` (или задачу планировщика `JarvisKidsLogin`). После истечения заданного таймера (30/60/120 мин) JarvisHub автоматически вызовет `LockWorkStation`.
