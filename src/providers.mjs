import { flattenContent, normalizeBase, truncate, sleep, abortError } from "./util.mjs";
import { demoChatText, streamDemoText, demoImageSvg } from "./demo.mjs";
import { heuristicRatings, guessVision, isNonChatModel } from "./ratings.mjs";

export { heuristicRatings, guessVision, isNonChatModel };

export class ProviderError extends Error {
  constructor(status, message, { retryAfter = 0, code = "" } = {}) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
    this.retryAfter = retryAfter;
    this.code = code;
  }
}

/* ----------------------------- Presets ----------------------------- */

export const PRESETS = [
  {
    type: "nvidia",
    name: "NVIDIA NIM",
    tagline: "Nemotron, Llama, DeepSeek + FLUX image models",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    imageBaseUrl: "https://ai.api.nvidia.com/v1/genai",
    needsKey: true,
    keyHint: "nvapi-…",
    keyUrl: "https://build.nvidia.com/settings/api-keys",
    help: "Create a free NVIDIA API key at build.nvidia.com, then add it here with one key per line.",
    defaultModels: [
      { remoteId: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", kind: "chat" },
      { remoteId: "meta/llama-3.3-70b-instruct", kind: "chat" },
      { remoteId: "deepseek-ai/deepseek-r1", kind: "chat" },
      { remoteId: "black-forest-labs/flux.1-schnell", kind: "image" },
      { remoteId: "black-forest-labs/flux.1-dev", kind: "image" },
    ],
  },
  {
    type: "freeai",
    name: "FreeAI",
    tagline: "Free Nemotron 3.5 Lightning and auto routing modes",
    baseUrl: "https://www.freeai.com/api/v1",
    imageBaseUrl: "",
    needsKey: true,
    keyHint: "fai_…",
    keyUrl: "https://www.freeai.com/settings/api",
    help: "Create a free token in FreeAI Settings → API. Tokens start with fai_. Uses www.freeai.com directly so auth headers are not dropped on redirect.",
    defaultModels: [
      { remoteId: "auto/chat:free", kind: "chat" },
      { remoteId: "auto/coding:free", kind: "chat" },
      { remoteId: "auto/reasoning:free", kind: "chat" },
      { remoteId: "cheaperinference/nemotron-3.5-lightning-free", kind: "chat" },
    ],
  },
  {
    type: "google",
    name: "Google AI Studio",
    tagline: "Gemini models through the native generateContent API",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    imageBaseUrl: "",
    needsKey: true,
    keyHint: "AIza…",
    keyUrl: "https://aistudio.google.com/apikey",
    help: "Create a free API key in Google AI Studio.",
    defaultModels: [
      { remoteId: "gemini-2.5-flash", kind: "chat" },
      { remoteId: "gemini-2.5-pro", kind: "chat" },
    ],
  },
  {
    type: "openrouter",
    name: "OpenRouter",
    tagline: "Many labs behind one OpenAI-compatible key",
    baseUrl: "https://openrouter.ai/api/v1",
    imageBaseUrl: "",
    needsKey: true,
    keyHint: "sk-or-…",
    keyUrl: "https://openrouter.ai/keys",
    help: "Create an OpenRouter key. Free models end with :free.",
    defaultModels: [
      { remoteId: "meta-llama/llama-3.3-70b-instruct:free", kind: "chat" },
      { remoteId: "deepseek/deepseek-r1:free", kind: "chat" },
      { remoteId: "qwen/qwen-2.5-coder-32b-instruct:free", kind: "chat" },
    ],
  },
  {
    type: "groq",
    name: "Groq",
    tagline: "Very fast open models on a free tier",
    baseUrl: "https://api.groq.com/openai/v1",
    imageBaseUrl: "",
    needsKey: true,
    keyHint: "gsk_…",
    keyUrl: "https://console.groq.com/keys",
    help: "Create a Groq API key in the Groq console.",
    defaultModels: [
      { remoteId: "llama-3.3-70b-versatile", kind: "chat" },
      { remoteId: "llama-3.1-8b-instant", kind: "chat" },
    ],
  },
  {
    type: "cloudflare",
    name: "Cloudflare Workers AI",
    tagline: "Fast serverless GPUs with OpenAI-compatible /ai/v1 API",
    baseUrl: "https://api.cloudflare.com/client/v4/accounts/YOUR_ACCOUNT_ID/ai/v1",
    imageBaseUrl: "",
    needsKey: true,
    needsAccountId: true,
    accountIdHint: "32-char Account ID (dash.cloudflare.com URL)",
    keyHint: "Workers AI API token (or ACCOUNT_ID:TOKEN)",
    keyUrl: "https://dash.cloudflare.com/?to=/:account/ai/workers-ai",
    help: "Enter your 32-character Cloudflare Account ID and Workers AI API token. (Pasting ACCOUNT_ID:TOKEN into the key box also works automatically.)",
    defaultModels: [
      { remoteId: "@cf/google/gemma-4-26b-a4b-it", kind: "chat" },
      { remoteId: "@cf/openai/gpt-oss-20b", kind: "chat" },
      { remoteId: "@cf/mistralai/mistral-small-3.1-24b-instruct", kind: "chat" },
      { remoteId: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", kind: "chat" },
      { remoteId: "@cf/openai/gpt-oss-120b", kind: "chat" },
      { remoteId: "@cf/qwen/qwen2.5-coder-32b-instruct", kind: "chat" },
      { remoteId: "@cf/meta/llama-4-scout-17b-16e-instruct", kind: "chat" },
    ],
  },
  {
    type: "ollama",
    name: "Ollama Cloud",
    tagline: "Hosted Ollama models at ollama.com/v1 (OpenAI-compatible)",
    baseUrl: "https://ollama.com/v1",
    imageBaseUrl: "",
    needsKey: true,
    keyHint: "OLLAMA_API_KEY",
    keyUrl: "https://ollama.com/settings/keys",
    help: "Create an Ollama Cloud API key at ollama.com/settings/keys. Requires credits or a plan at ollama.com/plans for chat calls. (For local Ollama use Custom with http://127.0.0.1:11434/v1.)",
    defaultModels: [
      { remoteId: "gemma4:31b", kind: "chat" },
      { remoteId: "gpt-oss:20b", kind: "chat" },
      { remoteId: "glm-5.3-flash", kind: "chat" },
      { remoteId: "kimi-k2.7-code", kind: "chat" },
    ],
  },
  {
    type: "firecrawl",
    name: "Firecrawl (Search & Scrape)",
    tagline: "Live v2 web search and clean Markdown page scraping",
    baseUrl: "https://api.firecrawl.dev/v2",
    imageBaseUrl: "",
    needsKey: true,
    keyHint: "fc-…",
    keyUrl: "https://www.firecrawl.dev/app/api-keys",
    help: "Used automatically by FusionRelay web search and scraping (/v2/search and /v2/scrape) with DuckDuckGo & Blood Browser as fallbacks.",
    defaultModels: [],
  },
  {
    type: "custom",
    name: "Custom OpenAI-compatible",
    tagline: "Any /v1 server: Ollama, vLLM, LM Studio, another gateway",
    baseUrl: "http://127.0.0.1:11434/v1",
    imageBaseUrl: "",
    needsKey: false,
    keyHint: "optional",
    keyUrl: "",
    help: "Base URL should include /v1. Leave keys empty for local servers that do not need auth.",
    defaultModels: [],
  },
  {
    type: "demo",
    name: "Demo (local)",
    tagline: "Offline rule-based provider for testing every feature",
    baseUrl: "demo://local",
    imageBaseUrl: "",
    needsKey: false,
    keyHint: "no key needed",
    keyUrl: "",
    help: "Runs fully offline. Good for trying routing, fusion and the image studio.",
    defaultModels: [
      { remoteId: "demo-alpha", kind: "chat" },
      { remoteId: "demo-beta", kind: "chat" },
      { remoteId: "demo-gamma", kind: "chat" },
      { remoteId: "demo-image", kind: "image" },
    ],
  },
];

export function getPreset(type) {
  return PRESETS.find((p) => p.type === type) || null;
}

/**
 * Normalize provider base URLs so redirect-heavy hosts don't strip Authorization headers.
 */
export function canonicalProviderBase(type, rawBase) {
  let base = normalizeBase(rawBase);
  if (type === "freeai" || /^https:\/\/freeai\.com\/api\/v1(?:\/|$)/i.test(base)) {
    base = base.replace(/^https:\/\/freeai\.com(\/|$)/i, "https://www.freeai.com$1");
  }
  return base;
}

export function extractCloudflareAccountId(baseUrl) {
  const m = String(baseUrl || "").match(/\/accounts\/([^/]+)\/ai/i);
  if (!m) return "";
  const id = m[1].trim();
  if (!id || /^YOUR_ACCOUNT_ID$/i.test(id)) return "";
  return id;
}

/**
 * Resolve Cloudflare Workers AI target URL and Bearer token.
 * Accepts either a real Account ID in baseUrl or `ACCOUNT_ID:API_TOKEN` pasted in the key box.
 */
export function resolveCloudflareTarget(baseUrl, apiKey) {
  let base = normalizeBase(baseUrl || "https://api.cloudflare.com/client/v4/accounts/YOUR_ACCOUNT_ID/ai/v1");
  let token = String(apiKey || "").trim();
  let accountId = extractCloudflareAccountId(base);

  const colonIdx = token.indexOf(":");
  if (colonIdx > 0) {
    const maybeAcct = token.slice(0, colonIdx).trim();
    const maybeTok = token.slice(colonIdx + 1).trim();
    if (/^[a-f0-9]{32}$/i.test(maybeAcct) && maybeTok.length >= 16) {
      if (!accountId) accountId = maybeAcct;
      token = maybeTok;
    }
  }

  if (accountId) {
    if (/\/accounts\/[^/]+\/ai/i.test(base)) {
      base = base.replace(/\/accounts\/[^/]+\/ai/i, `/accounts/${accountId}/ai`);
    } else {
      base = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`;
    }
  }

  return {
    baseUrl: base,
    token,
    accountId,
    missingAccountId: !accountId || /YOUR_ACCOUNT_ID/i.test(base),
  };
}

/* ----------------------------- Model helpers ----------------------------- */

export function guessKind(remoteId) {
  const id = String(remoteId || "").toLowerCase();
  if (/(flux|stable[-_]?diffusion|sdxl|dall-?e|imagen|qwen-image|ernie-image|klein|phoenix|lucid|kandinsky|playground|image-gen|text-to-image|-image\b|image-|banana|\.image\b|\.svg)/i.test(id)) return "image";
  if (isNonChatModel(id)) return "other";
  return "chat";
}

export function guessReasoning(remoteId) {
  return /(reason|thinking|think|deepseek-r1|\/r1\b|qwq|\bo[134]\b|ultra|nemotron.*reason|gpt-oss)/i.test(String(remoteId || ""));
}

export function guessQuality(remoteId, kind = "chat") {
  const id = String(remoteId || "").toLowerCase();
  if (kind === "image") return /flux\.1-dev|flux-?2|flux\.1-ultra|stable-diffusion-3\.5|qwen-image/i.test(id) ? 0.86 : 0.8;
  if (kind !== "chat") return 0.5;
  if (/550b|253b|ultra|405b|671b|deepseek-r1|o3|opus|gpt-5|pro\b/i.test(id)) return 0.9;
  if (/reason|70b|72b|49b|32b|super|large|versatile|nemotron/i.test(id)) return 0.82;
  if (/mini|flash|8b|7b|3b|nano|small|haiku|lite|lightning|instant|free\b/i.test(id)) return 0.68;
  return 0.74;
}

export function modelMetaFromRemote(remoteId, kindHint) {
  const kind = kindHint || guessKind(remoteId);
  return {
    remoteId,
    name: remoteId,
    chat: kind === "chat",
    image: kind === "image",
    vision: kind === "chat" && guessVision(remoteId),
    reasoning: kind === "chat" && guessReasoning(remoteId),
    quality: guessQuality(remoteId, kind),
    enabled: kind !== "other",
  };
}

export function sniffImageMime(b64) {
  try {
    const buf = Buffer.from(String(b64).slice(0, 48), "base64");
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { mime: "image/png", ext: "png" };
    if (buf[0] === 0xff && buf[1] === 0xd8) return { mime: "image/jpeg", ext: "jpg" };
    if (buf.slice(0, 4).toString() === "RIFF" && buf.slice(8, 12).toString() === "WEBP") return { mime: "image/webp", ext: "webp" };
    if (buf.slice(0, 4).toString() === "GIF8") return { mime: "image/gif", ext: "gif" };
  } catch {}
  return { mime: "image/png", ext: "png" };
}

/* ----------------------------- HTTP helpers ----------------------------- */

function combineSignal(signal, timeoutMs) {
  const parts = [];
  if (signal) parts.push(signal);
  if (timeoutMs && timeoutMs > 0) parts.push(AbortSignal.timeout(timeoutMs));
  if (!parts.length) return undefined;
  if (parts.length === 1) return parts[0];
  return AbortSignal.any(parts);
}

function retryAfterSeconds(res) {
  const h = res.headers.get("retry-after");
  if (!h) return 0;
  const n = Number(h);
  if (Number.isFinite(n)) return Math.max(0, Math.min(n, 3600));
  const d = Date.parse(h);
  if (Number.isFinite(d)) return Math.max(0, Math.min((d - Date.now()) / 1000, 3600));
  return 0;
}

export function extractErrorMessage(text) {
  const raw = String(text || "").trim();
  if (!raw) return "";
  try {
    const j = JSON.parse(raw);
    const e = j.error ?? j;
    if (typeof e === "string") return e;
    return e.message || e.detail || e.msg || raw;
  } catch {}
  return raw;
}

async function httpError(res) {
  let text = "";
  try {
    text = await res.text();
  } catch {}
  const msg = extractErrorMessage(text) || res.statusText || "Upstream request failed";
  let code = "";
  try {
    const j = JSON.parse(text);
    code = j?.error?.code || j?.code || "";
  } catch {}
  return new ProviderError(res.status, truncate(msg, 500), { retryAfter: retryAfterSeconds(res), code });
}

async function* sseData(res, { idleMs = 35000, signal } = {}) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    while (true) {
      let timer = null;
      const readPromise = reader.read();
      const timeoutPromise = idleMs > 0
        ? new Promise((_, reject) => {
            timer = setTimeout(() => reject(new ProviderError(504, "Provider stream timed out (no chunks).")), idleMs);
          })
        : null;
      let step;
      try {
        step = timeoutPromise ? await Promise.race([readPromise, timeoutPromise]) : await readPromise;
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (signal?.aborted) throw abortError();
      const { done, value } = step;
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, idx).replace(/\r$/, "");
        buf = buf.slice(idx + 1);
        if (line.startsWith("data:")) yield line.slice(5).trim();
      }
    }
    if (buf.trim().startsWith("data:")) yield buf.trim().slice(5).trim();
  } finally {
    try {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    } catch {}
  }
}

function normalizeUsage(u) {
  if (!u) return null;
  return {
    prompt_tokens: Number(u.prompt_tokens ?? u.input_tokens ?? 0) || 0,
    completion_tokens: Number(u.completion_tokens ?? u.output_tokens ?? 0) || 0,
    total_tokens: Number(u.total_tokens ?? 0) || (Number(u.prompt_tokens ?? u.input_tokens ?? 0) || 0) + (Number(u.completion_tokens ?? u.output_tokens ?? 0) || 0),
  };
}

function partsToText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => (typeof p === "string" ? p : p?.text ?? p?.content ?? ""))
      .join("");
  }
  return content == null ? "" : String(content);
}

/* ----------------------------- Chat: OpenAI-compatible ----------------------------- */

function cleanMessages(messages) {
  return (messages || [])
    .filter((m) => m && m.role)
    .map((m) => {
      const out = { role: m.role, content: m.content ?? "" };
      if (m.name) out.name = m.name;
      if (m.tool_calls) out.tool_calls = m.tool_calls;
      if (m.tool_call_id) out.tool_call_id = m.tool_call_id;
      return out;
    });
}

async function openAiChat({ provider, apiKey, remoteId, messages, stream, onDelta, temperature, max_tokens, top_p, tools, tool_choice, response_format, signal, timeoutMs }) {
  let base = canonicalProviderBase(provider.type, provider.baseUrl);
  let token = String(apiKey || "").trim();
  if (provider.type === "cloudflare") {
    const cf = resolveCloudflareTarget(base, token);
    if (cf.missingAccountId) {
      throw new ProviderError(400, "Cloudflare Account ID is missing. Click Edit on Cloudflare Workers AI and enter your 32-character Account ID (or paste ACCOUNT_ID:TOKEN in the key box).");
    }
    base = cf.baseUrl;
    token = cf.token;
  }
  const hasImagePart = (messages || []).some((m) => Array.isArray(m?.content) && m.content.some((p) => p && p.type === "image_url"));
  const effectiveStream = provider.type === "cloudflare" && hasImagePart ? false : !!stream;
  const url = `${base}/chat/completions`;
  const body = { model: remoteId, messages: cleanMessages(messages), stream: effectiveStream };
  if (temperature != null) body.temperature = temperature;
  if (max_tokens != null) body.max_tokens = max_tokens;
  if (top_p != null) body.top_p = top_p;
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    if (tool_choice != null) body.tool_choice = tool_choice;
  }
  if (response_format) body.response_format = response_format;

  const headers = { "Content-Type": "application/json", Accept: effectiveStream ? "text/event-stream" : "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (provider.type === "openrouter") {
    headers["HTTP-Referer"] = "http://localhost";
    headers["X-Title"] = "FusionRelay";
  }

  let res;
  try {
    res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: combineSignal(signal, timeoutMs) });
  } catch (e) {
    if (signal?.aborted) throw abortError();
    if (e?.name === "TimeoutError") throw new ProviderError(504, "Provider timed out while connecting.");
    throw new ProviderError(502, `Cannot reach ${provider.name}: ${e.message}`);
  }
  if (!res.ok) throw await httpError(res);

  const ctype = res.headers.get("content-type") || "";

  // Some servers ignore stream=true and answer with JSON.
  if (!effectiveStream || ctype.includes("application/json")) {
    let data;
    try {
      data = await res.json();
    } catch {
      throw new ProviderError(502, "Provider returned a non-JSON response.");
    }
    if (data?.error) throw new ProviderError(502, extractErrorMessage(JSON.stringify(data)));
    const msg = data?.choices?.[0]?.message || {};
    const rawContent = partsToText(msg.content);
    const rawThought = String(msg.reasoning_content || msg.reasoning || "").trim();
    let text = rawContent;
    if (rawThought && rawContent) text = `<think>${rawThought}</think>\n\n${rawContent}`;
    else if (!text && rawThought) text = rawThought;
    if (text && onDelta) onDelta(text);
    return {
      text,
      usage: normalizeUsage(data?.usage),
      finish_reason: data?.choices?.[0]?.finish_reason || "stop",
      tool_calls: msg.tool_calls || null,
      rawModel: data?.model || remoteId,
    };
  }

  let text = "";
  let reasoningOpen = false;
  let reasoningText = "";
  let usage = null;
  let finishReason = "stop";
  let rawModel = remoteId;
  const toolAcc = [];

  try {
    for await (const payload of sseData(res, { idleMs: Math.min(35000, timeoutMs || 35000), signal })) {
      if (!payload || payload === "[DONE]") continue;
      let chunk;
      try {
        chunk = JSON.parse(payload);
      } catch {
        continue;
      }
      if (chunk?.error) throw new ProviderError(502, extractErrorMessage(JSON.stringify(chunk)));
      if (chunk?.usage) usage = normalizeUsage(chunk.usage);
      if (chunk?.model) rawModel = chunk.model;
      const choice = chunk?.choices?.[0];
      if (!choice) continue;
      const delta = choice.delta || {};
      const rPiece = partsToText(delta.reasoning_content || delta.reasoning);
      if (rPiece) {
        if (!reasoningOpen) {
          reasoningOpen = true;
          onDelta?.("<think>");
        }
        reasoningText += rPiece;
        onDelta?.(rPiece);
      }
      const piece = partsToText(delta.content);
      if (piece) {
        if (reasoningOpen) {
          reasoningOpen = false;
          onDelta?.("</think>\n\n");
        }
        text += piece;
        onDelta?.(piece);
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const i = tc.index ?? toolAcc.length;
          toolAcc[i] ||= { id: tc.id || "", type: tc.type || "function", function: { name: "", arguments: "" } };
          if (tc.id) toolAcc[i].id = tc.id;
          if (tc.function?.name) toolAcc[i].function.name += tc.function.name;
          if (tc.function?.arguments) toolAcc[i].function.arguments += tc.function.arguments;
        }
      }
      if (choice.finish_reason) finishReason = choice.finish_reason;
    }
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    if (signal?.aborted) throw abortError();
    if (e?.name === "AbortError" || e?.name === "TimeoutError") throw new ProviderError(504, "Provider stream timed out.");
    throw new ProviderError(502, `Stream from ${provider.name} failed: ${e.message}`);
  }

  if (reasoningOpen) {
    reasoningOpen = false;
    onDelta?.("</think>\n\n");
  }
  if (!text && reasoningText) text = reasoningText;

  const toolCalls = toolAcc.filter(Boolean);
  if (toolCalls.length) {
    toolCalls.forEach((t, i) => {
      if (!t.id) t.id = `call_${i}_${Math.random().toString(36).slice(2, 10)}`;
    });
    finishReason = "tool_calls";
  }
  return {
    text,
    ...(reasoningText ? { reasoning: reasoningText } : {}),
    usage,
    finish_reason: finishReason,
    tool_calls: toolCalls.length ? toolCalls : null,
    rawModel,
  };
}

/* ----------------------------- Chat: Google Gemini ----------------------------- */

function toGoogleContents(messages) {
  const systemParts = [];
  const contents = [];
  for (const m of messages || []) {
    if (!m || !m.role) continue;
    const text = flattenContent(m.content);
    if (m.role === "system") {
      if (text) systemParts.push(text);
      continue;
    }
    const parts = [];
    if (Array.isArray(m.content)) {
      for (const p of m.content) {
        if (!p || typeof p === "string") {
          if (p) parts.push({ text: String(p) });
          continue;
        }
        if (p.type === "text" || p.type === "input_text") {
          if (p.text) parts.push({ text: String(p.text) });
        } else if (p.type === "image_url") {
          const url = String(p.image_url?.url || p.image_url || "");
          const mm = url.match(/^data:([^;,]+);base64,([\s\S]+)$/);
          if (mm) parts.push({ inlineData: { mimeType: mm[1], data: mm[2] } });
          else if (url) parts.push({ text: `[Image URL: ${url}]` });
        }
      }
    }
    if (!parts.length) parts.push({ text });
    const role = m.role === "assistant" ? "model" : "user";
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push(...parts);
    else contents.push({ role, parts });
  }
  if (!contents.length) contents.push({ role: "user", parts: [{ text: "" }] });
  return { systemParts, contents };
}

async function googleChat({ provider, apiKey, remoteId, messages, stream, onDelta, temperature, max_tokens, top_p, signal, timeoutMs }) {
  const base = normalizeBase(provider.baseUrl);
  const { systemParts, contents } = toGoogleContents(messages);
  const body = { contents };
  if (systemParts.length) body.systemInstruction = { parts: [{ text: systemParts.join("\n\n") }] };
  const cfg = {};
  if (temperature != null) cfg.temperature = temperature;
  if (max_tokens != null) {
    // Gemini 2.5/3/4 thinking models count reasoning tokens toward maxOutputTokens.
    const needsThinkRoom = /gemini-(?:2\.5|3|4|helium)/i.test(remoteId);
    const floor = Number(max_tokens) >= 4000 ? 16384 : 2048;
    cfg.maxOutputTokens = needsThinkRoom ? Math.max(Number(max_tokens) || 0, floor) : max_tokens;
  }
  if (top_p != null) cfg.topP = top_p;
  if (Object.keys(cfg).length) body.generationConfig = cfg;

  const url = `${base}/models/${remoteId}:${stream ? "streamGenerateContent?alt=sse" : "generateContent"}`;
  const headers = { "Content-Type": "application/json", Accept: stream ? "text/event-stream" : "application/json" };
  if (apiKey) headers["x-goog-api-key"] = apiKey;

  let res;
  try {
    res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: combineSignal(signal, timeoutMs) });
  } catch (e) {
    if (signal?.aborted) throw abortError();
    if (e?.name === "TimeoutError") throw new ProviderError(504, "Provider timed out while connecting.");
    throw new ProviderError(502, `Cannot reach ${provider.name}: ${e.message}`);
  }
  if (!res.ok) throw await httpError(res);

  function parseResponse(data) {
    if (data?.error) throw new ProviderError(502, extractErrorMessage(JSON.stringify(data)));
    const cand = data?.candidates?.[0];
    if (!cand) {
      const block = data?.promptFeedback?.blockReason;
      throw new ProviderError(400, block ? `Prompt blocked by provider: ${block}` : "Provider returned no candidates.");
    }
    const parts = cand.content?.parts || [];
    const thought = parts.filter((p) => p.thought && p.text).map((p) => p.text).join("");
    const answer = parts.filter((p) => !p.thought && p.text).map((p) => p.text).join("");
    const um = data?.usageMetadata;
    return {
      thought,
      answer,
      text: thought && answer ? `<think>${thought}</think>\n\n${answer}` : answer || thought,
      usage: um ? { prompt_tokens: um.promptTokenCount || 0, completion_tokens: um.candidatesTokenCount || 0, total_tokens: (um.promptTokenCount || 0) + (um.candidatesTokenCount || 0) } : null,
      finish_reason: cand.finishReason === "STOP" ? "stop" : (cand.finishReason || "stop").toLowerCase(),
    };
  }

  if (!stream) {
    const data = await res.json();
    const out = parseResponse(data);
    if (out.text && onDelta) onDelta(out.text);
    return { text: out.text, usage: out.usage, finish_reason: out.finish_reason, tool_calls: null, rawModel: remoteId };
  }

  let text = "";
  let thoughtOpen = false;
  let usage = null;
  let finishReason = "stop";
  try {
    for await (const payload of sseData(res, { idleMs: Math.min(35000, timeoutMs || 35000), signal })) {
      if (!payload || payload === "[DONE]") continue;
      let data;
      try {
        data = JSON.parse(payload);
      } catch {
        continue;
      }
      const out = parseResponse(data);
      if (out.thought) {
        if (!thoughtOpen) {
          thoughtOpen = true;
          text += "<think>";
          onDelta?.("<think>");
        }
        text += out.thought;
        onDelta?.(out.thought);
      }
      if (out.answer) {
        if (thoughtOpen) {
          thoughtOpen = false;
          text += "</think>\n\n";
          onDelta?.("</think>\n\n");
        }
        text += out.answer;
        onDelta?.(out.answer);
      }
      if (out.usage) usage = out.usage;
      if (out.finish_reason) finishReason = out.finish_reason;
    }
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    if (signal?.aborted) throw abortError();
    if (e?.name === "AbortError" || e?.name === "TimeoutError") throw new ProviderError(504, "Provider stream timed out.");
    throw new ProviderError(502, `Stream from ${provider.name} failed: ${e.message}`);
  }
  if (thoughtOpen) {
    text += "</think>\n\n";
    onDelta?.("</think>\n\n");
  }
  return { text, usage, finish_reason: finishReason, tool_calls: null, rawModel: remoteId };
}

/* ----------------------------- Chat: dispatch ----------------------------- */

export async function callChat(opts) {
  const { provider, remoteId, messages, stream = false, onDelta, signal } = opts;
  if (provider.type === "demo") {
    const text = demoChatText({ remoteId, messages });
    if (stream && onDelta) {
      await sleep(remoteId === "demo-alpha" ? 40 : remoteId === "demo-beta" ? 90 : 140, signal);
      await streamDemoText(text, onDelta, signal);
    } else {
      await sleep(remoteId === "demo-alpha" ? 55 : remoteId === "demo-beta" ? 120 : 190, signal);
      if (onDelta) onDelta(text);
    }
    const p = Math.max(1, Math.ceil(JSON.stringify(messages ?? []).length / 4));
    const c = Math.max(1, Math.ceil(text.length / 4));
    return { text, usage: { prompt_tokens: p, completion_tokens: c, total_tokens: p + c }, finish_reason: "stop", tool_calls: null, rawModel: remoteId };
  }
  if (provider.type === "google") return googleChat(opts);
  return openAiChat(opts);
}

/* ----------------------------- Images ----------------------------- */

function openAiImageSize(width, height) {
  if (width >= height * 1.2) return "1536x1024";
  if (height >= width * 1.2) return "1024x1536";
  return "1024x1024";
}

export async function callImage({ provider, apiKey, remoteId, prompt, width, height, seed, steps, signal, timeoutMs = 180000, onProgress }) {
  if (provider.type === "demo") {
    const phases = ["Mixing colours", "Composing scene", "Rendering details", "Finishing image"];
    for (let i = 0; i < phases.length; i++) {
      onProgress?.({ step: i + 1, total: phases.length, label: phases[i] });
      await sleep(420 + (i === 2 ? 260 : 0), signal);
    }
    const svg = demoImageSvg({ prompt, width, height, seed: seed ?? 1 });
    return { b64: Buffer.from(svg, "utf8").toString("base64"), mime: "image/svg+xml", ext: "svg" };
  }

  if (provider.type === "nvidia") {
    const base = normalizeBase(provider.imageBaseUrl || "https://ai.api.nvidia.com/v1/genai");
    const url = `${base}/${remoteId}`;
    const schnell = /schnell/i.test(remoteId);
    const requestedSteps = Number(steps) || (schnell ? 4 : 40);
    const body = {
      prompt,
      width: Number(width) || 1024,
      height: Number(height) || 1024,
      seed: Number.isFinite(Number(seed)) ? Number(seed) : Math.floor(Math.random() * 2147483647),
      steps: schnell ? Math.min(4, Math.max(1, requestedSteps)) : Math.min(50, Math.max(10, requestedSteps)),
    };
    if (!schnell) body.cfg_scale = 3.5;
    const headers = { "Content-Type": "application/json", Accept: "application/json" };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    let res;
    try {
      res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: combineSignal(signal, timeoutMs) });
    } catch (e) {
      if (signal?.aborted) throw abortError();
      if (e?.name === "TimeoutError") throw new ProviderError(504, "NVIDIA image generation timed out.");
      throw new ProviderError(502, `Cannot reach NVIDIA image API: ${e.message}`);
    }
    if (!res.ok) throw await httpError(res);
    let data;
    try {
      data = await res.json();
    } catch {
      throw new ProviderError(502, "NVIDIA image API returned a non-JSON response.");
    }
    const artifact = data?.artifacts?.[0];
    if (artifact?.finishReason && !/SUCCESS/i.test(artifact.finishReason)) {
      throw new ProviderError(400, `NVIDIA image was not generated: ${artifact.finishReason}`);
    }
    let b64 = artifact?.base64 || data?.data?.[0]?.b64_json;
    if (!b64) {
      const imageUrl = data?.data?.[0]?.url || data?.image;
      if (imageUrl) return { url: imageUrl };
      throw new ProviderError(502, "NVIDIA response had no image data.");
    }
    if (b64.startsWith("data:")) b64 = b64.slice(b64.indexOf(",") + 1);
    const { mime, ext } = sniffImageMime(b64);
    return { b64, mime, ext };
  }

  if (provider.type === "google") {
    throw new ProviderError(400, "Google image generation is not enabled in this adapter. Use NVIDIA FLUX or an OpenAI-compatible image provider.");
  }

  // OpenAI-compatible /images/generations (OpenAI, OpenRouter, custom gateways).
  const base = normalizeBase(provider.baseUrl);
  const url = `${base}/images/generations`;
  const headers = { "Content-Type": "application/json", Accept: "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const makeBody = (withFormat) => {
    const b = { model: remoteId, prompt, n: 1, size: openAiImageSize(width, height) };
    if (withFormat) b.response_format = "b64_json";
    return b;
  };
  async function request(withFormat) {
    let res;
    try {
      res = await fetch(url, { method: "POST", headers, body: JSON.stringify(makeBody(withFormat)), signal: combineSignal(signal, timeoutMs) });
    } catch (e) {
      if (signal?.aborted) throw abortError();
      if (e?.name === "TimeoutError") throw new ProviderError(504, "Image generation timed out.");
      throw new ProviderError(502, `Cannot reach ${provider.name}: ${e.message}`);
    }
    if (!res.ok) throw await httpError(res);
    return res.json();
  }
  let data;
  try {
    data = await request(true);
  } catch (e) {
    if (e instanceof ProviderError && e.status === 400 && /response_format|b64_json|unsupported/i.test(e.message)) {
      data = await request(false);
    } else throw e;
  }
  const item = data?.data?.[0];
  if (item?.b64_json) {
    let b64 = item.b64_json;
    if (b64.startsWith("data:")) b64 = b64.slice(b64.indexOf(",") + 1);
    const { mime, ext } = sniffImageMime(b64);
    return { b64, mime, ext, revisedPrompt: item.revised_prompt };
  }
  if (item?.url) return { url: item.url, revisedPrompt: item.revised_prompt };
  if (data?.artifacts?.[0]?.base64) {
    const { mime, ext } = sniffImageMime(data.artifacts[0].base64);
    return { b64: data.artifacts[0].base64, mime, ext };
  }
  throw new ProviderError(502, "Image provider returned no image data.");
}

/* ----------------------------- Model discovery & tests ----------------------------- */

export async function fetchUpstreamModels({ provider, apiKey, timeoutMs = 20000 }) {
  if (provider.type === "demo") {
    return (provider.models || []).map((m) => ({ remoteId: m.remoteId, name: m.name || m.remoteId, kind: m.image ? "image" : "chat" }));
  }
  if (provider.type === "firecrawl") return [];
  let base = canonicalProviderBase(provider.type, provider.baseUrl);
  let token = String(apiKey || "").trim();
  if (provider.type === "cloudflare") {
    const cf = resolveCloudflareTarget(base, token);
    if (cf.missingAccountId) {
      throw new ProviderError(400, "Cloudflare Account ID is missing. Enter your 32-character Account ID in Edit provider (or paste ACCOUNT_ID:TOKEN in the key box).");
    }
    const cfUrl = `https://api.cloudflare.com/client/v4/accounts/${cf.accountId}/ai/models/search?per_page=100`;
    const cfHeaders = { Accept: "application/json", ...(cf.token ? { Authorization: `Bearer ${cf.token}` } : {}) };
    let cfRes;
    try {
      cfRes = await fetch(cfUrl, { headers: cfHeaders, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      if (e?.name === "TimeoutError") throw new ProviderError(504, "Cloudflare model list request timed out.");
      throw new ProviderError(502, `Cannot reach Cloudflare Workers AI: ${e.message}`);
    }
    if (!cfRes.ok) throw await httpError(cfRes);
    const cfData = await cfRes.json().catch(() => ({}));
    const list = Array.isArray(cfData?.result) ? cfData.result : [];
    const seenCf = new Set();
    const outCf = [];
    for (const item of list) {
      const id = String(item?.name || "").trim();
      if (!id || seenCf.has(id)) continue;
      const task = String(item?.task?.name || "").toLowerCase();
      if (!/text generation/.test(task) || /guard/.test(id.toLowerCase())) continue;
      seenCf.add(id);
      outCf.push({ remoteId: id, name: id, kind: "chat" });
    }
    return outCf;
  }
  if (!base) throw new ProviderError(400, "Base URL is empty.");
  const headers = { Accept: "application/json" };
  let url = `${base}/models`;
  if (provider.type === "google") {
    url = `${base}/models?pageSize=1000`;
    if (token) headers["x-goog-api-key"] = token;
  } else if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  let res;
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    if (e?.name === "TimeoutError") throw new ProviderError(504, "Model list request timed out.");
    throw new ProviderError(502, `Cannot reach ${provider.name}: ${e.message}`);
  }
  if (!res.ok) throw await httpError(res);
  let data;
  try {
    data = await res.json();
  } catch {
    throw new ProviderError(502, "Provider returned a non-JSON model list.");
  }
  const raw = Array.isArray(data) ? data : data?.data || data?.models || [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    let id = typeof item === "string" ? item : item?.id || item?.name || item?.model;
    if (!id) continue;
    if (provider.type === "google") id = String(id).replace(/^models\//, "");
    if (seen.has(id)) continue;
    seen.add(id);
    const kind = guessKind(id);
    out.push({ remoteId: id, name: (typeof item === "object" && (item.display_name || item.displayName || item.name)) || id, kind });
  }
  if (provider.type === "google") {
    // Only keep models that can generate content.
    const gen = Array.isArray(data?.models) ? data.models.filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes("generateContent")) : null;
    if (gen) {
      const allowed = new Set(gen.map((m) => String(m.name || "").replace(/^models\//, "")));
      return out.filter((m) => allowed.has(m.remoteId));
    }
  }
  return out;
}

/**
 * Test a provider with its keys (in order), using the model list endpoint first
 * and a tiny chat call as a fallback. Returns a compact result for the dashboard.
 */
/**
 * Test a provider with its keys (in order). A working /models list is not
 * enough: a token can list models and still be refused for chat (for example
 * FreeAI 401 "unauthenticated"). So this also sends a tiny real chat request
 * with the first enabled chat model, and reports the real chat error.
 */
export async function testProviderKeys({ provider, keys, timeoutMs = 20000 }) {
  if (provider.type === "demo") {
    return { ok: true, ms: 8, count: (provider.models || []).length, source: "local", keyLabel: "built-in" };
  }
  if (provider.type === "firecrawl") {
    const candidates = (keys || []).slice(0, 3);
    if (!candidates.length) return { ok: false, error: "No Firecrawl API key added yet. Paste your fc-… key, then test again." };
    const base = normalizeBase(provider.baseUrl || "https://api.firecrawl.dev/v2").replace(/\/v1$/, "/v2");
    const errors = [];
    for (const k of candidates) {
      const t0 = Date.now();
      try {
        const res = await fetch(`${base}/scrape`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${k.plain}`,
          },
          body: JSON.stringify({ url: "https://example.com", formats: ["markdown"] }),
          signal: AbortSignal.timeout(Math.min(timeoutMs, 12000)),
        });
        if (!res.ok) throw await httpError(res);
        const data = await res.json();
        if (data?.success === false) throw new ProviderError(400, data?.error || "Firecrawl scrape failed");
        return { ok: true, ms: Date.now() - t0, count: 0, source: "firecrawl-v2", keyLabel: k.label, warning: "Connected for web search & scraping (v2)." };
      } catch (e) {
        errors.push(`key ${k.label}: ${e?.message || "request failed"}`);
      }
    }
    return { ok: false, error: errors[0] || "Firecrawl test failed.", errors };
  }
  const candidates = (keys || []).slice(0, 3);
  if (!candidates.length) return { ok: false, error: "No API key added yet. Add a key, then test again." };
  const now = Date.now();
  const chatModels = (provider.models || [])
    .filter((m) => m.chat && m.enabled !== false && !isNonChatModel(m.remoteId) && (!m.deadUntil || m.deadUntil <= now))
    .sort((a, b) => (heuristicRatings(b).chat || 0) - (heuristicRatings(a).chat || 0))
    .slice(0, 3);
  const deadModels = [];
  const errors = [];
  for (const k of candidates) {
    const t0 = Date.now();
    let list = null;
    let listError = null;
    try {
      list = await fetchUpstreamModels({ provider, apiKey: k.plain, timeoutMs });
    } catch (e) {
      listError = e;
    }
    // A missing /models route is not fatal: try the chat probe directly.
    if (!list && listError && ![404, 405, 400].includes(listError instanceof ProviderError ? listError.status : 0)) {
      errors.push({ label: k.label, message: listError.message, status: listError instanceof ProviderError ? listError.status : 0, chatFailed: false, keyOk: false });
      continue;
    }
    if (chatModels.length) {
      let chatOk = false;
      let lastChatErr = null;
      for (const chatModel of chatModels) {
        try {
          const r = await callChat({ provider, apiKey: k.plain, remoteId: chatModel.remoteId, messages: [{ role: "user", content: "Reply with OK." }], max_tokens: 64, timeoutMs });
          chatOk = true;
          return {
            ok: true,
            ms: Date.now() - t0,
            count: list ? list.length : (provider.models || []).length,
            source: list ? "models+chat" : "chat",
            keyLabel: k.label,
            ...(list ? { models: list } : {}),
            ...(deadModels.length ? { deadModels } : {}),
            chat: { ok: true, model: chatModel.remoteId, reply: truncate(r.text, 40) },
          };
        } catch (e2) {
          lastChatErr = e2;
          const st2 = e2 instanceof ProviderError ? e2.status : 0;
          if (st2 === 404 || /end of life|no longer available|decommissioned|not found for account|does not exist|do not have access/i.test(String(e2?.message || ""))) {
            deadModels.push({ remoteId: chatModel.remoteId, reason: truncate(e2?.message || "unavailable", 140) });
          }
        }
      }
      if (!chatOk) {
        const chatStatus = lastChatErr instanceof ProviderError ? lastChatErr.status : 0;
        // 400/404/422 for every model is a model-selection problem, not a key
        // problem: the key works, so report success with a warning.
        if (list && [400, 404, 422].includes(chatStatus)) {
          return { ok: true, ms: Date.now() - t0, count: list.length, source: "models", keyLabel: k.label, models: list, ...(deadModels.length ? { deadModels } : {}), warning: `Chat probe skipped: ${truncate(lastChatErr?.message || "model unavailable", 160)}`, chat: { ok: false, model: chatModels[0].remoteId, error: truncate(lastChatErr?.message || "failed", 160) } };
        }
        const prefix = list ? `model list works (${list.length} models) but chat failed on ${chatModels[0].remoteId}` : `chat failed on ${chatModels[0].remoteId}`;
        errors.push({ label: k.label, message: `${prefix}: ${lastChatErr?.message || "request failed"}`, status: chatStatus, chatFailed: true, keyOk: !!list });
        continue;
      }
    }
    if (list) {
      return { ok: true, ms: Date.now() - t0, count: list.length, source: "models", keyLabel: k.label, models: list, warning: "No chat model is enabled on this provider, so only the model list was checked." };
    }
    errors.push({ label: k.label, message: (listError || new Error("Provider test failed.")).message, status: listError instanceof ProviderError ? listError.status : 0, chatFailed: false, keyOk: false });
  }
  const first = errors[0];
  const msg = first?.message || "";
  let hint = "";
  if (/YOUR_ACCOUNT_ID|Account ID is missing/i.test(msg)) {
    hint = "Click Edit and enter your 32-character Cloudflare Account ID (or paste ACCOUNT_ID:TOKEN in the key box).";
  } else if (/add usage credits|subscribe|ollama\.com\/plans/i.test(msg) || first?.status === 402) {
    hint = "Your API key is valid, but this account needs usage credits or a paid plan before chat requests will run.";
  } else if (/unauthenticated|connect your agent|invalid[^\n]{0,24}(key|token)|unauthori[sz]ed/i.test(msg)) {
    hint = "The API key was refused. Create a new token in the provider dashboard, paste it here, then test again.";
  }
  return {
    ok: false,
    error: first ? `key ${first.label}: ${first.message}` : "Provider test failed.",
    errors: errors.map((e) => `key ${e.label}: ${e.message}`),
    status: first?.status || 0,
    chatFailed: errors.some((e) => e.chatFailed),
    listFailed: errors.some((e) => !e.keyOk),
    hint,
  };
}
