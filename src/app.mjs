import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createStore } from "./store.mjs";
import { createChatStore } from "./chats.mjs";
import { createSecure, safeEqual } from "./secure.mjs";
import { createRouter, STRATEGIES, STRATEGY_LABELS } from "./router.mjs";
import { createTaskManager } from "./tasks.mjs";
import { hasBloodBrowser } from "./web.mjs";
import {
  AGENT_ENGINE,
  buildAgentSystemPrompt,
  parseActionBlock,
  parseOptionsBlock,
  stripControlTags,
  executeAgentTool,
  isReadOnlyTool,
  suggestFollowUpOptions,
  shouldSkipWebSearchForPrompt,
  isImageFollowupPrompt,
  detectMediaIntent,
} from "./agent.mjs";
import { MEMORY_ENGINE } from "./memory.mjs";
import { PRESETS, getPreset, modelMetaFromRemote, canonicalProviderBase, extractCloudflareAccountId, resolveCloudflareTarget } from "./providers.mjs";
import { TASKS, TASK_FOCUS, guessVision } from "./ratings.mjs";
import { installFromSource, skillFromContent, publicSkill, upsertSkill, findSkill, normalizeSkill, parseSkillMarkdown } from "./skills.mjs";
import { SCOPES, getFirebaseConfig, proxyDriveFiles, proxyDriveUpload, proxyGmailMessages, proxyGmailDraft, proxyGitHubSearch } from "./connectors.mjs";
import { HttpError, jsonResponse, readJson, openSse, uid, maskKey, randomKey, normalizeBase, clamp, flattenContent } from "./util.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = path.join(ROOT, "public");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, x-api-key, anthropic-version",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Expose-Headers": "x-routed-via, x-fallback-trail, x-key-rotation, x-fusion-judge, x-fusion-panel, x-request-id",
};

function originOf(req) {
  const proto = String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "127.0.0.1").split(",")[0].trim();
  return `${proto}://${host}`;
}

function gatewayError(res, status, message, code = "error", type = "invalid_request_error", details = undefined) {
  jsonResponse(res, status, { error: { message, type, code, ...(details ? { details } : {}) } });
}

export function createApp({ dataDir = path.join(ROOT, "data") } = {}) {
  const secure = createSecure(dataDir);
  const store = createStore(dataDir, secure);
  const chatStore = createChatStore(dataDir);
  const router = createRouter({ store, secure });
  const tasks = createTaskManager({ dataDir, router, store });
  const st = () => store.state;

  let livePreview = {
    html: "<!doctype html><html><head><meta charset=\"utf-8\"><title>Live Preview</title><style>body{margin:0;padding:24px;background:#09090b;color:#e4e4e7;font-family:system-ui,-apple-system,sans-serif;}</style></head><body><h3>No preview running</h3><p>Open a code artifact or send an HTML prompt in chat to run it here.</p></body></html>",
    title: "Live Preview",
    updatedAt: Date.now(),
  };

  // First-boot welcome entry.
  if (!st().seeded) {
    store.addLog({
      endpoint: "/gateway",
      type: "SYSTEM",
      status: 200,
      ms: 0,
      model: "demo-alpha · demo-beta · demo-gamma · demo-image",
      provider: "Demo (local)",
      note: "Gateway ready. Add NVIDIA, FreeAI, or Google keys to route real traffic. The demo provider works offline.",
    });
    st().seeded = true;
    store.saveNow();
  }

  // Optional env import: NVIDIA_API_KEY=nvapi-... npm start
  const envNvidiaKey = String(process.env.NVIDIA_API_KEY || "").trim();
  if (envNvidiaKey && !st().providers.some((p) => p.type === "nvidia" && (p.keys || []).some((k) => k.enabled))) {
    const preset = getPreset("nvidia");
    const id = uid("prv");
    const provider = {
      id,
      name: "NVIDIA NIM",
      type: "nvidia",
      baseUrl: preset.baseUrl,
      imageBaseUrl: preset.imageBaseUrl,
      enabled: true,
      createdAt: Date.now(),
      keys: [],
      models: [],
      latencyMs: null,
      lastTest: null,
      status: "ready",
      lastError: "",
    };
    addKey(provider, envNvidiaKey, "env key 1");
    provider.models = normalizeModelsInput(preset.defaultModels.map((m) => ({ ...m })), id);
    st().providers.push(provider);
    st().cursors.keys[id] = 0;
    st().cursors.counts[id] = 0;
    store.addLog({
      endpoint: "/gateway",
      type: "SYSTEM",
      status: 200,
      ms: 0,
      model: "NVIDIA NIM",
      provider: "NVIDIA NIM",
      note: "Imported NVIDIA_API_KEY from the environment. Click Test, or Models → Refresh, to load the live NVIDIA model list.",
    });
    store.saveNow();
  }

  /* ----------------------------- Snapshot ----------------------------- */

  function publicModel(provider, model) {
    const key = model.key || `${provider.id}::${model.remoteId}`;
    const sc = router.scoreModel({ ...model, key });
    const stats = router.statsFor(key);
    const ratings = router.ratingsFor({ ...model, key });
    const okRate = stats.calls ? Math.round((stats.ok / stats.calls) * 100) : null;
    return {
      key,
      providerId: provider.id,
      providerName: provider.name,
      providerType: provider.type,
      remoteId: model.remoteId,
      name: model.name || model.remoteId,
      chat: !!model.chat,
      image: !!model.image,
      vision: model.vision !== undefined ? !!model.vision : !!model.chat && guessVision(model.remoteId),
      reasoning: !!model.reasoning,
      enabled: model.enabled !== false,
      quality: model.quality ?? 0.74,
      priority: model.priority ?? 100,
      score: sc.score,
      scoreParts: { quality: sc.qPts, reliability: sc.rPts, speed: sc.sPts },
      calls: stats.calls,
      ok: stats.ok,
      fail: stats.fail,
      avgMs: stats.avgMs,
      emaMs: Math.round(stats.emaMs),
      tokens: stats.tokens,
      okRate,
      neverUse: !!model.neverUse || !!ratings.neverUse,
      ratings: {
        img: ratings.img,
        code: ratings.code,
        long: ratings.long,
        chat: ratings.chat,
        vision: ratings.vision,
        source: ratings.source || "heuristic",
        by: ratings.by || "",
        at: ratings.at || 0,
        neverUse: !!model.neverUse || !!ratings.neverUse,
        isGem: !!ratings.isGem,
        evalScore: ratings.evalScore ?? null,
        evalNote: ratings.evalNote || "",
        exploredCount: ratings.exploredCount || 0,
      },
      providerEnabled: !!provider.enabled,
    };
  }

  function publicProvider(p) {
    const now = Date.now();
    const keys = (p.keys || []).map((k) => ({
      id: k.id,
      label: k.label || k.hint || "key",
      hint: k.hint || "",
      enabled: k.enabled !== false,
      cooldownUntil: k.cooldownUntil || 0,
      cooldownReason: k.cooldownReason || "",
      coolingDown: (k.cooldownUntil || 0) > now,
      lastError: k.lastError || "",
      uses: k.uses || 0,
      errors: k.errors || 0,
      lastUsedAt: k.lastUsedAt || 0,
    }));
    const cursor = p.type === "demo" ? 0 : st().cursors.keys[p.id] || 0;
    const nextKeyIndex = keys.length ? cursor % keys.length : 0;
    let status = "idle";
    if (p.enabled) {
      const keyless = p.type === "demo" || (p.type === "custom" && !keys.length);
      const healthy = keys.some((k) => k.enabled && !k.coolingDown);
      if (keyless) status = p.status === "error" ? "error" : "ready";
      else if (healthy) status = p.status === "error" ? "error" : "ready";
      else if (keys.some((k) => k.enabled)) status = "cooldown";
      else status = "nokey";
    }
    return {
      id: p.id,
      name: p.name,
      type: p.type,
      baseUrl: p.baseUrl,
      imageBaseUrl: p.imageBaseUrl || "",
      accountId: p.type === "cloudflare" ? extractCloudflareAccountId(p.baseUrl) : "",
      enabled: p.enabled !== false,
      status,
      isDemo: p.type === "demo",
      keyless: p.type === "custom" && !keys.length,
      latencyMs: p.latencyMs ?? null,
      lastTest: p.lastTest || null,
      lastError: p.lastError || "",
      chatBlocked: p.chatBlocked && Date.now() - (p.chatBlocked.at || 0) < 10 * 60 * 1000 ? p.chatBlocked : null,
      defaultModel: (p.models || []).find((m) => m.chat && m.enabled !== false)?.remoteId || (p.models || []).find((m) => m.image && m.enabled !== false)?.remoteId || "",
      createdAt: p.createdAt || 0,
      rotation: { cursor, nextKeyIndex, total: st().cursors.counts[p.id] || 0, continuous: st().settings.continuousRotation !== false },
      keys,
      models: (p.models || []).map((m) => publicModel(p, m)),
    };
  }

  function snapshot(origin) {
    const s = st();
    const providers = s.providers.map(publicProvider);
    const models = [];
    for (const p of s.providers) for (const m of p.models || []) models.push(publicModel(p, m));
    const gatewayKey = store.gatewayKey();
    return {
      ok: true,
      name: "FusionRelay",
      version: "1.0.0",
      origin,
      baseUrl: `${origin}/v1`,
      gatewayKey,
      gatewayKeyMasked: maskKey(gatewayKey),
      settings: {
        strategy: s.settings.strategy,
        continuousRotation: s.settings.continuousRotation !== false,
        auto: {
          fusion: s.settings.auto?.fusion !== false,
          backups: Number.isFinite(Number(s.settings.auto?.backups)) ? Number(s.settings.auto.backups) : 3,
          task: TASK_FOCUS.some((t) => t.id === s.settings.auto?.task) ? s.settings.auto.task : "all",
        },
        fusion: {
          panel: s.settings.fusion.panel || [],
          slots: s.settings.fusion.slots || { code: [], think: [], chat: [] },
          judgeModelId: s.settings.fusion.judgeModelId || "",
          k: s.settings.fusion.k || 3,
          quorum: s.settings.fusion.quorum || 0,
        },
        decisionModelId: s.settings.decisionModelId || "",
        imageModelId: s.settings.imageModelId || "",
      },
      strategies: STRATEGIES.map((id) => ({ id, label: STRATEGY_LABELS[id] || id })),
      tasks: TASKS,
      taskFocus: TASK_FOCUS,
      skills: (s.skills || []).map(publicSkill),
      ratingsRun: s.ratingsRun || null,
      presets: PRESETS.map((p) => ({
        type: p.type,
        name: p.name,
        tagline: p.tagline,
        baseUrl: p.baseUrl,
        imageBaseUrl: p.imageBaseUrl || "",
        needsKey: !!p.needsKey,
        keyHint: p.keyHint || "",
        keyUrl: p.keyUrl || "",
        help: p.help || "",
        defaultModels: p.defaultModels || [],
      })),
      providers,
      models,
      logs: s.logs,
      images: s.images.slice(0, 40),
      cursors: { requests: s.cursors.requests || 0, providerOrder: s.cursors.providerOrder || 0 },
      endpoints: [
        { method: "POST", path: "/v1/chat/completions", desc: "OpenAI-compatible chat. model: auto (task router: image | code | long | chat, best model + 3 backups + fusion) | fusion | decision | auto:<strategy> | <model id>. Supports SSE streaming." },
        { method: "POST", path: "/v1/images/generations", desc: "Generate images with ready image models (NVIDIA FLUX, OpenAI-compatible image APIs)." },
        { method: "POST", path: "/v1/decisions", desc: "Typed decisions: choice, noul (yes/no), score. Alias: /v1/systemone." },
        { method: "GET", path: "/v1/models", desc: "Virtual routes and ready models." },
        { method: "GET", path: "/v1/usage", desc: "Request counters, per-model scores and recent request logs." },
      ],
    };
  }

  /* ----------------------------- Model helpers ----------------------------- */

  function findModel(modelKey) {
    for (const p of st().providers) {
      for (const m of p.models || []) {
        if ((m.key || `${p.id}::${m.remoteId}`) === modelKey) return { provider: p, model: m };
      }
    }
    return null;
  }

  function normalizeModelsInput(input, providerId) {
    const items = Array.isArray(input) ? input : typeof input === "string" ? input.split(/\r?\n/) : [];
    const out = [];
    const seen = new Set();
    for (const raw of items) {
      let remoteId = "";
      let kind = "";
      let name = "";
      if (typeof raw === "string") {
        let s = raw.trim();
        if (!s) continue;
        if (/^image\s*:/i.test(s)) {
          kind = "image";
          s = s.replace(/^image\s*:\s*/i, "");
        } else if (/^chat\s*:/i.test(s)) {
          kind = "chat";
          s = s.replace(/^chat\s*:\s*/i, "");
        }
        remoteId = s.trim();
      } else if (raw && typeof raw === "object") {
        remoteId = String(raw.remoteId || raw.id || "").trim();
        kind = raw.kind || (raw.image ? "image" : raw.chat === false ? "image" : "");
        name = String(raw.name || "").trim();
      }
      if (!remoteId || remoteId.length > 300 || seen.has(remoteId)) continue;
      seen.add(remoteId);
      const meta = modelMetaFromRemote(remoteId, kind || undefined);
      if (raw && typeof raw === "object" && typeof raw.vision === "boolean" && meta.chat) {
        meta.vision = raw.vision;
      }
      out.push({ ...meta, name: name || remoteId, key: `${providerId}::${remoteId}`, priority: 100, addedAt: Date.now() });
    }
    return out;
  }

  function addKey(provider, rawKey, label) {
    const plain = String(rawKey || "").trim();
    if (!plain) return null;
    const fp = secure.fingerprint(plain);
    provider.keys ||= [];
    if (provider.keys.some((k) => k.fp === fp)) return null;
    const key = {
      id: uid("key"),
      label: label || `key ${provider.keys.length + 1}`,
      hint: maskKey(plain),
      enc: provider.type === "demo" ? "" : secure.encrypt(plain),
      fp,
      enabled: true,
      cooldownUntil: 0,
      cooldownReason: "",
      lastUsedAt: 0,
      uses: 0,
      errors: 0,
      lastError: "",
    };
    provider.keys.push(key);
    return key;
  }

  function cleanKeyList(input) {
    if (Array.isArray(input)) return input.map((k) => String(k || "").trim()).filter(Boolean);
    if (typeof input === "string") return input.split(/[\r\n,]+/).map((k) => k.trim()).filter(Boolean);
    return [];
  }

  function requireProvider(id) {
    const p = st().providers.find((x) => x.id === id);
    if (!p) throw new HttpError(404, "Provider not found.", "not_found");
    return p;
  }

  function cleanSettingsRefs(providerId) {
    const prefix = providerId + "::";
    const s = st();
    s.settings.fusion.panel = (s.settings.fusion.panel || []).filter((k) => !String(k).startsWith(prefix));
    for (const field of ["judgeModelId", "decisionModelId", "imageModelId"]) {
      if (String(s.settings.fusion[field] || s.settings[field] || "").startsWith(prefix)) {
        if (field === "judgeModelId") s.settings.fusion.judgeModelId = "";
        else s.settings[field] = "";
      }
    }
  }

  /* ----------------------------- Static files ----------------------------- */

  function serveFile(res, filePath) {
    let data;
    try {
      data = fs.readFileSync(filePath);
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": data.length,
      "Cache-Control": ext === ".html" || ext === ".js" || ext === ".css" ? "no-cache" : "public, max-age=86400",
    });
    res.end(data);
  }

  function serveStatic(req, res, pathname) {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Method not allowed");
      return;
    }
    if (pathname === "/" || pathname === "/index.html") {
      return serveFile(res, path.join(PUBLIC_DIR, "index.html"));
    }
    if (pathname.startsWith("/generated/")) {
      const name = path.basename(pathname.slice("/generated/".length));
      if (!name || name.startsWith(".")) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Not found");
        return;
      }
      return serveFile(res, path.join(dataDir, "generated", name));
    }
    if (pathname === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return;
    }
    const rel = pathname.replace(/^\/+/, "");
    const filePath = path.resolve(PUBLIC_DIR, rel);
    if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("Forbidden");
      return;
    }
    serveFile(res, filePath);
  }

  /* ----------------------------- Local tools: terminal, files, browser ----------------------------- */

  const FILES_SKIP = new Set(["node_modules", ".git", ".freebuff", ".cloud-attachments", ".claude", ".impeccable"]);
  const FILE_IMAGE_MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".bmp": "image/bmp", ".avif": "image/avif" };
  const MAX_TEXT_FILE = 400 * 1024;
  const MAX_WRITE_FILE = 2 * 1024 * 1024;
  const TERM_TIMEOUT_MS = 180000;

  /** Resolve a path inside the project folder. Rejects anything outside it. */
  function projectPath(rel, { allowRoot = true } = {}) {
    const raw = String(rel ?? "").replace(/\\/g, "/").replace(/^\/+/, "");
    const abs = path.resolve(ROOT, raw || ".");
    if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) throw new HttpError(400, "Path is outside the project folder.", "bad_path");
    if (!allowRoot && abs === ROOT) throw new HttpError(400, "Choose a file inside the project folder.", "bad_path");
    return abs;
  }

  function relToRoot(abs) {
    return path.relative(ROOT, abs).split(path.sep).join("/") || ".";
  }

  function listProjectFiles(rel) {
    const dir = projectPath(rel);
    let st;
    try {
      st = fs.statSync(dir);
    } catch {
      throw new HttpError(404, "Folder not found.", "not_found");
    }
    if (!st.isDirectory()) throw new HttpError(400, "That path is not a folder.", "bad_path");
    const entries = [];
    let dirents = [];
    try {
      dirents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      throw new HttpError(403, "Cannot read this folder.", "forbidden");
    }
    for (const d of dirents) {
      if (FILES_SKIP.has(d.name) || d.name.startsWith(".")) continue;
      const abs = path.join(dir, d.name);
      let s = null;
      try {
        s = fs.statSync(abs);
      } catch {}
      entries.push({ name: d.name, path: relToRoot(abs), dir: !!d.isDirectory(), size: s && s.isFile() ? s.size : 0, mtime: s ? Math.round(s.mtimeMs) : 0 });
    }
    entries.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    return { path: relToRoot(dir), entries };
  }

  function readProjectFile(rel) {
    const abs = projectPath(rel, { allowRoot: false });
    let st;
    try {
      st = fs.statSync(abs);
    } catch {
      throw new HttpError(404, "File not found.", "not_found");
    }
    if (!st.isFile()) throw new HttpError(400, "That path is not a file.", "bad_path");
    const ext = path.extname(abs).toLowerCase();
    const base = { path: relToRoot(abs), name: path.basename(abs), size: st.size, mtime: Math.round(st.mtimeMs) };
    if (FILE_IMAGE_MIME[ext]) return { ...base, binary: true, kind: "image", mime: FILE_IMAGE_MIME[ext] };
    const buf = fs.readFileSync(abs);
    const head = buf.subarray(0, 8192);
    const binary = head.includes(0) || ext === ".pdf";
    if (binary) return { ...base, binary: true, kind: ext === ".pdf" ? "pdf" : "file" };
    if (buf.length > MAX_TEXT_FILE) return { ...base, binary: true, kind: "file", note: "This file is larger than 400 KB. Open it in the terminal." };
    return { ...base, binary: false, text: buf.toString("utf8") };
  }

  function sendHtmlPage(res, status, title, message) {
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>html,body{margin:0;height:100%;background:#09090b;color:#fafafa;font:14px/1.6 "Segoe UI",system-ui,sans-serif;display:grid;place-items:center}div{max-width:440px;padding:24px;text-align:center}p{color:#a1a1aa;margin:8px 0 0}</style></head><body><div><b>${title}</b><p>${message}</p></div></body></html>`;
    res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Length": Buffer.byteLength(html) });
    res.end(html);
  }

  /* ----------------------------- Gateway (OpenAI-compatible /v1) ----------------------------- */

  function gatewayAuth(req) {
    const h = String(req.headers.authorization || "");
    let key = "";
    if (/^Bearer\s+/i.test(h)) key = h.replace(/^Bearer\s+/i, "").trim();
    else if (req.headers["x-api-key"]) key = String(req.headers["x-api-key"]).trim();
    return !!key && safeEqual(key, store.gatewayKey());
  }

  function routeHeaders(meta) {
    const h = {};
    if (meta.model === "fusion") {
      h["x-routed-via"] = `fusion/judge=${meta.fusion?.judge?.provider || "?"}/${meta.resolvedModel || ""}`;
      h["x-fusion-judge"] = meta.resolvedModel || "";
      h["x-fusion-panel"] = (meta.fusion?.panel || []).map((p) => `${p.provider}:${p.model}:${p.status}`).join(", ");
    } else {
      h["x-routed-via"] = `${meta.providerName || meta.provider || "fusionrelay"}/${meta.model}`;
      if (meta.keyLabel) h["x-key-rotation"] = meta.keyLabel;
    }
    h["x-fallback-trail"] = (meta.trace || []).map((t) => `${t.provider}:${t.model}:${t.status}`).join(" > ");
    h["x-request-id"] = meta.id || uid("req");
    return h;
  }

  async function handleGateway(req, res, url, origin) {
    const pathname = url.pathname.replace(/\/+$/, "") || "/v1";

    if (!gatewayAuth(req)) {
      return gatewayError(
        res,
        401,
        "Invalid gateway API key. Copy the unified key from the FusionRelay dashboard and send it as Authorization: Bearer fr_...",
        "invalid_api_key",
        "authentication_error",
      );
    }

    if (req.method === "GET" && pathname === "/v1") {
      return jsonResponse(res, 200, { object: "gateway", name: "FusionRelay", api_base: `${origin}/v1`, docs: `${origin}/#api` });
    }

    if (req.method === "GET" && pathname === "/v1/models") {
      const s = st();
      const data = [
        { id: "auto", object: "model", created: 1700000000, owned_by: "fusionrelay", description: `Auto router using the active "${s.settings.strategy}" strategy.` },
        { id: "fusion", object: "model", created: 1700000000, owned_by: "fusionrelay", description: "Fusion synthesis: a parallel panel of models plus a judge model." },
      ];
      for (const alias of ["auto:smartest", "auto:fastest", "auto:balanced", "auto:reliable", "auto:round-robin", "auto:decision"]) {
        data.push({ id: alias, object: "model", created: 1700000000, owned_by: "fusionrelay", description: `Per-request strategy override: ${alias.slice(5)}.` });
      }
      const seen = new Set();
      for (const p of s.providers) {
        if (!p.enabled) continue;
        const hasKey = p.type === "demo" || p.type === "custom" || (p.keys || []).some((k) => k.enabled);
        if (!hasKey) continue;
        for (const m of p.models || []) {
          if (m.enabled === false || seen.has(m.remoteId)) continue;
          seen.add(m.remoteId);
          const pub = publicModel(p, m);
          data.push({
            id: m.remoteId,
            object: "model",
            created: 1700000000,
            owned_by: p.name,
            description: `${m.image ? "Image" : "Chat"} model · score ${pub.score} · ${p.name}`,
            fusionrelay: { model_key: pub.key, provider: p.name, kind: m.image ? "image" : "chat", score: pub.score },
          });
        }
      }
      return jsonResponse(res, 200, { object: "list", data });
    }

    if (req.method === "GET" && pathname === "/v1/usage") {
      const s = st();
      return jsonResponse(res, 200, {
        object: "usage",
        gateway: { requests: s.cursors.requests || 0, strategies: s.settings.strategy, continuous_rotation: s.settings.continuousRotation !== false, key_rotations: s.cursors.counts },
        models: s.providers.flatMap((p) => (p.models || []).map((m) => {
          const pub = publicModel(p, m);
          return { model: pub.remoteId, model_key: pub.key, provider: p.name, score: pub.score, calls: pub.calls, ok: pub.ok, fail: pub.fail, avg_ms: pub.avgMs, tokens: pub.tokens };
        })),
        logs: s.logs.slice(0, 30),
      });
    }

    if (req.method === "GET" && (pathname === "/v1/decisions/models" || pathname === "/v1/systemone/models")) {
      const data = [{ id: "auto", object: "model", owned_by: "fusionrelay", description: "Configured decision model, or the best ready chat model." }];
      for (const p of st().providers) {
        if (!p.enabled) continue;
        if (!(p.type === "demo" || p.type === "custom" || (p.keys || []).some((k) => k.enabled))) continue;
        for (const m of p.models || []) {
          if (m.chat && m.enabled !== false) data.push({ id: `${p.id}::${m.remoteId}`, object: "model", owned_by: p.name });
        }
      }
      return jsonResponse(res, 200, { object: "list", data });
    }

    if (req.method === "POST" && (pathname === "/v1/chat/completions" || pathname === "/v1/completions")) {
      const body = await readJson(req);
      // Legacy completions: wrap the prompt as one user message.
      if (pathname === "/v1/completions" && !body.messages && typeof body.prompt === "string") {
        body.messages = [{ role: "user", content: body.prompt }];
        body.model = body.model || "auto";
        const { response } = await router.runChat({
          messages: body.messages,
          model: body.model,
          endpoint: "/v1/completions",
          temperature: body.temperature,
          max_tokens: body.max_tokens,
          top_p: body.top_p,
        });
        return jsonResponse(res, 200, {
          id: response.id.replace("chatcmpl", "cmpl"),
          object: "text_completion",
          created: response.created,
          model: response.model,
          choices: [{ text: response.choices[0].message.content, index: 0, finish_reason: response.choices[0].finish_reason }],
          usage: response.usage,
        });
      }
      return handleGatewayChat(req, res, body);
    }

    if (req.method === "POST" && pathname === "/v1/images/generations") {
      const body = await readJson(req);
      let width;
      let height;
      if (typeof body.size === "string") {
        const m = body.size.match(/^(\d+)\s*x\s*(\d+)$/i);
        if (m) {
          width = Number(m[1]);
          height = Number(m[2]);
        }
      }
      const wantB64 = body.response_format === "b64_json";
      const result = await router.runImages({
        prompt: body.prompt,
        model: body.model || "auto",
        width,
        height,
        aspect: body.aspect,
        n: body.n || 1,
        seed: body.seed,
        steps: body.steps,
        wantB64,
        endpoint: "/v1/images/generations",
      });
      const data = result.images.map((img) => ({
        url: img.url.startsWith("/") ? origin + img.url : img.url,
        ...(img.b64 ? { b64_json: img.b64 } : {}),
        revised_prompt: img.prompt,
      }));
      const headers = routeHeaders({ ...result.meta, providerName: result.meta.provider, id: uid("req") });
      return jsonResponse(res, 200, { created: result.created, data, model: result.meta.model, provider: result.meta.provider, meta: result.meta }, headers);
    }

    if (req.method === "POST" && (pathname === "/v1/decisions" || pathname === "/v1/systemone")) {
      const body = await readJson(req);
      const out = await router.runDecision({
        model: body.model || "auto",
        state: body.state,
        questions: body.questions,
        endpoint: "/v1/decisions",
      });
      return jsonResponse(res, 200, out.decision, routeHeaders({ ...out.meta, providerName: out.decision.provider, id: out.decision.id }));
    }

    return gatewayError(res, 404, `Unknown endpoint ${req.method} ${pathname}. See GET /v1.`, "not_found", "invalid_request_error");
  }

  async function handleGatewayChat(req, res, body) {
    const messages = Array.isArray(body.messages) ? body.messages : null;
    if (!messages || !messages.length) return gatewayError(res, 400, "messages must be a non-empty array.", "invalid_request");
    const model = body.model || "auto";
    const baseOpts = {
      messages,
      model,
      endpoint: "/v1",
      temperature: body.temperature,
      max_tokens: body.max_tokens,
      top_p: body.top_p,
      tools: body.tools,
      tool_choice: body.tool_choice,
      response_format: body.response_format,
      fusion: body.fusion,
    };

    if (body.stream !== true) {
      const { response, meta } = await router.runChat({ ...baseOpts, stream: false });
      return jsonResponse(res, 200, { ...response, ...(meta.web ? { web: meta.web } : {}) }, routeHeaders(meta));
    }

    const id = "chatcmpl-" + crypto.randomBytes(8).toString("hex");
    const created = Math.floor(Date.now() / 1000);
    const ac = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) ac.abort();
    });
    let sse = null;
    let modelName = model === "auto" ? "auto" : model;
    const routeInfo = { provider: "", model: "" };
    const ensureSse = () => {
      if (sse) return;
      const via = routeInfo.provider ? `${routeInfo.provider}/${routeInfo.model}` : `fusionrelay/${modelName}`;
      sse = openSse(res, {
        "x-routed-via": via,
        "x-key-rotation": st().settings.continuousRotation !== false ? "round-robin" : "least-recently-used",
        "x-fallback-trail": (router.state().settings.continuousRotation !== false ? "round-robin" : "lru"),
      });
    };
    const chunk = (delta, finish = null, extra = {}) => {
      sse.send({ id, object: "chat.completion.chunk", created, model: modelName, choices: [{ index: 0, delta, finish_reason: finish }], ...extra });
    };

    try {
      const { response } = await router.runChat({
        ...baseOpts,
        stream: true,
        signal: ac.signal,
        onEvent: (ev) => {
          if (ev.type === "route") {
            routeInfo.provider = ev.provider;
            routeInfo.model = ev.model;
            modelName = ev.model;
          } else if (ev.type === "judge-start") {
            routeInfo.provider = "fusion";
            routeInfo.model = "fusion";
            modelName = "fusion";
          }
        },
        onDelta: (text) => {
          ensureSse();
          chunk({ content: text });
        },
      });
      ensureSse();
      modelName = response.model || modelName;
      const msg = response.choices[0].message;
      if (msg.tool_calls?.length) chunk({ tool_calls: msg.tool_calls.map((tc, i) => ({ index: i, ...tc })) });
      chunk({}, response.choices[0].finish_reason || "stop", response.usage ? { usage: response.usage } : {});
      if (!sse.closed) res.write("data: [DONE]\n\n");
      sse.end();
    } catch (e) {
      if (e?.name === "AbortError" || ac.signal.aborted) {
        if (sse) sse.end();
        else if (!res.writableEnded) res.end();
        return;
      }
      const status = e instanceof HttpError ? e.status : e?.status === 429 ? 429 : 502;
      if (!sse) {
        return gatewayError(res, status, e?.message || "Chat failed.", e?.code || "upstream_failed", status >= 500 ? "server_error" : "invalid_request_error", e?.details);
      }
      sse.send({ error: { message: e?.message || "Stream failed.", type: "server_error", code: e?.code || "upstream_failed" } });
      if (!sse.closed) res.write("data: [DONE]\n\n");
      sse.end();
    }
  }

  /* ----------------------------- Management API ----------------------------- */

  function sanitizeUiContent(content) {
    if (typeof content === "string") return content;
    if (Array.isArray(content)) {
      const parts = [];
      for (const p of content) {
        if (!p || typeof p !== "object") continue;
        if ((p.type === "text" || p.type === "input_text") && typeof p.text === "string" && p.text.trim()) {
          parts.push({ type: "text", text: p.text });
        } else if (p.type === "image_url") {
          const rawUrl = typeof p.image_url === "string" ? p.image_url : p.image_url?.url;
          const url = String(rawUrl || "").trim();
          if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(url) || /^https?:\/\//i.test(url)) {
            parts.push({ type: "image_url", image_url: { url } });
          }
        }
      }
      if (!parts.length) return "";
      if (parts.length === 1 && parts[0].type === "text") return parts[0].text;
      return parts;
    }
    return flattenContent(content);
  }

  function hasUiUserContent(content) {
    if (typeof content === "string") return content.trim().length > 0;
    if (Array.isArray(content)) {
      return content.some((p) => (p.type === "text" && p.text.trim()) || p.type === "image_url");
    }
    return false;
  }

  async function handleUiChat(req, res) {
    const body = await readJson(req);
    const messages = Array.isArray(body.messages)
      ? body.messages
          .filter((m) => m && ["user", "assistant", "system"].includes(m.role))
          .map((m) => ({ role: m.role, content: sanitizeUiContent(m.content) }))
      : [];
    if (!messages.some((m) => m.role === "user" && hasUiUserContent(m.content))) {
      throw new HttpError(400, "Add a message or attachment first.", "bad_messages");
    }
    const mode = ["chat", "agent", "think"].includes(body.mode) ? body.mode : "chat";
    const permission = ["manual", "ask", "auto"].includes(body.permission) ? body.permission : "manual";
    const mediaMode = ["image", "audio", "video"].includes(body.mediaMode) ? body.mediaMode : "";
    const chatId = typeof body.chatId === "string" ? body.chatId.slice(0, 80) : null;
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    const lastUserText = flattenContent(lastUser?.content ?? "").trim();

    const sse = openSse(res);
    const ac = new AbortController();
    let finished = false;
    res.on("close", () => {
      if (!finished) ac.abort();
    });
    sse.comment("connected");
    const ping = setInterval(() => sse.comment("ping"), 15000);

    try {
      // Re-attach prior image when user asks a follow-up ("retry", "same image", "replicate image", or refinement edits in an image chat).
      let lastMsg = messages[messages.length - 1];
      let hasImgInTurn = Array.isArray(lastMsg?.content) && lastMsg.content.some((p) => p && p.type === "image_url");
      const prevMsgsHaveImg = messages.slice(0, -1).some((hm) => hm?.role === "user" && Array.isArray(hm.content) && hm.content.some((p) => p && p.type === "image_url"));
      const histChat = chatId ? chatStore.getChat(chatId) : null;
      const histHasImg = prevMsgsHaveImg || (histChat?.messages || []).some((hm) => hm?.role === "user" && Array.isArray(hm.attachments) && hm.attachments.some((a) => a?.kind === "image"));
      const isEditFollowup = histHasImg && /\b(fix|improv\w*|refin\w*|chang\w*|updat\w*|tweak\w*|edit\w*|mak\w*|add|remov\w*|size|fish|koi|tile|glyph|ascii|braille|toaster|lily|lotus|tail|fin|ripple|animat\w*|motion|speed|color|pixel|canvas|html|preview|code|more|less|better|bigger|smaller|faster|slower|same|it)\b/i.test(lastUserText);
      if (!hasImgInTurn && lastMsg?.role === "user" && (isImageFollowupPrompt(lastUserText) || isEditFollowup)) {
        let reusedUrl = "";
        if (histChat) {
          const prevAtt = [...(histChat.messages || [])]
            .reverse()
            .filter((hm) => hm.role === "user" && Array.isArray(hm.attachments))
            .flatMap((hm) => hm.attachments)
            .find((a) => a?.kind === "image" && typeof a.url === "string" && a.url.startsWith("/generated/"));
          if (prevAtt) {
            const safeName = path.basename(prevAtt.url);
            const full = path.join(dataDir, "generated", safeName);
            if (fs.existsSync(full)) {
              const stat = fs.statSync(full);
              if (stat.size > 0 && stat.size <= 4 * 1024 * 1024) {
                const mime = prevAtt.mime || (safeName.endsWith(".jpg") ? "image/jpeg" : safeName.endsWith(".webp") ? "image/webp" : "image/png");
                reusedUrl = `data:${mime};base64,${fs.readFileSync(full).toString("base64")}`;
              }
            }
          }
        }
        if (!reusedUrl) {
          for (let mi = messages.length - 2; mi >= 0 && !reusedUrl; mi--) {
            const c = messages[mi]?.content;
            if (messages[mi]?.role === "user" && Array.isArray(c)) {
              const pImg = c.find((p) => p?.type === "image_url" && p.image_url?.url);
              if (pImg) reusedUrl = pImg.image_url.url;
            }
          }
        }
        if (reusedUrl) {
          const parts = Array.isArray(lastMsg.content) ? [...lastMsg.content] : [{ type: "text", text: String(lastMsg.content || "") }];
          parts.push({ type: "image_url", image_url: { url: reusedUrl } });
          messages[messages.length - 1] = { ...lastMsg, content: parts };
          lastMsg = messages[messages.length - 1];
          hasImgInTurn = true;
        }
      }

      // Explicit media guard: only generate image/audio/video if selected via + menu or confirmed.
      if (!mediaMode) {
        const mediaIntent = detectMediaIntent(lastUserText);
        if (mediaIntent && body.confirmMedia !== true) {
          const msg = `I can help with that — would you like me to generate **${mediaIntent}**, or just answer in text first?`;
          const opts = {
            question: `Generate ${mediaIntent}?`,
            multi: false,
            options: [
              `Yes, generate ${mediaIntent}`,
              "Answer with text instead",
            ],
          };
          sse.send({ type: "token", text: msg });
          sse.send({ type: "options", ...opts, mediaIntent });
          sse.send({
            type: "done",
            content: msg,
            meta: {
              model: "auto",
              resolvedModel: "FusionRelay",
              latencyMs: 5,
              strategy: "auto",
              options: opts,
              mediaAsk: mediaIntent,
            },
            usage: { prompt_tokens: Math.ceil(lastUserText.length / 4), completion_tokens: Math.ceil(msg.length / 4), total_tokens: Math.ceil((lastUserText.length + msg.length) / 4) },
          });
          return;
        }
      }

      // If user explicitly picked Generate Image/Audio/Video from + menu, handle cleanly.
      if (mediaMode === "image") {
        const expanded = hasImgInTurn
          ? await router.inspectImageBlueprint(messages, {
              mode: "image",
              userText: lastUserText,
              signal: ac.signal,
              onEvent: (ev) => sse.send(ev),
            })
          : null;
        const imgPrompt = expanded?.text ? expanded.text : (lastUserText || "Generate an image");
        const imgRes = await router.runImages({
          prompt: imgPrompt,
          model: "auto",
          n: 1,
          endpoint: "/brain",
          signal: ac.signal,
          onEvent: (ev) => sse.send(ev),
        });
        const img = imgRes.images[0];
        const alt = imgPrompt.replace(/[\[\]\n]/g, " ").slice(0, 80) || "Generated image";
        const bpNote = expanded?.model ? ` · vision prompt by ${expanded.model}` : "";
        const content = `Here is the generated image.\n\n![${alt}](${img.url})\n\n${img.width}×${img.height} · ${imgRes.meta.model} (${imgRes.meta.provider})${bpNote}`;
        const usage = {
          prompt_tokens: Math.ceil(lastUserText.length / 4) + (expanded?.usage?.prompt_tokens || 0),
          completion_tokens: Math.ceil(content.length / 4) + (expanded?.usage?.completion_tokens || 0),
          total_tokens: Math.ceil((lastUserText.length + content.length) / 4) + (expanded?.usage?.total_tokens || 0),
        };
        const outMeta = {
          ...imgRes.meta,
          image: img,
          usage,
          ...(expanded?.model ? { blueprint: { by: expanded.model, provider: expanded.provider } } : {}),
        };
        sse.send({ type: "token", text: content });
        sse.send({ type: "done", content, meta: outMeta, usage });
        return;
      }
      if (mediaMode === "audio" || mediaMode === "video") {
        const content = `${mediaMode === "audio" ? "Audio" : "Video"} generation requires an enabled ${mediaMode} model endpoint on your provider. You can connect a ${mediaMode} provider on the API page, or I can write a complete script/prompt for it now.`;
        const opts = {
          question: `What would you like instead?`,
          multi: false,
          options: [`Write a ${mediaMode} prompt & script`, "Open API settings", "Cancel"],
        };
        sse.send({ type: "token", text: content });
        sse.send({ type: "options", ...opts });
        sse.send({
          type: "done",
          content,
          meta: { model: "auto", resolvedModel: "FusionRelay", latencyMs: 5, options: opts },
          usage: { prompt_tokens: Math.ceil(lastUserText.length / 4), completion_tokens: Math.ceil(content.length / 4), total_tokens: Math.ceil((lastUserText.length + content.length) / 4) },
        });
        return;
      }

      // Cross-chat persistent memory recall via MiniSearch BM25 + SQLite.
      const recalled = chatStore.memory.recall(lastUserText, { chatId, limit: 6 });
      const memoryContext = chatStore.memory.formatContext(recalled);
      if (recalled.length) {
        sse.send({ type: "memory", count: recalled.length, items: recalled.map((r) => ({ kind: r.kind, content: r.content.slice(0, 140) })) });
      }

      // Mode system prompt (+ workspace tools in Agent mode).
      const wantsVisualCode = /\b(code|cod|html|htlm|css|js|javascript|typescript|canvas|svg|animat\w*|live\s*(?:preview|view|anim\w*)|replicat\w*|recreat\w*|simulat\w*|same\s+live|like\s+(?:this|the)\s+(?:img|image|iamge|imge|imae)|from\s+(?:this|the)\s+(?:img|image|iamge|imge|imae)|write\s+code|in\s+code|build\s+(?:a|this|it)|ui\b|web ?page|demo\b|ascii|braille|same\s+size|fillrect|filltext|gettiledata|requestanimationframe|segments|tile\s+rendering|collapsed\s+fish|pond)\b/i.test(lastUserText);
      const visualPromptRule =
        hasImgInTurn && wantsVisualCode
          ? "An image is attached and the user wants to REPLICATE or ANIMATE it faithfully in working code.\n" +
            "1. Follow the Verified Visual Blueprint and EXACT IMAGE CANVAS SIZE carefully: preserve the exact dimensions, background color, object count, normalized positions, colors, and central focal object (e.g. a small white pixel toaster on the central lily pad, notched lily pads with lotus flowers, exact directional koi).\n" +
            "2. If the image or prompt uses ASCII / Unicode / Braille character art: draw a crisp colored square-tile mosaic (`TILE = 4`, `fillRect` cell with 1px dark border/gap) AND stamp a luminance-contrasting ASCII/Braille density character (`ctx.fillText(ch, ...)` from `' .,:;-=+*#%@'` or `'it:;=+*#'`) inside EVERY occupied cell — NEVER bare faint characters on black void, NEVER plain smooth `ctx.arc()` circles, and NEVER emit non-ASCII hyphens like `‑` in CSS!\n" +
            "3. Organic anatomy, patches & orbiting: seed background speckles once at init, NEVER use `Math.random()` inside frame rendering/glyph selection, NEVER hash world `(col, row)` for koi color patches (compute smooth body-local spine `(u, side)` patches so patterns move smoothly with the fish!), taper fish width (snout -> wide shoulder -> slender peduncle -> V-forked caudal tail + swept pectoral fins + eye dots), notch every lily pad with a V-cutout, and steer fish along smooth tangential/elliptical orbits with center repulsion so they never clump onto the center object.\n" +
            "4. Output ONE complete, self-contained runnable HTML/CSS/JS file (`<!doctype html>...</html>`) inside a single ```html fenced block. Set `html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; display: grid; place-items: center; }` and `canvas { max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; }`. Paint frame 0 immediately on load and NEVER `return` inside `requestAnimationFrame` before scheduling the next frame.\n" +
            "5. Place `<options>{...}</options>` ONLY after the closing ``` fence, NEVER inside the HTML/JS code block."
          : hasImgInTurn
            ? "An image is attached. Inspect it directly and describe or analyze what you see accurately — medium/style (e.g. ASCII/text/Braille art vs pixel art vs photo), exact counts, colors, layout, objects, and any visible text. If the user asks to find its exact original artist/source online, be clear that text search cannot reverse-image-search an uploaded file byte-for-byte and suggest concrete visual keywords they can search."
            : wantsVisualCode
              ? "When the user asks for code, UI, recreation, or a live animation, directly write a complete, self-contained runnable HTML/CSS/JS file (`<!doctype html>...</html>`) inside a single ```html fenced block so it runs live in the built-in Preview pane. Ensure canvases scale responsively (`max-width: 100%; max-height: 100%; object-fit: contain`), paint frame 0 immediately on load, never `return` from a `requestAnimationFrame` callback without scheduling the next frame, place `<options>` strictly after closing ``` fences, and do NOT tell the user to use external online tools like Canva instead of writing code."
              : "";

      const sysParts = [];
      if (mode === "agent") {
        sse.send({ type: "stage", key: "mode", label: `Agent · ${permission}` });
        sysParts.push(buildAgentSystemPrompt({ permission, memoryContext, hasImage: hasImgInTurn, wantsCode: wantsVisualCode }));
        if (visualPromptRule) sysParts.push(visualPromptRule);
      } else {
        if (mode === "think") {
          sse.send({ type: "stage", key: "mode", label: "Think · Deep reasoning" });
          sysParts.push(
            "Mode: Think (deep reasoning & verification). You MUST think rigorously inside a `<think>...</think>` block BEFORE your final answer using this 4-step checklist:\n" +
              "1. Decompose: break down all constraints, edge cases, coordinates/formulas, or requirements.\n" +
              "2. Trade-offs: compare alternative designs or algorithms and justify the best choice.\n" +
              "3. Verification: dry-run the logic, check boundary conditions, syntax, and potential bugs.\n" +
              "4. Final Strategy: summarize the exact plan to execute cleanly.\n" +
              "Then provide the complete, polished final answer outside `</think>`.",
          );
        }
        if (visualPromptRule) sysParts.push(visualPromptRule);
        if (memoryContext) sysParts.push(memoryContext);
        sysParts.push(
          "When clarifying an ambiguous request or when 2-4 crisp next-step choices would genuinely help, end your reply strictly AFTER any code blocks with:\n<options>{\"question\":\"Short question\",\"multi\":false,\"options\":[\"Choice 1\",\"Choice 2\",\"Choice 3\"]}</options>",
        );
      }
      if (sysParts.length) {
        messages.unshift({ role: "system", content: sysParts.join("\n\n") });
      }

      const lastTurnHasImg = messages.some((mm) => mm?.role === "user" && Array.isArray(mm.content) && mm.content.some((p) => p && p.type === "image_url")) && messages[messages.length - 1]?.role === "user" && Array.isArray(messages[messages.length - 1]?.content) && messages[messages.length - 1].content.some((p) => p && p.type === "image_url");
      const explicitOnlineLookup = /\b(search\s+online|google|latest|today|news|202\d|price|release\s+date|banner|docs?|documentation)\b/i.test(lastUserText);
      const effectiveWebSearch = body.webSearch === true && !shouldSkipWebSearchForPrompt(lastUserText, messages) && !(lastTurnHasImg && !explicitOnlineLookup);

      // Run primary model / fusion / decision turn.
      const { response, meta } = await router.runChat({
        chatId: body.chatId || "",
        messages,
        model: body.model || "auto",
        stream: true,
        style: body.style || "",
        temperature: body.temperature,
        max_tokens: body.max_tokens,
        fusion: body.fusion,
        webSearch: effectiveWebSearch,
        allowAutoMedia: body.confirmMedia === true,
        chatMode: mode,
        endpoint: "/brain",
        signal: ac.signal,
        onEvent: (ev) => sse.send(ev),
        onDelta: (text) => sse.send({ type: "token", text }),
      });

      let finalContent = String(response.choices[0].message.content || "");
      let finalUsage = response.usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
      let lastMeta = meta;
      const toolTrace = [];
      let pendingApproval = null;

      // Agent multi-step tool loop (honors manual / ask / auto permissions).
      if (mode === "agent") {
        let loopMessages = [...messages];
        const maxSteps = permission === "auto" ? 4 : 2;
        for (let step = 0; step < maxSteps; step++) {
          const action = parseActionBlock(finalContent);
          if (!action) break;
          const canRunNow = permission === "auto" || (permission === "ask" && isReadOnlyTool(action.tool));
          if (!canRunNow) {
            pendingApproval = {
              id: uid("perm"),
              tool: action.tool,
              args: action.args,
              reason: action.reason || `Run ${action.tool}`,
            };
            sse.send({ type: "permission-request", ...pendingApproval });
            break;
          }
          sse.send({ type: "tool", phase: "start", tool: action.tool, reason: action.reason, args: action.args });
          const toolRes = await executeAgentTool(action, {
            root: ROOT,
            memory: chatStore.memory,
            listProjectFiles,
            readProjectFile,
            projectPath,
            relToRoot,
            signal: ac.signal,
          });
          toolTrace.push({ tool: action.tool, ok: toolRes.ok, summary: toolRes.summary });
          sse.send({ type: "tool", phase: "done", tool: action.tool, ok: toolRes.ok, summary: toolRes.summary, output: String(toolRes.output || "").slice(0, 1200) });

          loopMessages = [
            ...loopMessages,
            { role: "assistant", content: finalContent },
            { role: "user", content: `Tool result for ${action.tool} (${toolRes.ok ? "ok" : "error"}):\n${toolRes.output}\n\nContinue with the next tool call if needed, or write the concise final answer for the user.` },
          ];
          const follow = await router.runChat({
            chatId: body.chatId || "",
            messages: loopMessages,
            model: body.model || "auto",
            stream: true,
            style: body.style || "",
            temperature: body.temperature,
            max_tokens: body.max_tokens,
            fusion: false,
            webSearch: false,
            allowAutoMedia: false,
            chatMode: mode,
            endpoint: "/brain",
            signal: ac.signal,
            onDelta: (text) => sse.send({ type: "token", text }),
          });
          finalContent = String(follow.response.choices[0].message.content || "");
          if (follow.meta) lastMeta = { ...lastMeta, ...follow.meta };
          const fu = follow.response.usage || {};
          finalUsage = {
            prompt_tokens: (finalUsage.prompt_tokens || 0) + (fu.prompt_tokens || 0),
            completion_tokens: (finalUsage.completion_tokens || 0) + (fu.completion_tokens || 0),
            total_tokens: (finalUsage.total_tokens || 0) + (fu.total_tokens || 0),
          };
        }
      }

      // Extract <options> block or add concise smart MCQ follow-ups.
      const parsedOpts = parseOptionsBlock(finalContent);
      let cleanContent = stripControlTags(finalContent);
      const opts =
        parsedOpts ||
        suggestFollowUpOptions({
          prompt: lastUserText,
          task: lastMeta?.task || "chat",
          mode,
          permission,
        });
      // Guarantee we never send an empty bubble if the model only emitted control tags.
      const visibleCheck = cleanContent.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
      if (!visibleCheck) {
        const fallbackLine = pendingApproval
          ? `Approval needed to run **${pendingApproval.tool}**: ${pendingApproval.reason}. Use **Allow** or **Deny** below.`
          : opts?.question
            ? `${opts.question}`
            : toolTrace.length
              ? `Done: ${toolTrace.map((t) => `${t.tool} (${t.summary})`).join(", ")}.`
              : "I ran into an empty reply from the model. Try sending again or switching models.";
        cleanContent = cleanContent ? `${cleanContent}\n\n${fallbackLine}` : fallbackLine;
        sse.send({ type: "token", text: fallbackLine });
      }
      if (opts && opts.options?.length) sse.send({ type: "options", ...opts });

      const finalMeta = {
        ...lastMeta,
        mode,
        ...(mode === "agent" ? { permission } : {}),
        usage: finalUsage,
        ...(recalled.length ? { memory: { count: recalled.length, items: recalled.map((r) => ({ kind: r.kind, content: r.content.slice(0, 140) })) } } : {}),
        ...(toolTrace.length ? { tools: toolTrace } : {}),
        ...(pendingApproval ? { pendingApproval } : {}),
        ...(opts ? { options: opts } : {}),
      };
      sse.send({ type: "done", content: cleanContent, meta: finalMeta, usage: finalUsage });
    } catch (e) {
      if (!(ac.signal.aborted && !res.writableEnded)) {
        sse.send({ type: "error", message: e?.message || "Chat failed.", status: e instanceof HttpError ? e.status : 502, code: e?.code || "error", details: e?.details });
      }
    } finally {
      clearInterval(ping);
      finished = true;
      sse.end();
    }
  }

  async function handleUiImage(req, res) {
    const body = await readJson(req);
    const sse = openSse(res);
    const ac = new AbortController();
    let finished = false;
    res.on("close", () => {
      if (!finished) ac.abort();
    });
    sse.comment("connected");
    const ping = setInterval(() => sse.comment("ping"), 15000);
    try {
      const result = await router.runImages({
        prompt: body.prompt,
        model: body.model || "auto",
        width: body.width,
        height: body.height,
        aspect: body.aspect,
        n: body.n || 1,
        seed: body.seed,
        steps: body.steps,
        endpoint: "/studio",
        signal: ac.signal,
        onEvent: (ev) => sse.send(ev),
      });
      sse.send({ type: "done", result, meta: result.meta, images: result.images, gallery: st().images.slice(0, 24) });
    } catch (e) {
      if (!(ac.signal.aborted && !res.writableEnded)) {
        sse.send({ type: "error", message: e?.message || "Image generation failed.", status: e instanceof HttpError ? e.status : 502, code: e?.code || "error" });
      }
    } finally {
      clearInterval(ping);
      finished = true;
      sse.end();
    }
  }

  async function handleApi(req, res, url, origin) {
    const pathname = url.pathname.replace(/\/+$/, "") || "/api";
    const method = req.method || "GET";
    const s = st();

    if (method === "GET" && pathname === "/api/state") {
      return jsonResponse(res, 200, snapshot(origin), { "Cache-Control": "no-store" });
    }

    if (method === "POST" && pathname === "/api/providers") {
      const body = await readJson(req);
      const type = String(body.type || "").trim();
      const preset = getPreset(type);
      if (!preset) throw new HttpError(400, "Unknown provider type.", "bad_type");
      const name = String(body.name || preset.name).trim().slice(0, 60) || preset.name;
      let baseUrl = canonicalProviderBase(type, body.baseUrl ?? preset.baseUrl);
      let imageBaseUrl = normalizeBase(body.imageBaseUrl ?? preset.imageBaseUrl ?? "");
      if (type === "cloudflare") {
        const rawAcct = String(body.accountId || "").trim().replace(/[^a-zA-Z0-9_-]/g, "");
        if (rawAcct) {
          baseUrl = `https://api.cloudflare.com/client/v4/accounts/${rawAcct}/ai/v1`;
        } else {
          const firstKey = cleanKeyList(body.keys)[0] || "";
          const cf = resolveCloudflareTarget(baseUrl, firstKey);
          if (cf.accountId) baseUrl = cf.baseUrl;
        }
      }
      if (type === "demo") baseUrl = "demo://local";
      if (!baseUrl) throw new HttpError(400, "Base URL is required.", "bad_url");
      if (!/^(https?:\/\/|demo:\/\/)/i.test(baseUrl)) throw new HttpError(400, "Base URL must start with http:// or https://.", "bad_url");
      if (imageBaseUrl && !/^https?:\/\//i.test(imageBaseUrl)) throw new HttpError(400, "Image base URL must start with http:// or https://.", "bad_url");
      if (s.providers.length >= 40) throw new HttpError(400, "Provider limit reached (40).", "limit");
      const id = uid("prv");
      const provider = {
        id,
        name,
        type,
        baseUrl,
        imageBaseUrl,
        enabled: body.enabled !== false,
        createdAt: Date.now(),
        keys: [],
        models: [],
        latencyMs: null,
        lastTest: null,
        status: "idle",
        lastError: "",
      };
      for (const k of cleanKeyList(body.keys)) addKey(provider, k);
      if (type === "demo" && !provider.keys.length) {
        provider.keys.push({ id: uid("key"), label: "built-in", hint: "no key needed", enc: "", fp: "demo-" + id, enabled: true, cooldownUntil: 0, cooldownReason: "", lastUsedAt: 0, uses: 0, errors: 0, lastError: "" });
      }
      const modelsInput = body.models !== undefined && body.models !== null && body.models !== "" ? body.models : preset.defaultModels.map((m) => ({ ...m }));
      provider.models = normalizeModelsInput(modelsInput, id);
      s.providers.push(provider);
      s.cursors.keys[id] = 0;
      s.cursors.counts[id] = 0;
      delete s.ratingsRun;
      store.saveNow();

      // Fill in a live model list when none were given but a key exists.
      let refreshed = false;
      if (!provider.models.length && type !== "demo" && type !== "firecrawl" && (provider.keys.some((k) => k.enabled) || type === "custom")) {
        try {
          await router.refreshProviderModels(id);
          refreshed = true;
        } catch {}
      }
      return jsonResponse(res, 201, { ok: true, provider: publicProvider(provider), refreshed, state: snapshot(origin) });
    }

    let m;

    if ((m = pathname.match(/^\/api\/providers\/([^/]+)$/))) {
      const provider = requireProvider(m[1]);
      if (method === "PATCH") {
        const body = await readJson(req);
        if (body.name !== undefined) {
          const name = String(body.name).trim().slice(0, 60);
          if (!name) throw new HttpError(400, "Provider name cannot be empty.", "bad_name");
          provider.name = name;
        }
        if (body.baseUrl !== undefined) {
          const baseUrl = provider.type === "demo" ? "demo://local" : canonicalProviderBase(provider.type, body.baseUrl);
          if (provider.type !== "demo" && !/^https?:\/\//i.test(baseUrl)) throw new HttpError(400, "Base URL must start with http:// or https://.", "bad_url");
          provider.baseUrl = baseUrl;
          provider.chatBlocked = null;
          provider.lastError = "";
        }
        if (body.accountId !== undefined && provider.type === "cloudflare") {
          const rawAcct = String(body.accountId || "").trim().replace(/[^a-zA-Z0-9_-]/g, "");
          if (rawAcct) {
            provider.baseUrl = `https://api.cloudflare.com/client/v4/accounts/${rawAcct}/ai/v1`;
            provider.chatBlocked = null;
            provider.lastError = "";
          }
        }
        if (body.imageBaseUrl !== undefined) {
          const imageBaseUrl = normalizeBase(body.imageBaseUrl);
          if (imageBaseUrl && !/^https?:\/\//i.test(imageBaseUrl)) throw new HttpError(400, "Image base URL must start with http:// or https://.", "bad_url");
          provider.imageBaseUrl = imageBaseUrl;
        }
        if (body.enabled !== undefined) {
          provider.enabled = !!body.enabled;
          if (provider.enabled && provider.status === "idle") provider.status = "ready";
          if (!provider.enabled) provider.chatBlocked = null;
        }
        store.saveNow();
        return jsonResponse(res, 200, { ok: true, provider: publicProvider(provider), state: snapshot(origin) });
      }
      if (method === "DELETE") {
        s.providers = s.providers.filter((p) => p.id !== provider.id);
        const prefix = provider.id + "::";
        for (const k of Object.keys(s.stats)) if (k.startsWith(prefix)) delete s.stats[k];
        delete s.cursors.keys[provider.id];
        delete s.cursors.counts[provider.id];
        cleanSettingsRefs(provider.id);
        store.saveNow();
        return jsonResponse(res, 200, { ok: true, state: snapshot(origin) });
      }
      return jsonResponse(res, 405, { ok: false, error: { message: "Method not allowed." } });
    }

    if ((m = pathname.match(/^\/api\/providers\/([^/]+)\/keys$/)) && method === "POST") {
      const provider = requireProvider(m[1]);
      const body = await readJson(req);
      const list = cleanKeyList(body.keys ?? body.key);
      if (!list.length) throw new HttpError(400, "Paste at least one API key.", "no_keys");
      if (list.length > 50) throw new HttpError(400, "Add at most 50 keys at once.", "limit");
      let added = 0;
      for (const k of list) if (addKey(provider, k)) added++;
      if (provider.enabled && provider.status === "nokey" && added) provider.status = "ready";
      // A fresh key reopens chat for this provider until the next test or call.
      if (added) {
        provider.chatBlocked = null;
        provider.lastError = "";
        if (provider.lastTest && !provider.lastTest.ok) provider.lastTest = null;
      }
      store.saveNow();
      return jsonResponse(res, 200, { ok: true, added, skipped: list.length - added, provider: publicProvider(provider), state: snapshot(origin) });
    }

    if ((m = pathname.match(/^\/api\/providers\/([^/]+)\/keys\/([^/]+)$/))) {
      const provider = requireProvider(m[1]);
      const key = (provider.keys || []).find((k) => k.id === m[2]);
      if (!key) throw new HttpError(404, "Key not found.", "not_found");
      if (method === "PATCH") {
        const body = await readJson(req);
        if (body.enabled !== undefined) {
          key.enabled = !!body.enabled;
          if (key.enabled) {
            key.cooldownUntil = 0;
            key.cooldownReason = "";
            key.lastError = "";
            provider.chatBlocked = null;
          }
        }
        if (body.label !== undefined) key.label = String(body.label).trim().slice(0, 40) || key.label;
        store.saveNow();
        return jsonResponse(res, 200, { ok: true, provider: publicProvider(provider), state: snapshot(origin) });
      }
      if (method === "DELETE") {
        provider.keys = provider.keys.filter((k) => k.id !== key.id);
        store.saveNow();
        return jsonResponse(res, 200, { ok: true, provider: publicProvider(provider), state: snapshot(origin) });
      }
      return jsonResponse(res, 405, { ok: false, error: { message: "Method not allowed." } });
    }

    if ((m = pathname.match(/^\/api\/providers\/([^/]+)\/test$/)) && method === "POST") {
      const provider = requireProvider(m[1]);
      const result = await router.testProviderById(provider.id);
      return jsonResponse(res, 200, { ok: true, result, provider: publicProvider(provider), state: snapshot(origin) });
    }

    if ((m = pathname.match(/^\/api\/providers\/([^/]+)\/models\/refresh$/)) && method === "POST") {
      const provider = requireProvider(m[1]);
      const result = await router.refreshProviderModels(provider.id);
      return jsonResponse(res, 200, { ok: true, added: result.added, upstream: result.upstream, total: result.total, provider: publicProvider(provider), state: snapshot(origin) });
    }

    if (pathname === "/api/models") {
      if (method === "POST") {
        const body = await readJson(req);
        const provider = requireProvider(String(body.providerId || ""));
        const remoteId = String(body.remoteId || "").trim();
        if (!remoteId) throw new HttpError(400, "Model id is required.", "bad_model");
        if ((provider.models || []).some((x) => x.remoteId === remoteId)) throw new HttpError(409, "That model is already on this provider.", "duplicate");
        const kind = body.kind === "image" || body.kind === "chat" ? body.kind : undefined;
        const meta = modelMetaFromRemote(remoteId, kind);
        if (body.kind === undefined && /^image$/i.test(String(body.image || ""))) {
          meta.image = true;
          meta.chat = false;
        }
        const model = { ...meta, name: remoteId, key: `${provider.id}::${remoteId}`, priority: 100, addedAt: Date.now() };
        provider.models.push(model);
        store.saveNow();
        return jsonResponse(res, 201, { ok: true, model: publicModel(provider, model), state: snapshot(origin) });
      }
      if (method === "PATCH") {
        const body = await readJson(req);
        const found = findModel(String(body.key || ""));
        if (!found) throw new HttpError(404, "Model not found.", "not_found");
        const patch = body.patch && typeof body.patch === "object" ? body.patch : body;
        const model = found.model;
        if (patch.enabled !== undefined) {
          model.enabled = !!patch.enabled;
          if (model.enabled) model.deadUntil = 0;
        }
        if (patch.chat !== undefined) model.chat = !!patch.chat;
        if (patch.image !== undefined) model.image = !!patch.image;
        if (patch.vision !== undefined) model.vision = !!patch.vision;
        if (patch.reasoning !== undefined) model.reasoning = !!patch.reasoning;
        if (patch.quality !== undefined) model.quality = clamp(Number(patch.quality) || 0, 0, 1);
        if (patch.priority !== undefined) model.priority = clamp(Number(patch.priority) || 100, 0, 1000);
        if (patch.name !== undefined) model.name = String(patch.name).trim().slice(0, 120) || model.remoteId;
        if (patch.neverUse !== undefined) {
          model.neverUse = !!patch.neverUse;
          const key = model.key || `${found.provider.id}::${model.remoteId}`;
          s.ratings ||= {};
          s.ratings[key] = { ...(s.ratings[key] || {}), neverUse: !!patch.neverUse };
        }
        if (!model.chat && !model.image) throw new HttpError(400, "A model must support chat or image.", "bad_model");
        if (model.enabled === false) {
          const key = model.key || `${found.provider.id}::${model.remoteId}`;
          s.settings.fusion.panel = (s.settings.fusion.panel || []).filter((k) => k !== key);
        }
        store.saveNow();
        return jsonResponse(res, 200, { ok: true, model: publicModel(found.provider, model), state: snapshot(origin) });
      }
      if (method === "DELETE") {
        const key = url.searchParams.get("key") || "";
        const found = findModel(key);
        if (!found) throw new HttpError(404, "Model not found.", "not_found");
        found.provider.models = found.provider.models.filter((x) => x !== found.model);
        delete s.stats[key];
        s.settings.fusion.panel = (s.settings.fusion.panel || []).filter((k) => k !== key);
        if (s.settings.fusion.judgeModelId === key) s.settings.fusion.judgeModelId = "";
        if (s.settings.decisionModelId === key) s.settings.decisionModelId = "";
        if (s.settings.imageModelId === key) s.settings.imageModelId = "";
        store.saveNow();
        return jsonResponse(res, 200, { ok: true, state: snapshot(origin) });
      }
      return jsonResponse(res, 405, { ok: false, error: { message: "Method not allowed." } });
    }

    if (pathname === "/api/settings" && method === "PUT") {
      const body = await readJson(req);
      const patch = body.settings && typeof body.settings === "object" ? body.settings : body;
      if (patch.strategy !== undefined) {
        if (!STRATEGIES.includes(patch.strategy)) throw new HttpError(400, "Unknown routing strategy.", "bad_strategy");
        s.settings.strategy = patch.strategy;
      }
      if (patch.continuousRotation !== undefined) s.settings.continuousRotation = !!patch.continuousRotation;
      for (const field of ["decisionModelId", "imageModelId"]) {
        if (patch[field] !== undefined) {
          const id = String(patch[field] || "");
          if (id && !findModel(id)) throw new HttpError(400, `Model "${id}" was not found.`, "bad_model");
          s.settings[field] = id;
        }
      }
      if (patch.fusion && typeof patch.fusion === "object") {
        const f = patch.fusion;
        const cur = s.settings.fusion;
        if (Array.isArray(f.panel)) {
          const valid = [];
          for (const k of f.panel) {
            const found = findModel(String(k));
            if (found && found.model.chat && found.model.enabled !== false) valid.push(String(k));
          }
          cur.panel = [...new Set(valid)].slice(0, 5);
        }
        if (f.slots && typeof f.slots === "object") {
          cur.slots ||= { code: [], think: [], chat: [] };
          for (const slot of ["code", "think", "chat"]) {
            if (!Array.isArray(f.slots[slot])) continue;
            const valid = [];
            for (const k of f.slots[slot]) {
              const found = findModel(String(k));
              if (found && found.model.chat && found.model.enabled !== false) valid.push(String(k));
            }
            cur.slots[slot] = [...new Set(valid)].slice(0, 5);
          }
        }
        if (f.k !== undefined) cur.k = clamp(Math.round(Number(f.k) || 3), 1, 5);
        if (f.quorum !== undefined) cur.quorum = clamp(Math.round(Number(f.quorum) || 0), 0, 5);
        if (f.strategy !== undefined) cur.strategy = "synthesize";
        if (f.judgeModelId !== undefined) {
          const id = String(f.judgeModelId || "");
          if (id) {
            const found = findModel(id);
            if (!found || !found.model.chat) throw new HttpError(400, "Judge model must be a chat model.", "bad_model");
          }
          cur.judgeModelId = id;
        }
      }
      if (patch.auto && typeof patch.auto === "object") {
        const a = patch.auto;
        s.settings.auto ||= { fusion: true, backups: 3, task: "all" };
        if (a.fusion !== undefined) s.settings.auto.fusion = !!a.fusion;
        if (a.backups !== undefined) s.settings.auto.backups = clamp(Math.round(Number(a.backups) || 0), 0, 6);
        if (a.task !== undefined) {
          const t = String(a.task || "all");
          if (!TASK_FOCUS.some((x) => x.id === t)) throw new HttpError(400, "Unknown auto task focus. Use all, fastest, vision, chat, or code.", "bad_task_focus");
          s.settings.auto.task = t;
        }
      }
      if (patch.requestTimeoutMs !== undefined) s.settings.requestTimeoutMs = clamp(Number(patch.requestTimeoutMs) || 120000, 5000, 300000);
      store.saveNow();
      return jsonResponse(res, 200, { ok: true, state: snapshot(origin) });
    }

    if (pathname === "/api/gateway-key/regenerate" && method === "POST") {
      store.setGatewayKey(randomKey());
      store.saveNow();
      return jsonResponse(res, 200, { ok: true, state: snapshot(origin) });
    }

    if (pathname === "/api/logs/clear" && method === "POST") {
      s.logs = [];
      store.saveNow();
      return jsonResponse(res, 200, { ok: true, state: snapshot(origin) });
    }

    if (pathname === "/api/ratings/run" && method === "POST") {
      const result = await router.runRatings({ endpoint: "/ratings" });
      return jsonResponse(res, 200, { ok: true, ratings: result, state: snapshot(origin) });
    }

    if (pathname === "/api/skills/install" && method === "POST") {
      const body = await readJson(req);
      let fresh;
      if (body.url !== undefined && String(body.url || "").trim()) {
        try {
          fresh = await installFromSource(String(body.url));
        } catch (e) {
          store.addLog({ endpoint: "/skills", type: "SKILL", status: e instanceof HttpError ? e.status : 502, ms: 0, model: String(body.url || ""), provider: "skills", note: `skill install failed: ${String(e?.message || "error").slice(0, 160)}`, error: true });
          store.save();
          throw e;
        }
      } else if (String(body.content || "").trim()) {
        fresh = skillFromContent(body);
      } else {
        throw new HttpError(400, "Add a GitHub link, a skill file URL, or paste the skill text.", "bad_source");
      }
      const { skill, updated } = upsertSkill(s, normalizeSkill(fresh));
      store.addLog({ endpoint: "/skills", type: "SKILL", status: 200, ms: 0, model: skill.name, provider: skill.source || "manual", note: `${updated ? "Updated" : "Installed"} skill ${skill.name}${skill.sourceUrl ? ` from ${skill.sourceUrl}` : ""}` });
      store.saveNow();
      return jsonResponse(res, 200, { ok: true, updated, skill: publicSkill(skill), state: snapshot(origin) });
    }

    if ((m = pathname.match(/^\/api\/skills\/([^/]+)$/))) {
      const skill = findSkill(s, m[1]);
      if (!skill) throw new HttpError(404, "Skill not found.", "not_found");
      if (method === "PATCH") {
        const body = await readJson(req);
        if (body.enabled !== undefined) skill.enabled = !!body.enabled;
        if (body.description !== undefined) skill.description = String(body.description).trim().slice(0, 220);
        if (body.source) skill.source = String(body.source).slice(0, 30);
        if (body.content !== undefined) {
          const text = String(body.content || "").trim();
          if (!text) throw new HttpError(400, "Skill content cannot be empty.", "bad_skill");
          skill.content = text.slice(0, 300000);
          const parsed = parseSkillMarkdown(skill.content, skill.name);
          skill.displayName = parsed.displayName;
          if (body.description === undefined) skill.description = parsed.description;
          skill.tags = parsed.tags;
          skill.triggers = parsed.triggers;
          skill.preferredMode = parsed.preferredMode;
          skill.sections = parsed.sections;
        }
        skill.updatedAt = Date.now();
        store.saveNow();
        return jsonResponse(res, 200, { ok: true, skill: publicSkill(skill), state: snapshot(origin) });
      }
      if (method === "DELETE") {
        s.skills = s.skills.filter((x) => x.id !== skill.id);
        store.addLog({ endpoint: "/skills", type: "SKILL", status: 200, ms: 0, model: skill.name, provider: "skills", note: `Removed skill ${skill.name}` });
        store.saveNow();
        return jsonResponse(res, 200, { ok: true, state: snapshot(origin) });
      }
      return jsonResponse(res, 405, { ok: false, error: { message: "Method not allowed." } });
    }

    if (pathname === "/api/bench" && method === "POST") {
      const body = await readJson(req);
      const model = String(body.model || "auto");
      const bench = await router.bench({ model });
      return jsonResponse(res, 200, { ok: true, bench, state: snapshot(origin) });
    }

    if (pathname === "/api/chat" && method === "POST") {
      return handleUiChat(req, res);
    }

    /* ----------------------------- Chats, projects, media (SQLite) ----------------------------- */

    if (pathname === "/api/chats") {
      if (method === "GET") {
        return jsonResponse(res, 200, { ok: true, chats: chatStore.listChats(), projects: chatStore.listProjects() }, { "Cache-Control": "no-store" });
      }
      if (method === "POST") {
        const body = await readJson(req);
        const chat = chatStore.createChat({
          id: body.id,
          title: body.title,
          projectId: body.projectId || null,
          model: body.model,
          style: body.style,
        });
        return jsonResponse(res, 201, { ok: true, chat });
      }
      return jsonResponse(res, 405, { ok: false, error: { message: "Method not allowed." } });
    }

    if ((m = pathname.match(/^\/api\/chats\/([^/]+)\/messages$/)) && method === "PUT") {
      const body = await readJson(req);
      if (!Array.isArray(body.messages)) throw new HttpError(400, "messages must be an array.", "bad_messages");
      const chat = chatStore.saveMessages(m[1], body.messages, { model: body.model, style: body.style });
      if (!chat) throw new HttpError(404, "Chat not found.", "not_found");
      return jsonResponse(res, 200, { ok: true, chat });
    }

    if ((m = pathname.match(/^\/api\/chats\/([^/]+)$/))) {
      if (method === "GET") {
        const chat = chatStore.getChat(m[1]);
        if (!chat) throw new HttpError(404, "Chat not found.", "not_found");
        return jsonResponse(res, 200, { ok: true, chat }, { "Cache-Control": "no-store" });
      }
      if (method === "PATCH") {
        const body = await readJson(req);
        const patch = {};
        if (body.title !== undefined) patch.title = body.title;
        if ("projectId" in body) patch.projectId = body.projectId || null;
        const chat = chatStore.updateChat(m[1], patch);
        if (!chat) throw new HttpError(404, "Chat not found.", "not_found");
        return jsonResponse(res, 200, { ok: true, chat });
      }
      if (method === "DELETE") {
        if (!chatStore.deleteChat(m[1])) throw new HttpError(404, "Chat not found.", "not_found");
        return jsonResponse(res, 200, { ok: true });
      }
      return jsonResponse(res, 405, { ok: false, error: { message: "Method not allowed." } });
    }

    if (pathname === "/api/projects") {
      if (method === "GET") return jsonResponse(res, 200, { ok: true, projects: chatStore.listProjects() });
      if (method === "POST") {
        const body = await readJson(req);
        const name = String(body.name || "").trim();
        if (!name) throw new HttpError(400, "Project name is required.", "bad_name");
        const project = chatStore.createProject(name);
        return jsonResponse(res, 201, { ok: true, project });
      }
      return jsonResponse(res, 405, { ok: false, error: { message: "Method not allowed." } });
    }

    if ((m = pathname.match(/^\/api\/projects\/([^/]+)$/))) {
      if (method === "PATCH") {
        const body = await readJson(req);
        const project = chatStore.renameProject(m[1], body.name);
        if (!project) throw new HttpError(404, "Project not found.", "not_found");
        return jsonResponse(res, 200, { ok: true, project });
      }
      if (method === "DELETE") {
        if (!chatStore.deleteProject(m[1])) throw new HttpError(404, "Project not found.", "not_found");
        return jsonResponse(res, 200, { ok: true });
      }
      return jsonResponse(res, 405, { ok: false, error: { message: "Method not allowed." } });
    }

    if ((pathname === "/api/media" || pathname === "/api/storage")) {
      if (method === "GET") {
        return jsonResponse(res, 200, { ok: true, given: chatStore.listMedia() }, { "Cache-Control": "no-store" });
      }
      if (method === "POST") {
        const body = await readJson(req);
        if (!String(body.content || "").trim() && !String(body.url || "").trim() && !String(body.prompt || "").trim()) {
          throw new HttpError(400, "Storage content, url, or prompt is required.", "bad_storage");
        }
        const item = chatStore.saveStorageItem({
          kind: body.kind,
          source: body.source || "stored",
          title: body.title,
          lang: body.lang,
          content: body.content,
          url: body.url,
          mime: body.mime,
          prompt: body.prompt,
          chatId: body.chatId,
          msgId: body.msgId,
        });
        return jsonResponse(res, 201, { ok: true, item, given: chatStore.listMedia() });
      }
      return jsonResponse(res, 405, { ok: false, error: { message: "Method not allowed." } });
    }

    if ((m = pathname.match(/^\/api\/(?:media|storage)\/([^/]+)$/)) && method === "DELETE") {
      if (!chatStore.deleteMedia(decodeURIComponent(m[1]))) throw new HttpError(404, "Storage item not found.", "not_found");
      return jsonResponse(res, 200, { ok: true, given: chatStore.listMedia() });
    }

    /* ----------------------------- Cross-chat Memory API (MiniSearch + SQLite) ----------------------------- */

    if (pathname === "/api/memory") {
      if (method === "GET") {
        const qStr = url.searchParams.get("q") || "";
        const items = qStr ? chatStore.memory.recall(qStr, { limit: 40 }) : chatStore.memory.list({ limit: 100 });
        return jsonResponse(res, 200, { ok: true, items, stats: chatStore.memory.stats(), bloodBrowser: hasBloodBrowser(), memoryEngine: MEMORY_ENGINE, agentEngine: AGENT_ENGINE }, { "Cache-Control": "no-store" });
      }
      if (method === "POST") {
        const body = await readJson(req);
        const content = String(body.content || "").trim();
        if (!content) throw new HttpError(400, "Memory content is required.", "bad_memory");
        const item = chatStore.memory.add({ content, kind: body.kind === "fact" ? "fact" : "pinned", role: "user", tags: body.tags || "", importance: 3.0 });
        return jsonResponse(res, 201, { ok: true, item, stats: chatStore.memory.stats() });
      }
      return jsonResponse(res, 405, { ok: false, error: { message: "Method not allowed." } });
    }
    if (pathname === "/api/memory/search" && method === "POST") {
      const body = await readJson(req);
      const items = chatStore.memory.recall(String(body.query || ""), { limit: Number(body.limit) || 12 });
      return jsonResponse(res, 200, { ok: true, items });
    }
    if (pathname === "/api/memory/clear" && method === "POST") {
      chatStore.memory.clearAll();
      return jsonResponse(res, 200, { ok: true, stats: chatStore.memory.stats() });
    }
    if ((m = pathname.match(/^\/api\/memory\/([^/]+)$/)) && method === "DELETE") {
      if (!chatStore.memory.remove(m[1])) throw new HttpError(404, "Memory not found.", "not_found");
      return jsonResponse(res, 200, { ok: true, stats: chatStore.memory.stats() });
    }

    /* ----------------------------- Connectors API (Google Workspace + GitHub) ----------------------------- */

    if (pathname === "/api/connectors/config" && method === "GET") {
      const fb = getFirebaseConfig();
      return jsonResponse(res, 200, {
        ok: true,
        firebase: fb,
        scopes: SCOPES,
      }, { "Cache-Control": "no-store" });
    }

    if (pathname === "/api/connectors/drive" && method === "GET") {
      const authHeader = req.headers["authorization"] || "";
      const token = authHeader.replace(/^Bearer\s+/i, "");
      const q = url.searchParams.get("q") || "trashed = false";
      const pageSize = Number(url.searchParams.get("pageSize")) || 20;
      const data = await proxyDriveFiles(token, { q, pageSize });
      return jsonResponse(res, 200, { ok: true, data });
    }

    if (pathname === "/api/connectors/drive/upload" && method === "POST") {
      const authHeader = req.headers["authorization"] || "";
      const token = authHeader.replace(/^Bearer\s+/i, "");
      const body = await readJson(req);
      const data = await proxyDriveUpload(token, {
        name: body.name,
        mimeType: body.mimeType,
        content: body.content,
      });
      return jsonResponse(res, 201, { ok: true, data });
    }

    if (pathname === "/api/connectors/gmail" && method === "GET") {
      const authHeader = req.headers["authorization"] || "";
      const token = authHeader.replace(/^Bearer\s+/i, "");
      const q = url.searchParams.get("q") || "";
      const maxResults = Number(url.searchParams.get("maxResults")) || 15;
      const data = await proxyGmailMessages(token, { q, maxResults });
      return jsonResponse(res, 200, { ok: true, data });
    }

    if (pathname === "/api/connectors/gmail/draft" && method === "POST") {
      const authHeader = req.headers["authorization"] || "";
      const token = authHeader.replace(/^Bearer\s+/i, "");
      const body = await readJson(req);
      const data = await proxyGmailDraft(token, {
        to: body.to,
        subject: body.subject,
        body: body.body,
      });
      return jsonResponse(res, 201, { ok: true, data });
    }

    if (pathname === "/api/connectors/github" && method === "GET") {
      const authHeader = req.headers["authorization"] || "";
      const token = authHeader.replace(/^Bearer\s+/i, "") || url.searchParams.get("token") || "";
      const q = url.searchParams.get("q") || "topic:artificial-intelligence";
      const limit = Number(url.searchParams.get("limit")) || 15;
      const data = await proxyGitHubSearch({ q, token, limit });
      return jsonResponse(res, 200, { ok: true, data });
    }

    /* ----------------------------- Agent tool approval execution ----------------------------- */

    if (pathname === "/api/agent/tool" && method === "POST") {
      const body = await readJson(req);
      const action = { tool: String(body.tool || ""), args: body.args || {}, reason: String(body.reason || "") };
      const result = await executeAgentTool(action, {
        root: ROOT,
        memory: chatStore.memory,
        listProjectFiles,
        readProjectFile,
        projectPath,
        relToRoot,
      });
      return jsonResponse(res, result.ok ? 200 : 400, result);
    }

    if (pathname === "/api/images/generate" && method === "POST") {
      return handleUiImage(req, res);
    }

    if ((m = pathname.match(/^\/api\/images\/([^/]+)$/)) && method === "DELETE") {
      const img = s.images.find((i) => i.id === m[1]);
      if (!img) throw new HttpError(404, "Image not found.", "not_found");
      s.images = s.images.filter((i) => i.id !== img.id);
      if (img.file) {
        chatStore.markMediaDeleted(`/generated/${path.basename(img.file)}`);
        try {
          fs.unlinkSync(path.join(dataDir, "generated", path.basename(img.file)));
        } catch {}
      }
      store.saveNow();
      return jsonResponse(res, 200, { ok: true, state: snapshot(origin) });
    }

    /* ----------------------------- Background task agent ----------------------------- */

    if (pathname === "/api/tasks" && method === "GET") {
      return jsonResponse(res, 200, { ok: true, tasks: tasks.list(), stats: tasks.stats() });
    }
    if (pathname === "/api/tasks" && method === "POST") {
      const body = await readJson(req);
      const prompt = String(body.prompt || "").trim();
      if (!prompt) throw new HttpError(400, "Enter a task prompt first.", "bad_prompt");
      const task = tasks.create({
        prompt,
        title: body.title || "",
        model: body.model || "auto",
        mode: body.mode || "agent",
        webSearch: !!body.webSearch,
        priority: Number(body.priority) || 0,
      });
      return jsonResponse(res, 201, { ok: true, task, tasks: tasks.list(), stats: tasks.stats() });
    }
    if (pathname === "/api/tasks/pause" && method === "POST") {
      return jsonResponse(res, 200, { ok: true, stats: tasks.pause(), tasks: tasks.list() });
    }
    if (pathname === "/api/tasks/resume" && method === "POST") {
      return jsonResponse(res, 200, { ok: true, stats: tasks.resume(), tasks: tasks.list() });
    }
    const taskAction = pathname.match(/^\/api\/tasks\/([^/]+)\/(cancel|retry)$/);
    if (taskAction && method === "POST") {
      const id = decodeURIComponent(taskAction[1]);
      const action = taskAction[2];
      const task = action === "cancel" ? tasks.cancel(id) : tasks.retry(id);
      if (!task) throw new HttpError(404, "Task not found.", "not_found");
      return jsonResponse(res, 200, { ok: true, task, tasks: tasks.list(), stats: tasks.stats() });
    }
    const taskById = pathname.match(/^\/api\/tasks\/([^/]+)$/);
    if (taskById && method === "GET") {
      const task = tasks.find(decodeURIComponent(taskById[1]));
      if (!task) throw new HttpError(404, "Task not found.", "not_found");
      return jsonResponse(res, 200, { ok: true, task });
    }
    if (taskById && method === "DELETE") {
      const ok = tasks.remove(decodeURIComponent(taskById[1]));
      if (!ok) throw new HttpError(404, "Task not found.", "not_found");
      return jsonResponse(res, 200, { ok: true, tasks: tasks.list(), stats: tasks.stats() });
    }

    /* ----------------------------- Tools: terminal, files, browser ----------------------------- */

    if (pathname === "/api/terminal/run" && method === "POST") {
      const body = await readJson(req);
      const command = String(body.command || "").trim();
      if (!command) throw new HttpError(400, "Type a command first.", "bad_command");
      if (command.length > 4000) throw new HttpError(400, "The command is too long.", "bad_command");
      const cwd = body.cwd ? projectPath(body.cwd) : ROOT;
      let cst;
      try {
        cst = fs.statSync(cwd);
      } catch {
        throw new HttpError(400, "Working folder not found.", "bad_path");
      }
      if (!cst.isDirectory()) throw new HttpError(400, "Working folder is not a folder.", "bad_path");
      const sse = openSse(res);
      const started = Date.now();
      const isWin = process.platform === "win32";
      const shell = isWin ? process.env.ComSpec || "cmd.exe" : process.env.SHELL || "/bin/bash";
      const args = isWin ? ["/d", "/s", "/c", command] : ["-lc", command];
      let child;
      try {
        child = spawn(shell, args, { cwd, env: { ...process.env }, windowsHide: true });
      } catch (e) {
        sse.send({ type: "error", message: `Could not start the shell: ${String(e?.message || e).slice(0, 160)}` });
        sse.end();
        return;
      }
      let finished = false;
      const send = (ev) => sse.send(ev);
      const finish = (ev) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        send(ev);
        sse.end();
      };
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {}
        finish({ type: "out", stream: "stderr", text: `\n[stopped: the command ran longer than ${Math.round(TERM_TIMEOUT_MS / 1000)}s]\n` });
        finish({ type: "exit", code: 124, signal: "timeout", ms: Date.now() - started });
      }, TERM_TIMEOUT_MS);
      child.stdout?.on("data", (buf) => send({ type: "out", stream: "stdout", text: buf.toString("utf8") }));
      child.stderr?.on("data", (buf) => send({ type: "out", stream: "stderr", text: buf.toString("utf8") }));
      child.on("error", (e) => {
        send({ type: "out", stream: "stderr", text: `[shell error] ${String(e?.message || e)}\n` });
        finish({ type: "exit", code: 1, signal: "", ms: Date.now() - started });
      });
      child.on("close", (code, sig) => finish({ type: "exit", code: code == null ? 1 : code, signal: sig || "", ms: Date.now() - started }));
      res.on("close", () => {
        if (!finished) {
          finished = true;
          clearTimeout(timer);
          try {
            child.kill();
          } catch {}
        }
      });
      return;
    }

    if (pathname === "/api/files/list" && method === "GET") {
      return jsonResponse(res, 200, { ok: true, ...listProjectFiles(url.searchParams.get("path") || "") }, { "Cache-Control": "no-store" });
    }

    if (pathname === "/api/files/read" && method === "GET") {
      return jsonResponse(res, 200, { ok: true, ...readProjectFile(url.searchParams.get("path") || "") }, { "Cache-Control": "no-store" });
    }

    if (pathname === "/api/files/raw" && method === "GET") {
      const abs = projectPath(url.searchParams.get("path") || "", { allowRoot: false });
      const ext = path.extname(abs).toLowerCase();
      const type = FILE_IMAGE_MIME[ext] || MIME[ext];
      if (!type) throw new HttpError(400, "This file type is not shown inline.", "bad_type");
      let data;
      try {
        data = fs.readFileSync(abs);
      } catch {
        throw new HttpError(404, "File not found.", "not_found");
      }
      res.writeHead(200, { "Content-Type": type, "Content-Length": data.length, "Cache-Control": "no-store" });
      res.end(data);
      return;
    }

    if ((pathname === "/api/files/write" && (method === "PUT" || method === "POST")) || (pathname === "/api/files/save" && method === "POST")) {
      const body = await readJson(req);
      const abs = projectPath(body.path || "", { allowRoot: false });
      const rel = relToRoot(abs);
      if (rel === "data" || rel.startsWith("data/") || rel.split("/").some((p) => p.startsWith("."))) {
        throw new HttpError(400, "This file is protected. Edit it from the terminal or an editor.", "protected_path");
      }
      const ext = path.extname(abs).toLowerCase();
      if (FILE_IMAGE_MIME[ext] || ext === ".pdf") throw new HttpError(400, "Only text files can be saved here.", "bad_type");
      const content = String(body.content ?? "");
      if (Buffer.byteLength(content) > MAX_WRITE_FILE) throw new HttpError(413, "The file is too large to save (over 2 MB).", "too_big");
      let existed = false;
      try {
        existed = fs.statSync(abs).isFile();
      } catch {}
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content, "utf8");
      const st = fs.statSync(abs);
      return jsonResponse(res, 200, { ok: true, path: rel, existed, size: st.size, mtime: Math.round(st.mtimeMs) });
    }

    if (pathname === "/api/browser/page" && method === "GET") {
      const target = String(url.searchParams.get("url") || "").trim();
      let u = null;
      try {
        u = new URL(target);
      } catch {}
      if (!u || !/^https?:$/.test(u.protocol)) {
        return sendHtmlPage(res, 400, "Cannot open this link", "Use a full http or https URL, a port like :5173, or search Google.");
      }
      const isLocalPort = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/i.test(u.hostname);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), isLocalPort ? 6000 : 20000);
      let upstream;
      try {
        upstream = await fetch(u.toString(), {
          redirect: "follow",
          signal: ctrl.signal,
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
            Accept: "text/html,application/xhtml+xml,application/json,text/plain;q=0.9,image/*;q=0.8,*/*;q=0.5",
            "Accept-Language": "en-US,en;q=0.9",
          },
        });
      } catch (e) {
        clearTimeout(timer);
        if (isLocalPort) {
          const portLabel = u.port || (u.protocol === "https:" ? "443" : "80");
          return sendHtmlPage(res, 502, `Nothing running on port ${portLabel}`, `Start your dev server on ${u.origin} first, then click Reload.`);
        }
        return sendHtmlPage(res, 502, "Cannot open this link", `The site did not answer (${String(e?.message || "network error").slice(0, 120)}). Check the URL and your connection.`);
      }
      clearTimeout(timer);
      if (!upstream.ok) return sendHtmlPage(res, upstream.status === 404 ? 404 : 502, `The site answered HTTP ${upstream.status}`, "The page is not available. Try the Open button to load it in a new tab.");
      const type = (upstream.headers.get("content-type") || "").toLowerCase();
      let buf;
      try {
        buf = Buffer.from(await upstream.arrayBuffer());
      } catch {
        return sendHtmlPage(res, 502, "Cannot read this page", "The site stopped sending data.");
      }
      if (buf.length > 4_000_000) return sendHtmlPage(res, 413, "This page is too large", "The page is over 4 MB, so it cannot open inside the panel.");
      const finalUrl = upstream.url || u.toString();
      const looksHtml = type.includes("text/html") || /^\s*<!doctype html|^\s*<html[\s>]/i.test(buf.subarray(0, 600).toString("utf8"));
      if (looksHtml) {
        let html = buf.toString("utf8");
        const inject = `<base href="${finalUrl.replace(/"/g, "&quot;")}"><meta name="referrer" content="no-referrer">`;
        if (/<head[^>]*>/i.test(html)) html = html.replace(/<head([^>]*)>/i, `<head$1>${inject}`);
        else if (/<html[^>]*>/i.test(html)) html = html.replace(/<html([^>]*)>/i, `<html$1><head>${inject}</head>`);
        else html = inject + html;
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Length": Buffer.byteLength(html) });
        res.end(html);
        return;
      }
      const passthrough = /^(text\/|application\/(json|xml|pdf)|image\/)/.test(type) ? type : "application/octet-stream";
      res.writeHead(200, { "Content-Type": passthrough, "Cache-Control": "no-store", "Content-Length": buf.length });
      res.end(buf);
      return;
    }

    if (pathname === "/api/preview/live") {
      if (method === "GET") {
        const raw = livePreview?.html || "<!doctype html><html><body><p>No preview running yet.</p></body></html>";
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Length": Buffer.byteLength(raw, "utf8"),
        });
        res.end(raw);
        return;
      }
      if (method === "PUT" || method === "POST") {
        const body = await readJson(req);
        const html = String(body.html || "").trim();
        if (!html) throw new HttpError(400, "HTML content is required.", "bad_preview");
        if (Buffer.byteLength(html, "utf8") > 3_000_000) throw new HttpError(413, "Preview HTML too large (over 3 MB).", "too_big");
        livePreview = {
          html,
          title: String(body.title || "Canvas Preview").slice(0, 100),
          updatedAt: Date.now(),
        };
        const port = url.port ? Number(url.port) : (url.protocol === "https:" ? 443 : 3000);
        return jsonResponse(res, 200, {
          ok: true,
          port,
          title: livePreview.title,
          url: "/api/preview/live",
          fullUrl: `${origin}/api/preview/live`,
          updatedAt: livePreview.updatedAt,
        });
      }
      return jsonResponse(res, 405, { ok: false, error: { message: "Method not allowed." } });
    }

    if (pathname === "/api/ports" && method === "GET") {
      const common = [3000, 3001, 4000, 4173, 4200, 5000, 5173, 5174, 8000, 8080, 8081, 8888, 9000];
      const probePort = (port) =>
        new Promise((resolve) => {
          const sock = net.createConnection({ host: "127.0.0.1", port });
          let settled = false;
          const finish = (open) => {
            if (settled) return;
            settled = true;
            try { sock.destroy(); } catch {}
            resolve(open ? port : 0);
          };
          sock.setTimeout(180);
          sock.once("connect", () => finish(true));
          sock.once("timeout", () => finish(false));
          sock.once("error", () => finish(false));
        });
      const found = (await Promise.all(common.map(probePort))).filter(Boolean);
      const ports = found.map((port) => ({
        port,
        url: `http://localhost:${port}`,
        label: port === 3000 ? "FusionRelay" : `Port ${port}`,
      }));
      return jsonResponse(res, 200, { ok: true, ports });
    }

    return jsonResponse(res, 404, { ok: false, error: { message: `Unknown API endpoint ${method} ${pathname}.`, code: "not_found" } });
  }

  /* ----------------------------- HTTP server ----------------------------- */

  const server = http.createServer(async (req, res) => {
    const origin = originOf(req);
    const url = new URL(req.url || "/", origin);
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      pathname = url.pathname;
    }
    const isV1 = pathname === "/v1" || pathname.startsWith("/v1/");
    const isApi = pathname.startsWith("/api/");
    // The OpenAI-compatible gateway is callable from browser apps, so it gets CORS.
    // The dashboard API can read keys, so it stays same-origin only (no CORS + Origin check below).
    if (isV1) for (const [k, v] of Object.entries(CORS_HEADERS)) res.setHeader(k, v);
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (isApi && req.headers.origin && req.headers.origin !== origin) {
      return jsonResponse(res, 403, { ok: false, error: { message: "Cross-origin dashboard requests are not allowed.", code: "forbidden" } });
    }
    try {
      if (pathname === "/health") {
        return jsonResponse(res, 200, {
          ok: true,
          name: "FusionRelay",
          version: "1.0.0",
          uptime_s: Math.round(process.uptime()),
          providers: st().providers.length,
          models: st().providers.reduce((a, p) => a + (p.enabled ? (p.models || []).filter((mm) => mm.enabled !== false).length : 0), 0),
        });
      }
      if (pathname.startsWith("/api/")) return await handleApi(req, res, url, origin);
      if (pathname === "/v1" || pathname.startsWith("/v1/")) return await handleGateway(req, res, url, origin);
      return serveStatic(req, res, pathname);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (!(e instanceof HttpError) && !["ECONNRESET", "ERR_STREAM_PREMATURE_CLOSE"].includes(e?.code)) {
        console.error(`[error] ${req.method} ${pathname}:`, e?.stack || e);
      }
      if (res.headersSent) {
        try {
          res.end();
        } catch {}
        return;
      }
      if (pathname.startsWith("/v1")) {
        return gatewayError(res, status, e?.message || "Server error", e?.code || "server_error", status >= 500 ? "server_error" : "invalid_request_error", e?.details);
      }
      return jsonResponse(res, status, { ok: false, error: { message: e?.message || "Server error", code: e?.code || "server_error", ...(e?.details ? { details: e.details } : {}) } });
    }
  });

  // Close the chat database and task queue when the HTTP server stops.
  server.on("close", () => {
    chatStore.close();
    tasks.close();
  });

  return { server, store, chatStore, router, tasks, secure, snapshot, publicProvider };
}
