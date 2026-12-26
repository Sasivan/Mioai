/**
 * Skills: reusable instruction packs the router adds to the system prompt.
 * A skill is one markdown file (SKILL.md style). It can come from GitHub,
 * any raw URL, or pasted text from the dashboard or chat.
 */
import { HttpError } from "./util.mjs";

const MAX_SKILLS = 60;
const MAX_BYTES = 300_000;
const MAX_PROMPT_CHARS = 14_000;
const FETCH_TIMEOUT_MS = 15_000;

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

/** Read optional YAML frontmatter (name, description) and return the body. */
export function parseSkillMarkdown(text, fallbackName = "") {
  let raw = String(text ?? "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  if (!raw) throw new HttpError(400, "The skill file is empty.", "bad_skill");
  let name = "";
  let description = "";
  const fm = raw.match(/^---\n([\s\S]*?)\n---\n?/);
  if (fm) {
    for (const line of fm[1].split("\n")) {
      const m = line.match(/^\s*([a-zA-Z0-9_-]+)\s*:\s*(.*?)\s*$/);
      if (!m) continue;
      const key = m[1].toLowerCase();
      let val = m[2].trim().replace(/^["']|["']$/g, "");
      if (key === "name") name = val;
      if (key === "description") description = val;
    }
    raw = raw.slice(fm[0].length).trim();
  }
  if (!raw) throw new HttpError(400, "The skill file has no instructions after the header.", "bad_skill");
  const h1 = raw.match(/^#\s+(.+)$/m);
  if (!name) name = fallbackName || (h1 ? h1[1] : "");
  if (!description) description = firstMeaningfulLine(raw.replace(/^#.*$/m, "")) || firstMeaningfulLine(raw);
  return {
    name: cleanSkillName(name || fallbackName || "skill"),
    displayName: clip(name || fallbackName || "skill", 80),
    description: clip(description, 220),
    content: raw.slice(0, MAX_BYTES),
  };
}

export function skillFromContent({ name, description, content, source = "manual" }) {
  const parsed = parseSkillMarkdown(content, cleanSkillName(name || "skill"));
  return {
    id: "skl_" + Math.random().toString(36).slice(2, 10),
    name: parsed.name,
    displayName: clip(name || parsed.displayName || parsed.name, 80),
    description: clip(description || parsed.description, 220),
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
  return {
    id: sk.id || "skl_" + Math.random().toString(36).slice(2, 10),
    name,
    displayName: clip(sk.displayName || name, 80),
    description: clip(sk.description || firstMeaningfulLine(content), 220),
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
  return {
    id: sk.id,
    name: sk.name,
    displayName: sk.displayName || sk.name,
    description: sk.description || "",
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

/** System prompt text for enabled skills, capped so it stays small. */
export function skillsInstruction(state) {
  const list = (state?.skills || []).filter((s) => s && s.enabled !== false && String(s.content || "").trim());
  if (!list.length) return "";
  let out =
    "Installed skills (user-provided instructions). Use a skill when its description matches the user's request. " +
    "Follow its workflow and rules, but keep the user's own request first.\n";
  let used = out.length;
  for (const s of list) {
    const block = `\n## Skill: ${s.displayName || s.name}\n${s.description ? `When to use: ${s.description}\n` : ""}${s.content}\n`;
    if (used + block.length > MAX_PROMPT_CHARS) break;
    out += block;
    used += block.length;
  }
  return out.trim();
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
          // A plain README is not a skill unless it has frontmatter; keep looking.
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
      // Search the repository tree for any SKILL.md (common in skill collections).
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
        } catch {
          // try the next candidate
        }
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
  const skill = {
    id: "skl_" + Math.random().toString(36).slice(2, 10),
    name: parsed.name,
    displayName: parsed.displayName,
    description: parsed.description,
    content: parsed.content,
    source: src.kind === "github" ? "github" : "url",
    sourceUrl: src.raw,
    enabled: true,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  return skill;
}
