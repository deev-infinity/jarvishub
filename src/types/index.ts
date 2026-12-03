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

export interface PeerRecord {
  id: number;
  device_name: string;
  os: string;
  last_ip: string;
  port: number;
  pairing_secret: string;
  status: "online" | "offline";
  last_seen_at: string;
  mac_address?: string | null;
}

export interface RemoteCachedItem {
  id: number;
  peer_id: number;
  remote_item_id: number;
  node_path: string;
  name: string;
  physical_path: string;
  item_type: ItemType;
  size_bytes: number | null;
  tags: string[];
  notes: string;
  synced_at: string;
}

export interface DiscoveredPeer {
  hostname: string;
  os: string;
  ip: string;
  port: number;
  lastSeenAt: string;
}

export interface NetworkSettings {
  pairingSecret: string;
  defaultTransferDir: string;
  serverPort: number;
}

export interface RemoteTreeNode {
  id: number;
  parentId: number | null;
  title: string;
  icon: string;
  sortOrder: number;
  createdAt: string;
}

export interface RemoteTreeResponse {
  device: {
    hostname: string;
    os: string;
    ip: string;
    port: number;
    version: string;
    requiresPairing: boolean;
  };
  nodes: RemoteTreeNode[];
  items: Array<{
    id: number;
    nodeId: number;
    nodePath: string;
    name: string;
    physicalPath: string;
    itemType: ItemType;
    deviceName: string;
    sizeBytes: number | null;
    tags: string[];
    notes: string;
    isPinned: boolean;
    addedAt: string;
  }>;
  syncedAt: string;
}

export interface TransferProgressEvent {
  transferId: string;
  direction: "upload" | "download";
  itemName: string;
  currentFile: string;
  filesDone: number;
  filesTotal: number;
  bytesTransferred: number;
  totalBytes: number;
  speedMbps: number;
  percent: number;
  status: "in_progress" | "completed" | "error";
  message?: string | null;
}

export interface TransferResult {
  filesTransferred: number;
  totalBytes: number;
  targetDir: string;
}

export interface ClipboardReceivedEvent {
  text: string;
  senderHostname: string;
  receivedAt: string;
}

export type ViewMode = "grid" | "list";
export type SourceViewMode = "local" | "remote" | "split";
export type EditorType = "code" | "cursor";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastMessage {
  id: string;
  type: "success" | "error" | "info" | "warning";
  title: string;
  description?: string;
  action?: ToastAction;
}

export type JarvisCoreState = "idle" | "listening" | "thinking" | "speaking";

export interface JarvisToolCallLog {
  name: string;
  args: Record<string, unknown>;
  resultSummary: string;
  ok: boolean;
}

export interface JarvisMessageRecord {
  id: number;
  role: "user" | "assistant" | "system";
  content: string;
  tool_calls: JarvisToolCallLog[];
  created_at: string;
}

export interface CreatedNoteResult {
  filePath: string;
  fileName: string;
}

export interface HardwareStats {
  cpuPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  diskFreeGb: number;
  diskTotalGb: number;
  batteryPercent: number | null;
  isCharging: boolean | null;
  hasBattery: boolean;
  lowBatteryWarning: boolean;
}

export interface SessionControlResult {
  ok: boolean;
  action: string;
  message: string;
  lockAt?: string | null;
}

export interface AccessProfile {
  id: number;
  name: string;
  role: "admin" | "guest" | "backup";
  token: string;
  allowedNodeIdsJson: string;
  targetDir?: string | null;
  isActive: boolean;
  createdAt: string;
  lastUsedAt?: string | null;
}

export interface AssistantFileResult {
  path: string;
  name: string;
  sizeBytes: number;
}

export interface AssistantReadResult {
  path: string;
  name: string;
  content: string;
  totalBytes: number;
  truncated: boolean;
}

export interface BrowserTabContent {
  browser: string;
  url: string;
  title: string;
  text: string;
  source: string;
}

export interface PendingFileEditRequest {
  path: string;
  name: string;
  mode: "append" | "replace";
  content: string;
}

export type ProjectStatus = "idea" | "development" | "mvp" | "production";

export interface ProjectTask {
  id: string;
  text: string;
  done: boolean;
}

export interface ProjectRecord {
  id: number;
  title: string;
  description: string;
  status: ProjectStatus;
  stack: string;
  localPath?: string | null;
  nodeId?: number | null;
  githubUrl?: string | null;
  deployUrl?: string | null;
  devCommand?: string | null;
  tasks: ProjectTask[];
  priority: number;
  updatedAt: string;
}

export interface UpsertProjectInput {
  id?: number | null;
  title: string;
  description?: string;
  status?: ProjectStatus;
  stack?: string;
  localPath?: string | null;
  nodeId?: number | null;
  githubUrl?: string | null;
  deployUrl?: string | null;
  devCommand?: string | null;
  tasks?: ProjectTask[];
  priority?: number;
}

export type MainSectionView = "explorer" | "projects";
