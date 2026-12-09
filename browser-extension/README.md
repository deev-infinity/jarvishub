# JarvisHub Companion — расширение для Google Chrome и Opera (Manifest V3)

Расширение соединяет **Google Chrome** и **Opera** с локальным десктопным приложением **JarvisHub** по WebSocket и HTTP LAN Bridge.

## Возможности
1. **Рабочий дашборд новой вкладки (`newtab.html`)**:
   - **Левая колонка**: закреплённые сайты и рабочие ссылки с категориями, перестановкой (`↑`/`↓`) и синхронизацией в `jarvis_memory.db`.
   - **Центральная колонка**: живой список открытых вкладок (`chrome.tabs`), быстрый переход/закрытие/перезагрузка/группировка, история (`chrome.history`) и поиск Google / YouTube.
   - **Правая колонка**: синхронизированный с ПК/PWA чат Джарвиса, орбитальное ядро и быстрые команды (`Экран ПК`, `Мини-Джарвис`, `Буфер → ПК`).
   - Адаптивная сетка с переключением видимости каждой колонки и пресетов раскладки.
2. **Прямое управление браузером из JarvisHub (`background.ts`)**:
   - Подключение по `ws://<LAN_IP>:<port>/ws?token=...&pin=...&client=extension&browser=<chrome|opera>` с авто-переподключением.
   - Инструменты агента `browser_tabs_control` (`list_tabs`, `open_tab`, `switch_tab`, `close_tab`, `reload_tab`, `duplicate_tab`, `group_tabs`, `open_window`) и `browser_dom_interact` (`read_page`, `extract_links`, `click_element`, `fill_input`, `scroll_page`).
3. **Popup и Side Panel (`popup.html`, `sidepanel.html`)**:
   - Быстрая отправка URL/выделения в буфер ПК, сохранение страницы в `~/Downloads/JarvisDrop`, отправка файлов через `JarvisDrop`, разовый скриншот экрана ПК и чат с контекстом текущей вкладки.

## Сборка

Из корня репозитория `jarvishub/`:
```bash
npm run build:extension
```
Либо из директории `browser-extension/`:
```bash
npm run build
```
Готовые файлы расширения собираются в `browser-extension/dist/`.

## Установка в Google Chrome
1. Откройте `chrome://extensions`.
2. Включите **Режим разработчика** (*Developer mode*) в правом верхнем углу.
3. Нажмите **Загрузить распакованное расширение** (*Load unpacked*).
4. Выберите папку `jarvishub/browser-extension/dist`.
5. Откройте новую вкладку или нажмите иконку расширения, выберите **«🔑 Привязать PIN»** и введите адрес (`http://127.0.0.1:47821`) и 6-значный PIN из окна QR/Мобильного пульта в JarvisHub.

## Установка в Opera / Opera One
1. Откройте `opera://extensions`.
2. Включите **Режим разработчика** (*Developer mode*).
3. Нажмите **Загрузить распакованное расширение** (*Load unpacked*).
4. Выберите папку `jarvishub/browser-extension/dist`.
5. Если Opera спросит подтверждение переопределения стартовой страницы / новой вкладки, подтвердите его (при желании боковую панель можно открыть через popup -> **«Боковая»**).
6. Нажмите **«🔑 Привязать PIN»** и введите адрес JarvisHub и 6-значный PIN.
