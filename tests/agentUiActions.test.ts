import assert from "node:assert/strict";
import test from "node:test";

// Provide minimal browser globals before importing store/agent
const g = globalThis as unknown as {
  window?: typeof globalThis;
};
if (!g.window) {
  g.window = globalThis;
}

const { useJarvisStore } = await import("../src/store/useJarvisStore");
const { buildSystemInstruction, executeTool, TOOL_DECLARATIONS } = await import(
  "../src/services/jarvisAgent"
);
const { isNotepadTextFile } = await import("../src/components/NotepadModal");

function seedStore() {
  useJarvisStore.setState({
    deviceInfo: { hostname: "MacBook-Pro", os: "macos", localIp: "192.168.1.10" },
    mainView: "explorer",
    sourceViewMode: "local",
    viewMode: "grid",
    activeModal: "none",
    selectedNodeId: 1,
    selectedItemId: null,
    expandedNodeIds: [1],
    searchQuery: "",
    selectedTag: null,
    nodes: [
      { id: 1, parent_id: null, title: "IT", icon: "cpu", sort_order: 0, created_at: "2026-01-01" },
      { id: 2, parent_id: 1, title: "Проекты", icon: "folder", sort_order: 0, created_at: "2026-01-01" },
      { id: 3, parent_id: null, title: "Медиа", icon: "film", sort_order: 1, created_at: "2026-01-01" },
      { id: 4, parent_id: 3, title: "Музыка", icon: "music", sort_order: 0, created_at: "2026-01-01" },
    ],
    items: [],
    peers: [
      {
        id: 7,
        device_name: "WIN-PC",
        os: "windows",
        last_ip: "192.168.1.50",
        port: 47821,
        pairing_secret: "sec",
        status: "online",
        last_seen_at: "2026-01-05",
        mac_address: "AA:BB:CC:DD:EE:FF",
      },
    ],
    activePeerId: 7,
    projects: [
      {
        id: 99,
        title: "DemoProject",
        description: "Test CRM project",
        status: "development",
        stack: "React",
        localPath: null,
        nodeId: null,
        githubUrl: null,
        deployUrl: null,
        devCommand: null,
        tasks: [{ id: "task-1", text: "Deploy", done: false }],
        priority: 1,
        updatedAt: "2026-01-05",
      },
    ],
    pendingActionConfirmation: null,
    pendingActionConfirmationResolver: null,
    skills: [],
    pendingSkillProposal: null,
    localNodeCapabilities: {
      hostname: "MacBook-Pro",
      os: "macos",
      tags: ["apple-silicon", "workers"],
      supportsHeavyTasks: false,
      supportsLocalModels: false,
      supportsWorkers: true,
    },
    jobs: [],
    jobRuns: [],
    memories: [],
  });
}

test("TOOL_DECLARATIONS includes all 64 expected tools", () => {
  assert.equal(TOOL_DECLARATIONS.length, 64);
  const names = new Set(TOOL_DECLARATIONS.map((t) => t.name));
  for (const required of [
    "ui_set_view_mode",
    "ui_open_section",
    "ui_set_filters",
    "ui_toggle_modal",
    "ui_drives_navigate",
    "hub_rename_section",
    "hub_delete_section",
    "hub_update_item",
    "crm_toggle_task",
    "crm_delete_project",
    "network_sync_peer",
    "system_power_action",
    "vision_capture_screen",
    "skill_propose_save",
    "distributed_node_capabilities",
    "distributed_run_task",
    "job_create",
    "job_run_now",
    "job_toggle",
    "job_list",
    "browser_automate",
    "blackbox_process_note",
    "set_startup_greeting",
    "open_url_or_search",
    "list_or_manage_files",
    "capture_screen_on_demand",
    "memory_remember",
    "memory_search",
    "open_main_jarvishub",
    "toggle_mini_jarvis_widget",
    "browser_tabs_control",
    "browser_dom_interact",
  ]) {
    assert.ok(names.has(required), `Missing tool: ${required}`);
  }
});

test("UI tools update useJarvisStore state and reflect in buildSystemInstruction", async () => {
  seedStore();

  const viewRes = await executeTool("ui_set_view_mode", { mode: "split" });
  assert.equal(viewRes.output.ok, true);
  assert.equal(useJarvisStore.getState().sourceViewMode, "split");

  const secRes = await executeTool("ui_open_section", {
    section_name_or_id: "Медиа / Музыка",
  });
  assert.equal(secRes.output.ok, true);
  assert.equal(useJarvisStore.getState().selectedNodeId, 4);
  assert.ok(useJarvisStore.getState().expandedNodeIds.includes(3));

  const filterRes = await executeTool("ui_set_filters", {
    tag: "#ambient",
    search_query: "synth",
  });
  assert.equal(filterRes.output.ok, true);
  assert.equal(useJarvisStore.getState().selectedTag, "ambient");
  assert.equal(useJarvisStore.getState().searchQuery, "synth");

  const modalRes = await executeTool("ui_toggle_modal", {
    modal: "p2p_settings",
    open: true,
  });
  assert.equal(modalRes.output.ok, true);
  assert.equal(useJarvisStore.getState().activeModal, "p2p_settings");

  const crmRes = await executeTool("ui_toggle_modal", { modal: "crm", open: true });
  assert.equal(crmRes.output.ok, true);
  assert.equal(useJarvisStore.getState().mainView, "projects");
  assert.equal(useJarvisStore.getState().activeModal, "none");

  const prompt = buildSystemInstruction();
  assert.ok(prompt.includes('"mainView":"projects"'));
  assert.ok(prompt.includes('"selectedTag":"ambient"'));
  assert.ok(prompt.includes('"path":"Медиа / Музыка"'));
  assert.equal(useJarvisStore.getState().activeToolName, null);
});

test("assistantName and assistantMode customize system prompt persona", async () => {
  seedStore();
  await useJarvisStore.getState().setAssistantName("Jarvis Pro");
  await useJarvisStore.getState().setAssistantMode("dev");

  const prompt = buildSystemInstruction();
  assert.ok(prompt.includes("Jarvis Pro"));
  assert.ok(prompt.includes("РЕЖИМ РОЛИ [Dev]"));
  assert.ok(prompt.includes('"mode":"dev"'));
});

test("destructive and system tools enforce requires_confirmation and abort when cancelled", async () => {
  seedStore();

  for (const [toolName, args] of [
    ["hub_delete_section", { section_name_or_id: "Медиа" }],
    ["crm_delete_project", { project_title_or_id: "DemoProject" }],
    ["lock_pc", { target: "peer" }],
    ["system_power_action", { action: "shutdown", target: "peer" }],
  ] as const) {
    const pendingPromise = executeTool(toolName, { ...args });
    await new Promise((r) => setTimeout(r, 10));

    const confirmation = useJarvisStore.getState().pendingActionConfirmation;
    assert.ok(confirmation, `Expected confirmation prompt for ${toolName}`);
    assert.equal(confirmation.toolName, toolName);

    useJarvisStore.getState().resolveActionConfirmation(false);
    const result = await pendingPromise;

    assert.equal(result.output.ok, false);
    assert.equal(result.output.requires_confirmation, true);
    assert.equal(result.output.cancelled, true);
    assert.equal(result.log.requiresConfirmation, true);
    assert.equal(result.log.cancelled, true);
  }

  // Nothing was deleted because confirmation was cancelled
  assert.equal(useJarvisStore.getState().nodes.length, 4);
  assert.equal(useJarvisStore.getState().projects.length, 1);
});

test("skill_propose_save never writes to DB directly and active skills inject into prompt", async () => {
  seedStore();

  const res = await executeTool("skill_propose_save", {
    title: "Быстрый перенос музыки",
    kind: "skill",
    trigger_hint: "когда прошу разобрать музыку",
    content: "Создать папку Music и привязать в Медиа / Музыка",
  });

  assert.equal(res.output.ok, true);
  assert.equal(res.output.requires_user_approval, true);
  assert.equal(res.output.saved_to_db, false);
  assert.equal(useJarvisStore.getState().skills.length, 0);

  const pending = useJarvisStore.getState().pendingSkillProposal;
  assert.ok(pending);
  assert.equal(pending.title, "Быстрый перенос музыки");
  assert.equal(pending.kind, "skill");

  // Rejecting clears the proposal without saving
  useJarvisStore.getState().rejectPendingSkillProposal();
  assert.equal(useJarvisStore.getState().pendingSkillProposal, null);
  assert.equal(useJarvisStore.getState().skills.length, 0);

  // When enabled skills exist in store, only enabled ones appear in system instruction
  useJarvisStore.setState({
    skills: [
      {
        id: 1,
        title: "Активное правило",
        kind: "rule",
        triggerHint: "в голосе",
        content: "Отвечать не длиннее двух предложений",
        enabled: true,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
      {
        id: 2,
        title: "Выключенное правило",
        kind: "rule",
        triggerHint: "",
        content: "Скрытый текст",
        enabled: false,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
    ],
  });

  const prompt = buildSystemInstruction();
  assert.ok(prompt.includes("Активное правило"));
  assert.ok(prompt.includes("Отвечать не длиннее двух предложений"));
  assert.equal(prompt.includes("Выключенное правило"), false);
});

test("distributed shell_command and browser submit_form require confirmation and blackbox structures notes", async () => {
  seedStore();

  for (const [toolName, args] of [
    ["distributed_run_task", { target_node: "local", task_kind: "shell_command", command_or_url: "rm -rf /tmp/test" }],
    ["browser_automate", { steps: [{ action: "submit_form", url: "https://example.com/post", method: "POST", fields_json: '{"a":"1"}' }] }],
  ] as const) {
    const pendingPromise = executeTool(toolName, { ...args });
    await new Promise((r) => setTimeout(r, 10));

    const confirmation = useJarvisStore.getState().pendingActionConfirmation;
    assert.ok(confirmation, `Expected confirmation prompt for ${toolName}`);
    assert.equal(confirmation.toolName, toolName);

    useJarvisStore.getState().resolveActionConfirmation(false);
    const result = await pendingPromise;

    assert.equal(result.output.ok, false);
    assert.equal(result.output.requires_confirmation, true);
    assert.equal(result.output.cancelled, true);
  }

  // blackbox_process_note runs purely on inline input without touching disk when save_as_note is false
  const bb = await executeTool("blackbox_process_note", {
    source: "inline",
    text: "- Собрать релиз\n- Проверить RTX-пир\n- Отправить отчёт",
    output_kind: "checklist",
    save_as_note: false,
  });
  assert.equal(bb.output.ok, true);
  assert.equal(bb.output.detectedType, "checklist");
  assert.ok(String(bb.output.markdown).includes("- [ ] Проверить RTX-пир"));

  // distributed_node_capabilities returns local caps cleanly when queried for 'local'
  const caps = await executeTool("distributed_node_capabilities", { target_node: "local" });
  assert.equal(caps.output.ok, true);
  assert.deepEqual((caps.output.local as { tags: string[] }).tags, ["apple-silicon", "workers"]);
});

test("multi-thread Jarvis chat sessions support create, switch, clear active, delete individual, and clear all", async () => {
  seedStore();
  await useJarvisStore.getState().clearAllJarvisThreads();

  // 1. Add exchange in first thread
  await useJarvisStore.getState().appendJarvisExchange("user", "Первый чат: статус");
  await useJarvisStore.getState().appendJarvisExchange("assistant", "Всё работает.");
  const firstThreadId = useJarvisStore.getState().activeThreadId;
  assert.equal(useJarvisStore.getState().jarvisThreads.length, 1);
  assert.equal(useJarvisStore.getState().jarvisMessages.length, 2);
  assert.ok(useJarvisStore.getState().jarvisThreads[0].title.includes("Первый чат"));

  // 2. Create new chat while keeping first thread saved
  useJarvisStore.getState().createNewJarvisChat();
  const secondThreadId = useJarvisStore.getState().activeThreadId;
  assert.notEqual(secondThreadId, firstThreadId);
  assert.equal(useJarvisStore.getState().jarvisThreads.length, 2);
  assert.equal(useJarvisStore.getState().jarvisMessages.length, 0);

  await useJarvisStore.getState().appendJarvisExchange("user", "Второй чат: брифинг");
  assert.equal(useJarvisStore.getState().jarvisMessages.length, 1);

  // 3. Switch back to first thread
  useJarvisStore.getState().switchJarvisThread(firstThreadId);
  assert.equal(useJarvisStore.getState().activeThreadId, firstThreadId);
  assert.equal(useJarvisStore.getState().jarvisMessages.length, 2);

  // 4. Clear ONLY active thread without wiping second thread
  await useJarvisStore.getState().clearJarvisHistory();
  assert.equal(useJarvisStore.getState().jarvisMessages.length, 0);
  const preservedSecond = useJarvisStore
    .getState()
    .jarvisThreads.find((t) => t.id === secondThreadId);
  assert.equal(preservedSecond?.messages.length, 1);

  // 5. Delete active thread -> switches cleanly to second thread
  useJarvisStore.getState().deleteJarvisThread(firstThreadId);
  assert.equal(useJarvisStore.getState().jarvisThreads.length, 1);
  assert.equal(useJarvisStore.getState().activeThreadId, secondThreadId);
  assert.equal(useJarvisStore.getState().jarvisMessages.length, 1);

  // 6. Rename second thread manually and verify custom title sticks across exchanges
  await useJarvisStore.getState().renameJarvisThread(secondThreadId, "Мой рабочий диалог");
  assert.equal(
    useJarvisStore.getState().jarvisThreads.find((t) => t.id === secondThreadId)?.title,
    "Мой рабочий диалог"
  );
  await useJarvisStore.getState().appendJarvisExchange("user", "Дополнительный вопрос");
  assert.equal(
    useJarvisStore.getState().jarvisThreads.find((t) => t.id === secondThreadId)?.title,
    "Мой рабочий диалог"
  );

  // 7. Notepad state and file attachment state transitions work cleanly
  assert.equal(isNotepadTextFile("README.md", "md"), true);
  assert.equal(isNotepadTextFile("archive.zip", "zip"), false);
  useJarvisStore.getState().openNotepad("/tmp/test-note.md");
  assert.equal(useJarvisStore.getState().activeNotepadPath, "/tmp/test-note.md");
  useJarvisStore.getState().closeNotepad();
  assert.equal(useJarvisStore.getState().activeNotepadPath, null);

  useJarvisStore.getState().setPendingFileAttachment({
    name: "spec.txt",
    path: "/tmp/spec.txt",
    extension: "txt",
    mimeType: "text/plain",
    sizeBytes: 128,
    textContent: "Hello spec",
  });
  assert.equal(useJarvisStore.getState().pendingFileAttachment?.name, "spec.txt");
  useJarvisStore.getState().setPendingFileAttachment(null);
  assert.equal(useJarvisStore.getState().pendingFileAttachment, null);

  // 8. set_startup_greeting AI tool updates greeting text & enabled state, and session mute does not break store state
  const greetRes = await executeTool("set_startup_greeting", {
    greeting_text: "Доброе утро, сэр, чем могу помочь",
    enabled: true,
  });
  assert.equal(greetRes.output.ok, true);
  assert.equal(
    useJarvisStore.getState().startupGreetingText,
    "Доброе утро, сэр, чем могу помочь"
  );
  assert.equal(useJarvisStore.getState().startupGreetingEnabled, true);

  useJarvisStore.getState().setSessionWakeWordEnabled(false);
  assert.equal(useJarvisStore.getState().wakeWordEnabled, false);
  useJarvisStore.getState().setSessionWakeWordEnabled(true);
  assert.equal(useJarvisStore.getState().wakeWordEnabled, true);

  // 9. Persistent UX memory injection & search tool work cleanly
  useJarvisStore.setState({
    memories: [
      {
        id: 10,
        category: "fact",
        memoryKey: "main_ide",
        content: "Основная IDE — Cursor",
        confidence: 1,
        usageCount: 4,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-02",
      },
    ],
  });
  const memSearchRes = await executeTool("memory_search", { query: "Cursor" });
  assert.equal(memSearchRes.output.ok, true);
  assert.equal(memSearchRes.output.count, 1);
  assert.ok(buildSystemInstruction().includes("Основная IDE — Cursor"));

  useJarvisStore.getState().setAudioFocusOwner("widget");
  assert.equal(useJarvisStore.getState().audioFocusOwner, "widget");
  useJarvisStore.getState().setAudioFocusOwner("main");
  assert.equal(useJarvisStore.getState().audioFocusOwner, "main");

  // 10. browser_dom_interact requires confirmation when submit=true
  let domPromptSeen = false;
  useJarvisStore.setState({
    requestActionConfirmation: async (req) => {
      domPromptSeen = req.toolName === "browser_dom_interact";
      return false;
    },
  });
  const cancelledDom = await executeTool("browser_dom_interact", {
    action: "fill_input",
    selector: "input[name='q']",
    text: "JarvisHub",
    submit: true,
  });
  assert.equal(domPromptSeen, true);
  assert.equal(cancelledDom.output.cancelled, true);

  // 11. Clear entire chat history -> leaves a single fresh empty thread
  await useJarvisStore.getState().clearAllJarvisThreads();
  assert.equal(useJarvisStore.getState().jarvisThreads.length, 1);
  assert.equal(useJarvisStore.getState().jarvisMessages.length, 0);
});
