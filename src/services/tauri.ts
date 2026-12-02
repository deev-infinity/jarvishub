import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { DeviceInfo, EditorType, PathInspection } from "../types";

export async function getDeviceInfo(): Promise<DeviceInfo> {
  return invoke<DeviceInfo>("get_device_info");
}

export async function getDbUrl(): Promise<string> {
  return invoke<string>("get_db_url");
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
