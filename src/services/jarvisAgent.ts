import { useJarvisStore } from "../store/useJarvisStore";
import type { JarvisMessageRecord, JarvisToolCallLog } from "../types";
import { getSetting, insertItem } from "./database";
import {
  controlLocalSession,
  controlPeerSession,
  createNoteFile,
  jarvisGeminiGenerate,
  notifyPeersTreeChanged,
  openInEditor,
  openInSystem,
  openInTerminal,
  sendClipboardToPeer,
  transferToPeer,
  wakePeer,
} from "./tauri";

interface GeminiPart {
  text?: string;
  functionCall?: {
    name: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    name: string;
    response: Record<string, unknown>;
  };
}

interface GeminiCandidate {
  content?: {
    role?: string;
    parts?: GeminiPart[];
  };
}

interface GeminiResponse {
  candidates?: GeminiCandidate[];
}

export interface AgentTurnResult {
  replyText: string;
  toolCalls: JarvisToolCallLog[];
  usedOfflineFallback: boolean;
}

const TOOL_DECLARATIONS = [
  {
    name: "search_items",
    description:
      "Поиск файлов, папок и проектов в JarvisHub по названию, тегам, пути или заметкам (включая кэш второго ПК).",
    parameters: {
      type: "OBJECT",
      properties: {
        query: {
          type: "STRING",
          description: "Поисковый запрос (ключевое слово, тег или часть имени).",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "open_item",
    description:
      "Открыть привязанный элемент JarvisHub на текущем компьютере в системе, VS Code, Cursor или терминале.",
    parameters: {
      type: "OBJECT",
      properties: {
        item_id: {
          type: "INTEGER",
          description: "Числовой ID элемента из таблицы items.",
        },
        mode: {
          type: "STRING",
          enum: ["system", "vscode", "cursor", "terminal"],
          description:
            "Режим открытия: system (Finder/Explorer), vscode, cursor или terminal.",
        },
      },
      required: ["item_id", "mode"],
    },
  },
  {
    name: "create_note_or_task",
    description:
      "Создать реальный Markdown-файл заметки или задачи и привязать его в указанный раздел JarvisHub.",
    parameters: {
      type: "OBJECT",
      properties: {
        title: {
          type: "STRING",
          description: "Краткий заголовок заметки или задачи.",
        },
        content: {
          type: "STRING",
          description: "Текст заметки или задачи.",
        },
        section: {
          type: "STRING",
          description:
            "Название раздела или подраздела JarvisHub (например: Проекты, Документация, Бизнес).",
        },
      },
      required: ["title", "content"],
    },
  },
  {
    name: "transfer_item_to_peer",
    description:
      "Перенести физический файл или папку с этого ПК на подключённый второй ПК по локальной сети.",
    parameters: {
      type: "OBJECT",
      properties: {
        item_id: {
          type: "INTEGER",
          description: "Числовой ID локального элемента из таблицы items.",
        },
      },
      required: ["item_id"],
    },
  },
  {
    name: "send_clipboard",
    description:
      "Отправить текст или сниппет в системный буфер обмена подключённого второго компьютера.",
    parameters: {
      type: "OBJECT",
      properties: {
        text: {
          type: "STRING",
          description: "Текст для отправки в буфер обмена второго ПК.",
        },
      },
      required: ["text"],
    },
  },
  {
    name: "get_system_status",
    description:
      "Получить текущую сводку по этому устройству, подключённым пирам в сети, разделам и количеству элементов.",
    parameters: {
      type: "OBJECT",
      properties: {},
    },
  },
  {
    name: "wake_pc",
    description:
      "Разбудить второй компьютер по локальной сети через Wake-on-LAN (Magic Packet).",
    parameters: {
      type: "OBJECT",
      properties: {
        peer_id: {
          type: "INTEGER",
          description: "Необязательный ID пира. Если не указан, используется активный второй ПК.",
        },
      },
    },
  },
  {
    name: "lock_pc",
    description:
      "Мгновенно заблокировать экран компьютера (текущего или удалённого второго ПК).",
    parameters: {
      type: "OBJECT",
      properties: {
        target: {
          type: "STRING",
          enum: ["peer", "local"],
          description: "Кого заблокировать: peer (второй ПК, по умолчанию) или local (этот ПК).",
        },
      },
    },
  },
  {
    name: "unlock_kids_session",
    description:
      "Открыть детский/гостевой аккаунт Kids с опциональным таймером автоматической блокировки экрана.",
    parameters: {
      type: "OBJECT",
      properties: {
        duration_minutes: {
          type: "INTEGER",
          description: "Время в минутах (например 30, 60, 120) до автоматической блокировки экрана.",
        },
        target: {
          type: "STRING",
          enum: ["peer", "local"],
          description: "На каком ПК открыть сессию Kids (peer или local).",
        },
      },
    },
  },
];

function buildSystemInstruction(): string {
  const state = useJarvisStore.getState();
  const nodeMap = new Map(state.nodes.map((n) => [n.id, n]));

  const formatNodePath = (nodeId: number): string => {
    const parts: string[] = [];
    let cur = nodeMap.get(nodeId);
    let guard = 0;
    while (cur && guard < 8) {
      parts.unshift(cur.title);
      cur = cur.parent_id !== null ? nodeMap.get(cur.parent_id) : undefined;
      guard++;
    }
    return parts.join(" / ");
  };

  const contextSnapshot = {
    localDevice: state.deviceInfo,
    selectedNodeId: state.selectedNodeId,
    sections: state.nodes.map((n) => ({
      id: n.id,
      parentId: n.parent_id,
      title: n.title,
      path: formatNodePath(n.id),
    })),
    localItems: state.items.slice(0, 120).map((i) => ({
      id: i.id,
      name: i.name,
      type: i.item_type,
      section: formatNodePath(i.node_id),
      tags: i.tags,
      notes: i.notes.slice(0, 120),
      path: i.physical_path,
    })),
    peers: state.peers.map((p) => ({
      id: p.id,
      name: p.device_name,
      os: p.os,
      ip: p.last_ip,
      status: p.status,
      lastSeenAt: p.last_seen_at,
    })),
    remoteCachedItems: state.remoteItems.slice(0, 80).map((r) => ({
      remoteItemId: r.remote_item_id,
      name: r.name,
      type: r.item_type,
      section: r.node_path,
      tags: r.tags,
      path: r.physical_path,
    })),
  };

  return [
    "Ты — J.A.R.V.I.S. (Джарвис), интеллектуальный ассистент десктопного файлового хаба JarvisHub.",
    "Отвечай кратко, точно, по-деловому и с лёгкой харизмой высокотехнологичного ИИ-ассистента на языке пользователя (русский или английский).",
    "Если пользователь просит найти, открыть, создать заметку/задачу, перенести файл на второй ПК, отправить текст в буфер или показать статус — обязательно используй соответствующие инструменты (function calls).",
    "Никогда не выдумывай ID элементов или пути — бери их только из контекста ниже или результата search_items.",
    `Актуальный контекст системы:\n${JSON.stringify(contextSnapshot)}`,
  ].join("\n\n");
}

async function executeTool(
  name: string,
  args: Record<string, unknown>
): Promise<{ output: Record<string, unknown>; log: JarvisToolCallLog }> {
  const store = useJarvisStore.getState();

  try {
    switch (name) {
      case "search_items": {
        const query = String(args.query ?? "").trim().toLowerCase();
        const cleanTag = query.startsWith("#") ? query.slice(1) : query;

        const localMatches = store.items
          .filter(
            (item) =>
              !query ||
              item.name.toLowerCase().includes(query) ||
              item.physical_path.toLowerCase().includes(query) ||
              item.notes.toLowerCase().includes(query) ||
              item.tags.some((t) => t.toLowerCase().includes(cleanTag))
          )
          .slice(0, 15)
          .map((item) => ({
            source: "local",
            id: item.id,
            name: item.name,
            itemType: item.item_type,
            path: item.physical_path,
            tags: item.tags,
          }));

        const remoteMatches = store.remoteItems
          .filter(
            (item) =>
              !query ||
              item.name.toLowerCase().includes(query) ||
              item.physical_path.toLowerCase().includes(query) ||
              item.node_path.toLowerCase().includes(query) ||
              item.notes.toLowerCase().includes(query) ||
              item.tags.some((t) => t.toLowerCase().includes(cleanTag))
          )
          .slice(0, 15)
          .map((item) => ({
            source: "remote_cache",
            remoteItemId: item.remote_item_id,
            name: item.name,
            section: item.node_path,
            itemType: item.item_type,
            path: item.physical_path,
            tags: item.tags,
          }));

        const total = localMatches.length + remoteMatches.length;
        return {
          output: { localMatches, remoteMatches, total },
          log: {
            name,
            args,
            resultSummary: `Найдено: ${total} (локально ${localMatches.length}, удалённо ${remoteMatches.length})`,
            ok: true,
          },
        };
      }

      case "open_item": {
        const itemId = Number(args.item_id);
        const mode = String(args.mode ?? "system").toLowerCase();
        const item = store.items.find((i) => i.id === itemId);
        if (!item) {
          throw new Error(`Элемент с id=${itemId} не найден в локальной базе.`);
        }

        if (mode === "vscode") {
          await openInEditor(item.physical_path, "code");
        } else if (mode === "cursor") {
          await openInEditor(item.physical_path, "cursor");
        } else if (mode === "terminal") {
          await openInTerminal(item.physical_path);
        } else {
          await openInSystem(item.physical_path);
        }

        return {
          output: { ok: true, opened: item.name, path: item.physical_path, mode },
          log: {
            name,
            args,
            resultSummary: `Открыто «${item.name}» (${mode})`,
            ok: true,
          },
        };
      }

      case "create_note_or_task": {
        const title = String(args.title ?? "Заметка Jarvis").trim();
        const content = String(args.content ?? "").trim();
        const sectionQuery = String(args.section ?? "").trim().toLowerCase();

        let targetNode = sectionQuery
          ? store.nodes.find((n) =>
              n.title.toLowerCase().includes(sectionQuery)
            )
          : undefined;

        if (!targetNode && store.selectedNodeId !== null) {
          targetNode = store.nodes.find((n) => n.id === store.selectedNodeId);
        }
        if (!targetNode) {
          targetNode =
            store.nodes.find((n) => n.title === "Документация") ??
            store.nodes[0];
        }
        if (!targetNode) {
          throw new Error("Нет доступных разделов для сохранения заметки.");
        }

        const created = await createNoteFile(title, content);
        const itemId = await insertItem({
          node_id: targetNode.id,
          name: `${title}.md`,
          physical_path: created.filePath,
          item_type: "file",
          device_name: store.deviceInfo?.hostname ?? "Local-Device",
          tags: ["jarvis-note"],
          notes: content.slice(0, 240),
        });

        await store.refreshLocalItems();
        void notifyPeersTreeChanged();

        return {
          output: {
            ok: true,
            itemId,
            filePath: created.filePath,
            section: targetNode.title,
          },
          log: {
            name,
            args,
            resultSummary: `Создана заметка «${title}» → ${targetNode.title}`,
            ok: true,
          },
        };
      }

      case "transfer_item_to_peer": {
        const itemId = Number(args.item_id);
        const item = store.items.find((i) => i.id === itemId);
        if (!item) {
          throw new Error(`Локальный элемент id=${itemId} не найден.`);
        }

        const peer =
          store.peers.find((p) => p.id === store.activePeerId) ??
          store.peers[0];
        if (!peer) {
          throw new Error("В сети нет подключённых устройств.");
        }
        if (peer.status !== "online") {
          throw new Error(`Устройство ${peer.device_name} сейчас Offline.`);
        }

        const savedDir = await getSetting(`peer_target_dir_${peer.id}`);
        const targetDir =
          savedDir && savedDir.trim()
            ? savedDir.trim()
            : peer.os.toLowerCase().includes("win")
            ? "C:\\Users\\Public\\JarvisTransfer"
            : "~/Desktop/JarvisTransfer";

        const res = await transferToPeer(
          peer.id,
          item.physical_path,
          targetDir,
          null
        );
        await store.refreshPeersAndCache();

        return {
          output: {
            ok: true,
            peer: peer.device_name,
            filesTransferred: res.filesTransferred,
            totalBytes: res.totalBytes,
            targetDir: res.targetDir,
          },
          log: {
            name,
            args,
            resultSummary: `Передано «${item.name}» на ${peer.device_name} (${res.filesTransferred} файл.)`,
            ok: true,
          },
        };
      }

      case "send_clipboard": {
        const text = String(args.text ?? "");
        if (!text.trim()) {
          throw new Error("Пустой текст для буфера обмена.");
        }
        const peer =
          store.peers.find((p) => p.id === store.activePeerId) ??
          store.peers[0];
        if (!peer) {
          throw new Error("Нет подключённых устройств.");
        }
        if (peer.status !== "online") {
          throw new Error(`Устройство ${peer.device_name} сейчас Offline.`);
        }

        const chars = await sendClipboardToPeer(peer.id, text);
        return {
          output: { ok: true, peer: peer.device_name, chars },
          log: {
            name,
            args: { text: text.slice(0, 60) },
            resultSummary: `Отправлено в буфер ${peer.device_name} (${chars} симв.)`,
            ok: true,
          },
        };
      }

      case "get_system_status": {
        const summary = {
          localDevice: store.deviceInfo,
          sectionsCount: store.nodes.length,
          localItemsCount: store.items.length,
          peers: store.peers.map((p) => ({
            id: p.id,
            name: p.device_name,
            os: p.os,
            ip: p.last_ip,
            status: p.status,
            macAddress: p.mac_address ?? null,
          })),
          remoteCachedItemsCount: store.remoteItems.length,
          hardwareStats: store.hardwareStats,
        };
        return {
          output: summary,
          log: {
            name,
            args,
            resultSummary: `Локально ${store.items.length} элем., пиров ${store.peers.length}`,
            ok: true,
          },
        };
      }

      case "wake_pc": {
        const requestedId = args.peer_id ? Number(args.peer_id) : null;
        const peer =
          (requestedId ? store.peers.find((p) => p.id === requestedId) : null) ??
          store.peers.find((p) => p.id === store.activePeerId) ??
          store.peers[0];
        if (!peer) {
          throw new Error("В сети нет сохранённых устройств.");
        }
        const msg = await wakePeer(peer.id);
        return {
          output: { ok: true, message: msg },
          log: { name, args, resultSummary: msg, ok: true },
        };
      }

      case "lock_pc": {
        const target = String(args.target ?? "peer").toLowerCase();
        const peer =
          store.peers.find((p) => p.id === store.activePeerId) ?? store.peers[0];
        const res =
          target === "local" || !peer || peer.status !== "online"
            ? await controlLocalSession("lock")
            : await controlPeerSession(peer.id, "lock");

        return {
          output: { ok: res.ok, message: res.message },
          log: { name, args, resultSummary: res.message, ok: res.ok },
        };
      }

      case "unlock_kids_session": {
        const mins =
          args.duration_minutes !== undefined && args.duration_minutes !== null
            ? Number(args.duration_minutes)
            : 60;
        const target = String(args.target ?? "peer").toLowerCase();
        const peer =
          store.peers.find((p) => p.id === store.activePeerId) ?? store.peers[0];
        const res =
          target === "local" || !peer || peer.status !== "online"
            ? await controlLocalSession("unlock_kids", mins, "Kids")
            : await controlPeerSession(peer.id, "unlock_kids", mins, "Kids");

        return {
          output: { ok: res.ok, message: res.message, lockAt: res.lockAt ?? null },
          log: { name, args, resultSummary: res.message, ok: res.ok },
        };
      }

      default:
        throw new Error(`Неизвестный инструмент: ${name}`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      output: { ok: false, error: message },
      log: {
        name,
        args,
        resultSummary: message,
        ok: false,
      },
    };
  }
}

async function runOfflineCommand(userText: string): Promise<AgentTurnResult> {
  const trimmed = userText.trim();
  const lower = trimmed.toLowerCase();
  const store = useJarvisStore.getState();

  // 1. System status
  if (
    /^(статус|система|устройства|сводка|status|system)\b/i.test(lower) ||
    lower.includes("статус систем")
  ) {
    const { output, log } = await executeTool("get_system_status", {});
    const peersText =
      store.peers.length > 0
        ? store.peers
            .map(
              (p) =>
                `• ${p.device_name} (${p.os}, ${p.last_ip}): ${
                  p.status === "online" ? "Online" : "Offline (кэш)"
                }`
            )
            .join("\n")
        : "• Вторые устройства не подключены";

    const reply = [
      `Система работает в штатном режиме (локальный режим).`,
      `Текущее устройство: ${store.deviceInfo?.hostname ?? "Local"} (${
        store.deviceInfo?.os ?? "os"
      }, ${store.deviceInfo?.localIp ?? "127.0.0.1"}).`,
      `Разделов: ${Number(output.sectionsCount ?? 0)}, привязано элементов: ${Number(
        output.localItemsCount ?? 0
      )}, в удалённом кэше: ${Number(output.remoteCachedItemsCount ?? 0)}.`,
      `Сеть устройств:\n${peersText}`,
    ].join("\n\n");

    return { replyText: reply, toolCalls: [log], usedOfflineFallback: true };
  }

  // 2. Search items
  const searchMatch = trimmed.match(/^(?:найди|найти|поиск|search|find)\s+(.+)$/i);
  if (searchMatch) {
    const query = searchMatch[1].trim();
    const { output, log } = await executeTool("search_items", { query });
    const locals = (output.localMatches as Array<{ id: number; name: string; path: string }>) ?? [];
    const remotes = (output.remoteMatches as Array<{ name: string; section: string }>) ?? [];

    if (locals.length === 0 && remotes.length === 0) {
      return {
        replyText: `По запросу «${query}» ничего не найдено ни локально, ни в кэше второго ПК.`,
        toolCalls: [log],
        usedOfflineFallback: true,
      };
    }

    const lines: string[] = [];
    if (locals.length > 0) {
      lines.push(
        "Локально:\n" +
          locals.map((i) => `• [${i.id}] ${i.name} — ${i.path}`).join("\n")
      );
    }
    if (remotes.length > 0) {
      lines.push(
        "На втором ПК:\n" +
          remotes.map((r) => `• ${r.name} (${r.section})`).join("\n")
      );
    }

    return {
      replyText: lines.join("\n\n"),
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  // 3. Open item
  const openMatch = trimmed.match(/^(?:открой|открыть|open)\s+(.+)$/i);
  if (openMatch) {
    let targetRaw = openMatch[1].trim();
    let mode: "system" | "vscode" | "cursor" | "terminal" = "system";

    if (/\b(?:в|in)\s+(?:cursor|курсор)\b/i.test(targetRaw)) {
      mode = "cursor";
      targetRaw = targetRaw.replace(/\b(?:в|in)\s+(?:cursor|курсор)\b/gi, "").trim();
    } else if (/\b(?:в|in)\s+(?:vscode|vs\s*code|коде)\b/i.test(targetRaw)) {
      mode = "vscode";
      targetRaw = targetRaw.replace(/\b(?:в|in)\s+(?:vscode|vs\s*code|коде)\b/gi, "").trim();
    } else if (/\b(?:в|in)\s+(?:терминале|терминал|terminal)\b/i.test(targetRaw)) {
      mode = "terminal";
      targetRaw = targetRaw
        .replace(/\b(?:в|in)\s+(?:терминале|терминал|terminal)\b/gi, "")
        .trim();
    }

    const q = targetRaw.toLowerCase();
    const match = store.items.find(
      (i) => i.name.toLowerCase() === q || i.name.toLowerCase().includes(q)
    );
    if (!match) {
      return {
        replyText: `Не удалось найти локальный элемент «${targetRaw}». Попробуйте: «найди ${targetRaw}».`,
        toolCalls: [],
        usedOfflineFallback: true,
      };
    }

    const { output, log } = await executeTool("open_item", {
      item_id: match.id,
      mode,
    });
    return {
      replyText: output.ok
        ? `Открываю «${match.name}» (${mode}).`
        : `Не удалось открыть «${match.name}»: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  // 4. Create note or task
  const noteMatch = trimmed.match(
    /^(?:создай заметку|заметка|задача|note|task)[:\s]+(.+)$/i
  );
  if (noteMatch) {
    const rawBody = noteMatch[1].trim();
    const [rawTitle, ...rest] = rawBody.split("|");
    const title = rawTitle.trim().slice(0, 60) || "Заметка Jarvis";
    const content = rest.length > 0 ? rest.join("|").trim() : rawBody;

    const { output, log } = await executeTool("create_note_or_task", {
      title,
      content,
    });
    return {
      replyText: output.ok
        ? `Заметка «${title}» создана и сохранена в раздел «${String(
            output.section ?? ""
          )}».`
        : `Ошибка создания заметки: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  // 5. Send clipboard
  const clipMatch = trimmed.match(
    /^(?:отправь в буфер|буфер|clipboard)[:\s]+(.+)$/i
  );
  if (clipMatch) {
    const text = clipMatch[1].trim();
    const { output, log } = await executeTool("send_clipboard", { text });
    return {
      replyText: output.ok
        ? `Текст отправлен в буфер обмена устройства ${String(output.peer ?? "")}.`
        : `Не удалось отправить буфер: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  // 6. Transfer item
  const transferMatch = trimmed.match(
    /^(?:перенеси|отправь файл|transfer)\s+(.+)$/i
  );
  if (transferMatch) {
    const q = transferMatch[1].trim().toLowerCase();
    const match = store.items.find(
      (i) => i.name.toLowerCase() === q || i.name.toLowerCase().includes(q)
    );
    if (!match) {
      return {
        replyText: `Не найден элемент «${transferMatch[1].trim()}» для переноса.`,
        toolCalls: [],
        usedOfflineFallback: true,
      };
    }
    const { output, log } = await executeTool("transfer_item_to_peer", {
      item_id: match.id,
    });
    return {
      replyText: output.ok
        ? `Файл «${match.name}» успешно передан на ${String(output.peer ?? "")}.`
        : `Ошибка переноса: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  // 7. Wake-on-LAN / Lock / Kids session
  if (/^(?:разбуди|включи|пробуди|wake)\b/i.test(lower)) {
    const { output, log } = await executeTool("wake_pc", {});
    return {
      replyText: output.ok
        ? String(output.message)
        : `Не удалось разбудить ПК: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  if (/^(?:заблокируй|блокируй|lock)\b/i.test(lower)) {
    const target = lower.includes("этот") || lower.includes("mac") ? "local" : "peer";
    const { output, log } = await executeTool("lock_pc", { target });
    return {
      replyText: output.ok
        ? String(output.message)
        : `Ошибка блокировки: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  const kidsMatch = lower.match(/(?:kids|детск|гостев).*?(\d+)?/i);
  if (kidsMatch && (lower.includes("открой") || lower.includes("включи") || lower.includes("unlock"))) {
    const mins = kidsMatch[1] ? Number.parseInt(kidsMatch[1], 10) : 60;
    const { output, log } = await executeTool("unlock_kids_session", {
      duration_minutes: mins,
      target: "peer",
    });
    return {
      replyText: output.ok
        ? String(output.message)
        : `Ошибка открытия Kids: ${String(output.error ?? "")}`,
      toolCalls: [log],
      usedOfflineFallback: true,
    };
  }

  return {
    replyText:
      "API-ключ Gemini не задан, активен локальный offline-режим. Доступные быстрые команды:\n" +
      "• «статус системы»\n" +
      "• «найди <название или тег>»\n" +
      "• «открой <имя> [в cursor | в vscode | в терминале]»\n" +
      "• «заметка: <заголовок> | <текст>»\n" +
      "• «перенеси <имя файла/папки>»\n" +
      "• «разбуди пк» / «заблокируй пк» / «открой kids на 60 минут»\n" +
      "• «буфер: <текст>»",
    toolCalls: [],
    usedOfflineFallback: true,
  };
}

export async function runJarvisAgentTurn(
  userText: string,
  history: JarvisMessageRecord[]
): Promise<AgentTurnResult> {
  const apiKey = (await getSetting("gemini_api_key"))?.trim() ?? "";
  const model =
    (await getSetting("gemini_model"))?.trim() || "gemini-2.5-flash";

  if (!apiKey) {
    return runOfflineCommand(userText);
  }

  const contents: Array<{ role: "user" | "model"; parts: GeminiPart[] }> =
    history
      .filter((m) => m.role === "user" || m.role === "assistant")
      .slice(-14)
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));

  contents.push({
    role: "user",
    parts: [{ text: userText }],
  });

  const executedLogs: JarvisToolCallLog[] = [];

  try {
    for (let step = 0; step < 5; step++) {
      const payload = {
        systemInstruction: {
          parts: [{ text: buildSystemInstruction() }],
        },
        contents,
        tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
      };

      const raw = (await jarvisGeminiGenerate(
        apiKey,
        model,
        payload
      )) as GeminiResponse;

      const candidateParts = raw?.candidates?.[0]?.content?.parts ?? [];
      if (candidateParts.length === 0) {
        break;
      }

      contents.push({
        role: "model",
        parts: candidateParts,
      });

      const fnCalls = candidateParts.filter((p) => p.functionCall);
      if (fnCalls.length === 0) {
        const textReply = candidateParts
          .map((p) => p.text ?? "")
          .join("\n")
          .trim();

        return {
          replyText:
            textReply || "Готово. Действие выполнено.",
          toolCalls: executedLogs,
          usedOfflineFallback: false,
        };
      }

      const responseParts: GeminiPart[] = [];
      for (const callPart of fnCalls) {
        const fc = callPart.functionCall!;
        const { output, log } = await executeTool(fc.name, fc.args ?? {});
        executedLogs.push(log);
        responseParts.push({
          functionResponse: {
            name: fc.name,
            response: output,
          },
        });
      }

      contents.push({
        role: "user",
        parts: responseParts,
      });
    }

    return {
      replyText: "Команда выполнена.",
      toolCalls: executedLogs,
      usedOfflineFallback: false,
    };
  } catch (err) {
    // Graceful offline fallback if network/API fails
    const offlineRes = await runOfflineCommand(userText);
    if (offlineRes.toolCalls.length > 0) {
      return offlineRes;
    }
    const errMsg = err instanceof Error ? err.message : String(err);
    return {
      replyText: `Не удалось обратиться к Gemini API (${errMsg}).\n\n${offlineRes.replyText}`,
      toolCalls: executedLogs,
      usedOfflineFallback: true,
    };
  }
}
