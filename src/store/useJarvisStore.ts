import { create } from "zustand";
import {
  clearJarvisMessages,
  createNode,
  deleteItem,
  deleteNode,
  deletePeer,
  fetchAllItems,
  fetchAllNodes,
  fetchAllPeers,
  fetchJarvisMessages,
  fetchRemoteCachedItems,
  getSetting,
  initDatabase,
  insertItem,
  insertJarvisMessage,
  renameNode,
  saveSetting,
  updateItemMeta,
} from "../services/database";
import {
  DEFAULT_STARTUP_GREETING_TEXT,
  deriveDefaultWakePhrase,
  normalizeWakeIdleTimeoutSec,
  readStoredWakeWordEnabled,
  writeStoredWakeWordEnabled,
} from "../services/wakeWord";
import {
  appendMessageToThreads,
  clearActiveThreadState,
  clearAllThreadsState,
  createEmptyThread,
  createNewThreadState,
  deleteThreadState,
  loadOrMigrateJarvisThreads,
  renameThreadState,
  serializeThreadsForSqlite,
  switchThreadState,
} from "../services/jarvisThreads";
import { runJarvisAgentTurn } from "../services/jarvisAgent";
import {
  clampLeftWidth,
  clampRightWidth,
  readStoredLayoutConfig,
  writeStoredLayoutConfig,
} from "../services/layoutConfig";
import {
  DEFAULT_WIDGET_SHORTCUT,
  normalizeUniversalAction,
  normalizeWidgetShortcut,
  readStoredWidgetConfig,
  readUniversalButtonConfig,
  type UniversalButtonAction,
  writeStoredWidgetConfig,
  writeUniversalButtonConfig,
} from "../services/widgetConfig";
import { DEFAULT_HQ_MISSIONS } from "../services/warRoom";
import {
  captureScreen,
  connectPeerManual,
  controlPeerSession,
  createJarvisJob,
  deleteJarvisJob,
  deleteJarvisSkill,
  deleteProject,
  dropPathsToPeer,
  getAudioFocusOwner,
  getDeviceInfo,
  getHardwareStats,
  getLocalNodeCapabilities,
  getNetworkSettings,
  getPeerTelemetry,
  inspectPath,
  isWidgetVisible,
  killLocalProcess,
  launchApp,
  listAccessProfiles,
  listDiscoveredPeers,
  listJarvisJobRuns,
  listJarvisJobs,
  listJarvisSkills,
  listProjects,
  memoryForget,
  memoryList,
  memoryRemember,
  notifyPeersTreeChanged,
  openMainWindow,
  openWidgetWindow,
  pushFileToMobile,
  regenerateMobilePin,
  remoteFsList,
  remoteFsRoots,
  remoteFsSearch,
  runJarvisJobNow,
  sendClipboardToPeer,
  setLocalNodeCapabilities,
  setMainFocusMode,
  syncPeer,
  toggleJarvisJob,
  toggleJarvisSkill,
  toggleProjectTask,
  updateNetworkSettings,
  updatePeerMac,
  upsertJarvisSkill,
  upsertProject,
  wakePeer,
} from "../services/tauri";
import type {
  AccessProfile,
  ActiveModalType,
  AssistantPersonaMode,
  ChatAttachmentReadResult,
  CreateJarvisJobInput,
  DeviceInfo,
  DiscoveredPeer,
  HardwareStats,
  ItemRecord,
  ItemType,
  JarvisChatThread,
  JarvisJobRecord,
  JarvisJobRunRecord,
  JarvisMemoryRecord,
  JarvisMessageAttachment,
  JarvisMessageRecord,
  JarvisSkillKind,
  JarvisSkillRecord,
  JarvisToolCallLog,
  MainSectionView,
  NetworkSettings,
  NodeCapabilities,
  NodeRecord,
  PathInspection,
  PeerRecord,
  PeerTelemetrySnapshot,
  PendingActionConfirmation,
  PendingFileEditRequest,
  PendingSkillProposal,
  ProjectRecord,
  RemoteCachedItem,
  RemoteFsEntry,
  RemoteFsListResponse,
  RemoteFsSearchResponse,
  RemoteRootInfo,
  ScreenCaptureResult,
  SourceViewMode,
  TelemetryHistorySeries,
  ToastMessage,
  TransferProgressEvent,
  UpsertJarvisSkillInput,
  UpsertProjectInput,
  ViewMode,
} from "../types";

export type JarvisPanelMode = "dock" | "collapsed" | "fullscreen";

interface JarvisState {
  deviceInfo: DeviceInfo | null;
  nodes: NodeRecord[];
  items: ItemRecord[];
  inspections: Record<string, PathInspection>;
  selectedNodeId: number | null;
  selectedItemId: number | null;
  expandedNodeIds: number[];
  searchQuery: string;
  selectedTag: string | null;
  viewMode: ViewMode;
  sourceViewMode: SourceViewMode;
  activeModal: ActiveModalType;

  drivesDeviceId: number | null;
  drivesDeviceInitialized: boolean;
  drivesRoots: RemoteRootInfo[];
  drivesRootPath: string;
  drivesCurrentPath: string;
  drivesParentPath: string | null;
  drivesSelectedEntryPath: string | null;
  drivesEntries: RemoteFsEntry[];
  drivesLoadingRoots: boolean;
  drivesLoadingList: boolean;
  drivesError: string | null;
  drivesSearchResults: RemoteFsEntry[] | null;
  drivesSearchTruncated: boolean;
  drivesSearching: boolean;

  peers: PeerRecord[];
  activePeerId: number | null;
  remoteItems: RemoteCachedItem[];
  discoveredPeers: DiscoveredPeer[];
  networkSettings: NetworkSettings | null;
  activeTransfer: TransferProgressEvent | null;

  jarvisMessages: JarvisMessageRecord[];
  jarvisThreads: JarvisChatThread[];
  activeThreadId: string;
  jarvisPanelMode: JarvisPanelMode;
  jarvisThinking: boolean;
  jarvisLiveVoice: string;
  assistantName: string;
  assistantMode: AssistantPersonaMode;
  activeToolName: string | null;
  pendingVisionCapture: ScreenCaptureResult | null;
  pendingFileAttachment: ChatAttachmentReadResult | null;
  activeNotepadPath: string | null;
  visionCapturing: boolean;
  visionAutoAnalyze: boolean;
  wakeWordEnabled: boolean;
  wakeWordPhrase: string;
  wakeIdleTimeoutSec: number;
  liveAutoStart: boolean;
  startupGreetingEnabled: boolean;
  startupGreetingText: string;

  hardwareStats: HardwareStats | null;
  localTelemetryHistory: TelemetryHistorySeries;
  peerTelemetry: PeerTelemetrySnapshot | null;
  peerTelemetryHistory: TelemetryHistorySeries;
  accessProfiles: AccessProfile[];
  pendingFileEdit: PendingFileEditRequest | null;
  pendingFileEditResolver: ((confirmed: boolean) => void) | null;
  pendingActionConfirmation: PendingActionConfirmation | null;
  pendingActionConfirmationResolver: ((confirmed: boolean) => void) | null;
  mainView: MainSectionView;
  projects: ProjectRecord[];
  skills: JarvisSkillRecord[];
  pendingSkillProposal: PendingSkillProposal | null;
  localNodeCapabilities: NodeCapabilities | null;
  jobs: JarvisJobRecord[];
  jobRuns: JarvisJobRunRecord[];
  memories: JarvisMemoryRecord[];
  leftSidebarWidth: number;
  leftSidebarCollapsed: boolean;
  rightPanelWidth: number;
  audioFocusOwner: "main" | "widget";
  widgetVisible: boolean;
  widgetToggleShortcut: string;

  toasts: ToastMessage[];
  isLoading: boolean;
  isInitialized: boolean;

  initialize: () => Promise<void>;
  selectNode: (nodeId: number | null) => void;
  selectItem: (itemId: number | null) => void;
  toggleExpandNode: (nodeId: number) => void;
  expandNode: (nodeId: number) => void;
  setSearchQuery: (query: string) => void;
  setSelectedTag: (tag: string | null) => void;
  setViewMode: (mode: ViewMode) => void;
  setSourceViewMode: (mode: SourceViewMode) => void;
  setActiveModal: (modal: ActiveModalType) => void;

  setDrivesDevice: (deviceId: number | null) => Promise<void>;
  selectDriveEntry: (path: string | null) => void;
  loadDrivesRoots: (deviceId: number | null) => Promise<RemoteRootInfo[]>;
  openDrivesDirectory: (
    targetPath: string,
    deviceId?: number | null
  ) => Promise<RemoteFsListResponse | null>;
  searchDrives: (
    query: string,
    deviceId?: number | null,
    rootPath?: string | null
  ) => Promise<RemoteFsSearchResponse | null>;
  clearDrivesSearch: () => void;
  navigateDrives: (opts: {
    path?: string | null;
    rootPath?: string | null;
    deviceId?: number | null;
  }) => Promise<{
    deviceId: number | null;
    rootPath: string;
    currentPath: string;
    entriesCount: number;
  }>;

  addNode: (
    parentId: number | null,
    title: string,
    icon?: string
  ) => Promise<number | null>;
  renameNodeById: (id: number, title: string) => Promise<void>;
  removeNodeById: (id: number) => Promise<void>;

  attachPaths: (paths: string[], targetNodeId?: number) => Promise<void>;
  updateItemDetails: (
    id: number,
    tags: string[],
    notes: string,
    isPinned: boolean
  ) => Promise<void>;
  unlinkItemById: (id: number) => Promise<void>;
  refreshLocalItems: () => Promise<void>;
  refreshPathInspections: (paths?: string[]) => Promise<void>;

  selectPeer: (peerId: number | null) => Promise<void>;
  refreshPeersAndCache: () => Promise<void>;
  refreshDiscoveredPeers: () => Promise<void>;
  upsertDiscoveredPeer: (peer: DiscoveredPeer) => void;
  connectPeer: (
    ip: string,
    port: number | null,
    pairingSecret: string,
    macAddress?: string
  ) => Promise<PeerRecord | null>;
  syncActivePeer: (peerId?: number) => Promise<void>;
  removePeerById: (peerId: number) => Promise<void>;
  savePeerMac: (peerId: number, macAddress: string) => Promise<void>;
  wakeActivePeer: (peerId?: number) => Promise<void>;
  runPeerSessionAction: (
    peerId: number,
    action: "lock" | "sleep" | "shutdown" | "unlock_kids",
    durationMinutes?: number | null
  ) => Promise<void>;
  refreshHardwareStats: () => Promise<void>;
  refreshPeerTelemetry: (peerId?: number | null) => Promise<void>;
  killProcessByPid: (pid: number) => Promise<void>;
  refreshAccessProfiles: () => Promise<void>;
  saveNetworkSettings: (
    pairingSecret: string,
    defaultTransferDir: string,
    allowedRemoteRoots?: string[]
  ) => Promise<void>;
  sendClipboard: (peerId: number) => Promise<void>;
  setActiveTransfer: (evt: TransferProgressEvent | null) => void;

  setJarvisPanelMode: (mode: JarvisPanelMode) => void;
  toggleJarvisFullscreen: () => void;
  setJarvisLiveVoice: (voice: string) => void;
  setAssistantName: (name: string) => Promise<void>;
  setAssistantMode: (mode: AssistantPersonaMode) => Promise<void>;
  setActiveToolName: (toolName: string | null) => void;
  setPendingVisionCapture: (capture: ScreenCaptureResult | null) => void;
  setPendingFileAttachment: (file: ChatAttachmentReadResult | null) => void;
  openNotepad: (path: string) => void;
  closeNotepad: () => void;
  setVisionAutoAnalyze: (enabled: boolean) => Promise<void>;
  setWakeWordEnabled: (enabled: boolean) => Promise<void>;
  setSessionWakeWordEnabled: (enabled: boolean) => void;
  setWakeWordPhrase: (phrase: string) => Promise<void>;
  setWakeIdleTimeoutSec: (seconds: number) => Promise<void>;
  setLiveAutoStart: (enabled: boolean) => Promise<void>;
  setStartupGreeting: (opts: {
    enabled?: boolean;
    text?: string;
    resetDefault?: boolean;
  }) => Promise<{ enabled: boolean; text: string }>;
  captureVisionScreenshot: (
    mode?: "screen" | "active_window",
    options?: {
      openPanel?: boolean;
      autoAnalyze?: boolean;
      analysisPrompt?: string;
    }
  ) => Promise<ScreenCaptureResult | null>;
  appendJarvisExchange: (
    role: "user" | "assistant",
    content: string,
    toolCalls?: JarvisToolCallLog[],
    attachment?: JarvisMessageAttachment | null
  ) => Promise<void>;
  sendJarvisPrompt: (
    text: string,
    explicitAttachment?: JarvisMessageAttachment | null
  ) => Promise<string | null>;
  clearJarvisHistory: () => Promise<void>;
  createNewJarvisChat: () => void;
  switchJarvisThread: (threadId: string) => void;
  renameJarvisThread: (threadId: string, title: string) => Promise<void>;
  deleteJarvisThread: (threadId: string) => void;
  clearAllJarvisThreads: () => Promise<void>;
  requestFileEditConfirmation: (
    req: PendingFileEditRequest
  ) => Promise<boolean>;
  resolveFileEditConfirmation: (confirmed: boolean) => void;
  requestActionConfirmation: (
    req: PendingActionConfirmation
  ) => Promise<boolean>;
  resolveActionConfirmation: (confirmed: boolean) => void;

  setMainView: (view: MainSectionView) => void;
  refreshProjects: () => Promise<void>;
  saveProject: (input: UpsertProjectInput) => Promise<ProjectRecord | null>;
  removeProject: (id: number) => Promise<void>;
  toggleTaskInProject: (projectId: number, taskId: string) => Promise<void>;

  refreshSkills: () => Promise<void>;
  saveSkill: (input: UpsertJarvisSkillInput) => Promise<JarvisSkillRecord | null>;
  setSkillEnabled: (id: number, enabled: boolean) => Promise<void>;
  removeSkill: (id: number) => Promise<void>;
  proposeSkillSave: (proposal: {
    title: string;
    kind: JarvisSkillKind;
    content: string;
    triggerHint?: string;
  }) => PendingSkillProposal;
  approvePendingSkillProposal: () => Promise<JarvisSkillRecord | null>;
  rejectPendingSkillProposal: () => void;

  refreshJobsAndRuns: () => Promise<void>;
  createJob: (input: CreateJarvisJobInput) => Promise<JarvisJobRecord | null>;
  toggleJob: (id: number, enabled: boolean) => Promise<void>;
  removeJob: (id: number) => Promise<void>;
  runJobNow: (id: number) => Promise<JarvisJobRunRecord | null>;
  updateLocalNodeTags: (
    tags: string[],
    opts?: {
      supportsHeavyTasks?: boolean;
      supportsLocalModels?: boolean;
      supportsWorkers?: boolean;
    }
  ) => Promise<NodeCapabilities | null>;

  setLeftSidebarWidth: (width: number) => void;
  toggleLeftSidebarCollapsed: (collapsed?: boolean) => void;
  setRightPanelWidth: (width: number) => void;
  dropToPeer: (peerId: number, paths: string[]) => Promise<void>;
  refreshMemories: () => Promise<void>;
  rememberMemory: (
    category: string,
    key: string,
    content: string,
    confidence?: number
  ) => Promise<JarvisMemoryRecord | null>;
  forgetMemory: (idOrKey: string) => Promise<void>;
  setAudioFocusOwner: (owner: "main" | "widget") => void;
  setWidgetVisibleState: (visible: boolean) => void;
  setWidgetToggleShortcut: (shortcut: string) => Promise<void>;
  universalAction: UniversalButtonAction;
  universalAppName: string;
  focusModeActive: boolean;
  setFocusModeActiveState: (active: boolean) => void;
  toggleFocusMode: (sourceWindow?: "main" | "widget") => Promise<void>;
  setUniversalButtonConfig: (
    action: UniversalButtonAction,
    appName?: string
  ) => Promise<void>;
  switchWindowFocus: (fromWindow: "main" | "widget") => Promise<void>;
  runUniversalButtonAction: (sourceWindow: "main" | "widget") => Promise<void>;
  syncThreadsFromStorage: () => void;
  syncThreadsFromSqlite: () => Promise<void>;
  regenerateMobileAccessPin: () => Promise<string | null>;
  pushFilesToMobile: (paths: string[]) => Promise<void>;

  pushToast: (toast: Omit<ToastMessage, "id">) => void;
  dismissToast: (id: string) => void;
}

function extractBaseName(fullPath: string): string {
  const trimmed = fullPath.replace(/[\\/]+$/, "");
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || fullPath;
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  return "Произошла неизвестная ошибка";
}

const initialLayout = readStoredLayoutConfig();
const initialWidgetCfg = readStoredWidgetConfig();
const initialUniversalCfg = readUniversalButtonConfig();
const initialThread = createEmptyThread();

function emitCrossWindowEvent(eventName: string, payload?: unknown): void {
  try {
    void import("@tauri-apps/api/event")
      .then(({ emit }) => emit(eventName, payload))
      .catch(() => {});
  } catch {
    // ignore outside Tauri
  }
}

function syncThreadsToSqlite(
  threads: JarvisChatThread[],
  activeThreadId: string
): void {
  try {
    void saveSetting("jarvis_chat_threads", serializeThreadsForSqlite(threads)).catch(() => {});
    void saveSetting("jarvis_active_thread_id", activeThreadId).catch(() => {});
    emitCrossWindowEvent("jarvis-threads-updated", { activeThreadId });
  } catch {
    // ignore SQLite write outside Tauri
  }
}

export const useJarvisStore = create<JarvisState>((set, get) => ({
  deviceInfo: null,
  nodes: [],
  items: [],
  inspections: {},
  selectedNodeId: null,
  selectedItemId: null,
  expandedNodeIds: [],
  searchQuery: "",
  selectedTag: null,
  viewMode: "grid",
  sourceViewMode: "local",
  activeModal: "none",

  drivesDeviceId: null,
  drivesDeviceInitialized: false,
  drivesRoots: [],
  drivesRootPath: "",
  drivesCurrentPath: "",
  drivesParentPath: null,
  drivesSelectedEntryPath: null,
  drivesEntries: [],
  drivesLoadingRoots: false,
  drivesLoadingList: false,
  drivesError: null,
  drivesSearchResults: null,
  drivesSearchTruncated: false,
  drivesSearching: false,

  peers: [],
  activePeerId: null,
  remoteItems: [],
  discoveredPeers: [],
  networkSettings: null,
  activeTransfer: null,

  jarvisMessages: [],
  jarvisThreads: [initialThread],
  activeThreadId: initialThread.id,
  jarvisPanelMode: "dock",
  jarvisThinking: false,
  jarvisLiveVoice: "Charon",
  assistantName: "Джарвис Ассистент",
  assistantMode: "core",
  activeToolName: null,
  pendingVisionCapture: null,
  pendingFileAttachment: null,
  activeNotepadPath: null,
  visionCapturing: false,
  visionAutoAnalyze: false,
  wakeWordEnabled: readStoredWakeWordEnabled(true),
  wakeWordPhrase: "Привет Джарвис",
  wakeIdleTimeoutSec: 18,
  liveAutoStart: false,
  startupGreetingEnabled: true,
  startupGreetingText: DEFAULT_STARTUP_GREETING_TEXT,

  hardwareStats: null,
  localTelemetryHistory: { cpu: [], ram: [], gpu: [] },
  peerTelemetry: null,
  peerTelemetryHistory: { cpu: [], ram: [], gpu: [], latency: [] },
  accessProfiles: [],
  pendingFileEdit: null,
  pendingFileEditResolver: null,
  pendingActionConfirmation: null,
  pendingActionConfirmationResolver: null,
  mainView: "explorer",
  projects: [],
  skills: [],
  pendingSkillProposal: null,
  localNodeCapabilities: null,
  jobs: [],
  jobRuns: [],
  memories: [],
  leftSidebarWidth: initialLayout.leftWidth,
  leftSidebarCollapsed: initialLayout.leftCollapsed,
  rightPanelWidth: initialLayout.rightWidth,
  audioFocusOwner: "main",
  widgetVisible: false,
  widgetToggleShortcut: initialWidgetCfg.toggleShortcut || DEFAULT_WIDGET_SHORTCUT,
  universalAction: initialUniversalCfg.action,
  universalAppName: initialUniversalCfg.appName,
  focusModeActive: false,

  toasts: [],
  isLoading: false,
  isInitialized: false,

  pushToast: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    set((state) => ({
      toasts: [...state.toasts, { ...toast, id }],
    }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 5500);
  },

  dismissToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },

  initialize: async () => {
    if (get().isInitialized || get().isLoading) return;
    set({ isLoading: true });
    try {
      const [deviceInfo] = await Promise.all([
        getDeviceInfo(),
        initDatabase(),
      ]);

      const [
        nodes,
        items,
        peers,
        networkSettings,
        discoveredPeers,
        jarvisMessages,
        hardwareStats,
        peerTelemetry,
        accessProfiles,
        projects,
        skills,
        localNodeCapabilities,
        jobs,
        jobRuns,
        memories,
        savedLiveVoice,
        savedAssistantName,
        savedAssistantMode,
        savedVisionAutoAnalyze,
        savedWakeEnabled,
        savedWakePhrase,
        savedWakeTimeout,
        savedLiveAutoStart,
        savedStartupGreetingEnabled,
        savedStartupGreetingText,
        savedChatThreads,
        savedActiveThreadId,
        savedWidgetShortcut,
        savedUniversalAction,
        savedUniversalApp,
        initialAudioOwner,
        initialWidgetVisible,
      ] = await Promise.all([
        fetchAllNodes(),
        fetchAllItems(),
        fetchAllPeers(),
        getNetworkSettings(),
        listDiscoveredPeers(),
        fetchJarvisMessages(),
        getHardwareStats().catch(() => null),
        getPeerTelemetry().catch(() => null),
        listAccessProfiles().catch(() => []),
        listProjects().catch(() => []),
        listJarvisSkills().catch(() => []),
        getLocalNodeCapabilities().catch(() => null),
        listJarvisJobs().catch(() => []),
        listJarvisJobRuns(undefined, 20).catch(() => []),
        memoryList(null, 80).catch(() => []),
        getSetting("gemini_live_voice").catch(() => null),
        getSetting("jarvis_assistant_name").catch(() => null),
        getSetting("jarvis_assistant_mode").catch(() => null),
        getSetting("jarvis_vision_auto_analyze").catch(() => null),
        getSetting("jarvis_wake_word_enabled").catch(() => null),
        getSetting("jarvis_wake_word_phrase").catch(() => null),
        getSetting("jarvis_wake_idle_timeout_sec").catch(() => null),
        getSetting("jarvis_live_auto_start").catch(() => null),
        getSetting("jarvis_startup_greeting_enabled").catch(() => null),
        getSetting("jarvis_startup_greeting_text").catch(() => null),
        getSetting("jarvis_chat_threads").catch(() => null),
        getSetting("jarvis_active_thread_id").catch(() => null),
        getSetting("jarvis_widget_shortcut").catch(() => null),
        getSetting("jarvis_universal_action").catch(() => null),
        getSetting("jarvis_universal_app").catch(() => null),
        getAudioFocusOwner().catch(() => "main"),
        isWidgetVisible().catch(() => false),
      ]);

      let resolvedProjects = projects;
      if (resolvedProjects.length === 0) {
        const seededFlag = await getSetting("hq_default_missions_seeded_v1").catch(
          () => null
        );
        if (seededFlag !== "true") {
          for (const mission of DEFAULT_HQ_MISSIONS) {
            try {
              await upsertProject(mission);
            } catch {
              // ignore outside Tauri
            }
          }
          await saveSetting("hq_default_missions_seeded_v1", "true").catch(
            () => {}
          );
          resolvedProjects = await listProjects().catch(() => []);
        }
      }

      const firstSubsection = nodes.find((n) => n.parent_id !== null);
      const initialSelected = firstSubsection?.id ?? nodes[0]?.id ?? null;

      const initialPeerId = peers[0]?.id ?? null;
      const remoteItems =
        initialPeerId !== null
          ? await fetchRemoteCachedItems(initialPeerId)
          : [];

      const rawMode = (savedAssistantMode ?? "").trim().toLowerCase();
      const assistantMode: AssistantPersonaMode =
        rawMode === "dev" || rawMode === "ops" || rawMode === "voice"
          ? rawMode
          : "core";

      const resolvedAssistantName = savedAssistantName?.trim() || "Джарвис Ассистент";
      const startupGreetingEnabled =
        savedStartupGreetingEnabled !== null
          ? savedStartupGreetingEnabled !== "false"
          : true;
      const startupGreetingText =
        savedStartupGreetingText?.trim() || DEFAULT_STARTUP_GREETING_TEXT;
      // On every cold start, if startup greeting is enabled, force voice/wake-word mode ready even if muted in previous session.
      const wakeWordEnabled = startupGreetingEnabled
        ? true
        : savedWakeEnabled !== null
        ? savedWakeEnabled !== "false"
        : readStoredWakeWordEnabled(true);
      writeStoredWakeWordEnabled(wakeWordEnabled);
      const wakeWordPhrase =
        savedWakePhrase?.trim() || deriveDefaultWakePhrase(resolvedAssistantName);
      const wakeIdleTimeoutSec = normalizeWakeIdleTimeoutSec(savedWakeTimeout);
      const liveAutoStart = savedLiveAutoStart === "true";

      const threadState = loadOrMigrateJarvisThreads(
        jarvisMessages,
        savedChatThreads,
        savedActiveThreadId
      );
      syncThreadsToSqlite(threadState.threads, threadState.activeThreadId);

      set({
        deviceInfo,
        nodes,
        items,
        peers,
        activePeerId: initialPeerId,
        remoteItems,
        discoveredPeers,
        networkSettings,
        jarvisMessages: threadState.activeMessages,
        jarvisThreads: threadState.threads,
        activeThreadId: threadState.activeThreadId,
        hardwareStats,
        localTelemetryHistory: hardwareStats
          ? {
              cpu: [Math.round(hardwareStats.cpuPercent)],
              ram: [
                hardwareStats.ramTotalGb > 0
                  ? Math.round((hardwareStats.ramUsedGb / hardwareStats.ramTotalGb) * 100)
                  : 0,
              ],
              gpu:
                hardwareStats.gpuPercent != null
                  ? [Math.round(hardwareStats.gpuPercent)]
                  : [],
            }
          : { cpu: [], ram: [], gpu: [] },
        peerTelemetry,
        peerTelemetryHistory: peerTelemetry?.stats
          ? {
              cpu: [Math.round(peerTelemetry.stats.cpuPercent)],
              ram: [
                peerTelemetry.stats.ramTotalGb > 0
                  ? Math.round(
                      (peerTelemetry.stats.ramUsedGb / peerTelemetry.stats.ramTotalGb) * 100
                    )
                  : 0,
              ],
              gpu:
                peerTelemetry.stats.gpuPercent != null
                  ? [Math.round(peerTelemetry.stats.gpuPercent)]
                  : [],
              latency: peerTelemetry.latencyMs != null ? [peerTelemetry.latencyMs] : [],
            }
          : { cpu: [], ram: [], gpu: [], latency: [] },
        accessProfiles,
        projects: resolvedProjects,
        skills,
        localNodeCapabilities,
        jobs,
        jobRuns,
        memories,
        jarvisLiveVoice: savedLiveVoice?.trim() || "Charon",
        assistantName: resolvedAssistantName,
        assistantMode,
        visionAutoAnalyze: savedVisionAutoAnalyze === "true",
        wakeWordEnabled,
        wakeWordPhrase,
        wakeIdleTimeoutSec,
        liveAutoStart,
        startupGreetingEnabled,
        startupGreetingText,
        audioFocusOwner: initialAudioOwner === "widget" ? "widget" : "main",
        widgetVisible: Boolean(initialWidgetVisible),
        widgetToggleShortcut: normalizeWidgetShortcut(
          savedWidgetShortcut ?? initialWidgetCfg.toggleShortcut
        ),
        universalAction: normalizeUniversalAction(
          savedUniversalAction ?? initialUniversalCfg.action
        ),
        universalAppName:
          (savedUniversalApp ?? initialUniversalCfg.appName).trim() || "Google Chrome",
        expandedNodeIds: [],
        selectedNodeId: initialSelected,
        isInitialized: true,
        isLoading: false,
      });

      const uniquePaths = Array.from(new Set(items.map((i) => i.physical_path)));
      if (uniquePaths.length > 0) {
        void get().refreshPathInspections(uniquePaths);
      }

      if (initialPeerId !== null) {
        void syncPeer(initialPeerId)
          .then(() => get().refreshPeersAndCache())
          .catch(() => get().refreshPeersAndCache());
      }
    } catch (err) {
      set({ isLoading: false });
      get().pushToast({
        type: "error",
        title: "Ошибка инициализации",
        description: extractErrorMessage(err),
      });
    }
  },

  selectNode: (nodeId) => {
    set({ selectedNodeId: nodeId, selectedTag: null, selectedItemId: null });
  },

  selectItem: (itemId) => set({ selectedItemId: itemId }),

  toggleExpandNode: (nodeId) => {
    set((state) => {
      const exists = state.expandedNodeIds.includes(nodeId);
      return {
        expandedNodeIds: exists
          ? state.expandedNodeIds.filter((id) => id !== nodeId)
          : [...state.expandedNodeIds, nodeId],
      };
    });
  },

  expandNode: (nodeId) => {
    set((state) =>
      state.expandedNodeIds.includes(nodeId)
        ? state
        : { expandedNodeIds: [...state.expandedNodeIds, nodeId] }
    );
  },

  setSearchQuery: (query) => set({ searchQuery: query }),
  setSelectedTag: (tag) => set({ selectedTag: tag }),
  setViewMode: (mode) => set({ viewMode: mode }),
  setSourceViewMode: (mode) => set({ sourceViewMode: mode }),
  setActiveModal: (modal) => set({ activeModal: modal }),

  selectDriveEntry: (path) => set({ drivesSelectedEntryPath: path }),

  clearDrivesSearch: () =>
    set({ drivesSearchResults: null, drivesSearchTruncated: false }),

  openDrivesDirectory: async (targetPath, deviceIdOverride) => {
    const deviceId =
      deviceIdOverride !== undefined ? deviceIdOverride : get().drivesDeviceId;
    set({
      drivesLoadingList: true,
      drivesError: null,
      drivesSearchResults: null,
      drivesSelectedEntryPath: null,
    });
    try {
      const res = await remoteFsList(targetPath, deviceId);
      set({
        drivesCurrentPath: res.currentPath,
        drivesParentPath: res.parentPath ?? null,
        drivesRootPath: res.rootPath,
        drivesEntries: res.entries,
        drivesLoadingList: false,
      });
      return res;
    } catch (err) {
      set({
        drivesError: extractErrorMessage(err),
        drivesEntries: [],
        drivesLoadingList: false,
      });
      return null;
    }
  },

  loadDrivesRoots: async (deviceId) => {
    set({
      drivesDeviceId: deviceId,
      drivesDeviceInitialized: true,
      drivesLoadingRoots: true,
      drivesError: null,
      drivesSearchResults: null,
      drivesEntries: [],
      drivesCurrentPath: "",
      drivesParentPath: null,
      drivesSelectedEntryPath: null,
    });
    try {
      const roots = await remoteFsRoots(deviceId);
      set({ drivesRoots: roots, drivesLoadingRoots: false });
      if (roots.length > 0) {
        set({ drivesRootPath: roots[0].path });
        await get().openDrivesDirectory(roots[0].path, deviceId);
      } else {
        set({ drivesRootPath: "" });
      }
      return roots;
    } catch (err) {
      set({
        drivesRoots: [],
        drivesRootPath: "",
        drivesError: extractErrorMessage(err),
        drivesLoadingRoots: false,
      });
      return [];
    }
  },

  setDrivesDevice: async (deviceId) => {
    await get().loadDrivesRoots(deviceId);
  },

  searchDrives: async (query, deviceIdOverride, rootPathOverride) => {
    const clean = query.trim();
    if (!clean) {
      set({ drivesSearchResults: null, drivesSearchTruncated: false });
      return null;
    }
    const deviceId =
      deviceIdOverride !== undefined ? deviceIdOverride : get().drivesDeviceId;
    const rootPath =
      rootPathOverride !== undefined
        ? rootPathOverride
        : get().drivesRootPath || null;

    set({ drivesSearching: true, drivesError: null });
    try {
      const res = await remoteFsSearch(clean, deviceId, rootPath, 80);
      set({
        drivesSearchResults: res.results,
        drivesSearchTruncated: res.truncated,
        drivesSearching: false,
      });
      return res;
    } catch (err) {
      set({
        drivesError: extractErrorMessage(err),
        drivesSearching: false,
      });
      return null;
    }
  },

  navigateDrives: async ({ path, rootPath, deviceId }) => {
    const targetDeviceId =
      deviceId !== undefined ? deviceId : get().drivesDeviceId;

    set({
      mainView: "explorer",
      sourceViewMode: "drives",
      activeModal: "none",
      drivesDeviceId: targetDeviceId,
      drivesDeviceInitialized: true,
      drivesError: null,
      drivesSearchResults: null,
      drivesSelectedEntryPath: null,
    });

    let roots = get().drivesRoots;
    if (deviceId !== undefined || roots.length === 0) {
      set({ drivesLoadingRoots: true });
      try {
        roots = await remoteFsRoots(targetDeviceId);
        set({ drivesRoots: roots, drivesLoadingRoots: false });
      } catch (err) {
        const msg = extractErrorMessage(err);
        set({
          drivesRoots: [],
          drivesError: msg,
          drivesLoadingRoots: false,
        });
        throw new Error(msg);
      }
    }

    const desiredPath =
      path?.trim() || rootPath?.trim() || roots[0]?.path || "";
    if (!desiredPath) {
      return {
        deviceId: targetDeviceId,
        rootPath: "",
        currentPath: "",
        entriesCount: 0,
      };
    }

    set({ drivesLoadingList: true });
    try {
      const listed = await remoteFsList(desiredPath, targetDeviceId);
      set({
        drivesRootPath: listed.rootPath,
        drivesCurrentPath: listed.currentPath,
        drivesParentPath: listed.parentPath ?? null,
        drivesEntries: listed.entries,
        drivesLoadingList: false,
      });
      return {
        deviceId: targetDeviceId,
        rootPath: listed.rootPath,
        currentPath: listed.currentPath,
        entriesCount: listed.entries.length,
      };
    } catch (err) {
      const msg = extractErrorMessage(err);
      set({
        drivesError: msg,
        drivesEntries: [],
        drivesLoadingList: false,
      });
      throw new Error(msg);
    }
  },

  addNode: async (parentId, title, icon = "folder") => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      get().pushToast({
        type: "warning",
        title: "Пустое название",
        description: "Введите название раздела.",
      });
      return null;
    }

    try {
      const newId = await createNode(parentId, cleanTitle, icon);
      const nodes = await fetchAllNodes();
      set((state) => ({
        nodes,
        selectedNodeId: newId,
        expandedNodeIds:
          parentId !== null && !state.expandedNodeIds.includes(parentId)
            ? [...state.expandedNodeIds, parentId]
            : state.expandedNodeIds,
      }));
      void notifyPeersTreeChanged();
      get().pushToast({
        type: "success",
        title: parentId === null ? "Раздел создан" : "Подраздел создан",
        description: cleanTitle,
      });
      return newId;
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось создать раздел",
        description: extractErrorMessage(err),
      });
      return null;
    }
  },

  renameNodeById: async (id, title) => {
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    try {
      await renameNode(id, cleanTitle);
      const nodes = await fetchAllNodes();
      set({ nodes });
      void notifyPeersTreeChanged();
      get().pushToast({
        type: "success",
        title: "Раздел переименован",
        description: cleanTitle,
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка переименования",
        description: extractErrorMessage(err),
      });
    }
  },

  removeNodeById: async (id) => {
    try {
      await deleteNode(id);
      const [nodes, items] = await Promise.all([
        fetchAllNodes(),
        fetchAllItems(),
      ]);
      set((state) => {
        const stillExists = nodes.some((n) => n.id === state.selectedNodeId);
        return {
          nodes,
          items,
          selectedNodeId: stillExists
            ? state.selectedNodeId
            : nodes[0]?.id ?? null,
        };
      });
      void notifyPeersTreeChanged();
      get().pushToast({
        type: "info",
        title: "Раздел удалён",
        description: "Привязанные файлы на диске не затронуты.",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка удаления раздела",
        description: extractErrorMessage(err),
      });
    }
  },

  attachPaths: async (paths, targetNodeId) => {
    const nodeId = targetNodeId ?? get().selectedNodeId;
    if (nodeId === null) {
      get().pushToast({
        type: "warning",
        title: "Выберите раздел",
        description: "Сначала выберите раздел или подраздел в дереве слева.",
      });
      return;
    }

    const deviceName = get().deviceInfo?.hostname ?? "Local-Device";
    let addedCount = 0;
    let skippedCount = 0;

    for (const rawPath of paths) {
      const physicalPath = rawPath.trim();
      if (!physicalPath) continue;

      try {
        const inspection = await inspectPath(physicalPath);
        const itemType: ItemType =
          inspection.itemType === "folder" ? "folder" : "file";
        const name = extractBaseName(physicalPath);

        await insertItem({
          node_id: nodeId,
          name,
          physical_path: physicalPath,
          item_type: itemType,
          device_name: deviceName,
        });

        set((state) => ({
          inspections: {
            ...state.inspections,
            [physicalPath]: inspection,
          },
        }));
        addedCount++;
      } catch (err) {
        const msg = extractErrorMessage(err);
        if (msg.includes("уже привязан")) {
          skippedCount++;
        } else {
          get().pushToast({
            type: "error",
            title: "Ошибка привязки пути",
            description: msg,
          });
        }
      }
    }

    const items = await fetchAllItems();
    set({ items });
    if (addedCount > 0) {
      void notifyPeersTreeChanged();
    }

    if (addedCount > 0) {
      get().pushToast({
        type: "success",
        title:
          addedCount === 1
            ? "Элемент добавлен"
            : `Добавлено элементов: ${addedCount}`,
        description:
          skippedCount > 0 ? `Пропущено дубликатов: ${skippedCount}` : undefined,
      });
    } else if (skippedCount > 0) {
      get().pushToast({
        type: "warning",
        title: "Уже в разделе",
        description: "Выбранные элементы уже привязаны к текущему разделу.",
      });
    }
  },

  updateItemDetails: async (id, tags, notes, isPinned) => {
    try {
      await updateItemMeta(id, tags, notes, isPinned);
      const items = await fetchAllItems();
      set({ items });
      void notifyPeersTreeChanged();
      get().pushToast({
        type: "success",
        title: "Изменения сохранены",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось обновить элемент",
        description: extractErrorMessage(err),
      });
    }
  },

  unlinkItemById: async (id) => {
    try {
      await deleteItem(id);
      const items = await fetchAllItems();
      set({ items });
      void notifyPeersTreeChanged();
      get().pushToast({
        type: "info",
        title: "Элемент откреплён",
        description: "Файл или папка на диске сохранены.",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось открепить элемент",
        description: extractErrorMessage(err),
      });
    }
  },

  refreshLocalItems: async () => {
    try {
      const items = await fetchAllItems();
      set({ items });
      const uniquePaths = Array.from(new Set(items.map((i) => i.physical_path)));
      if (uniquePaths.length > 0) {
        void get().refreshPathInspections(uniquePaths);
      }
    } catch {
      // ignore background refresh error
    }
  },

  refreshPathInspections: async (paths) => {
    const targetPaths =
      paths ?? Array.from(new Set(get().items.map((item) => item.physical_path)));
    if (targetPaths.length === 0) return;

    const results = await Promise.allSettled(
      targetPaths.map((p) => inspectPath(p))
    );

    const nextInspections: Record<string, PathInspection> = {
      ...get().inspections,
    };

    for (const res of results) {
      if (res.status === "fulfilled") {
        nextInspections[res.value.path] = res.value;
      }
    }

    set({ inspections: nextInspections });
  },

  selectPeer: async (peerId) => {
    set({ activePeerId: peerId });
    if (peerId === null) {
      set({ remoteItems: [] });
      return;
    }
    const remoteItems = await fetchRemoteCachedItems(peerId);
    set({ remoteItems });
  },

  refreshPeersAndCache: async () => {
    try {
      const peers = await fetchAllPeers();
      const currentActive = get().activePeerId;
      const nextActive =
        currentActive !== null && peers.some((p) => p.id === currentActive)
          ? currentActive
          : peers[0]?.id ?? null;

      const remoteItems =
        nextActive !== null ? await fetchRemoteCachedItems(nextActive) : [];

      set({
        peers,
        activePeerId: nextActive,
        remoteItems,
      });
    } catch {
      // ignore
    }
  },

  refreshDiscoveredPeers: async () => {
    try {
      const discoveredPeers = await listDiscoveredPeers();
      set({ discoveredPeers });
    } catch {
      // ignore
    }
  },

  upsertDiscoveredPeer: (peer) => {
    set((state) => {
      const filtered = state.discoveredPeers.filter(
        (p) => !(p.ip === peer.ip && p.port === peer.port)
      );
      return { discoveredPeers: [peer, ...filtered] };
    });
  },

  connectPeer: async (ip, port, pairingSecret, macAddress) => {
    try {
      const peer = await connectPeerManual(ip, port, pairingSecret, macAddress);
      const peers = await fetchAllPeers();
      const remoteItems = await fetchRemoteCachedItems(peer.id);
      set({
        peers,
        activePeerId: peer.id,
        remoteItems,
      });
      get().pushToast({
        type: "success",
        title: `Подключено: ${peer.device_name}`,
        description: `${peer.last_ip}:${peer.port} • Кэш синхронизирован`,
      });
      return peer;
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось подключиться к устройству",
        description: extractErrorMessage(err),
      });
      return null;
    }
  },

  syncActivePeer: async (peerId) => {
    const targetId = peerId ?? get().activePeerId;
    if (targetId === null) return;
    try {
      const updated = await syncPeer(targetId);
      await get().refreshPeersAndCache();
      get().pushToast({
        type: "success",
        title: `Синхронизировано: ${updated.device_name}`,
        description: "Кэш структуры удалённого ПК обновлён.",
      });
    } catch (err) {
      await get().refreshPeersAndCache();
      get().pushToast({
        type: "warning",
        title: "Устройство Offline",
        description: extractErrorMessage(err),
      });
    }
  },

  removePeerById: async (peerId) => {
    try {
      await deletePeer(peerId);
      await get().refreshPeersAndCache();
      get().pushToast({
        type: "info",
        title: "Устройство удалено из сети",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка удаления устройства",
        description: extractErrorMessage(err),
      });
    }
  },

  savePeerMac: async (peerId, macAddress) => {
    try {
      await updatePeerMac(peerId, macAddress);
      await get().refreshPeersAndCache();
      get().pushToast({
        type: "success",
        title: "MAC-адрес обновлён",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Некорректный MAC-адрес",
        description: extractErrorMessage(err),
      });
    }
  },

  wakeActivePeer: async (peerId) => {
    const targetId = peerId ?? get().activePeerId;
    if (targetId === null) return;
    try {
      const msg = await wakePeer(targetId);
      get().pushToast({
        type: "success",
        title: "Wake-on-LAN",
        description: msg,
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка Wake-on-LAN",
        description: extractErrorMessage(err),
      });
    }
  },

  runPeerSessionAction: async (peerId, action, durationMinutes = null) => {
    try {
      const res = await controlPeerSession(peerId, action, durationMinutes, "Kids");
      get().pushToast({
        type: "success",
        title: "Команда сессии выполнена",
        description: res.message,
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка управления сессией",
        description: extractErrorMessage(err),
      });
    }
  },

  refreshHardwareStats: async () => {
    try {
      const hardwareStats = await getHardwareStats();
      set((state) => {
        const pushRing = (arr: number[], next: number, max = 24) =>
          [...arr, next].slice(-max);
        const ramPct =
          hardwareStats.ramTotalGb > 0
            ? Math.round(
                (hardwareStats.ramUsedGb / hardwareStats.ramTotalGb) * 100
              )
            : 0;
        return {
          hardwareStats,
          localTelemetryHistory: {
            cpu: pushRing(
              state.localTelemetryHistory.cpu,
              Math.round(hardwareStats.cpuPercent)
            ),
            ram: pushRing(state.localTelemetryHistory.ram, ramPct),
            gpu:
              hardwareStats.gpuPercent != null
                ? pushRing(
                    state.localTelemetryHistory.gpu,
                    Math.round(hardwareStats.gpuPercent)
                  )
                : state.localTelemetryHistory.gpu,
          },
        };
      });
    } catch {
      // ignore outside Tauri
    }
  },

  refreshPeerTelemetry: async (peerId) => {
    try {
      const targetId = peerId ?? get().activePeerId;
      const peerTelemetry = await getPeerTelemetry(targetId);
      set((state) => {
        if (!peerTelemetry?.stats) {
          return { peerTelemetry };
        }
        const pushRing = (arr: number[], next: number, max = 24) =>
          [...arr, next].slice(-max);
        const st = peerTelemetry.stats;
        const ramPct =
          st.ramTotalGb > 0
            ? Math.round((st.ramUsedGb / st.ramTotalGb) * 100)
            : 0;
        return {
          peerTelemetry,
          peerTelemetryHistory: {
            cpu: pushRing(
              state.peerTelemetryHistory.cpu,
              Math.round(st.cpuPercent)
            ),
            ram: pushRing(state.peerTelemetryHistory.ram, ramPct),
            gpu:
              st.gpuPercent != null
                ? pushRing(
                    state.peerTelemetryHistory.gpu,
                    Math.round(st.gpuPercent)
                  )
                : state.peerTelemetryHistory.gpu,
            latency:
              peerTelemetry.latencyMs != null
                ? pushRing(
                    state.peerTelemetryHistory.latency ?? [],
                    peerTelemetry.latencyMs
                  )
                : state.peerTelemetryHistory.latency,
          },
        };
      });
    } catch {
      // ignore outside Tauri
    }
  },

  killProcessByPid: async (pid) => {
    try {
      const msg = await killLocalProcess(pid);
      get().pushToast({
        type: "success",
        title: "Процесс завершён",
        description: msg,
      });
      await get().refreshHardwareStats();
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось завершить процесс",
        description: extractErrorMessage(err),
      });
    }
  },

  refreshAccessProfiles: async () => {
    try {
      const accessProfiles = await listAccessProfiles();
      set({ accessProfiles });
    } catch {
      // ignore
    }
  },

  saveNetworkSettings: async (pairingSecret, defaultTransferDir, allowedRemoteRoots) => {
    try {
      const updated = await updateNetworkSettings(
        pairingSecret,
        defaultTransferDir,
        allowedRemoteRoots
      );
      set({ networkSettings: updated });
      get().pushToast({
        type: "success",
        title: "Настройки сети сохранены",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка сохранения настроек",
        description: extractErrorMessage(err),
      });
    }
  },

  sendClipboard: async (peerId) => {
    try {
      const chars = await sendClipboardToPeer(peerId);
      const target = get().peers.find((p) => p.id === peerId);
      get().pushToast({
        type: "success",
        title: "Буфер обмена отправлен",
        description: `${target?.device_name ?? "Второй ПК"} (${chars} симв.)`,
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось отправить буфер обмена",
        description: extractErrorMessage(err),
      });
    }
  },

  setActiveTransfer: (evt) => set({ activeTransfer: evt }),

  setJarvisPanelMode: (mode) => set({ jarvisPanelMode: mode }),

  toggleJarvisFullscreen: () =>
    set((state) => ({
      jarvisPanelMode:
        state.jarvisPanelMode === "fullscreen" ? "dock" : "fullscreen",
    })),

  sendJarvisPrompt: async (text, explicitAttachment) => {
    const pendingCapture = get().pendingVisionCapture;
    const pendingFile = get().pendingFileAttachment;
    const attachment: JarvisMessageAttachment | null =
      explicitAttachment !== undefined
        ? explicitAttachment
        : pendingCapture
        ? {
            kind: "image",
            mimeType: pendingCapture.mimeType,
            base64: pendingCapture.base64,
            width: pendingCapture.width,
            height: pendingCapture.height,
            mode: pendingCapture.mode,
            capturedAt: pendingCapture.capturedAt,
          }
        : pendingFile
        ? {
            kind: pendingFile.kind === "image" ? "image" : "file",
            mimeType: pendingFile.mimeType,
            base64: pendingFile.base64 ?? undefined,
            name: pendingFile.name,
            path: pendingFile.path,
            sizeBytes: pendingFile.sizeBytes,
            textContent: pendingFile.textContent ?? undefined,
            extension: pendingFile.extension,
            truncated: pendingFile.truncated,
          }
        : null;

    const clean =
      text.trim() ||
      (pendingCapture
        ? "Проанализируй прикреплённый скриншот экрана."
        : pendingFile
        ? `Изучи прикреплённый файл «${pendingFile.name}» и дай подробный разбор.`
        : "");
    if (!clean || get().jarvisThinking) return null;

    set({
      jarvisThinking: true,
      pendingVisionCapture: null,
      pendingFileAttachment: null,
    });
    try {
      const historyBefore = get().jarvisMessages;
      const userNext = appendMessageToThreads(
        get().jarvisThreads,
        get().activeThreadId,
        {
          role: "user",
          content: clean,
          toolCalls: [],
          attachment,
        }
      );
      set({
        jarvisThreads: userNext.threads,
        activeThreadId: userNext.activeThreadId,
        jarvisMessages: userNext.activeMessages,
      });
      syncThreadsToSqlite(userNext.threads, userNext.activeThreadId);
      void insertJarvisMessage("user", clean, [], attachment).catch(() => {});

      const result = await runJarvisAgentTurn(clean, historyBefore, attachment);
      const assistantNext = appendMessageToThreads(
        get().jarvisThreads,
        get().activeThreadId,
        {
          role: "assistant",
          content: result.replyText,
          toolCalls: result.toolCalls,
        }
      );
      set({
        jarvisThreads: assistantNext.threads,
        activeThreadId: assistantNext.activeThreadId,
        jarvisMessages: assistantNext.activeMessages,
        jarvisThinking: false,
      });
      syncThreadsToSqlite(assistantNext.threads, assistantNext.activeThreadId);
      void insertJarvisMessage("assistant", result.replyText, result.toolCalls).catch(() => {});
      return result.replyText;
    } catch (err) {
      set({ jarvisThinking: false });
      get().pushToast({
        type: "error",
        title: "Ошибка Джарвиса",
        description: extractErrorMessage(err),
      });
      return null;
    }
  },

  setJarvisLiveVoice: (voice) => {
    set({ jarvisLiveVoice: voice.trim() || "Charon" });
  },

  setAssistantName: async (name) => {
    const prevName = get().assistantName;
    const prevDefaultPhrase = deriveDefaultWakePhrase(prevName);
    const clean = name.trim() || "Джарвис Ассистент";
    const nextDefaultPhrase = deriveDefaultWakePhrase(clean);
    const shouldSyncPhrase =
      !get().wakeWordPhrase.trim() ||
      get().wakeWordPhrase.trim() === prevDefaultPhrase;

    set({
      assistantName: clean,
      ...(shouldSyncPhrase ? { wakeWordPhrase: nextDefaultPhrase } : {}),
    });
    try {
      await saveSetting("jarvis_assistant_name", clean);
      if (shouldSyncPhrase) {
        await saveSetting("jarvis_wake_word_phrase", nextDefaultPhrase);
      }
    } catch {
      // ignore setting write outside Tauri
    }
  },

  setAssistantMode: async (mode) => {
    set({ assistantMode: mode });
    try {
      await saveSetting("jarvis_assistant_mode", mode);
    } catch {
      // ignore setting write outside Tauri
    }
  },

  setActiveToolName: (toolName) => set({ activeToolName: toolName }),

  setPendingVisionCapture: (capture) => set({ pendingVisionCapture: capture }),

  setPendingFileAttachment: (file) => set({ pendingFileAttachment: file }),

  openNotepad: (path) => set({ activeNotepadPath: path }),

  closeNotepad: () => set({ activeNotepadPath: null }),

  setVisionAutoAnalyze: async (enabled) => {
    set({ visionAutoAnalyze: enabled });
    try {
      await saveSetting("jarvis_vision_auto_analyze", enabled ? "true" : "false");
    } catch {
      // ignore
    }
  },

  setWakeWordEnabled: async (enabled) => {
    set({ wakeWordEnabled: enabled });
    writeStoredWakeWordEnabled(enabled);
    try {
      await saveSetting("jarvis_wake_word_enabled", enabled ? "true" : "false");
    } catch {
      // ignore setting write outside Tauri
    }
  },

  setSessionWakeWordEnabled: (enabled) => {
    set({ wakeWordEnabled: enabled });
  },

  setWakeWordPhrase: async (phrase) => {
    const clean = phrase.trim() || deriveDefaultWakePhrase(get().assistantName);
    set({ wakeWordPhrase: clean });
    try {
      await saveSetting("jarvis_wake_word_phrase", clean);
    } catch {
      // ignore setting write outside Tauri
    }
  },

  setWakeIdleTimeoutSec: async (seconds) => {
    const normalized = normalizeWakeIdleTimeoutSec(seconds);
    set({ wakeIdleTimeoutSec: normalized });
    try {
      await saveSetting("jarvis_wake_idle_timeout_sec", String(normalized));
    } catch {
      // ignore setting write outside Tauri
    }
  },

  setLiveAutoStart: async (enabled) => {
    set({ liveAutoStart: enabled });
    try {
      await saveSetting("jarvis_live_auto_start", enabled ? "true" : "false");
    } catch {
      // ignore setting write outside Tauri
    }
  },

  setStartupGreeting: async (opts) => {
    const cur = get();
    const nextEnabled =
      opts.enabled !== undefined ? opts.enabled : cur.startupGreetingEnabled;
    const nextText = opts.resetDefault
      ? DEFAULT_STARTUP_GREETING_TEXT
      : opts.text !== undefined
      ? opts.text.trim() || DEFAULT_STARTUP_GREETING_TEXT
      : cur.startupGreetingText;
    set({
      startupGreetingEnabled: nextEnabled,
      startupGreetingText: nextText,
    });
    try {
      await Promise.all([
        saveSetting(
          "jarvis_startup_greeting_enabled",
          nextEnabled ? "true" : "false"
        ),
        saveSetting("jarvis_startup_greeting_text", nextText),
      ]);
    } catch {
      // ignore setting write outside Tauri
    }
    return { enabled: nextEnabled, text: nextText };
  },

  captureVisionScreenshot: async (mode = "screen", options) => {
    if (get().visionCapturing) return null;
    set({ visionCapturing: true });
    try {
      const capture = await captureScreen(mode);
      const shouldOpen = options?.openPanel ?? true;
      set((state) => ({
        pendingVisionCapture: capture,
        visionCapturing: false,
        jarvisPanelMode:
          shouldOpen && state.jarvisPanelMode === "collapsed"
            ? "dock"
            : state.jarvisPanelMode,
      }));

      const shouldAutoAnalyze =
        options?.autoAnalyze !== undefined
          ? options.autoAnalyze
          : get().visionAutoAnalyze;

      if (shouldAutoAnalyze && !get().jarvisThinking) {
        const defaultPrompt =
          mode === "active_window"
            ? "Предметный разбор активного окна: определи, какое это приложение и контекст, разбери содержимое (код, терминал, браузер, документ или ошибку) и предложи конкретные шаги и подсказки по этому окну."
            : "Обзор всего экрана: опиши общую обстановку, какие приложения и окна открыты, есть ли ошибки или предупреждения, какие процессы активны и что требует внимания.";
        void get().sendJarvisPrompt(options?.analysisPrompt?.trim() || defaultPrompt);
      } else {
        get().pushToast({
          type: "info",
          title: "Скриншот готов для анализа",
          description: `${capture.width}×${capture.height} • Введите вопрос или нажмите «Отправить».`,
        });
      }
      return capture;
    } catch (err) {
      set({ visionCapturing: false });
      get().pushToast({
        type: "error",
        title: "Не удалось снять скриншот",
        description: extractErrorMessage(err),
      });
      return null;
    }
  },

  appendJarvisExchange: async (role, content, toolCalls = [], attachment = null) => {
    const clean = content.trim();
    if (!clean) return;
    try {
      const next = appendMessageToThreads(
        get().jarvisThreads,
        get().activeThreadId,
        { role, content: clean, toolCalls, attachment }
      );
      set({
        jarvisThreads: next.threads,
        activeThreadId: next.activeThreadId,
        jarvisMessages: next.activeMessages,
      });
      syncThreadsToSqlite(next.threads, next.activeThreadId);
      void insertJarvisMessage(role, clean, toolCalls, attachment).catch(() => {});
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось сохранить реплику",
        description: extractErrorMessage(err),
      });
    }
  },

  clearJarvisHistory: async () => {
    try {
      const next = clearActiveThreadState(
        get().jarvisThreads,
        get().activeThreadId
      );
      set({
        jarvisThreads: next.threads,
        activeThreadId: next.activeThreadId,
        jarvisMessages: next.activeMessages,
      });
      syncThreadsToSqlite(next.threads, next.activeThreadId);
      void clearJarvisMessages().catch(() => {});
      get().pushToast({
        type: "info",
        title: "Текущий чат очищен",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось очистить чат",
        description: extractErrorMessage(err),
      });
    }
  },

  createNewJarvisChat: () => {
    const next = createNewThreadState(
      get().jarvisThreads,
      get().activeThreadId
    );
    set({
      jarvisThreads: next.threads,
      activeThreadId: next.activeThreadId,
      jarvisMessages: next.activeMessages,
    });
    syncThreadsToSqlite(next.threads, next.activeThreadId);
  },

  switchJarvisThread: (threadId) => {
    const next = switchThreadState(get().jarvisThreads, threadId);
    if (!next) return;
    set({
      jarvisThreads: next.threads,
      activeThreadId: next.activeThreadId,
      jarvisMessages: next.activeMessages,
    });
    syncThreadsToSqlite(next.threads, next.activeThreadId);
  },

  renameJarvisThread: async (threadId, title) => {
    const updated = renameThreadState(get().jarvisThreads, threadId, title);
    if (!updated) return;
    const activeId = get().activeThreadId;
    set({ jarvisThreads: updated });
    try {
      await saveSetting("jarvis_chat_threads", serializeThreadsForSqlite(updated));
      await saveSetting("jarvis_active_thread_id", activeId);
    } catch {
      // ignore setting write outside Tauri
    }
  },

  deleteJarvisThread: (threadId) => {
    const next = deleteThreadState(
      get().jarvisThreads,
      get().activeThreadId,
      threadId
    );
    set({
      jarvisThreads: next.threads,
      activeThreadId: next.activeThreadId,
      jarvisMessages: next.activeMessages,
    });
    syncThreadsToSqlite(next.threads, next.activeThreadId);
  },

  clearAllJarvisThreads: async () => {
    const next = clearAllThreadsState();
    set({
      jarvisThreads: next.threads,
      activeThreadId: next.activeThreadId,
      jarvisMessages: next.activeMessages,
    });
    syncThreadsToSqlite(next.threads, next.activeThreadId);
    void clearJarvisMessages().catch(() => {});
    get().pushToast({
      type: "info",
      title: "Вся история чатов очищена",
    });
  },

  requestFileEditConfirmation: (req) => {
    return get().requestActionConfirmation({
      toolName: "append_or_edit_file",
      title: `Изменение файла (${req.mode === "append" ? "дописать" : "заменить"})`,
      description: `Подтвердите ${req.mode === "append" ? "дозапись в" : "перезапись"} файла «${req.name}».`,
      targetLabel: req.path,
      dangerLevel: req.mode === "replace" ? "danger" : "warning",
      preview: req.content,
    });
  },

  resolveFileEditConfirmation: (confirmed) => {
    get().resolveActionConfirmation(confirmed);
  },

  requestActionConfirmation: (req) => {
    const prev = get().pendingActionConfirmationResolver;
    if (prev) prev(false);

    return new Promise<boolean>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        if (get().pendingActionConfirmationResolver === wrappedResolve) {
          set({
            pendingActionConfirmation: null,
            pendingActionConfirmationResolver: null,
          });
        }
        resolve(false);
      }, 90_000);

      const wrappedResolve = (confirmed: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(confirmed);
      };

      set({
        pendingActionConfirmation: req,
        pendingActionConfirmationResolver: wrappedResolve,
      });
    });
  },

  resolveActionConfirmation: (confirmed) => {
    const resolver = get().pendingActionConfirmationResolver;
    set({
      pendingActionConfirmation: null,
      pendingActionConfirmationResolver: null,
      pendingFileEdit: null,
      pendingFileEditResolver: null,
    });
    if (resolver) {
      resolver(confirmed);
    }
  },

  setMainView: (view) => set({ mainView: view }),

  refreshProjects: async () => {
    try {
      const projects = await listProjects();
      set({ projects });
    } catch {
      // ignore
    }
  },

  saveProject: async (input) => {
    try {
      const saved = await upsertProject(input);
      await get().refreshProjects();
      get().pushToast({
        type: "success",
        title: input.id ? "Миссия обновлена" : "Миссия создана",
        description: saved.title,
      });
      return saved;
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось сохранить проект",
        description: extractErrorMessage(err),
      });
      return null;
    }
  },

  removeProject: async (id) => {
    try {
      await deleteProject(id);
      await get().refreshProjects();
      get().pushToast({
        type: "info",
        title: "Миссия удалена из Штаба",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка удаления проекта",
        description: extractErrorMessage(err),
      });
    }
  },

  toggleTaskInProject: async (projectId, taskId) => {
    try {
      await toggleProjectTask(projectId, taskId);
      await get().refreshProjects();
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка обновления задачи",
        description: extractErrorMessage(err),
      });
    }
  },

  refreshSkills: async () => {
    try {
      const skills = await listJarvisSkills();
      set({ skills });
    } catch {
      // ignore outside Tauri
    }
  },

  saveSkill: async (input) => {
    try {
      const saved = await upsertJarvisSkill(input);
      await get().refreshSkills();
      get().pushToast({
        type: "success",
        title: input.id ? "Навык/правило обновлено" : "Навык/правило сохранено",
        description: saved.title,
      });
      return saved;
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось сохранить навык",
        description: extractErrorMessage(err),
      });
      return null;
    }
  },

  setSkillEnabled: async (id, enabled) => {
    try {
      await toggleJarvisSkill(id, enabled);
      await get().refreshSkills();
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось переключить навык",
        description: extractErrorMessage(err),
      });
    }
  },

  removeSkill: async (id) => {
    try {
      await deleteJarvisSkill(id);
      await get().refreshSkills();
      get().pushToast({
        type: "info",
        title: "Навык удалён из базы",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка удаления навыка",
        description: extractErrorMessage(err),
      });
    }
  },

  proposeSkillSave: ({ title, kind, content, triggerHint = "" }) => {
    const proposal: PendingSkillProposal = {
      id: `skill_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim(),
      kind,
      triggerHint: triggerHint.trim(),
      content: content.trim(),
      createdAt: new Date().toISOString(),
    };
    set({ pendingSkillProposal: proposal });
    return proposal;
  },

  approvePendingSkillProposal: async () => {
    const proposal = get().pendingSkillProposal;
    if (!proposal) return null;
    const saved = await get().saveSkill({
      title: proposal.title,
      kind: proposal.kind,
      triggerHint: proposal.triggerHint,
      content: proposal.content,
      enabled: true,
    });
    if (saved) {
      set({ pendingSkillProposal: null });
    }
    return saved;
  },

  rejectPendingSkillProposal: () => {
    const proposal = get().pendingSkillProposal;
    set({ pendingSkillProposal: null });
    if (proposal) {
      get().pushToast({
        type: "info",
        title: "Предложение отклонено",
        description: `«${proposal.title}» не сохранено в базу.`,
      });
    }
  },

  refreshJobsAndRuns: async () => {
    try {
      const [jobs, jobRuns] = await Promise.all([
        listJarvisJobs(),
        listJarvisJobRuns(undefined, 25),
      ]);
      set({ jobs, jobRuns });
    } catch {
      // ignore outside Tauri
    }
  },

  createJob: async (input) => {
    try {
      const created = await createJarvisJob(input);
      await get().refreshJobsAndRuns();
      get().pushToast({
        type: "success",
        title: "Фоновая задача создана",
        description: `${created.title} (${created.targetNode})`,
      });
      return created;
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось создать задачу",
        description: extractErrorMessage(err),
      });
      return null;
    }
  },

  toggleJob: async (id, enabled) => {
    try {
      await toggleJarvisJob(id, enabled);
      await get().refreshJobsAndRuns();
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка переключения задачи",
        description: extractErrorMessage(err),
      });
    }
  },

  removeJob: async (id) => {
    try {
      await deleteJarvisJob(id);
      await get().refreshJobsAndRuns();
      get().pushToast({
        type: "info",
        title: "Фоновая задача удалена",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка удаления задачи",
        description: extractErrorMessage(err),
      });
    }
  },

  runJobNow: async (id) => {
    try {
      const run = await runJarvisJobNow(id);
      await get().refreshJobsAndRuns();
      get().pushToast({
        type: run.status === "ok" ? "success" : "warning",
        title: `Воркер завершён (${run.targetNode})`,
        description: run.summary,
      });
      return run;
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка запуска задачи",
        description: extractErrorMessage(err),
      });
      return null;
    }
  },

  updateLocalNodeTags: async (tags, opts) => {
    try {
      const updated = await setLocalNodeCapabilities({
        tags,
        supportsHeavyTasks: opts?.supportsHeavyTasks,
        supportsLocalModels: opts?.supportsLocalModels,
        supportsWorkers: opts?.supportsWorkers,
      });
      set({ localNodeCapabilities: updated });
      get().pushToast({
        type: "success",
        title: "Профиль узла обновлён",
        description: updated.tags.join(", "),
      });
      return updated;
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось обновить профиль узла",
        description: extractErrorMessage(err),
      });
      return null;
    }
  },

  setLeftSidebarWidth: (width) => {
    const vw = typeof window !== "undefined" ? window.innerWidth : 1440;
    const clamped = clampLeftWidth(width, vw);
    set((state) => {
      writeStoredLayoutConfig({
        leftWidth: clamped,
        leftCollapsed: state.leftSidebarCollapsed,
        rightWidth: state.rightPanelWidth,
      });
      return { leftSidebarWidth: clamped };
    });
  },

  toggleLeftSidebarCollapsed: (collapsed) => {
    set((state) => {
      const nextCollapsed =
        collapsed !== undefined ? collapsed : !state.leftSidebarCollapsed;
      writeStoredLayoutConfig({
        leftWidth: state.leftSidebarWidth,
        leftCollapsed: nextCollapsed,
        rightWidth: state.rightPanelWidth,
      });
      return { leftSidebarCollapsed: nextCollapsed };
    });
  },

  setRightPanelWidth: (width) => {
    const vw = typeof window !== "undefined" ? window.innerWidth : 1440;
    const clamped = clampRightWidth(width, vw);
    set((state) => {
      writeStoredLayoutConfig({
        leftWidth: state.leftSidebarWidth,
        leftCollapsed: state.leftSidebarCollapsed,
        rightWidth: clamped,
      });
      return { rightPanelWidth: clamped };
    });
  },

  dropToPeer: async (peerId, paths) => {
    if (paths.length === 0) return;
    const peer = get().peers.find((p) => p.id === peerId);
    const peerName = peer?.device_name ?? `Узел #${peerId}`;
    try {
      const res = await dropPathsToPeer(peerId, paths);
      get().pushToast({
        type: "success",
        title: `Отправлено на ${peerName} (JarvisDrop)`,
        description: `${res.filesTransferred} файл(ов) → ${res.targetDir}`,
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: `Не удалось отправить на ${peerName}`,
        description: extractErrorMessage(err),
      });
    } finally {
      set({ activeTransfer: null });
    }
  },

  refreshMemories: async () => {
    try {
      const memories = await memoryList(null, 80);
      set({ memories });
    } catch {
      // ignore outside Tauri
    }
  },

  rememberMemory: async (category, key, content, confidence = 1.0) => {
    try {
      const saved = await memoryRemember(category, key, content, confidence);
      await get().refreshMemories();
      emitCrossWindowEvent("jarvis-memories-updated");
      return saved;
    } catch {
      return null;
    }
  },

  forgetMemory: async (idOrKey) => {
    try {
      await memoryForget(idOrKey);
      await get().refreshMemories();
      emitCrossWindowEvent("jarvis-memories-updated");
    } catch {
      // ignore
    }
  },

  setAudioFocusOwner: (owner) => {
    set({ audioFocusOwner: owner });
  },

  setWidgetVisibleState: (visible) => {
    set({ widgetVisible: Boolean(visible) });
  },

  setWidgetToggleShortcut: async (shortcut) => {
    const clean = normalizeWidgetShortcut(shortcut);
    set({ widgetToggleShortcut: clean });
    const prev = readStoredWidgetConfig();
    writeStoredWidgetConfig({ ...prev, toggleShortcut: clean });
    try {
      await saveSetting("jarvis_widget_shortcut", clean);
    } catch {
      // ignore
    }
  },

  setFocusModeActiveState: (active) => {
    set({ focusModeActive: active });
  },

  toggleFocusMode: async (sourceWindow = "main") => {
    const next = !get().focusModeActive;
    set({ focusModeActive: next });
    try {
      await setMainFocusMode(next);
      if (next && sourceWindow === "widget") {
        await openWidgetWindow().catch(() => {});
      }
      get().pushToast({
        type: "info",
        title: next
          ? "Режим «Фокус» включён (поверх всех окон)"
          : "Режим «Фокус» выключен (полный интерфейс)",
      });
    } catch (err) {
      set({ focusModeActive: !next });
      get().pushToast({
        type: "error",
        title: "Не удалось переключить режим «Фокус»",
        description: extractErrorMessage(err),
      });
    }
  },

  setUniversalButtonConfig: async (action, appName) => {
    const curApp = appName !== undefined ? appName : get().universalAppName;
    const saved = writeUniversalButtonConfig(action, curApp);
    set({
      universalAction: saved.action,
      universalAppName: saved.appName,
    });
    try {
      await Promise.all([
        saveSetting("jarvis_universal_action", saved.action),
        saveSetting("jarvis_universal_app", saved.appName),
      ]);
    } catch {
      // ignore
    }
  },

  switchWindowFocus: async (fromWindow) => {
    try {
      if (fromWindow === "widget") {
        await openMainWindow();
      } else {
        await openWidgetWindow();
      }
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось переключить фокус окна",
        description: extractErrorMessage(err),
      });
    }
  },

  runUniversalButtonAction: async (sourceWindow) => {
    const st = get();
    const action = st.universalAction;
    try {
      if (action === "capture_screen") {
        await st.captureVisionScreenshot("screen", {
          openPanel: sourceWindow === "main",
          autoAnalyze: true,
          analysisPrompt:
            "Обзор всего экрана: опиши общую обстановку, какие приложения и окна открыты, есть ли ошибки или предупреждения, какие процессы активны и что требует внимания.",
        });
        return;
      }
      if (action === "toggle_window") {
        await st.switchWindowFocus(sourceWindow);
        return;
      }
      if (action === "launch_app") {
        const appName = st.universalAppName.trim() || "Google Chrome";
        const msg = await launchApp(appName);
        st.pushToast({
          type: "success",
          title: `Запуск: ${appName}`,
          description: msg,
        });
        return;
      }
      if (action === "send_clipboard") {
        const targetPeerId = st.activePeerId ?? st.peers[0]?.id;
        if (!targetPeerId) {
          st.pushToast({
            type: "warning",
            title: "Нет подключённого второго ПК",
            description: "Добавьте или выберите устройство в левой панели.",
          });
          return;
        }
        await st.sendClipboard(targetPeerId);
        return;
      }
      if (action === "briefing") {
        await st.sendJarvisPrompt(
          "Сделай краткий системный брифинг по открытым разделам, Штабу и подключённым устройствам."
        );
      }
    } catch (err) {
      st.pushToast({
        type: "error",
        title: "Ошибка универсальной кнопки",
        description: extractErrorMessage(err),
      });
    }
  },

  syncThreadsFromStorage: () => {
    const synced = loadOrMigrateJarvisThreads([]);
    set({
      jarvisThreads: synced.threads,
      activeThreadId: synced.activeThreadId,
      jarvisMessages: synced.activeMessages,
    });
  },

  syncThreadsFromSqlite: async () => {
    try {
      const [savedThreads, savedActiveId] = await Promise.all([
        getSetting("jarvis_chat_threads").catch(() => null),
        getSetting("jarvis_active_thread_id").catch(() => null),
      ]);
      const synced = loadOrMigrateJarvisThreads([], savedThreads, savedActiveId);
      set({
        jarvisThreads: synced.threads,
        activeThreadId: synced.activeThreadId,
        jarvisMessages: synced.activeMessages,
      });
    } catch {
      // ignore outside Tauri
    }
  },

  regenerateMobileAccessPin: async () => {
    try {
      const nextPin = await regenerateMobilePin();
      const prev = get().networkSettings;
      if (prev) {
        set({ networkSettings: { ...prev, mobilePin: nextPin } });
      }
      get().pushToast({
        type: "success",
        title: "PIN пульта обновлён",
        description: `Новый 6-значный PIN: ${nextPin}`,
      });
      return nextPin;
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось обновить PIN",
        description: extractErrorMessage(err),
      });
      return null;
    }
  },

  pushFilesToMobile: async (paths) => {
    if (paths.length === 0) return;
    try {
      const sent = await pushFileToMobile(paths);
      const names = sent.map((d) => d.name).join(", ");
      get().pushToast({
        type: "success",
        title: "Отправлено на телефон (PWA)",
        description:
          sent.length === 1
            ? `Файл «${names}» доступен для скачивания в мобильном пульте.`
            : `Файлов в очереди для iPhone/iPad: ${sent.length}`,
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка отправки на телефон",
        description: extractErrorMessage(err),
      });
    }
  },
}));
