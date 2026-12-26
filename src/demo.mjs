import crypto from "node:crypto";
import { clamp, sleep } from "./util.mjs";
import { heuristicRatings, heuristicTask } from "./ratings.mjs";

/* ------------------------------------------------------------------ */
/* Local demo provider: makes every feature usable without any API key. */
/* It is rule based, deterministic, and clearly labelled in the UI.     */
/* ------------------------------------------------------------------ */

export function heuristicPreset(prompt) {
  const text = String(prompt || "");
  const len = text.length;
  const code = /```|\b(code|function|class|bug|debug|typescript|javascript|python|rust|golang|java|sql|regex|api|component|algorithm|implement|script|debounce|refactor|compile|stack trace|unit test|css|html)\b/i.test(text);
  const deep = /prove|theorem|step[- ]by[- ]step|analy[sz]e|analysis|reason|compare|contrast|evaluate|trade-?off|architecture|risks?|strategy|math|calculate|derive|explain why|design a|system design|research/i.test(text);
  const strict = /json|exact(ly)?|schema|must (return|be|follow)|strict|production|mission[- ]critical|contract|format only|make no mistakes/i.test(text);
  if (code) return { preset: "smartest", reason: "Coding task needs a stronger model" };
  if (strict) return { preset: "reliable", reason: "Needs exact, well-formed output" };
  if (deep || len > 1400) return { preset: "smartest", reason: "Multi-step analysis needs deeper reasoning" };
  if (len < 90) return { preset: "fastest", reason: "Short request, speed matters most" };
  return { preset: "balanced", reason: "General request fits a balanced route" };
}

function topicOf(prompt) {
  const t = String(prompt || "").replace(/\s+/g, " ").trim();
  if (!t) return "your request";
  return t.length > 110 ? t.slice(0, 107) + "…" : t;
}

function usageOf(messages, text) {
  const p = Math.max(1, Math.ceil(JSON.stringify(messages ?? []).length / 4));
  const c = Math.max(1, Math.ceil(String(text).length / 4));
  return { prompt_tokens: p, completion_tokens: c, total_tokens: p + c };
}

function pdfAnswer() {
  return `Here is a sample PDF document: [Sample report (PDF)](/demo-assets/sample.pdf).

- Click the PDF card to open it in the side panel.
- The panel renders the pages with the bundled PDF.js and has an Open button for a full tab.

This is a local demo file. Real models can link any PDF URL.`;
}

function imageAnswer(prompt) {
  return `Here is a sample image for: ${topicOf(prompt)}.

![Aurora over the lake — sample image](/demo-assets/sample-image.svg)

- Click the image to open it in the side panel.
- Demo image; add a provider key for real image models.`;
}

function docAnswer() {
  return `Here is a sample document: [Project brief (Markdown)](/demo-assets/sample.md).

- Click the document card to read it in the side panel.
- You can also ask a model to write a document; Markdown fences show as a document preview.`;
}

function siteAnswer(prompt) {
  const found = String(prompt || "").match(/https?:\/\/[^\s<>"')]+/i);
  const url = (found ? found[0] : "https://example.com").replace(/[.,;:!?]+$/, "");
  const host = url.replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  return `Here is a live site preview: [${host}](${url}).

- Click the site card to load the page in the side panel.
- Some sites block embedding. If the panel stays blank, use Open in new tab in the panel.`;
}

function pageAnswer(prompt) {
  return `Here is a single-file sample page for: ${topicOf(prompt)}. Click the card to open it in the side panel.

\`\`\`html
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Aurora Coffee — Sample landing page</title>
<style>
  :root { color-scheme: dark; --bg: #070b12; --panel: #101925; --line: #1e2c3e; --text: #e9f1fb; --muted: #8fa2b8; --teal: #2ad4a4; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, "Segoe UI", Arial, sans-serif; color: var(--text); background: radial-gradient(900px 460px at 82% -8%, rgba(42, 212, 164, 0.22), transparent 60%), var(--bg); }
  a { color: inherit; text-decoration: none; }
  .wrap { max-width: 980px; margin: 0 auto; padding: 0 22px; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 20px 0; }
  .brand { display: flex; align-items: center; gap: 9px; font-weight: 700; }
  .dot { width: 11px; height: 11px; border-radius: 50%; background: var(--teal); box-shadow: 0 0 0 4px rgba(42, 212, 164, 0.16); }
  nav { display: flex; gap: 18px; font-size: 14px; color: var(--muted); }
  nav a:hover { color: var(--text); }
  .hero { padding: 54px 0 36px; max-width: 640px; }
  .eyebrow { color: var(--teal); font-size: 12px; letter-spacing: 0.14em; text-transform: uppercase; font-weight: 700; }
  h1 { font-size: clamp(32px, 6vw, 50px); line-height: 1.08; margin: 12px 0 14px; letter-spacing: -0.02em; }
  .lead { color: var(--muted); font-size: 16px; line-height: 1.6; margin: 0 0 22px; }
  .actions { display: flex; gap: 10px; flex-wrap: wrap; }
  button { font: inherit; cursor: pointer; border-radius: 10px; padding: 11px 18px; border: 1px solid var(--line); background: transparent; color: var(--text); }
  button.primary { background: var(--teal); border-color: var(--teal); color: #04140f; font-weight: 700; }
  button.primary:hover { filter: brightness(1.08); }
  button.ghost:hover { border-color: var(--teal); color: var(--teal); }
  .count { margin-top: 12px; font-size: 13px; color: var(--muted); min-height: 18px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; padding: 14px 0 46px; }
  .card { background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 18px; }
  .card h2 { margin: 0 0 6px; font-size: 16px; }
  .card p { margin: 0; color: var(--muted); font-size: 13.5px; line-height: 1.55; }
  .tag { display: inline-block; font-size: 11px; font-weight: 700; color: var(--teal); background: rgba(42, 212, 164, 0.12); border: 1px solid rgba(42, 212, 164, 0.25); border-radius: 6px; padding: 2px 7px; margin-bottom: 10px; }
  footer { border-top: 1px solid var(--line); padding: 16px 0 26px; color: var(--muted); font-size: 12.5px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
</style>
</head>
<body>
  <div class="wrap">
    <header>
      <a class="brand" href="#"><span class="dot"></span>Aurora Coffee</a>
      <nav><a href="#menu">Menu</a><a href="#story">Story</a><a href="#visit">Visit</a></nav>
    </header>
    <main>
      <section class="hero">
        <div class="eyebrow">Sample page by FusionRelay</div>
        <h1>Small-batch coffee, roasted for the morning.</h1>
        <p class="lead">One page, one file. Change the title, colors, and copy to make it yours. This preview runs in a sandbox, so it is safe to try.</p>
        <div class="actions">
          <button class="primary" id="cta" type="button">Reserve a table</button>
          <button class="ghost" id="menuBtn" type="button">See today's menu</button>
        </div>
        <div class="count" id="count"></div>
      </section>
      <section class="cards" id="menu">
        <article class="card"><span class="tag">House blend</span><h2>Morning Line</h2><p>Chocolate, hazelnut, a clean finish. Brewed by the cup or by the pot.</p></article>
        <article class="card"><span class="tag">Single origin</span><h2>Highland Wash</h2><p>Citrus and jasmine notes, light roast, easy to drink all day.</p></article>
        <article class="card"><span class="tag">Cold</span><h2>Slow Drip</h2><p>Twelve hours in the fridge. Smooth, sweet, and low in acid.</p></article>
      </section>
    </main>
    <footer id="visit"><span>Aurora Coffee · 12 Sample Street</span><span>Open daily 7:00 - 17:00</span></footer>
  </div>
  <script>
    var clicks = 0;
    var cta = document.getElementById("cta");
    cta.addEventListener("click", function () {
      clicks += 1;
      document.getElementById("count").textContent = "Table request sent " + clicks + " time" + (clicks === 1 ? "" : "s") + ".";
    });
    document.getElementById("menuBtn").addEventListener("click", function () {
      document.getElementById("menu").scrollIntoView({ behavior: "smooth" });
    });
  </script>
</body>
</html>
\`\`\`

- It is one file. No build step and no network are needed.
- The two buttons work: one sends a sample request, the other scrolls to the menu.`;
}

function codeAnswer(prompt) {
  const p = prompt.toLowerCase();
  if (/debounce/.test(p)) {
    return `\`\`\`js
// Debounce: run fn only after calls stop for \`wait\` ms.
function debounce(fn, wait = 300) {
  let timer;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), wait);
  };
}

// Usage
const onSearch = debounce((query) => console.log("search:", query), 250);
\`\`\`

- Each call resets the timer, so \`fn\` runs once after the burst ends.
- Use \`cancel()\` / \`flush()\` helpers when you need to control a pending call.`;
  }
  if (/function named add|arrow function named add|sum of two numbers|add\(a,\s*b\)/.test(p)) {
    return `\`\`\`js
const add = (a, b) => a + b;
\`\`\``;
  }
  if (/binary search/.test(p)) {
    return `\`\`\`js
function binarySearch(sorted, target) {
  let lo = 0, hi = sorted.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] === target) return mid;
    if (sorted[mid] < target) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}
\`\`\``;
  }
  if (/fetch|http request|api call/.test(p)) {
    return `\`\`\`js
async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(\`HTTP \${res.status}\`);
  return res.json();
}
\`\`\``;
  }
  return `\`\`\`js
// Sketch for: ${topicOf(prompt).replace(/\*\//g, "* /")}
function solve(input) {
  // 1. Validate the input
  if (input == null) throw new Error("input is required");
  // 2. Transform it into the result you need
  const result = input;
  // 3. Return a clear, predictable value
  return result;
}
\`\`\`

This is a demo sketch. Add a real provider key to get a full model-written implementation.`;
}

export function demoDraft(remoteId, prompt, messages) {
  const raw = String(prompt || "").trim();
  const topic = topicOf(raw);

  if (/^ready[.!]?$/i.test(raw) || /single word:\s*ready/i.test(raw)) return "READY";
  if (/bat and (a )?ball|1\.10/.test(raw.toLowerCase())) return "The ball costs $0.05 (5 cents).";
  if (/single word|reply with only|only code|just the code/i.test(raw) && /function named add|sum of two numbers/i.test(raw)) {
    return "const add = (a, b) => a + b;";
  }

  // Preview requests for images, PDFs, documents, and live sites.
  const lower = raw.toLowerCase();
  const showAsk = /\b(show|open|preview|view|display|render|embed|see|give|demo|sample)\b/i.test(raw);
  const makeAsk = /\b(write|make|create|build|generate|draw|draft|find)\b/i.test(raw);
  const sampleAsk = /\b(sample|demo|example|preview)\b/i.test(raw);
  const asksWhy = /^\s*(why|how|what|is|are|does|do|can|could|should|when|where|who)\b/i.test(raw) && !showAsk;
  if (!asksWhy && /\bpdf\b/.test(lower) && (sampleAsk || (showAsk && /\b(pdf\s+(report|doc|document|file)|a\s+pdf|sample\s+pdf)\b/i.test(lower)))) return pdfAnswer();
  if (!asksWhy && /\b(image|images|photo|picture|pic|illustration|artwork|logo)\b/.test(lower) && (sampleAsk || (/\bshow(\s+me)?\s+(an?|the)\s+(image|photo|picture|pic|illustration|artwork|logo)\b/i.test(raw)))) return imageAnswer(raw);
  if (!asksWhy && /\b(doc|docs|document|report|readme|markdown|brief|notes?|letter|resume)\b/.test(lower) && sampleAsk && (showAsk || makeAsk)) return docAnswer();
  if (/https?:\/\//i.test(raw) && showAsk) return siteAnswer(raw);
  if (/\b(site|website|web ?page|url|link)\b/.test(lower) && /\b(show|open|preview|view|display|visit|embed)\b/i.test(raw)) return siteAnswer(raw);

  const wantsPage = /\b(index\s*\.?\s*html|sample (html|page|site|web ?site|web ?page|website|landing page)|html (page|file|site|website|document)|web ?page|web ?site|landing page|portfolio (page|site|website)|personal (page|site|website)|show (me )?.{0,24}\b(html|page|webpage|website))\b/i.test(raw);
  if (wantsPage) return pageAnswer(raw);

  const wantsCode = /```|\b(write|implement|create|build|fix|refactor|debug)\b.*\b(function|component|class|script|api|endpoint|query|helper|debounce|search|sort)\b|\b(code|program)\b/i.test(raw);
  if (wantsCode) return codeAnswer(raw);

  const name = remoteId.replace(/^demo-/, "");
  const priorTurns = (messages || []).filter((m) => m.role === "user").length;
  const contextNote = priorTurns > 1 ? `This follows ${priorTurns - 1} earlier turn${priorTurns > 2 ? "s" : ""} in the conversation.` : "";

  if (name === "alpha") {
    return `**Quick take — ${topic}**

- Start with the outcome you want, then keep the first version as small as possible.
- ${contextNote || "Keep one clear entry point, one data path, and one visible result."}
- Measure the result before adding more moving parts.

Next step: ask for a concrete example and I will expand this draft. *(Demo Alpha · local response)*`;
  }

  if (name === "beta") {
    return `## Structured answer

**Goal:** ${topic}

1. **Define success.** Write one sentence that says what "done" looks like.
2. **Pick the simplest path.** Use the tools already in the project before adding new ones.
3. **Ship a thin slice.** Build the smallest end-to-end version and test it with real input.
4. **Harden what matters.** Add checks for the failure cases you actually saw.

**Bottom line:** a small, tested slice beats a large, untested plan. ${contextNote}

*(Demo Beta · local response)*`;
  }

  return `### Analysis of your request

**What you asked:** ${topic}

The core question is about fit: which approach gives the best result for the effort it costs. A good decision separates what must work now from what can wait.

**Important considerations**
- **Clarity:** state the expected output before choosing the implementation.
- **Risk:** list the two or three ways this could fail, then guard those first.
- **Cost:** every extra dependency or model call adds latency and something to maintain.

**Recommendation**
Build the narrow version first, measure it with real inputs, and let the data guide the next step. ${contextNote}

*(Demo Gamma · local deep-analysis response)*`;
}

export function demoJudge(prompt) {
  const text = String(prompt || "");
  const draftBlocks = [];
  const re = /### Draft\s+\d+\s+—\s+([^\n]+)\n([\s\S]*?)(?=\n### Draft\s+\d+\s+—|\n(?:Write|Produce|Now write|Synthesize) the (?:final|single best) answer|\s*$)/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    draftBlocks.push({ model: m[1].trim(), body: m[2].trim() });
  }

  // HTML page drafts: keep the complete page so the Preview panel can render it.
  if (/```html/i.test(text) && /<!doctype html|<html[\s>]/i.test(text)) {
    const page = text.match(/```html\s*\n([\s\S]*?)```/i);
    if (page) {
      return `## Page ready\n\nThe panel built a single-file HTML page. Click the card to open it in the side panel.\n\n\`\`\`html\n${page[1].trim()}\n\`\`\`\n\n*Fusion judge kept the complete page from the panel drafts. Demo provider is answering locally; add a provider key for live model synthesis.*`;
    }
  }

  // Image, PDF, document, and site drafts: keep the first complete preview.
  const linkDraft = draftBlocks.find((d) => /!\[[^\]]*\]\([^)]+\)|\]\([^)]+\.(?:pdf|md|markdown|txt|csv|docx?|xlsx?|pptx?|png|jpe?g|webp|gif|svg|html?)[^)]*\)/i.test(d.body));
  if (linkDraft && !/```html/i.test(linkDraft.body)) {
    return `${linkDraft.body}\n\n*Fusion judge kept the complete preview from the panel drafts. Demo provider is answering locally; add a provider key for live model synthesis.*`;
  }

  if (!draftBlocks.length) {
    return `## Final answer\n\n${text.slice(0, 1400)}\n\n*Demo judge synthesis.*`;
  }

  const bullets = [];
  for (const d of draftBlocks) {
    const lines = d.body.split("\n").map((l) => l.trim()).filter((l) => /^([-*]|\d+\.)\s+/.test(l));
    for (const line of lines.slice(0, 2)) {
      const clean = line.replace(/^([-*]|\d+\.)\s+/, "").replace(/\*\*/g, "").replace(/\s*\(Demo[^)]*\)\s*$/i, "").trim();
      if (clean && !bullets.some((b) => b.toLowerCase().includes(clean.toLowerCase().slice(0, 28)))) bullets.push(clean);
    }
  }

  const models = draftBlocks.map((d) => d.model.split("(")[0].trim()).join(", ");
  const picked = draftBlocks.slice(0, 4).map((d) => {
    const firstMeaningful = d.body
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l && !/^\*\*.*\*\*$/.test(l) && !/^#/.test(l) && !/^\(Demo/i.test(l));
    return firstMeaningful ? firstMeaningful.replace(/\*\*/g, "").slice(0, 220) : "";
  }).filter(Boolean);

  return `## Synthesized answer

The panel (${draftBlocks.length} drafts: ${models}) agrees on the direction.

**What the drafts agree on**
${(bullets.length ? bullets : picked).slice(0, 5).map((b) => `- ${b}`).join("\n")}

**Combined view**
${picked[0] || "Start with the smallest end-to-end version and test it with real input."}

**Next step**
Turn the agreement into one concrete action, then measure the result.

*Fusion judge merged ${draftBlocks.length} drafts. Demo provider is answering locally; add a provider key for live model synthesis.*`;
}

export function demoDecisionAnswers(promptText) {
  // Used when the demo provider is the typed decision model (/v1/decisions).
  let questions = {};
  let state = "";
  try {
    const qMatch = promptText.match(/Questions:\s*(\{[\s\S]*?\})\s*\n\s*State:/);
    if (qMatch) questions = JSON.parse(qMatch[1]);
    const sMatch = promptText.match(/State:\s*([\s\S]*)$/);
    if (sMatch) state = sMatch[1];
  } catch {}
  const answers = {};
  for (const [id, q] of Object.entries(questions)) {
    const type = q?.type;
    if (type === "choice") {
      const options = Array.isArray(q.options) ? q.options : Array.isArray(q.criteria) ? q.criteria.map((c) => (typeof c === "string" ? c : c?.label ?? c?.value ?? c?.name)) : [];
      answers[id] = options[0] ?? null;
    } else if (type === "noul") {
      answers[id] = /yes|good|safe|approved|valid|true/i.test(state) ? true : false;
    } else if (type === "score") {
      answers[id] = 0.7;
    }
  }
  return answers;
}

export function demoChatText({ remoteId, messages }) {
  const list = Array.isArray(messages) ? messages : [];
  const system = list.filter((m) => m.role === "system").map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
  const lastUser = [...list].reverse().find((m) => m.role === "user");
  const prompt = typeof lastUser?.content === "string" ? lastUser.content : Array.isArray(lastUser?.content) ? lastUser.content.map((p) => p?.text || "").join("\n") : String(lastUser?.content ?? "");

  if (/routing classifier/i.test(system)) {
    const { preset, reason } = heuristicPreset(prompt);
    return JSON.stringify({ preset, reason });
  }
  // Task router: classify the request as image, vision, code, long, or chat with complexity.
  if (/FUSIONRELAY_TASK_ROUTER/.test(system)) {
    const { task, confidence, reason } = heuristicTask(prompt);
    const complexity = task === "long" || String(prompt || "").length > 420 ? "complex" : task === "code" ? "moderate" : String(prompt || "").length < 60 ? "simple" : "moderate";
    return JSON.stringify({ task, complexity, confidence, reason });
  }
  // Model rater: mark every listed model for image, code, long text and chat.
  if (/FUSIONRELAY_MODEL_RATER/.test(system)) {
    let list = [];
    const m = prompt.match(/\[[\s\S]*\]/);
    try {
      list = m ? JSON.parse(m[0]) : [];
    } catch {}
    const marks = {};
    for (const item of list || []) {
      const key = item?.key;
      if (!key) continue;
      const base = heuristicRatings({ remoteId: item.remoteId, image: item.kind === "image" });
      const id = String(item.remoteId || "").toLowerCase();
      // Demo personas disagree a little so the rings are not identical.
      const delta = /demo-alpha/.test(id) ? -6 : /demo-beta/.test(id) ? 0 : /demo-gamma/.test(id) ? 4 : 0;
      const out = {};
      for (const d of ["img", "code", "long", "chat"]) out[d] = clamp(Math.round((base[d] || 0) + (base[d] ? delta : 0)), 0, 100);
      marks[key] = out;
    }
    return JSON.stringify({ marks });
  }
  if (/typed decision model/i.test(system)) {
    return JSON.stringify({ answers: demoDecisionAnswers(prompt) });
  }
  if (/fusion judge|decision judge|mixture-of-agents aggregator/i.test(system)) {
    return demoJudge(prompt);
  }
  return demoDraft(remoteId, prompt, list);
}

export async function streamDemoText(text, onDelta, signal) {
  const pieces = String(text).match(/.{1,16}(?:\s|$)|.{1,16}/gs) || [String(text)];
  for (const piece of pieces) {
    if (signal?.aborted) {
      const e = new Error("Request aborted");
      e.name = "AbortError";
      throw e;
    }
    await sleep(5, signal);
    onDelta?.(piece);
  }
}

/* ----------------------------- Demo image ----------------------------- */

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function escXml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function wrapText(text, maxChars, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > maxChars && cur) {
      lines.push(cur);
      cur = w;
      if (lines.length === maxLines) break;
    } else cur = (cur + " " + w).trim();
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (lines.length === maxLines && words.length) {
    const joined = lines.join(" ").split(/\s+/);
    if (joined.length < words.length) lines[maxLines - 1] = lines[maxLines - 1].slice(0, Math.max(0, maxChars - 1)) + "…";
  }
  return lines;
}

/**
 * Builds a deterministic abstract poster from the prompt.
 * It is a real SVG image so the Image Studio and preview work offline.
 */
export function demoImageSvg({ prompt, width = 1024, height = 1024, seed = 1 }) {
  const w = clamp(Number(width) || 1024, 256, 2048);
  const h = clamp(Number(height) || 1024, 256, 2048);
  const hash = crypto.createHash("sha256").update(`${prompt}|${seed}`).digest();
  const rnd = mulberry32(hash.readUInt32LE(0));
  const hue = hash[4] / 255 * 360;
  const hue2 = (hue + 40 + hash[5] / 255 * 80) % 360;
  const hue3 = (hue + 180 + hash[6] / 255 * 60) % 360;
  const s = Math.min(w, h);
  const P = [];

  P.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`);
  P.push(`<defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl(${hue.toFixed(0)},72%,24%)"/>
      <stop offset="0.55" stop-color="hsl(${hue2.toFixed(0)},68%,12%)"/>
      <stop offset="1" stop-color="hsl(${hue3.toFixed(0)},74%,10%)"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="hsl(${hue2.toFixed(0)},95%,68%)" stop-opacity="0.85"/>
      <stop offset="1" stop-color="hsl(${hue2.toFixed(0)},95%,68%)" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="beam" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity="0.34"/>
      <stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity="0.78"/>
    </linearGradient>
    <filter id="blur"><feGaussianBlur stdDeviation="${(s * 0.035).toFixed(1)}"/></filter>
    <filter id="soft"><feGaussianBlur stdDeviation="${(s * 0.006).toFixed(1)}"/></filter>
  </defs>`);
  P.push(`<rect width="${w}" height="${h}" fill="url(#bg)"/>`);

  // Glow + light beams.
  const gx = w * (0.25 + rnd() * 0.5);
  const gy = h * (0.2 + rnd() * 0.4);
  P.push(`<ellipse cx="${gx.toFixed(0)}" cy="${gy.toFixed(0)}" rx="${(s * 0.55).toFixed(0)}" ry="${(s * 0.45).toFixed(0)}" fill="url(#glow)" filter="url(#blur)"/>`);
  for (let i = 0; i < 3; i++) {
    const bx = w * rnd();
    P.push(`<polygon points="${bx.toFixed(0)},0 ${(bx + s * (0.08 + rnd() * 0.16)).toFixed(0)},0 ${(bx + w * (0.5 - rnd() * 0.3)).toFixed(0)},${h} ${(bx - s * (0.1 + rnd() * 0.2)).toFixed(0)},${h}" fill="url(#beam)" opacity="${(0.18 + rnd() * 0.22).toFixed(2)}"/>`);
  }

  // Floating orbs.
  P.push(`<g filter="url(#soft)">`);
  for (let i = 0; i < 9; i++) {
    const cx = w * (0.08 + rnd() * 0.84);
    const cy = h * (0.08 + rnd() * 0.72);
    const r = s * (0.03 + rnd() * 0.12);
    const hueI = (hue + 60 + rnd() * 200) % 360;
    P.push(`<circle cx="${cx.toFixed(0)}" cy="${cy.toFixed(0)}" r="${r.toFixed(0)}" fill="hsl(${hueI.toFixed(0)},90%,${(58 + rnd() * 22).toFixed(0)}%)" opacity="${(0.22 + rnd() * 0.42).toFixed(2)}"/>`);
  }
  P.push(`</g>`);

  // Layered hills / waves.
  for (let layer = 0; layer < 3; layer++) {
    const baseY = h * (0.58 + layer * 0.1 + rnd() * 0.03);
    const amp = s * (0.05 + rnd() * 0.07);
    let d = `M 0 ${h} L 0 ${baseY.toFixed(0)}`;
    const steps = 6;
    for (let i = 1; i <= steps; i++) {
      const x = (w / steps) * i;
      const y = baseY + Math.sin(i * (1.1 + rnd()) + layer * 2 + hash[7]) * amp;
      const cx = x - w / steps / 2;
      const cy = y + Math.cos(i * 1.7 + rnd() * 6) * amp;
      d += ` Q ${cx.toFixed(0)} ${cy.toFixed(0)} ${x.toFixed(0)} ${y.toFixed(0)}`;
    }
    d += ` L ${w} ${h} Z`;
    const lh = (hue + layer * 28 + 200) % 360;
    P.push(`<path d="${d}" fill="hsl(${lh.toFixed(0)},60%,${(9 + layer * 5).toFixed(0)}%)" opacity="${(0.9 - layer * 0.14).toFixed(2)}"/>`);
  }

  // Star-like specks.
  for (let i = 0; i < 60; i++) {
    const x = rnd() * w;
    const y = rnd() * h * 0.62;
    const r = 0.7 + rnd() * 2.2;
    P.push(`<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${r.toFixed(1)}" fill="#fff" opacity="${(0.12 + rnd() * 0.5).toFixed(2)}"/>`);
  }

  // Caption panel.
  const fontSize = Math.max(16, Math.round(s * 0.032));
  const pad = Math.round(s * 0.06);
  const lines = wrapText(prompt || "Untitled image", Math.round((w - pad * 2) / (fontSize * 0.56)), 3);
  const capTop = h - pad - lines.length * fontSize * 1.28 - fontSize * 1.6;
  P.push(`<rect x="0" y="${(capTop - pad).toFixed(0)}" width="${w}" height="${(h - capTop + pad).toFixed(0)}" fill="url(#fade)"/>`);
  lines.forEach((line, i) => {
    P.push(`<text x="${pad}" y="${(capTop + fontSize + i * fontSize * 1.28).toFixed(0)}" font-family="system-ui, 'Segoe UI', Arial, sans-serif" font-size="${fontSize}" font-weight="600" fill="#ffffff" opacity="0.96">${escXml(line)}</text>`);
  });
  const footY = h - pad * 0.7;
  P.push(`<text x="${pad}" y="${footY.toFixed(0)}" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="${Math.max(11, Math.round(fontSize * 0.5))}" letter-spacing="2" fill="#ffffff" opacity="0.68">FUSIONRELAY · DEMO IMAGE · ${w}×${h}</text>`);
  P.push(`</svg>`);
  return P.join("\n");
}
