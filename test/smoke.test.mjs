import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../src/app.mjs";

const TINY_PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=";
const TINY_JPEG_B64 = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "fusionrelay-test-"));
}

async function startApp(dataDir) {
  const app = createApp({ dataDir });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const port = app.server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const key = app.store.gatewayKey();
  return {
    app,
    base,
    key,
    close: async () => {
      try {
        app.store.saveNow();
      } catch {}
      app.server.closeAllConnections?.();
      await new Promise((resolve) => app.server.close(resolve));
    },
  };
}

function gw(base, key, pathname, { method = "GET", body, headers = {} } = {}) {
  const h = { Authorization: `Bearer ${key}`, ...headers };
  if (body !== undefined) h["Content-Type"] = "application/json";
  return fetch(base + pathname, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
}

async function mgmt(base, pathname, { method = "GET", body, headers = {} } = {}) {
  const h = { ...headers };
  if (body !== undefined) h["Content-Type"] = "application/json";
  const res = await fetch(base + pathname, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { res, data };
}

function parseSse(text) {
  return String(text)
    .replace(/\r\n/g, "\n")
    .split("\n\n")
    .flatMap((block) => block.split("\n"))
    .filter((l) => l.startsWith("data:"))
    .map((l) => l.slice(5).trim())
    .filter((p) => p && p !== "[DONE]")
    .map((p) => {
      try {
        return JSON.parse(p);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

async function startFakeUpstream() {
  const calls = { chat: [], images: [], models: [], nvidia: [] };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString("utf8");
    let body = {};
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {}
    const url = new URL(req.url, "http://fake");
    const auth = req.headers.authorization || "";
    const json = (status, data, headers = {}) => {
      res.writeHead(status, { "Content-Type": "application/json", ...headers });
      res.end(JSON.stringify(data));
    };

    if (req.method === "GET" && url.pathname === "/v1/models") {
      calls.models.push(auth);
      if (auth.includes("bad-models")) return json(401, { error: { message: "invalid api key" } });
      return json(200, { object: "list", data: [{ id: "fake-chat" }, { id: "fake-fail" }, { id: "fake-ok" }, { id: "fake-image" }] });
    }

    if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
      calls.chat.push({ auth, body });
      if (auth.includes("key-bad-401")) return json(401, { error: { message: "invalid key" } });
      if (auth.includes("key-429")) return json(429, { error: { message: "rate limited" } }, { "Retry-After": "2" });
      if (body.model === "fake-fail") return json(500, { error: { message: "model exploded" } });
      const lastUser = [...(body.messages || [])].reverse().find((m) => m.role === "user");
      const content = typeof lastUser?.content === "string" ? lastUser.content : "";
      const text = `echo:${body.model}:${content}`;
      if (body.stream) {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        const parts = text.match(/.{1,7}/g) || [text];
        parts.forEach((piece, i) => {
          res.write(
            `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: body.model, choices: [{ index: 0, delta: i === 0 ? { role: "assistant", content: piece } : { content: piece }, finish_reason: null }] })}\n\n`,
          );
        });
        res.write(
          `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: body.model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 } })}\n\n`,
        );
        res.write("data: [DONE]\n\n");
        res.end();
        return;
      }
      return json(200, {
        id: "chatcmpl-fake",
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: body.model,
        choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
        usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
      });
    }

    if (req.method === "POST" && url.pathname === "/v1/images/generations") {
      calls.images.push({ auth, body });
      if (body.model === "fake-img-fail") return json(500, { error: { message: "image engine exploded" } });
      return json(200, { created: Math.floor(Date.now() / 1000), data: [{ b64_json: TINY_PNG_B64 }] });
    }

    if (req.method === "POST" && url.pathname.startsWith("/genai/")) {
      calls.nvidia.push({ auth, body, path: url.pathname });
      return json(200, { artifacts: [{ base64: TINY_JPEG_B64, finishReason: "SUCCESS" }] });
    }

    json(404, { error: { message: "not found " + url.pathname } });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    calls,
    close: async () => {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

/* ------------------------------------------------------------------ */

test("gateway auth, model list, demo chat (JSON + streaming), health", async () => {
  const dir = tmpDir();
  const s = await startApp(dir);
  try {
    const health = await mgmt(s.base, "/health");
    assert.equal(health.res.status, 200);
    assert.equal(health.data.ok, true);

    const noAuth = await fetch(`${s.base}/v1/models`);
    assert.equal(noAuth.status, 401);
    const noAuthBody = await noAuth.json();
    assert.equal(noAuthBody.error.code, "invalid_api_key");

    const wrong = await gw(s.base, "fr_wrong", "/v1/models");
    assert.equal(wrong.status, 401);

    const modelsRes = await gw(s.base, s.key, "/v1/models");
    assert.equal(modelsRes.status, 200);
    const models = await modelsRes.json();
    const ids = models.data.map((m) => m.id);
    assert.ok(ids.includes("auto"));
    assert.ok(ids.includes("fusion"));
    assert.ok(ids.includes("demo-gamma"));
    assert.ok(ids.includes("demo-image"));

    const badBody = await gw(s.base, s.key, "/v1/chat/completions", { method: "POST", body: { model: "auto" } });
    assert.equal(badBody.status, 400);

    const chatRes = await gw(s.base, s.key, "/v1/chat/completions", {
      method: "POST",
      body: { model: "auto", messages: [{ role: "user", content: "Reply with the single word: READY." }] },
    });
    assert.equal(chatRes.status, 200);
    assert.match(chatRes.headers.get("x-routed-via") || "", /Demo/);
    assert.ok(chatRes.headers.get("x-fallback-trail"));
    const chat = await chatRes.json();
    assert.equal(chat.object, "chat.completion");
    assert.match(chat.choices[0].message.content, /READY/);
    assert.ok(chat.usage.total_tokens > 0);
    assert.ok(chat.provider);

    // Streaming SSE
    const streamRes = await gw(s.base, s.key, "/v1/chat/completions", {
      method: "POST",
      body: { model: "auto", stream: true, messages: [{ role: "user", content: "Reply with the single word: READY." }] },
    });
    assert.equal(streamRes.status, 200);
    assert.match(streamRes.headers.get("content-type") || "", /text\/event-stream/);
    const raw = await streamRes.text();
    assert.match(raw, /data: \[DONE\]/);
    const chunks = parseSse(raw);
    assert.ok(chunks.length >= 2);
    const text = chunks.map((c) => c.choices?.[0]?.delta?.content || "").join("");
    assert.match(text, /READY/);
    assert.equal(chunks[chunks.length - 1].choices[0].finish_reason, "stop");

    // State snapshot
    const state = await mgmt(s.base, "/api/state");
    assert.equal(state.res.status, 200);
    assert.equal(state.data.gatewayKey, s.key);
    assert.equal(state.data.providers[0].name, "Demo (local)");
    assert.ok(state.data.logs.length >= 2);
    assert.ok(state.data.logs.some((l) => (l.type === "CHAT" || l.type === "FUSION") && l.status === 200));
    assert.equal(state.data.settings.strategy, "auto");
    assert.equal(state.data.settings.auto.backups, 3);
    assert.equal(state.data.settings.auto.fusion, true);
  } finally {
    await s.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("continuous round-robin key rotation, cooldown failover, and model failover", async () => {
  const fake = await startFakeUpstream();
  const dir = tmpDir();
  const s = await startApp(dir);
  try {
    // Provider with 3 keys and one model.
    const added = await mgmt(s.base, "/api/providers", {
      method: "POST",
      body: {
        type: "custom",
        name: "Fake Rotation",
        baseUrl: `${fake.base}/v1`,
        keys: ["key-one", "key-two", "key-three"],
        models: [{ remoteId: "fake-chat", kind: "chat" }],
      },
    });
    assert.equal(added.res.status, 201);
    const priorKeys = ["key-one", "key-two", "key-three"];
    const expectedOrder = [priorKeys[added.data.provider.rotation.cursor % 3], priorKeys[(added.data.provider.rotation.cursor + 1) % 3], priorKeys[(added.data.provider.rotation.cursor + 2) % 3]];

    const before = fake.calls.chat.length;
    for (let i = 0; i < 5; i++) {
      const r = await gw(s.base, s.key, "/v1/chat/completions", {
        method: "POST",
        body: { model: "fake-chat", messages: [{ role: "user", content: "ping " + i }] },
      });
      assert.equal(r.status, 200);
      const j = await r.json();
      assert.equal(j.choices[0].message.content, `echo:fake-chat:ping ${i}`);
    }
    const seen = fake.calls.chat.slice(before).map((c) => c.auth.replace("Bearer ", ""));
    assert.deepEqual(seen, [expectedOrder[0], expectedOrder[1], expectedOrder[2], expectedOrder[0], expectedOrder[1]]);
    assert.equal(new Set(seen.slice(0, 3)).size, 3, "three consecutive requests must use three different keys");

    const st1 = (await mgmt(s.base, "/api/state")).data;
    const prov1 = st1.providers.find((p) => p.name === "Fake Rotation");
    assert.equal(prov1.rotation.total, 5);

    // 429 on one key -> key cooldown, automatic retry with the next key in the same request.
    const added2 = await mgmt(s.base, "/api/providers", {
      method: "POST",
      body: {
        type: "custom",
        name: "Fake Cooldown",
        baseUrl: `${fake.base}/v1`,
        keys: ["key-429", "key-backup"],
        models: [{ remoteId: "fake-cooldown", kind: "chat" }],
      },
    });
    assert.equal(added2.res.status, 201);
    const p2 = added2.data.provider;
    // Align cursor to the 429 key, regardless of the stored starting cursor.
    // (The provider starts at cursor 0, so key-429 is tried first.)
    const chatBefore = fake.calls.chat.length;
    const failoverRes = await gw(s.base, s.key, "/v1/chat/completions", {
      method: "POST",
      body: { model: "fake-cooldown", messages: [{ role: "user", content: "hi" }] },
    });
    assert.equal(failoverRes.status, 200);
    const trail = failoverRes.headers.get("x-fallback-trail") || "";
    assert.match(trail, /429/);
    assert.match(trail, /200/);
    const fj = await failoverRes.json();
    assert.equal(fj.choices[0].message.content, "echo:fake-cooldown:hi");
    const attempts = fake.calls.chat.slice(chatBefore).filter((c) => c.body.model === "fake-cooldown");
    assert.equal(attempts.length, 2);
    assert.deepEqual(attempts.map((c) => c.auth.replace("Bearer ", "")), ["key-429", "key-backup"]);

    const st2 = (await mgmt(s.base, "/api/state")).data;
    const p2now = st2.providers.find((p) => p.id === p2.id);
    const k429 = p2now.keys.find((k) => k.label === "key 1");
    assert.ok(k429 && k429.coolingDown, "the 429 key must be cooling down");
    assert.equal(st2.logs[0].type, "CHAT");
    assert.equal(st2.logs[0].status, 200);
    assert.ok(st2.logs[0].trace.length === 2);
    assert.equal(st2.logs[0].trace[0].status, 429);

    // Next request must skip the cooling 429 key and use key-backup directly.
    const thirdBefore = fake.calls.chat.length;
    const third = await gw(s.base, s.key, "/v1/chat/completions", {
      method: "POST",
      body: { model: "fake-cooldown", messages: [{ role: "user", content: "again" }] },
    });
    assert.equal(third.status, 200);
    const thirdAttempts = fake.calls.chat.slice(thirdBefore).filter((c) => c.body.model === "fake-cooldown");
    assert.equal(thirdAttempts.length, 1);
    assert.equal(thirdAttempts[0].auth.replace("Bearer ", ""), "key-backup");
  } finally {
    await s.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // Separate fresh app: model-level failover on 5xx (fake-fail -> fake-ok).
  const fake2 = await startFakeUpstream();
  const dir2 = tmpDir();
  const s2 = await startApp(dir2);
  try {
    const state0 = (await mgmt(s2.base, "/api/state")).data;
    const demo = state0.providers.find((p) => p.isDemo);
    const del = await mgmt(s2.base, `/api/providers/${demo.id}`, { method: "DELETE" });
    assert.equal(del.res.status, 200);

    const add = await mgmt(s2.base, "/api/providers", {
      method: "POST",
      body: {
        type: "custom",
        name: "Fake Models",
        baseUrl: `${fake2.base}/v1`,
        keys: ["key-1"],
        models: [{ remoteId: "fake-fail", kind: "chat" }, { remoteId: "fake-ok", kind: "chat" }],
      },
    });
    assert.equal(add.res.status, 201);

    const r = await gw(s2.base, s2.key, "/v1/chat/completions", {
      method: "POST",
      body: { model: "auto:balanced", messages: [{ role: "user", content: "failover test" }] },
    });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.model, "fake-ok");
    assert.equal(j.choices[0].message.content, "echo:fake-ok:failover test");
    const trail = r.headers.get("x-fallback-trail") || "";
    assert.match(trail, /fake-fail/);
    assert.match(trail, /fake-ok/);
    const logs = (await mgmt(s2.base, "/api/state")).data.logs;
    assert.equal(logs[0].trace.length, 2);
    assert.equal(logs[0].trace[0].ok, false);
    assert.equal(logs[0].trace[0].model, "fake-fail");
    assert.equal(logs[0].trace[1].ok, true);
    assert.equal(logs[0].trace[1].model, "fake-ok");

    // Streaming through the fake upstream must also work.
    const sr = await gw(s2.base, s2.key, "/v1/chat/completions", {
      method: "POST",
      body: { model: "fake-ok", stream: true, messages: [{ role: "user", content: "stream me" }] },
    });
    assert.equal(sr.status, 200);
    const chunks = parseSse(await sr.text());
    const streamed = chunks.map((c) => c.choices?.[0]?.delta?.content || "").join("");
    assert.equal(streamed, "echo:fake-ok:stream me");
  } finally {
    await s2.close();
    await fake.close();
    await fake2.close();
    fs.rmSync(dir2, { recursive: true, force: true });
  }
});

test("decision routing, fusion synthesis (stream + JSON + quorum), typed decisions, bench", async () => {
  const dir = tmpDir();
  const s = await startApp(dir);
  try {
    // ---- Typed decisions API on the demo provider ----
    const decRes = await gw(s.base, s.key, "/v1/decisions", {
      method: "POST",
      body: {
        model: "auto",
        state: { request: { amount: 50, approved: true, risk: "low" } },
        questions: {
          action: { type: "choice", instructions: "What should we do?", options: ["approve", "review", "reject"] },
          safe: { type: "noul", instructions: "Is it approved and low risk?" },
          confidence: { type: "score", instructions: "How confident are you?" },
        },
      },
    });
    assert.equal(decRes.status, 200);
    const dec = await decRes.json();
    assert.equal(dec.object, "decision");
    assert.equal(dec.answers.action, "approve");
    assert.equal(dec.answers.safe, true);
    assert.ok(dec.answers.confidence >= 0 && dec.answers.confidence <= 1);

    const badQ = await gw(s.base, s.key, "/v1/decisions", { method: "POST", body: { state: {}, questions: { x: { type: "nope" } } } });
    assert.equal(badQ.status, 400);

    const decModels = await gw(s.base, s.key, "/v1/decisions/models");
    assert.equal(decModels.status, 200);
    assert.ok((await decModels.json()).data.length >= 2);

    // ---- Decision routing ----
    const putDec = await mgmt(s.base, "/api/settings", { method: "PUT", body: { strategy: "decision" } });
    assert.equal(putDec.res.status, 200);
    const dr = await gw(s.base, s.key, "/v1/chat/completions", {
      method: "POST",
      body: { model: "auto", messages: [{ role: "user", content: "Write a JavaScript function to reverse a string." }] },
    });
    assert.equal(dr.status, 200);
    const drj = await dr.json();
    assert.ok(drj.choices[0].message.content.length > 10);
    let logs = (await mgmt(s.base, "/api/state")).data.logs;
    assert.equal(logs[0].type, "DECISION");
    assert.ok(["smartest", "fastest", "balanced", "reliable"].includes(logs[0].decision.preset));
    assert.match(logs[0].note, /decision →/);

    // ---- Fusion: gateway JSON ----
    await mgmt(s.base, "/api/settings", { method: "PUT", body: { strategy: "fusion", fusion: { k: 3, quorum: 0 } } });
    const fr = await gw(s.base, s.key, "/v1/chat/completions", {
      method: "POST",
      body: { model: "fusion", messages: [{ role: "user", content: "Compare REST and GraphQL in two bullets." }] },
    });
    assert.equal(fr.status, 200);
    assert.match(fr.headers.get("x-routed-via") || "", /fusion/);
    assert.ok(fr.headers.get("x-fusion-judge"));
    const fj = await fr.json();
    assert.equal(fj.model, "fusion");
    assert.ok(fj.fusion.panel.length >= 2, "fusion panel should fan out to multiple demo models");
    assert.ok(fj.fusion.panel.every((p) => p.status === "ok"));
    assert.ok(fj.fusion.panel.every((p) => p.content.length > 20));
    assert.match(fj.choices[0].message.content, /Synthesized answer/);
    assert.ok(fj.usage.total_tokens > 0);

    logs = (await mgmt(s.base, "/api/state")).data.logs;
    assert.equal(logs[0].type, "FUSION");
    assert.equal(logs[0].status, 200);

    // ---- Fusion: UI SSE stream with draft events ----
    const uiRes = await fetch(`${s.base}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "auto", style: "concise", messages: [{ role: "user", content: "Explain API key rotation in one paragraph." }] }),
    });
    assert.equal(uiRes.status, 200);
    assert.match(uiRes.headers.get("content-type") || "", /text\/event-stream/);
    const events = parseSse(await uiRes.text());
    const types = events.map((e) => e.type);
    assert.ok(types.includes("draft-start"));
    assert.ok(types.includes("draft-done"));
    assert.ok(types.includes("judge-start"));
    assert.ok(types.includes("token"));
    assert.ok(types.includes("done"));
    const doneEv = events.find((e) => e.type === "done");
    assert.equal(doneEv.meta.model, "fusion");
    assert.ok(doneEv.content.length > 40);
    assert.ok(events.filter((e) => e.type === "draft-done" && e.ok).length >= 2);

    // ---- Fusion quorum: first good draft stops slow drafts ----
    await mgmt(s.base, "/api/settings", { method: "PUT", body: { fusion: { k: 3, quorum: 1 } } });
    const qr = await gw(s.base, s.key, "/v1/chat/completions", {
      method: "POST",
      body: { model: "fusion", messages: [{ role: "user", content: "Give one tip for reading logs." }] },
    });
    assert.equal(qr.status, 200);
    const qj = await qr.json();
    const statuses = qj.fusion.panel.map((p) => p.status);
    assert.ok(statuses.includes("ok"));
    assert.ok(statuses.includes("aborted"), "slow drafts should be aborted after quorum: " + statuses.join(","));
    assert.ok(qj.choices[0].message.content.length > 20);
    await mgmt(s.base, "/api/settings", { method: "PUT", body: { fusion: { quorum: 0 } } });

    // ---- Bench (demo provider) ----
    const bench = await mgmt(s.base, "/api/bench", { method: "POST", body: { model: "auto" } });
    assert.equal(bench.res.status, 200);
    assert.equal(bench.data.bench.total, 3);
    assert.equal(bench.data.bench.passed, 3, JSON.stringify(bench.data.bench.results));
    const benchLog = bench.data.state.logs[0];
    assert.equal(benchLog.type, "BENCH");
    assert.equal(benchLog.status, 200);
    assert.match(benchLog.note, /3\/3 passed \(chat, code, reasoning\)/);
  } finally {
    await s.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("images: demo SVG + studio SSE + OpenAI-compatible + NVIDIA genai adapter + saved files", async () => {
  const fake = await startFakeUpstream();
  const dir = tmpDir();
  const s = await startApp(dir);
  try {
    // 1. Gateway image with demo model (auto).
    const imgRes = await gw(s.base, s.key, "/v1/images/generations", {
      method: "POST",
      body: { model: "auto", prompt: "a calm blue lake at dawn", size: "1024x1024", n: 1 },
    });
    assert.equal(imgRes.status, 200);
    const imgJson = await imgRes.json();
    assert.equal(imgJson.data.length, 1);
    assert.match(imgJson.data[0].url, /\/generated\/img_.*\.svg$/);
    const fileRes = await fetch(imgJson.data[0].url);
    assert.equal(fileRes.status, 200);
    assert.match(fileRes.headers.get("content-type") || "", /image\/svg\+xml/);
    const svg = await fileRes.text();
    assert.match(svg, /^<svg/);
    assert.match(svg, /a calm blue lake/);

    // b64_json response format
    const b64Res = await gw(s.base, s.key, "/v1/images/generations", {
      method: "POST",
      body: { model: "demo-image", prompt: "b64 test", response_format: "b64_json", size: "768x1344" },
    });
    assert.equal(b64Res.status, 200);
    const b64Json = await b64Res.json();
    assert.ok(b64Json.data[0].b64_json && b64Json.data[0].b64_json.length > 200);
    assert.equal(Buffer.from(b64Json.data[0].b64_json, "base64").toString("utf8").slice(0, 4), "<svg");
    assert.equal(b64Json.meta.width, 768);
    assert.equal(b64Json.meta.height, 1344);

    // Missing prompt
    const badPrompt = await gw(s.base, s.key, "/v1/images/generations", { method: "POST", body: { prompt: "  " } });
    assert.equal(badPrompt.status, 400);

    // 2. Studio SSE (UI): live progress events and saved image.
    const studioRes = await fetch(`${s.base}/api/images/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "floating islands at sunrise", model: "auto", aspect: "16:9", n: 1 }),
    });
    assert.equal(studioRes.status, 200);
    const studioEvents = parseSse(await studioRes.text());
    const studioTypes = studioEvents.map((e) => e.type);
    assert.ok(studioTypes.includes("stage"));
    assert.ok(studioTypes.includes("progress"));
    assert.ok(studioTypes.includes("image"));
    assert.ok(studioTypes.includes("done"));
    const done = studioEvents.find((e) => e.type === "done");
    assert.equal(done.meta.width, 1344);
    assert.equal(done.meta.height, 768);
    assert.equal(done.images.length, 1);
    assert.ok(done.gallery.some((g) => g.id === done.images[0].id));

    // 3. Add OpenAI-compatible image provider with two keys -> rotation across images.
    const addImg = await mgmt(s.base, "/api/providers", {
      method: "POST",
      body: {
        type: "custom",
        name: "Fake Images",
        baseUrl: `${fake.base}/v1`,
        keys: ["img-key-1", "img-key-2"],
        models: [{ remoteId: "fake-image", kind: "image" }],
      },
    });
    assert.equal(addImg.res.status, 201);
    const fakeBefore = fake.calls.images.length;
    const multi = await gw(s.base, s.key, "/v1/images/generations", {
      method: "POST",
      body: { model: "fake-image", prompt: "two pixels", n: 2, size: "1024x1024" },
    });
    assert.equal(multi.status, 200);
    const multiJson = await multi.json();
    assert.equal(multiJson.data.length, 2);
    assert.match(multiJson.data[0].url, /\/generated\/img_.*\.png$/);
    const seenKeys = fake.calls.images.slice(fakeBefore).map((c) => c.auth.replace("Bearer ", ""));
    assert.deepEqual(seenKeys, ["img-key-1", "img-key-2"]);
    assert.equal(fake.calls.images[fakeBefore].body.response_format, "b64_json");
    const pngRes = await fetch(multiJson.data[0].url);
    assert.equal(pngRes.headers.get("content-type"), "image/png");

    // 4. NVIDIA genai adapter (fake upstream, real request shape).
    const addNv = await mgmt(s.base, "/api/providers", {
      method: "POST",
      body: {
        type: "nvidia",
        name: "NVIDIA Fake",
        baseUrl: `${fake.base}/v1`,
        imageBaseUrl: `${fake.base}/genai`,
        keys: ["nvapi-test-key-1", "nvapi-test-key-2"],
        models: [
          { remoteId: "black-forest-labs/flux.1-schnell", kind: "image" },
          { remoteId: "nvidia/fake-chat", kind: "chat" },
        ],
      },
    });
    assert.equal(addNv.res.status, 201);
    const nvBefore = fake.calls.nvidia.length;
    const nvRes = await gw(s.base, s.key, "/v1/images/generations", {
      method: "POST",
      body: { model: "black-forest-labs/flux.1-schnell", prompt: "nvidia flux test", size: "1344x768" },
    });
    assert.equal(nvRes.status, 200);
    const nvJson = await nvRes.json();
    assert.equal(nvJson.provider, "NVIDIA Fake");
    assert.match(nvJson.data[0].url, /\/generated\/img_.*\.jpg$/);
    const nvCall = fake.calls.nvidia[nvBefore];
    assert.equal(nvCall.path, "/genai/black-forest-labs/flux.1-schnell");
    assert.match(nvCall.auth, /^Bearer nvapi-test-key-/);
    assert.equal(nvCall.body.prompt, "nvidia flux test");
    assert.equal(nvCall.body.width, 1344);
    assert.equal(nvCall.body.height, 768);
    assert.ok(nvCall.body.steps <= 4);
    const jpgRes = await fetch(nvJson.data[0].url);
    assert.equal(jpgRes.headers.get("content-type"), "image/jpeg");

    // Chat on the same NVIDIA provider rotates to the next key.
    const nvChat = await gw(s.base, s.key, "/v1/chat/completions", {
      method: "POST",
      body: { model: "nvidia/fake-chat", messages: [{ role: "user", content: "hello nvidia" }] },
    });
    assert.equal(nvChat.status, 200);
    const nvChatJson = await nvChat.json();
    assert.equal(nvChatJson.choices[0].message.content, "echo:nvidia/fake-chat:hello nvidia");
    const nvKeyUsed = nvChat.headers.get("x-key-rotation") || "";
    assert.ok(nvKeyUsed.length > 0);
    const nvChatCall = fake.calls.chat[fake.calls.chat.length - 1];
    assert.match(nvChatCall.auth, /^Bearer nvapi-test-key-/);
    assert.notEqual(nvCall.auth, nvChatCall.auth, "consecutive calls on one provider should rotate keys");

    // State now lists saved images.
    const state = (await mgmt(s.base, "/api/state")).data;
    assert.ok(state.images.length >= 4);
    assert.ok(state.images.every((im) => !("b64" in im) || !im.b64));
  } finally {
    await s.close();
    await fake.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("persistence, encrypted keys at rest, secret redaction, rotation cursor survives restart", async () => {
  const fake = await startFakeUpstream();
  const dir = tmpDir();
  let s = await startApp(dir);
  const SECRET = "nvapi-super-secret-value-987654321";
  const firstKey = s.key;
  try {
    const add = await mgmt(s.base, "/api/providers", {
      method: "POST",
      body: {
        type: "nvidia",
        name: "NVIDIA Persist",
        baseUrl: `${fake.base}/v1`,
        imageBaseUrl: `${fake.base}/genai`,
        keys: [SECRET, "nvapi-second-secret-111122223333"],
        models: [{ remoteId: "nvidia/persist-chat", kind: "chat" }],
      },
    });
    assert.equal(add.res.status, 201);
    const pid = add.data.provider.id;

    // Two requests -> two different keys; cursor should be at 0 again after 2 rotations.
    const r1 = await gw(s.base, s.key, "/v1/chat/completions", { method: "POST", body: { model: "nvidia/persist-chat", messages: [{ role: "user", content: "one" }] } });
    const r2 = await gw(s.base, s.key, "/v1/chat/completions", { method: "POST", body: { model: "nvidia/persist-chat", messages: [{ role: "user", content: "two" }] } });
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    const k1 = fake.calls.chat[fake.calls.chat.length - 2].auth;
    const k2 = fake.calls.chat[fake.calls.chat.length - 1].auth;
    assert.notEqual(k1, k2);
    assert.equal(k1, `Bearer ${SECRET}`);

    // State never exposes plaintext keys.
    const stateText = JSON.stringify((await mgmt(s.base, "/api/state")).data);
    assert.ok(!stateText.includes(SECRET), "state snapshot must not contain plaintext provider keys");

    // on-disk file is encrypted.
    const rawFile = fs.readFileSync(path.join(dir, "state.json"), "utf8");
    assert.ok(!rawFile.includes(SECRET), "state.json must not contain plaintext provider keys");
    assert.match(rawFile, /"enc": "v1\./);

    // Restart the app against the same data directory.
    await s.close();
    s = await startApp(dir);
    assert.equal(s.key, firstKey, "gateway key persists across restarts");
    const st = (await mgmt(s.base, "/api/state")).data;
    const p = st.providers.find((x) => x.id === pid);
    assert.ok(p, "provider persists");
    assert.equal(p.name, "NVIDIA Persist");
    assert.equal(p.keys.length, 2);
    assert.equal(p.rotation.total, 2);

    // Third request continues the rotation: key index 0 again (cursor persisted).
    const r3 = await gw(s.base, s.key, "/v1/chat/completions", { method: "POST", body: { model: "nvidia/persist-chat", messages: [{ role: "user", content: "three" }] } });
    assert.equal(r3.status, 200);
    const k3 = fake.calls.chat[fake.calls.chat.length - 1].auth;
    assert.equal(k3, `Bearer ${SECRET}`, "rotation cursor should resume from where it stopped");

    // Provider test endpoint works against the fake upstream model list.
    const testRes = await mgmt(s.base, `/api/providers/${pid}/test`, { method: "POST" });
    assert.equal(testRes.res.status, 200);
    assert.equal(testRes.data.result.ok, true);
    assert.equal(testRes.data.result.source, "models+chat");
    assert.ok(testRes.data.result.count >= 4);
    assert.equal(testRes.data.result.chat.ok, true);

    // Gateway key regeneration invalidates the old key.
    const regen = await mgmt(s.base, "/api/gateway-key/regenerate", { method: "POST" });
    assert.equal(regen.res.status, 200);
    const newKey = regen.data.state.gatewayKey;
    assert.notEqual(newKey, firstKey);
    assert.equal((await gw(s.base, firstKey, "/v1/models")).status, 401);
    assert.equal((await gw(s.base, newKey, "/v1/models")).status, 200);
  } finally {
    await s.close();
    await fake.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("NVIDIA_API_KEY env auto-import, no duplicate on restart, dashboard CORS guard", async () => {
  const dir = tmpDir();
  const SECRET = "nvapi-env-import-secret-123456789";
  const prev = process.env.NVIDIA_API_KEY;
  process.env.NVIDIA_API_KEY = SECRET;
  let s = null;
  try {
    s = await startApp(dir);
    const st = (await mgmt(s.base, "/api/state")).data;
    const nv = st.providers.find((p) => p.type === "nvidia");
    assert.ok(nv, "NVIDIA provider should be imported from NVIDIA_API_KEY");
    assert.equal(nv.name, "NVIDIA NIM");
    assert.equal(nv.keys.length, 1);
    assert.equal(nv.baseUrl, "https://integrate.api.nvidia.com/v1");
    assert.equal(nv.imageBaseUrl, "https://ai.api.nvidia.com/v1/genai");
    assert.ok(nv.models.some((m) => m.chat && m.remoteId.includes("nemotron")));
    assert.ok(nv.models.some((m) => m.image && m.remoteId === "black-forest-labs/flux.1-schnell"));
    assert.ok(!JSON.stringify(st).includes(SECRET), "snapshot must not leak the env key");
    assert.ok(!fs.readFileSync(path.join(dir, "state.json"), "utf8").includes(SECRET), "state.json must encrypt the env key");

    // Restart: the env key must not create a second NVIDIA provider.
    await s.close();
    s = await startApp(dir);
    const st2 = (await mgmt(s.base, "/api/state")).data;
    assert.equal(st2.providers.filter((p) => p.type === "nvidia").length, 1);
    assert.equal(st2.providers.filter((p) => p.type === "nvidia")[0].keys.length, 1);

    // Gateway API allows CORS (for browser-based OpenAI clients).
    const gwCors = await fetch(`${s.base}/v1/models`, { headers: { Authorization: `Bearer ${s.key}`, Origin: "https://example.test" } });
    assert.equal(gwCors.status, 200);
    assert.equal(gwCors.headers.get("access-control-allow-origin"), "*");

    // Dashboard API rejects cross-origin browser requests and sends no CORS allow header.
    const evil = await mgmt(s.base, "/api/state", { headers: { Origin: "https://evil.test" } });
    assert.equal(evil.res.status, 403);
    assert.equal(evil.res.headers.get("access-control-allow-origin"), null);
    const sameOrigin = await mgmt(s.base, "/api/state", { headers: { Origin: s.base } });
    assert.equal(sameOrigin.res.status, 200);
    const noOrigin = await mgmt(s.base, "/api/state");
    assert.equal(noOrigin.res.status, 200);
  } finally {
    if (prev === undefined) delete process.env.NVIDIA_API_KEY;
    else process.env.NVIDIA_API_KEY = prev;
    if (s) await s.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("demo builds a sample index.html page for the live preview", async () => {
  const dir = tmpDir();
  const s = await startApp(dir);
  try {
    const page = await gw(s.base, s.key, "/v1/chat/completions", {
      method: "POST",
      body: { model: "auto", messages: [{ role: "user", content: "Show me a sample index.html landing page for a coffee shop." }] },
    });
    assert.equal(page.status, 200);
    const pageText = (await page.json()).choices[0].message.content;
    assert.match(pageText, /```html/);
    assert.match(pageText, /<!DOCTYPE html>/i);
    assert.match(pageText, /<title>[^<]+<\/title>/i);
    assert.match(pageText, /<script>[\s\S]*<\/script>/i);
    assert.match(pageText, /<\/html>/i);

    const fused = await gw(s.base, s.key, "/v1/chat/completions", {
      method: "POST",
      body: { model: "fusion", messages: [{ role: "user", content: "Show me a sample index.html landing page for a coffee shop." }] },
    });
    assert.equal(fused.status, 200);
    const fusedText = (await fused.json()).choices[0].message.content;
    assert.match(fusedText, /```html/);
    assert.match(fusedText, /<!DOCTYPE html>/i);
    assert.match(fusedText, /<\/html>/i);

    // Normal code requests must stay normal code (no page).
    const code = await gw(s.base, s.key, "/v1/chat/completions", {
      method: "POST",
      body: { model: "auto", messages: [{ role: "user", content: "Write a debounce function in JavaScript." }] },
    });
    const codeText = (await code.json()).choices[0].message.content;
    assert.match(codeText, /```js/);
    assert.ok(!/<!DOCTYPE html>/i.test(codeText));
  } finally {
    await s.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("demo preview formats: image, PDF, document, site links, plus local demo assets", async () => {
  const dir = tmpDir();
  const s = await startApp(dir);
  const ask = async (content, model = "auto") => {
    const res = await gw(s.base, s.key, "/v1/chat/completions", { method: "POST", body: { model, messages: [{ role: "user", content }] } });
    assert.equal(res.status, 200);
    return (await res.json()).choices[0].message.content;
  };
  try {
    const pdf = await ask("Show me a sample PDF report.");
    assert.match(pdf, /\[Sample report \(PDF\)\]\(\/demo-assets\/sample\.pdf\)/);

    const image = await ask("Show me an image of a mountain lake.");
    assert.match(image, /!\[Aurora over the lake/);
    assert.match(image, /\(\/demo-assets\/sample-image\.svg\)/);

    const doc = await ask("Show a sample document brief.");
    assert.match(doc, /\[Project brief \(Markdown\)\]\(\/demo-assets\/sample\.md\)/);

    const site = await ask("Preview https://example.com please.");
    assert.match(site, /\]\(https:\/\/example\.com\)/);

    // Fusion keeps the preview link instead of flattening it into bullets.
    const fusedImage = await ask("Show me an image of a mountain lake.", "fusion");
    assert.match(fusedImage, /!\[Aurora over the lake/);
    assert.match(fusedImage, /\/demo-assets\/sample-image\.svg/);

    const fusedPdf = await ask("Show me a sample PDF report.", "fusion");
    assert.match(fusedPdf, /\/demo-assets\/sample\.pdf/);

    // Sample assets are served with the right type for the preview panel.
    const pdfRes = await fetch(`${s.base}/demo-assets/sample.pdf`);
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get("content-type"), "application/pdf");
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(pdfBytes.subarray(0, 5).toString("latin1"), "%PDF-");
    assert.match(pdfBytes.toString("latin1"), /%%EOF\s*$/);

    const mdRes = await fetch(`${s.base}/demo-assets/sample.md`);
    assert.equal(mdRes.status, 200);
    assert.match(mdRes.headers.get("content-type"), /^text\/markdown/);
    assert.match(await mdRes.text(), /^# Project brief/);

    const imgRes = await fetch(`${s.base}/demo-assets/sample-image.svg`);
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get("content-type"), "image/svg+xml");
    assert.match(await imgRes.text(), /<svg[\s>]/);
  } finally {
    await s.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("auto task router: decision marks, task models, 3 backups, image task, clear errors", async () => {
  const fake = await startFakeUpstream();
  const dir = tmpDir();
  const s = await startApp(dir);
  try {
    // 1. "Run task tests": the demo decision model marks every model for IMG / CODE / LONG / CHAT.
    const rated = await mgmt(s.base, "/api/ratings/run", { method: "POST" });
    assert.equal(rated.res.status, 200);
    assert.equal(rated.data.ratings.source, "decision");
    assert.match(rated.data.ratings.by, /demo-gamma/);
    assert.ok(rated.data.ratings.marked >= 3);
    const st0 = rated.data.state;
    const gamma = st0.models.find((m) => m.remoteId === "demo-gamma");
    assert.equal(gamma.ratings.source, "decision");
    assert.ok(gamma.ratings.long >= 90, "demo-gamma should get a high LONG mark: " + JSON.stringify(gamma.ratings));
    assert.ok(gamma.ratings.code >= 80 && gamma.ratings.chat >= 80);
    const demoImage = st0.models.find((m) => m.remoteId === "demo-image");
    assert.ok(demoImage.ratings.img >= 60);
    assert.equal(st0.ratingsRun.source, "decision");

    // 2. Replace the demo provider with a fake lab that has task-specific model names.
    const demo = st0.providers.find((p) => p.isDemo);
    assert.equal((await mgmt(s.base, `/api/providers/${demo.id}`, { method: "DELETE" })).res.status, 200);
    const add = await mgmt(s.base, "/api/providers", {
      method: "POST",
      body: {
        type: "custom",
        name: "Auto Lab",
        baseUrl: `${fake.base}/v1`,
        keys: ["key-auto"],
        models: [
          { remoteId: "qwen3-coder-30b-a3b", kind: "chat" },
          { remoteId: "deepseek-r1", kind: "chat" },
          { remoteId: "meta-llama-3.3-70b-instruct", kind: "chat" },
          { remoteId: "mistral-large-2411", kind: "chat" },
          { remoteId: "fake-fail", kind: "chat" },
          { remoteId: "flux.1-dev", kind: "image" },
        ],
      },
    });
    assert.equal(add.res.status, 201);
    const pid = add.data.provider.id;
    // k=1: one panel draft + judge, so the next three models are listed as backups.
    assert.equal((await mgmt(s.base, "/api/settings", { method: "PUT", body: { fusion: { k: 1, quorum: 0 } } })).res.status, 200);

    const ask = async (content, model = "auto") => {
      const res = await gw(s.base, s.key, "/v1/chat/completions", { method: "POST", body: { model, messages: [{ role: "user", content }] } });
      return { res, json: await res.json() };
    };

    // 3. Code task: coder model drafts, reasoning model (decision model) judges, 3 backups listed.
    const code = await ask("Write a JavaScript function to reverse a string.");
    assert.equal(code.res.status, 200, JSON.stringify(code.json));
    assert.equal(code.json.task, "code");
    assert.equal(code.json.auto.task, "code");
    assert.equal(code.json.auto.fusion, true);
    assert.equal(code.json.auto.judge.model, "deepseek-r1");
    assert.equal(code.json.auto.panel[0].model, "qwen3-coder-30b-a3b");
    assert.equal(code.json.auto.panel[0].rating, 93);
    assert.equal(code.json.auto.backups.length, 3, "three backups must be planned: " + JSON.stringify(code.json.auto.backups));
    assert.equal(code.json.auto.backups[0].model, "meta-llama-3.3-70b-instruct");
    assert.ok(code.json.auto.backups.some((b) => b.model === "fake-fail"));
    let logs = (await mgmt(s.base, "/api/state")).data.logs;
    assert.equal(logs[0].type, "FUSION");
    assert.equal(logs[0].strategy, "auto");
    assert.equal(logs[0].task, "code");
    assert.match(logs[0].note, /task CODE/);
    assert.match(logs[0].note, /3 backup\(s\)/);

    // 4. Long-text task: the reasoning model is the judge; panel picks the best other long-text model.
    const long = await ask("Explain step by step why the sky is blue, then compare two explanations.");
    assert.equal(long.res.status, 200, JSON.stringify(long.json));
    assert.equal(long.json.task, "long");
    assert.equal(long.json.auto.judge.model, "deepseek-r1");
    // The panel holds an 80+ LONG model (llama-70b or qwen-coder); the coder never judges a LONG task.
    assert.ok(["meta-llama-3.3-70b-instruct", "qwen3-coder-30b-a3b"].includes(long.json.auto.panel[0].model), JSON.stringify(long.json.auto.panel));
    assert.ok(long.json.auto.panel[0].rating >= 80);
    assert.ok(long.json.auto.backups.length >= 2);

    // 5. Image task: generates a real image with the best image model and shows it inline.
    const img = await ask("Generate an image of a red fox in snow.");
    assert.equal(img.res.status, 200, JSON.stringify(img.json));
    assert.equal(img.json.task, "image");
    assert.equal(img.json.model, "flux.1-dev");
    assert.match(img.json.choices[0].message.content, /!\[.*\]\(\/generated\/img_[^)]+\.(png|jpg|svg)\)/);
    assert.equal(img.json.auto.task, "image");
    const stateAfterImg = (await mgmt(s.base, "/api/state")).data;
    assert.ok(stateAfterImg.images.length >= 1);
    assert.match(stateAfterImg.logs[0].note, /task IMAGE/);

    // 6. Clear errors: no image model, wrong model kind, unknown model.
    assert.equal((await mgmt(s.base, "/api/models", { method: "PATCH", body: { key: `${pid}::flux.1-dev`, patch: { enabled: false } } })).res.status, 200);
    const noImg = await ask("Generate an image of a red fox in snow.");
    assert.equal(noImg.res.status, 503);
    assert.equal(noImg.json.error.code, "no_model_for_task");
    assert.match(noImg.json.error.message, /image model/i);

    const wrongKind = await ask("hello", "flux.1-dev");
    assert.equal(wrongKind.res.status, 400);
    assert.equal(wrongKind.json.error.code, "wrong_model_kind");

    const missing = await ask("hello", "nope-model-x");
    assert.equal(missing.res.status, 404);
    assert.equal(missing.json.error.code, "model_not_found");
    assert.match(missing.json.error.message, /not configured/);

    // 7. With auto fusion off, the best model answers directly and backups still apply.
    assert.equal((await mgmt(s.base, "/api/settings", { method: "PUT", body: { auto: { fusion: false } } })).res.status, 200);
    const chat = await ask("What is the capital of France?");
    assert.equal(chat.res.status, 200, JSON.stringify(chat.json));
    assert.equal(chat.json.task, "chat");
    assert.equal(chat.json.auto.fusion, false);
    assert.equal(chat.json.auto.panel.length, 0);
    assert.equal(chat.json.auto.backups.length, 3);
    logs = (await mgmt(s.base, "/api/state")).data.logs;
    assert.equal(logs[0].type, "CHAT");
    assert.equal(logs[0].strategy, "auto");
    assert.match(logs[0].note, /task CHAT/);
  } finally {
    await s.close();
    await fake.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("provider test checks chat, a refused token is blocked, and healthy providers still answer", async () => {
  const fake = await startFakeUpstream();
  const dir = tmpDir();
  const s = await startApp(dir);
  try {
    const add = await mgmt(s.base, "/api/providers", {
      method: "POST",
      body: { type: "custom", name: "Blocked Lab", baseUrl: `${fake.base}/v1`, keys: ["key-bad-401"], models: [{ remoteId: "fake-chat", kind: "chat" }] },
    });
    assert.equal(add.res.status, 201);
    const pid = add.data.provider.id;

    // Test: model list works on this fake, but the chat probe is refused (401) -> test fails with the chat error.
    const tested = await mgmt(s.base, `/api/providers/${pid}/test`, { method: "POST" });
    assert.equal(tested.res.status, 200);
    assert.equal(tested.data.result.ok, false);
    assert.equal(tested.data.result.chatFailed, true);
    assert.match(tested.data.result.error, /chat failed on fake-chat/);
    assert.match(tested.data.result.error, /invalid key/);
    assert.match(tested.data.result.hint, /Create a new token/);
    assert.equal(tested.data.provider.status, "error");
    assert.ok(tested.data.provider.chatBlocked, "a refused token must block the provider for chat");

    // Auto chat skips the blocked provider and answers from the demo provider.
    const beforeCalls = fake.calls.chat.length;
    const ok = await gw(s.base, s.key, "/v1/chat/completions", { method: "POST", body: { model: "auto", messages: [{ role: "user", content: "Reply with the single word: READY." }] } });
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get("x-routed-via") || "", /Demo/);
    assert.equal(fake.calls.chat.length, beforeCalls, "blocked provider must not receive chat traffic");

    // Asking for the blocked model directly gives the real reason.
    const direct = await gw(s.base, s.key, "/v1/chat/completions", { method: "POST", body: { model: "fake-chat", messages: [{ role: "user", content: "hi" }] } });
    assert.equal(direct.status, 503);
    const dj = await direct.json();
    assert.equal(dj.error.code, "provider_blocked");
    assert.match(dj.error.message, /refused chat/i);

    // A fresh key clears the block, and the model answers again.
    const addKey = await mgmt(s.base, `/api/providers/${pid}/keys`, { method: "POST", body: { keys: ["key-good-2"] } });
    assert.equal(addKey.res.status, 200);
    assert.equal(addKey.data.provider.chatBlocked, null);
    const healed = await gw(s.base, s.key, "/v1/chat/completions", { method: "POST", body: { model: "fake-chat", messages: [{ role: "user", content: "hello again" }] } });
    assert.equal(healed.status, 200);
    assert.equal((await healed.json()).choices[0].message.content, "echo:fake-chat:hello again");
  } finally {
    await s.close();
    await fake.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("web search parsers turn engine HTML and JSON into clean results", async () => {
  const { parseDuckDuckGo, parseBing, parseWikipedia, queriesFromText } = await import("../src/search.mjs");
  const ddg = `<div class="result results_links web-result"><a rel="nofollow" class="result__a" href="https://nodejs.org/en/download">Download <b>Node.js</b></a><a class="result__snippet" href="https://nodejs.org/en/download">Get Node.js for Windows</a></div>
    <div class="result results_links web-result"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fpage">Example page</a><a class="result__snippet">A page</a></div>`;
  const d = parseDuckDuckGo(ddg);
  assert.equal(d.length, 2);
  assert.equal(d[0].url, "https://nodejs.org/en/download");
  assert.equal(d[0].title, "Download Node.js");
  assert.equal(d[0].snippet, "Get Node.js for Windows");
  assert.equal(d[1].url, "https://example.com/page");

  const target = "https://www.wikipedia.org/";
  const enc = "a1" + Buffer.from(target).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const bing = `<li class="b_algo"><h2><a target="_blank" href="https://www.bing.com/ck/a?!&amp;&amp;p=x&amp;u=${enc}&amp;ntb=1">Wikipedia</a></h2><div class="b_caption"><p class="b_lineclamp2">Free encyclopedia</p></div></li>`;
  const b = parseBing(bing);
  assert.equal(b.length, 1);
  assert.equal(b[0].url, target);
  assert.equal(b[0].snippet, "Free encyclopedia");

  const w = parseWikipedia({ query: { search: [{ title: "Node.js", snippet: "<span>JavaScript</span> runtime" }] } });
  assert.equal(w[0].url, "https://en.wikipedia.org/wiki/Node.js");
  assert.equal(w[0].snippet, "JavaScript runtime");

  assert.deepEqual(queriesFromText("Search the web for Node.js LTS"), ["Node.js LTS"]);
});

test("local tools: terminal runs commands, files stay in the project, browser proxy adds a base", async () => {
  const dir = tmpDir();
  const s = await startApp(dir);
  const probe = path.join("public", "__smoke_tools_test.txt");
  const probeAbs = path.join(process.cwd(), probe);
  try {
    // Terminal: SSE output and exit code.
    const tr = await fetch(s.base + "/api/terminal/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command: "echo fusion-term-ok" }),
    });
    assert.equal(tr.status, 200);
    const tev = parseSse(await tr.text());
    const outText = tev.filter((e) => e.type === "out").map((e) => e.text).join("");
    assert.match(outText, /fusion-term-ok/);
    assert.equal(tev.find((e) => e.type === "exit").code, 0);

    const empty = await mgmt(s.base, "/api/terminal/run", { method: "POST", body: { command: "  " } });
    assert.equal(empty.res.status, 400);

    // Files: list, read, write, path guard, protected data folder.
    const list = await mgmt(s.base, "/api/files/list");
    assert.equal(list.res.status, 200);
    assert.ok(list.data.entries.some((e) => e.name === "package.json" && !e.dir));
    assert.ok(!list.data.entries.some((e) => e.name.startsWith(".")));
    const read = await mgmt(s.base, "/api/files/read?path=" + encodeURIComponent("package.json"));
    assert.equal(read.res.status, 200);
    assert.equal(read.data.binary, false);
    assert.match(read.data.text, /"name": "fusionrelay"/);
    const outside = await mgmt(s.base, "/api/files/read?path=" + encodeURIComponent("../outside.txt"));
    assert.equal(outside.res.status, 400);
    const guarded = await mgmt(s.base, "/api/files/write", { method: "PUT", body: { path: "data/state.json", content: "x" } });
    assert.equal(guarded.res.status, 400);
    const wrote = await mgmt(s.base, "/api/files/write", { method: "PUT", body: { path: probe, content: "fusion file ok" } });
    assert.equal(wrote.res.status, 200);
    assert.equal(wrote.data.size, 14);
    assert.equal(fs.readFileSync(probeAbs, "utf8"), "fusion file ok");
    const readBack = await mgmt(s.base, "/api/files/read?path=" + encodeURIComponent(probe));
    assert.equal(readBack.data.text, "fusion file ok");

    // Browser proxy: fetches the page, injects a base, refuses non-http links.
    const page = await fetch(s.base + "/api/browser/page?url=" + encodeURIComponent(s.base + "/"));
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type") || "", /text\/html/);
    const html = await page.text();
    assert.match(html, /<base href="http:\/\/127\.0\.0\.1:\d+\/">/);
    assert.match(html, /<title>FusionRelay<\/title>/);
    const bad = await fetch(s.base + "/api/browser/page?url=" + encodeURIComponent("ftp://example.com"));
    assert.equal(bad.status, 400);
  } finally {
    try {
      fs.unlinkSync(probeAbs);
    } catch {}
    await s.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("visual audit catches JS errors, rAF freezes, canvas clipping, medium mismatch, and missing focal elements", async () => {
  const { auditHtmlReplication } = await import("../src/visual.mjs");
  const bp = [
    "MEDIUM: Unicode/Braille character-art grid on dark water background",
    "PALETTE: #070d0a, bright green, white, orange-red, black, gold, purple",
    "LAYOUT & OBJECTS: 4 koi fish around center lime lily pad with white pixel toaster, 2 purple lotus flowers",
    "MUST_INCLUDE: 4 koi fish, center lily pad, white pixel toaster, lotus flowers",
  ].join("\n");

  const broken = auditHtmlReplication(
    "```html\n<!doctype html><html><body><canvas id='c'></canvas><script>const WIDTH=400,HEIGHT=600;function loop(){if(t<10)return;requestAnimationFrame(loop);}const x=;</script></body></html>\n```",
    bp,
  );
  assert.equal(broken.ok, false);
  assert.ok(broken.issues.some((i) => /syntax error/i.test(i)), JSON.stringify(broken.issues));
  assert.ok(broken.issues.some((i) => /requestAnimationFrame/i.test(i)), JSON.stringify(broken.issues));
  assert.ok(broken.issues.some((i) => /Canvas height \(600px\)/i.test(i)), JSON.stringify(broken.issues));
  assert.ok(broken.issues.some((i) => /fillText/i.test(i)), JSON.stringify(broken.issues));
  assert.ok(broken.issues.some((i) => /toaster/i.test(i)), JSON.stringify(broken.issues));

  const clean = auditHtmlReplication(
    "```html\n<!doctype html><html><head><style>html,body{width:100%;height:100%;margin:0;overflow:hidden;display:grid;place-items:center}canvas{max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain}</style></head><body><canvas width='320' height='480'></canvas><script>const ctx=document.querySelector('canvas').getContext('2d');const RAMP=' .:-=+*#%@';function drawKoiPond(){/* koi, lily pad, lotus, toaster */ for(let i=0;i<4;i++){ctx.fillText(RAMP[i],10+i*6,10);}}function loop(){requestAnimationFrame(loop);drawKoiPond();}drawKoiPond();loop();</script></body></html>\n```",
    bp,
  );
  assert.equal(clean.ok, true, JSON.stringify(clean.issues));

  const runtimeAndGridBugs = auditHtmlReplication(
    "```html\n<!doctype html><html><head><style>html,body{width:100%;height:100%;margin:0;overflow:hidden;display:grid;place-items:center}canvas{max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain}</style></head><body><canvas id='pond' width='335' height='597'></canvas><script>const CANVAS=document.getElementById('pond'),CTX=CANVAS.getContext('2d'),TILE=4;canvas.addEventListener('pointerdown',()=>{});function glyphHash(x,y){return '.:;'[(x+y)%3];}class Koi{update(){let ang=Math.atan2(this.segs[i].y-this.segs[i-1].y,this.segs[i].x-this.segs[i-1].x);this.segs[i]={x:this.segs[i-1].x-Math.cos(ang)*5,y:this.segs[i-1].y-Math.sin(ang)*5};if(this.type==='kohaku')c='#fff';}}for(let row=0;row<10;row++)for(let col=0;col<10;col++){const px=col*TILE;let color=null;if(pads[0])color='#166534';if(!color){/* toaster */ if(relY===2){} CTX.fillRect(px,0,3,3);CTX.fillText('+',px,0);}}function loop(){requestAnimationFrame(loop);}</script></body></html>\n```",
    bp,
    { userText: "replicate in 335x597 ascii glyphs with koi and toaster" },
  );
  assert.equal(runtimeAndGridBugs.ok, false);
  assert.ok(runtimeAndGridBugs.issues.some((i) => /ReferenceError/i.test(i)), JSON.stringify(runtimeAndGridBugs.issues));
  assert.ok(runtimeAndGridBugs.issues.some((i) => /Spine IK/i.test(i)), JSON.stringify(runtimeAndGridBugs.issues));
  assert.ok(runtimeAndGridBugs.issues.some((i) => /Kohaku/i.test(i)), JSON.stringify(runtimeAndGridBugs.issues));
  assert.ok(runtimeAndGridBugs.issues.some((i) => /if \(!color\)/i.test(i)), JSON.stringify(runtimeAndGridBugs.issues));
  assert.ok(runtimeAndGridBugs.issues.some((i) => /TILE \(4px\)/i.test(i)), JSON.stringify(runtimeAndGridBugs.issues));
  assert.ok(runtimeAndGridBugs.issues.some((i) => /glyphHash/i.test(i)), JSON.stringify(runtimeAndGridBugs.issues));

  const validMultiLineKohaku = auditHtmlReplication(
    "```html\n<!doctype html><html><head><style>html,body{width:100%;height:100%;margin:0;overflow:hidden;display:grid;place-items:center}canvas{max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain}</style></head><body><canvas width='335' height='597'></canvas><script>const ctx=document.querySelector('canvas').getContext('2d'),TILE=4;function draw(){for(let r=0;r<10;r++)for(let c=0;c<10;c++){let color='#fff';if(koi.type==='kohaku')color='#fff';if(koi.type==='kohaku'&&u<0.4)color='#ea580c';/* lily pad lotus toaster */ctx.fillRect(c*TILE,r*TILE,3,3);ctx.fillText('+',c*TILE,r*TILE);}}function loop(){requestAnimationFrame(loop);draw();}loop();</script></body></html>\n```",
    bp,
  );
  assert.equal(validMultiLineKohaku.ok, true, JSON.stringify(validMultiLineKohaku.issues));
});

test("image replication extracts blueprint & self-refines, and mediaMode=image expands reference image", async () => {
  const dir = tmpDir();
  const seenImages = [];
  const seenChats = [];
  let chatStage = 0;

  const fakeVisServer = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    const url = new URL(req.url, "http://fake");
    const sendJson = (obj) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(obj));
    };
    if (url.pathname === "/v1/models") {
      return sendJson({ object: "list", data: [{ id: "fake-vis-coder" }, { id: "fake-img-gen" }] });
    }
    if (url.pathname === "/v1/images/generations") {
      seenImages.push(body.prompt);
      return sendJson({ data: [{ b64_json: TINY_PNG_B64 }] });
    }
    if (url.pathname === "/v1/chat/completions") {
      const sys = body.messages?.find((m) => m.role === "system")?.content || "";
      const usr = [...(body.messages || [])].reverse().find((m) => m.role === "user")?.content || "";
      const usrStr = typeof usr === "string" ? usr : JSON.stringify(usr);
      seenChats.push({ sys, usrStr, stream: !!body.stream });
      let reply = "";
      if (/visual-to-code inspector/i.test(sys)) {
        reply = "MEDIUM: Unicode/Braille character-art grid\nPALETTE: #070d0a, green, white, orange\nLAYOUT & OBJECTS: 4 koi fish, center lily pad holding white pixel toaster, 2 lotus flowers\nMUST_INCLUDE: 4 koi fish, center lily pad, white pixel toaster, lotus flowers";
      } else if (/visual prompt engineer/i.test(sys)) {
        reply = "Overhead Unicode Braille pixel art koi pond on dark speckled water with 4 koi, two lotus flowers, and a center lime lily pad carrying a white pixel toaster.";
      } else if (/creative graphics & ASCII shader engineer/i.test(sys)) {
        reply = "```html\n<!doctype html><html><head><style>html,body{width:100%;height:100%;margin:0;overflow:hidden;display:grid;place-items:center}canvas{max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain}</style></head><body><canvas id='c' width='360' height='540'></canvas><script>const ctx=document.getElementById('c').getContext('2d');const RAMP=' .:-=+*#%@';function paint(){for(let i=0;i<4;i++){ctx.fillText(RAMP[i],20+i*6,20);} /* koi, lily pad, lotus, toaster */}function loop(){requestAnimationFrame(loop);paint();}paint();loop();</script></body></html>\n```";
      } else {
        chatStage++;
        // Intentionally emit unscaled 400x600 solid-rect draft missing toaster & fillText to trigger refinement.
        reply = "```html\n<!doctype html><html><body><canvas id='c'></canvas><script>const HEIGHT=600,ctx=document.getElementById('c').getContext('2d');function paint(){ctx.fillRect(10,10,4,4); /* koi, lily pad, lotus */}paint();</script></body></html>\n```";
      }
      if (body.stream) {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write(`data: ${JSON.stringify({ id: "v", object: "chat.completion.chunk", model: body.model, choices: [{ index: 0, delta: { role: "assistant", content: reply }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ id: "v", object: "chat.completion.chunk", model: body.model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 } })}\n\n`);
        res.write("data: [DONE]\n\n");
        return res.end();
      }
      return sendJson({ id: "v", object: "chat.completion", model: body.model, choices: [{ index: 0, message: { role: "assistant", content: reply }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 } });
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((r) => fakeVisServer.listen(0, "127.0.0.1", r));
  const fakeVisBase = `http://127.0.0.1:${fakeVisServer.address().port}`;
  const s = await startApp(dir);
  try {
    const initSt = (await mgmt(s.base, "/api/state")).data;
    const demoProv = initSt.providers.find((p) => p.isDemo);
    if (demoProv) await mgmt(s.base, `/api/providers/${demoProv.id}`, { method: "DELETE" });
    const add = await mgmt(s.base, "/api/providers", {
      method: "POST",
      body: {
        type: "custom",
        name: "VisLab",
        baseUrl: `${fakeVisBase}/v1`,
        keys: ["k-vis-1"],
        models: [
          { remoteId: "fake-vis-coder", kind: "chat", vision: true },
          { remoteId: "fake-img-gen", kind: "image" },
        ],
      },
    });
    assert.equal(add.res.status, 201);
    await mgmt(s.base, "/api/settings", { method: "PUT", body: { strategy: "auto", auto: { fusion: false, backups: 1 } } });

    const codeRes = await fetch(s.base + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "auto",
        mode: "chat",
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "replicate this image in code with live animation" },
              { type: "image_url", image_url: { url: `data:image/png;base64,${TINY_PNG_B64}` } },
            ],
          },
        ],
      }),
    });
    assert.equal(codeRes.status, 200);
    const codeEvents = parseSse(await codeRes.text());
    const replaceEv = codeEvents.find((e) => e.type === "replace");
    const doneEv = codeEvents.find((e) => e.type === "done");
    assert.ok(replaceEv, `expected refine replace event, got: ${JSON.stringify(codeEvents.map((e) => e.type))}`);
    assert.equal(doneEv.meta?.verified?.refined, true);
    assert.equal(doneEv.meta?.verified?.ok, true);
    assert.match(doneEv.content, /fillText/);
    assert.match(doneEv.content, /toaster/);
    assert.equal(chatStage, 1);

    const imgRes = await fetch(s.base + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "auto",
        mediaMode: "image",
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "generate same image" },
              { type: "image_url", image_url: { url: `data:image/png;base64,${TINY_PNG_B64}` } },
            ],
          },
        ],
      }),
    });
    assert.equal(imgRes.status, 200);
    const imgEvents = parseSse(await imgRes.text());
    const imgDone = imgEvents.find((e) => e.type === "done");
    assert.ok(seenImages.length >= 1);
    assert.match(seenImages[0], /white pixel toaster/i);
    assert.match(imgDone.content, /vision prompt by fake-vis-coder/i);
  } finally {
    await s.close();
    await new Promise((r) => fakeVisServer.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("UI invariants: no iframe-blocked dialogs, Storage page, Agent-only permission host, and Store buttons", () => {
  const appJs = fs.readFileSync(path.join(process.cwd(), "public", "app.js"), "utf8");
  const indexHtml = fs.readFileSync(path.join(process.cwd(), "public", "index.html"), "utf8");
  assert.equal(/\b(?:window\.)?confirm\s*\(/.test(appJs), false, "app.js must never call window.confirm/confirm");
  assert.equal(/\bwindow\.alert\s*\(/.test(appJs), false, "app.js must never call window.alert");
  assert.match(indexHtml, /<span>Storage<\/span>/);
  assert.match(indexHtml, /id="permHost"\s+hidden/);
  assert.match(indexHtml, /id="storageCode"/);
  assert.match(appJs, /data-canvas-store/);
  assert.match(appJs, /data-store-art/);
  assert.match(appJs, /class="code-store"/);
});

test("Universal Skill Sections parse cleanly and apply context-aware filtering", async () => {
  const { parseSkillSections, resolveSkillsContext } = await import("../src/skills.mjs");
  const dir = tmpDir();
  const s = await startApp(dir);
  try {
    const md = `---
name: koi-optics
description: Water caustics and shimmer highlights for pond scenes
tags: koi, canvas, ascii
mode: think, agent
---
# Koi Water Optics

## When to Use
Use when rendering ASCII koi ponds or interactive HTML canvases.

## Workflow
1. Compute pond Voronoi caustics once onto an offscreen canvas.
2. Layer soft radial ripples around swimming koi.

## Rules & Constraints
- Never draw smooth arcs over ASCII mosaic cells.

## Output & Verification
- Verify 60fps requestAnimationFrame loop with no NaN coordinates.

## Examples
\`\`\`html
<canvas id="pond"></canvas>
\`\`\`

## Commands
/koi-optics
`;
    const parsed = parseSkillSections(md);
    assert.ok(parsed.whenToUse.includes("ASCII koi ponds"));
    assert.ok(parsed.workflow.includes("Voronoi caustics"));
    assert.ok(parsed.rules.includes("Never draw smooth arcs"));
    assert.ok(parsed.verification.includes("60fps"));
    assert.ok(parsed.examples.includes("<canvas"));
    assert.ok(parsed.commands.includes("/koi-optics"));

    const ins = await mgmt(s.base, "/api/skills/install", { method: "POST", body: { content: md } });
    assert.equal(ins.res.status, 200, JSON.stringify(ins.data));
    assert.ok(ins.data.skill.sectionCount >= 6);
    assert.ok(ins.data.skill.sections.workflow);

    const stData = (await mgmt(s.base, "/api/state")).data;
    const ctxHit = resolveSkillsContext(stData, { userText: "Animate the koi pond canvas", mode: "think", task: "code" });
    assert.equal(ctxHit.applied.length, 1);
    assert.ok(ctxHit.text.includes("### Workflow"));

    const ctxChat = resolveSkillsContext(stData, { userText: "Animate the koi pond canvas", mode: "chat", task: "code" });
    assert.ok(ctxHit.applied[0].score > ctxChat.applied[0].score, "preferred mode should boost relevance score");
  } finally {
    await s.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Storage API persists code previews & user inputs and delete tombstones prevent resurrection", async () => {
  const dir = tmpDir();
  const s = await startApp(dir);
  try {
    const c = await mgmt(s.base, "/api/chats", { method: "POST", body: { title: "Storage test" } });
    assert.equal(c.res.status, 201);
    const chatId = c.data.chat.id;

    const put1 = await mgmt(s.base, `/api/chats/${chatId}/messages`, {
      method: "PUT",
      body: {
        messages: [
          {
            id: "u1",
            role: "user",
            content: "Create a spinning compass SVG",
            attachments: [{ id: "att1", kind: "image", name: "ref.png", mime: "image/png", dataUrl: `data:image/png;base64,${TINY_PNG_B64}` }],
          },
          { id: "a1", role: "assistant", content: "```svg\n<svg></svg>\n```" },
        ],
      },
    });
    assert.equal(put1.res.status, 200);

    const saved = await mgmt(s.base, "/api/storage", {
      method: "POST",
      body: { kind: "html", title: "Koi Pond Animation", lang: "html", content: "<!doctype html><html><body>Pond</body></html>", chatId },
    });
    assert.equal(saved.res.status, 201);

    const list1 = (await mgmt(s.base, "/api/storage")).data.given;
    const inputItem = list1.find((x) => x.kind === "input");
    const uploadItem = list1.find((x) => x.kind === "image" && x.source === "given");
    const codeItem = list1.find((x) => x.kind === "html" && x.source === "stored");
    assert.ok(inputItem, "user text input should appear in Storage");
    assert.ok(uploadItem, "uploaded image should appear in Storage");
    assert.ok(codeItem, "stored code preview should appear in Storage");

    const delInput = await mgmt(s.base, `/api/storage/${encodeURIComponent(inputItem.id)}`, { method: "DELETE" });
    assert.equal(delInput.res.status, 200);
    const delUpload = await mgmt(s.base, `/api/storage/${encodeURIComponent(uploadItem.id)}`, { method: "DELETE" });
    assert.equal(delUpload.res.status, 200);
    const delCode = await mgmt(s.base, `/api/storage/${encodeURIComponent(codeItem.id)}`, { method: "DELETE" });
    assert.equal(delCode.res.status, 200);

    // Re-saving the same chat messages must NOT resurrect deleted media or input entries.
    await mgmt(s.base, `/api/chats/${chatId}/messages`, {
      method: "PUT",
      body: {
        messages: [
          {
            id: "u1",
            role: "user",
            content: "Create a spinning compass SVG",
            attachments: [{ id: "att1", kind: "image", name: "ref.png", mime: "image/png", dataUrl: `data:image/png;base64,${TINY_PNG_B64}` }],
          },
          { id: "a1", role: "assistant", content: "```svg\n<svg></svg>\n```" },
        ],
      },
    });
    const list2 = (await mgmt(s.base, "/api/storage")).data.given;
    assert.equal(list2.some((x) => x.id === inputItem.id || x.id === uploadItem.id || x.id === codeItem.id), false, "deleted items must stay deleted");
  } finally {
    await s.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Fast vs Complex Fusion and Agent Manual vs Ask permissions behave distinctly", async () => {
  const dir = tmpDir();
  const s = await startApp(dir);
  const fakeCalls = [];
  const fake = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    fakeCalls.push(body);
    const lastUser = [...(body.messages || [])].reverse().find((m) => m.role === "user")?.content || "";
    let reply = "Direct answer";
    if (/Tool result for read_file/i.test(lastUser)) {
      reply = "Read package.json successfully.";
    } else if (/inspect package\.json/i.test(lastUser)) {
      reply = `<action>{"tool":"read_file","args":{"path":"package.json"},"reason":"Read project manifest"}</action>`;
    } else if (/Synthesize the answer|Fast Fusion Judge/i.test(String(body.messages?.[0]?.content || ""))) {
      reply = `Merged answer from ${body.model}`;
    } else {
      reply = `Draft by ${body.model}`;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      id: "chatcmpl-test",
      object: "chat.completion",
      choices: [{ index: 0, message: { role: "assistant", content: reply }, finish_reason: "stop" }],
      usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
    }));
  });
  await new Promise((r) => fake.listen(0, "127.0.0.1", r));
  const fBase = `http://127.0.0.1:${fake.address().port}`;
  try {
    const st0 = (await mgmt(s.base, "/api/state")).data;
    const demo = st0.providers.find((p) => p.isDemo);
    await mgmt(s.base, `/api/providers/${demo.id}`, { method: "DELETE" });
    await mgmt(s.base, "/api/providers", {
      method: "POST",
      body: {
        type: "custom",
        name: "Test Lab",
        baseUrl: `${fBase}/v1`,
        keys: ["k1"],
        models: [
          { remoteId: "fast-mini", kind: "chat" },
          { remoteId: "fast-chat", kind: "chat" },
          { remoteId: "deep-r1", kind: "chat" },
          { remoteId: "coder-pro", kind: "chat" },
        ],
      },
    });
    await mgmt(s.base, "/api/settings", { method: "PUT", body: { strategy: "auto", auto: { fusion: true }, fusion: { k: 3 } } });

    // 1. Fast task with Fusion -> fast fusion (<= 2 panel models, shorter draft token limit)
    await mgmt(s.base, "/api/settings", { method: "PUT", body: { auto: { task: "fastest", fusion: true } } });
    const fastRes = await fetch(s.base + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "auto", mode: "chat", messages: [{ role: "user", content: "What is 2+2?" }] }),
    });
    const fastEv = parseSse(await fastRes.text());
    const fastDone = fastEv.find((e) => e.type === "done");
    assert.equal(fastDone.meta?.fusion?.fusionMode, "fast");
    assert.ok((fastDone.meta?.fusion?.panel?.length || 0) <= 2);

    // 2. Complex Think task with Fusion -> complex fusion + higher token budget
    await mgmt(s.base, "/api/settings", { method: "PUT", body: { auto: { task: "all", fusion: true } } });
    const thinkRes = await fetch(s.base + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "auto", mode: "think", messages: [{ role: "user", content: "Analyze distributed consensus trade-offs step by step and verify correctness." }] }),
    });
    const thinkEv = parseSse(await thinkRes.text());
    const thinkDone = thinkEv.find((e) => e.type === "done");
    assert.equal(thinkDone.meta?.mode, "think");
    assert.equal(thinkDone.meta?.fusion?.fusionMode, "complex");

    // 3. Agent manual -> does NOT auto-execute even read_file, emits permission-request
    const manualRes = await fetch(s.base + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "auto", mode: "agent", permission: "manual", fusion: false, messages: [{ role: "user", content: "inspect package.json" }] }),
    });
    const manualEv = parseSse(await manualRes.text());
    const manualPerm = manualEv.find((e) => e.type === "permission-request");
    const manualDone = manualEv.find((e) => e.type === "done");
    assert.ok(manualPerm, "manual permission must ask before read_file");
    assert.equal(manualPerm.tool, "read_file");
    assert.equal(manualDone.meta?.permission, "manual");
    assert.equal((manualDone.meta?.tools || []).length, 0);

    // 4. Agent ask -> auto-executes read_file cleanly
    const askRes = await fetch(s.base + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "auto", mode: "agent", permission: "ask", fusion: false, messages: [{ role: "user", content: "inspect package.json" }] }),
    });
    const askEv = parseSse(await askRes.text());
    const askDone = askEv.find((e) => e.type === "done");
    assert.equal(askDone.meta?.permission, "ask");
    assert.equal(askDone.meta?.tools?.[0]?.tool, "read_file");
    assert.equal(askDone.meta?.tools?.[0]?.ok, true);
    assert.match(askDone.content, /Read package\.json successfully/);
  } finally {
    await s.close();
    await new Promise((r) => fake.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("live preview endpoint, canvas history & badges, neverUse exclusion, and exploration backup slot", async () => {
  const dir = tmpDir();
  const s = await startApp(dir);
  try {
    // 1. Live preview API
    const initialGet = await fetch(s.base + "/api/preview/live");
    assert.equal(initialGet.status, 200);
    const initialHtml = await initialGet.text();
    assert.match(initialHtml, /Live Preview/);

    const putRes = await fetch(s.base + "/api/preview/live", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ html: "<!DOCTYPE html><html><body><h1>Hello Test Canvas</h1></body></html>", title: "Test Page" }),
    });
    assert.equal(putRes.status, 200);
    const putData = await putRes.json();
    assert.equal(putData.ok, true);
    assert.equal(putData.url, "/api/preview/live");

    const getAfterPut = await fetch(s.base + "/api/preview/live");
    assert.equal(getAfterPut.status, 200);
    const updatedHtml = await getAfterPut.text();
    assert.match(updatedHtml, /Hello Test Canvas/);

    // 2. PATCH /api/models neverUse flag
    const stateRes = await fetch(s.base + "/api/state");
    const stateData = await stateRes.json();
    const firstModel = stateData.providers[0]?.models?.[0];
    assert.ok(firstModel, "should have at least one model");

    const patchRes = await fetch(s.base + "/api/models", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: firstModel.key, patch: { neverUse: true } }),
    });
    assert.equal(patchRes.status, 200);
    const patchData = await patchRes.json();
    const updatedModel = patchData.state.providers[0]?.models?.find((m) => m.key === firstModel.key);
    assert.equal(updatedModel.neverUse, true);

    // 3. UI invariants for canvas controls and live port
    const appJs = fs.readFileSync(path.join(process.cwd(), "public", "app.js"), "utf8");
    assert.match(appJs, /data-canvas-undo/);
    assert.match(appJs, /data-canvas-redo/);
    assert.match(appJs, /canvas-version-chip/);
    assert.match(appJs, /live-port-chip/);
    assert.match(appJs, /data-field="neverUse"/);

    // 4. Verify exploration backup slot in auto plan with chatId
    const fake = http.createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        id: "chatcmpl-test",
        choices: [{ index: 0, message: { role: "assistant", content: "ok test response" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      }));
    });
    await new Promise((r) => fake.listen(0, "127.0.0.1", r));
    const fBase = `http://127.0.0.1:${fake.address().port}`;

    try {
      const demo = stateData.providers.find((p) => p.isDemo);
      if (demo) await mgmt(s.base, `/api/providers/${demo.id}`, { method: "DELETE" });
      await mgmt(s.base, "/api/providers", {
        method: "POST",
        body: {
          type: "custom",
          name: "Explore Lab",
          baseUrl: `${fBase}/v1`,
          keys: ["k1"],
          models: [
            { remoteId: "model-primary", kind: "chat" },
            { remoteId: "model-backup-1", kind: "chat" },
            { remoteId: "model-backup-2", kind: "chat" },
            { remoteId: "model-untested", kind: "chat" },
          ],
        },
      });

      const chatRes = await fetch(s.base + "/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chatId: "chat_explore_test",
          model: "auto",
          messages: [{ role: "user", content: "hello test auto routing" }],
        }),
      });
      const sseEvents = parseSse(await chatRes.text());
      const planEv = sseEvents.find((e) => e.type === "plan");
      assert.ok(planEv, "auto should emit plan");
      const backups = planEv.backups || planEv.plan?.backups || [];
      assert.ok(backups.length >= 1, "should have backups");
      const hasExplore = backups.some((b) => b.exploration === true);
      assert.ok(hasExplore, "backups should contain an exploration candidate when chatId is provided");
    } finally {
      await new Promise((r) => fake.close(r));
    }
  } finally {
    await s.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("connectors API, Google Workspace scopes, in-memory token safety, and security confirmation invariants", async () => {
  const { SCOPES } = await import("../src/connectors.mjs");
  assert.ok(SCOPES.includes("https://www.googleapis.com/auth/drive.readonly"));
  assert.ok(SCOPES.includes("https://www.googleapis.com/auth/drive.file"));
  assert.ok(SCOPES.includes("https://www.googleapis.com/auth/gmail.readonly"));
  assert.ok(SCOPES.includes("https://www.googleapis.com/auth/gmail.compose"));

  const dir = tmpDir();
  const s = await startApp(dir);
  try {
    // 1. Config endpoint
    const cfgRes = await fetch(s.base + "/api/connectors/config");
    assert.equal(cfgRes.status, 200);
    const cfg = await cfgRes.json();
    assert.equal(cfg.ok, true);
    assert.ok(Array.isArray(cfg.scopes));
    assert.equal(cfg.scopes.length, 4);

    // 2. UI invariants
    const appJs = fs.readFileSync(path.join(process.cwd(), "public", "app.js"), "utf8");
    const indexHtml = fs.readFileSync(path.join(process.cwd(), "public", "index.html"), "utf8");
    assert.match(indexHtml, /id="pageConnectors"/);
    assert.match(indexHtml, /data-page="connectors"/);
    assert.match(appJs, /gsi-material-button/);
    assert.match(appJs, /inMemoryGoogleToken/);
    assert.equal(/\b(?:window\.)?confirm\s*\(/.test(appJs), false, "app.js must never call window.confirm/confirm");
    assert.equal(/\bwindow\.alert\s*\(/.test(appJs), false, "app.js must never call window.alert");
  } finally {
    await s.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
