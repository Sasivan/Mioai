/* ============================================================
   FusionRelay dashboard — shadcn-style UI, vanilla JS, no build step
   ============================================================ */
(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = (p = "m") => p + "_" + Math.random().toString(36).slice(2, 10);
  const fmtTime = (ts) => new Date(ts).toTimeString().slice(0, 8);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fmtMs = (ms) => (ms == null ? "—" : ms >= 1000 ? (ms / 1000).toFixed(2) + "s" : Math.round(ms) + "ms");

  const STORAGE = {
    chat: "fusionrelay.chat.v1",
    prefs: "fusionrelay.prefs.v1",
  };
  const SIDEBAR = { min: 208, max: 420, def: 260 };

  const ICONS = {
    ext: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>`,
    copy: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>`,
    x: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
    check: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
    alert: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V13M12 16.2v.3"/></svg>`,
    more: `<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>`,
    folder: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`,
    chevron: `<svg class="dd-chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`,
    edit: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17z"/><path d="M13.5 6.5l3 3"/></svg>`,
    move: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7a2 2 0 0 1 2-2h4l2 2.5h6a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M12 11v5M9.5 13.5L12 11l2.5 2.5"/></svg>`,
    trash: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>`,
    mark: `<svg viewBox="0 0 40 40" width="18" height="18" aria-hidden="true"><path d="M20 4l14 16-14 16L6 20z" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M20 13l6.5 7-6.5 7-6.5-7z" fill="currentColor"/></svg>`,
    globe: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3.2 3.6 3.2 14.4 0 18M12 3c-3.2 3.6-3.2 14.4 0 18"/></svg>`,
    plus: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
    terminal: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7 9l3 3-3 3M12.5 15H17"/></svg>`,
    browser: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3.2 3.6 3.2 14.4 0 18M12 3c-3.2 3.6-3.2 14.4 0 18"/></svg>`,
    files: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`,
    fileText: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></svg>`,
    panel: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M14 4v16"/></svg>`,
    stop: `<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>`,
    refresh: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/></svg>`,
    image: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5L5 20"/></svg>`,
    paperclip: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5l-9.2 9.2a5.5 5.5 0 0 1-7.8-7.8l9.2-9.2a3.5 3.5 0 0 1 5 5l-9.2 9.2a1.5 1.5 0 0 1-2.2-2.2l8.5-8.5"/></svg>`,
    scan: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/></svg>`,
    tasks: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/></svg>`,
    trace: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h4l2-5 4 10 2-5h4"/></svg>`,
    play: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 5l11 7-11 7z"/></svg>`,
    pause: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 5v14M16 5v14"/></svg>`,
    brain: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 4a3 3 0 0 0-3 3v.5A2.5 2.5 0 0 0 4 10a2.5 2.5 0 0 0 1 2 3 3 0 0 0 .5 4.5 3 3 0 0 0 3 2.5h1V4zM14.5 4a3 3 0 0 1 3 3v.5A2.5 2.5 0 0 1 20 10a2.5 2.5 0 0 1-1 2 3 3 0 0 1-.5 4.5 3 3 0 0 1-3 2.5h-1V4z"/></svg>`,
    audio: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
    video: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="14" height="12" rx="2"/><path d="M17 10l4-2.5v9L17 14"/></svg>`,
    bookmark: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h14a1 1 0 0 1 1 1v16l-8-4-8 4V5a1 1 0 0 1 1-1z"/></svg>`,
    undo: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M3 13a9 9 0 0 1 15.36-6.36L21 9"/></svg>`,
    redo: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 7v6h-6"/><path d="M21 13a9 9 0 0 0-15.36-6.36L3 9"/></svg>`,
  };

  const STYLE_NOTES = {
    claude: "Clear, thoughtful prose",
    gpt: "Structured and direct",
    concise: "Shortest useful answer",
  };

  const ROUTE_HINTS = {
    auto: "The decision model picks the task (image, code, long text, chat), the best rated model for it, up to 3 backups, and fuses the other best models.",
    decision: "A model reads each request and picks smartest, fastest, balanced, or reliable.",
    fusion: "A panel of models drafts in parallel, then a judge merges one answer.",
    "round-robin": "Rotates models and API keys on every request.",
    balanced: "Scores quality, reliability, and speed. Key rotation stays on.",
    smartest: "Prefers the strongest reasoning models. Key rotation stays on.",
    fastest: "Prefers the lowest-latency models. Key rotation stays on.",
    reliable: "Prefers models with the best success rate. Key rotation stays on.",
    priority: "Follows each model's priority number, then score.",
  };

  const TASK_FOCUS = [
    { id: "all", label: "All", hint: "The decision model picks the task." },
    { id: "fastest", label: "Fastest", hint: "The fastest ready chat model." },
    { id: "vision", label: "Vision", hint: "A vision model reads images and screenshots." },
    { id: "chat", label: "Chat", hint: "General questions and conversation." },
    { id: "code", label: "Code", hint: "Write, fix, and explain code." },
  ];

  const AGENTS = [
    { id: "chat", label: "Chat", hint: "Direct answers and conversation" },
    { id: "agent", label: "Agent", hint: "Plans steps, builds code and files" },
    { id: "think", label: "Think", hint: "Deeper reasoning before answering" },
  ];
  const PERMISSIONS = [
    { id: "manual", label: "Manual" },
    { id: "ask", label: "Ask" },
    { id: "auto", label: "Auto" },
  ];

  /** True when Auto uses Fusion (parallel drafts + decision model judge). */
  function fusionModeOn(st) {
    if (!st) return false;
    return st.settings.strategy === "fusion" || (st.settings.strategy === "auto" && st.settings.auto?.fusion !== false);
  }

  const LEFT_TABS = ["logs", "models"];
  const LEFT_SECTIONS = ["chat", "api", "skills", "media", "connectors"];
  const MODEL_FILTERS = [
    { id: "all", label: "ALL" },
    { id: "image", label: "IMAGE" },
    { id: "code", label: "CODE" },
    { id: "long", label: "LONG TEXT" },
    { id: "chat", label: "CHAT" },
  ];

  const S = {
    state: null,
    model: "auto",
    style: "",
    messages: [],
    busy: false,
    streamAbort: null,
    runs: new Map(),
    viewKey: "",
    canvas: { open: false, msgId: null, idx: 0, mode: "preview", renderToken: 0 },
    canvasHistory: [],
    canvasCursor: -1,
    canvasW: 0,
    docCache: {},
    leftTab: "logs",
    leftSection: "chat",
    modelFilter: "all",
    sidebarW: SIDEBAR.def,
    sidebarCollapsed: false,
    chats: [],
    projects: [],
    chatId: null,
    pendingProjectId: null,
    openProjects: new Set(),
    mediaGiven: [],
    mediaCreated: {},
    mediaLoaded: false,
    virtualPreviewMsg: null,
    confirmAction: null,
    connectors: {
      googleUser: null,
      googleToken: null,
      googleLoading: false,
      driveFiles: [],
      driveLoading: false,
      driveQuery: "",
      gmailMessages: [],
      gmailLoading: false,
      gmailQuery: "",
      githubToken: "",
      githubRepos: [],
      githubLoading: false,
      githubQuery: "topic:artificial-intelligence",
      tab: {
        drive: "browse",
        gmail: "search",
        github: "search",
      },
    },
    openLogs: new Set(),
    openDrafts: {},
    openWork: new Set(),
    dialog: null,
    dialogNotice: null,
    testsRunning: false,
    bench: null,
    benchModel: "auto",
    keyVisible: false,
    webSearch: false,
    agent: "chat",
    permission: "manual",
    attachments: [],
    pendingAnalyzePrompt: "",
    mediaMode: "",
    slashOpen: false,
    panelOpen: false,
    panelTab: "preview",
    term: { lines: [], running: false, abort: null, cwd: "", hist: [], hi: 0 },
    browser: { url: "" },
    ports: [],
    files: { path: "", entries: [], open: null },
    tasks: { items: [], stats: null, timer: null, loading: false, openResult: new Set() },
    memory: { items: [], stats: { total: 0, facts: 0, turns: 0 }, query: "", bloodBrowser: false },
  };

  /* ============================ Small helpers ============================ */

  function toast(message, kind = "ok") {
    const root = $("#toastRoot");
    if (!root) return;
    const el = document.createElement("div");
    el.className = "toast " + (kind === "err" ? "err" : "ok");
    el.innerHTML = `<span class="t-ico">${kind === "err" ? ICONS.alert : ICONS.check}</span><span>${esc(message)}</span>`;
    root.appendChild(el);
    setTimeout(
      () => {
        el.classList.add("out");
        setTimeout(() => el.remove(), 280);
      },
      kind === "err" ? 6000 : 3600,
    );
  }

  async function copyText(text, okMessage = "Copied to clipboard") {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else throw new Error("no clipboard");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch {}
      ta.remove();
    }
    toast(okMessage, "ok");
  }

  async function api(path, options = {}) {
    const opts = { method: options.method || "GET", headers: { ...(options.headers || {}) } };
    if (options.body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(options.body);
    }
    if (options.signal) opts.signal = options.signal;
    const res = await fetch(path, opts);
    let data = null;
    try {
      data = await res.json();
    } catch {}
    if (!res.ok || data?.ok === false) {
      const err = new Error(data?.error?.message || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function strategyLabel(id) {
    return S.state?.strategies?.find((s) => s.id === id)?.label || id;
  }

  function findProvider(id) {
    return S.state?.providers?.find((p) => p.id === id) || null;
  }

  function findModel(key) {
    return S.state?.models?.find((m) => m.key === key) || null;
  }

  function shortModelName(id) {
    const s = String(id || "");
    if (s.length <= 28) return s;
    const tail = s.split("/").pop();
    return tail.length <= 28 ? tail : tail.slice(0, 25) + "…";
  }

  function taskList() {
    return S.state?.tasks?.length ? S.state.tasks : [
      { id: "img", dim: "img", label: "IMAGE", title: "Image" },
      { id: "code", dim: "code", label: "CODE", title: "Code" },
      { id: "long", dim: "long", label: "LONG TEXT", title: "Long text" },
      { id: "chat", dim: "chat", label: "CHAT", title: "Chat" },
    ];
  }

  function modelMark(m, dim) {
    const r = m?.ratings || {};
    return Number.isFinite(r[dim]) ? r[dim] : 0;
  }

  function ratingClass(v) {
    return v >= 85 ? "good" : v >= 65 ? "ok" : v >= 45 ? "mid" : "low";
  }

  function ringHtml(label, value, { title = "", large = false, extraClass = "" } = {}) {
    const pct = Math.max(0, Math.min(100, Number(value) || 0));
    const r = 15;
    const c = 2 * Math.PI * r;
    const dash = (pct / 100) * c;
    return `<div class="ring ${ratingClass(pct)} ${large ? "lg" : ""} ${extraClass}" title="${esc(title)}">
      <div class="ring-graph">
        <svg viewBox="0 0 36 36" aria-hidden="true"><circle class="ring-track" cx="18" cy="18" r="${r}"/><circle class="ring-val" cx="18" cy="18" r="${r}" stroke-dasharray="${dash.toFixed(2)} ${c.toFixed(2)}"/></svg>
        <span class="ring-num">${Math.round(pct)}</span>
      </div>
      <span class="ring-lbl">${esc(label)}</span>
    </div>`;
  }

  function ringsHtml(m, { large = false } = {}) {
    const src = m?.ratings?.source === "decision" ? `marked by ${m.ratings.by || "the decision model"}` : "from the model name — run task tests for decision marks";
    return `<div class="rings">${taskList()
      .map((t) => ringHtml(t.label, modelMark(m, t.dim), { large, title: `${t.title} mark ${modelMark(m, t.dim)} · ${src}` }))
      .join("")}</div>`;
  }

  /** The high-intelligence model used as router, rater and judge. */
  function decisionModelKey() {
    const st = S.state;
    if (!st) return "";
    const chats = st.models.filter((m) => m.chat && m.enabled && m.providerEnabled && m.providerType !== "demo" ? true : m.chat && m.enabled && m.providerEnabled);
    if (!chats.length) return "";
    if (st.settings.decisionModelId) {
      const hit = chats.find((m) => m.key === st.settings.decisionModelId);
      if (hit) return hit.key;
    }
    const ranked = chats.slice().sort((a, b) => modelMark(b, "long") - modelMark(a, "long") || (b.reasoning ? 1 : 0) - (a.reasoning ? 1 : 0) || a.key.localeCompare(b.key));
    return ranked[0]?.key || "";
  }

  /* ============================ Preferences & chat storage ============================ */

  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(STORAGE.prefs) || "{}");
      if (typeof p.model === "string" && p.model) S.model = p.model;
      S.webSearch = !!p.webSearch;
      if (typeof p.agent === "string" && AGENTS.some((a) => a.id === p.agent)) S.agent = p.agent;
      else if (p.agent === "default") S.agent = "chat";
      if (typeof p.permission === "string" && PERMISSIONS.some((x) => x.id === p.permission)) S.permission = p.permission;
      if (LEFT_TABS.includes(p.leftTab)) S.leftTab = p.leftTab;
      if (LEFT_SECTIONS.includes(p.leftSection)) S.leftSection = p.leftSection;
      if (MODEL_FILTERS.some((f) => f.id === p.modelFilter)) S.modelFilter = p.modelFilter;
      S.sidebarCollapsed = !!p.sidebarCollapsed;
      if (Number.isFinite(Number(p.sidebarW)) && Number(p.sidebarW) > 0) S.sidebarW = Math.round(Number(p.sidebarW));
      if (typeof p.chatId === "string" && p.chatId) S.chatId = p.chatId;
      if (Number.isFinite(Number(p.canvasW)) && Number(p.canvasW) > 0) S.canvasW = Math.round(Number(p.canvasW));
    } catch {}
  }

  function savePrefs() {
    try {
      localStorage.setItem(
        STORAGE.prefs,
        JSON.stringify({
          style: S.style,
          model: S.model,
          agent: S.agent,
          permission: S.permission,
          webSearch: S.webSearch,
          leftTab: S.leftTab,
          leftSection: S.leftSection,
          modelFilter: S.modelFilter,
          sidebarCollapsed: S.sidebarCollapsed,
          sidebarW: S.sidebarW,
          chatId: S.chatId,
          canvasW: S.canvasW,
        }),
      );
    } catch {}
  }

  function readLegacyChat() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE.chat) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw
        .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
        .slice(-40)
        .map((m) => ({ ...m, streaming: false, events: undefined }));
    } catch {
      return [];
    }
  }

  /* ============================ Sidebar: layout, chats, projects ============================ */

  const isMobile = () => window.matchMedia("(max-width: 900px)").matches;

  function applySidebarLayout() {
    const shell = $("#shell");
    if (!shell) return;
    const w = Math.min(SIDEBAR.max, Math.max(SIDEBAR.min, Number(S.sidebarW) || SIDEBAR.def));
    shell.style.setProperty("--sb-w", w + "px");
    document.body.classList.toggle("sidebar-collapsed", !!S.sidebarCollapsed && !isMobile());
    const reveal = $("#brandReveal");
    if (reveal) reveal.setAttribute("aria-expanded", S.sidebarCollapsed ? "false" : "true");
    if (!isMobile()) {
      document.body.classList.remove("sb-drawer-open");
      const scrim = $("#sbScrim");
      if (scrim) scrim.hidden = true;
    }
    applyCanvasLayout();
  }

  function toggleSidebar(force) {
    if (isMobile()) {
      const open = force === undefined ? !document.body.classList.contains("sb-drawer-open") : !!force;
      document.body.classList.toggle("sb-drawer-open", open);
      const scrim = $("#sbScrim");
      if (scrim) scrim.hidden = !open;
      return;
    }
    S.sidebarCollapsed = force === undefined ? !S.sidebarCollapsed : !!force;
    savePrefs();
    applySidebarLayout();
  }

  function closeSidebarDrawer() {
    if (!isMobile()) return;
    document.body.classList.remove("sb-drawer-open");
    const scrim = $("#sbScrim");
    if (scrim) scrim.hidden = true;
  }

  function wireSidebarResizer() {
    const grip = $("#sbResizer");
    const sb = $("#sidebar");
    if (!grip || !sb) return;
    const setW = (w) => {
      S.sidebarW = Math.round(Math.min(SIDEBAR.max, Math.max(SIDEBAR.min, w)));
      applySidebarLayout();
    };
    grip.addEventListener("dblclick", () => {
      S.sidebarW = SIDEBAR.def;
      applySidebarLayout();
      savePrefs();
    });
    grip.addEventListener("pointerdown", (e) => {
      if (e.button != null && e.button !== 0) return;
      e.preventDefault();
      const startX = e.clientX;
      const startW = sb.getBoundingClientRect().width;
      grip.classList.add("dragging");
      document.body.classList.add("resizing-sidebar");
      try {
        grip.setPointerCapture(e.pointerId);
      } catch {}
      const move = (ev) => setW(startW + (ev.clientX - startX));
      const up = () => {
        grip.classList.remove("dragging");
        document.body.classList.remove("resizing-sidebar");
        grip.removeEventListener("pointermove", move);
        grip.removeEventListener("pointerup", up);
        grip.removeEventListener("pointercancel", up);
        savePrefs();
      };
      grip.addEventListener("pointermove", move);
      grip.addEventListener("pointerup", up);
      grip.addEventListener("pointercancel", up);
    });
    grip.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home") return;
      e.preventDefault();
      if (e.key === "Home") S.sidebarW = SIDEBAR.def;
      else setW((S.sidebarW || SIDEBAR.def) + (e.key === "ArrowRight" ? 16 : -16));
      applySidebarLayout();
      savePrefs();
    });
  }

  function chatRowHtml(c) {
    const active = c.id === S.chatId && S.leftSection === "chat";
    const running = isChatBusy(c.id);
    return `<div class="sb-row${active ? " active" : ""}${running ? " running" : ""}" data-chat-row="${esc(c.id)}">
      <button class="sb-row-main" type="button" data-open-chat="${esc(c.id)}" title="${esc(c.title || "New chat")}${running ? " (running…)" : ""}">
        ${running ? `<span class="sb-run-dot" aria-label="Running"></span>` : ""}
        <span class="sb-text">${esc(c.title || "New chat")}</span>
      </button>
      <button class="sb-more" type="button" data-chat-menu="${esc(c.id)}" title="Chat options" aria-label="Chat options">${ICONS.more}</button>
    </div>`;
  }

  function renderSidebar() {
    const projects = S.projects || [];
    const chats = S.chats || [];
    const pl = $("#projectList");
    if (pl) {
      pl.innerHTML = projects.length
        ? projects
            .map((p) => {
              const open = S.openProjects.has(p.id);
              const list = chats.filter((c) => c.projectId === p.id);
              const hasActive = list.some((c) => c.id === S.chatId && S.leftSection === "chat");
              return `<div class="sb-project${open ? " open" : ""}">
                <div class="sb-row${hasActive && !open ? " active" : ""}">
                  <button class="sb-row-main" type="button" data-project-toggle="${esc(p.id)}" title="${esc(p.name)}">
                    <span class="sb-ico">${ICONS.folder}</span>
                    <span class="sb-text">${esc(p.name)}</span>
                    ${list.length ? `<span class="sb-count">${list.length}</span>` : ""}
                  </button>
                  <button class="sb-more" type="button" data-project-menu="${esc(p.id)}" title="Project options" aria-label="Project options">${ICONS.more}</button>
                </div>
                ${open ? `<div class="sb-project-chats">${list.length ? list.map(chatRowHtml).join("") : `<div class="sb-empty">No chats in this project</div>`}</div>` : ""}
              </div>`;
            })
            .join("")
        : `<div class="sb-empty">No projects yet</div>`;
    }
    const cl = $("#chatList");
    if (cl) {
      const unfiled = chats.filter((c) => !c.projectId || !projects.some((p) => p.id === c.projectId));
      cl.innerHTML = unfiled.length ? unfiled.map(chatRowHtml).join("") : `<div class="sb-empty">No chats yet</div>`;
    }
    $$(".sb-link").forEach((b) => b.classList.toggle("active", b.dataset.page === S.leftSection));
    const badge = $("#skillCount");
    if (badge) badge.textContent = String((S.state?.skills || []).length);
    const mc = $("#mediaCount");
    if (mc) mc.textContent = String((S.state?.images || []).length + (S.mediaGiven || []).length);
    const cur = chats.find((c) => c.id === S.chatId);
    const titleEl = $("#chatTitle");
    if (titleEl) titleEl.textContent = cur?.title || "";
  }

  async function loadChats() {
    try {
      const data = await api("/api/chats");
      S.chats = data.chats || [];
      S.projects = data.projects || [];
      renderSidebar();
    } catch {}
  }

  async function refreshChatsQuiet() {
    try {
      const data = await api("/api/chats");
      S.chats = data.chats || [];
      S.projects = data.projects || [];
      renderSidebar();
    } catch {}
  }

  function resetChatView() {
    S.openDrafts = {};
    S.openWork.clear();
    S.canvas.msgId = null;
    S.virtualPreviewMsg = null;
    S.attachments = [];
    S.mediaMode = "";
    S.pendingAnalyzePrompt = "";
    renderComposerAttachments();
    if (S.panelOpen && S.panelTab === "preview") S.panelOpen = false;
  }

  function activeRunKey() {
    if (S.chatId && S.runs.has(S.chatId)) return S.chatId;
    if (S.viewKey && S.runs.has(S.viewKey)) return S.viewKey;
    return "";
  }

  function isChatBusy(chatId) {
    if (!chatId) return false;
    return S.runs.has(chatId);
  }

  function isActiveChatBusy() {
    return !!activeRunKey();
  }

  function stopChatRun(chatId) {
    const key = chatId && S.runs.has(chatId) ? chatId : activeRunKey();
    const run = key ? S.runs.get(key) : null;
    if (!run) return false;
    run.abortedByUser = true;
    try {
      run.abort.abort();
    } catch {}
    return true;
  }

  async function openChat(id) {
    if (!id) return;
    // Allow switching freely between chats — if a chat is already streaming in parallel, show its live state!
    const liveRun = S.runs.get(id);
    if (liveRun) {
      S.chatId = id;
      S.viewKey = id;
      S.pendingProjectId = null;
      S.messages = liveRun.messagesRef;
      S.leftSection = "chat";
      resetChatView();
      savePrefs();
      renderLeftNav();
      renderSidebar();
      renderChatThread();
      setComposerBusy(true);
      renderPanel();
      applyCanvasLayout();
      closeSidebarDrawer();
      scrollChat(true);
      return;
    }
    try {
      const data = await api(`/api/chats/${encodeURIComponent(id)}`);
      const chat = data.chat;
      S.chatId = chat.id;
      S.viewKey = chat.id;
      S.pendingProjectId = null;
      const runNow = S.runs.get(chat.id);
      S.messages = runNow ? runNow.messagesRef : (chat.messages || []).map((m) => ({ ...m, streaming: false, events: undefined }));
      S.leftSection = "chat";
      resetChatView();
      savePrefs();
      renderLeftNav();
      renderSidebar();
      renderChatThread();
      setComposerBusy(isActiveChatBusy());
      renderPanel();
      applyCanvasLayout();
      closeSidebarDrawer();
      scrollChat(true);
      requestAnimationFrame(() => scrollChat(true));
      setTimeout(() => scrollChat(true), 90);
    } catch (e) {
      toast(e.message || "Cannot open this chat.", "err");
    }
  }

  function newChat(projectId = null) {
    S.chatId = null;
    S.viewKey = "";
    S.pendingProjectId = projectId || null;
    S.messages = [];
    S.leftSection = "chat";
    if (projectId) S.openProjects.add(projectId);
    resetChatView();
    savePrefs();
    renderLeftNav();
    renderSidebar();
    renderChatThread();
    setComposerBusy(false);
    renderPanel();
    applyCanvasLayout();
    closeSidebarDrawer();
    const ta = $("#chatInput");
    if (ta) ta.focus();
  }

  function showPage(page) {
    if (!LEFT_SECTIONS.includes(page)) return;
    S.leftSection = page;
    savePrefs();
    renderLeftNav();
    renderSidebar();
    closeSidebarDrawer();
    if (page === "chat") {
      requestAnimationFrame(() => scrollChat(true));
    } else if (page === "media") {
      loadMedia();
    } else if (page === "skills") {
      renderSkills();
    } else if (page === "connectors") {
      renderConnectors();
    }
  }

  function savedMessages(list = S.messages) {
    return (list || [])
      .filter((m) => !m.streaming && (m.role === "user" || m.role === "assistant"))
      .map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content || "",
        ...(Array.isArray(m.attachments) && m.attachments.length
          ? {
              attachments: m.attachments.map((a) => ({
                id: a.id,
                kind: a.kind,
                name: a.name,
                mime: a.mime,
                size: a.size,
                ...(a.url ? { url: a.url } : {}),
                ...(a.kind === "image" && !a.url && a.dataUrl && a.dataUrl.length <= 2000000 ? { dataUrl: a.dataUrl } : {}),
                ...(a.kind === "file" && !a.url && typeof a.text === "string" ? { text: a.text.slice(0, 24000) } : {}),
              })),
            }
          : {}),
        ...(m.meta ? { meta: m.meta } : {}),
        ...(m.error ? { error: m.error } : {}),
        ...(m.usage ? { usage: m.usage } : {}),
        ...(m.activeDraft != null ? { activeDraft: m.activeDraft } : {}),
        ...(m.startedAt ? { startedAt: m.startedAt } : {}),
        ...(m.endedAt ? { endedAt: m.endedAt } : {}),
      }));
  }

  async function ensureChat(firstText, opts = {}) {
    if (opts.chatId) return opts.chatId;
    if (!opts.forceNew && S.chatId) return S.chatId;
    const data = await api("/api/chats", {
      method: "POST",
      body: {
        title: String(firstText || "New chat").slice(0, 70),
        projectId: opts.projectId ?? S.pendingProjectId ?? null,
        model: opts.model || S.model,
        style: opts.style ?? S.style,
      },
    });
    const cid = data.chat.id;
    if (!opts.silent) {
      S.chatId = cid;
      S.viewKey = cid;
      S.pendingProjectId = null;
      savePrefs();
    }
    S.chats = [data.chat, ...S.chats.filter((c) => c.id !== cid)];
    renderSidebar();
    return cid;
  }

  /** Save a specific chat and its messages without touching a different open chat. */
  async function persistChat(chatId, messagesList, { userText = "", model = S.model, style = S.style, projectId = null } = {}) {
    const msgs = savedMessages(messagesList);
    if (!msgs.length && !chatId) return "";
    try {
      const id = chatId || (await ensureChat(userText || msgs.find((m) => m.role === "user")?.content || "New chat", { forceNew: true, silent: true, model, style, projectId }));
      const data = await api(`/api/chats/${encodeURIComponent(id)}/messages`, { method: "PUT", body: { messages: msgs, model, style } });
      const idx = S.chats.findIndex((c) => c.id === data.chat.id);
      if (idx >= 0) S.chats[idx] = data.chat;
      else S.chats.unshift(data.chat);
      S.chats.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      if (S.chatId === data.chat.id) savePrefs();
      renderSidebar();
      loadMedia();
      return data.chat.id;
    } catch {
      return chatId || "";
    }
  }

  /** Save the open chat and its messages to the server database. */
  async function persistCurrentChat({ userText = "" } = {}) {
    return persistChat(S.chatId, S.messages, { userText, model: S.model, style: S.style, projectId: S.pendingProjectId });
  }

  /* ---------- Context menu ---------- */

  function closeMenu() {
    const m = $("#cdMenu");
    if (m) m.hidden = true;
    S.menuAnchor = null;
  }

  function openMenu(anchor, items) {
    const m = $("#cdMenu");
    if (!m) return;
    if (S.menuAnchor === anchor && !m.hidden) {
      closeMenu();
      return;
    }
    S.menuAnchor = anchor;
    const list = items.filter(Boolean);
    m.innerHTML = list
      .map((it, i) => {
        if (it.divider) return `<div class="cd-sep" role="separator"></div>`;
        const trail = it.checked
          ? `<span class="cd-check">${ICONS.check}</span>`
          : it.hint
            ? `<span class="cd-hint">${esc(it.hint)}</span>`
            : "";
        return `<button class="cd-item${it.danger ? " danger" : ""}${it.checked ? " active" : ""}" type="button" role="menuitem" data-cd-index="${i}">${it.icon || ""}<span class="cd-lbl">${esc(it.label)}</span>${trail}</button>`;
      })
      .join("");
    m.hidden = false;
    m._items = list;
    const r = anchor.getBoundingClientRect();
    const mw = m.offsetWidth;
    const mh = m.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.left));
    let top = r.bottom + 6;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
    m.style.left = left + "px";
    m.style.top = top + "px";
  }

  function openChatMenu(anchor, chatId) {
    const chat = S.chats.find((c) => c.id === chatId);
    if (!chat) return;
    openMenu(anchor, [
      { label: "Rename", icon: ICONS.edit, action: () => openRenameChatDialog(chatId) },
      { label: "Move to project", icon: ICONS.move, action: () => openMoveChatDialog(chatId) },
      { label: "Delete", icon: ICONS.trash, danger: true, action: () => deleteChat(chatId) },
    ]);
  }

  function openProjectMenu(anchor, projectId) {
    const project = S.projects.find((p) => p.id === projectId);
    if (!project) return;
    openMenu(anchor, [
      { label: "New chat in project", icon: ICONS.folder, action: () => newChat(projectId) },
      { label: "Rename", icon: ICONS.edit, action: () => openRenameProjectDialog(projectId) },
      { label: "Delete", icon: ICONS.trash, danger: true, action: () => deleteProject(projectId) },
    ]);
  }

  /* ---------- Chat and project dialogs ---------- */

  function openNewProjectDialog() {
    S.dialog = { type: "newProject" };
    S.dialogNotice = null;
    openDialog({
      title: "New project",
      desc: "Group related chats in one folder.",
      body: `<label class="field"><span>Project name</span><input id="newProjectName" class="input" placeholder="For example: Website update" autocomplete="off" maxlength="70"></label>`,
      footer: `<button class="btn ghost" type="button" data-dialog-close>Cancel</button><button class="btn primary" type="button" data-act="project-create">Create project</button>`,
    });
    setTimeout(() => $("#newProjectName")?.focus(), 30);
  }

  function openRenameProjectDialog(projectId) {
    const p = S.projects.find((x) => x.id === projectId);
    if (!p) return;
    S.dialog = { type: "renameProject", projectId };
    openDialog({
      title: "Rename project",
      body: `<label class="field"><span>Project name</span><input id="renameProjectInput" class="input" value="${esc(p.name)}" maxlength="70" autocomplete="off"></label>`,
      footer: `<button class="btn ghost" type="button" data-dialog-close>Cancel</button><button class="btn primary" type="button" data-act="project-rename">Save</button>`,
    });
    setTimeout(() => $("#renameProjectInput")?.select(), 30);
  }

  function openRenameChatDialog(chatId) {
    const c = S.chats.find((x) => x.id === chatId);
    if (!c) return;
    S.dialog = { type: "renameChat", chatId };
    openDialog({
      title: "Rename chat",
      body: `<label class="field"><span>Chat title</span><input id="renameChatInput" class="input" value="${esc(c.title || "")}" maxlength="70" autocomplete="off"></label>`,
      footer: `<button class="btn ghost" type="button" data-dialog-close>Cancel</button><button class="btn primary" type="button" data-act="chat-rename">Save</button>`,
    });
    setTimeout(() => $("#renameChatInput")?.select(), 30);
  }

  function openMoveChatDialog(chatId) {
    const c = S.chats.find((x) => x.id === chatId);
    if (!c) return;
    S.dialog = { type: "moveChat", chatId };
    openDialog({
      title: "Move chat",
      desc: c.title || "",
      body: `<label class="field"><span>Project</span><select id="moveChatProject" class="select"><option value="">No project</option>${S.projects
        .map((p) => `<option value="${esc(p.id)}"${p.id === c.projectId ? " selected" : ""}>${esc(p.name)}</option>`)
        .join("")}</select></label>`,
      footer: `<button class="btn ghost" type="button" data-dialog-close>Cancel</button><button class="btn primary" type="button" data-act="move-chat-save">Move</button>`,
    });
  }

  function openConfirmDialog({ title, desc = "", confirmLabel = "Confirm", danger = true, onConfirm }) {
    S.confirmAction = typeof onConfirm === "function" ? onConfirm : null;
    S.dialog = { type: "confirm" };
    S.dialogNotice = null;
    openDialog({
      title: title || "Confirm",
      desc,
      body: "",
      footer: `<button class="btn ghost" type="button" data-dialog-close>Cancel</button><button class="btn ${danger ? "danger" : "primary"}" type="button" data-act="confirm-ok">${esc(confirmLabel)}</button>`,
    });
  }

  function deleteChat(chatId) {
    const c = S.chats.find((x) => x.id === chatId);
    if (!c) return;
    openConfirmDialog({
      title: "Delete chat",
      desc: `Delete chat "${c.title || "New chat"}"? Its messages are removed from the database.`,
      confirmLabel: "Delete chat",
      onConfirm: async () => {
        try {
          await api(`/api/chats/${encodeURIComponent(chatId)}`, { method: "DELETE" });
          S.chats = S.chats.filter((x) => x.id !== chatId);
          if (S.chatId === chatId) {
            S.chatId = null;
            S.messages = [];
            resetChatView();
            renderChatThread();
            renderPanel();
          }
          savePrefs();
          renderSidebar();
          loadMedia();
          toast("Chat deleted.", "ok");
        } catch (e) {
          toast(e.message, "err");
        }
      },
    });
  }

  function deleteProject(projectId) {
    const p = S.projects.find((x) => x.id === projectId);
    if (!p) return;
    openConfirmDialog({
      title: "Delete project",
      desc: `Delete project "${p.name}"? Its chats are kept and move to the chat list.`,
      confirmLabel: "Delete project",
      onConfirm: async () => {
        try {
          await api(`/api/projects/${encodeURIComponent(projectId)}`, { method: "DELETE" });
          S.projects = S.projects.filter((x) => x.id !== projectId);
          S.chats = S.chats.map((c) => (c.projectId === projectId ? { ...c, projectId: null } : c));
          S.openProjects.delete(projectId);
          renderSidebar();
          toast("Project deleted.", "ok");
        } catch (e) {
          toast(e.message, "err");
        }
      },
    });
  }

  async function storeStorageItem(payload, btn = null) {
    try {
      const data = await api("/api/storage", {
        method: "POST",
        body: {
          ...payload,
          chatId: payload.chatId || S.chatId || "",
        },
      });
      S.mediaGiven = data.given || S.mediaGiven;
      S.mediaLoaded = true;
      renderMedia();
      if (btn) {
        btn.classList.add("stored");
        btn.title = "Saved to Storage";
      }
      toast("Saved to Storage.", "ok");
      return data.item;
    } catch (e) {
      toast(e.message || "Could not save to Storage.", "err");
      return null;
    }
  }

  function openStoragePreview(item) {
    if (!item) return;
    const lang = String(item.lang || (item.kind === "svg" ? "svg" : item.kind === "html" ? "html" : "txt")).toLowerCase();
    const fenceLang = item.kind === "html" ? "html" : item.kind === "svg" ? "svg" : lang || "txt";
    const text = String(item.content || "");
    const fence = "```" + fenceLang + "\n" + text + "\n```";
    const vMsg = {
      id: "__storage__",
      role: "assistant",
      content: fence,
      attachments: item.url && !text ? [{ url: item.url, name: item.title || "Stored item" }] : [],
    };
    S.virtualPreviewMsg = vMsg;
    S.leftSection = "chat";
    S.canvas = { ...S.canvas, msgId: "__storage__", idx: 0, mode: text ? "preview" : "preview" };
    S.panelOpen = true;
    S.panelTab = "preview";
    renderLeftNav();
    renderSidebar();
    applyCanvasLayout();
    renderPanel();
  }

  async function loadMedia() {
    try {
      const data = await api("/api/storage");
      S.mediaGiven = data.given || [];
      S.mediaLoaded = true;
    } catch {}
    renderMedia();
  }

  function renderMedia() {
    const codeEl = $("#storageCode");
    const createdEl = $("#mediaCreated");
    const givenEl = $("#mediaGiven");
    if (!createdEl || !givenEl) return;
    const imgs = S.state?.images || [];
    const all = S.mediaGiven || [];
    const codeItems = all.filter((m) => ["code", "html", "svg", "doc"].includes(m.kind) || (m.source === "stored" && m.kind !== "image" && m.kind !== "input"));
    const inputItems = all.filter((m) => !codeItems.includes(m));

    if (codeEl) {
      codeEl.innerHTML = codeItems.length
        ? codeItems
            .map((m) => {
              const label = (m.lang || m.kind || "code").toUpperCase();
              const snippet = String(m.content || m.prompt || m.url || "").slice(0, 320);
              const bytes = Number(m.bytes) || String(m.content || "").length;
              return `<div class="img-card storage-code-card">
                <pre class="storage-snippet">${esc(snippet || m.title || "Stored preview")}</pre>
                <div class="ic-body">
                  <div class="ic-prompt" title="${esc(m.title || "")}"><span class="storage-tag code">${esc(label)}</span>${esc(m.title || "Code preview")}</div>
                  <div class="ic-meta">${bytes ? fmtBytes(bytes) : "Saved"} · ${m.createdAt ? esc(fmtTime(m.createdAt)) : ""}</div>
                </div>
                <div class="ic-actions">
                  ${m.content != null && m.content !== "" ? `<button class="mini-btn" type="button" data-storage-preview="${esc(m.id)}">Preview</button>` : ""}
                  ${m.content ? `<button class="mini-btn" type="button" data-storage-copy="${esc(m.id)}">Copy</button>` : m.url ? `<a class="mini-btn" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">Open</a>` : ""}
                  <button class="mini-btn" type="button" data-media-del="code:${esc(m.id)}">Delete</button>
                </div>
              </div>`;
            })
            .join("")
        : `<div class="empty-note">Click the Store icon on any code block, preview card, or preview panel to save HTML, SVG, code, or documents here.</div>`;
    }

    createdEl.innerHTML = imgs.length
      ? imgs
          .map(
            (im) => `<div class="img-card">
              <a class="img-card-media" href="${esc(im.url)}" target="_blank" rel="noopener noreferrer"><img src="${esc(im.url)}" alt="${esc(im.prompt || "Generated image")}" loading="lazy"></a>
              <div class="ic-body">
                <div class="ic-prompt" title="${esc(im.prompt || "")}">${esc(im.prompt || "Generated image")}</div>
                <div class="ic-meta">${esc(im.model || "")}${im.width ? ` · ${im.width}×${im.height}` : ""}</div>
              </div>
              <div class="ic-actions">
                <a class="mini-btn" href="${esc(im.url)}" download>Download</a>
                <a class="mini-btn" href="${esc(im.url)}" target="_blank" rel="noopener noreferrer">Open</a>
                <button class="mini-btn" type="button" data-media-del="img:${esc(im.id)}">Delete</button>
              </div>
            </div>`,
          )
          .join("")
      : `<div class="empty-note">No generated images yet. Ask in chat: “Generate an image of a mountain lake at night.”</div>`;

    givenEl.innerHTML = inputItems.length
      ? inputItems
          .map((m) => {
            if (m.kind === "input") {
              const text = m.content || m.prompt || m.title || "";
              return `<div class="img-card storage-input-card">
                <div class="storage-input-preview">${esc(text)}</div>
                <div class="ic-body">
                  <div class="ic-prompt" title="${esc(m.title || "")}"><span class="storage-tag input">Prompt</span>${esc(m.title || "User input")}</div>
                  <div class="ic-meta">${m.createdAt ? esc(fmtTime(m.createdAt)) : "User prompt"}</div>
                </div>
                <div class="ic-actions">
                  <button class="mini-btn" type="button" data-storage-reuse="${esc(m.id)}">Reuse</button>
                  <button class="mini-btn" type="button" data-storage-copy="${esc(m.id)}">Copy</button>
                  ${m.chatId ? `<button class="mini-btn" type="button" data-storage-chat="${esc(m.chatId)}">Chat</button>` : ""}
                  <button class="mini-btn" type="button" data-media-del="given:${esc(m.id)}">Delete</button>
                </div>
              </div>`;
            }
            const isFile = m.kind === "file";
            const mediaBody = isFile
              ? `<a class="img-card-media file-card-media" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">${ICONS.fileText}<span>${esc((m.title || "file").split(".").pop()?.toUpperCase() || "FILE")}</span></a>`
              : `<a class="img-card-media" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer"><img src="${esc(m.url)}" alt="${esc(m.title || "Image")}" loading="lazy" referrerpolicy="no-referrer"></a>`;
            return `<div class="img-card">
              ${mediaBody}
              <div class="ic-body">
                <div class="ic-prompt" title="${esc(m.title || "")}">${esc(m.title || (isFile ? "File" : "Image"))}</div>
                <div class="ic-meta">${m.prompt ? esc(m.prompt.slice(0, 60)) : m.source === "given" ? "User upload" : "From an answer"}</div>
              </div>
              <div class="ic-actions">
                <a class="mini-btn" href="${esc(m.url)}" download>Save</a>
                <a class="mini-btn" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">Open</a>
                <button class="mini-btn" type="button" data-media-del="given:${esc(m.id)}">Delete</button>
              </div>
            </div>`;
          })
          .join("")
      : `<div class="empty-note">User prompts and uploaded images or files from your chats appear here.</div>`;

    const sc = $("#storageCodeCount");
    if (sc) sc.textContent = String(codeItems.length);
    const cc = $("#mediaCreatedCount");
    if (cc) cc.textContent = String(imgs.length);
    const gc = $("#mediaGivenCount");
    if (gc) gc.textContent = String(inputItems.length);
    const mc = $("#mediaCount");
    if (mc) mc.textContent = String(imgs.length + all.length);
  }

  /* ============================ Connectors: Google Workspace & 3P ============================ */

  let fbAuthInstance = null;
  let fbGoogleProvider = null;
  let inMemoryGoogleToken = null; // Strict security rule: strictly in-memory caching, never in localStorage/sessionStorage

  async function initFirebaseClient() {
    if (fbAuthInstance) return fbAuthInstance;
    try {
      const cfgRes = await fetch("/api/connectors/config");
      const cfgData = await cfgRes.json();
      if (!cfgData.firebase) return null;

      const { initializeApp } = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js");
      const { getAuth, GoogleAuthProvider, onAuthStateChanged } = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js");

      const app = initializeApp(cfgData.firebase);
      fbAuthInstance = getAuth(app);
      fbGoogleProvider = new GoogleAuthProvider();
      (cfgData.scopes || []).forEach((scope) => fbGoogleProvider.addScope(scope));

      onAuthStateChanged(fbAuthInstance, (user) => {
        S.connectors.googleUser = user;
        if (!user) {
          inMemoryGoogleToken = null;
          S.connectors.googleToken = null;
          S.connectors.driveFiles = [];
          S.connectors.gmailMessages = [];
        }
        if (S.leftSection === "connectors") renderConnectors();
      });

      return fbAuthInstance;
    } catch (err) {
      console.warn("Firebase Auth setup deferred:", err);
      return null;
    }
  }

  async function handleGoogleSignIn() {
    try {
      S.connectors.googleLoading = true;
      renderConnectors();
      await initFirebaseClient();
      if (!fbAuthInstance) {
        toast("Firebase configuration not found", "err");
        return;
      }
      const { signInWithPopup, GoogleAuthProvider } = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js");
      const result = await signInWithPopup(fbAuthInstance, fbGoogleProvider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      inMemoryGoogleToken = cred?.accessToken || null;
      S.connectors.googleToken = inMemoryGoogleToken;
      S.connectors.googleUser = result.user;
      toast("Connected to Google Workspace", "ok");
      loadDriveFiles();
      loadGmailMessages();
    } catch (err) {
      console.error("Google sign in error:", err);
      toast(err.message || "Sign in failed", "err");
    } finally {
      S.connectors.googleLoading = false;
      renderConnectors();
    }
  }

  async function handleGoogleSignOut() {
    try {
      if (fbAuthInstance) {
        const { signOut } = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js");
        await signOut(fbAuthInstance);
      }
    } catch {}
    inMemoryGoogleToken = null;
    S.connectors.googleToken = null;
    S.connectors.googleUser = null;
    S.connectors.driveFiles = [];
    S.connectors.gmailMessages = [];
    toast("Disconnected Google Workspace", "ok");
    renderConnectors();
  }

  async function loadDriveFiles(q = S.connectors.driveQuery) {
    if (!S.connectors.googleToken) return;
    S.connectors.driveLoading = true;
    renderConnectors();
    try {
      const queryParam = q ? `name contains '${q.replace(/'/g, "\\'")}' and trashed = false` : "trashed = false";
      const res = await fetch(`/api/connectors/drive?q=${encodeURIComponent(queryParam)}`, {
        headers: { Authorization: `Bearer ${S.connectors.googleToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message || "Failed to list Google Drive files");
      S.connectors.driveFiles = data.data?.files || [];
    } catch (err) {
      toast(err.message, "err");
    } finally {
      S.connectors.driveLoading = false;
      renderConnectors();
    }
  }

  function promptUploadDriveFile() {
    if (!S.connectors.googleToken) {
      toast("Please sign in to Google Drive first", "err");
      return;
    }
    openDialog({
      title: "Upload File to Google Drive",
      desc: "Security Parameter: Confirm upload to your personal Google Drive storage.",
      body: `
        <div class="field" style="margin-bottom:10px">
          <label>File Name</label>
          <input id="upDriveName" class="input" placeholder="notes.txt" value="fusionrelay-export.txt">
        </div>
        <div class="field" style="margin-bottom:10px">
          <label>MIME Type</label>
          <select id="upDriveMime" class="select">
            <option value="text/plain">text/plain (.txt)</option>
            <option value="application/json">application/json (.json)</option>
            <option value="text/markdown">text/markdown (.md)</option>
            <option value="text/html">text/html (.html)</option>
          </select>
        </div>
        <div class="field">
          <label>File Content</label>
          <textarea id="upDriveContent" class="textarea mono" rows="6" placeholder="Enter content to store in Google Drive..."># FusionRelay Workspace Export
Generated with verified security parameters.</textarea>
        </div>
        <div class="conn-security-notice" style="margin-top:10px">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
          <span>Permission required: this action creates a new file in your personal Google Drive account.</span>
        </div>`,
      footer: `<button class="btn ghost" type="button" data-dialog-close>Cancel</button><button class="btn primary" type="button" id="confirmUploadDriveBtn">Confirm & Upload</button>`,
    });

    setTimeout(() => {
      $("#confirmUploadDriveBtn")?.addEventListener("click", async () => {
        const name = $("#upDriveName")?.value.trim();
        const mimeType = $("#upDriveMime")?.value;
        const content = $("#upDriveContent")?.value;
        if (!name) { toast("File name is required", "err"); return; }
        closeDialog();
        toast("Uploading file to Google Drive...", "ok");
        try {
          const res = await fetch("/api/connectors/drive/upload", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${S.connectors.googleToken}`,
            },
            body: JSON.stringify({ name, mimeType, content }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error?.message || "Upload failed");
          toast(`Uploaded "${name}" successfully!`, "ok");
          loadDriveFiles();
        } catch (err) {
          toast(err.message, "err");
        }
      });
    }, 40);
  }

  async function loadGmailMessages(q = S.connectors.gmailQuery) {
    if (!S.connectors.googleToken) return;
    S.connectors.gmailLoading = true;
    renderConnectors();
    try {
      const res = await fetch(`/api/connectors/gmail?q=${encodeURIComponent(q)}`, {
        headers: { Authorization: `Bearer ${S.connectors.googleToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message || "Failed to load Gmail messages");
      S.connectors.gmailMessages = data.data?.messages || [];
    } catch (err) {
      toast(err.message, "err");
    } finally {
      S.connectors.gmailLoading = false;
      renderConnectors();
    }
  }

  function promptComposeGmailDraft() {
    if (!S.connectors.googleToken) {
      toast("Please sign in to Gmail first", "err");
      return;
    }
    openDialog({
      title: "Compose Gmail Draft",
      desc: "Security Parameter: Confirm saving draft into your Gmail account.",
      body: `
        <div class="field" style="margin-bottom:10px">
          <label>Recipient (To)</label>
          <input id="gmDraftTo" class="input" placeholder="recipient@example.com">
        </div>
        <div class="field" style="margin-bottom:10px">
          <label>Subject</label>
          <input id="gmDraftSubject" class="input" placeholder="Project Update" value="Hello from FusionRelay Workspace">
        </div>
        <div class="field">
          <label>Body</label>
          <textarea id="gmDraftBody" class="textarea" rows="6" placeholder="Write email body...">This email draft was created through FusionRelay Google Workspace Connectors.</textarea>
        </div>
        <div class="conn-security-notice" style="margin-top:10px">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
          <span>Permission required: this action stores a private draft in your Gmail account.</span>
        </div>`,
      footer: `<button class="btn ghost" type="button" data-dialog-close>Cancel</button><button class="btn primary" type="button" id="confirmCreateDraftBtn">Confirm & Save Draft</button>`,
    });

    setTimeout(() => {
      $("#confirmCreateDraftBtn")?.addEventListener("click", async () => {
        const to = $("#gmDraftTo")?.value.trim();
        const subject = $("#gmDraftSubject")?.value.trim();
        const body = $("#gmDraftBody")?.value;
        closeDialog();
        toast("Saving draft in Gmail...", "ok");
        try {
          const res = await fetch("/api/connectors/gmail/draft", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${S.connectors.googleToken}`,
            },
            body: JSON.stringify({ to, subject, body }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error?.message || "Failed to create draft");
          toast("Gmail draft saved successfully!", "ok");
        } catch (err) {
          toast(err.message, "err");
        }
      });
    }, 40);
  }

  async function loadGitHubRepos(q = S.connectors.githubQuery) {
    S.connectors.githubLoading = true;
    renderConnectors();
    try {
      const res = await fetch(`/api/connectors/github?q=${encodeURIComponent(q)}&token=${encodeURIComponent(S.connectors.githubToken)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message || "GitHub search failed");
      S.connectors.githubRepos = data.data?.items || [];
    } catch (err) {
      toast(err.message, "err");
    } finally {
      S.connectors.githubLoading = false;
      renderConnectors();
    }
  }

  function renderConnectors() {
    const root = $("#connectorsBody");
    if (!root) return;

    const gUser = S.connectors.googleUser;
    const gConnected = !!(gUser && S.connectors.googleToken);
    const driveTab = S.connectors.tab.drive;
    const gmailTab = S.connectors.tab.gmail;
    const ghTab = S.connectors.tab.github;

    // 1. Google Drive Card
    const driveHead = `
      <div class="conn-head">
        <div class="conn-icon drive">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M7.71 3.5L1.15 15l3.43 6 6.55-11.5M9.73 15L13.16 21h10.26l-3.43-6M22.29 15L15.73 3.5H8.87l6.56 11.5"/></svg>
        </div>
        <div class="conn-meta">
          <div class="conn-title-row">
            <span class="conn-title">Google Drive</span>
            <span class="conn-status ${gConnected ? "connected" : "disconnected"}">
              <i class="dot" style="background:${gConnected ? "#4ade80" : "#a1a1aa"}"></i>
              ${gConnected ? "Connected" : "Disconnected"}
            </span>
          </div>
          <div class="conn-desc">Search, browse, and securely store files with permission in your personal Google Drive.</div>
        </div>
      </div>`;

    let driveBody = "";
    if (!gConnected) {
      driveBody = `
        <div class="conn-body">
          <div class="conn-scopes">
            <span class="conn-scope-chip">drive.readonly</span>
            <span class="conn-scope-chip">drive.file</span>
          </div>
          <p class="muted small" style="margin:4px 0">Sign in with your Google account to browse and upload files directly from FusionRelay with in-memory security.</p>
          <div>
            <button class="gsi-material-button" type="button" data-act="google-signin">
              <div class="gsi-material-button-icon">
                <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style="display: block;">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path>
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path>
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path>
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>
                  <path fill="none" d="M0 0h48v48H0z"></path>
                </svg>
              </div>
              <span class="gsi-material-button-contents">${S.connectors.googleLoading ? "Signing in…" : "Sign in with Google"}</span>
            </button>
          </div>
        </div>`;
    } else {
      const filesList = S.connectors.driveLoading
        ? `<div class="muted small" style="padding:16px;text-align:center">Loading Drive files…</div>`
        : S.connectors.driveFiles.length
          ? S.connectors.driveFiles.map((f) => `
              <div class="conn-item">
                <div style="min-width:0;flex:1">
                  <div class="conn-item-title" title="${esc(f.name)}">${esc(f.name)}</div>
                  <div class="conn-item-sub">${f.size ? fmtBytes(f.size) + " · " : ""}${esc(f.mimeType || "file")}</div>
                </div>
                ${f.webViewLink ? `<a class="mini-btn" href="${esc(f.webViewLink)}" target="_blank" rel="noopener noreferrer">Open ↗</a>` : ""}
              </div>`).join("")
          : `<div class="muted small" style="padding:16px;text-align:center">No files found matching criteria.</div>`;

      driveBody = `
        <div class="conn-body">
          <div style="display:flex;align-items:center;justify-content:space-between">
            <span class="small" style="color:var(--foreground)">Signed in as <b>${esc(gUser.email || gUser.displayName || "Google User")}</b></span>
            <button class="mini-btn" type="button" data-act="google-signout">Disconnect</button>
          </div>
          <div class="conn-ops-tabs">
            <button class="conn-op-tab ${driveTab === "browse" ? "active" : ""}" type="button" data-conn-tab="drive:browse">Browse & Search</button>
            <button class="conn-op-tab ${driveTab === "upload" ? "active" : ""}" type="button" data-conn-tab="drive:upload">Upload File</button>
          </div>
          ${driveTab === "browse" ? `
            <div class="conn-op-panel">
              <div class="row" style="gap:6px">
                <input id="driveSearchInput" class="input sm" style="flex:1" placeholder="Search files in Drive…" value="${esc(S.connectors.driveQuery)}">
                <button class="btn outline sm" type="button" data-act="drive-search">Search</button>
              </div>
              <div class="conn-list">${filesList}</div>
            </div>` : `
            <div class="conn-op-panel">
              <p class="muted small" style="margin:0">Create and store a verified file in your Drive account.</p>
              <button class="btn primary sm" type="button" data-act="drive-upload-open">Upload New File to Drive…</button>
            </div>`}
        </div>`;
    }

    // 2. Gmail Card
    const gmailHead = `
      <div class="conn-head">
        <div class="conn-icon gmail">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z"/></svg>
        </div>
        <div class="conn-meta">
          <div class="conn-title-row">
            <span class="conn-title">Gmail</span>
            <span class="conn-status ${gConnected ? "connected" : "disconnected"}">
              <i class="dot" style="background:${gConnected ? "#4ade80" : "#a1a1aa"}"></i>
              ${gConnected ? "Connected" : "Disconnected"}
            </span>
          </div>
          <div class="conn-desc">Search emails, read messages, and compose secure drafts with permission from your account.</div>
        </div>
      </div>`;

    let gmailBody = "";
    if (!gConnected) {
      gmailBody = `
        <div class="conn-body">
          <div class="conn-scopes">
            <span class="conn-scope-chip">gmail.readonly</span>
            <span class="conn-scope-chip">gmail.compose</span>
          </div>
          <p class="muted small" style="margin:4px 0">Connect Gmail to search your messages and create verified drafts with in-memory token safety.</p>
          <div>
            <button class="gsi-material-button" type="button" data-act="google-signin">
              <div class="gsi-material-button-icon">
                <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style="display: block;">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path>
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path>
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path>
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>
                  <path fill="none" d="M0 0h48v48H0z"></path>
                </svg>
              </div>
              <span class="gsi-material-button-contents">${S.connectors.googleLoading ? "Signing in…" : "Sign in with Google"}</span>
            </button>
          </div>
        </div>`;
    } else {
      const msgList = S.connectors.gmailLoading
        ? `<div class="muted small" style="padding:16px;text-align:center">Loading emails…</div>`
        : S.connectors.gmailMessages.length
          ? S.connectors.gmailMessages.map((m) => `
              <div class="conn-item">
                <div style="min-width:0;flex:1">
                  <div class="conn-item-title" title="${esc(m.subject)}">${esc(m.subject || "(no subject)")}</div>
                  <div class="conn-item-sub">From: ${esc(m.from || "")} · ${esc(m.snippet?.slice(0, 70) || "")}</div>
                </div>
              </div>`).join("")
          : `<div class="muted small" style="padding:16px;text-align:center">No emails found matching criteria.</div>`;

      gmailBody = `
        <div class="conn-body">
          <div style="display:flex;align-items:center;justify-content:space-between">
            <span class="small" style="color:var(--foreground)">Signed in as <b>${esc(gUser.email || gUser.displayName || "Google User")}</b></span>
            <button class="mini-btn" type="button" data-act="google-signout">Disconnect</button>
          </div>
          <div class="conn-ops-tabs">
            <button class="conn-op-tab ${gmailTab === "search" ? "active" : ""}" type="button" data-conn-tab="gmail:search">Search Messages</button>
            <button class="conn-op-tab ${gmailTab === "compose" ? "active" : ""}" type="button" data-conn-tab="gmail:compose">Compose Draft</button>
          </div>
          ${gmailTab === "search" ? `
            <div class="conn-op-panel">
              <div class="row" style="gap:6px">
                <input id="gmailSearchInput" class="input sm" style="flex:1" placeholder="Search emails (e.g. is:unread)…" value="${esc(S.connectors.gmailQuery)}">
                <button class="btn outline sm" type="button" data-act="gmail-search">Search</button>
              </div>
              <div class="conn-list">${msgList}</div>
            </div>` : `
            <div class="conn-op-panel">
              <p class="muted small" style="margin:0">Create and save a draft safely into your Gmail account.</p>
              <button class="btn primary sm" type="button" data-act="gmail-compose-open">Compose New Draft…</button>
            </div>`}
        </div>`;
    }

    // 3. GitHub Card (Outside / 3P Connector)
    const ghHead = `
      <div class="conn-head">
        <div class="conn-icon github">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path fill-rule="evenodd" clip-rule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"/></svg>
        </div>
        <div class="conn-meta">
          <div class="conn-title-row">
            <span class="conn-title">GitHub (External 3P)</span>
            <span class="conn-status connected">
              <i class="dot" style="background:#4ade80"></i>
              Active API
            </span>
          </div>
          <div class="conn-desc">Explore public repositories, skills, and developer code using rate-governed GitHub APIs.</div>
        </div>
      </div>`;

    const repoList = S.connectors.githubLoading
      ? `<div class="muted small" style="padding:16px;text-align:center">Searching GitHub repositories…</div>`
      : S.connectors.githubRepos.length
        ? S.connectors.githubRepos.map((r) => `
            <div class="conn-item">
              <div style="min-width:0;flex:1">
                <div class="conn-item-title" title="${esc(r.fullName)}">${esc(r.fullName)}</div>
                <div class="conn-item-sub">⭐ ${r.stars.toLocaleString()} · ${esc(r.language || "Code")} · ${esc(r.description?.slice(0, 60) || "")}</div>
              </div>
              <a class="mini-btn" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">View ↗</a>
            </div>`).join("")
        : `<div class="muted small" style="padding:16px;text-align:center">No repositories found.</div>`;

    const ghBody = `
      <div class="conn-body">
        <div class="conn-scopes">
          <span class="conn-scope-chip">public_repo</span>
          <span class="conn-scope-chip">read:user</span>
        </div>
        <div class="conn-ops-tabs">
          <button class="conn-op-tab ${ghTab === "search" ? "active" : ""}" type="button" data-conn-tab="github:search">Search Repositories</button>
          <button class="conn-op-tab ${ghTab === "token" ? "active" : ""}" type="button" data-conn-tab="github:token">Token Settings</button>
        </div>
        ${ghTab === "search" ? `
          <div class="conn-op-panel">
            <div class="row" style="gap:6px">
              <input id="githubSearchInput" class="input sm" style="flex:1" placeholder="Search GitHub (e.g. topic:ascii-art)…" value="${esc(S.connectors.githubQuery)}">
              <button class="btn outline sm" type="button" data-act="github-search">Search</button>
            </div>
            <div class="conn-list">${repoList}</div>
          </div>` : `
          <div class="conn-op-panel">
            <label class="field">
              <span>Personal Access Token (optional, for higher rate limits)</span>
              <input id="ghTokenInput" class="input sm mono" type="password" placeholder="ghp_..." value="${esc(S.connectors.githubToken)}">
            </label>
            <button class="btn outline sm" type="button" data-act="github-token-save">Save Token</button>
          </div>`}
      </div>`;

    root.innerHTML = `
      <div class="connectors-container">
        <div class="connectors-intro">
          <h2>Connected Services &amp; Extensions</h2>
          <p>Integrate 1P Google Workspace apps and external 3P services. Google OAuth tokens remain strictly in-memory.</p>
        </div>
        <div class="connector-cards">
          <div class="conn-card ${gConnected ? "active" : ""}">${driveHead}${driveBody}</div>
          <div class="conn-card ${gConnected ? "active" : ""}">${gmailHead}${gmailBody}</div>
          <div class="conn-card active">${ghHead}${ghBody}</div>
        </div>
      </div>`;
  }


  /* ============================ Artifacts: in-chat preview + side panel ============================ */

  const ART_META = {
    html: { icon: "</>", label: "HTML page" },
    svg: { icon: "SVG", label: "SVG image" },
    image: { icon: "IMG", label: "Image" },
    pdf: { icon: "PDF", label: "PDF document" },
    doc: { icon: "DOC", label: "Document" },
    site: { icon: "WEB", label: "Website" },
    file: { icon: "FILE", label: "File" },
  };
  const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|bmp|ico)(\?|#|$)/i;
  const SVG_EXT = /\.svg(\?|#|$)/i;
  const PDF_EXT = /\.pdf(\?|#|$)/i;
  const DOC_EXT = /\.(md|markdown|txt|csv|tsv|json|log)(\?|#|$)/i;
  const OFFICE_EXT = /\.(docx?|xlsx?|pptx?|odt|ods|odp|rtf)(\?|#|$)/i;
  const SANDBOX_DOC = "allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads";
  const SANDBOX_SITE = "allow-scripts allow-forms allow-same-origin allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads";

  function fmtBytes(n) {
    const b = Number(n) || 0;
    if (b < 1024) return b + " B";
    return (b / 1024).toFixed(1).replace(/\.0$/, "") + " KB";
  }

  function stripTags(s) {
    return String(s || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  }

  function unescHtml(s) {
    return String(s || "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  }

  function escapeRe(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function hostOf(url) {
    try {
      return new URL(url, location.origin).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  }

  function urlName(url) {
    try {
      const clean = String(url).split("#")[0].split("?")[0];
      const base = clean.split("/").pop() || "";
      return decodeURIComponent(base);
    } catch {
      return String(url).split("/").pop() || "file";
    }
  }

  // The user message that came before this assistant answer (used to read intent).
  function promptBefore(m) {
    const idx = S.messages.indexOf(m);
    const end = idx >= 0 ? idx : S.messages.length;
    for (let i = end - 1; i >= 0; i--) {
      if (S.messages[i].role === "user") return String(S.messages[i].content || "");
    }
    return "";
  }

  function wantsSitePreview(prompt) {
    const p = String(prompt || "");
    if (/https?:\/\/[^\s]+/i.test(p)) return true;
    return /\b(show|open|preview|view|display|visit|load|embed|render|test|check|see)\b/i.test(p) && /\b(site|website|web ?page|webpage|url|link|page)\b/i.test(p);
  }

  function wantsDocPreview(prompt) {
    const p = String(prompt || "");
    return /\b(show|open|preview|view|display|render|write|make|create|build|generate|give|see|draft)\b/i.test(p) && /\b(doc|docs|document|report|readme|notes?|letter|resume|brief|markdown|md|csv|file)\b/i.test(p);
  }

  // Returns artifact info when a fenced block is a runnable HTML page, SVG, or (on request) a document.
  function classifyFence(lang, code, prompt) {
    const l = String(lang || "").toLowerCase();
    const c = String(code || "").trim();
    if (!c) return null;
    if ((l === "svg" || (!l && /^<svg[\s>]/i.test(c))) && /<svg[\s>]/i.test(c) && /<\/svg>/i.test(c)) {
      return { kind: "svg", fullDoc: true, fileName: "graphic.svg", title: "SVG image" };
    }
    const htmlLang = l === "html" || l === "htm";
    const bareDoc = !l && (/^<!doctype html/i.test(c) || /^<html[\s>]/i.test(c));
    if (htmlLang || bareDoc) {
      if (!/<[a-z][a-z0-9-]*(\s[^>]*)?>/i.test(c)) return null;
      const fullDoc = /<!doctype html|<html[\s>]|<body[\s>]/i.test(c);
      const tm = c.match(/<title[^>]*>([\s\S]{1,120}?)<\/title>/i);
      const hm = c.match(/<h1[^>]*>([\s\S]{1,120}?)<\/h1>/i);
      const title = stripTags((tm && tm[1]) || (hm && hm[1]) || "").slice(0, 60);
      return { kind: "html", fullDoc, fileName: fullDoc ? "index.html" : "snippet.html", title: title || "HTML page" };
    }
    // Fenced documents (Markdown, text, CSV, JSON) show as a document when the user asked for one.
    const docExt = { md: "md", markdown: "md", txt: "txt", text: "txt", csv: "csv", tsv: "csv", json: "json" }[l];
    if (docExt && wantsDocPreview(prompt)) {
      const head = c.match(/^#\s+(.{1,60})$/m);
      const slug = head ? head[1].trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) : "";
      return { kind: "doc", lang: docExt, fullDoc: true, fileName: (slug || "document") + "." + docExt, title: head ? stripTags(head[1]).slice(0, 60) : "Document" };
    }
    return null;
  }

  /**
   * Finds every previewable artifact in an assistant answer:
   *   - fenced HTML/SVG pages and (on request) document blocks
   *   - Markdown images, image links, PDF links, document links, office files, and (on request) site links
   */
  function extractArtifacts(m) {
    const empty = { list: [], byBlock: {}, byUrl: {} };
    if (!m || m.role !== "assistant" || !m.content) return empty;
    const src = String(m.content).replace(/\r\n/g, "\n");
    const prompt = promptBefore(m);
    const list = [];
    const byBlock = {};
    const byUrl = {};
    const addUrlArt = (art) => {
      if (!art.url || byUrl[art.url] != null) return;
      byUrl[art.url] = list.length;
      list.push({ ...art, index: list.length });
    };

    // 1. Fenced blocks (same regex as mdToHtml, so fence indexes match).
    const fenceRe = /```[ \t]*([\w+#.-]*)[^\n]*\n?([\s\S]*?)(?:```|$)/g;
    let fm;
    let fenceIdx = 0;
    while ((fm = fenceRe.exec(src)) !== null) {
      const code = fm[2].replace(/\n$/, "");
      const info = classifyFence(fm[1], code, prompt);
      if (info) {
        byBlock[fenceIdx] = list.length;
        list.push({ ...info, index: list.length, lang: fm[1] || "", code, bytes: new Blob([code]).size, block: fenceIdx });
      }
      fenceIdx++;
    }
    // A complete HTML page written without fences.
    if (!list.some((a) => a.kind === "html" || a.kind === "svg") && !/```/.test(src)) {
      const doc = src.match(/<!doctype html[\s\S]*<\/html>|<html[\s>][\s\S]*<\/html>/i);
      if (doc) {
        const code = doc[0].trim();
        const info = classifyFence("html", code, prompt);
        if (info) list.push({ ...info, index: list.length, lang: "html", code, bytes: new Blob([code]).size });
      }
    }

    // 2. Images and links in the prose (code blocks and inline code are ignored).
    const prose = src.replace(/```[\s\S]*?(?:```|$)/g, " ").replace(/`[^`\n]+`/g, " ");
    const found = [];
    const imgRe = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let im;
    while ((im = imgRe.exec(prose)) !== null) {
      const url = im[2];
      if (!/^(https?:\/\/|data:image\/|\/)/i.test(url)) continue;
      let name = urlName(url);
      if (!name || /^data:image/i.test(url)) {
        const ext = ((url.match(/^data:image\/([a-z0-9.+-]+)/i) || [])[1] || "png").replace("svg+xml", "svg").replace("jpeg", "jpg");
        name = "image." + ext;
      }
      addUrlArt({ kind: "image", url, fileName: name, title: (im[1] || "Image").slice(0, 80) });
    }
    const noImg = prose.replace(/!\[[^\]]*\]\([^)\s]+(?:\s+"[^"]*")?\)/g, " ");
    const linkRe = /\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let lm;
    while ((lm = linkRe.exec(noImg)) !== null) found.push({ url: lm[2], label: lm[1] });
    const bareRe = /https?:\/\/[^\s<>"'`)\]]+/g;
    let bm;
    while ((bm = bareRe.exec(noImg)) !== null) found.push({ url: bm[0].replace(/[.,;:!?]+$/, ""), label: "" });

    const siteOk = wantsSitePreview(prompt);
    for (const item of found) {
      const url = item.url;
      if (!url || byUrl[url] != null) continue;
      if (!/^(https?:\/\/|\/)/i.test(url)) continue;
      if (url.startsWith("//")) continue;
      const clean = url.split("#")[0].split("?")[0];
      if (!item.label && (IMAGE_EXT.test(clean) || SVG_EXT.test(clean))) {
        addUrlArt({ kind: "image", url, fileName: urlName(url), title: urlName(url) });
        continue;
      }
      if (PDF_EXT.test(clean)) {
        addUrlArt({ kind: "pdf", url, fileName: urlName(url), title: item.label || urlName(url) });
        continue;
      }
      if (DOC_EXT.test(clean)) {
        addUrlArt({ kind: "doc", url, fileName: urlName(url), title: item.label || urlName(url), lang: (clean.match(DOC_EXT) || [])[1] || "txt" });
        continue;
      }
      if (OFFICE_EXT.test(clean)) {
        addUrlArt({ kind: "file", url, fileName: urlName(url), title: item.label || urlName(url) });
        continue;
      }
      if (siteOk && /^https?:\/\//i.test(url)) {
        addUrlArt({ kind: "site", url, fileName: hostOf(url) || url, title: item.label || hostOf(url) || url });
      }
    }
    return { list, byBlock, byUrl };
  }

  // Sandboxed pages have no localStorage; give them an in-memory fallback so simple pages still run.
  const PREVIEW_SHIM =
    "<script>(function(){function mem(){var m={};return{getItem:function(k){return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null;},setItem:function(k,v){m[k]=String(v);},removeItem:function(k){delete m[k];},clear:function(){m={};},key:function(i){var ks=Object.keys(m);return i<ks.length?ks[i]:null;},get length(){return Object.keys(m).length;}};}['localStorage','sessionStorage'].forEach(function(n){try{window[n].getItem('__probe');}catch(e){try{Object.defineProperty(window,n,{value:mem(),configurable:true});}catch(_){}}});})();<\/script>";

  function buildPreviewDoc(art) {
    const fitCss = "<style>:where(html,body){box-sizing:border-box;}:where(canvas,svg){max-width:100vw;max-height:100vh;width:auto;height:auto;object-fit:contain;}</style>";
    const head = '<base target="_blank"><meta name="referrer" content="no-referrer">' + fitCss + PREVIEW_SHIM;
    if (art.kind === "svg") {
      return `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>html,body{margin:0;height:100%;background:#0b0f14;display:grid;place-items:center}svg{max-width:100%;max-height:100%;height:auto}</style></head><body>${art.code}</body></html>`;
    }
    const c = art.code;
    if (/<html[\s>]/i.test(c)) {
      let doc = /^<!doctype/i.test(c) ? c : "<!doctype html>\n" + c;
      if (/<head[\s>]/i.test(doc)) doc = doc.replace(/<head([^>]*)>/i, `<head$1>${head}`);
      else doc = doc.replace(/<html([^>]*)>/i, `<html$1><head>${head}</head>`);
      return doc;
    }
    return `<!doctype html><html><head><meta charset="utf-8">${head}<style>body{margin:0;padding:24px;background:#0f141b;color:#e6edf5;font-family:system-ui,"Segoe UI",Arial,sans-serif}</style></head><body>${c}</body></html>`;
  }

  function iconFor(art) {
    if (art.kind === "html" && !art.fullDoc) return "</>";
    return ART_META[art.kind]?.icon || "FILE";
  }

  function kindLabel(art) {
    if (art.kind === "html") return art.fullDoc ? "HTML page" : "HTML snippet";
    if (art.kind === "doc") return "Document" + (art.lang ? " · " + String(art.lang).toUpperCase() : "");
    if (art.kind === "file") {
      const ext = (urlName(art.url || "").split(".").pop() || "").toUpperCase();
      return ext && ext.length <= 5 ? ext + " file" : "File";
    }
    return ART_META[art.kind]?.label || "File";
  }

  // Preview shown inside the chat card; HTML & SVG open cleanly in the right Canvas Preview without running background iframes.
  function miniPreviewHtml(art, idx, msgId) {
    if (art.kind === "html" || art.kind === "svg") {
      const msg = esc(msgId || "");
      return `<div class="artifact-mini-wrap static" data-open-artifact="${idx}" data-msg="${msg}" role="button" tabindex="0" title="Click to open in Canvas Preview">
        <div class="artifact-mini-static">
          <div class="art-static-left">
            <span class="art-static-ico">${esc(iconFor(art))}</span>
            <div class="art-static-text">
              <b>${esc(art.title || art.fileName)}</b>
              <span>${esc(kindLabel(art))} · Click to open in Canvas Preview</span>
            </div>
          </div>
          <button class="mini-btn artifact-open" type="button" data-open-artifact="${idx}" data-msg="${msg}">Open in panel</button>
        </div>
      </div>`;
    }
    if (art.kind === "image") {
      return `<div class="artifact-mini-wrap image"><img class="artifact-mini-img" src="${esc(art.url)}" alt="${esc(art.title)}" loading="lazy" referrerpolicy="no-referrer"><span class="artifact-mini-hint">Click to open in panel</span></div>`;
    }
    if (art.kind === "pdf") {
      return `<div class="artifact-mini-doc placeholder">PDF document · click to open in panel</div>`;
    }
    if (art.kind === "site") {
      return `<div class="artifact-mini-wrap"><iframe class="artifact-mini" title="Preview of ${esc(art.title)}" src="${esc(art.url)}" sandbox="${SANDBOX_SITE}" referrerpolicy="no-referrer" tabindex="-1" aria-hidden="true"></iframe><span class="artifact-mini-hint">Click to open site in panel</span></div>`;
    }
    if (art.kind === "doc") {
      if (art.code != null) {
        const inner = art.lang === "md" ? mdToHtml(art.code) : `<pre class="doc-text">${esc(art.code)}</pre>`;
        return `<div class="artifact-mini-doc"><div class="md">${inner}</div></div>`;
      }
      return `<div class="artifact-mini-doc placeholder">Click to open this document in the panel</div>`;
    }
    return "";
  }

  function artifactCardHtml(art, idx, msgId) {
    const msg = esc(msgId || "");
    const hasCode = art.code != null;
    const isLive = art.kind === "html" || art.kind === "svg";
    const sub = [art.title, kindLabel(art), art.bytes != null ? fmtBytes(art.bytes) : ""].filter(Boolean).join(" · ");
    return `<div class="artifact-card${isLive ? " is-live" : ""}" data-msg="${msg}">
      <div class="artifact-card-main" data-open-artifact="${idx}" data-msg="${msg}" role="button" tabindex="0" title="Click to open in the side panel">
        <span class="artifact-ico">${esc(iconFor(art))}</span>
        <div class="artifact-card-text">
          <b>${esc(art.fileName)}</b>
          <span>${esc(sub)}</span>
        </div>
        <div class="artifact-card-actions">
          <button class="mini-btn artifact-open" type="button" data-open-artifact="${idx}" data-msg="${msg}">Open in panel</button>
          ${hasCode ? `<button class="mini-btn" type="button" data-copy-art="${idx}" data-msg="${msg}">Copy code</button>` : ""}
          ${hasCode ? `<button class="mini-btn" type="button" data-toggle-artifact-code>Show code</button>` : ""}
          <button class="icon-act store-btn" type="button" data-store-art="${idx}" data-msg="${msg}" title="Store in Storage" aria-label="Store in Storage">${ICONS.bookmark}</button>
        </div>
      </div>
      ${miniPreviewHtml(art, idx, msgId)}
      ${hasCode ? `<pre class="artifact-code" hidden><div class="code-head"><span>${esc(art.lang || "html")}</span><div class="code-actions"><button class="code-store" type="button" data-store-art="${idx}" data-msg="${msg}" title="Store in Storage" aria-label="Store in Storage">${ICONS.bookmark}<span>Store</span></button><button class="code-copy" type="button">Copy</button></div></div><code>${highlightCode(art.code, art.lang || "html")}</code></pre>` : ""}
    </div>`;
  }

  function inlineArtifactHtml(art, idx, msgId) {
    const msg = esc(msgId || "");
    if (art.kind === "image") {
      return `<figure class="inline-artifact inline-image" data-open-artifact="${idx}" data-msg="${msg}" role="button" tabindex="0" title="Click to open in the side panel">
        <img src="${esc(art.url)}" alt="${esc(art.title)}" loading="lazy" referrerpolicy="no-referrer">
        <figcaption><b>${esc(art.title)}</b><span>Image · click to open in panel</span></figcaption>
      </figure>`;
    }
    const sub = art.fileName && art.fileName !== art.title ? `${kindLabel(art)} · ${art.fileName}` : `${kindLabel(art)} · open preview`;
    return `<button class="inline-artifact inline-chip" type="button" data-open-artifact="${idx}" data-msg="${msg}" title="Click to open in the side panel">
      <span class="inline-chip-ico">${esc(iconFor(art))}</span>
      <span class="inline-chip-text"><b>${esc(art.title || art.fileName)}</b><span>${esc(sub)}</span></span>
    </button>`;
  }

  /* ============================ Markdown (ChatGPT-style) ============================ */

  const MD_TEX_SYMS = {
    cdot: "·", times: "×", div: "÷", pm: "±", mp: "∓", le: "≤", leq: "≤", ge: "≥", geq: "≥", neq: "≠", approx: "≈", equiv: "≡",
    to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", Leftarrow: "⇐", infty: "∞", sum: "∑", prod: "∏", int: "∫",
    partial: "∂", nabla: "∇", in: "∈", notin: "∉", subset: "⊂", cup: "∪", cap: "∩", forall: "∀", exists: "∃", ldots: "…", dots: "…",
    quad: " ", qquad: "  ", sin: "sin", cos: "cos", tan: "tan", log: "log", ln: "ln", lim: "lim", max: "max", min: "min",
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", lambda: "λ", mu: "μ", nu: "ν", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", chi: "χ", psi: "ψ", omega: "ω",
    Delta: "Δ", Gamma: "Γ", Theta: "Θ", Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Omega: "Ω",
    ",": " ", ";": " ", ":": " ", "!": "",
  };

  /** Small LaTeX to HTML coverter for common math (no library). Input must already be HTML-escaped. */
  function texToHtml(src) {
    let s = String(src || "");
    s = s.replace(/\\\\/g, "<br>");
    for (let n = 0; n < 4; n++) {
      const next = s.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_, a, b) => `<span class="math-frac"><span class="math-num">${a}</span><span class="math-den">${b}</span></span>`);
      if (next === s) break;
      s = next;
    }
    s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, (_, a) => `√<span class="math-rad">${a}</span>`);
    s = s.replace(/\\(?:text|mathrm|mathbf|textbf|operatorname|mbox)\s*\{([^{}]*)\}/g, (_, t) => `<span class="math-text">${t}</span>`);
    s = s.replace(/\\left|\\right|\\big|\\Big|\\bigg/g, "");
    s = s.replace(/\\([a-zA-Z]+|[,;:!])/g, (m0, name) => (MD_TEX_SYMS[name] !== undefined ? MD_TEX_SYMS[name] : ""));
    s = s
      .replace(/\^\{([^{}]*)\}/g, '<sup class="math-sup">$1</sup>')
      .replace(/\^([A-Za-z0-9+-])/g, '<sup class="math-sup">$1</sup>')
      .replace(/_\{([^{}]*)\}/g, '<sub class="math-sub">$1</sub>')
      .replace(/_([A-Za-z0-9+-])/g, '<sub class="math-sub">$1</sub>')
      .replace(/[{}]/g, "");
    return s;
  }

  /** Fast zero-dependency syntax highlighter for Markdown code blocks (HTML-safe). */
  function highlightCode(raw, lang = "") {
    const l = String(lang || "").toLowerCase();
    const src = String(raw || "");
    if (!src) return "";
    if (l === "text" || l === "txt" || l === "plain") return esc(src);
    const isHtml = /^(html|htm|xml|svg|vue|svelte)$/.test(l);
    const isCss = /^(css|scss|less)$/.test(l);
    const isPy = /^(py|python)$/.test(l);
    const isSh = /^(sh|bash|zsh|shell)$/.test(l);
    const isJson = /^json$/.test(l);
    const KW = isPy
      ? /\b(?:def|class|return|import|from|as|if|elif|else|for|while|break|continue|pass|try|except|finally|raise|with|lambda|yield|async|await|and|or|not|in|is|None|True|False|global|nonlocal)\b/
      : isSh
        ? /\b(?:if|then|else|elif|fi|for|in|do|done|while|case|esac|function|return|export|local|echo|cd|npm|node|git|curl|mkdir|rm|cp|mv|cat|ls|grep|chmod|sudo)\b/
        : /\b(?:const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|default|try|catch|finally|throw|new|class|extends|super|this|import|export|from|as|async|await|typeof|instanceof|in|of|void|delete|true|false|null|undefined|interface|type|enum|implements|readonly|public|private|protected|static|yield|SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|DROP|JOIN|LEFT|RIGHT|ON|AND|OR|NOT|ORDER|BY|GROUP|LIMIT|AS)\b/;
    const pattern = isHtml
      ? /(<!--[\s\S]*?-->|<\/?[a-zA-Z][\w:-]*|\/?>|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b[a-zA-Z_:][\w:.-]*(?==))/g
      : isCss
        ? /(\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|@[a-z-]+|#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|s|ms|deg|fr)?\b|[a-z-]+(?=\s*:))/g
        : isJson
          ? /("(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|-?\b\d+(?:\.\d+)?\b|\b(?:true|false|null)\b)/g
          : isPy || isSh
            ? /(#[^\n]*|"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*(?=\s*\()|\b[A-Za-z_]\w*\b)/g
            : /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*(?=\s*\()|\b[A-Za-z_]\w*\b)/g;

    let out = "";
    let last = 0;
    for (const m of src.matchAll(pattern)) {
      const idx = m.index ?? 0;
      if (idx > last) out += esc(src.slice(last, idx));
      const tok = m[0];
      let cls = "";
      if (isHtml) {
        if (tok.startsWith("<!--")) cls = "tok-cmt";
        else if (tok.startsWith("<") || tok === ">" || tok === "/>") cls = "tok-tag";
        else if (tok.startsWith('"') || tok.startsWith("'")) cls = "tok-str";
        else cls = "tok-attr";
      } else if (isCss) {
        if (tok.startsWith("/*")) cls = "tok-cmt";
        else if (tok.startsWith('"') || tok.startsWith("'")) cls = "tok-str";
        else if (tok.startsWith("@")) cls = "tok-kw";
        else if (tok.startsWith("#") || /^\d/.test(tok)) cls = "tok-num";
        else cls = "tok-attr";
      } else if (isJson) {
        if (tok.startsWith('"')) {
          const after = src.slice(idx + tok.length);
          cls = /^\s*:/.test(after) ? "tok-attr" : "tok-str";
        } else if (/^-?\d/.test(tok)) cls = "tok-num";
        else cls = "tok-kw";
      } else {
        if (tok.startsWith("//") || tok.startsWith("/*") || ((isPy || isSh) && tok.startsWith("#"))) cls = "tok-cmt";
        else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith("`")) cls = "tok-str";
        else if (/^\d/.test(tok)) cls = "tok-num";
        else if (KW.test(tok) && !/^\s*\(/.test(src.slice(idx + tok.length))) cls = "tok-kw";
        else if (/^\s*\(/.test(src.slice(idx + tok.length))) cls = "tok-fn";
      }
      out += cls ? `<span class="${cls}">${esc(tok)}</span>` : esc(tok);
      last = idx + tok.length;
    }
    if (last < src.length) out += esc(src.slice(last));
    return out;
  }

  function mdToHtml(src, opts = {}) {
    if (!src) return "";
    const codeBlocks = [];
    // Strip raw OpenAI/Perplexity-style citation markers like 【2†L1-L4】
    let text = String(src).replace(/\r\n?/g, "\n").replace(/【[^】]*】/g, "");

    // 1. Fenced code blocks (``` or ~~~). An open fence that never closes (while streaming) runs to the end.
    {
      const fLines = text.split("\n");
      const fOut = [];
      let fi = 0;
      while (fi < fLines.length) {
        const open = fLines[fi].match(/^ {0,3}(`{3,}|~{3,})[ \t]*([^\n]*)$/);
        if (open) {
          const fence = open[1];
          const lang = (String(open[2] || "").trim().split(/\s+/)[0] || "").toLowerCase();
          const closeRe = new RegExp("^ {0,3}" + (fence[0] === "`" ? "`" : "~") + "{" + fence.length + ",}\\s*$");
          fi++;
          const buf = [];
          while (fi < fLines.length && !closeRe.test(fLines[fi])) {
            buf.push(fLines[fi]);
            fi++;
          }
          if (fi < fLines.length) fi++;
          const idx = codeBlocks.length;
          codeBlocks.push({ lang: lang || "code", code: buf.join("\n").replace(/\n$/, "") });
          fOut.push(`\u0000CODE${idx}\u0000`);
          continue;
        }
        fOut.push(fLines[fi]);
        fi++;
      }
      text = fOut.join("\n");
    }

    const att = opts.attachments || null;
    const findUrlArt = (u) => {
      if (!att) return null;
      const key = unescHtml(u);
      return att.byUrl[key] != null ? att.list[att.byUrl[key]] : null;
    };
    const mathInline = (t) => `<span class="math math-inline">${texToHtml(t)}</span>`;
    const mathBlock = (t) => `<div class="math math-block">${texToHtml(esc(t))}</div>`;

    const inline = (s) => {
      let out = esc(s);
      const stash = [];
      const placed = new Set();
      const hold = (html) => `\u0000H${stash.push(html) - 1}\u0000`;
      // Inline code first, so nothing inside it is parsed as Markdown.
      out = out.replace(/`([^`\n]+)`/g, (_, c) => hold(`<code>${c}</code>`));
      // Images: previewable ones become a clickable figure; other images render inline.
      out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (m0, alt, url) => {
        const art = findUrlArt(url);
        if (art) {
          placed.add(art.index);
          return hold(inlineArtifactHtml(art, art.index, opts.msgId));
        }
        return hold(`<img class="md-img" src="${url}" alt="${alt}" loading="lazy" referrerpolicy="no-referrer">`);
      });
      // Links: PDF, document, file, and site links open the preview panel; other links stay normal.
      out = out.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (m0, label, url) => {
        const art = findUrlArt(url);
        if (art) {
          placed.add(art.index);
          return hold(inlineArtifactHtml(art, art.index, opts.msgId));
        }
        if (!/^(https?:\/\/|\/|#)/i.test(url) && !/^mailto:/i.test(url)) return hold(`${label} (${url})`);
        return hold(`<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`);
      });
      // Bare artifact URLs still in the text (for example a pasted image, PDF, or site link).
      if (att) {
        for (const art of att.list) {
          if (placed.has(art.index)) continue;
          if (!art.url || art.kind === "html" || art.kind === "svg") continue;
          const u = esc(art.url);
          const re = new RegExp(`(?<![="'])${escapeRe(u)}(?![\\w/])`, "g");
          out = out.replace(re, () => {
            placed.add(art.index);
            return hold(inlineArtifactHtml(art, art.index, opts.msgId));
          });
        }
      }
      // Autolinks: <https://...> and bare URLs.
      out = out.replace(/&lt;((?:https?:\/\/|mailto:)[^&\s]+)&gt;/g, (m0, u) => hold(`<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`));
      out = out.replace(/(^|[\s(])((?:https?:\/\/|www\.)[^\s<)\u0000]+)/g, (m0, pre, raw) => {
        const url = raw.replace(/[.,;:!?]+$/, "");
        const tail = raw.slice(url.length);
        const href = /^www\./i.test(url) ? "https://" + url : url;
        return `${pre}${hold(`<a href="${href}" target="_blank" rel="noopener noreferrer">${url}</a>`)}${tail}`;
      });
      // Math: \( ... \) and $...$ (but not currency like $5 or $10).
      out = out.replace(/\\\((.+?)\\\)/g, (m0, t) => hold(mathInline(t)));
      out = out.replace(/(^|[^\\$\w])\$(?!\s)([^\n$]+?)(?<!\s)\$(?![\d\w])/g, (m0, pre, t) => `${pre}${hold(mathInline(t))}`);
      // Emphasis and strikethrough.
      out = out
        .replace(/\*\*\*([^*\n]+)\*\*\*/g, "<strong><em>$1</em></strong>")
        .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
        .replace(/(^|[^\w])__([^_\n]+)__(?!\w)/g, "$1<strong>$2</strong>")
        .replace(/(^|[^\w*])\*([^*\s][^*\n]*?)\*(?!\*)/g, "$1<em>$2</em>")
        .replace(/(^|[^\w])_([^_\s][^_\n]*?)_(?!\w)/g, "$1<em>$2</em>")
        .replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
      return out.replace(/\u0000H(\d+)\u0000/g, (_, n) => stash[Number(n)] || "");
    };

    const codeHtml = (cb) =>
      `<pre class="md-code-block"><div class="code-head"><span>${esc(cb.lang || "code")}</span><div class="code-actions"><button class="code-store" type="button" title="Store in Storage" aria-label="Store in Storage">${ICONS.bookmark}<span>Store</span></button><button class="code-copy" type="button">Copy</button></div></div><code>${highlightCode(cb.code, cb.lang)}</code></pre>`;

    const listRe = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
    const indentOf = (s) => s.replace(/\t/g, "    ").length;
    const parseList = (ls, start) => {
      const roots = [];
      const stack = [];
      let idx = start;
      let lastItem = null;
      while (idx < ls.length) {
        const ln = ls[idx];
        const lm = ln.match(listRe);
        if (lm) {
          const indent = indentOf(lm[1]);
          const ordered = /^\d/.test(lm[2]);
          let itemText = lm[3].trim();
          let task = "";
          const tm = itemText.match(/^\[([ xX])\]\s+(.*)$/);
          if (tm) {
            task = tm[1].toLowerCase() === "x" ? "checked" : "unchecked";
            itemText = tm[2];
          }
          while (stack.length && indent < stack[stack.length - 1].indent) {
            const popped = stack.pop();
            if (popped.parentItem) lastItem = popped.parentItem;
          }
          let node = stack[stack.length - 1];
          if (!node) {
            node = { indent, ordered, items: [], parentItem: null };
            stack.push(node);
            roots.push(node);
          } else if (indent > node.indent) {
            const list = { indent, ordered, items: [], parentItem: lastItem };
            if (lastItem) lastItem.children.push(list);
            stack.push(list);
            node = list;
          } else if (indent === node.indent && ordered !== node.ordered) {
            stack.pop();
            const parent = node.parentItem || null;
            node = { indent, ordered, items: [], parentItem: parent };
            if (parent) parent.children.push(node);
            else roots.push(node);
            stack.push(node);
          }
          const item = { text: itemText, task, children: [] };
          node.items.push(item);
          lastItem = item;
          idx++;
          continue;
        }
        if (/^\s*$/.test(ln)) {
          let j = idx + 1;
          while (j < ls.length && /^\s*$/.test(ls[j])) j++;
          if (j < ls.length && listRe.test(ls[j])) {
            idx++;
            continue;
          }
          break;
        }
        const blocky = /^\s*(#{1,6}\s|>|\$\$|\\\[)/.test(ln) || /^\u0000CODE\d+\u0000$/.test(ln.trim()) || /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(ln);
        if (lastItem && /^\s{2,}\S/.test(ln) && !blocky) {
          lastItem.text += " " + ln.trim();
          idx++;
          continue;
        }
        if (lastItem && !blocky && !/^\s*\|/.test(ln)) {
          lastItem.text += " " + ln.trim();
          idx++;
          continue;
        }
        break;
      }
      const render = (list) => {
        const tag = list.ordered ? "ol" : "ul";
        const items = list.items
          .map((it) => {
            const box = it.task ? `<input type="checkbox" class="task-box" disabled${it.task === "checked" ? " checked" : ""}> ` : "";
            return `<li${it.task ? ' class="task-item"' : ""}>${box}${inline(it.text)}${it.children.map(render).join("")}</li>`;
          })
          .join("");
        return `<${tag}>${items}</${tag}>`;
      };
      return { html: roots.length ? roots.map(render).join("") : "", next: idx };
    };

    const lines = text.split("\n");
    const out = [];
    let para = [];
    let i = 0;
    const flush = () => {
      if (para.length) {
        out.push(`<p>${para.map(inline).join("<br>")}</p>`);
        para = [];
      }
    };

    while (i < lines.length) {
      const line = lines[i];
      let m;
      const codeOnly = line.trim().match(/^\u0000CODE(\d+)\u0000$/);
      if (codeOnly) {
        flush();
        out.push(codeOnly[0]);
        i++;
        continue;
      }
      if (/^\s*$/.test(line)) {
        flush();
        i++;
        continue;
      }
      // Setext heading: a text line followed by === or ---.
      if (para.length === 1 && /^\s*(=+|-{2,})\s*$/.test(line)) {
        const lv = line.trim()[0] === "=" ? 1 : 2;
        out.push(`<h${lv}>${inline(para.pop())}</h${lv}>`);
        i++;
        continue;
      }
      if ((m = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/))) {
        flush();
        const lv = m[1].length;
        out.push(`<h${lv}>${inline(m[2])}</h${lv}>`);
        i++;
        continue;
      }
      if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
        flush();
        out.push("<hr>");
        i++;
        continue;
      }
      if (/^\s{0,3}>\s?/.test(line)) {
        flush();
        const buf = [];
        while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i])) {
          buf.push(lines[i].replace(/^\s{0,3}>\s?/, "").replace(/^>\s?/, ""));
          i++;
        }
        out.push(`<blockquote>${buf.map(inline).join("<br>")}</blockquote>`);
        continue;
      }
      // Display math: $$ ... $$ or \[ ... \].
      if ((m = line.match(/^\s*\$\$(.+?)\$\$\s*$/))) {
        flush();
        out.push(mathBlock(m[1]));
        i++;
        continue;
      }
      if (/^\s*\$\$\s*$/.test(line)) {
        flush();
        const buf = [];
        i++;
        while (i < lines.length && !/^\s*\$\$\s*$/.test(lines[i])) {
          buf.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        out.push(mathBlock(buf.join("\n")));
        continue;
      }
      if ((m = line.match(/^\s*\\\[(.+?)\\\]\s*$/))) {
        flush();
        out.push(mathBlock(m[1]));
        i++;
        continue;
      }
      if (/^\s*\\\[\s*$/.test(line)) {
        flush();
        const buf = [];
        i++;
        while (i < lines.length && !/^\s*\\\]\s*$/.test(lines[i])) {
          buf.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        out.push(mathBlock(buf.join("\n")));
        continue;
      }
      // Table (GitHub style) with column alignment.
      if (/\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[i + 1])) {
        flush();
        const splitRow = (r) => {
          let s = r.trim();
          if (s.startsWith("|")) s = s.slice(1);
          if (s.endsWith("|")) s = s.slice(0, -1);
          return s.split("|").map((c) => c.trim());
        };
        const head = splitRow(line);
        const aligns = splitRow(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? "center" : /-+:$/.test(c) ? "right" : /^:-+/.test(c) ? "left" : ""));
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() !== "" && /\|/.test(lines[i]) && !/^\u0000CODE/.test(lines[i].trim())) {
          rows.push(splitRow(lines[i]));
          i++;
        }
        const cell = (tag, c, k) => `<${tag}${aligns[k] ? ` style="text-align:${aligns[k]}"` : ""}>${inline(c || "")}</${tag}>`;
        out.push(
          `<div class="md-table-wrap"><table><thead><tr>${head.map((h, k) => cell("th", h, k)).join("")}</tr></thead><tbody>${rows
            .map((r) => `<tr>${head.map((_, k) => cell("td", r[k] || "", k)).join("")}</tr>`)
            .join("")}</tbody></table></div>`,
        );
        continue;
      }
      // Lists: nested, ordered, and task lists.
      if (listRe.test(line)) {
        flush();
        const res = parseList(lines, i);
        if (res.html) out.push(res.html);
        i = res.next > i ? res.next : i + 1;
        continue;
      }
      para.push(line);
      i++;
    }
    flush();
    return out.join("\n").replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => {
      const n = Number(idx);
      const cb = codeBlocks[n];
      if (!cb) return "";
      const ai = opts.attachments ? opts.attachments.byBlock[n] : null;
      if (ai != null) return artifactCardHtml(opts.attachments.list[ai], ai, opts.msgId);
      return codeHtml(cb);
    });
  }

  /* ============================ SSE reader ============================ */

  async function readSse(res, onEvent) {
    if (!res.body) throw new Error("This browser cannot read a stream response.");
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let idx;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        for (const line of block.split("\n")) {
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          let data;
          try {
            data = JSON.parse(payload);
          } catch {
            continue;
          }
          onEvent(data);
        }
      }
    }
  }

  /* ============================ Render: top bar, providers, plan bar ============================ */

  function renderTopbar() {
    const st = S.state;
    if (!st) return;
    const pill = $("#gatewayPill");
    if (pill) {
      pill.innerHTML = `<i class="dot"></i><span>Online</span>`;
      pill.classList.remove("off");
    }
    const keyText = $("#keyPillText");
    if (keyText) keyText.textContent = st.gatewayKeyMasked || "fr_…";
  }

  function providerCardHtml(p) {
    const keys = p.keys || [];
    const firstKey = keys.find((k) => k.enabled) || keys[0];
    const keyHint = p.isDemo ? "DEMO" : p.keyless ? "NO KEY" : keys.length ? firstKey.hint + (keys.length > 1 ? ` +${keys.length - 1}` : "") : "no key";
    keyHint;
    const dotCls = p.status === "ready" ? "ready" : p.status === "error" ? "error" : p.status === "cooldown" ? "cooldown" : "";
    const meta = `${p.models.length} model${p.models.length === 1 ? "" : "s"}${p.latencyMs ? ` · ${fmtMs(p.latencyMs)}` : ""}`;
    const def = p.defaultModel || "";
    let errHtml = "";
    if (p.chatBlocked) {
      const hint = p.lastTest?.hint ? ` ${p.lastTest.hint}` : "";
      errHtml = `<div class="prov-err" title="${esc((p.chatBlocked.reason || "") + hint)}">Chat blocked: ${esc(p.chatBlocked.reason)}${esc(hint)}</div>`;
    } else if (p.lastError) errHtml = `<div class="prov-err warn" title="${esc(p.lastError)}">${esc(p.lastError)}</div>`;
    else if (p.lastTest?.warning) errHtml = `<div class="prov-err warn" title="${esc(p.lastTest.warning)}">${esc(p.lastTest.warning)}</div>`;
    return `<div class="prov-card ${p.enabled ? "" : "off"}" data-provider="${esc(p.id)}">
      <div class="prov-top">
        <span class="prov-dot ${dotCls}" title="Provider status: ${esc(p.status)}"></span>
        <span class="prov-key" title="${esc(keyHint)}">${esc(keyHint)}</span>
        <span class="prov-name" title="${esc(p.name)}">${esc(p.name)}</span>
        <label class="switch" title="${p.enabled ? "Disable" : "Enable"} ${esc(p.name)}"><input type="checkbox" data-toggle-provider="${esc(p.id)}" ${p.enabled ? "checked" : ""}><span class="slider"></span></label>
      </div>
      <div class="prov-sub">
        <span class="prov-url" title="${esc(p.baseUrl)}">${esc(p.baseUrl)}</span>
        <span class="prov-meta">${esc(meta)}</span>
      </div>
      <div class="prov-bottom">
        <span class="prov-def" title="${esc(def)}">${esc(def || "no default model")}</span>
        <div class="prov-actions">
          <button class="mini-btn" type="button" data-p-act="models" data-p-id="${esc(p.id)}" title="Manage models">Models</button>
          <button class="mini-btn" type="button" data-p-act="edit" data-p-id="${esc(p.id)}" title="Edit provider and keys">Edit</button>
          <button class="mini-btn" type="button" data-p-act="test" data-p-id="${esc(p.id)}" title="Test the key with a real chat request">Test</button>
          <button class="icon-btn" type="button" data-p-act="delete" data-p-id="${esc(p.id)}" title="Delete provider" aria-label="Delete provider">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>
          </button>
        </div>
      </div>
      ${errHtml}
    </div>`;
  }

  function renderProviders() {
    const st = S.state;
    if (!st) return;
    const enabledCount = st.providers.filter((p) => p.enabled).length;
    $("#providerCount").textContent = `${enabledCount}/${st.providers.length}`;
    const list = $("#providerList");
    const prevScroll = list.scrollTop;
    list.innerHTML = st.providers.map(providerCardHtml).join("");
    list.scrollTop = prevScroll;

    const fusionOn = fusionModeOn(st);
    $("#modeAuto").classList.toggle("active", !fusionOn);
    $("#modeFusion").classList.toggle("active", fusionOn);
    const taskNow = st.settings.auto?.task || "all";
    $$("#taskFocusSeg button").forEach((b) => b.classList.toggle("active", b.dataset.taskFocus === taskNow));
    const f = st.settings.fusion || {};
    const chatModels = st.models.filter((m) => m.chat && m.enabled && m.providerEnabled);
    const panelCount = (f.panel && f.panel.length) || Math.min(f.k || 3, Math.max(1, chatModels.length));
    $("#fusionCount").textContent = String(panelCount);

    $("#rotationToggle").checked = st.settings.continuousRotation !== false;
    const activeKeyCount = st.providers.filter((p) => p.enabled && p.type !== "demo").reduce((a, p) => a + p.keys.filter((k) => k.enabled).length, 0);
    $("#rotationInfo").textContent = st.settings.continuousRotation !== false ? `next key auto · ${activeKeyCount} key${activeKeyCount === 1 ? "" : "s"}` : `least-recently-used · ${activeKeyCount} key${activeKeyCount === 1 ? "" : "s"}`;
  }

  function renderPlanBar() {
    const st = S.state;
    const bar = $("#planBar");
    if (!st || !bar) return;
    const cur = st.settings.strategy;
    const f = st.settings.fusion || {};
    const chatModels = st.models.filter((m) => m.chat && m.enabled && m.providerEnabled);
    let panelNames = [];
    if (Array.isArray(f.panel) && f.panel.length) {
      panelNames = f.panel.map((k) => findModel(k)).filter(Boolean).map((m) => shortModelName(m.remoteId));
    } else {
      panelNames = chatModels
        .slice()
        .sort((a, b) => modelMark(b, "long") - modelMark(a, "long"))
        .slice(0, Math.min(f.k || 3, chatModels.length))
        .map((m) => shortModelName(m.remoteId));
    }
    const fusionOn = fusionModeOn(st);
    const focus = TASK_FOCUS.find((x) => x.id === (st.settings.auto?.task || "all")) || TASK_FOCUS[0];
    bar.innerHTML = `<span class="plan-seg ${!fusionOn ? "active" : ""}" title="Open task routing settings"><b>Decision</b> on · task ${esc(focus.label)}</span>
      <span class="plan-div"></span>
      <span class="plan-seg ${fusionOn ? "active" : ""}" title="Fusion: models draft, the decision model checks and answers"><b>Fusion</b> <span class="plan-models">${esc(fusionOn ? (panelNames.length ? panelNames.join(", ") : "multi-model") : "off")}</span></span>`;
  }

  /* ============================ Render: left tabs (logs / models) ============================ */

  function logRowHtml(l, idx) {
    const ok = !(l.error || l.status === "ERR" || (Number(l.status) >= 400));
    const status = l.status === undefined || l.status === null ? "—" : l.status;
    const pt = Number(l.promptTokens) || 0;
    const ct = Number(l.completionTokens) || 0;
    const tot = Number(l.totalTokens) || (pt + ct);
    const score = Number.isFinite(Number(l.score)) && Number(l.score) > 0 ? Math.round(Number(l.score)) : null;
    const scoreCls = score == null ? "" : score >= 80 ? "good" : score >= 60 ? "mid" : "low";
    const tokHtml = tot > 0 ? `<span class="log-tok" title="Prompt ${pt} / Completion ${ct} / Total ${tot} tokens">↑${fmtTokens(pt)} ↓${fmtTokens(ct)} <b>${fmtTokens(tot)}</b></span>` : "";
    const rateHtml = score != null ? `<span class="log-rate ${scoreCls}" title="Model rating / session score">★ ${score}</span>` : "";
    const hasTrace = Array.isArray(l.trace) && l.trace.length > 0;
    const open = S.openLogs.has(l.id);
    return `<div class="log-row ${ok ? "" : "error"}" ${hasTrace ? `data-log="${esc(l.id)}"` : ""}>
      <div class="log-line1">
        <span class="log-time">${fmtTime(l.ts)}</span>
        <span class="log-status ${ok ? "st-200" : "st-err"}">${esc(status)}</span>
        <span class="log-type t-${esc(String(l.type || "LOG").toUpperCase())}">${esc(String(l.type || "LOG").toUpperCase())}</span>
        <span class="log-model" title="${esc(l.model || "")}${l.provider ? ` · ${esc(l.provider)}` : ""}">${esc(shortModelName(l.model || ""))}${l.provider ? ` <span class="muted">· ${esc(l.provider)}</span>` : ""}</span>
        <span class="log-right">
          <span class="log-ms">${esc(fmtMs(l.ms || 0))}</span>
          ${tokHtml}
          ${rateHtml}
        </span>
      </div>
      ${l.note ? `<div class="log-note">${esc(l.note)}</div>` : ""}
      ${hasTrace && open ? `<div class="log-trace">${traceLines(l.trace)}</div>` : ""}
    </div>`;
  }

  function traceLines(trace) {
    if (!Array.isArray(trace) || !trace.length) return "";
    return trace
      .map((t) => {
        const cls = t.ok ? "trace-ok" : "trace-bad";
        const status = t.status || (t.ok ? 200 : "ERR");
        return `<div><span class="${cls}">${t.ok ? "✓" : "✕"} ${esc(status)}</span> · ${esc(t.provider || "")} · ${esc(shortModelName(t.model || ""))}${t.key ? ` · key ${esc(t.key)}` : ""}${t.ms ? ` · ${Math.round(t.ms)}ms` : ""}${t.error ? ` — ${esc(t.error)}` : ""}</div>`;
      })
      .join("");
  }

  function logsBodyHtml() {
    const logs = S.state.logs || [];
    if (!logs.length) return `<div class="empty-note">No requests yet. Logs show every route, key, failover, and task decision.</div>`;
    let sumIn = 0;
    let sumOut = 0;
    let sumMs = 0;
    let cntMs = 0;
    let sumScore = 0;
    let cntScore = 0;
    for (const l of logs) {
      sumIn += Number(l.promptTokens) || 0;
      sumOut += Number(l.completionTokens) || 0;
      if (Number(l.ms) > 0) { sumMs += Number(l.ms); cntMs++; }
      if (Number.isFinite(Number(l.score)) && Number(l.score) > 0) { sumScore += Number(l.score); cntScore++; }
    }
    const totTok = sumIn + sumOut;
    const avgMs = cntMs ? Math.round(sumMs / cntMs) : 0;
    const avgScore = cntScore ? Math.round(sumScore / cntScore) : null;
    const summary = `<div class="log-summary">
      <span>${logs.length} req</span>
      <span class="meta-sep">·</span>
      <span title="Session tokens in / out / total">↑${fmtTokens(sumIn)} ↓${fmtTokens(sumOut)} <b>${fmtTokens(totTok)} tk</b></span>
      ${avgMs ? `<span class="meta-sep">·</span><span>avg ${esc(fmtMs(avgMs))}</span>` : ""}
      ${avgScore != null ? `<span class="meta-sep">·</span><span class="log-rate ${avgScore >= 80 ? "good" : avgScore >= 60 ? "mid" : "low"}">avg ★ ${avgScore}</span>` : ""}
    </div>`;
    return summary + logs.map(logRowHtml).join("");
  }

  function modelsBodyHtml() {
    const st = S.state;
    const all = st.models || [];
    const filter = S.modelFilter;
    const isImage = (m) => !!m.image && !m.chat;
    const chats = all.filter((m) => !isImage(m));
    const images = all.filter(isImage);
    let rows;
    let note;
    if (filter === "image") {
      rows = images.slice().sort((a, b) => modelMark(b, "img") - modelMark(a, "img") || b.score - a.score);
      note = `${rows.length} image model${rows.length === 1 ? "" : "s"}`;
    } else if (filter === "all") {
      rows = chats.slice().sort((a, b) => modelMark(b, "chat") - modelMark(a, "chat") || b.score - a.score);
      note = `${images.length} non-chat hidden`;
    } else {
      rows = chats.slice().sort((a, b) => modelMark(b, filter) - modelMark(a, filter) || b.score - a.score);
      note = `${rows.length} model${rows.length === 1 ? "" : "s"}`;
    }
    rows = rows.filter((m) => true).sort((a, b) => Number(b.enabled) - Number(a.enabled));
    const dKey = decisionModelKey();
    const chips = MODEL_FILTERS.map((f) => `<button class="filter-chip ${f.id === filter ? "active" : ""}" type="button" data-model-filter="${f.id}">${f.label}</button>`).join("");
    const rowsHtml = rows.length
      ? rows
          .map((m) => {
            const visited = m.calls > 0 || m.ratings?.source === "decision";
            const isJudge = m.key === dKey;
            const isGem = m.ratings?.isGem || m.isGem;
            const isNeverUse = m.ratings?.neverUse || m.neverUse;
            const isExplored = m.ratings?.exploredCount > 0;
            const sub = [
              m.providerName,
              m.reasoning ? "reasoning" : "",
              m.calls ? `${m.okRate ?? 0}% ok · ${m.calls} run${m.calls === 1 ? "" : "s"}${m.avgMs ? ` · ${fmtMs(m.avgMs)}` : ""}` : "not run yet",
              isNeverUse ? "never use" : !m.enabled ? "disabled" : !m.providerEnabled ? "provider off" : "",
            ]
              .filter(Boolean)
              .join(" · ");
            return `<div class="model-row ${m.enabled && m.providerEnabled && !isNeverUse ? "" : "off"}" data-model-key="${esc(m.key)}" title="Click for details and marks">
              <div class="model-main">
                <div class="model-name"><span>${esc(m.remoteId)}</span>${visited ? `<span class="vis" title="Verified by task tests or real runs">VIS</span>` : ""}${isJudge ? `<span class="vis judge" title="Decision model: routes tasks, rates models, and judges fusion">JUDGE</span>` : ""}${isGem ? `<span class="vis gem" title="Hidden Gem discovered by decision exploration">GEM</span>` : ""}${isNeverUse ? `<span class="vis never-use" title="Marked Never-Use by decision evaluation">NEVER-USE</span>` : ""}${isExplored ? `<span class="vis explore" title="Explored by random model slot">EXPLORE</span>` : ""}${isImage(m) ? `<span class="vis" title="Image model">IMG</span>` : ""}</div>
                <div class="model-sub" title="${esc(sub)}">${esc(sub)}</div>
              </div>
              ${ringsHtml(m)}
            </div>`;
          })
          .join("")
      : `<div class="empty-note">No models for this filter. Add a provider or enable models.</div>`;
    return `<div class="filter-row">${chips}<span class="filter-note">${esc(note)}</span></div>${rowsHtml}`;
  }

  function renderTabs() {
    const st = S.state;
    if (!st) return;
    const logs = st.logs || [];
    const models = st.models || [];
    $("#logCount").textContent = String(logs.length);
    $("#modelCount").textContent = String(models.length);
    if (!LEFT_TABS.includes(S.leftTab)) S.leftTab = "logs";
    $("#tabLogs").classList.toggle("active", S.leftTab === "logs");
    $("#tabModels").classList.toggle("active", S.leftTab === "models");
    $("#tabLogs").setAttribute("aria-selected", S.leftTab === "logs" ? "true" : "false");
    $("#tabModels").setAttribute("aria-selected", S.leftTab === "models" ? "true" : "false");
    const tools = $("#tabsTools");
    if (S.leftTab === "logs") {
      tools.innerHTML = `<button class="btn ghost sm" type="button" id="clearLogsBtn" title="Clear logs">Clear</button>`;
    } else {
      tools.innerHTML = `<button class="btn outline sm ${S.testsRunning ? "loading" : ""}" type="button" id="runTestsBtn" title="The decision model marks every model for IMAGE, CODE, LONG TEXT and CHAT">Run task tests</button>`;
    }
    const body = $("#leftTabBody");
    const prev = body.scrollTop;
    body.innerHTML = S.leftTab === "logs" ? logsBodyHtml() : modelsBodyHtml();
    body.scrollTop = prev;
  }

  /* ============================ Render: chat top bar, thread ============================ */

  const SKILL_SECTION_LABELS = [
    ["whenToUse", "When to use"],
    ["workflow", "Workflow"],
    ["rules", "Rules"],
    ["verification", "Verification"],
    ["examples", "Examples"],
    ["commands", "Commands"],
  ];

  function renderChatModeUi() {
    const mode = S.agent || "chat";
    const perm = S.permission || "manual";
    const permHost = $("#permHost");
    if (permHost) permHost.hidden = mode !== "agent";
    const badge = $("#modeBadge");
    if (badge) {
      if (mode === "agent") {
        badge.hidden = false;
        badge.className = "mode-badge agent";
        badge.textContent = `Agent · ${perm}`;
      } else if (mode === "think") {
        badge.hidden = false;
        badge.className = "mode-badge think";
        badge.textContent = "Think";
      } else {
        badge.hidden = true;
        badge.textContent = "";
      }
    }
    const form = $("#chatForm");
    if (form) {
      form.classList.toggle("mode-agent", mode === "agent");
      form.classList.toggle("mode-think", mode === "think");
    }
    const ta = $("#chatInput");
    if (ta) {
      ta.placeholder =
        mode === "agent"
          ? `Agent (${perm}) — inspect files, run commands, or build code…`
          : mode === "think"
            ? "Think — deep step-by-step reasoning before answering…"
            : "Ask anything…";
    }
  }

  function renderChatTopbar() {
    const st = S.state;
    if (!st) return;
    const chats = st.models.filter((m) => m.chat && m.enabled && m.providerEnabled);
    const ms = $("#modelSelect");
    ms.innerHTML =
      `<option value="auto">Auto</option>` +
      chats.map((m) => `<option value="${esc(m.key)}">${esc(m.remoteId)} · ${esc(m.providerName)}</option>`).join("");
    if (![...ms.options].some((o) => o.value === S.model)) S.model = "auto";
    ms.value = S.model;
    syncDropdown(ms);
    renderChatModeUi();
    syncWebSearchUI();
  }

  /** Web search glow: only lit when the user turns it on. */
  function syncWebSearchUI() {
    for (const sel of ["#webSearchBtn", "#webSearchTopBtn"]) {
      const b = $(sel);
      if (!b) continue;
      b.classList.toggle("on", !!S.webSearch);
      b.setAttribute("aria-pressed", S.webSearch ? "true" : "false");
      b.title = S.webSearch ? "Web search on" : "Web search";
    }
  }

  function toggleWebSearch(force) {
    S.webSearch = force === undefined ? !S.webSearch : !!force;
    savePrefs();
    renderChatTopbar();
  }

  function renderSkills() {
    const st = S.state;
    const skillList = $("#skillList");
    if (!skillList) return;
    const skills = st.skills || [];
    const badge = $("#skillCount");
    if (badge) badge.textContent = String(skills.length);
    if (skills.length === 0) {
      skillList.innerHTML = `<div class="empty-note">No skills installed.</div>`;
      return;
    }
    skillList.innerHTML = skills.map((s) => {
      const secs = s.sections || {};
      const pills = SKILL_SECTION_LABELS
        .filter(([k]) => Boolean(secs[k]))
        .map(([k, lbl]) => `<span class="skill-sec-pill${k === "commands" ? " cmd" : ""}">${esc(lbl)}</span>`)
        .join("");
      return `<div class="skill-card${s.enabled ? "" : " off"}" title="${esc(s.name)}">
        <div class="skill-top" data-skill-open="${esc(s.id)}" style="cursor:pointer">
          <div class="skill-main">
            <b>${esc(s.displayName || s.name)}</b>
            <span>${esc(s.description || "")}</span>
          </div>
        </div>
        ${pills ? `<div class="skill-sections-pills">${pills}</div>` : ""}
        <div class="skill-meta">
          <span class="meta-text ${s.enabled ? "ok" : ""}">${s.enabled ? "Enabled" : "Disabled"}</span>
          <div class="skill-actions">
            <button class="mini-btn" type="button" data-skill-toggle="${esc(s.id)}">${s.enabled ? "Disable" : "Enable"}</button>
            <button class="mini-btn" type="button" data-skill-del="${esc(s.id)}">Remove</button>
          </div>
        </div>
      </div>`;
    }).join("");
  }


  function renderLeftNav() {
    // show the selected page, hide the other pages
    $$("[data-page-panel]").forEach((s) => {
      s.hidden = s.dataset.pagePanel !== S.leftSection;
    });
    applyCanvasLayout();
    if (S.leftSection === "chat") scrollChat(true);
  }

  function fusionDrafts(m) {
    const fromMeta = m.meta?.fusion?.panel;
    if (Array.isArray(fromMeta) && fromMeta.length) {
      return fromMeta.map((d, i) => ({ index: i, model: d.model, provider: d.provider, status: d.status || "ok", content: d.content || "", ms: d.ms || 0, error: d.error || "", keyLabel: d.keyLabel || "" }));
    }
    return (m.events?.drafts || []).filter(Boolean);
  }

  function fmtSecs(ms) {
    const v = Math.max(0, Number(ms) || 0);
    if (v < 60000) return (v / 1000).toFixed(1) + "s";
    return `${Math.floor(v / 60000)}m ${Math.round((v % 60000) / 1000)}s`;
  }

  function fmtTokens(n) {
    const v = Math.max(0, Math.round(Number(n) || 0));
    if (v < 1000) return String(v);
    return (v / 1000).toFixed(v >= 10000 ? 0 : 1) + "k";
  }

  function estimateTokens(text) {
    return Math.round(String(text || "").length / 4);
  }

  function elapsedMs(m) {
    if (m.startedAt) return Math.max(0, (m.endedAt || Date.now()) - m.startedAt);
    return Math.max(0, Number(m.meta?.latencyMs) || 0);
  }

  function messageTokens(m) {
    const u = m.usage || m.meta?.usage || null;
    const tin = Number(u?.prompt_tokens) || 0;
    const tout = Number(u?.completion_tokens) || 0;
    const total = Number(u?.total_tokens) || tin + tout;
    if (total > 0) return { total, tin, tout, estimated: false };
    const et = Number(m.promptTokens) || 0;
    const eo = estimateTokens(m.content || "");
    return { total: et + eo, tin: et, tout: eo, estimated: true };
  }

  /** Build concise step list for active streaming or finished collapsible details. */
  function workStepsList(m) {
    const ev = m.events || {};
    const task = ev.task || m.meta?.auto?.task || m.meta?.task || "";
    const drafts = fusionDrafts(m);
    const planPanel = ev.plan?.panel || m.meta?.auto?.panel || [];
    const route = ev.route || null;
    const hasPanel = drafts.length > 0 || planPanel.length > 0;
    const writing = !!m.content;
    const rows = [];
    const done = (label, detail = "") => rows.push(`<li class="wk-step done"><span class="wk-dot">${ICONS.check}</span><span>${esc(label)}${detail ? `<em>${esc(detail)}</em>` : ""}</span></li>`);
    const active = (label, detail = "") => rows.push(`<li class="wk-step active"><span class="wk-dot"></span><span>${esc(label)}${detail ? `<em>${esc(detail)}</em>` : ""}</span></li>`);
    if (task) {
      const comp = m.meta?.auto?.taskInfo?.complexity || ev.plan?.taskInfo?.complexity || "";
      done("Task", `${String(task)}${comp ? ` · ${comp}` : ""}`);
    }
    const memInfo = ev.memory || m.meta?.memory;
    if (memInfo?.count) done("Memory", `${memInfo.count} recalled`);
    const skillsUsed = (ev.skills && ev.skills.length ? ev.skills : m.meta?.skills) || [];
    if (skillsUsed.length) done("Skills", skillsUsed.map((sk) => sk.name || sk.id).join(", "));
    if (ev.web?.urls?.length) done("Links", `${ev.web.pages || 0} read${(ev.web.images || []).length ? " + image" : ""}`);
    if (ev.webPlan?.queries?.length || m.meta?.web?.queries?.length) {
      const webData = ev.web || m.meta?.web;
      if (webData?.queries?.length) done("Search", `${webData.engine || "web"}${webData.sources?.length ? ` · ${webData.sources.length} sources` : ""}`);
      else if (m.streaming) active("Searching", ev.webPlan.queries.join(" · "));
    }
    const tools = (ev.tools && ev.tools.length ? ev.tools : m.meta?.tools) || [];
    for (const tl of tools) {
      if (tl.phase === "start") active(`Tool: ${tl.tool}`, tl.reason || "");
      else done(`Tool: ${tl.tool}`, tl.summary || (tl.ok === false ? "failed" : "done"));
    }
    const stages = Array.isArray(ev.stages) ? ev.stages : [];
    for (const sg of stages) {
      if (sg.done === false && m.streaming) active(sg.label, sg.detail ? shortModelName(sg.detail) : "");
      else done(sg.label, sg.detail ? shortModelName(sg.detail) : "");
    }
    if (!stages.length) {
      if (m.meta?.blueprint?.by) done("Blueprint", shortModelName(m.meta.blueprint.by));
      if (m.meta?.verified?.checked) {
        done(m.meta.verified.refined ? "Refined preview" : "Verified preview", m.meta.verified.ok ? "passed" : "best effort");
      }
    }
    if (m.streaming) {
      const totalDrafts = drafts.length || planPanel.length;
      const okDrafts = drafts.filter((d) => d.status === "ok").length;
      if (hasPanel) {
        if (writing || ev.judge?.done) done("Drafts", `${okDrafts}/${totalDrafts} ok`);
        else active(`Drafting (${drafts.filter((d) => d.status && d.status !== "pending").length}/${totalDrafts})`);
      }
      if (ev.critique?.ranking?.length) done("Critique", `Top: ${shortModelName(ev.critique.ranking[0].model)}`);
      if (writing) {
        const jName = ev.judge?.model || ev.plan?.judge?.model || route?.model || "";
        if (jName) done("Model", shortModelName(jName));
        active("Writing");
      } else if (hasPanel && (ev.judge?.started || okDrafts >= totalDrafts)) {
        active("Synthesizing");
      } else if (ev.judge?.model) {
        active("Thinking", shortModelName(ev.judge.model));
      } else if (route) {
        active("Thinking", shortModelName(route.model));
      } else if (!task && !stages.length) {
        active("Working on response");
      }
    } else if (ev.critique?.ranking?.length) {
      done("Critique", `Top: ${shortModelName(ev.critique.ranking[0].model)} (${ev.critique.ranking[0].score})`);
    }
    return rows;
  }

  /** Split optional <think>...</think> reasoning block out of message content and hide internal control tags while streaming. */
  function splitThinkBlock(text) {
    let raw = String(text || "");
    const thinks = [];
    raw = raw.replace(/<think>([\s\S]*?)<\/think>/gi, (_, inner) => {
      if (String(inner || "").trim()) thinks.push(String(inner).trim());
      return "";
    });
    const open = raw.match(/<think>([\s\S]*)$/i);
    if (open) {
      if (String(open[1] || "").trim()) thinks.push(String(open[1]).trim());
      raw = raw.slice(0, open.index);
    }
    // Strip closed and partially-streamed <action> / <options> control tags from visible text (never inside an open code fence).
    const openCode = (raw.match(/```/g) || []).length % 2 === 1;
    const cleaned = raw
      .replace(/<action>\s*\{[\s\S]*?<\/action>/gi, "")
      .replace(/<options>\s*\{[\s\S]*?<\/options>/gi, "");
    const answer = (openCode ? cleaned : cleaned.replace(/<(?:action|options)(?:\s*>[\s\S]*|\s*$)/i, "")).trim();
    return { think: thinks.join("\n\n"), answer };
  }

  /** Footer stats shown at bottom-right: time + tokens in/out arrows + total tokens. */
  function msgStatsHtml(m) {
    if (m.streaming) return "";
    if (!m.content && !m.meta && !m.error) return "";
    const ms = elapsedMs(m);
    const tk = messageTokens(m);
    const parts = [];
    if (ms) parts.push(`<span>${esc(fmtSecs(ms))}</span>`);
    if (tk.tin || tk.tout) {
      const tot = tk.total || tk.tin + tk.tout;
      parts.push(`<span class="tok-pair" title="Tokens in / out">↑${esc(fmtTokens(tk.tin || 0))} ↓${esc(fmtTokens(tk.tout || 0))}</span>`);
      parts.push(`<span class="tok-total" title="Total tokens">${tk.estimated ? "~" : ""}${esc(fmtTokens(tot))} tk</span>`);
    } else if (tk.total > 0) {
      parts.push(`<span class="tok-total" title="Total tokens">${tk.estimated ? "~" : ""}${esc(fmtTokens(tk.total))} tk</span>`);
    }
    if (!parts.length) return "";
    return `<div class="msg-stats">${parts.join('<span class="meta-sep">·</span>')}</div>`;
  }

  /** Gemini AI Studio-style collapsible Thinking ^ toggle (collapsed by default). */
  function thinkFoldHtml(m, thinkText) {
    if (!thinkText) return "";
    const key = "think:" + m.id;
    const isOpen = S.openWork.has(key);
    const ms = elapsedMs(m);
    const isThinkingNow = m.streaming && !splitThinkBlock(m.content || "").answer;
    const label = isThinkingNow ? "Thinking" : ms ? `Thought for ${fmtSecs(ms)}` : "Thinking";
    return `<details class="think-fold"${isOpen ? " open" : ""} data-work-id="${esc(key)}">
      <summary>
        ${isThinkingNow ? '<span class="wk-spin" aria-hidden="true"></span>' : '<span class="think-dot" aria-hidden="true">✦</span>'}
        <span class="think-label">${esc(label)}</span>
        <span class="fold-caret" aria-hidden="true">^</span>
      </summary>
      <div class="think-body">${esc(thinkText)}</div>
    </details>`;
  }

  /** Unified minimal collapsible panel: decision routing, memory, tools, critique, and fusion drafts. Collapsed by default with ^ toggle. */
  function workFoldHtml(m) {
    const ev = m.events || {};
    const meta = m.meta || null;
    const a = meta?.auto || null;
    const plan = ev.plan || null;
    const taskInfo = a?.taskInfo || meta?.taskInfo || plan?.taskInfo || ev.taskInfo || null;
    const task = a?.task || plan?.task || ev.task || "";
    const drafts = fusionDrafts(m);
    const judge = a?.judge || plan?.judge || ev.judge || meta?.fusion?.judge || null;
    const backups = a?.backups || plan?.backups || [];
    const memInfo = ev.memory || meta?.memory || null;
    const tools = (ev.tools && ev.tools.length ? ev.tools : meta?.tools) || [];
    const hasContent = m.streaming || task || drafts.length || (judge && meta?.fusion) || backups.length || memInfo?.count || tools.length || ev.critique?.ranking?.length;
    if (!hasContent) return "";

    const isOpen = S.openWork.has(m.id);
    const okCount = drafts.filter((d) => d.status === "ok").length;
    const summaryParts = [];
    if (m.streaming) {
      const label = m.content ? "Writing" : drafts.length && okCount < drafts.length ? "Drafting" : "Working";
      summaryParts.push(`<span class="wk-spin" aria-hidden="true"></span><span>${label}</span>`);
      summaryParts.push(`<span class="wk-live-time" data-live-time>${fmtSecs(elapsedMs(m))}</span>`);
      const tokLive = m.content ? `~${fmtTokens(estimateTokens(m.content))} tk` : "";
      summaryParts.push(`<span class="wk-live-tok" data-live-tokens>${esc(tokLive)}</span>`);
    } else {
      summaryParts.push(`<span>Worked</span>`);
      if (task) summaryParts.push(`<span>${esc(String(task))}</span>`);
      if (memInfo?.count) summaryParts.push(`<span>${memInfo.count} mem</span>`);
      if (drafts.length) summaryParts.push(`<span>${okCount}/${drafts.length} draft${drafts.length === 1 ? "" : "s"}</span>`);
      else if (judge?.model) summaryParts.push(`<span>${esc(shortModelName(judge.model))}</span>`);
    }

    const innerParts = [];
    const steps = workStepsList(m);
    if (steps.length) innerParts.push(`<ul class="wk-steps">${steps.join("")}</ul>`);

    if (taskInfo?.reason || judge?.model || backups.length || memInfo?.items?.length) {
      const metaRows = [];
      if (taskInfo?.reason) metaRows.push(`<div class="wk-row"><span class="wk-k">Reason</span><span>${esc(taskInfo.reason)}</span></div>`);
      if (judge?.model) metaRows.push(`<div class="wk-row"><span class="wk-k">${drafts.length ? "Judge" : "Model"}</span><span class="mono">${esc(shortModelName(judge.model))}${judge.rating != null ? ` (${judge.rating})` : ""}${judge.fallback ? " · backup" : ""}</span></div>`);
      if (backups.length) metaRows.push(`<div class="wk-row"><span class="wk-k">Backups</span><span class="mono">${backups.map((b) => esc(shortModelName(b.model)) + (b.exploration ? " (explore)" : b.isGem ? " (gem)" : "")).join(", ")}</span></div>`);
      if (memInfo?.items?.length) metaRows.push(`<div class="wk-row"><span class="wk-k">Memory</span><span>${memInfo.items.map((it) => esc(it.content)).join(" · ")}</span></div>`);
      if (metaRows.length) innerParts.push(`<div class="wk-meta">${metaRows.join("")}</div>`);
    }

    if (drafts.length) {
      const active = S.openDrafts[m.id] ?? -1;
      const chips = drafts
        .map((d, i) => {
          const status = d.status || "pending";
          return `<button class="wk-draft ${status} ${active === i ? "active" : ""}" type="button" data-draft="${i}" data-msg="${esc(m.id)}" title="${esc(d.error || d.model)}"><span class="d-dot"></span>${esc(shortModelName(d.model))}${d.ms ? ` ${Math.round(d.ms)}ms` : ""}${status === "failed" ? " · err" : status === "aborted" ? " · stop" : ""}</button>`;
        })
        .join("");
      let draftView = "";
      if (active >= 0 && drafts[active]) {
        const d = drafts[active];
        const body =
          d.status === "ok"
            ? `<div class="md">${mdToHtml(d.content)}</div>`
            : d.status === "pending"
              ? `<p class="muted small">Waiting…</p>`
              : `<p class="muted small">${esc(d.error || (d.status === "aborted" ? "Stopped after quorum." : "Draft failed."))}</p>`;
        draftView = `<div class="wk-draft-view"><div class="wk-draft-head"><span class="mono">${esc(d.model)}${d.provider ? ` · ${esc(d.provider)}` : ""}</span><button class="link-btn" type="button" data-draft="-1" data-msg="${esc(m.id)}">Hide</button></div><div class="wk-draft-body">${body}</div></div>`;
      }
      innerParts.push(`<div class="wk-drafts">${chips}</div>${draftView}`);
    }

    const bodyHtml = innerParts.length ? `<div class="wk-body">${innerParts.join("")}</div>` : "";
    return `<details class="work-fold"${isOpen ? " open" : ""}${m.streaming ? ` id="live-${esc(m.id)}"` : ""} data-work-id="${esc(m.id)}">
      <summary>${summaryParts.join('<span class="meta-sep" aria-hidden="true">·</span>')}<span class="fold-caret" aria-hidden="true">^</span></summary>
      ${bodyHtml}
    </details>`;
  }

  function metaItemsHtml(items) {
    return items.filter(Boolean).join(`<span class="meta-sep" aria-hidden="true">·</span>`);
  }

  function assistantMetaHtml(m) {
    const meta = m.meta;
    const draftCount = m.events?.drafts?.length || 0;
    const isFusion = meta ? meta.model === "fusion" || !!meta.auto?.fusion : draftCount > 0;
    const avatar = `<span class="msg-avatar ${isFusion ? "fusion" : ""}" aria-hidden="true">${ICONS.mark}</span>`;
    if (!meta) {
      const items = [];
      if (m.error) items.push(`<span class="meta-err">Failed</span>`);
      return `${avatar}<span class="msg-model">FusionRelay</span>${items.length ? `<span class="msg-meta-inline">${metaItemsHtml(items)}</span>` : ""}`;
    }
    const items = [];
    const webEv = meta.web || m.events?.web;
    if (webEv?.queries?.length) {
      const n = webEv.sources?.length || 0;
      items.push(`<span class="meta-blue">${n ? `${n} source${n === 1 ? "" : "s"}` : "Web"}</span>`);
    }
    const failedAttempts = (meta.trace || []).filter((t) => !t.ok).length;
    if (failedAttempts) items.push(`<span class="meta-warn">${failedAttempts} failover${failedAttempts === 1 ? "" : "s"}</span>`);
    const shownModel = meta.model === "fusion" ? meta.resolvedModel || "fusion" : meta.resolvedModel || meta.model;
    return `${avatar}<span class="msg-model" title="${esc(shownModel || "")}">${esc(shortModelName(shownModel || ""))}</span>${items.length ? `<span class="msg-meta-inline">${metaItemsHtml(items)}</span>` : ""}`;
  }

  /** Embedded inline web images (ChatGPT-style) — only shown when the query actually warrants visuals. */
  function webImagesHtml(m) {
    const web = m.meta?.web || m.events?.web;
    if (!web || web.showImages !== true) return "";
    const raw = Array.isArray(web.images) ? web.images : [];
    const imgs = raw
      .map((im) => (typeof im === "string" ? { url: im, thumb: im, alt: "", sourceUrl: im, domain: "" } : im))
      .filter((im) => im && /^https?:\/\//i.test(im.url || im.thumb || ""))
      .slice(0, 4);
    if (!imgs.length) return "";
    return `<div class="web-imgs" role="list">${imgs
      .map((im) => {
        const src = im.thumb || im.url;
        const href = im.sourceUrl || im.url || src;
        const cap = im.domain || im.alt || "";
        return `<a class="web-img-card" role="listitem" href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="${esc(im.alt || cap)}">
          <img src="${esc(src)}" data-alt-src="${esc(im.url || "")}" alt="${esc(im.alt || "web image")}" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('.web-img-card')?.remove()">
          ${cap ? `<span class="web-img-cap">${esc(cap)}</span>` : ""}
        </a>`;
      })
      .join("")}</div>`;
  }

  /** Minimal borderless sources toggle (^ caret, collapsed by default). */
  function webSourcesHtml(m) {
    const web = m.meta?.web || m.events?.web;
    const sources = web?.sources || [];
    if (!sources.length) return "";
    return `<details class="web-sources">
      <summary><span>Sources (${sources.length})</span>${web.engine ? `<span class="tiny muted">· ${esc(web.engine)}</span>` : ""}<span class="fold-caret" aria-hidden="true">^</span></summary>
      <ol>${sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title || s.url)}</a>${s.domain ? ` <span class="tiny muted">${esc(s.domain)}</span>` : ""}${s.snippet ? `<div class="ws-snip">${esc(s.snippet)}</div>` : ""}</li>`).join("")}</ol>
    </details>`;
  }

  /** Claude-style inline approval card for agent write_file / run_command actions. */
  function permissionCardHtml(m) {
    const perm = m.pendingApproval || m.meta?.pendingApproval || m.events?.pendingApproval;
    if (!perm || perm.resolved) return "";
    const detail = perm.args?.command || perm.args?.path || JSON.stringify(perm.args || {}).slice(0, 140);
    return `<div class="perm-card" data-perm-msg="${esc(m.id)}">
      <div class="perm-head"><span class="perm-tag">${esc(perm.tool)}</span><span>${esc(perm.reason || "Needs approval")}</span></div>
      <div class="perm-cmd mono">${esc(detail)}</div>
      <div class="perm-btns">
        <button class="btn primary sm" type="button" data-perm-act="allow" data-perm-msg="${esc(m.id)}">Allow</button>
        <button class="btn outline sm" type="button" data-perm-act="deny" data-perm-msg="${esc(m.id)}">Deny</button>
      </div>
    </div>`;
  }

  /** ChatGPT-style interactive MCQ / follow-up option chips below an answer. */
  function optionsCardHtml(m) {
    if (m.streaming) return "";
    const opts = m.events?.options || m.meta?.options;
    if (!opts || !Array.isArray(opts.options) || !opts.options.length) return "";
    const q = opts.question ? `<div class="opt-q">${esc(opts.question)}</div>` : "";
    const btns = opts.options
      .map((label, i) => `<button class="opt-chip" type="button" data-opt-pick="${esc(label)}" data-opt-msg="${esc(m.id)}" data-opt-idx="${i}">${esc(label)}</button>`)
      .join("");
    return `<div class="opt-wrap">${q}<div class="opt-row">${btns}</div></div>`;
  }

  function assistantBodyHtml(m) {
    const parts = [];
    const { think, answer } = splitThinkBlock(m.content || "");
    const fold = workFoldHtml(m);
    if (fold) parts.push(fold);
    const thinkFold = thinkFoldHtml(m, think);
    if (thinkFold) parts.push(thinkFold);
    if (answer) {
      const att = !m.streaming && !m.error ? extractArtifacts(m) : null;
      parts.push(`<div class="md">${mdToHtml(answer, { msgId: m.id, attachments: att })}${m.streaming ? '<span class="typing-cursor"></span>' : ""}</div>`);
    } else if (m.error) {
      parts.push(`<div class="md"><p>${esc(m.error)}</p></div>`);
    }
    if (!m.streaming) parts.push(webImagesHtml(m));
    if (!m.streaming) parts.push(permissionCardHtml(m));
    if (!m.streaming) parts.push(webSourcesHtml(m));
    if (!m.streaming) parts.push(optionsCardHtml(m));
    if (m.meta?.trace?.length) {
      const open = S.openLogs.has("trace:" + m.id);
      parts.push(`<div class="trace-box" ${open ? "" : "hidden"}>${traceLines(m.meta.trace)}</div>`);
    }
    return parts.join("");
  }

  function userAttsHtml(atts) {
    if (!Array.isArray(atts) || !atts.length) return "";
    return `<div class="msg-atts">${atts
      .map((a) => {
        const src = a.dataUrl || a.url || "";
        if (a.kind === "image" && src) {
          return `<a class="msg-att-img" href="${esc(src)}" target="_blank" rel="noopener noreferrer" title="${esc(a.name)}"><img src="${esc(src)}" alt="${esc(a.name)}" loading="lazy"></a>`;
        }
        if (a.url) {
          return `<a class="msg-att-file" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${a.kind === "image" ? ICONS.image : ICONS.fileText}<span>${esc(a.name)}</span></a>`;
        }
        return `<span class="msg-att-file">${a.kind === "image" ? ICONS.image : ICONS.fileText}<span>${esc(a.name)}</span></span>`;
      })
      .join("")}</div>`;
  }

  function messageHtml(m) {
    if (m.role === "user") {
      return `<div class="msg user" id="msg-${esc(m.id)}">${userAttsHtml(m.attachments)}${m.content ? `<div class="msg-user-bubble">${esc(m.content)}</div>` : ""}</div>`;
    }
    const traceOpen = S.openLogs.has("trace:" + m.id);
    const actions = !m.streaming
      ? `<div class="msg-actions">
          ${m.content ? `<button class="icon-act" type="button" data-copy-msg="${esc(m.id)}" title="Copy" aria-label="Copy">${ICONS.copy}</button>` : ""}
          ${m.meta?.trace?.length ? `<button class="icon-act${traceOpen ? " active" : ""}" type="button" data-toggle-trace="${esc(m.id)}" title="Trace (${m.meta.trace.length})" aria-label="Trace">${ICONS.trace}</button>` : ""}
          ${m.error ? `<button class="icon-act" type="button" data-retry-msg="${esc(m.id)}" title="Retry" aria-label="Retry">${ICONS.refresh}</button>` : ""}
        </div>`
      : "";
    const stats = msgStatsHtml(m);
    const foot = stats || actions ? `<div class="msg-foot">${stats}${actions}</div>` : "";
    return `<div class="msg assistant ${m.error ? "error" : ""}" id="msg-${esc(m.id)}">
      <div class="msg-meta">${assistantMetaHtml(m)}</div>
      <div class="msg-body">${assistantBodyHtml(m)}</div>
      ${foot}
    </div>`;
  }

  function chatEmptyHtml() {
    const suggestions = [
      { label: "Build a landing page", prompt: "Show me a sample index.html landing page for a small coffee shop." },
      { label: "Generate an image", prompt: "Generate an image of a mountain lake at night." },
      { label: "Write a debounce helper", prompt: "Write a debounce function in JavaScript with a short usage example." },
      { label: "Compare REST vs GraphQL", prompt: "Compare REST and GraphQL in a compact table with 4 rows." },
    ];
    return `<div class="chat-empty">
      <div class="chat-empty-mark" aria-hidden="true">${ICONS.mark}</div>
      <h2>How can I help?</h2>
      <div class="suggestions">
        ${suggestions.map((s) => `<button class="suggestion" type="button" data-prompt="${esc(s.prompt)}">${esc(s.label)}</button>`).join("")}
      </div>
    </div>`;
  }

  function renderChatThread() {
    const thread = $("#chatThread");
    if (!thread) return;
    thread.innerHTML = S.messages.length ? S.messages.map(messageHtml).join("") : chatEmptyHtml();
  }

  function scrollChat(force = false) {
    const el = $("#chatScroll");
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    if (force || near) el.scrollTop = el.scrollHeight;
  }

  function updateAssistantDom(m, { forceScroll = false } = {}) {
    // Only touch the DOM when this message belongs to the currently visible chat (parallel background chats keep mutating in memory).
    const el = document.getElementById("msg-" + m.id);
    if (!el) return;
    const scroller = $("#chatScroll");
    const near = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 160;
    const metaEl = el.querySelector(".msg-meta");
    if (metaEl) metaEl.innerHTML = assistantMetaHtml(m);
    const bodyEl = el.querySelector(".msg-body");
    if (bodyEl) bodyEl.innerHTML = assistantBodyHtml(m);
    el.classList.toggle("error", !!m.error);
    if (forceScroll || near) scroller.scrollTop = scroller.scrollHeight;
  }

  /* ============================ Preview panel (right side) ============================ */

  const CANVAS_MIN = 300;
  const CHAT_MIN = 400;

  /** The preview panel sits beside the chat (like Gemini Canvas). Drag its left edge to resize. */
  function applyCanvasLayout() {
    const rp = $("#rightPanel");
    if (!rp) return;
    const open = !!S.panelOpen;
    rp.classList.toggle("canvas-open", open);
    const panel = $("#canvasPanel");
    if (panel && open) {
      const total = rp.clientWidth || 0;
      const max = Math.max(CANVAS_MIN, total - CHAT_MIN);
      const want = S.canvasW > 0 ? S.canvasW : Math.round(total * 0.5);
      const w = Math.min(Math.max(want, CANVAS_MIN), max);
      panel.style.width = w + "px";
    }
    const btn = $("#togglePanelBtn");
    if (btn) {
      btn.classList.toggle("active", open);
      btn.title = open ? "Switch the tools panel tab" : "Open preview, terminal, browser, or files";
    }
  }

  function currentCanvasArtifact() {
    const c = S.canvas;
    if (!c.msgId) return null;
    const m = c.msgId === "__storage__" ? S.virtualPreviewMsg : S.messages.find((x) => x.id === c.msgId);
    if (!m) return null;
    const att = extractArtifacts(m);
    if (!att.list.length) return null;
    const idx = Math.min(Math.max(0, Number(c.idx) || 0), att.list.length - 1);
    return { m, att, idx, art: att.list[idx] };
  }

  function syncLivePreview(art) {
    if (!art || (art.kind !== "html" && art.kind !== "svg") || !art.code) return;
    const html = buildPreviewDoc(art);
    fetch("/api/preview/live", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ html, title: art.title || art.fileName || "Canvas Preview" }),
    }).catch(() => {});
  }

  function pushCanvasSnapshot(entry) {
    if (!entry) return;
    const hist = S.canvasHistory;
    const cur = hist[S.canvasCursor];
    if (cur && cur.key && cur.key === entry.key) return;
    if (S.canvasCursor < hist.length - 1) {
      S.canvasHistory = hist.slice(0, S.canvasCursor + 1);
    }
    S.canvasHistory.push(entry);
    if (S.canvasHistory.length > 30) S.canvasHistory.shift();
    S.canvasCursor = S.canvasHistory.length - 1;
  }

  function stepCanvasHistory(delta) {
    if (!S.canvasHistory.length) return;
    const target = Math.max(0, Math.min(S.canvasHistory.length - 1, S.canvasCursor + delta));
    if (target === S.canvasCursor) return;
    S.canvasCursor = target;
    const snap = S.canvasHistory[target];
    if (!snap) return;
    const foundMsg = S.messages.find((x) => x.id === snap.msgId);
    if (foundMsg) {
      S.canvas = { ...S.canvas, msgId: snap.msgId, idx: snap.idx, mode: "preview" };
      S.virtualPreviewMsg = null;
    } else {
      S.virtualPreviewMsg = {
        id: snap.msgId || "__virtual_preview__",
        role: "assistant",
        content: snap.code ? "```" + (snap.kind || "html") + "\n" + snap.code + "\n```" : snap.url || "",
      };
      S.canvas = { ...S.canvas, msgId: S.virtualPreviewMsg.id, idx: 0, mode: "preview" };
    }
    if (snap.kind === "html" || snap.kind === "svg") {
      syncLivePreview({ kind: snap.kind, code: snap.code, title: snap.title, fileName: snap.fileName });
    }
    renderPanel();
  }

  function openCanvas(msgId, idx, recordHistory = true) {
    const m = msgId === "__storage__" || (S.virtualPreviewMsg && S.virtualPreviewMsg.id === msgId)
      ? S.virtualPreviewMsg
      : S.messages.find((x) => x.id === msgId);
    if (!m) return;
    const att = extractArtifacts(m);
    if (!att.list.length) return;
    const safeIdx = Math.min(Math.max(0, Number(idx) || 0), att.list.length - 1);
    const art = att.list[safeIdx];
    S.virtualPreviewMsg = msgId === "__storage__" ? S.virtualPreviewMsg : null;
    S.canvas = { ...S.canvas, msgId: m.id, idx: safeIdx, mode: "preview" };
    S.panelOpen = true;
    S.panelTab = "preview";
    if (recordHistory && art) {
      pushCanvasSnapshot({
        msgId: m.id,
        idx: safeIdx,
        title: art.title || art.fileName || "Preview",
        fileName: art.fileName || "preview.html",
        kind: art.kind,
        code: art.code ?? null,
        url: art.url ?? "",
        key: `${m.id}:${safeIdx}:${art.fileName}:${art.code ? art.code.length : ""}`,
      });
    }
    if (art && (art.kind === "html" || art.kind === "svg")) {
      syncLivePreview(art);
    }
    applyCanvasLayout();
    renderPanel();
    scrollChat(false);
  }

  function canvasDocFetch(url, bodyId) {
    if (S.docCache[url] == null) {
      S.docCache[url] = fetch(url, { headers: { Accept: "text/plain, text/markdown, text/csv, application/json, */*" } }).then((r) => {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.text();
      });
    }
    S.docCache[url]
      .then((text) => {
        const el = document.getElementById(bodyId);
        if (!el) return;
        const ext = ((url.split("?")[0].split("#")[0].match(DOC_EXT) || [])[1] || "txt").toLowerCase();
        el.innerHTML = ext === "md" || ext === "markdown" ? `<div class="md canvas-doc-md">${mdToHtml(text)}</div>` : `<pre class="doc-text">${esc(text)}</pre>`;
      })
      .catch((err) => {
        const el = document.getElementById(bodyId);
        if (!el) return;
        el.innerHTML = `<div class="canvas-fallback"><b>Cannot load this document in the panel</b><span>The file may block direct reading (CORS): ${esc(String(err?.message || err))}</span><a class="btn outline sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open document ↗</a></div>`;
      });
  }

  let pdfJsPromise = null;
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!pdfJsPromise) {
      pdfJsPromise = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "/vendor/pdfjs/pdf.min.js";
        s.onload = () => {
          if (!window.pdfjsLib) return reject(new Error("PDF library did not load."));
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.js";
          resolve(window.pdfjsLib);
        };
        s.onerror = () => reject(new Error("PDF library failed to load."));
        document.head.appendChild(s);
      });
    }
    return pdfJsPromise;
  }

  // Renders PDF pages to canvases so the preview works even when the browser blocks its own PDF viewer.
  async function renderPdfInto(boxId, url, token) {
    const alive = () => S.canvas.renderToken === token && document.getElementById(boxId);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = new Uint8Array(await res.arrayBuffer());
      const byteLength = data.byteLength; // getDocument transfers the buffer, so read the size first
      const pdfjs = await loadPdfJs();
      const pdf = await pdfjs.getDocument({ data }).promise;
      const box = document.getElementById(boxId);
      if (!box || !alive()) return;
      box.innerHTML = "";
      const meta = document.createElement("div");
      meta.className = "pdf-meta";
      meta.textContent = `${pdf.numPages} page${pdf.numPages === 1 ? "" : "s"} · ${fmtBytes(byteLength)}`;
      box.appendChild(meta);
      const pages = Math.min(pdf.numPages, 12);
      for (let n = 1; n <= pages; n++) {
        if (!alive()) return;
        const page = await pdf.getPage(n);
        const base = page.getViewport({ scale: 1 });
        const avail = Math.max(240, (box.clientWidth || 360) - 44);
        const scale = Math.min(2, Math.max(0.5, avail / base.width));
        const viewport = page.getViewport({ scale });
        const ratio = Math.min(3, window.devicePixelRatio || 1);
        const canvas = document.createElement("canvas");
        canvas.className = "pdf-page";
        canvas.width = Math.floor(viewport.width * ratio);
        canvas.height = Math.floor(viewport.height * ratio);
        canvas.style.width = Math.round(viewport.width) + "px";
        box.appendChild(canvas);
        const ctx = canvas.getContext("2d");
        await page.render({ canvasContext: ctx, viewport, ...(ratio !== 1 ? { transform: [ratio, 0, 0, ratio, 0, 0] } : {}) }).promise;
      }
      if (pdf.numPages > pages && alive()) {
        const more = document.createElement("div");
        more.className = "pdf-more";
        more.textContent = `Showing the first ${pages} pages. Use Open ↗ for the full file.`;
        box.appendChild(more);
      }
    } catch (err) {
      const el = document.getElementById(boxId);
      if (el && alive()) {
        // Cross-origin PDFs may block reading; fall back to the browser's own viewer.
        el.innerHTML = `<div class="canvas-hint">Panel PDF renderer could not read this file (${esc(String(err?.message || err))}). Trying the browser viewer; use <b>Open ↗</b> if it stays blank.</div><iframe class="canvas-frame" title="${esc(urlName(url))}" src="${esc(url)}"></iframe>`;
      }
    }
  }

  /* ---------- Tools panel: preview, terminal, browser, files ---------- */

  const PANEL_TABS = [
    { id: "preview", label: "Preview", icon: "panel" },
    { id: "tasks", label: "Tasks", icon: "tasks" },
    { id: "memory", label: "Memory", icon: "brain" },
    { id: "terminal", label: "Terminal", icon: "terminal" },
    { id: "browser", label: "Browser", icon: "browser" },
    { id: "files", label: "Files", icon: "files" },
  ];

  function openPanel(tab = "terminal") {
    if (!PANEL_TABS.some((t) => t.id === tab)) tab = "terminal";
    if (tab === "preview" && !currentCanvasArtifact()) tab = "tasks";
    S.panelOpen = true;
    S.panelTab = tab;
    applyCanvasLayout();
    renderPanel();
    if (tab === "tasks") { loadTasks(); loadPorts(); }
    if (tab === "memory") loadMemory();
    if (tab === "terminal") setTimeout(() => $("#termInput")?.focus(), 40);
    if (tab === "browser") { loadPorts(); setTimeout(() => $("#browserUrl")?.focus(), 40); }
    if (tab === "files" && !S.files.entries.length) loadFiles(S.files.path || "");
  }

  function closePanel() {
    S.panelOpen = false;
    if (S.tasks.timer) {
      clearTimeout(S.tasks.timer);
      S.tasks.timer = null;
    }
    applyCanvasLayout();
  }

  const SLASH_COMMANDS = [
    { cmd: "/web", label: "Web search", hint: "Search the web with this message", action: () => toggleWebSearch() },
    { cmd: "/tasks", label: "Tasks", hint: "Open background task agent", action: () => openPanel("tasks") },
    { cmd: "/terminal", label: "Terminal", hint: "Open the terminal panel", action: () => openPanel("terminal") },
    { cmd: "/browser", label: "Browser", hint: "Open the browser panel", action: () => openPanel("browser") },
    { cmd: "/files", label: "Files", hint: "Open the files panel", action: () => openPanel("files") },
    { cmd: "/skills", label: "Skills", hint: "Open the skills page", action: () => showPage("skills") },
    { cmd: "/new", label: "New chat", hint: "Start a new chat", action: () => newChat() },
  ];

  let slashIndex = 0;
  function closeSlashMenu() {
    const m = $("#slashMenu");
    if (m) m.hidden = true;
    S.slashOpen = false;
  }
  function updateSlashMenu(ta) {
    const m = $("#slashMenu");
    if (!m || !ta) return;
    const val = ta.value;
    const caret = ta.selectionStart || 0;
    const before = val.slice(0, caret);
    const lineStart = before.lastIndexOf("\n") + 1;
    const token = before.slice(lineStart);
    if (!token.startsWith("/") || token.includes(" ")) { closeSlashMenu(); return; }
    const q = token.toLowerCase();
    const matches = SLASH_COMMANDS.filter((c) => c.cmd.startsWith(q) || c.label.toLowerCase().includes(q.slice(1)));
    if (!matches.length) { closeSlashMenu(); return; }
    slashIndex = 0;
    m.innerHTML = matches.map((c, i) => `<button type="button" class="slash-item${i === 0 ? " active" : ""}" data-slash="${esc(c.cmd)}"><span class="slash-cmd">${esc(c.cmd)}</span><span class="slash-hint">${esc(c.hint)}</span></button>`).join("");
    m.hidden = false;
    S.slashOpen = true;
    m._matches = matches;
  }
  function moveSlashSelection(delta) {
    const m = $("#slashMenu");
    if (!m || !m._matches) return;
    const items = Array.from(m.querySelectorAll(".slash-item"));
    if (!items.length) return;
    slashIndex = (slashIndex + delta + items.length) % items.length;
    items.forEach((it, i) => it.classList.toggle("active", i === slashIndex));
  }
  function applySlashSelection() {
    const m = $("#slashMenu");
    if (!m || !m._matches || !m._matches.length) return false;
    const cmd = m._matches[slashIndex]?.cmd;
    const ta = $("#chatInput");
    if (!cmd || !ta) return false;
    const c = SLASH_COMMANDS.find((x) => x.cmd === cmd);
    // replace the slash token with empty
    const val = ta.value;
    const caret = ta.selectionStart || 0;
    const before = val.slice(0, caret);
    const lineStart = before.lastIndexOf("\n") + 1;
    ta.value = val.slice(0, lineStart) + val.slice(caret);
    ta.selectionStart = ta.selectionEnd = lineStart;
    closeSlashMenu();
    if (c?.action) c.action();
    return true;
  }

  function renderComposerAttachments() {
    const el = $("#composerAttachments");
    if (!el) return;
    const list = S.attachments || [];
    const mediaChip = S.mediaMode
      ? `<div class="att-chip media-mode-chip">
          <span class="att-ico">${ICONS[S.mediaMode] || ICONS.image}</span>
          <span class="att-name">Generate ${esc(S.mediaMode)}</span>
          <button type="button" class="att-rm" data-media-rm aria-label="Clear media mode">${ICONS.x}</button>
        </div>`
      : "";
    if (!list.length && !mediaChip) {
      el.hidden = true;
      el.innerHTML = "";
      return;
    }
    el.hidden = false;
    el.innerHTML =
      mediaChip +
      list
        .map((a) => {
          if (a.kind === "image") {
            return `<div class="att-chip att-image" title="${esc(a.name)}">
              <img src="${esc(a.dataUrl)}" alt="${esc(a.name)}">
              <span class="att-name">${esc(a.name)}</span>
              <button type="button" class="att-rm" data-att-rm="${esc(a.id)}" aria-label="Remove ${esc(a.name)}">${ICONS.x}</button>
            </div>`;
          }
          return `<div class="att-chip" title="${esc(a.name)}">
            <span class="att-ico">${ICONS.fileText}</span>
            <span class="att-name">${esc(a.name)}</span>
            <button type="button" class="att-rm" data-att-rm="${esc(a.id)}" aria-label="Remove ${esc(a.name)}">${ICONS.x}</button>
          </div>`;
        })
        .join("");
  }

  function readImageAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read image."));
      reader.onload = () => {
        const raw = String(reader.result || "");
        if ((file.type === "image/svg+xml" || file.type === "image/gif") && file.size <= 220 * 1024) {
          resolve({ dataUrl: raw, mime: file.type });
          return;
        }
        const img = new Image();
        img.onload = () => {
          const maxEdge = 1280;
          let { width, height } = img;
          const resized = width > maxEdge || height > maxEdge;
          if (resized) {
            const s = maxEdge / Math.max(width, height);
            width = Math.round(width * s);
            height = Math.round(height * s);
          }
          // Preserve crisp PNG/pixel/ASCII/UI screenshots without lossy JPEG blur when already compact.
          if (!resized && raw.length <= 380 * 1024) {
            resolve({ dataUrl: raw, mime: file.type || "image/png" });
            return;
          }
          const c = document.createElement("canvas");
          c.width = Math.max(1, width);
          c.height = Math.max(1, height);
          const ctx = c.getContext("2d");
          ctx.fillStyle = "#18181b";
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          const isPngLike = /png|webp/i.test(file.type || "");
          const encoded = isPngLike && width <= 1024 && height <= 1024
            ? c.toDataURL("image/png")
            : c.toDataURL("image/jpeg", 0.88);
          const finalUrl = encoded.length < raw.length ? encoded : raw;
          const finalMime = finalUrl === encoded ? (finalUrl.startsWith("data:image/png") ? "image/png" : "image/jpeg") : file.type || "image/png";
          resolve({ dataUrl: finalUrl, mime: finalMime });
        };
        img.onerror = () => resolve({ dataUrl: raw, mime: file.type || "image/png" });
        img.src = raw;
      };
      reader.readAsDataURL(file);
    });
  }

  async function extractPdfText(file) {
    const pdfjs = await loadPdfJs();
    const data = new Uint8Array(await file.arrayBuffer());
    const pdf = await pdfjs.getDocument({ data }).promise;
    const maxPages = Math.min(pdf.numPages, 12);
    const chunks = [];
    for (let n = 1; n <= maxPages; n++) {
      const page = await pdf.getPage(n);
      const tc = await page.getTextContent();
      const line = tc.items.map((it) => it.str || "").join(" ").replace(/\s+/g, " ").trim();
      if (line) chunks.push(`[Page ${n}] ${line}`);
    }
    return chunks.join("\n\n").slice(0, 120000);
  }

  async function addFilesToComposer(fileList, defaultPrompt = "") {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    let added = 0;
    for (const file of files) {
      if (S.attachments.length >= 6) {
        toast("Up to 6 attachments per message.", "err");
        break;
      }
      const isImg = /^image\//i.test(file.type) || /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(file.name);
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      try {
        if (isImg) {
          if (file.size > 12 * 1024 * 1024) {
            toast(`${file.name} is over 12 MB.`, "err");
            continue;
          }
          const { dataUrl, mime } = await readImageAsDataUrl(file);
          S.attachments.push({ id: uid("att"), kind: "image", name: file.name, mime, size: file.size, dataUrl });
          added++;
        } else if (isPdf) {
          let text = "";
          try {
            text = await extractPdfText(file);
          } catch {
            text = "";
          }
          S.attachments.push({ id: uid("att"), kind: "file", name: file.name, mime: "application/pdf", size: file.size, text });
          added++;
        } else {
          if (file.size > 2 * 1024 * 1024) {
            toast(`${file.name} is over 2 MB.`, "err");
            continue;
          }
          const text = (await file.text()).slice(0, 120000);
          S.attachments.push({ id: uid("att"), kind: "file", name: file.name, mime: file.type || "text/plain", size: file.size, text });
          added++;
        }
      } catch (e) {
        toast(e?.message || `Could not read ${file.name}.`, "err");
      }
    }
    if (added) {
      renderComposerAttachments();
      const ta = $("#chatInput");
      if (defaultPrompt && ta && !ta.value.trim()) {
        ta.value = defaultPrompt;
        autoGrow();
      }
      ta?.focus();
    }
  }

  function buildApiContentForMessage(m) {
    const atts = Array.isArray(m.attachments) ? m.attachments : [];
    const textParts = [];
    if (m.content) textParts.push(m.content);
    for (const a of atts) {
      if (a.kind === "file") {
        if (a.text) textParts.push(`\n--- Attached file: ${a.name} ---\n${a.text}\n--- End of ${a.name} ---`);
        else textParts.push(`\n[Attached file: ${a.name}]`);
      }
    }
    const combinedText = textParts.join("\n").trim();
    const images = atts.filter((a) => a.kind === "image" && a.dataUrl);
    if (!images.length) return combinedText;
    const parts = [];
    if (combinedText) parts.push({ type: "text", text: combinedText });
    for (const img of images) parts.push({ type: "image_url", image_url: { url: img.dataUrl } });
    return parts;
  }

  /** ChatGPT-style + menu: upload/analyze image & file, web search, tools. */
  function openComposerMenu(anchor) {
    openMenu(anchor, [
      {
        label: "Upload image",
        icon: ICONS.image,
        action: () => {
          S.pendingAnalyzePrompt = "";
          $("#imageFileInput")?.click();
        },
      },
      {
        label: "Upload file",
        icon: ICONS.paperclip,
        action: () => {
          S.pendingAnalyzePrompt = "";
          $("#docFileInput")?.click();
        },
      },
      {
        label: "Analyze image",
        icon: ICONS.scan,
        action: () => {
          S.pendingAnalyzePrompt = "Analyze this image in detail.";
          $("#imageFileInput")?.click();
        },
      },
      {
        label: "Analyze file",
        icon: ICONS.fileText,
        action: () => {
          S.pendingAnalyzePrompt = "Analyze this file and summarize the key points.";
          $("#docFileInput")?.click();
        },
      },
      { divider: true },
      {
        label: "Generate image",
        icon: ICONS.image,
        checked: S.mediaMode === "image",
        action: () => {
          S.mediaMode = S.mediaMode === "image" ? "" : "image";
          renderComposerAttachments();
          $("#chatInput")?.focus();
        },
      },
      {
        label: "Generate audio",
        icon: ICONS.audio,
        checked: S.mediaMode === "audio",
        action: () => {
          S.mediaMode = S.mediaMode === "audio" ? "" : "audio";
          renderComposerAttachments();
          $("#chatInput")?.focus();
        },
      },
      {
        label: "Generate video",
        icon: ICONS.video,
        checked: S.mediaMode === "video",
        action: () => {
          S.mediaMode = S.mediaMode === "video" ? "" : "video";
          renderComposerAttachments();
          $("#chatInput")?.focus();
        },
      },
      { divider: true },
      { label: "Web search", icon: ICONS.globe, checked: !!S.webSearch, action: () => toggleWebSearch() },
      { label: "Memory", icon: ICONS.brain, action: () => openPanel("memory") },
      { label: "Background task", icon: ICONS.tasks, action: () => openPanel("tasks") },
      { label: "Terminal", icon: ICONS.terminal, action: () => openPanel("terminal") },
      { label: "Browser", icon: ICONS.browser, action: () => openPanel("browser") },
      { label: "Files", icon: ICONS.files, action: () => openPanel("files") },
    ]);
  }

  function openPanelMenu(anchor) {
    const hasArt = !!currentCanvasArtifact();
    const cur = S.panelOpen ? S.panelTab : "";
    openMenu(anchor, [
      hasArt ? { label: cur === "preview" ? "Preview (open)" : "Preview", icon: ICONS.panel, action: () => openPanel("preview") } : null,
      { label: cur === "tasks" ? "Tasks (open)" : "Tasks", icon: ICONS.tasks, action: () => openPanel("tasks") },
      { label: cur === "memory" ? "Memory (open)" : "Memory", icon: ICONS.brain, action: () => openPanel("memory") },
      { label: cur === "terminal" ? "Terminal (open)" : "Terminal", icon: ICONS.terminal, action: () => openPanel("terminal") },
      { label: cur === "browser" ? "Browser (open)" : "Browser", icon: ICONS.browser, action: () => openPanel("browser") },
      { label: cur === "files" ? "Files (open)" : "Files", icon: ICONS.files, action: () => openPanel("files") },
      S.panelOpen ? { label: "Close panel", icon: ICONS.x, action: () => { closePanel(); renderPanel(); } } : null,
    ]);
  }

  function panelBarHtml() {
    const tabs = PANEL_TABS.map((t) => `<button type="button" role="tab" aria-selected="${t.id === S.panelTab}" class="panel-tab${t.id === S.panelTab ? " active" : ""}" data-panel-tab="${t.id}" title="${esc(t.label)}">${ICONS[t.icon]}<span>${esc(t.label)}</span></button>`).join("");
    return `<div class="panel-bar"><div class="panel-tabs" role="tablist" aria-label="Tools">${tabs}</div><button class="icon-btn" type="button" data-panel-close title="Close panel (Esc)" aria-label="Close panel">${ICONS.x}</button></div>`;
  }

  function panelEmptyHtml(icon, title, text) {
    return `<div class="panel-empty"><span class="panel-empty-ico">${icon}</span><b>${esc(title)}</b><span>${esc(text)}</span></div>`;
  }

  /* ----- Terminal ----- */

  function termClass(stream) {
    return stream === "stderr" ? "err" : stream === "meta" ? "meta" : "out";
  }

  function termAppend(stream, text) {
    const chunk = String(text ?? "");
    if (!chunk) return;
    const s = stream === "stderr" ? "stderr" : stream === "meta" ? "meta" : "stdout";
    S.term.lines.push({ stream: s, text: chunk });
    if (S.term.lines.length > 400) S.term.lines = S.term.lines.slice(-300);
    const out = $("#termOut");
    if (!out) return;
    const near = out.scrollHeight - out.scrollTop - out.clientHeight < 90;
    const span = document.createElement("span");
    span.className = "term-chunk " + termClass(s);
    span.textContent = chunk;
    out.appendChild(span);
    if (near) out.scrollTop = out.scrollHeight;
  }

  function terminalTabHtml() {
    const out = S.term.lines.map((l) => `<span class="term-chunk ${termClass(l.stream)}">${esc(l.text)}</span>`).join("");
    return `<div class="term-wrap">
      <div class="term-out" id="termOut" tabindex="0">${out || `<span class="term-chunk meta">FusionRelay terminal. Commands run on this computer, in the project folder. Type a command and press Enter.</span>`}</div>
      <form class="term-form" id="termForm" autocomplete="off">
        <span class="term-sign" aria-hidden="true">$</span>
        <input id="termInput" class="term-input" placeholder="Type a command…" spellcheck="false" autocomplete="off" aria-label="Terminal command" ${S.term.running ? "disabled" : ""}>
        ${S.term.running ? `<button class="icon-btn" id="termStopBtn" type="button" title="Stop the command" aria-label="Stop the command">${ICONS.stop}</button>` : `<button class="btn primary sm" type="submit">Run</button>`}
        <button class="icon-btn" id="termClearBtn" type="button" title="Clear the terminal output" aria-label="Clear output">${ICONS.trash}</button>
      </form>
    </div>`;
  }

  async function runTerminal(command) {
    const cmd = String(command || "").trim();
    if (!cmd || S.term.running) return;
    S.term.running = true;
    S.term.hist.push(cmd);
    S.term.hi = S.term.hist.length;
    S.term.lines.push({ stream: "meta", text: `\n$ ${cmd}\n` });
    renderPanel();
    const ac = new AbortController();
    S.term.abort = ac;
    try {
      const res = await fetch("/api/terminal/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command: cmd, cwd: S.term.cwd || "" }),
        signal: ac.signal,
      });
      if (!res.ok) {
        let j = null;
        try {
          j = await res.json();
        } catch {}
        throw new Error(j?.error?.message || `Terminal failed (${res.status})`);
      }
      await readSse(res, (ev) => {
        if (ev.type === "out") termAppend(ev.stream === "stderr" ? "stderr" : "stdout", ev.text || "");
        else if (ev.type === "error") termAppend("stderr", `\n${ev.message || "Terminal error"}\n`);
        else if (ev.type === "exit") {
          const sig = ev.signal && ev.signal !== "timeout" ? ` · ${ev.signal}` : "";
          termAppend("meta", `\n[exit ${ev.code ?? "?"}${sig} · ${fmtMs(ev.ms || 0)}]\n`);
        }
      });
    } catch (e) {
      if (e?.name === "AbortError") termAppend("meta", "\n[stopped]\n");
      else termAppend("stderr", `\n${e?.message || "Terminal failed"}\n`);
    } finally {
      S.term.running = false;
      S.term.abort = null;
      if (S.panelOpen && S.panelTab === "terminal") {
        renderPanel();
        const inp = $("#termInput");
        if (inp) inp.focus();
        const o = $("#termOut");
        if (o) o.scrollTop = o.scrollHeight;
      }
    }
  }

  /* ----- Browser ----- */

  function normalizeBrowserUrl(raw) {
    let u = String(raw || "").trim();
    if (!u) return "";
    // Bare port: "5173", ":3000" -> http://localhost:<port>
    const barePort = u.match(/^:?(\d{2,5})(\/.*)?$/);
    if (barePort) return `http://localhost:${barePort[1]}${barePort[2] || ""}`;
    // Explicit localhost / loopback / IP with optional port
    if (/^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?(\/.*)?$/i.test(u)) return "http://" + u;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) return u;
    // Domain-like input (contains dot, no spaces)
    if (!/\s/.test(u) && /^[^\s/?#]+\.[^\s/?#]+/.test(u)) return "https://" + u;
    // Otherwise search with Google (default browser engine)
    return `https://www.google.com/search?q=${encodeURIComponent(u)}`;
  }

  async function loadPorts() {
    try {
      const data = await api("/api/ports");
      S.ports = Array.isArray(data.ports) ? data.ports : [];
      if (S.panelOpen && (S.panelTab === "tasks" || S.panelTab === "browser")) renderPanel();
    } catch {}
  }

  function livePortsBarHtml() {
    const ports = Array.isArray(S.ports) ? S.ports : [];
    const btns = ports.length
      ? ports.map((p) => `<button class="port-chip" type="button" data-browser-go="${esc(p.url)}" title="Open ${esc(p.url)} in Browser"><span class="port-dot"></span>:${esc(p.port)}${p.port === 3000 ? " app" : ""}</button>`).join("")
      : `<span class="tiny muted">No extra ports detected</span>`;
    return `<div class="browser-quick">
      <span class="muted tiny">Engine: Google · Live:</span>
      <button class="btn outline sm" type="button" data-browser-go="https://www.google.com">Google</button>
      ${btns}
    </div>`;
  }

  function browserTabHtml() {
    const url = S.browser.url || "";
    if (!/^https?:\/\//i.test(url)) {
      return `<div class="browser-wrap">
        <form class="browser-bar" id="browserForm" autocomplete="off">
          <input id="browserUrl" class="input browser-url" placeholder="Search Google, URL, or port (e.g. :5173)" value="${esc(url)}" spellcheck="false" autocomplete="off" aria-label="Search or link">
          <button class="btn primary sm" type="submit">Go</button>
        </form>
        ${livePortsBarHtml()}
        ${panelEmptyHtml(ICONS.browser, "Browser (Google)", "Search Google, paste any website URL, or click a live port above to preview a running dev server inside FusionRelay.")}
      </div>`;
    }
    return `<div class="browser-wrap">
      <form class="browser-bar" id="browserForm" autocomplete="off">
        <input id="browserUrl" class="input browser-url" placeholder="Search Google, URL, or :port" value="${esc(url)}" spellcheck="false" autocomplete="off" aria-label="Search or link">
        <button class="btn primary sm" type="submit">Go</button>
        <button class="icon-btn" id="browserReloadBtn" type="button" title="Reload the page" aria-label="Reload the page">${ICONS.refresh}</button>
        <a class="icon-btn" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="Open in a new browser tab" aria-label="Open in a new browser tab">${ICONS.ext}</a>
      </form>
      <iframe class="browser-frame" id="browserFrame" title="Browser: ${esc(hostOf(url) || url)}" src="/api/browser/page?url=${encodeURIComponent(url)}" sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals" referrerpolicy="no-referrer"></iframe>
    </div>`;
  }

  /* ----- Files ----- */

  async function loadFiles(rel = "") {
    try {
      const data = await api(`/api/files/list?path=${encodeURIComponent(rel)}`);
      S.files.path = data.path === "." ? "" : data.path || "";
      S.files.entries = data.entries || [];
    } catch (e) {
      S.files.entries = [];
      toast(e.message || "Cannot list this folder.", "err");
    }
    if (S.panelOpen && S.panelTab === "files") renderPanel();
  }

  async function openFile(rel) {
    S.files.open = { path: rel, name: String(rel).split("/").pop() || rel, loading: true };
    if (S.panelOpen && S.panelTab === "files") renderPanel();
    try {
      const data = await api(`/api/files/read?path=${encodeURIComponent(rel)}`);
      S.files.open = { ...data, open: true, dirty: false };
    } catch (e) {
      S.files.open = { path: rel, name: String(rel).split("/").pop() || rel, error: e.message || "Cannot open this file." };
    }
    if (S.panelOpen && S.panelTab === "files") renderPanel();
  }

  async function saveOpenFile() {
    const o = S.files.open;
    const ed = $("#fileEditor");
    if (!o || !ed) return;
    try {
      const data = await api("/api/files/write", { method: "PUT", body: { path: o.path, content: ed.value } });
      o.text = ed.value;
      o.size = data.size;
      o.mtime = data.mtime;
      o.dirty = false;
      renderPanel();
      toast(`Saved ${o.name}.`, "ok");
    } catch (e) {
      toast(e.message || "Cannot save this file.", "err");
    }
  }

  function filesTabHtml() {
    const f = S.files;
    const parts = f.path && f.path !== "." ? f.path.split("/") : [];
    const crumbs =
      `<button class="file-crumb" type="button" data-file-dir="">root</button>` +
      parts.map((p, i) => `<span class="file-crumb-sep">/</span><button class="file-crumb" type="button" data-file-dir="${esc(parts.slice(0, i + 1).join("/"))}">${esc(p)}</button>`).join("");
    const rows = f.entries
      .map(
        (e) => `<button class="file-row${e.dir ? " dir" : ""}" type="button" data-file-${e.dir ? "dir" : "open"}="${esc(e.path)}" title="${esc(e.path)}">
          <span class="file-row-ico">${e.dir ? ICONS.folder : ICONS.fileText}</span>
          <span class="file-row-name">${esc(e.name)}</span>
          <span class="file-row-size">${e.dir ? "" : esc(fmtBytes(e.size))}</span>
        </button>`,
      )
      .join("");
    let main;
    const o = f.open;
    if (!o) {
      main = panelEmptyHtml(ICONS.files, "Files", "Pick a file to read or edit it. The list shows the project folder.");
    } else if (o.loading) {
      main = `<div class="canvas-loading">Loading ${esc(o.path)}…</div>`;
    } else if (o.error) {
      main = `<div class="canvas-fallback"><b>Cannot open this file</b><span>${esc(o.error)}</span></div>`;
    } else if (o.binary) {
      if (o.kind === "image") {
        main = `<div class="file-view"><div class="file-view-head"><b>${esc(o.name)}</b><span class="muted tiny mono">${esc(o.path)} · ${esc(fmtBytes(o.size))}</span></div><div class="canvas-media"><img src="/api/files/raw?path=${encodeURIComponent(o.path)}&t=${Number(o.mtime) || 0}" alt="${esc(o.name)}"></div></div>`;
      } else {
        main = `<div class="canvas-fallback"><b>${esc(o.name)}</b><span>${esc(o.note || "This file is not text, so it cannot show here.")} Use the terminal to open it: <span class="mono">${esc(o.path)}</span></span></div>`;
      }
    } else {
      main = `<div class="file-view">
        <div class="file-view-head"><b>${esc(o.name)}</b><span class="muted tiny mono">${esc(o.path)} · ${esc(fmtBytes(o.size))}</span><span class="flex-spacer"></span><button class="btn primary sm" type="button" id="fileSaveBtn" disabled>Save</button></div>
        <textarea class="file-editor" id="fileEditor" spellcheck="false" wrap="off" aria-label="File content">${esc(o.text)}</textarea>
      </div>`;
    }
    return `<div class="files-wrap">
      <div class="files-side"><div class="files-crumbs">${crumbs}</div><div class="files-list">${rows || `<div class="sb-empty">This folder is empty.</div>`}</div></div>
      <div class="files-main">${main}</div>
    </div>`;
  }

  /* ----- Background tasks (p-queue agent) ----- */

  function scheduleTaskPoll() {
    if (S.tasks.timer) clearTimeout(S.tasks.timer);
    S.tasks.timer = null;
    if (!S.panelOpen || S.panelTab !== "tasks") return;
    const active = S.tasks.items.some((t) => t.status === "queued" || t.status === "running");
    if (active) {
      S.tasks.timer = setTimeout(() => loadTasks(true), 1400);
    }
  }

  async function loadTasks(quiet = false) {
    if (!quiet) S.tasks.loading = true;
    try {
      const data = await api("/api/tasks");
      S.tasks.items = data.tasks || [];
      S.tasks.stats = data.stats || null;
    } catch {}
    S.tasks.loading = false;
    if (S.panelOpen && S.panelTab === "tasks") {
      renderPanel();
      scheduleTaskPoll();
    }
  }

  async function createBackgroundTask(prompt, webSearch = false) {
    const clean = String(prompt || "").trim();
    if (!clean) return;
    try {
      const data = await api("/api/tasks", {
        method: "POST",
        body: { prompt: clean, model: S.model || "auto", mode: S.agent || "agent", webSearch: !!webSearch },
      });
      S.tasks.items = data.tasks || [];
      S.tasks.stats = data.stats || null;
      toast("Task queued");
      if (S.panelOpen && S.panelTab === "tasks") {
        renderPanel();
        scheduleTaskPoll();
      }
    } catch (e) {
      toast(e.message || "Could not create task.", "err");
    }
  }

  async function taskAction(id, action) {
    try {
      const data =
        action === "delete"
          ? await api(`/api/tasks/${encodeURIComponent(id)}`, { method: "DELETE" })
          : await api(`/api/tasks/${encodeURIComponent(id)}/${action}`, { method: "POST" });
      S.tasks.items = data.tasks || [];
      S.tasks.stats = data.stats || null;
      renderPanel();
      scheduleTaskPoll();
    } catch (e) {
      toast(e.message || "Task action failed.", "err");
    }
  }

  async function toggleTasksQueue() {
    const paused = !!S.tasks.stats?.paused;
    try {
      const data = await api(`/api/tasks/${paused ? "resume" : "pause"}`, { method: "POST" });
      S.tasks.items = data.tasks || [];
      S.tasks.stats = data.stats || null;
      renderPanel();
      scheduleTaskPoll();
    } catch {}
  }

  function tasksTabHtml() {
    const st = S.tasks.stats || {};
    const items = S.tasks.items || [];
    const listHtml = items.length
      ? items
          .map((t) => {
            const open = S.tasks.openResult.has(t.id);
            const active = t.status === "queued" || t.status === "running";
            const meta = [t.status, t.ms ? fmtSecs(t.ms) : "", t.resolvedModel ? shortModelName(t.resolvedModel) : ""].filter(Boolean).join(" · ");
            const actBtns = [
              active ? `<button class="icon-act" type="button" data-task-act="cancel" data-task-id="${esc(t.id)}" title="Cancel" aria-label="Cancel">${ICONS.stop}</button>` : "",
              t.status === "failed" || t.status === "cancelled" ? `<button class="icon-act" type="button" data-task-act="retry" data-task-id="${esc(t.id)}" title="Retry" aria-label="Retry">${ICONS.refresh}</button>` : "",
              `<button class="icon-act" type="button" data-task-act="delete" data-task-id="${esc(t.id)}" title="Delete" aria-label="Delete">${ICONS.trash}</button>`,
            ].join("");
            const resultBlock =
              t.status === "done" && t.result
                ? `<details class="task-res"${open ? " open" : ""} data-task-res="${esc(t.id)}"><summary><span>Result</span><span class="fold-caret" aria-hidden="true">^</span></summary><div class="md task-res-md">${mdToHtml(t.result)}</div></details>`
                : t.error
                  ? `<div class="task-err">${esc(t.error)}</div>`
                  : "";
            return `<div class="task-item st-${esc(t.status)}">
              <div class="task-head">
                <span class="task-dot"></span>
                <span class="task-title" title="${esc(t.prompt)}">${esc(t.title)}</span>
                <span class="task-acts">${actBtns}</span>
              </div>
              <div class="task-meta">${esc(meta)}</div>
              ${resultBlock}
            </div>`;
          })
          .join("")
      : `<div class="panel-empty">${panelEmptyHtml(ICONS.tasks, "Background tasks", "Queue prompts to run autonomously in the background.")}</div>`;
    const portsHtml = (S.ports || []).length
      ? `<div class="task-ports"><span class="tiny muted">Running servers:</span>${S.ports.map((p) => `<button class="port-chip" type="button" data-browser-go="${esc(p.url)}" title="Open ${esc(p.url)} in Browser"><span class="port-dot"></span>:${esc(p.port)}${p.port === 3000 ? " app" : ""}</button>`).join("")}</div>`
      : "";
    return `<div class="tasks-wrap">
      <form id="taskForm" class="task-form">
        <input id="taskInput" class="input" type="text" placeholder="Run a task in background…" autocomplete="off">
        <label class="chk task-web" title="Enable web search"><input id="taskWebChk" type="checkbox"><span>Web</span></label>
        <button class="btn primary sm" type="submit">Run</button>
      </form>
      ${portsHtml}
      <div class="task-bar">
        <span class="tiny muted">${st.running || 0} running · ${st.queued || 0} queued · ${st.done || 0} done</span>
        <button class="icon-act" type="button" id="taskPauseBtn" title="${st.paused ? "Resume queue" : "Pause queue"}" aria-label="${st.paused ? "Resume" : "Pause"}">${st.paused ? ICONS.play : ICONS.pause}</button>
      </div>
      <div class="task-list">${listHtml}</div>
    </div>`;
  }

  /* ----- Cross-chat Memory (MiniSearch + SQLite) ----- */

  async function loadMemory(qStr = "") {
    try {
      const qs = qStr ? `?q=${encodeURIComponent(qStr)}` : "";
      const data = await api(`/api/memory${qs}`);
      S.memory.items = data.items || [];
      S.memory.stats = data.stats || { total: 0, facts: 0, turns: 0 };
      S.memory.bloodBrowser = !!data.bloodBrowser;
      S.memory.query = qStr;
      if (S.panelOpen && S.panelTab === "memory") renderPanel();
    } catch {}
  }

  async function addMemoryItem(content) {
    const text = String(content || "").trim();
    if (!text) return;
    try {
      await api("/api/memory", { method: "POST", body: { content: text, kind: "pinned" } });
      await loadMemory(S.memory.query);
      toast("Saved to memory.", "ok");
    } catch (e) {
      toast(e.message, "err");
    }
  }

  async function deleteMemoryItem(id) {
    try {
      await api(`/api/memory/${encodeURIComponent(id)}`, { method: "DELETE" });
      await loadMemory(S.memory.query);
    } catch (e) {
      toast(e.message, "err");
    }
  }

  function memoryTabHtml() {
    const st = S.memory.stats || {};
    const items = S.memory.items || [];
    const listHtml = items.length
      ? items
          .map(
            (m) => `<div class="mem-item">
              <div class="mem-head">
                <span class="mem-kind">${esc(m.kind)}</span>
                <button class="icon-act" type="button" data-mem-del="${esc(m.id)}" title="Delete" aria-label="Delete">${ICONS.trash}</button>
              </div>
              <div class="mem-text">${esc(m.content)}</div>
            </div>`,
          )
          .join("")
      : `<div class="panel-empty">${panelEmptyHtml(ICONS.brain, "Cross-chat memory", "Facts and summaries from your chats are indexed here automatically.")}</div>`;
    return `<div class="tasks-wrap">
      <form id="memForm" class="task-form">
        <input id="memInput" class="input" type="text" placeholder="Add a fact to remember…" autocomplete="off">
        <button class="btn primary sm" type="submit">Save</button>
      </form>
      <div class="task-bar">
        <span class="tiny muted">${st.facts || 0} facts · ${st.turns || 0} turns · Orama${S.memory.bloodBrowser ? " · Blood Browser" : ""}</span>
        ${st.total ? `<button class="link-btn tiny" type="button" id="memClearBtn">Clear</button>` : ""}
      </div>
      <div class="task-list">${listHtml}</div>
    </div>`;
  }

  /** Main right-panel renderer: one tab bar, six tools. */
  function renderPanel() {
    const panel = $("#canvasPanel");
    if (!panel) return;
    if (!S.panelOpen) {
      panel.innerHTML = "";
      applyCanvasLayout();
      return;
    }
    const tab = PANEL_TABS.some((t) => t.id === S.panelTab) ? S.panelTab : "tasks";
    S.panelTab = tab;
    if (tab === "preview") {
      renderPreviewPanel();
      panel.insertAdjacentHTML("afterbegin", panelBarHtml());
      return;
    }
    const body =
      tab === "tasks"
        ? tasksTabHtml()
        : tab === "memory"
          ? memoryTabHtml()
          : tab === "terminal"
            ? terminalTabHtml()
            : tab === "browser"
              ? browserTabHtml()
              : filesTabHtml();
    panel.innerHTML = panelBarHtml() + body;
    applyCanvasLayout();
    if (tab === "terminal") {
      const o = $("#termOut");
      if (o) o.scrollTop = o.scrollHeight;
    }
  }

  /** Preview tab for an answer artifact (page, image, PDF, document). */
  function renderPreviewPanel() {
    const panel = $("#canvasPanel");
    if (!panel) return;
    const cur = currentCanvasArtifact();
    if (!cur) {
      panel.innerHTML = panelEmptyHtml(ICONS.panel, "Preview", "Open a page, image, PDF, or document from a chat answer, and it shows here.");
      applyCanvasLayout();
      return;
    }
    const { att, idx, art } = cur;
    S.canvas.renderToken = (S.canvas.renderToken || 0) + 1;
    const renderToken = S.canvas.renderToken;
    const hasCode = art.code != null;
    const mode = hasCode && S.canvas.mode === "code" ? "code" : "preview";
    const kind = art.kind;
    const canOpenTab = !!art.url && /^(https?:\/\/|\/)/i.test(art.url);
    const tabs = att.list.length > 1 ? att.list.map((a, i) => `<button type="button" class="art-tab ${i === idx ? "active" : ""}" data-canvas-art="${i}" title="${esc(a.title || a.fileName)}">${esc(a.fileName)}</button>`).join("") : "";
    let body = "";
    if (mode === "code") {
      body = `<pre class="canvas-code"><div class="code-head"><span>${esc(art.lang || "text")}</span><button class="code-copy" type="button">Copy</button></div><code>${highlightCode(art.code, art.lang || "text")}</code></pre>`;
    } else if (kind === "html" || kind === "svg") {
      body = `<iframe class="canvas-frame" title="${esc(art.title || art.fileName)}" sandbox="${SANDBOX_DOC}" srcdoc="${esc(buildPreviewDoc(art))}"></iframe>`;
    } else if (kind === "image") {
      body = `<div class="canvas-media"><img src="${esc(art.url)}" alt="${esc(art.title)}" referrerpolicy="no-referrer"></div>`;
    } else if (kind === "pdf") {
      body = `<div class="canvas-doc pdf-doc" id="canvasPdfBody"><div class="canvas-loading">Rendering PDF…</div></div>`;
    } else if (kind === "site") {
      body = `<div class="canvas-hint">Live site preview. Some sites block embedding; if the frame stays blank, use <b>Open ↗</b> for a full tab.</div>
        <iframe class="canvas-frame" title="${esc(art.title)}" src="${esc(art.url)}" sandbox="${SANDBOX_SITE}" referrerpolicy="no-referrer"></iframe>`;
    } else if (kind === "doc") {
      if (art.code != null) {
        const docHtml = art.lang === "md" ? `<div class="md canvas-doc-md">${mdToHtml(art.code)}</div>` : `<pre class="doc-text">${esc(art.code)}</pre>`;
        body = `<div class="canvas-doc" id="canvasDocBody">${docHtml}</div>`;
      } else {
        body = `<div class="canvas-doc" id="canvasDocBody"><div class="canvas-loading">Loading document…</div></div>`;
      }
    } else {
      body = `<div class="canvas-fallback"><b>${esc(art.fileName)}</b><span>The browser cannot preview this file type inside the panel. Open it in a new tab to view or download it.</span><a class="btn outline sm" href="${esc(art.url)}" target="_blank" rel="noopener noreferrer">Open file ↗</a></div>`;
    }
    const toolMode = hasCode
      ? `<div class="seg small"><button type="button" class="${mode === "preview" ? "active" : ""}" data-canvas-mode="preview">Preview</button><button type="button" class="${mode === "code" ? "active" : ""}" data-canvas-mode="code">Code</button></div>`
      : "";
    const copyLabel = hasCode ? "Copy code" : canOpenTab ? "Copy link" : "Copy text";
    const canUndo = S.canvasCursor > 0;
    const canRedo = S.canvasCursor >= 0 && S.canvasCursor < S.canvasHistory.length - 1;
    const historyControls = S.canvasHistory.length > 1
      ? `<div class="canvas-history-controls" title="Canvas version history">
          <button class="icon-btn" type="button" data-canvas-undo title="Undo / Previous version" aria-label="Undo" ${canUndo ? "" : "disabled"}>${ICONS.undo}</button>
          <span class="canvas-version-chip">v${S.canvasCursor + 1}/${S.canvasHistory.length}</span>
          <button class="icon-btn" type="button" data-canvas-redo title="Redo / Next version" aria-label="Redo" ${canRedo ? "" : "disabled"}>${ICONS.redo}</button>
        </div>`
      : "";
    const portLabel = location.port || (location.protocol === "https:" ? "443" : "3000");
    const livePortBadge = (kind === "html" || kind === "svg")
      ? `<a class="live-port-chip" href="/api/preview/live" target="fusionrelay_live_preview" title="Open live preview tab running on port ${portLabel}"><i class="dot"></i><span>Running on :${portLabel}</span>${ICONS.ext}</a>`
      : "";
    panel.innerHTML = `<div class="canvas-head">
        <div class="canvas-title">
          <span class="artifact-ico">${esc(iconFor(art))}</span>
          <div class="canvas-title-text"><b>${esc(art.title || art.fileName)}</b><span>${esc(art.fileName)} · ${esc(kindLabel(art))}${art.bytes != null ? " · " + fmtBytes(art.bytes) : ""}</span></div>
        </div>
        <div class="canvas-tools">
          ${historyControls}
          ${livePortBadge}
          ${toolMode}
          <button class="icon-btn" type="button" data-canvas-store title="Store in Storage" aria-label="Store in Storage">${ICONS.bookmark}</button>
          ${canOpenTab ? `<a class="icon-btn" href="${esc(art.url)}" target="_blank" rel="noopener noreferrer" title="Open in new tab" aria-label="Open in new tab">${ICONS.ext}</a>` : ""}
          <button class="icon-btn" type="button" data-canvas-copy title="${copyLabel}" aria-label="${copyLabel}">${ICONS.copy}</button>
          <button class="icon-btn" type="button" data-canvas-close title="Close preview (Esc)" aria-label="Close preview">${ICONS.x}</button>
        </div>
      </div>
      ${tabs ? `<div class="canvas-tabs">${tabs}</div>` : ""}
      <div class="canvas-body">${body}</div>`;
    if (kind === "doc" && art.code == null && art.url) canvasDocFetch(art.url, "canvasDocBody");
    if (kind === "pdf" && art.url) renderPdfInto("canvasPdfBody", art.url, renderToken);
  }

  /* ============================ Chat streaming ============================ */

  const SEND_ICON_SVG = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>`;
  const STOP_ICON_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>`;

  function setComposerBusy(busy) {
    const btn = $("#sendBtn");
    if (!btn) return;
    const isBusy = !!busy;
    btn.disabled = false;
    btn.classList.toggle("stop", isBusy);
    btn.title = isBusy ? "Stop generating (Esc)" : "Send (Enter)";
    btn.setAttribute("aria-label", isBusy ? "Stop generating" : "Send");
    btn.innerHTML = isBusy ? STOP_ICON_SVG : SEND_ICON_SVG;
  }

  function handleChatEvent(m, ev) {
    if (!ev || !ev.type) return;
    switch (ev.type) {
      case "task":
        m.events.taskInfo = { task: ev.task, dim: ev.dim, confidence: ev.confidence, reason: ev.reason, by: ev.by, source: ev.source };
        m.events.task = ev.task;
        break;
      case "plan":
        m.events.plan = ev;
        m.events.task = ev.task || m.events.task;
        m.events.taskInfo = m.events.taskInfo || ev.taskInfo || null;
        break;
      case "decision":
        m.events.decision = ev;
        break;
      case "route":
        m.events.route = ev;
        break;
      case "stage": {
        m.events.stage = ev.label || ev.detail || "working…";
        if (!Array.isArray(m.events.stages)) m.events.stages = [];
        const baseKey = String(ev.key || ev.label || "stage").replace(/-done$/, "");
        const isDone = String(ev.key || "").endsWith("-done") || baseKey === "verify";
        const idx = m.events.stages.findIndex((s) => s.baseKey === baseKey);
        const entry = { baseKey, key: ev.key || baseKey, label: ev.label || "Working", detail: ev.detail || "", done: isDone };
        if (idx >= 0) m.events.stages[idx] = entry;
        else m.events.stages.push(entry);
        break;
      }
      case "web-plan":
        m.events.webPlan = { queries: ev.queries || [], reason: ev.reason || "", by: ev.by || "", source: ev.source || "" };
        break;
      case "web":
        m.events.web = {
          urls: ev.urls || [],
          pages: ev.pages || 0,
          images: ev.images || [],
          errors: ev.errors || [],
          queries: ev.queries || [],
          engine: ev.engine || "",
          engines: ev.engines || [],
          sources: ev.sources || [],
          planBy: ev.planBy || "",
        };
        break;
      case "draft-start":
        m.events.draftTotal = ev.total;
        m.events.drafts[ev.index] = { index: ev.index, model: ev.model, provider: ev.provider, status: "pending", content: "", ms: 0 };
        break;
      case "draft-done": {
        const cur = m.events.drafts[ev.index] || { index: ev.index, model: ev.model, provider: ev.provider };
        m.events.drafts[ev.index] = { ...cur, status: ev.ok ? "ok" : ev.aborted ? "aborted" : "failed", content: ev.content || cur.content || "", ms: ev.ms || 0, error: ev.error || "" };
        break;
      }
      case "memory":
        m.events.memory = { count: ev.count || 0, items: ev.items || [] };
        break;
      case "skills":
        m.events.skills = ev.items || [];
        break;
      case "critique":
        m.events.critique = ev;
        break;
      case "tool": {
        if (!Array.isArray(m.events.tools)) m.events.tools = [];
        if (ev.phase === "start") {
          m.events.tools.push({ tool: ev.tool, reason: ev.reason || "", phase: "start" });
        } else {
          const idx = m.events.tools.findIndex((t) => t.tool === ev.tool && t.phase === "start");
          const item = { tool: ev.tool, ok: ev.ok, summary: ev.summary || "", output: ev.output || "", phase: "done" };
          if (idx >= 0) m.events.tools[idx] = item;
          else m.events.tools.push(item);
        }
        break;
      }
      case "permission-request":
        m.pendingApproval = { id: ev.id, tool: ev.tool, args: ev.args || {}, reason: ev.reason || "" };
        m.events.pendingApproval = m.pendingApproval;
        break;
      case "options":
        m.events.options = { question: ev.question || "", multi: !!ev.multi, options: ev.options || [], mediaIntent: ev.mediaIntent || "" };
        break;
      case "judge-selected":
        m.events.judge = ev;
        break;
      case "judge-start":
        m.events.judge = { ...(m.events.judge || {}), ...ev, started: true };
        break;
      case "judge-done":
        if (m.events.judge) m.events.judge = { ...m.events.judge, done: true, failed: ev.ok === false, error: ev.error };
        break;
      case "token":
        m.content += ev.text || "";
        updateAssistantDom(m);
        return;
      case "replace":
        m.content = String(ev.text || "");
        updateAssistantDom(m);
        return;
      case "done":
        m.meta = ev.meta || null;
        if (ev.content != null) m.content = ev.content;
        if (ev.usage) m.usage = ev.usage;
        else if (ev.meta?.usage) m.usage = ev.meta.usage;
        m.endedAt = Date.now();
        if (ev.meta?.fusion?.panel && !m.events.drafts.filter(Boolean).length) {
          m.events.drafts = ev.meta.fusion.panel.map((d) => ({ ...d }));
        }
        if (ev.meta?.auto?.taskInfo) m.events.taskInfo = ev.meta.auto.taskInfo;
        if (ev.meta?.auto) m.events.task = ev.meta.auto.task;
        if (ev.meta?.skills && !m.events.skills?.length) m.events.skills = ev.meta.skills;
        if (ev.meta?.options) m.events.options = ev.meta.options;
        break;
      case "error":
        m.error = ev.message || "Chat failed.";
        m.streaming = false;
        break;
      default:
        break;
    }
    updateAssistantDom(m);
  }

  async function sendChat(text, optsOverride = null) {
    // Allow parallel runs across different chats — only block if THIS exact active chat is already streaming.
    if (isActiveChatBusy()) return;
    let content = String(text ?? $("#chatInput").value).trim();
    // Handle /skill command
    if (content.startsWith("/skill")) {
      const parts = content.trim().split(" ").slice(1);
      const cmd = parts[0] || "";
      if (cmd === "install") {
        const url = parts[1] || "";
        if (!url) {
          toast("Usage: /skill install <github-url-or-skill-url>", "err");
        } else {
          try {
            const data = await api("/api/skills/install", { method: "POST", body: { url } });
            S.state = data.state;
            rerender();
            toast(`${data.updated ? "Updated" : "Installed"} skill ${data.skill.displayName || data.skill.name}.`, "ok");
          } catch (e) {
            toast(e.message, "err");
          }
        }
        $("#chatInput").value = "";
        autoGrow();
        return;
      }
      if (cmd === "list") {
        const skillNames = (S.state?.skills || []).filter((s) => s.enabled).map((s) => s.displayName || s.name);
        toast(skillNames.length ? skillNames.join(", ") : "No skills installed.", "ok");
      }
      $("#chatInput").value = "";
      autoGrow();
      return;
    }
    content = content.trim();
    const pendingAtts = Array.isArray(S.attachments) ? S.attachments.slice() : [];
    if (!content && !pendingAtts.length) return;
    if (!S.state) {
      toast("The server is not reachable yet.", "err");
      return;
    }

    const sendModel = S.model;
    const sendStyle = S.style;
    const sendMode = S.agent;
    const sendPermission = S.permission;
    const sendWebSearch = S.webSearch === true;
    const sendProjectId = S.pendingProjectId;
    const activeMediaMode = S.mediaMode || "";
    S.mediaMode = "";

    // Capture this run's own messages array so switching chats never mixes streams!
    const messagesRef = S.messages;
    const userMsg = { id: uid("m"), role: "user", content, ...(pendingAtts.length ? { attachments: pendingAtts } : {}) };
    messagesRef.push(userMsg);
    S.attachments = [];
    renderComposerAttachments();
    const assistant = {
      id: uid("m"),
      role: "assistant",
      content: "",
      streaming: true,
      meta: null,
      error: "",
      startedAt: Date.now(),
      endedAt: 0,
      promptTokens: 0,
      usage: null,
      events: { drafts: [], route: null, decision: null, judge: null, task: null, taskInfo: null, plan: null, stage: "", draftTotal: 0 },
    };
    messagesRef.push(assistant);

    // Build the API history from finished turns (including the new user message).
    const history = messagesRef
      .filter((m) => m.role === "user" || (m.role === "assistant" && !m.streaming && !m.error && m.content && m.meta))
      .map((m) => ({ role: m.role, content: m.role === "user" ? buildApiContentForMessage(m) : m.content }));
    assistant.promptTokens = estimateTokens(
      history.map((h) => (typeof h.content === "string" ? h.content : h.content.map((p) => (p.type === "text" ? p.text : "")).join(" "))).join("\n"),
    );

    const ac = new AbortController();
    let runKey = S.chatId || `__new__${uid("r")}`;
    const run = {
      key: runKey,
      chatId: S.chatId || "",
      abort: ac,
      abortedByUser: false,
      userMsg,
      assistant,
      messagesRef,
      model: sendModel,
      style: sendStyle,
      projectId: sendProjectId,
    };
    S.runs.set(runKey, run);
    if (!S.chatId) S.viewKey = runKey;

    $("#chatInput").value = "";
    autoGrow();
    S.busy = S.runs.size > 0;
    setComposerBusy(true);
    renderSidebar();
    renderChatThread();
    scrollChat(true);

    // Create chat on server if new, and promote run key cleanly even if the user switched away.
    const startedTitle = content || pendingAtts[0]?.name || "Attachment";
    if (!run.chatId) {
      const wasViewingThis = S.viewKey === runKey && !S.chatId;
      try {
        const createdId = await ensureChat(startedTitle, { forceNew: true, silent: !wasViewingThis, model: sendModel, style: sendStyle, projectId: sendProjectId });
        S.runs.delete(runKey);
        runKey = createdId;
        run.key = createdId;
        run.chatId = createdId;
        S.runs.set(createdId, run);
        if (wasViewingThis && S.messages === messagesRef) {
          S.chatId = createdId;
          S.viewKey = createdId;
          S.pendingProjectId = null;
          savePrefs();
        }
        renderSidebar();
      } catch {}
    }

    const liveTick = setInterval(() => {
      const el = document.getElementById("msg-" + assistant.id);
      if (!el) return;
      const t = el.querySelector("[data-live-time]");
      if (t) t.textContent = fmtSecs(elapsedMs(assistant));
      const k = el.querySelector("[data-live-tokens]");
      if (k) k.textContent = assistant.content ? `· ~${fmtTokens(estimateTokens(assistant.content))} tokens` : "";
    }, 250);
    run.liveTick = liveTick;

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chatId: run.chatId || "",
          messages: history,
          model: sendModel,
          style: sendStyle,
          mode: sendMode,
          permission: sendPermission,
          webSearch: sendWebSearch,
          mediaMode: activeMediaMode || optsOverride?.mediaMode || "",
          confirmMedia: !!optsOverride?.confirmMedia,
        }),
        signal: ac.signal,
      });
      if (!res.ok) {
        let j = null;
        try {
          j = await res.json();
        } catch {}
        throw new Error(j?.error?.message || `Chat failed (${res.status})`);
      }
      await readSse(res, (ev) => handleChatEvent(assistant, ev));
      if (assistant.streaming) {
        assistant.streaming = false;
        if (!assistant.meta && !assistant.error) assistant.error = "The stream ended before a complete answer arrived.";
      }
    } catch (e) {
      assistant.streaming = false;
      if (e?.name === "AbortError") {
        if (!assistant.content) assistant.error = "Stopped.";
      } else {
        assistant.error = e?.message || "Chat failed.";
      }
    } finally {
      clearInterval(liveTick);
      S.runs.delete(run.key);
      if (run.chatId) S.runs.delete(run.chatId);
      S.busy = S.runs.size > 0;
      assistant.streaming = false;
      if (!assistant.endedAt) assistant.endedAt = Date.now();
      const viewingThis = (run.chatId && S.chatId === run.chatId) || S.messages === messagesRef;
      if (viewingThis) {
        setComposerBusy(isActiveChatBusy());
        renderChatThread();
        if (!assistant.error && assistant.content) {
          const finishedArts = extractArtifacts(assistant);
          const htmlIdx = finishedArts.list.findIndex((a) => a.kind === "html" || a.kind === "svg");
          if (htmlIdx >= 0) {
            openCanvas(assistant.id, htmlIdx);
          }
        }
        scrollChat();
      } else {
        renderSidebar();
        if (!run.abortedByUser) toast(assistant.error ? `Background chat failed: ${assistant.error}` : "Background chat finished.", assistant.error ? "err" : "ok");
      }
      await persistChat(run.chatId, messagesRef, { userText: startedTitle, model: sendModel, style: sendStyle, projectId: sendProjectId });
      refreshState({ quiet: true });
    }
  }

  /* ============================ State refresh ============================ */

  function rerender() {
    renderTopbar();
    renderLeftNav();
    renderSidebar();
    renderSkills();
    renderProviders();
    renderPlanBar();
    renderTabs();
    renderChatTopbar();
    if (S.leftSection === "media") renderMedia();
    if (S.leftSection === "connectors") renderConnectors();
  }

  async function refreshState({ quiet = true } = {}) {
    try {
      const data = await api("/api/state");
      S.state = data;
      if (!S.dialog) rerender();
      else {
        // Keep the dialog stable; only refresh the hidden background views.
        renderProviders();
        renderPlanBar();
      }
      if (!quiet) renderChatThread();
    } catch (e) {
      if (!quiet) toast(e.message || "Cannot reach the server.", "err");
      const pill = $("#gatewayPill");
      if (pill) {
        pill.classList.add("off");
        pill.innerHTML = `<i class="dot"></i><span>Offline</span>`;
      }
    }
  }

  /* ============================ Dialogs ============================ */

  function openDialog({ title, desc = "", body = "", footer = "", size = "" }) {
    const root = $("#modalRoot");
    root.innerHTML = `<div class="dialog-overlay" data-dialog-overlay>
      <div class="dialog ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="dialog-head">
          <div><h2>${esc(title)}</h2>${desc ? `<p>${esc(desc)}</p>` : ""}</div>
          <button class="icon-btn" type="button" data-dialog-close title="Close" aria-label="Close">${ICONS.x}</button>
        </div>
        <div class="dialog-body">${body}</div>
        ${footer ? `<div class="dialog-foot">${footer}</div>` : ""}
      </div>
    </div>`;
  }

  function closeDialog() {
    closeDropdown();
    closeMenu();
    $("#modalRoot").innerHTML = "";
    S.dialog = null;
    S.dialogNotice = null;
  }

  function noticeHtml() {
    const n = S.dialogNotice;
    if (!n) return "";
    return `<div class="notice ${n.kind || ""}">${esc(n.text)}</div>`;
  }

  function setDialogNotice(text, kind = "ok") {
    S.dialogNotice = text ? { text, kind } : null;
  }

  /* ---------- Add provider ---------- */

  const ADD_STATE = { mode: "provider", presetType: "", error: "" };

  function addProviderBody() {
    const presets = S.state?.presets || [];
    const preset = presets.find((p) => p.type === ADD_STATE.presetType) || presets[0] || null;
    const isCustom = ADD_STATE.mode === "custom";
    const type = isCustom ? "custom" : preset?.type || "nvidia";
    const baseVal = isCustom ? "http://127.0.0.1:11434/v1" : preset?.baseUrl || "";
    const help = isCustom ? "Any OpenAI-compatible server. Base URL should include /v1. Keys are optional for local servers." : preset?.help || "";
    const keyHint = isCustom ? "optional for local servers" : preset?.keyHint || "";
    const keyUrl = isCustom ? "" : preset?.keyUrl || "";
    return `<div class="dialog-tabs">
        <button type="button" class="${isCustom ? "" : "active"}" data-ap-tab="provider">Provider</button>
        <button type="button" class="${isCustom ? "active" : ""}" data-ap-tab="custom">Custom endpoint</button>
      </div>
      ${ADD_STATE.error ? `<div class="notice err">${esc(ADD_STATE.error)}</div>` : ""}
      <form id="addProviderForm" data-type="${esc(type)}">
        ${isCustom ? "" : `<label class="field"><span>Platform</span>
          <select id="apPreset" class="select">${presets.map((p) => `<option value="${esc(p.type)}" ${p.type === type ? "selected" : ""}>${esc(p.name)} — ${esc(p.tagline || "")}</option>`).join("")}</select>
          <span class="help" id="apHelp">${esc(help)}${keyUrl ? ` <a href="${esc(keyUrl)}" target="_blank" rel="noopener noreferrer">Get a key ↗</a>` : ""}</span>
        </label>`}
        <label class="field"><span>Label <span class="muted">(optional)</span></span>
          <input id="apName" class="input" placeholder="${esc(isCustom ? "My local server" : preset?.name || "optional")}" autocomplete="off">
        </label>
        ${!isCustom && preset?.needsAccountId ? `<label class="field"><span>Account ID</span>
          <input id="apAccountId" class="input" placeholder="${esc(preset.accountIdHint || "32-char Cloudflare Account ID")}" autocomplete="off" spellcheck="false">
          <span class="help">Found in your Cloudflare dashboard URL (<span class="mono">dash.cloudflare.com/&lt;account_id&gt;/...</span>) or on the Workers AI page.</span>
        </label>` : ""}
        <div class="grid2">
          <label class="field"><span>Base URL</span>
            <input id="apBase" class="input" value="${esc(baseVal)}" placeholder="https://…/v1" autocomplete="off" ${isCustom ? "" : "readonly"}>
          </label>
          <label class="field"><span>Image base URL <span class="muted">(optional)</span></span>
            <input id="apImageBase" class="input" value="${esc(isCustom ? "" : preset?.imageBaseUrl || "")}" placeholder="https://…/v1/genai" autocomplete="off" ${isCustom ? "" : "readonly"}>
          </label>
        </div>
        <label class="field"><span>Server secret / API key(s)</span>
          <textarea id="apKeys" class="input" rows="2" placeholder="${esc(keyHint || "Paste one key per line")}" spellcheck="false" autocomplete="off"></textarea>
          <span class="help">Keys stay encrypted on your server (AES-256-GCM) and never leave it. One key per line for round-robin rotation.</span>
        </label>
        <label class="field"><span>Models <span class="muted">(optional)</span></span>
          <textarea id="apModels" class="input" rows="3" placeholder="Leave empty to use this platform's default models. One per line; write image:model for image models." spellcheck="false"></textarea>
          <span class="help">${isCustom ? "When you leave models empty, FusionRelay loads the list from {base}/models." : "Edit the model list later with Models → Refresh."}</span>
        </label>
        <button type="submit" hidden></button>
      </form>`;
  }

  function openAddProvider(presetType = "") {
    S.dialog = { type: "addProvider" };
    S.dialogNotice = null;
    if (!ADD_STATE.presetType) ADD_STATE.presetType = presetType || (S.state?.presets || [])[0]?.type || "nvidia";
    addProviderDialogRender();
  }

  function addProviderDialogRender() {
    openDialog({
      title: "Add provider",
      desc: "Connect a provider. The key is checked with a real chat request so a refused token shows at once.",
      body: addProviderBody(),
      footer: `<button class="btn ghost" type="button" data-dialog-close>Cancel</button><button class="btn primary" type="button" data-act="add-provider-submit">Add provider</button>`,
    });
  }

  function openInstallSkillDialog() {
    const st = S.state;
    if (!st) return;
    const skillCount = (st.skills || []).length;
    const html = `<div class="field"><span>GitHub link or raw skill URL</span><br><input id="installSkillUrl" class="input" placeholder="https://github.com/owner/repo/blob/main/SKILL.md or https://raw.githubusercontent.com/..." style="width:100%;max-width:500px;padding:8px;border-radius:8px;border:1px solid var(--border);background:var(--background);color:var(--foreground)"></div>
      <div class="field"><span>Or paste skill markdown directly</span><br><textarea id="installSkillText" class="input" rows="5" placeholder="# Skill Name\nDescription of when to use it.\n..." style="width:100%;max-width:500px;padding:8px;border-radius:8px;border:1px solid var(--background);color:var(--foreground)"></textarea></div>`;
    openDialog({
      title: "Install Skill",
      desc: skillCount ? `You have ${skillCount} skill${skillCount === 1 ? "" : "s"} installed. New skill will be merged.` : "Start with no installed skills.",
      body: html,
      footer: `<button class="btn ghost" type="button" data-dialog-close>Cancel</button><button class="btn primary" type="button" data-act="installSkillSubmit">Install</button>`,
    });
  }

  async function submitAddProvider(btn) {
    const form = $("#addProviderForm");
    if (!form) return;
    const isCustom = ADD_STATE.mode === "custom";
    const type = isCustom ? "custom" : form.dataset.type || "nvidia";
    const name = $("#apName")?.value.trim() || "";
    const baseUrl = $("#apBase")?.value.trim() || "";
    const imageBaseUrl = $("#apImageBase")?.value.trim() || "";
    const accountId = $("#apAccountId")?.value.trim() || "";
    const keys = $("#apKeys")?.value || "";
    const models = $("#apModels")?.value || "";
    const payload = { type, baseUrl, imageBaseUrl, keys };
    if (accountId) payload.accountId = accountId;
    if (name) payload.name = name;
    if (models.trim()) payload.models = models;
    ADD_STATE.error = "";
    await withBtn(btn, async () => {
      try {
        const data = await api("/api/providers", { method: "POST", body: payload });
        S.state = data.state;
        const p = data.provider;
        S.dialog = null;
        rerender();
        renderChatThread();
        toast(`${p.name} added.`, "ok");
        if (p.keys?.length || p.keyless || p.isDemo) {
          try {
            const tested = await api(`/api/providers/${p.id}/test`, { method: "POST" });
            S.state = tested.state;
            rerender();
            if (tested.result.ok) toast(`${p.name}: ${tested.result.warning ? tested.result.warning : `test passed · ${tested.result.count} models`}`, "ok");
            else toast(`${p.name} test failed: ${tested.result.error}${tested.result.hint ? ` ${tested.result.hint}` : ""}`, "err");
          } catch (e2) {
            toast(`Test failed: ${e2.message}`, "err");
          }
        }
      } catch (e) {
        ADD_STATE.error = e.message || "Could not add the provider.";
        addProviderDialogRender();
      }
    });
  }

  /* ---------- Edit provider ---------- */

  function openEditProvider(id) {
    const p = findProvider(id);
    if (!p) return;
    S.dialog = { type: "editProvider", id };
    editProviderDialogRender();
  }

  function editProviderDialogRender() {
    const d = S.dialog;
    const p = d && findProvider(d.id);
    if (!p) {
      closeDialog();
      return;
    }
    const keys = p.keys || [];
    const keysHtml = keys.length
      ? keys
          .map((k) => {
            const state = !k.enabled ? "off" : k.coolingDown ? `cooling down (${k.cooldownReason || "soon"})` : "ready";
            return `<div class="list-row">
              <span class="chip ${!k.enabled ? "" : k.coolingDown ? "amber" : "green"}">${esc(state)}</span>
              <span class="grow"><b>${esc(k.label)}</b> <span class="mono muted">${esc(k.hint)}</span></span>
              <span class="muted tiny mono">${k.uses || 0} uses</span>
              <label class="switch" title="Enable or disable this key"><input type="checkbox" data-act="toggle-key" data-key-id="${esc(k.id)}" ${k.enabled ? "checked" : ""}><span class="slider"></span></label>
              <button class="icon-btn" type="button" data-act="del-key" data-key-id="${esc(k.id)}" title="Remove key" aria-label="Remove key">${ICONS.x}</button>
            </div>`;
          })
          .join("")
      : `<div class="list-row"><span class="muted">No keys yet.${p.isDemo ? " The demo provider needs no key." : ""}</span></div>`;
    const last = p.lastTest;
    let lastHtml = "";
    if (last) {
      lastHtml = last.ok
        ? `<div class="notice ok">Last test: passed via ${esc(last.source || "check")}${last.warning ? ` · ${esc(last.warning)}` : ""} · ${fmtMs(last.ms || 0)}</div>`
        : `<div class="notice err">Last test: failed — ${esc(last.error || "unknown error")}${last.hint ? ` ${esc(last.hint)}` : ""}</div>`;
    } else if (p.chatBlocked) {
      lastHtml = `<div class="notice err">Chat is blocked: ${esc(p.chatBlocked.reason || "the provider refused chat")}</div>`;
    }
    const body = `${noticeHtml()}${lastHtml}
      ${p.type === "cloudflare" ? `<label class="field"><span>Cloudflare Account ID</span><input id="epAccountId" class="input mono" value="${esc(p.accountId || "")}" placeholder="32-char Account ID (dash.cloudflare.com URL)" autocomplete="off" spellcheck="false"><span class="help">Updates Base URL automatically. Pasting <span class="mono">ACCOUNT_ID:TOKEN</span> in the key box also works.</span></label>` : ""}
      <div class="grid2">
        <label class="field"><span>Label</span><input id="epName" class="input" value="${esc(p.name)}"></label>
        <label class="field"><span>Base URL</span><input id="epBase" class="input" value="${esc(p.baseUrl)}" ${p.isDemo ? "disabled" : ""}></label>
      </div>
      <label class="field"><span>Image base URL <span class="muted">(optional)</span></span><input id="epImageBase" class="input" value="${esc(p.imageBaseUrl || "")}" placeholder="https://…/v1/genai"></label>
      <div class="sep"></div>
      <div class="field"><span>Keys <span class="muted">· ${keys.length}</span></span></div>
      <div class="list-box">${keysHtml}</div>
      <div class="row" style="margin-bottom:12px">
        <input id="epNewKeys" class="input" style="flex:1;min-width:160px;font-family:var(--mono)" placeholder="Paste a new key (or several, comma separated)" autocomplete="off">
        <button class="btn outline sm" type="button" data-act="add-keys">Add key</button>
      </div>
      <div class="sep"></div>
      <div class="field"><span>Models <span class="muted">· ${p.models.length}</span></span></div>
      <div class="row" style="margin-bottom:10px">
        <button class="btn outline sm" type="button" data-act="open-models">Manage models</button>
        <button class="btn outline sm" type="button" data-act="refresh-models">Refresh from provider</button>
      </div>`;
    openDialog({
      title: p.name,
      desc: `${p.type} · ${p.models.length} model${p.models.length === 1 ? "" : "s"} · ${enabledLabel(p)}`,
      body,
      footer: `<button class="btn danger left" type="button" data-act="del-provider">Delete provider</button><button class="btn ghost" type="button" data-dialog-close>Close</button><button class="btn primary" type="button" data-act="edit-provider-save">Save changes</button>`,
    });
  }

  function enabledLabel(p) {
    return p.enabled ? "enabled" : "disabled";
  }

  /* ---------- Models manager ---------- */

  function openModelsDialog(id) {
    const p = findProvider(id);
    if (!p) return;
    S.dialog = { type: "models", id };
    modelsDialogRender();
  }

  function modelsDialogRender() {
    const d = S.dialog;
    const p = d && findProvider(d.id);
    if (!p) {
      closeDialog();
      return;
    }
    const rows = (p.models || [])
      .map(
        (m) => `<div class="list-row">
          <div class="grow">
            <div class="mono" style="overflow:hidden;text-overflow:ellipsis">${esc(m.remoteId)}</div>
            <div class="muted tiny">${m.image && !m.chat ? "image model" : "chat model"}${m.reasoning ? " · reasoning" : ""}${m.enabled ? "" : " · disabled"}</div>
          </div>
          <label class="chk" title="Chat"><input type="checkbox" data-act="model-flag" data-key="${esc(m.key)}" data-field="chat" ${m.chat ? "checked" : ""}> chat</label>
          <label class="chk" title="Image"><input type="checkbox" data-act="model-flag" data-key="${esc(m.key)}" data-field="image" ${m.image ? "checked" : ""}> image</label>
          <label class="chk" title="Reasoning model"><input type="checkbox" data-act="model-flag" data-key="${esc(m.key)}" data-field="reasoning" ${m.reasoning ? "checked" : ""}> think</label>
          <label class="chk" title="Never use this model"><input type="checkbox" data-act="model-flag" data-key="${esc(m.key)}" data-field="neverUse" ${m.neverUse ? "checked" : ""}> never-use</label>
          <label class="switch" title="Enable or disable this model"><input type="checkbox" data-act="model-flag" data-key="${esc(m.key)}" data-field="enabled" ${m.enabled ? "checked" : ""}><span class="slider"></span></label>
          <button class="icon-btn" type="button" data-act="model-remove" data-key="${esc(m.key)}" title="Remove model" aria-label="Remove model">${ICONS.x}</button>
        </div>`,
      )
      .join("");
    openDialog({
      size: "wide",
      title: `${p.name} · models`,
      desc: "Enable or disable models, set the kind, and add models by id. Marks come from the decision model or the model name.",
      body: `${noticeHtml()}
        <div class="row" style="margin-bottom:10px">
          <input id="mmNewId" class="input" style="flex:1;min-width:180px;font-family:var(--mono)" placeholder="model id, for example meta/llama-3.3-70b-instruct" autocomplete="off">
          <select id="mmNewKind" class="select" style="width:120px"><option value="chat">Chat model</option><option value="image">Image model</option></select>
          <button class="btn outline sm" type="button" data-act="model-add">Add model</button>
          <button class="btn outline sm" type="button" data-act="refresh-models">Refresh from provider</button>
        </div>
        <div class="list-box">${rows || `<div class="list-row"><span class="muted">No models yet. Add one above, or click Refresh from provider.</span></div>`}</div>`,
      footer: `<button class="btn ghost" type="button" data-dialog-close>Done</button>`,
    });
  }

  /* ---------- Model detail ---------- */

  function openModelDialog(key) {
    const m = findModel(key);
    if (!m) return;
    S.dialog = { type: "model", key };
    modelDialogRender();
  }

  function modelDialogRender() {
    const d = S.dialog;
    const m = d && findModel(d.key);
    if (!m) {
      closeDialog();
      return;
    }
    const r = m.ratings || {};
    const large = taskList()
      .map((t) => ringHtml(t.label, r[t.dim] ?? 0, { large: true, title: `${t.title} mark ${r[t.dim] ?? 0}` }))
      .join("");
    const src = r.source === "decision" ? `Marks set by the decision model (${r.by || "decision"})${r.at ? ` · ${new Date(r.at).toLocaleString()}` : ""}` : "Marks from the model name. Click Run task tests to let the decision model mark all models.";
    const isJudge = m.key === decisionModelKey();
    openDialog({
      title: m.name || m.remoteId,
      desc: `${m.providerName} · ${m.remoteId}`,
      body: `${noticeHtml()}
        <div class="ring-row">${large}</div>
        <div class="notice">${esc(src)}${isJudge ? " · This is the current decision model (router, rater, and judge)." : ""}</div>
        <div class="row" style="margin-bottom:10px">
          <label class="chk"><input type="checkbox" data-act="model-flag" data-key="${esc(m.key)}" data-field="enabled" ${m.enabled ? "checked" : ""}> Enabled</label>
          <label class="chk"><input type="checkbox" data-act="model-flag" data-key="${esc(m.key)}" data-field="chat" ${m.chat ? "checked" : ""}> Chat</label>
          <label class="chk"><input type="checkbox" data-act="model-flag" data-key="${esc(m.key)}" data-field="image" ${m.image ? "checked" : ""}> Image</label>
          <label class="chk"><input type="checkbox" data-act="model-flag" data-key="${esc(m.key)}" data-field="reasoning" ${m.reasoning ? "checked" : ""}> Thinking model</label>
          <label class="chk"><input type="checkbox" data-act="model-flag" data-key="${esc(m.key)}" data-field="neverUse" ${m.neverUse || r.neverUse ? "checked" : ""}> Never use</label>
        </div>
        <div class="grid2">
          <label class="field"><span>Quality (0–1)</span><input id="mdQuality" class="input" type="number" min="0" max="1" step="0.01" value="${esc(m.quality ?? 0.74)}"></label>
          <label class="field"><span>Priority (lower first)</span><input id="mdPriority" class="input" type="number" min="0" max="1000" step="1" value="${esc(m.priority ?? 100)}"></label>
        </div>
        <div class="row">
          <button class="btn outline sm" type="button" data-act="set-decision-model" ${m.chat && m.enabled ? "" : "disabled"}>Use as decision model</button>
          ${isJudge ? `<button class="btn ghost sm" type="button" data-act="clear-decision-model">Clear decision model (use best LONG)</button>` : ""}
          <button class="btn ghost sm" type="button" data-act="open-provider-models" data-p-id="${esc(m.providerId)}">All models of ${esc(m.providerName)}</button>
        </div>`,
      footer: `<button class="btn ghost" type="button" data-dialog-close>Close</button><button class="btn primary" type="button" data-act="model-save">Save changes</button>`,
    });
  }

  /* ---------- Auto (Ratings) settings ---------- */

  function openAutoDialog() {
    S.dialog = { type: "auto" };
    autoDialogRender();
  }

  function autoDialogRender() {
    const st = S.state;
    if (!st) return;
    const auto = st.settings.auto || { fusion: true, backups: 3 };
    const fusionK = st.settings.fusion?.k || 3;
    const chats = st.models.filter((m) => m.chat && m.enabled && m.providerEnabled);
    const ranked = chats.slice().sort((a, b) => modelMark(b, "long") - modelMark(a, "long"));
    const autoDecision = ranked[0];
    const curDec = st.settings.decisionModelId || "";
    const run = st.ratingsRun;
    const runLine = run ? `Last task tests: ${run.marked}/${run.count} models marked${run.by ? ` by ${run.by}` : " from names"}${run.error ? ` · decision failed: ${run.error}` : ""} · ${new Date(run.at).toLocaleTimeString()}` : "No task tests yet. Marks come from model names until you run task tests.";
    openDialog({
      title: "Decision & task routing",
      desc: "Decision: the decision model picks the task and one best model; backups answer if it fails. Fusion: several models draft in parallel, then the decision model checks the drafts and writes the final answer.",
      body: `${noticeHtml()}
        <label class="field"><span>Decision model (router, rater, judge)</span>
          <select id="autoDecision" class="select">
            <option value="">Auto — best LONG model${autoDecision ? ` (${esc(shortModelName(autoDecision.remoteId))})` : ""}</option>
            ${ranked.map((m) => `<option value="${esc(m.key)}" ${m.key === curDec ? "selected" : ""}>${esc(m.remoteId)} · ${esc(m.providerName)} · LONG ${modelMark(m, "long")}</option>`).join("")}
          </select>
          <span class="help">Pick a high-intelligence model. It classifies the task, marks models in task tests, and judges fusion. It must be a chat model.</span>
        </label>
        <div class="grid2">
          <label class="field"><span>Fusion final answer</span>
            <span class="row"><label class="chk"><input type="checkbox" id="autoFusion" ${auto.fusion !== false ? "checked" : ""}> Fusion mode (parallel drafts + decision model check)</label></span>
            <span class="help">On: several models draft for the task, the decision model checks them and writes the final answer. Off: one best model answers, with backups.</span>
          </label>
          <label class="field"><span>Fusion panel size</span>
            <select id="autoPanelK" class="select">${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${n === fusionK ? "selected" : ""}>${n} draft model${n === 1 ? "" : "s"}</option>`).join("")}</select>
            <span class="help">How many other models draft for the task.</span>
          </label>
        </div>
        <label class="field"><span>Backups per task</span>
          <select id="autoBackups" class="select">${[0, 1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${n === Number(auto.backups ?? 3) ? "selected" : ""}>${n} backup${n === 1 ? "" : "s"}</option>`).join("")}</select>
          <span class="help">Backup models in rank order for the task. They answer if the main model or judge fails. Default is 3.</span>
        </label>
        <label class="field"><span>Auto task focus</span>
          <select id="autoTask" class="select">${TASK_FOCUS.map((t) => `<option value="${t.id}" ${t.id === (auto.task || "all") ? "selected" : ""}>${esc(t.label)}</option>`).join("")}</select>
          <span class="help">All: the decision model picks the task. Fastest, Vision, Chat, or Code: always use that task.</span>
        </label>
        <div class="notice">${esc(runLine)}</div>
        <div class="row"><button class="btn outline sm" type="button" data-act="rate-models">Run task tests now</button><button class="btn ghost sm" type="button" data-act="open-fusion">Explicit fusion panel…</button></div>`,
      footer: `<button class="btn ghost" type="button" data-dialog-close>Cancel</button><button class="btn primary" type="button" data-act="save-auto">Save</button>`,
    });
  }

  /* ---------- Fusion settings ---------- */

  function openFusionDialog() {
    S.dialog = { type: "fusion" };
    fusionDialogRender();
  }

  function fusionDialogRender() {
    const st = S.state;
    if (!st) return;
    const f = st.settings.fusion || {};
    const slots = f.slots || { code: [], think: [], chat: [] };
    const chats = st.models.filter((m) => m.chat && m.enabled && m.providerEnabled).sort((a, b) => modelMark(b, "long") - modelMark(a, "long"));
    const chosen = new Set(f.panel || []);
    const jm = f.judgeModelId || "";
    const slotSection = (slotId, title, hint) => {
      const sel = new Set(slots[slotId] || []);
      return `<details class="fusion-slot-fold"${sel.size ? " open" : ""}>
        <summary><span>${esc(title)}</span><span class="tiny muted">${sel.size ? `${sel.size} selected` : hint}</span></summary>
        <div class="list-box" style="max-height:140px;overflow:auto">${chats
          .map(
            (m) => `<label class="list-row" style="cursor:pointer">
              <input type="checkbox" class="fusion-slot-chk" data-slot="${slotId}" value="${esc(m.key)}" ${sel.has(m.key) ? "checked" : ""}>
              <span class="grow mono">${esc(m.remoteId)}</span>
              <span class="chip">${esc(m.providerName)}</span>
            </label>`,
          )
          .join("") || `<div class="list-row"><span class="muted">No enabled chat models.</span></div>`}</div>
      </details>`;
    };
    openDialog({
      title: "Fusion mode (manual 2–5 models)",
      desc: "Assign 2 to 5 models per task (Coding, Thinking, Chat). Decision mode automatically handles simple 2-second lookups on one fast model and only goes parallel when tasks are complex.",
      body: `${noticeHtml()}
        <div class="field"><span>Default panel <span class="muted">(2–5 models, used when a task slot is empty)</span></span></div>
        <div class="list-box" style="max-height:165px;overflow:auto">${chats
          .map(
            (m) => `<label class="list-row" style="cursor:pointer">
              <input type="checkbox" class="fusion-panel-chk" value="${esc(m.key)}" ${chosen.has(m.key) ? "checked" : ""}>
              <span class="grow mono">${esc(m.remoteId)}</span>
              <span class="chip">${esc(m.providerName)}</span>
              <span class="chip purple">LONG ${modelMark(m, "long")}</span>
            </label>`,
          )
          .join("") || `<div class="list-row"><span class="muted">No enabled chat models.</span></div>`}</div>
        <div class="fusion-slots">
          ${slotSection("code", "Coding panel", "optional · 2–5 models")}
          ${slotSection("think", "Thinking / Reasoning panel", "optional · 2–5 models")}
          ${slotSection("chat", "Chat / General panel", "optional · 2–5 models")}
        </div>
        <div class="grid2">
          <label class="field"><span>Default panel size (k)</span><select id="fusionK" class="select">${[2, 3, 4, 5].map((n) => `<option value="${n}" ${n === (f.k || 3) ? "selected" : ""}>${n}</option>`).join("")}</select></label>
          <label class="field"><span>Quorum <span class="muted">(0 = wait for all)</span></span><select id="fusionQuorum" class="select">${[0, 1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${n === (f.quorum || 0) ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        </div>
        <label class="field"><span>Judge model</span>
          <select id="fusionJudge" class="select"><option value="">Auto — best LONG model${decisionModelKey() ? ` (${esc(shortModelName(findModel(decisionModelKey())?.remoteId || ""))})` : ""}</option>${chats.map((m) => `<option value="${esc(m.key)}" ${m.key === jm ? "selected" : ""}>${esc(m.remoteId)} · ${esc(m.providerName)}</option>`).join("")}</select>
        </label>`,
      footer: `<button class="btn ghost" type="button" data-dialog-close>Cancel</button><button class="btn primary" type="button" data-act="save-fusion">Save</button>`,
    });
  }

  /* ---------- API dialog ---------- */

  function openApiDialog() {
    S.dialog = { type: "api" };
    S.bench = null;
    apiDialogRender();
  }

  function apiDialogRender() {
    const st = S.state;
    if (!st) return;
    const base = st.baseUrl;
    const key = S.keyVisible ? st.gatewayKey : st.gatewayKeyMasked;
    const chats = st.models.filter((m) => m.chat && m.enabled && m.providerEnabled);
    const curlChat = `curl ${base}/chat/completions \\\n  -H "Authorization: Bearer ${st.gatewayKey}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"auto","messages":[{"role":"user","content":"Write a debounce helper in JavaScript"}]}'`;
    const pyChat = `from openai import OpenAI\n\nclient = OpenAI(\n    base_url="${base}",\n    api_key="${st.gatewayKey}",\n)\nreply = client.chat.completions.create(\n    model="auto",  # task router: best model + backups + fusion\n    messages=[{"role": "user", "content": "Explain task routing in two bullets"}],\n)\nprint(reply.choices[0].message.content)`;
    const benchHtml = S.bench
      ? `<div style="margin-top:8px">${S.bench.results
          .map(
            (r) => `<div class="bench-row ${r.pass ? "ok" : "fail"}"><span class="bench-ic ${r.pass ? "ok" : "bad"}">${r.pass ? ICONS.check : ICONS.x}</span><b>${esc(r.name)}</b><span class="mono muted" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.model || r.error || "")}</span><span class="muted tiny">${fmtMs(r.ms)}</span></div>`,
          )
          .join("")}</div>`
      : "";
    openDialog({
      size: "wide",
      title: "API & bench",
      desc: "Point any OpenAI-compatible client at this base URL. The unified key rotates across every provider key.",
      body: `${noticeHtml()}
        <div class="copy-field"><span class="tag">Base URL</span><code id="apiBase">${esc(base)}</code><button class="btn ghost sm" type="button" data-copy-target="apiBase">Copy</button></div>
        <div class="copy-field"><span class="tag">API key</span><code id="apiKeyFull">${esc(key)}</code><button class="btn ghost sm" type="button" data-copy-target="apiKeyFull">Copy</button></div>
        <div class="row" style="margin-bottom:10px">
          <button class="btn outline sm" type="button" data-act="toggle-key">${S.keyVisible ? "Hide key" : "Reveal key"}</button>
          <button class="btn ghost sm danger" type="button" data-act="regen-key">Regenerate key</button>
        </div>
        <pre class="code-block" id="curlChat">${esc(curlChat)}</pre>
        <div class="row" style="margin-bottom:10px"><button class="btn outline sm" type="button" data-copy-target="curlChat">Copy curl</button></div>
        <pre class="code-block" id="pyChat">${esc(pyChat)}</pre>
        <div class="row" style="margin-bottom:10px"><button class="btn outline sm" type="button" data-copy-target="pyChat">Copy Python</button></div>
        <div class="sep"></div>
        <div class="field"><span>Bench the router</span><span class="help">Sends three real requests through the chosen route: chat sanity, code generation, and a reasoning check.</span></div>
        <div class="row" style="margin-bottom:6px">
          <select id="benchModel" class="select" style="width:260px"><option value="auto">Active route (Auto)</option>${chats.map((m) => `<option value="${esc(m.key)}" ${m.key === S.benchModel ? "selected" : ""}>${esc(m.remoteId)} · ${esc(m.providerName)}</option>`).join("")}</select>
          <button class="btn primary sm" type="button" data-act="run-bench">Run bench</button>
        </div>
        ${benchHtml}
        <div class="sep"></div>
        <div class="field"><span>Endpoints</span></div>
        <div class="list-box">${(st.endpoints || [])
          .map((e) => `<div class="list-row"><span class="chip blue mono">${esc(e.method)}</span><span class="grow mono">${esc(e.path)}</span></div><div class="list-row"><span class="muted tiny">${esc(e.desc)}</span></div>`)
          .join("")}</div>`,
      footer: `<button class="btn ghost" type="button" data-dialog-close>Close</button>`,
    });
  }

  /* ---------- Images dialog (history) ---------- */

  function openImagesDialog() {
    S.dialog = { type: "images" };
    imagesDialogRender();
  }

  function imagesDialogRender() {
    const imgs = S.state?.images || [];
    const body = imgs.length
      ? `<div class="img-grid">${imgs
          .map(
            (im) => `<div class="img-card">
              <a href="${esc(im.url)}" target="_blank" rel="noopener noreferrer"><img src="${esc(im.url)}" alt="${esc(im.prompt || "Generated image")}" loading="lazy"></a>
              <div class="ic-body">
                <div class="ic-prompt" title="${esc(im.prompt || "")}">${esc(im.prompt || "")}</div>
                <div class="ic-meta">${esc(im.model || "")}${im.width ? ` · ${im.width}×${im.height}` : ""}</div>
              </div>
              <div class="ic-actions">
                <a class="mini-btn" href="${esc(im.url)}" download>Download</a>
                <a class="mini-btn" href="${esc(im.url)}" target="_blank" rel="noopener noreferrer">Open ↗</a>
                <button class="mini-btn" type="button" data-act="delete-image" data-img-id="${esc(im.id)}">Delete</button>
              </div>
            </div>`,
          )
          .join("")}</div>`
      : `<div class="empty-note">No images yet. Ask in chat: “Generate an image of a mountain lake at night.” Image generation runs through the task router (task IMAGE).</div>`;
    openDialog({ size: "wide", title: "Generated images", desc: "Images made through chat or the Image API are saved on this server.", body, footer: `<button class="btn ghost" type="button" data-dialog-close>Close</button>` });
  }

  /* ============================ Actions ============================ */

  async function withBtn(btn, fn) {
    if (btn) {
      btn.classList.add("loading");
      btn.disabled = true;
    }
    try {
      return await fn();
    } finally {
      if (btn) {
        btn.classList.remove("loading");
        btn.disabled = false;
      }
    }
  }

  async function setStrategy(strategy) {
    try {
      const data = await api("/api/settings", { method: "PUT", body: { strategy } });
      S.state = data.state;
      rerender();
    } catch (e) {
      toast(e.message, "err");
    }
  }

  async function setRouting(patch, okMessage = "") {
    try {
      const data = await api("/api/settings", { method: "PUT", body: patch });
      S.state = data.state;
      rerender();
      if (okMessage) toast(okMessage, "ok");
    } catch (e) {
      toast(e.message, "err");
      rerender();
    }
  }

  async function toggleProvider(id, enabled) {
    try {
      const data = await api(`/api/providers/${id}`, { method: "PATCH", body: { enabled } });
      S.state = data.state;
      rerender();
      toast(`${data.provider.name} ${enabled ? "enabled" : "disabled"}.`, "ok");
    } catch (e) {
      toast(e.message, "err");
      rerender();
    }
  }

  async function testProvider(id, btn) {
    const p = findProvider(id);
    await withBtn(btn, async () => {
      try {
        const data = await api(`/api/providers/${id}/test`, { method: "POST" });
        S.state = data.state;
        const r = data.result;
        if (r.ok) toast(`${p?.name || "Provider"}: ${r.warning || `test passed · ${r.count} models · ${fmtMs(r.ms)}`}`, "ok");
        else toast(`${p?.name || "Provider"} test failed: ${r.error}${r.hint ? ` ${r.hint}` : ""}`, "err");
        rerender();
        if (S.dialog?.type === "editProvider") editProviderDialogRender();
      } catch (e) {
        toast(e.message, "err");
      }
    });
  }

  async function deleteProvider(id) {
    const p = findProvider(id);
    if (!p) return;
    try {
      const data = await api(`/api/providers/${id}`, { method: "DELETE" });
      S.state = data.state;
      closeDialog();
      rerender();
      toast(`${p.name} deleted.`, "ok");
    } catch (e) {
      toast(e.message, "err");
    }
  }

  async function runTaskTests(btn) {
    if (S.testsRunning) return;
    S.testsRunning = true;
    renderTabs();
    const runBtn = btn || $("#runTestsBtn");
    await withBtn(runBtn, async () => {
      try {
        const data = await api("/api/ratings/run", { method: "POST" });
        S.state = data.state;
        const r = data.ratings;
        if (r.source === "decision") toast(`Task tests: ${r.marked}/${r.count} models marked by ${r.by}`, "ok");
        else toast(`Task tests used model names (${r.marked}/${r.count} marked)${r.error ? ` — decision model failed: ${r.error}` : ""}`, r.error ? "err" : "ok");
        rerender();
        if (S.dialog?.type === "auto") autoDialogRender();
        if (S.dialog?.type === "model") modelDialogRender();
      } catch (e) {
        toast(e.message, "err");
      } finally {
        S.testsRunning = false;
        renderTabs();
      }
    });
  }

  async function runBench(btn) {
    const model = $("#benchModel")?.value || "auto";
    S.benchModel = model;
    await withBtn(btn, async () => {
      try {
        const data = await api("/api/bench", { method: "POST", body: { model } });
        S.state = data.state;
        S.bench = data.bench;
        apiDialogRender();
        toast(`Bench: ${data.bench.passed}/${data.bench.total} passed`, data.bench.passed === data.bench.total ? "ok" : "err");
      } catch (e) {
        toast(e.message, "err");
      }
    });
  }

  /* ============================ Dropdowns (shadcn style) ============================ */

  const DD = { open: null, trigger: null, options: [], active: -1 };

  function closeDropdown({ focus = false } = {}) {
    const pop = $("#ddPopover");
    if (pop) pop.hidden = true;
    if (DD.trigger) {
      DD.trigger.setAttribute("aria-expanded", "false");
      DD.trigger.classList.remove("open");
      if (focus) DD.trigger.focus();
    }
    DD.open = null;
    DD.trigger = null;
    DD.options = [];
    DD.active = -1;
  }

  function syncDropdown(select) {
    const dd = select?.closest?.(".dd");
    if (!dd) return;
    const trigger = dd.querySelector(".dd-trigger");
    if (!trigger) return;
    const opt = select.options[select.selectedIndex] || select.options[0];
    const label = trigger.querySelector(".dd-label");
    if (label) label.textContent = opt ? opt.textContent : "";
    trigger.disabled = !!select.disabled;
  }

  function enhanceSelect(select) {
    if (!select || select.dataset.dd || select.closest(".dd")) return;
    select.dataset.dd = "1";
    const dd = document.createElement("span");
    dd.className = "dd";
    if (select.style.width) dd.style.width = select.style.width;
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "select dd-trigger" + (select.classList.contains("bare") ? " bare" : "") + (select.classList.contains("sm") ? " sm" : "");
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    if (select.getAttribute("aria-label")) trigger.setAttribute("aria-label", select.getAttribute("aria-label"));
    if (select.title) trigger.title = select.title;
    trigger.innerHTML = `<span class="dd-label"></span>${ICONS.chevron}`;
    select.parentNode.insertBefore(dd, select);
    dd.appendChild(select);
    dd.appendChild(trigger);
    select.classList.add("dd-native");
    select.tabIndex = -1;
    select.setAttribute("aria-hidden", "true");
    syncDropdown(select);
  }

  function enhanceSelects(root = document) {
    if (root.matches?.("select.select")) enhanceSelect(root);
    root.querySelectorAll?.("select.select").forEach(enhanceSelect);
  }

  function watchSelects() {
    enhanceSelects(document);
    const mo = new MutationObserver((muts) => {
      for (const m of muts) {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.matches?.("select.select")) enhanceSelect(n);
          else n.querySelectorAll?.("select.select").forEach(enhanceSelect);
        }
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }

  function openDropdown(trigger) {
    const dd = trigger.closest(".dd");
    const select = dd?.querySelector("select");
    if (!select || select.disabled) return;
    if (DD.trigger === trigger && DD.open) {
      closeDropdown();
      return;
    }
    closeDropdown();
    closeMenu();
    const pop = $("#ddPopover");
    if (!pop) return;
    DD.open = select;
    DD.trigger = trigger;
    DD.options = [...select.options];
    DD.active = Math.max(0, select.selectedIndex);
    pop.innerHTML = DD.options
      .map((o, i) => `<button class="dd-item${i === select.selectedIndex ? " selected" : ""}" type="button" role="option" aria-selected="${i === select.selectedIndex}" data-dd-index="${i}"><span>${esc(o.textContent)}</span>${i === select.selectedIndex ? ICONS.check : ""}</button>`)
      .join("");
    pop.hidden = false;
    trigger.classList.add("open");
    trigger.setAttribute("aria-expanded", "true");
    const r = trigger.getBoundingClientRect();
    pop.style.minWidth = Math.max(Math.round(r.width), 200) + "px";
    pop.style.maxWidth = Math.min(520, window.innerWidth - 16) + "px";
    const mw = pop.offsetWidth;
    const mh = pop.offsetHeight;
    pop.style.left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.left)) + "px";
    let top = r.bottom + 4;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 4);
    pop.style.top = top + "px";
    pop.querySelector(".dd-item.selected")?.scrollIntoView({ block: "nearest" });
  }

  function highlightDropdown(index) {
    const pop = $("#ddPopover");
    if (!pop || pop.hidden || !DD.options.length) return;
    const n = DD.options.length;
    DD.active = ((index % n) + n) % n;
    pop.querySelectorAll(".dd-item").forEach((el, i) => el.classList.toggle("hl", i === DD.active));
    pop.querySelector(`[data-dd-index="${DD.active}"]`)?.scrollIntoView({ block: "nearest" });
  }

  function pickDropdown(index) {
    const select = DD.open;
    const trigger = DD.trigger;
    if (!select) return closeDropdown();
    const opt = DD.options[index];
    if (opt) {
      select.value = opt.value;
      syncDropdown(select);
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    closeDropdown();
    trigger?.focus?.();
  }

  /* ============================ Event wiring ============================ */

  function autoGrow() {
    const ta = $("#chatInput");
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(160, Math.max(24, ta.scrollHeight)) + "px";
  }

  function wire() {
    // ---- Top bar and sidebar ----
    $("#copyKeyBtn").addEventListener("click", () => copyText(S.state?.gatewayKey || "", "Gateway API key copied"));
    $("#brandReveal").addEventListener("click", () => toggleSidebar(isMobile() ? undefined : false));
    $("#sidebarCollapseBtn").addEventListener("click", () => toggleSidebar(isMobile() ? false : true));
    $("#sbScrim").addEventListener("click", () => closeSidebarDrawer());
    $("#newChatBtn").addEventListener("click", () => newChat());
    $("#newProjectBtn").addEventListener("click", openNewProjectDialog);
    wireSidebarResizer();
    $("#projectList").addEventListener("click", (e) => {
      const menu = e.target.closest("[data-project-menu]");
      if (menu) {
        e.stopPropagation();
        openProjectMenu(menu, menu.dataset.projectMenu);
        return;
      }
      const cMenu = e.target.closest("[data-chat-menu]");
      if (cMenu) {
        e.stopPropagation();
        openChatMenu(cMenu, cMenu.dataset.chatMenu);
        return;
      }
      const open = e.target.closest("[data-open-chat]");
      if (open) {
        openChat(open.dataset.openChat);
        return;
      }
      const tog = e.target.closest("[data-project-toggle]");
      if (tog) {
        const id = tog.dataset.projectToggle;
        if (S.openProjects.has(id)) S.openProjects.delete(id);
        else S.openProjects.add(id);
        renderSidebar();
      }
    });
    $("#chatList").addEventListener("click", (e) => {
      const cMenu = e.target.closest("[data-chat-menu]");
      if (cMenu) {
        e.stopPropagation();
        openChatMenu(cMenu, cMenu.dataset.chatMenu);
        return;
      }
      const open = e.target.closest("[data-open-chat]");
      if (open) openChat(open.dataset.openChat);
    });
    $$(".sb-link").forEach((b) => b.addEventListener("click", () => showPage(b.dataset.page)));
    $("#cdMenu").addEventListener("click", (e) => {
      const item = e.target.closest("[data-cd-index]");
      const m = $("#cdMenu");
      if (!item || !m?._items) return;
      const it = m._items[Number(item.dataset.cdIndex)];
      closeMenu();
      it?.action?.();
    });
    document.addEventListener("pointerdown", (e) => {
      if (e.target.closest("#cdMenu") || e.target.closest("[data-chat-menu], [data-project-menu], #togglePanelBtn, #composerPlusBtn")) return;
      closeMenu();
    });
    $("#refreshMediaBtn").addEventListener("click", loadMedia);
    $("#pageMedia").addEventListener("click", async (e) => {
      const prevBtn = e.target.closest("[data-storage-preview]");
      if (prevBtn) {
        const item = (S.mediaGiven || []).find((m) => m.id === prevBtn.dataset.storagePreview);
        if (item) openStoragePreview(item);
        return;
      }
      const copyBtn = e.target.closest("[data-storage-copy]");
      if (copyBtn) {
        const item = (S.mediaGiven || []).find((m) => m.id === copyBtn.dataset.storageCopy);
        if (item) copyText(item.content || item.prompt || item.url || "", "Copied from Storage");
        return;
      }
      const reuseBtn = e.target.closest("[data-storage-reuse]");
      if (reuseBtn) {
        const item = (S.mediaGiven || []).find((m) => m.id === reuseBtn.dataset.storageReuse);
        if (item) {
          S.leftSection = "chat";
          renderLeftNav();
          renderSidebar();
          const ta = $("#chatInput");
          if (ta) {
            ta.value = item.content || item.prompt || "";
            autoGrow();
            ta.focus();
          }
        }
        return;
      }
      const chatBtn = e.target.closest("[data-storage-chat]");
      if (chatBtn) {
        openChat(chatBtn.dataset.storageChat);
        return;
      }
      const del = e.target.closest("[data-media-del]");
      if (!del) return;
      const idxColon = String(del.dataset.mediaDel).indexOf(":");
      const kind = String(del.dataset.mediaDel).slice(0, idxColon);
      const id = String(del.dataset.mediaDel).slice(idxColon + 1);
      try {
        if (kind === "img") {
          const data = await api(`/api/images/${encodeURIComponent(id)}`, { method: "DELETE" });
          S.state = data.state;
          rerender();
        } else {
          const data = await api(`/api/storage/${encodeURIComponent(id)}`, { method: "DELETE" });
          S.mediaGiven = data.given || (S.mediaGiven || []).filter((m) => m.id !== id);
        }
        renderMedia();
        toast("Removed from Storage.", "ok");
      } catch (err) {
        toast(err.message, "err");
      }
    });

    // ---- Connectors (Workspace & 3P) page wiring ----
    $("#refreshConnectorsBtn")?.addEventListener("click", () => {
      if (S.connectors.googleToken) {
        loadDriveFiles();
        loadGmailMessages();
      }
      loadGitHubRepos();
      toast("Connectors refreshed", "ok");
    });

    $("#pageConnectors")?.addEventListener("click", (e) => {
      const gIn = e.target.closest("[data-act='google-signin']");
      if (gIn) { handleGoogleSignIn(); return; }

      const gOut = e.target.closest("[data-act='google-signout']");
      if (gOut) { handleGoogleSignOut(); return; }

      const tabBtn = e.target.closest("[data-conn-tab]");
      if (tabBtn) {
        const [conn, tab] = String(tabBtn.dataset.connTab).split(":");
        if (conn && tab && S.connectors.tab[conn]) {
          S.connectors.tab[conn] = tab;
          renderConnectors();
        }
        return;
      }

      if (e.target.closest("[data-act='drive-search']")) {
        const q = $("#driveSearchInput")?.value.trim() || "";
        S.connectors.driveQuery = q;
        loadDriveFiles(q);
        return;
      }

      if (e.target.closest("[data-act='drive-upload-open']")) {
        promptUploadDriveFile();
        return;
      }

      if (e.target.closest("[data-act='gmail-search']")) {
        const q = $("#gmailSearchInput")?.value.trim() || "";
        S.connectors.gmailQuery = q;
        loadGmailMessages(q);
        return;
      }

      if (e.target.closest("[data-act='gmail-compose-open']")) {
        promptComposeGmailDraft();
        return;
      }

      if (e.target.closest("[data-act='github-search']")) {
        const q = $("#githubSearchInput")?.value.trim() || "";
        S.connectors.githubQuery = q;
        loadGitHubRepos(q);
        return;
      }

      if (e.target.closest("[data-act='github-token-save']")) {
        const tok = $("#ghTokenInput")?.value.trim() || "";
        S.connectors.githubToken = tok;
        toast(tok ? "GitHub token saved for current session." : "GitHub token cleared.", "ok");
        loadGitHubRepos();
        return;
      }
    });

    // ---- Custom dropdowns (shadcn style) ----
    document.addEventListener("click", (e) => {
      const item = e.target.closest("#ddPopover .dd-item");
      if (item) {
        pickDropdown(Number(item.dataset.ddIndex));
        return;
      }
      const trig = e.target.closest(".dd-trigger");
      if (trig) {
        e.preventDefault();
        e.stopPropagation();
        openDropdown(trig);
      }
    });
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (e.target.closest(".dd") || e.target.closest("#ddPopover")) return;
        if (DD.open) closeDropdown();
        if (S.slashOpen && !e.target.closest("#slashMenu") && !e.target.closest("#chatInput")) closeSlashMenu();
      },
      true,
    );
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
        return;
      }
      if (DD.open) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          e.stopImmediatePropagation();
          highlightDropdown(DD.active + 1);
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          e.stopImmediatePropagation();
          highlightDropdown(DD.active - 1);
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopImmediatePropagation();
          pickDropdown(DD.active);
          return;
        }
        if (e.key === "Escape" || e.key === "Tab") {
          e.preventDefault();
          e.stopImmediatePropagation();
          closeDropdown();
          return;
        }
      }
      const trig = e.target.closest?.(".dd-trigger");
      if (trig && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        openDropdown(trig);
        highlightDropdown(DD.active);
      }
    });

    // ---- Left panel: providers ----
    $("#addProviderBtn").addEventListener("click", () => {
      ADD_STATE.mode = "provider";
      ADD_STATE.error = "";
      openAddProvider();
    });
    $("#modeAuto").addEventListener("click", () => {
      if (!fusionModeOn(S.state)) openAutoDialog();
      else setRouting({ strategy: "auto", auto: { fusion: false } }, "Decision mode on: one best model for the task, with backups.");
    });
    $("#modeFusion").addEventListener("click", () => {
      if (fusionModeOn(S.state)) openFusionDialog();
      else setRouting({ strategy: "auto", auto: { fusion: true } }, "Fusion mode on: models draft in parallel, the decision model checks and answers.");
    });
    $("#taskFocusSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-task-focus]");
      if (!b) return;
      const f = TASK_FOCUS.find((x) => x.id === b.dataset.taskFocus);
      setRouting({ auto: { task: b.dataset.taskFocus } }, `Auto task focus: ${f ? f.label : b.dataset.taskFocus}.`);
    });
    $("#planBar").addEventListener("click", openAutoDialog);
    $("#rotationToggle").addEventListener("change", async (e) => {
      try {
        const data = await api("/api/settings", { method: "PUT", body: { continuousRotation: e.target.checked } });
        S.state = data.state;
        rerender();
      } catch (err) {
        toast(err.message, "err");
        rerender();
      }
    });
    $("#providerList").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-p-act]");
      if (!btn) return;
      const id = btn.dataset.pId;
      const act = btn.dataset.pAct;
      if (act === "edit") openEditProvider(id);
      else if (act === "models") openModelsDialog(id);
      else if (act === "test") testProvider(id, btn);
      else if (act === "delete") {
        const p = findProvider(id);
        if (p) {
          openConfirmDialog({
            title: "Delete provider",
            desc: `Delete provider "${p.name}"? Its keys and models are removed from FusionRelay.`,
            confirmLabel: "Delete provider",
            onConfirm: () => deleteProvider(id),
          });
        }
      }
    });
    $("#providerList").addEventListener("change", (e) => {
      const cb = e.target.closest("[data-toggle-provider]");
      if (cb) toggleProvider(cb.dataset.toggleProvider, cb.checked);
    });

    // ---- Left panel: tabs ----
    $$("[data-left-tab]").forEach((b) =>
      b.addEventListener("click", () => {
        S.leftTab = b.dataset.leftTab;
        savePrefs();
        renderTabs();
      }),
    );
    $("#tabsTools").addEventListener("click", (e) => {
      if (e.target.closest("#clearLogsBtn")) {
        api("/api/logs/clear", { method: "POST" })
          .then((data) => {
            S.state = data.state;
            S.openLogs.clear();
            renderTabs();
          })
          .catch((err) => toast(err.message, "err"));
      } else if (e.target.closest("#runTestsBtn")) {
        runTaskTests($("#runTestsBtn"));
      }
    });
    $("#leftTabBody").addEventListener("click", (e) => {
      const filterBtn = e.target.closest("[data-model-filter]");
      if (filterBtn) {
        S.modelFilter = filterBtn.dataset.modelFilter;
        savePrefs();
        renderTabs();
        return;
      }
      const modelRow = e.target.closest("[data-model-key]");
      if (modelRow) {
        openModelDialog(modelRow.dataset.modelKey);
        return;
      }
      const logRow = e.target.closest("[data-log]");
      if (logRow) {
        const id = logRow.dataset.log;
        if (S.openLogs.has(id)) S.openLogs.delete(id);
        else S.openLogs.add(id);
        renderTabs();
      }
    });

    const installSkillBtn = $("#installSkillBtn");
    if (installSkillBtn) installSkillBtn.addEventListener("click", () => openInstallSkillDialog());
    const skillListEl = $("#skillList");
    if (skillListEl)
      skillListEl.addEventListener("click", async (e) => {
        const toggle = e.target.closest("[data-skill-toggle]");
        if (toggle) {
          const id = toggle.dataset.skillToggle;
          const sk = (S.state?.skills || []).find((s) => s.id === id);
          if (!sk) return;
          try {
            const data = await api(`/api/skills/${encodeURIComponent(id)}`, { method: "PATCH", body: { enabled: !sk.enabled } });
            S.state = data.state;
            rerender();
            toast(`${sk.displayName || sk.name} ${sk.enabled ? "disabled" : "enabled"}.`, "ok");
          } catch (err) {
            toast(err.message, "err");
          }
          return;
        }
        const open = e.target.closest("[data-skill-open]");
        if (open) {
          const id = open.dataset.skillOpen;
          const sk = (S.state?.skills || []).find((s) => s.id === id);
          if (!sk) return;
          const secs = sk.sections || {};
          const secHtml = SKILL_SECTION_LABELS
            .filter(([k]) => Boolean(secs[k]))
            .map(([k, lbl]) => `<div class="skill-sec-block"><div class="skill-sec-title"><span>${esc(lbl)}</span></div><pre class="skill-sec-body">${esc(secs[k])}</pre></div>`)
            .join("");
          const tagsHtml = Array.isArray(sk.tags) && sk.tags.length
            ? `<div class="skill-sections-pills" style="margin-bottom:10px">${sk.tags.map((t) => `<span class="skill-sec-pill">${esc(t)}</span>`).join("")}</div>`
            : "";
          openDialog({
            size: "wide",
            title: sk.displayName || sk.name,
            desc: sk.description || "",
            body: `${tagsHtml}${secHtml ? `<div class="skill-sec-list">${secHtml}</div>` : ""}<details class="work-fold"><summary><span>Raw SKILL.md</span><span class="fold-caret" aria-hidden="true">^</span></summary><pre class="skill-content">${esc(sk.content || "")}</pre></details>`,
            footer: `<button class="btn ghost" type="button" data-dialog-close>Close</button>`,
          });
          return;
        }
        const del = e.target.closest("[data-skill-del]");
        if (del) {
          const id = del.dataset.skillDel;
          const sk = (S.state?.skills || []).find((s) => s.id === id);
          if (!sk) return;
          openDialog({
            title: "Remove skill",
            desc: `Remove "${sk.displayName || sk.name}" from your skills?`,
            footer: `<button class="btn ghost" type="button" data-dialog-close>Cancel</button><button class="btn danger" type="button" data-act="skill-delete" data-skill-id="${esc(sk.id)}">Remove</button>`,
          });
        }
      });

    // ---- Right panel: toolbar + composer ----
    $("#modelSelect").addEventListener("change", (e) => {
      S.model = e.target.value;
      savePrefs();
    });
    const agentSel = $("#agentSelect");
    const permSel = $("#permSelect");
    if (agentSel) {
      agentSel.innerHTML = AGENTS.map((a) => `<option value="${esc(a.id)}"${a.id === S.agent ? " selected" : ""}>${esc(a.label)}</option>`).join("");
      agentSel.value = S.agent;
      syncDropdown(agentSel);
      agentSel.addEventListener("change", (e) => {
        S.agent = e.target.value;
        savePrefs();
        renderChatModeUi();
      });
    }
    if (permSel) {
      permSel.innerHTML = PERMISSIONS.map((p) => `<option value="${esc(p.id)}"${p.id === S.permission ? " selected" : ""}>${esc(p.label)}</option>`).join("");
      permSel.value = S.permission;
      syncDropdown(permSel);
      permSel.addEventListener("change", (e) => {
        S.permission = e.target.value;
        savePrefs();
        renderChatModeUi();
      });
    }
    const imageFileInput = $("#imageFileInput");
    if (imageFileInput) {
      imageFileInput.addEventListener("change", async (e) => {
        const prompt = S.pendingAnalyzePrompt || "";
        S.pendingAnalyzePrompt = "";
        await addFilesToComposer(e.target.files, prompt);
        e.target.value = "";
      });
    }
    const docFileInput = $("#docFileInput");
    if (docFileInput) {
      docFileInput.addEventListener("change", async (e) => {
        const prompt = S.pendingAnalyzePrompt || "";
        S.pendingAnalyzePrompt = "";
        await addFilesToComposer(e.target.files, prompt);
        e.target.value = "";
      });
    }
    const attsBox = $("#composerAttachments");
    if (attsBox) {
      attsBox.addEventListener("click", (e) => {
        if (e.target.closest("[data-media-rm]")) {
          S.mediaMode = "";
          renderComposerAttachments();
          return;
        }
        const rm = e.target.closest("[data-att-rm]");
        if (!rm) return;
        S.attachments = S.attachments.filter((a) => a.id !== rm.dataset.attRm);
        renderComposerAttachments();
      });
    }
    const composerForm = $("#chatForm");
    if (composerForm) {
      composerForm.addEventListener("dragover", (e) => {
        e.preventDefault();
        composerForm.classList.add("drag-over");
      });
      composerForm.addEventListener("dragleave", (e) => {
        if (!composerForm.contains(e.relatedTarget)) composerForm.classList.remove("drag-over");
      });
      composerForm.addEventListener("drop", async (e) => {
        e.preventDefault();
        composerForm.classList.remove("drag-over");
        if (e.dataTransfer?.files?.length) await addFilesToComposer(e.dataTransfer.files);
      });
    }
    $("#chatInput")?.addEventListener("paste", async (e) => {
      const items = Array.from(e.clipboardData?.items || []);
      const files = items.filter((it) => it.kind === "file").map((it) => it.getAsFile()).filter(Boolean);
      if (files.length) {
        e.preventDefault();
        await addFilesToComposer(files);
      }
    });
    $("#togglePanelBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      openPanelMenu(e.currentTarget);
    });
    for (const sel of ["#webSearchBtn", "#webSearchTopBtn"]) { const b = $(sel); if (b) b.addEventListener("click", () => toggleWebSearch()); }
    $("#composerPlusBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      openComposerMenu(e.currentTarget);
    });
    const slashMenu = $("#slashMenu");
    if (slashMenu) {
      slashMenu.addEventListener("click", (e) => {
        const item = e.target.closest("[data-slash]");
        if (!item) return;
        slashIndex = Array.from(slashMenu.querySelectorAll(".slash-item")).indexOf(item);
        if (slashIndex < 0) slashIndex = 0;
        applySlashSelection();
      });
    }
    $("#clearChatBtn").addEventListener("click", async () => {
      if (isActiveChatBusy()) {
        stopChatRun();
        return;
      }
      const doClear = async () => {
        S.messages = [];
        S.attachments = [];
        renderComposerAttachments();
        resetChatView();
        renderPanel();
        renderChatThread();
        if (S.chatId) await persistCurrentChat();
      };
      if (S.messages.length) {
        openConfirmDialog({
          title: "Clear chat",
          desc: "Clear all messages in this chat?",
          confirmLabel: "Clear chat",
          onConfirm: doClear,
        });
        return;
      }
      await doClear();
    });
    const ta = $("#chatInput");
    ta.addEventListener("input", (e) => { autoGrow(); updateSlashMenu(ta); });
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && S.slashOpen) { closeSlashMenu(); return; }
      if (e.key === "Escape" && isActiveChatBusy()) {
        e.preventDefault();
        stopChatRun();
        return;
      }
      if (S.slashOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        moveSlashSelection(e.key === "ArrowDown" ? 1 : -1);
        return;
      }
      if (S.slashOpen && (e.key === "Enter" || e.key === "Tab")) {
        if (applySlashSelection()) { e.preventDefault(); return; }
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (isActiveChatBusy()) stopChatRun();
        else sendChat();
      }
    });
    $("#chatForm").addEventListener("submit", (e) => {
      e.preventDefault();
      if (isActiveChatBusy()) stopChatRun();
      else sendChat();
    });

    // ---- Chat thread interactions ----
    $("#chatThread").addEventListener("click", async (e) => {
      const promptBtn = e.target.closest("[data-prompt]");
      if (promptBtn) {
        sendChat(promptBtn.dataset.prompt);
        return;
      }
      const optBtn = e.target.closest("[data-opt-pick]");
      if (optBtn) {
        const pick = optBtn.dataset.optPick || "";
        const m = S.messages.find((x) => x.id === optBtn.dataset.optMsg);
        const mediaIntent = m?.events?.options?.mediaIntent || m?.meta?.mediaAsk || "";
        if (pick === "Open API settings") {
          S.leftSection = "api";
          rerender();
          return;
        }
        if (pick === "Switch to Ask mode and run") {
          S.permission = "ask";
          const ps = $("#permSelect");
          if (ps) ps.value = "ask";
          syncCustomSelect(ps);
          sendChat("Proceed using ask mode.");
          return;
        }
        if (/^Yes, generate (image|audio|video)$/i.test(pick)) {
          const kind = pick.split(" ").pop().toLowerCase();
          const prevUser = [...S.messages].reverse().find((x) => x.role === "user");
          sendChat(prevUser?.content || pick, { mediaMode: kind, confirmMedia: true });
          return;
        }
        if (pick === "Answer with text instead") {
          const prevUser = [...S.messages].reverse().find((x) => x.role === "user");
          sendChat(`${prevUser?.content || ""} (answer in text only, do not generate ${mediaIntent || "media"})`, { confirmMedia: false });
          return;
        }
        sendChat(pick);
        return;
      }
      const permBtn = e.target.closest("[data-perm-act]");
      if (permBtn) {
        const act = permBtn.dataset.permAct;
        const m = S.messages.find((x) => x.id === permBtn.dataset.permMsg);
        const perm = m?.pendingApproval || m?.meta?.pendingApproval || m?.events?.pendingApproval;
        if (!perm || !m) return;
        perm.resolved = act;
        renderChatThread();
        if (act === "deny") {
          toast("Action cancelled.", "ok");
          return;
        }
        try {
          const res = await api("/api/agent/tool", {
            method: "POST",
            body: { tool: perm.tool, args: perm.args, reason: perm.reason },
          });
          toast(res.summary || "Tool executed.", "ok");
          sendChat(`Tool ${perm.tool} finished (${res.ok ? "ok" : "error"}):\n${String(res.output || "").slice(0, 1200)}\nSummarize the result.`);
        } catch (err) {
          toast(err.message || "Tool failed.", "err");
        }
        return;
      }
      const draftBtn = e.target.closest("[data-draft]");
      if (draftBtn) {
        const msgId = draftBtn.dataset.msg;
        const idx = Number(draftBtn.dataset.draft);
        if (idx < 0 || S.openDrafts[msgId] === idx) delete S.openDrafts[msgId];
        else S.openDrafts[msgId] = idx;
        renderChatThread();
        return;
      }
      const copyMsg = e.target.closest("[data-copy-msg]");
      if (copyMsg) {
        const m = S.messages.find((x) => x.id === copyMsg.dataset.copyMsg);
        if (m) copyText(m.content, "Answer copied");
        return;
      }
      const toggleTrace = e.target.closest("[data-toggle-trace]");
      if (toggleTrace) {
        const id = "trace:" + toggleTrace.dataset.toggleTrace;
        if (S.openLogs.has(id)) S.openLogs.delete(id);
        else S.openLogs.add(id);
        renderChatThread();
        return;
      }
      const copyTrace = e.target.closest("[data-copy-trace]");
      if (copyTrace) {
        const m = S.messages.find((x) => x.id === copyTrace.dataset.copyTrace);
        const text = (m?.meta?.trace || []).map((t) => `${t.provider || ""}/${t.model || ""} ${t.status || ""} ${t.ms || ""}ms`).join("\n");
        copyText(text, "Trace copied");
        return;
      }
      const retry = e.target.closest("[data-retry-msg]");
      if (retry) {
        const m = S.messages.find((x) => x.id === retry.dataset.retryMsg);
        const i = S.messages.indexOf(m);
        if (i < 0) return;
        let userText = "";
        for (let j = i - 1; j >= 0; j--) {
          if (S.messages[j].role === "user") {
            userText = S.messages[j].content;
            break;
          }
        }
        if (!userText) return;
        S.messages = S.messages.slice(0, i);
        await persistCurrentChat();
        renderChatThread();
        sendChat(userText);
        return;
      }
      const storeCode = e.target.closest(".code-store");
      if (storeCode && !storeCode.hasAttribute("data-store-art")) {
        const pre = storeCode.closest("pre");
        const code = pre?.querySelector("code")?.innerText || "";
        const lang = pre?.querySelector(".code-head > span")?.textContent?.trim() || "code";
        const msgEl = storeCode.closest(".msg.assistant");
        const msgId = msgEl?.id?.replace(/^msg-/, "") || "";
        await storeStorageItem({ kind: lang === "html" || lang === "svg" ? lang : "code", title: `${lang} snippet`, lang, content: code, msgId }, storeCode);
        return;
      }
      const copyCode = e.target.closest(".code-copy");
      if (copyCode) {
        const pre = copyCode.closest("pre");
        const code = pre?.querySelector("code")?.innerText || "";
        copyText(code, "Code copied");
        return;
      }
      const storeArt = e.target.closest("[data-store-art]");
      if (storeArt) {
        e.stopPropagation();
        const m = S.messages.find((x) => x.id === storeArt.dataset.msg);
        const art = m ? extractArtifacts(m).list[Number(storeArt.dataset.storeArt)] : null;
        if (art) {
          await storeStorageItem(
            {
              kind: art.kind || "code",
              title: art.title || art.fileName || "Preview",
              lang: art.lang || art.kind || "html",
              content: art.code ?? "",
              url: art.url || "",
              msgId: m?.id || "",
            },
            storeArt,
          );
        }
        return;
      }
      const copyArt = e.target.closest("[data-copy-art]");
      if (copyArt) {
        e.stopPropagation();
        const m = S.messages.find((x) => x.id === copyArt.dataset.msg);
        const art = m ? extractArtifacts(m).list[Number(copyArt.dataset.copyArt)] : null;
        if (art?.code != null) copyText(art.code, "Code copied");
        return;
      }
      const showCode = e.target.closest("[data-toggle-artifact-code]");
      if (showCode) {
        e.stopPropagation();
        const card = showCode.closest(".artifact-card");
        const pre = card?.querySelector(".artifact-code");
        if (pre) {
          pre.toggleAttribute("hidden");
          showCode.textContent = pre.hasAttribute("hidden") ? "Show code" : "Hide code";
        }
        return;
      }
      const openArt = e.target.closest("[data-open-artifact]");
      if (openArt) {
        openCanvas(openArt.dataset.msg, Number(openArt.dataset.openArtifact));
      }
    });
    $("#chatThread").addEventListener(
      "toggle",
      (e) => {
        const d = e.target;
        if (!(d instanceof HTMLDetailsElement) || !d.dataset.workId) return;
        if (d.open) S.openWork.add(d.dataset.workId);
        else S.openWork.delete(d.dataset.workId);
      },
      true,
    );

    // ---- Preview panel: drag the left edge to resize (Gemini-style side panel) ----
    wireCanvasResizer();
    $("#canvasPanel").addEventListener(
      "toggle",
      (e) => {
        const d = e.target;
        if (!(d instanceof HTMLDetailsElement) || !d.dataset.taskRes) return;
        if (d.open) S.tasks.openResult.add(d.dataset.taskRes);
        else S.tasks.openResult.delete(d.dataset.taskRes);
      },
      true,
    );
    $("#canvasPanel").addEventListener("click", (e) => {
      if (e.target.closest("[data-panel-close]")) {
        closePanel();
        renderPanel();
        return;
      }
      const panelTab = e.target.closest("[data-panel-tab]");
      if (panelTab) {
        openPanel(panelTab.dataset.panelTab);
        return;
      }
      if (e.target.closest("[data-canvas-close]")) {
        closePanel();
        renderPanel();
        return;
      }
      if (e.target.closest("[data-canvas-undo]")) {
        stepCanvasHistory(-1);
        return;
      }
      if (e.target.closest("[data-canvas-redo]")) {
        stepCanvasHistory(1);
        return;
      }
      if (e.target.closest("#termStopBtn")) {
        S.term.abort?.abort();
        return;
      }
      if (e.target.closest("#termClearBtn")) {
        S.term.lines = [];
        renderPanel();
        setTimeout(() => $("#termInput")?.focus(), 30);
        return;
      }
      if (e.target.closest("#browserReloadBtn")) {
        const f = $("#browserFrame");
        if (f) f.src = f.src;
        return;
      }
      const bGo = e.target.closest("[data-browser-go]");
      if (bGo) {
        S.browser.url = bGo.dataset.browserGo || "";
        S.panelOpen = true;
        S.panelTab = "browser";
        applyCanvasLayout();
        renderPanel();
        return;
      }
      const fileDir = e.target.closest("[data-file-dir]");
      if (fileDir) {
        loadFiles(fileDir.dataset.fileDir || "");
        return;
      }
      const fileOpen = e.target.closest("[data-file-open]");
      if (fileOpen) {
        openFile(fileOpen.dataset.fileOpen);
        return;
      }
      if (e.target.closest("#fileSaveBtn")) {
        saveOpenFile();
        return;
      }
      const taskActBtn = e.target.closest("[data-task-act]");
      if (taskActBtn) {
        taskAction(taskActBtn.dataset.taskId, taskActBtn.dataset.taskAct);
        return;
      }
      if (e.target.closest("#taskPauseBtn")) {
        toggleTasksQueue();
        return;
      }
      const memDel = e.target.closest("[data-mem-del]");
      if (memDel) {
        deleteMemoryItem(memDel.dataset.memDel);
        return;
      }
      if (e.target.closest("#memClearBtn")) {
        api("/api/memory/clear", { method: "POST" }).then(() => loadMemory()).catch(() => {});
        return;
      }
      const modeBtn = e.target.closest("[data-canvas-mode]");
      if (modeBtn) {
        S.canvas.mode = modeBtn.dataset.canvasMode;
        renderPanel();
        return;
      }
      const artBtn = e.target.closest("[data-canvas-art]");
      if (artBtn) {
        S.canvas.idx = Number(artBtn.dataset.canvasArt);
        S.canvas.mode = "preview";
        renderPanel();
        return;
      }
      const canvasStore = e.target.closest("[data-canvas-store]");
      if (canvasStore) {
        const cur = currentCanvasArtifact();
        if (!cur) return;
        const { m, art } = cur;
        storeStorageItem(
          {
            kind: art.kind || "code",
            title: art.title || art.fileName || "Preview",
            lang: art.lang || art.kind || "html",
            content: art.code ?? "",
            url: art.url || "",
            msgId: m?.id === "__storage__" ? "" : m?.id || "",
          },
          canvasStore,
        );
        return;
      }
      const copyBtn = e.target.closest("[data-canvas-copy]");
      if (copyBtn) {
        const cur = currentCanvasArtifact();
        if (!cur) return;
        const { art } = cur;
        if (art.code != null) copyText(art.code, "Code copied");
        else if (art.url) copyText(/^https?:\/\//i.test(art.url) ? art.url : location.origin + art.url, "Link copied");
        else copyText(art.title || art.fileName || "", "Copied");
        return;
      }
      const storeCode = e.target.closest(".code-store");
      if (storeCode) {
        const code = storeCode.closest("pre")?.querySelector("code")?.innerText || "";
        const lang = storeCode.closest("pre")?.querySelector(".code-head > span")?.textContent?.trim() || "code";
        storeStorageItem({ kind: lang === "html" || lang === "svg" ? lang : "code", title: `${lang} snippet`, lang, content: code }, storeCode);
        return;
      }
      const copyCode = e.target.closest(".code-copy");
      if (copyCode) {
        const code = copyCode.closest("pre")?.querySelector("code")?.innerText || "";
        copyText(code, "Code copied");
      }
    });
    $("#canvasPanel").addEventListener(
      "toggle",
      (e) => {
        const d = e.target;
        if (d.matches?.("details[data-task-res]")) {
          const id = d.dataset.taskRes;
          if (d.open) S.tasks.openResult.add(id);
          else S.tasks.openResult.delete(id);
        }
      },
      true,
    );
    $("#canvasPanel").addEventListener("submit", (e) => {
      const form = e.target;
      if (form.id === "taskForm") {
        e.preventDefault();
        const inp = $("#taskInput");
        const web = !!$("#taskWebChk")?.checked;
        const prompt = inp?.value || "";
        if (inp) inp.value = "";
        createBackgroundTask(prompt, web);
        return;
      }
      if (form.id === "memForm") {
        e.preventDefault();
        const inp = $("#memInput");
        const val = inp?.value || "";
        if (inp) inp.value = "";
        addMemoryItem(val);
        return;
      }
      if (form.id === "termForm") {
        e.preventDefault();
        const inp = $("#termInput");
        const cmd = inp?.value || "";
        if (inp) inp.value = "";
        runTerminal(cmd);
        return;
      }
      if (form.id === "browserForm") {
        e.preventDefault();
        const url = normalizeBrowserUrl($("#browserUrl")?.value || "");
        if (!url) return;
        if (!/^https?:\/\//i.test(url)) {
          toast("Use an http or https link.", "err");
          return;
        }
        S.browser.url = url;
        renderPanel();
      }
    });
    $("#canvasPanel").addEventListener("input", (e) => {
      if (e.target.id === "fileEditor" && S.files.open) {
        S.files.open.dirty = true;
        const btn = $("#fileSaveBtn");
        if (btn) btn.disabled = false;
      }
    });
    $("#canvasPanel").addEventListener("keydown", (e) => {
      if (e.target.id !== "termInput") return;
      const h = S.term.hist;
      if (!h.length) return;
      if (e.key === "ArrowUp") {
        e.preventDefault();
        S.term.hi = Math.max(0, Math.min(h.length - 1, (S.term.hi ?? h.length) - 1));
        e.target.value = h[S.term.hi] || "";
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        S.term.hi = Math.min(h.length, (S.term.hi ?? h.length) + 1);
        e.target.value = S.term.hi >= h.length ? "" : h[S.term.hi] || "";
      }
    });

    // ---- Dialogs: delegated events ----
    $("#modalRoot").addEventListener("click", (e) => {
      if (e.target.closest("[data-dialog-close]")) {
        closeDialog();
        return;
      }
      if (e.target.matches("[data-dialog-overlay]")) {
        closeDialog();
        return;
      }
      const tab = e.target.closest("[data-ap-tab]");
      if (tab) {
        ADD_STATE.mode = tab.dataset.apTab === "custom" ? "custom" : "provider";
        ADD_STATE.error = "";
        addProviderDialogRender();
        return;
      }
      const copyBtn = e.target.closest("[data-copy-target]");
      if (copyBtn) {
        const el = document.getElementById(copyBtn.dataset.copyTarget);
        copyText(el?.textContent || "", "Copied");
        return;
      }
      const actBtn = e.target.closest("[data-act]");
      if (!actBtn) return;
      const act = actBtn.dataset.act;
      handleDialogAction(act, actBtn);
    });
    $("#modalRoot").addEventListener("change", (e) => {
      const t = e.target;
      if (t.id === "apPreset") {
        ADD_STATE.presetType = t.value;
        addProviderDialogRender();
        return;
      }
      const d = S.dialog;
      if (!d) return;
      if (t.dataset.act === "toggle-key" && d.type === "editProvider") {
        api(`/api/providers/${d.id}/keys/${t.dataset.keyId}`, { method: "PATCH", body: { enabled: t.checked } })
          .then((data) => {
            S.state = data.state;
            rerender();
            editProviderDialogRender();
          })
          .catch((err) => toast(err.message, "err"));
      } else if (t.dataset.act === "model-flag") {
        applyModelFlag(t.dataset.key, t.dataset.field, t.checked);
      }
    });
    $("#modalRoot").addEventListener("input", (e) => {
      const t = e.target;
      if (t.id === "apAccountId") {
        const acct = t.value.trim().replace(/[^a-zA-Z0-9_-]/g, "") || "YOUR_ACCOUNT_ID";
        const baseEl = $("#apBase");
        if (baseEl) baseEl.value = `https://api.cloudflare.com/client/v4/accounts/${acct}/ai/v1`;
      } else if (t.id === "epAccountId") {
        const acct = t.value.trim().replace(/[^a-zA-Z0-9_-]/g, "") || "YOUR_ACCOUNT_ID";
        const baseEl = $("#epBase");
        if (baseEl) baseEl.value = `https://api.cloudflare.com/client/v4/accounts/${acct}/ai/v1`;
      }
    });
    $("#modalRoot").addEventListener("submit", (e) => {
      if (e.target.id === "addProviderForm") e.preventDefault();
    });

    // ---- Global keys ----
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (DD.open) {
        closeDropdown();
        return;
      }
      if (!$("#cdMenu")?.hidden) {
        closeMenu();
        return;
      }
      if (S.dialog) {
        closeDialog();
        return;
      }
      if (S.panelOpen) {
        closePanel();
        renderPanel();
      }
    });
  }

  function wireCanvasResizer() {
    const grip = $("#canvasResizer");
    const rp = $("#rightPanel");
    if (!grip || !rp) return;
    const clampWidth = (w) => Math.min(Math.max(w, CANVAS_MIN), Math.max(CANVAS_MIN, rp.clientWidth - CHAT_MIN));
    const setWidth = (w) => {
      S.canvasW = Math.round(clampWidth(w));
      applyCanvasLayout();
    };
    grip.addEventListener("dblclick", () => {
      S.canvasW = 0;
      applyCanvasLayout();
      savePrefs();
    });
    grip.addEventListener("pointerdown", (e) => {
      if (e.button != null && e.button !== 0) return;
      e.preventDefault();
      const startX = e.clientX;
      const panel = $("#canvasPanel");
      const startW = panel ? panel.getBoundingClientRect().width : 0;
      grip.classList.add("dragging");
      document.body.classList.add("resizing-canvas");
      try {
        grip.setPointerCapture(e.pointerId);
      } catch {}
      const move = (ev) => setWidth(startW + (startX - ev.clientX));
      const up = () => {
        grip.classList.remove("dragging");
        document.body.classList.remove("resizing-canvas");
        grip.removeEventListener("pointermove", move);
        grip.removeEventListener("pointerup", up);
        grip.removeEventListener("pointercancel", up);
        savePrefs();
      };
      grip.addEventListener("pointermove", move);
      grip.addEventListener("pointerup", up);
      grip.addEventListener("pointercancel", up);
    });
    grip.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home") return;
      e.preventDefault();
      const panel = $("#canvasPanel");
      const cur = panel ? panel.getBoundingClientRect().width : 0;
      if (e.key === "Home") {
        S.canvasW = 0;
        applyCanvasLayout();
      } else setWidth(cur + (e.key === "ArrowLeft" ? 24 : -24));
      savePrefs();
    });
  }

  async function applyModelFlag(key, field, value) {
    try {
      const data = await api("/api/models", { method: "PATCH", body: { key, patch: { [field]: value } } });
      S.state = data.state;
      rerender();
      if (S.dialog?.type === "models") modelsDialogRender();
      if (S.dialog?.type === "model") modelDialogRender();
    } catch (e) {
      toast(e.message, "err");
      rerender();
      if (S.dialog?.type === "models") modelsDialogRender();
      if (S.dialog?.type === "model") modelDialogRender();
    }
  }

  async function handleDialogAction(act, btn) {
    const d = S.dialog;
    if (act === "add-provider-submit") return submitAddProvider(btn);
    if (act === "project-create") {
      const name = $("#newProjectName")?.value.trim() || "";
      if (!name) {
        toast("Type a project name first.", "err");
        return;
      }
      await withBtn(btn, async () => {
        try {
          const data = await api("/api/projects", { method: "POST", body: { name } });
          S.projects.push(data.project);
          S.openProjects.add(data.project.id);
          closeDialog();
          renderSidebar();
          toast("Project created.", "ok");
        } catch (e) {
          toast(e.message, "err");
        }
      });
      return;
    }
    if (act === "project-rename") {
      const id = d?.projectId;
      const name = $("#renameProjectInput")?.value.trim() || "";
      if (!id) return;
      if (!name) {
        toast("Type a project name first.", "err");
        return;
      }
      await withBtn(btn, async () => {
        try {
          const data = await api(`/api/projects/${encodeURIComponent(id)}`, { method: "PATCH", body: { name } });
          const i = S.projects.findIndex((p) => p.id === id);
          if (i >= 0) S.projects[i] = data.project;
          closeDialog();
          renderSidebar();
          toast("Project renamed.", "ok");
        } catch (e) {
          toast(e.message, "err");
        }
      });
      return;
    }
    if (act === "chat-rename") {
      const id = d?.chatId;
      const title = $("#renameChatInput")?.value.trim() || "";
      if (!id) return;
      if (!title) {
        toast("Type a chat title first.", "err");
        return;
      }
      await withBtn(btn, async () => {
        try {
          const data = await api(`/api/chats/${encodeURIComponent(id)}`, { method: "PATCH", body: { title } });
          const i = S.chats.findIndex((c) => c.id === id);
          if (i >= 0) S.chats[i] = { ...S.chats[i], ...data.chat };
          closeDialog();
          renderSidebar();
          toast("Chat renamed.", "ok");
        } catch (e) {
          toast(e.message, "err");
        }
      });
      return;
    }
    if (act === "move-chat-save") {
      const id = d?.chatId;
      const projectId = $("#moveChatProject")?.value || null;
      if (!id) return;
      await withBtn(btn, async () => {
        try {
          const data = await api(`/api/chats/${encodeURIComponent(id)}`, { method: "PATCH", body: { projectId } });
          const i = S.chats.findIndex((c) => c.id === id);
          if (i >= 0) S.chats[i] = { ...S.chats[i], ...data.chat };
          if (projectId) S.openProjects.add(projectId);
          closeDialog();
          renderSidebar();
          toast(projectId ? "Chat moved to project." : "Chat moved to the chat list.", "ok");
        } catch (e) {
          toast(e.message, "err");
        }
      });
      return;
    }
    if (act === "installSkillSubmit") {
      const url = $("#installSkillUrl")?.value.trim() || "";
      const text = $("#installSkillText")?.value || "";
      if (!url && !text.trim()) {
        setDialogNotice("Paste a GitHub link or skill text first.", "err");
        openInstallSkillDialog();
        return;
      }
      await withBtn(btn, async () => {
        try {
          const data = await api("/api/skills/install", { method: "POST", body: url ? { url } : { content: text.trim() } });
          S.state = data.state;
          closeDialog();
          rerender();
          toast(`${data.updated ? "Updated" : "Installed"} skill ${data.skill.displayName || data.skill.name}.`, "ok");
        } catch (e) {
          toast(e.message, "err");
        }
      });
      return;
    }
    if (act === "skill-delete") {
      const id = btn?.dataset.skillId || "";
      await withBtn(btn, async () => {
        try {
          const data = await api(`/api/skills/${encodeURIComponent(id)}`, { method: "DELETE" });
          S.state = data.state;
          closeDialog();
          rerender();
          toast("Skill removed.", "ok");
        } catch (e) {
          toast(e.message, "err");
        }
      });
      return;
    }
    if (act === "save-auto") {
      const decisionModelId = $("#autoDecision")?.value || "";
      const fusion = !!$("#autoFusion")?.checked;
      const k = Number($("#autoPanelK")?.value) || 3;
      const backups = Number($("#autoBackups")?.value);
      const task = $("#autoTask")?.value || "all";
      await withBtn(btn, async () => {
        try {
          const data = await api("/api/settings", { method: "PUT", body: { decisionModelId, auto: { fusion, backups, task }, fusion: { k } } });
          S.state = data.state;
          closeDialog();
          rerender();
          toast("Routing settings saved.", "ok");
        } catch (e) {
          toast(e.message, "err");
        }
      });
      return;
    }
    if (act === "save-fusion") {
      const panel = $$(".fusion-panel-chk:checked").map((c) => c.value).slice(0, 5);
      const slots = { code: [], think: [], chat: [] };
      $$(".fusion-slot-chk:checked").forEach((c) => {
        const slot = c.dataset.slot;
        if (slots[slot] && slots[slot].length < 5) slots[slot].push(c.value);
      });
      const k = Number($("#fusionK")?.value) || 3;
      const quorum = Number($("#fusionQuorum")?.value) || 0;
      const judgeModelId = $("#fusionJudge")?.value || "";
      await withBtn(btn, async () => {
        try {
          const data = await api("/api/settings", { method: "PUT", body: { fusion: { panel, slots, k, quorum, judgeModelId } } });
          S.state = data.state;
          closeDialog();
          rerender();
          toast("Fusion panels saved.", "ok");
        } catch (e) {
          toast(e.message, "err");
        }
      });
      return;
    }
    if (act === "open-fusion") return openFusionDialog();
    if (act === "rate-models") return runTaskTests(btn);
    if (act === "toggle-key") {
      S.keyVisible = !S.keyVisible;
      apiDialogRender();
      return;
    }
    if (act === "confirm-ok") {
      const fn = S.confirmAction;
      S.confirmAction = null;
      closeDialog();
      if (fn) await fn();
      return;
    }
    if (act === "regen-key") {
      openConfirmDialog({
        title: "Regenerate gateway key",
        desc: "Regenerate the unified gateway key? The old key stops working immediately.",
        confirmLabel: "Regenerate",
        onConfirm: async () => {
          try {
            const data = await api("/api/gateway-key/regenerate", { method: "POST" });
            S.state = data.state;
            rerender();
            apiDialogRender();
            toast("New gateway key created.", "ok");
          } catch (e) {
            toast(e.message, "err");
          }
        },
      });
      return;
    }
    if (act === "run-bench") return runBench(btn);
    if (act === "delete-image") {
      try {
        const data = await api(`/api/images/${btn.dataset.imgId}`, { method: "DELETE" });
        S.state = data.state;
        imagesDialogRender();
      } catch (e) {
        toast(e.message, "err");
      }
      return;
    }
    if (!d) return;

    if (act === "edit-provider-save") {
      const name = $("#epName")?.value.trim();
      const baseUrl = $("#epBase")?.value.trim();
      const imageBaseUrl = $("#epImageBase")?.value.trim();
      const accountId = $("#epAccountId")?.value.trim();
      const payload = { name, baseUrl, imageBaseUrl };
      if (accountId !== undefined) payload.accountId = accountId;
      await withBtn(btn, async () => {
        try {
          const data = await api(`/api/providers/${d.id}`, { method: "PATCH", body: payload });
          S.state = data.state;
          setDialogNotice("Saved.", "ok");
          rerender();
          editProviderDialogRender();
        } catch (e) {
          setDialogNotice(e.message, "err");
          editProviderDialogRender();
        }
      });
      return;
    }
    if (act === "add-keys") {
      const input = $("#epNewKeys");
      const keys = input?.value || "";
      if (!keys.trim()) {
        setDialogNotice("Paste at least one key first.", "err");
        editProviderDialogRender();
        return;
      }
      await withBtn(btn, async () => {
        try {
          const data = await api(`/api/providers/${d.id}/keys`, { method: "POST", body: { keys } });
          S.state = data.state;
          setDialogNotice(`Added ${data.added} key${data.added === 1 ? "" : "s"}. Press Test to check chat.`, "ok");
          rerender();
          editProviderDialogRender();
        } catch (e) {
          setDialogNotice(e.message, "err");
          editProviderDialogRender();
        }
      });
      return;
    }
    if (act === "del-key") {
      try {
        const data = await api(`/api/providers/${d.id}/keys/${btn.dataset.keyId}`, { method: "DELETE" });
        S.state = data.state;
        S.dialogNotice = null;
        rerender();
        editProviderDialogRender();
      } catch (e) {
        toast(e.message, "err");
      }
      return;
    }
    if (act === "refresh-models") {
      await withBtn(btn, async () => {
        try {
          const data = await api(`/api/providers/${d.id}/models/refresh`, { method: "POST" });
          S.state = data.state;
          setDialogNotice(`Found ${data.upstream} models upstream · added ${data.added} new · ${data.total} total.`, "ok");
          rerender();
          if (d.type === "models") modelsDialogRender();
          else editProviderDialogRender();
        } catch (e) {
          setDialogNotice(e.message, "err");
          if (d.type === "models") modelsDialogRender();
          else editProviderDialogRender();
        }
      });
      return;
    }
    if (act === "del-provider") {
      const p = findProvider(d.id);
      if (p) {
        openConfirmDialog({
          title: "Delete provider",
          desc: `Delete provider "${p.name}"? Its keys and models are removed from FusionRelay.`,
          confirmLabel: "Delete provider",
          onConfirm: () => deleteProvider(d.id),
        });
      }
      return;
    }
    if (act === "open-models") return openModelsDialog(d.id);
    if (act === "open-provider-models") return openModelsDialog(btn.dataset.pId);
    if (act === "model-add") {
      const remoteId = $("#mmNewId")?.value.trim() || "";
      const kind = $("#mmNewKind")?.value || "chat";
      if (!remoteId) {
        setDialogNotice("Type a model id first.", "err");
        modelsDialogRender();
        return;
      }
      try {
        const data = await api("/api/models", { method: "POST", body: { providerId: d.id, remoteId, kind } });
        S.state = data.state;
        S.dialogNotice = null;
        rerender();
        modelsDialogRender();
      } catch (e) {
        setDialogNotice(e.message, "err");
        modelsDialogRender();
      }
      return;
    }
    if (act === "model-remove") {
      try {
        const data = await api(`/api/models?key=${encodeURIComponent(btn.dataset.key)}`, { method: "DELETE" });
        S.state = data.state;
        rerender();
        if (S.dialog?.type === "models") modelsDialogRender();
        else if (S.dialog?.type === "model") closeDialog();
      } catch (e) {
        toast(e.message, "err");
      }
      return;
    }
    if (act === "model-save") {
      const quality = Number($("#mdQuality")?.value);
      const priority = Number($("#mdPriority")?.value);
      await withBtn(btn, async () => {
        try {
          const body = { key: d.key, patch: {} };
          if (Number.isFinite(quality)) body.patch.quality = quality;
          if (Number.isFinite(priority)) body.patch.priority = priority;
          const data = await api("/api/models", { method: "PATCH", body });
          S.state = data.state;
          rerender();
          closeDialog();
          toast("Model saved.", "ok");
        } catch (e) {
          setDialogNotice(e.message, "err");
          modelDialogRender();
        }
      });
      return;
    }
    if (act === "set-decision-model" || act === "clear-decision-model") {
      const id = act === "set-decision-model" ? d.key : "";
      try {
        const data = await api("/api/settings", { method: "PUT", body: { decisionModelId: id } });
        S.state = data.state;
        rerender();
        if (S.dialog?.type === "model") modelDialogRender();
        toast(id ? "Decision model updated." : "Decision model set to best LONG model.", "ok");
      } catch (e) {
        toast(e.message, "err");
      }
    }
  }

  /* ============================ Boot ============================ */

  async function boot() {
    loadPrefs();
    const startPage = S.leftSection;
    watchSelects();
    wire();
    applySidebarLayout();
    await refreshState({ quiet: true });
    await loadChats();
    const legacy = readLegacyChat();
    if (!S.chats.length && legacy.length) {
      // Move the old browser-only chat into the database once.
      S.chatId = null;
      S.messages = legacy;
      await persistCurrentChat();
      try {
        localStorage.removeItem(STORAGE.chat);
      } catch {}
    }
    const wanted = S.chats.some((c) => c.id === S.chatId) ? S.chatId : S.chats[0]?.id || null;
    if (wanted) await openChat(wanted);
    else {
      S.chatId = null;
      S.messages = [];
      renderChatThread();
    }
    if (startPage && startPage !== "chat" && LEFT_SECTIONS.includes(startPage)) {
      S.leftSection = startPage;
      renderLeftNav();
      renderSidebar();
    }
    loadMedia();
    renderAll();
    renderChatModeUi();
    applySidebarLayout();
    window.addEventListener("resize", () => applySidebarLayout());
    setTimeout(() => scrollChat(true), 140);
    setInterval(() => {
      if (!document.hidden) refreshState({ quiet: true });
    }, 15000);
  }

  function renderAll() {
    if (!S.state) return;
    rerender();
    renderChatThread();
    applyCanvasLayout();
    if (S.panelOpen) renderPanel();
  }

  boot();
})();
