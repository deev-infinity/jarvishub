import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  AccessProfile,
  AssistantFileResult,
  AssistantReadResult,
  BrowserTabContent,
  CreatedNoteResult,
  DeviceInfo,
  DiscoveredPeer,
  EditorType,
  HardwareStats,
  NetworkSettings,
  PathInspection,
  PeerRecord,
  ProjectRecord,
  RemoteTreeResponse,
  SessionControlResult,
  TransferResult,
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

export async function getNetworkSettings(): Promise<NetworkSettings> {
  return invoke<NetworkSettings>("get_network_settings");
}

export async function updateNetworkSettings(
  pairingSecret: string,
  defaultTransferDirVal: string
): Promise<NetworkSettings> {
  return invoke<NetworkSettings>("update_network_settings", {
    pairingSecret,
    defaultTransferDirVal,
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
  content: string
): Promise<CreatedNoteResult> {
  return invoke<CreatedNoteResult>("create_note_file", { title, content });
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
