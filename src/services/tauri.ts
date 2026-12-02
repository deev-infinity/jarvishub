import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  CreatedNoteResult,
  DeviceInfo,
  DiscoveredPeer,
  EditorType,
  NetworkSettings,
  PathInspection,
  PeerRecord,
  RemoteTreeResponse,
  TransferResult,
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
  pairingSecret: string
): Promise<PeerRecord> {
  return invoke<PeerRecord>("connect_peer_manual", {
    ip,
    port,
    pairingSecret,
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
