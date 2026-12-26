/* ============================================================
   Website access for chat. When the user's latest message holds
   links, fetch the page text (and image bytes for image links)
   and attach it to that message, so any model can answer from the
   real page content. Image links become image parts for vision
   models. No dependencies.
   ============================================================ */

import { flattenContent } from "./util.mjs";

const MAX_URLS = 3;
const MAX_PAGE_CHARS = 4500;
const MAX_TEXT_BYTES = 1_200_000;
const MAX_IMAGE_BYTES = 4_000_000;
const FETCH_TIMEOUT_MS = 12000;

export function findUrls(text) {
  const raw = String(text || "").match(/https?:\/\/[^\s<>"'`]+/gi) || [];
  const out = [];
  for (let u of raw) {
    u = u.replace(/[.,;:!?)\]]+$/g, "");
    if (!/^https?:\/\//i.test(u)) continue;
    if (out.includes(u)) continue;
    out.push(u);
    if (out.length >= MAX_URLS) break;
  }
  return out;
}

function decodeEntities(s) {
  return String(s)
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      const n = parseInt(h, 16);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " ";
    })
    .replace(/&#(\d+);/g, (_, d) => {
      const n = Number(d);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " ";
    });
}

function absoluteUrl(u, base) {
  try {
    return new URL(u, base).toString();
  } catch {
    return "";
  }
}

function metaContent(html, names) {
  for (const name of names) {
    const re = new RegExp(`<meta[^>]+(?:name|property)\\s*=\\s*["']${name}["'][^>]*>`, "i");
    const tag = html.match(re)?.[0] || "";
    const c = tag.match(/content\\s*=\\s*["']([^"']*)["']/i);
    if (c && c[1].trim()) return decodeEntities(c[1].trim());
  }
  return "";
}

/** Readable text from an HTML page: title, description, body text, image links. */
export function htmlToText(html, baseUrl = "") {
  let s = String(html || "");
  const title = decodeEntities((s.match(/<title[^>]*>([\s\S]{1,300}?)<\/title>/i) || [])[1] || "").replace(/\s+/g, " ").trim();
  const description = metaContent(s, ["description", "og:description", "twitter:description"]);
  const ogImage = metaContent(s, ["og:image", "twitter:image"]);

  // Collect image links before the tags are removed.
  const images = [];
  const pushImg = (u, alt = "") => {
    const abs = absoluteUrl(u, baseUrl);
    if (!abs || !/^https?:\/\//i.test(abs) || images.some((im) => im.url === abs)) return;
    if (images.length < 6) images.push({ url: abs, alt: String(alt || "").slice(0, 100) });
  };
  if (ogImage) pushImg(ogImage);
  let im;
  const imgRe = /<img\b[^>]*>/gi;
  while ((im = imgRe.exec(s)) !== null) {
    const tag = im[0];
    const src = (tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
    const alt = (tag.match(/\balt\s*=\s*["']([^"']*)["']/i) || [])[1] || "";
    if (src) pushImg(src, alt);
  }

  s = s
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|canvas|template|head)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|section|article|main|header|footer|li|tr|h[1-6]|blockquote|pre)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);
  const lines = s
    .split("\n")
    .map((ln) => ln.replace(/[ \t\f\v\u00a0]+/g, " ").trim())
    .filter(Boolean);
  // Drop repeated empty lines, keep the order.
  let text = lines.join("\n");
  if (text.length > MAX_PAGE_CHARS) text = text.slice(0, MAX_PAGE_CHARS).replace(/\s+\S*$/, "") + " …";
  return { title, description, text, images };
}

/** Fetch one URL: readable page text and image links, or image bytes. */
export async function readPage(url, { signal } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  const sig = signal ? AbortSignal.any([signal, ctrl.signal]) : ctrl.signal;
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: sig,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; FusionRelay/1.0; +http://localhost)",
        Accept: "text/html,application/xhtml+xml,application/json,text/plain;q=0.9,image/*;q=0.8,*/*;q=0.5",
        "Accept-Language": "en-US,en;q=0.8",
      },
    });
    if (!res.ok) return { url, error: `HTTP ${res.status}` };
    const type = (res.headers.get("content-type") || "").toLowerCase().split(";")[0].trim();
    const declared = Number(res.headers.get("content-length") || 0);
    const isImage = type.startsWith("image/");
    if (declared && declared > (isImage ? MAX_IMAGE_BYTES : MAX_TEXT_BYTES)) return { url, error: "the file is too large to read" };
    const buf = Buffer.from(await res.arrayBuffer());
    if (isImage) {
      if (buf.length > MAX_IMAGE_BYTES) return { url, error: "the image is too large to read" };
      const mime = type || "image/png";
      return { url, image: { url, mime, dataUrl: `data:${mime};base64,${buf.toString("base64")}` } };
    }
    const raw = buf.subarray(0, MAX_TEXT_BYTES).toString("utf8");
    const finalUrl = res.url || url;
    if (type.includes("html") || /^\s*<!doctype html|^\s*<html[\s>]/i.test(raw)) {
      const page = htmlToText(raw, finalUrl);
      return { url, finalUrl, title: page.title, description: page.description, text: page.text, pageImages: page.images };
    }
    return { url, finalUrl, text: raw.slice(0, MAX_PAGE_CHARS).trim(), pageImages: [] };
  } catch (e) {
    if (signal?.aborted) throw e;
    const msg = e?.name === "AbortError" ? "the site took too long to answer" : String(e?.message || "could not connect");
    return { url, error: msg.slice(0, 160) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch links in the latest user message and add the content to that
 * message. Returns null when the message has no link.
 * { messages, info: { urls, pages, images, errors } }
 */
export async function withWebContext(messages, { signal } = {}) {
  const list = Array.isArray(messages) ? messages.map((m) => ({ ...m })) : [];
  let lastUserIdx = -1;
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i]?.role === "user") {
      lastUserIdx = i;
      break;
    }
  }
  if (lastUserIdx < 0) return null;
  const text = flattenContent(list[lastUserIdx].content);
  const urls = findUrls(text);
  if (!urls.length) return null;

  const results = await Promise.all(
    urls.map((u) =>
      readPage(u, { signal }).catch((e) => {
        if (signal?.aborted) throw e;
        return { url: u, error: String(e?.message || "fetch failed").slice(0, 160) };
      }),
    ),
  );

  const blocks = [];
  const images = [];
  let pages = 0;
  const errors = [];
  for (const r of results) {
    if (r.image) {
      images.push(r.image);
      blocks.push(`Image link: ${r.url}\nThe image is attached to this message. Look at it and answer from what you see.`);
      continue;
    }
    if (r.error) {
      errors.push(`${r.url}: ${r.error}`);
      blocks.push(`Link: ${r.url}\nCould not read this link (${r.error}). Say so if the answer needs it.`);
      continue;
    }
    pages++;
    const head = [`Link: ${r.url}`];
    if (r.finalUrl && r.finalUrl !== r.url) head.push(`Final URL: ${r.finalUrl}`);
    if (r.title) head.push(`Title: ${r.title}`);
    if (r.description) head.push(`Description: ${r.description}`);
    const shown = (r.text || "").slice(0, MAX_PAGE_CHARS);
    head.push(`Page text:\n${shown || "(no readable text on this page)"}`);
    if (r.pageImages?.length) {
      head.push("Images on this page (image links the user can ask about):\n" + r.pageImages.map((im) => `- ${im.url}${im.alt ? ` (${im.alt})` : ""}`).join("\n"));
    }
    blocks.push(head.join("\n"));
  }

  const note =
    `\n\n--- Website content fetched by FusionRelay (${new Date().toISOString().slice(0, 10)}) ---\n` +
    blocks.join("\n\n") +
    `\n--- End of fetched content. Answer the user's question above. Use facts from this content and cite the link when it helps. ---`;

  let content;
  if (images.length) {
    const parts = [{ type: "text", text: text + note }];
    for (const img of images) parts.push({ type: "image_url", image_url: { url: img.dataUrl } });
    content = parts;
  } else {
    content = text + note;
  }
  list[lastUserIdx] = { ...list[lastUserIdx], content };

  return {
    messages: list,
    info: {
      urls,
      pages,
      images: images.map((im) => im.url),
      imageCount: images.length,
      errors,
    },
  };
}
