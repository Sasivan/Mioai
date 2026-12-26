import crypto from "node:crypto";

export class HttpError extends Error {
  constructor(status, message, code = "error", details = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function uid(prefix = "id") {
  return `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
}

export function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(abortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function abortError() {
  const e = new Error("Request aborted");
  e.name = "AbortError";
  return e;
}

export function maskKey(key) {
  const s = String(key || "");
  if (s.length <= 8) return "••••" + s.slice(-2);
  return s.slice(0, 6) + "…" + s.slice(-4);
}

export function truncate(text, max = 400) {
  const s = String(text ?? "");
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

export function normalizeBase(url) {
  let u = String(url || "").trim().replace(/\/+$/, "");
  if (u.endsWith("/chat/completions")) u = u.slice(0, -"/chat/completions".length);
  return u;
}

export function estimateTokens(text) {
  return Math.max(1, Math.ceil(String(text ?? "").length / 4));
}

export function flattenContent(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part?.type === "text") return part.text || "";
        if (part?.type === "input_text") return part.text || "";
        if (part?.type === "image_url") return "[image]";
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (content == null) return "";
  return JSON.stringify(content);
}

export function messagesToText(messages = []) {
  return messages
    .map((m) => `${m.role || "user"}: ${flattenContent(m.content)}`)
    .join("\n");
}

export function readBody(req, limit = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, "Request body is too large.", "payload_too_large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export async function readJson(req) {
  const raw = await readBody(req);
  if (!raw.trim()) return {};
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") throw new Error("not an object");
    return data;
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.", "invalid_json");
  }
}

export function jsonResponse(res, status, data, headers = {}) {
  const text = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(text),
    ...headers,
  });
  res.end(text);
}

export function openSse(res, headers = {}) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
    ...headers,
  });
  res.flushHeaders?.();
  let closed = false;
  res.on("close", () => {
    closed = true;
  });
  return {
    get closed() {
      return closed;
    },
    send(data) {
      if (closed || res.writableEnded) return;
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    },
    comment(text = "keep-alive") {
      if (closed || res.writableEnded) return;
      res.write(`: ${text}\n\n`);
    },
    end() {
      if (!res.writableEnded) res.end();
    },
  };
}

export function randomKey(prefix = "fr_") {
  return prefix + crypto.randomBytes(24).toString("hex");
}

export function shortTime(ts) {
  const d = new Date(ts);
  return d.toTimeString().slice(0, 8);
}
