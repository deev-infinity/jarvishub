export interface DeviceInfo {
  hostname: string;
  os: "macos" | "windows" | string;
  localIp: string;
}

export interface PathInspection {
  path: string;
  exists: boolean;
  status: "ok" | "missing";
  itemType: "file" | "folder" | null;
  sizeBytes: number | null;
  modifiedAt: string | null;
  extension: string | null;
}

export interface NodeRecord {
  id: number;
  parent_id: number | null;
  title: string;
  icon: string;
  sort_order: number;
  created_at: string;
}

export interface NodeTree extends NodeRecord {
  children: NodeTree[];
}

export type ItemType = "file" | "folder";

export interface ItemRecord {
  id: number;
  node_id: number;
  name: string;
  physical_path: string;
  item_type: ItemType;
  device_name: string;
  tags: string[];
  notes: string;
  is_pinned: boolean;
  added_at: string;
}

export type ViewMode = "grid" | "list";
export type EditorType = "code" | "cursor";

export interface ToastMessage {
  id: string;
  type: "success" | "error" | "info" | "warning";
  title: string;
  description?: string;
}
