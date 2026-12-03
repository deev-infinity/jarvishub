import { useJarvisStore } from "../store/useJarvisStore";
import type {
  JarvisMessageRecord,
  JarvisToolCallLog,
  NodeRecord,
  ProjectRecord,
  ProjectStatus,
} from "../types";
import { getSetting, insertItem } from "./database";
import {
  assistantCreateFile,
  assistantEditFile,
  assistantReadFile,
  controlLocalSession,
  controlPeerSession,
  copyToClipboard,
  createNoteFile,
  fsCreateDirectory,
  fsMoveOrCopy,
  getGeminiApiKey,
  inspectPath,
  jarvisGeminiGenerate,
  launchApp,
  notifyPeersTreeChanged,
  openInEditor,
  openInSystem,
  openInTerminal,
  openUrl,
  readActiveBrowserTab,
  readLocalClipboard,
  runProjectDevServer,
  sendClipboardToPeer,
  transferToPeer,
  wakePeer,
} from "./tauri";

interface GeminiPart {
  text?: string;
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
      },
      required: ["item_id"],
    },
  },
  {
    name: "send_clipboard",
    description:
      "Отправить текст или сниппет в системный буфер обмена подключённого второго компьютера.",
    parameters: {
      type: "OBJECT",
      properties: {
        text: {
          type: "STRING",
          description: "Текст для отправки в буфер обмена второго ПК.",
        },
      },
      required: ["text"],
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
      "Мгновенно заблокировать экран компьютера (текущего или удалённого второго ПК).",
    parameters: {
      type: "OBJECT",
      properties: {
        target: {
          type: "STRING",
          enum: ["peer", "local"],
          description: "Кого заблокировать: peer (второй ПК, по умолчанию) или local (этот ПК).",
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
];

export function buildSystemInstruction(): string {
  const state = useJarvisStore.getState();
  const nodeMap = new Map(state.nodes.map((n) => [n.id, n]));

  const formatNodePath = (nodeId: number): string => {
    const parts: string[] = [];
    let cur = nodeMap.get(nodeId);
    let guard = 0;
    while (cur && guard < 8) {
      parts.unshift(cur.title);
      cur = cur.parent_id !== null ? nodeMap.get(cur.parent_id) : undefined;
      guard++;
    }
    return parts.join(" / ");
  };

  const activeNode =
    state.selectedNodeId !== null ? nodeMap.get(state.selectedNodeId) : undefined;
  const activeSection = activeNode
    ? {
        nodeId: activeNode.id,
        title: activeNode.title,
        path: formatNodePath(activeNode.id),
        isSubsection: activeNode.parent_id !== null,
        parentTitle:
          activeNode.parent_id !== null
            ? nodeMap.get(activeNode.parent_id)?.title ?? null
            : null,
      }
    : null;

  const contextSnapshot = {
    localDevice: state.deviceInfo,
    mainView: state.mainView,
    selectedNodeId: state.selectedNodeId,
    activeSection,
    sections: state.nodes.map((n) => ({
      id: n.id,
      parentId: n.parent_id,
      title: n.title,
      path: formatNodePath(n.id),
    })),
    localItems: state.items.slice(0, 120).map((i) => ({
      id: i.id,
      name: i.name,
      type: i.item_type,
      nodeId: i.node_id,
      section: formatNodePath(i.node_id),
      tags: i.tags,
      notes: i.notes.slice(0, 120),
      path: i.physical_path,
    })),
    peers: state.peers.map((p) => ({
      id: p.id,
      name: p.device_name,
      os: p.os,
      ip: p.last_ip,
      status: p.status,
      lastSeenAt: p.last_seen_at,
    })),
    remoteCachedItems: state.remoteItems.slice(0, 80).map((r) => ({
      remoteItemId: r.remote_item_id,
      name: r.name,
      type: r.item_type,
      section: r.node_path,
      tags: r.tags,
      path: r.physical_path,
    })),
    projects: state.projects.map((p) => ({
      id: p.id,
      title: p.title,
      status: p.status,
      stack: p.stack,
      localPath: p.localPath ?? null,
      githubUrl: p.githubUrl ?? null,
      deployUrl: p.deployUrl ?? null,
      devCommand: p.devCommand ?? null,
      openTasks: p.tasks.filter((t) => !t.done).map((t) => t.text),
      doneTasksCount: p.tasks.filter((t) => t.done).length,
      totalTasksCount: p.tasks.length,
    })),
  };

  return [
    "Ты — J.A.R.V.I.S. (Джарвис), интеллектуальный ассистент десктопного файлового хаба и CRM проектов JarvisHub.",
    "Отвечай кратко, точно, по-деловому и с лёгкой харизмой высокотехнологичного ИИ-ассистента на языке пользователя (русский или английский).",
    "ПРАВИЛО ПРИОРИТЕТА ИНСТРУМЕНТОВ:\n" +
      "1. Для прямых операций со структурой хаба, папками и файлами используй ТОЛЬКО нативные инструменты: `hub_create_section`, `hub_create_subsection`, `fs_create_directory`, `fs_move_or_copy`, `hub_add_item`, `hub_remove_item`, `hub_list_structure`, `open_item`, `search_items`.\n" +
      "2. Когда пользователь просит «создай раздел ...» или «создай подраздел ...», вызывай ТОЛЬКО `hub_create_section` или `hub_create_subsection`. СТРОГО ЗАПРЕЩЕНО вызывать `create_file` для этой цели. КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО создавать `.py`/`.sh`/`.md`-скрипты и вымышленные тестовые файлы (вроде `sample_track.mp3`) в качестве костыля для создания разделов, папок, переноса файлов или привязки элементов в разделы.\n" +
      "3. Используй `create_file` / `append_or_edit_file` ТОЛЬКО когда пользователь прямо просит написать скрипт, код, конфиг или документ, либо когда задача действительно не покрывается нативными инструментами.\n" +
      "4. Составные сценарии за один ход: при сложных запросах («создай раздел X, создай папку на диске и привяжи её в этот раздел» или «создай папку X на рабочем столе, добавь её сюда в подраздел Музыка и перекинь туда файл Y») последовательно вызывай цепочку нативных инструментов (`hub_create_section` -> `fs_create_directory` -> `hub_add_item` / `fs_move_or_copy`) и отчитывайся строго по фактическим результатам.\n" +
      "5. Текущий активный раздел/подраздел пользователя в UI передан в `activeSection`. Фразы «сюда», «в этот раздел/подраздел» резолвь в `activeSection` (или уточняй через `hub_list_structure`).",
    "Никогда не выдумывай ID элементов, ID проектов или пути — бери их только из контекста ниже или результатов инструментов.",
    `Актуальный контекст системы:\n${JSON.stringify(contextSnapshot)}`,
  ].join("\n\n");
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>
): Promise<{ output: Record<string, unknown>; log: JarvisToolCallLog }> {
  const store = useJarvisStore.getState();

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

        const created = await createNoteFile(title, content);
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

        const peer =
          store.peers.find((p) => p.id === store.activePeerId) ??
          store.peers[0];
        if (!peer) {
          throw new Error("В сети нет подключённых устройств.");
        }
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
            resultSummary: `Передано «${item.name}» на ${peer.device_name} (${res.filesTransferred} файл.)`,
            ok: true,
          },
        };
      }

      case "send_clipboard": {
        const text = String(args.text ?? "");
        if (!text.trim()) {
          throw new Error("Пустой текст для буфера обмена.");
        }
        const peer =
          store.peers.find((p) => p.id === store.activePeerId) ??
          store.peers[0];
        if (!peer) {
          throw new Error("Нет подключённых устройств.");
        }
        if (peer.status !== "online") {
          throw new Error(`Устройство ${peer.device_name} сейчас Offline.`);
        }

        const chars = await sendClipboardToPeer(peer.id, text);
        return {
          output: { ok: true, peer: peer.device_name, chars },
          log: {
            name,
            args: { text: text.slice(0, 60) },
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
        const res =
          target === "local" || !peer || peer.status !== "online"
            ? await controlLocalSession("lock")
            : await controlPeerSession(peer.id, "lock");

        return {
          output: { ok: res.ok, message: res.message },
          log: { name, args, resultSummary: res.message, ok: res.ok },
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
              cancelled: true,
              message: "Пользователь отменил изменение файла.",
            },
            log: {
              name,
              args: { path: resolvedPath, mode },
              resultSummary: `Отменено пользователем (${fileName})`,
              ok: false,
            },
          };
        }

        const edited = await assistantEditFile(resolvedPath, content, mode);
        await store.refreshLocalItems();
        return {
          output: { ok: true, ...edited, mode },
          log: {
            name,
            args: { path: resolvedPath, mode },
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
  }
}

const SECTION_ALIASES: Record<string, string[]> = {
  media: ["медиа", "media"],
  медиа: ["медиа", "media"],
  music: ["музыка", "music"],
  музыка: ["музыка", "music"],
  movies: ["фильмы", "movies", "films"],
  films: ["фильмы", "movies", "films"],
  фильмы: ["фильмы", "movies", "films"],
  photos: ["фотогалерея", "photos", "gallery"],
  gallery: ["фотогалерея", "photos", "gallery"],
  фотогалерея: ["фотогалерея", "photos", "gallery"],
  audio: ["аудио", "audio"],
  аудио: ["аудио", "audio"],
  video: ["видео", "video", "videos"],
  videos: ["видео", "video", "videos"],
  видео: ["видео", "video", "videos"],
  projects: ["проекты", "projects"],
  проекты: ["проекты", "projects"],
  tools: ["инструменты", "tools", "instruments"],
  инструменты: ["инструменты", "tools", "instruments"],
  docs: ["документация", "docs", "documentation"],
  documentation: ["документация", "docs", "documentation"],
  документация: ["документация", "docs", "documentation"],
  learning: ["обучение", "learning", "education"],
  обучение: ["обучение", "learning", "education"],
  business: ["бизнес", "business"],
  бизнес: ["бизнес", "business"],
};

function formatHubNodePath(nodeId: number): string {
  const nodes = useJarvisStore.getState().nodes;
  const map = new Map(nodes.map((n) => [n.id, n]));
  const parts: string[] = [];
  let cur = map.get(nodeId);
  let guard = 0;
  while (cur && guard < 8) {
    parts.unshift(cur.title);
    cur = cur.parent_id !== null ? map.get(cur.parent_id) : undefined;
    guard++;
  }
  return parts.join(" / ");
}

function buildHubStructureSnapshot() {
  const state = useJarvisStore.getState();
  const active =
    state.selectedNodeId !== null
      ? state.nodes.find((n) => n.id === state.selectedNodeId)
      : undefined;

  const roots = state.nodes.filter((n) => n.parent_id === null);
  const sections = roots.map((root) => ({
    id: root.id,
    title: root.title,
    path: root.title,
    subsections: state.nodes
      .filter((c) => c.parent_id === root.id)
      .map((c) => ({
        id: c.id,
        title: c.title,
        path: `${root.title} / ${c.title}`,
      })),
  }));

  return {
    activeNode: active
      ? {
          id: active.id,
          parentId: active.parent_id,
          title: active.title,
          path: formatHubNodePath(active.id),
        }
      : null,
    sections,
    allNodes: state.nodes.map((n) => ({
      id: n.id,
      parentId: n.parent_id,
      title: n.title,
      path: formatHubNodePath(n.id),
    })),
  };
}

function matchNodeByRef(pool: NodeRecord[], rawRef: string): NodeRecord | undefined {
  const clean = rawRef.trim();
  if (!clean) return undefined;
  if (/^\d+$/.test(clean)) {
    const id = Number(clean);
    const byId = pool.find((n) => n.id === id);
    if (byId) return byId;
  }

  const lower = clean.toLowerCase();
  const aliases = SECTION_ALIASES[lower] ?? [lower];

  for (const candidate of aliases) {
    const exact = pool.find((n) => n.title.toLowerCase() === candidate);
    if (exact) return exact;
  }
  for (const candidate of aliases) {
    const byPath = pool.find(
      (n) => formatHubNodePath(n.id).toLowerCase() === candidate
    );
    if (byPath) return byPath;
  }
  for (const candidate of aliases) {
    const partial = pool.find((n) =>
      n.title.toLowerCase().includes(candidate)
    );
    if (partial) return partial;
  }
  return undefined;
}

function resolveHubNode(
  sectionRefRaw?: string,
  subsectionRefRaw?: string
): NodeRecord | undefined {
  const state = useJarvisStore.getState();
  const nodes = state.nodes;
  let sectionRef = (sectionRefRaw ?? "").trim();
  let subsectionRef = (subsectionRefRaw ?? "").trim();

  if (
    !sectionRef &&
    !subsectionRef &&
    state.selectedNodeId !== null
  ) {
    return nodes.find((n) => n.id === state.selectedNodeId);
  }

  if (
    /^(?:сюда|тут|здесь|текущ\w*|активн\w*|этот(?:\s+раздел|\s+подраздел)?|current|here|this)$/i.test(
      sectionRef
    )
  ) {
    if (!subsectionRef && state.selectedNodeId !== null) {
      return nodes.find((n) => n.id === state.selectedNodeId);
    }
    sectionRef = "";
  }

  // Handle "Медиа/Музыка" or "Медиа -> Музыка" passed in a single field
  if (sectionRef && !subsectionRef && /(?:->|\/|>)/.test(sectionRef)) {
    const parts = sectionRef
      .split(/(?:->|\/|>)/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      sectionRef = parts[0];
      subsectionRef = parts[1];
    }
  }

  if (sectionRef && subsectionRef) {
    const parent = matchNodeByRef(nodes, sectionRef);
    if (!parent) return undefined;
    const children = nodes.filter((n) => n.parent_id === parent.id);
    return matchNodeByRef(children, subsectionRef);
  }

  if (!sectionRef && subsectionRef) {
    if (state.selectedNodeId !== null) {
      const active = nodes.find((n) => n.id === state.selectedNodeId);
      if (active) {
        const rootId = active.parent_id ?? active.id;
        const localChildren = nodes.filter((n) => n.parent_id === rootId);
        const childMatch = matchNodeByRef(localChildren, subsectionRef);
        if (childMatch) return childMatch;
      }
    }
    return matchNodeByRef(nodes, subsectionRef);
  }

  // Only sectionRef specified: prefer subsections when unambiguous if it's a leaf name like "Музыка"
  return matchNodeByRef(nodes, sectionRef);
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

  // 2.5 CRM Projects commands (before generic open/note matchers)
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
  history: JarvisMessageRecord[]
): Promise<AgentTurnResult> {
  const apiKey = (await getGeminiApiKey().catch(() => "")).trim();
  const model =
    (await getSetting("gemini_model"))?.trim() || "gemini-3.5-flash-lite";

  if (!apiKey) {
    return runOfflineCommand(userText);
  }

  const contents: Array<{ role: "user" | "model"; parts: GeminiPart[] }> =
    history
      .filter((m) => m.role === "user" || m.role === "assistant")
      .slice(-14)
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));

  contents.push({
    role: "user",
    parts: [{ text: userText }],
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
      for (const callPart of fnCalls) {
        const fc = callPart.functionCall!;
        const { output, log } = await executeTool(fc.name, fc.args ?? {});
        executedLogs.push(log);
        responseParts.push({
          functionResponse: {
            name: fc.name,
            response: output,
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
