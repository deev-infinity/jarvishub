import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  AccessProfile,
  ActiveWindowContext,
  AssistantFileResult,
  AssistantReadResult,
  BrowserAutomationReport,
  BrowserAutomationStep,
  BrowserTabContent,
  ChatAttachmentReadResult,
  CreateJarvisJobInput,
  CreatedNoteResult,
  DeviceInfo,
  DiscoveredPeer,
  DistributedTaskRequest,
  DistributedTaskResult,
  EditorType,
  ExtensionClientInfo,
  HardwareStats,
  JarvisJobRecord,
  JarvisJobRunRecord,
  JarvisMemoryRecord,
  JarvisSkillRecord,
  MobileDropItem,
  NetworkSettings,
  NodeCapabilities,
  PathInspection,
  PeerRecord,
  PeerTelemetrySnapshot,
  ProjectRecord,
  RemoteFsListResponse,
  RemoteFsPullResult,
  RemoteFsSearchResponse,
  RemoteRootInfo,
  RemoteTreeResponse,
  ScreenCaptureResult,
  SessionControlResult,
  TransferResult,
  UpsertJarvisSkillInput,
  UpsertProjectInput,
} from "../types";

export async function getDeviceInfo(): Promise<DeviceInfo> {
  return invoke<DeviceInfo>("get_device_info");
}

export async function getDbUrl(): Promise<string> {
  return invoke<string>("get_db_url");
}

export async function getDefaultTransferDir(): Promise<string> {
  return invoke<string>("get_default_transfer_dir");
}

export async function getDefaultDropDir(): Promise<string> {
  return invoke<string>("get_default_drop_dir");
}

export async function dropPathsToPeer(
  peerId: number,
  paths: string[]
): Promise<TransferResult> {
  return invoke<TransferResult>("drop_paths_to_peer", { peerId, paths });
}

export async function inspectPath(path: string): Promise<PathInspection> {
  return invoke<PathInspection>("inspect_path", { path });
}

export async function openInSystem(path: string): Promise<void> {
  return invoke<void>("open_in_system", { path });
}

export async function openInEditor(
  path: string,
  editor: EditorType
): Promise<void> {
  return invoke<void>("open_in_editor", { path, editor });
}

export async function openInTerminal(path: string): Promise<void> {
  return invoke<void>("open_in_terminal", { path });
}

export async function pickFiles(): Promise<string[]> {
  const result = await open({
    multiple: true,
    directory: false,
    title: "Добавить файлы в JarvisHub",
  });
  if (!result) return [];
  return Array.isArray(result) ? result : [result];
}

export async function pickFolders(): Promise<string[]> {
  const result = await open({
    multiple: true,
    directory: true,
    title: "Добавить папки в JarvisHub",
  });
  if (!result) return [];
  return Array.isArray(result) ? result : [result];
}

export async function pickSingleFolder(title = "Выберите папку"): Promise<string | null> {
  const result = await open({
    multiple: false,
    directory: true,
    title,
  });
  if (!result || Array.isArray(result)) return null;
  return result;
}

export async function pickChatAttachmentFile(
  title = "Прикрепить файл в чат Джарвиса"
): Promise<string | null> {
  const result = await open({
    multiple: false,
    directory: false,
    title,
  });
  if (!result || Array.isArray(result)) return null;
  return result;
}

export async function pickDropFiles(
  title = "Выбрать файлы для отправки по локальной сети (JarvisDrop)"
): Promise<string[]> {
  const result = await open({
    multiple: true,
    directory: false,
    title,
  });
  if (!result) return [];
  return Array.isArray(result) ? result : [result];
}

export async function getNetworkSettings(): Promise<NetworkSettings> {
  return invoke<NetworkSettings>("get_network_settings");
}

export async function updateNetworkSettings(
  pairingSecret: string,
  defaultTransferDirVal: string,
  allowedRemoteRoots?: string[]
): Promise<NetworkSettings> {
  return invoke<NetworkSettings>("update_network_settings", {
    pairingSecret,
    defaultTransferDirVal,
    allowedRemoteRoots: allowedRemoteRoots ?? null,
  });
}

export async function remoteFsRoots(
  peerId?: number | null
): Promise<RemoteRootInfo[]> {
  return invoke<RemoteRootInfo[]>("remote_fs_roots", {
    peerId: peerId ?? null,
  });
}

export async function remoteFsList(
  path: string,
  peerId?: number | null
): Promise<RemoteFsListResponse> {
  return invoke<RemoteFsListResponse>("remote_fs_list", {
    peerId: peerId ?? null,
    path,
  });
}

export async function remoteFsSearch(
  query: string,
  peerId?: number | null,
  rootPath?: string | null,
  limit?: number | null
): Promise<RemoteFsSearchResponse> {
  return invoke<RemoteFsSearchResponse>("remote_fs_search", {
    peerId: peerId ?? null,
    query,
    rootPath: rootPath ?? null,
    limit: limit ?? null,
  });
}

export async function remoteFsPull(
  peerId: number,
  remotePath: string,
  localDestDir?: string | null,
  attachToNodeId?: number | null
): Promise<RemoteFsPullResult> {
  return invoke<RemoteFsPullResult>("remote_fs_pull", {
    peerId,
    remotePath,
    localDestDir: localDestDir ?? null,
    attachToNodeId: attachToNodeId ?? null,
  });
}

export async function listDiscoveredPeers(): Promise<DiscoveredPeer[]> {
  return invoke<DiscoveredPeer[]>("list_discovered_peers");
}

export async function connectPeerManual(
  ip: string,
  port: number | null,
  pairingSecret: string,
  macAddress?: string
): Promise<PeerRecord> {
  return invoke<PeerRecord>("connect_peer_manual", {
    ip,
    port,
    pairingSecret,
    macAddress: macAddress?.trim() || null,
  });
}

export async function syncPeer(peerId: number): Promise<PeerRecord> {
  return invoke<PeerRecord>("sync_peer", { peerId });
}

export async function fetchPeerRemoteTree(
  peerId: number
): Promise<RemoteTreeResponse> {
  return invoke<RemoteTreeResponse>("fetch_peer_remote_tree", { peerId });
}

export async function notifyPeersTreeChanged(): Promise<void> {
  return invoke<void>("notify_peers_tree_changed");
}

export async function sendClipboardToPeer(
  peerId: number,
  customText?: string
): Promise<number> {
  return invoke<number>("send_clipboard_to_peer", { peerId, customText });
}

export async function copyToClipboard(text: string): Promise<void> {
  return invoke<void>("copy_to_clipboard", { text });
}

export async function transferToPeer(
  peerId: number,
  localPath: string,
  targetDir: string,
  targetNodeId: number | null
): Promise<TransferResult> {
  return invoke<TransferResult>("transfer_to_peer", {
    peerId,
    localPath,
    targetDir,
    targetNodeId,
  });
}

export async function pullFromPeer(
  peerId: number,
  remotePath: string,
  itemType: "file" | "folder",
  localTargetDir: string,
  localNodeId: number | null
): Promise<TransferResult> {
  return invoke<TransferResult>("pull_from_peer", {
    peerId,
    remotePath,
    itemType,
    localTargetDir,
    localNodeId,
  });
}

export async function createNoteFile(
  title: string,
  content: string,
  options?: { filename?: string | null; directory?: string | null }
): Promise<CreatedNoteResult> {
  return invoke<CreatedNoteResult>("create_note_file", {
    title,
    content,
    filename: options?.filename ?? null,
    directory: options?.directory ?? null,
  });
}

export async function jarvisGeminiGenerate(
  apiKey: string,
  model: string,
  payload: unknown
): Promise<unknown> {
  return invoke<unknown>("jarvis_gemini_generate", {
    apiKey,
    model,
    payload,
  });
}

export async function jarvisResolveLiveModel(apiKey: string): Promise<string> {
  return invoke<string>("jarvis_resolve_live_model", { apiKey });
}

export async function getGeminiApiKey(): Promise<string> {
  return invoke<string>("get_gemini_api_key");
}

export async function saveGeminiApiKey(apiKey: string): Promise<void> {
  return invoke<void>("save_gemini_api_key", { apiKey });
}

export async function updatePeerMac(
  peerId: number,
  macAddress: string
): Promise<void> {
  return invoke<void>("update_peer_mac", { peerId, macAddress });
}

export async function wakePeer(peerId: number): Promise<string> {
  return invoke<string>("wake_peer", { peerId });
}

export async function controlLocalSession(
  action: "lock" | "sleep" | "shutdown" | "unlock_kids",
  durationMinutes?: number | null,
  kidsUsername?: string
): Promise<SessionControlResult> {
  return invoke<SessionControlResult>("control_local_session", {
    action,
    durationMinutes: durationMinutes ?? null,
    kidsUsername: kidsUsername ?? null,
  });
}

export async function controlPeerSession(
  peerId: number,
  action: "lock" | "sleep" | "shutdown" | "unlock_kids",
  durationMinutes?: number | null,
  kidsUsername?: string
): Promise<SessionControlResult> {
  return invoke<SessionControlResult>("control_peer_session", {
    peerId,
    action,
    durationMinutes: durationMinutes ?? null,
    kidsUsername: kidsUsername ?? null,
  });
}

export async function getHardwareStats(): Promise<HardwareStats> {
  return invoke<HardwareStats>("get_hardware_stats");
}

export async function killLocalProcess(pid: number): Promise<string> {
  return invoke<string>("kill_local_process", { pid });
}

export async function getPeerTelemetry(
  peerId?: number | null
): Promise<PeerTelemetrySnapshot | null> {
  return invoke<PeerTelemetrySnapshot | null>("get_peer_telemetry", {
    peerId: peerId ?? null,
  });
}

export async function listAccessProfiles(): Promise<AccessProfile[]> {
  return invoke<AccessProfile[]>("list_access_profiles");
}

export async function createAccessProfile(
  name: string,
  role: "admin" | "guest" | "backup",
  allowedNodeIds: number[],
  targetDir?: string | null
): Promise<AccessProfile> {
  return invoke<AccessProfile>("create_access_profile", {
    name,
    role,
    allowedNodeIds,
    targetDir: targetDir ?? null,
  });
}

export async function toggleAccessProfile(
  id: number,
  isActive: boolean
): Promise<void> {
  return invoke<void>("toggle_access_profile", { id, isActive });
}

export async function deleteAccessProfile(id: number): Promise<void> {
  return invoke<void>("delete_access_profile", { id });
}

export async function launchApp(appName: string): Promise<string> {
  return invoke<string>("launch_app", { appName });
}

export async function assistantCreateFile(
  pathOrName: string,
  content: string,
  targetDir?: string | null,
  overwrite = false
): Promise<AssistantFileResult> {
  return invoke<AssistantFileResult>("assistant_create_file", {
    pathOrName,
    content,
    targetDir: targetDir ?? null,
    overwrite,
  });
}

export async function assistantReadFile(
  path: string
): Promise<AssistantReadResult> {
  return invoke<AssistantReadResult>("assistant_read_file", { path });
}

export async function readTextFileFull(
  path: string
): Promise<AssistantReadResult> {
  return invoke<AssistantReadResult>("read_text_file_full", { path });
}

export async function readChatAttachment(
  path: string
): Promise<ChatAttachmentReadResult> {
  return invoke<ChatAttachmentReadResult>("read_chat_attachment", { path });
}

export interface FsDirResult {
  path: string;
  created: boolean;
}

export interface FsTransferOpResult {
  sourcePath: string;
  destinationPath: string;
  mode: "move" | "copy" | string;
  isDir: boolean;
}

export async function fsCreateDirectory(path: string): Promise<FsDirResult> {
  return invoke<FsDirResult>("fs_create_directory", { path });
}

export async function fsMoveOrCopy(
  sourcePath: string,
  destinationPath: string,
  mode: "move" | "copy"
): Promise<FsTransferOpResult> {
  return invoke<FsTransferOpResult>("fs_move_or_copy", {
    sourcePath,
    destinationPath,
    mode,
  });
}

export async function assistantEditFile(
  path: string,
  content: string,
  mode: "append" | "replace"
): Promise<AssistantFileResult> {
  return invoke<AssistantFileResult>("assistant_edit_file", {
    path,
    content,
    mode,
  });
}

export async function openUrl(url: string): Promise<string> {
  return invoke<string>("open_url", { url });
}

export async function readActiveBrowserTab(): Promise<BrowserTabContent> {
  return invoke<BrowserTabContent>("read_active_browser_tab");
}

export async function readLocalClipboard(): Promise<string> {
  return invoke<string>("read_local_clipboard");
}

export async function listProjects(): Promise<ProjectRecord[]> {
  return invoke<ProjectRecord[]>("list_projects");
}

export async function upsertProject(
  project: UpsertProjectInput
): Promise<ProjectRecord> {
  return invoke<ProjectRecord>("upsert_project", { project });
}

export async function deleteProject(id: number): Promise<void> {
  return invoke<void>("delete_project", { id });
}

export async function toggleProjectTask(
  projectId: number,
  taskId: string
): Promise<ProjectRecord> {
  return invoke<ProjectRecord>("toggle_project_task", { projectId, taskId });
}

export async function runProjectDevServer(
  localPath: string,
  devCommand: string
): Promise<string> {
  return invoke<string>("run_project_dev_server", { localPath, devCommand });
}

export async function captureScreen(
  mode: "screen" | "active_window" = "screen"
): Promise<ScreenCaptureResult> {
  return invoke<ScreenCaptureResult>("capture_screen", { mode });
}

export async function listJarvisSkills(): Promise<JarvisSkillRecord[]> {
  return invoke<JarvisSkillRecord[]>("list_jarvis_skills");
}

export async function upsertJarvisSkill(
  skill: UpsertJarvisSkillInput
): Promise<JarvisSkillRecord> {
  return invoke<JarvisSkillRecord>("upsert_jarvis_skill", { skill });
}

export async function toggleJarvisSkill(
  id: number,
  enabled: boolean
): Promise<JarvisSkillRecord> {
  return invoke<JarvisSkillRecord>("toggle_jarvis_skill", { id, enabled });
}

export async function deleteJarvisSkill(id: number): Promise<void> {
  return invoke<void>("delete_jarvis_skill", { id });
}

export async function getLocalNodeCapabilities(): Promise<NodeCapabilities> {
  return invoke<NodeCapabilities>("get_local_node_capabilities");
}

export async function setLocalNodeCapabilities(input: {
  tags: string[];
  supportsHeavyTasks?: boolean;
  supportsLocalModels?: boolean;
  supportsWorkers?: boolean;
}): Promise<NodeCapabilities> {
  return invoke<NodeCapabilities>("set_local_node_capabilities", { input });
}

export async function getPeerCapabilities(
  peerId?: number | null
): Promise<NodeCapabilities> {
  return invoke<NodeCapabilities>("get_peer_capabilities", {
    peerId: peerId ?? null,
  });
}

export async function runDistributedTask(
  targetNode: string,
  request: DistributedTaskRequest
): Promise<DistributedTaskResult> {
  return invoke<DistributedTaskResult>("run_distributed_task", {
    targetNode,
    request,
  });
}

export async function listJarvisJobs(): Promise<JarvisJobRecord[]> {
  return invoke<JarvisJobRecord[]>("list_jarvis_jobs");
}

export async function createJarvisJob(
  job: CreateJarvisJobInput
): Promise<JarvisJobRecord> {
  return invoke<JarvisJobRecord>("create_jarvis_job", { job });
}

export async function toggleJarvisJob(
  id: number,
  enabled: boolean
): Promise<JarvisJobRecord> {
  return invoke<JarvisJobRecord>("toggle_jarvis_job", { id, enabled });
}

export async function deleteJarvisJob(id: number): Promise<void> {
  return invoke<void>("delete_jarvis_job", { id });
}

export async function runJarvisJobNow(id: number): Promise<JarvisJobRunRecord> {
  return invoke<JarvisJobRunRecord>("run_jarvis_job_now", { id });
}

export async function listJarvisJobRuns(
  jobId?: number | null,
  limit = 20
): Promise<JarvisJobRunRecord[]> {
  return invoke<JarvisJobRunRecord[]>("list_jarvis_job_runs", {
    jobId: jobId ?? null,
    limit,
  });
}

export async function browserAutomate(
  steps: BrowserAutomationStep[],
  confirmExternalSubmit = false
): Promise<BrowserAutomationReport> {
  return invoke<BrowserAutomationReport>("browser_automate", {
    steps,
    confirmExternalSubmit,
  });
}

export async function openUrlOrSearch(
  query: string,
  browser?: string | null
): Promise<string> {
  return invoke<string>("open_url_or_search", {
    query,
    browser: browser ?? null,
  });
}

export async function listOrManageFiles(
  action: string,
  path: string,
  target?: string | null
): Promise<Record<string, unknown>> {
  return invoke<Record<string, unknown>>("list_or_manage_files", {
    action,
    path,
    target: target ?? null,
  });
}

export async function getActiveWindowContext(): Promise<ActiveWindowContext> {
  return invoke<ActiveWindowContext>("get_active_window_context");
}

export async function memoryRemember(
  category: string,
  key: string,
  content: string,
  confidence = 1.0
): Promise<JarvisMemoryRecord> {
  return invoke<JarvisMemoryRecord>("memory_remember", {
    category,
    key,
    content,
    confidence,
  });
}

export async function memoryList(
  category?: string | null,
  limit = 60
): Promise<JarvisMemoryRecord[]> {
  return invoke<JarvisMemoryRecord[]>("memory_list", {
    category: category ?? null,
    limit,
  });
}

export async function memorySearch(
  query: string,
  limit = 15
): Promise<JarvisMemoryRecord[]> {
  return invoke<JarvisMemoryRecord[]>("memory_search", { query, limit });
}

export async function memoryForget(idOrKey: string): Promise<boolean> {
  return invoke<boolean>("memory_forget", { idOrKey });
}

export async function openMainWindow(): Promise<void> {
  return invoke<void>("open_main_window_cmd");
}

export async function openWidgetWindow(): Promise<void> {
  return invoke<void>("open_widget_window_cmd");
}

export async function hideWidgetWindow(): Promise<void> {
  return invoke<void>("hide_widget_window_cmd");
}

export async function toggleWidgetWindow(): Promise<boolean> {
  return invoke<boolean>("toggle_widget_window_cmd");
}

export async function isWidgetVisible(): Promise<boolean> {
  return invoke<boolean>("is_widget_visible_cmd");
}

export async function setWidgetAlwaysOnTop(alwaysOnTop: boolean): Promise<boolean> {
  return invoke<boolean>("set_widget_always_on_top", { alwaysOnTop });
}

export async function getAudioFocusOwner(): Promise<string> {
  return invoke<string>("get_audio_focus_owner");
}

export async function claimAudioFocus(owner: "main" | "widget"): Promise<string> {
  return invoke<string>("claim_audio_focus", { owner });
}

export async function regenerateMobilePin(): Promise<string> {
  return invoke<string>("regenerate_mobile_pin");
}

export async function pushFileToMobile(
  paths: string[]
): Promise<MobileDropItem[]> {
  return invoke<MobileDropItem[]>("push_file_to_mobile", { paths });
}

export async function listMobileDrops(): Promise<MobileDropItem[]> {
  return invoke<MobileDropItem[]>("list_mobile_drops_cmd");
}

export async function browserCompanionStatus(): Promise<ExtensionClientInfo[]> {
  return invoke<ExtensionClientInfo[]>("browser_companion_status");
}

export async function browserCompanionCommand(
  command: string,
  args?: Record<string, unknown>,
  targetBrowser?: string | null
): Promise<Record<string, unknown>> {
  return invoke<Record<string, unknown>>("browser_companion_command", {
    command,
    args: args ?? {},
    targetBrowser: targetBrowser ?? null,
  });
}

export async function setMainFocusMode(active: boolean): Promise<boolean> {
  return invoke<boolean>("set_main_focus_mode", { active });
}

export async function setMainAlwaysOnTop(alwaysOnTop: boolean): Promise<boolean> {
  return invoke<boolean>("set_main_always_on_top", { alwaysOnTop });
}
