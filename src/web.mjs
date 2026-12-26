/* ============================================================
   Website access, scraping & headless browser extraction.
   Primary headless engine: Blood Browser (context-dot-dev/blood-browser)
   when the local binary is installed at ./data/bin/blood-browser.
   Static scraper fallback: fetch + Cheerio + @mozilla/readability
   + Turndown (clean HTML-to-Markdown).
   ============================================================ */

import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { parseHTML } from "linkedom";
import { Readability } from "@mozilla/readability";
import * as cheerio from "cheerio";
import TurndownService from "turndown";
import { flattenContent } from "./util.mjs";

const execFileAsync = promisify(execFile);
const BLOOD_BIN = path.resolve(process.cwd(), "data/bin/blood-browser");
const MAX_URLS = 3;
const MAX_PAGE_CHARS = 4200;
const MAX_TEXT_BYTES = 1_500_000;
const MAX_IMAGE_BYTES = 4_000_000;
const FETCH_TIMEOUT_MS = 4500;
const BLOOD_TIMEOUT_MS = 5500;

const turndown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" });
turndown.remove(["script", "style", "noscript", "svg", "iframe", "canvas"]);

export function hasBloodBrowser() {
  try {
    return fs.existsSync(BLOOD_BIN);
  } catch {
    return false;
  }
}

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

function absoluteUrl(u, base) {
  try {
    return new URL(u, base).toString();
  } catch {
    return "";
  }
}

function clipText(s, max = MAX_PAGE_CHARS) {
  const clean = String(s || "")
    .replace(/【[^】]*】/g, "")
    .split("\n")
    .map((ln) => ln.replace(/[ \t\f\v\u00a0]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  return clean.length > max ? clean.slice(0, max).replace(/\s+\S*$/, "") + " …" : clean;
}

/** Run Blood Browser CLI safely (no shell injection). */
export async function bloodBrowse(url, mode = "markdown", { timeoutMs = BLOOD_TIMEOUT_MS } = {}) {
  if (!hasBloodBrowser() || !/^https?:\/\//i.test(String(url || ""))) return null;
  const allowed = ["markdown", "text", "html", "links", "metadata", "tables"];
  const cmd = allowed.includes(mode) ? mode : "markdown";
  try {
    const { stdout } = await execFileAsync(BLOOD_BIN, [cmd, url], {
      timeout: timeoutMs,
      maxBuffer: 2_500_000,
    });
    const out = String(stdout || "").trim();
    return out || null;
  } catch {
    return null;
  }
}

/** Extract clean readable text/markdown, metadata, and images via Cheerio + Readability + Turndown. */
export function htmlToText(html, baseUrl = "") {
  const raw = String(html || "");
  let title = "";
  let description = "";
  let text = "";
  const images = [];

  try {
    const $ = cheerio.load(raw);
    title = ($("title").first().text() || "").replace(/\s+/g, " ").trim();
    description =
      $('meta[name="description"]').attr("content")?.trim() ||
      $('meta[property="og:description"]').attr("content")?.trim() ||
      $('meta[name="twitter:description"]').attr("content")?.trim() ||
      "";
    const ogImage = $('meta[property="og:image"]').attr("content")?.trim() || $('meta[name="twitter:image"]').attr("content")?.trim();
    const pushImg = (u, alt = "") => {
      const abs = absoluteUrl(u, baseUrl);
      if (!abs || !/^https?:\/\//i.test(abs) || images.some((im) => im.url === abs)) return;
      if (images.length < 6) images.push({ url: abs, alt: String(alt || "").slice(0, 100) });
    };
    if (ogImage) pushImg(ogImage);
    $("img").each((_, el) => {
      if (images.length >= 6) return false;
      const src = $(el).attr("src") || $(el).attr("data-src") || "";
      if (src) pushImg(src, $(el).attr("alt") || "");
    });

    // Try Mozilla Readability first on cleaned DOM for crisp main-article extraction.
    try {
      const { document } = parseHTML(raw);
      for (const el of document.querySelectorAll("script,style,noscript,svg,canvas,template,iframe")) el.remove();
      const article = new Readability(document.cloneNode(true), { charThreshold: 120 }).parse();
      if (article?.textContent && article.textContent.trim().length >= 120) {
        if (article.title && !title) title = article.title.trim();
        if (article.excerpt && !description) description = article.excerpt.trim();
        text = clipText(article.textContent, MAX_PAGE_CHARS);
      }
    } catch {}

    // Cheerio + Turndown fallback for tables, schedules, wikis, cards, and non-article pages.
    if (!text || text.length < 160) {
      $("script,style,noscript,svg,canvas,template,iframe,nav,footer,header").remove();
      const mainHtml = $("main, article, [role='main'], #content, .content").first().html() || $("body").html() || "";
      let md = "";
      try {
        md = turndown.turndown(mainHtml);
      } catch {
        md = $("body").text();
      }
      const fallbackText = clipText(md || $("body").text(), MAX_PAGE_CHARS);
      if (fallbackText.length > text.length) text = fallbackText;
    }
  } catch {
    text = clipText(raw.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "), MAX_PAGE_CHARS);
  }

  return { title, description, text, images };
}

/** Optional Firecrawl v2 /scrape call when the user configured a Firecrawl API key. */
export async function firecrawlScrape(url, { apiKey, baseUrl = "https://api.firecrawl.dev/v2", signal, timeoutMs = 6000 } = {}) {
  const key = String(apiKey || process.env.FIRECRAWL_API_KEY || "").trim();
  if (!key || !/^https?:\/\//i.test(String(url || ""))) return null;
  const base = String(baseUrl || "https://api.firecrawl.dev/v2").replace(/\/+$/, "").replace(/\/v1$/, "/v2");
  try {
    const sig = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
    const res = await fetch(`${base}/scrape`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ url, formats: ["markdown"] }),
      signal: sig,
    });
    if (!res.ok) return null;
    const j = await res.json();
    const md = j?.data?.markdown || "";
    if (!md || md.length < 40) return null;
    const meta = j?.data?.metadata || {};
    const ogImg = meta.ogImage || meta["og:image"] || "";
    return {
      url,
      finalUrl: meta.sourceURL || url,
      title: String(meta.title || "").slice(0, 160),
      description: String(meta.description || "").slice(0, 280),
      text: clipText(md, MAX_PAGE_CHARS),
      pageImages: ogImg && /^https?:\/\//i.test(ogImg) ? [{ url: ogImg, alt: String(meta.title || "").slice(0, 90) }] : [],
      engine: "firecrawl-v2",
    };
  } catch {
    return null;
  }
}

/**
 * Fetch one URL: uses Firecrawl v2 when configured, then fast HTTP + Readability/Cheerio/Turndown,
 * and falls back to Blood Browser headless rendering for JS-heavy or blocked pages.
 */
export async function readPage(url, { signal, preferBrowser = false, firecrawl = null } = {}) {
  if (firecrawl?.apiKey || process.env.FIRECRAWL_API_KEY) {
    const fc = await firecrawlScrape(url, { apiKey: firecrawl?.apiKey, baseUrl: firecrawl?.baseUrl, signal });
    if (fc) return fc;
  }
  if (preferBrowser && hasBloodBrowser()) {
    const md = await bloodBrowse(url, "markdown");
    if (md && md.length > 100) {
      return { url, finalUrl: url, title: "", description: "", text: clipText(md, MAX_PAGE_CHARS), pageImages: [], engine: "blood-browser" };
    }
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  const sig = signal ? AbortSignal.any([signal, ctrl.signal]) : ctrl.signal;
  let httpRes = null;
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: sig,
      headers: {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/json,text/plain;q=0.9,image/*;q=0.8,*/*;q=0.5",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
    if (res.ok) {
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
        httpRes = { url, finalUrl, title: page.title, description: page.description, text: page.text, pageImages: page.images, engine: "readability+cheerio" };
      } else {
        httpRes = { url, finalUrl, text: raw.slice(0, MAX_PAGE_CHARS).trim(), pageImages: [], engine: "http" };
      }
    }
  } catch (e) {
    if (signal?.aborted) throw e;
  } finally {
    clearTimeout(timer);
  }

  // If static fetch failed or returned sparse SPA shell, render with Blood Browser.
  if ((!httpRes || (httpRes.text || "").length < 180) && hasBloodBrowser()) {
    const md = await bloodBrowse(url, "markdown");
    if (md && md.length > (httpRes?.text?.length || 0)) {
      return {
        url,
        finalUrl: httpRes?.finalUrl || url,
        title: httpRes?.title || "",
        description: httpRes?.description || "",
        text: clipText(md, MAX_PAGE_CHARS),
        pageImages: httpRes?.pageImages || [],
        engine: "blood-browser",
      };
    }
  }

  if (httpRes) return httpRes;
  return { url, error: "could not fetch or render this page" };
}

/**
 * Fetch links in the latest user message and attach their content.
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
    if (r.engine) head.push(`Reader: ${r.engine}`);
    if (r.finalUrl && r.finalUrl !== r.url) head.push(`Final URL: ${r.finalUrl}`);
    if (r.title) head.push(`Title: ${r.title}`);
    if (r.description) head.push(`Description: ${r.description}`);
    const shown = (r.text || "").slice(0, MAX_PAGE_CHARS);
    head.push(`Page text:\n${shown || "(no readable text on this page)"}`);
    if (r.pageImages?.length) {
      head.push("Images on this page:\n" + r.pageImages.map((im) => `- ${im.url}${im.alt ? ` (${im.alt})` : ""}`).join("\n"));
    }
    blocks.push(head.join("\n"));
  }

  const note =
    `\n\n--- Website content fetched by FusionRelay (${new Date().toISOString().slice(0, 10)}) ---\n` +
    blocks.join("\n\n") +
    `\n--- End of fetched content. Answer using facts from this content and cite links inline. ---`;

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
