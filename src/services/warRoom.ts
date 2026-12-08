import type {
  ItemRecord,
  JarvisJobRunRecord,
  JarvisMessageRecord,
  NodeRecord,
  ProjectRecord,
  ProjectStatus,
  ProjectTask,
  UpsertProjectInput,
} from "../types";

export interface HqStageDescriptor {
  index: number;
  label: string;
  status: ProjectStatus;
  hint: string;
}

export const HQ_PIPELINE_STAGES: HqStageDescriptor[] = [
  { index: 0, label: "Идея", status: "idea", hint: "Постановка цели и гипотезы" },
  {
    index: 1,
    label: "Архитектура/ТЗ",
    status: "idea",
    hint: "Спецификация, стек и выбор узла",
  },
  {
    index: 2,
    label: "Код",
    status: "development",
    hint: "Реализация и интеграция",
  },
  {
    index: 3,
    label: "Проверка",
    status: "mvp",
    hint: "Тесты, аудит и сценарии",
  },
  {
    index: 4,
    label: "Релиз",
    status: "production",
    hint: "Сборка, публикация и мониторинг",
  },
];

export const DEFAULT_HQ_MISSIONS: UpsertProjectInput[] = [
  {
    title: "JarvisHub",
    description:
      "Локально-распределённый голосовой хаб, файловый оркестратор и мульти-узловой AI-командный центр.",
    status: "development",
    stack: "Tauri v2, Rust, React, TypeScript, Gemini Live",
    priority: 3,
    tasks: [
      { id: "jh-1", text: "Идея: Ядро голосового и P2P-хаба", done: true },
      { id: "jh-2", text: "Архитектура/ТЗ: Штаб, Блокнот и Dual-Node HUD", done: true },
      { id: "jh-3", text: "Код: Боевой Штаб, двухбортовая телеметрия и стартап-голос", done: false },
      { id: "jh-4", text: "Проверка: Тесты Rust + TS + WebView2 / macOS", done: false },
      { id: "jh-5", text: "Релиз: Сборка JarvisHub.app и синхронизация с RTX-узлом", done: false },
    ],
  },
  {
    title: "QuoteSnap",
    description:
      "Моментальная подготовка смет и коммерческих предложений для клиентов из одного описания.",
    status: "mvp",
    stack: "TypeScript, Next.js, AI",
    priority: 2,
    tasks: [
      { id: "qs-1", text: "Идея: Мгновенный расчёт сметы по фото/описанию", done: true },
      { id: "qs-2", text: "Архитектура/ТЗ: Структура офферов и PDF-экспорт", done: true },
      { id: "qs-3", text: "Код: Автоматизация шаблонов и ценовых правил", done: false },
      { id: "qs-4", text: "Проверка: Прогон на 5 реальных заявках", done: false },
      { id: "qs-5", text: "Релиз: Финальный чеклист запуска QuoteSnap", done: false },
    ],
  },
  {
    title: "Viva Globe",
    description:
      "Платформа автоматизации лидогенерации, маршрутов и клиентских воронок.",
    status: "idea",
    stack: "React, Node.js, Automation",
    priority: 1,
    tasks: [
      { id: "vg-1", text: "Идея: Зафиксировать сегмент и ценностное предложение", done: true },
      { id: "vg-2", text: "Архитектура/ТЗ: Собрать ТЗ лендинга и парсера лидов", done: false },
      { id: "vg-3", text: "Код: Поднять ключевые модули и интеграции", done: false },
      { id: "vg-4", text: "Проверка: Сквозной прогон сценариев", done: false },
      { id: "vg-5", text: "Релиз: Выкатка и мониторинг «Пауком»", done: false },
    ],
  },
];

function inferMissionStack(phrase: string): string {
  const lower = phrase.toLowerCase();
  const tags: string[] = [];
  if (/парсер|паук|лид|scrap|crawl|монитор/.test(lower)) {
    tags.push("Spider / Parser");
  }
  if (/python|py|ml|нейро|llm|rtx/.test(lower)) {
    tags.push("Python");
  }
  if (/rust|tauri/.test(lower)) {
    tags.push("Rust / Tauri");
  }
  if (/react|ui|фронтенд|лендинг|сайт|crm|штаб|quotesnap|viva/.test(lower)) {
    tags.push("React / TypeScript");
  }
  if (/api|бэкенд|сервер|бот|telegram|tg/.test(lower)) {
    tags.push("API / Bot");
  }
  if (/релиз|сборк|деплой|build|deploy/.test(lower)) {
    tags.push("CI / Release");
  }
  return tags.length > 0 ? tags.join(", ") : "TypeScript, Automation";
}

function deriveMissionTitle(phrase: string): string {
  const clean = phrase.replace(/\s+/g, " ").trim();
  if (!clean) return "Новая миссия";
  const words = clean.split(" ");
  if (clean.length <= 42) {
    return clean.charAt(0).toUpperCase() + clean.slice(1);
  }
  const short = words.slice(0, 6).join(" ");
  return `${short.charAt(0).toUpperCase()}${short.slice(1)}…`;
}

export function buildOnePromptMissionDraft(
  phrase: string,
  options?: {
    localPath?: string | null;
    nodeId?: number | null;
    nodes?: NodeRecord[];
    items?: ItemRecord[];
  }
): UpsertProjectInput {
  const cleanPhrase = phrase.trim();
  const title = deriveMissionTitle(cleanPhrase);
  const stack = inferMissionStack(cleanPhrase);
  const lower = cleanPhrase.toLowerCase();

  let matchedLocalPath = options?.localPath?.trim() || null;
  let matchedNodeId = options?.nodeId ?? null;

  if (!matchedLocalPath && options?.items) {
    const dirMatch = options.items.find((it) => {
      const n = it.name.toLowerCase();
      return (
        lower.includes(n) ||
        (it.item_type === "folder" &&
          cleanPhrase
            .split(/\s+/)
            .some((w) => w.length >= 4 && n.includes(w.toLowerCase())))
      );
    });
    if (dirMatch) {
      matchedLocalPath = dirMatch.physical_path;
      matchedNodeId = matchedNodeId ?? dirMatch.node_id;
    }
  }

  if (matchedNodeId === null && options?.nodes) {
    const sectionMatch = options.nodes.find((n) =>
      lower.includes(n.title.toLowerCase())
    );
    if (sectionMatch) {
      matchedNodeId = sectionMatch.id;
    } else {
      const projectsSection = options.nodes.find((n) =>
        /проект|it|business|бизнес/i.test(n.title)
      );
      if (projectsSection) matchedNodeId = projectsSection.id;
    }
  }

  const stamp = Date.now().toString(36);
  const tasks: ProjectTask[] = [
    {
      id: `${stamp}-1`,
      text: `Идея: Зафиксировать цель и критерии успеха — «${title}»`,
      done: true,
    },
    {
      id: `${stamp}-2`,
      text: `Архитектура/ТЗ: Спроектировать шаги, данные и узел запуска (${stack})`,
      done: false,
    },
    {
      id: `${stamp}-3`,
      text: `Код: Реализовать ключевой сценарий «${title}»`,
      done: false,
    },
    {
      id: `${stamp}-4`,
      text: "Проверка: Провести локальный тест и проверку крайних случаев",
      done: false,
    },
    {
      id: `${stamp}-5`,
      text: "Релиз: Оформить результат, подключить мониторинг и закрыть миссию",
      done: false,
    },
  ];

  const isReleaseFocus = /релиз|деплой|release|выкат|подготов/.test(lower);

  return {
    title,
    description: `Оперативная миссия из War Room: ${cleanPhrase}`,
    status: isReleaseFocus ? "mvp" : "idea",
    stack,
    localPath: matchedLocalPath,
    nodeId: matchedNodeId,
    devCommand: "npm run dev",
    tasks,
    priority: 2,
  };
}

export function getMissionStageIndex(project: ProjectRecord): number {
  const doneCount = project.tasks.filter((t) => t.done).length;
  if (project.status === "production") return 4;
  if (project.status === "mvp") return 3;
  if (project.status === "development") {
    return doneCount >= 3 ? 3 : 2;
  }
  return doneCount >= 1 ? 1 : 0;
}

export function getNextPrimaryLever(project: ProjectRecord): {
  task: ProjectTask | null;
  label: string;
  stageLabel: string;
} {
  const nextTask = project.tasks.find((t) => !t.done) ?? null;
  const stage = HQ_PIPELINE_STAGES[getMissionStageIndex(project)] ?? HQ_PIPELINE_STAGES[0];
  if (nextTask) {
    return {
      task: nextTask,
      label: nextTask.text,
      stageLabel: stage.label,
    };
  }
  if (project.status === "production") {
    return {
      task: null,
      label: "Миссия в продакшене — поддерживайте мониторинг и метрики.",
      stageLabel: "Релиз",
    };
  }
  return {
    task: null,
    label: "Все текущие этапы отмечены. Переведите миссию на следующий статус или добавьте новый этап.",
    stageLabel: stage.label,
  };
}

export function findMissionLinkedItems(
  project: ProjectRecord,
  items: ItemRecord[],
  nodes: NodeRecord[]
): ItemRecord[] {
  const titleLower = project.title.trim().toLowerCase();
  const cleanLocal = project.localPath?.trim().toLowerCase() ?? "";
  const childNodeIds =
    project.nodeId != null
      ? new Set([
          project.nodeId,
          ...nodes
            .filter((n) => n.parent_id === project.nodeId)
            .map((n) => n.id),
        ])
      : null;

  return items
    .filter((item) => {
      if (childNodeIds && childNodeIds.has(item.node_id)) return true;
      if (
        cleanLocal &&
        item.physical_path.toLowerCase().startsWith(cleanLocal)
      ) {
        return true;
      }
      if (titleLower.length >= 3) {
        if (item.name.toLowerCase().includes(titleLower)) return true;
        if (item.tags.some((t) => t.toLowerCase().includes(titleLower))) {
          return true;
        }
        if (item.notes.toLowerCase().includes(titleLower)) return true;
      }
      return false;
    })
    .slice(0, 12);
}

export interface MissionActivityLogEntry {
  id: string;
  timestamp: string;
  source: "jarvis" | "spider";
  title: string;
  summary: string;
  ok: boolean;
}

export function extractMissionActivityLogs(
  project: ProjectRecord,
  messages: JarvisMessageRecord[],
  jobRuns: JarvisJobRunRecord[]
): MissionActivityLogEntry[] {
  const needle = project.title.trim().toLowerCase();
  const entries: MissionActivityLogEntry[] = [];

  for (let i = messages.length - 1; i >= 0 && entries.length < 8; i--) {
    const m = messages[i];
    const msgMatches = m.content.toLowerCase().includes(needle);
    for (const tc of m.tool_calls ?? []) {
      const blob = JSON.stringify(tc).toLowerCase();
      if (
        blob.includes(needle) ||
        msgMatches ||
        tc.name === "create_or_update_project" ||
        tc.name === "add_project_task" ||
        tc.name === "crm_toggle_task"
      ) {
        entries.push({
          id: `msg-${m.id}-${tc.name}-${entries.length}`,
          timestamp: m.created_at,
          source: "jarvis",
          title: tc.actionLabel || tc.name,
          summary: tc.resultSummary || tc.targetLabel || m.content.slice(0, 90),
          ok: tc.ok,
        });
      }
    }
  }

  for (const run of jobRuns) {
    if (entries.length >= 10) break;
    const text = `${run.summary} ${run.reportText}`.toLowerCase();
    if (text.includes(needle) || entries.length < 4) {
      entries.push({
        id: `run-${run.id}`,
        timestamp: run.ranAt,
        source: "spider",
        title: `Паук (${run.targetNode})`,
        summary: run.summary || "Выполнена проверка",
        ok: run.status === "ok",
      });
    }
  }

  return entries.slice(0, 8);
}

export function buildNextStepPrompt(
  project: ProjectRecord,
  linkedItems: ItemRecord[],
  leverLabel: string
): string {
  const tasksSummary = project.tasks
    .map((t) => `- [${t.done ? "x" : " "}] ${t.text}`)
    .join("\n");
  const filesSummary =
    linkedItems.length > 0
      ? linkedItems.map((i) => `- ${i.name} (${i.physical_path})`).join("\n")
      : "- Пока нет привязанных файлов";

  return [
    `Миссия в Штабе: «${project.title}» (статус: ${project.status}, стек: ${project.stack || "не указан"}).`,
    `Описание: ${project.description || "без описания"}.`,
    project.localPath ? `Папка проекта: ${project.localPath}` : "Папка проекта не привязана.",
    `Текущий главный рычаг (следующий шаг): ${leverLabel}`,
    `Этапы миссии:\n${tasksSummary || "- нет этапов"}`,
    `Привязанные файлы в хабе:\n${filesSummary}`,
    "Задача: сделай следующий шаг за меня прямо сейчас. Проанализируй текущее состояние миссии и подготовь конкретный рабочий артефакт (ТЗ в папку проекта, подробный план работ или готовый промпт для разработки). Сохрани его как Markdown-файл через `create_file` (в папку проекта, если указана, или через `create_note_or_task`) и кратко отчитайся по сути.",
  ].join("\n\n");
}

export function buildOfflineNextStepMarkdown(
  project: ProjectRecord,
  linkedItems: ItemRecord[],
  leverLabel: string
): string {
  const stage = HQ_PIPELINE_STAGES[getMissionStageIndex(project)]?.label ?? "Идея";
  const checklist = project.tasks
    .map((t) => `- [${t.done ? "x" : " "}] ${t.text}`)
    .join("\n");
  const files =
    linkedItems.length > 0
      ? linkedItems.map((i) => `- \`${i.name}\` — ${i.physical_path}`).join("\n")
      : "- Нет привязанных файлов";

  return [
    `# Следующий шаг: ${project.title}`,
    "",
    `- **Текущая фаза:** ${stage} (\`${project.status}\`)`,
    `- **Стек:** ${project.stack || "не указан"}`,
    `- **Главный рычаг:** ${leverLabel}`,
    project.localPath ? `- **Папка проекта:** \`${project.localPath}\`` : "- **Папка проекта:** не привязана",
    "",
    "## Чек-лист миссии",
    checklist || "- Этапы не заданы",
    "",
    "## Контекст и файлы",
    files,
    "",
    "## План выполнения этого шага",
    `1. Закрыть текущий рычаг: **${leverLabel}**.`,
    "2. Зафиксировать ключевой артефакт (ТЗ / код / тест-отчёт) в папке миссии.",
    "3. Отметить этап выполненным в «Штабе» и запустить следующую проверку.",
    "",
  ].join("\n");
}
