declare namespace chrome {
  namespace runtime {
    interface MessageSender {
      tab?: chrome.tabs.Tab;
      id?: string;
    }
    const lastError: { message?: string } | undefined;
    function sendMessage<T = unknown>(message: unknown): Promise<T>;
    function getURL(path: string): string;
    const onInstalled: {
      addListener(cb: () => void): void;
    };
    const onStartup: {
      addListener(cb: () => void): void;
    };
    const onMessage: {
      addListener(
        cb: (
          message: unknown,
          sender: MessageSender,
          sendResponse: (response?: unknown) => void
        ) => boolean | void
      ): void;
    };
  }

  namespace storage {
    interface StorageArea {
      get(keys?: string | string[] | Record<string, unknown> | null): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
    }
    const local: StorageArea;
    const onChanged: {
      addListener(cb: (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, areaName: string) => void): void;
    };
  }

  namespace tabs {
    interface Tab {
      id?: number;
      windowId?: number;
      title?: string;
      url?: string;
      active?: boolean;
      pinned?: boolean;
      groupId?: number;
      favIconUrl?: string;
      index?: number;
    }
    interface QueryInfo {
      active?: boolean;
      currentWindow?: boolean;
      windowId?: number;
    }
    function query(queryInfo: QueryInfo): Promise<Tab[]>;
    function get(tabId: number): Promise<Tab>;
    function create(createProperties: { url?: string; active?: boolean; pinned?: boolean; windowId?: number }): Promise<Tab>;
    function update(tabId: number, updateProperties: { active?: boolean; url?: string; pinned?: boolean }): Promise<Tab>;
    function remove(tabIds: number | number[]): Promise<void>;
    function reload(tabId: number): Promise<void>;
    function duplicate(tabId: number): Promise<Tab | undefined>;
    function group(options: { tabIds: number | number[]; groupId?: number }): Promise<number>;
    const onActivated: {
      addListener(cb: (info: { tabId: number; windowId: number }) => void): void;
    };
    const onUpdated: {
      addListener(cb: (tabId: number, changeInfo: { status?: string; title?: string; url?: string }, tab: Tab) => void): void;
    };
    const onRemoved: {
      addListener(cb: (tabId: number) => void): void;
    };
  }

  namespace windows {
    interface Window {
      id?: number;
      focused?: boolean;
    }
    function create(createData?: { url?: string | string[]; focused?: boolean; incognito?: boolean }): Promise<Window>;
    function update(windowId: number, updateInfo: { focused?: boolean }): Promise<Window>;
  }

  namespace tabGroups {
    function update(
      groupId: number,
      updateProperties: { title?: string; color?: string; collapsed?: boolean }
    ): Promise<unknown>;
  }

  namespace history {
    interface HistoryItem {
      id: string;
      url?: string;
      title?: string;
      lastVisitTime?: number;
      visitCount?: number;
    }
    function search(query: {
      text: string;
      startTime?: number;
      maxResults?: number;
    }): Promise<HistoryItem[]>;
  }

  namespace scripting {
    interface InjectionTarget {
      tabId: number;
    }
    interface InjectionResult<R = unknown> {
      result?: R;
    }
    function executeScript<Args extends unknown[], R>(injection: {
      target: InjectionTarget;
      func: (...args: Args) => R;
      args?: Args;
    }): Promise<Array<InjectionResult<R>>>;
  }

  namespace alarms {
    function create(name: string, alarmInfo: { periodInMinutes?: number; delayInMinutes?: number }): void;
    const onAlarm: {
      addListener(cb: (alarm: { name: string }) => void): void;
    };
  }

  namespace sidePanel {
    function open(options: { windowId?: number; tabId?: number }): Promise<void>;
    const setPanelBehavior:
      | ((options: { openPanelOnActionClick?: boolean }) => Promise<void>)
      | undefined;
  }
}

declare const opr: unknown;
