import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { createMemoryStore } from "./memory.mjs";

const MAX_TITLE = 70;
const MAX_MESSAGES = 400;
const MAX_MEDIA = 250;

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
function mediaFromMessages(messages, chatId = "") {
  const out = [];
  const seen = new Set();
  const add = (url, alt, role, msgId, promptText) => {
    const u = String(url || "").trim();
    if (!/^(\/generated\/|https?:\/\/)/i.test(u) || seen.has(u)) return;
    seen.add(u);
    let title = String(alt || "").trim();
    if (!title) {
      try {
        title = decodeURIComponent(u.split("?")[0].split("#")[0].split("/").pop() || "");
      } catch {
        title = u.split("/").pop() || "";
      }
    }
    out.push({
      kind: "image",
      url: u,
      title: title.slice(0, 120),
      prompt: cleanTitle(promptText || ""),
      source: role === "user" ? "given" : "chat",
      chatId,
      msgId: msgId || "",
    });
  };
  for (const m of messages) {
    const text = String(m.content || "");
    const md = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let hit;
    while ((hit = md.exec(text)) !== null) add(hit[2], hit[1], m.role, m.id, m.role === "user" ? text : "");
    const bare = /https?:\/\/[^\s<>"'`)\]]+/g;
    while ((hit = bare.exec(text)) !== null) {
      const u = hit[0].replace(/[.,;:!?]+$/, "");
      if (IMG_RE.test(u.split("#")[0].split("?")[0])) add(u, "", m.role, m.id, m.role === "user" ? text : "");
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
      chat_id TEXT NOT NULL DEFAULT '',
      msg_id TEXT NOT NULL DEFAULT '',
      lang TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      bytes INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS deleted_media (
      url TEXT PRIMARY KEY,
      deleted_at INTEGER NOT NULL
    );
  `);

  // Non-destructive column migrations for existing databases
  const mediaCols = new Set(db.prepare("PRAGMA table_info(media)").all().map((c) => c.name));
  for (const [col, def] of [
    ["chat_id", "TEXT NOT NULL DEFAULT ''"],
    ["msg_id", "TEXT NOT NULL DEFAULT ''"],
    ["lang", "TEXT NOT NULL DEFAULT ''"],
    ["content", "TEXT NOT NULL DEFAULT ''"],
    ["bytes", "INTEGER NOT NULL DEFAULT 0"],
  ]) {
    if (!mediaCols.has(col)) db.exec(`ALTER TABLE media ADD COLUMN ${col} ${def};`);
  }

  const memory = createMemoryStore(db);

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

    media: db.prepare("SELECT id, kind, url, title, prompt, source, chat_id AS chatId, msg_id AS msgId, lang, content, bytes, created_at AS createdAt FROM media ORDER BY created_at DESC LIMIT ?"),
    getMediaById: db.prepare("SELECT id, kind, url, title, prompt, source, chat_id AS chatId, msg_id AS msgId, lang, content, bytes, created_at AS createdAt FROM media WHERE id = ?"),
    getMediaByUrl: db.prepare("SELECT id, kind, url, title, prompt, source, chat_id AS chatId, msg_id AS msgId, lang, content, bytes, created_at AS createdAt FROM media WHERE url = ?"),
    addMedia: db.prepare("INSERT OR IGNORE INTO media (id, kind, url, title, prompt, source, chat_id, msg_id, lang, content, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"),
    upsertMedia: db.prepare(`INSERT INTO media (id, kind, url, title, prompt, source, chat_id, msg_id, lang, content, bytes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(url) DO UPDATE SET
        kind = excluded.kind,
        title = COALESCE(NULLIF(excluded.title, ''), media.title),
        prompt = COALESCE(NULLIF(excluded.prompt, ''), media.prompt),
        source = excluded.source,
        chat_id = COALESCE(NULLIF(excluded.chat_id, ''), media.chat_id),
        msg_id = COALESCE(NULLIF(excluded.msg_id, ''), media.msg_id),
        lang = COALESCE(NULLIF(excluded.lang, ''), media.lang),
        content = COALESCE(NULLIF(excluded.content, ''), media.content),
        bytes = CASE WHEN excluded.bytes > 0 THEN excluded.bytes ELSE media.bytes END,
        created_at = excluded.created_at`),
    delMedia: db.prepare("DELETE FROM media WHERE id = ?"),
    delMediaByUrl: db.prepare("DELETE FROM media WHERE url = ?"),
    isDeletedMedia: db.prepare("SELECT url FROM deleted_media WHERE url = ?"),
    markDeletedMedia: db.prepare("INSERT OR REPLACE INTO deleted_media (url, deleted_at) VALUES (?, ?)"),
    unmarkDeletedMedia: db.prepare("DELETE FROM deleted_media WHERE url = ?"),
    countMediaUrl: db.prepare("SELECT COUNT(*) AS n FROM media WHERE url = ?"),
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

  const generatedDir = path.join(dataDir, "generated");
  fs.mkdirSync(generatedDir, { recursive: true });

  const IMG_MIME_EXT = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/avif": "avif",
    "image/bmp": "bmp",
    "image/svg+xml": "svg",
  };
  const SAFE_FILE_EXT = new Set(["txt", "md", "json", "csv", "js", "mjs", "ts", "tsx", "jsx", "py", "html", "htm", "svg", "css", "xml", "yml", "yaml", "sql", "log", "sh", "pdf"]);

  function persistDataImage(dataUrl, rawName = "") {
    const m = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(String(dataUrl || ""));
    if (!m) return null;
    const mime = m[1].toLowerCase();
    const ext = IMG_MIME_EXT[mime] || "png";
    const buf = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
    if (!buf.length || buf.length > 8 * 1024 * 1024) return null;
    const hash = crypto.createHash("sha1").update(buf).digest("hex").slice(0, 16);
    const fname = `att_${hash}.${ext}`;
    const full = path.join(generatedDir, fname);
    if (!fs.existsSync(full)) fs.writeFileSync(full, buf);
    return { url: `/generated/${fname}`, mime, size: buf.length, title: String(rawName || fname).slice(0, 120) };
  }

  function persistFileAttachment(att) {
    const name = String(att?.name || "file.txt").slice(0, 120);
    const rawExt = path.extname(name).replace(/^\./, "").toLowerCase();
    const ext = SAFE_FILE_EXT.has(rawExt) ? rawExt : "txt";
    const text = typeof att?.text === "string" ? att.text : "";
    if (!text) return null;
    const buf = Buffer.from(text.slice(0, 300000), "utf8");
    const hash = crypto.createHash("sha1").update(`${name}\n`).update(buf).digest("hex").slice(0, 16);
    const fname = `file_${hash}.${ext}`;
    const full = path.join(generatedDir, fname);
    if (!fs.existsSync(full)) fs.writeFileSync(full, buf);
    return { url: `/generated/${fname}`, size: att.size || buf.length, title: name };
  }

  function extForStorage(kind, lang, title) {
    const titleExt = path.extname(String(title || "")).replace(/^\./, "").toLowerCase();
    if (SAFE_FILE_EXT.has(titleExt)) return titleExt;
    const l = String(lang || "").toLowerCase();
    if (kind === "html" || l === "html" || l === "htm") return "html";
    if (kind === "svg" || l === "svg") return "svg";
    if (kind === "doc") return l === "csv" ? "csv" : l === "json" ? "json" : l === "txt" ? "txt" : "md";
    if (SAFE_FILE_EXT.has(l)) return l;
    if (l === "javascript") return "js";
    if (l === "typescript") return "ts";
    if (l === "python") return "py";
    if (l === "bash" || l === "shell") return "sh";
    return "txt";
  }

  function normalizeAndPersistAttachments(rawAtts, role, now, { chatId = "", msgId = "", userPrompt = "" } = {}) {
    if (!Array.isArray(rawAtts) || !rawAtts.length) return { saved: [], mediaItems: [] };
    const saved = [];
    const mediaItems = [];
    for (const a of rawAtts.slice(0, 8)) {
      if (!a || typeof a !== "object") continue;
      const kind = a.kind === "image" ? "image" : "file";
      const name = String(a.name || (kind === "image" ? "image.png" : "file")).slice(0, 120);
      const mime = String(a.mime || (kind === "image" ? "image/png" : "text/plain")).slice(0, 80);
      let url = typeof a.url === "string" && /^(\/generated\/|https?:\/\/)/i.test(a.url) ? a.url : "";
      let size = Number(a.size) || 0;
      if (kind === "image" && !url && a.dataUrl) {
        const stored = persistDataImage(a.dataUrl, name);
        if (stored) {
          url = stored.url;
          size = stored.size;
        }
      } else if (kind === "file" && !url && a.text) {
        const stored = persistFileAttachment(a);
        if (stored) {
          url = stored.url;
          size = stored.size;
        }
      }
      const item = {
        id: String(a.id || rid("att")).slice(0, 80),
        kind,
        name,
        mime,
        size,
        ...(url ? { url } : {}),
        ...(kind === "file" && typeof a.text === "string" && a.text.length <= 24000 ? { text: a.text } : {}),
      };
      saved.push(item);
      if (url) {
        mediaItems.push({
          kind,
          url,
          title: name,
          source: role === "user" ? "given" : "chat",
          prompt: role === "user" ? cleanTitle(userPrompt) : "",
          chatId,
          msgId,
          content: kind === "file" && typeof a.text === "string" ? a.text.slice(0, 12000) : "",
          bytes: size,
          createdAt: now,
        });
      }
    }
    return { saved, mediaItems };
  }

  function saveMessages(chatId, rawMessages, opts = {}) {
    const row = q.chat.get(chatId);
    if (!row) return null;
    const now = Date.now();
    const extraMedia = [];
    const savedAttsByMsgId = {};
    const messages = (Array.isArray(rawMessages) ? rawMessages : [])
      .filter((m) => m && m.streaming !== true && (m.role === "user" || m.role === "assistant" || m.role === "system"))
      .slice(-MAX_MESSAGES)
      .map((m) => {
        const msgId = String(m.id || rid("m")).slice(0, 80);
        const contentStr = String(m.content ?? "");
        const extra = {};
        if (Array.isArray(m.attachments) && m.attachments.length) {
          const { saved, mediaItems } = normalizeAndPersistAttachments(m.attachments, m.role, now, {
            chatId,
            msgId,
            userPrompt: m.role === "user" ? contentStr : "",
          });
          if (saved.length) {
            extra.attachments = saved;
            savedAttsByMsgId[msgId] = saved;
          }
          if (mediaItems.length) extraMedia.push(...mediaItems);
        }
        if (m.role === "user" && contentStr.trim().length >= 8) {
          extraMedia.push({
            kind: "input",
            url: `input://${chatId}/${msgId}`,
            title: cleanTitle(contentStr) || "User input",
            prompt: contentStr.slice(0, 600),
            source: "given",
            chatId,
            msgId,
            lang: "text",
            content: contentStr.slice(0, 20000),
            bytes: Buffer.byteLength(contentStr, "utf8"),
            createdAt: now,
          });
        }
        if (m.meta && typeof m.meta === "object") extra.meta = m.meta;
        if (m.error) extra.error = String(m.error).slice(0, 2000);
        if (m.usage && typeof m.usage === "object") extra.usage = m.usage;
        if (m.activeDraft !== undefined && m.activeDraft !== null) extra.activeDraft = m.activeDraft;
        if (Number.isFinite(m.startedAt)) extra.startedAt = m.startedAt;
        if (Number.isFinite(m.endedAt)) extra.endedAt = m.endedAt;
        return {
          id: msgId,
          role: m.role,
          content: contentStr,
          extra: Object.keys(extra).length ? jsonOrNull(extra) : null,
        };
      });
    db.exec("BEGIN");
    try {
      q.delMessages.run(chatId);
      messages.forEach((m, i) => q.addMessage.run(m.id, chatId, i, m.role, m.content, m.extra, now + i));
      const auto = titleFromMessages(messages);
      const keepTitle = row.title && row.title !== "New chat" && opts.keepTitle !== false;
      if (auto && !keepTitle) q.setTitle.run(auto, chatId);
      q.touchChat.run(now, String(opts.model || row.model || "auto").slice(0, 200), String(opts.style ?? row.style ?? "").slice(0, 60), chatId);
      for (const item of extraMedia) {
        if (q.isDeletedMedia.get(item.url)) continue;
        q.addMedia.run(rid("med"), item.kind, item.url, item.title || "", item.prompt || "", item.source || "chat", item.chatId || chatId, item.msgId || "", item.lang || "", item.content || "", item.bytes || 0, item.createdAt || now);
      }
      for (const item of mediaFromMessages(messages, chatId)) {
        if (q.isDeletedMedia.get(item.url)) continue;
        q.addMedia.run(rid("med"), item.kind, item.url, item.title, item.prompt || "", item.source, chatId, item.msgId || "", "", "", 0, now);
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    try {
      memory.indexChatMessages(chatId, messages);
    } catch {}
    return { ...summary(q.chat.get(chatId)), savedAttachments: savedAttsByMsgId };
  }

  /** Explicitly store a generated code preview, HTML, SVG, document, image, or user input into Storage. */
  function saveStorageItem({ kind = "code", title = "", lang = "", content = "", url = "", prompt = "", chatId = "", msgId = "", source = "stored" } = {}) {
    const now = Date.now();
    const cleanKind = ["image", "html", "svg", "code", "doc", "file", "input"].includes(kind) ? kind : "code";
    const textBody = String(content ?? "");
    let finalUrl = String(url || "").trim();
    let bytes = textBody ? Buffer.byteLength(textBody, "utf8") : 0;

    if (!finalUrl && textBody) {
      const ext = extForStorage(cleanKind, lang, title);
      const buf = Buffer.from(textBody.slice(0, 500_000), "utf8");
      const hash = crypto.createHash("sha1").update(`${cleanKind}:${lang}:${title}\n`).update(buf).digest("hex").slice(0, 16);
      const fname = `store_${hash}.${ext}`;
      const full = path.join(generatedDir, fname);
      fs.writeFileSync(full, buf);
      finalUrl = `/generated/${fname}`;
      bytes = buf.length;
    } else if (!finalUrl && cleanKind === "input" && prompt) {
      finalUrl = `input://${chatId || "manual"}/${msgId || rid("in")}`;
      bytes = Buffer.byteLength(prompt, "utf8");
    }

    if (!finalUrl) return null;
    q.unmarkDeletedMedia.run(finalUrl);
    const id = rid("med");
    const safeTitle = String(title || (cleanKind === "input" ? cleanTitle(prompt) : `stored.${extForStorage(cleanKind, lang, title)}`)).slice(0, 120);
    q.upsertMedia.run(
      id,
      cleanKind,
      finalUrl,
      safeTitle,
      String(prompt || "").slice(0, 600),
      String(source || "stored").slice(0, 30),
      String(chatId || "").slice(0, 80),
      String(msgId || "").slice(0, 80),
      String(lang || "").slice(0, 30),
      textBody.slice(0, 60000),
      bytes,
      now,
    );
    return q.getMediaByUrl.get(finalUrl);
  }

  function listMedia(limit = 150) {
    return q.media.all(Math.max(1, Math.min(MAX_MEDIA, Number(limit) || 150)));
  }

  function markMediaDeleted(url) {
    const u = String(url || "").trim();
    if (!u) return;
    q.markDeletedMedia.run(u, Date.now());
    q.delMediaByUrl.run(u);
  }

  function deleteMedia(id) {
    const row = q.getMediaById.get(id);
    if (!row) return false;
    q.delMedia.run(id);
    if (row.url) {
      q.markDeletedMedia.run(row.url, Date.now());
      if (row.url.startsWith("/generated/")) {
        const remain = q.countMediaUrl.get(row.url)?.n || 0;
        if (!remain) {
          try {
            fs.unlinkSync(path.join(generatedDir, path.basename(row.url)));
          } catch {}
        }
      }
    }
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
    saveStorageItem,
    listMedia,
    markMediaDeleted,
    deleteMedia,
    memory,
    close,
  };
}
