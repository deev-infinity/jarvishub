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
  allowedRemoteRoots: string[];
  mobilePin?: string;
}

export interface MobileDropItem {
  id: string;
  name: string;
  physicalPath: string;
  sizeBytes: number;
  mimeType: string;
  senderHostname: string;
  createdAt: string;
}

export interface ExtensionClientInfo {
  id: string;
  browser: string;
  version: string;
  connectedAt: string;
  activeTabTitle?: string | null;
  activeTabUrl?: string | null;
  tabsCount: number;
}

export interface RemoteRootInfo {
  label: string;
  path: string;
  totalBytes: number;
  availableBytes: number;
}

export interface RemoteFsEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modifiedAt?: string | null;
}

export interface RemoteFsListResponse {
  currentPath: string;
  parentPath?: string | null;
  rootPath: string;
  entries: RemoteFsEntry[];
}

export interface RemoteFsSearchResponse {
  query: string;
  results: RemoteFsEntry[];
  truncated: boolean;
}

export interface RemoteFsPullResult {
  savedPath: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  attachedItemId?: number | null;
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
export type SourceViewMode = "local" | "remote" | "split" | "drives";
export type EditorType = "code" | "cursor";
export type ActiveModalType = "none" | "p2p_settings" | "mobile_access";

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

export type JarvisCoreState =
  | "idle"
  | "wake_waiting"
  | "listening"
  | "thinking"
  | "speaking";
export type AssistantPersonaMode = "core" | "dev" | "ops" | "voice";

export interface ScreenCaptureResult {
  mimeType: string;
  base64: string;
  width: number;
  height: number;
  sizeBytes: number;
  mode: "screen" | "active_window" | string;
  capturedAt: string;
}

export interface ChatAttachmentReadResult {
  kind: "image" | "pdf" | "text" | "binary" | string;
  path: string;
  name: string;
  extension: string;
  mimeType: string;
  sizeBytes: number;
  base64?: string | null;
  textContent?: string | null;
  truncated: boolean;
}

export interface JarvisMessageAttachment {
  kind: "image" | "file";
  mimeType: string;
  base64?: string;
  width?: number;
  height?: number;
  mode?: string;
  capturedAt?: string;
  name?: string;
  path?: string;
  sizeBytes?: number;
  textContent?: string;
  extension?: string;
  truncated?: boolean;
}

export interface JarvisToolOpenTarget {
  kind: "section" | "path" | "drives" | "url" | "crm" | "modal";
  value?: string;
  nodeId?: number;
  peerId?: number | null;
  rootPath?: string;
  modal?: ActiveModalType;
}

export interface JarvisToolCallLog {
  name: string;
  args: Record<string, unknown>;
  resultSummary: string;
  ok: boolean;
  actionLabel?: string;
  targetLabel?: string;
  requiresConfirmation?: boolean;
  cancelled?: boolean;
  openTarget?: JarvisToolOpenTarget;
}

export interface PendingActionConfirmation {
  toolName: string;
  title: string;
  description: string;
  targetLabel: string;
  dangerLevel: "warning" | "danger";
  preview?: string;
}

export interface JarvisMessageRecord {
  id: number;
  role: "user" | "assistant" | "system";
  content: string;
  tool_calls: JarvisToolCallLog[];
  attachment?: JarvisMessageAttachment | null;
  created_at: string;
}

export interface JarvisChatThread {
  id: string;
  title: string;
  isCustomTitle?: boolean;
  messages: JarvisMessageRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface CreatedNoteResult {
  filePath: string;
  fileName: string;
}

export interface DiskTelemetry {
  mountPoint: string;
  name: string;
  freeGb: number;
  totalGb: number;
  usedPercent: number;
  isRemovable: boolean;
}

export interface ProcessTelemetry {
  pid: number;
  name: string;
  cpuPercent: number;
  ramMb: number;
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
  gpuPercent?: number | null;
  gpuName?: string | null;
  uptimeSeconds?: number;
  disks?: DiskTelemetry[];
  topProcesses?: ProcessTelemetry[];
  tailscaleIp?: string | null;
}

export interface PeerTelemetrySnapshot {
  peerId: number;
  deviceName: string;
  os: string;
  ip: string;
  port: number;
  status: "online" | "offline" | "sleep" | string;
  latencyMs: number | null;
  hasMacAddress: boolean;
  stats: HardwareStats | null;
  checkedAt: string;
}

export interface TelemetryHistorySeries {
  cpu: number[];
  ram: number[];
  gpu: number[];
  latency?: number[];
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

export type JarvisSkillKind = "skill" | "rule";

export interface JarvisSkillRecord {
  id: number;
  title: string;
  kind: JarvisSkillKind;
  triggerHint: string;
  content: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertJarvisSkillInput {
  id?: number | null;
  title: string;
  kind: JarvisSkillKind;
  triggerHint?: string;
  content: string;
  enabled?: boolean;
}

export interface PendingSkillProposal {
  id: string;
  title: string;
  kind: JarvisSkillKind;
  triggerHint: string;
  content: string;
  createdAt: string;
}

export interface NodeCapabilities {
  hostname: string;
  os: string;
  arch: string;
  cpuCores: number;
  ramTotalGb: number;
  tags: string[];
  supportsHeavyTasks: boolean;
  supportsLocalModels: boolean;
  supportsWorkers: boolean;
}

export type DistributedTaskKind =
  | "system_probe"
  | "url_check"
  | "spider_audit"
  | "shell_command";

export interface DistributedTaskRequest {
  taskKind: DistributedTaskKind | string;
  commandOrUrl?: string | null;
  urls?: string[] | null;
  criteria?: string[] | null;
  cwd?: string | null;
  timeoutSecs?: number | null;
}

export interface DistributedTaskResult {
  ok: boolean;
  executedOn: string;
  taskKind: string;
  exitCode?: number | null;
  output: string;
  stderr: string;
  durationMs: number;
  executedAt: string;
}

export type JarvisJobKind = "url_monitor" | "spider_audit" | "distributed_task";

export interface JarvisJobConfig {
  urls?: string[];
  criteria?: string[];
  taskKind?: string;
  commandOrUrl?: string;
  saveReportToNodeId?: number | null;
}

export interface JarvisJobRecord {
  id: number;
  title: string;
  jobKind: JarvisJobKind | string;
  targetNode: string;
  configJson: string;
  intervalMinutes: number;
  enabled: boolean;
  lastRunAt?: string | null;
  nextRunAt?: string | null;
  lastStatus: "idle" | "running" | "ok" | "error" | string;
  lastSummary: string;
  createdAt: string;
  updatedAt: string;
}

export interface JarvisJobRunRecord {
  id: number;
  jobId: number;
  status: "ok" | "error" | string;
  targetNode: string;
  summary: string;
  reportText: string;
  durationMs: number;
  ranAt: string;
}

export interface CreateJarvisJobInput {
  title: string;
  jobKind: JarvisJobKind | string;
  targetNode?: string;
  config?: JarvisJobConfig;
  intervalMinutes?: number;
  enabled?: boolean;
}

export interface BrowserAutomationStep {
  action: "fetch_inspect" | "open_tab" | "read_active_tab" | "submit_form" | string;
  url?: string;
  keywords?: string[];
  method?: string;
  fields?: Record<string, string>;
}

export interface BrowserStepResult {
  stepIndex: number;
  action: string;
  ok: boolean;
  url?: string | null;
  status?: number | null;
  latencyMs: number;
  summary: string;
  details: Record<string, unknown>;
}

export interface BrowserAutomationReport {
  ok: boolean;
  stepsTotal: number;
  stepsSucceeded: number;
  results: BrowserStepResult[];
}

export interface ActiveWindowContext {
  ownerName: string;
  windowTitle: string;
}

export interface DropReceivedEvent {
  fileName: string;
  savedPath: string;
  sizeBytes: number;
  senderHostname: string;
}

export type JarvisMemoryCategory =
  | "fact"
  | "preference"
  | "project_path"
  | "app_habit"
  | "command_pattern";

export interface JarvisMemoryRecord {
  id: number;
  category: JarvisMemoryCategory | string;
  memoryKey: string;
  content: string;
  confidence: number;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}
