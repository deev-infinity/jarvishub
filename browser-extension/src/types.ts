export type BrowserKind = "chrome" | "opera";

export interface PinnedSite {
  id: string;
  title: string;
  url: string;
  category: string;
}

export interface JarvisHubEndpoint {
  name: string;
  url: string;
  os?: string;
  rttMs?: number | null;
  online?: boolean;
}

export type LayoutPreset = "balanced" | "sites_focus" | "no_chat";

export interface ExtensionConfig {
  activeHubUrl: string;
  token: string;
  pin: string;
  hubs: JarvisHubEndpoint[];
  pinnedSites: PinnedSite[];
  layoutPreset: LayoutPreset;
  showLeftCol: boolean;
  showCenterCol: boolean;
  showRightCol: boolean;
}

export interface ChatMessage {
  id?: string;
  role: "user" | "assistant";
  content: string;
  createdAt?: string;
  imageBase64?: string | null;
  mimeType?: string | null;
  toolActions?: string[];
}

export interface JarvisThread {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface BrowserTabSummary {
  id: number;
  windowId: number;
  title: string;
  url: string;
  active: boolean;
  pinned: boolean;
  groupId: number;
  favIconUrl?: string;
}

export interface ExtensionBridgeStatus {
  wsConnected: boolean;
  browser: BrowserKind;
  activeHubUrl: string;
  hasCredentials: boolean;
  activeTab: {
    id?: number;
    title?: string;
    url?: string;
  } | null;
  tabsCount: number;
  lastError?: string | null;
}

export interface ExtensionCommandMessage {
  type: "extension_command";
  requestId: string;
  targetClientId?: string;
  targetBrowser?: string;
  command: string;
  args: Record<string, unknown>;
}
