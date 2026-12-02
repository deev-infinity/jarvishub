# JarvisHub

Кроссплатформенный виртуальный файловый проводник, P2P-мост между **macOS (Apple Silicon)** и **Windows 11**, голосовой AI-ассистент с **Jarvis Neural Core**, встроенный **Мобильный пульт (PWA)** для iPhone/iPad и **CRM-доска IT-проектов** с мгновенным запуском рабочего окружения.

## Возможности
- **Виртуальный проводник + SQLite (`jarvishub.db`)**: привязка реальных папок и файлов на диске, теги, заметки, мгновенный поиск, запуск в системном проводнике, **Cursor**, **VS Code** и терминале.
- **P2P Mesh между macOS и Windows 11**: локальный HTTP/WebSocket-сервер (`47821`) и UDP-автообнаружение (`47822`), оффлайн-кэш структуры второго ПК, прямой перенос файлов/папок и синхронизация буфера обмена.
- **Jarvis Neural Core (AI + Голос + Tool Calling)**: голографическая сфера, голосовой ввод/вывод, интеграция с Gemini API (с безопасным offline fallback), поиск и запуск программ (`launch_app`), работа с файлами на диске (редактирование только после подтверждения в UI), чтение активной вкладки браузера.
- **Удалённое управление и Мобильный пульт (PWA)**: Wake-on-LAN, блокировка экрана и сессия `Kids` с авто-таймером, системный трей / Menu Bar 24/7, мониторинг CPU/RAM/SSD/батареи, веб-пульт `http://<IP>:47821/mobile` с QR-кодами, RBAC (`Admin` / `Guest`) и HTTP `Range`-стримингом видео/аудио.
- **CRM IT-проектов**: Kanban-доска (`Идея` / `В разработке` / `MVP` / `Продакшн`) и список, интерактивный чек-лист задач с прогресс-баром, запуск **Cursor**, **VS Code**, **Dev-сервера** в терминале, переходы на **GitHub** и деплой в 1 клик, управление проектами через Джарвиса и с мобильного PWA.

## Стек
- **Desktop**: Tauri v2, Rust (`axum`, `tokio`, `sqlx`, `sysinfo`, `starship-battery`, `arboard`, `reqwest`, `rand`)
- **Frontend**: React, TypeScript, Tailwind CSS, Zustand, Lucide Icons, `qrcode.react`
- **Database**: SQLite через `tauri-plugin-sql` (автоинициализация в нативной `app_data_dir`, миграции 1–5)

---

## Настройка macOS (Главный хаб 24/7)

### 1. Сборка и запуск из исходников
Требования: Node.js 20/22+, Rust toolchain, Xcode Command Line Tools (`xcode-select --install`).

```bash
npm install
npm run tauri dev
```

Релизная сборка `.app` и `.dmg` (Apple Silicon):

```bash
npm run tauri build
# Артефакты появятся в:
# src-tauri/target/release/bundle/macos/JarvisHub.app
# src-tauri/target/release/bundle/dmg/JarvisHub_*.dmg
```

### 2. Работа 24/7 и удалённый доступ через Tailscale
- **Отключение сна от сети (AC Power)**: чтобы MacBook не засыпал с закрытой или открытой крышкой при питании от розетки и продолжал обслуживать P2P Mesh / Мобильный пульт:
  ```bash
  sudo pmset -c sleep 0 displaysleep 10
  ```
- **Удалённый доступ вне дома (Tailscale)**: установите [Tailscale](https://tailscale.com/) на MacBook, Windows ПК и iPhone. После подключения используйте Tailscale-IP (`100.x.x.x`) в настройках пира или открывайте Мобильный пульт по адресу `http://<TAILSCALE_IP>:47821/mobile`.
- **Фоновый режим**: при закрытии окна крестиком JarvisHub сворачивается в Menu Bar; HTTP-сервер, WebSocket и PWA продолжают работать.

### 3. Разрешение на чтение вкладок Google Chrome
Чтобы Джарвис мог читать заголовок, URL и текст активной вкладки Google Chrome через команду `read_active_browser_tab`:
1. Откройте **Google Chrome**.
2. В верхнем меню выберите **View → Developer → Allow JavaScript from Apple Events** (Вид → Разработчикам → Разрешить JavaScript из Apple Events).
3. При первом запросе macOS подтвердите разрешение автоматизации Chrome в системном диалоге (или в *Системные настройки → Конфиденциальность и безопасность → Автоматизация*).

---

## Настройка Windows 11 (Второй ПК)

### Автозапуск фоновой ноды до входа пользователя
Запустите PowerShell **от имени Администратора** в корне репозитория и выполните:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-windows-service.ps1 -ExePath "C:\Path\To\jarvishub.exe"
```

Скрипт:
1. Создаст задачу планировщика `JarvisHubBackgroundNode` с триггером `AtStartup` от имени `SYSTEM` (сервер доступен даже на экране блокировки).
2. Откроет входящие порты TCP `47821` (HTTP/WebSocket/PWA) и UDP `47822` (LAN Discovery) в Windows Defender Firewall.

### Подготовка Wake-on-LAN и детского аккаунта `Kids`
- **Wake-on-LAN**: включите *Wake on Magic Packet* / *Power On By PCI-E* в BIOS/UEFI и в свойствах сетевого адаптера Windows (Диспетчер устройств → Свойства адаптера → Дополнительно / Управление электропитанием), затем укажите MAC-адрес ПК в настройках пира в JarvisHub.
- **Детская/гостевая сессия `Kids`**: создайте в Windows стандартную учётную запись с именем `Kids` (или настроенную задачу планировщика `JarvisKidsLogin`). После истечения выбранного таймера (30 / 60 / 120 мин) JarvisHub автоматически заблокирует экран через `LockWorkStation`.

---

## Сетевой мост и безопасность
- При первом запуске в `app_settings` генерируется криптостойкий `pairing_secret` (`jh-...`) и начальный профиль мобильного доступа `Admin` (`jhm-...`).
- Приватные ключи (Gemini API key, `pairing_secret`, токены PWA) хранятся только локально в `jarvishub.db` на вашем устройстве и никогда не сохраняются в репозитории.
- Мобильные роуты (`/api/projects`, `/api/peers/.../wake`, `/api/system/session`, `/api/assistant/...`) защищены RBAC-проверкой: роль `Guest` получает доступ только к разрешённым разделам проводника и медиа-стримингу, а административные операции возвращают `403 Forbidden`.
