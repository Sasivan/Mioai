/* ============================================================
   Background Task Agent Manager.
   Powered by `p-queue` (github.com/sindresorhus/p-queue) for
   priority/concurrency control and abortable background jobs,
   with durable JSON state persistence inspired by Mastra's
   non-blocking background agent task pattern.
   ============================================================ */

import fs from "node:fs";
import path from "node:path";
import PQueue from "p-queue";
import { uid, truncate } from "./util.mjs";

const MAX_TASKS = 100;
const DEFAULT_CONCURRENCY = 2;

export function createTaskManager({ dataDir, router, store }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const tasksPath = path.join(dataDir, "tasks.json");
  const queue = new PQueue({ concurrency: DEFAULT_CONCURRENCY });
  const controllers = new Map();

  let tasks = [];
  if (fs.existsSync(tasksPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(tasksPath, "utf8"));
      if (Array.isArray(parsed)) {
        // Recover cleanly after restart: anything mid-flight becomes failed/interrupted.
        tasks = parsed.map((t) =>
          t && (t.status === "running" || t.status === "queued")
            ? { ...t, status: "failed", error: "Interrupted by server restart", updatedAt: Date.now() }
            : t,
        );
      }
    } catch {
      tasks = [];
    }
  }

  let saveTimer = null;
  function saveNow() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const tmp = tasksPath + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(tasks.slice(0, MAX_TASKS), null, 2));
    fs.renameSync(tmp, tasksPath);
  }
  function save() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        saveNow();
      } catch {}
    }, 60);
    saveTimer.unref?.();
  }

  function find(id) {
    return tasks.find((t) => t.id === id) || null;
  }

  function summary(t) {
    return {
      id: t.id,
      title: t.title,
      prompt: t.prompt,
      model: t.model,
      mode: t.mode,
      webSearch: !!t.webSearch,
      priority: t.priority || 0,
      status: t.status,
      steps: t.steps || [],
      result: t.result || "",
      error: t.error || "",
      resolvedModel: t.resolvedModel || "",
      provider: t.provider || "",
      ms: t.ms || 0,
      usage: t.usage || null,
      createdAt: t.createdAt,
      startedAt: t.startedAt || 0,
      finishedAt: t.finishedAt || 0,
      updatedAt: t.updatedAt,
    };
  }

  function list() {
    return tasks.map(summary);
  }

  function stats() {
    return {
      total: tasks.length,
      queued: tasks.filter((t) => t.status === "queued").length,
      running: tasks.filter((t) => t.status === "running").length,
      done: tasks.filter((t) => t.status === "done").length,
      failed: tasks.filter((t) => t.status === "failed").length,
      cancelled: tasks.filter((t) => t.status === "cancelled").length,
      concurrency: queue.concurrency,
      paused: queue.isPaused,
    };
  }

  function pushStep(task, label, detail = "") {
    task.steps ||= [];
    task.steps.push({ at: Date.now(), label: truncate(label, 80), detail: truncate(detail, 140) });
    if (task.steps.length > 24) task.steps.shift();
    task.updatedAt = Date.now();
    save();
  }

  function schedule(task) {
    const ctrl = new AbortController();
    controllers.set(task.id, ctrl);
    queue
      .add(
        async () => {
          if (ctrl.signal.aborted || task.status === "cancelled") return;
          task.status = "running";
          task.startedAt = Date.now();
          task.updatedAt = Date.now();
          task.error = "";
          pushStep(task, "Started", task.webSearch ? "Agent + web search" : "Agent task");
          try {
            const systemParts = [
              "You are a background task agent running autonomously in FusionRelay.",
              "Produce a clear, structured, actionable result using clean Markdown.",
              "Be concise, factual, and complete — no filler or follow-up questions.",
            ];
            if (task.mode === "think") {
              systemParts.push("Break down the problem carefully before giving the final recommendation.");
            }
            const messages = [
              { role: "system", content: systemParts.join(" ") },
              { role: "user", content: task.prompt },
            ];
            const { response, meta } = await router.runChat({
              messages,
              model: task.model || "auto",
              stream: false,
              style: "gpt",
              endpoint: "/api/tasks",
              webSearch: !!task.webSearch,
              signal: ctrl.signal,
              silent: false,
              onEvent: (ev) => {
                if (ev.type === "task") pushStep(task, "Task classified", `${ev.task} (${Math.round((ev.confidence || 0.8) * 100)}%)`);
                else if (ev.type === "web-plan") pushStep(task, "Searching web", (ev.queries || []).join(", "));
                else if (ev.type === "web") pushStep(task, "Sources fetched", `${ev.sources?.length || 0} source(s)`);
                else if (ev.type === "draft-done" && ev.ok) pushStep(task, "Draft ready", ev.model || "");
                else if (ev.type === "judge-start") pushStep(task, "Synthesizing", ev.model || "");
              },
            });
            if (ctrl.signal.aborted) {
              task.status = "cancelled";
              task.finishedAt = Date.now();
              task.updatedAt = Date.now();
              pushStep(task, "Cancelled");
              save();
              return;
            }
            task.result = response.choices?.[0]?.message?.content || "";
            task.resolvedModel = meta.resolvedModel || meta.model || "";
            task.provider = meta.providerName || meta.provider || "";
            task.usage = meta.usage || null;
            task.ms = Date.now() - task.startedAt;
            task.status = "done";
            task.finishedAt = Date.now();
            task.updatedAt = Date.now();
            pushStep(task, "Completed", `${(task.ms / 1000).toFixed(1)}s`);
            store.addLog({
              endpoint: "/api/tasks",
              type: "TASK",
              status: 200,
              ms: task.ms,
              promptTokens: task.usage?.prompt_tokens || 0,
              completionTokens: task.usage?.completion_tokens || 0,
              model: task.resolvedModel || task.model || "auto",
              provider: task.provider || "agent",
              note: `bg task done: "${truncate(task.title, 60)}"`,
              error: false,
            });
            store.save();
            save();
          } catch (e) {
            if (ctrl.signal.aborted || e?.name === "AbortError") {
              task.status = "cancelled";
              task.error = "";
              pushStep(task, "Cancelled");
            } else {
              task.status = "failed";
              task.error = truncate(e?.message || "Task failed", 260);
              pushStep(task, "Failed", task.error);
              store.addLog({
                endpoint: "/api/tasks",
                type: "TASK",
                status: 500,
                ms: task.startedAt ? Date.now() - task.startedAt : 0,
                model: task.model || "auto",
                provider: "agent",
                note: `bg task failed: "${truncate(task.title, 50)}" · ${truncate(task.error, 100)}`,
                error: true,
              });
              store.save();
            }
            task.ms = task.startedAt ? Date.now() - task.startedAt : 0;
            task.finishedAt = Date.now();
            task.updatedAt = Date.now();
            save();
          } finally {
            controllers.delete(task.id);
          }
        },
        { priority: Number(task.priority) || 0, signal: ctrl.signal },
      )
      .catch(() => {
        // Abort rejection is already handled inside the task callback.
        controllers.delete(task.id);
      });
  }

  function create({ prompt, title = "", model = "auto", mode = "agent", webSearch = false, priority = 0 }) {
    const cleanPrompt = String(prompt || "").trim();
    if (!cleanPrompt) throw new Error("Task prompt is required.");
    const now = Date.now();
    const task = {
      id: uid("tsk"),
      title: truncate(String(title || cleanPrompt.split(/\n+/)[0]).trim(), 72),
      prompt: cleanPrompt.slice(0, 8000),
      model: String(model || "auto").trim() || "auto",
      mode: ["agent", "think", "chat"].includes(mode) ? mode : "agent",
      webSearch: !!webSearch,
      priority: Math.max(-5, Math.min(10, Math.round(Number(priority) || 0))),
      status: "queued",
      steps: [{ at: now, label: "Queued", detail: "Waiting for worker" }],
      result: "",
      error: "",
      resolvedModel: "",
      provider: "",
      ms: 0,
      usage: null,
      createdAt: now,
      startedAt: 0,
      finishedAt: 0,
      updatedAt: now,
    };
    tasks.unshift(task);
    if (tasks.length > MAX_TASKS) tasks.length = MAX_TASKS;
    save();
    schedule(task);
    return summary(task);
  }

  function cancel(id) {
    const task = find(id);
    if (!task) return null;
    if (task.status === "done" || task.status === "failed" || task.status === "cancelled") return summary(task);
    const ctrl = controllers.get(id);
    task.status = "cancelled";
    task.finishedAt = Date.now();
    task.updatedAt = Date.now();
    pushStep(task, "Cancelled");
    if (ctrl) ctrl.abort();
    controllers.delete(id);
    save();
    return summary(task);
  }

  function retry(id) {
    const task = find(id);
    if (!task) return null;
    if (task.status === "running" || task.status === "queued") return summary(task);
    task.status = "queued";
    task.result = "";
    task.error = "";
    task.ms = 0;
    task.startedAt = 0;
    task.finishedAt = 0;
    task.updatedAt = Date.now();
    task.steps = [{ at: Date.now(), label: "Re-queued", detail: "Retrying task" }];
    save();
    schedule(task);
    return summary(task);
  }

  function remove(id) {
    const idx = tasks.findIndex((t) => t.id === id);
    if (idx < 0) return false;
    const ctrl = controllers.get(id);
    if (ctrl) ctrl.abort();
    controllers.delete(id);
    tasks.splice(idx, 1);
    save();
    return true;
  }

  function pause() {
    queue.pause();
    return stats();
  }

  function resume() {
    queue.start();
    return stats();
  }

  function close() {
    for (const ctrl of controllers.values()) ctrl.abort();
    controllers.clear();
    queue.clear();
    try {
      saveNow();
    } catch {}
  }

  return { list, stats, find: (id) => { const t = find(id); return t ? summary(t) : null; }, create, cancel, retry, remove, pause, resume, close };
}
