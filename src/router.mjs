import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  HttpError,
  abortError,
  clamp,
  estimateTokens,
  flattenContent,
  messagesToText,
  sleep,
  truncate,
  uid,
} from "./util.mjs";
import {
  ProviderError,
  callChat,
  callImage,
  fetchUpstreamModels,
  guessKind,
  modelMetaFromRemote,
  sniffImageMime,
  testProviderKeys,
} from "./providers.mjs";
import { heuristicPreset } from "./demo.mjs";
import { TASKS, RATING_DIMS, TASK_FOCUS, TASK_FOCUS_IDS, heuristicRatings, heuristicTask, taskDim, guessVision } from "./ratings.mjs";
import { skillsInstruction } from "./skills.mjs";
import { withWebContext } from "./web.mjs";
import { withSearchContext, queriesFromText } from "./search.mjs";

export const STRATEGIES = ["auto", "decision", "fusion", "balanced", "smartest", "fastest", "reliable", "round-robin", "priority"];

export const STRATEGY_LABELS = {
  auto: "Auto (Ratings)",
  decision: "Decision",
  fusion: "Fusion",
  balanced: "Balanced",
  smartest: "Smartest",
  fastest: "Fastest",
  reliable: "Reliable",
  "round-robin": "Round Robin",
  priority: "Priority",
};

// A provider that refuses chat with an auth/account error (401/403 or an
// explicit "connect your agent" message) is skipped for chat for a while, so
// requests do not keep landing on a dead token. A test or enable clears it.
const CHAT_BLOCK_MS = 10 * 60 * 1000;
const TASK_ROUTER_MARK = "FUSIONRELAY_TASK_ROUTER";
const MODEL_RATER_MARK = "FUSIONRELAY_MODEL_RATER";

export function isChatBlockError(err) {
  const status = err instanceof ProviderError ? err.status : Number(err?.status) || 0;
  const msg = String(err?.message || "");
  return status === 401 || status === 403 || /connect your agent|create an api token|unauthenticated|invalid[^\n]{0,24}(api[ _-]?key|key|token)|unauthori[sz]ed|model_access_denied/i.test(msg);
}

function chatBlockActive(provider) {
  const b = provider.chatBlocked;
  return !!(b && b.at && Date.now() - b.at < CHAT_BLOCK_MS);
}

const WEIGHTS = {
  balanced: { q: 0.4, r: 0.35, s: 0.25 },
  smartest: { q: 0.7, r: 0.2, s: 0.1 },
  fastest: { q: 0.2, r: 0.2, s: 0.6 },
  reliable: { q: 0.2, r: 0.65, s: 0.15 },
  priority: { q: 0.4, r: 0.35, s: 0.25 },
  "round-robin": { q: 0.4, r: 0.35, s: 0.25 },
};

const ASPECTS = {
  "1:1": [1024, 1024],
  "16:9": [1344, 768],
  "9:16": [768, 1344],
  "3:2": [1248, 832],
  "2:3": [832, 1248],
  "4:3": [1184, 880],
  "3:4": [880, 1184],
};

export function strategyLabel(s) {
  return STRATEGY_LABELS[s] || s;
}

function styleInstruction(style) {
  switch (String(style || "").toLowerCase()) {
    case "claude":
      return "Reply style: clear, thoughtful prose. Lead with the answer, then explain briefly. Use short paragraphs and examples only when they help.";
    case "gpt":
      return (
        "Reply style (ChatGPT): Write clean GitHub-flavored Markdown. Start with a direct answer, then the details. " +
        "Use short paragraphs with one blank line between blocks. Use ## or ### headings only when the answer has two or more sections; do not add a heading to a short answer. " +
        "Use '-' bullets for unordered lists, '1.' for steps in order, and two-space indents for nested items. " +
        "Use a Markdown table only to compare two or more items, with a header row and |---| separator. " +
        "Use fenced code blocks with a language tag (```python) and inline code for names, paths, and commands. " +
        "Put display math in $$...$$ on its own lines, and inline math in \\(...\\). " +
        "Use **bold** only for key terms, never for whole sentences. Do not wrap the answer in HTML unless the user asks for HTML. " +
        "Do not add a closing question or filler such as 'I hope this helps'. End with a short next step only when it is useful."
      );
    case "concise":
      return "Reply style: be as brief as possible. Give the answer in the fewest clear words. No filler.";
    default:
      return "";
  }
}

/** True when a model can read image parts (stored flag, else the model name). */
function modelVision(model) {
  if (!model?.chat) return false;
  return model.vision !== undefined ? !!model.vision : guessVision(model.remoteId || model.name || "");
}

/** Convert image parts to plain text for models that cannot view images. */
function textOnlyContent(content) {
  if (!Array.isArray(content)) return content;
  return content
    .map((p) => {
      if (typeof p === "string") return p;
      if (p?.type === "text" || p?.type === "input_text") return p.text || "";
      if (p?.type === "image_url") {
        const u = String(p.image_url?.url || p.image_url || "");
        return /^https?:\/\//i.test(u) ? `[Image link: ${u}]` : "[Image attached, but this model cannot view images]";
      }
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

function messagesForModel(messages, model) {
  if (modelVision(model) || !Array.isArray(messages)) return messages;
  if (!messages.some((m) => Array.isArray(m?.content))) return messages;
  return messages.map((m) => (Array.isArray(m?.content) ? { ...m, content: textOnlyContent(m.content) } : m));
}

function normalizeRequestedModel(model) {
  const m = String(model || "auto").trim();
  return m || "auto";
}

function appendSystem(messages, text) {
  const list = Array.isArray(messages) ? messages.map((m) => ({ ...m })) : [];
  const sys = list.find((m) => m.role === "system");
  if (sys) sys.content = flattenContent(sys.content) + "\n\n" + text;
  else list.unshift({ role: "system", content: text });
  return list;
}

function addStyle(messages, style) {
  const inst = styleInstruction(style);
  if (!inst) return messages;
  const list = Array.isArray(messages) ? messages.map((m) => ({ ...m })) : [];
  const sys = list.find((m) => m.role === "system");
  if (sys) sys.content = flattenContent(sys.content) + "\n\n" + inst;
  else list.unshift({ role: "system", content: inst });
  return list;
}

export function createRouter({ store, secure }) {
  const state = () => store.state;
  const generatedDir = path.join(store.dataDir, "generated");
  fs.mkdirSync(generatedDir, { recursive: true });

  /* ----------------------------- Keys & rotation ----------------------------- */

  function keyPlain(provider, key) {
    if (provider.type === "demo") return "";
    return secure.decrypt(key.enc);
  }

  /**
   * Continuous round-robin key selection. Every pick advances the persisted
   * cursor, so consecutive requests walk through the provider's keys in order.
   * Keys on cooldown, disabled, or already tried for this request are skipped.
   * With continuousRotation off, the least-recently-used healthy key is picked.
   */
  function pickNextKey(provider, skip = new Set()) {
    const keys = provider.keys || [];
    if (!keys.length) {
      // Local OpenAI-compatible servers often need no key at all.
      if (provider.type === "custom") return { id: "key_none", label: "no key", hint: "no key", enc: "", enabled: true, virtual: true };
      return null;
    }
    const now = Date.now();
    const st = state();
    const rotate = st.settings.continuousRotation !== false;
    let start = 0;
    if (rotate) {
      start = (((st.cursors.keys[provider.id] || 0) % keys.length) + keys.length) % keys.length;
    } else {
      let best = -1;
      let bestTime = Infinity;
      keys.forEach((k, i) => {
        const usable = k.enabled && !skip.has(k.id) && (k.cooldownUntil || 0) <= now;
        if (usable && (k.lastUsedAt || 0) < bestTime) {
          best = i;
          bestTime = k.lastUsedAt || 0;
        }
      });
      if (best === -1) return null;
      start = best;
    }
    for (let n = 0; n < keys.length; n++) {
      const idx = (start + n) % keys.length;
      const k = keys[idx];
      if (!k.enabled || skip.has(k.id) || (k.cooldownUntil || 0) > now) continue;
      st.cursors.keys[provider.id] = (idx + 1) % keys.length;
      st.cursors.counts[provider.id] = (st.cursors.counts[provider.id] || 0) + 1;
      return k;
    }
    return null;
  }

  function markKeySuccess(provider, key, ms) {
    if (key.virtual) {
      if (provider.enabled) provider.status = "ready";
      return;
    }
    key.lastUsedAt = Date.now();
    key.uses = (key.uses || 0) + 1;
    key.errors = 0;
    key.cooldownUntil = 0;
    key.cooldownReason = "";
    key.lastError = "";
    if (Number.isFinite(ms)) {
      provider.latencyMs = provider.latencyMs ? Math.round(provider.latencyMs * 0.6 + ms * 0.4) : Math.round(ms);
    }
    if (provider.enabled) provider.status = "ready";
  }

  function markKeyFailure(provider, key, err) {
    const status = err instanceof ProviderError ? err.status : 0;
    if (key.virtual) return;
    key.lastUsedAt = Date.now();
    key.uses = (key.uses || 0) + 1;
    key.errors = (key.errors || 0) + 1;
    key.lastError = truncate(err?.message || "Request failed", 220);
    let seconds = 0;
    if (status === 429) seconds = clamp(Number(err.retryAfter) || 30, 5, 3600);
    else if (status === 401 || status === 403) seconds = 60;
    else if (status === 504 || status === 0) seconds = 10;
    // 5xx and 400/404/422 are model or request problems, not key problems. Keep the
    // key usable so the same request can fail over to another model on this provider;
    // model scores drop instead, so later requests avoid the failing model.
    if (seconds > 0) {
      key.cooldownUntil = Date.now() + seconds * 1000;
      key.cooldownReason = status ? `HTTP ${status}` : "network error";
    }
  }

  /* ----------------------------- Scoring ----------------------------- */

  function statsFor(modelKey) {
    const st = state().stats[modelKey];
    const calls = st?.calls || 0;
    const ok = st?.ok || 0;
    // Smoothed reliability with a neutral 0.92 prior.
    const rel = (ok + 0.92 * 4) / (calls + 4);
    const emaMs = st?.emaMs ?? 1500;
    const speed = 1 - clamp(emaMs / 12000, 0, 1);
    return { calls, ok, fail: st?.fail || 0, rel, speed, emaMs, avgMs: ok ? Math.round((st?.totalMs || 0) / ok) : null, tokens: st?.tokens || 0 };
  }

  function scoreModel(model) {
    const st = statsFor(model.key);
    const q = Number.isFinite(model.quality) ? model.quality : 0.74;
    const qPts = Math.round(clamp(q, 0, 1) * 40);
    const rPts = Math.round(clamp(st.rel, 0, 1) * 35);
    const sPts = Math.round(clamp(st.speed, 0, 1) * 25);
    return { score: qPts + rPts + sPts, quality: q, qPts, rPts, sPts, reliability: st.rel, speed: st.speed, calls: st.calls, fail: st.fail, avgMs: st.avgMs, emaMs: st.emaMs, tokens: st.tokens };
  }

  function strategyScore(model, strategy) {
    const w = WEIGHTS[strategy] || WEIGHTS.balanced;
    const s = scoreModel(model);
    return w.q * s.quality + w.r * s.reliability + w.s * s.speed;
  }

  function recordAttempt(modelKey, { ok, ms, usage }) {
    const st = state();
    const rec = st.stats[modelKey] || (st.stats[modelKey] = { calls: 0, ok: 0, fail: 0, totalMs: 0, emaMs: null, tokens: 0, lastMs: 0, lastAt: 0 });
    rec.calls++;
    rec.lastAt = Date.now();
    rec.lastMs = Math.round(ms || 0);
    if (ok) {
      rec.ok++;
      rec.totalMs += ms || 0;
      rec.emaMs = rec.emaMs == null ? ms || 0 : Math.round(rec.emaMs * 0.65 + (ms || 0) * 0.35);
      if (usage?.total_tokens) rec.tokens += usage.total_tokens;
    } else {
      rec.fail++;
    }
  }

  /* ----------------------------- Task ratings (marks) ----------------------------- */

  /** Stored decision-model marks when present, else the name-based prior. */
  function ratingsFor(model) {
    const key = model.key || "";
    const base = heuristicRatings(model);
    const stored = (state().ratings || {})[key];
    if (!stored) return { ...base, source: "heuristic" };
    const out = {};
    for (const d of RATING_DIMS) out[d] = Number.isFinite(stored[d]) ? clamp(Math.round(stored[d]), 0, 100) : base[d];
    return { ...out, source: stored.source || "decision", at: stored.at || 0, by: stored.by || "" };
  }

  /** Mark for one task, blended with live reliability and speed. */
  function taskScore(model, dim, stats = null) {
    const r = ratingsFor(model);
    const st = stats || statsFor(model.key || "");
    const value = (r[dim] ?? 0) / 100;
    return value * 0.74 + clamp(st.rel, 0, 1) * 0.18 + clamp(st.speed, 0, 1) * 0.08;
  }

  /** Chat candidates ranked for a task by its mark, then reliability and speed. */
  function ratedCandidates(task) {
    const dim = taskDim(task);
    return readyCandidates({ kind: "chat" })
      .map((c) => {
        const stats = statsFor(c.key);
        const rating = ratingsFor(c.model);
        return { ...c, rating, stats, ts: taskScore(c.model, dim, stats) };
      })
      // Live failures outrank a high mark: models that keep failing go last.
      .sort((a, b) => Number(looksDead(a.stats)) - Number(looksDead(b.stats)) || b.ts - a.ts || (b.rating[dim] ?? 0) - (a.rating[dim] ?? 0) || (a.model.priority ?? 100) - (b.model.priority ?? 100) || a.key.localeCompare(b.key));
  }

  /** A model with real calls and zero successes (for example a removed endpoint) is not usable. */
  function looksDead(stats) {
    return stats.calls >= 2 && stats.ok === 0;
  }

  /** The high-intelligence model that thinks, classifies, rates, and judges. */
  function decisionCandidate() {
    const all = readyCandidates({ kind: "chat" });
    if (!all.length) return null;
    const st = state();
    if (st.settings.decisionModelId) {
      const hit = all.find((c) => c.key === st.settings.decisionModelId);
      if (hit) return hit;
    }
    const ranked = ratedCandidates("long");
    const alive = ranked.filter((c) => !looksDead(c.stats));
    // Prefer the best long-text model; tie-break toward reasoning models.
    return alive.find((c) => c.rating.long >= 80) || alive[0] || ranked[0] || all[0];
  }

  function blockedProvidersNote() {
    const st = state();
    const parts = [];
    for (const p of st.providers) {
      if (!p.enabled) continue;
      if (chatBlockActive(p)) parts.push(`${p.name}: chat blocked (${truncate(p.chatBlocked?.reason || "key refused", 110)})`);
      else if (p.type !== "demo" && p.type !== "custom" && !(p.keys || []).some((k) => k.enabled)) parts.push(`${p.name}: no enabled key`);
    }
    return parts.join("; ");
  }

  /** Why a requested model cannot be used, or null when it is ready. */
  function explainUnavailable(requested) {
    const st = state();
    for (const p of st.providers) {
      for (const m of p.models || []) {
        const key = m.key || `${p.id}::${m.remoteId}`;
        if (key !== requested && m.remoteId !== requested) continue;
        if (m.image && !m.chat) {
          return { status: 400, code: "wrong_model_kind", message: `Model "${requested}" is an image model, not a chat model. Use POST /v1/images/generations with this model, or pick a chat model.` };
        }
        if (!p.enabled) return { status: 503, code: "provider_disabled", message: `Model "${requested}" is not available: provider ${p.name} is disabled. Enable ${p.name} in the dashboard and try again.` };
        if (m.enabled === false) return { status: 503, code: "model_disabled", message: `Model "${requested}" is not available: the model is disabled in ${p.name}. Enable it in Models and try again.` };
        if (chatBlockActive(p)) return { status: 503, code: "provider_blocked", message: `Model "${requested}" is not available: ${p.name} refused chat (${truncate(p.chatBlocked?.reason || "key refused", 180)}). Fix the provider key, press Test, then try again.` };
        if (p.type !== "demo" && p.type !== "custom") {
          const keys = p.keys || [];
          if (!keys.some((k) => k.enabled)) return { status: 503, code: "no_key", message: `Model "${requested}" is not available: ${p.name} has no enabled API key. Add a key and press Test.` };
          const now = Date.now();
          const cooling = keys.filter((k) => k.enabled && (k.cooldownUntil || 0) > now);
          if (cooling.length === keys.filter((k) => k.enabled).length && cooling.length) {
            const soonest = cooling.reduce((a, b) => ((a.cooldownUntil || 0) <= (b.cooldownUntil || 0) ? a : b));
            const wait = Math.max(1, Math.ceil((soonest.cooldownUntil - now) / 1000));
            return { status: 429, code: "keys_cooling", message: `Model "${requested}" is not available now: every ${p.name} key is cooling down (${soonest.cooldownReason || "rate limit"}). Try again in ${wait}s.` };
          }
        }
        return null;
      }
    }
    return {
      status: 404,
      code: "model_not_found",
      message: `Model "${requested}" is not configured in FusionRelay. Use GET /v1/models to list ready models, or use "auto" to let the task router pick the best ready model.`,
    };
  }

  /**
   * Web search planner: the decision model reads the request and writes up to
   * three search queries. Falls back to the user's own words when no planner
   * model is ready, so search still works with any provider.
   */
  async function planWebSearch(messages, { signal } = {}) {
    const lastUser = [...(messages || [])].reverse().find((m) => m.role === "user");
    const text = (flattenContent(lastUser?.content ?? "") || messagesToText(messages)).trim();
    const fallback = () => {
      const qs = queriesFromText(text);
      return { queries: qs, reason: "from your question", by: "heuristic (no planner model used)", source: "heuristic" };
    };
    if (!text) return { queries: [], reason: "empty request", by: "heuristic", source: "heuristic" };
    const cand = decisionCandidate();
    if (!cand) return fallback();
    try {
      const res = await attemptCandidate(
        cand,
        {
          messages: [
            {
              role: "system",
              content:
                `${TASK_ROUTER_MARK}: You are the web search planner. Read the user's request and write the search queries that will find the facts needed to answer it well.\n` +
                "Rules: 1 to 3 short queries. Keep names, dates, versions and product names exact. Do not answer the question. Do not add quotes around the whole query.\n" +
                'Reply with ONLY JSON: {"queries":["query one","query two"],"reason":"max 10 words"}',
            },
            { role: "user", content: "User request:\n" + truncate(text.replace(/\n\n--- (Website content|Web search results)[\s\S]*$/, ""), 1800) },
          ],
          stream: false,
          temperature: 0,
          max_tokens: 300,
          timeoutMs: Math.min(15000, st.settings.requestTimeoutMs || 15000),
        },
        { signal, trace: [] },
      );
      // Strict JSON first; small models often add stray text, so fall back to reading the array.
      let rawQueries = [];
      let reason = "planned queries";
      const m = res.text.match(/\{[\s\S]*\}/);
      if (m) {
        try {
          const j = JSON.parse(m[0]);
          rawQueries = Array.isArray(j.queries) ? j.queries : typeof j.queries === "string" ? [j.queries] : [];
          if (j.reason) reason = String(j.reason);
        } catch {}
      }
      if (!rawQueries.length) {
        const arr = res.text.match(/["']?queries["']?\s*:\s*\[([\s\S]*?)\]/i);
        if (arr) rawQueries = [...arr[1].matchAll(/["']([^"'\n]{3,180})["']/g)].map((x) => x[1]);
      }
      const qs = rawQueries.map((q) => String(q || "").replace(/\s+/g, " ").trim().slice(0, 180)).filter(Boolean);
      const uniq = [...new Set(qs)].slice(0, 3);
      if (uniq.length) {
        return {
          queries: uniq,
          reason: truncate(reason, 90),
          by: `${res.provider.name} · ${res.remoteId}`,
          source: "decision",
        };
      }
      return fallback();
    } catch (e) {
      if (e?.name === "AbortError" || signal?.aborted) throw e?.name === "AbortError" ? e : abortError();
      return fallback();
    }
  }

  /** Decision model reads the request and returns the task: image | code | long | chat. */
  async function classifyTask(messages, { signal } = {}) {
    const st = state();
    const lastUser = [...(messages || [])].reverse().find((m) => m.role === "user");
    const text = flattenContent(lastUser?.content ?? "") || messagesToText(messages);
    const fallback = heuristicTask(text);
    const hasImage = Array.isArray(lastUser?.content) && lastUser.content.some((p) => p && (p.type === "image_url" || p.type === "image"));
    if (hasImage && fallback.task !== "image") {
      return { task: "vision", dim: "vision", confidence: 0.95, reason: "Image attached to the message", by: "image attachment", source: "attachment" };
    }
    const cand = decisionCandidate();
    if (!cand) return { ...fallback, dim: taskDim(fallback.task), by: "heuristic (no decision model ready)", source: "heuristic" };
    try {
      const res = await attemptCandidate(
        cand,
        {
          messages: [
            {
              role: "system",
              content:
                `${TASK_ROUTER_MARK}: You are the task router. Classify the user's latest request into exactly one task:\n` +
                '"image" = asks to create, draw, generate, or render an image/picture/photo/poster/logo. "Show me an image" or a link to an image is NOT image.\n' +
                '"vision" = asks about an image, picture, photo, screenshot, diagram, chart, or image link (describe, read, explain, or answer from what it shows).\n' +
                '"code" = write, fix, debug, review, explain, or refactor code/programming (any language, HTML/CSS/SQL/regex, scripts, APIs, web pages).\n' +
                '"long" = hard reasoning, math, planning, analysis, comparison, research, strategy, long-form writing.\n' +
                '"chat" = general questions, short answers, conversation, simple lookups, or questions about a linked web page.\n' +
                'Reply with ONLY JSON: {"task":"image|vision|code|long|chat","confidence":0.0-1.0,"reason":"max 10 words"}',
            },
            { role: "user", content: "User request:\n" + truncate(text, 2500) },
          ],
          stream: false,
          temperature: 0,
          max_tokens: 400,
          timeoutMs: Math.min(20000, st.settings.requestTimeoutMs || 20000),
        },
        { signal, trace: [] },
      );
      const m = res.text.match(/\{[\s\S]*?\}/);
      if (m) {
        const j = JSON.parse(m[0]);
        const raw = String(j.task || "").trim().toLowerCase();
        const map = { image: "image", img: "image", code: "code", coding: "code", build: "code", dev: "code", long: "long", "long text": "long", longtext: "long", reasoning: "long", think: "long", thinking: "long", analysis: "long", chat: "chat", general: "chat", text: "chat", qa: "chat", vision: "vision", imageqa: "vision", "image qa": "vision", "image analysis": "vision", multimodal: "vision", ocr: "vision" };
        const task = map[raw];
        if (task) {
          return {
            task,
            dim: taskDim(task),
            confidence: clamp(Number(j.confidence) || 0.8, 0, 1),
            reason: truncate(String(j.reason || "Decision model choice"), 90),
            by: `${res.provider.name} · ${res.remoteId}`,
            source: "decision",
            model: res.remoteId,
            provider: res.provider.name,
            ms: res.ms,
          };
        }
      }
      return { ...fallback, dim: taskDim(fallback.task), by: `heuristic (unreadable decision from ${cand.remoteId})`, source: "heuristic" };
    } catch (e) {
      if (e?.name === "AbortError" || signal?.aborted) throw e?.name === "AbortError" ? e : abortError();
      return { ...fallback, dim: taskDim(fallback.task), by: `heuristic (decision model unavailable: ${truncate(e?.message || "error", 80)})`, source: "heuristic" };
    }
  }

  /**
   * "Run task tests": the decision model marks every enabled model for
   * image, code, long text and chat (0-100). Marks are saved per model and
   * drive auto task routing. Heuristic marks fill any gaps.
   */
  async function runRatings({ signal, endpoint = "/ratings" } = {}) {
    const st = state();
    st.ratings ||= {};
    const t0 = Date.now();
    const items = [];
    for (const p of st.providers) {
      for (const m of p.models || []) {
        if (m.enabled === false) continue;
        const key = m.key || `${p.id}::${m.remoteId}`;
        items.push({ key, remoteId: m.remoteId, provider: p.name, kind: m.image ? "image" : "chat", reasoning: !!m.reasoning, base: ratingsFor({ ...m, key }) });
      }
    }
    if (!items.length) throw new HttpError(400, "No enabled models to rate. Add a provider or enable some models first.", "no_models");
    const cand = decisionCandidate();
    const marks = {};
    let usedBy = "";
    let source = "heuristic";
    let failure = "";
    if (cand) {
      const batches = [];
      for (let i = 0; i < items.length; i += 12) batches.push(items.slice(i, i + 12));
      let okBatches = 0;
      for (const batch of batches) {
        const list = batch.map((it) => ({ key: it.key, remoteId: it.remoteId, provider: it.provider, kind: it.kind, reasoning: it.reasoning }));
        try {
          const res = await attemptCandidate(
            cand,
            {
              messages: [
                {
                  role: "system",
                  content:
                    `${MODEL_RATER_MARK}: You are the model rater for a task router. For every model in the JSON list, give five integer marks from 0 to 100:\n` +
                    '"img" = can create images well (0 for chat models that cannot make images), "vision" = can read and understand images (0 for text-only models and image generators), "code" = writes and debugs code well, "long" = long-form writing, analysis, math and reasoning, "chat" = natural, useful conversation.\n' +
                    'Use model names, knowledge of the model families, and the provider. Be realistic: small/fast/lightning models score lower on code and long; coder models score high on code; reasoning models score high on long; only multimodal models (for example Gemini, GPT-4o/5, Claude 3+, Llama 4, Nemotron Omni, Qwen-VL) score high on vision.\n' +
                    'Reply with ONLY JSON: {"marks":{"<key>":{"img":0,"vision":0,"code":0,"long":0,"chat":0}}}',
                },
                { role: "user", content: JSON.stringify(list) },
              ],
              stream: false,
              temperature: 0,
              max_tokens: 1400,
              timeoutMs: Math.min(60000, st.settings.requestTimeoutMs || 60000),
            },
            { signal, trace: [] },
          );
          usedBy = `${res.provider.name} · ${res.remoteId}`;
          const m = res.text.match(/\{[\s\S]*\}/);
          const j = m ? JSON.parse(m[0]) : null;
          const got = j?.marks && typeof j.marks === "object" ? j.marks : {};
          let used = 0;
          for (const it of batch) {
            const entry = got[it.key] || got[it.remoteId] || Object.entries(got).find(([k]) => k.endsWith(it.remoteId) || k.endsWith("::" + it.remoteId))?.[1];
            if (entry && typeof entry === "object") {
              marks[it.key] = entry;
              used++;
            }
          }
          if (used) okBatches++;
        } catch (e) {
          if (e?.name === "AbortError" || signal?.aborted) throw e?.name === "AbortError" ? e : abortError();
          failure = truncate(e?.message || "decision model failed", 180);
        }
      }
      if (okBatches) source = "decision";
    } else {
      failure = "no decision model is ready";
    }
    let ratedByDecision = 0;
    for (const it of items) {
      const got = marks[it.key] || {};
      const prev = st.ratings[it.key] || null;
      const out = { source, by: usedBy || "heuristic", at: Date.now() };
      let any = false;
      for (const d of RATING_DIMS) {
        const v = Number(got[d]);
        if (Number.isFinite(v)) {
          out[d] = clamp(Math.round(v), 0, 100);
          any = true;
        } else {
          out[d] = prev && Number.isFinite(prev[d]) ? prev[d] : it.base[d];
        }
      }
      if (any) ratedByDecision++;
      st.ratings[it.key] = out;
    }
    st.ratingsRun = { at: Date.now(), by: usedBy || "heuristic", source, count: items.length, marked: ratedByDecision, error: failure || "" };
    const ms = Date.now() - t0;
    store.addLog({
      endpoint,
      type: "RATINGS",
      status: source === "decision" ? 200 : 200,
      ms,
      model: cand ? cand.remoteId : "heuristic",
      provider: cand ? cand.provider.name : "ratings",
      note: `task tests: marked ${ratedByDecision}/${items.length} model(s)${usedBy ? ` by ${usedBy}` : " from model names"}${failure ? ` · decision failed: ${truncate(failure, 100)}` : ""}`,
      error: false,
      ratings: { count: items.length, marked: ratedByDecision, by: usedBy, source, error: failure || undefined },
    });
    store.save();
    return { count: items.length, marked: ratedByDecision, by: usedBy, source, error: failure || undefined, ms };
  }

  /* ----------------------------- Candidates ----------------------------- */

  function readyCandidates({ kind = "chat", requested = "", requireKey = true } = {}) {
    const st = state();
    const out = [];
    for (const provider of st.providers) {
      if (!provider.enabled) continue;
      // Skip providers whose key/account was refused for chat (e.g. FreeAI 401).
      if (kind === "chat" && chatBlockActive(provider)) continue;
      const keys = provider.keys || [];
      const hasKey = provider.type === "demo" || provider.type === "custom" || keys.some((k) => k.enabled);
      if (requireKey && !hasKey) continue;
      for (const model of provider.models || []) {
        if (model.enabled === false) continue;
        if (kind === "chat" && !model.chat) continue;
        if (kind === "image" && !model.image) continue;
        const key = model.key || `${provider.id}::${model.remoteId}`;
        if (requested && requested !== key && requested !== model.remoteId) continue;
        out.push({ provider, model, key, remoteId: model.remoteId });
      }
    }
    return out;
  }

  function orderCandidates(cands, strategy, { rotate = true, kind = "chat" } = {}) {
    const st = state();
    let list = cands.slice();
    const providerIds = [...new Set(list.map((c) => c.provider.id))];
    let startOrder = 0;
    if (rotate && providerIds.length > 1) {
      startOrder = (st.cursors.providerOrder || 0) % providerIds.length;
      st.cursors.providerOrder = (startOrder + 1) % providerIds.length;
    }
    const rank = new Map(providerIds.map((id, i) => [id, (i - startOrder + providerIds.length) % providerIds.length]));

    if (strategy === "priority") {
      list.sort((a, b) => (a.model.priority ?? 100) - (b.model.priority ?? 100) || rank.get(a.provider.id) - rank.get(b.provider.id) || strategyScore(b.model, "balanced") - strategyScore(a.model, "balanced"));
      return list;
    }
    if (strategy === "round-robin") {
      list.sort((a, b) => rank.get(a.provider.id) - rank.get(b.provider.id) || (a.model.priority ?? 100) - (b.model.priority ?? 100));
      const ck = `${kind}:${providerIds.join(",")}`;
      const i = ((st.cursors.models[ck] || 0) % list.length + list.length) % list.length;
      st.cursors.models[ck] = (i + 1) % list.length;
      return list.slice(i).concat(list.slice(0, i));
    }
    list.sort((a, b) => strategyScore(b.model, strategy) - strategyScore(a.model, strategy) || rank.get(a.provider.id) - rank.get(b.provider.id) || a.key.localeCompare(b.key));
    return list;
  }

  /**
   * Calls one specific model candidate, rotating through that provider's keys.
   * Never substitutes a different model. Throws the last error if all keys fail.
   */
  async function attemptCandidate(cand, payload, { onDelta, signal, trace } = {}) {
    const { provider, model, remoteId } = cand;
    const st = state();
    const keys = provider.keys || [];
    const tried = new Set();
    let lastErr = null;
    const limit = Math.max(1, keys.length);
    const wantsStream = Boolean(payload.stream && typeof onDelta === "function");

    for (let attempt = 0; attempt < limit; attempt++) {
      if (signal?.aborted) throw abortError();
      const key = pickNextKey(provider, tried);
      if (!key) break;
      tried.add(key.id);
      const t0 = Date.now();
      let emitted = 0;
      const wrappedDelta = (text) => {
        if (!text) return;
        emitted += String(text).length;
        onDelta(text);
      };
      try {
        const result = await callChat({
          provider,
          apiKey: keyPlain(provider, key),
          remoteId,
          messages: messagesForModel(payload.messages, model),
          stream: wantsStream,
          onDelta: wantsStream ? wrappedDelta : undefined,
          temperature: payload.temperature,
          max_tokens: payload.max_tokens,
          top_p: payload.top_p,
          tools: payload.tools,
          tool_choice: payload.tool_choice,
          response_format: payload.response_format,
          signal,
          timeoutMs: payload.timeoutMs || st.settings.requestTimeoutMs || 120000,
        });
        const ms = Date.now() - t0;
        markKeySuccess(provider, key, ms);
        if (provider.chatBlocked) provider.chatBlocked = null;
        recordAttempt(cand.key, { ok: true, ms, usage: result.usage });
        st.cursors.requests = (st.cursors.requests || 0) + 1;
        trace?.push({ ok: true, provider: provider.name, providerId: provider.id, model: remoteId, key: key.label || key.hint || "key", keyId: key.id, keyHint: key.hint, ms, status: 200 });
        return { ...result, ms, provider, model, remoteId, key, keyLabel: key.label || key.hint || "key", keyId: key.id, keyHint: key.hint, candidate: cand };
      } catch (err) {
        const ms = Date.now() - t0;
        if (err?.name === "AbortError" || signal?.aborted) {
          // Cancelled by the caller (or fusion quorum): do not punish the key.
          throw err?.name === "AbortError" ? err : abortError();
        }
        markKeyFailure(provider, key, err);
        if (isChatBlockError(err)) {
          provider.chatBlocked = { at: Date.now(), status: err instanceof ProviderError ? err.status : 401, reason: truncate(err?.message || "Key refused for chat", 200) };
        }
        recordAttempt(cand.key, { ok: false, ms });
        const status = err instanceof ProviderError ? err.status : 502;
        trace?.push({
          ok: false,
          provider: provider.name,
          providerId: provider.id,
          model: remoteId,
          key: key.label || key.hint || "key",
          keyId: key.id,
          keyHint: key.hint,
          ms,
          status: status || "ERR",
          error: truncate(err?.message || "Request failed", 220),
          retryAfter: err?.retryAfter || 0,
        });
        lastErr = err;
        // If tokens were already sent, the caller cannot transparently fail over.
        if (emitted > 0) {
          err.streamed = true;
          throw err;
        }
        if (provider.type === "demo") break;
        continue;
      }
    }
    if (lastErr) throw lastErr;
    const now = Date.now();
    const cooling = keys.filter((k) => k.enabled && (k.cooldownUntil || 0) > now);
    if (cooling.length) {
      const soonest = cooling.reduce((a, b) => ((a.cooldownUntil || 0) <= (b.cooldownUntil || 0) ? a : b));
      const wait = Math.max(1, Math.ceil((soonest.cooldownUntil - now) / 1000));
      throw new ProviderError(429, `No usable key for ${provider.name}. ${soonest.label || "A key"} is cooling down (${soonest.cooldownReason || "retry later"}) — try again in ${wait}s.`);
    }
    throw new ProviderError(503, `No usable key for ${provider.name}. All keys are disabled or already tried.`);
  }

  /* ----------------------------- Decision routing ----------------------------- */

  async function decidePreset(messages, { signal } = {}) {
    const st = state();
    const lastUser = [...(messages || [])].reverse().find((m) => m.role === "user");
    const text = flattenContent(lastUser?.content ?? "") || messagesToText(messages);
    const fallback = heuristicPreset(text);
    const all = readyCandidates({ kind: "chat" });
    if (!all.length) return { preset: fallback.preset, reason: fallback.reason, by: "heuristic" };

    let cand = st.settings.decisionModelId ? all.find((c) => c.key === st.settings.decisionModelId) : null;
    if (!cand) cand = all.find((c) => c.provider.type !== "demo");
    if (!cand) cand = all.find((c) => c.model.reasoning) || all[0];

    try {
      const res = await attemptCandidate(
        cand,
        {
          messages: [
            {
              role: "system",
              content:
                'You are a routing classifier. Pick the best routing preset for the user request. Presets: "smartest" (hard reasoning, coding, math), "fastest" (short simple requests), "reliable" (strict format, exact facts, high-stakes output), "balanced" (general requests). Reply with ONLY JSON: {"preset":"smartest|fastest|balanced|reliable","reason":"max 12 words"}',
            },
            { role: "user", content: "User request:\n" + truncate(text, 2500) },
          ],
          stream: false,
          temperature: 0,
          max_tokens: 80,
          timeoutMs: Math.min(15000, st.settings.requestTimeoutMs || 15000),
        },
        { signal, trace: [] },
      );
      const m = res.text.match(/\{[\s\S]*?\}/);
      if (m) {
        const j = JSON.parse(m[0]);
        const preset = String(j.preset || "").toLowerCase();
        if (["smartest", "fastest", "balanced", "reliable"].includes(preset)) {
          return { preset, reason: truncate(String(j.reason || "Decision model choice"), 100), by: `${res.provider.name} · ${res.remoteId}`, ms: res.ms };
        }
      }
    } catch (e) {
      if (signal?.aborted) throw e;
      return { preset: fallback.preset, reason: fallback.reason, by: "heuristic (decision model unavailable)" };
    }
    return { preset: fallback.preset, reason: fallback.reason, by: "heuristic (unparsed decision)" };
  }

  /* ----------------------------- Fusion ----------------------------- */

  async function runFusion({ messages, stream, onDelta, onEvent, style, temperature, max_tokens, fusionOverride, signal, endpoint, silent, plan = null, web = null }) {
    const st = state();
    const t0 = Date.now();
    const cfg = { ...(st.settings.fusion || {}), ...(fusionOverride || {}) };
    const all = readyCandidates({ kind: "chat" });
    if (!all.length) throw new HttpError(503, "Fusion needs at least one ready chat model. Add a provider key or enable the Demo provider.", "no_model");

    const k = clamp(Number(cfg.k) || 3, 1, 6);
    let panel = [];
    for (const key of cfg.panel || []) {
      const c = all.find((x) => x.key === key);
      if (c && !panel.some((p) => p.key === c.key)) panel.push(c);
    }
    panel = panel.slice(0, k);
    if (!panel.length) {
      const sorted = orderCandidates(all, "balanced", { rotate: true });
      const seen = new Set();
      for (const c of sorted) {
        if (panel.length >= k) break;
        if (!seen.has(c.provider.id)) {
          panel.push(c);
          seen.add(c.provider.id);
        }
      }
      for (const c of sorted) {
        if (panel.length >= k) break;
        if (!panel.some((p) => p.key === c.key)) panel.push(c);
      }
    }

    let judge = plan?.judgeKey ? all.find((c) => c.key === plan.judgeKey) : null;
    if (!judge && cfg.judgeModelId) judge = all.find((c) => c.key === cfg.judgeModelId) || null;
    if (!judge) {
      const sorted = orderCandidates(all, "balanced", { rotate: false });
      judge = sorted.find((c) => !panel.some((p) => p.key === c.key)) || sorted[0];
    }
    // Auto mode can hand in backup judges: if the judge fails, the next model merges the drafts.
    const backupJudges = (plan?.backupJudgeKeys || [])
      .map((k) => all.find((c) => c.key === k))
      .filter((c) => c && c.key !== judge.key);

    const quorum = clamp(Number(cfg.quorum) || 0, 0, panel.length);
    const trace = [];
    const drafts = panel.map((c, i) => ({ index: i, modelKey: c.key, model: c.remoteId, provider: c.provider.name, status: "pending" }));

    panel.forEach((c, i) => onEvent?.({ type: "draft-start", index: i, total: panel.length, model: c.remoteId, provider: c.provider.name, modelKey: c.key }));
    onEvent?.({ type: "judge-selected", model: judge.remoteId, provider: judge.provider.name, modelKey: judge.key });

    const ac = new AbortController();
    const onParentAbort = () => ac.abort();
    signal?.addEventListener("abort", onParentAbort, { once: true });

    let okCount = 0;
    let resolveQuorum;
    const quorumPromise = quorum > 0 ? new Promise((r) => (resolveQuorum = r)) : null;

    const draftPromise = Promise.all(
      panel.map(async (cand, i) => {
        try {
          const res = await attemptCandidate(
            cand,
            { messages, stream: false, temperature, max_tokens: Math.max(Number(max_tokens) || 0, 900), timeoutMs: st.settings.requestTimeoutMs },
            { signal: ac.signal, trace },
          );
          drafts[i] = { ...drafts[i], status: "ok", content: res.text, ms: res.ms, keyLabel: res.keyLabel, providerId: cand.provider.id, usage: res.usage };
          okCount++;
          if (resolveQuorum && okCount >= quorum) resolveQuorum();
          onEvent?.({ type: "draft-done", index: i, model: cand.remoteId, provider: cand.provider.name, ok: true, ms: res.ms, content: res.text });
        } catch (e) {
          if (e?.name === "AbortError" && ac.signal.aborted && !signal?.aborted) {
            drafts[i] = { ...drafts[i], status: "aborted" };
            onEvent?.({ type: "draft-done", index: i, model: cand.remoteId, provider: cand.provider.name, ok: false, aborted: true, error: "Stopped early: quorum reached." });
            return;
          }
          if (signal?.aborted) throw e;
          const msg = truncate(e?.message || "Draft failed", 200);
          drafts[i] = { ...drafts[i], status: "failed", error: msg, ms: 0 };
          onEvent?.({ type: "draft-done", index: i, model: cand.remoteId, provider: cand.provider.name, ok: false, error: msg });
        }
      }),
    );

    if (quorumPromise) {
      const allDone = draftPromise.then(() => "all");
      const winner = await Promise.race([quorumPromise.then(() => "quorum"), allDone]);
      if (winner === "quorum") {
        ac.abort();
        await draftPromise.catch(() => {});
      }
    } else {
      await draftPromise.catch(() => {});
    }
    signal?.removeEventListener("abort", onParentAbort);
    if (signal?.aborted) throw abortError();

    const okDrafts = drafts.filter((d) => d.status === "ok" && d.content?.trim());
    if (!okDrafts.length) {
      const firstError = drafts.find((d) => d.error)?.error || "unknown error";
      if (!silent) {
        store.addLog({
          endpoint,
          type: "FUSION",
          status: 502,
          ms: Date.now() - t0,
          promptTokens: 0,
          completionTokens: 0,
          model: "fusion",
          provider: "fusion",
          trace,
          note: `fusion failed: 0/${panel.length} drafts · ${truncate(firstError, 120)}`,
          error: true,
        });
        store.save();
      }
      throw new HttpError(502, `Fusion failed: every panel model failed. ${firstError}`, "fusion_failed", { drafts, trace });
    }

    const convo = messagesToText((messages || []).slice(0, -1)).slice(-3000) || "(no earlier turns)";
    const lastUser = messagesToText((messages || []).slice(-1));
    // HTML page drafts are long. Keep them whole for the judge so the final page is complete.
    const pageMode = okDrafts.some((d) => /```html/i.test(d.content || ""));
    const draftCap = pageMode ? 14000 : 4500;
    const draftText = okDrafts.map((d, i) => `### Draft ${i + 1} — ${d.model} (${d.provider})\n${truncate(d.content, draftCap)}`).join("\n\n");
    const judgeSystem =
      "You are the decision model and fusion judge. You receive the task and several candidate drafts from different models for the same user request. " +
      "Check every draft against the request and the task" + (plan?.task ? ` (${plan.task})` : "") + ": keep correct points, fix errors and missing details, drop wrong or repeated parts, and resolve disagreements. " +
      "Write ONE final answer that is complete and better than every draft. Do not mention the drafts or the panel unless it helps the user. " +
      styleInstruction(style);
    const judgeUser = `Conversation so far:\n${convo}\n\nLatest user request:\n${lastUser}\n\nCandidate drafts:\n${draftText}\n\nWrite the final answer for the latest user request.`;

    let finalText = "";
    let judgeMs = 0;
    let judgeUsage = null;
    let judgeKeyLabel = "";
    let judgeFailed = false;
    let judgeError = "";
    const wantsStream = Boolean(stream && typeof onDelta === "function");
    let streamed = 0;
    const judgeQueue = [judge, ...backupJudges];
    onEvent?.({ type: "judge-start", model: judge.remoteId, provider: judge.provider.name, modelKey: judge.key });

    for (let ji = 0; ji < judgeQueue.length; ji++) {
      const jc = judgeQueue[ji];
      judge = jc;
      try {
        const res = await attemptCandidate(
          jc,
        {
          messages: [
            { role: "system", content: judgeSystem },
            { role: "user", content: judgeUser },
          ],
          stream: wantsStream,
          temperature: temperature ?? 0.3,
          max_tokens: Number(max_tokens) || (pageMode ? 4096 : 1600),
          timeoutMs: st.settings.requestTimeoutMs,
        },
        {
          signal,
          trace,
          onDelta: wantsStream
            ? (t) => {
                streamed += t.length;
                onDelta(t);
              }
            : undefined,
        },
      );
        finalText = res.text;
        judgeMs = res.ms;
        judgeUsage = res.usage;
        judgeKeyLabel = res.keyLabel;
        judgeFailed = false;
        judgeError = "";
        break;
      } catch (e) {
        if (e?.name === "AbortError" || signal?.aborted) throw e;
        judgeFailed = true;
        judgeError = truncate(e?.message || "Judge failed", 200);
        // Tokens already went to the client: stop and keep that partial answer.
        if (streamed > 0) break;
        // Auto mode: try the next backup judge before giving up on synthesis.
        if (ji < judgeQueue.length - 1) continue;
        // Fall back to the strongest draft; stream it to the client if nothing was sent yet.
        const best = okDrafts.slice().sort((a, b) => scoreModel(panel[a.index].model).score - scoreModel(panel[b.index].model).score)[0];
        finalText = best.content;
        judge = panel[best.index];
        if (wantsStream && streamed === 0) {
          for (const piece of finalText.match(/.{1,18}(?:\s|$)|.{1,18}/gs) || [finalText]) {
            if (signal?.aborted) throw abortError();
            await sleep(2, signal);
            streamed += piece.length;
            onDelta(piece);
          }
        }
      }
    }

    onEvent?.({ type: "judge-done", ok: !judgeFailed, error: judgeError || undefined, model: judge.remoteId, provider: judge.provider.name, fallback: judgeFailed || undefined });

    const draftUsage = okDrafts.reduce((acc, d) => {
      acc.prompt_tokens += d.usage?.prompt_tokens || 0;
      acc.completion_tokens += d.usage?.completion_tokens || 0;
      acc.total_tokens += d.usage?.total_tokens || 0;
      return acc;
    }, { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 });
    const finalUsage = {
      prompt_tokens: draftUsage.prompt_tokens + (judgeUsage?.prompt_tokens || 0),
      completion_tokens: draftUsage.completion_tokens + (judgeUsage?.completion_tokens || 0),
      total_tokens: draftUsage.total_tokens + (judgeUsage?.total_tokens || 0) + (judgeFailed ? estimateTokens(finalText) : 0),
    };

    const totalMs = Date.now() - t0;
    const judgeScore = scoreModel(judge.model);
    const fusionPublic = {
      strategy: "synthesize",
      quorum,
      panel: drafts.map((d) => ({
        index: d.index,
        model: d.model,
        modelKey: d.modelKey,
        provider: d.provider,
        status: d.status,
        ms: d.ms || 0,
        keyLabel: d.keyLabel || "",
        error: d.error || "",
        content: d.content ? truncate(d.content, 8000) : "",
      })),
      judge: { model: judge.remoteId, modelKey: judge.key, provider: judge.provider.name, keyLabel: judgeKeyLabel, ms: judgeMs, failed: judgeFailed, error: judgeError || undefined },
    };

    const usage = finalUsage;
    // Auto mode (task router): the panel drafts for the task, the decision model judges.
    const autoPublic = plan
      ? {
          task: plan.task,
          taskInfo: plan.taskInfo,
          focus: plan.focus || "all",
          judge: { model: judge.remoteId, provider: judge.provider.name, key: judge.key, rating: plan.judgeRating ?? null, fallback: !!judgeFailed },
          panel: drafts.map((d) => ({ index: d.index, model: d.model, modelKey: d.modelKey, provider: d.provider, status: d.status, ms: d.ms || 0, rating: plan.panelRatings?.[d.modelKey] ?? null, error: d.error || "" })),
          backups: plan.backups || [],
          fusion: true,
        }
      : null;
    const response = {
      id: "chatcmpl-" + crypto.randomBytes(8).toString("hex"),
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model: plan ? judge.remoteId : "fusion",
      provider: plan ? judge.provider.name : "fusion",
      choices: [{ index: 0, message: { role: "assistant", content: finalText }, finish_reason: "stop" }],
      usage,
      fusion: fusionPublic,
      ...(autoPublic ? { task: plan.task, auto: autoPublic } : {}),
    };
    const meta = {
      model: plan ? judge.remoteId : "fusion",
      provider: plan ? judge.provider.name : "fusion",
      providerName: judge.provider.name,
      resolvedModel: judge.remoteId,
      modelKey: judge.key,
      providerId: judge.provider.id,
      score: judgeScore.score,
      scoreParts: { quality: judgeScore.qPts, reliability: judgeScore.rPts, speed: judgeScore.sPts },
      latencyMs: totalMs,
      strategy: plan ? "auto" : "fusion",
      fusion: fusionPublic,
      ...(autoPublic ? { auto: autoPublic, task: plan.task, taskInfo: plan.taskInfo, decision: plan.taskInfo } : {}),
      trace,
      usage,
      mode: plan ? "auto" : "fusion",
      ...(plan?.focus ? { focus: plan.focus } : {}),
      ...(web ? { web } : {}),
    };

    if (!silent) {
      store.addLog({
        endpoint,
        type: "FUSION",
        status: 200,
        ms: totalMs,
        promptTokens: usage.prompt_tokens,
        completionTokens: usage.completion_tokens,
        model: plan ? `${plan.task.toUpperCase()} → ${judgeFailed ? `best draft ${judge.remoteId}` : judge.remoteId}` : judgeFailed ? `fusion → best of ${okDrafts.length} drafts` : `fusion → ${judge.remoteId}`,
        provider: plan ? `auto · judge ${judge.provider.name}` : `fusion · judge ${judge.provider.name}`,
        score: judgeScore.score,
        scoreParts: meta.scoreParts,
        trace,
        note: plan
          ? `task ${plan.task.toUpperCase()} (${plan.taskInfo?.reason || "intent"}) → judge ${judge.remoteId} (${judge.provider.name}) · panel ${okDrafts.length}/${panel.length}${judgeFailed ? " · judge fallback" : ""} · ${plan.backups?.length || 0} backup(s) · Auto (Ratings)`
          : `judge ${judge.remoteId} (${judge.provider.name}) · panel ${okDrafts.length}/${panel.length}${quorum ? ` · quorum ${quorum}` : ""}${judgeFailed ? " · judge fallback" : ""} · ${strategyLabel("fusion")}`,
        strategy: plan ? "auto" : "fusion",
        ...(autoPublic ? { task: plan.task, auto: autoPublic } : {}),
      });
      store.save();
    }
    return { response, meta };
  }

  /* ----------------------------- Auto: task routing by ratings ----------------------------- */

  function candPlanItem(c, dim) {
    return { key: c.key, model: c.remoteId, provider: c.provider.name, providerId: c.provider.id, rating: c.rating[dim], score: Math.round((c.ts ?? 0) * 100) };
  }

  /**
   * Auto (Ratings): the decision model reads the request, picks the task
   * (image, code, long, chat), ranks models by the mark for that task, keeps
   * up to 3 backups, and fuses the best other models with the decision model
   * as judge. If no model can do the task, it says so instead of guessing.
   */
  async function runAuto({ messages, stream, onDelta, onEvent, style, temperature, max_tokens, top_p, tools, tool_choice, response_format, fusion: fusionOverride, signal, endpoint = "/v1", silent = false, web = null }) {
    const st = state();
    const t0 = Date.now();
    const baseMessages = addStyle(messages, style);
    const autoCfg = { fusion: st.settings.auto?.fusion !== false, backups: clamp(Math.round(Number(st.settings.auto?.backups ?? 3)), 0, 6) };
    // Task focus from the API page: all (decision model picks), or one fixed task.
    const focus = TASK_FOCUS_IDS.includes(st.settings.auto?.task) ? st.settings.auto.task : "all";
    let taskInfo;
    let task;
    if (focus === "all") {
      taskInfo = await classifyTask(baseMessages, { signal });
      task = taskInfo.task;
    } else {
      task = focus;
      const f = TASK_FOCUS.find((x) => x.id === focus);
      taskInfo = { task, dim: taskDim(task), confidence: 1, reason: `Task focus: ${f?.label || focus}`, by: "API task focus", source: "setting" };
    }
    const dim = taskDim(task);
    onEvent?.({ type: "task", task, dim, confidence: taskInfo.confidence, reason: taskInfo.reason, by: taskInfo.by, source: taskInfo.source, focus });
    const wantsStream = Boolean(stream && typeof onDelta === "function");

    /* ----- image task: generate a real image with the best image model ----- */
    if (task === "image") {
      const imgs = readyCandidates({ kind: "image" })
        .map((c) => {
          const stats = statsFor(c.key);
          return { ...c, rating: ratingsFor(c.model), stats, ts: taskScore(c.model, "img", stats) };
        })
        .sort((a, b) => b.ts - a.ts || a.key.localeCompare(b.key));
      if (!imgs.length) {
        if (!silent) {
          store.addLog({ endpoint, type: "IMAGE", status: 503, ms: Date.now() - t0, model: "auto", provider: "—", note: "task IMAGE → no image model is ready", error: true, strategy: "auto", task: "image" });
          store.save();
        }
        throw new HttpError(503, 'This request needs an image model (task "image"), but no image model is ready. Enable an image model (for example NVIDIA FLUX or the Demo provider), then try again.', "no_model_for_task", { task: "image" });
      }
      const lastUser = [...(messages || [])].reverse().find((m) => m.role === "user");
      const rawPrompt = flattenContent(lastUser?.content ?? "").trim();
      const prompt =
        rawPrompt.replace(/^\s*(please\s+)?(create|generate|make|draw|render|design|paint|produce|show me|give me)\b[^:.\n]{0,40}?\b(image|picture|photo|illustration|artwork|poster|logo|wallpaper|painting)\b(\s+of|\s+showing|\s+with|\s*:)?\s*/i, "").trim() || rawPrompt;
      const primary = imgs[0];
      const backups = imgs.slice(1, 1 + autoCfg.backups);
      onEvent?.({ type: "plan", task: "image", dim, taskInfo, primary: candPlanItem(primary, "img"), judge: null, panel: [], backups: backups.map((c) => candPlanItem(c, "img")), fusion: false });
      let result;
      try {
        result = await runImages({ prompt, model: "auto", n: 1, endpoint, signal, onEvent: onEvent ? (ev) => onEvent(ev) : undefined, silent: true });
      } catch (e) {
        if (e?.name === "AbortError" || signal?.aborted) throw e?.name === "AbortError" ? e : abortError();
        if (!silent) {
          store.addLog({ endpoint, type: "IMAGE", status: e instanceof HttpError ? e.status : 502, ms: Date.now() - t0, model: primary.remoteId, provider: primary.provider.name, note: `task IMAGE → ${primary.remoteId} failed: ${truncate(e?.message || "error", 140)}`, error: true, strategy: "auto", task: "image" });
          store.save();
        }
        throw e instanceof HttpError ? e : new HttpError(502, `Image task failed on all ${imgs.length} image model(s): ${e?.message || "error"}`, "task_failed");
      }
      const img = result.images[0];
      const chosen = imgs.find((c) => c.key === result.meta.modelKey) || primary;
      const altText = truncate(prompt.replace(/[\[\]\\\n]/g, " "), 80);
      const content = `Here is the image I made for you.\n\n![${altText}](${img.url})\n\n${img.width}×${img.height} · ${result.meta.model} (${result.meta.provider}) · task IMAGE · mark ${chosen.rating.img}`;
      const usage = { prompt_tokens: estimateTokens(rawPrompt), completion_tokens: estimateTokens(content), total_tokens: estimateTokens(rawPrompt) + estimateTokens(content) };
      const id = "chatcmpl-" + crypto.randomBytes(8).toString("hex");
      const autoPublic = { task: "image", taskInfo, focus, judge: null, panel: [], backups: backups.map((c) => candPlanItem(c, "img")), fusion: false };
      const response = { id, object: "chat.completion", created: Math.floor(Date.now() / 1000), model: result.meta.model, provider: result.meta.provider, choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }], usage, task: "image", auto: autoPublic };
      const meta = {
        model: result.meta.model,
        resolvedModel: result.meta.model,
        modelKey: result.meta.modelKey,
        providerName: result.meta.provider,
        provider: result.meta.provider,
        providerId: chosen.provider.id,
        latencyMs: Date.now() - t0,
        strategy: "auto",
        requestedStrategy: "auto",
        mode: "auto",
        task: "image",
        taskInfo,
        decision: taskInfo,
        auto: autoPublic,
        trace: result.meta.trace || [],
        usage,
        endpoint,
        id,
        created: response.created,
        finishReason: "stop",
        image: img,
        ...(web ? { web } : {}),
      };
      if (wantsStream) onDelta(content);
      if (!silent) {
        const sc = scoreModel(chosen.model);
        store.addLog({
          endpoint,
          type: "IMAGE",
          status: 200,
          ms: meta.latencyMs,
          promptTokens: usage.prompt_tokens,
          completionTokens: usage.completion_tokens,
          model: chosen.remoteId,
          provider: chosen.provider.name,
          score: sc.score,
          scoreParts: { quality: sc.qPts, reliability: sc.rPts, speed: sc.sPts },
          trace: meta.trace,
          note: `task IMAGE → ${chosen.remoteId} (${chosen.provider.name}, IMG mark ${chosen.rating.img}) · ${img.width}×${img.height} · ${backups.length} backup(s) · Auto (Ratings)`,
          strategy: "auto",
          task: "image",
          auto: autoPublic,
        });
        store.save();
      }
      return { response, meta };
    }

    /* ----- text tasks: fastest | vision | code | long | chat ----- */
    let ranked;
    if (task === "fastest") {
      ranked = readyCandidates({ kind: "chat" })
        .map((c) => {
          const stats = statsFor(c.key);
          const rating = ratingsFor(c.model);
          return { ...c, rating, stats, ts: strategyScore(c.model, "fastest") };
        })
        .sort((a, b) => Number(looksDead(a.stats)) - Number(looksDead(b.stats)) || b.ts - a.ts || (a.stats.emaMs ?? 1500) - (b.stats.emaMs ?? 1500) || a.key.localeCompare(b.key));
    } else if (task === "vision") {
      ranked = readyCandidates({ kind: "chat" })
        .filter((c) => modelVision(c.model))
        .map((c) => {
          const stats = statsFor(c.key);
          const rating = ratingsFor(c.model);
          return { ...c, rating, stats, ts: taskScore(c.model, "vision", stats) };
        })
        .sort((a, b) => Number(looksDead(a.stats)) - Number(looksDead(b.stats)) || b.ts - a.ts || (b.rating.vision ?? 0) - (a.rating.vision ?? 0) || (a.model.priority ?? 100) - (b.model.priority ?? 100) || a.key.localeCompare(b.key));
    } else {
      ranked = ratedCandidates(task);
    }
    if (!ranked.length) {
      const note = blockedProvidersNote();
      if (!silent) {
        store.addLog({ endpoint, type: "CHAT", status: 503, ms: Date.now() - t0, model: "auto", provider: "—", note: `task ${task.toUpperCase()} → no ready chat model${note ? ` (${truncate(note, 120)})` : ""}`, error: true, strategy: "auto", task });
        store.save();
      }
      if (task === "vision") {
        throw new HttpError(503, 'This request needs a vision model (task "vision"), but no vision model is ready. Enable a vision model such as Gemini 2.5 Flash/Pro, then try again.', "no_model_for_task", { task, blocked: note || undefined });
      }
      throw new HttpError(503, `No chat model is ready for task "${task}". ${note ? `Blocked: ${note}.` : "Add a provider key or enable the Demo provider."}`, "no_model_for_task", { task, blocked: note || undefined });
    }
    const primary = ranked[0];
    const decisionCand = decisionCandidate();
    const fusionCfg = st.settings.fusion || {};
    const configuredJudge = fusionCfg.judgeModelId ? ranked.find((c) => c.key === fusionCfg.judgeModelId) : null;
    const judge = configuredJudge || ranked.find((c) => c.key === decisionCand?.key) || primary;
    const others = ranked.filter((c) => c.key !== judge.key);
    const k = clamp(Math.round(Number(fusionCfg.k) || 3), 1, 6);
    const panelCands = autoCfg.fusion ? others.slice(0, k) : [];
    const backupsCands = (panelCands.length ? others.slice(panelCands.length) : others).slice(0, autoCfg.backups);
    const backups = backupsCands.map((c) => candPlanItem(c, dim));
    const plan = {
      task,
      taskInfo,
      focus,
      judgeKey: judge.key,
      judgeRating: judge.rating[dim],
      panelRatings: Object.fromEntries(panelCands.map((c) => [c.key, c.rating[dim]])),
      backups,
      backupJudgeKeys: backupsCands.map((c) => c.key),
    };
    onEvent?.({
      type: "plan",
      task,
      dim,
      taskInfo,
      focus,
      primary: candPlanItem(primary, dim),
      judge: candPlanItem(judge, dim),
      panel: panelCands.map((c) => candPlanItem(c, dim)),
      backups,
      fusion: panelCands.length > 0,
      chain: [judge, ...others].slice(0, 1 + autoCfg.backups).map((c) => candPlanItem(c, dim)),
    });

    // Fusion with the other best models for this task, judged by the decision model.
    if (panelCands.length) {
      try {
        const { meta, response } = await runFusion({
          messages: baseMessages,
          stream,
          onDelta,
          onEvent,
          style,
          temperature,
          max_tokens,
          fusionOverride: { panel: panelCands.map((c) => c.key), judgeModelId: judge.key, k: panelCands.length, quorum: fusionOverride?.quorum ?? fusionCfg.quorum ?? 0 },
          signal,
          endpoint,
          silent,
          plan,
          web,
        });
        return { response, meta };
      } catch (e) {
        if (e?.name === "AbortError" || signal?.aborted) throw e?.name === "AbortError" ? e : abortError();
        // Fusion failed on every panel model and judge: use the backup chain below.
      }
    }

    // Single model (primary/judge) with up to 3 backups.
    const chain = [];
    for (const c of [judge, ...ranked.filter((x) => x.key !== judge.key)]) {
      if (chain.length >= 1 + autoCfg.backups) break;
      chain.push(c);
    }
    const trace = [];
    const errors = [];
    let lastErr = null;
    for (const cand of chain) {
      if (signal?.aborted) throw abortError();
      onEvent?.({ type: "route", provider: cand.provider.name, providerId: cand.provider.id, model: cand.remoteId, modelKey: cand.key, attempt: trace.length + 1, strategy: "auto", task });
      try {
        const result = await attemptCandidate(
          cand,
          { messages: baseMessages, stream: wantsStream, temperature, max_tokens, top_p, tools, tool_choice, response_format, timeoutMs: st.settings.requestTimeoutMs },
          { onDelta, signal, trace },
        );
        const totalMs = Date.now() - t0;
        const usage = result.usage || {
          prompt_tokens: estimateTokens(messagesToText(baseMessages)),
          completion_tokens: estimateTokens(result.text),
          total_tokens: estimateTokens(messagesToText(baseMessages)) + estimateTokens(result.text),
        };
        const autoPublic = { task, taskInfo, focus, judge: { model: cand.remoteId, provider: cand.provider.name, key: cand.key, rating: cand.rating[dim], fallback: cand.key !== judge.key }, panel: [], backups, fusion: false };
        const id = "chatcmpl-" + crypto.randomBytes(8).toString("hex");
        const response = {
          id,
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model: result.remoteId,
          provider: cand.provider.name,
          choices: [{ index: 0, message: { role: "assistant", content: result.text, ...(result.tool_calls ? { tool_calls: result.tool_calls } : {}) }, finish_reason: result.finish_reason || "stop" }],
          usage,
          task,
          auto: autoPublic,
        };
        const sc = scoreModel(cand.model);
        const note = `task ${task.toUpperCase()} → ${cand.remoteId} (${cand.provider.name}, ${dim} mark ${cand.rating[dim]})${cand.key !== judge.key ? " · backup" : ""}${trace.length > 1 ? ` · ${trace.length - 1} failover(s)` : ""} · ${autoCfg.backups} backup(s) · Auto (Ratings)`;
        const meta = {
          model: result.remoteId,
          resolvedModel: result.remoteId,
          modelKey: cand.key,
          providerName: cand.provider.name,
          provider: cand.provider.name,
          providerId: cand.provider.id,
          keyLabel: result.keyLabel,
          keyHint: result.keyHint,
          score: sc.score,
          scoreParts: { quality: sc.qPts, reliability: sc.rPts, speed: sc.sPts },
          latencyMs: totalMs,
          strategy: "auto",
          requestedStrategy: "auto",
          mode: "auto",
          task,
          taskInfo,
          focus,
          decision: taskInfo,
          auto: autoPublic,
          trace,
          usage,
          endpoint,
          id,
          created: response.created,
          finishReason: response.choices[0].finish_reason,
          ...(web ? { web } : {}),
        };
        if (!silent) {
          store.addLog({
            endpoint,
            type: "CHAT",
            status: 200,
            ms: totalMs,
            promptTokens: usage.prompt_tokens || 0,
            completionTokens: usage.completion_tokens || 0,
            model: result.remoteId,
            provider: cand.provider.name,
            score: sc.score,
            scoreParts: meta.scoreParts,
            trace,
            note,
            strategy: "auto",
            keyLabel: result.keyLabel,
            decision: taskInfo,
            task,
            auto: autoPublic,
          });
          store.save();
        }
        return { response, meta };
      } catch (err) {
        if (err?.name === "AbortError" || signal?.aborted) throw err?.name === "AbortError" ? err : abortError();
        lastErr = err;
        errors.push(`${cand.remoteId}: ${truncate(err?.message || "failed", 120)}`);
        if (err?.streamed) break;
      }
    }
    const totalMs = Date.now() - t0;
    const status = lastErr instanceof ProviderError && lastErr.status === 429 ? 429 : 502;
    if (!silent) {
      store.addLog({ endpoint, type: "CHAT", status, ms: totalMs, model: "auto", provider: "—", trace, note: `task ${task.toUpperCase()} failed on ${chain.length} candidate(s): ${truncate(errors.join("; "), 160)}`, error: true, strategy: "auto", task });
      store.save();
    }
    throw new HttpError(status, `Task "${task}" failed on all ${chain.length} candidate model(s): ${errors.join("; ")}`, "task_failed", { task, tried: chain.map((c) => c.key), errors, trace });
  }

  /* ----------------------------- Chat (normal + fusion + decision) ----------------------------- */

  async function runChat({
    messages,
    model = "auto",
    stream = false,
    onDelta,
    onEvent,
    style = "",
    temperature,
    max_tokens,
    top_p,
    tools,
    tool_choice,
    response_format,
    fusion: fusionOverride,
    signal,
    endpoint = "/v1",
    silent = false,
    webSearch = false,
  }) {
    const st = state();
    const t0 = Date.now();
    // Installed skills are added to the system prompt for every chat route.
    const skillInst = skillsInstruction(st);
    if (skillInst) messages = appendSystem(messages, skillInst);
    // Website access: read links in the latest user message and attach the content.
    let webInfo = null;
    try {
      const web = await withWebContext(messages, { signal });
      if (web) {
        messages = web.messages;
        webInfo = web.info;
        onEvent?.({ type: "web", ...web.info });
      }
    } catch (e) {
      if (e?.name === "AbortError" || signal?.aborted) throw e?.name === "AbortError" ? e : abortError();
    }
    // Web search: plan queries with the decision model, search, read top pages, add sources.
    if (webSearch) {
      try {
        const plan = await planWebSearch(messages, { signal });
        if (plan.queries.length) {
          onEvent?.({ type: "web-plan", queries: plan.queries, reason: plan.reason, by: plan.by, source: plan.source });
          const ctx = await withSearchContext(messages, { queries: plan.queries, planBy: plan.by, signal });
          if (ctx) {
            messages = ctx.messages;
            const info = ctx.info;
            webInfo = {
              urls: webInfo?.urls || [],
              pages: (webInfo?.pages || 0) + (info.pages || 0),
              images: webInfo?.images || [],
              errors: [...(webInfo?.errors || []), ...(info.errors || [])],
              ...info,
            };
            onEvent?.({ type: "web", ...info });
          }
        }
      } catch (e) {
        if (e?.name === "AbortError" || signal?.aborted) throw e?.name === "AbortError" ? e : abortError();
      }
    }
    const modelReq = normalizeRequestedModel(model);
    const lower = modelReq.toLowerCase();
    let configured = st.settings.strategy || "balanced";
    if (!STRATEGIES.includes(configured)) configured = "balanced";

    let mode = "auto";
    let strategy = configured;
    let requested = "";
    let dec = null;

    if (lower === "fusion" || lower === "auto:fusion") {
      mode = "fusion";
      strategy = "fusion";
    } else if (lower === "decision" || lower === "auto:decision") {
      mode = "decision";
      strategy = "decision";
    } else if (lower.startsWith("auto:")) {
      const s = lower.slice(5);
      if (STRATEGIES.includes(s)) strategy = s;
      mode = s === "fusion" ? "fusion" : "auto";
    } else if (lower === "auto") {
      if (configured === "fusion") mode = "fusion";
      else if (configured === "decision") mode = "decision";
      else mode = "auto";
    } else {
      mode = "specific";
      requested = modelReq;
    }

    // Fusion or decision can also be requested through the `fusion` field.
    if (fusionOverride && Object.keys(fusionOverride).length && !requested) mode = "fusion";

    if (mode === "fusion") {
      return runFusion({
        messages: addStyle(messages, style),
        stream,
        onDelta,
        onEvent,
        style,
        temperature,
        max_tokens,
        fusionOverride,
        signal,
        endpoint,
        silent,
        web: webInfo,
      });
    }

    // Auto (Ratings): task router decides the task, the model, the backups, and the fusion panel.
    if (mode === "auto" && strategy === "auto") {
      return runAuto({ messages, stream, onDelta, onEvent, style, temperature, max_tokens, top_p, tools, tool_choice, response_format, fusion: fusionOverride, signal, endpoint, silent, web: webInfo });
    }

    if (mode === "decision" || (mode === "auto" && strategy === "decision")) {
      dec = await decidePreset(messages, { signal });
      strategy = dec.preset;
      onEvent?.({ type: "decision", ...dec });
    }

    const baseMessages = addStyle(messages, style);
    const candidates = readyCandidates({ kind: "chat", requested });
    if (!candidates.length) {
      if (requested) {
        // Say exactly why this model cannot answer (wrong kind, disabled, no key, cooling down, ...).
        const info = explainUnavailable(requested);
        const msg = info?.message || `Model "${requested}" is not available.`;
        if (!silent) {
          store.addLog({ endpoint, type: "CHAT", status: info?.status || 404, ms: Date.now() - t0, model: requested, provider: "—", note: truncate(msg, 170), error: true, strategy });
          store.save();
        }
        throw new HttpError(info?.status || 404, msg, info?.code || "model_not_found");
      }
      const note = blockedProvidersNote();
      const msg = `No chat model is available. ${note ? `Blocked: ${note}.` : "Add a provider key or enable the Demo provider."}`;
      if (!silent) {
        store.addLog({ endpoint, type: "CHAT", status: 503, ms: Date.now() - t0, model: "auto", provider: "—", note: truncate(msg, 170), error: true, strategy });
        store.save();
      }
      throw new HttpError(503, msg, "no_model", note ? { blocked: note } : undefined);
    }

    const ordered = orderCandidates(candidates, strategy, { rotate: st.settings.continuousRotation !== false, kind: "chat" });
    const trace = [];
    let lastErr = null;

    for (const cand of ordered) {
      if (signal?.aborted) throw abortError();
      onEvent?.({ type: "route", provider: cand.provider.name, providerId: cand.provider.id, model: cand.remoteId, modelKey: cand.key, attempt: trace.length + 1, strategy });
      const wantsStream = Boolean(stream && typeof onDelta === "function");
      try {
        const result = await attemptCandidate(
          cand,
          { messages: baseMessages, stream: wantsStream, temperature, max_tokens, top_p, tools, tool_choice, response_format, timeoutMs: st.settings.requestTimeoutMs },
          { onDelta, signal, trace },
        );
        const totalMs = Date.now() - t0;
        const usage = result.usage || {
          prompt_tokens: estimateTokens(messagesToText(baseMessages)),
          completion_tokens: estimateTokens(result.text),
          total_tokens: estimateTokens(messagesToText(baseMessages)) + estimateTokens(result.text),
        };
        const id = "chatcmpl-" + crypto.randomBytes(8).toString("hex");
        const response = {
          id,
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model: result.remoteId,
          provider: cand.provider.name,
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: result.text, ...(result.tool_calls ? { tool_calls: result.tool_calls } : {}) },
              finish_reason: result.finish_reason || "stop",
            },
          ],
          usage,
        };
        const sc = scoreModel(cand.model);
        const modeLabel = dec ? "DECISION" : "CHAT";
        const note = `${strategyLabel(strategy)} route${dec ? ` · decision → ${strategy} (${dec.by})` : ""} · picked ${result.remoteId} (${cand.provider.name})${trace.length > 1 ? ` · ${trace.length - 1} failover(s)` : ""}`;
        const meta = {
          model: result.remoteId,
          resolvedModel: result.remoteId,
          modelKey: cand.key,
          providerId: cand.provider.id,
          providerName: cand.provider.name,
          keyLabel: result.keyLabel,
          keyHint: result.keyHint,
          score: sc.score,
          scoreParts: { quality: sc.qPts, reliability: sc.rPts, speed: sc.sPts },
          latencyMs: totalMs,
          strategy,
          requestedStrategy: configured,
          mode: dec ? "decision" : "chat",
          decision: dec,
          trace,
          usage,
          endpoint,
          id,
          created: response.created,
          finishReason: response.choices[0].finish_reason,
          ...(webInfo ? { web: webInfo } : {}),
        };
        if (!silent) {
          store.addLog({
            endpoint,
            type: modeLabel,
            status: 200,
            ms: totalMs,
            promptTokens: usage.prompt_tokens || 0,
            completionTokens: usage.completion_tokens || 0,
            model: result.remoteId,
            provider: cand.provider.name,
            score: sc.score,
            scoreParts: meta.scoreParts,
            trace,
            note,
            strategy,
            decision: dec || undefined,
            keyLabel: result.keyLabel,
          });
          store.save();
        }
        return { response, meta };
      } catch (err) {
        if (err?.name === "AbortError" || signal?.aborted) throw err?.name === "AbortError" ? err : abortError();
        lastErr = err;
        if (err?.streamed) break;
        // Session/context errors and other 4xx from one model can succeed elsewhere.
        continue;
      }
    }

    const totalMs = Date.now() - t0;
    const status = lastErr instanceof ProviderError && lastErr.status === 429 ? 429 : 502;
    const errorMsg = lastErr?.message || "No model answered.";
    if (!silent) {
      store.addLog({
        endpoint,
        type: "CHAT",
        status,
        ms: totalMs,
        promptTokens: 0,
        completionTokens: 0,
        model: requested || "auto",
        provider: "—",
        trace,
        note: `all ${trace.length} attempt(s) failed: ${truncate(errorMsg, 160)}`,
        error: true,
        strategy,
      });
      store.save();
    }
    throw new HttpError(status, `All attempts failed. ${errorMsg}`, "upstream_failed", { trace });
  }

  /* ----------------------------- Typed decisions API ----------------------------- */

  function choiceOptions(q) {
    const out = [];
    const push = (v) => {
      if (v == null) return;
      if (typeof v === "string" || typeof v === "number") {
        const s = String(v);
        if (!out.includes(s)) out.push(s);
      } else if (typeof v === "object") {
        push(v.value ?? v.label ?? v.name ?? v.choice ?? v.id);
      }
    };
    if (Array.isArray(q.options)) q.options.forEach(push);
    if (Array.isArray(q.criteria)) q.criteria.forEach(push);
    else if (q.criteria && typeof q.criteria === "object") Object.values(q.criteria).forEach(push);
    return out;
  }

  async function runDecision({ model = "auto", state: stateValue, questions, endpoint = "/v1/decisions", signal }) {
    const st = state();
    const all = readyCandidates({ kind: "chat" });
    if (!all.length) throw new HttpError(503, "No decision model is ready. Add a provider key or enable the Demo provider.", "no_model");
    const reqModel = normalizeRequestedModel(model);
    let cand = null;
    if (reqModel !== "auto") {
      cand = all.find((c) => c.key === reqModel || c.remoteId === reqModel) || null;
      if (!cand) throw new HttpError(404, `Decision model "${reqModel}" is not available.`, "model_not_found");
    } else {
      cand = (st.settings.decisionModelId ? all.find((c) => c.key === st.settings.decisionModelId) : null) || all.find((c) => c.provider.type !== "demo") || all.find((c) => c.model.reasoning) || all[0];
    }
    const defs = {};
    for (const [id, q] of Object.entries(questions || {})) {
      const type = q?.type;
      if (!["choice", "noul", "score"].includes(type)) {
        throw new HttpError(400, `Question "${id}" has unsupported type "${type}". Use "choice", "noul" (yes/no), or "score".`, "bad_question");
      }
      defs[id] = { type, instructions: q.instructions || "" };
      const opts = choiceOptions(q);
      if (type === "choice" && opts.length) defs[id].options = opts;
      if (q.criteria) defs[id].criteria = q.criteria;
    }
    if (!Object.keys(defs).length) throw new HttpError(400, "Add at least one question to the questions object.", "bad_question");

    const sys =
      'You are a typed decision model. Answer every question about the given state. Reply with ONLY a JSON object: {"answers": {<question id>: <value>}}. For "choice" return exactly one allowed option string. For "noul" return true or false. For "score" return a number from 0 to 1. Do not add commentary.';
    const user = `Questions:\n${JSON.stringify(defs, null, 2)}\n\nState:\n${typeof stateValue === "string" ? stateValue : JSON.stringify(stateValue ?? {}, null, 2)}`;
    const trace = [];
    const t0 = Date.now();
    let res;
    try {
      res = await attemptCandidate(
        cand,
        {
          messages: [
            { role: "system", content: sys },
            { role: "user", content: user },
          ],
          stream: false,
          temperature: 0,
          max_tokens: 900,
          timeoutMs: st.settings.requestTimeoutMs,
        },
        { signal, trace },
      );
    } catch (e) {
      if (e?.name === "AbortError" || signal?.aborted) throw e;
      const status = e instanceof ProviderError && e.status === 429 ? 429 : 502;
      store.addLog({ endpoint, type: "DECISION", status, ms: Date.now() - t0, model: cand.remoteId, provider: cand.provider.name, trace, note: `decision failed: ${truncate(e.message || "error", 140)}`, error: true });
      store.save();
      throw new HttpError(status, `Decision model failed: ${e.message}`, "decision_failed", { trace });
    }

    let parsed = null;
    try {
      const m = res.text.match(/\{[\s\S]*\}/);
      if (m) parsed = JSON.parse(m[0]);
    } catch {}
    const rawAnswers = parsed?.answers && typeof parsed.answers === "object" ? parsed.answers : parsed && typeof parsed === "object" ? parsed : {};
    const answers = {};
    for (const [id, def] of Object.entries(defs)) {
      let v = rawAnswers[id];
      if (v && typeof v === "object" && !Array.isArray(v)) v = v.value ?? v.answer ?? v.choice ?? v.score ?? v.result;
      if (def.type === "noul") {
        if (typeof v === "string") {
          const s = v.trim().toLowerCase();
          v = ["true", "yes", "y", "1"].includes(s) ? true : ["false", "no", "n", "0"].includes(s) ? false : null;
        } else if (typeof v === "number") v = v !== 0;
        answers[id] = typeof v === "boolean" ? v : null;
      } else if (def.type === "score") {
        let n = Number(v);
        if (!Number.isFinite(n)) answers[id] = null;
        else {
          if (n > 1 && n <= 100) n = n / 100;
          answers[id] = clamp(n, 0, 1);
        }
      } else {
        const opts = def.options || [];
        if (typeof v === "string" || typeof v === "number") {
          const s = String(v);
          if (!opts.length) answers[id] = s;
          else {
            const exact = opts.find((o) => o === s);
            const loose = opts.find((o) => o.toLowerCase() === s.toLowerCase());
            answers[id] = exact ?? loose ?? null;
          }
        } else answers[id] = null;
      }
    }

    const ms = Date.now() - t0;
    const sc = scoreModel(cand.model);
    const out = {
      object: "decision",
      id: "dec_" + crypto.randomBytes(8).toString("hex"),
      model: res.remoteId,
      provider: cand.provider.name,
      answers,
      reasoning: parsed?.reasoning ? String(parsed.reasoning) : undefined,
      usage: res.usage || { prompt_tokens: estimateTokens(user), completion_tokens: estimateTokens(res.text), total_tokens: estimateTokens(user) + estimateTokens(res.text) },
      latency_ms: res.ms,
    };
    store.addLog({
      endpoint,
      type: "DECISION",
      status: 200,
      ms,
      promptTokens: out.usage.prompt_tokens || 0,
      completionTokens: out.usage.completion_tokens || 0,
      model: res.remoteId,
      provider: cand.provider.name,
      score: sc.score,
      trace,
      note: `typed decision · ${Object.keys(defs).length} question(s) · picked ${res.remoteId} (${cand.provider.name})`,
    });
    store.save();
    return { decision: out, meta: { modelKey: cand.key, providerId: cand.provider.id, score: sc.score, trace } };
  }

  /* ----------------------------- Image generation ----------------------------- */

  function resolveDims(width, height, aspect) {
    const w = Number(width);
    const h = Number(height);
    if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
      return { width: Math.round(clamp(w, 256, 2048)), height: Math.round(clamp(h, 256, 2048)) };
    }
    const a = ASPECTS[aspect] || ASPECTS["1:1"];
    return { width: a[0], height: a[1] };
  }

  async function downloadImage(url, signal) {
    const sig = signal ? AbortSignal.any([signal, AbortSignal.timeout(45000)]) : AbortSignal.timeout(45000);
    const res = await fetch(url, { signal: sig });
    if (!res.ok) throw new Error(`Image download failed with HTTP ${res.status}`);
    const len = Number(res.headers.get("content-length") || 0);
    if (len > 20 * 1024 * 1024) throw new Error("Generated image is too large to download");
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 20 * 1024 * 1024) throw new Error("Generated image is too large to download");
    return buf.toString("base64");
  }

  async function persistImage(out, { prompt, cand, aspect, width, height, ms, signal }) {
    let b64 = out.b64 || "";
    let mime = out.mime || "";
    let ext = out.ext || "";
    let remoteUrl = "";
    if (!b64 && out.url) {
      const u = String(out.url);
      if (u.startsWith("data:")) {
        const m = u.match(/^data:([^;]+);base64,(.*)$/);
        if (m) {
          mime = m[1];
          b64 = m[2];
        }
      } else if (/^https?:\/\//i.test(u)) {
        try {
          b64 = await downloadImage(u, signal);
        } catch {
          remoteUrl = u;
        }
      } else remoteUrl = u;
    }
    let id = uid("img");
    let file = "";
    let url = remoteUrl;
    if (b64) {
      if (!mime) {
        const sniffed = sniffImageMime(b64);
        mime = sniffed.mime;
        ext = sniffed.ext;
      }
      if (!ext) ext = mime.includes("svg") ? "svg" : mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : mime.includes("gif") ? "gif" : "png";
      file = `${id}.${ext}`;
      fs.writeFileSync(path.join(generatedDir, file), Buffer.from(b64, "base64"));
      url = `/generated/${file}`;
    }
    if (!url) throw new ProviderError(502, "Image provider returned no usable image.");
    return { id, prompt, model: cand.remoteId, provider: cand.provider.name, modelKey: cand.key, url, file, mime: mime || "image/*", width, height, aspect, b64, ms, createdAt: Date.now() };
  }

  async function runImages({
    prompt,
    model = "auto",
    width,
    height,
    aspect,
    n = 1,
    seed,
    steps,
    wantB64 = false,
    onEvent,
    signal,
    endpoint = "/v1/images/generations",
    silent = false,
  }) {
    const st = state();
    const t0 = Date.now();
    const cleanPrompt = String(prompt ?? "").trim();
    if (!cleanPrompt) throw new HttpError(400, "A prompt is required to generate an image.", "bad_prompt");
    const count = clamp(Number(n) || 1, 1, 4);
    const dims = resolveDims(width, height, aspect);
    const all = readyCandidates({ kind: "image" });
    if (!all.length) throw new HttpError(503, "No image model is ready. Add an NVIDIA FLUX key or re-enable the Demo provider.", "no_image_model");
    const reqModel = normalizeRequestedModel(model);
    let pool = all;
    if (reqModel !== "auto") {
      pool = all.filter((c) => c.key === reqModel || c.remoteId === reqModel);
      if (!pool.length) throw new HttpError(404, `Image model "${reqModel}" is not available.`, "model_not_found");
    }
    // Rank image models by their IMAGE mark first, then live reliability and speed.
    let ordered = pool.slice().sort((a, b) => taskScore(b.model, "img") - taskScore(a.model, "img") || a.key.localeCompare(b.key));
    if (reqModel === "auto" && st.settings.imageModelId) {
      const pref = ordered.find((c) => c.key === st.settings.imageModelId);
      if (pref) ordered = [pref, ...ordered.filter((c) => c.key !== pref.key)];
    }

    const trace = [];
    const images = [];
    let lastErr = null;
    let chosen = ordered[0];
    const seedBase = seed !== undefined && seed !== null && String(seed).trim() !== "" && Number.isFinite(Number(seed)) ? Number(seed) : null;

    onEvent?.({ type: "stage", key: "route", status: "done", label: "Route selected", detail: `${ordered[0].provider.name} · ${ordered[0].remoteId}` });

    for (let i = 0; i < count; i++) {
      if (signal?.aborted) throw abortError();
      let saved = null;
      onEvent?.({ type: "stage", key: "generate", status: "active", index: i, total: count, label: count > 1 ? `Generating image ${i + 1} of ${count}` : "Generating image", detail: `${ordered[0].provider.name} · ${ordered[0].remoteId}` });

      for (const cand of ordered) {
        if (saved) break;
        const tried = new Set();
        while (true) {
          if (signal?.aborted) throw abortError();
          const key = pickNextKey(cand.provider, tried);
          if (!key) break;
          tried.add(key.id);
          const tk = Date.now();
          const hb = setInterval(() => onEvent?.({ type: "heartbeat", elapsedMs: Date.now() - t0, index: i }), 1000);
          try {
            const out = await callImage({
              provider: cand.provider,
              apiKey: keyPlain(cand.provider, key),
              remoteId: cand.remoteId,
              prompt: cleanPrompt,
              width: dims.width,
              height: dims.height,
              seed: seedBase != null ? seedBase + i : undefined,
              steps: steps != null && String(steps).trim() !== "" ? Number(steps) : undefined,
              signal,
              timeoutMs: 240000,
              onProgress: (p) => onEvent?.({ type: "progress", index: i, step: p.step, total: p.total, label: p.label, model: cand.remoteId, provider: cand.provider.name }),
            });
            clearInterval(hb);
            const ms = Date.now() - tk;
            markKeySuccess(cand.provider, key, ms);
            recordAttempt(cand.key, { ok: true, ms });
            trace.push({ ok: true, provider: cand.provider.name, providerId: cand.provider.id, model: cand.remoteId, key: key.label || key.hint || "key", keyHint: key.hint, ms, status: 200, type: "image" });
            saved = await persistImage(out, { prompt: cleanPrompt, cand, aspect: aspect || "custom", width: dims.width, height: dims.height, ms, signal });
            chosen = cand;
            break;
          } catch (err) {
            clearInterval(hb);
            const ms = Date.now() - tk;
            if (err?.name === "AbortError" || signal?.aborted) throw err?.name === "AbortError" ? err : abortError();
            markKeyFailure(cand.provider, key, err);
            recordAttempt(cand.key, { ok: false, ms });
            const status = err instanceof ProviderError ? err.status : 502;
            trace.push({ ok: false, provider: cand.provider.name, providerId: cand.provider.id, model: cand.remoteId, key: key.label || key.hint || "key", keyHint: key.hint, ms, status: status || "ERR", error: truncate(err?.message || "Image generation failed", 220), type: "image" });
            lastErr = err;
            onEvent?.({ type: "stage", key: "generate", status: "retry", index: i, total: count, label: "Retrying", detail: `${cand.provider.name} key ${key.label || "key"} failed: ${truncate(err?.message || "error", 110)}` });
            if (cand.provider.type === "demo") break;
            continue;
          }
        }
      }

      if (!saved) {
        if (!images.length) {
          const msg = lastErr?.message || "Image generation failed.";
          if (!silent) {
            store.addLog({ endpoint, type: "IMAGE", status: 502, ms: Date.now() - t0, promptTokens: 0, completionTokens: 0, model: reqModel === "auto" ? "auto" : reqModel, provider: "—", trace, note: `image failed: ${truncate(msg, 150)}`, error: true });
            store.save();
          }
          throw new HttpError(lastErr instanceof ProviderError && lastErr.status === 429 ? 429 : 502, `Image generation failed. ${msg}`, "image_failed", { trace });
        }
        break;
      }

      const { b64, ...pub } = saved;
      st.images.unshift(pub);
      store.pruneImages();
      images.push({ ...pub, ...(wantB64 && b64 ? { b64 } : {}) });
      onEvent?.({ type: "image", index: i, total: count, image: pub });
    }

    const totalMs = Date.now() - t0;
    const meta = {
      model: chosen.remoteId,
      modelKey: chosen.key,
      provider: chosen.provider.name,
      providerId: chosen.provider.id,
      width: dims.width,
      height: dims.height,
      aspect: aspect || "custom",
      latencyMs: totalMs,
      count: images.length,
      trace,
    };
    if (!silent) {
      const sc = scoreModel(chosen.model);
      store.addLog({
        endpoint,
        type: "IMAGE",
        status: 200,
        ms: totalMs,
        promptTokens: 0,
        completionTokens: 0,
        model: chosen.remoteId,
        provider: chosen.provider.name,
        score: sc.score,
        trace,
        note: `${images.length} image${images.length > 1 ? "s" : ""} · ${dims.width}×${dims.height} · "${truncate(cleanPrompt, 56)}"`,
      });
      store.save();
    }
    return { created: Math.floor(Date.now() / 1000), images, meta };
  }

  /* ----------------------------- Bench ----------------------------- */

  const BENCH_TASKS = [
    { name: "chat", prompt: "Reply with the single word: READY.", check: (t) => /\bready\b/i.test(t) },
    {
      name: "code",
      prompt: "Write a JavaScript arrow function named add that returns the sum of two numbers. Reply with only code.",
      check: (t) => /(const\s+add\s*=|function\s+add\s*\(|add\s*=\s*\()/.test(t),
    },
    {
      name: "reasoning",
      prompt: "A bat and a ball cost $1.10 in total. The bat costs $1.00 more than the ball. How much does the ball cost? Reply with only the amount.",
      check: (t) => /\$?\s*0?\.05|5\s*cents/i.test(t),
    },
  ];

  async function bench({ model = "auto" } = {}) {
    const results = [];
    for (const task of BENCH_TASKS) {
      const t0 = Date.now();
      try {
        const { response, meta } = await runChat({
          messages: [{ role: "user", content: task.prompt }],
          model,
          endpoint: "/bench",
          silent: true,
          style: "concise",
          max_tokens: 350,
        });
        const text = response.choices[0].message.content || "";
        const pass = task.check(text);
        results.push({ name: task.name, pass, ms: Date.now() - t0, model: meta.model, provider: meta.providerName || meta.provider, strategy: meta.strategy, preview: truncate(text.replace(/\s+/g, " "), 140) });
      } catch (e) {
        results.push({ name: task.name, pass: false, ms: Date.now() - t0, error: truncate(e?.message || "failed", 160) });
      }
    }
    const passed = results.filter((r) => r.pass).length;
    store.addLog({
      endpoint: "/bench",
      type: "BENCH",
      status: passed === results.length ? 200 : passed > 0 ? 200 : 502,
      ms: results.reduce((a, r) => a + r.ms, 0),
      model: model === "auto" ? "auto" : model,
      provider: "bench",
      note: `Task test run: ${passed}/${results.length} passed (${results.map((r) => r.name).join(", ")})${model !== "auto" ? ` · model ${model}` : ""}`,
      error: passed === 0,
      bench: results,
    });
    store.save();
    return { passed, total: results.length, results, model };
  }

  /* ----------------------------- Provider actions ----------------------------- */

  async function testProviderById(id) {
    const p = state().providers.find((x) => x.id === id);
    if (!p) throw new HttpError(404, "Provider not found.", "not_found");
    const t0 = Date.now();
    const keys = (p.keys || []).filter((k) => k.enabled).map((k) => ({ id: k.id, label: k.label || k.hint || "key", plain: keyPlain(p, k) }));
    if (!keys.length && p.type === "custom") keys.push({ id: "key_none", label: "no key", plain: "" });
    const result = await testProviderKeys({ provider: p, keys });
    if (result.ok) {
      p.latencyMs = result.ms;
      p.status = p.enabled ? "ready" : "idle";
      p.lastError = result.warning || "";
      p.chatBlocked = null;
    } else {
      p.status = p.enabled ? "error" : "idle";
      p.lastError = result.hint ? `${result.error} ${result.hint}` : result.error || "Test failed";
      // A key that lists models but is refused for chat must not receive chat traffic.
      if (result.chatFailed) p.chatBlocked = { at: Date.now(), status: result.status || 0, reason: truncate(result.error || "Chat refused", 200) };
    }
    p.lastTest = {
      ok: result.ok,
      ms: result.ms || Date.now() - t0,
      at: Date.now(),
      error: result.ok ? "" : result.error || "Test failed",
      hint: result.hint || "",
      warning: result.warning || "",
      source: result.source || "",
      count: result.count || 0,
      chatOk: result.ok ? result.chat?.ok !== false : false,
      chatFailed: !result.ok && !!result.chatFailed,
    };
    store.addLog({
      endpoint: "/test",
      type: "TEST",
      status: result.ok ? 200 : "ERR",
      ms: Date.now() - t0,
      model: result.ok ? `${result.count} models` : p.name,
      provider: p.name,
      note: result.ok
        ? `test passed via ${result.source}${result.keyLabel ? ` (key ${result.keyLabel})` : ""}${result.warning ? ` · ${truncate(result.warning, 100)}` : ""}`
        : `test failed: ${truncate(result.error || "unknown error", 150)}`,
      error: !result.ok,
    });
    store.save();
    return result;
  }

  async function refreshProviderModels(id) {
    const p = state().providers.find((x) => x.id === id);
    if (!p) throw new HttpError(404, "Provider not found.", "not_found");
    if (p.type === "demo") return { added: 0, total: (p.models || []).length, models: p.models };
    const enabledKeys = (p.keys || []).filter((k) => k.enabled);
    if (!enabledKeys.length) throw new HttpError(400, "Add an API key before refreshing models.", "no_key");
    let lastErr = null;
    for (const k of enabledKeys.slice(0, 4)) {
      try {
        const upstream = await fetchUpstreamModels({ provider: p, apiKey: keyPlain(p, k), timeoutMs: 20000 });
        let added = 0;
        const existing = new Set((p.models || []).map((m) => m.remoteId));
        for (const item of upstream) {
          if (existing.has(item.remoteId)) continue;
          const meta = modelMetaFromRemote(item.remoteId, item.kind);
          p.models.push({ ...meta, name: item.name || item.remoteId, key: `${p.id}::${item.remoteId}`, priority: 100, addedAt: Date.now() });
          existing.add(item.remoteId);
          added++;
        }
        p.lastRefresh = { at: Date.now(), count: upstream.length, added };
        p.status = p.enabled ? "ready" : "idle";
        store.save();
        return { added, total: p.models.length, upstream: upstream.length, models: p.models };
      } catch (e) {
        lastErr = e;
      }
    }
    throw new HttpError(lastErr instanceof ProviderError && lastErr.status === 401 ? 401 : 502, `Could not refresh models: ${lastErr?.message || "unknown error"}`, "refresh_failed");
  }

  return {
    state,
    keyPlain,
    pickNextKey,
    readyCandidates,
    orderCandidates,
    scoreModel,
    strategyScore,
    statsFor,
    runChat,
    runDecision,
    runImages,
    runFusion,
    runAuto,
    decidePreset,
    ratingsFor,
    taskScore,
    ratedCandidates,
    classifyTask,
    runRatings,
    explainUnavailable,
    bench,
    testProviderById,
    refreshProviderModels,
    persistImage,
    resolveDims,
    ASPECTS,
  };
}
