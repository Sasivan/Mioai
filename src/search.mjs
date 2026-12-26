/* ============================================================
   Web search for chat. Universal and provider-agnostic:
   - The planner (the decision model) writes the search queries.
   - Engines are adapters. The first engine that answers wins and
     the next adapter is used when one fails or returns nothing.
   - Top pages are read, so the answer uses real page text, and
     sources are passed to the UI for links and citations.
   No dependencies and no API keys.
   ============================================================ */

import { flattenContent } from "./util.mjs";
import { readPage } from "./web.mjs";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const SEARCH_TIMEOUT_MS = 12000;
const MAX_QUERIES = 3;
const MAX_RESULTS = 6;
const MAX_PAGES = 3;
const MAX_PAGE_CHARS = 1800;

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

/** DuckDuckGo wraps result links as //duckduckgo.com/l/?uddg=<encoded>. */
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

/** Bing wraps result links as bing.com/ck/a?...&u=a1<base64url>. */
export function unwrapBing(href) {
  const h = String(href || "");
  try {
    const u = new URL(h);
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

/** Parse DuckDuckGo HTML results. */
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

function combinedSignal(signal) {
  const timeout = AbortSignal.timeout(SEARCH_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

const ENGINES = [
  {
    id: "duckduckgo",
    label: "DuckDuckGo",
    async run(query, signal, limit) {
      const res = await fetch("https://html.duckduckgo.com/html/", {
        method: "POST",
        headers: {
          "User-Agent": UA,
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
        },
        body: "q=" + encodeURIComponent(query),
        signal,
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return parseDuckDuckGo(await res.text(), limit);
    },
  },
  {
    id: "bing",
    label: "Bing",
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
  "the and for with that this from what which who when where why how is are was were does do did of in on to a an it its right now current currently latest new news today please tell about give show find search google web online internet best top more most can you your me my i will would should could have has had than then there their they them use using into over under after before".split(" "),
);

/** Meaningful words of a question, lowercased. */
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

/** True when the top results talk about enough of the meaningful words of the query. */
export function resultsMatchQuery(results, query) {
  const kws = queryKeywords(query);
  if (!kws.length) return true;
  const text = (results || [])
    .slice(0, 5)
    .map((r) => `${r.title || ""} ${r.snippet || ""} ${r.url || ""}`)
    .join(" ")
    .toLowerCase();
  // Distinctive words (names with dots or digits, or longer words) must appear; short common words alone are not enough.
  const distinctive = kws.filter((k) => /[.\d]/.test(k) || k.length >= 5);
  if (distinctive.length) return distinctive.some((k) => text.includes(k));
  return kws.some((k) => text.includes(k));
}

/** Short keyword query with names, versions and numbers first. Used as a retry when the first query finds nothing. */
export function condensedQuery(query) {
  const raw = String(query || "").replace(/[?!]+/g, " ").replace(/\s+/g, " ").trim();
  const words = raw
    .split(" ")
    .map((w) => w.replace(/^[,;:.]+|[,;:.]+$/g, ""))
    .filter((w) => w && !/^(what|which|who|whom|when|where|why|how|is|are|was|were|do|does|did|the|a|an|of|for|to|in|on|at|by|please|me|my|i|can|could|would|you|your|right|now)$/i.test(w));
  if (!words.length) return raw;
  const score = (w) =>
    (/[A-Z]/.test(w.slice(1)) || /[.\d]/.test(w) ? 3 : 0) + (/^[A-Za-z]/.test(w) ? 1 : 0) + (w.length <= 2 ? -3 : 0) + (/\.(js|py|com|org|net|io|ai|gov|edu)$/i.test(w) ? 3 : 0);
  // Keep the original order between equal scores, but move names and version numbers to the front.
  return words
    .map((w, i) => ({ w, i, s: score(w) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.w)
    .join(" ");
}

/**
 * One query: each engine in turn, and a condensed retry when the results do
 * not talk about the question. The first relevant answer wins.
 */
export async function webSearch(query, { signal, limit = MAX_RESULTS } = {}) {
  const q = String(query || "").trim();
  if (!q) return { engine: "", engineId: "", query: "", results: [], errors: [] };
  const errors = [];
  const attempts = [q];
  const condensed = condensedQuery(q);
  if (condensed && condensed.toLowerCase() !== q.toLowerCase()) attempts.push(condensed);

  const tryEngines = async (engines, attempt) => {
    for (const eng of engines) {
      if (signal?.aborted) throw new Error("Aborted");
      try {
        const results = (await eng.run(attempt, combinedSignal(signal), limit)).slice(0, limit);
        if (!results.length) {
          errors.push(`${eng.label}: no results`);
          continue;
        }
        if (resultsMatchQuery(results, q) || resultsMatchQuery(results, attempt)) {
          return { engine: eng.label, engineId: eng.id, query: attempt, results, errors };
        }
        errors.push(`${eng.label}: results did not match the question`);
      } catch (e) {
        if (signal?.aborted) throw e?.name === "AbortError" ? e : new Error("Aborted");
        errors.push(`${eng.label}: ${short(e?.message || "failed", 80)}`);
      }
    }
    return null;
  };

  // General web engines first (original query, then the condensed retry); reference engines last.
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
  return { engine: "", engineId: "", query: q, results: [], errors };
}

/** Fallback queries when no planner model is ready. Keeps the user's own words. */
export function queriesFromText(text) {
  const cut = (s) => s.replace(/[?!.,;:\s]+$/g, "").replace(/\s+/g, " ").trim();
  let q = String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Drop the request around the question: "search the web for ...", "... please search online".
  q = cut(q);
  q = cut(q.replace(/\b(please\s+)?(can you\s+|could you\s+)?(search|google|look\s*up|browse|check)\b(\s+(the\s+|for\s+the\s+)?(web|internet|online))?(\s+for)?(\s+me)?\s*$/i, ""));
  q = cut(q.replace(/^(hey|hi|ok|okay|please)\b[,\s]+/i, "").replace(/^(can you|could you|would you|will you)\s+/i, ""));
  q = cut(q.replace(/^(please\s+)?(search|google|look\s*up|browse|check)\b(\s+(the\s+|for\s+the\s+)?(web|internet|online))?(\s+for)?\s*/i, ""));
  q = cut(q.replace(/^(tell me|show me|find|search for|look up|google)\s+/i, ""));
  q = cut(q.replace(/\s+(right now|at the moment|currently|these days)\b/gi, ""));
  q = cut(q.replace(/^(what is|what's|whats|who is|who's|when is|when was|where is|how do i|how to|how does|why is|why does|which is|is|are|does|do|did)\s+/i, ""));
  if (!q) q = cut(String(text || ""));
  if (!q) return [];
  return [short(condensedQuery(q) || q, 180)];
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

/**
 * Plan -> search -> read top pages -> attach a sourced context block.
 * Returns { messages, info } or null when there is nothing to search.
 * info: { queries, planBy, engine, sources: [{ n, title, url, snippet, engine, read }], pages, errors }
 */
export async function withSearchContext(messages, { queries = [], planBy = "", signal } = {}) {
  const qs = [...new Set((Array.isArray(queries) ? queries : []).map((q) => String(q || "").trim()).filter(Boolean))].slice(0, MAX_QUERIES);
  if (!qs.length) return null;

  const runs = await Promise.all(
    qs.map((q) =>
      webSearch(q, { signal }).catch((e) => {
        if (signal?.aborted) throw e;
        return { engine: "", results: [], errors: [short(e?.message || "search failed", 80)] };
      }),
    ),
  );

  // Merge the query results in rank order and drop duplicates.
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

  // Read the top pages so the answer can use real page text, not only snippets.
  const pages = await Promise.all(
    pick.slice(0, MAX_PAGES).map((item) =>
      readPage(item.url, { signal })
        .then((p) => ({ ...item, page: p }))
        .catch(() => ({ ...item, page: null })),
    ),
  );
  const rest = pick.slice(MAX_PAGES).map((item) => ({ ...item, page: null }));
  const all = [...pages, ...rest].filter(Boolean);
  if (signal?.aborted) throw Object.assign(new Error("Aborted"), { name: "AbortError" });

  const sources = all.map((item, i) => {
    const p = item.page;
    const readOk = !!(p && !p.error && (p.text || "").trim());
    return {
      n: i + 1,
      title: short(p?.title || item.title || item.url, 160),
      url: p?.finalUrl || item.url,
      snippet: short(item.snippet || p?.description || "", 300),
      engine: engines[0] || "",
      read: readOk,
      text: readOk ? String(p.text).slice(0, MAX_PAGE_CHARS) : "",
    };
  });

  const lines = [`Web search results fetched by FusionRelay on ${new Date().toISOString().slice(0, 10)}.`];
  lines.push(`Queries: ${qs.map((q) => `"${q}"`).join(", ")}`);
  if (engines.length) lines.push(`Search engine${engines.length === 1 ? "" : "s"}: ${engines.join(", ")}`);
  if (planBy) lines.push(`Planned by: ${planBy}`);
  if (errors.length) lines.push(`Notes: ${errors.join("; ")}`);
  lines.push("");
  if (!sources.length) {
    lines.push("The web search returned no results. Answer from your own knowledge and say that no live results were found.");
  } else {
    for (const s of sources) {
      lines.push(`[${s.n}] ${s.title}`);
      lines.push(`URL: ${s.url}`);
      if (s.snippet) lines.push(`Summary: ${s.snippet}`);
      if (s.text) lines.push(`Page text:\n${s.text}`);
      lines.push("");
    }
    lines.push(
      "Use these results to answer the user's question. Cite sources inline as markdown links, for example [title](URL) or [1](URL). Put the source number in brackets when it helps. If the results do not contain the answer, say so plainly. Do not invent facts or links.",
    );
  }
  const note = `\n\n--- Web search results ---\n${lines.join("\n")}\n--- End of web search results ---`;

  return {
    messages: appendToLastUser(messages, note),
    info: {
      queries: qs,
      planBy: planBy || "",
      engine: engines[0] || "",
      engines,
      sources: sources.map(({ text, ...s }) => s),
      pages: sources.filter((s) => s.read).length,
      errors,
    },
  };
}
