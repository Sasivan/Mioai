/* ============================================================
   Interactive Agent Automation Helpers
   Powered by @openai/agents (github.com/openai/openai-agents-js)
   and zod (github.com/colinhacks/zod) for schema-validated tools.
   - Tool execution: files, terminal, web search, Blood Browser
     scraper, and persistent cross-chat memory (@orama/orama).
   - Permission modes: manual | ask | auto
   - Structured UI blocks: <think>, <options>, <action>
   ============================================================ */

import fs from "node:fs";
import path from "node:path";
import { exec } from "node:child_process";
import { promisify } from "node:util";
import { tool as openaiTool } from "@openai/agents";
import { z } from "zod";
import { webSearch } from "./search.mjs";
import { readPage, hasBloodBrowser, bloodBrowse } from "./web.mjs";

export const AGENT_ENGINE = "@openai/agents (openai/openai-agents-js)";

const execAsync = promisify(exec);
const READ_ONLY_TOOLS = new Set(["list_files", "read_file", "web_search", "scrape_url", "memory_recall", "memory_save"]);

export const TOOL_SCHEMAS = {
  list_files: z.object({ path: z.string().optional().default("") }),
  read_file: z.object({ path: z.string().min(1) }),
  write_file: z.object({ path: z.string().min(1), content: z.string() }),
  run_command: z.object({ command: z.string().min(1).max(1000) }),
  web_search: z.object({ query: z.string().min(1).max(240) }),
  scrape_url: z.object({ url: z.string().url(), browser: z.boolean().optional(), mode: z.enum(["markdown", "links", "tables"]).optional() }),
  memory_recall: z.object({ query: z.string().optional().default("") }),
  memory_save: z.object({ content: z.string().min(2).max(600) }),
};

/** Build typed @openai/agents FunctionTool definitions bound to the current workspace context. */
export function buildAgentTools(ctx = {}) {
  return [
    openaiTool({
      name: "list_files",
      description: "List files and folders inside the workspace project directory.",
      parameters: TOOL_SCHEMAS.list_files,
      execute: async (args) => executeAgentTool({ tool: "list_files", args }, ctx),
    }),
    openaiTool({
      name: "read_file",
      description: "Read a file inside the workspace project directory.",
      parameters: TOOL_SCHEMAS.read_file,
      execute: async (args) => executeAgentTool({ tool: "read_file", args }, ctx),
    }),
    openaiTool({
      name: "write_file",
      description: "Create or overwrite a non-protected file in the workspace project.",
      parameters: TOOL_SCHEMAS.write_file,
      execute: async (args) => executeAgentTool({ tool: "write_file", args }, ctx),
    }),
    openaiTool({
      name: "run_command",
      description: "Run a shell command inside the workspace project root.",
      parameters: TOOL_SCHEMAS.run_command,
      execute: async (args) => executeAgentTool({ tool: "run_command", args }, ctx),
    }),
    openaiTool({
      name: "web_search",
      description: "Search the live web using DuckDuckGo HTML, Bing News RSS, GitHub, and Wikipedia.",
      parameters: TOOL_SCHEMAS.web_search,
      execute: async (args) => executeAgentTool({ tool: "web_search", args }, ctx),
    }),
    openaiTool({
      name: "scrape_url",
      description: "Read and extract markdown, links, or tables from a URL via Blood Browser or Readability.",
      parameters: TOOL_SCHEMAS.scrape_url,
      execute: async (args) => executeAgentTool({ tool: "scrape_url", args }, ctx),
    }),
    openaiTool({
      name: "memory_recall",
      description: "Search persistent cross-chat memory powered by @orama/orama.",
      parameters: TOOL_SCHEMAS.memory_recall,
      execute: async (args) => executeAgentTool({ tool: "memory_recall", args }, ctx),
    }),
    openaiTool({
      name: "memory_save",
      description: "Save a durable user fact or preference to persistent cross-chat memory.",
      parameters: TOOL_SCHEMAS.memory_save,
      execute: async (args) => executeAgentTool({ tool: "memory_save", args }, ctx),
    }),
  ];
}

export function buildAgentSystemPrompt({ permission = "manual", memoryContext = "", hasImage = false, wantsCode = false } = {}) {
  const bloodNote = hasBloodBrowser() ? " (Blood Browser headless engine active for JS sites)" : "";
  const permRule =
    permission === "auto"
      ? "Permission mode is AUTO: work autonomously step-by-step. Use read-only tools (`list_files`, `read_file`, `web_search`, `scrape_url`, `memory_recall`) and workspace mutations (`write_file`, `run_command`) whenever needed, verify what you built/edited, and finish with a crisp summary of results."
      : permission === "ask"
        ? "Permission mode is ASK: read-only tools (`list_files`, `read_file`, `web_search`, `scrape_url`, `memory_recall`) run immediately so you can inspect context. Whenever a workspace mutation (`write_file` or `run_command`) is needed, ALWAYS emit a single `<action>{...}</action>` block and wait for the user's explicit Allow/Deny confirmation."
        : "Permission mode is MANUAL: NEVER execute tools automatically and do NOT claim commands or file writes already ran. Provide direct code/analysis in your reply, and if a workspace action would help, propose it clearly or end with `<action>{...}</action>` / `<options>{...}</options>` so the user chooses what to approve.";
  const parts = [
    "You are an interactive Agent inside FusionRelay (SDK: @openai/agents) with workspace tools: files (list_files, read_file, write_file), terminal (run_command), web search & scraper" + bloodNote + " (web_search, scrape_url), and persistent cross-chat memory (memory_recall, memory_save).",
    permRule,
    "CRITICAL — Running code live in the browser: FusionRelay has a built-in Live Preview panel that executes single-file HTML/CSS/JS immediately. When the user asks to run/preview/show/replicate code live in the browser (even with typos like 'rbrowser' or 'broswer') — including converting Python/curses/CLI animations — DO NOT send them to Replit/Colab/WebR. Immediately write a complete, self-contained runnable HTML/CSS/JS version inside a fenced ```html code block (`<!doctype html>...</html>`) so it launches live right here! Only use `run_command` if they explicitly ask for terminal execution.",
    hasImage && wantsCode
      ? "An image is attached for code replication: implement the Verified Visual Blueprint and exact image canvas resolution faithfully inside a single self-contained ```html block."
      : "",
    "Always include a brief user-facing explanation outside `<action>`, `<options>`, and `<think>` tags — never return only control tags.",
    "When calling a tool, emit one concise JSON block:\n<action>{\"tool\":\"list_files|read_file|write_file|run_command|web_search|scrape_url|memory_save\",\"args\":{...},\"reason\":\"short reason\"}</action>",
    "When a request is ambiguous OR when 2-4 crisp next-step choices help the user continue, end your reply AFTER all closing code fences (```) on a new line with:\n<options>{\"question\":\"Optional short question\",\"multi\":false,\"options\":[\"Choice 1\",\"Choice 2\",\"Choice 3\"]}</options>",
    "Never output raw citation markers like 【1†L1-L4】. Never place `<options>` or `<action>` inside a code block. Never generate images, audio, or video unless explicitly selected or confirmed. Do not generate unnecessary PDFs.",
  ].filter(Boolean);
  if (memoryContext) parts.push(memoryContext);
  return parts.join("\n\n");
}

/** Extract <action> tool request JSON block if present. */
export function parseActionBlock(text) {
  const m = String(text || "").match(/<action>\s*(\{[\s\S]*?\})\s*<\/action>/i);
  if (!m) return null;
  try {
    const j = JSON.parse(m[1]);
    if (!j || typeof j.tool !== "string") return null;
    return {
      tool: j.tool.trim(),
      args: j.args && typeof j.args === "object" ? j.args : {},
      reason: String(j.reason || "").trim().slice(0, 180),
      raw: m[0],
    };
  } catch {
    return null;
  }
}

/** Extract interactive <options> block for MCQ/clarification cards. */
export function parseOptionsBlock(text) {
  const m = String(text || "").match(/<options>\s*(\{[\s\S]*?\})\s*<\/options>/i);
  if (!m) return null;
  try {
    const j = JSON.parse(m[1]);
    const options = Array.isArray(j.options) ? j.options.map((o) => String(o || "").trim()).filter(Boolean).slice(0, 6) : [];
    if (!options.length) return null;
    return {
      question: String(j.question || "").trim().slice(0, 220),
      multi: j.multi === true,
      options,
    };
  } catch {
    return null;
  }
}

/** Strip internal control tags (<action>, <options>) and raw citation tokens while keeping user-facing markdown. */
export function stripControlTags(text) {
  return String(text || "")
    .replace(/<action>\s*\{[\s\S]*?\}\s*<\/action>/gi, "")
    .replace(/<options>\s*\{[\s\S]*?\}\s*<\/options>/gi, "")
    .replace(/<(?:action|options)>\s*\{[\s\S]*$/gi, "")
    .replace(/【[^】]*】/g, "")
    .trim();
}

export function isReadOnlyTool(tool) {
  return READ_ONLY_TOOLS.has(String(tool || ""));
}

/**
 * Execute one agent workspace tool safely inside projectRoot, validating args with its Zod schema.
 * Returns { ok, tool, summary, output, engine }.
 */
export async function executeAgentTool(action, { root, memory, listProjectFiles, readProjectFile, projectPath, relToRoot, signal } = {}) {
  const tool = String(action?.tool || "").trim();
  const rawArgs = action?.args || {};
  try {
    const schema = TOOL_SCHEMAS[tool];
    if (!schema) {
      return { ok: false, tool, engine: AGENT_ENGINE, summary: `Unknown tool: ${tool}`, output: "Supported tools: list_files, read_file, write_file, run_command, web_search, scrape_url, memory_recall, memory_save." };
    }
    const args = schema.parse(rawArgs);

    if (tool === "list_files") {
      const res = listProjectFiles(args.path || "");
      const entries = (res.entries || []).slice(0, 60).map((e) => {
        const isDir = !!(e.dir || e.type === "dir" || e.kind === "dir" || e.isDir);
        return `${isDir ? "[dir]" : "[file]"} ${e.name}${!isDir && e.size != null ? ` (${e.size}B)` : ""}`;
      });
      return { ok: true, tool, engine: AGENT_ENGINE, summary: `Listed ${entries.length} item(s) in /${res.path || ""}`, output: entries.join("\n") || "(empty)" };
    }
    if (tool === "read_file") {
      const res = readProjectFile(args.path);
      const body = String(res.content || "").slice(0, 6000);
      return { ok: true, tool, engine: AGENT_ENGINE, summary: `Read ${res.path} (${res.size}B)`, output: body };
    }
    if (tool === "write_file") {
      const abs = projectPath(args.path, { allowRoot: false });
      const rel = relToRoot(abs);
      if (rel === "data" || rel.startsWith("data/") || rel.split("/").some((seg) => seg.startsWith("."))) {
        throw new Error("Protected path cannot be overwritten by the agent.");
      }
      if (Buffer.byteLength(args.content) > 512_000) throw new Error("File content exceeds 512 KB agent limit.");
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, args.content, "utf8");
      return { ok: true, tool, engine: AGENT_ENGINE, summary: `Wrote ${rel} (${Buffer.byteLength(args.content)}B)`, output: `Saved ${rel}` };
    }
    if (tool === "run_command") {
      const command = args.command.trim();
      const blocked = /\b(rm\s+-rf\s+\/|mkfs|dd\s+if=|shutdown|reboot|:(\(\)|\|))\b/i;
      if (blocked.test(command)) throw new Error("Command blocked by safety policy.");
      const { stdout, stderr } = await execAsync(command, {
        cwd: root,
        timeout: 15000,
        maxBuffer: 1_000_000,
        signal,
      });
      const out = [stdout, stderr ? `\n[stderr]\n${stderr}` : ""].join("").trim().slice(0, 4000);
      return { ok: true, tool, engine: AGENT_ENGINE, summary: `Ran: ${command.slice(0, 60)}`, output: out || "(no output)" };
    }
    if (tool === "web_search") {
      const r = await webSearch(args.query, { signal, limit: 6 });
      const lines = (r.results || []).map((it, i) => `[${i + 1}] ${it.title} — ${it.url}\n${it.snippet || ""}`);
      return { ok: true, tool, engine: AGENT_ENGINE, summary: `Searched "${args.query}" via ${r.engine || "web"} (${r.results.length})`, output: lines.join("\n\n") || "No results found." };
    }
    if (tool === "scrape_url") {
      const preferBrowser = args.browser !== false && hasBloodBrowser();
      const page = preferBrowser
        ? { url: args.url, text: await bloodBrowse(args.url, args.mode || "markdown"), engine: "blood-browser" }
        : await readPage(args.url, { signal });
      const text = String(page?.text || "").slice(0, 5000);
      if (!text) return { ok: false, tool, engine: AGENT_ENGINE, summary: `Could not read ${args.url}`, output: page?.error || "Empty page" };
      return { ok: true, tool, engine: AGENT_ENGINE, summary: `Scraped ${args.url} (${page.engine || "web"})`, output: text };
    }
    if (tool === "memory_recall") {
      const items = memory ? memory.recall(args.query || "", { limit: 6 }) : [];
      return { ok: true, tool, engine: AGENT_ENGINE, summary: `Recalled ${items.length} memory item(s)`, output: items.map((m) => `- [${m.kind}] ${m.content}`).join("\n") || "(no matching memory)" };
    }
    if (tool === "memory_save") {
      if (!memory) throw new Error("Memory store unavailable");
      const saved = memory.add({ content: args.content, kind: "pinned", role: "user", importance: 3.0 });
      return { ok: true, tool, engine: AGENT_ENGINE, summary: "Saved to memory", output: saved?.content || args.content };
    }
    return { ok: false, tool, engine: AGENT_ENGINE, summary: `Unknown tool: ${tool}`, output: "Unsupported tool." };
  } catch (e) {
    return { ok: false, tool, engine: AGENT_ENGINE, summary: `${tool} failed`, output: String(e?.message || e).slice(0, 800) };
  }
}

export function suggestFollowUpOptions({ prompt = "", task = "chat", mode = "chat", permission = "manual", hasMediaPrompt = false } = {}) {
  if (hasMediaPrompt) {
    return {
      question: "How would you like to proceed?",
      multi: false,
      options: ["Generate image", "Generate audio", "Generate video", "Answer with text instead"],
    };
  }
  const p = String(prompt || "").trim().toLowerCase();
  if (mode === "agent" && permission === "manual" && /\b(file|folder|code|edit|run|test|install|build|fix|create|terminal)\b/.test(p)) {
    return {
      question: "Run this with agent tools?",
      multi: false,
      options: ["Switch to Ask mode and run", "List project files first", "Just give me the code"],
    };
  }
  if (task === "code") {
    return {
      question: "Next step?",
      multi: false,
      options: ["Add error handling & edge cases", "Write unit tests", "Explain step by step"],
    };
  }
  if (task === "long") {
    return {
      question: "Explore further?",
      multi: false,
      options: ["Summarize in 3 bullets", "Give concrete examples", "Compare alternatives in a table"],
    };
  }
  return null;
}

/** Skip web search for self-contained coding or "run above code live in browser" follow-ups so search junk doesn't derail the model. */
export function isImageFollowupPrompt(text) {
  const t = String(text || "").trim().toLowerCase();
  if (!t) return false;
  return (
    /\b(this|that|my|the|above|aoove|abve|prev|previous|last|same|smae|uploaded|attached|like|from|of)\s+(img|image|iamge|imge|imae|imgae|photo|pic|picture|screenshot|attachment)\b/i.test(t) ||
    /\b(replicate|recreate|copy|clone|animate|describe|identify|explain|analy[sz]e|verify|check)\b[^.!?\n]{0,45}\b(img|image|iamge|imge|imae|imgae|photo|pic|picture|screenshot|above|aoove|it)\b/i.test(t) ||
    /\b(img|image|iamge|imge|imae|imgae|photo|pic|picture)\s+(above|aoove|below|i\s+(?:gave|agve|sent|uploaded))\b/i.test(t) ||
    /^(re?t?r?y|rety|retyry|try again|redo|again)\b/i.test(t)
  );
}

export function shouldSkipWebSearchForPrompt(text, messages = []) {
  const t = String(text || "").trim().toLowerCase();
  if (!t) return false;
  const wordCount = t.split(/\s+/).filter(Boolean).length;
  // Skip web search for short conversational retries/continuations (including typos like "rety", "retyry", "retry fro aoove image").
  if (
    wordCount <= 6 &&
    /^(re?t?r?y|rety|retyry|try again|redo|again|continue|go on|next|more|yes|no|ok|okay|thanks|thank you|fix it|run it|show it|preview it)\b/.test(t) &&
    !/\b(202\d|latest|news|price|banner|docs?|release|version)\b/.test(t)
  ) {
    return true;
  }
  // Skip text web search when the user asks about or wants to replicate/animate an uploaded image.
  const refersToUploadedImg = /\b(this|that|my|above|aoove|abve|prev|previous|last|same|smae|like|from)\s+(img|image|iamge|imge|imae|imgae|photo|pic|picture|screenshot|attachment)\b|\b(replicate|recreate|animate)\b[^.!?\n]{0,45}\b(img|image|iamge|imge|imae|imgae|photo|pic|picture|screenshot|code|html|canvas)\b/.test(t);
  if (refersToUploadedImg && wordCount <= 12 && !/\b(202\d|price|news|release\s+date|banner)\b/.test(t)) {
    return true;
  }
  // Explicit web search words always allow search.
  if (/\b(search|google|latest|today|news|202\d|price|release date|banner|docs?|documentation|lookup|find online|verify online)\b/i.test(t)) {
    return false;
  }
  const hasPrevCode = Array.isArray(messages) && messages.slice(0, -1).some((m) => m?.role === "assistant" && /```/.test(String(m.content || "")));
  if (hasPrevCode && /\b(run|execute|preview|launch|show|open|fix|debug|convert|animate|improvise|improve)\b/.test(t) && /\b(above|that|this|it|code|live|r?brow?ser|web|html|canvas|preview)\b/.test(t)) {
    return true;
  }
  if (/^\s*(give|write|create|build|make|replicate|recreate)\s+(me\s+)?(the\s+)?(a\s+)?(code|script|html|css|js|javascript|python|react|animation|ascii|live)\b/i.test(t)) {
    return true;
  }
  return false;
}

export function detectMediaIntent(text) {
  const t = String(text || "");
  // Never hijack code/HTML/Canvas/ASCII/UI requests into the media generation modal.
  if (/\b(code|cod|html|htlm|css|js|javascript|typescript|canvas|svg|script|python|react|ascii|unicode|braille|web ?page|webpage|website|browser|rbrowser|live\s*preview|replicat\w*|recreat\w*|in\s+code|using\s+(?:html|css|js|canvas))\b/i.test(t)) {
    return null;
  }
  if (/\b(generate|create|make|render|produce)\b[^.!?\n]{0,40}\b(video|clip|animation|movie|reel)\b/i.test(t)) return "video";
  if (/\b(generate|create|make|compose|synthesize|produce)\b[^.!?\n]{0,40}\b(audio|song|music|voice|speech|tts|podcast|sound)\b/i.test(t)) return "audio";
  if (/\b(generate|create|draw|paint|render|sketch)\b[^.!?\n]{0,40}\b(image|images|picture|photo|photograph|illustration|artwork|poster|logo|wallpaper|icon)\b/i.test(t)) return "image";
  if (/\b(draw|sketch|paint)\b\s+(me\s+)?(a|an|the|some)\b/i.test(t)) return "image";
  return null;
}
