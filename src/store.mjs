import fs from "node:fs";
import path from "node:path";
import { randomKey } from "./util.mjs";
import { normalizeSkill } from "./skills.mjs";
import { TASK_FOCUS_IDS } from "./ratings.mjs";

export const DEMO_MODELS = [
  { remoteId: "demo-alpha", name: "Demo Alpha · fast draft", chat: true, image: false, reasoning: false, quality: 0.66, enabled: true },
  { remoteId: "demo-beta", name: "Demo Beta · structured", chat: true, image: false, reasoning: false, quality: 0.76, enabled: true },
  { remoteId: "demo-gamma", name: "Demo Gamma · deep analysis", chat: true, image: false, reasoning: true, quality: 0.86, enabled: true },
  { remoteId: "demo-image", name: "Demo Image · local SVG", chat: false, image: true, reasoning: false, quality: 0.48, enabled: true },
];

const MAX_LOGS = 200;
const MAX_IMAGES = 80;

export function createStore(dataDir, secure) {
  fs.mkdirSync(dataDir, { recursive: true });
  const statePath = path.join(dataDir, "state.json");

  function freshState() {
    const providerId = "prv_demo";
    return {
      version: 1,
      createdAt: Date.now(),
      settings: {
        gatewayKeyEnc: secure.encrypt(randomKey()),
        strategy: "auto",
        continuousRotation: true,
        auto: { fusion: true, backups: 3, task: "all" },
        fusion: { panel: [], judgeModelId: "", k: 3, quorum: 0, strategy: "synthesize" },
        decisionModelId: "",
        imageModelId: "",
        requestTimeoutMs: 120000,
      },
      providers: [
        {
          id: providerId,
          name: "Demo (local)",
          type: "demo",
          baseUrl: "demo://local",
          imageBaseUrl: "",
          enabled: true,
          createdAt: Date.now(),
          keys: [{ id: "key_demo", label: "built-in", hint: "no key needed", enc: "", fp: "demo", enabled: true, cooldownUntil: 0, cooldownReason: "", lastUsedAt: 0, uses: 0, errors: 0, lastError: "" }],
          models: DEMO_MODELS.map((m) => ({
            ...m,
            key: `${providerId}::${m.remoteId}`,
            priority: 100,
            addedAt: Date.now(),
          })),
          latencyMs: 12,
          lastTest: null,
          status: "ready",
        },
      ],
      cursors: { keys: {}, counts: {}, requests: 0, providerOrder: 0, models: {} },
      stats: {},
      ratings: {},
      ratingsRun: null,
      logs: [],
      images: [],
    };
  }

  let state;
  if (fs.existsSync(statePath)) {
    try {
      state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    } catch (e) {
      const backup = statePath + ".broken-" + Date.now();
      fs.copyFileSync(statePath, backup);
      console.error(`[store] state.json was unreadable, backed up to ${backup}: ${e.message}`);
      state = freshState();
    }
  } else {
    state = freshState();
  }

  // Defensive migrations / fills for older or partial files.
  state.settings ||= {};
  state.settings.fusion ||= { panel: [], judgeModelId: "", k: 3, quorum: 0, strategy: "synthesize" };
  if (!Array.isArray(state.settings.fusion.panel)) state.settings.fusion.panel = [];
  if (typeof state.settings.continuousRotation !== "boolean") state.settings.continuousRotation = true;
  // v2: Auto (task ratings) becomes the default router. Older files that still
  // hold the old default "balanced" are moved once; other explicit choices stay.
  if (Number(state.version || 1) < 2) {
    if (!state.settings.strategy || state.settings.strategy === "balanced") state.settings.strategy = "auto";
    state.version = 2;
  }
  if (!state.settings.strategy) state.settings.strategy = "auto";
  state.settings.auto ||= { fusion: true, backups: 3, task: "all" };
  if (typeof state.settings.auto.fusion !== "boolean") state.settings.auto.fusion = true;
  if (!Number.isFinite(Number(state.settings.auto.backups))) state.settings.auto.backups = 3;
  if (!TASK_FOCUS_IDS.includes(state.settings.auto.task)) state.settings.auto.task = "all";
  state.ratings ||= {};
  if (state.ratingsRun === undefined) state.ratingsRun = null;
  if (!state.settings.gatewayKeyEnc) state.settings.gatewayKeyEnc = secure.encrypt(randomKey());
  state.providers ||= [];
  state.cursors ||= { keys: {}, counts: {}, requests: 0, providerOrder: 0, models: {} };
  state.cursors.keys ||= {};
  state.cursors.counts ||= {};
  state.cursors.models ||= {};
  state.stats ||= {};
  state.logs ||= [];
  state.images ||= [];
  state.skills = Array.isArray(state.skills) ? state.skills.map(normalizeSkill).filter(Boolean) : [];

  let saveTimer = null;

  function saveNow() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const tmp = statePath + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, statePath);
  }

  /** Coalesce rapid saves into one write, but keep it durable within 150ms. */
  function save() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        saveNow();
      } catch (e) {
        console.error("[store] save failed:", e.message);
      }
    }, 40);
    saveTimer.unref?.();
  }

  function addLog(entry) {
    const pt = Number(entry?.promptTokens) || 0;
    const ct = Number(entry?.completionTokens) || 0;
    const totalTokens = Number(entry?.totalTokens) || (pt + ct);
    const log = { id: "log_" + Math.random().toString(36).slice(2, 10), ts: Date.now(), ...entry, ...(totalTokens > 0 ? { totalTokens } : {}) };
    state.logs.unshift(log);
    if (state.logs.length > MAX_LOGS) state.logs.length = MAX_LOGS;
    return log;
  }

  function gatewayKey() {
    return secure.decrypt(state.settings.gatewayKeyEnc);
  }

  function setGatewayKey(newKey) {
    state.settings.gatewayKeyEnc = secure.encrypt(newKey);
  }

  function pruneImages() {
    while (state.images.length > MAX_IMAGES) {
      const old = state.images.pop();
      if (old?.file) {
        try {
          fs.unlinkSync(path.join(dataDir, "generated", old.file));
        } catch {}
      }
    }
  }

  return {
    dataDir,
    get state() {
      return state;
    },
    freshState,
    save,
    saveNow,
    addLog,
    gatewayKey,
    setGatewayKey,
    pruneImages,
  };
}
