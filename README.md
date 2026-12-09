# JarvisHub

Кроссплатформенная экосистема и персональный AI-оператор для **macOS (Apple Silicon)** и **Windows 11**: адаптивный 3-колоночный рабочий хаб, настольный виджет **«Мини-Джарвис»**, **Штаб (War Room)**, **64 нативных инструмента**, **State Awareness**, Vision («Глаза Джарвиса»), **Gemini Live**, долговременная память (`jarvis_memory.db`), **JarvisDrop**, **Мобильный пульт (PWA)** с PIN-доступом и **расширение для Google Chrome / Opera**.

> Подробное руководство пользователя и разработчика с примерами сценариев, хоткеями, реестром инструментов и troubleshooting вынесено в **[docs/JARVIS_GUIDE.md](docs/JARVIS_GUIDE.md)**.

## Быстрая навигация по руководству

- [Обзор и архитектура (Tauri + Rust + React, State Awareness, 54 инструмента)](docs/JARVIS_GUIDE.md#1-обзор-и-архитектура-jarvishub)
- [Подключение устройств, P2P (47821/47822), Tailscale, PWA (admin/guest/backup), диски и WoL](docs/JARVIS_GUIDE.md#2-подключение-и-связывание-устройств)
- [Личность ассистента, интерактивное ядро и Hands-Free голос](docs/JARVIS_GUIDE.md#3-личность-ассистента-интерактивное-ядро-и-hands-free-голос)
- [«Глаза Джарвиса» (Vision), мини-проводник дисков, управление UI/CRM и защита действий](docs/JARVIS_GUIDE.md#4-глаза-джарвиса-vision-мини-проводник-дисков-управление-uicrm-и-защита-действий)
- [Навыки и правила с одобрением пользователя (`jarvis_skills`)](docs/JARVIS_GUIDE.md#5-навыки-и-правила-с-одобрением-пользователя)
- [Распределённый движок, воркеры («Паук»), браузер и «Чёрный ящик»](docs/JARVIS_GUIDE.md#6-распределённый-движок-фоновые-воркеры-паук-браузер-и-чёрный-ящик)
- [Сборка, обновление (Mac / Windows) и troubleshooting](docs/JARVIS_GUIDE.md#7-сборка-обновление-mac--windows-и-troubleshooting)

## Ключевые возможности

- **Виртуальный проводник + SQLite (`jarvishub.db`, миграции 1–9)**: привязка файлов и папок на диске, структура разделов/подразделов, теги, заметки, поиск, запуск в системном проводнике, **Cursor**, **VS Code** и терминале.
- **P2P Mesh (TCP `47821` / UDP `47822`) + Tailscale + Мини-проводник дисков**: связь macOS ↔ Windows 11, оффлайн-кэш дерева, передача файлов и буфера обмена, **Wake-on-LAN** по MAC-адресу, белый список `allowed_remote_roots` с защитой от path traversal.
- **ИИ-агент (54 инструмента + State Awareness)**:
  - **Текстовый режим по умолчанию** (без автоматической озвучки, при необходимости озвучка конкретного сообщения по клику) и двусторонний **Gemini Live** (`Charon` / `Puck` / `Fenrir`, мягкая ротация WebSocket раз в ~8.5 мин, режим **«В дороге»**, хоткей `Cmd/Ctrl + Shift + M`).
  - **Интерактивное ядро (`JarvisCore`)**: смена имени и роли (`Core` / `Dev` / `Ops` / `Voice`), клик для голоса и триггеры **«Экран»**, **«Брифинг»**, **«Голос»**, **«Окно»**.
  - **«Глаза Джарвиса» (Vision)**: захват экрана или активного окна (`Cmd/Ctrl + Shift + J`, `vision_capture_screen`).
  - **Навыки и правила (`jarvis_skills`)**: предложение через `skill_propose_save` и сохранение в БД строго по кнопке **«Сохранить»**.
  - **Защита опасных действий (`requires_confirmation`)**: подтверждение в UI перед удалением разделов/проектов, блокировкой/выключением ПК, перезаписью файлов, `shell_command` и отправкой веб-форм (`submit_form`).
- **Распределённый движок, «Паук», «Руки» и «Чёрный ящик»**:
  - Теги возможностей узла (`apple-silicon`, `rtx5060`, `gpu`, `heavy-tasks`) и авто-маршрутизация задач между ПК (`distributed_run_task`);
  - Фоновые воркеры (`url_monitor`, `spider_audit`, `distributed_task`) с расписанием и отчётами (`jarvis_jobs`, `jarvis_job_runs`);
  - Безопасные сценарии веб-проверок (`browser_automate`) и разбор сырых заметок/буфера в структурированный Markdown (`blackbox_process_note`).
- **Мобильный пульт (PWA) + RBAC (`admin` / `guest` / `backup`)**: доступ по QR-коду на `/mobile`, фильтрация по разрешённым разделам для `guest`, выгрузка бэкапов в целевую папку/SSD (`POST /api/backup/upload`) для роли `backup`, HTTP `Range`-стриминг медиа.
- **CRM IT-проектов**: Kanban-доска (`Идея` / `В разработке` / `MVP` / `Продакшн`), чек-листы задач, запуск **Dev-сервера**, **Cursor**/**VS Code** и переходы на GitHub/деплой.

## Стек

- **Desktop**: Tauri v2, Rust (`axum`, `tokio`, `sqlx`, `reqwest`, `sysinfo`, `starship-battery`, `arboard`, `rand`)
- **Frontend**: React 18, TypeScript, Tailwind CSS, Zustand, Lucide Icons, `qrcode.react`
- **Database**: SQLite через `tauri-plugin-sql` (автоинициализация в `app_data_dir`, миграции 1–9)

## Быстрый старт и обновление

### macOS (Apple Silicon)
```bash
npm install
npm test
npm run build
DEVELOPER_DIR=/Library/Developer/CommandLineTools cargo check --manifest-path src-tauri/Cargo.toml
DEVELOPER_DIR=/Library/Developer/CommandLineTools cargo test --manifest-path src-tauri/Cargo.toml

# Автосборка, стабильная локальная подпись, сброс TCC ScreenCapture и установка в /Applications:
npm run build:mac
```

### Windows 11 (обновление и сборка одной командой)
```powershell
git pull && npm install && npm run build:extension && npm run tauri build
```
Или используйте скрипт:
```powershell
git pull && npm run setup:win
```
Готовое расширение для **Chrome / Opera** собирается в `browser-extension/dist/` (инструкция загрузки в [browser-extension/README.md](browser-extension/README.md)).

Для настройки фоновой службы Windows 11 используйте [scripts/install-windows-service.ps1](scripts/install-windows-service.ps1) (запускает ноду до входа пользователя и открывает TCP `47821` / UDP `47822` в брандмауэре). Подробнее о работе 24/7 на macOS, Tailscale, правах Google Chrome и troubleshooting читайте в **[docs/JARVIS_GUIDE.md](docs/JARVIS_GUIDE.md)**.
