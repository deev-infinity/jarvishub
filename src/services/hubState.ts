import type {
  ActiveModalType,
  AssistantPersonaMode,
  DeviceInfo,
  HardwareStats,
  ItemRecord,
  JarvisJobRecord,
  JarvisSkillRecord,
  MainSectionView,
  NodeCapabilities,
  NodeRecord,
  PeerRecord,
  ProjectRecord,
  RemoteCachedItem,
  RemoteFsEntry,
  SourceViewMode,
  ViewMode,
} from "../types";

export interface HubStateSnapshotInput {
  deviceInfo: DeviceInfo | null;
  mainView: MainSectionView;
  sourceViewMode: SourceViewMode;
  viewMode: ViewMode;
  activeModal: ActiveModalType;
  selectedNodeId: number | null;
  selectedItemId: number | null;
  searchQuery: string;
  selectedTag: string | null;
  activePeerId: number | null;
  drivesDeviceId: number | null;
  drivesRootPath: string;
  drivesCurrentPath: string;
  drivesParentPath: string | null;
  drivesSelectedEntryPath: string | null;
  drivesEntries: RemoteFsEntry[];
  nodes: NodeRecord[];
  items: ItemRecord[];
  peers: PeerRecord[];
  remoteItems: RemoteCachedItem[];
  projects: ProjectRecord[];
  skills?: JarvisSkillRecord[];
  jobs?: JarvisJobRecord[];
  localNodeCapabilities?: NodeCapabilities | null;
  hardwareStats?: HardwareStats | null;
  assistantName?: string;
  assistantMode?: AssistantPersonaMode;
  activeToolName?: string | null;
}

export interface HubSectionSnapshot {
  nodeId: number;
  title: string;
  path: string;
  isSubsection: boolean;
  parentTitle: string | null;
}

export interface HubStateSnapshot {
  localDevice: DeviceInfo | null;
  localCapabilities?: {
    tags: string[];
    supportsHeavyTasks: boolean;
    supportsLocalModels: boolean;
  } | null;
  assistant?: {
    name: string;
    mode: AssistantPersonaMode;
    activeToolName: string | null;
  };
  jobs?: Array<{
    id: number;
    title: string;
    jobKind: string;
    targetNode: string;
    enabled: boolean;
    lastStatus: string;
    lastSummary: string;
  }>;
  ui: {
    mainView: MainSectionView;
    activeTab: "crm" | "explorer";
    sourceViewMode: SourceViewMode;
    viewMode: ViewMode;
    activeModal: ActiveModalType;
    searchQuery: string;
    selectedTag: string | null;
    activePeerId: number | null;
    activePeer: {
      id: number;
      name: string;
      status: "online" | "offline";
      os: string;
      ip: string;
    } | null;
    selectedItem: {
      id: number;
      name: string;
      itemType: ItemRecord["item_type"];
      physicalPath: string;
      nodeId: number;
      sectionPath: string;
      tags: string[];
    } | null;
    drives: {
      deviceId: number | null;
      deviceName: string;
      isLocal: boolean;
      rootPath: string;
      currentPath: string;
      parentPath: string | null;
      selectedEntryPath: string | null;
      entriesCount: number;
      visibleEntries: Array<{
        name: string;
        path: string;
        isDir: boolean;
        size: number;
      }>;
    };
  };
  selectedNodeId: number | null;
  activeSection: HubSectionSnapshot | null;
  sections: Array<{
    id: number;
    parentId: number | null;
    title: string;
    path: string;
  }>;
  localItems: Array<{
    id: number;
    name: string;
    type: ItemRecord["item_type"];
    nodeId: number;
    section: string;
    tags: string[];
    notes: string;
    isPinned: boolean;
    path: string;
  }>;
  peers: Array<{
    id: number;
    name: string;
    os: string;
    ip: string;
    status: "online" | "offline";
    macAddress: string | null;
    lastSeenAt: string;
  }>;
  remoteCachedItems: Array<{
    remoteItemId: number;
    name: string;
    type: RemoteCachedItem["item_type"];
    section: string;
    tags: string[];
    path: string;
  }>;
  projects: Array<{
    id: number;
    title: string;
    status: ProjectRecord["status"];
    stack: string;
    localPath: string | null;
    githubUrl: string | null;
    deployUrl: string | null;
    devCommand: string | null;
    tasks: Array<{ id: string; text: string; done: boolean }>;
    openTasks: string[];
    doneTasksCount: number;
    totalTasksCount: number;
  }>;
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

export function formatHubNodePath(nodes: NodeRecord[], nodeId: number): string {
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

export function buildHubStructureData(
  nodes: NodeRecord[],
  selectedNodeId: number | null
) {
  const active =
    selectedNodeId !== null
      ? nodes.find((n) => n.id === selectedNodeId)
      : undefined;

  const roots = nodes.filter((n) => n.parent_id === null);
  const sections = roots.map((root) => ({
    id: root.id,
    title: root.title,
    path: root.title,
    subsections: nodes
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
          path: formatHubNodePath(nodes, active.id),
        }
      : null,
    sections,
    allNodes: nodes.map((n) => ({
      id: n.id,
      parentId: n.parent_id,
      title: n.title,
      path: formatHubNodePath(nodes, n.id),
    })),
  };
}

export function buildHubStateSnapshot(
  state: HubStateSnapshotInput
): HubStateSnapshot {
  const nodeMap = new Map(state.nodes.map((n) => [n.id, n]));
  const activeNode =
    state.selectedNodeId !== null ? nodeMap.get(state.selectedNodeId) : undefined;

  const activeSection: HubSectionSnapshot | null = activeNode
    ? {
        nodeId: activeNode.id,
        title: activeNode.title,
        path: formatHubNodePath(state.nodes, activeNode.id),
        isSubsection: activeNode.parent_id !== null,
        parentTitle:
          activeNode.parent_id !== null
            ? nodeMap.get(activeNode.parent_id)?.title ?? null
            : null,
      }
    : null;

  const activePeer =
    state.peers.find((p) => p.id === state.activePeerId) ??
    state.peers[0] ??
    null;

  const drivesPeer =
    state.drivesDeviceId !== null
      ? state.peers.find((p) => p.id === state.drivesDeviceId) ?? null
      : null;

  const selectedItem =
    state.selectedItemId !== null
      ? state.items.find((i) => i.id === state.selectedItemId) ?? null
      : null;

  // Prioritize items in activeSection so the agent always sees what's on screen.
  const activeScopeIds = new Set<number>();
  if (state.selectedNodeId !== null) {
    activeScopeIds.add(state.selectedNodeId);
    for (const n of state.nodes) {
      if (n.parent_id === state.selectedNodeId) {
        activeScopeIds.add(n.id);
      }
    }
  }
  const prioritizedItems = [
    ...state.items.filter((i) => activeScopeIds.has(i.node_id)),
    ...state.items.filter((i) => !activeScopeIds.has(i.node_id)),
  ].slice(0, 120);

  return {
    localDevice: state.deviceInfo,
    localCapabilities: state.localNodeCapabilities
      ? {
          tags: state.localNodeCapabilities.tags,
          supportsHeavyTasks: state.localNodeCapabilities.supportsHeavyTasks,
          supportsLocalModels: state.localNodeCapabilities.supportsLocalModels,
        }
      : null,
    assistant: {
      name: state.assistantName?.trim() || "Джарвис Ассистент",
      mode: normalizeAssistantMode(state.assistantMode),
      activeToolName: state.activeToolName ?? null,
    },
    jobs: (state.jobs ?? []).slice(0, 20).map((j) => ({
      id: j.id,
      title: j.title,
      jobKind: j.jobKind,
      targetNode: j.targetNode,
      enabled: j.enabled,
      lastStatus: j.lastStatus,
      lastSummary: j.lastSummary.slice(0, 100),
    })),
    ui: {
      mainView: state.mainView,
      activeTab: state.mainView === "projects" ? "crm" : "explorer",
      sourceViewMode: state.sourceViewMode,
      viewMode: state.viewMode,
      activeModal: state.activeModal,
      searchQuery: state.searchQuery,
      selectedTag: state.selectedTag,
      activePeerId: activePeer?.id ?? null,
      activePeer: activePeer
        ? {
            id: activePeer.id,
            name: activePeer.device_name,
            status: activePeer.status,
            os: activePeer.os,
            ip: activePeer.last_ip,
          }
        : null,
      selectedItem: selectedItem
        ? {
            id: selectedItem.id,
            name: selectedItem.name,
            itemType: selectedItem.item_type,
            physicalPath: selectedItem.physical_path,
            nodeId: selectedItem.node_id,
            sectionPath: formatHubNodePath(state.nodes, selectedItem.node_id),
            tags: selectedItem.tags,
          }
        : null,
      drives: {
        deviceId: state.drivesDeviceId,
        deviceName: drivesPeer
          ? drivesPeer.device_name
          : state.deviceInfo?.hostname ?? "Этот ПК",
        isLocal: state.drivesDeviceId === null,
        rootPath: state.drivesRootPath,
        currentPath: state.drivesCurrentPath,
        parentPath: state.drivesParentPath,
        selectedEntryPath: state.drivesSelectedEntryPath,
        entriesCount: state.drivesEntries.length,
        visibleEntries: state.drivesEntries.slice(0, 30).map((entry) => ({
          name: entry.name,
          path: entry.path,
          isDir: entry.isDir,
          size: entry.size,
        })),
      },
    },
    selectedNodeId: state.selectedNodeId,
    activeSection,
    sections: state.nodes.map((n) => ({
      id: n.id,
      parentId: n.parent_id,
      title: n.title,
      path: formatHubNodePath(state.nodes, n.id),
    })),
    localItems: prioritizedItems.map((i) => ({
      id: i.id,
      name: i.name,
      type: i.item_type,
      nodeId: i.node_id,
      section: formatHubNodePath(state.nodes, i.node_id),
      tags: i.tags,
      notes: i.notes.slice(0, 120),
      isPinned: i.is_pinned,
      path: i.physical_path,
    })),
    peers: state.peers.map((p) => ({
      id: p.id,
      name: p.device_name,
      os: p.os,
      ip: p.last_ip,
      status: p.status,
      macAddress: p.mac_address ?? null,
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
      tasks: p.tasks.map((t) => ({ id: t.id, text: t.text, done: t.done })),
      openTasks: p.tasks.filter((t) => !t.done).map((t) => t.text),
      doneTasksCount: p.tasks.filter((t) => t.done).length,
      totalTasksCount: p.tasks.length,
    })),
  };
}

export function buildCompactLiveUiSummary(snapshot: HubStateSnapshot): string {
  return JSON.stringify({
    ui: snapshot.ui,
    activeSection: snapshot.activeSection,
    peers: snapshot.peers.map((p) => ({
      id: p.id,
      name: p.name,
      status: p.status,
    })),
  });
}

function matchNodeByRef(
  nodes: NodeRecord[],
  pool: NodeRecord[],
  rawRef: string
): NodeRecord | undefined {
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
      (n) => formatHubNodePath(nodes, n.id).toLowerCase() === candidate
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

export function resolveHubNodeFromState(
  nodes: NodeRecord[],
  selectedNodeId: number | null,
  sectionRefRaw?: string,
  subsectionRefRaw?: string
): NodeRecord | undefined {
  let sectionRef = (sectionRefRaw ?? "").trim();
  let subsectionRef = (subsectionRefRaw ?? "").trim();

  if (!sectionRef && !subsectionRef && selectedNodeId !== null) {
    return nodes.find((n) => n.id === selectedNodeId);
  }

  if (
    /^(?:сюда|тут|здесь|текущ\w*|активн\w*|этот(?:\s+раздел|\s+подраздел)?|current|here|this)$/i.test(
      sectionRef
    )
  ) {
    if (!subsectionRef && selectedNodeId !== null) {
      return nodes.find((n) => n.id === selectedNodeId);
    }
    sectionRef = "";
  }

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
    const parent = matchNodeByRef(nodes, nodes, sectionRef);
    if (!parent) return undefined;
    const children = nodes.filter((n) => n.parent_id === parent.id);
    return matchNodeByRef(nodes, children, subsectionRef);
  }

  if (!sectionRef && subsectionRef) {
    if (selectedNodeId !== null) {
      const active = nodes.find((n) => n.id === selectedNodeId);
      if (active) {
        const rootId = active.parent_id ?? active.id;
        const localChildren = nodes.filter((n) => n.parent_id === rootId);
        const childMatch = matchNodeByRef(nodes, localChildren, subsectionRef);
        if (childMatch) return childMatch;
      }
    }
    return matchNodeByRef(nodes, nodes, subsectionRef);
  }

  return matchNodeByRef(nodes, nodes, sectionRef);
}

export function resolveRemotePeerFromState(
  peers: PeerRecord[],
  activePeerId: number | null,
  raw: string
): PeerRecord {
  if (peers.length === 0) {
    throw new Error("Нет сохранённых устройств второго ПК в сети.");
  }
  const clean = raw.trim();
  if (!clean) {
    return peers.find((p) => p.id === activePeerId) ?? peers[0];
  }
  if (/^\d+$/.test(clean)) {
    const byId = peers.find((p) => p.id === Number(clean));
    if (byId) return byId;
  }
  const lower = clean.toLowerCase();
  const matched =
    peers.find(
      (p) => p.device_name.toLowerCase() === lower || p.last_ip === clean
    ) ??
    peers.find(
      (p) =>
        p.device_name.toLowerCase().includes(lower) ||
        p.os.toLowerCase().includes(lower) ||
        (/^(?:пк|windows|win)$/i.test(clean) &&
          p.os.toLowerCase().includes("win"))
    );
  if (!matched) {
    throw new Error(`Устройство «${clean}» не найдено среди пиров JarvisHub.`);
  }
  return matched;
}

export function resolveTargetPeerOrLocalFromState(
  peers: PeerRecord[],
  activePeerId: number | null,
  raw: string
): PeerRecord | null {
  const clean = raw.trim();
  if (/^(?:local|localhost|этот\s+пк|текущий|mac|macbook)$/i.test(clean)) {
    return null;
  }
  if (!clean) {
    return peers.find((p) => p.id === activePeerId) ?? peers[0] ?? null;
  }
  return resolveRemotePeerFromState(peers, activePeerId, clean);
}

export function normalizeSourceViewMode(raw: string): SourceViewMode {
  const mode = raw.trim().toLowerCase();
  if (
    mode === "local" ||
    mode === "remote" ||
    mode === "split" ||
    mode === "drives"
  ) {
    return mode;
  }
  throw new Error(
    `Неподдерживаемый режим отображения «${raw}». Допустимые: local, remote, split, drives.`
  );
}

export type UiModalTarget = "p2p_settings" | "mobile_access" | "crm" | "none";

export interface UiModalPlan {
  mainView: MainSectionView;
  activeModal: ActiveModalType;
  label: string;
}

export function planUiToggleModal(
  modalRaw: string,
  open = true
): UiModalPlan {
  const modal = modalRaw.trim().toLowerCase() as UiModalTarget;
  if (modal === "p2p_settings") {
    return {
      mainView: "explorer",
      activeModal: open ? "p2p_settings" : "none",
      label: open ? "Настройки P2P-сети" : "Закрыты настройки P2P-сети",
    };
  }
  if (modal === "mobile_access") {
    return {
      mainView: "explorer",
      activeModal: open ? "mobile_access" : "none",
      label: open ? "Мобильный доступ (QR)" : "Закрыт мобильный доступ",
    };
  }
  if (modal === "crm") {
    return {
      mainView: open ? "projects" : "explorer",
      activeModal: "none",
      label: open ? "CRM-доска проектов" : "Проводник JarvisHub",
    };
  }
  if (modal === "none") {
    return {
      mainView: "explorer",
      activeModal: "none",
      label: "Закрыты все модальные окна",
    };
  }
  throw new Error(
    `Неизвестное окно «${modalRaw}». Допустимые: p2p_settings, mobile_access, crm, none.`
  );
}

export function normalizeFilterArgs(args: {
  tag?: unknown;
  search_query?: unknown;
}): {
  hasTag: boolean;
  tag: string | null;
  hasSearchQuery: boolean;
  searchQuery: string;
} {
  const hasTag = args.tag !== undefined;
  let tag: string | null = null;
  if (hasTag && args.tag !== null) {
    const cleanTag = String(args.tag).trim().replace(/^#/, "");
    tag =
      !cleanTag || /^(?:all|все|reset|сброс|none)$/i.test(cleanTag)
        ? null
        : cleanTag;
  }

  const hasSearchQuery = args.search_query !== undefined;
  const searchQuery =
    hasSearchQuery && args.search_query !== null
      ? String(args.search_query).trim()
      : "";

  return { hasTag, tag, hasSearchQuery, searchQuery };
}

export function normalizeAssistantMode(raw?: string | null): AssistantPersonaMode {
  const normalized = (raw ?? "").trim().toLowerCase();
  if (
    normalized === "core" ||
    normalized === "dev" ||
    normalized === "ops" ||
    normalized === "voice"
  ) {
    return normalized;
  }
  return "core";
}

export function buildPersonaSystemDirective(
  assistantNameRaw: string,
  modeRaw: AssistantPersonaMode
): { identityLine: string; modeDirective: string } {
  const name = assistantNameRaw.trim() || "Джарвис Ассистент";
  const mode = normalizeAssistantMode(modeRaw);

  const identityLine = `Ты — ${name}, интеллектуальный ассистент десктопного файлового хаба, проводника дисков и CRM проектов JarvisHub.`;

  const directives: Record<AssistantPersonaMode, string> = {
    core:
      "РЕЖИМ РОЛИ [Core]: Сбалансированный универсальный ассистент. Отвечай чётко, по-деловому, с лёгкой технологичной харизмой и сразу используй подходящие инструменты.",
    dev:
      "РЕЖИМ РОЛИ [Dev]: Фокус инженера-разработчика — приоритет на коде, логах ошибок, терминале, стеке CRM-проектов, открытии репозиториев в Cursor/VS Code и визуальной диагностике ошибок через `vision_capture_screen`.",
    ops:
      "РЕЖИМ РОЛИ [Ops]: Фокус системного оператора и P2P-инфраструктуры — приоритет на состоянии пиров, Wake-on-LAN, проводнике дисков, синхронизации, RBAC-безопасности и строгом соблюдении подтверждений `requires_confirmation`.",
    voice:
      "РЕЖИМ РОЛИ [Voice]: Максимально лаконичный и естественный разговорный стиль без громоздких списков и лишнего Markdown — формулируй ответы короткими, ёмкими фразами для комфортного восприятия на слух.",
  };

  return {
    identityLine,
    modeDirective: directives[mode],
  };
}

export function formatActiveSkillsContext(skills?: JarvisSkillRecord[]): string {
  const active = (skills ?? []).filter((s) => s.enabled);
  if (active.length === 0) return "";

  const lines = active.slice(0, 40).map((s) => {
    const tag = s.kind === "rule" ? "ПРАВИЛО" : "НАВЫК";
    const hint = s.triggerHint.trim() ? ` (Триггер: ${s.triggerHint.trim()})` : "";
    return `• [${tag}] ${s.title}${hint}:\n  ${s.content.trim()}`;
  });

  return (
    "АКТИВНЫЕ ЛОКАЛЬНЫЕ НАВЫКИ И ПРАВИЛА ПОЛЬЗОВАТЕЛЯ (строго учитывай при выполнении команд):\n" +
    lines.join("\n")
  );
}

export interface LiveBriefingSummary {
  text: string;
  onlinePeersCount: number;
  offlinePeersCount: number;
  projectsCount: number;
  openTasksCount: number;
  activeSkillsCount: number;
  activeSectionPath: string | null;
}

export function buildLiveBriefingData(
  input: HubStateSnapshotInput
): LiveBriefingSummary {
  const snapshot = buildHubStateSnapshot(input);
  const onlinePeers = snapshot.peers.filter((p) => p.status === "online");
  const offlinePeers = snapshot.peers.filter((p) => p.status !== "online");
  const activeSkillsCount = (input.skills ?? []).filter((s) => s.enabled).length;

  const openTasks: Array<{ project: string; text: string }> = [];
  for (const p of snapshot.projects) {
    for (const t of p.openTasks) {
      openTasks.push({ project: p.title, text: t });
    }
  }

  const hw = input.hardwareStats;
  const hwLine = hw
    ? `CPU ${Math.round(hw.cpuPercent)}%, RAM ${hw.ramUsedGb.toFixed(1)}/${hw.ramTotalGb.toFixed(
        0
      )} ГБ, диск свободно ${hw.diskFreeGb.toFixed(1)} ГБ` +
      (hw.hasBattery && hw.batteryPercent !== null
        ? `, батарея ${Math.round(hw.batteryPercent)}%`
        : "")
    : null;

  const peersLine =
    snapshot.peers.length > 0
      ? snapshot.peers
          .map(
            (p) =>
              `• ${p.name} (${p.ip}): ${p.status === "online" ? "Online" : "Offline"}`
          )
          .join("\n")
      : "• Вторые ПК не подключены";

  const crmLine =
    snapshot.projects.length > 0
      ? `Проектов: ${snapshot.projects.length}, открытых задач: ${openTasks.length}` +
        (openTasks.length > 0
          ? "\n" +
            openTasks
              .slice(0, 5)
              .map((t) => `• [${t.project}] ${t.text}`)
              .join("\n")
          : "")
      : "Проектов в CRM пока нет.";

  const lines = [
    `Устройство: ${snapshot.localDevice?.hostname ?? "Local"} (${
      snapshot.localDevice?.os ?? "os"
    }, ${snapshot.localDevice?.localIp ?? "127.0.0.1"})${hwLine ? ` • ${hwLine}` : ""}`,
    `Экран: вкладка ${snapshot.ui.activeTab === "crm" ? "CRM проектов" : "Проводник"} (${
      snapshot.ui.sourceViewMode
    }), активный раздел: ${
      snapshot.activeSection ? `«${snapshot.activeSection.path}»` : "не выбран"
    }, активных навыков/правил: ${activeSkillsCount}.`,
    `Сеть устройств (Online ${onlinePeers.length} / Offline ${offlinePeers.length}):\n${peersLine}`,
    `CRM:\n${crmLine}`,
  ];

  return {
    text: lines.join("\n\n"),
    onlinePeersCount: onlinePeers.length,
    offlinePeersCount: offlinePeers.length,
    projectsCount: snapshot.projects.length,
    openTasksCount: openTasks.length,
    activeSkillsCount,
    activeSectionPath: snapshot.activeSection?.path ?? null,
  };
}


