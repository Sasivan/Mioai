import { flattenContent, normalizeBase, truncate, sleep, abortError } from "./util.mjs";
import { demoChatText, streamDemoText, demoImageSvg } from "./demo.mjs";
import { heuristicRatings, guessVision } from "./ratings.mjs";

export { heuristicRatings, guessVision };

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
    baseUrl: "https://freeai.com/api/v1",
    imageBaseUrl: "",
    needsKey: true,
    keyHint: "fai_…",
    keyUrl: "https://freeai.com/settings/api",
    help: "Create a free token in FreeAI Settings → API. Tokens start with fai_.",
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

/* ----------------------------- Model helpers ----------------------------- */

export function guessKind(remoteId) {
  const id = String(remoteId || "").toLowerCase();
  if (/(flux|stable[-_]?diffusion|sdxl|dall-?e|imagen|qwen-image|ernie-image|klein|phoenix|lucid|kandinsky|playground|image-gen|text-to-image|\.svg)/i.test(id)) return "image";
  return "chat";
}

export function guessReasoning(remoteId) {
  return /(reason|thinking|think|deepseek-r1|\/r1\b|qwq|\bo[134]\b|ultra|nemotron.*reason)/i.test(String(remoteId || ""));
}

export function guessQuality(remoteId, kind = "chat") {
  const id = String(remoteId || "").toLowerCase();
  if (kind === "image") return /flux\.1-dev|flux-?2|flux\.1-ultra|stable-diffusion-3\.5|qwen-image/i.test(id) ? 0.86 : 0.8;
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
    chat: kind !== "image",
    image: kind === "image",
    vision: kind !== "image" && guessVision(remoteId),
    reasoning: guessReasoning(remoteId),
    quality: guessQuality(remoteId, kind),
    enabled: true,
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

async function* sseData(res) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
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
  const base = normalizeBase(provider.baseUrl);
  const url = `${base}/chat/completions`;
  const body = { model: remoteId, messages: cleanMessages(messages), stream: !!stream };
  if (temperature != null) body.temperature = temperature;
  if (max_tokens != null) body.max_tokens = max_tokens;
  if (top_p != null) body.top_p = top_p;
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    if (tool_choice != null) body.tool_choice = tool_choice;
  }
  if (response_format) body.response_format = response_format;

  const headers = { "Content-Type": "application/json", Accept: stream ? "text/event-stream" : "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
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
  if (!stream || ctype.includes("application/json")) {
    let data;
    try {
      data = await res.json();
    } catch {
      throw new ProviderError(502, "Provider returned a non-JSON response.");
    }
    if (data?.error) throw new ProviderError(502, extractErrorMessage(JSON.stringify(data)));
    const msg = data?.choices?.[0]?.message || {};
    let text = partsToText(msg.content);
    if (!text && (msg.reasoning_content || msg.reasoning)) text = String(msg.reasoning_content || msg.reasoning);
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
  let usage = null;
  let finishReason = "stop";
  let rawModel = remoteId;
  const toolAcc = [];

  try {
    for await (const payload of sseData(res)) {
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
      const piece = partsToText(delta.content);
      if (piece) {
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

  const toolCalls = toolAcc.filter(Boolean);
  if (toolCalls.length) {
    toolCalls.forEach((t, i) => {
      if (!t.id) t.id = `call_${i}_${Math.random().toString(36).slice(2, 10)}`;
    });
    finishReason = "tool_calls";
  }
  return { text, usage, finish_reason: finishReason, tool_calls: toolCalls.length ? toolCalls : null, rawModel };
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
  if (max_tokens != null) cfg.maxOutputTokens = max_tokens;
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
    const text = (cand.content?.parts || []).map((p) => p.text || "").join("");
    const um = data?.usageMetadata;
    return {
      text,
      usage: um ? { prompt_tokens: um.promptTokenCount || 0, completion_tokens: um.candidatesTokenCount || 0, total_tokens: (um.promptTokenCount || 0) + (um.candidatesTokenCount || 0) } : null,
      finish_reason: cand.finishReason === "STOP" ? "stop" : (cand.finishReason || "stop").toLowerCase(),
    };
  }

  if (!stream) {
    const data = await res.json();
    const out = parseResponse(data);
    if (out.text && onDelta) onDelta(out.text);
    return { ...out, tool_calls: null, rawModel: remoteId };
  }

  let text = "";
  let usage = null;
  let finishReason = "stop";
  for await (const payload of sseData(res)) {
    if (!payload || payload === "[DONE]") continue;
    let data;
    try {
      data = JSON.parse(payload);
    } catch {
      continue;
    }
    const out = parseResponse(data);
    if (out.text) {
      text += out.text;
      onDelta?.(out.text);
    }
    if (out.usage) usage = out.usage;
    if (out.finish_reason) finishReason = out.finish_reason;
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
  const base = normalizeBase(provider.baseUrl);
  if (!base) throw new ProviderError(400, "Base URL is empty.");
  const headers = { Accept: "application/json" };
  let url = `${base}/models`;
  if (provider.type === "google") {
    url = `${base}/models?pageSize=1000`;
    if (apiKey) headers["x-goog-api-key"] = apiKey;
  } else if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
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
  const candidates = (keys || []).slice(0, 3);
  if (!candidates.length) return { ok: false, error: "No API key added yet. Add a key, then test again." };
  const chatModels = (provider.models || []).filter((m) => m.chat && m.enabled !== false).slice(0, 2);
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
          const r = await callChat({ provider, apiKey: k.plain, remoteId: chatModel.remoteId, messages: [{ role: "user", content: "Reply with OK." }], max_tokens: 8, timeoutMs });
          chatOk = true;
          return {
            ok: true,
            ms: Date.now() - t0,
            count: list ? list.length : (provider.models || []).length,
            source: list ? "models+chat" : "chat",
            keyLabel: k.label,
            ...(list ? { models: list } : {}),
            chat: { ok: true, model: chatModel.remoteId, reply: truncate(r.text, 40) },
          };
        } catch (e2) {
          lastChatErr = e2;
        }
      }
      if (!chatOk) {
        const chatStatus = lastChatErr instanceof ProviderError ? lastChatErr.status : 0;
        // 400/404/422 for every model is a model-selection problem, not a key
        // problem: the key works, so report success with a warning.
        if (list && [400, 404, 422].includes(chatStatus)) {
          return { ok: true, ms: Date.now() - t0, count: list.length, source: "models", keyLabel: k.label, models: list, warning: `Chat probe skipped: ${truncate(lastChatErr?.message || "model unavailable", 160)}`, chat: { ok: false, model: chatModels[0].remoteId, error: truncate(lastChatErr?.message || "failed", 160) } };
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
  return {
    ok: false,
    error: first ? `key ${first.label}: ${first.message}` : "Provider test failed.",
    errors: errors.map((e) => `key ${e.label}: ${e.message}`),
    status: first?.status || 0,
    chatFailed: errors.some((e) => e.chatFailed),
    listFailed: errors.some((e) => !e.keyOk),
    hint: /unauthenticated|connect your agent|invalid[^\n]{0,24}(key|token)|unauthori[sz]ed/i.test(first?.message || "") ? "The API key was refused. Create a new token in the provider dashboard, paste it here, then test again." : "",
  };
}
