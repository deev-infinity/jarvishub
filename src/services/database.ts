import Database from "@tauri-apps/plugin-sql";
import type {
  ItemRecord,
  ItemType,
  JarvisMessageAttachment,
  JarvisMessageRecord,
  JarvisToolCallLog,
  NodeRecord,
  PeerRecord,
  RemoteCachedItem,
} from "../types";
import { getDbUrl } from "./tauri";

interface RawItemRow {
  id: number;
  node_id: number;
  name: string;
  physical_path: string;
  item_type: ItemType;
  device_name: string;
  tags: string;
  notes: string;
  is_pinned: number;
  added_at: string;
}

interface RawRemoteCachedRow {
  id: number;
  peer_id: number;
  remote_item_id: number;
  node_path: string;
  name: string;
  physical_path: string;
  item_type: ItemType;
  size_bytes: number | null;
  tags: string;
  notes: string;
  synced_at: string;
}

interface SeedRootSpec {
  title: string;
  icon: string;
  children: Array<{ title: string; icon: string }>;
}

const DEFAULT_SEED_STRUCTURE: SeedRootSpec[] = [
  {
    title: "IT",
    icon: "cpu",
    children: [
      { title: "Проекты", icon: "folder-git-2" },
      { title: "Инструменты", icon: "wrench" },
      { title: "Документация", icon: "book-open" },
      { title: "Обучение", icon: "graduation-cap" },
    ],
  },
  {
    title: "Медиа",
    icon: "film",
    children: [
      { title: "Музыка", icon: "music" },
      { title: "Фильмы", icon: "clapperboard" },
      { title: "Фотогалерея", icon: "image" },
      { title: "Аудио", icon: "headphones" },
      { title: "Видео", icon: "video" },
    ],
  },
  {
    title: "Бизнес",
    icon: "briefcase",
    children: [],
  },
];

let dbInstance: Database | null = null;
let initPromise: Promise<void> | null = null;

async function getDb(): Promise<Database> {
  if (dbInstance) return dbInstance;
  const dbUrl = await getDbUrl();
  const db = await Database.load(dbUrl);
  await db.execute("PRAGMA foreign_keys = ON;");
  dbInstance = db;
  return db;
}

export async function initDatabase(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      const db = await getDb();
      await seedDefaultNodesIfEmpty(db);
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

async function seedDefaultNodesIfEmpty(db: Database): Promise<void> {
  const rows = await db.select<Array<{ count: number }>>(
    "SELECT COUNT(*) as count FROM nodes"
  );
  const count = rows[0]?.count ?? 0;
  if (count > 0) return;

  for (let rootIdx = 0; rootIdx < DEFAULT_SEED_STRUCTURE.length; rootIdx++) {
    const root = DEFAULT_SEED_STRUCTURE[rootIdx];
    const rootRes = await db.execute(
      "INSERT INTO nodes (parent_id, title, icon, sort_order) VALUES ($1, $2, $3, $4)",
      [null, root.title, root.icon, rootIdx]
    );
    const parentId = rootRes.lastInsertId;

    for (let childIdx = 0; childIdx < root.children.length; childIdx++) {
      const child = root.children[childIdx];
      await db.execute(
        "INSERT INTO nodes (parent_id, title, icon, sort_order) VALUES ($1, $2, $3, $4)",
        [parentId, child.title, child.icon, childIdx]
      );
    }
  }
}

export async function fetchAllNodes(): Promise<NodeRecord[]> {
  const db = await getDb();
  return db.select<NodeRecord[]>(
    "SELECT id, parent_id, title, icon, sort_order, created_at FROM nodes ORDER BY sort_order ASC, id ASC"
  );
}

export async function createNode(
  parentId: number | null,
  title: string,
  icon = "folder"
): Promise<number> {
  const db = await getDb();
  const orderRows = await db.select<Array<{ max_order: number | null }>>(
    parentId === null
      ? "SELECT MAX(sort_order) as max_order FROM nodes WHERE parent_id IS NULL"
      : "SELECT MAX(sort_order) as max_order FROM nodes WHERE parent_id = $1",
    parentId === null ? [] : [parentId]
  );
  const nextOrder = (orderRows[0]?.max_order ?? -1) + 1;

  const res = await db.execute(
    "INSERT INTO nodes (parent_id, title, icon, sort_order) VALUES ($1, $2, $3, $4)",
    [parentId, title.trim(), icon, nextOrder]
  );
  if (res.lastInsertId === undefined) {
    throw new Error("Не удалось получить ID созданного раздела");
  }
  return res.lastInsertId;
}

export async function renameNode(id: number, title: string): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE nodes SET title = $1 WHERE id = $2", [
    title.trim(),
    id,
  ]);
}

export async function deleteNode(id: number): Promise<void> {
  const db = await getDb();
  await db.execute("PRAGMA foreign_keys = ON;");

  const allNodes = await fetchAllNodes();
  const toDelete = new Set<number>([id]);
  let added = true;
  while (added) {
    added = false;
    for (const node of allNodes) {
      if (
        node.parent_id !== null &&
        toDelete.has(node.parent_id) &&
        !toDelete.has(node.id)
      ) {
        toDelete.add(node.id);
        added = true;
      }
    }
  }

  for (const nodeId of Array.from(toDelete)) {
    await db.execute("DELETE FROM items WHERE node_id = $1", [nodeId]);
  }
  await db.execute("DELETE FROM nodes WHERE id = $1", [id]);
}

function parseTagsJson(tagsRaw: string): string[] {
  try {
    const raw = JSON.parse(tagsRaw);
    if (Array.isArray(raw)) {
      return raw.filter((t): t is string => typeof t === "string");
    }
  } catch {
    // ignore invalid json
  }
  return [];
}

function parseRawItem(row: RawItemRow): ItemRecord {
  return {
    ...row,
    tags: parseTagsJson(row.tags),
    is_pinned: Boolean(row.is_pinned),
  };
}

export async function fetchAllItems(): Promise<ItemRecord[]> {
  const db = await getDb();
  const rows = await db.select<RawItemRow[]>(
    "SELECT id, node_id, name, physical_path, item_type, device_name, tags, notes, is_pinned, added_at FROM items ORDER BY is_pinned DESC, added_at DESC, id DESC"
  );
  return rows.map(parseRawItem);
}

export interface CreateItemInput {
  node_id: number;
  name: string;
  physical_path: string;
  item_type: ItemType;
  device_name: string;
  tags?: string[];
  notes?: string;
  is_pinned?: boolean;
}

export async function insertItem(input: CreateItemInput): Promise<number> {
  const db = await getDb();
  const existing = await db.select<Array<{ id: number }>>(
    "SELECT id FROM items WHERE node_id = $1 AND physical_path = $2 LIMIT 1",
    [input.node_id, input.physical_path]
  );
  if (existing.length > 0) {
    throw new Error(`Элемент "${input.name}" уже привязан к этому разделу.`);
  }

  const res = await db.execute(
    `INSERT INTO items (node_id, name, physical_path, item_type, device_name, tags, notes, is_pinned)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      input.node_id,
      input.name,
      input.physical_path,
      input.item_type,
      input.device_name,
      JSON.stringify(input.tags ?? []),
      input.notes ?? "",
      input.is_pinned ? 1 : 0,
    ]
  );
  if (res.lastInsertId === undefined) {
    throw new Error("Не удалось сохранить элемент в базу данных");
  }
  return res.lastInsertId;
}

export async function updateItemMeta(
  id: number,
  tags: string[],
  notes: string,
  isPinned: boolean
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE items SET tags = $1, notes = $2, is_pinned = $3 WHERE id = $4",
    [JSON.stringify(tags), notes, isPinned ? 1 : 0, id]
  );
}

export async function deleteItem(id: number): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM items WHERE id = $1", [id]);
}

export async function fetchAllPeers(): Promise<PeerRecord[]> {
  const db = await getDb();
  return db.select<PeerRecord[]>(
    "SELECT id, device_name, os, last_ip, port, pairing_secret, status, last_seen_at, mac_address FROM peers ORDER BY id ASC"
  );
}

export async function deletePeer(peerId: number): Promise<void> {
  const db = await getDb();
  await db.execute("PRAGMA foreign_keys = ON;");
  await db.execute("DELETE FROM remote_items_cache WHERE peer_id = $1", [
    peerId,
  ]);
  await db.execute("DELETE FROM peers WHERE id = $1", [peerId]);
}

export async function fetchRemoteCachedItems(
  peerId: number
): Promise<RemoteCachedItem[]> {
  const db = await getDb();
  const rows = await db.select<RawRemoteCachedRow[]>(
    "SELECT id, peer_id, remote_item_id, node_path, name, physical_path, item_type, size_bytes, tags, notes, synced_at FROM remote_items_cache WHERE peer_id = $1 ORDER BY node_path ASC, name ASC",
    [peerId]
  );
  return rows.map((row) => ({
    ...row,
    tags: parseTagsJson(row.tags),
  }));
}

export async function saveSetting(key: string, value: string): Promise<void> {
  const db = await getDb();
  await db.execute(
    "INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value]
  );
}

export async function getSetting(key: string): Promise<string | null> {
  const db = await getDb();
  const rows = await db.select<Array<{ value: string }>>(
    "SELECT value FROM app_settings WHERE key = $1 LIMIT 1",
    [key]
  );
  return rows[0]?.value ?? null;
}

interface RawJarvisMessageRow {
  id: number;
  role: "user" | "assistant" | "system";
  content: string;
  tool_calls_json: string | null;
  attachment_json?: string | null;
  created_at: string;
}

export async function fetchJarvisMessages(): Promise<JarvisMessageRecord[]> {
  const db = await getDb();
  const rows = await db.select<RawJarvisMessageRow[]>(
    "SELECT id, role, content, tool_calls_json, attachment_json, created_at FROM jarvis_messages ORDER BY id ASC LIMIT 200"
  );
  return rows.map((row) => {
    let toolCalls: JarvisToolCallLog[] = [];
    if (row.tool_calls_json) {
      try {
        const parsed = JSON.parse(row.tool_calls_json);
        if (Array.isArray(parsed)) toolCalls = parsed;
      } catch {
        toolCalls = [];
      }
    }
    let attachment: JarvisMessageAttachment | null = null;
    if (row.attachment_json) {
      try {
        const parsed = JSON.parse(row.attachment_json);
        if (parsed && parsed.kind === "image" && typeof parsed.base64 === "string") {
          attachment = parsed as JarvisMessageAttachment;
        }
      } catch {
        attachment = null;
      }
    }
    return {
      id: row.id,
      role: row.role,
      content: row.content,
      tool_calls: toolCalls,
      attachment,
      created_at: row.created_at,
    };
  });
}

export async function insertJarvisMessage(
  role: "user" | "assistant" | "system",
  content: string,
  toolCalls: JarvisToolCallLog[] = [],
  attachment: JarvisMessageAttachment | null = null
): Promise<number> {
  const db = await getDb();
  const res = await db.execute(
    "INSERT INTO jarvis_messages (role, content, tool_calls_json, attachment_json) VALUES ($1, $2, $3, $4)",
    [
      role,
      content,
      toolCalls.length > 0 ? JSON.stringify(toolCalls) : null,
      attachment ? JSON.stringify(attachment) : null,
    ]
  );
  return res.lastInsertId ?? 0;
}

export async function clearJarvisMessages(): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM jarvis_messages");
}
