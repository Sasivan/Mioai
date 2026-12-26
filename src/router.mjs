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
import { TASKS, RATING_DIMS, TASK_FOCUS, TASK_FOCUS_IDS, heuristicRatings, heuristicTask, taskDim, guessVision, isNonChatModel, canonicalBaseModel, isDecisionSpecialist } from "./ratings.mjs";
import { resolveSkillsContext, skillsInstruction } from "./skills.mjs";
import { withWebContext } from "./web.mjs";
import { withSearchContext, queriesFromText } from "./search.mjs";
import { auditHtmlReplication, getImageDimensions } from "./visual.mjs";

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

/**
 * Canonical architecture family for Mixture-of-Agents (MoA) diversity selection.
 * Research shows heterogeneous proposer families reduce correlated blind spots.
 */
export function modelFamily(remoteId) {
  const id = String(remoteId || "").toLowerCase();
  if (/^demo-/.test(id)) return id; // Treat demo alpha/beta/gamma as distinct personas.
  if (/deepseek/.test(id)) return "deepseek";
  if (/qwen|qwq/.test(id)) return "qwen";
  if (/claude/.test(id)) return "claude";
  if (/gemini|gemma/.test(id)) return id.includes("gemma") ? "gemma" : "gemini";
  if (/gpt-|codex|\bo[134]\b/.test(id)) return "openai";
  if (/llama/.test(id)) return "llama";
  if (/mistral|mixtral|codestral|devstral/.test(id)) return "mistral";
  if (/nemotron/.test(id)) return "nemotron";
  if (/grok/.test(id)) return "grok";
  if (/command/.test(id)) return "cohere";
  if (/phi-/.test(id)) return "phi";
  return id.split(/[/:.-]/)[0] || "other";
}

/** Pick up to k diverse proposer models: distinct families first, then distinct providers, then score order. */
function pickDiversePanel(candidates, k) {
  const limit = clamp(Number(k) || 3, 1, 20);
  const picked = [];
  const usedKeys = new Set();
  const usedFamilies = new Set();
  const usedProviders = new Set();

  const tryPass = (requireNewFamily, requireNewProvider) => {
    for (const c of candidates) {
      if (picked.length >= limit) break;
      if (usedKeys.has(c.key)) continue;
      const fam = modelFamily(c.remoteId);
      if (requireNewFamily && usedFamilies.has(fam)) continue;
      if (requireNewProvider && usedProviders.has(c.provider.id)) continue;
      picked.push(c);
      usedKeys.add(c.key);
      usedFamilies.add(fam);
      usedProviders.add(c.provider.id);
    }
  };

  tryPass(true, true);
  tryPass(true, false);
  tryPass(false, false);
  return picked;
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
  const explorationUsedByChat = new Set();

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

  function isModelScopedQuotaError(err) {
    const msg = String(err?.message || "");
    return /exceeded your current quota|limit:\s*0\b|per[_ -]?model|free[_ -]?tier.*model|quota exceeded for metric/i.test(msg);
  }

  function isUnavailableModelError(err) {
    const msg = String(err?.message || "");
    return /end of life|no longer available|decommissioned|deprecated and removed|has been retired|not found for account|model .* not found|is not found|does not exist|do not have access|not supported for|404 page not found/i.test(msg);
  }

  function isOverloadedModelError(err) {
    const msg = String(err?.message || "");
    return /high demand|overloaded|temporarily unavailable|try again later|at capacity/i.test(msg);
  }

  function markKeyFailure(provider, key, err) {
    const status = err instanceof ProviderError ? err.status : 0;
    if (key.virtual) return;
    key.lastUsedAt = Date.now();
    key.uses = (key.uses || 0) + 1;
    key.errors = (key.errors || 0) + 1;
    key.lastError = truncate(err?.message || "Request failed", 220);
    // Model-scoped quota (e.g. a TTS/preview model with limit 0) must NOT cool down the whole provider key!
    if (status === 429 && isModelScopedQuotaError(err)) return;
    // Single-model timeouts (504) are model problems, not key problems — keep the key usable so failover works immediately.
    let seconds = 0;
    if (status === 429) seconds = clamp(Number(err.retryAfter) || 15, 5, 3600);
    else if (status === 401 || status === 403) seconds = 60;
    else if (status === 0) seconds = 5;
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
    return {
      calls,
      ok,
      fail: st?.fail || 0,
      rel,
      speed,
      emaMs,
      avgMs: ok ? Math.round((st?.totalMs || 0) / ok) : null,
      tokens: st?.tokens || 0,
      lastOkAt: st?.lastOkAt || 0,
      lastErrorAt: st?.lastErrorAt || 0,
    };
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
    const now = Date.now();
    const rec = st.stats[modelKey] || (st.stats[modelKey] = { calls: 0, ok: 0, fail: 0, totalMs: 0, emaMs: null, tokens: 0, lastMs: 0, lastAt: 0, lastOkAt: 0, lastErrorAt: 0 });
    rec.calls++;
    rec.lastAt = now;
    rec.lastMs = Math.round(ms || 0);
    if (ok) {
      rec.ok++;
      rec.lastOkAt = now;
      rec.totalMs += ms || 0;
      rec.emaMs = rec.emaMs == null ? ms || 0 : Math.round(rec.emaMs * 0.65 + (ms || 0) * 0.35);
      if (usage?.total_tokens) rec.tokens += usage.total_tokens;
    } else {
      rec.fail++;
      rec.lastErrorAt = now;
    }
  }

  /* ----------------------------- Task ratings (marks) ----------------------------- */

  /** Stored decision-model marks when present, else the name-based prior. */
  function ratingsFor(model) {
    const key = model.key || "";
    const base = heuristicRatings(model);
    const stored = (state().ratings || {})[key];
    if (!stored) return { ...base, source: "heuristic", neverUse: !!model.neverUse, isGem: false, evalScore: null, evalNote: "", exploredCount: 0 };
    const out = {};
    for (const d of RATING_DIMS) out[d] = Number.isFinite(stored[d]) ? clamp(Math.round(stored[d]), 0, 100) : base[d];
    return {
      ...out,
      source: stored.source || "decision",
      at: stored.at || 0,
      by: stored.by || "",
      neverUse: !!stored.neverUse || !!model.neverUse,
      isGem: !!stored.isGem,
      evalScore: stored.evalScore ?? null,
      evalNote: stored.evalNote || "",
      exploredCount: stored.exploredCount || 0,
    };
  }

  /** Mark for one task, blended dynamically with live reliability, recent errors, and speed. */
  function taskScore(model, dim, stats = null) {
    const r = ratingsFor(model);
    const st = stats || statsFor(model.key || "");
    const value = (r[dim] ?? 0) / 100;
    const isProvenOk = st.ok >= 1 && st.ok >= st.fail && (!st.lastErrorAt || st.lastOkAt >= st.lastErrorAt);
    const speedPrior = st.ok > 0 ? st.speed : 1 - clamp((dim === "vision" ? 6500 : 2500) / 12000, 0, 1);
    const provenBonus = isProvenOk ? 0.025 : 0;
    const recentFailPenalty = st.lastErrorAt && Date.now() - st.lastErrorAt < 4 * 60 * 1000 && (!st.lastOkAt || st.lastErrorAt > st.lastOkAt)
      ? (st.ok > 0 && st.fail <= 2 ? 0.08 : 0.24)
      : 0;
    // Accuracy-critical tasks (vision, code, long) weight capability higher than raw latency
    // so generating a long, detailed HTML/code answer never drops a flagship model below a lite model.
    const capTask = dim === "vision" || dim === "code" || dim === "long";
    const isLite = /\b(?:flash-?lite|lite|mini|nano)\b/i.test(model.remoteId || "");
    const litePenalty = isLite && (dim === "code" || dim === "vision") ? 0.14 : 0;
    const capSpeed = st.ok > 0 ? 1 - clamp((st.emaMs ?? 2500) / 25000, 0, 1) : 1 - clamp((dim === "vision" ? 6500 : 2500) / 25000, 0, 1);
    const wVal = capTask ? 0.78 : 0.60;
    const wRel = capTask ? 0.17 : 0.25;
    const wSpd = 1 - wVal - wRel;
    return value * wVal + clamp(st.rel, 0, 1) * wRel + clamp(capTask ? capSpeed : speedPrior, 0, 1) * wSpd + provenBonus - recentFailPenalty - litePenalty;
  }

  /** Chat candidates ranked for a task by live health first, then decision mark, reliability, and speed. */
  function ratedCandidates(task) {
    const dim = taskDim(task);
    return readyCandidates({ kind: "chat" })
      .map((c) => {
        const stats = statsFor(c.key);
        const rating = ratingsFor(c.model);
        return { ...c, rating, stats, ts: taskScore(c.model, dim, stats) };
      })
      // Live failures outrank a high mark: models that keep failing, just timed out, or reached EOL go last.
      .sort((a, b) => Number(looksDead(a.stats, a.model)) - Number(looksDead(b.stats, b.model)) || b.ts - a.ts || (b.rating[dim] ?? 0) - (a.rating[dim] ?? 0) || (a.model.priority ?? 100) - (b.model.priority ?? 100) || a.key.localeCompare(b.key));
  }

  /** A model with real calls and zero successes, EOL/removed flag, or consecutive recent errors is degraded. */
  function looksDead(stats, model = null) {
    if (model?.deadUntil && model.deadUntil > Date.now()) return true;
    if (stats.calls >= 2 && stats.ok === 0) return true;
    if (stats.fail >= 2 && stats.lastErrorAt && Date.now() - stats.lastErrorAt < 90 * 1000 && (!stats.lastOkAt || stats.lastErrorAt > stats.lastOkAt)) return true;
    return false;
  }

  /** Up to `limit` healthy decision models, diversified across providers and distinct base IDs. */
  function decisionCandidates(limit = 3) {
    const all = readyCandidates({ kind: "chat" });
    if (!all.length) return [];
    const st = state();
    const out = [];
    const seenKeys = new Set();
    const seenBase = new Set();
    const seenProv = new Set();
    const pushIfNew = (c, requireNewProv = false) => {
      if (!c || seenKeys.has(c.key)) return false;
      const base = canonicalBaseModel(c.remoteId);
      if (seenBase.has(base)) return false;
      if (requireNewProv && seenProv.has(c.provider.id)) return false;
      seenKeys.add(c.key);
      seenBase.add(base);
      seenProv.add(c.provider.id);
      out.push(c);
      return true;
    };
    if (st.settings.decisionModelId) {
      const hit = all.find((c) => c.key === st.settings.decisionModelId);
      if (hit) pushIfNew(hit, false);
    }
    const ranked = ratedCandidates("chat").map((c) => {
      const longR = c.rating.long || 0;
      const chatR = c.rating.chat || 0;
      const isOk = c.stats.ok >= 1 && c.stats.ok >= c.stats.fail && (!c.stats.lastErrorAt || c.stats.lastOkAt >= c.stats.lastErrorAt);
      const fastBonus = c.stats.ok > 0 ? clamp(1 - (c.stats.emaMs || 3000) / 10000, 0, 1) * 14 : 6;
      const specialistPenalty = /customtools/i.test(c.remoteId) || isNonChatModel(c.remoteId) ? 50 : 0;
      const dScore = longR * 0.45 + chatR * 0.40 + (isOk ? 12 : 0) + fastBonus - specialistPenalty;
      return { ...c, dScore };
    });
    const alive = ranked
      .filter((c) => !looksDead(c.stats, c.model) && !isDecisionSpecialist(c.remoteId))
      .sort((a, b) => b.dScore - a.dScore);
    for (const c of alive) {
      if (out.length >= limit) break;
      pushIfNew(c, true);
    }
    for (const c of alive) {
      if (out.length >= limit) break;
      pushIfNew(c, false);
    }
    if (!out.length) {
      for (const c of ranked) {
        if (out.length >= limit) break;
        pushIfNew(c, false);
      }
    }
    return out;
  }

  /** The high-intelligence model that thinks, classifies, rates, and judges. */
  function decisionCandidate() {
    return decisionCandidates(1)[0] || null;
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
      return { queries: qs, reason: "fast lookup", by: "heuristic (fast path)", source: "heuristic" };
    };
    if (!text) return { queries: [], reason: "empty request", by: "heuristic", source: "heuristic" };
    // Fast path: short direct lookups (like "wuwa next banner") skip the slow planner LLM call.
    if (text.length < 95 && !/\b(compare|versus|vs\.?|architecture|analyze|research|plan|multiple|both)\b/i.test(text)) {
      return fallback();
    }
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
          timeoutMs: Math.min(5500, st.settings.requestTimeoutMs || 5500),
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
    const rawText = flattenContent(lastUser?.content ?? "") || messagesToText(messages);
    const text = rawText.replace(/\n\n--- (?:Website content|Web search results)[\s\S]*$/i, "").trim();
    const fallback = heuristicTask(text);
    const hasImage = Array.isArray(lastUser?.content) && lastUser.content.some((p) => p && (p.type === "image_url" || p.type === "image"));
    const prevAssistantHtml = (messages || []).some((m) => m?.role === "assistant" && /<!doctype\s+html|<canvas\b|<script\b/i.test(flattenContent(m.content)));
    const wantsCode =
      prevAssistantHtml ||
      /\b(code|cod|html|htlm|css|js|javascript|typescript|canvas|svg|script|animat\w*|replicat\w*|recreat\w*|simulat\w*|live\s*(?:preview|view|anim\w*)|build|web ?page|ui|fillrect|filltext|requestanimationframe|ctx\.|tile|glyph|ascii|braille)\b/i.test(
        text,
      );
    if (hasImage && (wantsCode || fallback.task !== "image")) {
      return {
        task: "vision",
        dim: "vision",
        wantsCode,
        complexity: wantsCode ? "complex" : "moderate",
        confidence: 0.96,
        reason: wantsCode ? "Replicate or code from attached image" : "Image attached to the message",
        by: "image attachment",
        source: "attachment",
      };
    }
    if (fallback.task === "vision") {
      return { ...fallback, dim: "vision", wantsCode, complexity: wantsCode ? "complex" : "moderate", by: "decision (vision match)", source: "heuristic" };
    }
    const cands = decisionCandidates(3);
    if (!cands.length) return { ...fallback, dim: taskDim(fallback.task), complexity: fallback.task === "long" ? "complex" : fallback.task === "chat" && text.length < 110 ? "simple" : "moderate", by: "heuristic (no decision model ready)", source: "heuristic" };
    // Fast path: obvious short factual lookups go straight to a fast single model in 0ms.
    if (
      fallback.task === "chat" &&
      text.length < 110 &&
      !/\b(why|prove|explain|compare|vs\.?|versus|analy[sz]e|design|architect|plan|write|essay|story|reason|step[- ]by[- ]step|trade-?off|pros and cons)\b/i.test(text)
    ) {
      return {
        task: "chat",
        dim: "chat",
        complexity: "simple",
        confidence: 0.92,
        reason: "Fast lookup — single model",
        by: "decision (fast path)",
        source: "heuristic",
        ms: 0,
      };
    }
    let lastErr = null;
    let lastCand = cands[0];
    for (const cand of cands) {
      lastCand = cand;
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
                  'Also set "complexity": "simple" (direct lookup/short fact), "moderate" (standard coding/explanation), or "complex" (multi-step reasoning, architecture, deep comparison).\n' +
                  'Reply with ONLY JSON: {"task":"image|vision|code|long|chat","complexity":"simple|moderate|complex","confidence":0.0-1.0,"reason":"max 10 words"}',
              },
              { role: "user", content: "User request:\n" + truncate(text, 2500) },
            ],
            stream: false,
            temperature: 0,
            max_tokens: 400,
            timeoutMs: Math.min(4500, st.settings.requestTimeoutMs || 4500),
          },
          { signal, trace: [] },
        );
        const stripped = String(res.text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
        const m = stripped.match(/\{[\s\S]*?\}/);
        if (m) {
          const j = JSON.parse(m[0]);
          const raw = String(j.task || "").trim().toLowerCase();
          const map = { image: "image", img: "image", code: "code", coding: "code", build: "code", dev: "code", long: "long", "long text": "long", longtext: "long", reasoning: "long", think: "long", thinking: "long", analysis: "long", chat: "chat", general: "chat", text: "chat", qa: "chat", vision: "vision", imageqa: "vision", "image qa": "vision", "image analysis": "vision", multimodal: "vision", ocr: "vision" };
          const task = map[raw];
          const rawComp = String(j.complexity || "").trim().toLowerCase();
          const complexity = ["simple", "moderate", "complex"].includes(rawComp)
            ? rawComp
            : task === "long" || text.length > 420 ? "complex" : task === "code" ? "moderate" : text.length < 60 ? "simple" : "moderate";
          if (task) {
            return {
              task,
              dim: taskDim(task),
              complexity,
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
        return { ...fallback, dim: taskDim(fallback.task), complexity: fallback.task === "long" ? "complex" : "moderate", by: `heuristic (unreadable decision from ${cand.remoteId})`, source: "heuristic" };
      } catch (e) {
        if (e?.name === "AbortError" || signal?.aborted) throw e?.name === "AbortError" ? e : abortError();
        lastErr = e;
      }
    }
    return { ...fallback, dim: taskDim(fallback.task), complexity: fallback.task === "long" ? "complex" : "moderate", by: `heuristic (decision backup fallback after ${lastCand.remoteId}: ${truncate(lastErr?.message || "error", 60)})`, source: "heuristic" };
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
    const uniqueByBase = new Map();
    const now = Date.now();
    for (const p of st.providers) {
      if (!p.enabled) continue;
      for (const m of p.models || []) {
        if (m.enabled === false) continue;
        if (!m.image && (!m.chat || isNonChatModel(m.remoteId))) continue;
        if (m.deadUntil && m.deadUntil > now) continue;
        const key = m.key || `${p.id}::${m.remoteId}`;
        const item = { key, remoteId: m.remoteId, baseId: canonicalBaseModel(m.remoteId), provider: p.name, kind: m.image ? "image" : "chat", vision: !!m.vision && !m.image, reasoning: !!m.reasoning, base: ratingsFor({ ...m, key }) };
        items.push(item);
        const bk = `${p.id}::${item.baseId}`;
        if (!uniqueByBase.has(bk) || item.remoteId.toLowerCase() === item.baseId) uniqueByBase.set(bk, item);
      }
    }
    if (!items.length) throw new HttpError(400, "No enabled chat or image models to rate. Enable a provider or some models first.", "no_models");
    const uniqueItems = [...uniqueByBase.values()];
    const cands = decisionCandidates(3);
    const marksByBase = {};
    let usedBy = "";
    let source = "heuristic";
    let failure = "";
    if (cands.length) {
      const batches = [];
      for (let i = 0; i < uniqueItems.length; i += 14) batches.push(uniqueItems.slice(i, i + 14));
      let okBatches = 0;
      for (const batch of batches) {
        const list = batch.map((it) => ({ key: it.key, remoteId: it.remoteId, provider: it.provider, kind: it.kind, vision: it.vision, reasoning: it.reasoning }));
        let batchOk = false;
        for (const cand of cands) {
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
                      'Use model names, knowledge of the model families, and the provider. Be realistic: small/fast/lightning models score lower on code and long; coder models score high on code; reasoning models score high on long; only multimodal models (for example Gemini, Gemma 3/4, GPT-4o/5, Claude 3+, Llama 4, Nemotron Omni/-VL, Qwen-VL) score high on vision.\n' +
                      'Reply with ONLY JSON: {"marks":{"<key>":{"img":0,"vision":0,"code":0,"long":0,"chat":0}}}',
                  },
                  { role: "user", content: JSON.stringify(list) },
                ],
                stream: false,
                temperature: 0,
                max_tokens: 1800,
                timeoutMs: Math.min(25000, st.settings.requestTimeoutMs || 25000),
              },
              { signal, trace: [] },
            );
            usedBy = `${res.provider.name} · ${res.remoteId}`;
            const stripped = String(res.text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
            const m = stripped.match(/\{[\s\S]*\}/);
            const j = m ? JSON.parse(m[0]) : null;
            const got = j?.marks && typeof j.marks === "object" ? j.marks : {};
            let used = 0;
            for (const it of batch) {
              const entry = got[it.key] || got[it.remoteId] || Object.entries(got).find(([k]) => k.endsWith(it.remoteId) || k.endsWith("::" + it.remoteId))?.[1];
              if (entry && typeof entry === "object") {
                marksByBase[`${it.provider}::${it.baseId}`] = entry;
                used++;
              }
            }
            if (used) {
              okBatches++;
              batchOk = true;
              break;
            }
          } catch (e) {
            if (e?.name === "AbortError" || signal?.aborted) throw e?.name === "AbortError" ? e : abortError();
            failure = truncate(e?.message || "decision model failed", 180);
          }
        }
        if (!batchOk && !failure) failure = "decision models returned no usable marks";
      }
      if (okBatches) source = "decision";
    } else {
      failure = "no decision model is ready";
    }
    let ratedByDecision = 0;
    for (const it of items) {
      const got = marksByBase[`${it.provider}::${it.baseId}`] || {};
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
      // Never let a rater hallucinate vision on a text-only/image-gen model.
      if (!it.vision) out.vision = 0;
      if (it.kind !== "image") out.img = 0;
      if (any) ratedByDecision++;
      st.ratings[it.key] = out;
    }
    st.ratingsRun = { at: Date.now(), by: usedBy || "heuristic", source, count: items.length, marked: ratedByDecision, error: failure || "" };
    const ms = Date.now() - t0;
    const logCand = cands[0] || null;
    store.addLog({
      endpoint,
      type: "RATINGS",
      status: 200,
      ms,
      model: logCand ? logCand.remoteId : "heuristic",
      provider: logCand ? logCand.provider.name : "ratings",
      note: `task tests: marked ${ratedByDecision}/${items.length} model(s)${usedBy ? ` by ${usedBy}` : " from model names"}${failure ? ` · decision failed: ${truncate(failure, 100)}` : ""}`,
      error: false,
      ratings: { count: items.length, marked: ratedByDecision, by: usedBy, source, error: failure || undefined },
    });
    store.save();
    return { count: items.length, marked: ratedByDecision, by: usedBy, source, error: failure || undefined, ms };
  }

  /**
   * Evaluates an exploration model run using the decision model or heuristic.
   * Discovers hidden gems (score >= 75 boosts rating & marks isGem) or demotes failing models (< 45 sets neverUse: true).
   */
  async function evaluateModelWithDecision(cand, { prompt = "", reply = "", task = "chat" } = {}) {
    if (!cand) return null;
    const key = cand.key;
    const st = state();
    st.ratings ||= {};
    const cur = { ...(st.ratings[key] || heuristicRatings(cand.model)) };
    cur.exploredCount = (cur.exploredCount || 0) + 1;
    const dim = taskDim(task);
    const dCand = decisionCandidate();
    let score = null;
    let evalNote = "";

    if (!reply || /failed|error|timeout|stalled/i.test(reply)) {
      score = 25;
      evalNote = "Model call failed or timed out in exploration";
    } else if (dCand && dCand.key !== cand.key) {
      try {
        const evalPrompt = [
          {
            role: "system",
            content:
              'You are an AI benchmark judge. Evaluate the quality of the model\'s response to the user\'s prompt. Score it from 0 to 100 based on accuracy, completeness, and instruction following. Output ONLY JSON: {"score": 85, "note": "Concise reason under 10 words"}',
          },
          { role: "user", content: `User Prompt:\n${truncate(prompt, 600)}\n\nModel Response:\n${truncate(reply, 1200)}` },
        ];
        const res = await attemptCandidate(dCand, { messages: evalPrompt, stream: false, temperature: 0, max_tokens: 90, timeoutMs: 12000 });
        const m = res.text.match(/\{[\s\S]*?\}/);
        if (m) {
          const parsed = JSON.parse(m[0]);
          if (Number.isFinite(parsed.score)) {
            score = clamp(Math.round(Number(parsed.score)), 0, 100);
            evalNote = String(parsed.note || "").slice(0, 80);
          }
        }
      } catch {}
    }

    if (score == null) {
      const len = String(reply || "").trim().length;
      score = len > 200 ? 78 : len > 50 ? 68 : 42;
      evalNote = "Exploration benchmark evaluation";
    }

    cur.evalScore = score;
    cur.evalAt = Date.now();
    if (score >= 75) {
      cur[dim] = clamp((cur[dim] || 70) + 8, 0, 96);
      cur.isGem = true;
      cur.neverUse = false;
      cand.model.neverUse = false;
      cur.evalNote = evalNote ? `Gem (${score}/100): ${evalNote}` : "Hidden Gem (+boosted)";
    } else if (score < 45) {
      cur[dim] = clamp((cur[dim] || 50) - 20, 0, 100);
      cur.neverUse = true;
      cand.model.neverUse = true;
      cur.isGem = false;
      cur.evalNote = evalNote ? `Never-Use (${score}/100): ${evalNote}` : "Demoted to Never-Use by Decision";
    } else {
      cur.evalNote = evalNote ? `Tested (${score}/100): ${evalNote}` : `Exploration score: ${score}`;
    }

    st.ratings[key] = cur;
    store.save();
    return { score, neverUse: cur.neverUse, isGem: cur.isGem, note: cur.evalNote };
  }

  /* ----------------------------- Candidates ----------------------------- */

  function readyCandidates({ kind = "chat", requested = "", requireKey = true } = {}) {
    const st = state();
    const out = [];
    for (const provider of st.providers) {
      if (!provider.enabled) continue;
      if (provider.type === "firecrawl") continue;
      // Skip providers whose key/account was refused for chat (e.g. FreeAI 401).
      if (kind === "chat" && chatBlockActive(provider)) continue;
      const keys = provider.keys || [];
      const hasKey = provider.type === "demo" || provider.type === "custom" || keys.some((k) => k.enabled);
      if (requireKey && !hasKey) continue;
      for (const model of provider.models || []) {
        if (model.enabled === false) continue;
        if (kind === "chat" && (!model.chat || (!requested && isNonChatModel(model.remoteId)))) continue;
        if (kind === "image" && !model.image) continue;
        const key = model.key || `${provider.id}::${model.remoteId}`;
        if (!requested && model.deadUntil && model.deadUntil > Date.now()) continue;
        if (!requested && (model.neverUse || state().ratings?.[key]?.neverUse)) continue;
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
        // Automatically park EOL, account-missing, zero-quota, overloaded, or timed-out models so routing skips straight to healthy models.
        if (isUnavailableModelError(err)) {
          model.deadUntil = Date.now() + 24 * 60 * 60 * 1000;
        } else if (err instanceof ProviderError && err.status === 429 && isModelScopedQuotaError(err)) {
          const isZeroQuota = /limit:\s*0\b/i.test(String(err.message || ""));
          model.deadUntil = Date.now() + (isZeroQuota ? 24 * 60 * 60 * 1000 : clamp(Number(err.retryAfter) || 40, 15, 90) * 1000);
        } else if (isOverloadedModelError(err) || (err instanceof ProviderError && err.status === 503)) {
          model.deadUntil = Date.now() + 45 * 1000;
        } else if (err instanceof ProviderError && err.status === 504) {
          model.deadUntil = Date.now() + 180 * 1000;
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

  async function runFusion({ messages, stream, onDelta, onEvent, style, temperature, max_tokens, fusionOverride, signal, endpoint, silent, plan = null, web = null, chatMode = "chat" }) {
    const st = state();
    const t0 = Date.now();
    const cfg = { ...(st.settings.fusion || {}), ...(fusionOverride || {}) };
    const all = readyCandidates({ kind: "chat" });
    if (!all.length) throw new HttpError(503, "Fusion needs at least one ready chat model. Add a provider key or enable the Demo provider.", "no_model");
    const healthyAll = all.filter((c) => !looksDead(statsFor(c.key), c.model));
    const poolAll = healthyAll.length ? healthyAll : all;

    const k = clamp(Number(cfg.k) || 3, 1, 5);
    const lastUserText = flattenContent([...(messages || [])].reverse().find((m) => m.role === "user")?.content ?? "");
    const inferredTask = plan?.task || heuristicTask(lastUserText).task;
    const isComplexTask =
      chatMode === "think" ||
      plan?.taskInfo?.complexity === "complex" ||
      plan?.task === "long" ||
      plan?.task === "code" ||
      Boolean(plan?.visionCode) ||
      inferredTask === "code" ||
      inferredTask === "long" ||
      /```/.test(lastUserText) ||
      lastUserText.length > 400;
    const isFastFusion =
      !isComplexTask &&
      (plan?.task === "fastest" ||
        plan?.taskInfo?.complexity === "simple" ||
        (!plan && inferredTask === "chat" && lastUserText.length < 160));
    const totalMsgChars = messagesToText(messages).length;
    const isSmallGroqForBigPrompt = (c) =>
      c.provider?.id === "prv_0825da9f94e0" &&
      totalMsgChars > 9000 &&
      /(gpt-oss-20b|llama-3\.1-8b|allam|gemma)/i.test(c.remoteId);
    const isFastNonReason = (c) =>
      !isDecisionSpecialist(c.remoteId) &&
      !isNonChatModel(c.remoteId) &&
      !c.model.reasoning &&
      !/reasoning|think|\br1\b|pro\b|ultra|550b|405b|671b|laguna|decider/i.test(c.remoteId) &&
      (ratingsFor(c.model).chat ?? 0) >= 72;

    const slotKey = inferredTask === "code" ? "code" : inferredTask === "long" ? "think" : inferredTask === "chat" ? "chat" : "";
    const slotList = !plan && slotKey && Array.isArray(cfg.slots?.[slotKey]) && cfg.slots[slotKey].length >= 1
      ? cfg.slots[slotKey]
      : null;
    const panelSource = Array.isArray(fusionOverride?.panel) && fusionOverride.panel.length
      ? fusionOverride.panel
      : slotList || cfg.panel || [];
    let panel = [];
    for (const key of panelSource) {
      const c = all.find((x) => x.key === key);
      if (c && !panel.some((p) => p.key === c.key)) panel.push(c);
    }
    const maxPanelForMode = isFastFusion && !fusionOverride?.panel?.length ? Math.min(k, 2) : slotList ? 5 : k;
    panel = panel.slice(0, maxPanelForMode);
    if (!panel.length) {
      if (isFastFusion) {
        const fastOnly = poolAll.filter(isFastNonReason);
        const fastPool = fastOnly.length >= 2 ? fastOnly : poolAll.filter((c) => !isDecisionSpecialist(c.remoteId));
        const sortedFast = orderCandidates(fastPool, "fastest", { rotate: true });
        panel = pickDiversePanel(sortedFast, Math.min(k, 2));
      } else {
        const sorted = orderCandidates(poolAll.filter((c) => !isDecisionSpecialist(c.remoteId) && !isSmallGroqForBigPrompt(c)), chatMode === "think" ? "smartest" : "balanced", { rotate: true });
        panel = pickDiversePanel(sorted, k);
      }
    }

    let judge = plan?.judgeKey ? all.find((c) => c.key === plan.judgeKey) : null;
    if (!judge && cfg.judgeModelId) judge = all.find((c) => c.key === cfg.judgeModelId) || null;
    if (!judge) {
      const judgePool = isFastFusion ? (poolAll.filter(isFastNonReason).length ? poolAll.filter(isFastNonReason) : poolAll) : poolAll;
      const sorted = orderCandidates(judgePool.filter((c) => !isDecisionSpecialist(c.remoteId)), isFastFusion ? "fastest" : chatMode === "think" ? "smartest" : "balanced", { rotate: false });
      judge = sorted.find((c) => !panel.some((p) => p.key === c.key)) || sorted[0] || all[0];
    }
    // Auto mode can hand in backup judges: if the judge fails, the next model merges the drafts.
    const backupJudges = (plan?.backupJudgeKeys || [])
      .map((bk) => all.find((c) => c.key === bk))
      .filter((c) => c && c.key !== judge.key);

    // Standby pool allows any panel slot that fails fast (413/429/404/timeout) to swap in another healthy model immediately.
    const panelAndJudgeKeys = new Set([...panel.map((p) => p.key), judge.key]);
    const standbySource = Array.isArray(fusionOverride?.standbyPool) && fusionOverride.standbyPool.length
      ? fusionOverride.standbyPool.map((bk) => all.find((c) => c.key === bk)).filter(Boolean)
      : orderCandidates(poolAll, isFastFusion ? "fastest" : inferredTask === "code" ? "smartest" : "balanced", { rotate: false });
    const standbyQueue = standbySource
      .filter((c) =>
        c &&
        !panelAndJudgeKeys.has(c.key) &&
        !isDecisionSpecialist(c.remoteId) &&
        !isNonChatModel(c.remoteId) &&
        !isSmallGroqForBigPrompt(c) &&
        !looksDead(statsFor(c.key), c.model) &&
        (!isFastFusion || isFastNonReason(c))
      )
      .sort((a, b) => {
        const sa = statsFor(a.key);
        const sb = statsFor(b.key);
        const pa = sa.ok > 0 && (!sa.lastErrorAt || sa.lastOkAt >= sa.lastErrorAt) ? 1 : 0;
        const pb = sb.ok > 0 && (!sb.lastErrorAt || sb.lastOkAt >= sb.lastErrorAt) ? 1 : 0;
        return pb - pa;
      })
      .slice(0, 6);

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
    let graceTimer = null;
    const quorumPromise = quorum > 0 ? new Promise((r) => (resolveQuorum = r)) : null;

    const PERSPECTIVES = [
      "Give the most direct, accurate, well-structured answer.",
      "Prioritize edge cases, caveats, verification steps, and pitfalls others might miss.",
      "Prioritize concrete examples, practical trade-offs, and clear actionable steps.",
      "Prioritize concise synthesis, exact terminology, and checking factual consistency.",
    ];
    const draftTimeoutMs = isFastFusion
      ? Math.min(18000, st.settings.requestTimeoutMs || 18000)
      : Math.min(70000, st.settings.requestTimeoutMs || 70000);
    const runSingleSlot = async (cand, i) => {
      const usePerspectives = isComplexTask && panel.length >= 2;
      const draftMsgs = usePerspectives
        ? [{ role: "system", content: `Specialist perspective ${i + 1}: ${PERSPECTIVES[i % PERSPECTIVES.length]}` }, ...messages]
        : messages;
      const draftMaxTokens = isFastFusion
        ? Math.min(Math.max(Number(max_tokens) || 900, 600), 1400)
        : Math.max(Number(max_tokens) || 0, chatMode === "think" ? 8192 : plan?.visionCode ? 8192 : plan?.task === "code" ? 6000 : 1800);
      return attemptCandidate(
        cand,
        { messages: draftMsgs, stream: false, temperature, max_tokens: draftMaxTokens, timeoutMs: draftTimeoutMs },
        { signal: ac.signal, trace },
      );
    };
    const draftPromise = Promise.all(
      panel.map(async (initialCand, i) => {
        let cand = initialCand;
        for (let attempt = 0; attempt < 3; attempt++) {
          const attemptT0 = Date.now();
          try {
            const res = await runSingleSlot(cand, i);
            panel[i] = cand;
            drafts[i] = { ...drafts[i], modelKey: cand.key, model: cand.remoteId, provider: cand.provider.name, status: "ok", content: res.text, ms: res.ms, keyLabel: res.keyLabel, providerId: cand.provider.id, usage: res.usage };
            okCount++;
            if (resolveQuorum && okCount >= quorum) resolveQuorum();
            if (!quorumPromise && panel.length >= 3 && okCount >= 2 && !graceTimer) {
              graceTimer = setTimeout(() => { if (!ac.signal.aborted) ac.abort(); }, isFastFusion ? 6000 : 18000);
            }
            onEvent?.({ type: "draft-done", index: i, model: cand.remoteId, provider: cand.provider.name, ok: true, ms: res.ms, content: res.text });
            return;
          } catch (e) {
            if (e?.name === "AbortError" && ac.signal.aborted && !signal?.aborted) {
              drafts[i] = { ...drafts[i], status: "aborted" };
              onEvent?.({ type: "draft-done", index: i, model: cand.remoteId, provider: cand.provider.name, ok: false, aborted: true, error: "Stopped early after ready drafts." });
              return;
            }
            if (signal?.aborted) throw e;
            const elapsedAttempt = Date.now() - attemptT0;
            const canSwapFast = attempt < 2 && (elapsedAttempt < 6000 || attempt === 0);
            const replacement = canSwapFast ? standbyQueue.shift() : null;
            if (replacement && !ac.signal.aborted) {
              cand = replacement;
              drafts[i] = { ...drafts[i], modelKey: cand.key, model: cand.remoteId, provider: cand.provider.name, status: "pending" };
              onEvent?.({ type: "draft-start", index: i, total: panel.length, model: cand.remoteId, provider: cand.provider.name, modelKey: cand.key, fallback: true });
              continue;
            }
            const msg = truncate(e?.message || "Draft failed", 200);
            drafts[i] = { ...drafts[i], status: "failed", error: msg, ms: 0 };
            onEvent?.({ type: "draft-done", index: i, model: cand.remoteId, provider: cand.provider.name, ok: false, error: msg });
            return;
          }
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
    if (graceTimer) clearTimeout(graceTimer);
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

    const pageMode = okDrafts.some((d) => /```html/i.test(d.content || ""));
    const convo = messagesToText((messages || []).slice(0, -1)).slice(pageMode ? -800 : -3000) || "(no earlier turns)";
    const lastUser = messagesToText((messages || []).slice(-1));
    // HTML page drafts are long. Keep them whole for the judge so the final page is complete.
    const draftCap = pageMode ? 12000 : isFastFusion ? 2400 : 4800;
    const cleanFastDraft = (txt) => {
      if (!isFastFusion) return String(txt || "");
      let s = String(txt || "")
        .replace(/<think>[\s\S]*?<\/think>/gi, "")
        .replace(/<think>[\s\S]*$/gi, "")
        .trim();
      if (/^Here's a thinking process:/i.test(s) && s.length > 260) {
        const tail = s.split(/\n{2,}/).slice(-2).join("\n").trim();
        if (tail) s = tail;
      }
      return s || String(txt || "");
    };
    const draftText = okDrafts
      .map((d, i) => {
        const fam = modelFamily(d.model);
        const rScore = plan?.panelRatings?.[d.modelKey];
        const metaTag = [`family: ${fam}`, rScore != null ? `rating: ${rScore}` : "", d.ms ? `${d.ms}ms` : ""].filter(Boolean).join(", ");
        return `### Draft ${i + 1} — ${d.model} (${d.provider}${metaTag ? ` · ${metaTag}` : ""})\n${truncate(cleanFastDraft(d.content), draftCap)}`;
      })
      .join("\n\n");
    // Stage 3: Deterministic cross-critique of parallel drafts (consensus, depth, speed, rating).
    const critiqueScores = okDrafts.map((d) => {
      const len = String(d.content || "").trim().length;
      const hasCode = /```/.test(d.content || "");
      const hasLinks = /\]\(https?:\/\//.test(d.content || "");
      const rScore = Number(plan?.panelRatings?.[d.modelKey] ?? scoreModel(panel[d.index].model).score) || 70;
      const rel = Number(statsFor(d.modelKey)?.rel) || 1;
      const qualityPts = Math.round(rScore * rel);
      const structurePts = (len > 160 ? 10 : 0) + (/\n[-*\d]/.test(d.content || "") ? 8 : 0) + (hasCode && plan?.task === "code" ? 12 : 0) + (hasLinks ? 6 : 0);
      return {
        model: d.model,
        provider: d.provider,
        score: qualityPts + structurePts,
        rating: rScore,
        chars: len,
        ms: d.ms || 0,
      };
    }).sort((a, b) => b.score - a.score);
    const critiqueNote = critiqueScores.map((c, idx) => `#${idx + 1} ${c.model} (score ${c.score}, ${c.chars} chars, ${c.ms}ms)`).join("; ");
    onEvent?.({ type: "critique", ranking: critiqueScores, summary: critiqueNote });

    const judgeBp = plan?.blueprintText ? `\n\nVerified Visual Blueprint to enforce strictly:\n${plan.blueprintText}` : "";
    const thinkJudgeNote = chatMode === "think" ? "\nPreserve clear `<think>...</think>` verification reasoning before the final answer." : "";
    const judgeSystem = isFastFusion
      ? "You are a fast Mixture-of-Agents judge. Merge the strongest parts of the candidate drafts into ONE crisp, accurate, direct response. Fix any contradictions, omit filler, and never mention drafts or other models." + styleInstruction(style)
      : "You are the Mixture-of-Agents aggregator and decision judge. You receive multiple independent candidate drafts from diverse specialist models for the same user request" +
        (plan?.task ? ` (task: ${plan.task})` : "") +
        ". Follow this 4-step synthesis & improvement protocol:\n" +
        "1. Cross-evaluate every draft for factual accuracy, logical soundness, completeness, and adherence to the user's exact request (and active Skills).\n" +
        "2. Extract overlapping consensus points and preserve unique edge cases or concrete code/visual details caught by individual drafts.\n" +
        "3. Detect and eliminate errors, hallucinations, filler, broken JS syntax, and contradictions (weigh higher-scored drafts and verified sources more heavily when drafts conflict).\n" +
        "4. Synthesize and improve into ONE clean, direct, cohesive final response. Never mention the drafts, panel, judge, or other models.\n" +
        "5. Do not generate unnecessary files, PDFs, images, audio, or video unless the user explicitly requested them." +
        thinkJudgeNote +
        judgeBp +
        styleInstruction(style);
    const judgeUser = isFastFusion
      ? `Latest user request:\n${lastUser}\n\nCandidate drafts:\n${draftText}\n\nWrite the single cleanest, accurate final answer.`
      : `Conversation context:\n${convo}\n\nLatest user request:\n${lastUser}\n\nCross-critique ranking:\n${critiqueNote}\n\nIndependent candidate drafts:\n${draftText}\n\nSynthesize the single best, improved final answer for the latest user request.`;
    const latestImgs = extractUserImages(messages);
    const judgeUserContent = latestImgs.length ? [{ type: "text", text: judgeUser }, ...latestImgs] : judgeUser;

    let finalText = "";
    let judgeMs = 0;
    let judgeUsage = null;
    let judgeKeyLabel = "";
    let judgeFailed = false;
    let judgeError = "";
    const wantsStream = Boolean(stream && typeof onDelta === "function");
    let streamed = 0;
    let streamedBuf = "";
    const judgeQueue = [judge, ...backupJudges];
    const judgeMaxTokens = Number(max_tokens) || (isFastFusion ? 1000 : pageMode || plan?.visionCode || chatMode === "think" ? 8192 : 2400);
    const judgeTimeoutMs = isFastFusion ? Math.min(20000, st.settings.requestTimeoutMs || 20000) : Math.min(65000, st.settings.requestTimeoutMs || 65000);
    onEvent?.({ type: "judge-start", model: judge.remoteId, provider: judge.provider.name, modelKey: judge.key });

    for (let ji = 0; ji < judgeQueue.length; ji++) {
      const jc = judgeQueue[ji];
      judge = jc;
      let attemptStreamBuf = "";
      try {
        const res = await attemptCandidate(
          jc,
        {
          messages: [
            { role: "system", content: judgeSystem },
            { role: "user", content: judgeUserContent },
          ],
          stream: wantsStream,
          temperature: temperature ?? 0.3,
          max_tokens: judgeMaxTokens,
          timeoutMs: judgeTimeoutMs,
        },
        {
          signal,
          trace,
          onDelta: wantsStream
            ? (t) => {
                attemptStreamBuf += t;
                if (streamed === 0 || attemptStreamBuf.length > streamedBuf.length) {
                  streamed += t.length;
                  streamedBuf += t;
                  onDelta(t);
                }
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
        if (streamed > 0 && attemptStreamBuf !== streamedBuf) {
          onEvent?.({ type: "replace", text: finalText });
        }
        break;
      } catch (e) {
        if (e?.name === "AbortError" || signal?.aborted) throw e;
        judgeFailed = true;
        judgeError = truncate(e?.message || "Judge failed", 200);
        // Only keep an already-streamed partial response if it is genuinely substantial and complete;
        // otherwise continue to backup judges or best-draft fallback and send a clean replacement.
        const looksCompleteStream =
          attemptStreamBuf.trim().length >= 250 &&
          (!pageMode || /<\/html>/i.test(attemptStreamBuf));
        if (looksCompleteStream) {
          finalText = attemptStreamBuf;
          break;
        }
        if (ji < judgeQueue.length - 1) continue;
        // Fall back to the strongest deliverable draft (prioritizing complete HTML/code when expected, then rating & reliability).
        const scoreFallbackDraft = (d) => {
          const txt = String(d.content || "");
          const hasHtml = /<!doctype\s+html|<html[\s>]|```html/i.test(txt) && /<\/html>/i.test(txt);
          const hasCodeFence = /```[\s\S]+```/.test(txt);
          const cleanLen = txt.replace(/<think>[\s\S]*?<\/think>/gi, "").trim().length;
          const baseRating = (plan?.panelRatings?.[d.modelKey] ?? scoreModel(panel[d.index].model).score) * (statsFor(d.modelKey).rel || 0.8);
          return (
            (pageMode || plan?.task === "code" ? (hasHtml ? 2000 : hasCodeFence ? 600 : 0) : 0) +
            Math.min(cleanLen, 16000) / 40 +
            baseRating
          );
        };
        const best = okDrafts.slice().sort((a, b) => scoreFallbackDraft(b) - scoreFallbackDraft(a))[0];
        finalText = best.content;
        judge = panel[best.index];
        if (wantsStream) {
          if (streamed > 0) {
            onEvent?.({ type: "replace", text: finalText });
          } else {
            for (const piece of finalText.match(/.{1,18}(?:\s|$)|.{1,18}/gs) || [finalText]) {
              if (signal?.aborted) throw abortError();
              await sleep(2, signal);
              streamed += piece.length;
              onDelta(piece);
            }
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
      fusionMode: isFastFusion ? "fast" : "complex",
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

  /* ----------------------------- Visual Blueprint & Self-Refinement ----------------------------- */

  function extractUserImages(messages) {
    const lastUsr = [...(messages || [])].reverse().find((m) => m?.role === "user");
    if (!Array.isArray(lastUsr?.content)) return [];
    return lastUsr.content.filter((p) => p && (p.type === "image_url" || p.type === "image") && (p.image_url?.url || p.url));
  }

  /**
   * Inspect an attached image with the strongest healthy vision model first so:
   * - code replication gets an exact Visual Blueprint (medium, palette, counts, small focal objects)
   * - image generation gets an expanded standalone visual prompt referencing the uploaded image
   */
  async function inspectImageBlueprint(messages, { mode = "code", userText = "", signal, onEvent } = {}) {
    const imgs = extractUserImages(messages);
    if (!imgs.length) return null;
    const expectedSize = getImageDimensions(imgs[0]?.image_url?.url || imgs[0]?.url);
    const st = state();
    const allVision = ratedCandidates("vision").filter((c) => modelVision(c.model));
    const cands = allVision.filter((c) => !looksDead(c.stats, c.model));
    const pool = (cands.length ? cands : allVision).slice(0, 6);
    if (!pool.length) return null;

    onEvent?.({
      type: "stage",
      key: "inspect",
      label: mode === "image" ? "Analyzing reference image" : "Inspecting visual blueprint",
      detail: `${pool[0].remoteId}${expectedSize ? ` · ${expectedSize.width}×${expectedSize.height}` : ""}`,
    });

    const dimNote = expectedSize ? `\nEXACT SOURCE DIMENSIONS: ${expectedSize.width}x${expectedSize.height} pixels.` : "";
    const sysPrompt =
      mode === "image"
        ? "You are a visual prompt engineer. Study every square millimeter of the attached image (including small objects in the center and any character/ASCII/Braille/pixel-art texture) and write ONE rich standalone image-generation prompt recreating the exact subject count, positions, small focal center object, colors, medium/art style (such as ASCII/Braille text art vs pixel art), lighting, and mood, incorporating any user edits requested. Reply with ONLY the prompt text (under 140 words)."
        : "You are a meticulous visual-to-code inspector. Zoom in mentally on EVERY part of the attached image — including ASCII/Braille/glyph characters inside pixel tiles, normalized coordinates (x%, y%), facing angles, small center objects, and subtle motion cues — so coders replicate the EXACT image faithfully." +
          dimNote +
          "\nReply concisely using ONLY these exact keys:\n" +
          "DIMENSIONS: exact width x height in pixels (match source dimensions)\n" +
          "MEDIUM: exact rendering medium (e.g. colored square ASCII/Braille character tiles on dark water grid where every cell draws a glyph like .:;=+*#@i⠤⣿ inside a tinted tile; never smooth arcs) and background texture\n" +
          "PALETTE: exact background hex/tone and every distinct subject/accent hex color\n" +
          "LAYOUT & OBJECTS: exact top-to-bottom and center inventory with normalized positions (x%, y%), counts, facing angles, fins/tails/notches, and specifically what small object/character sits inside/on top of the central element\n" +
          "MUST_INCLUDE: comma-separated list of 4-8 short focal noun phrases that must appear (include 'ascii glyph tiles' if character art, all creatures, flowers, and center object)\n" +
          "CAPTION_TEXT: any visible text at bottom/edges or 'none'\n" +
          "MOTION: subtle organic swimming/undulation, drifting background particles, gentle bobbing, and ripple physics fitting the scene";

    const usrText =
      mode === "image"
        ? `User request: ${userText || "Generate the same image."}\nWrite the standalone recreation prompt.`
        : `User request: ${userText || "Replicate this image in live animated HTML/CSS/JS code."}${dimNote}\nList every detail accurately.`;

    for (const cand of pool) {
      if (signal?.aborted) throw abortError();
      try {
        const res = await attemptCandidate(
          cand,
          {
            messages: [
              { role: "system", content: sysPrompt },
              { role: "user", content: [{ type: "text", text: usrText }, ...imgs] },
            ],
            stream: false,
            temperature: 0.2,
            max_tokens: mode === "image" ? 2200 : 2800,
            timeoutMs: cand.provider.type === "cloudflare" ? 18000 : Math.min(25000, st.settings.requestTimeoutMs || 25000),
          },
          { signal, trace: [] },
        );
        const text = String(res.text || "").trim();
        if (text) {
          onEvent?.({
            type: "stage",
            key: "inspect-done",
            label: mode === "image" ? "Reference prompt ready" : "Visual blueprint ready",
            detail: cand.remoteId,
          });
          return { text, expectedSize, model: res.remoteId, provider: res.provider.name, ms: res.ms, usage: res.usage };
        }
      } catch (e) {
        if (e?.name === "AbortError" || signal?.aborted) throw e?.name === "AbortError" ? e : abortError();
      }
    }
    return expectedSize ? { text: "", expectedSize, model: "", provider: "", ms: 0, usage: null } : null;
  }

  /**
   * Audit an image-to-code HTML response for JS errors, animation loops, exact dimensions,
   * preview scaling, genuine ASCII/glyph tile fidelity, and missing blueprint focal objects,
   * running cross-model critique & self-refinement across diverse healthy vision/code models.
   */
  async function verifyAndRefineHtml({ messages, replyText, blueprintText = "", userText = "", expectedSize = null, rankedVision = [], draftModelKey = "", signal, onEvent, trace }) {
    let bestReply = replyText;
    let bestAudit = auditHtmlReplication(bestReply, blueprintText, { userText, expectedSize });
    const draftIsLite = /\b(?:flash-?lite|lite|mini|nano)\b/i.test(draftModelKey || "");
    const draftCand = (rankedVision || []).find((c) => c.key === draftModelKey || c.remoteId === draftModelKey) || ratedCandidates("code").find((c) => c.key === draftModelKey || c.remoteId === draftModelKey);
    const draftIsNonVision = Boolean(bestAudit.html && draftCand && !modelVision(draftCand.model));
    const needsQualityUpgrade = Boolean(bestAudit.html && ((draftIsLite && bestAudit.html.length < 7500) || bestAudit.html.length < 5200));

    const imgs = extractUserImages(messages);
    const dimHint = expectedSize || getImageDimensions(imgs[0]?.image_url?.url || imgs[0]?.url);
    const nonLiteVis = (rankedVision || []).filter((c) => !looksDead(c.stats, c.model) && !/\b(?:flash-?lite|lite|mini|nano)\b/i.test(c.remoteId));
    const otherVis = (rankedVision || []).filter((c) => !looksDead(c.stats, c.model) && c.key !== draftModelKey && c.remoteId !== draftModelKey);
    const codeStrong = ratedCandidates("code").filter((c) => !looksDead(c.stats, c.model) && !/\b(?:flash-?lite|lite|mini|nano)\b/i.test(c.remoteId) && c.key !== draftModelKey && c.remoteId !== draftModelKey);
    const fixPool = [...nonLiteVis, ...codeStrong, ...otherVis, ...(rankedVision || [])]
      .filter((c, i, arr) => c && arr.findIndex((x) => x.key === c.key) === i)
      .slice(0, 8);

    // Cross-model visual check: when a text-only coder or lite vision model drafted the HTML, let a stronger Vision model inspect the code vs the original image for spatial/palette/anatomy errors.
    let visionCritiqueIssues = [];
    if (bestAudit.ok && !needsQualityUpgrade && (draftIsNonVision || draftIsLite) && imgs.length) {
      const critic = nonLiteVis.find((c) => c.key !== draftCand?.key) || otherVis[0];
      if (critic) {
        onEvent?.({ type: "stage", key: "verify", label: "Visual comparison check", detail: critic.remoteId });
        try {
          const critiqueRes = await attemptCandidate(
            critic,
            {
              messages: [
                {
                  role: "system",
                  content:
                    "Compare the attached reference image against the HTML5 canvas code below. Check strictly for visible visual bugs: wrong aspect/size, confetti noise instead of smooth patches, stiff/untapered fish bodies, missing forked tails or pectoral fins, fish colliding into center object instead of orbiting, missing lily pad V-notches, missing lotus flowers, center object hidden behind pad (`if (!color)`), or tile-grid alignment bugs (checks like `relY===2` or `<2` failing on `col*TILE`). Reply with ONLY 'OK' if faithful, or 'FIX:\\n- ...' listing up to 4 concrete visual bugs.",
                },
                {
                  role: "user",
                  content: [
                    { type: "text", text: `Reference Blueprint:\n${blueprintText || "(none)"}\n\nGenerated HTML:\n\`\`\`html\n${truncate(bestAudit.html, 12500)}\n\`\`\`` },
                    ...imgs,
                  ],
                },
              ],
              stream: false,
              temperature: 0.1,
              max_tokens: 900,
              timeoutMs: 25000,
            },
            { signal, trace },
          );
          const cText = String(critiqueRes.text || "").trim();
          if (/\bFIX\s*:/i.test(cText) && !/^OK\b/i.test(cText)) {
            visionCritiqueIssues = cText
              .replace(/^[\s\S]*?\bFIX\s*:\s*/i, "")
              .split(/\n+/)
              .map((l) => l.replace(/^[-*\d.)\s]+/, "").trim())
              .filter((l) => l.length > 8)
              .slice(0, 4);
          }
        } catch (e) {
          if (e?.name === "AbortError" || signal?.aborted) throw e?.name === "AbortError" ? e : abortError();
        }
      }
    }

    if (bestAudit.ok && !needsQualityUpgrade && !visionCritiqueIssues.length) {
      onEvent?.({ type: "stage", key: "verify", label: "Verified live preview", detail: "Syntax, layout & blueprint passed" });
      return { content: bestReply, refined: false, audit: bestAudit };
    }

    if (!fixPool.length) {
      return { content: bestReply, refined: false, audit: bestAudit };
    }

    const reasonList = [...bestAudit.issues, ...visionCritiqueIssues];
    if (needsQualityUpgrade && !reasonList.length) {
      reasonList.push("Upgrade geometric detail, ASCII/Unicode glyph-tile fidelity, organic swimming motion, and visual match to the attached image.");
    }
    onEvent?.({
      type: "stage",
      key: "verify",
      label: "Refining live preview",
      detail: reasonList.slice(0, 2).join(" · "),
    });

    const st = state();
    let refinedAny = false;
    let totalUsage = null;
    let finalModel = "";
    let finalProvider = "";

    let successfulFixes = 0;
    for (let round = 0; round < fixPool.length && successfulFixes < 2; round++) {
      if (bestAudit.ok && !needsQualityUpgrade && !visionCritiqueIssues.length) break;
      const cand = fixPool[round];
      if (signal?.aborted) throw abortError();
      const issueList = reasonList.map((it, idx) => `${idx + 1}. ${it}`).join("\n");
      const draftSnippet = truncate(bestAudit.html || bestReply || "", 13500);
      const sizeRule = dimHint ? `- Canvas internal size MUST match ${dimHint.width}×${dimHint.height} (\`<canvas width="${dimHint.width}" height="${dimHint.height}">\`) with responsive CSS containment so it never clips in a 340px pane.\n` : "";
      const fixPrompt =
        "Critique and rebuild/fix the HTML5 canvas replication below so it matches the attached image" +
        (blueprintText ? " and Visual Blueprint" : "") +
        " closely in size, composition, ASCII character-tile rendering, and organic animation.\n\nProblems to solve:\n" +
        issueList +
        (blueprintText ? `\n\nVisual Blueprint:\n${blueprintText}` : "") +
        "\n\nStrict implementation requirements:\n" +
        "- Output ONE complete, self-contained `<!doctype html>...</html>` inside a single ```html fenced block.\n" +
        sizeRule +
        "- CSS: `html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; display: grid; place-items: center; }` and `canvas { max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; }`.\n" +
        "- For ASCII / Unicode / Braille art: rasterize fish, lily pads, flowers, and the center object onto a crisp monospace tile grid drawing tinted dark-framed square cells (`fillRect` cell + 1px gap) stamped with contrasting density ASCII glyphs via `ctx.fillText(ch, ...)` from a deterministic `(col, row)` hash + shading ramp (never bare floating chars, never `Math.random()` inside glyph selection, never plain `ctx.arc` circles). Center overlays (toaster/lotus) MUST overwrite pad colors, never sit inside `if (!color)` after pads, and must test geometry in tile/cell units rather than exact non-multiple pixel offsets.\n" +
        "- Seed water speckles/particles once at init, initialize fish spine segments trailing behind their head along `-headingAngle`, propagate IK with `prev - Math.cos(atan2(prev - seg)) * segLen` (never inverted sign), keep uniform variable casing (`canvas`/`ctx`), and paint frame 0 immediately without returning early inside `requestAnimationFrame(loop)`.\n" +
        "- Place any `<options>{...}</options>` tag ONLY after the closing ``` fence, never inside HTML/JS.\n\nCurrent draft to fix & elevate:\n```html\n" +
        draftSnippet +
        "\n```";

      try {
        const res = await attemptCandidate(
          cand,
          {
            messages: [
              { role: "system", content: "You are a senior creative graphics & ASCII shader engineer upgrading an HTML5 replication to faithfully match the reference image and blueprint." },
              { role: "user", content: imgs.length && modelVision(cand.model) ? [{ type: "text", text: fixPrompt }, ...imgs] : fixPrompt },
            ],
            stream: false,
            temperature: 0.25,
            max_tokens: 12000,
            timeoutMs: Math.min(75000, Math.max(60000, st.settings.requestTimeoutMs || 75000)),
          },
          { signal, trace },
        );
        successfulFixes++;
        const nextAudit = auditHtmlReplication(res.text, blueprintText, { userText, expectedSize: dimHint });
        const fixedVisionCritique = visionCritiqueIssues.length > 0 && nextAudit.ok && nextAudit.html.length >= Math.floor((bestAudit.html?.length || 0) * 0.85);
        const expandedFromStub = bestAudit.html && nextAudit.issues.length <= bestAudit.issues.length && nextAudit.html.length > bestAudit.html.length + 1500 && (draftIsLite || bestAudit.html.length < 6200 || nextAudit.ok);
        const strictlyBetter =
          nextAudit.html &&
          (!bestAudit.html ||
            nextAudit.issues.length < bestAudit.issues.length ||
            (nextAudit.ok && !bestAudit.ok) ||
            (nextAudit.issues.length === bestAudit.issues.length && nextAudit.charArtQuality === "grid" && bestAudit.charArtQuality !== "grid") ||
            fixedVisionCritique ||
            expandedFromStub ||
            (nextAudit.ok && bestAudit.ok && nextAudit.html.length > bestAudit.html.length + 1200));
        if (strictlyBetter) {
          bestReply = res.text;
          bestAudit = nextAudit;
          visionCritiqueIssues = [];
          refinedAny = true;
          finalModel = res.remoteId;
          finalProvider = res.provider.name;
          if (res.usage) {
            totalUsage = {
              prompt_tokens: (totalUsage?.prompt_tokens || 0) + (res.usage.prompt_tokens || 0),
              completion_tokens: (totalUsage?.completion_tokens || 0) + (res.usage.completion_tokens || 0),
              total_tokens: (totalUsage?.total_tokens || 0) + (res.usage.total_tokens || 0),
            };
          }
          onEvent?.({ type: "replace", text: res.text });
          if (nextAudit.ok && !needsQualityUpgrade) break;
          if (nextAudit.ok && nextAudit.html.length >= 7500) break;
        }
      } catch (e) {
        if (e?.name === "AbortError" || signal?.aborted) throw e?.name === "AbortError" ? e : abortError();
      }
    }

    if (refinedAny) {
      onEvent?.({
        type: "stage",
        key: "verify-done",
        label: bestAudit.ok ? "Verified refined preview" : "Improved preview",
        detail: finalModel,
      });
    }
    return { content: bestReply, refined: refinedAny, audit: bestAudit, usage: totalUsage, model: finalModel, provider: finalProvider };
  }

  /* ----------------------------- Auto: task routing by ratings ----------------------------- */

  function candPlanItem(c, dim) {
    const r = c.rating || ratingsFor(c.model);
    return {
      key: c.key,
      model: c.remoteId,
      family: modelFamily(c.remoteId),
      provider: c.provider.name,
      providerId: c.provider.id,
      rating: r ? (r[dim] ?? 0) : 0,
      score: Math.round((c.ts ?? 0) * 100),
      exploration: !!c.exploration,
      isGem: !!r?.isGem,
      neverUse: !!r?.neverUse,
    };
  }

  /**
   * Auto (Ratings): the decision model reads the request, picks the task
   * (image, code, long, chat), ranks models by the mark for that task, keeps
   * up to 3 backups, and fuses the best other models with the decision model
   * as judge. If no model can do the task, it says so instead of guessing.
   */
  async function runAuto({ chatId = "", messages, stream, onDelta, onEvent, style, temperature, max_tokens, top_p, tools, tool_choice, response_format, fusion: fusionOverride, signal, endpoint = "/v1", silent = false, web = null, allowAutoMedia = true, chatMode = "chat" }) {
    const st = state();
    const t0 = Date.now();
    const baseMessages = addStyle(messages, style);
    const autoCfg = {
      fusion: st.settings.auto?.fusion !== false,
      backups: clamp(Math.round(Number(st.settings.auto?.backups ?? 3)), 0, 3),
      maxParallel: clamp(Math.round(Number(st.settings.auto?.maxParallel ?? 20)), 1, 20),
    };
    // Task focus from the API page: all (decision model picks), or one fixed task.
    const focus = TASK_FOCUS_IDS.includes(st.settings.auto?.task) ? st.settings.auto.task : "all";
    let taskInfo;
    let task;
    if (focus === "all") {
      taskInfo = await classifyTask(baseMessages, { signal });
      task = taskInfo.task;
      if (!allowAutoMedia && task === "image") {
        const lastUsr = [...(baseMessages || [])].reverse().find((m) => m.role === "user");
        const hasImgAttached = Array.isArray(lastUsr?.content) && lastUsr.content.some((p) => p && (p.type === "image_url" || p.type === "image"));
        if (hasImgAttached) {
          task = "vision";
          taskInfo = { ...taskInfo, task: "vision", dim: "vision", wantsCode: true, reason: "Code/recreate from attached image" };
        } else {
          task = "chat";
          taskInfo = { ...taskInfo, task: "chat", dim: "chat", reason: "Text answer (explicit media mode required)" };
        }
      }
    } else {
      task = focus;
      const f = TASK_FOCUS.find((x) => x.id === focus);
      taskInfo = { task, dim: taskDim(task), confidence: 1, reason: `Task focus: ${f?.label || focus}`, by: "API task focus", source: "setting" };
    }
    const dim = taskDim(task);
    onEvent?.({ type: "task", task, dim, confidence: taskInfo.confidence, reason: taskInfo.reason, by: taskInfo.by, source: taskInfo.source, focus });
    const wantsStream = Boolean(stream && typeof onDelta === "function");

    /* ----- image task: generate a real image with the best image model ----- */
    if (task === "image" && allowAutoMedia) {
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
      const basePrompt =
        rawPrompt.replace(/^\s*(please\s+)?(create|generate|make|draw|render|design|paint|produce|show me|give me)\b[^:.\n]{0,40}?\b(image|picture|photo|illustration|artwork|poster|logo|wallpaper|painting)\b(\s+of|\s+showing|\s+with|\s*:)?\s*/i, "").trim() || rawPrompt;
      const expanded = await inspectImageBlueprint(messages, { mode: "image", userText: rawPrompt, signal, onEvent });
      const prompt = expanded?.text ? expanded.text : basePrompt;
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
      const refNote = expanded?.model ? ` · vision prompt by ${expanded.model}` : "";
      const content = `Here is the image I made for you.\n\n![${altText}](${img.url})\n\n${img.width}×${img.height} · ${result.meta.model} (${result.meta.provider}) · task IMAGE · mark ${chosen.rating.img}${refNote}`;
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
    const lastUserMsg = [...(baseMessages || [])].reverse().find((m) => m.role === "user");
    const hasAttachedImg = Array.isArray(lastUserMsg?.content) && lastUserMsg.content.some((p) => p && (p.type === "image_url" || p.type === "image"));
    const visionNeedsCode = Boolean(
      task === "vision" &&
        (taskInfo?.wantsCode ||
          /\b(code|cod|html|htlm|css|js|javascript|typescript|canvas|svg|script|animat\w*|replicat\w*|recreat\w*|simulat\w*|live\s*(?:preview|view|anim\w*)|build|web ?page)\b/i.test(
            flattenContent(lastUserMsg?.content ?? ""),
          )),
    );
    let ranked;
    if (task === "fastest") {
      ranked = readyCandidates({ kind: "chat" })
        .filter((c) => !isDecisionSpecialist(c.remoteId) && !isNonChatModel(c.remoteId))
        .map((c) => {
          const stats = statsFor(c.key);
          const rating = ratingsFor(c.model);
          const proven = stats.ok > 0 && (!stats.lastErrorAt || stats.lastOkAt >= stats.lastErrorAt);
          const fastBonus = proven ? 0.22 : stats.calls === 0 && /(flash|instant|fast|20b|26b|27b|32b|70b|scout)/i.test(c.remoteId) ? 0.06 : 0;
          return { ...c, rating, stats, ts: strategyScore(c.model, "fastest") + fastBonus };
        })
        .sort((a, b) => Number(looksDead(a.stats, a.model)) - Number(looksDead(b.stats, b.model)) || b.ts - a.ts || (a.stats.emaMs ?? 1500) - (b.stats.emaMs ?? 1500) || a.key.localeCompare(b.key));
    } else if (task === "vision") {
      ranked = readyCandidates({ kind: "chat" })
        .filter((c) => modelVision(c.model))
        .map((c) => {
          const stats = statsFor(c.key);
          const rating = ratingsFor(c.model);
          const visTs = taskScore(c.model, "vision", stats);
          const ts = visionNeedsCode ? visTs * 0.58 + taskScore(c.model, "code", stats) * 0.42 : visTs;
          return { ...c, rating, stats, ts };
        })
        .sort((a, b) => Number(looksDead(a.stats, a.model)) - Number(looksDead(b.stats, b.model)) || b.ts - a.ts || (b.rating.vision ?? 0) - (a.rating.vision ?? 0) || (a.model.priority ?? 100) - (b.model.priority ?? 100) || a.key.localeCompare(b.key));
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
    // Visual replication: compact older stale HTML iterations from multi-turn history, extract Visual Blueprint + source pixel dimensions, so coders refine the latest draft cleanly without blowing TPM limits.
    let blueprint = null;
    let workingMessages = baseMessages;
    const rawUserPrompt = flattenContent(lastUserMsg?.content ?? "");
    const attachedSize = hasAttachedImg ? getImageDimensions(extractUserImages(baseMessages)[0]?.image_url?.url || extractUserImages(baseMessages)[0]?.url) : null;
    if (visionNeedsCode || task === "code" || chatMode === "think") {
      let lastAsstIdx = -1;
      for (let mi = workingMessages.length - 1; mi >= 0; mi--) {
        if (workingMessages[mi]?.role === "assistant") { lastAsstIdx = mi; break; }
      }
      if (lastAsstIdx > 0) {
        workingMessages = workingMessages.map((m, idx) => {
          if (m?.role !== "assistant" || idx === lastAsstIdx) return m;
          const txt = flattenContent(m.content);
          if (txt.length > 1800 && /<!doctype\s+html|<html[\s>]|```html/i.test(txt)) {
            return { ...m, content: "[Earlier HTML iteration omitted — use the latest HTML draft and newest user critique.]" };
          }
          return m;
        });
      }
    }
    if (task === "vision" && visionNeedsCode && hasAttachedImg) {
      blueprint = await inspectImageBlueprint(workingMessages, { mode: "code", userText: rawUserPrompt, signal, onEvent });
      const bpSize = blueprint?.expectedSize || attachedSize;
      if (blueprint?.text) {
        workingMessages = appendSystem(
          workingMessages,
          `Verified Visual Blueprint (inspected by ${blueprint.model}):\n${blueprint.text}` +
            (bpSize ? `\nEXACT IMAGE CANVAS SIZE: width="${bpSize.width}" height="${bpSize.height}" px.` : "") +
            `\n\nImplement EVERY listed object, center focal element, exact size, colors, ASCII/Braille tile grid, and organic motion faithfully in responsive runnable HTML/CSS/JS.`,
        );
      } else if (bpSize) {
        workingMessages = appendSystem(
          workingMessages,
          `EXACT IMAGE CANVAS SIZE: width="${bpSize.width}" height="${bpSize.height}" px (maintain this exact resolution and aspect ratio with responsive CSS fit).`,
        );
      }
    }
    const primary = ranked[0];
    const decisionCand = decisionCandidate();
    const fusionCfg = st.settings.fusion || {};
    const lastUserRaw = flattenContent([...(workingMessages || [])].reverse().find((m) => m.role === "user")?.content ?? "")
      .replace(/\n\n--- (?:Website content|Web search results)[\s\S]*$/i, "")
      .trim();
    const complexity = taskInfo?.complexity || (task === "long" ? "complex" : (task === "fastest" || (task === "chat" && lastUserRaw.length < 110)) ? "simple" : "moderate");
    const isSimple = chatMode !== "think" && complexity === "simple" && task === "chat";
    // Decision mode routes fast vs complex dynamically:
    // - Simple chat lookups → single fast healthy non-reasoning model.
    // - Fastest + auto.fusion on → fast 2-model non-reasoning Fusion.
    // - Think / code / long / complex / vision-code + auto.fusion on → diverse multi-model Fusion.
    const useParallel =
      autoCfg.fusion &&
      (task === "fastest" || (!isSimple && (complexity === "complex" || task === "long" || task === "code" || visionNeedsCode || chatMode === "think")));
    const configuredJudge = fusionCfg.judgeModelId ? ranked.find((c) => c.key === fusionCfg.judgeModelId) : null;
    // Skip dead/EOL models and non-English tiny specialty models when picking a fast non-reasoning model.
    const isGoodFastModel = (c) =>
      !looksDead(c.stats, c.model) &&
      !isDecisionSpecialist(c.remoteId) &&
      !isNonChatModel(c.remoteId) &&
      !c.model.reasoning &&
      !/reasoning|think|\br1\b|pro\b|ultra|550b|405b|671b|laguna|decider/i.test(c.remoteId) &&
      (c.rating.chat ?? 0) >= 72;
    const fastNonReasoning = isSimple || task === "fastest"
      ? ranked
          .slice()
          .filter(isGoodFastModel)
          .sort((a, b) => {
            const pa = a.stats.ok > 0 && (!a.stats.lastErrorAt || a.stats.lastOkAt >= a.stats.lastErrorAt) ? -1200 : 0;
            const pb = b.stats.ok > 0 && (!b.stats.lastErrorAt || b.stats.lastOkAt >= b.stats.lastErrorAt) ? -1200 : 0;
            return (pa + (a.stats.emaMs ?? 1500) - (a.rating.chat ?? 70) * 18) - (pb + (b.stats.emaMs ?? 1500) - (b.rating.chat ?? 70) * 18) || b.ts - a.ts;
          })[0]
      : null;
    const reasoningCand = chatMode === "think"
      ? ranked.find((c) => !looksDead(c.stats, c.model) && !isDecisionSpecialist(c.remoteId) && (c.stats.emaMs ?? 5000) < 45000 && (c.model.reasoning || /reasoning|think|r1/i.test(c.remoteId))) ||
        ranked.find((c) => !looksDead(c.stats, c.model) && !isDecisionSpecialist(c.remoteId) && (c.model.reasoning || /reasoning|think|r1/i.test(c.remoteId)))
      : null;
    const judge = isSimple || (task === "fastest" && useParallel)
      ? (fastNonReasoning || primary)
      : task === "vision"
        ? (configuredJudge && modelVision(configuredJudge.model) ? configuredJudge : primary)
        : !useParallel
          ? (reasoningCand || (configuredJudge && !looksDead(configuredJudge.stats, configuredJudge.model) ? configuredJudge : null) || primary)
          : (reasoningCand || configuredJudge || ranked.find((c) => c.key === decisionCand?.key && !looksDead(c.stats, c.model)) || primary);
    // For visual code replication, top coding models can always participate in backup failover even if blueprint extraction timed out.
    const collabPool = task === "vision" && visionNeedsCode && hasAttachedImg
      ? [...ranked, ...ratedCandidates("code").filter((c) => !ranked.some((r) => r.key === c.key))]
      : ranked;
    const bigPromptLen = messagesToText(workingMessages).length;
    const skipForBigPrompt = (c) => bigPromptLen > 9000 && c.provider?.id === "prv_0825da9f94e0" && /(gpt-oss-20b|llama-3\.1-8b|allam|gemma)/i.test(c.remoteId);
    const healthyOthers = collabPool.filter((c) => c.key !== judge.key && !looksDead(c.stats, c.model) && !isDecisionSpecialist(c.remoteId) && !skipForBigPrompt(c));
    const others = collabPool.filter((c) => c.key !== judge.key && !isDecisionSpecialist(c.remoteId));
    // Decision mode uses up to 3 diverse healthy panel models (+ standby slot rescue) for complex tasks, or 2 fast non-reasoning models for fast Fusion.
    const explicitK = Number(fusionCfg.k);
    const hasExplicitK = Number.isFinite(explicitK) && explicitK > 0;
    const fastPanelPool = task === "fastest"
      ? healthyOthers.filter(isGoodFastModel)
      : [];
    const effectiveHealthy = task === "fastest" && fastPanelPool.length >= 2 ? fastPanelPool : healthyOthers;
    const wantParallelCount = task === "fastest"
      ? Math.min(2, Math.max(1, effectiveHealthy.length))
      : hasExplicitK
        ? Math.min(autoCfg.maxParallel, Math.max(1, Math.round(explicitK)))
        : complexity === "complex" || task === "long" || chatMode === "think"
          ? Math.min(autoCfg.maxParallel, Math.min(3, Math.max(1, effectiveHealthy.length)))
          : Math.min(autoCfg.maxParallel, Math.min(3, Math.max(1, effectiveHealthy.length)));
    const panelCands = useParallel && effectiveHealthy.length ? pickDiversePanel(effectiveHealthy, wantParallelCount) : [];
    const panelKeySet = new Set(panelCands.map((c) => c.key));
    const standbyPoolKeys = effectiveHealthy.filter((c) => !panelKeySet.has(c.key)).slice(0, 6).map((c) => c.key);
    const diversifyAfter = (head, list) => {
      const out = [];
      const seenProv = new Set(head ? [head.provider.id] : []);
      const seenBase = new Set(head ? [`${head.provider.id}::${canonicalBaseModel(head.remoteId)}`] : []);
      const deferred = [];
      for (const c of list) {
        const bk = `${c.provider.id}::${canonicalBaseModel(c.remoteId)}`;
        if (seenBase.has(bk)) continue;
        seenBase.add(bk);
        if (!seenProv.has(c.provider.id)) {
          seenProv.add(c.provider.id);
          out.push(c);
        } else {
          deferred.push(c);
        }
      }
      return out.concat(deferred);
    };
    const backupPool = healthyOthers.filter((c) => !panelKeySet.has(c.key));
    const fallbackPool = others.filter((c) => !panelKeySet.has(c.key));
    let backupsCands = diversifyAfter(judge, backupPool.length ? backupPool : fallbackPool).slice(0, autoCfg.backups);
    const allowExploration = Boolean(chatId && !explorationUsedByChat.has(chatId) && autoCfg.backups >= 1);
    let chosenExplorationCand = null;
    if (allowExploration) {
      const pool = readyCandidates({ kind: "chat" }).filter((c) => {
        if (c.key === judge.key || panelKeySet.has(c.key)) return false;
        if (looksDead(statsFor(c.key), c.model)) return false;
        if (task === "vision" && !guessVision(c.remoteId) && !modelVision(c.model)) return false;
        return true;
      });
      if (pool.length) {
        const unexplored = pool.filter((c) => {
          const st = statsFor(c.key);
          const r = ratingsFor(c.model);
          return (st.calls === 0 || r.evalScore == null) && !r.neverUse;
        });
        const pickPool = unexplored.length ? unexplored : pool.filter((c) => !ratingsFor(c.model).neverUse);
        if (pickPool.length) {
          const picked = pickPool[Math.floor(Math.random() * pickPool.length)];
          if (picked) {
            const r = ratingsFor(picked.model);
            const stats = statsFor(picked.key);
            chosenExplorationCand = {
              ...picked,
              rating: r,
              stats,
              ts: taskScore(picked.model, dim, stats),
              exploration: true,
            };
            if (backupsCands.length >= autoCfg.backups) {
              const lastIdx = backupsCands.length - 1;
              if (lastIdx > 0 || (lastIdx === 0 && backupsCands.length === 1)) {
                backupsCands[lastIdx] = chosenExplorationCand;
              }
            } else if (backupsCands.length < autoCfg.backups) {
              backupsCands.push(chosenExplorationCand);
            }
          }
        }
      }
    }
    const backups = backupsCands.map((c) => candPlanItem(c, dim));
    const modeReason = isSimple
      ? "Simple lookup — single fast healthy model"
      : useParallel
        ? task === "fastest"
          ? `Fast Fusion — ${panelCands.length} fast healthy model${panelCands.length === 1 ? "" : "s"}`
          : `Parallel ${task} — ${panelCands.length} healthy model${panelCands.length === 1 ? "" : "s"} + ${backups.length} backup${backups.length === 1 ? "" : "s"}`
        : `Single best healthy model for ${task} + ${backups.length} backup${backups.length === 1 ? "" : "s"}`;
    const plan = {
      task,
      taskInfo: { ...taskInfo, complexity, reason: taskInfo.reason || modeReason },
      focus,
      judgeKey: judge.key,
      judgeRating: judge.rating[dim],
      panelRatings: Object.fromEntries(panelCands.map((c) => [c.key, c.rating[dim]])),
      backups,
      backupJudgeKeys: backupsCands.map((c) => c.key),
      parallel: panelCands.length > 0,
      modeReason,
      visionCode: visionNeedsCode && hasAttachedImg,
      blueprintText: blueprint?.text || "",
    };
    onEvent?.({
      type: "plan",
      task,
      dim,
      taskInfo: plan.taskInfo,
      focus,
      primary: candPlanItem(primary, dim),
      judge: candPlanItem(judge, dim),
      panel: panelCands.map((c) => candPlanItem(c, dim)),
      backups,
      fusion: panelCands.length > 0,
      parallel: panelCands.length > 0,
      modeReason,
      chain: [judge, ...others].slice(0, 1 + autoCfg.backups).map((c) => candPlanItem(c, dim)),
    });

    // Fusion with the other best models for this task, judged by the decision model.
    if (panelCands.length) {
      try {
        const { meta, response } = await runFusion({
          messages: workingMessages,
          stream,
          onDelta,
          onEvent,
          style,
          temperature,
          max_tokens,
          fusionOverride: { panel: panelCands.map((c) => c.key), standbyPool: standbyPoolKeys, judgeModelId: judge.key, k: panelCands.length, quorum: fusionOverride?.quorum ?? fusionCfg.quorum ?? 0 },
          signal,
          endpoint,
          silent,
          plan,
          web,
          chatMode,
        });
        if (task === "vision" && visionNeedsCode && hasAttachedImg) {
          const vRes = await verifyAndRefineHtml({
            messages: workingMessages,
            replyText: response.choices[0].message.content,
            blueprintText: blueprint?.text || "",
            userText: rawUserPrompt,
            expectedSize: blueprint?.expectedSize || attachedSize,
            rankedVision: ranked,
            draftModelKey: response.model,
            signal,
            onEvent,
            trace: meta.trace,
          });
          if (vRes.refined && vRes.content) {
            response.choices[0].message.content = vRes.content;
            if (vRes.usage) {
              response.usage.prompt_tokens = (response.usage.prompt_tokens || 0) + (vRes.usage.prompt_tokens || 0);
              response.usage.completion_tokens = (response.usage.completion_tokens || 0) + (vRes.usage.completion_tokens || 0);
              response.usage.total_tokens = response.usage.prompt_tokens + response.usage.completion_tokens;
            }
          }
          meta.verified = vRes.audit ? { checked: true, refined: vRes.refined, ok: vRes.audit.ok, issues: vRes.audit.issues } : undefined;
          if (blueprint?.model) meta.blueprint = { by: blueprint.model, provider: blueprint.provider };
        }
        if (chatId && allowExploration && chosenExplorationCand) {
          explorationUsedByChat.add(chatId);
          attemptCandidate(chosenExplorationCand, { messages: workingMessages.slice(-2), stream: false, max_tokens: 160, timeoutMs: 14000 })
            .then((r) => evaluateModelWithDecision(chosenExplorationCand, { prompt: rawUserPrompt, reply: r.text, task }))
            .catch((e) => evaluateModelWithDecision(chosenExplorationCand, { prompt: rawUserPrompt, reply: e?.message || "error", task }))
            .catch(() => {});
        }
        return { response, meta };
      } catch (e) {
        if (e?.name === "AbortError" || signal?.aborted) throw e?.name === "AbortError" ? e : abortError();
        // Fusion failed on every panel model and judge: use the backup chain below.
      }
    }

    // Single model (primary/judge) with up to 3 real backups diversified across providers
    // so a single provider blip never consumes all backup slots (instant 404/EOL/zero-quota/503-overload skips don't burn backup slots).
    const chainPool = collabPool.filter((x) => x.key !== judge.key);
    const orderedChain = [judge, ...diversifyAfter(judge, chainPool)];
    const maxRealAttempts = 1 + autoCfg.backups;
    const maxTotalAttempts = Math.min(orderedChain.length, maxRealAttempts + 6);
    const trace = [];
    const errors = [];
    const triedKeys = [];
    let realAttempts = 0;
    let lastErr = null;
    for (const cand of orderedChain) {
      if (realAttempts >= maxRealAttempts || triedKeys.length >= maxTotalAttempts) break;
      if (signal?.aborted) throw abortError();
      triedKeys.push(cand.key);
      onEvent?.({ type: "route", provider: cand.provider.name, providerId: cand.provider.id, model: cand.remoteId, modelKey: cand.key, attempt: trace.length + 1, strategy: "auto", task });
      try {
        const result = await attemptCandidate(
          cand,
          {
            messages: workingMessages,
            stream: wantsStream,
            temperature,
            max_tokens: max_tokens || (visionNeedsCode ? 7500 : undefined),
            top_p,
            tools,
            tool_choice,
            response_format,
            timeoutMs:
              task === "vision" && cand.provider.type === "cloudflare"
                ? 28000
                : task === "vision" && visionNeedsCode
                  ? Math.min(75000, Math.max(60000, st.settings.requestTimeoutMs || 75000))
                  : task === "vision" && ranked.length > 1
                    ? Math.min(35000, st.settings.requestTimeoutMs || 35000)
                    : st.settings.requestTimeoutMs,
          },
          { onDelta, signal, trace },
        );
        let finalReply = result.text;
        let verifiedInfo = null;
        let extraUsage = null;
        if (task === "vision" && visionNeedsCode && hasAttachedImg) {
          const vRes = await verifyAndRefineHtml({
            messages: workingMessages,
            replyText: finalReply,
            blueprintText: blueprint?.text || "",
            userText: rawUserPrompt,
            expectedSize: blueprint?.expectedSize || attachedSize,
            rankedVision: ranked,
            draftModelKey: cand.key,
            signal,
            onEvent,
            trace,
          });
          if (vRes.refined && vRes.content) {
            finalReply = vRes.content;
            extraUsage = vRes.usage;
          }
          verifiedInfo = { checked: true, refined: !!vRes.refined, ok: !!vRes.audit?.ok, issues: vRes.audit?.issues || [] };
        }
        const totalMs = Date.now() - t0;
        const baseUsage = result.usage || {
          prompt_tokens: estimateTokens(messagesToText(workingMessages)),
          completion_tokens: estimateTokens(result.text),
          total_tokens: estimateTokens(messagesToText(workingMessages)) + estimateTokens(result.text),
        };
        const usage = {
          prompt_tokens: (baseUsage.prompt_tokens || 0) + (blueprint?.usage?.prompt_tokens || 0) + (extraUsage?.prompt_tokens || 0),
          completion_tokens: (baseUsage.completion_tokens || 0) + (blueprint?.usage?.completion_tokens || 0) + (extraUsage?.completion_tokens || 0),
          total_tokens: (baseUsage.total_tokens || 0) + (blueprint?.usage?.total_tokens || 0) + (extraUsage?.total_tokens || 0),
        };
        const autoPublic = { task, taskInfo, focus, judge: { model: cand.remoteId, provider: cand.provider.name, key: cand.key, rating: cand.rating[dim], fallback: cand.key !== judge.key }, panel: [], backups, fusion: false };
        const id = "chatcmpl-" + crypto.randomBytes(8).toString("hex");
        const response = {
          id,
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model: result.remoteId,
          provider: cand.provider.name,
          choices: [{ index: 0, message: { role: "assistant", content: finalReply, ...(result.tool_calls ? { tool_calls: result.tool_calls } : {}) }, finish_reason: result.finish_reason || "stop" }],
          usage,
          task,
          auto: autoPublic,
        };
        const sc = scoreModel(cand.model);
        const note = `task ${task.toUpperCase()} → ${cand.remoteId} (${cand.provider.name}, ${dim} mark ${cand.rating[dim]})${cand.key !== judge.key ? " · backup" : ""}${verifiedInfo?.refined ? " · self-refined" : ""}${trace.length > 1 ? ` · ${trace.length - 1} failover(s)` : ""} · ${autoCfg.backups} backup(s) · Auto (Ratings)`;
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
          ...(verifiedInfo ? { verified: verifiedInfo } : {}),
          ...(blueprint?.model ? { blueprint: { by: blueprint.model, provider: blueprint.provider } } : {}),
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
        if (chatId && allowExploration) {
          explorationUsedByChat.add(chatId);
          const evalTarget = cand.exploration ? cand : chosenExplorationCand;
          if (evalTarget) {
            if (cand.key === evalTarget.key) {
              evaluateModelWithDecision(evalTarget, { prompt: rawUserPrompt, reply: finalReply, task }).catch(() => {});
            } else {
              attemptCandidate(evalTarget, { messages: workingMessages.slice(-2), stream: false, max_tokens: 160, timeoutMs: 14000 })
                .then((r) => evaluateModelWithDecision(evalTarget, { prompt: rawUserPrompt, reply: r.text, task }))
                .catch((e) => evaluateModelWithDecision(evalTarget, { prompt: rawUserPrompt, reply: e?.message || "error", task }))
                .catch(() => {});
            }
          }
        }
        return { response, meta };
      } catch (err) {
        if (err?.name === "AbortError" || signal?.aborted) throw err?.name === "AbortError" ? err : abortError();
        lastErr = err;
        errors.push(`${cand.remoteId}: ${truncate(err?.message || "failed", 120)}`);
        const isInstantSkip =
          isUnavailableModelError(err) ||
          isOverloadedModelError(err) ||
          (err instanceof ProviderError && (err.status === 503 || err.status === 413 || (err.status === 429 && isModelScopedQuotaError(err))));
        if (!isInstantSkip) realAttempts++;
        if (err?.streamed) {
          if (endpoint === "/brain") {
            onEvent?.({ type: "replace", text: "" });
            onEvent?.({ type: "stage", key: "failover", label: "Recovering with backup model", detail: `${cand.remoteId} stalled mid-stream` });
            continue;
          }
          break;
        }
      }
    }
    const totalMs = Date.now() - t0;
    const status = lastErr instanceof ProviderError && lastErr.status === 429 ? 429 : 502;
    if (!silent) {
      store.addLog({ endpoint, type: "CHAT", status, ms: totalMs, model: "auto", provider: "—", trace, note: `task ${task.toUpperCase()} failed on ${triedKeys.length} candidate(s): ${truncate(errors.join("; "), 160)}`, error: true, strategy: "auto", task });
      store.save();
    }
    throw new HttpError(status, `Task "${task}" failed on all ${triedKeys.length} candidate model(s): ${errors.join("; ")}`, "task_failed", { task, tried: triedKeys, errors, trace });
  }

  /* ----------------------------- Chat (normal + fusion + decision) ----------------------------- */

  async function runChat({
    chatId = "",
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
    allowAutoMedia = true,
    chatMode = "chat",
  }) {
    const st = state();
    const t0 = Date.now();
    // Strip stale base64 images from older turns so multi-turn follow-ups don't re-upload MBs and time out vision providers.
    let latestImgIdx = -1;
    for (let i = (messages || []).length - 1; i >= 0; i--) {
      if (Array.isArray(messages[i]?.content) && messages[i].content.some((p) => p && p.type === "image_url")) {
        latestImgIdx = i;
        break;
      }
    }
    if (latestImgIdx >= 0) {
      messages = messages.map((m, i) => {
        if (!Array.isArray(m?.content)) return m;
        let kept = 0;
        const parts = [];
        for (const p of m.content) {
          if (p && p.type === "image_url") {
            if (i === latestImgIdx && kept < 2) {
              kept++;
              parts.push(p);
            } else {
              parts.push({ type: "text", text: "[earlier image attached]" });
            }
          } else {
            parts.push(p);
          }
        }
        return { ...m, content: parts };
      });
    }
    // Installed skills are structured into Universal Skill Sections and matched to the prompt.
    const lastUsrPrompt = flattenContent([...(messages || [])].reverse().find((m) => m?.role === "user")?.content ?? "");
    const guessedTask = heuristicTask(lastUsrPrompt).task;
    const skillCtx = resolveSkillsContext(st, { userText: lastUsrPrompt, mode: chatMode, task: guessedTask });
    if (skillCtx.text) messages = appendSystem(messages, skillCtx.text);
    if (skillCtx.applied.length) {
      onEvent?.({ type: "skills", items: skillCtx.applied });
    }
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
    const fcProvider = st.providers.find((p) => p.enabled && p.type === "firecrawl" && (p.keys || []).some((k) => k.enabled));
    const fcKeyObj = fcProvider?.keys?.find((k) => k.enabled);
    const firecrawl = fcProvider && fcKeyObj ? { apiKey: keyPlain(fcProvider, fcKeyObj), baseUrl: fcProvider.baseUrl } : null;

    // Web search: plan fast queries, run web + live image search in parallel, attach sources & images.
    if (webSearch) {
      try {
        const lastUserRaw = flattenContent([...(messages || [])].reverse().find((m) => m.role === "user")?.content ?? "");
        const fastLookup = lastUserRaw.length < 110;
        const plan = await planWebSearch(messages, { signal });
        if (plan.queries.length) {
          onEvent?.({ type: "web-plan", queries: plan.queries, reason: plan.reason, by: plan.by, source: plan.source });
          const ctx = await withSearchContext(messages, { queries: plan.queries, planBy: plan.by, signal, fast: fastLookup, firecrawl });
          if (ctx) {
            messages = ctx.messages;
            const info = ctx.info;
            webInfo = {
              urls: webInfo?.urls || [],
              pages: (webInfo?.pages || 0) + (info.pages || 0),
              errors: [...(webInfo?.errors || []), ...(info.errors || [])],
              ...info,
              images: info.showImages ? info.images : [],
              showImages: !!info.showImages,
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

    const effectiveMaxTokens = max_tokens ?? (chatMode === "think" ? 8192 : undefined);

    if (mode === "fusion") {
      const out = await runFusion({
        messages: addStyle(messages, style),
        stream,
        onDelta,
        onEvent,
        style,
        temperature,
        max_tokens: effectiveMaxTokens,
        fusionOverride,
        signal,
        endpoint,
        silent,
        web: webInfo,
        chatMode,
      });
      if (skillCtx.applied.length && out?.meta) out.meta.skills = skillCtx.applied;
      return out;
    }

    // Auto (Ratings): task router decides the task, the model, the backups, and the fusion panel.
    if (mode === "auto" && strategy === "auto") {
      const out = await runAuto({ chatId, messages, stream, onDelta, onEvent, style, temperature, max_tokens: effectiveMaxTokens, top_p, tools, tool_choice, response_format, fusion: fusionOverride, signal, endpoint, silent, web: webInfo, allowAutoMedia, chatMode });
      if (skillCtx.applied.length && out?.meta) out.meta.skills = skillCtx.applied;
      return out;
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
          ...(skillCtx.applied.length ? { skills: skillCtx.applied } : {}),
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
    if (Array.isArray(result.deadModels) && result.deadModels.length) {
      const parkUntil = Date.now() + 24 * 60 * 60 * 1000;
      for (const dm of result.deadModels) {
        const hit = (p.models || []).find((x) => x.remoteId === dm.remoteId);
        if (hit) hit.deadUntil = parkUntil;
      }
    }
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
        let updated = 0;
        const byId = new Map((p.models || []).map((m) => [m.remoteId, m]));
        for (const item of upstream) {
          const meta = modelMetaFromRemote(item.remoteId, item.kind);
          const existing = byId.get(item.remoteId);
          if (existing) {
            // Re-sync derived capability flags without overwriting manual disable of valid models.
            if (!meta.chat && !meta.image && existing.chat) {
              existing.chat = false;
              existing.vision = false;
              existing.enabled = false;
              updated++;
            } else if (existing.chat && existing.vision !== meta.vision) {
              existing.vision = meta.vision;
              updated++;
            }
            if (existing.chat && meta.reasoning && !existing.reasoning) {
              existing.reasoning = true;
              updated++;
            }
            continue;
          }
          p.models.push({ ...meta, name: item.name || item.remoteId, key: `${p.id}::${item.remoteId}`, priority: 100, addedAt: Date.now() });
          byId.set(item.remoteId, p.models[p.models.length - 1]);
          added++;
        }
        p.lastRefresh = { at: Date.now(), count: upstream.length, added, updated };
        p.status = p.enabled ? "ready" : "idle";
        store.save();
        return { added, updated, total: p.models.length, upstream: upstream.length, models: p.models };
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
    inspectImageBlueprint,
    ASPECTS,
  };
}
