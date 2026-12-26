/* ============================================================
   Cross-Chat Persistent Memory System
   Powered by @orama/orama (github.com/oramasearch/orama)
   for BM25 + typo-tolerant full-text search, persisted in
   SQLite (fusionrelay.db).
   ============================================================ */

import crypto from "node:crypto";
import { create, insert, insertMultiple, search } from "@orama/orama";

export const MEMORY_ENGINE = "@orama/orama (oramasearch/orama)";

function mid() {
  return "mem_" + crypto.randomBytes(6).toString("hex");
}

const STOP = new Set(
  "the and for with that this from what which who when where why how is are was were does do did of in on to a an it its you your me my i we our they their them can could would should will have has had been be was were just like really please tell about give show find ok okay hey hi hello yes no".split(" "),
);

function cleanText(s, max = 500) {
  return String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Extract durable user facts/preferences worth remembering across chats. */
export function extractMemoryFacts(text) {
  const raw = String(text || "").trim();
  if (!raw || raw.length < 8 || raw.length > 2000) return [];
  const facts = [];
  const patterns = [
    /\b(?:remember (?:that )?|note (?:that )?|don'?t forget (?:that )?)([^.!?\n]{6,220})/gi,
    /\b(?:my name is|i'?m called|call me)\s+([^.,!?\n]{2,60})/gi,
    /\b(?:i (?:always |usually )?(?:prefer|like|use|work with|build with|am building|am working on|live in))\s+([^.!?\n]{4,180})/gi,
    /\b(?:our (?:project|app|stack|repo|team) (?:is|uses))\s+([^.!?\n]{4,180})/gi,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(raw)) !== null) {
      const snippet = cleanText(m[0], 240);
      if (snippet.length >= 10 && !facts.some((f) => f.toLowerCase() === snippet.toLowerCase())) {
        facts.push(snippet);
      }
      if (facts.length >= 3) break;
    }
    if (facts.length >= 3) break;
  }
  return facts;
}

function queryTokens(q) {
  return String(q || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP.has(w))
    .slice(0, 14)
    .join(" ");
}

export function createMemoryStore(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT 'fact',
      chat_id TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      content TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '',
      importance REAL NOT NULL DEFAULT 1.0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_memories_updated ON memories(updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_memories_chat ON memories(chat_id);
  `);

  const q = {
    all: db.prepare("SELECT id, kind, chat_id AS chatId, role, content, tags, importance, created_at AS createdAt, updated_at AS updatedAt FROM memories ORDER BY updated_at DESC LIMIT 1000"),
    get: db.prepare("SELECT id, kind, chat_id AS chatId, role, content, tags, importance, created_at AS createdAt, updated_at AS updatedAt FROM memories WHERE id = ?"),
    findDup: db.prepare("SELECT id FROM memories WHERE lower(content) = lower(?) LIMIT 1"),
    insert: db.prepare("INSERT INTO memories (id, kind, chat_id, role, content, tags, importance, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"),
    touch: db.prepare("UPDATE memories SET updated_at = ?, importance = MIN(5.0, importance + 0.25) WHERE id = ?"),
    del: db.prepare("DELETE FROM memories WHERE id = ?"),
    delByChatTurn: db.prepare("DELETE FROM memories WHERE chat_id = ? AND kind = 'turn'"),
    clear: db.prepare("DELETE FROM memories"),
  };

  let oramaDb = null;

  function toDoc(row) {
    return {
      id: row.id,
      kind: String(row.kind || "fact"),
      chatId: String(row.chatId || ""),
      role: String(row.role || "user"),
      content: String(row.content || ""),
      tags: String(row.tags || ""),
      importance: Number(row.importance) || 1.0,
      createdAt: Number(row.createdAt) || Date.now(),
      updatedAt: Number(row.updatedAt) || Date.now(),
    };
  }

  function buildIndex() {
    oramaDb = create({
      schema: {
        id: "string",
        kind: "string",
        chatId: "string",
        role: "string",
        content: "string",
        tags: "string",
        importance: "number",
        createdAt: "number",
        updatedAt: "number",
      },
    });
    const rows = q.all.all();
    if (rows.length) {
      insertMultiple(oramaDb, rows.map(toDoc));
    }
  }

  buildIndex();

  function add({ content, kind = "fact", chatId = null, role = "user", tags = "", importance = 1.0 } = {}) {
    const clean = cleanText(content, 600);
    if (!clean || clean.length < 4) return null;
    const dup = q.findDup.get(clean);
    if (dup) {
      q.touch.run(Date.now(), dup.id);
      buildIndex();
      return q.get.get(dup.id);
    }
    const id = mid();
    const now = Date.now();
    q.insert.run(id, String(kind || "fact").slice(0, 24), chatId || null, String(role || "user").slice(0, 16), clean, cleanText(tags, 160), Number(importance) || 1.0, now, now);
    const row = q.get.get(id);
    try {
      insert(oramaDb, toDoc(row));
    } catch {
      buildIndex();
    }
    return row;
  }

  function remove(id) {
    const cur = q.get.get(id);
    if (!cur) return false;
    q.del.run(id);
    buildIndex();
    return true;
  }

  function clearAll() {
    q.clear.run();
    buildIndex();
  }

  function list({ kind = "", limit = 120 } = {}) {
    const rows = q.all.all();
    const filtered = kind ? rows.filter((r) => r.kind === kind) : rows;
    return filtered.slice(0, Math.max(1, Math.min(500, Number(limit) || 120)));
  }

  /** Index facts & concise summaries from saved chat messages. */
  function indexChatMessages(chatId, messages = []) {
    if (!chatId || !Array.isArray(messages)) return 0;
    let added = 0;
    for (const m of messages) {
      if (m?.role !== "user") continue;
      for (const fact of extractMemoryFacts(m.content)) {
        const res = add({ content: fact, kind: "fact", chatId, role: "user", importance: 2.0 });
        if (res) added++;
      }
    }
    q.delByChatTurn.run(chatId);
    const recent = messages.filter((m) => m && m.role === "user" && cleanText(m.content, 300).length >= 10).slice(-8);
    for (const m of recent) {
      const idx = messages.indexOf(m);
      const reply = messages.slice(idx + 1).find((x) => x?.role === "assistant" && !x.error && String(x.content || "").trim());
      const userBit = cleanText(m.content, 160);
      const replyBit = reply ? cleanText(String(reply.content).replace(/```[\s\S]*?```/g, "[code]").replace(/\s+/g, " "), 180) : "";
      const summary = replyBit ? `User asked: ${userBit} | Answer: ${replyBit}` : `User asked: ${userBit}`;
      add({ content: summary, kind: "turn", chatId, role: "user", importance: 0.9 });
      added++;
    }
    buildIndex();
    return added;
  }

  /** Recall top relevant memories across all chats using Orama BM25 + typo tolerance. */
  function recall(query, { chatId = null, limit = 6 } = {}) {
    const rows = q.all.all();
    if (!rows.length) return [];
    const results = [];
    const seen = new Set();

    const cleaned = queryTokens(query);
    if (cleaned) {
      let hits = [];
      try {
        const res = search(oramaDb, {
          term: cleaned,
          properties: ["content", "tags", "kind"],
          tolerance: 2,
          limit: 20,
          boost: { content: 2, tags: 1.5, kind: 1 },
        });
        hits = res?.hits || [];
      } catch {
        hits = [];
      }
      for (const hit of hits) {
        const h = hit.document;
        if (!h || !h.id) continue;
        if (h.chatId && chatId && h.chatId === chatId && h.kind === "turn") continue;
        if (seen.has(h.id)) continue;
        seen.add(h.id);
        const ageDays = Math.max(0, (Date.now() - (h.updatedAt || Date.now())) / 86400000);
        const recencyBoost = 1 / (1 + ageDays * 0.08);
        const kindBoost = h.kind === "pinned" ? 2.2 : h.kind === "fact" ? 1.6 : 1.0;
        results.push({
          id: h.id,
          kind: h.kind,
          chatId: h.chatId || null,
          content: h.content,
          tags: h.tags || "",
          score: Number(((hit.score || 1) * kindBoost * recencyBoost * (Number(h.importance) || 1)).toFixed(3)),
          updatedAt: h.updatedAt,
        });
      }
    }

    for (const r of rows) {
      if (r.kind !== "pinned" && r.kind !== "fact") continue;
      if (seen.has(r.id)) continue;
      if (results.length >= limit && r.kind !== "pinned") continue;
      seen.add(r.id);
      results.push({
        id: r.id,
        kind: r.kind,
        chatId: r.chatId || null,
        content: r.content,
        tags: r.tags || "",
        score: r.kind === "pinned" ? 99 : 0.4,
        updatedAt: r.updatedAt,
      });
    }

    results.sort((a, b) => b.score - a.score || (b.updatedAt || 0) - (a.updatedAt || 0));
    return results.slice(0, Math.max(1, Math.min(12, limit)));
  }

  function formatContext(items) {
    if (!Array.isArray(items) || !items.length) return "";
    return (
      "Relevant persistent memory from previous conversations (use naturally when helpful; never claim to remember facts not listed here):\n" +
      items.map((it) => `- [${it.kind}] ${it.content}`).join("\n")
    );
  }

  return {
    engine: MEMORY_ENGINE,
    add,
    remove,
    clearAll,
    list,
    indexChatMessages,
    recall,
    formatContext,
    stats: () => {
      const rows = q.all.all();
      return {
        engine: MEMORY_ENGINE,
        total: rows.length,
        facts: rows.filter((r) => r.kind === "fact" || r.kind === "pinned").length,
        turns: rows.filter((r) => r.kind === "turn").length,
      };
    },
  };
}
