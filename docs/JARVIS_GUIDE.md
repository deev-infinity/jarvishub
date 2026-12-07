# JarvisHub — Подробное практическое руководство

Документация составлена по фактической реализации проекта после Спринта 5 (54 инструмента агента, 9 миграций SQLite, распределённый движок, фоновые воркеры, «Глаза» и «Чёрный ящик»).

## Оглавление

1. [Обзор и архитектура JarvisHub](#1-обзор-и-архитектура-jarvishub)
2. [Подключение и связывание устройств](#2-подключение-и-связывание-устройств)
3. [Личность ассистента, интерактивное ядро и Hands-Free голос](#3-личность-ассистента-интерактивное-ядро-и-hands-free-голос)
4. [«Глаза Джарвиса» (Vision), мини-проводник дисков, управление UI/CRM и защита действий](#4-глаза-джарвиса-vision-мини-проводник-дисков-управление-uicrm-и-защита-действий)
5. [Навыки и правила с одобрением пользователя](#5-навыки-и-правила-с-одобрением-пользователя)
6. [Распределённый движок, фоновые воркеры («Паук»), браузер и «Чёрный ящик»](#6-распределённый-движок-фоновые-воркеры-паук-браузер-и-чёрный-ящик)
7. [Сборка, обновление (Mac / Windows) и troubleshooting](#7-сборка-обновление-mac--windows-и-troubleshooting)

---

## 1. Обзор и архитектура JarvisHub

**JarvisHub** — десктопное приложение на **Tauri v2** (бэкенд на **Rust**: `axum`, `tokio`, `sqlx`, `reqwest`, `sysinfo`, `starship-battery`, `arboard`, `rand`) и **React + TypeScript + Tailwind CSS + Zustand** на фронтенде.

### Основные слои архитектуры

- **Локальная база SQLite (`jarvishub.db`)** в нативной директории `app_data_dir` (`src-tauri/src/db.rs`, режим WAL, миграции 1–9):
  - `nodes`, `items` — виртуальное дерево разделов/подразделов и привязки реальных файлов/папок;
  - `peers`, `remote_items_cache`, `app_settings` — подключённые узлы, оффлайн-кэш удалённого дерева и локальные настройки (`pairing_secret`, `allowed_remote_roots`, `local_node_capabilities` и т.д.);
  - `jarvis_messages` (+ `attachment_json`) — история диалогов с ассистентом, логами инструментов и Vision-вложениями;
  - `access_profiles` — профили мобильного PWA-доступа с ролями (`admin`, `guest`, `backup`) и опциональной `target_dir`;
  - `projects` — CRM-проекты (канбан-статусы `idea` / `development` / `mvp` / `production`, задачи, команды запуска dev-сервера, ссылки на GitHub и деплой);
  - `jarvis_skills` — локальная база навыков (`skill`) и правил (`rule`);
  - `jarvis_jobs`, `jarvis_job_runs` — фоновые воркеры по расписанию и история их отчётов.
- **P2P-сервер и автообнаружение (`src-tauri/src/network/`)**:
  - HTTP/WebSocket-сервер **Axum** на TCP-порту `47821` (`DEFAULT_SERVER_PORT`);
  - UDP Beacon-автообнаружение в локальной сети на порту `47822` (`DEFAULT_DISCOVERY_PORT`);
  - встроенный веб-интерфейс **Мобильный пульт (PWA)** (`mobile_ui.rs`) по адресу `GET /mobile`.
- **Единый слепок экрана (State Awareness — `src/services/hubState.ts`)**:
  - Функция `buildHubStateSnapshot(...)` формирует актуальный JSON-снимок текущего состояния: активный экран (`explorer` / `projects`), режим источников (`local` / `remote` / `split` / `drives`), вид (`grid` / `list`), открытая модалка (`none` / `p2p_settings` / `mobile_access`), текущий раздел/подраздел, выбранный элемент, фильтры (`searchQuery`, `selectedTag`), состояние мини-проводника «Диски», подключённые пиры, проекты CRM, активные навыки, воркеры и текущая личность/режим ассистента.
  - Снимок сквозным образом передаётся в текстовый режим (`buildSystemInstruction` в `jarvisAgent.ts`) и в живой голосовой режим (`buildCompactLiveUiSummary` и `buildLiveContextInstruction` в `useGeminiLive.ts`).
- **Реестр из 54 инструментов (`TOOL_DECLARATIONS` в `src/services/jarvisAgent.ts`)**:
  - Одинаковый набор из 54 инструментов доступен как в обычном текстовом чате (Gemini REST через Rust-команду `jarvis_gemini_generate`), так и в двусторонней WebSocket-сессии **Gemini Live** (`BidiGenerateContent` в `useGeminiLive.ts`).
  - Если Gemini API не используется или недоступен для базовых локальных команд, срабатывает локальный обработчик `runOfflineCommand`.

<details>
<summary>Полный реестр из 54 инструментов (<code>TOOL_DECLARATIONS</code>)</summary>

| Категория | Инструменты |
|---|---|
| Поиск, навигация и структура хаба | `hub_list_structure`, `hub_create_section`, `hub_create_subsection`, `hub_rename_section`, `hub_delete_section`, `hub_add_item`, `hub_update_item`, `hub_remove_item`, `search_items`, `open_item` |
| Управление UI JarvisHub | `ui_set_view_mode`, `ui_open_section`, `ui_set_filters`, `ui_toggle_modal`, `ui_drives_navigate` |
| Файлы, заметки и приложения | `fs_create_directory`, `fs_move_or_copy`, `create_file`, `read_file`, `append_or_edit_file`, `create_note_or_task`, `launch_app` |
| CRM-проекты | `create_or_update_project`, `add_project_task`, `crm_toggle_task`, `crm_delete_project`, `open_project_workspace` |
| Удалённые диски и P2P-сеть | `remote_fs_roots`, `remote_fs_list`, `remote_fs_search`, `remote_fs_pull`, `transfer_item_to_peer`, `send_clipboard`, `network_sync_peer`, `network_wake_peer`, `wake_pc` |
| Система, сессия, буфер, браузер | `get_system_status`, `lock_pc`, `unlock_kids_session`, `system_power_action`, `read_local_clipboard`, `write_local_clipboard`, `open_url`, `read_active_browser_tab` |
| Vision и самообучение | `vision_capture_screen`, `skill_propose_save` |
| Распределённые узлы, воркеры, руки, Чёрный ящик | `distributed_node_capabilities`, `distributed_run_task`, `job_create`, `job_run_now`, `job_toggle`, `job_list`, `browser_automate`, `blackbox_process_note` |

</details>

---

## 2. Подключение и связывание устройств

### Связывание MacBook Pro M1 ↔ Windows ПК (например, с RTX 5060)

1. На каждом ПК откройте **Подключить второй ПК** / настройки **P2P Сеть устройств JarvisHub** (`PeerNetworkModal`, `activeModal = "p2p_settings"`).
2. При первом запуске в таблице `app_settings` автоматически генерируется криптостойкий 128-битный `pairing_secret` формата `jh-<hex>` и выбирается порт `47821` (TCP для HTTP/WebSocket, UDP `47822` для LAN-маяков).
3. **В одной Wi-Fi/LAN сети**: нажмите на обнаруженное устройство в блоке *«Обнаруженные в локальной сети (UDP Beacon)»*, вставьте `Pairing-ключ` второго ПК и (при необходимости) его MAC-адрес.
4. **Через Tailscale (вне дома / между подсетями)**:
   - Установите Tailscale на MacBook Pro M1, Windows ПК и iPhone/iPad.
   - В окне P2P-настроек укажите Tailscale-IP второго ПК (`100.x.x.x`), порт `47821` и `Pairing-ключ`.
   - При наличии пира статус синхронизируется с поддержкой оффлайн-кэша (`remote_items_cache`), переноса файлов (`POST /api/transfer/upload`, `POST /api/transfer/pull`) и обмена буфером обмена (`POST /api/clipboard`).

### Мобильный пульт (PWA) и RBAC-роли (`admin` / `guest` / `backup`)

Откройте в сайдбаре кнопку **Мобильный пульт (QR)** (`MobileAccessModal`, URL `http://<IP>:47821/mobile`):

- **LAN и Внешний URL (Tailscale)**: в модальном окне можно переключиться между локальным IP (`http://<LAN_IP>:47821`) и сохранённым внешним адресом (`mobile_external_base_url`, например Tailscale IP).
- **Токены и роли (`src-tauri/src/network/rbac.rs`)**: токены генерируются с префиксом `jhm-...`, проверяются через middleware `authenticate_request`:
  - **`admin`**: полный доступ к дереву, поиску, CRM (`/api/projects`), Wake-on-LAN (`/api/peers/{id}/wake`), управлению сессией (`/api/session/control`), чату с Джарвисом (`/api/jarvis/chat`), P2P-дискам, распределённым задачам (`/api/p2p/capabilities`, `/api/p2p/tasks/run`) и стримингу файлов.
  - **`guest`**: доступ только на чтение к разрешённым разделам (`allowedNodeIds`, фильтрация через `filter_tree_for_identity` с автоматическим раскрытием дочерних подразделов) и HTTP `Range`-стримингу медиа (`GET /api/files/{id}/stream`). Все административные маршруты возвращают `403 Forbidden`.
  - **`backup`** (*Backup — Выгрузка на SSD*): профиль для автоматической или ручной выгрузки фото/файлов с телефона на заранее заданную папку или внешний SSD (`targetDir`). Выгрузки принимаются через эндпоинт `POST /api/backup/upload` и записываются строго внутрь настроенной `targetDir`; административные и обычные гостевые роуты хаба для этой роли блокируются.

### Белый список разрешённых папок (`allowed_remote_roots`)

- В настройках P2P (`PeerNetworkModal` → **«Разрешённые корневые папки (Диски для второго ПК)»**) выберите папки или смонтированные диски/SSD, к которым разрешён доступ со второго ПК.
- Список сохраняется в SQLite (`app_settings.allowed_remote_roots`). Если список пуст, удалённый доступ к дискам устройства отключён.
- На уровне Rust (`src-tauri/src/network/remote_fs.rs`) все обращения (`/api/p2p/fs/roots`, `/api/p2p/fs/list`, `/api/p2p/fs/search`, `/api/p2p/fs/pull`) проверяются `validate_path_within_roots`: выполняются канонизация пути и защита от path traversal (`..`) и выхода по symlink за пределы разрешённых корней.

### MAC-адреса и Wake-on-LAN (WoL)

- Укажите MAC-адрес второго ПК при подключении или в карточке пира (`update_peer_mac`, поддерживаются форматы с `:` и `-`, проверяется функцией `parse_mac` в `src-tauri/src/system/wol.rs`).
- Разбудить выключенный/спящий Windows ПК можно:
  - кнопкой **WoL** на боковой панели или во вкладке **«Диски»** (`wakeActivePeer`);
  - через мобильный пульт (`POST /api/peers/{id}/wake`);
  - голосовой или текстовой командой агенту (`network_wake_peer` / `wake_pc`), например: *«Разбуди Windows ПК»*.

---

## 3. Личность ассистента, интерактивное ядро и Hands-Free голос

### Переименование ассистента и режимы роли (`Core` / `Dev` / `Ops` / `Voice`)

- **Имя ассистента**: можно изменить прямо в заголовке правой панели (`JarvisPanel` → иконка карандаша) или в **Настройках ассистента** (шестерёнка → вкладка **«Основные & Gemini»**). Новое имя подставляется в заголовок панели, плейсхолдер ввода и системный промпт (`identityLine`).
- **Переключатель режима роли** расположен в верхней полоске панели и в настройках (`PERSONA_PILLS`):
  - **`Core`**: универсальный баланс для всех задач;
  - **`Dev`**: фокус на коде, ошибках, терминале, Vision (`vision_capture_screen`) и CRM-проектах;
  - **`Ops`**: фокус на P2P-сети, дисках, WoL, бэкапах, безопасности и фоновых воркерах;
  - **`Voice`**: сверхкороткие разговорные ответы без воды («В дороге»).

### Интерактивное ядро (`JarvisCore.tsx`) и орбитальные триггеры

В центре панели отображается голографическое аудиореактивное ядро с индикацией состояния (`Ожидание`, `Скажите «Привет Джарвис»...`, `Слушаю`, `Думаю / Выполняю`, `Говорю`) и плашкой текущего инструмента (`Выполняю: <tool>`):

- **Клик по самому ядру** запускает или останавливает живую голосовую сессию **Gemini Live** (`toggleSession`).
- **Левые триггеры**:
  - **«Экран»** — снимает скриншот всего экрана (`captureVisionScreenshot("screen")`);
  - **«Брифинг»** — отправляет быстрый системный брифинг (статус устройства, текущий раздел, онлайн-пиры, открытые задачи CRM).
- **Правые триггеры**:
  - **«Голос» / «Стоп»** — дублирует переключение живого голосового режима Gemini Live;
  - **«Окно»** — снимает скриншот активного окна (`captureVisionScreenshot("active_window")`).

### Строгий текстовый режим vs Hands-Free голос (Gemini Live)

1. **Текстовый режим (по умолчанию)**:
   - При отправке текста или нажатии быстрых кнопок Джарвис отвечает **только текстом** без автоматической озвучки.
   - При желании конкретный ответ ассистента можно озвучить вручную кнопкой динамика под сообщением (`handleSpeakMessage`, `window.speechSynthesis`).
2. **Hands-Free активация по умолчанию по фразе «Привет Джарвис» (`useWakeWord.ts` + `wakeWord.ts`)**:
   - При открытии JarvisHub автоматически запускается лёгкий локальный слушатель ключевой фразы (`wakeWordEnabled` в `app_settings` по умолчанию `true`), а ядро показывает статус **«Скажите «Привет Джарвис»...»** с мягкой пульсацией кольца.
   - **Мгновенный голосовой ответ с первого раза**: сразу после распознавания «Привет <Имя>» и завершения рукопожатия `setupComplete` (с предварительным прогревом аудиовыхода, чтобы первые слоги не проглатывались) в Gemini Live немедленно отправляется запрос с `turnComplete: true` — Джарвис сразу отвечает вслух приветствием (например: *«Здравствуйте, сэр. Чем могу помочь?»*) без необходимости повторять фразу активации второй раз.
   - Детектор нормализует регистр, знаки препинания и `ё`/`е` (например, *«привет, джарвис»* / *«Привет Джарвис!»*), объединяет смежные сегменты речи (если между словами была короткая пауза) и при изменении имени ассистента (`assistantName`) автоматически синхронизирует фразу (`«Привет <Имя>»`).
   - **Команда за один вдох**: если сразу после фразы произнесена команда (например: *«Привет Джарвис, открой раздел IT»* или *«Привет Джарвис, сделай брифинг»*), после запуска Gemini Live хвост команды сразу передаётся в активную сессию без повторного произнесения.
   - **Авто-возврат в режим ожидания (экономия токенов)**: после окончания ответа и паузы тишины (по умолчанию **18 сек**, настраивается в диапазоне `5–120` сек) сессия Gemini Live аккуратно закрывается, и микрофон возвращается в локальное ожидание ключевой фразы.
   - **Управление и отключение микрофона**:
     * на бейдже под сферой и в шапке панели доступна кнопка-переключатель **«Слушать: ВКЛ» / «Микрофон выкл»** (сохраняется в `localStorage` под ключом `jarvishub_wake_word_enabled` и в `app_settings`, горячая клавиша **`Cmd+Shift+J` / `Ctrl+Shift+J`**);
     * при выключении (`false`) фоновое распознавание немедленно останавливается (`rec.abort()`), очищаются все таймеры, микрофон полностью освобождается в ОС, а сфера переходит в нейтральное состояние без анимации прослушивания;
     * кнопка **«Голос»**, кнопка микрофона в строке чата и ручной ввод продолжают работать как обычно;
     * при ручном нажатии **«Стоп»** активная Live-сессия завершается и возвращается в ожидание «Привет Джарвис» (если переключатель включён).
   - **Кроссплатформенная стабильность аудио (`macOS` и `Windows 11 WebView2 + WASAPI`)**:
     * на **macOS** используются тайминги `80 мс` после `rec.abort()` и `80 мс` lead-in для первого чанка речи;
     * на **Windows 11** применяется пауза `190 мс` перед `getUserMedia`, `100 мс` lead-in и до `3` быстрых ретраев `getUserMedia` с шагом `90 мс` на случай кратковременной занятости WASAPI; в `src-tauri/src/lib.rs` под `#[cfg(target_os = "windows")]` включено авто-разрешение микрофона в WebView2 (`PermissionRequested`), а в `useWakeWord.ts` предусмотрен лимит последовательных рестартов при ошибках (`network`, `not-allowed`, `service-not-allowed`, `audio-capture`).
   - **Настройки (`Основные & Gemini`)**:
     * тумблер **«Отзыв на “Привет Джарвис”»** (`jarvis_wake_word_enabled`, по умолчанию вкл);
     * **«Фраза активации»** (`jarvis_wake_word_phrase`) и **«Таймаут возврата в ожидание (сек)»** (`jarvis_wake_idle_timeout_sec`, по умолчанию `18`);
     * тумблер **«Запускать сразу в активном голосовом диалоге»** (`jarvis_live_auto_start`, по умолчанию выкл).
3. **Живой голосовой режим (`useGeminiLive.ts`, BidiGenerateContent)**:
   - Также включается вручную кликом по иконке микрофона, кликом по ядру/кнопке **«Голос»** или глобальным хоткеем **`Cmd/Ctrl + Shift + M`**.
   - Поддерживает мужские голоса (`Charon`, `Puck`, `Fenrir` — настраиваются в **Основные & Gemini**), непрерывный захват аудио 16 kHz Int16 PCM, прерывание модели голосом (*«можно перебить»* / кнопка **«Перебить»**) и мягкую ротацию WebSocket до лимита Google Live API (таймер на **8 мин 30 сек** + обработка `goAway` с ожиданием окончания текущей реплики).
   - **Режим «В дороге»**: во время активной Live-сессии под ядром появляется кнопка **«В дороге»**, переключающая `assistantMode` между `voice` и `core` на лету без обрыва связи.

### Горячие клавиши в интерфейсе

- **`Cmd/Ctrl + Shift + J`** — включить/выключить фоновое ожидание фразы «Привет Джарвис» (**«Слушать: ВКЛ» / «Микрофон выкл»**).
- **`Cmd/Ctrl + Shift + E`** — «Глаза Джарвиса»: моментальный скриншот экрана (и раскрытие панели ассистента при необходимости); при включённой опции *«Авто-анализ по ⌘⇧E»* сразу отправляет кадр на анализ.
- **`Cmd/Ctrl + Shift + M`** — включить/остановить живой голосовой режим Gemini Live (Hands-Free).
- **`Cmd/Ctrl + J`** — развернуть или свернуть **Пульт Джарвиса во весь экран** (Fullscreen HUD; выход также по **`Esc`**).

---

## 4. «Глаза Джарвиса» (Vision), мини-проводник дисков, управление UI/CRM и защита действий

### «Глаза Джарвиса» — Vision-режим

- Нативная команда `capture_screen(mode)` в [vision.rs](file:///Users/adyl/Desktop/Projects/jarvishub/src-tauri/src/commands/vision.rs) поддерживает захват всего экрана (`screen`) и активного окна (`active_window`) на macOS и Windows, возвращая PNG/JPEG в base64 с разрешением и временем снимка.
- Способы использования:
  1. Хоткей `Cmd/Ctrl + Shift + E`, кнопка камеры рядом с полем ввода или боковые триггеры **«Экран»** / **«Окно»** — прикрепляют превью скриншота в чат (можно задать вопрос по кадру или включить **«Авто-анализ по ⌘⇧E»**).
  2. Инструмент агента `vision_capture_screen(mode?, reason?)` — Джарвис сам делает снимок экрана или активного окна, когда вы спрашиваете *«что сейчас на экране»* или *«посмотри на ошибку в другом окне»*.

### Удалённый мини-проводник дисков (`DrivesExplorer.tsx`)

Во вкладке источника **«Диски»** (`sourceViewMode = "drives"`):
- Переключайтесь между локальным ПК (`Этот ПК`) и удалёнными пирами; при оффлайн-статусе пира доступна кнопка **WoL**.
- Просматривайте разрешённые корневые папки (`allowed_remote_roots`), переходите по вложенным каталогам с хлебными крошками, ищите файлы по имени (`remote_fs_search`) и скачивайте нужный файл на текущий ПК кнопкой скачивания (`remote_fs_pull`) с опцией **автопривязки в текущий раздел хаба**.
- Агент управляет этим экраном через инструменты `remote_fs_roots`, `remote_fs_list`, `remote_fs_search`, `remote_fs_pull` и `ui_drives_navigate`.

### Управление UI, структурой хаба и CRM через агента

- **UI и фильтры**: `ui_set_view_mode` (`local` / `remote` / `split` / `drives`), `ui_open_section` (поддерживает и фразы вроде «сюда» через `activeSection`), `ui_set_filters` (поиск и `#тег`), `ui_toggle_modal` (`p2p_settings`, `mobile_access`, `crm`, `none`), `ui_drives_navigate`.
- **Структура и файлы**: `hub_list_structure`, `hub_create_section`, `hub_create_subsection`, `hub_rename_section`, `hub_delete_section`, `hub_add_item`, `hub_update_item`, `hub_remove_item`, `fs_create_directory`, `fs_move_or_copy`, `create_file`, `read_file`, `append_or_edit_file`.
- **CRM-проекты**: `create_or_update_project`, `add_project_task`, `crm_toggle_task`, `crm_delete_project`, `open_project_workspace`.

### Защита опасных операций (`requires_confirmation`)

Следующие действия никогда не выполняются молча — перед исполнением они поднимают в интерфейсе карточку подтверждения (**«Подтвердить» / «Отмена»**) и при отказе завершаются со статусом `cancelled: true`:

| Инструмент | Что защищено |
|---|---|
| `hub_delete_section` | Удаление раздела (и его подразделов/привязок в хабе) |
| `crm_delete_project` | Удаление проекта из CRM |
| `lock_pc` | Блокировка текущего или удалённого ПК |
| `system_power_action` | Выключение (`shutdown`) или перевод в сон (`sleep`) ПК |
| `create_file` | Создание файла с флагом `overwrite: true` |
| `append_or_edit_file` | Изменение или перезапись существующего файла |
| `distributed_run_task` | Запуск `task_kind: "shell_command"` на узле |
| `browser_automate` | Наличие шага `submit_form` (отправка данных внешней веб-формы) |

---

## 5. Навыки и правила с одобрением пользователя

Система самообучения реализована в таблице `jarvis_skills` (Миграция 8, [skills.rs](file:///Users/adyl/Desktop/Projects/jarvishub/src-tauri/src/commands/skills.rs)) и работает строго по принципу **human-in-the-loop**:

1. **Предложение от агента (`skill_propose_save`)**:
   - Когда вы просите *«запомни это правило»*, *«сохрани сценарий как навык»* или агент замечает повторяемую цепочку действий, он вызывает `skill_propose_save(title, kind, content, trigger_hint?)`.
   - Этот инструмент **не пишет в SQLite напрямую**: он показывает в чате специальную карточку предложения (название, тип `Навык` или `Правило`, триггер, текст инструкции) с кнопками **«Сохранить»** и **«Отклонить»**.
   - Запись в `jarvis_skills` происходит **только после нажатия кнопки «Сохранить»**.
2. **Влияние на поведение**:
   - Все включённые (`enabled = true`) навыки и правила автоматически форматируются (`formatActiveSkillsContext`) и подмешиваются в системный контекст как текстового агента, так и Gemini Live.
3. **Управление вручную**:
   - Откройте **Настройки ассистента** (шестерёнка в панели) → вкладка **«Навыки и правила»**. Там можно создавать, редактировать, временно отключать чекбоксом **«Вкл»** и удалять записи.

---

## 6. Распределённый движок, фоновые воркеры («Паук»), браузер и «Чёрный ящик»

### Распределённый движок и маршрутизация задач между ПК

- **Теги возможностей узла (`local_node_capabilities`)**: в **Настройках ассистента → «Узлы и воркеры»** можно задать теги локальной машины (например, `apple-silicon, workers` на MacBook или `rtx5060, gpu, heavy-tasks` на Windows ПК) и флаги: *Тяжёлые задачи*, *Локальные LLM/GPU*, *Фоновые воркеры*.
- **Опрос и запуск**:
  - `distributed_node_capabilities(target_node?)` опрашивает локальный узел и/или онлайн-пиров (`GET /api/p2p/capabilities`).
  - `distributed_run_task(target_node, task_kind, ...)` отправляет задачу (`system_probe`, `url_check`, `spider_audit`, либо подтверждённую `shell_command`) на:
    - `"local"` — текущий ПК;
    - конкретное имя/ID пира (например, Windows ПК с RTX 5060);
    - `"auto"` — автоматический выбор (`choose_auto_target_peer_id`): выбирается онлайн-пир с приоритетом тегов `gpu`, `rtx`, `cuda`, `heavy` и флагов `supports_heavy_tasks` / `supports_local_models`, либо безопасный fallback на `local`.

### Фоновые воркеры и «Паук» (`jarvis_jobs`, `jarvis_job_runs`)

- **Поддерживаемые типы воркеров**:
  - `url_monitor` — периодическая проверка доступности и времени ответа списка URL;
  - `spider_audit` («Паук») — обход указанных страниц (`run_spider_audit`), извлечение `<title>`, количества ссылок и форм, проверка совпадения по заданным ключевым словам/критериям (`criteria`);
  - `distributed_task` — регулярный запуск распределённой задачи (`system_probe` / `url_check` / `spider_audit`) на локальном узле, пире или в режиме `auto`.
- **Планировщик и отчёты**:
  - Rust-планировщик (`run_jobs_scheduler_loop`) проверяет расписание каждые 30 секунд, запускает просроченные активные воркеры, записывает подробный отчёт в `jarvis_job_runs` и обновляет UI по событию `jobs-updated`.
  - Управлять можно как через вкладку **«Узлы и воркеры»** (и быстрый индикатор с числом активных воркеров в шапке панели), так и инструментами агента: `job_create`, `job_run_now`, `job_toggle`, `job_list` (или оффлайн-командой `воркеры` / `паук`).

### Безопасная автоматизация браузера (`browser_automate`)

Инструмент `browser_automate(steps)` выполняет цепочку шагов через нативный HTTP/браузерный слой ([browser.rs](file:///Users/adyl/Desktop/Projects/jarvishub/src-tauri/src/commands/browser.rs)):
- `fetch_inspect` — загрузка HTML-страницы, проверка статуса, задержки, заголовка, наличия форм и поиск ключевых слов (`keywords`);
- `open_tab` — открытие URL в системном браузере;
- `read_active_tab` — чтение URL, заголовка и текста текущей вкладки (macOS Chrome/Safari и др.);
- `submit_form` — отправка формы (`GET` / `POST` с `fields_json`). **Защита**: блокируется на уровне Rust без `confirm_external_submit = true` и всегда вызывает карточку подтверждения пользователя на фронтенде перед выполнением.

### «Чёрный ящик» (`blackbox_process_note`)

Быстрый разбор сырых мыслей, голосовых заметок, JSON, URL, чек-листов и стек-трейсов ошибок (`src/services/blackbox.ts`):
- Кнопка **«Чёрный ящик»** в нижней панели **«Из буфера»** (рядом с `Перевести`, `Выжимка`, `Ответить`, `Разобрать код`) или команда/инструмент `blackbox_process_note(text?, source?, output_kind?, title?, save_as_note?, section_name_or_id?)`.
- Автоматически определяет тип контента (`url`, `json`, `code_error`, `checklist`, `idea`), извлекает ссылки и пункты задач и формирует чистый Markdown (`note`, `spec` или `checklist`).
- При `save_as_note: true` сохраняет готовый `.md`-файл на диск (`createNoteFile`) и сразу привязывает его в указанный или активный раздел JarvisHub.

---

## 7. Сборка, обновление (Mac / Windows) и troubleshooting

### Команды разработки и тестирования

```bash
# 1. Установка зависимостей
npm install

# 2. Юнит-тесты фронтенда (State Awareness, Blackbox, 54 инструмента и confirmation-gates)
npm test

# 3. Проверка TypeScript и продакшн-сборка фронтенда
npm run build

# 4. Проверка и юнит-тесты Rust-бэкенда (на macOS при установленных Xcode CLT)
DEVELOPER_DIR=/Library/Developer/CommandLineTools cargo check --manifest-path src-tauri/Cargo.toml
DEVELOPER_DIR=/Library/Developer/CommandLineTools cargo test --manifest-path src-tauri/Cargo.toml

# 5. Релизная сборка нативного приложения
npm run tauri build
```

### Обновление и пересборка через GitHub (MacBook Pro M1 и Windows ПК)

Репозиторий синхронизирует исходный код между обоими ПК через GitHub, а локальные БД (`jarvishub.db`), API-ключи и `pairing_secret` остаются на каждом устройстве:

1. **На MacBook (после `git pull`)**:
   ```bash
   npm install
   npm run tauri build
   # Готовый бандл: src-tauri/target/release/bundle/macos/JarvisHub.app
   # Для обновления установленного приложения:
   pkill -x JarvisHub || true
   rm -rf /Applications/JarvisHub.app
   cp -R src-tauri/target/release/bundle/macos/JarvisHub.app /Applications/
   open /Applications/JarvisHub.app
   ```
2. **На Windows ПК (после `git pull`)**:
   ```powershell
   npm install
   npm run tauri build
   # Инсталлятор / бинарник появятся в src-tauri\target\release\
   # При необходимости обновить автозапуск фоновой ноды (от Администратора):
   powershell -ExecutionPolicy Bypass -File .\scripts\install-windows-service.ps1 -ExePath "C:\Path\To\jarvishub.exe"
   ```

### Базовый troubleshooting

| Проблема | Что проверить |
|---|---|
| `cargo check` / `cargo test` на macOS падает на поиске SDK / C++ заголовков | Убедитесь, что установлены Command Line Tools (`xcode-select --install`), или передайте `DEVELOPER_DIR=/Library/Developer/CommandLineTools`. |
| Второй ПК не виден или «Диски» показывают ошибку доступа | Проверьте порт TCP `47821` (и UDP `47822` для LAN) в брандмауэре, совпадение `Pairing-ключа` и добавьте нужные папки в *«Разрешённые корневые папки»* на целевом ПК. Для доступа вне дома используйте Tailscale IP (`100.x.x.x`). |
| `browser_automate` / `read_active_browser_tab` не читает Chrome на macOS | Включите в Google Chrome: **Вид → Разработчикам → Разрешить JavaScript из Apple Events** и дайте разрешение в *Системные настройки → Конфиденциальность и безопасность → Автоматизация*. |
| Gemini Live обрывает или не стартует голосовую сессию | Проверьте Gemini API Key в настройках ассистента (**Основные & Gemini**) и микрофонный доступ для JarvisHub в настройках ОС; при долгом диалоге используется авто-ротация сессии каждые 8.5 минут. |
| Wake-on-LAN не будит Windows ПК | Включите *Wake on Magic Packet* в BIOS/UEFI и свойствах сетевого адаптера Windows и проверьте правильность MAC-адреса в P2P-настройках пира. |
| Роль `Guest` или `Backup` получает `403 Forbidden` | Это ожидаемое поведение RBAC: `guest` ограничен чтением разрешённых `allowedNodeIds` и медиа-стримингом, а `backup` разрешена только выгрузка в `POST /api/backup/upload`. Для полного управления создайте или выберите токен с ролью `admin`. |
