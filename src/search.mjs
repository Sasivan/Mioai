/* ============================================================
   Web Search powered by open-source tools:
   - SearXNG JSON API (when SEARXNG_URL is set)
   - Bing RSS XML feed parsed via Cheerio (fast, reliable, unblocked)
   - duck-duck-scrape (github.com/Snazzah/duck-duck-scrape)
   - Bing HTML scrape fallback
   - GitHub Repo Search API (open-source / library queries)
   - Hacker News Algolia API & Wikipedia API fallbacks
   Top result pages are extracted with Blood Browser / Readability / Cheerio.
   ============================================================ */

import * as cheerio from "cheerio";
import { search as ddgSearch, SafeSearchType } from "duck-duck-scrape";
import { readPage } from "./web.mjs";

const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const SEARCH_TIMEOUT_MS = 6500;
const MAX_QUERIES = 3;
const MAX_RESULTS = 6;
const MAX_PAGES = 2;
const MAX_PAGE_CHARS = 2000;
const MAX_IMAGES = 6;

const QUERY_SYNONYMS = [
  [/\bwuwa\b/gi, "Wuthering Waves"],
  [/\bgi\b/gi, "Genshin Impact"],
  [/\bhsr\b/gi, "Honkai Star Rail"],
  [/\bzzz\b/gi, "Zenless Zone Zero"],
  [/\bfgo\b/gi, "Fate Grand Order"],
  [/\baoi\b/gi, "AOI"],
  [/\bmcp\b/gi, "Model Context Protocol"],
];

function expandQuery(q) {
  let out = String(q || "").trim();
  for (const [re, full] of QUERY_SYNONYMS) {
    if (re.test(out) && !out.toLowerCase().includes(full.toLowerCase())) {
      out = out.replace(re, full);
    }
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

function stripTags(s) {
  return decodeEntities(String(s || "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function short(s, n = 120) {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
}

function domainOf(u) {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function unwrapDuckDuckGo(href) {
  const h = String(href || "");
  const raw = h.startsWith("//") ? "https:" + h : h;
  try {
    const u = new URL(raw);
    const target = u.searchParams.get("uddg");
    if (target) return decodeURIComponent(target);
    return raw;
  } catch {
    return h;
  }
}

export function unwrapBing(href) {
  const h = String(href || "");
  try {
    const u = new URL(h);
    const direct = u.searchParams.get("url");
    if (direct && /^https?:\/\//i.test(direct)) return direct;
    const p = u.searchParams.get("u");
    if (p && /^a1/i.test(p)) {
      const b64 = p.slice(2).replace(/-/g, "+").replace(/_/g, "/");
      const out = Buffer.from(b64, "base64").toString("utf8");
      if (/^https?:\/\//i.test(out)) return out;
    }
    return h;
  } catch {
    return h;
  }
}

function okUrl(u) {
  return /^https?:\/\//i.test(u) && !/^https?:\/\/(www\.)?(bing|duckduckgo)\.com\/ck\//i.test(u);
}

/** Parse DuckDuckGo HTML results (exported for compatibility/tests). */
export function parseDuckDuckGo(html, limit = MAX_RESULTS) {
  const out = [];
  const seen = new Set();
  const blocks = String(html || "").split(/<div class="result results_links/).slice(1);
  for (const block of blocks) {
    const a = block.match(/<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    const url = unwrapDuckDuckGo(decodeEntities(a[1]));
    if (!okUrl(url) || seen.has(url)) continue;
    const title = stripTags(a[2]);
    if (!title) continue;
    const sn = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/);
    seen.add(url);
    out.push({ title: short(title, 160), url, snippet: short(stripTags(sn?.[1] || ""), 320) });
    if (out.length >= limit) break;
  }
  return out;
}

/** Parse Bing RSS XML results using Cheerio. */
export function parseBingRss(xml, limit = MAX_RESULTS) {
  const out = [];
  const seen = new Set();
  const $ = cheerio.load(String(xml || ""), { xmlMode: true });
  $("item").each((_, el) => {
    if (out.length >= limit) return false;
    const url = unwrapBing($(el).find("link").first().text().trim());
    if (!okUrl(url) || seen.has(url)) return;
    const title = stripTags($(el).find("title").first().text());
    if (!title) return;
    const snippet = stripTags($(el).find("description").first().text());
    const pubDate = $(el).find("pubDate").first().text().trim();
    seen.add(url);
    out.push({ title: short(title, 160), url, snippet: short(snippet, 320), ...(pubDate ? { date: pubDate } : {}) });
  });
  return out;
}

/** Parse Bing result HTML. */
export function parseBing(html, limit = MAX_RESULTS) {
  const out = [];
  const seen = new Set();
  const blocks = String(html || "").split(/<li class="b_algo"/i).slice(1);
  for (const block of blocks) {
    const a = block.match(/<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!a) continue;
    const url = unwrapBing(decodeEntities(a[1]));
    if (!okUrl(url) || seen.has(url)) continue;
    const title = stripTags(a[2]);
    if (!title) continue;
    const p = block.match(/<p[^>]*class="[^"]*b_lineclamp[^"]*"[^>]*>([\s\S]*?)<\/p>/i) || block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    seen.add(url);
    out.push({ title: short(title, 160), url, snippet: short(stripTags(p?.[1] || ""), 320) });
    if (out.length >= limit) break;
  }
  return out;
}

/** Parse the Wikipedia search API JSON. */
export function parseWikipedia(json, limit = MAX_RESULTS) {
  const list = json?.query?.search;
  if (!Array.isArray(list)) return [];
  return list.slice(0, limit).map((r) => ({
    title: short(stripTags(r.title || ""), 160),
    url: "https://en.wikipedia.org/wiki/" + encodeURIComponent(String(r.title || "").replace(/ /g, "_")),
    snippet: short(stripTags(r.snippet || ""), 320),
  }));
}

/** Parse SearXNG JSON results. */
export function parseSearxng(json, limit = MAX_RESULTS) {
  const list = json?.results;
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const r of list) {
    const url = String(r?.url || "").trim();
    if (!okUrl(url) || seen.has(url)) continue;
    seen.add(url);
    out.push({
      title: short(stripTags(r.title || url), 160),
      url,
      snippet: short(stripTags(r.content || ""), 320),
    });
    if (out.length >= limit) break;
  }
  return out;
}

function combinedSignal(signal) {
  const timeout = AbortSignal.timeout(SEARCH_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

const ENGINES = [
  {
    id: "searxng",
    label: "SearXNG",
    enabled: () => !!String(process.env.SEARXNG_URL || "").trim(),
    async run(query, signal, limit) {
      const base = String(process.env.SEARXNG_URL || "").replace(/\/+$/, "");
      const res = await fetch(`${base}/search?q=${encodeURIComponent(query)}&format=json`, {
        headers: { Accept: "application/json", "User-Agent": "FusionRelay/1.0" },
        signal,
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return parseSearxng(await res.json(), limit);
    },
  },
  {
    id: "ddg-html",
    label: "DuckDuckGo",
    async run(query, signal, limit) {
      const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
        headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.9" },
        signal,
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const html = await res.text();
      const $ = cheerio.load(html);
      const out = [];
      const seen = new Set();
      $(".result").each((_, el) => {
        if (out.length >= limit) return false;
        const a = $(el).find("a.result__a").first();
        const href = a.attr("href") || "";
        const url = unwrapDuckDuckGo(href);
        if (!okUrl(url) || seen.has(url)) return;
        const title = a.text().replace(/\s+/g, " ").trim();
        if (!title) return;
        const snippet = $(el).find(".result__snippet").first().text().replace(/\s+/g, " ").trim();
        seen.add(url);
        out.push({ title: short(title, 160), url, snippet: short(snippet, 320) });
      });
      if (out.length) return out;
      return parseDuckDuckGo(html, limit);
    },
  },
  {
    id: "bing-news-rss",
    label: "Bing News",
    async run(query, signal, limit) {
      const res = await fetch(`https://www.bing.com/news/search?format=rss&q=${encodeURIComponent(query)}&setlang=en`, {
        headers: { "User-Agent": UA, Accept: "application/rss+xml,application/xml,text/xml;q=0.9,*/*;q=0.8", "Accept-Language": "en-US,en;q=0.9" },
        signal,
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return parseBingRss(await res.text(), limit);
    },
  },
  {
    id: "duck-duck-scrape",
    label: "DuckDuckGo",
    async run(query, _signal, limit) {
      const r = await ddgSearch(query, { safeSearch: SafeSearchType.MODERATE });
      const items = Array.isArray(r?.results) ? r.results : [];
      return items
        .map((it) => ({
          title: short(stripTags(it.title || it.url || ""), 160),
          url: String(it.url || "").trim(),
          snippet: short(stripTags(it.description || it.rawDescription || ""), 320),
        }))
        .filter((it) => okUrl(it.url))
        .slice(0, limit);
    },
  },
  {
    id: "bing-rss",
    label: "Bing",
    async run(query, signal, limit) {
      const res = await fetch(`https://www.bing.com/search?format=rss&q=${encodeURIComponent(query)}&setlang=en&mkt=en-US`, {
        headers: { "User-Agent": UA, Accept: "application/rss+xml,application/xml,text/xml;q=0.9,*/*;q=0.8", "Accept-Language": "en-US,en;q=0.9" },
        signal,
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return parseBingRss(await res.text(), limit);
    },
  },
  {
    id: "bing",
    label: "Bing HTML",
    async run(query, signal, limit) {
      const res = await fetch("https://www.bing.com/search?q=" + encodeURIComponent(query) + "&setlang=en&count=10", {
        headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.9" },
        signal,
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return parseBing(await res.text(), limit);
    },
  },
  {
    id: "github",
    label: "GitHub",
    fallback: true,
    match: (q) => /\b(github|open[- ]source|repo|library|package|sdk|framework|npm|cli|tool|agent|browser|scraper|memory)\b/i.test(q),
    async run(query, signal, limit) {
      const clean = query.replace(/\b(github|open[- ]source|repo|best)\b/gi, "").replace(/\s+/g, " ").trim() || query;
      const res = await fetch(
        `https://api.github.com/search/repositories?q=${encodeURIComponent(clean)}&sort=stars&order=desc&per_page=${Math.min(limit, 6)}`,
        { headers: { Accept: "application/vnd.github+json", "User-Agent": "FusionRelay/1.0" }, signal },
      );
      if (!res.ok) throw new Error("HTTP " + res.status);
      const json = await res.json();
      return (json.items || []).slice(0, limit).map((repo) => ({
        title: short(`${repo.full_name} (${repo.stargazers_count || 0} stars)`, 160),
        url: repo.html_url,
        snippet: short(repo.description || `Language: ${repo.language || "—"}`, 320),
      }));
    },
  },
  {
    id: "hn",
    label: "Hacker News",
    fallback: true,
    async run(query, signal, limit) {
      const res = await fetch(
        `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&hitsPerPage=${Math.min(limit, 6)}`,
        { headers: { Accept: "application/json", "User-Agent": "FusionRelay/1.0" }, signal },
      );
      if (!res.ok) throw new Error("HTTP " + res.status);
      const json = await res.json();
      return (json.hits || [])
        .map((h) => ({
          title: short(stripTags(h.title || h.story_title || ""), 160),
          url: h.url || (h.objectID ? `https://news.ycombinator.com/item?id=${h.objectID}` : ""),
          snippet: short(stripTags(h.story_text || h.comment_text || `${h.points || 0} points · ${h.num_comments || 0} comments`), 320),
        }))
        .filter((h) => h.title && okUrl(h.url))
        .slice(0, limit);
    },
  },
  {
    id: "wikipedia",
    label: "Wikipedia",
    fallback: true,
    async run(query, signal, limit) {
      const res = await fetch(
        "https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=" + limit + "&srsearch=" + encodeURIComponent(query),
        { headers: { "User-Agent": "FusionRelay/1.0 (local dashboard)", Accept: "application/json" }, signal },
      );
      if (!res.ok) throw new Error("HTTP " + res.status);
      return parseWikipedia(await res.json(), limit);
    },
  },
];

const STOP_WORDS = new Set(
  "the and for with that this from what which who when where why how is are was were does do did of in on to a an it its right now current currently latest new news today please tell about give show find search google web online internet best top more most can you your me my i will would should could have has had than then there their they them use using into over under after before next".split(" "),
);

function queryKeywords(query) {
  const words = String(query || "")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-z0-9+#.\s-]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[.-]+|[.-]+$/g, ""))
    .filter((w) => (w.length >= 3 || /^\d{2,}$/.test(w)) && !STOP_WORDS.has(w));
  return [...new Set(words)];
}

export function resultsMatchQuery(results, query) {
  const kws = queryKeywords(expandQuery(query));
  if (!kws.length) return true;
  const text = (results || [])
    .slice(0, 6)
    .map((r) => `${r.title || ""} ${r.snippet || ""} ${r.url || ""}`)
    .join(" ")
    .toLowerCase();
  // Match if ANY meaningful keyword hits (handles abbreviations & synonym expansions cleanly).
  return kws.some((k) => text.includes(k));
}

export function condensedQuery(query) {
  const raw = String(query || "").replace(/[?!]+/g, " ").replace(/\s+/g, " ").trim();
  const words = raw
    .split(" ")
    .map((w) => w.replace(/^[,;:.]+|[,;:.]+$/g, ""))
    .filter((w) => w && !/^(what|which|who|whom|when|where|why|how|is|are|was|were|do|does|did|the|a|an|of|for|to|in|on|at|by|please|me|my|i|can|could|would|you|your|right|now)$/i.test(w));
  if (!words.length) return raw;
  const score = (w) =>
    (/[A-Z]/.test(w.slice(1)) || /[.\d]/.test(w) ? 3 : 0) + (/^[A-Za-z]/.test(w) ? 1 : 0) + (w.length <= 2 ? -3 : 0) + (/\.(js|py|com|org|net|io|ai|gov|edu)$/i.test(w) ? 3 : 0);
  return words
    .map((w, i) => ({ w, i, s: score(w) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.w)
    .join(" ");
}

/** Optional Firecrawl v2 /search call (web + clean images) when the user added a Firecrawl API key. */
async function firecrawlSearch(query, { apiKey, baseUrl = "https://api.firecrawl.dev/v2", signal, limit = MAX_RESULTS, includeImages = false } = {}) {
  const key = String(apiKey || process.env.FIRECRAWL_API_KEY || "").trim();
  if (!key) return { results: [], images: [] };
  const base = String(baseUrl || "https://api.firecrawl.dev/v2").replace(/\/+$/, "").replace(/\/v1$/, "/v2");
  const body = { query, limit: Math.min(limit, 8) };
  if (includeImages) body.sources = ["web", "images"];
  const res = await fetch(`${base}/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const j = await res.json();
  const list = Array.isArray(j?.data?.web) ? j.data.web : Array.isArray(j?.data) ? j.data : [];
  const results = list
    .map((it) => ({
      title: short(stripTags(it.title || it.url || ""), 160),
      url: String(it.url || "").trim(),
      snippet: short(stripTags(it.description || it.markdown || ""), 420),
    }))
    .filter((it) => okUrl(it.url))
    .slice(0, limit);
  const rawImgs = Array.isArray(j?.data?.images) ? j.data.images : [];
  const images = rawImgs
    .map((it) => {
      const imgUrl = String(it.imageUrl || it.image || it.url || "").trim();
      const srcUrl = String(it.url || it.sourceUrl || "").trim();
      const alt = short(stripTags(it.title || it.alt || ""), 90);
      return {
        url: imgUrl,
        thumb: imgUrl,
        alt: alt || short(query, 90),
        sourceUrl: okUrl(srcUrl) ? srcUrl : "",
        domain: domainOf(srcUrl || imgUrl),
      };
    })
    .filter((im) => isGoodWebImage(im.url, im.alt, query))
    .slice(0, MAX_IMAGES);
  return { results, images };
}

export async function webSearch(query, { signal, limit = MAX_RESULTS, firecrawl = null, includeImages = false } = {}) {
  const q = String(query || "").trim();
  if (!q) return { engine: "", engineId: "", query: "", results: [], images: [], errors: [] };
  const errors = [];
  const expanded = expandQuery(q);
  if (firecrawl?.apiKey || process.env.FIRECRAWL_API_KEY) {
    try {
      const fc = await firecrawlSearch(expanded, { apiKey: firecrawl?.apiKey, baseUrl: firecrawl?.baseUrl, signal: combinedSignal(signal), limit, includeImages });
      if (fc.results.length) {
        return { engine: "Firecrawl", engineId: "firecrawl-v2", query: expanded, results: fc.results, images: fc.images, errors };
      }
    } catch (e) {
      if (signal?.aborted) throw new Error("Aborted");
      errors.push(`Firecrawl: ${short(e?.message || "failed", 80)}`);
    }
  }
  const attempts = [];
  for (const cand of [expanded, q, condensedQuery(expanded), condensedQuery(q)]) {
    if (cand && !attempts.some((a) => a.toLowerCase() === cand.toLowerCase())) attempts.push(cand);
  }

  const tryEngines = async (engines, attempt) => {
    for (const eng of engines) {
      if (signal?.aborted) throw new Error("Aborted");
      if (eng.enabled && !eng.enabled()) continue;
      if (eng.match && !eng.match(expanded) && !eng.match(q)) continue;
      try {
        const results = (await eng.run(attempt, combinedSignal(signal), limit)).slice(0, limit);
        if (!results.length) {
          errors.push(`${eng.label}: no results`);
          continue;
        }
        if (resultsMatchQuery(results, attempt) || resultsMatchQuery(results, expanded) || resultsMatchQuery(results, q)) {
          return { engine: eng.label, engineId: eng.id, query: attempt, results, images: [], errors };
        }
        errors.push(`${eng.label}: low relevance`);
      } catch (e) {
        if (signal?.aborted) throw e?.name === "AbortError" ? e : new Error("Aborted");
        errors.push(`${eng.label}: ${short(e?.message || "failed", 80)}`);
      }
    }
    return null;
  };

  const general = ENGINES.filter((e) => !e.fallback);
  const reference = ENGINES.filter((e) => e.fallback);
  for (const attempt of attempts) {
    const hit = await tryEngines(general, attempt);
    if (hit) return hit;
  }
  for (const attempt of attempts) {
    const hit = await tryEngines(reference, attempt);
    if (hit) return hit;
  }
  return { engine: "", engineId: "", query: q, results: [], images: [], errors };
}

export function queriesFromText(text) {
  const cut = (s) => s.replace(/[?!.,;:\s]+$/g, "").replace(/\s+/g, " ").trim();
  let q = String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  q = cut(q);
  q = cut(q.replace(/\b(please\s+)?(can you\s+|could you\s+)?(search|google|look\s*up|browse|check)\b(\s+(the\s+|for\s+the\s+)?(web|internet|online))?(\s+for)?(\s+me)?\s*$/i, ""));
  q = cut(q.replace(/^(hey|hi|ok|okay|please)\b[,\s]+/i, "").replace(/^(can you|could you|would you|will you)\s+/i, ""));
  q = cut(q.replace(/^(please\s+)?(search|google|look\s*up|browse|check)\b(\s+(the\s+|for\s+the\s+)?(web|internet|online))?(\s+for)?\s*/i, ""));
  q = cut(q.replace(/^(tell me|show me|find|search for|look up|google)\s+/i, ""));
  q = cut(q.replace(/\s+(right now|at the moment|currently|these days)\b/gi, ""));
  q = cut(q.replace(/^(what is|what's|whats|who is|who's|when is|when was|where is|how do i|how to|how does|why is|why does|which is|is|are|does|do|did)\s+/i, ""));
  // Guard against searching literal retry/generic-image filler phrases.
  const stripped = cut(
    q.replace(/\b(re?t?r?y|rety|retyry|try|again|redo|from|fro|for|about|info|information|details|everything|every\s+thing|this|that|my|the|above|aoove|abve|prev|previous|last|img|image|iamge|imge|photo|pic|picture|screenshot|attachment|give|search|find|origin|of|me)\b/gi, " "),
  );
  if (!stripped || stripped.length < 3) return [];
  if (!q) return [];
  const expanded = expandQuery(q);
  return [short(expanded || condensedQuery(q) || q, 180)];
}

const BAD_IMG_DOMAIN = /(shutterstock|gettyimages|istockphoto|alamy|123rf|dreamstime|vecteezy|depositphotos|vectorstock|bigstockphoto|canstockphoto|doubleclick|googlesyndication|adservice|adsystem|taboola|outbrain|gravatar|giphy|tenor|clipart|emoji|danbooru|gelbooru|rule34|konachan|yande\.re|safebooru|sankakucomplex|e-hentai|tiktok\.com|pinterest\.|facebook\.com|instagram\.com|threads\.net)/i;

/** Only fetch/show inline images when the query is genuinely visual or explicitly asks to see something. */
function shouldFetchWebImages(query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q || q.length < 4) return false;
  // Ignore referential prompts about an uploaded image or retries.
  if (/\b(this|that|my|the above)\s+(image|photo|pic|picture|screenshot|code)\b/.test(q)) return false;
  if (/^(retry|retyry|continue|again|fix|run|debug)\b/.test(q)) return false;
  // Explicit visual request or clear visual entity.
  if (/\b(image|images|photo|photos|picture|pictures|pic|pics|wallpaper|screenshot|looks? like|character|char\b|banner|logo|map|chart|diagram|poster|outfit|skin|concept art|landmark|monument|animal|bird|fish|flower|car|laptop|phone)\b/.test(q)) {
    return true;
  }
  return false;
}

function isGoodWebImage(url, alt = "", query = "") {
  const u = String(url || "").toLowerCase();
  if (!/^https?:\/\//i.test(u)) return false;
  if (/\.(svg|ico|gif)(\?|$)/i.test(u)) return false;
  if (/(favicon|avatar|badge|logo[-_]?small|pixel|tracking|spacer|1x1|sprite|emoji|gravatar|placeholder|blank\.)/i.test(u)) return false;
  if (BAD_IMG_DOMAIN.test(u)) return false;
  const qTerms = String(query || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !/^(the|and|for|with|from|what|when|who|how|why|next|new|best|free|top|latest|about|show|give|find|image|photo|pic|picture|images|photos|pics|char|character)$/.test(w));
  if (qTerms.length && alt) {
    const hay = `${alt} ${u}`.toLowerCase();
    const hits = qTerms.filter((t) => hay.includes(t)).length;
    if (hits === 0) return false;
  }
  return true;
}

/**
 * Fetch live web images matching the query using Bing Images Async (fast, Cheerio-parsed)
 * with DuckDuckGo Images (vqd + i.js) fallback. Returns { url, thumb, alt, sourceUrl, domain }.
 */
export async function webImageSearch(query, { signal, limit = MAX_IMAGES } = {}) {
  const q = expandQuery(String(query || "").trim());
  if (!q || !shouldFetchWebImages(q)) return [];
  const sig = signal ? AbortSignal.any([signal, AbortSignal.timeout(4800)]) : AbortSignal.timeout(4800);

  // Primary: Bing Images Async HTML
  try {
    const res = await fetch(`https://www.bing.com/images/async?q=${encodeURIComponent(q)}&first=0&count=16&mmasync=1`, {
      headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
      signal: sig,
    });
    if (res.ok) {
      const html = await res.text();
      const $ = cheerio.load(html);
      const out = [];
      const seen = new Set();
      $("a.iusc").each((_, el) => {
        if (out.length >= limit) return false;
        try {
          const m = JSON.parse($(el).attr("m") || "{}");
          const imgUrl = String(m.murl || "").trim();
          const thumb = String(m.turl || "").trim();
          const srcUrl = String(m.purl || "").trim();
          const altText = short(String(m.t || "").replace(/\s+/g, " "), 90);
          const pickUrl = isGoodWebImage(imgUrl, altText, q) ? imgUrl : isGoodWebImage(thumb, altText, q) ? thumb : "";
          if (!pickUrl || seen.has(pickUrl)) return;
          seen.add(pickUrl);
          out.push({
            url: pickUrl,
            thumb: isGoodWebImage(thumb, altText, q) ? thumb : pickUrl,
            alt: altText || short(q, 90),
            sourceUrl: /^https?:\/\//i.test(srcUrl) ? srcUrl : "",
            domain: domainOf(srcUrl || pickUrl),
          });
        } catch {}
      });
      if (out.length) return out;
    }
  } catch {}

  // Fallback: DuckDuckGo Images (vqd token + i.js)
  try {
    const pageHtml = await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(q)}&iax=images&ia=images`, {
      headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
      signal: sig,
    }).then((r) => (r.ok ? r.text() : ""));
    const vqd = (pageHtml.match(/vqd=["']?([\d-]+)["']?/) || [])[1];
    if (vqd) {
      const js = await fetch(`https://duckduckgo.com/i.js?l=us-en&o=json&q=${encodeURIComponent(q)}&vqd=${encodeURIComponent(vqd)}&f=,,,,,&p=1`, {
        headers: { "User-Agent": UA, Referer: "https://duckduckgo.com/" },
        signal: sig,
      }).then((r) => (r.ok ? r.json() : null));
      const out = [];
      const seen = new Set();
      for (const it of js?.results || []) {
        if (out.length >= limit) break;
        const imgUrl = String(it.image || "").trim();
        const thumb = String(it.thumbnail || "").trim();
        const altText = short(String(it.title || ""), 90);
        const pickUrl = isGoodWebImage(imgUrl, altText, q) ? imgUrl : isGoodWebImage(thumb, altText, q) ? thumb : "";
        if (!pickUrl || seen.has(pickUrl)) continue;
        seen.add(pickUrl);
        out.push({
          url: pickUrl,
          thumb: isGoodWebImage(thumb, altText, q) ? thumb : pickUrl,
          alt: altText || short(q, 90),
          sourceUrl: /^https?:\/\//i.test(String(it.url || "")) ? it.url : "",
          domain: domainOf(it.url || pickUrl),
        });
      }
      if (out.length) return out;
    }
  } catch {}

  return [];
}

function appendToLastUser(messages, note) {
  const list = Array.isArray(messages) ? messages.map((m) => ({ ...m })) : [];
  let idx = -1;
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i]?.role === "user") {
      idx = i;
      break;
    }
  }
  if (idx < 0) return list;
  const content = list[idx].content;
  if (Array.isArray(content)) {
    const parts = content.map((p) => ({ ...p }));
    const t = parts.find((p) => p?.type === "text");
    if (t) t.text = String(t.text || "") + note;
    else parts.unshift({ type: "text", text: note.trim() });
    list[idx] = { ...list[idx], content: parts };
  } else {
    list[idx] = { ...list[idx], content: String(content ?? "") + note };
  }
  return list;
}

export async function withSearchContext(messages, { queries = [], planBy = "", signal, fast = false, firecrawl = null } = {}) {
  const qs = [...new Set((Array.isArray(queries) ? queries : []).map((q) => String(q || "").trim()).filter(Boolean))].slice(0, MAX_QUERIES);
  if (!qs.length) return null;

  const lastUserRaw = [...(messages || [])].reverse().find((m) => m?.role === "user")?.content;
  const lastUserText = Array.isArray(lastUserRaw)
    ? lastUserRaw.filter((p) => p?.type === "text").map((p) => p.text).join(" ")
    : String(lastUserRaw || "");
  const wantImages = shouldFetchWebImages(lastUserText) || shouldFetchWebImages(qs[0]);
  const hasFirecrawl = !!(firecrawl?.apiKey || process.env.FIRECRAWL_API_KEY);

  // Run web search (including Firecrawl v2 images when visual!) and fallback image search in parallel.
  const [runs, fallbackImages] = await Promise.all([
    Promise.all(
      qs.map((q, idx) =>
        webSearch(q, { signal, firecrawl, includeImages: wantImages && idx === 0 }).catch((e) => {
          if (signal?.aborted) throw e;
          return { engine: "", results: [], images: [], errors: [short(e?.message || "search failed", 80)] };
        }),
      ),
    ),
    wantImages && !hasFirecrawl ? webImageSearch(qs[0], { signal, limit: MAX_IMAGES }).catch(() => []) : Promise.resolve([]),
  ]);

  const merged = [];
  const seen = new Set();
  const engines = [];
  const errors = [];
  const maxLen = Math.max(0, ...runs.map((r) => r.results.length));
  for (let rank = 0; rank < maxLen; rank++) {
    for (const r of runs) {
      if (r.engine && !engines.includes(r.engine)) engines.push(r.engine);
      for (const e of r.errors || []) if (errors.length < 8 && !errors.includes(e)) errors.push(e);
      const item = r.results[rank];
      if (!item || seen.has(item.url)) continue;
      seen.add(item.url);
      merged.push({ ...item, engine: r.engine });
    }
  }
  const pick = merged.slice(0, MAX_RESULTS);

  // Extract top pages with a strict overall time budget so slow sites never stall fast answers.
  const pageCap = fast ? 1 : MAX_PAGES;
  const pageBudgetMs = fast ? 3800 : 6000;
  const pageSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(pageBudgetMs)]) : AbortSignal.timeout(pageBudgetMs);
  const pages = await Promise.all(
    pick.slice(0, pageCap).map((item) =>
      readPage(item.url, { signal: pageSignal, firecrawl })
        .then((p) => ({ ...item, page: p }))
        .catch(() => ({ ...item, page: null })),
    ),
  );
  const rest = pick.slice(pageCap).map((item) => ({ ...item, page: null }));
  const all = [...pages, ...rest].filter(Boolean);
  if (signal?.aborted) throw Object.assign(new Error("Aborted"), { name: "AbortError" });

  // Only attach clean images when the query actually warrants visuals.
  const images = [];
  if (wantImages) {
    const seenImg = new Set();
    const pushImg = (im) => {
      if (!im?.url || seenImg.has(im.url) || images.length >= 4) return;
      if (!isGoodWebImage(im.url, im.alt || "", qs[0])) return;
      seenImg.add(im.url);
      images.push(im);
    };
    for (const r of runs) for (const im of r.images || []) pushImg(im);
    for (const im of fallbackImages) pushImg(im);
    if (images.length < 2 && hasFirecrawl) {
      try {
        const extra = await webImageSearch(qs[0], { signal, limit: 4 });
        for (const im of extra) pushImg(im);
      } catch {}
    }
  }

  const sources = all.map((item, i) => {
    const p = item.page;
    const readOk = !!(p && !p.error && (p.text || "").trim());
    const finalUrl = p?.finalUrl || item.url;
    return {
      n: i + 1,
      title: short(p?.title || item.title || item.url, 160),
      url: finalUrl,
      domain: domainOf(finalUrl),
      snippet: short(item.snippet || p?.description || "", 360),
      engine: item.engine || engines[0] || "",
      reader: p?.engine || "",
      read: readOk,
      text: readOk ? String(p.text).slice(0, MAX_PAGE_CHARS) : "",
    };
  });

  const lines = [`Web search results (${new Date().toISOString().slice(0, 10)}).`];
  if (engines.length) lines.push(`Engines: ${engines.join(", ")}`);
  lines.push("");
  if (!sources.length) {
    lines.push("No live web results found. Answer concisely and note that live search returned nothing.");
  } else {
    for (const s of sources) {
      lines.push(`[${s.n}] ${s.title} (${s.domain})${s.reader ? ` [${s.reader}]` : ""}`);
      lines.push(`URL: ${s.url}`);
      if (s.snippet) lines.push(`Summary: ${s.snippet}`);
      if (s.text) lines.push(`Extract:\n${s.text}`);
      lines.push("");
    }
    lines.push(
      "Answer directly and accurately using the concrete names, dates, versions, and facts from these sources. Check that the sources actually match the user's question before citing them; if they do not match, ignore irrelevant snippets and say so plainly. Cite inline using standard markdown links like [source title](URL) — NEVER output raw tokens like 【1†L1-L4】. Do not fabricate URLs or facts.",
    );
  }
  const note = `\n\n--- Web search results ---\n${lines.join("\n")}\n--- End of web search results ---`;

  return {
    messages: appendToLastUser(messages, note),
    info: {
      queries: qs,
      planBy: planBy || "",
      engine: engines.join(" + ") || "",
      engines,
      sources: sources.map(({ text, ...s }) => s),
      images,
      showImages: wantImages && images.length > 0,
      pages: sources.filter((s) => s.read).length,
      errors,
    },
  };
}
