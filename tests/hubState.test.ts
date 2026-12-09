import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_WIDGET_SHORTCUT,
  clampWidgetGeometryToScreen,
  formatShortcutLabel,
  matchesWidgetToggleShortcut,
  normalizeWidgetShortcut,
  readStoredWidgetConfig,
  readUniversalButtonConfig,
  UNIVERSAL_ACTION_OPTIONS,
  writeStoredWidgetConfig,
  writeUniversalButtonConfig,
} from "../src/services/widgetConfig.ts";
import {
  buildOnePromptMissionDraft,
  findMissionLinkedItems,
  getNextPrimaryLever,
} from "../src/services/warRoom.ts";
import {
  clampLeftWidth,
  clampRightWidth,
  DEFAULT_LEFT_SIDEBAR_WIDTH,
  DEFAULT_RIGHT_PANEL_WIDTH,
  formatMemoryContextForPrompt,
  MIN_LEFT_SIDEBAR_WIDTH,
  MIN_RIGHT_PANEL_WIDTH,
  readStoredLayoutConfig,
  writeStoredLayoutConfig,
} from "../src/services/layoutConfig.ts";
import {
  classifyBlackboxContent,
  structureBlackboxMarkdown,
} from "../src/services/blackbox.ts";
import {
  appendMessageToThreads,
  clampCoreSplitHeight,
  createNewThreadState,
  DEFAULT_CORE_SPLIT_HEIGHT,
  loadOrMigrateJarvisThreads,
  MAX_CORE_SPLIT_HEIGHT,
  MIN_CHAT_SPLIT_HEIGHT,
  MIN_CORE_SPLIT_HEIGHT,
  readCoreSplitHeight,
  renameThreadState,
  serializeThreadsForSqlite,
  writeCoreSplitHeight,
} from "../src/services/jarvisThreads.ts";
import {
  acquireMicrophoneStreamWithRetry,
  detectDesktopPlatform,
  getVoiceAudioTimings,
} from "../src/services/platformAudio.ts";
import {
  buildWakeActivationTurn,
  deriveDefaultWakePhrase,
  matchWakeWordTranscript,
  normalizeWakeIdleTimeoutSec,
  readStoredWakeWordEnabled,
  writeStoredWakeWordEnabled,
} from "../src/services/wakeWord.ts";
import {
  buildCompactLiveUiSummary,
  buildHubStateSnapshot,
  buildLiveBriefingData,
  buildPersonaSystemDirective,
  formatActiveSkillsContext,
  normalizeAssistantMode,
  normalizeFilterArgs,
  normalizeSourceViewMode,
  planUiToggleModal,
  resolveHubNodeFromState,
  resolveRemotePeerFromState,
  resolveTargetPeerOrLocalFromState,
  type HubStateSnapshotInput,
} from "../src/services/hubState.ts";
import type {
  ItemRecord,
  JarvisSkillRecord,
  NodeRecord,
  PeerRecord,
  ProjectRecord,
} from "../src/types/index.ts";

const sampleNodes: NodeRecord[] = [
  { id: 1, parent_id: null, title: "IT", icon: "cpu", sort_order: 0, created_at: "2026-01-01" },
  { id: 2, parent_id: 1, title: "Проекты", icon: "folder", sort_order: 0, created_at: "2026-01-01" },
  { id: 3, parent_id: null, title: "Медиа", icon: "film", sort_order: 1, created_at: "2026-01-01" },
  { id: 4, parent_id: 3, title: "Музыка", icon: "music", sort_order: 0, created_at: "2026-01-01" },
];

const sampleItems: ItemRecord[] = [
  {
    id: 10,
    node_id: 2,
    name: "roadmap.md",
    physical_path: "/Users/adyl/Desktop/roadmap.md",
    item_type: "file",
    device_name: "MacBook-Pro",
    tags: ["docs", "mvp"],
    notes: "План релиза",
    is_pinned: true,
    added_at: "2026-01-02",
  },
  {
    id: 11,
    node_id: 4,
    name: "mix.mp3",
    physical_path: "/Users/adyl/Music/mix.mp3",
    item_type: "file",
    device_name: "MacBook-Pro",
    tags: ["audio"],
    notes: "",
    is_pinned: false,
    added_at: "2026-01-03",
  },
];

const samplePeers: PeerRecord[] = [
  {
    id: 7,
    device_name: "WORKSTATION-WIN",
    os: "windows",
    last_ip: "192.168.1.45",
    port: 47821,
    pairing_secret: "secret",
    status: "online",
    last_seen_at: "2026-01-05T10:00:00Z",
    mac_address: "AA:BB:CC:DD:EE:FF",
  },
  {
    id: 8,
    device_name: "MEDIA-BOX",
    os: "windows",
    last_ip: "192.168.1.90",
    port: 47821,
    pairing_secret: "secret2",
    status: "offline",
    last_seen_at: "2026-01-04T10:00:00Z",
    mac_address: null,
  },
];

const sampleProjects: ProjectRecord[] = [
  {
    id: 1,
    title: "JarvisHub",
    description: "Desktop AI file hub",
    status: "development",
    stack: "Tauri, React, Rust",
    localPath: "/Users/adyl/Desktop/Projects/jarvishub",
    nodeId: 2,
    githubUrl: null,
    deployUrl: null,
    devCommand: "npm run dev",
    tasks: [
      { id: "t1", text: "State awareness", done: false },
      { id: "t2", text: "Drives Explorer", done: true },
    ],
    priority: 1,
    updatedAt: "2026-01-05",
  },
];

function createInput(): HubStateSnapshotInput {
  return {
    deviceInfo: { hostname: "MacBook-Pro", os: "macos", localIp: "192.168.1.10" },
    mainView: "explorer",
    sourceViewMode: "drives",
    viewMode: "grid",
    activeModal: "p2p_settings",
    selectedNodeId: 4,
    selectedItemId: 11,
    searchQuery: "mix",
    selectedTag: "audio",
    activePeerId: 7,
    drivesDeviceId: 7,
    drivesRootPath: "D:\\Media",
    drivesCurrentPath: "D:\\Media\\Sets",
    drivesParentPath: "D:\\Media",
    drivesSelectedEntryPath: "D:\\Media\\Sets\\live.wav",
    drivesEntries: [
      { name: "live.wav", path: "D:\\Media\\Sets\\live.wav", isDir: false, size: 1024 },
    ],
    nodes: sampleNodes,
    items: sampleItems,
    peers: samplePeers,
    remoteItems: [],
    projects: sampleProjects,
  };
}

test("buildHubStateSnapshot captures full UI, Drives, peers, and active section state", () => {
  const snapshot = buildHubStateSnapshot(createInput());

  assert.equal(snapshot.ui.mainView, "explorer");
  assert.equal(snapshot.ui.activeTab, "explorer");
  assert.equal(snapshot.ui.sourceViewMode, "drives");
  assert.equal(snapshot.ui.activeModal, "p2p_settings");
  assert.equal(snapshot.ui.searchQuery, "mix");
  assert.equal(snapshot.ui.selectedTag, "audio");

  assert.equal(snapshot.activeSection?.nodeId, 4);
  assert.equal(snapshot.activeSection?.path, "Медиа / Музыка");
  assert.equal(snapshot.activeSection?.isSubsection, true);
  assert.equal(snapshot.activeSection?.parentTitle, "Медиа");

  assert.equal(snapshot.ui.selectedItem?.id, 11);
  assert.equal(snapshot.ui.selectedItem?.sectionPath, "Медиа / Музыка");

  assert.equal(snapshot.ui.drives.deviceId, 7);
  assert.equal(snapshot.ui.drives.deviceName, "WORKSTATION-WIN");
  assert.equal(snapshot.ui.drives.isLocal, false);
  assert.equal(snapshot.ui.drives.currentPath, "D:\\Media\\Sets");
  assert.equal(snapshot.ui.drives.selectedEntryPath, "D:\\Media\\Sets\\live.wav");
  assert.equal(snapshot.ui.drives.visibleEntries.length, 1);

  assert.equal(snapshot.peers.length, 2);
  assert.equal(snapshot.peers[0].status, "online");
  assert.equal(snapshot.peers[1].status, "offline");

  const compact = JSON.parse(buildCompactLiveUiSummary(snapshot));
  assert.equal(compact.ui.sourceViewMode, "drives");
  assert.equal(compact.activeSection.nodeId, 4);
});

test("resolveHubNodeFromState handles 'сюда', path strings, and English aliases", () => {
  assert.equal(resolveHubNodeFromState(sampleNodes, 4, "сюда")?.id, 4);
  assert.equal(resolveHubNodeFromState(sampleNodes, 4, "Медиа / Музыка")?.id, 4);
  assert.equal(resolveHubNodeFromState(sampleNodes, 2, "media", "music")?.id, 4);
  assert.equal(resolveHubNodeFromState(sampleNodes, 2, "projects")?.id, 2);
});

test("peer resolution handles local keywords, ID, and OS matching", () => {
  assert.equal(resolveTargetPeerOrLocalFromState(samplePeers, 7, "local"), null);
  assert.equal(resolveTargetPeerOrLocalFromState(samplePeers, 7, "этот пк"), null);
  assert.equal(resolveRemotePeerFromState(samplePeers, 7, "8").device_name, "MEDIA-BOX");
  assert.equal(resolveRemotePeerFromState(samplePeers, 7, "windows").id, 7);
});

test("UI control planners validate view modes, modals, and filter resets", () => {
  assert.equal(normalizeSourceViewMode("DRIVES"), "drives");
  assert.throws(() => normalizeSourceViewMode("invalid_mode"));

  const crmOpen = planUiToggleModal("crm", true);
  assert.equal(crmOpen.mainView, "projects");
  assert.equal(crmOpen.activeModal, "none");

  const p2pOpen = planUiToggleModal("p2p_settings", true);
  assert.equal(p2pOpen.mainView, "explorer");
  assert.equal(p2pOpen.activeModal, "p2p_settings");

  const filters = normalizeFilterArgs({ tag: "#All", search_query: "  test  " });
  assert.equal(filters.hasTag, true);
  assert.equal(filters.tag, null);
  assert.equal(filters.hasSearchQuery, true);
  assert.equal(filters.searchQuery, "test");
});

test("assistant persona directives and snapshot track custom name, mode, and active tool", () => {
  assert.equal(normalizeAssistantMode("DEV"), "dev");
  assert.equal(normalizeAssistantMode("unknown"), "core");

  const devPersona = buildPersonaSystemDirective("FRIDAY", "dev");
  assert.ok(devPersona.identityLine.includes("FRIDAY"));
  assert.ok(devPersona.modeDirective.includes("Dev"));
  assert.ok(devPersona.modeDirective.includes("vision_capture_screen"));

  const voicePersona = buildPersonaSystemDirective("Atlas", "voice");
  assert.ok(voicePersona.identityLine.includes("Atlas"));
  assert.ok(voicePersona.modeDirective.includes("Voice"));

  const snapshot = buildHubStateSnapshot({
    ...createInput(),
    assistantName: "FRIDAY",
    assistantMode: "ops",
    activeToolName: "vision_capture_screen",
  });
  assert.equal(snapshot.assistant?.name, "FRIDAY");
  assert.equal(snapshot.assistant?.mode, "ops");
  assert.equal(snapshot.assistant?.activeToolName, "vision_capture_screen");
});

test("formatActiveSkillsContext filters disabled skills and buildLiveBriefingData summarizes hub", () => {
  const skills: JarvisSkillRecord[] = [
    {
      id: 1,
      title: "Правило музыки",
      kind: "rule",
      triggerHint: "при добавлении mp3",
      content: "Всегда привязывай в Медиа / Музыка",
      enabled: true,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    },
    {
      id: 2,
      title: "Отключённый плейбук",
      kind: "skill",
      triggerHint: "",
      content: "Не должен попадать в промпт",
      enabled: false,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    },
  ];

  const contextBlock = formatActiveSkillsContext(skills);
  assert.ok(contextBlock.includes("Правило музыки"));
  assert.ok(contextBlock.includes("Всегда привязывай в Медиа / Музыка"));
  assert.equal(contextBlock.includes("Отключённый плейбук"), false);

  const briefing = buildLiveBriefingData({
    ...createInput(),
    skills,
  });
  assert.equal(briefing.onlinePeersCount, 1);
  assert.equal(briefing.offlinePeersCount, 1);
  assert.equal(briefing.projectsCount, 1);
  assert.equal(briefing.openTasksCount, 1);
  assert.equal(briefing.activeSkillsCount, 1);
  assert.ok(briefing.text.includes("State awareness"));
});

test("blackbox classifies url, json, code_error, checklist, and idea and renders Markdown", () => {
  const urlCase = classifyBlackboxContent("https://tauri.app/v2/");
  assert.equal(urlCase.detectedType, "url");
  assert.deepEqual(urlCase.urls, ["https://tauri.app/v2/"]);

  const jsonCase = structureBlackboxMarkdown('{"gpu":"RTX 5060","vram":8}');
  assert.equal(jsonCase.classification.detectedType, "json");
  assert.ok(jsonCase.markdown.includes("```json"));
  assert.ok(jsonCase.markdown.includes("RTX 5060"));

  const errorCase = classifyBlackboxContent(
    "TypeError: Cannot read properties of undefined\n  at executeTool (jarvisAgent.ts:42:10)"
  );
  assert.equal(errorCase.detectedType, "code_error");

  const checklistCase = structureBlackboxMarkdown(
    "- Настроить P2P\n- Проверить WoL\n- Запустить Паука"
  );
  assert.equal(checklistCase.classification.detectedType, "checklist");
  assert.equal(checklistCase.checklistItems.length, 3);
  assert.ok(checklistCase.markdown.includes("- [ ] Настроить P2P"));

  const ideaCase = structureBlackboxMarkdown(
    "Нужно перенести тяжёлую индексацию на Windows с RTX 5060. Также добавить утренний отчёт в Чёрный ящик."
  );
  assert.equal(ideaCase.classification.detectedType, "idea");
  assert.ok(ideaCase.checklistItems.length >= 2);
});

test("buildHubStateSnapshot summarizes localNodeCapabilities and background jobs", () => {
  const snapshot = buildHubStateSnapshot({
    ...createInput(),
    localNodeCapabilities: {
      hostname: "MacBook-Pro",
      os: "macos",
      tags: ["apple-silicon", "workers"],
      supportsHeavyTasks: false,
      supportsLocalModels: false,
      supportsWorkers: true,
    },
    jobs: [
      {
        id: 1,
        title: "Паук цен GPU",
        jobKind: "spider_audit",
        targetNode: "auto",
        configJson: "{}",
        intervalMinutes: 60,
        enabled: true,
        lastStatus: "ok",
        lastSummary: "Найдено совпадений: 2",
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
    ],
  });

  assert.deepEqual(snapshot.localCapabilities?.tags, ["apple-silicon", "workers"]);
  assert.equal(snapshot.jobs?.length, 1);
  assert.equal(snapshot.jobs?.[0].title, "Паук цен GPU");
});

test("wake-word matching handles punctuation, custom assistantName, and command tail extraction", () => {
  assert.equal(deriveDefaultWakePhrase("Джарвис Ассистент"), "Привет Джарвис");
  assert.equal(deriveDefaultWakePhrase("J.A.R.V.I.S."), "Привет Джарвис");
  assert.equal(deriveDefaultWakePhrase("Пятница"), "Привет Пятница");

  assert.equal(normalizeWakeIdleTimeoutSec(null), 18);
  assert.equal(normalizeWakeIdleTimeoutSec("2"), 5);
  assert.equal(normalizeWakeIdleTimeoutSec("200"), 120);
  assert.equal(normalizeWakeIdleTimeoutSec("20"), 20);

  const simpleHit = matchWakeWordTranscript("привет, джарвис!", "Привет Джарвис", "Джарвис Ассистент");
  assert.equal(simpleHit.matched, true);
  assert.equal(simpleHit.commandTail, "");

  const tailHit = matchWakeWordTranscript(
    "Привет Джарвис, открой раздел IT и покажи проекты",
    "Привет Джарвис",
    "Джарвис Ассистент"
  );
  assert.equal(tailHit.matched, true);
  assert.equal(tailHit.commandTail, "открой раздел IT и покажи проекты");

  const customNameHit = matchWakeWordTranscript(
    "эй слушай Привет Пятница сделай брифинг",
    "Привет Пятница",
    "Пятница"
  );
  assert.equal(customNameHit.matched, true);
  assert.equal(customNameHit.commandTail, "сделай брифинг");

  const miss = matchWakeWordTranscript("просто обычный текст без ключевого слова", "Привет Джарвис", "Джарвис Ассистент");
  assert.equal(miss.matched, false);

  const greetingTurn = buildWakeActivationTurn({
    triggeredByWakeWord: true,
    matchedPhrase: "привет джарвис",
  });
  assert.ok(greetingTurn);
  assert.equal(greetingTurn.shouldCommitUser, false);
  assert.ok(greetingTurn.text.includes("привет джарвис"));
  assert.ok(greetingTurn.text.includes("поприветствуй"));

  const tailTurn = buildWakeActivationTurn({
    initialPrompt: "открой раздел IT",
    triggeredByWakeWord: true,
    matchedPhrase: "привет джарвис",
  });
  assert.ok(tailTurn);
  assert.equal(tailTurn.shouldCommitUser, true);
  assert.equal(tailTurn.text, "открой раздел IT");

  assert.equal(buildWakeActivationTurn({ triggeredByWakeWord: false }), null);
});

test("platformAudio preserves macOS timings, applies Windows WASAPI timings/retries, and wakeWord persists in localStorage", async () => {
  assert.equal(detectDesktopPlatform({ userAgent: "Mozilla/5.0 (Macintosh)" }, null), "macos");
  assert.equal(detectDesktopPlatform({ userAgent: "Mozilla/5.0 (Windows NT 10.0)" }, null), "windows");
  assert.equal(detectDesktopPlatform(null, "windows"), "windows");

  const mac = getVoiceAudioTimings("macos");
  assert.equal(mac.abortToGetUserMediaDelayMs, 80);
  assert.equal(mac.firstChunkLeadInSec, 0.08);
  assert.equal(mac.getUserMediaRetryAttempts, 1);

  const win = getVoiceAudioTimings("windows");
  assert.ok(win.abortToGetUserMediaDelayMs >= 180 && win.abortToGetUserMediaDelayMs <= 200);
  assert.equal(win.firstChunkLeadInSec, 0.1);
  assert.equal(win.getUserMediaRetryAttempts, 3);
  assert.ok(win.getUserMediaRetryDelayMs >= 80 && win.getUserMediaRetryDelayMs <= 100);

  let attempts = 0;
  const fakeStream = { getTracks: () => [] } as unknown as MediaStream;
  const acquired = await acquireMicrophoneStreamWithRetry(
    {
      getUserMedia: async () => {
        attempts += 1;
        if (attempts < 3) {
          const busy = new Error("WASAPI device busy");
          busy.name = "NotReadableError";
          throw busy;
        }
        return fakeStream;
      },
    },
    { audio: true },
    { getUserMediaRetryAttempts: win.getUserMediaRetryAttempts, getUserMediaRetryDelayMs: 5 }
  );
  assert.equal(acquired, fakeStream);
  assert.equal(attempts, 3);

  let deniedAttempts = 0;
  await assert.rejects(
    () =>
      acquireMicrophoneStreamWithRetry(
        {
          getUserMedia: async () => {
            deniedAttempts += 1;
            const err = new Error("Permission denied");
            err.name = "NotAllowedError";
            throw err;
          },
        },
        { audio: true },
        { getUserMediaRetryAttempts: 3, getUserMediaRetryDelayMs: 5 }
      ),
    /Permission denied/
  );
  assert.equal(deniedAttempts, 1);

  const storeMap = new Map<string, string>();
  const g = globalThis as unknown as {
    window?: {
      localStorage?: {
        getItem: (k: string) => string | null;
        setItem: (k: string, v: string) => void;
      };
    };
  };
  const prevWin = g.window;
  g.window = {
    localStorage: {
      getItem: (k) => storeMap.get(k) ?? null,
      setItem: (k, v) => {
        storeMap.set(k, v);
      },
    },
  };
  try {
    assert.equal(readStoredWakeWordEnabled(true), true);
    writeStoredWakeWordEnabled(false);
    assert.equal(readStoredWakeWordEnabled(true), false);
    writeStoredWakeWordEnabled(true);
    assert.equal(readStoredWakeWordEnabled(false), true);
  } finally {
    g.window = prevWin;
  }
});

test("core split height clamps bounds and persists in localStorage, and legacy messages migrate cleanly", () => {
  assert.equal(clampCoreSplitHeight(50, 600), MIN_CORE_SPLIT_HEIGHT);
  assert.equal(
    clampCoreSplitHeight(550, 500),
    Math.min(MAX_CORE_SPLIT_HEIGHT, 500 - MIN_CHAT_SPLIT_HEIGHT)
  );
  assert.equal(clampCoreSplitHeight(Number.NaN, 600), DEFAULT_CORE_SPLIT_HEIGHT);

  const storeMap = new Map<string, string>();
  const g = globalThis as unknown as {
    window?: {
      localStorage?: {
        getItem: (k: string) => string | null;
        setItem: (k: string, v: string) => void;
      };
    };
  };
  const prevWin = g.window;
  g.window = {
    localStorage: {
      getItem: (k) => storeMap.get(k) ?? null,
      setItem: (k, v) => {
        storeMap.set(k, v);
      },
    },
  };
  try {
    assert.equal(readCoreSplitHeight(), DEFAULT_CORE_SPLIT_HEIGHT);
    writeCoreSplitHeight(285);
    assert.equal(readCoreSplitHeight(), 285);

    const migrated = loadOrMigrateJarvisThreads([
      {
        id: 1,
        role: "user",
        content: "Проверь миграцию старых сообщений",
        tool_calls: [],
        created_at: "2026-01-01T10:00:00Z",
      },
    ]);
    assert.equal(migrated.threads.length, 1);
    assert.equal(migrated.activeMessages.length, 1);
    assert.ok(migrated.threads[0].title.includes("Проверь миграцию"));
  } finally {
    g.window = prevWin;
  }
});

test("renameThreadState marks custom titles, preserves them across new messages, and wake greetOnStart works", () => {
  const storeMap = new Map<string, string>();
  const g = globalThis as unknown as {
    window?: {
      localStorage?: {
        getItem: (k: string) => string | null;
        setItem: (k: string, v: string) => void;
      };
    };
  };
  const prevWin = g.window;
  g.window = {
    localStorage: {
      getItem: (k) => storeMap.get(k) ?? null,
      setItem: (k, v) => {
        storeMap.set(k, v);
      },
    },
  };
  try {
    const initial = createNewThreadState([]);
    const threadId = initial.activeThreadId;
    const renamed = renameThreadState(initial.threads, threadId, "План релиза v2");
    assert.ok(renamed);
    assert.equal(renamed[0].title, "План релиза v2");
    assert.equal(renamed[0].isCustomTitle, true);

    const afterMsg = appendMessageToThreads(renamed, threadId, {
      id: 101,
      role: "user",
      content: "Длинное новое сообщение которое не должно перезаписать ручное имя",
      tool_calls: [],
      created_at: new Date().toISOString(),
    });
    assert.equal(afterMsg.threads[0].title, "План релиза v2");
    assert.equal(afterMsg.threads[0].isCustomTitle, true);

    const serialized = serializeThreadsForSqlite(afterMsg.threads);
    const restored = loadOrMigrateJarvisThreads([], serialized, threadId);
    assert.equal(restored.threads[0].title, "План релиза v2");
    assert.equal(restored.threads[0].isCustomTitle, true);
  } finally {
    g.window = prevWin;
  }

  const startupGreetTurn = buildWakeActivationTurn({
    greetOnStart: true,
    startupGreetingText: "Доброе утро, сэр, чем могу помочь",
  });
  assert.ok(startupGreetTurn);
  assert.equal(startupGreetTurn.shouldCommitUser, false);
  assert.ok(startupGreetTurn.text.includes("Доброе утро, сэр, чем могу помочь"));
});

test("War Room builds 5-stage mission passport, identifies primary lever, and matches hub files", () => {
  const nodes = [
    { id: 1, parent_id: null, title: "IT", icon: "cpu", sort_order: 0, created_at: "2026-01-01" },
    { id: 2, parent_id: 1, title: "Проекты", icon: "folder", sort_order: 0, created_at: "2026-01-01" },
  ];
  const items = [
    {
      id: 10,
      node_id: 2,
      name: "quotesnap-web",
      physical_path: "/Users/dev/quotesnap-web",
      item_type: "folder" as const,
      tags: ["quotesnap", "nextjs"],
      notes: "QuoteSnap workspace",
      is_pinned: true,
      added_at: "2026-01-01",
    },
    {
      id: 11,
      node_id: 2,
      name: "spec.md",
      physical_path: "/Users/dev/quotesnap-web/spec.md",
      item_type: "file" as const,
      tags: ["quotesnap"],
      notes: "",
      is_pinned: false,
      added_at: "2026-01-01",
    },
  ];

  const draft = buildOnePromptMissionDraft("Подготовить релиз QuoteSnap с лендингом", {
    nodes,
    items,
  });
  assert.equal(draft.status, "mvp");
  assert.equal(draft.localPath, "/Users/dev/quotesnap-web");
  assert.equal(draft.tasks?.length, 5);
  assert.ok(draft.tasks?.[0].done);
  assert.equal(draft.tasks?.[1].done, false);

  const lever = getNextPrimaryLever({
    id: 5,
    title: draft.title,
    description: draft.description ?? "",
    status: "mvp",
    stack: draft.stack ?? "",
    localPath: draft.localPath ?? null,
    nodeId: draft.nodeId ?? null,
    githubUrl: null,
    deployUrl: null,
    devCommand: draft.devCommand ?? null,
    tasks: draft.tasks ?? [],
    priority: 2,
    updatedAt: "2026-01-01",
  });
  assert.ok(lever.label.includes("Архитектура/ТЗ"));

  const linked = findMissionLinkedItems(
    {
      id: 5,
      title: "QuoteSnap",
      description: "",
      status: "mvp",
      stack: "React",
      localPath: "/Users/dev/quotesnap-web",
      nodeId: null,
      githubUrl: null,
      deployUrl: null,
      devCommand: null,
      tasks: [],
      priority: 2,
      updatedAt: "2026-01-01",
    },
    items,
    nodes
  );
  assert.equal(linked.length, 2);
});

test("resizable 3-column layout clamps and persists config, and UX memory formats for system prompt", () => {
  assert.equal(clampLeftWidth(50, 1440), MIN_LEFT_SIDEBAR_WIDTH);
  assert.equal(clampRightWidth(80, 1440), MIN_RIGHT_PANEL_WIDTH);

  const storeMap = new Map<string, string>();
  const g = globalThis as unknown as {
    window?: {
      innerWidth?: number;
      localStorage?: {
        getItem: (k: string) => string | null;
        setItem: (k: string, v: string) => void;
      };
    };
  };
  const prevWin = g.window;
  g.window = {
    innerWidth: 1440,
    localStorage: {
      getItem: (k) => storeMap.get(k) ?? null,
      setItem: (k, v) => {
        storeMap.set(k, v);
      },
    },
  };
  try {
    const def = readStoredLayoutConfig();
    assert.equal(def.leftWidth, DEFAULT_LEFT_SIDEBAR_WIDTH);
    assert.equal(def.rightWidth, DEFAULT_RIGHT_PANEL_WIDTH);
    assert.equal(def.leftCollapsed, false);

    writeStoredLayoutConfig({ leftWidth: 320, leftCollapsed: true, rightWidth: 420 });
    const restored = readStoredLayoutConfig();
    assert.equal(restored.leftWidth, 320);
    assert.equal(restored.leftCollapsed, true);
    assert.equal(restored.rightWidth, 420);
  } finally {
    g.window = prevWin;
  }

  const memPrompt = formatMemoryContextForPrompt([
    {
      id: 1,
      category: "preference",
      memoryKey: "browser_pref",
      content: "Открывать ссылки в Opera",
      confidence: 1,
      usageCount: 3,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-02",
    },
  ]);
  assert.ok(memPrompt.includes("jarvis_memory.db"));
  assert.ok(memPrompt.includes("Открывать ссылки в Opera"));
});

test("Mini-Jarvis widget config persists geometry, alwaysOnTop, capsule state, validates bounds, and matches shortcuts", () => {
  assert.equal(DEFAULT_WIDGET_SHORTCUT, "CmdOrCtrl+Shift+M");
  assert.equal(normalizeWidgetShortcut("CmdOrCtrl+Shift+W"), "CmdOrCtrl+Shift+M");
  assert.equal(formatShortcutLabel("CmdOrCtrl+Shift+M"), "⌘/Ctrl+⇧+M");
  assert.equal(
    matchesWidgetToggleShortcut({ metaKey: true, shiftKey: true, key: "m" }, DEFAULT_WIDGET_SHORTCUT),
    true
  );
  assert.equal(
    matchesWidgetToggleShortcut({ ctrlKey: true, shiftKey: true, key: "k" }, "CmdOrCtrl+Shift+K"),
    true
  );
  assert.equal(
    matchesWidgetToggleShortcut({ metaKey: true, shiftKey: false, key: "m" }, DEFAULT_WIDGET_SHORTCUT),
    false
  );

  // Off-screen or null coordinates reset cleanly inside visible display bounds
  const screen = { availLeft: 0, availTop: 25, availWidth: 1440, availHeight: 875 };
  const offscreen = clampWidgetGeometryToScreen(
    { x: 2400, y: 120, width: 356, height: 500 },
    screen
  );
  assert.equal(offscreen.wasReset, true);
  assert.equal(offscreen.x, 1440 - 356 - 24);
  assert.equal(offscreen.y, 25 + 48);

  const visible = clampWidgetGeometryToScreen(
    { x: 960, y: 120, width: 356, height: 500 },
    screen
  );
  assert.equal(visible.wasReset, false);
  assert.equal(visible.x, 960);
  assert.equal(visible.y, 120);

  const storeMap = new Map<string, string>();
  const g = globalThis as unknown as {
    window?: {
      localStorage?: {
        getItem: (k: string) => string | null;
        setItem: (k: string, v: string) => void;
      };
    };
  };
  const prevWin = g.window;
  g.window = {
    localStorage: {
      getItem: (k) => storeMap.get(k) ?? null,
      setItem: (k, v) => {
        storeMap.set(k, v);
      },
    },
  };
  try {
    const def = readStoredWidgetConfig();
    assert.equal(def.alwaysOnTop, true);
    assert.equal(def.collapsedCapsule, false);
    assert.equal(def.toggleShortcut, DEFAULT_WIDGET_SHORTCUT);

    writeStoredWidgetConfig({
      alwaysOnTop: false,
      collapsedCapsule: true,
      x: 120,
      y: 80,
      width: 390,
      height: 540,
      toggleShortcut: "CmdOrCtrl+Shift+M",
    });
    const restored = readStoredWidgetConfig();
    assert.equal(restored.alwaysOnTop, false);
    assert.equal(restored.collapsedCapsule, true);
    assert.equal(restored.x, 120);
    assert.equal(restored.y, 80);
    assert.equal(restored.toggleShortcut, "CmdOrCtrl+Shift+M");

    assert.equal(UNIVERSAL_ACTION_OPTIONS.length, 5);
    assert.equal(readUniversalButtonConfig().action, "capture_screen");
    writeUniversalButtonConfig("launch_app", "Opera");
    const savedUniv = readUniversalButtonConfig();
    assert.equal(savedUniv.action, "launch_app");
    assert.equal(savedUniv.appName, "Opera");
  } finally {
    g.window = prevWin;
  }
});
