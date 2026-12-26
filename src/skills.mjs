/**
 * Skills: reusable instruction packs the router adds to the system prompt.
 * Parses arbitrary SKILL.md files (YAML frontmatter + Markdown headings) into
 * Universal Skill Sections (whenToUse, workflow, rules, verification, examples, commands)
 * and matches relevant skills cleanly for Chat, Agent, and Think modes.
 */
import { HttpError } from "./util.mjs";

const MAX_SKILLS = 60;
const MAX_BYTES = 300_000;
const MAX_PROMPT_CHARS = 14_000;
const FETCH_TIMEOUT_MS = 15_000;

export const UNIVERSAL_SECTION_KEYS = ["whenToUse", "workflow", "rules", "verification", "examples", "commands"];
export const UNIVERSAL_SECTION_LABELS = {
  whenToUse: "When to use",
  workflow: "Workflow",
  rules: "Rules & Constraints",
  verification: "Output & Verification",
  examples: "Examples",
  commands: "Commands",
};

function clip(s, n) {
  const t = String(s ?? "").trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t;
}

export function cleanSkillName(raw) {
  const s = String(raw || "")
    .trim()
    .replace(/\.md$/i, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return s.slice(0, 60) || "skill";
}

function firstMeaningfulLine(body) {
  for (const line of String(body || "").split(/\r?\n/)) {
    const t = line.replace(/^[#>\-*\s]+/, "").trim();
    if (t && !/^```/.test(t)) return clip(t, 160);
  }
  return "";
}

function splitListValues(raw) {
  return String(raw || "")
    .replace(/^\[|\]$/g, "")
    .split(/[,\n]/)
    .map((x) => x.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

function classifyHeading(heading) {
  const h = String(heading || "").toLowerCase().trim();
  if (/^(when\s+to\s+use|triggers?|scope|applicability|activation|use\s+cases?|context|purpose|overview|intro|introduction)\b/.test(h)) {
    return "whenToUse";
  }
  if (/^(workflow|steps?|process|procedure|instructions?|execution|how\s+to|method|pipeline|implementation|phases?)\b/.test(h)) {
    return "workflow";
  }
  if (/^(rules?|constraints?|guardrails?|guidelines?|principles?|invariants?|must|do\s*(?:and|&|\/)\s*don'?t|anti[- ]?patterns?|avoid|requirements?)\b/.test(h)) {
    return "rules";
  }
  if (/^(output|verification|verify|checklist|quality|validation|testing|tests?|checks?|deliverables?|format|done\s+criteria)\b/.test(h)) {
    return "verification";
  }
  if (/^(examples?|samples?|demos?|templates?|patterns?|snippets?|reference)\b/.test(h)) {
    return "examples";
  }
  if (/^(commands?|slash|cli|shortcuts?|tools?)\b/.test(h)) {
    return "commands";
  }
  return "extra";
}

/**
 * Parse any SKILL.md content into Universal Skill Sections so skills from GitHub,
 * URLs, or manual authoring share a unified, inspectable structure.
 */
export function parseSkillSections(content, meta = {}) {
  const text = String(content || "").replace(/\r\n/g, "\n").trim();
  const buckets = {
    whenToUse: [],
    workflow: [],
    rules: [],
    verification: [],
    examples: [],
    commands: [],
    extra: [],
  };
  const cmds = new Set();
  for (const ln of text.split("\n")) {
    const m = ln.trim().match(/^(\/[a-zA-Z0-9_-]{2,40}(?:\s+[^\n]{0,60})?)$/);
    if (m) cmds.add(m[1]);
  }
  if (Array.isArray(meta.triggers) && meta.triggers.length) {
    buckets.whenToUse.push(`Triggers: ${meta.triggers.join(", ")}`);
  }

  // Split markdown by ## or ### headings while respecting fenced code blocks.
  const lines = text.split("\n");
  let inFence = false;
  let curTitle = "";
  let curBuf = [];
  const sectionsRaw = [];
  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const hm = !inFence ? line.match(/^(#{1,3})\s+(.+?)\s*$/) : null;
    if (hm && hm[1].length >= 2) {
      if (curBuf.join("\n").trim()) {
        sectionsRaw.push({ title: curTitle, body: curBuf.join("\n").trim() });
      }
      curTitle = hm[2].trim();
      curBuf = [];
    } else {
      // Skip top-level # H1 header line from section text unless informative
      if (!curTitle && !inFence && /^#\s+/.test(line)) continue;
      curBuf.push(line);
    }
  }
  if (curBuf.join("\n").trim()) {
    sectionsRaw.push({ title: curTitle, body: curBuf.join("\n").trim() });
  }

  for (const sec of sectionsRaw) {
    const key = sec.title ? classifyHeading(sec.title) : "workflow";
    const chunk = sec.title && key === "extra" ? `### ${sec.title}\n${sec.body}` : sec.body;
    buckets[key].push(chunk);
  }

  const whenToUse = buckets.whenToUse.join("\n\n").trim() || String(meta.description || "").trim();
  const workflow = buckets.workflow.join("\n\n").trim();
  const rules = buckets.rules.join("\n\n").trim();
  const verification = buckets.verification.join("\n\n").trim();
  const examples = buckets.examples.join("\n\n").trim();
  const commands = [...cmds];
  const extra = buckets.extra.join("\n\n").trim();

  const present = [];
  if (whenToUse) present.push("whenToUse");
  if (workflow) present.push("workflow");
  if (rules) present.push("rules");
  if (verification) present.push("verification");
  if (examples) present.push("examples");
  if (commands.length || buckets.commands.length) present.push("commands");

  return {
    whenToUse,
    workflow,
    rules,
    verification,
    examples,
    commands,
    commandsText: buckets.commands.join("\n\n").trim(),
    extra,
    present,
  };
}

/** Read optional YAML frontmatter (name, description, tags, triggers, mode) and return parsed metadata + body. */
export function parseSkillMarkdown(text, fallbackName = "") {
  let raw = String(text ?? "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  if (!raw) throw new HttpError(400, "The skill file is empty.", "bad_skill");
  let name = "";
  let description = "";
  let tags = [];
  let triggers = [];
  let preferredMode = "";
  const fm = raw.match(/^---\n([\s\S]*?)\n---\n?/);
  if (fm) {
    for (const line of fm[1].split("\n")) {
      const m = line.match(/^\s*([a-zA-Z0-9_-]+)\s*:\s*(.*?)\s*$/);
      if (!m) continue;
      const key = m[1].toLowerCase();
      const val = m[2].trim().replace(/^["']|["']$/g, "");
      if (key === "name") name = val;
      if (key === "description") description = val;
      if (key === "tags" || key === "keywords") tags = splitListValues(val);
      if (key === "triggers" || key === "when_to_use") triggers = splitListValues(val);
      if (key === "mode") preferredMode = val.toLowerCase();
    }
    raw = raw.slice(fm[0].length).trim();
  }
  if (!raw) throw new HttpError(400, "The skill file has no instructions after the header.", "bad_skill");
  const h1 = raw.match(/^#\s+(.+)$/m);
  if (!name) name = fallbackName || (h1 ? h1[1] : "");
  if (!description) description = firstMeaningfulLine(raw.replace(/^#.*$/m, "")) || firstMeaningfulLine(raw);
  const content = raw.slice(0, MAX_BYTES);
  const sections = parseSkillSections(content, { name, description, triggers });
  return {
    name: cleanSkillName(name || fallbackName || "skill"),
    displayName: clip(name || fallbackName || "skill", 80),
    description: clip(description, 220),
    tags: tags.slice(0, 12),
    triggers: triggers.slice(0, 12),
    preferredMode,
    sections,
    content,
  };
}

export function skillFromContent({ name, description, content, source = "manual" }) {
  const parsed = parseSkillMarkdown(content, cleanSkillName(name || "skill"));
  return {
    id: "skl_" + Math.random().toString(36).slice(2, 10),
    name: parsed.name,
    displayName: clip(name || parsed.displayName || parsed.name, 80),
    description: clip(description || parsed.description, 220),
    tags: parsed.tags,
    triggers: parsed.triggers,
    preferredMode: parsed.preferredMode,
    sections: parsed.sections,
    content: parsed.content,
    source,
    sourceUrl: "",
    enabled: true,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export function normalizeSkill(sk) {
  if (!sk || typeof sk !== "object") return null;
  const content = String(sk.content || "").trim();
  if (!content) return null;
  const name = cleanSkillName(sk.name || sk.displayName || "skill");
  const description = clip(sk.description || firstMeaningfulLine(content), 220);
  const triggers = Array.isArray(sk.triggers) ? sk.triggers.slice(0, 12) : [];
  const tags = Array.isArray(sk.tags) ? sk.tags.slice(0, 12) : [];
  const sections = parseSkillSections(content, { name, description, triggers });
  return {
    id: sk.id || "skl_" + Math.random().toString(36).slice(2, 10),
    name,
    displayName: clip(sk.displayName || name, 80),
    description,
    tags,
    triggers,
    preferredMode: String(sk.preferredMode || ""),
    sections,
    content,
    source: sk.source || "manual",
    sourceUrl: sk.sourceUrl || "",
    enabled: sk.enabled !== false,
    createdAt: sk.createdAt || Date.now(),
    updatedAt: sk.updatedAt || sk.createdAt || Date.now(),
  };
}

export function publicSkill(sk) {
  const content = String(sk.content || "");
  const lines = content.split(/\r?\n/).filter((l) => l.trim()).length;
  const sections = sk.sections || parseSkillSections(content, sk);
  return {
    id: sk.id,
    name: sk.name,
    displayName: sk.displayName || sk.name,
    description: sk.description || "",
    tags: sk.tags || [],
    triggers: sk.triggers || [],
    preferredMode: sk.preferredMode || "",
    sections,
    sectionCount: (sections.present || []).length,
    content,
    source: sk.source || "manual",
    sourceUrl: sk.sourceUrl || "",
    enabled: sk.enabled !== false,
    chars: content.length,
    lines,
    createdAt: sk.createdAt || 0,
    updatedAt: sk.updatedAt || sk.createdAt || 0,
  };
}

/** Save or update a skill in state.skills. Same name updates the old entry. */
export function upsertSkill(state, skill) {
  state.skills ||= [];
  const oldIdx = state.skills.findIndex((x) => x && x.name === skill.name);
  if (oldIdx >= 0) {
    const old = state.skills[oldIdx];
    const merged = { ...old, ...skill, id: old.id, createdAt: old.createdAt || skill.createdAt, updatedAt: Date.now() };
    state.skills[oldIdx] = merged;
    return { skill: merged, updated: true };
  }
  if (state.skills.length >= MAX_SKILLS) {
    throw new HttpError(400, `Skill limit reached (${MAX_SKILLS}). Remove one first.`, "limit");
  }
  state.skills.push(skill);
  return { skill, updated: false };
}

export function findSkill(state, key) {
  const k = String(key || "").trim().toLowerCase();
  if (!k) return null;
  return (
    (state.skills || []).find((s) => s.id.toLowerCase() === k) ||
    (state.skills || []).find((s) => s.name === k || s.displayName.toLowerCase() === k) ||
    (state.skills || []).find((s) => s.name.toLowerCase().includes(k)) ||
    null
  );
}

const STOP_WORDS = new Set(["the", "and", "for", "with", "that", "this", "from", "into", "when", "use", "using", "your", "you", "will", "are", "can", "all", "any", "not", "only", "make", "create", "build"]);

function tokenize(s) {
  return [...new Set(String(s || "").toLowerCase().split(/[^a-z0-9_+#.-]+/).filter((w) => w.length >= 3 && !STOP_WORDS.has(w)))];
}

/**
 * Score & resolve enabled skills against the user's request, returning both:
 *  - `text`: structured prompt text formatted into Universal Skill Sections
 *  - `applied`: telemetry list of active skills + matched reasons + sections present
 */
export function resolveSkillsContext(state, { userText = "", mode = "chat", task = "" } = {}) {
  const list = (state?.skills || []).filter((s) => s && s.enabled !== false && String(s.content || "").trim());
  if (!list.length) return { text: "", applied: [] };

  const query = String(userText || "").toLowerCase();
  const queryTokens = new Set(tokenize(query));
  const explicitMention = (s) => {
    const nm = String(s.name || "").toLowerCase();
    const dn = String(s.displayName || "").toLowerCase();
    return (nm && query.includes(nm)) || (dn && dn.length >= 3 && query.includes(dn));
  };

  const scored = list.map((s, idx) => {
    const sec = s.sections || parseSkillSections(s.content, s);
    const metaHaystack = `${s.name} ${s.displayName} ${s.description} ${(s.tags || []).join(" ")} ${(s.triggers || []).join(" ")} ${sec.whenToUse || ""}`;
    const skillTokens = tokenize(metaHaystack);
    const bodyTokens = tokenize(`${sec.workflow || ""} ${sec.rules || ""} ${sec.verification || ""}`);

    let score = 0;
    const matched = [];
    if (explicitMention(s)) {
      score += 50;
      matched.push("explicit");
    }
    for (const trig of s.triggers || []) {
      const t = trig.toLowerCase().trim();
      if (t && query.includes(t)) {
        score += 24;
        matched.push(t);
      }
    }
    for (const tk of skillTokens) {
      if (queryTokens.has(tk)) {
        score += 8;
        if (!matched.includes(tk)) matched.push(tk);
      }
    }
    for (const tk of bodyTokens) {
      if (queryTokens.has(tk)) score += 2;
    }
    if (s.preferredMode && s.preferredMode.split(/[,\s]+/).filter(Boolean).includes(mode)) {
      score += 10;
      matched.push(`mode:${mode}`);
    }
    if (task && metaHaystack.toLowerCase().includes(String(task).toLowerCase())) score += 5;

    // Every enabled skill remains eligible as fallback (default baseline score = 1), sorted by relevance.
    return {
      skill: s,
      sec,
      score,
      matched: matched.slice(0, 6),
      order: idx,
    };
  });

  scored.sort((a, b) => b.score - a.score || a.order - b.order);

  const header =
    "Installed skills (structured by Universal Skill Sections). " +
    "Follow matching skills carefully across their Workflow, Rules & Constraints, and Output & Verification gates while prioritizing the user's direct prompt.\n";
  let out = header;
  let used = out.length;
  const applied = [];

  for (const item of scored) {
    const { skill: s, sec, score, matched } = item;
    const parts = [`\n## Skill: ${s.displayName || s.name} (${s.name})`];
    if (sec.whenToUse) parts.push(`### When to use\n${sec.whenToUse}`);
    if (sec.workflow) parts.push(`### Workflow\n${sec.workflow}`);
    if (sec.rules) parts.push(`### Rules & Constraints\n${sec.rules}`);
    if (sec.verification) parts.push(`### Output & Verification\n${sec.verification}`);
    if (sec.examples) parts.push(`### Examples\n${sec.examples}`);
    if (sec.extra) parts.push(sec.extra);
    if (!sec.workflow && !sec.rules && !sec.verification && !sec.extra) {
      parts.push(s.content);
    }
    let block = parts.join("\n") + "\n";
    if (used + block.length > MAX_PROMPT_CHARS) {
      // Compact fallback if many large skills are enabled simultaneously
      const remain = MAX_PROMPT_CHARS - used;
      if (remain < 260) break;
      block = clip(block, remain - 20) + "\n";
    }
    out += block;
    used += block.length;
    applied.push({
      id: s.id,
      name: s.name,
      displayName: s.displayName || s.name,
      score,
      matched,
      sections: sec.present || [],
      reason: matched.length ? `matched: ${matched.join(", ")}` : "enabled skill",
    });
  }

  return { text: out.trim(), applied };
}

/** Backwards-compatible wrapper returning formatted prompt instructions for enabled skills. */
export function skillsInstruction(state, ctx = {}) {
  return resolveSkillsContext(state, ctx).text;
}

/* ----------------------------- Remote install ----------------------------- */

function rawGithubUrl(owner, repo, ref, filePath) {
  return `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(ref || "HEAD")}/${filePath
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
}

/** Understand GitHub links, raw links, direct file links, and owner/repo shorthand. */
export function parseSkillSource(input) {
  const raw = String(input || "").trim();
  if (!raw) throw new HttpError(400, "Paste a GitHub link or a skill file URL.", "bad_source");
  const gh = raw.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:\/(tree|blob)\/([^/\s]+)(?:\/([^\s#?]*))?)?\/?(?:[?#].*)?$/i);
  if (gh) {
    return {
      kind: "github",
      owner: gh[1],
      repo: gh[2],
      ref: gh[4] || "HEAD",
      subpath: (gh[5] || "").replace(/\/+$/, ""),
      raw,
    };
  }
  if (/^https?:\/\//i.test(raw) || /^[\w.-]+\.[a-z]{2,}\//i.test(raw)) {
    return { kind: "raw", url: /^https?:\/\//i.test(raw) ? raw : "https://" + raw, raw };
  }
  if (/^[\w.-]+\/[\w.-]+$/.test(raw)) {
    return { kind: "github", owner: raw.split("/")[0], repo: raw.split("/")[1], ref: "HEAD", subpath: "", raw };
  }
  throw new HttpError(400, "Use a GitHub link (github.com/owner/repo), a raw SKILL.md URL, or owner/repo.", "bad_source");
}

function assertSafeUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new HttpError(400, "That is not a valid URL.", "bad_source");
  }
  if (!/^https?:$/.test(u.protocol)) throw new HttpError(400, "Only http and https links are supported.", "bad_source");
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h === "::1" || h === "0.0.0.0" || /^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) {
    throw new HttpError(400, "Local network URLs are not allowed for skill installs.", "bad_source");
  }
}

async function fetchText(url) {
  assertSafeUrl(url);
  let res;
  try {
    res = await fetch(url, {
      headers: { "User-Agent": "FusionRelay-Skills", Accept: "text/plain, text/markdown, application/json, */*" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: "follow",
    });
  } catch (e) {
    throw new HttpError(502, `Could not download the skill: ${e?.message || "network error"}`, "fetch_failed");
  }
  if (!res.ok) throw new HttpError(res.status === 404 ? 404 : 502, `Skill download failed (HTTP ${res.status}).`, "fetch_failed");
  const len = Number(res.headers.get("content-length") || 0);
  if (len > MAX_BYTES) throw new HttpError(400, "The skill file is too large (over 300 KB).", "too_big");
  const text = (await res.text()).slice(0, MAX_BYTES);
  const ct = String(res.headers.get("content-type") || "");
  if (/text\/html/i.test(ct) && /<html[\s>]/i.test(text) && !/github\.com\/[^/]+\/[^/]+\/blob\//i.test(url)) {
    throw new HttpError(400, "That link is a web page, not a skill file. Use the GitHub repository link or the raw file link.", "not_markdown");
  }
  return text;
}

async function githubTree(owner, repo, ref) {
  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`, {
      headers: { "User-Agent": "FusionRelay-Skills", Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.tree) ? data.tree : [];
  } catch {
    return [];
  }
}

/** Download one skill from GitHub or a raw URL and parse it. */
export async function installFromSource(input) {
  const src = parseSkillSource(input);
  let text = "";
  let url = src.raw;
  let fallback = src.kind === "github" ? src.repo : (src.url.split("?")[0].split("#")[0].split("/").pop() || "skill").replace(/\.(md|markdown|txt)$/i, "");

  if (src.kind === "github") {
    const sub = src.subpath ? src.subpath.replace(/\/+$/, "") + "/" : "";
    const tries = [];
    if (/\.(md|markdown|txt)$/i.test(src.subpath)) tries.push(rawGithubUrl(src.owner, src.repo, src.ref, src.subpath));
    else {
      tries.push(rawGithubUrl(src.owner, src.repo, src.ref, sub + "SKILL.md"));
      tries.push(rawGithubUrl(src.owner, src.repo, src.ref, sub + "skill.md"));
      tries.push(rawGithubUrl(src.owner, src.repo, src.ref, sub + "README.md"));
    }
    let lastErr = null;
    for (const u of tries) {
      try {
        text = await fetchText(u);
        url = u;
        if (tries[tries.length - 1] === u && /README\.md$/i.test(u) && !/^---[\s\S]*?name\s*:/i.test(text)) {
          text = "";
          lastErr = new HttpError(404, "No SKILL.md found in this repository.", "fetch_failed");
          continue;
        }
        break;
      } catch (e) {
        lastErr = e;
      }
    }
    if (!text) {
      const tree = await githubTree(src.owner, src.repo, src.ref);
      const files = tree
        .map((t) => t.path)
        .filter((p) => p && /(^|\/)skill\.md$/i.test(p) && (!src.subpath || p.startsWith(src.subpath)))
        .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
      for (const p of files.slice(0, 6)) {
        try {
          const u = rawGithubUrl(src.owner, src.repo, src.ref, p);
          text = await fetchText(u);
          url = u;
          fallback = p.split("/").slice(-2, -1)[0] || fallback;
          break;
        } catch {}
      }
      if (!text) {
        if (lastErr instanceof HttpError && lastErr.status === 404) {
          throw new HttpError(404, "No SKILL.md file found in this GitHub repository.", "not_found");
        }
        throw lastErr || new HttpError(404, "Could not find a skill in that link.", "not_found");
      }
    }
  } else {
    text = await fetchText(src.url);
  }

  const parsed = parseSkillMarkdown(text, fallback);
  return {
    id: "skl_" + Math.random().toString(36).slice(2, 10),
    name: parsed.name,
    displayName: parsed.displayName,
    description: parsed.description,
    tags: parsed.tags,
    triggers: parsed.triggers,
    preferredMode: parsed.preferredMode,
    sections: parsed.sections,
    content: parsed.content,
    source: src.kind === "github" ? "github" : "url",
    sourceUrl: url || src.raw,
    enabled: true,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}
