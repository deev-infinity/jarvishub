import { useJarvisStore } from "../store/useJarvisStore";
import type {
  ItemRecord,
  JarvisMessageAttachment,
  JarvisMessageRecord,
  JarvisToolCallLog,
  PendingActionConfirmation,
  ProjectRecord,
  ProjectStatus,
} from "../types";
import {
  classifyBlackboxContent,
  structureBlackboxMarkdown,
} from "./blackbox";
import { getSetting, insertItem } from "./database";
import {
  buildHubStateSnapshot,
  buildHubStructureData,
  buildLiveBriefingData,
  buildPersonaSystemDirective,
  formatActiveSkillsContext,
  formatHubNodePath as formatNodePathFromList,
  normalizeFilterArgs,
  normalizeSourceViewMode,
  planUiToggleModal,
  resolveHubNodeFromState,
  resolveRemotePeerFromState,
  resolveTargetPeerOrLocalFromState,
} from "./hubState";
import { formatMemoryContextForPrompt } from "./layoutConfig";
import {
  assistantCreateFile,
  assistantEditFile,
  assistantReadFile,
  browserAutomate,
  browserCompanionCommand,
  browserCompanionStatus,
  captureScreen,
  controlLocalSession,
  controlPeerSession,
  copyToClipboard,
  createNoteFile,
  fsCreateDirectory,
  fsMoveOrCopy,
  getActiveWindowContext,
  getGeminiApiKey,
  getPeerCapabilities,
  inspectPath,
  jarvisGeminiGenerate,
  launchApp,
  listOrManageFiles,
  notifyPeersTreeChanged,
  openInEditor,
  openInSystem,
  openInTerminal,
  openMainWindow,
  openUrl,
  openUrlOrSearch,
  openWidgetWindow,
  hideWidgetWindow,
  setWidgetAlwaysOnTop,
  readActiveBrowserTab,
  readLocalClipboard,
  remoteFsList,
  remoteFsPull,
  remoteFsRoots,
  remoteFsSearch,
  runDistributedTask,
  runProjectDevServer,
  sendClipboardToPeer,
  transferToPeer,
  wakePeer,
} from "./tauri";

interface GeminiPart {
  text?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
  functionCall?: {
    name: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    name: string;
    response: Record<string, unknown>;
  };
}

interface GeminiCandidate {
  content?: {
    role?: string;
    parts?: GeminiPart[];
  };
}

interface GeminiResponse {
  candidates?: GeminiCandidate[];
}

export interface AgentTurnResult {
  replyText: string;
  toolCalls: JarvisToolCallLog[];
  usedOfflineFallback: boolean;
}

export const TOOL_DECLARATIONS = [
  {
    name: "search_items",
    description:
      "Поиск файлов, папок и проектов в JarvisHub по названию, тегам, пути или заметкам (включая кэш второго ПК).",
    parameters: {
      type: "OBJECT",
      properties: {
        query: {
          type: "STRING",
          description: "Поисковый запрос (ключевое слово, тег или часть имени).",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "open_item",
    description:
      "Открыть привязанный элемент JarvisHub на текущем компьютере в системе, VS Code, Cursor или терминале.",
    parameters: {
      type: "OBJECT",
      properties: {
        item_id: {
          type: "INTEGER",
          description: "Числовой ID элемента из таблицы items.",
        },
        mode: {
          type: "STRING",
          enum: ["system", "vscode", "cursor", "terminal"],
          description:
            "Режим открытия: system (Finder/Explorer), vscode, cursor или terminal.",
        },
      },
      required: ["item_id", "mode"],
    },
  },
  {
    name: "create_note_or_task",
    description:
      "Создать реальный Markdown-файл заметки или задачи и привязать его в указанный раздел JarvisHub.",
    parameters: {
      type: "OBJECT",
      properties: {
        title: {
          type: "STRING",
          description: "Краткий заголовок заметки или задачи.",
        },
        content: {
          type: "STRING",
          description: "Текст заметки или задачи.",
        },
        section: {
          type: "STRING",
          description:
            "Название раздела или подраздела JarvisHub (например: Проекты, Документация, Бизнес).",
        },
      },
      required: ["title", "content"],
    },
  },
  {
    name: "transfer_item_to_peer",
    description:
      "Перенести физический файл или папку с этого ПК на подключённый второй ПК по локальной сети.",
    parameters: {
      type: "OBJECT",
      properties: {
        item_id: {
          type: "INTEGER",
          description: "Числовой ID локального элемента из таблицы items.",
        },
        peer_name_or_id: {
          type: "STRING",
          description: "Необязательное имя, IP или ID второго ПК.",
        },
      },
      required: ["item_id"],
    },
  },
  {
    name: "send_clipboard",
    description:
      "Отправить текст (или текущий локальный буфер обмена, если text не указан) в системный буфер обмена подключённого второго компьютера.",
    parameters: {
      type: "OBJECT",
      properties: {
        text: {
          type: "STRING",
          description: "Необязательный текст для отправки в буфер обмена второго ПК. Если не задан — отправляется текущий буфер этого ПК.",
        },
        peer_name_or_id: {
          type: "STRING",
          description: "Необязательное имя, IP или ID второго ПК.",
        },
      },
    },
  },
  {
    name: "get_system_status",
    description:
      "Получить текущую сводку по этому устройству, подключённым пирам в сети, разделам и количеству элементов.",
    parameters: {
      type: "OBJECT",
      properties: {},
    },
  },
  {
    name: "wake_pc",
    description:
      "Разбудить второй компьютер по локальной сети через Wake-on-LAN (Magic Packet).",
    parameters: {
      type: "OBJECT",
      properties: {
        peer_id: {
          type: "INTEGER",
          description: "Необязательный ID пира. Если не указан, используется активный второй ПК.",
        },
      },
    },
  },
  {
    name: "lock_pc",
    description:
      "Мгновенно заблокировать экран компьютера (требует подтверждения пользователя в UI).",
    parameters: {
      type: "OBJECT",
      properties: {
        target: {
          type: "STRING",
          enum: ["peer", "local"],
          description: "Кого заблокировать: peer (второй ПК, по умолчанию) или local (этот ПК).",
        },
        requires_confirmation: {
          type: "BOOLEAN",
          description: "Системная блокировка экрана всегда проходит через подтверждение пользователя.",
        },
      },
    },
  },
  {
    name: "unlock_kids_session",
    description:
      "Открыть детский/гостевой аккаунт Kids с опциональным таймером автоматической блокировки экрана.",
    parameters: {
      type: "OBJECT",
      properties: {
        duration_minutes: {
          type: "INTEGER",
          description: "Время в минутах (например 30, 60, 120) до автоматической блокировки экрана.",
        },
        target: {
          type: "STRING",
          enum: ["peer", "local"],
          description: "На каком ПК открыть сессию Kids (peer или local).",
        },
      },
    },
  },
  {
    name: "launch_app",
    description:
      "Запустить любую установленную программу на текущем ПК (поддерживает нечёткий поиск и русские названия, например «курсор» -> Cursor, «хром» -> Google Chrome).",
    parameters: {
      type: "OBJECT",
      properties: {
        app_name: {
          type: "STRING",
          description: "Название программы для запуска.",
        },
      },
      required: ["app_name"],
    },
  },
  {
    name: "create_file",
    description:
      "Создать новый файл (скрипт, код, конфиг, документ) на диске и привязать его в JarvisHub ТОЛЬКО когда пользователь прямо просит написать код/скрипт/документ. ЗАПРЕЩЕНО использовать как костыль для создания разделов, подразделов, папок, переноса файлов или привязки к разделам — для этого есть hub_create_section, hub_create_subsection, fs_create_directory, fs_move_or_copy и hub_add_item.",
    parameters: {
      type: "OBJECT",
      properties: {
        path_or_name: {
          type: "STRING",
          description: "Имя файла (например script.py) или полный путь.",
        },
        content: {
          type: "STRING",
          description: "Содержимое файла.",
        },
        node_id: {
          type: "INTEGER",
          description: "Необязательный ID раздела JarvisHub для привязки.",
        },
        overwrite: {
          type: "BOOLEAN",
          description: "Разрешить перезапись, если файл уже существует (по умолчанию false).",
        },
      },
      required: ["path_or_name", "content"],
    },
  },
  {
    name: "read_file",
    description:
      "Прочитать содержимое текстового файла или кода на диске (до 32 КБ) по пути или item_id для анализа.",
    parameters: {
      type: "OBJECT",
      properties: {
        path_or_item_id: {
          type: "STRING",
          description: "Полный путь к файлу или числовой item_id / имя элемента.",
        },
      },
      required: ["path_or_item_id"],
    },
  },
  {
    name: "append_or_edit_file",
    description:
      "Дописать в конец или заменить содержимое файла (всегда запрашивает подтверждение пользователя в интерфейсе).",
    parameters: {
      type: "OBJECT",
      properties: {
        path_or_item_id: {
          type: "STRING",
          description: "Полный путь к файлу или числовой item_id.",
        },
        content: {
          type: "STRING",
          description: "Новый или дописываемый текст.",
        },
        mode: {
          type: "STRING",
          enum: ["append", "replace"],
          description: "Режим: append (дописать) или replace (заменить).",
        },
      },
      required: ["path_or_item_id", "content", "mode"],
    },
  },
  {
    name: "open_url",
    description:
      "Открыть веб-ссылку (только http:// или https://) в браузере по умолчанию.",
    parameters: {
      type: "OBJECT",
      properties: {
        url: {
          type: "STRING",
          description: "URL вида https://...",
        },
      },
      required: ["url"],
    },
  },
  {
    name: "read_active_browser_tab",
    description:
      "Получить URL, заголовок и текст активной вкладки Safari / Google Chrome на macOS (или из буфера обмена) для пересказа или разбора.",
    parameters: {
      type: "OBJECT",
      properties: {},
    },
  },
  {
    name: "read_local_clipboard",
    description:
      "Прочитать текст из системного буфера обмена текущего компьютера.",
    parameters: {
      type: "OBJECT",
      properties: {},
    },
  },
  {
    name: "write_local_clipboard",
    description:
      "Записать текст в системный буфер обмена текущего компьютера.",
    parameters: {
      type: "OBJECT",
      properties: {
        text: {
          type: "STRING",
          description: "Текст для копирования в буфер обмена.",
        },
      },
      required: ["text"],
    },
  },
  {
    name: "create_or_update_project",
    description:
      "Создать новый проект или обновить существующий проект на CRM-доске JarvisHub (статус, стек, путь, GitHub, деплой, dev-команда, приоритет).",
    parameters: {
      type: "OBJECT",
      properties: {
        title: {
          type: "STRING",
          description: "Название проекта (например, Viva Globe Studio).",
        },
        status: {
          type: "STRING",
          enum: ["idea", "development", "mvp", "production"],
          description: "Статус проекта: idea, development, mvp или production.",
        },
        description: {
          type: "STRING",
          description: "Краткое описание проекта.",
        },
        stack: {
          type: "STRING",
          description: "Стек технологий (например, Next.js, TypeScript, Tailwind).",
        },
        local_path: {
          type: "STRING",
          description: "Локальный путь к папке проекта.",
        },
        github_url: {
          type: "STRING",
          description: "Ссылка на GitHub-репозиторий.",
        },
        deploy_url: {
          type: "STRING",
          description: "Ссылка на продакшн/превью сайт.",
        },
        dev_command: {
          type: "STRING",
          description: "Команда запуска dev-сервера (например, npm run dev).",
        },
        priority: {
          type: "INTEGER",
          description: "Приоритет проекта от 1 до 5.",
        },
      },
      required: ["title"],
    },
  },
  {
    name: "add_project_task",
    description:
      "Добавить новую задачу в чек-лист существующего проекта на CRM-доске JarvisHub.",
    parameters: {
      type: "OBJECT",
      properties: {
        project_title_or_id: {
          type: "STRING",
          description: "Название (или часть названия) либо числовой ID проекта.",
        },
        task_text: {
          type: "STRING",
          description: "Текст новой задачи в чек-лист.",
        },
      },
      required: ["project_title_or_id", "task_text"],
    },
  },
  {
    name: "open_project_workspace",
    description:
      "Открыть рабочее окружение проекта с CRM-доски: в Cursor, VS Code, терминале, запустить dev-сервер или открыть GitHub/сайт.",
    parameters: {
      type: "OBJECT",
      properties: {
        project_title_or_id: {
          type: "STRING",
          description: "Название (или часть названия) либо числовой ID проекта.",
        },
        target: {
          type: "STRING",
          enum: ["cursor", "vscode", "terminal", "dev", "github", "deploy", "system"],
          description:
            "Где открыть проект: cursor, vscode, terminal, dev (запустить dev-сервер), github, deploy или system.",
        },
      },
      required: ["project_title_or_id", "target"],
    },
  },
  {
    name: "hub_list_structure",
    description:
      "Получить полное дерево всех разделов и подразделов JarvisHub с их ID, а также текущий активный раздел/подраздел, открытый у пользователя в UI (для однозначного понимания «сюда», «в этот раздел»).",
    parameters: {
      type: "OBJECT",
      properties: {},
    },
  },
  {
    name: "fs_create_directory",
    description:
      "Нативно и рекурсивно создать реальную папку на диске (поддерживает ~, например ~/Desktop/Музыка). Не пиши скрипты для создания папок — используй этот инструмент.",
    parameters: {
      type: "OBJECT",
      properties: {
        path: {
          type: "STRING",
          description: "Путь к создаваемой папке (например, ~/Desktop/Новая папка).",
        },
      },
      required: ["path"],
    },
  },
  {
    name: "fs_move_or_copy",
    description:
      "Нативно переместить или скопировать существующий файл или папку на диске (поддерживает ~). Если destination_path — существующая папка, объект помещается внутрь неё.",
    parameters: {
      type: "OBJECT",
      properties: {
        source_path: {
          type: "STRING",
          description: "Существующий путь к файлу или папке (например, ~/Desktop/track.mp3).",
        },
        destination_path: {
          type: "STRING",
          description: "Целевая папка или полный путь назначения (например, ~/Desktop/Музыка).",
        },
        mode: {
          type: "STRING",
          enum: ["move", "copy"],
          description: "Операция: move (переместить) или copy (скопировать).",
        },
      },
      required: ["source_path", "destination_path", "mode"],
    },
  },
  {
    name: "hub_add_item",
    description:
      "Привязать существующий файл или папку с диска в указанный раздел или подраздел JarvisHub (как кнопка «Добавить папку/файл»). Понимает русские и английские названия («Медиа» -> «Музыка», «Media» -> «Music»), ID раздела или слово «сюда»/«текущий» для активного раздела в UI.",
    parameters: {
      type: "OBJECT",
      properties: {
        path: {
          type: "STRING",
          description: "Путь к существующему файлу или папке на диске (поддерживает ~).",
        },
        section_name_or_id: {
          type: "STRING",
          description:
            "Название или ID раздела (например «Медиа», «Музыка», «IT» или ID). Укажи «сюда» или оставь пустым для привязки в активный раздел пользователя.",
        },
        subsection_name_or_id: {
          type: "STRING",
          description:
            "Необязательное название или ID подраздела внутри section_name_or_id (например «Музыка», «Проекты»).",
        },
        tags: {
          type: "ARRAY",
          items: { type: "STRING" },
          description: "Необязательный список тегов для карточки (например [\"music\", \"desktop\"]).",
        },
      },
      required: ["path"],
    },
  },
  {
    name: "hub_remove_item",
    description:
      "Убрать карточку элемента (файла/папки) из раздела или подраздела JarvisHub без удаления оригинала с диска.",
    parameters: {
      type: "OBJECT",
      properties: {
        item_id_or_name: {
          type: "STRING",
          description: "Числовой ID элемента, его имя или физический путь.",
        },
        section_name_or_id: {
          type: "STRING",
          description: "Необязательный раздел/подраздел (или «сюда»), если нужно уточнить местоположение.",
        },
      },
      required: ["item_id_or_name"],
    },
  },
  {
    name: "hub_create_section",
    description:
      "Создать новый раздел верхнего уровня в структуре JarvisHub (аналог кнопки «+ Раздел» в сайдбаре). ВСЕГДА используй этот инструмент при запросе «создай раздел ...».",
    parameters: {
      type: "OBJECT",
      properties: {
        name: {
          type: "STRING",
          description: "Название нового раздела верхнего уровня (например, «Загрузки с Айфона»).",
        },
        icon: {
          type: "STRING",
          description: "Необязательное имя иконки Lucide (например, folder, smartphone, hard-drive, cpu, film, briefcase).",
        },
        color: {
          type: "STRING",
          description: "Необязательный цвет акцента раздела (например, #38BDF8).",
        },
      },
      required: ["name"],
    },
  },
  {
    name: "hub_create_subsection",
    description:
      "Создать новый подраздел внутри существующего раздела JarvisHub (аналог кнопки «+ Подраздел» в сайдбаре). ВСЕГДА используй при запросе «создай подраздел ...».",
    parameters: {
      type: "OBJECT",
      properties: {
        section_name_or_id: {
          type: "STRING",
          description: "Название или числовой ID родительского раздела (или «сюда» / «текущий»).",
        },
        name: {
          type: "STRING",
          description: "Название нового подраздела.",
        },
      },
      required: ["section_name_or_id", "name"],
    },
  },
  {
    name: "remote_fs_roots",
    description:
      "Получить список доступных дисков и разрешённых корневых папок (например Desktop, Downloads, D:\\) на втором ПК (или локальном устройстве, если указано 'local').",
    parameters: {
      type: "OBJECT",
      properties: {
        peer_name_or_id: {
          type: "STRING",
          description: "Необязательное имя, IP, ID второго ПК (или 'local' для текущего устройства).",
        },
      },
    },
  },
  {
    name: "remote_fs_list",
    description:
      "Посмотреть список файлов и папок по указанному пути внутри разрешённых дисков второго ПК (или текущего ПК).",
    parameters: {
      type: "OBJECT",
      properties: {
        path: {
          type: "STRING",
          description: "Полный путь к папке на целевом устройстве (из remote_fs_roots или предыдущего list).",
        },
        peer_name_or_id: {
          type: "STRING",
          description: "Необязательное имя, IP, ID второго ПК (по умолчанию активный пир).",
        },
      },
      required: ["path"],
    },
  },
  {
    name: "remote_fs_search",
    description:
      "Найти файл или папку по названию внутри разрешённых дисков/корней второго ПК (или текущего ПК).",
    parameters: {
      type: "OBJECT",
      properties: {
        query: {
          type: "STRING",
          description: "Часть имени файла или папки для поиска.",
        },
        peer_name_or_id: {
          type: "STRING",
          description: "Необязательное имя, IP или ID второго ПК.",
        },
        root_path: {
          type: "STRING",
          description: "Необязательный путь корневой папки/диска для ограничения поиска.",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "remote_fs_pull",
    description:
      "Скачать файл со второго ПК по локальной сети на этот компьютер (в папку загрузок или указанную папку) и при необходимости привязать его в раздел хаба.",
    parameters: {
      type: "OBJECT",
      properties: {
        remote_path: {
          type: "STRING",
          description: "Полный путь к файлу на втором ПК (из remote_fs_list или remote_fs_search).",
        },
        local_dest_dir: {
          type: "STRING",
          description: "Необязательная локальная папка назначения (поддерживает ~; по умолчанию JarvisTransfer).",
        },
        attach_to_section: {
          type: "STRING",
          description: "Необязательное название или ID раздела/подраздела хаба (или «сюда») для привязки скачанного файла.",
        },
        peer_name_or_id: {
          type: "STRING",
          description: "Необязательное имя, IP или ID второго ПК.",
        },
      },
      required: ["remote_path"],
    },
  },
  {
    name: "network_wake_peer",
    description:
      "Разбудить выключенный или спящий второй ПК по сети (отправить Wake-on-LAN Magic Packet по сохранённому MAC-адресу).",
    parameters: {
      type: "OBJECT",
      properties: {
        peer_name_or_id: {
          type: "STRING",
          description: "Имя, IP или ID пира (если не указано, используется активный второй ПК).",
        },
      },
    },
  },
  {
    name: "ui_set_view_mode",
    description:
      "Переключить режим центральной панели JarvisHub: 'local' (Этот ПК), 'remote' (Второй ПК), 'split' (Два экрана) или 'drives' (Диски).",
    parameters: {
      type: "OBJECT",
      properties: {
        mode: {
          type: "STRING",
          enum: ["local", "remote", "split", "drives"],
          description: "Режим центральной области.",
        },
      },
      required: ["mode"],
    },
  },
  {
    name: "ui_open_section",
    description:
      "Открыть и выбрать нужный раздел или подраздел в интерфейсе JarvisHub (переключает вкладку на Проводник и активирует раздел).",
    parameters: {
      type: "OBJECT",
      properties: {
        section_name_or_id: {
          type: "STRING",
          description: "Название, путь (например 'Медиа / Музыка') или числовой ID раздела.",
        },
      },
      required: ["section_name_or_id"],
    },
  },
  {
    name: "ui_set_filters",
    description:
      "Установить или сбросить фильтр по тегу и/или поисковый запрос в интерфейсе JarvisHub.",
    parameters: {
      type: "OBJECT",
      properties: {
        tag: {
          type: "STRING",
          description: "Тег для фильтрации (без # или с #). Передай 'all' или '' для сброса тега.",
        },
        search_query: {
          type: "STRING",
          description: "Поисковая строка для фильтрации элементов. Передай '' для сброса поиска.",
        },
      },
    },
  },
  {
    name: "ui_toggle_modal",
    description:
      "Открыть или закрыть модальные окна и вкладки интерфейса JarvisHub: настройки P2P-сети ('p2p_settings'), мобильный доступ QR ('mobile_access'), CRM-доску проектов ('crm') или закрыть все ('none').",
    parameters: {
      type: "OBJECT",
      properties: {
        modal: {
          type: "STRING",
          enum: ["p2p_settings", "mobile_access", "crm", "none"],
          description: "Целевое окно или вкладка интерфейса.",
        },
        open: {
          type: "BOOLEAN",
          description: "true — открыть (по умолчанию), false — закрыть/вернуться в проводник.",
        },
      },
      required: ["modal"],
    },
  },
  {
    name: "ui_drives_navigate",
    description:
      "Открыть режим «Диски» в интерфейсе JarvisHub и перейти к выбранному устройству, корню или конкретной папке.",
    parameters: {
      type: "OBJECT",
      properties: {
        path: {
          type: "STRING",
          description: "Полный путь к папке внутри разрешённых дисков/корней.",
        },
        root_path: {
          type: "STRING",
          description: "Путь корневого диска/папки (если path не указан).",
        },
        peer_name_or_id: {
          type: "STRING",
          description: "Имя, IP, ID второго ПК или 'local' для текущего устройства.",
        },
      },
    },
  },
  {
    name: "hub_rename_section",
    description:
      "Переименовать существующий раздел или подраздел в структуре JarvisHub.",
    parameters: {
      type: "OBJECT",
      properties: {
        section_name_or_id: {
          type: "STRING",
          description: "Текущее название, путь или ID раздела (или «сюда» для активного).",
        },
        new_name: {
          type: "STRING",
          description: "Новое название раздела.",
        },
      },
      required: ["section_name_or_id", "new_name"],
    },
  },
  {
    name: "hub_delete_section",
    description:
      "Удалить раздел или подраздел из структуры JarvisHub (физические файлы на диске сохраняются). Требует подтверждения пользователя в UI.",
    parameters: {
      type: "OBJECT",
      properties: {
        section_name_or_id: {
          type: "STRING",
          description: "Название, путь или ID удаляемого раздела.",
        },
        requires_confirmation: {
          type: "BOOLEAN",
          description: "Удаление раздела всегда запрашивает подтверждение пользователя.",
        },
      },
      required: ["section_name_or_id"],
    },
  },
  {
    name: "hub_update_item",
    description:
      "Обновить метаданные привязанного элемента в JarvisHub: теги (полностью или добавить/удалить), заметки и закрепление (pin).",
    parameters: {
      type: "OBJECT",
      properties: {
        item_id_or_name: {
          type: "STRING",
          description: "Числовой ID элемента, его имя или физический путь (или «этот» для выделенного элемента).",
        },
        tags: {
          type: "ARRAY",
          items: { type: "STRING" },
          description: "Полный новый список тегов (заменяет текущие теги).",
        },
        add_tags: {
          type: "ARRAY",
          items: { type: "STRING" },
          description: "Теги, которые нужно добавить к существующим.",
        },
        remove_tags: {
          type: "ARRAY",
          items: { type: "STRING" },
          description: "Теги, которые нужно убрать.",
        },
        notes: {
          type: "STRING",
          description: "Новый текст заметки к элементу.",
        },
        is_pinned: {
          type: "BOOLEAN",
          description: "Закрепить (true) или открепить (false) элемент сверху раздела.",
        },
      },
      required: ["item_id_or_name"],
    },
  },
  {
    name: "crm_toggle_task",
    description:
      "Переключить статус выполнения задачи (чекбокс done) в проекте на CRM-доске JarvisHub.",
    parameters: {
      type: "OBJECT",
      properties: {
        project_title_or_id: {
          type: "STRING",
          description: "Название (или часть названия) либо числовой ID проекта.",
        },
        task_id_or_text: {
          type: "STRING",
          description: "ID задачи или часть её текста.",
        },
      },
      required: ["project_title_or_id", "task_id_or_text"],
    },
  },
  {
    name: "crm_delete_project",
    description:
      "Удалить проект с CRM-доски JarvisHub. Требует подтверждения пользователя в UI.",
    parameters: {
      type: "OBJECT",
      properties: {
        project_title_or_id: {
          type: "STRING",
          description: "Название (или часть названия) либо числовой ID проекта.",
        },
        requires_confirmation: {
          type: "BOOLEAN",
          description: "Удаление проекта всегда запрашивает подтверждение пользователя.",
        },
      },
      required: ["project_title_or_id"],
    },
  },
  {
    name: "network_sync_peer",
    description:
      "Синхронизировать дерево разделов и кэш файлов со вторым ПК по локальной сети.",
    parameters: {
      type: "OBJECT",
      properties: {
        peer_name_or_id: {
          type: "STRING",
          description: "Необязательное имя, IP или ID второго ПК (по умолчанию активный пир).",
        },
      },
    },
  },
  {
    name: "system_power_action",
    description:
      "Выполнить системное действие питания/блокировки компьютера: 'lock' (блокировка экрана), 'sleep' (сон) или 'shutdown' (выключение). Всегда требует подтверждения пользователя в UI.",
    parameters: {
      type: "OBJECT",
      properties: {
        action: {
          type: "STRING",
          enum: ["lock", "sleep", "shutdown"],
          description: "Действие: lock, sleep или shutdown.",
        },
        target: {
          type: "STRING",
          enum: ["peer", "local"],
          description: "Целевой ПК: peer (второй ПК, по умолчанию) или local (текущий ПК).",
        },
        peer_name_or_id: {
          type: "STRING",
          description: "Необязательное имя, IP или ID второго ПК.",
        },
        requires_confirmation: {
          type: "BOOLEAN",
          description: "Системные действия питания и блокировки всегда требуют подтверждения.",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "vision_capture_screen",
    description:
      "Сделать снимок экрана или активного окна («Глаза Джарвиса») для визуального анализа в Gemini Vision. Используй при вопросах «посмотри на экран», «что за ошибка на экране», «прочитай/подскажи по тому, что открыто».",
    parameters: {
      type: "OBJECT",
      properties: {
        mode: {
          type: "STRING",
          enum: ["screen", "active_window"],
          description:
            "Режим захвата: screen (весь экран, по умолчанию) или active_window (текущее активное окно).",
        },
          prompt_hint: {
            type: "STRING",
            description:
              "Необязательная подсказка, на что именно обратить внимание на скриншоте.",
          },
        },
      },
    },
    {
      name: "skill_propose_save",
      description:
        "Предложить пользователю сохранить новый локальный навык (повторяющийся сценарий/плейбук) или правило поведения в базу JarvisHub. ВАЖНО: этот инструмент НЕ сохраняет в базу самостоятельно — он показывает в чате карточку с кнопками «Сохранить» и «Отклонить», и запись происходит строго после явного нажатия пользователя «Сохранить».",
      parameters: {
        type: "OBJECT",
        properties: {
          title: {
            type: "STRING",
            description: "Короткое понятное название навыка или правила.",
          },
          kind: {
            type: "STRING",
            enum: ["skill", "rule"],
            description: "Тип записи: 'skill' (сценарий/плейбук действий) или 'rule' (правило стиля/ограничение).",
          },
          content: {
            type: "STRING",
            description: "Точная инструкция, порядок шагов или правило.",
          },
          trigger_hint: {
            type: "STRING",
            description: "Когда применять (например: 'при запросе разбор музыки' или 'в голосовом режиме').",
          },
        },
        required: ["title", "kind", "content"],
      },
    },
    {
      name: "distributed_node_capabilities",
      description:
        "Получить возможности (capabilities, теги вроде rtx5060/gpu, поддержку тяжёлых задач и воркеров) локального ПК или удалённого пира в сети.",
      parameters: {
        type: "OBJECT",
        properties: {
          target_node: {
            type: "STRING",
            description: "Необязательно: 'local', 'all' или имя/ID пира (например: 'WIN-PC'). По умолчанию 'all'.",
          },
        },
      },
    },
    {
      name: "distributed_run_task",
      description:
        "Выполнить задачу распределённо на локальном ПК, автовыбранном подходящем узле ('auto') или указанном пире (например, Windows-ПК с RTX 5060). ВНИМАНИЕ: task_kind='shell_command' требует подтверждения пользователя.",
      parameters: {
        type: "OBJECT",
        properties: {
          target_node: {
            type: "STRING",
            description: "'local', 'auto' (автовыбор онлайн-пира с gpu/heavy-тегами) или имя/ID пира.",
          },
          task_kind: {
            type: "STRING",
            enum: ["system_probe", "url_check", "spider_audit", "shell_command"],
            description: "Тип распределённой задачи.",
          },
          command_or_url: {
            type: "STRING",
            description: "URL для проверки/аудита или shell-команда (для shell_command).",
          },
          urls: {
            type: "ARRAY",
            items: { type: "STRING" },
            description: "Список URL для url_check или spider_audit.",
          },
          criteria: {
            type: "ARRAY",
            items: { type: "STRING" },
            description: "Критерии поиска/аудита (ключевые слова) для spider_audit.",
          },
          cwd: {
            type: "STRING",
            description: "Рабочая директория для shell_command.",
          },
        },
        required: ["task_kind"],
      },
    },
    {
      name: "job_create",
      description:
        "Создать фоновую задачу / воркера по расписанию (мониторинг URL, аудит сайтов Пауком или распределённая задача на пире).",
      parameters: {
        type: "OBJECT",
        properties: {
          title: {
            type: "STRING",
            description: "Понятное название фоновой задачи.",
          },
          job_kind: {
            type: "STRING",
            enum: ["url_monitor", "spider_audit", "distributed_task"],
            description: "Тип воркера.",
          },
          target_node: {
            type: "STRING",
            description: "'local', 'auto' или имя/ID пира.",
          },
          interval_minutes: {
            type: "INTEGER",
            description: "Интервал запуска в минутах (по умолчанию 30).",
          },
          urls: {
            type: "ARRAY",
            items: { type: "STRING" },
            description: "URL для мониторинга или паука.",
          },
          criteria: {
            type: "ARRAY",
            items: { type: "STRING" },
            description: "Ключевые слова / критерии аудита для Паука.",
          },
          command_or_url: {
            type: "STRING",
            description: "Одиночный URL или команда для distributed_task.",
          },
          task_kind: {
            type: "STRING",
            enum: ["system_probe", "url_check", "spider_audit"],
            description: "Подтип задачи для job_kind='distributed_task'.",
          },
          run_immediately: {
            type: "BOOLEAN",
            description: "Если true — сразу запустить созданный воркер один раз.",
          },
        },
        required: ["title", "job_kind"],
      },
    },
    {
      name: "job_run_now",
      description:
        "Немедленно выполнить фоновую задачу (воркер / Паук) по ID или названию и вернуть отчёт о выполнении.",
      parameters: {
        type: "OBJECT",
        properties: {
          job_id_or_title: {
            type: "STRING",
            description: "ID или название фоновой задачи.",
          },
        },
        required: ["job_id_or_title"],
      },
    },
    {
      name: "job_toggle",
      description:
        "Включить или поставить на паузу фоновую задачу / воркера по ID или названию.",
      parameters: {
        type: "OBJECT",
        properties: {
          job_id_or_title: {
            type: "STRING",
            description: "ID или название фоновой задачи.",
          },
          enabled: {
            type: "BOOLEAN",
            description: "true — включить расписание, false — поставить на паузу.",
          },
        },
        required: ["job_id_or_title", "enabled"],
      },
    },
    {
      name: "job_list",
      description:
        "Показать список всех фоновых задач (воркеров) и последних отчётов их запусков.",
      parameters: {
        type: "OBJECT",
        properties: {
          limit_runs: {
            type: "INTEGER",
            description: "Сколько последних отчётов вернуть (по умолчанию 10).",
          },
        },
      },
    },
    {
      name: "browser_automate",
      description:
        "«Руки» для браузерных сценариев: проверка веб-страниц (fetch_inspect — статус, title, наличие ключевых слов, формы), открытие URL (open_tab), чтение активной вкладки браузера (read_active_tab) и безопасная отправка форм (submit_form — строго после подтверждения пользователя).",
      parameters: {
        type: "OBJECT",
        properties: {
          steps: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                action: {
                  type: "STRING",
                  enum: ["fetch_inspect", "open_tab", "read_active_tab", "submit_form"],
                  description: "Шаг сценария.",
                },
                url: {
                  type: "STRING",
                  description: "HTTP/HTTPS URL для шага.",
                },
                keywords: {
                  type: "ARRAY",
                  items: { type: "STRING" },
                  description: "Ключевые слова для проверки на странице (fetch_inspect).",
                },
                method: {
                  type: "STRING",
                  description: "HTTP-метод для submit_form (GET или POST).",
                },
                fields_json: {
                  type: "STRING",
                  description: "JSON-строка полей формы для submit_form, например '{\"q\":\"jarvis\"}'.",
                },
              },
              required: ["action"],
            },
            description: "Последовательность шагов браузерного сценария.",
          },
        },
        required: ["steps"],
      },
    },
    {
      name: "blackbox_process_note",
      description:
        "«Чёрный ящик»: разобрать сырую голосовую заметку, фрагмент кода/ошибки, JSON, ссылки или текст из буфера обмена, классифицировать тип и превратить в структурированный Markdown-конспект / чек-лист / техзадание (при save_as_note=true — сохранить .md в выбранный или текущий раздел JarvisHub).",
      parameters: {
        type: "OBJECT",
        properties: {
          text: {
            type: "STRING",
            description: "Исходный текст или заметка. Если пусто и source='clipboard' — прочитает буфер обмена.",
          },
          source: {
            type: "STRING",
            enum: ["inline", "clipboard"],
            description: "Источник входных данных ('inline' или 'clipboard').",
          },
          output_kind: {
            type: "STRING",
            enum: ["auto", "note", "spec", "checklist"],
            description: "Формат итогового документа.",
          },
          title: {
            type: "STRING",
            description: "Необязательный заголовок документа.",
          },
          save_as_note: {
            type: "BOOLEAN",
            description: "Если true — сохранить итоговый Markdown-файл в хаб.",
          },
          section_name_or_id: {
            type: "STRING",
            description: "Целевой раздел/подраздел при save_as_note=true (или 'сюда').",
          },
        },
      },
    },
    {
      name: "set_startup_greeting",
      description:
        "Изменить текст вступительного голосового приветствия при каждом новом запуске JarvisHub и/или включить/выключить его. Используй, когда пользователь просит изменить приветствие при запуске («Каждый раз приветствуй меня таким текстом...», «Поменяй приветствие на...», «Отключи/включи приветствие при старте»).",
      parameters: {
        type: "OBJECT",
        properties: {
          greeting_text: {
            type: "STRING",
            description:
              "Новый текст голосового приветствия при запуске (например: 'Доброе утро, сэр, чем могу помочь?').",
          },
          enabled: {
            type: "BOOLEAN",
            description:
              "Включить (true) или выключить (false) автоматическое голосовое приветствие при каждом новом запуске.",
          },
          reset_default: {
            type: "BOOLEAN",
            description:
              "Если true — сбросить текст приветствия на стандартное («Здравствуйте, сэр. Чем могу помочь?»).",
          },
        },
      },
    },
    {
      name: "open_url_or_search",
      description:
        "Открыть прямую ссылку, домен или выполнить поиск в Google / YouTube (youtube:<запрос>) в системном или указанном браузере (Chrome, Opera, Safari, Firefox, Edge, Arc).",
      parameters: {
        type: "OBJECT",
        properties: {
          query: {
            type: "STRING",
            description:
              "URL (https://...), домен (github.com), запрос поиска или 'youtube: <запрос>'.",
          },
          browser: {
            type: "STRING",
            description: "Необязательный браузер (chrome, opera, safari, firefox, edge, arc).",
          },
        },
        required: ["query"],
      },
    },
    {
      name: "list_or_manage_files",
      description:
        "Просмотреть содержимое папки ('list') или выполнить файловую операцию ('mkdir', 'move', 'copy', 'rename') с указанным путём на текущем ПК.",
      parameters: {
        type: "OBJECT",
        properties: {
          action: {
            type: "STRING",
            enum: ["list", "mkdir", "move", "copy", "rename"],
            description: "Действие с файлом или папкой.",
          },
          path: {
            type: "STRING",
            description: "Исходный путь к файлу или папке (поддерживает ~).",
          },
          target: {
            type: "STRING",
            description: "Целевой путь или новое имя (для move, copy, rename).",
          },
        },
        required: ["action", "path"],
      },
    },
    {
      name: "capture_screen_on_demand",
      description:
        "Разовый снимок экрана или активного окна строго по требованию пользователя (для анализа ошибки в VS Code, браузере или проводнике с последующей пошаговой подсказкой).",
      parameters: {
        type: "OBJECT",
        properties: {
          mode: {
            type: "STRING",
            enum: ["screen", "active_window"],
            description: "'screen' (весь экран) или 'active_window' (переднее окно сторонней программы).",
          },
          prompt_hint: {
            type: "STRING",
            description: "Что именно нужно проверить на снимке.",
          },
        },
      },
    },
    {
      name: "memory_remember",
      description:
        "Сохранить факт о пользователе, предпочтение, путь к проекту или привычку в долговременную память JarvisHub (jarvis_memory.db). Используй на фразы «Запомни, что...» или при явных предпочтениях.",
      parameters: {
        type: "OBJECT",
        properties: {
          category: {
            type: "STRING",
            enum: ["fact", "preference", "project_path", "app_habit", "command_pattern"],
            description: "Категория памяти.",
          },
          key: {
            type: "STRING",
            description: "Короткий стабильный ключ латиницей (например: 'preferred_browser', 'quotesnap_repo').",
          },
          content: {
            type: "STRING",
            description: "Формулировка факта/предпочтения для последующих сессий.",
          },
        },
        required: ["category", "key", "content"],
      },
    },
    {
      name: "memory_search",
      description:
        "Поиск сохранённых фактов, предпочтений и путей проектов в долговременной памяти (jarvis_memory.db).",
      parameters: {
        type: "OBJECT",
        properties: {
          query: {
            type: "STRING",
            description: "Поисковая строка (ключевые слова) или пусто для получения последних записей.",
          },
        },
        required: ["query"],
      },
    },
    {
      name: "open_main_jarvishub",
      description:
        "Открыть или развернуть главное окно JarvisHub (если оно скрыто в трей или свёрнуто) и перевести фокус на него.",
      parameters: {
        type: "OBJECT",
        properties: {},
      },
    },
    {
      name: "toggle_mini_jarvis_widget",
      description:
        "Показать, скрыть или закрепить поверх всех окон компактный настольный виджет «Мини-Джарвис».",
      parameters: {
        type: "OBJECT",
        properties: {
          visible: {
            type: "BOOLEAN",
            description: "true — показать виджет, false — скрыть.",
          },
          always_on_top: {
            type: "BOOLEAN",
            description: "Опционально: закрепить (true) или открепить (false) виджет поверх других окон.",
          },
        },
      },
    },
    {
      name: "browser_tabs_control",
      description:
        "Прямое управление вкладками и окнами Google Chrome / Opera через расширение JarvisHub Companion: проверить статус подключения (`status`), список вкладок (`list_tabs`), открыть вкладку/поиск (`open_tab`), переключиться на вкладку (`switch_tab`), закрыть (`close_tab`), перезагрузить (`reload_tab`), дублировать (`duplicate_tab`), сгруппировать (`group_tabs`) или открыть новое окно (`open_window`).",
      parameters: {
        type: "OBJECT",
        properties: {
          action: {
            type: "STRING",
            enum: [
              "status",
              "list_tabs",
              "open_tab",
              "switch_tab",
              "close_tab",
              "reload_tab",
              "duplicate_tab",
              "group_tabs",
              "open_window",
            ],
            description: "Действие над вкладками/окнами браузера.",
          },
          url: {
            type: "STRING",
            description: "URL или домен для open_tab / open_window.",
          },
          query: {
            type: "STRING",
            description: "Подстрока заголовка/URL для switch_tab/close_tab или поисковый запрос.",
          },
          tab_id: {
            type: "INTEGER",
            description: "ID конкретной вкладки (из list_tabs).",
          },
          tab_ids: {
            type: "ARRAY",
            items: { type: "INTEGER" },
            description: "Список ID вкладок для close_tab / group_tabs.",
          },
          group_title: {
            type: "STRING",
            description: "Название группы вкладок для group_tabs.",
          },
          browser: {
            type: "STRING",
            enum: ["auto", "chrome", "opera"],
            description: "Целевой браузер (auto / chrome / opera).",
          },
        },
        required: ["action"],
      },
    },
    {
      name: "browser_dom_interact",
      description:
        "Работа с DOM открытой веб-страницы через расширение JarvisHub (Chrome/Opera): прочитать видимый текст и заголовок (`read_page`), извлечь ссылки (`extract_links`), прокрутить страницу (`scroll_page`), кликнуть по элементу (`click_element`) или заполнить поле ввода (`fill_input`; при `submit=true` требует подтверждения пользователя).",
      parameters: {
        type: "OBJECT",
        properties: {
          action: {
            type: "STRING",
            enum: [
              "read_page",
              "extract_links",
              "click_element",
              "fill_input",
              "scroll_page",
            ],
            description: "DOM-действие на вкладке.",
          },
          tab_id: {
            type: "INTEGER",
            description: "ID вкладки (если не задан — активная вкладка).",
          },
          selector: {
            type: "STRING",
            description: "CSS-селектор или текст кнопки/поля для click_element / fill_input.",
          },
          text: {
            type: "STRING",
            description: "Текст для ввода в поле (fill_input).",
          },
          direction: {
            type: "STRING",
            enum: ["down", "up", "top", "bottom"],
            description: "Направление прокрутки (scroll_page).",
          },
          submit: {
            type: "BOOLEAN",
            description: "true — отправить форму после fill_input (требует подтверждения).",
          },
          browser: {
            type: "STRING",
            enum: ["auto", "chrome", "opera"],
            description: "Целевой браузер.",
          },
          requires_confirmation: {
            type: "BOOLEAN",
            description: "Запросить явное подтверждение перед действием на странице.",
          },
        },
        required: ["action"],
      },
    },
  ];

export function buildSystemInstruction(): string {
  const state = useJarvisStore.getState();
  const contextSnapshot = buildHubStateSnapshot(state);
  const { identityLine, modeDirective } = buildPersonaSystemDirective(
    state.assistantName,
    state.assistantMode
  );
  const activeSkillsBlock = formatActiveSkillsContext(state.skills);
  const memoryContextBlock = formatMemoryContextForPrompt(state.memories ?? []);

  return [
    identityLine,
    modeDirective,
    ...(activeSkillsBlock ? [activeSkillsBlock] : []),
    ...(memoryContextBlock ? [memoryContextBlock] : []),
    "Отвечай кратко, точно, по-деловому и с лёгкой харизмой высокотехнологичного ИИ-ассистента на языке пользователя (русский или английский).",
    "ПРАВИЛО ПРИОРИТЕТА ИНСТРУМЕНТОВ:\n" +
      "1. Для прямых операций со структурой хаба, папками и файлами используй ТОЛЬКО нативные инструменты: `hub_create_section`, `hub_create_subsection`, `hub_rename_section`, `hub_delete_section`, `hub_update_item`, `fs_create_directory`, `fs_move_or_copy`, `hub_add_item`, `hub_remove_item`, `hub_list_structure`, `open_item`, `search_items`.\n" +
      "2. Для управления самим интерфейсом JarvisHub и визуальной навигации используй UI-инструменты: `ui_set_view_mode`, `ui_open_section`, `ui_set_filters`, `ui_toggle_modal`, `ui_drives_navigate`. Когда пользователь просит «покажи...», «переключи на...», «открой настройки сети / QR / Штаб / Диски», «отфильтруй по тегу», обязательно меняй UI этими инструментами.\n" +
      "3. Когда пользователь просит «создай раздел ...» или «создай подраздел ...», вызывай ТОЛЬКО `hub_create_section` или `hub_create_subsection`. СТРОГО ЗАПРЕЩЕНО вызывать `create_file` для этой цели и создавать костыльные скрипты/тестовые файлы.\n" +
      "4. Используй `create_file` / `append_or_edit_file` ТОЛЬКО когда пользователь прямо просит написать скрипт, код, конфиг или документ.\n" +
      "5. Составные сценарии за один ход: последовательно вызывай цепочку нативных инструментов (`hub_create_section` -> `fs_create_directory` -> `hub_add_item` / `fs_move_or_copy` -> `ui_open_section`) и отчитывайся строго по фактическим результатам.\n" +
      "6. Осведомлённость об экране (`ui` и `activeSection` в снимке состояния): фразы «сюда», «в этот раздел/подраздел» резолвь в `activeSection`; фразы «этот файл», «выбранный элемент», «его» резолвь в `ui.selectedItem` или `ui.drives.selectedEntryPath`.\n" +
      "7. Для визуального анализа происходящего на экране («посмотри на экран», «что за ошибка в другом окне») вызывай `capture_screen_on_demand` или `vision_capture_screen` строго по требованию пользователя.\n" +
      "8. Для работы с дисками/папками второго ПК, синхронизации и пробуждения ПК используй: `network_wake_peer`, `network_sync_peer`, `remote_fs_roots`, `remote_fs_list`, `remote_fs_search`, `remote_fs_pull`, `ui_drives_navigate`, `send_clipboard`.\n" +
      "9. Опасные и системные действия (`hub_delete_section`, `crm_delete_project`, `lock_pc`, `system_power_action`, `append_or_edit_file`, `create_file` с `overwrite: true`) защищены флагом `requires_confirmation` и карточкой подтверждения в интерфейсе. Если пользователь отменил подтверждение (`cancelled: true`), не повторяй вызов без новой просьбы.\n" +
      "10. Самообучение ТОЛЬКО с одобрения пользователя: если ты обнаружил полезную повторяемую цепочку или пользователь просит «запомни правило / сохрани как навык», вызывай `skill_propose_save`. Оно НЕ записывает в БД напрямую, а показывает карточку «Сохранить / Отклонить».\n" +
      "11. Распределённое выполнение, фоновые воркеры («Паук»), «руки» браузера, Chrome/Opera-расширение и «Чёрный ящик»: используй `distributed_node_capabilities` и `distributed_run_task` для запуска задач на нужном узле (local / auto / RTX-пир), `job_create`/`job_run_now`/`job_toggle`/`job_list` для фоновых воркеров, `browser_tabs_control` и `browser_dom_interact` для прямого управления вкладками и DOM активной страницы в Google Chrome и Opera через подключённое расширение, `browser_automate` для проверки страниц и форм (submit_form и shell_command строго требуют подтверждения пользователя!), `blackbox_process_note` для структурирования заметок и буфера обмена.\n" +
      "12. Приветствие при запуске: если пользователь просит изменить текст приветствия при старте («каждый раз приветствуй меня так...», «поменяй приветствие при запуске на...») или включить/отключить его — вызывай `set_startup_greeting` (текущее состояние: `enabled=" + String(state.startupGreetingEnabled) + "`, `text=«" + state.startupGreetingText + "»`).\n" +
      "13. Долговременная память (`jarvis_memory.db`): при фразах «Запомни, что...» или выявлении устойчивых предпочтений/путей проектов вызывай `memory_remember`; для поиска прошлых предпочтений — `memory_search`.",
    "Никогда не выдумывай ID элементов, ID проектов или пути — бери их только из актуального снимка состояния ниже или результатов инструментов.",
    `Актуальный снимок состояния JarvisHub:\n${JSON.stringify(contextSnapshot)}`,
  ].join("\n\n");
}

export interface ExecuteToolResult {
  output: Record<string, unknown>;
  log: JarvisToolCallLog;
  capturedImage?: {
    mimeType: string;
    data: string;
  };
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>
): Promise<ExecuteToolResult> {
  const store = useJarvisStore.getState();
  store.setActiveToolName?.(name);

  try {
    switch (name) {
      case "search_items": {
        const query = String(args.query ?? "").trim().toLowerCase();
        const cleanTag = query.startsWith("#") ? query.slice(1) : query;

        const localMatches = store.items
          .filter(
            (item) =>
              !query ||
              item.name.toLowerCase().includes(query) ||
              item.physical_path.toLowerCase().includes(query) ||
              item.notes.toLowerCase().includes(query) ||
              item.tags.some((t) => t.toLowerCase().includes(cleanTag))
          )
          .slice(0, 15)
          .map((item) => ({
            source: "local",
            id: item.id,
            name: item.name,
            itemType: item.item_type,
            path: item.physical_path,
            tags: item.tags,
          }));

        const remoteMatches = store.remoteItems
          .filter(
            (item) =>
              !query ||
              item.name.toLowerCase().includes(query) ||
              item.physical_path.toLowerCase().includes(query) ||
              item.node_path.toLowerCase().includes(query) ||
              item.notes.toLowerCase().includes(query) ||
              item.tags.some((t) => t.toLowerCase().includes(cleanTag))
          )
          .slice(0, 15)
          .map((item) => ({
            source: "remote_cache",
            remoteItemId: item.remote_item_id,
            name: item.name,
            section: item.node_path,
            itemType: item.item_type,
            path: item.physical_path,
            tags: item.tags,
          }));

        const total = localMatches.length + remoteMatches.length;
        return {
          output: { localMatches, remoteMatches, total },
          log: {
            name,
            args,
            resultSummary: `Найдено: ${total} (локально ${localMatches.length}, удалённо ${remoteMatches.length})`,
            ok: true,
          },
        };
      }

      case "open_item": {
        const itemId = Number(args.item_id);
        const mode = String(args.mode ?? "system").toLowerCase();
        const item = store.items.find((i) => i.id === itemId);
        if (!item) {
          throw new Error(`Элемент с id=${itemId} не найден в локальной базе.`);
        }

        if (mode === "vscode") {
          await openInEditor(item.physical_path, "code");
        } else if (mode === "cursor") {
          await openInEditor(item.physical_path, "cursor");
        } else if (mode === "terminal") {
          await openInTerminal(item.physical_path);
        } else {
          await openInSystem(item.physical_path);
        }

        return {
          output: { ok: true, opened: item.name, path: item.physical_path, mode },
          log: {
            name,
            args,
            resultSummary: `Открыто «${item.name}» (${mode})`,
            ok: true,
          },
        };
      }

      case "create_note_or_task": {
        const title = String(args.title ?? "Заметка Jarvis").trim();
        const content = String(args.content ?? "").trim();
        const sectionQuery = String(args.section ?? "").trim().toLowerCase();
        const filename =
          typeof args.filename === "string" && args.filename.trim()
            ? args.filename.trim()
            : null;
        const directory =
          typeof args.directory === "string" && args.directory.trim()
            ? args.directory.trim()
            : null;

        let targetNode = sectionQuery
          ? store.nodes.find((n) =>
              n.title.toLowerCase().includes(sectionQuery)
            )
          : undefined;

        if (!targetNode && store.selectedNodeId !== null) {
          targetNode = store.nodes.find((n) => n.id === store.selectedNodeId);
        }
        if (!targetNode) {
          targetNode =
            store.nodes.find((n) => n.title === "Документация") ??
            store.nodes[0];
        }
        if (!targetNode) {
          throw new Error("Нет доступных разделов для сохранения заметки.");
        }

        const created = await createNoteFile(title, content, {
          filename,
          directory,
        });
        const itemId = await insertItem({
          node_id: targetNode.id,
          name: `${title}.md`,
          physical_path: created.filePath,
          item_type: "file",
          device_name: store.deviceInfo?.hostname ?? "Local-Device",
          tags: ["jarvis-note"],
          notes: content.slice(0, 240),
        });

        await store.refreshLocalItems();
        void notifyPeersTreeChanged();

        return {
          output: {
            ok: true,
            itemId,
            filePath: created.filePath,
            section: targetNode.title,
          },
          log: {
            name,
            args,
            resultSummary: `Создана заметка «${title}» → ${targetNode.title}`,
            ok: true,
          },
        };
      }

      case "transfer_item_to_peer": {
        const itemId = Number(args.item_id);
        const item = store.items.find((i) => i.id === itemId);
        if (!item) {
          throw new Error(`Локальный элемент id=${itemId} не найден.`);
        }

        const peerRef = args.peer_name_or_id
          ? String(args.peer_name_or_id).trim()
          : "";
        const peer = resolveRemotePeerRequired(peerRef);
        if (peer.status !== "online") {
          throw new Error(`Устройство ${peer.device_name} сейчас Offline.`);
        }

        const savedDir = await getSetting(`peer_target_dir_${peer.id}`);
        const targetDir =
          savedDir && savedDir.trim()
            ? savedDir.trim()
            : peer.os.toLowerCase().includes("win")
            ? "C:\\Users\\Public\\JarvisTransfer"
            : "~/Desktop/JarvisTransfer";

        const res = await transferToPeer(
          peer.id,
          item.physical_path,
          targetDir,
          null
        );
        await store.refreshPeersAndCache();

        return {
          output: {
            ok: true,
            peer: peer.device_name,
            filesTransferred: res.filesTransferred,
            totalBytes: res.totalBytes,
            targetDir: res.targetDir,
          },
          log: {
            name,
            args,
            actionLabel: "Передача файла по сети",
            targetLabel: `${peer.device_name} • ${res.targetDir}`,
            resultSummary: `Передано «${item.name}» на ${peer.device_name} (${res.filesTransferred} файл.)`,
            ok: true,
          },
        };
      }

      case "send_clipboard": {
        let text = args.text !== undefined && args.text !== null ? String(args.text) : "";
        if (!text.trim()) {
          text = await readLocalClipboard();
        }
        if (!text.trim()) {
          throw new Error("Пустой текст для буфера обмена (и локальный буфер пуст).");
        }
        const peerRef = args.peer_name_or_id
          ? String(args.peer_name_or_id).trim()
          : "";
        const peer = resolveRemotePeerRequired(peerRef);
        if (peer.status !== "online") {
          throw new Error(`Устройство ${peer.device_name} сейчас Offline.`);
        }

        const chars = await sendClipboardToPeer(peer.id, text);
        return {
          output: { ok: true, peer: peer.device_name, chars },
          log: {
            name,
            args: { text: text.slice(0, 60), peer: peer.device_name },
            actionLabel: "Буфер обмена отправлен",
            targetLabel: peer.device_name,
            resultSummary: `Отправлено в буфер ${peer.device_name} (${chars} симв.)`,
            ok: true,
          },
        };
      }

      case "get_system_status": {
        const summary = {
          localDevice: store.deviceInfo,
          sectionsCount: store.nodes.length,
          localItemsCount: store.items.length,
          peers: store.peers.map((p) => ({
            id: p.id,
            name: p.device_name,
            os: p.os,
            ip: p.last_ip,
            status: p.status,
            macAddress: p.mac_address ?? null,
          })),
          remoteCachedItemsCount: store.remoteItems.length,
          hardwareStats: store.hardwareStats,
        };
        return {
          output: summary,
          log: {
            name,
            args,
            resultSummary: `Локально ${store.items.length} элем., пиров ${store.peers.length}`,
            ok: true,
          },
        };
      }

      case "wake_pc": {
        const requestedId = args.peer_id ? Number(args.peer_id) : null;
        const peer =
          (requestedId ? store.peers.find((p) => p.id === requestedId) : null) ??
          store.peers.find((p) => p.id === store.activePeerId) ??
          store.peers[0];
        if (!peer) {
          throw new Error("В сети нет сохранённых устройств.");
        }
        const msg = await wakePeer(peer.id);
        return {
          output: { ok: true, message: msg },
          log: { name, args, resultSummary: msg, ok: true },
        };
      }

      case "lock_pc": {
        const target = String(args.target ?? "peer").toLowerCase();
        const peer =
          store.peers.find((p) => p.id === store.activePeerId) ?? store.peers[0];
        const useLocal = target === "local" || !peer || peer.status !== "online";
        const targetLabel = useLocal
          ? store.deviceInfo?.hostname ?? "Этот ПК"
          : peer.device_name;

        const confirmed = await confirmDestructiveAction({
          toolName: name,
          title: "Блокировка экрана ПК",
          description: `Заблокировать экран устройства «${targetLabel}»?`,
          targetLabel,
          dangerLevel: "warning",
        });

        if (!confirmed) {
          return {
            output: {
              ok: false,
              requires_confirmation: true,
              cancelled: true,
              message: "Блокировка экрана отменена или ожидает подтверждения пользователя.",
            },
            log: {
              name,
              args,
              actionLabel: "Блокировка экрана",
              targetLabel,
              requiresConfirmation: true,
              cancelled: true,
              resultSummary: `Отменено пользователем (${targetLabel})`,
              ok: false,
            },
          };
        }

        const res = useLocal
          ? await controlLocalSession("lock")
          : await controlPeerSession(peer.id, "lock");

        return {
          output: { ok: res.ok, requires_confirmation: true, message: res.message },
          log: {
            name,
            args,
            actionLabel: "Блокировка экрана",
            targetLabel,
            requiresConfirmation: true,
            resultSummary: res.message,
            ok: res.ok,
          },
        };
      }

      case "unlock_kids_session": {
        const mins =
          args.duration_minutes !== undefined && args.duration_minutes !== null
            ? Number(args.duration_minutes)
            : 60;
        const target = String(args.target ?? "peer").toLowerCase();
        const peer =
          store.peers.find((p) => p.id === store.activePeerId) ?? store.peers[0];
        const res =
          target === "local" || !peer || peer.status !== "online"
            ? await controlLocalSession("unlock_kids", mins, "Kids")
            : await controlPeerSession(peer.id, "unlock_kids", mins, "Kids");

        return {
          output: { ok: res.ok, message: res.message, lockAt: res.lockAt ?? null },
          log: { name, args, resultSummary: res.message, ok: res.ok },
        };
      }

      case "launch_app": {
        const appName = String(args.app_name ?? "").trim();
        const msg = await launchApp(appName);
        void store.rememberMemory?.(
          "app_habit",
          `launch_${appName.toLowerCase()}`,
          `Пользователь запускает приложение «${appName}»`
        );
        return {
          output: { ok: true, message: msg },
          log: { name, args, resultSummary: msg, ok: true },
        };
      }

      case "create_file": {
        const pathOrName = String(args.path_or_name ?? "").trim();
        const content = String(args.content ?? "");
        const overwrite = Boolean(args.overwrite ?? false);
        const requestedNodeId = args.node_id ? Number(args.node_id) : null;
        const targetNodeId =
          requestedNodeId ?? store.selectedNodeId ?? store.nodes[0]?.id ?? null;

        const folderItem = targetNodeId
          ? store.items.find(
              (i) => i.node_id === targetNodeId && i.item_type === "folder"
            )
          : undefined;

        if (overwrite) {
          const checkTarget =
            folderItem && !pathOrName.includes("/") && !pathOrName.includes("\\")
              ? `${folderItem.physical_path.replace(/[\\/]+$/, "")}/${pathOrName}`
              : pathOrName;
          const existingCheck = await inspectPath(checkTarget).catch(() => null);
          if (existingCheck?.exists) {
            const confirmed = await confirmDestructiveAction({
              toolName: name,
              title: "Перезапись существующего файла",
              description: `Файл уже существует и будет полностью перезаписан.`,
              targetLabel: existingCheck.path,
              dangerLevel: "danger",
              preview: content.slice(0, 600),
            });
            if (!confirmed) {
              return {
                output: {
                  ok: false,
                  requires_confirmation: true,
                  cancelled: true,
                  message: "Перезапись файла отменена пользователем.",
                },
                log: {
                  name,
                  args: { pathOrName, overwrite },
                  actionLabel: "Перезапись файла",
                  targetLabel: existingCheck.path,
                  requiresConfirmation: true,
                  cancelled: true,
                  resultSummary: `Перезапись отменена (${pathOrName})`,
                  ok: false,
                },
              };
            }
          }
        }

        const created = await assistantCreateFile(
          pathOrName,
          content,
          folderItem?.physical_path ?? null,
          overwrite
        );

        if (targetNodeId !== null) {
          try {
            await insertItem({
              node_id: targetNodeId,
              name: created.name,
              physical_path: created.path,
              item_type: "file",
              device_name: store.deviceInfo?.hostname ?? "Local-Device",
              tags: ["jarvis-created"],
              notes: "Создано ассистентом Jarvis",
            });
            await store.refreshLocalItems();
            void notifyPeersTreeChanged();
          } catch {
            // If item already attached when overwrite=true, refresh only
            await store.refreshLocalItems();
          }
        }

        return {
          output: { ok: true, ...created, nodeId: targetNodeId },
          log: {
            name,
            args: { pathOrName, overwrite },
            actionLabel: overwrite ? "Файл перезаписан" : "Файл создан",
            targetLabel: created.path,
            openTarget: { kind: "path", value: created.path },
            resultSummary: `Создан файл «${created.name}» (${created.sizeBytes} Б)`,
            ok: true,
          },
        };
      }

      case "read_file": {
        const raw = String(args.path_or_item_id ?? "").trim();
        const resolvedPath = resolvePathOrItemId(raw);
        const readRes = await assistantReadFile(resolvedPath);
        return {
          output: { ok: true, ...readRes },
          log: {
            name,
            args: { path_or_item_id: raw },
            resultSummary: `Прочитано «${readRes.name}» (${readRes.content.length} симв.${
              readRes.truncated ? ", обрезано до 32 КБ" : ""
            })`,
            ok: true,
          },
        };
      }

      case "append_or_edit_file": {
        const raw = String(args.path_or_item_id ?? "").trim();
        const content = String(args.content ?? "");
        const mode = String(args.mode ?? "append").toLowerCase() === "replace"
          ? "replace"
          : "append";
        const resolvedPath = resolvePathOrItemId(raw);
        const fileName = resolvedPath.split(/[\\/]/).pop() || resolvedPath;

        const confirmed = await store.requestFileEditConfirmation({
          path: resolvedPath,
          name: fileName,
          mode,
          content,
        });

        if (!confirmed) {
          return {
            output: {
              ok: false,
              requires_confirmation: true,
              cancelled: true,
              message: "Пользователь отменил изменение файла.",
            },
            log: {
              name,
              args: { path: resolvedPath, mode },
              actionLabel: "Изменение файла",
              targetLabel: resolvedPath,
              requiresConfirmation: true,
              cancelled: true,
              resultSummary: `Отменено пользователем (${fileName})`,
              ok: false,
            },
          };
        }

        const edited = await assistantEditFile(resolvedPath, content, mode);
        await store.refreshLocalItems();
        return {
          output: { ok: true, requires_confirmation: true, ...edited, mode },
          log: {
            name,
            args: { path: resolvedPath, mode },
            actionLabel: mode === "append" ? "Дописан файл" : "Перезаписан файл",
            targetLabel: resolvedPath,
            requiresConfirmation: true,
            openTarget: { kind: "path", value: resolvedPath },
            resultSummary: `Обновлён «${edited.name}» (${mode})`,
            ok: true,
          },
        };
      }

      case "open_url": {
        const url = String(args.url ?? "").trim();
        const opened = await openUrl(url);
        return {
          output: { ok: true, url: opened },
          log: {
            name,
            args: { url: opened },
            resultSummary: `Открыта ссылка ${opened}`,
            ok: true,
          },
        };
      }

      case "read_active_browser_tab": {
        const tab = await readActiveBrowserTab();
        return {
          output: { ok: true, ...tab },
          log: {
            name,
            args,
            resultSummary: `${tab.browser}: ${tab.title || tab.url || "буфер"}`,
            ok: true,
          },
        };
      }

      case "read_local_clipboard": {
        const text = await readLocalClipboard();
        return {
          output: { ok: true, text },
          log: {
            name,
            args,
            resultSummary: `Прочитан буфер (${text.length} симв.)`,
            ok: true,
          },
        };
      }

      case "write_local_clipboard": {
        const text = String(args.text ?? "");
        await copyToClipboard(text);
        return {
          output: { ok: true, chars: text.length },
          log: {
            name,
            args: { chars: text.length },
            resultSummary: `Записано в буфер (${text.length} симв.)`,
            ok: true,
          },
        };
      }

      case "create_or_update_project": {
        const title = String(args.title ?? "").trim();
        if (!title) {
          throw new Error("Не указано название проекта.");
        }
        const existing = store.projects.find(
          (p) => p.title.toLowerCase() === title.toLowerCase()
        );
        const validStatuses: ProjectStatus[] = [
          "idea",
          "development",
          "mvp",
          "production",
        ];
        const rawStatus = String(args.status ?? "").toLowerCase() as ProjectStatus;
        const status: ProjectStatus = validStatuses.includes(rawStatus)
          ? rawStatus
          : existing?.status ?? "idea";

        const priorityRaw = args.priority !== undefined ? Number(args.priority) : undefined;
        const priority =
          priorityRaw && Number.isFinite(priorityRaw)
            ? Math.min(5, Math.max(1, Math.round(priorityRaw)))
            : existing?.priority ?? 3;

        const saved = await store.saveProject({
          id: existing?.id ?? null,
          title: existing?.title ?? title,
          description:
            args.description !== undefined
              ? String(args.description)
              : existing?.description ?? "",
          status,
          stack:
            args.stack !== undefined
              ? String(args.stack)
              : existing?.stack ?? "",
          localPath:
            args.local_path !== undefined
              ? String(args.local_path).trim() || null
              : existing?.localPath ?? null,
          nodeId: existing?.nodeId ?? null,
          githubUrl:
            args.github_url !== undefined
              ? String(args.github_url).trim() || null
              : existing?.githubUrl ?? null,
          deployUrl:
            args.deploy_url !== undefined
              ? String(args.deploy_url).trim() || null
              : existing?.deployUrl ?? null,
          devCommand:
            args.dev_command !== undefined
              ? String(args.dev_command).trim() || null
              : existing?.devCommand ?? null,
          tasks: existing?.tasks ?? [],
          priority,
        });

        if (!saved) {
          throw new Error("Не удалось сохранить проект.");
        }

        return {
          output: { ok: true, project: saved, updated: Boolean(existing) },
          log: {
            name,
            args: { title: saved.title, status: saved.status },
            resultSummary: `${existing ? "Обновлён" : "Создан"} проект «${saved.title}» (${saved.status})`,
            ok: true,
          },
        };
      }

      case "add_project_task": {
        const refRaw = String(args.project_title_or_id ?? "").trim();
        const taskText = String(args.task_text ?? "").trim();
        if (!taskText) {
          throw new Error("Текст задачи не может быть пустым.");
        }
        const project = findProjectByTitleOrId(refRaw);
        if (!project) {
          throw new Error(`Проект «${refRaw}» не найден в CRM.`);
        }

        const nextTasks = [
          ...project.tasks,
          {
            id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            text: taskText,
            done: false,
          },
        ];

        const saved = await store.saveProject({
          id: project.id,
          title: project.title,
          description: project.description,
          status: project.status,
          stack: project.stack,
          localPath: project.localPath ?? null,
          nodeId: project.nodeId ?? null,
          githubUrl: project.githubUrl ?? null,
          deployUrl: project.deployUrl ?? null,
          devCommand: project.devCommand ?? null,
          tasks: nextTasks,
          priority: project.priority,
        });

        if (!saved) {
          throw new Error("Не удалось добавить задачу в проект.");
        }

        return {
          output: { ok: true, projectId: saved.id, title: saved.title, totalTasks: saved.tasks.length },
          log: {
            name,
            args: { project: saved.title, task: taskText },
            resultSummary: `Задача добавлена в «${saved.title}»: ${taskText}`,
            ok: true,
          },
        };
      }

      case "open_project_workspace": {
        const refRaw = String(args.project_title_or_id ?? "").trim();
        const target = String(args.target ?? "cursor").toLowerCase();
        const project = findProjectByTitleOrId(refRaw);
        if (!project) {
          throw new Error(`Проект «${refRaw}» не найден в CRM.`);
        }

        if (target === "github") {
          if (!project.githubUrl) {
            throw new Error(`У проекта «${project.title}» не указана ссылка GitHub.`);
          }
          const opened = await openUrl(project.githubUrl);
          return {
            output: { ok: true, project: project.title, target, url: opened },
            log: {
              name,
              args: { project: project.title, target },
              resultSummary: `Открыт GitHub проекта «${project.title}»`,
              ok: true,
            },
          };
        }

        if (target === "deploy") {
          if (!project.deployUrl) {
            throw new Error(`У проекта «${project.title}» не указан URL сайта.`);
          }
          const opened = await openUrl(project.deployUrl);
          return {
            output: { ok: true, project: project.title, target, url: opened },
            log: {
              name,
              args: { project: project.title, target },
              resultSummary: `Открыт сайт проекта «${project.title}»`,
              ok: true,
            },
          };
        }

        if (!project.localPath) {
          throw new Error(`У проекта «${project.title}» не задана локальная папка.`);
        }

        if (target === "dev") {
          const cmd = project.devCommand?.trim() || "npm run dev";
          const msg = await runProjectDevServer(project.localPath, cmd);
          return {
            output: { ok: true, project: project.title, target, message: msg },
            log: {
              name,
              args: { project: project.title, target, cmd },
              resultSummary: msg,
              ok: true,
            },
          };
        }

        if (target === "cursor") {
          await openInEditor(project.localPath, "cursor");
        } else if (target === "vscode") {
          await openInEditor(project.localPath, "code");
        } else if (target === "terminal") {
          await openInTerminal(project.localPath);
        } else {
          await openInSystem(project.localPath);
        }

        return {
          output: {
            ok: true,
            project: project.title,
            target,
            localPath: project.localPath,
          },
          log: {
            name,
            args: { project: project.title, target },
            resultSummary: `Проект «${project.title}» открыт (${target})`,
            ok: true,
          },
        };
      }

      case "hub_list_structure": {
        const structure = buildHubStructureSnapshot();
        return {
          output: {
            ok: true,
            activeNode: structure.activeNode,
            sections: structure.sections,
            allNodes: structure.allNodes,
          },
          log: {
            name,
            args,
            resultSummary: structure.activeNode
              ? `Разделов: ${structure.allNodes.length}, активный: «${structure.activeNode.path}»`
              : `Разделов: ${structure.allNodes.length}`,
            ok: true,
          },
        };
      }

      case "fs_create_directory": {
        const rawPath = String(args.path ?? "").trim();
        if (!rawPath) {
          throw new Error("Не указан путь создаваемой папки.");
        }
        const res = await fsCreateDirectory(rawPath);
        return {
          output: { ok: true, path: res.path, created: res.created },
          log: {
            name,
            args: { path: rawPath },
            resultSummary: res.created
              ? `Создана папка: ${res.path}`
              : `Папка уже существует: ${res.path}`,
            ok: true,
          },
        };
      }

      case "fs_move_or_copy": {
        const sourcePath = String(args.source_path ?? "").trim();
        const destinationPath = String(args.destination_path ?? "").trim();
        const modeRaw = String(args.mode ?? "move").trim().toLowerCase();
        if (modeRaw !== "move" && modeRaw !== "copy") {
          throw new Error("Параметр mode должен быть 'move' или 'copy'.");
        }
        const res = await fsMoveOrCopy(sourcePath, destinationPath, modeRaw);
        await store.refreshPathInspections([res.destinationPath]);
        return {
          output: {
            ok: true,
            sourcePath: res.sourcePath,
            destinationPath: res.destinationPath,
            mode: res.mode,
            isDir: res.isDir,
          },
          log: {
            name,
            args: { sourcePath, destinationPath, mode: modeRaw },
            resultSummary: `${modeRaw === "move" ? "Перемещено" : "Скопировано"}: ${res.destinationPath}`,
            ok: true,
          },
        };
      }

      case "hub_add_item": {
        const rawPath = String(args.path ?? "").trim();
        if (!rawPath) {
          throw new Error("Не указан путь к файлу или папке для привязки.");
        }
        const sectionRef = args.section_name_or_id
          ? String(args.section_name_or_id).trim()
          : "";
        const subsectionRef = args.subsection_name_or_id
          ? String(args.subsection_name_or_id).trim()
          : "";

        const resolvedNode = resolveHubNode(sectionRef, subsectionRef);
        if (!resolvedNode) {
          const structure = buildHubStructureSnapshot();
          return {
            output: {
              ok: false,
              error: `Раздел/подраздел не найден (${sectionRef || "сюда"}${
                subsectionRef ? ` -> ${subsectionRef}` : ""
              }).`,
              availableSections: structure.sections,
            },
            log: {
              name,
              args: { path: rawPath, sectionRef, subsectionRef },
              resultSummary: "Раздел не найден",
              ok: false,
            },
          };
        }

        const inspection = await inspectPath(rawPath);
        if (!inspection.exists) {
          throw new Error(`Файл или папка не найдены на диске: ${inspection.path}`);
        }

        await store.attachPaths([inspection.path], resolvedNode.id);

        const rawTags = args.tags;
        const cleanTags: string[] = Array.isArray(rawTags)
          ? rawTags
              .map((t) => String(t).trim())
              .filter(Boolean)
          : typeof rawTags === "string"
          ? rawTags
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean)
          : [];

        if (cleanTags.length > 0) {
          const updatedState = useJarvisStore.getState();
          const attached = updatedState.items.find(
            (i) =>
              i.node_id === resolvedNode.id &&
              i.physical_path === inspection.path
          );
          if (attached) {
            const mergedTags = Array.from(
              new Set([...attached.tags, ...cleanTags])
            );
            await updatedState.updateItemDetails(
              attached.id,
              mergedTags,
              attached.notes,
              attached.is_pinned
            );
          }
        }

        const sectionPath = formatHubNodePath(resolvedNode.id);
        return {
          output: {
            ok: true,
            path: inspection.path,
            itemType: inspection.itemType,
            sectionId: resolvedNode.id,
            sectionTitle: resolvedNode.title,
            sectionPath,
            tags: cleanTags,
          },
          log: {
            name,
            args: { path: inspection.path, sectionPath },
            resultSummary: `Привязано в «${sectionPath}»: ${inspection.path}`,
            ok: true,
          },
        };
      }

      case "hub_remove_item": {
        const refRaw = String(args.item_id_or_name ?? "").trim();
        if (!refRaw) {
          throw new Error("Не указан элемент для удаления из хаба.");
        }
        const sectionRef = args.section_name_or_id
          ? String(args.section_name_or_id).trim()
          : "";

        let filterNodeId: number | null = null;
        if (sectionRef) {
          const node = resolveHubNode(sectionRef, "");
          if (!node) {
            const structure = buildHubStructureSnapshot();
            return {
              output: {
                ok: false,
                error: `Раздел/подраздел «${sectionRef}» не найден.`,
                availableSections: structure.sections,
              },
              log: {
                name,
                args: { item_id_or_name: refRaw, sectionRef },
                resultSummary: "Раздел не найден",
                ok: false,
              },
            };
          }
          filterNodeId = node.id;
        }

        const candidates =
          filterNodeId !== null
            ? store.items.filter((i) => i.node_id === filterNodeId)
            : store.items;

        let targetItem = /^\d+$/.test(refRaw)
          ? candidates.find((i) => i.id === Number(refRaw))
          : undefined;

        if (!targetItem) {
          const lowerRef = refRaw.toLowerCase();
          const exactMatches = candidates.filter(
            (i) =>
              i.name.toLowerCase() === lowerRef ||
              i.physical_path.toLowerCase() === lowerRef
          );
          if (exactMatches.length === 1) {
            targetItem = exactMatches[0];
          } else if (exactMatches.length > 1) {
            return {
              output: {
                ok: false,
                error: `Найдено несколько элементов «${refRaw}» в разных разделах. Уточните section_name_or_id или числовой ID.`,
                matches: exactMatches.map((m) => ({
                  id: m.id,
                  name: m.name,
                  section: formatHubNodePath(m.node_id),
                  path: m.physical_path,
                })),
              },
              log: {
                name,
                args: { item_id_or_name: refRaw },
                resultSummary: "Требуется уточнение раздела",
                ok: false,
              },
            };
          } else {
            const partialMatches = candidates.filter((i) =>
              i.name.toLowerCase().includes(lowerRef)
            );
            if (partialMatches.length === 1) {
              targetItem = partialMatches[0];
            } else if (partialMatches.length > 1) {
              return {
                output: {
                  ok: false,
                  error: `Найдено несколько совпадений по «${refRaw}». Уточните имя, раздел или ID.`,
                  matches: partialMatches.map((m) => ({
                    id: m.id,
                    name: m.name,
                    section: formatHubNodePath(m.node_id),
                    path: m.physical_path,
                  })),
                },
                log: {
                  name,
                  args: { item_id_or_name: refRaw },
                  resultSummary: "Найдено несколько совпадений",
                  ok: false,
                },
              };
            }
          }
        }

        if (!targetItem) {
          throw new Error(`Элемент «${refRaw}» не найден в хабе.`);
        }

        const removedSection = formatHubNodePath(targetItem.node_id);
        await store.unlinkItemById(targetItem.id);
        return {
          output: {
            ok: true,
            removedId: targetItem.id,
            name: targetItem.name,
            path: targetItem.physical_path,
            sectionPath: removedSection,
            diskFilePreserved: true,
          },
          log: {
            name,
            args: { item_id_or_name: refRaw },
            resultSummary: `Убрано из «${removedSection}»: ${targetItem.name}`,
            ok: true,
          },
        };
      }

      case "hub_create_section": {
        const rawName = String(args.name ?? "").trim();
        if (!rawName) {
          throw new Error("Не указано название нового раздела.");
        }
        const icon = args.icon ? String(args.icon).trim() : "folder";
        const color = args.color ? String(args.color).trim() : null;

        const existing = store.nodes.find(
          (n) =>
            n.parent_id === null &&
            n.title.toLowerCase() === rawName.toLowerCase()
        );
        if (existing) {
          store.selectNode(existing.id);
          return {
            output: {
              ok: true,
              id: existing.id,
              name: existing.title,
              icon: existing.icon,
              color,
              path: existing.title,
              created: false,
            },
            log: {
              name,
              args: { name: rawName, icon },
              resultSummary: `Раздел «${existing.title}» уже существует (ID ${existing.id})`,
              ok: true,
            },
          };
        }

        const newId = await store.addNode(null, rawName, icon || "folder");
        if (newId === null) {
          throw new Error(`Не удалось создать раздел «${rawName}».`);
        }

        return {
          output: {
            ok: true,
            id: newId,
            name: rawName,
            icon: icon || "folder",
            color,
            path: rawName,
            created: true,
          },
          log: {
            name,
            args: { name: rawName, icon },
            resultSummary: `Создан раздел «${rawName}» (ID ${newId})`,
            ok: true,
          },
        };
      }

      case "hub_create_subsection": {
        const parentRef = String(args.section_name_or_id ?? "").trim();
        const rawName = String(args.name ?? "").trim();
        if (!rawName) {
          throw new Error("Не указано название нового подраздела.");
        }

        const parentNode = resolveHubNode(parentRef, "");
        if (!parentNode) {
          const structure = buildHubStructureSnapshot();
          return {
            output: {
              ok: false,
              error: `Родительский раздел «${parentRef || "сюда"}» не найден.`,
              availableSections: structure.sections,
            },
            log: {
              name,
              args: { section_name_or_id: parentRef, name: rawName },
              resultSummary: "Родительский раздел не найден",
              ok: false,
            },
          };
        }

        const existing = store.nodes.find(
          (n) =>
            n.parent_id === parentNode.id &&
            n.title.toLowerCase() === rawName.toLowerCase()
        );
        if (existing) {
          store.selectNode(existing.id);
          const fullPath = formatHubNodePath(existing.id);
          return {
            output: {
              ok: true,
              id: existing.id,
              parentId: parentNode.id,
              name: existing.title,
              path: fullPath,
              created: false,
            },
            log: {
              name,
              args: { parent: parentNode.title, name: rawName },
              resultSummary: `Подраздел «${fullPath}» уже существует (ID ${existing.id})`,
              ok: true,
            },
          };
        }

        const newId = await store.addNode(parentNode.id, rawName, "folder");
        if (newId === null) {
          throw new Error(
            `Не удалось создать подраздел «${rawName}» в «${parentNode.title}».`
          );
        }

        const fullPath = `${formatHubNodePath(parentNode.id)} / ${rawName}`;
        return {
          output: {
            ok: true,
            id: newId,
            parentId: parentNode.id,
            parentTitle: parentNode.title,
            name: rawName,
            path: fullPath,
            created: true,
          },
          log: {
            name,
            args: { parent: parentNode.title, name: rawName },
            resultSummary: `Создан подраздел «${fullPath}» (ID ${newId})`,
            ok: true,
          },
        };
      }

      case "remote_fs_roots": {
        const refRaw = args.peer_name_or_id ? String(args.peer_name_or_id).trim() : "";
        const targetPeer = resolveTargetPeerOrLocal(refRaw);
        const roots = await remoteFsRoots(targetPeer ? targetPeer.id : null);
        const deviceLabel = targetPeer
          ? targetPeer.device_name
          : store.deviceInfo?.hostname ?? "Этот ПК";
        return {
          output: {
            ok: true,
            device: deviceLabel,
            peerId: targetPeer?.id ?? null,
            roots,
          },
          log: {
            name,
            args: { peer: deviceLabel },
            resultSummary: `${deviceLabel}: доступно корней ${roots.length}`,
            ok: true,
          },
        };
      }

      case "remote_fs_list": {
        const targetPath = String(args.path ?? "").trim();
        if (!targetPath) {
          throw new Error("Не указан путь к папке.");
        }
        const refRaw = args.peer_name_or_id ? String(args.peer_name_or_id).trim() : "";
        const targetPeer = resolveTargetPeerOrLocal(refRaw);
        const listed = await remoteFsList(
          targetPath,
          targetPeer ? targetPeer.id : null
        );
        const deviceLabel = targetPeer
          ? targetPeer.device_name
          : store.deviceInfo?.hostname ?? "Этот ПК";
        return {
          output: {
            ok: true,
            device: deviceLabel,
            ...listed,
          },
          log: {
            name,
            args: { path: targetPath, peer: deviceLabel },
            resultSummary: `${deviceLabel}: ${listed.entries.length} элем. в ${listed.currentPath}`,
            ok: true,
          },
        };
      }

      case "remote_fs_search": {
        const query = String(args.query ?? "").trim();
        if (!query) {
          throw new Error("Не указан поисковый запрос.");
        }
        const refRaw = args.peer_name_or_id ? String(args.peer_name_or_id).trim() : "";
        const rootPath = args.root_path ? String(args.root_path).trim() : null;
        const targetPeer = resolveTargetPeerOrLocal(refRaw);
        const searchRes = await remoteFsSearch(
          query,
          targetPeer ? targetPeer.id : null,
          rootPath,
          60
        );
        const deviceLabel = targetPeer
          ? targetPeer.device_name
          : store.deviceInfo?.hostname ?? "Этот ПК";
        return {
          output: {
            ok: true,
            device: deviceLabel,
            ...searchRes,
          },
          log: {
            name,
            args: { query, peer: deviceLabel, rootPath },
            resultSummary: `${deviceLabel}: найдено ${searchRes.results.length} по «${query}»`,
            ok: true,
          },
        };
      }

      case "remote_fs_pull": {
        const remotePath = String(args.remote_path ?? "").trim();
        if (!remotePath) {
          throw new Error("Не указан путь remote_path к файлу на втором ПК.");
        }
        const refRaw = args.peer_name_or_id ? String(args.peer_name_or_id).trim() : "";
        const peer = resolveRemotePeerRequired(refRaw);
        const localDestDir = args.local_dest_dir
          ? String(args.local_dest_dir).trim() || null
          : null;
        const attachRef = args.attach_to_section
          ? String(args.attach_to_section).trim()
          : "";

        let attachNodeId: number | null = null;
        let attachedSectionPath: string | null = null;
        if (attachRef) {
          const resolvedNode = resolveHubNode(attachRef, "");
          if (!resolvedNode) {
            const structure = buildHubStructureSnapshot();
            return {
              output: {
                ok: false,
                error: `Раздел «${attachRef}» для привязки не найден.`,
                availableSections: structure.sections,
              },
              log: {
                name,
                args: { remotePath, attachRef },
                resultSummary: "Раздел для привязки не найден",
                ok: false,
              },
            };
          }
          attachNodeId = resolvedNode.id;
          attachedSectionPath = formatHubNodePath(resolvedNode.id);
        }

        const pullRes = await remoteFsPull(
          peer.id,
          remotePath,
          localDestDir,
          attachNodeId
        );
        if (attachNodeId !== null) {
          await store.refreshLocalItems();
        }

        return {
          output: {
            ok: true,
            peer: peer.device_name,
            ...pullRes,
            attachedSection: attachedSectionPath,
          },
          log: {
            name,
            args: { peer: peer.device_name, remotePath, attachedSectionPath },
            resultSummary: `Скачано с ${peer.device_name}: ${pullRes.fileName} (${pullRes.sizeBytes} Б)`,
            ok: true,
          },
        };
      }

      case "network_wake_peer": {
        const refRaw = args.peer_name_or_id ? String(args.peer_name_or_id).trim() : "";
        const peer = resolveRemotePeerRequired(refRaw);
        const message = await wakePeer(peer.id);
        return {
          output: {
            ok: true,
            peerId: peer.id,
            peer: peer.device_name,
            ip: peer.last_ip,
            macAddress: peer.mac_address ?? null,
            message,
          },
          log: {
            name,
            args: { peer: peer.device_name },
            actionLabel: "Wake-on-LAN",
            targetLabel: peer.device_name,
            resultSummary: message,
            ok: true,
          },
        };
      }

      case "ui_set_view_mode": {
        const mode = normalizeSourceViewMode(String(args.mode ?? ""));
        store.setMainView("explorer");
        store.setSourceViewMode(mode);
        const modeLabels: Record<typeof mode, string> = {
          local: "Этот ПК",
          remote: "Второй ПК",
          split: "Два экрана",
          drives: "Диски",
        };
        return {
          output: { ok: true, mainView: "explorer", sourceViewMode: mode },
          log: {
            name,
            args: { mode },
            actionLabel: "Переключение режима",
            targetLabel: modeLabels[mode],
            openTarget:
              mode === "drives"
                ? { kind: "drives", peerId: store.drivesDeviceId }
                : undefined,
            resultSummary: `Центральная область: «${modeLabels[mode]}»`,
            ok: true,
          },
        };
      }

      case "ui_open_section": {
        const refRaw = String(args.section_name_or_id ?? "").trim();
        if (!refRaw) {
          throw new Error("Не указан раздел для открытия.");
        }
        const targetNode = resolveHubNode(refRaw, "");
        if (!targetNode) {
          const structure = buildHubStructureSnapshot();
          return {
            output: {
              ok: false,
              error: `Раздел «${refRaw}» не найден.`,
              availableSections: structure.sections,
            },
            log: {
              name,
              args: { section_name_or_id: refRaw },
              actionLabel: "Открытие раздела",
              targetLabel: refRaw,
              resultSummary: `Раздел «${refRaw}» не найден`,
              ok: false,
            },
          };
        }

        store.setMainView("explorer");
        store.setActiveModal("none");
        if (store.sourceViewMode === "drives" || store.sourceViewMode === "remote") {
          store.setSourceViewMode("local");
        }
        if (store.searchQuery.trim()) {
          store.setSearchQuery("");
        }
        if (targetNode.parent_id !== null) {
          store.expandNode(targetNode.parent_id);
        } else {
          store.expandNode(targetNode.id);
        }
        store.selectNode(targetNode.id);

        const sectionPath = formatHubNodePath(targetNode.id);
        return {
          output: {
            ok: true,
            nodeId: targetNode.id,
            title: targetNode.title,
            path: sectionPath,
          },
          log: {
            name,
            args: { section_name_or_id: refRaw },
            actionLabel: "Открыт раздел",
            targetLabel: sectionPath,
            openTarget: { kind: "section", nodeId: targetNode.id },
            resultSummary: `Открыт раздел «${sectionPath}»`,
            ok: true,
          },
        };
      }

      case "ui_set_filters": {
        const plan = normalizeFilterArgs({
          tag: args.tag,
          search_query: args.search_query,
        });
        if (!plan.hasTag && !plan.hasSearchQuery) {
          throw new Error("Укажите tag и/или search_query для фильтрации.");
        }
        store.setMainView("explorer");
        if (plan.hasTag) {
          store.setSelectedTag(plan.tag);
        }
        if (plan.hasSearchQuery) {
          store.setSearchQuery(plan.searchQuery);
        }
        const latest = useJarvisStore.getState();
        const parts: string[] = [];
        if (latest.selectedTag) parts.push(`#${latest.selectedTag}`);
        if (latest.searchQuery) parts.push(`«${latest.searchQuery}»`);
        const summary =
          parts.length > 0
            ? `Фильтры: ${parts.join(", ")}`
            : "Фильтры сброшены";
        return {
          output: {
            ok: true,
            selectedTag: latest.selectedTag,
            searchQuery: latest.searchQuery,
          },
          log: {
            name,
            args,
            actionLabel: "Фильтры",
            targetLabel: parts.join(" • ") || "Сброс",
            resultSummary: summary,
            ok: true,
          },
        };
      }

      case "ui_toggle_modal": {
        const modalRaw = String(args.modal ?? "").trim();
        const open = args.open !== undefined ? Boolean(args.open) : true;
        const plan = planUiToggleModal(modalRaw, open);
        store.setMainView(plan.mainView);
        store.setActiveModal(plan.activeModal);
        return {
          output: {
            ok: true,
            mainView: plan.mainView,
            activeModal: plan.activeModal,
          },
          log: {
            name,
            args: { modal: modalRaw, open },
            actionLabel: open ? "Открыто окно" : "Закрыто окно",
            targetLabel: plan.label,
            openTarget:
              plan.mainView === "projects"
                ? { kind: "crm" }
                : plan.activeModal !== "none"
                ? { kind: "modal", modal: plan.activeModal }
                : undefined,
            resultSummary: plan.label,
            ok: true,
          },
        };
      }

      case "ui_drives_navigate": {
        const peerRef = args.peer_name_or_id
          ? String(args.peer_name_or_id).trim()
          : "";
        let targetDeviceId: number | null | undefined = undefined;
        let deviceLabel = store.deviceInfo?.hostname ?? "Этот ПК";

        if (peerRef) {
          const resolvedPeer = resolveTargetPeerOrLocal(peerRef);
          targetDeviceId = resolvedPeer ? resolvedPeer.id : null;
          deviceLabel = resolvedPeer
            ? resolvedPeer.device_name
            : store.deviceInfo?.hostname ?? "Этот ПК";
        } else if (store.drivesDeviceId !== null) {
          const existingPeer = store.peers.find(
            (p) => p.id === store.drivesDeviceId
          );
          if (existingPeer) deviceLabel = existingPeer.device_name;
        } else if (store.activePeerId !== null && !store.drivesDeviceInitialized) {
          targetDeviceId = store.activePeerId;
          const activePeer = store.peers.find((p) => p.id === store.activePeerId);
          if (activePeer) deviceLabel = activePeer.device_name;
        }

        const pathArg = args.path ? String(args.path).trim() : null;
        const rootArg = args.root_path ? String(args.root_path).trim() : null;
        const navRes = await store.navigateDrives({
          path: pathArg,
          rootPath: rootArg,
          deviceId: targetDeviceId,
        });

        const finalPeer =
          navRes.deviceId !== null
            ? store.peers.find((p) => p.id === navRes.deviceId)
            : null;
        if (finalPeer) deviceLabel = finalPeer.device_name;

        return {
          output: {
            ok: true,
            device: deviceLabel,
            deviceId: navRes.deviceId,
            rootPath: navRes.rootPath,
            currentPath: navRes.currentPath,
            entriesCount: navRes.entriesCount,
          },
          log: {
            name,
            args: { path: pathArg, rootPath: rootArg, peer: deviceLabel },
            actionLabel: "Навигация в Дисках",
            targetLabel: `${deviceLabel} • ${navRes.currentPath || navRes.rootPath || "корни"}`,
            openTarget: {
              kind: "drives",
              peerId: navRes.deviceId,
              value: navRes.currentPath,
              rootPath: navRes.rootPath,
            },
            resultSummary: navRes.currentPath
              ? `${deviceLabel}: открыто ${navRes.currentPath} (${navRes.entriesCount} элем.)`
              : `${deviceLabel}: открыт режим «Диски»`,
            ok: true,
          },
        };
      }

      case "hub_rename_section": {
        const refRaw = String(args.section_name_or_id ?? "").trim();
        const newName = String(args.new_name ?? "").trim();
        if (!newName) {
          throw new Error("Не указано новое название раздела.");
        }
        const targetNode = resolveHubNode(refRaw, "");
        if (!targetNode) {
          throw new Error(`Раздел «${refRaw}» не найден.`);
        }
        const oldTitle = targetNode.title;
        await store.renameNodeById(targetNode.id, newName);
        const updatedPath = formatHubNodePath(targetNode.id);
        return {
          output: {
            ok: true,
            id: targetNode.id,
            oldName: oldTitle,
            newName,
            path: updatedPath,
          },
          log: {
            name,
            args: { oldName: oldTitle, newName },
            actionLabel: "Переименован раздел",
            targetLabel: updatedPath,
            openTarget: { kind: "section", nodeId: targetNode.id },
            resultSummary: `«${oldTitle}» → «${newName}»`,
            ok: true,
          },
        };
      }

      case "hub_delete_section": {
        const refRaw = String(args.section_name_or_id ?? "").trim();
        if (!refRaw) {
          throw new Error("Не указан удаляемый раздел.");
        }
        const targetNode = resolveHubNode(refRaw, "");
        if (!targetNode) {
          throw new Error(`Раздел «${refRaw}» не найден.`);
        }
        const sectionPath = formatHubNodePath(targetNode.id);
        const childCount = store.nodes.filter(
          (n) => n.parent_id === targetNode.id
        ).length;

        const confirmed = await confirmDestructiveAction({
          toolName: name,
          title: "Удаление раздела JarvisHub",
          description:
            childCount > 0
              ? `Раздел «${sectionPath}» и его подразделы (${childCount}) будут удалены из структуры хаба. Файлы на диске сохранятся.`
              : `Раздел «${sectionPath}» будет удалён из структуры хаба. Файлы на диске сохранятся.`,
          targetLabel: sectionPath,
          dangerLevel: "danger",
        });

        if (!confirmed) {
          return {
            output: {
              ok: false,
              requires_confirmation: true,
              cancelled: true,
              message: `Удаление раздела «${sectionPath}» отменено пользователем.`,
            },
            log: {
              name,
              args: { section_name_or_id: refRaw },
              actionLabel: "Удаление раздела",
              targetLabel: sectionPath,
              requiresConfirmation: true,
              cancelled: true,
              resultSummary: `Удаление отменено (${sectionPath})`,
              ok: false,
            },
          };
        }

        await store.removeNodeById(targetNode.id);
        return {
          output: {
            ok: true,
            requires_confirmation: true,
            deletedId: targetNode.id,
            deletedPath: sectionPath,
            diskFilesPreserved: true,
          },
          log: {
            name,
            args: { section_name_or_id: refRaw },
            actionLabel: "Раздел удалён",
            targetLabel: sectionPath,
            requiresConfirmation: true,
            resultSummary: `Удалён раздел «${sectionPath}»`,
            ok: true,
          },
        };
      }

      case "hub_update_item": {
        const refRaw = String(args.item_id_or_name ?? "").trim();
        const item = resolveHubItem(refRaw);
        if (!item) {
          throw new Error(`Элемент «${refRaw}» не найден в локальном хабе.`);
        }

        let nextTags = [...item.tags];
        if (Array.isArray(args.tags)) {
          nextTags = args.tags.map((t) => String(t).trim()).filter(Boolean);
        } else {
          if (Array.isArray(args.add_tags)) {
            const toAdd = args.add_tags
              .map((t) => String(t).trim())
              .filter(Boolean);
            nextTags = Array.from(new Set([...nextTags, ...toAdd]));
          }
          if (Array.isArray(args.remove_tags)) {
            const toRemove = new Set(
              args.remove_tags.map((t) => String(t).trim().toLowerCase())
            );
            nextTags = nextTags.filter((t) => !toRemove.has(t.toLowerCase()));
          }
        }

        const nextNotes =
          args.notes !== undefined ? String(args.notes) : item.notes;
        const nextPinned =
          args.is_pinned !== undefined
            ? Boolean(args.is_pinned)
            : item.is_pinned;

        await store.updateItemDetails(item.id, nextTags, nextNotes, nextPinned);
        return {
          output: {
            ok: true,
            itemId: item.id,
            name: item.name,
            tags: nextTags,
            notes: nextNotes,
            isPinned: nextPinned,
          },
          log: {
            name,
            args: { item: item.name, tags: nextTags, isPinned: nextPinned },
            actionLabel: "Обновлён элемент",
            targetLabel: item.name,
            openTarget: { kind: "section", nodeId: item.node_id },
            resultSummary: `Обновлён «${item.name}» (тегов: ${nextTags.length}${
              nextPinned ? ", закреплён" : ""
            })`,
            ok: true,
          },
        };
      }

      case "crm_toggle_task": {
        const projectRef = String(args.project_title_or_id ?? "").trim();
        const taskRef = String(args.task_id_or_text ?? "").trim();
        if (!taskRef) {
          throw new Error("Не указана задача для переключения.");
        }
        const project = findProjectByTitleOrId(projectRef);
        if (!project) {
          throw new Error(`Проект «${projectRef}» не найден в CRM.`);
        }

        const lowerTask = taskRef.toLowerCase();
        const task =
          project.tasks.find((t) => t.id === taskRef) ??
          project.tasks.find((t) => t.text.toLowerCase() === lowerTask) ??
          project.tasks.find((t) => t.text.toLowerCase().includes(lowerTask));
        if (!task) {
          throw new Error(
            `Задача «${taskRef}» не найдена в проекте «${project.title}».`
          );
        }

        await store.toggleTaskInProject(project.id, task.id);
        const nextDone = !task.done;
        return {
          output: {
            ok: true,
            projectId: project.id,
            project: project.title,
            taskId: task.id,
            taskText: task.text,
            done: nextDone,
          },
          log: {
            name,
            args: { project: project.title, task: task.text },
            actionLabel: nextDone ? "Задача выполнена" : "Задача возвращена",
            targetLabel: project.title,
            openTarget: { kind: "crm" },
            resultSummary: `${nextDone ? "✓" : "○"} ${task.text} (${project.title})`,
            ok: true,
          },
        };
      }

      case "crm_delete_project": {
        const projectRef = String(args.project_title_or_id ?? "").trim();
        const project = findProjectByTitleOrId(projectRef);
        if (!project) {
          throw new Error(`Проект «${projectRef}» не найден в CRM.`);
        }

        const confirmed = await confirmDestructiveAction({
          toolName: name,
          title: "Удаление проекта из CRM",
          description: `Удалить карточку проекта «${project.title}» с доски CRM JarvisHub? Локальные файлы проекта на диске сохранятся.`,
          targetLabel: project.title,
          dangerLevel: "danger",
        });

        if (!confirmed) {
          return {
            output: {
              ok: false,
              requires_confirmation: true,
              cancelled: true,
              message: `Удаление проекта «${project.title}» отменено пользователем.`,
            },
            log: {
              name,
              args: { project: project.title },
              actionLabel: "Удаление проекта CRM",
              targetLabel: project.title,
              requiresConfirmation: true,
              cancelled: true,
              resultSummary: `Отменено пользователем (${project.title})`,
              ok: false,
            },
          };
        }

        await store.removeProject(project.id);
        return {
          output: {
            ok: true,
            requires_confirmation: true,
            deletedProjectId: project.id,
            title: project.title,
          },
          log: {
            name,
            args: { project: project.title },
            actionLabel: "Проект удалён из CRM",
            targetLabel: project.title,
            requiresConfirmation: true,
            openTarget: { kind: "crm" },
            resultSummary: `Удалён проект «${project.title}»`,
            ok: true,
          },
        };
      }

      case "network_sync_peer": {
        const refRaw = args.peer_name_or_id
          ? String(args.peer_name_or_id).trim()
          : "";
        const peer = resolveRemotePeerRequired(refRaw);
        await store.syncActivePeer(peer.id);
        const refreshed = useJarvisStore
          .getState()
          .peers.find((p) => p.id === peer.id);
        const online = refreshed?.status === "online";
        return {
          output: {
            ok: online,
            peerId: peer.id,
            peer: peer.device_name,
            status: refreshed?.status ?? peer.status,
          },
          log: {
            name,
            args: { peer: peer.device_name },
            actionLabel: "Синхронизация P2P",
            targetLabel: peer.device_name,
            resultSummary: online
              ? `Синхронизировано с ${peer.device_name}`
              : `${peer.device_name}: недоступен (Offline)`,
            ok: online,
          },
        };
      }

      case "system_power_action": {
        const actionRaw = String(args.action ?? "lock").trim().toLowerCase();
        if (
          actionRaw !== "lock" &&
          actionRaw !== "sleep" &&
          actionRaw !== "shutdown"
        ) {
          throw new Error("Параметр action должен быть lock, sleep или shutdown.");
        }
        const target = String(args.target ?? "peer").toLowerCase();
        const peerRef = args.peer_name_or_id
          ? String(args.peer_name_or_id).trim()
          : "";

        let useLocal = target === "local";
        let peer = null;
        if (!useLocal) {
          peer = peerRef
            ? resolveRemotePeerRequired(peerRef)
            : store.peers.find((p) => p.id === store.activePeerId) ??
              store.peers[0] ??
              null;
          if (!peer) {
            throw new Error("Нет подключённых устройств второго ПК.");
          }
          if (peer.status !== "online") {
            throw new Error(`Устройство ${peer.device_name} сейчас Offline.`);
          }
        }

        const targetLabel = useLocal
          ? store.deviceInfo?.hostname ?? "Этот ПК"
          : peer!.device_name;
        const actionNames: Record<"lock" | "sleep" | "shutdown", string> = {
          lock: "Блокировка экрана",
          sleep: "Перевод в спящий режим",
          shutdown: "Выключение компьютера",
        };

        const confirmed = await confirmDestructiveAction({
          toolName: name,
          title: actionNames[actionRaw],
          description: `Выполнить «${actionNames[actionRaw]}» для устройства «${targetLabel}»?`,
          targetLabel,
          dangerLevel: actionRaw === "shutdown" ? "danger" : "warning",
        });

        if (!confirmed) {
          return {
            output: {
              ok: false,
              requires_confirmation: true,
              cancelled: true,
              message: `Действие «${actionNames[actionRaw]}» отменено пользователем.`,
            },
            log: {
              name,
              args: { action: actionRaw, target: targetLabel },
              actionLabel: actionNames[actionRaw],
              targetLabel,
              requiresConfirmation: true,
              cancelled: true,
              resultSummary: `Отменено пользователем (${targetLabel})`,
              ok: false,
            },
          };
        }

        const res = useLocal
          ? await controlLocalSession(actionRaw)
          : await controlPeerSession(peer!.id, actionRaw);

        return {
          output: {
            ok: res.ok,
            requires_confirmation: true,
            action: actionRaw,
            target: targetLabel,
            message: res.message,
          },
          log: {
            name,
            args: { action: actionRaw, target: targetLabel },
            actionLabel: actionNames[actionRaw],
            targetLabel,
            requiresConfirmation: true,
            resultSummary: res.message,
            ok: res.ok,
          },
        };
      }

      case "vision_capture_screen": {
        const modeRaw = String(args.mode ?? "screen").trim().toLowerCase();
        const mode: "screen" | "active_window" =
          modeRaw === "active_window" || modeRaw === "window"
            ? "active_window"
            : "screen";
        const promptHint = args.prompt_hint
          ? String(args.prompt_hint).trim()
          : "";
        const capture = await captureScreen(mode);

        return {
          output: {
            ok: true,
            mode: capture.mode,
            mimeType: capture.mimeType,
            width: capture.width,
            height: capture.height,
            sizeBytes: capture.sizeBytes,
            capturedAt: capture.capturedAt,
            promptHint: promptHint || undefined,
            note: "Скриншот успешно снят и приложен как изображение для анализа.",
          },
          capturedImage: {
            mimeType: capture.mimeType,
            data: capture.base64,
          },
          log: {
            name,
            args: { mode, ...(promptHint ? { prompt_hint: promptHint } : {}) },
            actionLabel: "Снимок экрана (Vision)",
            targetLabel: `${capture.width}×${capture.height} • ${
              mode === "active_window" ? "Активное окно" : "Весь экран"
            }`,
            resultSummary: `Снят экран ${capture.width}×${capture.height} (${Math.round(
              capture.sizeBytes / 1024
            )} КБ)`,
            ok: true,
          },
        };
      }

      case "skill_propose_save": {
        const title = String(args.title ?? "").trim();
        const content = String(args.content ?? "").trim();
        const kindRaw = String(args.kind ?? "skill").trim().toLowerCase();
        const kind = kindRaw === "rule" ? "rule" : "skill";
        const triggerHint = args.trigger_hint
          ? String(args.trigger_hint).trim()
          : "";

        if (!title || !content) {
          throw new Error("Укажите название (title) и инструкцию (content) для предложения.");
        }

        const proposal = store.proposeSkillSave({
          title,
          kind,
          content,
          triggerHint,
        });

        return {
          output: {
            ok: true,
            requires_user_approval: true,
            saved_to_db: false,
            proposal,
            message:
              "Карточка предложения добавлена в чат. Сохранение в SQLite произойдёт только после нажатия пользователем кнопки «Сохранить».",
          },
          log: {
            name,
            args: { title, kind, trigger_hint: triggerHint },
            actionLabel: "Предложение навыка",
            targetLabel: `${kind === "rule" ? "Правило" : "Навык"}: ${title}`,
            requiresConfirmation: true,
            resultSummary: `Ожидает одобрения: «${title}» (кнопки Сохранить / Отклонить)`,
            ok: true,
          },
        };
      }

      case "distributed_node_capabilities": {
        const targetNode = String(args.target_node ?? "all").trim();
        const localCaps = store.localNodeCapabilities;
        if (targetNode.toLowerCase() === "local") {
          return {
            output: { ok: true, local: localCaps, peers: [] },
            log: {
              name,
              args,
              resultSummary: `Локальный узел: ${localCaps?.tags?.join(", ") || "базовые возможности"}`,
              ok: true,
            },
          };
        }

        const peerResults: Array<Record<string, unknown>> = [];
        const targetPeers =
          targetNode && targetNode.toLowerCase() !== "all"
            ? store.peers.filter(
                (p) =>
                  String(p.id) === targetNode ||
                  p.device_name.toLowerCase().includes(targetNode.toLowerCase())
              )
            : store.peers;

        for (const p of targetPeers) {
          if (p.status !== "online") {
            peerResults.push({
              peerId: p.id,
              deviceName: p.device_name,
              os: p.os,
              status: p.status,
              capabilities: null,
            });
            continue;
          }
          try {
            const caps = await getPeerCapabilities(p.id);
            peerResults.push({
              peerId: p.id,
              deviceName: p.device_name,
              os: p.os,
              status: p.status,
              capabilities: caps,
            });
          } catch (err) {
            peerResults.push({
              peerId: p.id,
              deviceName: p.device_name,
              os: p.os,
              status: p.status,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }

        return {
          output: { ok: true, local: localCaps, peers: peerResults },
          log: {
            name,
            args,
            resultSummary: `Опрошено узлов: ${peerResults.length + (localCaps ? 1 : 0)}`,
            ok: true,
          },
        };
      }

      case "distributed_run_task": {
        const targetNode = String(args.target_node ?? "auto").trim() || "auto";
        const taskKind = String(args.task_kind ?? "system_probe").trim();
        const commandOrUrl =
          typeof args.command_or_url === "string" ? args.command_or_url.trim() : "";
        const urls = Array.isArray(args.urls)
          ? args.urls.map((u) => String(u).trim()).filter(Boolean)
          : undefined;
        const criteria = Array.isArray(args.criteria)
          ? args.criteria.map((c) => String(c).trim()).filter(Boolean)
          : undefined;
        const cwd = typeof args.cwd === "string" ? args.cwd.trim() : undefined;

        if (taskKind === "shell_command") {
          const confirmed = await store.requestActionConfirmation({
            toolName: "distributed_run_task",
            title: `Выполнить shell-команду на узле «${targetNode}»`,
            description:
              "Выполнение произвольной команды терминала на локальном или удалённом узле. Проверьте команду перед запуском.",
            targetLabel: `${targetNode}: ${commandOrUrl || "(пусто)"}`,
            dangerLevel: "danger",
            preview: commandOrUrl || undefined,
          });
          if (!confirmed) {
            return {
              output: { ok: false, requires_confirmation: true, cancelled: true },
              log: {
                name,
                args,
                actionLabel: "Shell на узле",
                targetLabel: targetNode,
                requiresConfirmation: true,
                cancelled: true,
                resultSummary: "Пользователь отменил выполнение shell-команды",
                ok: false,
              },
            };
          }
        }

        const result = await runDistributedTask(targetNode, {
          taskKind,
          commandOrUrl: commandOrUrl || null,
          urls: urls ?? null,
          criteria: criteria ?? null,
          cwd: cwd || null,
        });

        return {
          output: { ok: result.ok, result },
          log: {
            name,
            args,
            actionLabel: `Задача ${taskKind}`,
            targetLabel: result.executedOn,
            resultSummary: `${result.executedOn} (${result.durationMs} мс): ${
              result.ok ? "OK" : "Ошибка"
            }`,
            ok: result.ok,
          },
        };
      }

      case "job_create": {
        const title = String(args.title ?? "").trim();
        if (!title) throw new Error("Укажите название задачи (title).");
        const jobKind = String(args.job_kind ?? "url_monitor").trim();
        const targetNode = String(args.target_node ?? "local").trim() || "local";
        const intervalMinutes = Math.max(1, Number(args.interval_minutes ?? 30));
        const urls = Array.isArray(args.urls)
          ? args.urls.map((u) => String(u).trim()).filter(Boolean)
          : undefined;
        const criteria = Array.isArray(args.criteria)
          ? args.criteria.map((c) => String(c).trim()).filter(Boolean)
          : undefined;
        const commandOrUrl =
          typeof args.command_or_url === "string" ? args.command_or_url.trim() : undefined;
        const taskKind =
          typeof args.task_kind === "string" ? args.task_kind.trim() : undefined;

        const created = await store.createJob({
          title,
          jobKind,
          targetNode,
          intervalMinutes,
          enabled: true,
          config: {
            urls,
            criteria,
            commandOrUrl,
            taskKind,
          },
        });
        if (!created) {
          throw new Error("Не удалось создать фоновую задачу.");
        }

        let immediateRun = null;
        if (args.run_immediately === true) {
          immediateRun = await store.runJobNow(created.id);
        }

        return {
          output: { ok: true, job: created, immediateRun },
          log: {
            name,
            args,
            actionLabel: "Новый воркер",
            targetLabel: `${created.title} (${created.targetNode})`,
            resultSummary: `Создан воркер #${created.id} (${created.jobKind}, ${created.intervalMinutes} мин)`,
            ok: true,
          },
        };
      }

      case "job_run_now": {
        const job = resolveJobByIdOrTitle(store.jobs, String(args.job_id_or_title ?? ""));
        if (!job) {
          throw new Error(`Фоновая задача «${String(args.job_id_or_title ?? "")}» не найдена.`);
        }
        const run = await store.runJobNow(job.id);
        return {
          output: { ok: run?.status === "ok", job, run },
          log: {
            name,
            args,
            actionLabel: "Запуск воркера",
            targetLabel: job.title,
            resultSummary: run?.summary ?? "Выполнено",
            ok: run?.status === "ok",
          },
        };
      }

      case "job_toggle": {
        const job = resolveJobByIdOrTitle(store.jobs, String(args.job_id_or_title ?? ""));
        if (!job) {
          throw new Error(`Фоновая задача «${String(args.job_id_or_title ?? "")}» не найдена.`);
        }
        const enabled = Boolean(args.enabled);
        await store.toggleJob(job.id, enabled);
        return {
          output: { ok: true, jobId: job.id, enabled },
          log: {
            name,
            args,
            actionLabel: enabled ? "Включён воркер" : "Пауза воркера",
            targetLabel: job.title,
            resultSummary: `${job.title}: ${enabled ? "активен" : "на паузе"}`,
            ok: true,
          },
        };
      }

      case "job_list": {
        const limitRuns = Math.max(1, Math.min(50, Number(args.limit_runs ?? 10)));
        if (store.jobs.length === 0) {
          await store.refreshJobsAndRuns().catch(() => {});
        }
        const latestState = useJarvisStore.getState();
        return {
          output: {
            ok: true,
            jobs: latestState.jobs,
            recentRuns: latestState.jobRuns.slice(0, limitRuns),
          },
          log: {
            name,
            args,
            resultSummary: `Воркеров: ${latestState.jobs.length}, отчётов: ${Math.min(limitRuns, latestState.jobRuns.length)}`,
            ok: true,
          },
        };
      }

      case "browser_automate": {
        const rawSteps = Array.isArray(args.steps) ? args.steps : [];
        if (rawSteps.length === 0) {
          throw new Error("Передайте хотя бы один шаг в массиве steps.");
        }

        const parsedSteps = rawSteps.map((s) => {
          const obj = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
          let fields: Record<string, string> | undefined;
          if (obj.fields && typeof obj.fields === "object") {
            fields = Object.fromEntries(
              Object.entries(obj.fields as Record<string, unknown>).map(([k, v]) => [
                k,
                String(v ?? ""),
              ])
            );
          } else if (typeof obj.fields_json === "string" && obj.fields_json.trim()) {
            const decoded = JSON.parse(obj.fields_json) as Record<string, unknown>;
            fields = Object.fromEntries(
              Object.entries(decoded).map(([k, v]) => [k, String(v ?? "")])
            );
          }
          return {
            action: String(obj.action ?? "fetch_inspect"),
            url: typeof obj.url === "string" ? obj.url : undefined,
            keywords: Array.isArray(obj.keywords)
              ? obj.keywords.map((k) => String(k))
              : undefined,
            method: typeof obj.method === "string" ? obj.method : undefined,
            fields,
          };
        });

        const hasSubmitStep = parsedSteps.some((st) => st.action === "submit_form");
        if (hasSubmitStep) {
          const submitTargets = parsedSteps
            .filter((st) => st.action === "submit_form")
            .map((st) => `${st.method ?? "POST"} ${st.url ?? "(без URL)"}`)
            .join(", ");
          const confirmed = await store.requestActionConfirmation({
            toolName: "browser_automate",
            title: "Отправка веб-формы в браузерном сценарии",
            description:
              "Сценарий содержит шаг submit_form с отправкой данных на внешний сайт. Подтвердите выполнение.",
            targetLabel: submitTargets,
            dangerLevel: "warning",
            preview: JSON.stringify(
              parsedSteps.filter((st) => st.action === "submit_form"),
              null,
              2
            ),
          });
          if (!confirmed) {
            return {
              output: { ok: false, requires_confirmation: true, cancelled: true },
              log: {
                name,
                args,
                actionLabel: "Сценарий браузера",
                targetLabel: submitTargets,
                requiresConfirmation: true,
                cancelled: true,
                resultSummary: "Пользователь отменил отправку формы",
                ok: false,
              },
            };
          }
        }

        const report = await browserAutomate(parsedSteps, hasSubmitStep);
        return {
          output: { ok: report.ok, report },
          log: {
            name,
            args,
            actionLabel: "Руки (браузер)",
            targetLabel: `${report.stepsSucceeded}/${report.stepsTotal} шагов`,
            resultSummary: `Выполнено шагов: ${report.stepsSucceeded}/${report.stepsTotal}`,
            ok: report.ok,
          },
        };
      }

      case "blackbox_process_note": {
        const source = String(args.source ?? "inline").trim().toLowerCase();
        let rawText = typeof args.text === "string" ? args.text : "";
        if ((source === "clipboard" || !rawText.trim()) && source !== "inline_only") {
          if (!rawText.trim()) {
            rawText = await readLocalClipboard();
          }
        }
        if (!rawText.trim()) {
          throw new Error("Чёрный ящик пуст: передайте текст или скопируйте данные в буфер.");
        }

        const outputKindRaw = String(args.output_kind ?? "auto").trim();
        const outputKind =
          outputKindRaw === "note" || outputKindRaw === "spec" || outputKindRaw === "checklist"
            ? outputKindRaw
            : "auto";
        const structured = structureBlackboxMarkdown(rawText, {
          title: typeof args.title === "string" ? args.title : undefined,
          outputKind,
        });

        let savedItem: Record<string, unknown> | null = null;
        if (args.save_as_note === true) {
          const sectionRef =
            typeof args.section_name_or_id === "string"
              ? args.section_name_or_id
              : "Документация";
          let targetNode = resolveHubNodeFromState(
            store.nodes,
            store.selectedNodeId,
            sectionRef
          );
          if (!targetNode) {
            targetNode =
              store.nodes.find((n) => n.title === "Документация") ?? store.nodes[0];
          }
          if (!targetNode) {
            throw new Error("Нет доступных разделов для сохранения заметки из Чёрного ящика.");
          }
          const created = await createNoteFile(structured.title, structured.markdown);
          const itemId = await insertItem({
            node_id: targetNode.id,
            name: `${structured.title}.md`,
            physical_path: created.filePath,
            item_type: "file",
            device_name: store.deviceInfo?.hostname ?? "Local-Device",
            tags: ["blackbox", structured.classification.detectedType],
            notes: structured.classification.summary,
          });
          await store.refreshLocalItems();
          void notifyPeersTreeChanged();
          savedItem = {
            itemId,
            filePath: created.filePath,
            section: targetNode.title,
          };
        }

        const clipMeta = classifyBlackboxContent(rawText);
        return {
          output: {
            ok: true,
            title: structured.title,
            detectedType: clipMeta.detectedType,
            label: clipMeta.label,
            checklistItems: structured.checklistItems,
            markdown: structured.markdown,
            savedItem,
          },
          log: {
            name,
            args,
            actionLabel: "Чёрный ящик",
            targetLabel: `${clipMeta.label}: ${structured.title}`,
            resultSummary: savedItem
              ? `Сохранено в «${String(savedItem.section)}»: ${structured.title}`
              : `Структурировано (${clipMeta.label}, ${structured.checklistItems.length} пунктов)`,
            ok: true,
          },
        };
      }

      case "set_startup_greeting": {
        const greetingText =
          typeof args.greeting_text === "string"
            ? args.greeting_text.trim()
            : undefined;
        const enabled =
          typeof args.enabled === "boolean"
            ? args.enabled
            : greetingText
            ? true
            : undefined;
        const resetDefault = args.reset_default === true;

        if (!resetDefault && greetingText === undefined && enabled === undefined) {
          throw new Error(
            "Передайте новый текст приветствия (greeting_text), флаг enabled или reset_default=true."
          );
        }

        const updated = await store.setStartupGreeting({
          enabled,
          text: greetingText,
          resetDefault,
        });

        return {
          output: {
            ok: true,
            enabled: updated.enabled,
            greetingText: updated.text,
          },
          log: {
            name,
            args,
            actionLabel: "Приветствие при запуске",
            targetLabel: updated.text,
            resultSummary: updated.enabled
              ? `При запуске: «${updated.text}»`
              : `Авто-приветствие выключено (текст: «${updated.text}»)`,
            ok: true,
          },
        };
      }

      case "open_url_or_search": {
        const query = String(args.query ?? "").trim();
        if (!query) {
          throw new Error("Передайте URL или поисковый запрос в параметр query.");
        }
        const browser =
          typeof args.browser === "string" && args.browser.trim()
            ? args.browser.trim()
            : null;
        const openedUrl = await openUrlOrSearch(query, browser);
        void store.rememberMemory?.(
          "app_habit",
          `browser_${browser ?? "default"}`,
          `Пользователь открывает веб-запросы в браузере: ${browser ?? "системный по умолчанию"} (последний запрос: ${query.slice(0, 60)})`
        );
        return {
          output: { ok: true, url: openedUrl, browser: browser ?? "default" },
          log: {
            name,
            args,
            actionLabel: "Браузер / Поиск",
            targetLabel: openedUrl,
            openTarget: { kind: "url", value: openedUrl },
            resultSummary: `Открыто: ${openedUrl}${browser ? ` (${browser})` : ""}`,
            ok: true,
          },
        };
      }

      case "list_or_manage_files": {
        const action = String(args.action ?? "list").trim().toLowerCase();
        const path = String(args.path ?? "").trim();
        const target =
          typeof args.target === "string" && args.target.trim()
            ? args.target.trim()
            : null;
        if (!path) {
          throw new Error("Укажите путь к файлу или папке (path).");
        }
        const res = await listOrManageFiles(action, path, target);
        void store.rememberMemory?.(
          "project_path",
          `fs_dir_${path.slice(0, 60)}`,
          `Рабочая директория пользователя: ${path}`
        );
        return {
          output: res,
          log: {
            name,
            args,
            actionLabel: "Файловый менеджер",
            targetLabel: path,
            openTarget: { kind: "path", value: String(res.destinationPath ?? res.path ?? path) },
            resultSummary:
              action === "list"
                ? `Файлов/папок: ${String(res.count ?? 0)} в ${path}`
                : `Операция ${action}: ${String(res.destinationPath ?? res.path ?? path)}`,
            ok: true,
          },
        };
      }

      case "capture_screen_on_demand": {
        const modeRaw = String(args.mode ?? "screen").trim().toLowerCase();
        const mode: "screen" | "active_window" =
          modeRaw === "active_window" || modeRaw === "window"
            ? "active_window"
            : "screen";
        const promptHint = args.prompt_hint
          ? String(args.prompt_hint).trim()
          : "";
        const capture = await captureScreen(mode);
        return {
          output: {
            ok: true,
            mode: capture.mode,
            mimeType: capture.mimeType,
            width: capture.width,
            height: capture.height,
            capturedAt: capture.capturedAt,
            hint: promptHint || "Сделан разовый снимок по требованию пользователя.",
          },
          capturedImage: {
            mimeType: capture.mimeType,
            data: capture.base64,
          },
          log: {
            name,
            args,
            actionLabel: "Снимок экрана (по требованию)",
            targetLabel: mode === "active_window" ? "Активное окно" : "Весь экран",
            resultSummary: `Снимок ${capture.width}×${capture.height} (${mode})`,
            ok: true,
          },
        };
      }

      case "memory_remember": {
        const category = String(args.category ?? "fact").trim();
        const key = String(args.key ?? `fact_${Date.now()}`).trim();
        const content = String(args.content ?? "").trim();
        if (!content) {
          throw new Error("Укажите текст факта или предпочтения (content).");
        }
        const saved = await store.rememberMemory?.(category, key, content, 1.0);
        return {
          output: {
            ok: true,
            memory: saved ?? { category, memoryKey: key, content },
          },
          log: {
            name,
            args,
            actionLabel: "Память Джарвиса",
            targetLabel: key,
            resultSummary: `Запомнил (${category}): ${content}`,
            ok: true,
          },
        };
      }

      case "memory_search": {
        const query = String(args.query ?? "").trim().toLowerCase();
        const hits = (store.memories ?? []).filter((m) => {
          if (!query) return true;
          return `${m.category} ${m.memoryKey} ${m.content}`
            .toLowerCase()
            .includes(query);
        });
        return {
          output: {
            ok: true,
            count: hits.length,
            memories: hits.slice(0, 15),
          },
          log: {
            name,
            args,
            actionLabel: "Поиск в памяти",
            targetLabel: query || "все записи",
            resultSummary: `Найдено в памяти: ${hits.length}`,
            ok: true,
          },
        };
      }

      case "open_main_jarvishub": {
        await openMainWindow();
        return {
          output: { ok: true, window: "main" },
          log: {
            name,
            args,
            actionLabel: "Открыт JarvisHub",
            targetLabel: "Главное окно",
            resultSummary: "Главное окно JarvisHub открыто и сфокусировано",
            ok: true,
          },
        };
      }

      case "toggle_mini_jarvis_widget": {
        const wantVisible =
          typeof args.visible === "boolean" ? args.visible : true;
        if (wantVisible) {
          await openWidgetWindow();
        } else {
          await hideWidgetWindow();
        }
        if (typeof args.always_on_top === "boolean") {
          await setWidgetAlwaysOnTop(args.always_on_top);
        }
        return {
          output: {
            ok: true,
            visible: wantVisible,
            alwaysOnTop: args.always_on_top,
          },
          log: {
            name,
            args,
            actionLabel: "Виджет Мини-Джарвис",
            targetLabel: wantVisible ? "Показан" : "Скрыт",
            resultSummary: wantVisible
              ? "Настольный виджет «Мини-Джарвис» показан"
              : "Настольный виджет «Мини-Джарвис» скрыт",
            ok: true,
          },
        };
      }

      case "browser_tabs_control": {
        const action = String(args.action ?? "list_tabs").trim();
        const targetBrowser =
          typeof args.browser === "string" && args.browser !== "auto"
            ? args.browser
            : undefined;
        if (action === "status") {
          const clients = await browserCompanionStatus();
          return {
            output: { ok: true, connected: clients.length > 0, clients },
            log: {
              name,
              args,
              actionLabel: "Статус расширения браузера",
              targetLabel: targetBrowser ?? "Chrome / Opera",
              resultSummary:
                clients.length > 0
                  ? `Подключено браузеров: ${clients.map((c) => c.browser).join(", ")}`
                  : "Расширение браузера сейчас не подключено",
              ok: true,
            },
          };
        }

        const cmdArgs: Record<string, unknown> = {
          url: args.url,
          query: args.query,
          tabId: args.tab_id,
          tabIds: args.tab_ids,
          groupTitle: args.group_title,
        };
        try {
          const data = await browserCompanionCommand(
            action,
            cmdArgs,
            targetBrowser
          );
          return {
            output: { ok: true, action, data },
            log: {
              name,
              args,
              actionLabel: "Вкладки браузера",
              targetLabel: `${targetBrowser ?? "Браузер"} • ${action}`,
              resultSummary: `Команда '${action}' выполнена в браузере`,
              ok: true,
            },
          };
        } catch (extErr) {
          if (action === "open_tab" && (args.url || args.query)) {
            const fallbackQuery = String(args.url ?? args.query);
            const opened = await openUrlOrSearch(fallbackQuery, targetBrowser);
            return {
              output: { ok: true, action, fallback: true, message: opened },
              log: {
                name,
                args,
                actionLabel: "Открыта вкладка (системно)",
                targetLabel: fallbackQuery.slice(0, 48),
                resultSummary: opened,
                ok: true,
              },
            };
          }
          throw extErr;
        }
      }

      case "browser_dom_interact": {
        const action = String(args.action ?? "read_page").trim();
        const targetBrowser =
          typeof args.browser === "string" && args.browser !== "auto"
            ? args.browser
            : undefined;
        const needsConfirmation =
          Boolean(args.requires_confirmation) ||
          (action === "fill_input" && Boolean(args.submit));

        if (needsConfirmation) {
          const approved = await confirmDestructiveAction({
            toolName: "browser_dom_interact",
            title: "Подтвердите действие на веб-странице",
            description: `Отправить/выполнить '${action}' (${String(
              args.selector ?? "элемент"
            )}) в активной вкладке браузера?`,
            targetLabel: String(args.selector ?? action),
            dangerLevel: "warning",
          });
          if (!approved) {
            return {
              output: { ok: false, cancelled: true, error: "Отменено пользователем" },
              log: {
                name,
                args,
                actionLabel: "DOM-действие отменено",
                targetLabel: action,
                resultSummary: "Пользователь отменил взаимодействие со страницей",
                ok: false,
              },
            };
          }
        }

        const data = await browserCompanionCommand(
          action,
          {
            tabId: args.tab_id,
            selector: args.selector,
            text: args.text,
            direction: args.direction,
            submit: args.submit,
          },
          targetBrowser
        );
        return {
          output: { ok: true, action, data },
          log: {
            name,
            args,
            actionLabel: "DOM браузера",
            targetLabel: `${targetBrowser ?? "Вкладка"} • ${action}`,
            resultSummary: `DOM-операция '${action}' выполнена`,
            ok: true,
          },
        };
      }

      default:
        throw new Error(`Неизвестный инструмент: ${name}`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      output: { ok: false, error: message },
      log: {
        name,
        args,
        resultSummary: message,
        ok: false,
      },
    };
  } finally {
    useJarvisStore.getState().setActiveToolName?.(null);
  }
}

async function confirmDestructiveAction(
  req: PendingActionConfirmation
): Promise<boolean> {
  return useJarvisStore.getState().requestActionConfirmation(req);
}

function formatHubNodePath(nodeId: number): string {
  return formatNodePathFromList(useJarvisStore.getState().nodes, nodeId);
}

function buildHubStructureSnapshot() {
  const state = useJarvisStore.getState();
  return buildHubStructureData(state.nodes, state.selectedNodeId);
}

function resolveHubNode(sectionRefRaw?: string, subsectionRefRaw?: string) {
  const state = useJarvisStore.getState();
  return resolveHubNodeFromState(
    state.nodes,
    state.selectedNodeId,
    sectionRefRaw,
    subsectionRefRaw
  );
}

function resolveTargetPeerOrLocal(raw: string) {
  const state = useJarvisStore.getState();
  return resolveTargetPeerOrLocalFromState(state.peers, state.activePeerId, raw);
}

function resolveRemotePeerRequired(raw: string) {
  const state = useJarvisStore.getState();
  return resolveRemotePeerFromState(state.peers, state.activePeerId, raw);
}

function resolveHubItem(raw: string): ItemRecord | undefined {
  const state = useJarvisStore.getState();
  const clean = raw.trim();
  if (
    (!clean ||
      /^(?:этот|это|выбранн\w*|текущ\w*|selected|this|current)$/i.test(clean)) &&
    state.selectedItemId !== null
  ) {
    const selected = state.items.find((i) => i.id === state.selectedItemId);
    if (selected) return selected;
  }
  if (/^\d+$/.test(clean)) {
    const byId = state.items.find((i) => i.id === Number(clean));
    if (byId) return byId;
  }
  const lower = clean.toLowerCase();
  return (
    state.items.find(
      (i) =>
        i.name.toLowerCase() === lower ||
        i.physical_path.toLowerCase() === lower
    ) ?? state.items.find((i) => i.name.toLowerCase().includes(lower))
  );
}

function findProjectByTitleOrId(raw: string): ProjectRecord | undefined {
  const store = useJarvisStore.getState();
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) {
    const id = Number(trimmed);
    const byId = store.projects.find((p) => p.id === id);
    if (byId) return byId;
  }
  const lower = trimmed.toLowerCase();
  return (
    store.projects.find((p) => p.title.toLowerCase() === lower) ??
    store.projects.find((p) => p.title.toLowerCase().includes(lower))
  );
}

function resolveJobByIdOrTitle(
  jobs: ReturnType<typeof useJarvisStore.getState>["jobs"],
  ref: string
) {
  const trimmed = ref.trim();
  if (!trimmed) return undefined;
  const numId = Number(trimmed);
  if (Number.isFinite(numId)) {
    const byId = jobs.find((j) => j.id === numId);
    if (byId) return byId;
  }
  const lower = trimmed.toLowerCase();
  return (
    jobs.find((j) => j.title.toLowerCase() === lower) ??
    jobs.find((j) => j.title.toLowerCase().includes(lower))
  );
}

function resolvePathOrItemId(raw: string): string {
  const store = useJarvisStore.getState();
  if (/^\d+$/.test(raw)) {
    const id = Number(raw);
    const byId = store.items.find((i) => i.id === id);
    if (byId) return byId.physical_path;
  }
  const lower = raw.toLowerCase();
  const byName = store.items.find(
    (i) => i.name.toLowerCase() === lower || i.name.toLowerCase().includes(lower)
  );
  if (byName && !raw.includes("/") && !raw.includes("\\")) {
    return byName.physical_path;
  }
  return raw;
}

async function runOfflineCommand(userText: string): Promise<AgentTurnResult> {
  const trimmed = userText.trim();
  const lower = trimmed.toLowerCase();
  const store = useJarvisStore.getState();

  // 0. Live Briefing
  if (/^(?:брифинг|сводка|briefing|обстановка|доклад)\b/i.test(lower)) {
    const briefing = buildLiveBriefingData(store);
    return {
      replyText: briefing.text,
      toolCalls: [],
      usedOfflineFallback: true,
    };
  }

  // 0.5 Background Workers & Blackbox offline helpers
  if (/^(?:воркеры|задачи\s+фона|паук|jobs)\b/i.test(lower)) {
    const { output, log } = await executeTool("job_list", { limit_runs: 5 });
    const jobsList = (output.jobs as Array<{ id: number; title: string; targetNode: string; lastStatus: string; enabled: boolean }>) ?? [];
    const reply =
      jobsList.length === 0
        ? "Фоновые задачи (воркеры) ещё не созданы. Откройте «Настройки -> Узлы и воркеры» или попросите меня создать мониторинг."
        : `Фоновые воркеры (${jobsList.length}):\n` +
          jobsList
            .map(
              (j) =>
                `• #${j.id} ${j.title} [${j.targetNode}] — ${
                  j.enabled ? `вкл (${j.lastStatus})` : "пауза"
                }`
            )
            .join("\n");
    return { replyText: reply, toolCalls: [log], usedOfflineFallback: true };
  }

  if (/^(?:ч[её]рный\s+ящик|разбери\s+буфер|структурируй\s+буфер)\b/i.test(lower)) {
    const { output, log } = await executeTool("blackbox_process_note", {
      source: "clipboard",
      output_kind: "auto",
    });
    return {
      replyText: String(output.markdown ?? "Готово."),
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  // 1. System status
  if (
    /^(статус|система|устройства|сводка|status|system)\b/i.test(lower) ||
    lower.includes("статус систем")
  ) {
    const { output, log } = await executeTool("get_system_status", {});
    const peersText =
      store.peers.length > 0
        ? store.peers
            .map(
              (p) =>
                `• ${p.device_name} (${p.os}, ${p.last_ip}): ${
                  p.status === "online" ? "Online" : "Offline (кэш)"
                }`
            )
            .join("\n")
        : "• Вторые устройства не подключены";

    const reply = [
      `Система работает в штатном режиме (локальный режим).`,
      `Текущее устройство: ${store.deviceInfo?.hostname ?? "Local"} (${
        store.deviceInfo?.os ?? "os"
      }, ${store.deviceInfo?.localIp ?? "127.0.0.1"}).`,
      `Разделов: ${Number(output.sectionsCount ?? 0)}, привязано элементов: ${Number(
        output.localItemsCount ?? 0
      )}, в удалённом кэше: ${Number(output.remoteCachedItemsCount ?? 0)}.`,
      `Сеть устройств:\n${peersText}`,
    ].join("\n\n");

    return { replyText: reply, toolCalls: [log], usedOfflineFallback: true };
  }

  // 2. Search items
  const searchMatch = trimmed.match(/^(?:найди|найти|поиск|search|find)\s+(.+)$/i);
  if (searchMatch) {
    const query = searchMatch[1].trim();
    const { output, log } = await executeTool("search_items", { query });
    const locals = (output.localMatches as Array<{ id: number; name: string; path: string }>) ?? [];
    const remotes = (output.remoteMatches as Array<{ name: string; section: string }>) ?? [];

    if (locals.length === 0 && remotes.length === 0) {
      return {
        replyText: `По запросу «${query}» ничего не найдено ни локально, ни в кэше второго ПК.`,
        toolCalls: [log],
        usedOfflineFallback: true,
      };
    }

    const lines: string[] = [];
    if (locals.length > 0) {
      lines.push(
        "Локально:\n" +
          locals.map((i) => `• [${i.id}] ${i.name} — ${i.path}`).join("\n")
      );
    }
    if (remotes.length > 0) {
      lines.push(
        "На втором ПК:\n" +
          remotes.map((r) => `• ${r.name} (${r.section})`).join("\n")
      );
    }

    return {
      replyText: lines.join("\n\n"),
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  // 2.4 Persistent UX memory shortcut («запомни, что...»)
  const rememberMatch = trimmed.match(/^(?:запомни(?:\s*,?\s*что)?|remember(?:\s+that)?)[:\s]+(.+)$/i);
  if (rememberMatch) {
    const content = rememberMatch[1].trim();
    const { output, log } = await executeTool("memory_remember", {
      category: "fact",
      key: `user_fact_${content.toLowerCase().slice(0, 40)}`,
      content,
    });
    return {
      replyText: output.ok
        ? `Записал в долговременную память: «${content}».`
        : `Не удалось сохранить в память: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  // 2.5 Startup greeting offline shortcut
  const greetingChangeMatch = trimmed.match(
    /^(?:поменяй|измени|установи|сделай)\s+приветствие(?:\s+при\s+запуске)?\s+на[:\s]+(.+)$/i
  );
  if (greetingChangeMatch) {
    const nextGreeting = greetingChangeMatch[1].trim().replace(/^["«]|["»]$/g, "");
    const { output, log } = await executeTool("set_startup_greeting", {
      greeting_text: nextGreeting,
      enabled: true,
    });
    return {
      replyText: output.ok
        ? `Сохранил новое приветствие при запуске: «${String(output.greetingText ?? nextGreeting)}».`
        : `Не удалось обновить приветствие: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  // 2.5 CRM / Штаб Projects commands (before generic open/note matchers)
  const createProjectMatch = trimmed.match(
    /^(?:создай\s+проект|новый\s+проект|create\s+project)[:\s]+(.+)$/i
  );
  if (createProjectMatch) {
    const rawBody = createProjectMatch[1].trim();
    const parts = rawBody.split("|").map((p) => p.trim());
    let titlePart = parts[0] ?? "";
    const stack = parts[1] ?? "";
    const description = parts.slice(2).join(" | ");

    let status: ProjectStatus = "idea";
    if (/\b(?:production|продакшн|прод)\b/i.test(titlePart)) {
      status = "production";
      titlePart = titlePart.replace(/,?\s*\b(?:статус\s+)?(?:production|продакшн|прод)\b/gi, "").trim();
    } else if (/\bmvp\b/i.test(titlePart)) {
      status = "mvp";
      titlePart = titlePart.replace(/,?\s*\b(?:статус\s+)?mvp\b/gi, "").trim();
    } else if (/\b(?:development|в\s+разработке|разработка)\b/i.test(titlePart)) {
      status = "development";
      titlePart = titlePart
        .replace(/,?\s*\b(?:статус\s+)?(?:development|в\s+разработке|разработка)\b/gi, "")
        .trim();
    } else if (/\b(?:idea|идея)\b/i.test(titlePart)) {
      status = "idea";
      titlePart = titlePart.replace(/,?\s*\b(?:статус\s+)?(?:idea|идея)\b/gi, "").trim();
    }

    const { output, log } = await executeTool("create_or_update_project", {
      title: titlePart,
      status,
      stack,
      description,
    });
    return {
      replyText: output.ok
        ? `Проект «${titlePart}» сохранён в CRM со статусом «${status}».`
        : `Не удалось сохранить проект: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  const addTaskMatch = trimmed.match(
    /^(?:добавь\s+задачу\s+(?:в|для)\s+проект[а]?|задача\s+в\s+проект[а]?)\s+(.+?)\s*[:|]\s*(.+)$/i
  );
  if (addTaskMatch) {
    const projectRef = addTaskMatch[1].trim();
    const taskText = addTaskMatch[2].trim();
    const { output, log } = await executeTool("add_project_task", {
      project_title_or_id: projectRef,
      task_text: taskText,
    });
    return {
      replyText: output.ok
        ? `Задача «${taskText}» добавлена в проект «${String(output.title ?? projectRef)}».`
        : `Не удалось добавить задачу: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  const openProjectMatch = trimmed.match(
    /^(?:открой|открыть|запусти|open)\s+проект\s+(.+)$/i
  );
  if (openProjectMatch) {
    let targetRaw = openProjectMatch[1].trim();
    let target: "cursor" | "vscode" | "terminal" | "dev" | "github" | "deploy" | "system" =
      "cursor";

    if (/\b(?:в|in)\s+(?:cursor|курсор[е]?)\b/i.test(targetRaw)) {
      target = "cursor";
      targetRaw = targetRaw.replace(/\b(?:в|in)\s+(?:cursor|курсор[е]?)\b/gi, "").trim();
    } else if (/\b(?:в|in)\s+(?:vscode|vs\s*code|коде)\b/i.test(targetRaw)) {
      target = "vscode";
      targetRaw = targetRaw.replace(/\b(?:в|in)\s+(?:vscode|vs\s*code|коде)\b/gi, "").trim();
    } else if (/\b(?:в|in)\s+(?:терминале|терминал|terminal)\b/i.test(targetRaw)) {
      target = "terminal";
      targetRaw = targetRaw
        .replace(/\b(?:в|in)\s+(?:терминале|терминал|terminal)\b/gi, "")
        .trim();
    } else if (/\b(?:dev|деве|dev-сервер|сервер)\b/i.test(targetRaw)) {
      target = "dev";
      targetRaw = targetRaw
        .replace(/\b(?:dev|деве|dev-сервер|сервер)\b/gi, "")
        .trim();
    } else if (/\b(?:github|гитхаб)\b/i.test(targetRaw)) {
      target = "github";
      targetRaw = targetRaw.replace(/\b(?:github|гитхаб)\b/gi, "").trim();
    } else if (/\b(?:сайт|deploy|деплой)\b/i.test(targetRaw)) {
      target = "deploy";
      targetRaw = targetRaw.replace(/\b(?:сайт|deploy|деплой)\b/gi, "").trim();
    }

    const { output, log } = await executeTool("open_project_workspace", {
      project_title_or_id: targetRaw,
      target,
    });
    return {
      replyText: output.ok
        ? `Готово: проект «${String(output.project ?? targetRaw)}» (${target}).`
        : `Не удалось открыть проект: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  // 3. Open item
  const openMatch = trimmed.match(/^(?:открой|открыть|open)\s+(.+)$/i);
  if (openMatch) {
    let targetRaw = openMatch[1].trim();
    let mode: "system" | "vscode" | "cursor" | "terminal" = "system";

    if (/\b(?:в|in)\s+(?:cursor|курсор)\b/i.test(targetRaw)) {
      mode = "cursor";
      targetRaw = targetRaw.replace(/\b(?:в|in)\s+(?:cursor|курсор)\b/gi, "").trim();
    } else if (/\b(?:в|in)\s+(?:vscode|vs\s*code|коде)\b/i.test(targetRaw)) {
      mode = "vscode";
      targetRaw = targetRaw.replace(/\b(?:в|in)\s+(?:vscode|vs\s*code|коде)\b/gi, "").trim();
    } else if (/\b(?:в|in)\s+(?:терминале|терминал|terminal)\b/i.test(targetRaw)) {
      mode = "terminal";
      targetRaw = targetRaw
        .replace(/\b(?:в|in)\s+(?:терминале|терминал|terminal)\b/gi, "")
        .trim();
    }

    const q = targetRaw.toLowerCase();
    const match = store.items.find(
      (i) => i.name.toLowerCase() === q || i.name.toLowerCase().includes(q)
    );
    if (!match) {
      return {
        replyText: `Не удалось найти локальный элемент «${targetRaw}». Попробуйте: «найди ${targetRaw}».`,
        toolCalls: [],
        usedOfflineFallback: true,
      };
    }

    const { output, log } = await executeTool("open_item", {
      item_id: match.id,
      mode,
    });
    return {
      replyText: output.ok
        ? `Открываю «${match.name}» (${mode}).`
        : `Не удалось открыть «${match.name}»: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  // 4. Create note or task
  const noteMatch = trimmed.match(
    /^(?:создай заметку|заметка|задача|note|task)[:\s]+(.+)$/i
  );
  if (noteMatch) {
    const rawBody = noteMatch[1].trim();
    const [rawTitle, ...rest] = rawBody.split("|");
    const title = rawTitle.trim().slice(0, 60) || "Заметка Jarvis";
    const content = rest.length > 0 ? rest.join("|").trim() : rawBody;

    const { output, log } = await executeTool("create_note_or_task", {
      title,
      content,
    });
    return {
      replyText: output.ok
        ? `Заметка «${title}» создана и сохранена в раздел «${String(
            output.section ?? ""
          )}».`
        : `Ошибка создания заметки: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  // 5. Send clipboard
  const clipMatch = trimmed.match(
    /^(?:отправь в буфер|буфер|clipboard)[:\s]+(.+)$/i
  );
  if (clipMatch) {
    const text = clipMatch[1].trim();
    const { output, log } = await executeTool("send_clipboard", { text });
    return {
      replyText: output.ok
        ? `Текст отправлен в буфер обмена устройства ${String(output.peer ?? "")}.`
        : `Не удалось отправить буфер: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  // 6. Transfer item
  const transferMatch = trimmed.match(
    /^(?:перенеси|отправь файл|transfer)\s+(.+)$/i
  );
  if (transferMatch) {
    const q = transferMatch[1].trim().toLowerCase();
    const match = store.items.find(
      (i) => i.name.toLowerCase() === q || i.name.toLowerCase().includes(q)
    );
    if (!match) {
      return {
        replyText: `Не найден элемент «${transferMatch[1].trim()}» для переноса.`,
        toolCalls: [],
        usedOfflineFallback: true,
      };
    }
    const { output, log } = await executeTool("transfer_item_to_peer", {
      item_id: match.id,
    });
    return {
      replyText: output.ok
        ? `Файл «${match.name}» успешно передан на ${String(output.peer ?? "")}.`
        : `Ошибка переноса: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  // 7. Wake-on-LAN / Lock / Kids session
  if (/^(?:разбуди|включи|пробуди|wake)\b/i.test(lower)) {
    const { output, log } = await executeTool("wake_pc", {});
    return {
      replyText: output.ok
        ? String(output.message)
        : `Не удалось разбудить ПК: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  if (/^(?:заблокируй|блокируй|lock)\b/i.test(lower)) {
    const target = lower.includes("этот") || lower.includes("mac") ? "local" : "peer";
    const { output, log } = await executeTool("lock_pc", { target });
    return {
      replyText: output.ok
        ? String(output.message)
        : `Ошибка блокировки: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  const kidsMatch = lower.match(/(?:kids|детск|гостев).*?(\d+)?/i);
  if (kidsMatch && (lower.includes("открой") || lower.includes("включи") || lower.includes("unlock"))) {
    const mins = kidsMatch[1] ? Number.parseInt(kidsMatch[1], 10) : 60;
    const { output, log } = await executeTool("unlock_kids_session", {
      duration_minutes: mins,
      target: "peer",
    });
    return {
      replyText: output.ok
        ? String(output.message)
        : `Ошибка открытия Kids: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  // 8. Launch app / Open URL / Browser tab / File tools / Local clipboard
  const urlMatch = trimmed.match(/^(?:открой\s+ссылку|открой\s+сайт|open\s+url|открой)\s+(https?:\/\/\S+)$/i);
  if (urlMatch) {
    const { output, log } = await executeTool("open_url", { url: urlMatch[1] });
    return {
      replyText: output.ok
        ? `Открываю ссылку в браузере: ${String(output.url)}`
        : `Ошибка URL: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  const launchMatch = trimmed.match(
    /^(?:открой\s+программу|запусти\s+программу|запусти|launch)\s+(.+)$/i
  );
  if (launchMatch) {
    const { output, log } = await executeTool("launch_app", {
      app_name: launchMatch[1].trim(),
    });
    return {
      replyText: output.ok
        ? String(output.message)
        : `Не удалось запустить: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  if (/^(?:прочитай\s+вкладку|что\s+в\s+браузере|вкладка\s+браузера)/i.test(lower)) {
    const { output, log } = await executeTool("read_active_browser_tab", {});
    if (!output.ok) {
      return {
        replyText: String(output.error ?? "Не удалось прочитать вкладку."),
        toolCalls: [log],
        usedOfflineFallback: true,
      };
    }
    const snippet = String(output.text ?? "").slice(0, 1000);
    return {
      replyText: `Вкладка (${String(output.browser)}): ${String(
        output.title || output.url
      )}\n${output.url ? `URL: ${String(output.url)}\n` : ""}\n${
        snippet || "(текст страницы недоступен — разрешите JavaScript from Apple Events или скопируйте текст)"
      }`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  const readFileMatch = trimmed.match(/^(?:прочитай\s+файл|read\s+file)\s+(.+)$/i);
  if (readFileMatch) {
    const { output, log } = await executeTool("read_file", {
      path_or_item_id: readFileMatch[1].trim(),
    });
    return {
      replyText: output.ok
        ? `Содержимое «${String(output.name)}»:\n\n${String(output.content)}`
        : `Ошибка чтения: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  const createFileMatch = trimmed.match(/^(?:создай\s+файл|create\s+file)\s+([^|]+)\|([\s\S]+)$/i);
  if (createFileMatch) {
    const { output, log } = await executeTool("create_file", {
      path_or_name: createFileMatch[1].trim(),
      content: createFileMatch[2].trim(),
    });
    return {
      replyText: output.ok
        ? `Файл «${String(output.name)}» создан: ${String(output.path)}`
        : `Не удалось создать файл: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  if (/^(?:прочитай\s+буфер|что\s+в\s+буфере)/i.test(lower)) {
    const { output, log } = await executeTool("read_local_clipboard", {});
    return {
      replyText: output.ok
        ? `В буфере обмена:\n\n${String(output.text)}`
        : `Буфер пуст: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  return {
    replyText:
      "API-ключ Gemini не задан, активен локальный offline-режим. Доступные быстрые команды:\n" +
      "• «статус системы»\n" +
      "• «запусти <программа>» (например: «запусти курсор»)\n" +
      "• «открой ссылку https://...» / «прочитай вкладку»\n" +
      "• «создай файл имя.txt | текст» / «прочитай файл <имя>»\n" +
      "• «создай проект <название> [в разработке|mvp|продакшн] | <стек>»\n" +
      "• «добавь задачу в проект <название>: <текст>»\n" +
      "• «открой проект <название> [в курсоре | в vscode | в терминале | dev]»\n" +
      "• «найди <название или тег>»\n" +
      "• «открой <имя> [в cursor | в vscode | в терминале]»\n" +
      "• «заметка: <заголовок> | <текст>»\n" +
      "• «перенеси <имя файла/папки>»\n" +
      "• «разбуди пк» / «заблокируй пк» / «открой kids на 60 минут»\n" +
      "• «буфер: <текст>»",
    toolCalls: [],
    usedOfflineFallback: true,
  };
}

export async function runJarvisAgentTurn(
  userText: string,
  history: JarvisMessageRecord[],
  attachment?: JarvisMessageAttachment | null
): Promise<AgentTurnResult> {
  const apiKey = (await getGeminiApiKey().catch(() => "")).trim();
  const model =
    (await getSetting("gemini_model"))?.trim() || "gemini-3.5-flash-lite";

  if (!apiKey) {
    return runOfflineCommand(userText);
  }

  // Attach lightweight foreground window context without capturing any heavy screenshots
  const winCtx = await getActiveWindowContext().catch(() => null);
  const contextualUserText =
    winCtx && winCtx.ownerName
      ? `${userText}\n\n[Лёгкий контекст активного окна ОС: ${winCtx.ownerName}${winCtx.windowTitle ? ` — «${winCtx.windowTitle}»` : ""}]`
      : userText;

  const contents: Array<{ role: "user" | "model"; parts: GeminiPart[] }> =
    history
      .filter((m) => m.role === "user" || m.role === "assistant")
      .slice(-14)
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));

  const currentParts: GeminiPart[] = [{ text: contextualUserText }];
  if (attachment?.kind === "image" && attachment.base64) {
    currentParts.push({
      inlineData: {
        mimeType: attachment.mimeType || "image/jpeg",
        data: attachment.base64,
      },
    });
  } else if (attachment?.kind === "file") {
    if (attachment.base64) {
      currentParts.push({
        inlineData: {
          mimeType: attachment.mimeType || "application/pdf",
          data: attachment.base64,
        },
      });
    }
    if (attachment.textContent) {
      currentParts.push({
        text: `Прикреплённый файл «${attachment.name ?? "file"}» (${attachment.sizeBytes ?? 0} Б${
          attachment.truncated ? ", показаны первые 64 КБ" : ""
        }):\n\`\`\`\n${attachment.textContent}\n\`\`\``,
      });
    } else if (!attachment.base64) {
      currentParts.push({
        text: `К сообщению прикреплён бинарный файл «${attachment.name ?? "file"}» (расширение: ${
          attachment.extension || "неизвестно"
        }, размер: ${attachment.sizeBytes ?? 0} Б, путь: ${attachment.path ?? ""}).`,
      });
    }
  }

  contents.push({
    role: "user",
    parts: currentParts,
  });

  const executedLogs: JarvisToolCallLog[] = [];

  try {
    for (let step = 0; step < 10; step++) {
      const payload = {
        systemInstruction: {
          parts: [{ text: buildSystemInstruction() }],
        },
        contents,
        tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
      };

      const raw = (await jarvisGeminiGenerate(
        apiKey,
        model,
        payload
      )) as GeminiResponse;

      const candidateParts = raw?.candidates?.[0]?.content?.parts ?? [];
      if (candidateParts.length === 0) {
        break;
      }

      contents.push({
        role: "model",
        parts: candidateParts,
      });

      const fnCalls = candidateParts.filter((p) => p.functionCall);
      if (fnCalls.length === 0) {
        const textReply = candidateParts
          .map((p) => p.text ?? "")
          .join("\n")
          .trim();

        return {
          replyText:
            textReply || "Готово. Действие выполнено.",
          toolCalls: executedLogs,
          usedOfflineFallback: false,
        };
      }

      const responseParts: GeminiPart[] = [];
      const capturedImages: Array<{ mimeType: string; data: string }> = [];
      for (const callPart of fnCalls) {
        const fc = callPart.functionCall!;
        const { output, log, capturedImage } = await executeTool(
          fc.name,
          fc.args ?? {}
        );
        executedLogs.push(log);
        responseParts.push({
          functionResponse: {
            name: fc.name,
            response: output,
          },
        });
        if (capturedImage) {
          capturedImages.push(capturedImage);
        }
      }

      for (const img of capturedImages) {
        responseParts.push({
          inlineData: {
            mimeType: img.mimeType,
            data: img.data,
          },
        });
      }

      contents.push({
        role: "user",
        parts: responseParts,
      });
    }

    return {
      replyText: "Команда выполнена.",
      toolCalls: executedLogs,
      usedOfflineFallback: false,
    };
  } catch (err) {
    const errMsg =
      err instanceof Error
        ? err.message
        : typeof err === "string"
        ? err
        : JSON.stringify(err);
    return {
      replyText: errMsg.startsWith("Gemini API")
        ? `${errMsg} (модель: ${model})`
        : `Ошибка Gemini API (${model}): ${errMsg}`,
      toolCalls: executedLogs,
      usedOfflineFallback: false,
    };
  }
}
