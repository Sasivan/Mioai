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
    { id: "default", label: "Agent", hint: "Default agent. Can create files in the right panel." },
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
  const LEFT_SECTIONS = ["chat", "api", "skills", "media"];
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
    canvas: { open: false, msgId: null, idx: 0, mode: "preview", renderToken: 0 },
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
    openLogs: new Set(),
    openDrafts: {},
    dialog: null,
    dialogNotice: null,
    testsRunning: false,
    bench: null,
    benchModel: "auto",
    keyVisible: false,
    webSearch: false,
    agent: "default",
    permission: "ask",
    slashOpen: false,
    panelOpen: false,
    panelTab: "preview",
    term: { lines: [], running: false, abort: null, cwd: "", hist: [], hi: 0 },
    browser: { url: "" },
    files: { path: "", entries: [], open: null },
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
      if (typeof p.agent === "string" && p.agent) S.agent = p.agent;
      if (typeof p.permission === "string" && p.permission) S.permission = p.permission;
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
          agent: S.agent,
          permission: S.permission,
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
    return `<div class="sb-row${active ? " active" : ""}" data-chat-row="${esc(c.id)}">
      <button class="sb-row-main" type="button" data-open-chat="${esc(c.id)}" title="${esc(c.title || "New chat")}">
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
    S.canvas.msgId = null;
    if (S.panelOpen && S.panelTab === "preview") S.panelOpen = false;
  }

  async function openChat(id) {
    if (!id) return;
    if (S.busy) {
      toast("Wait for the current answer to finish.", "err");
      return;
    }
    try {
      const data = await api(`/api/chats/${encodeURIComponent(id)}`);
      const chat = data.chat;
      S.chatId = chat.id;
      S.pendingProjectId = null;
      S.messages = (chat.messages || []).map((m) => ({ ...m, streaming: false, events: undefined }));
      S.leftSection = "chat";
      resetChatView();
      savePrefs();
      renderLeftNav();
      renderSidebar();
      renderChatThread();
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
    if (S.busy) {
      toast("Wait for the current answer to finish.", "err");
      return;
    }
    S.chatId = null;
    S.pendingProjectId = projectId || null;
    S.messages = [];
    S.leftSection = "chat";
    if (projectId) S.openProjects.add(projectId);
    resetChatView();
    savePrefs();
    renderLeftNav();
    renderSidebar();
    renderChatThread();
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
    }
  }

  function savedMessages() {
    return S.messages
      .filter((m) => !m.streaming && (m.role === "user" || m.role === "assistant"))
      .map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content || "",
        ...(m.meta ? { meta: m.meta } : {}),
        ...(m.error ? { error: m.error } : {}),
        ...(m.usage ? { usage: m.usage } : {}),
        ...(m.activeDraft != null ? { activeDraft: m.activeDraft } : {}),
        ...(m.startedAt ? { startedAt: m.startedAt } : {}),
        ...(m.endedAt ? { endedAt: m.endedAt } : {}),
      }));
  }

  async function ensureChat(firstText) {
    if (S.chatId) return S.chatId;
    const data = await api("/api/chats", {
      method: "POST",
      body: { title: String(firstText || "New chat").slice(0, 70), projectId: S.pendingProjectId || null, model: S.model, style: S.style },
    });
    S.chatId = data.chat.id;
    S.pendingProjectId = null;
    S.chats = [data.chat, ...S.chats.filter((c) => c.id !== data.chat.id)];
    savePrefs();
    renderSidebar();
    return S.chatId;
  }

  /** Save the open chat and its messages to the server database. */
  async function persistCurrentChat({ userText = "" } = {}) {
    const msgs = savedMessages();
    if (!msgs.length && !S.chatId) return;
    try {
      const id = await ensureChat(userText || msgs.find((m) => m.role === "user")?.content || "New chat");
      const data = await api(`/api/chats/${encodeURIComponent(id)}/messages`, { method: "PUT", body: { messages: msgs, model: S.model, style: S.style } });
      const idx = S.chats.findIndex((c) => c.id === data.chat.id);
      if (idx >= 0) S.chats[idx] = data.chat;
      else S.chats.unshift(data.chat);
      S.chats.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      S.chatId = data.chat.id;
      savePrefs();
      renderSidebar();
    } catch {}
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
      .map((it, i) => `<button class="cd-item${it.danger ? " danger" : ""}" type="button" role="menuitem" data-cd-index="${i}">${it.icon || ""}<span>${esc(it.label)}</span></button>`)
      .join("");
    m.hidden = false;
    m._items = list;
    const r = anchor.getBoundingClientRect();
    const mw = m.offsetWidth;
    const mh = m.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.left));
    let top = r.bottom + 4;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 4);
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

  async function deleteChat(chatId) {
    const c = S.chats.find((x) => x.id === chatId);
    if (!c) return;
    const ok = window.confirm(`Delete chat "${c.title || "New chat"}"? Its messages are removed from the database.`);
    if (!ok) return;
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
      toast("Chat deleted.", "ok");
    } catch (e) {
      toast(e.message, "err");
    }
  }

  async function deleteProject(projectId) {
    const p = S.projects.find((x) => x.id === projectId);
    if (!p) return;
    const ok = window.confirm(`Delete project "${p.name}"? Its chats are kept and move to the chat list.`);
    if (!ok) return;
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
  }

  async function loadMedia() {
    try {
      const data = await api("/api/media");
      S.mediaGiven = data.given || [];
      S.mediaLoaded = true;
    } catch {}
    renderMedia();
  }

  function renderMedia() {
    const createdEl = $("#mediaCreated");
    const givenEl = $("#mediaGiven");
    if (!createdEl || !givenEl) return;
    const imgs = S.state?.images || [];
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
    const given = S.mediaGiven || [];
    givenEl.innerHTML = given.length
      ? given
          .map(
            (m) => `<div class="img-card">
              <a class="img-card-media" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer"><img src="${esc(m.url)}" alt="${esc(m.title || "Image")}" loading="lazy" referrerpolicy="no-referrer"></a>
              <div class="ic-body">
                <div class="ic-prompt" title="${esc(m.title || "")}">${esc(m.title || "Image")}</div>
                <div class="ic-meta">${m.source === "given" ? "From your message" : "From an answer"}</div>
              </div>
              <div class="ic-actions">
                <a class="mini-btn" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">Open</a>
                <button class="mini-btn" type="button" data-media-del="given:${esc(m.id)}">Delete</button>
              </div>
            </div>`,
          )
          .join("")
      : `<div class="empty-note">Image links from your chats appear here.</div>`;
    const cc = $("#mediaCreatedCount");
    if (cc) cc.textContent = String(imgs.length);
    const gc = $("#mediaGivenCount");
    if (gc) gc.textContent = String(given.length);
    const mc = $("#mediaCount");
    if (mc) mc.textContent = String(imgs.length + given.length);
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
    const head = '<base target="_blank"><meta name="referrer" content="no-referrer">' + PREVIEW_SHIM;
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

  // Small live preview shown inside the chat card (non-interactive; a click opens the side panel).
  function miniPreviewHtml(art) {
    if (art.kind === "html" || art.kind === "svg") {
      return `<div class="artifact-mini-wrap"><iframe class="artifact-mini" title="Preview of ${esc(art.fileName)}" sandbox="${SANDBOX_DOC}" tabindex="-1" aria-hidden="true" srcdoc="${esc(buildPreviewDoc(art))}"></iframe><span class="artifact-mini-hint">Click to open in panel</span></div>`;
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
    const sub = [art.title, kindLabel(art), art.bytes != null ? fmtBytes(art.bytes) : ""].filter(Boolean).join(" · ");
    return `<div class="artifact-card" data-open-artifact="${idx}" data-msg="${msg}" role="button" tabindex="0" title="Click to open in the side panel">
      <div class="artifact-card-main">
        <span class="artifact-ico">${esc(iconFor(art))}</span>
        <div class="artifact-card-text">
          <b>${esc(art.fileName)}</b>
          <span>${esc(sub)}</span>
        </div>
        <div class="artifact-card-actions">
          <button class="mini-btn artifact-open" type="button" data-open-artifact="${idx}" data-msg="${msg}">Open in panel</button>
          ${hasCode ? `<button class="mini-btn" type="button" data-copy-art="${idx}" data-msg="${msg}">Copy code</button>` : ""}
          ${hasCode ? `<button class="mini-btn" type="button" data-toggle-artifact-code>Show code</button>` : ""}
        </div>
      </div>
      ${miniPreviewHtml(art)}
      ${hasCode ? `<pre class="artifact-code" hidden><div class="code-head"><span>${esc(art.lang || "html")}</span></div><code>${esc(art.code)}</code></pre>` : ""}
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

  function mdToHtml(src, opts = {}) {
    if (!src) return "";
    const codeBlocks = [];
    let text = String(src).replace(/\r\n?/g, "\n");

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
      `<pre><div class="code-head"><span>${esc(cb.lang)}</span><button class="code-copy" type="button">Copy</button></div><code>${esc(cb.code)}</code></pre>`;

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
    pill.innerHTML = `<i class="dot"></i>Gateway online`;
    pill.classList.remove("off");
    $("#keyPillText").textContent = st.gatewayKeyMasked || "fr_…";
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
    const tokens = l.promptTokens || l.completionTokens ? ` · ${l.promptTokens || 0}/${l.completionTokens || 0}` : "";
    const hasTrace = Array.isArray(l.trace) && l.trace.length > 0;
    const open = S.openLogs.has(l.id);
    return `<div class="log-row ${ok ? "" : "error"}" ${hasTrace ? `data-log="${esc(l.id)}"` : ""}>
      <div class="log-line1">
        <span class="log-time">${fmtTime(l.ts)}</span>
        <span class="log-status ${ok ? "st-200" : "st-err"}">${esc(status)}</span>
        <span class="log-ep">${esc(l.endpoint || "")}</span>
        <span class="log-type t-${esc(String(l.type || "LOG").toUpperCase())}">${esc(String(l.type || "LOG").toUpperCase())}</span>
        <span class="log-model" title="${esc(l.model || "")}${l.provider ? ` · ${esc(l.provider)}` : ""}">${esc(shortModelName(l.model || ""))}${l.provider ? ` <span class="muted">· ${esc(l.provider)}</span>` : ""}</span>
        <span class="log-right">${esc(fmtMs(l.ms || 0))}${esc(tokens)}</span>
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
    return logs.map(logRowHtml).join("");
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
            const sub = [
              m.providerName,
              m.reasoning ? "reasoning" : "",
              m.calls ? `${m.okRate ?? 0}% ok · ${m.calls} run${m.calls === 1 ? "" : "s"}${m.avgMs ? ` · ${fmtMs(m.avgMs)}` : ""}` : "not run yet",
              !m.enabled ? "disabled" : !m.providerEnabled ? "provider off" : "",
            ]
              .filter(Boolean)
              .join(" · ");
            return `<div class="model-row ${m.enabled && m.providerEnabled ? "" : "off"}" data-model-key="${esc(m.key)}" title="Click for details and marks">
              <div class="model-main">
                <div class="model-name"><span>${esc(m.remoteId)}</span>${visited ? `<span class="vis" title="Verified by task tests or real runs">VIS</span>` : ""}${isJudge ? `<span class="vis judge" title="Decision model: routes tasks, rates models, and judges fusion">JUDGE</span>` : ""}${isImage(m) ? `<span class="vis" title="Image model">IMG</span>` : ""}</div>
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

  function renderChatTopbar() {
    const st = S.state;
    if (!st) return;
    const chats = st.models.filter((m) => m.chat && m.enabled && m.providerEnabled);
    const ms = $("#modelSelect");
    // Chat dropdown: Auto (uses the API mode and task focus) or one model. Nothing else.
    ms.innerHTML =
      `<option value="auto">Auto</option>` +
      chats.map((m) => `<option value="${esc(m.key)}">${esc(m.remoteId)} · ${esc(m.providerName)}</option>`).join("");
    if (![...ms.options].some((o) => o.value === S.model)) S.model = "auto";
    ms.value = S.model;
    syncDropdown(ms);

    const auto = st.settings.auto || { fusion: true, backups: 3, task: "all" };
    const focus = TASK_FOCUS.find((f) => f.id === (auto.task || "all")) || TASK_FOCUS[0];
    const modeName = fusionModeOn(st) ? "Fusion" : "Decision";
    $("#hintLine").innerHTML = `<span>Auto · <b>${modeName}</b></span><span>·</span><span>task <b>${esc(focus.label)}</b></span><span>·</span><span>${Number(auto.backups ?? 3)} backup(s)</span><span>·</span><span>keys <b>${st.settings.continuousRotation !== false ? "round-robin" : "least-recently-used"}</b></span><span>·</span><span class="hint-web${S.webSearch ? " on" : ""}">web search <b>${S.webSearch ? "on" : "off"}</b></span>`;
    syncWebSearchUI();
  }

  /** Web search glow: only lit when the user turns it on. */
  function syncWebSearchUI() {
    for (const sel of ["#webSearchBtn", "#webSearchTopBtn"]) {
      const b = $(sel);
      if (!b) continue;
      b.classList.toggle("on", !!S.webSearch);
      b.setAttribute("aria-pressed", S.webSearch ? "true" : "false");
      b.title = S.webSearch ? "Web search is on for your next message. Click to turn it off." : "Search the web with your next message";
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
      skillList.innerHTML = `<div class="skills-hint">No skills installed yet. Click Install, or type /skill install <github-url> in chat.</div>`;
      return;
    }
    skillList.innerHTML = skills.map((s) => {
      return `<div class="skill-card${s.enabled ? "" : " off"}" title="${esc(s.name)}">
        <div class="skill-top" data-skill-open="${esc(s.id)}" style="cursor:pointer">
          <span class="skill-ico">${ICONS.mark}</span>
          <div class="skill-main">
            <b>${esc(s.displayName || s.name)}</b>
            <span>${esc(s.description || "")}</span>
          </div>
        </div>
        <div class="skill-meta">
          <span class="chip ${s.enabled ? "green" : ""}">${s.enabled ? "Enabled" : "Disabled"}</span>
          <div class="skill-actions">
            <button class="mini-btn" type="button" data-skill-toggle="${esc(s.id)}" title="Add or remove this skill from the system prompt">${s.enabled ? "Disable" : "Enable"}</button>
            <button class="mini-btn" type="button" data-skill-del="${esc(s.id)}" title="Remove this skill">Remove</button>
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

  /** Live progress block shown while an answer streams (thinking, routing, writing). */
  function liveStatusHtml(m) {
    if (!m.streaming) return "";
    const ev = m.events || {};
    const task = ev.task || ev.taskInfo?.task || ev.plan?.task || "";
    const route = ev.route || null;
    const drafts = (ev.drafts || []).filter(Boolean);
    const planPanel = ev.plan?.panel || [];
    const hasPanel = drafts.length > 0 || planPanel.length > 0;
    const writing = !!m.content;
    const rows = [];
    const done = (label, detail = "") => rows.push(`<li class="live-step done"><i class="live-dot">${ICONS.check}</i><span>${esc(label)}${detail ? `<em>${esc(detail)}</em>` : ""}</span></li>`);
    const active = (label, detail = "") => rows.push(`<li class="live-step active"><i class="live-dot"></i><span>${esc(label)}${detail ? `<em>${esc(detail)}</em>` : ""}</span></li>`);
    if (task) {
      done("Read the request", String(task).toUpperCase());
      if (ev.web?.urls?.length) done("Read the link", `${ev.web.pages || 0} page(s)${(ev.web.images || []).length ? " + image" : ""}`);
      if (ev.webPlan?.queries?.length) {
        if (ev.web?.queries?.length) done("Searched the web", `${ev.web.engine || "web"}${ev.web.sources?.length ? ` · ${ev.web.sources.length} source${ev.web.sources.length === 1 ? "" : "s"}` : ""}`);
        else active("Planning a web search", ev.webPlan.queries.join(" · "));
      }
      const totalDrafts = drafts.length || planPanel.length;
      const okDrafts = drafts.filter((d) => d.status === "ok").length;
      if (hasPanel) {
        if (writing || ev.judge?.done) done("Panel drafts", `${okDrafts}/${totalDrafts} ok`);
        else active(`Reading ${totalDrafts} draft${totalDrafts === 1 ? "" : "s"}`, `${drafts.filter((d) => d.status && d.status !== "pending").length}/${totalDrafts} done`);
      }
      if (writing) {
        if (hasPanel || ev.judge?.model) done("Judge", shortModelName(ev.judge?.model || ev.plan?.judge?.model || ""));
        else if (route) done("Model", `${route.provider} · ${shortModelName(route.model)}`);
        active("Writing");
      } else if (hasPanel) {
        if (ev.judge?.started || okDrafts >= totalDrafts) active("Writing the answer");
      } else if (ev.judge?.model) {
        active("Working", `${ev.judge.provider || ""} · ${shortModelName(ev.judge.model)}`);
      } else if (route) {
        active("Working", `${route.provider} · ${shortModelName(route.model)}`);
      } else {
        active("Choosing a model");
      }
    }
    const title = !task ? "Thinking" : writing ? "Writing" : "Working";
    const tokens = m.content ? `· ~${fmtTokens(estimateTokens(m.content))} tokens` : "";
    return `<div class="live-box" id="live-${esc(m.id)}">
      <div class="live-head">
        <span class="live-spin" aria-hidden="true"></span>
        <span class="live-title">${esc(title)}</span>
        <span class="live-nums"><span data-live-time>${fmtSecs(elapsedMs(m))}</span><span data-live-tokens>${esc(tokens)}</span></span>
      </div>
      ${rows.length ? `<ul class="live-steps">${rows.join("")}</ul>` : ""}
    </div>`;
  }

  /** Footer stats shown when an answer ends: time spent and tokens used. */
  function msgStatsHtml(m) {
    if (m.streaming) return "";
    if (!m.content && !m.meta && !m.error) return "";
    const ms = elapsedMs(m);
    if (!ms) return "";
    const tk = messageTokens(m);
    const parts = [`<span>${esc(fmtSecs(ms))}</span>`];
    if (tk.total > 0) parts.push(`<span>${tk.estimated ? "~" : ""}${esc(fmtTokens(tk.total))} tokens</span>`);
    const detail = tk.tin && tk.tout ? `<span class="msg-stats-detail">in ${esc(fmtTokens(tk.tin))} · out ${esc(fmtTokens(tk.tout))}</span>` : "";
    return `<div class="msg-stats">${parts.join('<span class="msg-stats-sep">·</span>')}${detail}</div>`;
  }

  function fusionBlockHtml(m) {
    const drafts = fusionDrafts(m);
    if (!drafts.length) return "";
    const judgeEv = m.events?.judge || m.meta?.fusion?.judge || {};
    const ok = drafts.filter((d) => d.status === "ok").length;
    const total = drafts.length || m.events?.draftTotal || 0;
    const active = S.openDrafts[m.id] ?? -1;
    const pills = drafts
      .map((d, i) => {
        const status = d.status || "pending";
        return `<button class="draft-pill ${status} ${active === i ? "active" : ""}" type="button" data-draft="${i}" data-msg="${esc(m.id)}" title="${esc(d.error || d.model)}">
          <span class="d-dot"></span>${esc(shortModelName(d.model))}${d.ms ? ` · ${Math.round(d.ms)}ms` : ""}${status === "failed" ? " · failed" : status === "aborted" ? " · stopped" : status === "pending" ? " · …" : ""}
        </button>`;
      })
      .join("");
    let view = "";
    if (active >= 0 && drafts[active]) {
      const d = drafts[active];
      const body =
        d.status === "ok"
          ? `<div class="md">${mdToHtml(d.content)}</div>`
          : d.status === "pending"
            ? `<p class="muted small">Waiting for this draft…</p>`
            : `<p class="muted small">${esc(d.error || (d.status === "aborted" ? "Stopped early after quorum was reached." : "This draft failed."))}</p>`;
      view = `<div class="draft-view"><div class="draft-view-head"><span>Draft from <b>${esc(d.model)}</b> · ${esc(d.provider || "")}${d.keyLabel ? ` · key ${esc(d.keyLabel)}` : ""}</span><button class="link-btn" type="button" data-draft="-1" data-msg="${esc(m.id)}">Hide draft</button></div><div class="draft-view-body">${body}</div></div>`;
    }
    return `<div class="fusion-panel">
      <div class="fusion-head"><span>Panel drafts</span><span>${ok}/${total} drafts${judgeEv.model ? ` · judge: ${esc(shortModelName(judgeEv.model))}${judgeEv.provider ? ` (${esc(judgeEv.provider)})` : ""}` : ""}</span></div>
      <div class="fusion-drafts">${pills}</div>
      ${view}
      ${m.streaming && ok > 0 && !m.content ? `<p class="muted small" style="margin:0">The judge is writing the final answer…</p>` : ""}
    </div>`;
  }

  function scoreChip(m) {
    if (!m.meta || m.meta.score == null) return "";
    const p = m.meta.scoreParts;
    return `<span class="chip" title="Quality / reliability / speed points">score ${m.meta.score}${p ? ` (${p.quality}/${p.reliability}/${p.speed})` : ""}</span>`;
  }

  function autoChips(meta) {
    const a = meta.auto;
    const chips = [];
    chips.push(`<span class="chip teal" title="Task picked by the decision model">${esc(String(a.task || "").toUpperCase())}</span>`);
    if (a.task === "image") {
      chips.push(`<span class="chip">${esc(meta.providerName || meta.provider || "")}</span>`);
    } else if (a.fusion) {
      const panel = a.panel || [];
      chips.push(`<span class="chip purple">fusion ${panel.filter((p) => p.status === "ok").length}/${panel.length}</span>`);
      chips.push(`<span class="chip">judge ${esc(shortModelName(a.judge?.model || meta.resolvedModel || ""))}</span>`);
    } else {
      chips.push(`<span class="chip">${esc(meta.providerName || meta.provider || "")}</span>`);
    }
    if (meta.keyLabel) chips.push(`<span class="chip blue" title="API key used for this request">key ${esc(meta.keyLabel)}</span>`);
    chips.push(`<span class="chip">${esc(strategyLabel("auto"))}</span>`);
    return chips;
  }

  function assistantMetaHtml(m) {
    const meta = m.meta;
    const draftCount = m.events?.drafts?.length || 0;
    const isFusion = meta ? meta.model === "fusion" || !!meta.auto?.fusion : draftCount > 0;
    const avatar = `<span class="msg-avatar ${isFusion ? "fusion" : ""}" aria-hidden="true">${ICONS.mark}</span>`;
    if (!meta) {
      const dec = m.events?.decision;
      const route = m.events?.route;
      const plan = m.events?.plan;
      const t = m.events?.task;
      return `${avatar}<span class="msg-model">FusionRelay</span>
        ${t ? `<span class="chip teal">${esc(String(t).toUpperCase())}</span>` : ""}
        ${plan?.fusion ? `<span class="chip purple">fusion ${plan.panel.length}</span>` : ""}
        ${dec ? `<span class="chip teal" title="${esc(dec.reason || "")}">Decision → ${esc(dec.preset)}</span>` : ""}
        ${route ? `<span class="chip">${esc(route.provider)} · ${esc(shortModelName(route.model))}</span>` : ""}
        ${m.error ? `<span class="chip red">failed</span>` : ""}`;
    }
    const chips = [];
    const webEv = meta.web || m.events?.web;
    if (webEv?.queries?.length) {
      const n = webEv.sources?.length || 0;
      chips.push(`<span class="chip blue" title="${esc(`Web search: ${(webEv.queries || []).join(" · ")}${webEv.engine ? ` (${webEv.engine})` : ""}${webEv.planBy ? ` · planned by ${webEv.planBy}` : ""}`)}">web${n ? ` · ${n} source${n === 1 ? "" : "s"}` : ""}</span>`);
    }
    if (meta.auto) {
      chips.push(...autoChips(meta));
    } else if (meta.model === "fusion") {
      chips.push(`<span class="chip purple">fusion</span>`);
      if (meta.resolvedModel) chips.push(`<span class="chip">judge ${esc(shortModelName(meta.resolvedModel))}</span>`);
      chips.push(`<span class="chip">panel ${meta.fusion?.panel?.filter((p) => p.status === "ok").length || 0}/${meta.fusion?.panel?.length || 0}</span>`);
    } else {
      if (meta.decision) chips.push(`<span class="chip teal" title="${esc(meta.decision.reason || "")}">Decision → ${esc(meta.decision.preset)}</span>`);
      chips.push(`<span class="chip">${esc(meta.providerName || meta.provider || "")}</span>`);
      if (meta.keyLabel) chips.push(`<span class="chip blue" title="API key used for this request">key ${esc(meta.keyLabel)}</span>`);
      if (meta.strategy) chips.push(`<span class="chip">${esc(strategyLabel(meta.strategy))}</span>`);
    }
    chips.push(scoreChip(m));
    const failedAttempts = (meta.trace || []).filter((t) => !t.ok).length;
    if (failedAttempts) chips.push(`<span class="chip amber">${failedAttempts} failover${failedAttempts === 1 ? "" : "s"}</span>`);
    const shownModel = meta.model === "fusion" ? "fusion" : meta.resolvedModel || meta.model;
    return `${avatar}<span class="msg-model" title="${esc(shownModel || "")}">${esc(shortModelName(shownModel || ""))}</span>${chips.join("")}`;
  }

  // The decision model's "thinking": task, judge, panel drafts, and backups for this answer.
  function routePlanHtml(m) {
    const meta = m.meta;
    const a = meta?.auto || null;
    if (meta && !a) return "";
    const plan = m.events?.plan || null;
    const taskInfo = a?.taskInfo || meta?.taskInfo || plan?.taskInfo || m.events?.taskInfo || null;
    const task = a?.task || plan?.task || m.events?.task || null;
    if (!task) return "";
    const info = taskInfo || {};
    const dim = task === "image" ? "img" : task;
    const dimLabel = String(dim).toUpperCase();
    const rows = [];
    rows.push(
      `<div class="plan-row"><span class="plan-k">TASK</span><span class="chip solid">${esc(String(task).toUpperCase())}</span>${info.reason ? `<span>${esc(info.reason)}</span>` : ""}${info.confidence ? `<span class="muted">· ${Math.round(Number(info.confidence) * 100)}%</span>` : ""}${info.by ? `<span class="muted">· by ${esc(shortModelName(info.by))}</span>` : ""}</div>`,
    );
    const grade = (x, extra = "") => (x ? `<span class="chip" title="${esc(x.provider || "")}${x.key ? ` · ${esc(x.key)}` : ""}">${esc(shortModelName(x.model))}${x.rating != null ? ` · ${esc(dimLabel)} ${x.rating}` : ""}${extra}</span>` : "");
    if (task === "image") {
      const primary = a ? { model: meta.model, provider: meta.providerName || meta.provider, rating: a.panel?.[0]?.rating ?? null } : plan?.primary;
      const backups = a?.backups || plan?.backups || [];
      rows.push(`<div class="plan-row"><span class="plan-k">IMAGE MODEL</span>${grade(primary)}${backups.length ? `<span class="plan-arrow">→</span><span class="plan-k">BACKUPS</span>${backups.map((b) => grade(b)).join("")}` : ""}</div>`);
    } else {
      const fusion = a ? !!a.fusion : !!(plan?.fusion);
      let judge = a?.judge || plan?.judge || null;
      if (!a && judge && !judge.rating && plan?.judge) judge = plan.judge;
      if (!a && !judge && m.events?.route) judge = { model: m.events.route.model, provider: m.events.route.provider, rating: null };
      const panel = a?.panel || plan?.panel || [];
      const backups = a?.backups || plan?.backups || [];
      if (judge) rows.push(`<div class="plan-row"><span class="plan-k">${fusion ? "JUDGE" : "MODEL"}</span>${grade(judge, judge.fallback ? " · backup" : "")}<span class="muted">${fusion ? "writes the final answer from the panel drafts" : "answers directly, with backups ready"}</span></div>`);
      if (panel.length) rows.push(`<div class="plan-row"><span class="plan-k">PANEL</span>${panel.map((p) => grade(p, p.status && p.status !== "ok" ? ` · ${p.status}` : "")).join("")}</div>`);
      if (backups.length) rows.push(`<div class="plan-row"><span class="plan-k">BACKUPS</span>${backups.map((b) => grade(b)).join("")}</div>`);
    }
    return `<div class="route-plan">${rows.join("")}</div>`;
  }

  /** Source cards for answers that used web search. */
  function webSourcesHtml(m) {
    const web = m.meta?.web || m.events?.web;
    const sources = web?.sources || [];
    if (!sources.length) return "";
    const tip = `${(web.queries || []).join(" · ")}${web.engine ? ` · ${web.engine}` : ""}${web.planBy ? ` · planned by ${web.planBy}` : ""}`;
    return `<details class="web-sources">
      <summary><span>Web sources (${sources.length})</span><span class="tiny" title="${esc(tip)}">${esc(web.engine || "")}${web.planBy ? ` · planned by ${esc(web.planBy)}` : ""}</span></summary>
      <ol>${sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title || s.url)}</a>${s.snippet ? `<span>${esc(s.snippet)}</span>` : ""}</li>`).join("")}</ol>
    </details>`;
  }

  function assistantBodyHtml(m) {
    const parts = [];
    if (m.streaming) parts.push(liveStatusHtml(m));
    if (m.events?.plan || m.events?.task || m.meta?.auto) {
      const plan = routePlanHtml(m);
      if (plan) parts.push(plan);
    }
    if (m.events?.drafts?.length || m.meta?.fusion?.panel?.length) parts.push(fusionBlockHtml(m));
    if (m.content) {
      const att = !m.streaming && !m.error ? extractArtifacts(m) : null;
      parts.push(`<div class="md">${mdToHtml(m.content, { msgId: m.id, attachments: att })}${m.streaming ? '<span class="typing-cursor"></span>' : ""}</div>`);
    } else if (m.error) {
      parts.push(`<div class="md"><p>${esc(m.error)}</p>${m.streaming === false ? `<p class="muted small">The router stops when no model can do the task. Logs on the left show each attempt.</p>` : ""}</div>`);
    }
    if (!m.streaming) parts.push(webSourcesHtml(m));
    if (m.meta?.trace?.length) {
      const open = S.openLogs.has("trace:" + m.id);
      parts.push(`<div class="trace-box" ${open ? "" : "hidden"}>${traceLines(m.meta.trace)}</div>`);
    }
    return parts.join("");
  }

  function messageHtml(m) {
    if (m.role === "user") {
      return `<div class="msg user" id="msg-${esc(m.id)}"><div class="msg-user-bubble">${esc(m.content)}</div></div>`;
    }
    const traceOpen = S.openLogs.has("trace:" + m.id);
    const actions = !m.streaming
      ? `<div class="msg-actions">
          ${m.content ? `<button class="mini-btn" type="button" data-copy-msg="${esc(m.id)}">Copy</button>` : ""}
          ${m.meta?.trace?.length ? `<button class="mini-btn" type="button" data-toggle-trace="${esc(m.id)}">${traceOpen ? "Hide trace" : `Trace (${m.meta.trace.length})`}</button>` : ""}
          ${m.meta?.trace?.length ? `<button class="mini-btn" type="button" data-copy-trace="${esc(m.id)}" title="Copy trace">Copy trace</button>` : ""}
          ${m.error ? `<button class="mini-btn" type="button" data-retry-msg="${esc(m.id)}">Try again</button>` : ""}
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
      { label: "Build a sample HTML page", prompt: "Show me a sample index.html landing page for a small coffee shop." },
      { label: "Generate an image", prompt: "Generate an image of a mountain lake at night." },
      { label: "Write a debounce helper", prompt: "Write a debounce function in JavaScript with a short usage example." },
      { label: "Compare REST vs GraphQL", prompt: "Compare REST and GraphQL in a compact table with 4 rows." },
    ];
    return `<div class="chat-empty">
      <div class="chat-empty-mark" aria-hidden="true">${ICONS.mark}</div>
      <h2>What can I help with?</h2>
      <p>Auto reads each request, picks the task, and sends it to the best rated model. Pages, images, PDFs, documents, and site links open in the preview panel.</p>
      <div class="suggestions">
        ${suggestions.map((s) => `<button class="suggestion" type="button" data-prompt="${esc(s.prompt)}"><b>${esc(s.label)}</b>${esc(s.prompt)}</button>`).join("")}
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
    const el = document.getElementById("msg-" + m.id);
    if (!el) {
      renderChatThread();
      return;
    }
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
    const m = S.messages.find((x) => x.id === c.msgId);
    if (!m) return null;
    const att = extractArtifacts(m);
    if (!att.list.length) return null;
    const idx = Math.min(Math.max(0, Number(c.idx) || 0), att.list.length - 1);
    return { m, att, idx, art: att.list[idx] };
  }

    function openCanvas(msgId, idx) {
    const m = S.messages.find((x) => x.id === msgId);
    if (!m) return;
    const att = extractArtifacts(m);
    if (!att.list.length) return;
    S.canvas = { ...S.canvas, msgId, idx: Math.min(Math.max(0, Number(idx) || 0), att.list.length - 1), mode: "preview" };
    S.panelOpen = true;
    S.panelTab = "preview";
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
    { id: "terminal", label: "Terminal", icon: "terminal" },
    { id: "browser", label: "Browser", icon: "browser" },
    { id: "files", label: "Files", icon: "files" },
  ];

  function openPanel(tab = "terminal") {
    if (!PANEL_TABS.some((t) => t.id === tab)) tab = "terminal";
    if (tab === "preview" && !currentCanvasArtifact()) tab = "terminal";
    S.panelOpen = true;
    S.panelTab = tab;
    applyCanvasLayout();
    renderPanel();
    if (tab === "terminal") setTimeout(() => $("#termInput")?.focus(), 40);
    if (tab === "browser") setTimeout(() => $("#browserUrl")?.focus(), 40);
    if (tab === "files" && !S.files.entries.length) loadFiles(S.files.path || "");
  }

  function closePanel() {
    S.panelOpen = false;
    applyCanvasLayout();
  }

  const SLASH_COMMANDS = [
    { cmd: "/web", label: "Web search", hint: "Search the web with this message", action: () => toggleWebSearch() },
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

  /** The + menu in the composer: web search plus the right-side tools. */
  function openComposerMenu(anchor) {
    const skills = (S.state?.skills || []).map((sk) => ({
      label: sk.displayName || sk.name,
      icon: ICONS.mark,
      action: () => showPage("skills"),
    }));
    openMenu(anchor, [
      { label: S.webSearch ? "Web search: on" : "Web search: off", icon: ICONS.globe, action: () => toggleWebSearch() },
      { label: "Terminal", icon: ICONS.terminal, action: () => openPanel("terminal") },
      { label: "Browser", icon: ICONS.browser, action: () => openPanel("browser") },
      { label: "Files", icon: ICONS.files, action: () => openPanel("files") },
      ...skills,
      { label: "New chat", icon: ICONS.plus, action: () => newChat() },
    ]);
  }

  function openPanelMenu(anchor) {
    const hasArt = !!currentCanvasArtifact();
    const cur = S.panelOpen ? S.panelTab : "";
    openMenu(anchor, [
      hasArt ? { label: cur === "preview" ? "Preview (open)" : "Preview", icon: ICONS.panel, action: () => openPanel("preview") } : null,
      { label: cur === "terminal" ? "Terminal (open)" : "Terminal", icon: ICONS.terminal, action: () => openPanel("terminal") },
      { label: cur === "browser" ? "Browser (open)" : "Browser", icon: ICONS.browser, action: () => openPanel("browser") },
      { label: cur === "files" ? "Files (open)" : "Files", icon: ICONS.files, action: () => openPanel("files") },
      S.panelOpen ? { label: "Close the panel", icon: ICONS.x, action: () => { closePanel(); renderPanel(); } } : null,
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
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = (/^(localhost|127\.|\[::1\])/i.test(u) ? "http://" : "https://") + u;
    return u;
  }

  function browserTabHtml() {
    const url = S.browser.url || "";
    if (!/^https?:\/\//i.test(url)) {
      return `<div class="browser-wrap">
        <form class="browser-bar" id="browserForm" autocomplete="off">
          <input id="browserUrl" class="input browser-url" placeholder="Type a link, for example https://example.com" value="${esc(url)}" spellcheck="false" autocomplete="off" aria-label="Link">
          <button class="btn primary sm" type="submit">Open</button>
        </form>
        ${panelEmptyHtml(ICONS.browser, "Browser", "Type a link to open a page inside FusionRelay. Some sites block embedding. For those, use the open-in-new-tab button.")}
      </div>`;
    }
    return `<div class="browser-wrap">
      <form class="browser-bar" id="browserForm" autocomplete="off">
        <input id="browserUrl" class="input browser-url" placeholder="https://example.com" value="${esc(url)}" spellcheck="false" autocomplete="off" aria-label="Link">
        <button class="btn primary sm" type="submit">Open</button>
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

  /** Main right-panel renderer: one tab bar, four tools. */
  function renderPanel() {
    const panel = $("#canvasPanel");
    if (!panel) return;
    if (!S.panelOpen) {
      panel.innerHTML = "";
      applyCanvasLayout();
      return;
    }
    const tab = PANEL_TABS.some((t) => t.id === S.panelTab) ? S.panelTab : "terminal";
    S.panelTab = tab;
    if (tab === "preview") {
      renderPreviewPanel();
      panel.insertAdjacentHTML("afterbegin", panelBarHtml());
      return;
    }
    const body = tab === "terminal" ? terminalTabHtml() : tab === "browser" ? browserTabHtml() : filesTabHtml();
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
      body = `<pre class="canvas-code"><div class="code-head"><span>${esc(art.lang || "text")}</span><button class="code-copy" type="button">Copy</button></div><code>${esc(art.code)}</code></pre>`;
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
    panel.innerHTML = `<div class="canvas-head">
        <div class="canvas-title">
          <span class="artifact-ico">${esc(iconFor(art))}</span>
          <div class="canvas-title-text"><b>${esc(art.title || art.fileName)}</b><span>${esc(art.fileName)} · ${esc(kindLabel(art))}${art.bytes != null ? " · " + fmtBytes(art.bytes) : ""}</span></div>
        </div>
        <div class="canvas-tools">
          ${toolMode}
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

  function setComposerBusy(busy) {
    $("#sendBtn").disabled = busy;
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
      case "stage":
        m.events.stage = ev.label || ev.detail || "working…";
        break;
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

  async function sendChat(text) {
    if (S.busy) return;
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
    if (!content) return;
    if (!S.state) {
      toast("The server is not reachable yet.", "err");
      return;
    }
    const userMsg = { id: uid("m"), role: "user", content };
    S.messages.push(userMsg);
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
    S.messages.push(assistant);

    // Build the API history from finished turns (including the new user message).
    const history = S.messages
      .filter((m) => m.role === "user" || (m.role === "assistant" && !m.streaming && !m.error && m.content && m.meta))
      .map((m) => ({ role: m.role, content: m.content }));
    assistant.promptTokens = estimateTokens(history.map((h) => h.content).join("\n"));

    $("#chatInput").value = "";
    autoGrow();
    S.busy = true;
    setComposerBusy(true);
    renderChatThread();
    scrollChat(true);
    await ensureChat(content).catch(() => {});
    const liveTick = setInterval(() => {
      const el = document.getElementById("msg-" + assistant.id);
      if (!el) return;
      const t = el.querySelector("[data-live-time]");
      if (t) t.textContent = fmtSecs(elapsedMs(assistant));
      const k = el.querySelector("[data-live-tokens]");
      if (k) k.textContent = assistant.content ? `· ~${fmtTokens(estimateTokens(assistant.content))} tokens` : "";
    }, 250);

    const ac = new AbortController();
    S.streamAbort = ac;
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history, model: S.model, style: S.style, webSearch: S.webSearch === true }),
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
        if (!assistant.content) assistant.error = "Request stopped.";
      } else {
        assistant.error = e?.message || "Chat failed.";
      }
    } finally {
      clearInterval(liveTick);
      S.busy = false;
      S.streamAbort = null;
      assistant.streaming = false;
      if (!assistant.endedAt) assistant.endedAt = Date.now();
      setComposerBusy(false);
      renderChatThread();
      await persistCurrentChat({ userText: content });
      scrollChat();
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
        pill.innerHTML = `<i class="dot"></i>Gateway offline`;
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
    const keys = $("#apKeys")?.value || "";
    const models = $("#apModels")?.value || "";
    const payload = { type, baseUrl, imageBaseUrl, keys };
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
    const chats = st.models.filter((m) => m.chat && m.enabled && m.providerEnabled).sort((a, b) => modelMark(b, "long") - modelMark(a, "long"));
    const chosen = new Set(f.panel || []);
    const jm = f.judgeModelId || "";
    openDialog({
      title: "Fusion mode",
      desc: "Explicit Fusion: the selected panel models draft in parallel, then the judge merges one answer. (Auto mode picks the panel per task; use this if you want a fixed panel.)",
      body: `${noticeHtml()}
        <div class="field"><span>Panel models <span class="muted">(draft in parallel)</span></span></div>
        <div class="list-box" style="max-height:230px;overflow:auto">${chats
          .map(
            (m) => `<label class="list-row" style="cursor:pointer">
              <input type="checkbox" class="fusion-panel-chk" value="${esc(m.key)}" ${chosen.has(m.key) ? "checked" : ""}>
              <span class="grow mono">${esc(m.remoteId)}</span>
              <span class="chip">${esc(m.providerName)}</span>
              <span class="chip purple">LONG ${modelMark(m, "long")}</span>
            </label>`,
          )
          .join("") || `<div class="list-row"><span class="muted">No enabled chat models.</span></div>`}</div>
        <div class="grid2">
          <label class="field"><span>Panel size (k)</span><select id="fusionK" class="select">${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${n === (f.k || 3) ? "selected" : ""}>${n}</option>`).join("")}</select></label>
          <label class="field"><span>Quorum <span class="muted">(0 = wait for all)</span></span><select id="fusionQuorum" class="select">${[0, 1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${n === (f.quorum || 0) ? "selected" : ""}>${n}</option>`).join("")}</select></label>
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
      const del = e.target.closest("[data-media-del]");
      if (!del) return;
      const [kind, id] = String(del.dataset.mediaDel).split(":");
      try {
        if (kind === "img") {
          const data = await api(`/api/images/${encodeURIComponent(id)}`, { method: "DELETE" });
          S.state = data.state;
          rerender();
        } else {
          await api(`/api/media/${encodeURIComponent(id)}`, { method: "DELETE" });
          S.mediaGiven = S.mediaGiven.filter((m) => m.id !== id);
        }
        renderMedia();
      } catch (err) {
        toast(err.message, "err");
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
        if (p && confirm(`Delete provider "${p.name}"? Its keys and models are removed from FusionRelay.`)) deleteProvider(id);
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
          const cmds = String(sk.content || "").split(/\r?\n/).map((l) => l.trim()).filter((l) => /^\//.test(l));
          openDialog({
            title: sk.displayName || sk.name,
            desc: sk.description || "",
            body: `<div class="skill-cmds"><b>Commands</b>${cmds.length ? `<ul>${cmds.map((c) => `<li><code>${esc(c)}</code></li>`).join("")}</ul>` : `<p class="muted small">No slash commands listed.</p>`}</div><pre class="skill-content">${esc(sk.content || "")}</pre>`,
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
      agentSel.addEventListener("change", (e) => { S.agent = e.target.value; savePrefs(); });
    }
    if (permSel) {
      permSel.innerHTML = PERMISSIONS.map((p) => `<option value="${esc(p.id)}"${p.id === S.permission ? " selected" : ""}>${esc(p.label)}</option>`).join("");
      permSel.addEventListener("change", (e) => { S.permission = e.target.value; savePrefs(); });
    }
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
      if (S.busy) {
        toast("Wait for the current answer to finish.", "err");
        return;
      }
      if (S.messages.length && !window.confirm("Clear all messages in this chat?")) return;
      S.messages = [];
      resetChatView();
      renderPanel();
      renderChatThread();
      if (S.chatId) await persistCurrentChat();
    });
    const ta = $("#chatInput");
    ta.addEventListener("input", (e) => { autoGrow(); updateSlashMenu(ta); });
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && S.slashOpen) { closeSlashMenu(); return; }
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
        if (!S.busy) sendChat();
      }
    });
    $("#chatForm").addEventListener("submit", (e) => {
      e.preventDefault();
      sendChat();
    });

    // ---- Chat thread interactions ----
    $("#chatThread").addEventListener("click", async (e) => {
      const promptBtn = e.target.closest("[data-prompt]");
      if (promptBtn) {
        sendChat(promptBtn.dataset.prompt);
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
      const copyCode = e.target.closest(".code-copy");
      if (copyCode) {
        const pre = copyCode.closest("pre");
        const code = pre?.querySelector("code")?.innerText || "";
        copyText(code, "Code copied");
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

    // ---- Preview panel: drag the left edge to resize (Gemini-style side panel) ----
    wireCanvasResizer();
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
      const copyCode = e.target.closest(".code-copy");
      if (copyCode) {
        const code = copyCode.closest("pre")?.querySelector("code")?.innerText || "";
        copyText(code, "Code copied");
      }
    });
    $("#canvasPanel").addEventListener("submit", (e) => {
      const form = e.target;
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
      const panel = $$(".fusion-panel-chk:checked").map((c) => c.value);
      const k = Number($("#fusionK")?.value) || 3;
      const quorum = Number($("#fusionQuorum")?.value) || 0;
      const judgeModelId = $("#fusionJudge")?.value || "";
      await withBtn(btn, async () => {
        try {
          const data = await api("/api/settings", { method: "PUT", body: { fusion: { panel, k, quorum, judgeModelId } } });
          S.state = data.state;
          closeDialog();
          rerender();
          toast("Fusion settings saved.", "ok");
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
    if (act === "regen-key") {
      if (!confirm("Regenerate the unified gateway key? The old key stops working immediately.")) return;
      try {
        const data = await api("/api/gateway-key/regenerate", { method: "POST" });
        S.state = data.state;
        rerender();
        apiDialogRender();
        toast("New gateway key created.", "ok");
      } catch (e) {
        toast(e.message, "err");
      }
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
      await withBtn(btn, async () => {
        try {
          const data = await api(`/api/providers/${d.id}`, { method: "PATCH", body: { name, baseUrl, imageBaseUrl } });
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
      if (p && confirm(`Delete provider "${p.name}"? Its keys and models are removed from FusionRelay.`)) deleteProvider(d.id);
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
      if (startPage === "media") loadMedia();
    }
    renderAll();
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
