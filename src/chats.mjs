import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const MAX_TITLE = 70;
const MAX_MESSAGES = 400;
const MAX_MEDIA = 200;

function rid(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
}

function cleanTitle(raw) {
  const t = String(raw ?? "").replace(/\s+/g, " ").trim();
  return t.length > MAX_TITLE ? t.slice(0, MAX_TITLE - 1).trimEnd() + "…" : t;
}

function titleFromMessages(messages) {
  const first = messages.find((m) => m.role === "user" && String(m.content || "").trim());
  return first ? cleanTitle(first.content) : "";
}

function jsonOrNull(v) {
  if (v === undefined || v === null) return null;
  try {
    return JSON.stringify(v);
  } catch {
    return null;
  }
}

function parseJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const IMG_RE = /\.(png|jpe?g|webp|gif|avif|bmp)(\?|#|$)/i;

/** Collects image links that appear in chat messages (markdown images and bare image URLs). */
function mediaFromMessages(messages) {
  const out = [];
  const seen = new Set();
  const add = (url, alt, role) => {
    const u = String(url || "").trim();
    if (!/^https?:\/\//i.test(u) || seen.has(u)) return;
    seen.add(u);
    let title = String(alt || "").trim();
    if (!title) {
      try {
        title = decodeURIComponent(u.split("?")[0].split("#")[0].split("/").pop() || "");
      } catch {
        title = u.split("/").pop() || "";
      }
    }
    out.push({ kind: "image", url: u, title: title.slice(0, 120), source: role === "user" ? "given" : "chat" });
  };
  for (const m of messages) {
    const text = String(m.content || "");
    const md = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let hit;
    while ((hit = md.exec(text)) !== null) add(hit[2], hit[1], m.role);
    const bare = /https?:\/\/[^\s<>"'`)\]]+/g;
    while ((hit = bare.exec(text)) !== null) {
      const u = hit[0].replace(/[.,;:!?]+$/, "");
      if (IMG_RE.test(u.split("#")[0].split("?")[0])) add(u, "", m.role);
    }
  }
  return out;
}

export function createChatStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "fusionrelay.db");
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chats (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT 'New chat',
      project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      model TEXT NOT NULL DEFAULT 'auto',
      style TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      extra TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, seq);
    CREATE INDEX IF NOT EXISTS idx_chats_updated ON chats(updated_at DESC);
    CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT 'image',
      url TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL DEFAULT '',
      prompt TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'chat',
      created_at INTEGER NOT NULL
    );
  `);

  const q = {
    projects: db.prepare("SELECT id, name, created_at AS createdAt, updated_at AS updatedAt FROM projects ORDER BY created_at ASC"),
    project: db.prepare("SELECT id, name, created_at AS createdAt, updated_at AS updatedAt FROM projects WHERE id = ?"),
    addProject: db.prepare("INSERT INTO projects (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)"),
    renameProject: db.prepare("UPDATE projects SET name = ?, updated_at = ? WHERE id = ?"),
    delProject: db.prepare("DELETE FROM projects WHERE id = ?"),
    unfileProjectChats: db.prepare("UPDATE chats SET project_id = NULL WHERE project_id = ?"),

    chat: db.prepare(`SELECT c.id, c.title, c.project_id AS projectId, c.created_at AS createdAt, c.updated_at AS updatedAt, c.model, c.style,
      (SELECT COUNT(*) FROM messages m WHERE m.chat_id = c.id) AS messageCount,
      (SELECT m.content FROM messages m WHERE m.chat_id = c.id AND m.role = 'user' ORDER BY m.seq ASC LIMIT 1) AS preview
      FROM chats c WHERE c.id = ?`),
    chats: db.prepare(`SELECT c.id, c.title, c.project_id AS projectId, c.created_at AS createdAt, c.updated_at AS updatedAt, c.model, c.style,
      (SELECT COUNT(*) FROM messages m WHERE m.chat_id = c.id) AS messageCount,
      (SELECT m.content FROM messages m WHERE m.chat_id = c.id AND m.role = 'user' ORDER BY m.seq ASC LIMIT 1) AS preview
      FROM chats c ORDER BY c.updated_at DESC LIMIT 500`),
    addChat: db.prepare("INSERT INTO chats (id, title, project_id, created_at, updated_at, model, style) VALUES (?, ?, ?, ?, ?, ?, ?)"),
    touchChat: db.prepare("UPDATE chats SET updated_at = ?, model = ?, style = ? WHERE id = ?"),
    setTitle: db.prepare("UPDATE chats SET title = ? WHERE id = ?"),
    setProject: db.prepare("UPDATE chats SET project_id = ?, updated_at = ? WHERE id = ?"),
    delChat: db.prepare("DELETE FROM chats WHERE id = ?"),

    messages: db.prepare("SELECT id, role, content, extra, created_at AS createdAt FROM messages WHERE chat_id = ? ORDER BY seq ASC"),
    delMessages: db.prepare("DELETE FROM messages WHERE chat_id = ?"),
    addMessage: db.prepare("INSERT INTO messages (id, chat_id, seq, role, content, extra, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"),

    media: db.prepare("SELECT id, kind, url, title, prompt, source, created_at AS createdAt FROM media ORDER BY created_at DESC LIMIT ?"),
    addMedia: db.prepare("INSERT OR IGNORE INTO media (id, kind, url, title, prompt, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"),
    delMedia: db.prepare("DELETE FROM media WHERE id = ?"),
    countMediaUrl: db.prepare("SELECT id FROM media WHERE url = ?"),
  };

  function summary(row) {
    if (!row) return null;
    return {
      id: row.id,
      title: row.title,
      projectId: row.projectId || null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      model: row.model || "auto",
      style: row.style || "",
      messageCount: Number(row.messageCount) || 0,
      preview: cleanTitle(row.preview || ""),
    };
  }

  function listProjects() {
    return q.projects.all();
  }

  function createProject(rawName) {
    const name = cleanTitle(rawName);
    if (!name) return null;
    const id = rid("prj");
    const now = Date.now();
    q.addProject.run(id, name, now, now);
    return q.project.get(id);
  }

  function renameProject(id, rawName) {
    const name = cleanTitle(rawName);
    if (!name) return null;
    const cur = q.project.get(id);
    if (!cur) return null;
    q.renameProject.run(name, Date.now(), id);
    return q.project.get(id);
  }

  function deleteProject(id) {
    const cur = q.project.get(id);
    if (!cur) return false;
    db.exec("BEGIN");
    try {
      q.unfileProjectChats.run(id);
      q.delProject.run(id);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    return true;
  }

  function listChats() {
    return q.chats.all().map(summary);
  }

  function getChat(id) {
    const row = q.chat.get(id);
    if (!row) return null;
    const messages = q.messages.all(id).map((m) => {
      const extra = parseJson(m.extra) || {};
      return { id: m.id, role: m.role, content: m.content, ...extra, createdAt: m.createdAt };
    });
    return { ...summary(row), messages };
  }

  function createChat({ id, title, projectId, model, style } = {}) {
    const now = Date.now();
    const chatId = id && /^chat_[a-z0-9]+$/i.test(id) ? id : rid("chat");
    const existing = q.chat.get(chatId);
    if (existing) return summary(existing);
    const project = projectId ? q.project.get(projectId) : null;
    q.addChat.run(chatId, cleanTitle(title) || "New chat", project ? project.id : null, now, now, String(model || "auto").slice(0, 200), String(style || "").slice(0, 60));
    return summary(q.chat.get(chatId));
  }

  function updateChat(id, patch = {}) {
    const row = q.chat.get(id);
    if (!row) return null;
    if (patch.title !== undefined) {
      const t = cleanTitle(patch.title) || "New chat";
      q.setTitle.run(t, id);
    }
    if ("projectId" in patch) {
      const project = patch.projectId ? q.project.get(String(patch.projectId)) : null;
      q.setProject.run(project ? project.id : null, Date.now(), id);
    }
    return summary(q.chat.get(id));
  }

  function deleteChat(id) {
    const row = q.chat.get(id);
    if (!row) return false;
    q.delChat.run(id);
    return true;
  }

  function saveMessages(chatId, rawMessages, opts = {}) {
    const row = q.chat.get(chatId);
    if (!row) return null;
    const messages = (Array.isArray(rawMessages) ? rawMessages : [])
      .filter((m) => m && m.streaming !== true && (m.role === "user" || m.role === "assistant" || m.role === "system"))
      .slice(-MAX_MESSAGES)
      .map((m) => {
        const extra = {};
        if (m.meta && typeof m.meta === "object") extra.meta = m.meta;
        if (m.error) extra.error = String(m.error).slice(0, 2000);
        if (m.usage && typeof m.usage === "object") extra.usage = m.usage;
        if (m.activeDraft !== undefined && m.activeDraft !== null) extra.activeDraft = m.activeDraft;
        if (Number.isFinite(m.startedAt)) extra.startedAt = m.startedAt;
        if (Number.isFinite(m.endedAt)) extra.endedAt = m.endedAt;
        return {
          id: String(m.id || rid("m")).slice(0, 80),
          role: m.role,
          content: String(m.content ?? ""),
          extra: Object.keys(extra).length ? jsonOrNull(extra) : null,
        };
      });
    const now = Date.now();
    db.exec("BEGIN");
    try {
      q.delMessages.run(chatId);
      messages.forEach((m, i) => q.addMessage.run(m.id, chatId, i, m.role, m.content, m.extra, now + i));
      const auto = titleFromMessages(messages);
      const keepTitle = row.title && row.title !== "New chat" && opts.keepTitle !== false;
      if (auto && !keepTitle) q.setTitle.run(auto, chatId);
      q.touchChat.run(now, String(opts.model || row.model || "auto").slice(0, 200), String(opts.style ?? row.style ?? "").slice(0, 60), chatId);
      for (const item of mediaFromMessages(messages)) {
        q.addMedia.run(rid("med"), item.kind, item.url, item.title, "", item.source, now);
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    return summary(q.chat.get(chatId));
  }

  function listMedia(limit = 120) {
    return q.media.all(Math.max(1, Math.min(MAX_MEDIA, Number(limit) || 120)));
  }

  function deleteMedia(id) {
    const before = db.prepare("SELECT id FROM media WHERE id = ?").get(id);
    if (!before) return false;
    q.delMedia.run(id);
    return true;
  }

  function close() {
    try {
      db.close();
    } catch {}
  }

  return {
    dbPath,
    listProjects,
    createProject,
    renameProject,
    deleteProject,
    listChats,
    getChat,
    createChat,
    updateChat,
    deleteChat,
    saveMessages,
    listMedia,
    deleteMedia,
    close,
  };
}
