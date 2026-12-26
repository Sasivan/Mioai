# FusionRelay

A self-hosted AI gateway with a dashboard, an OpenAI-compatible `/v1` API, decision routing, fusion synthesis, continuous round-robin key rotation, and a live Image Studio.

- **One unified API key** for every provider (NVIDIA NIM, FreeAI, Google AI Studio, OpenRouter, Groq, or any OpenAI-compatible server).
- **Decision routing** — a model reads each request and picks `smartest`, `fastest`, `balanced`, or `reliable`.
- **Fusion** — a panel of models drafts in parallel, then a judge model merges one final answer. Panel, judge, `k`, and `quorum` are configurable.
- **Continuous round-robin key rotation** — every request uses the next API key in line; the cursor is saved, so rotation continues across restarts. Cooldowns skip rate-limited keys automatically.
- **Automatic failover** — on 429/401/403/5xx/timeout, the router tries the next key, then the next model, then the next provider.
- **Image Studio** — text-to-image with live progress over SSE and instant preview. Works with NVIDIA FLUX (`flux.1-schnell`, `flux.1-dev`) and OpenAI-compatible image APIs. A local demo image model works offline.
- **In-chat previews with a side panel** — HTML pages, SVG, images, PDFs, documents, and site links show as live preview cards in chat. Click a card to open it in a right-side panel (like Gemini Canvas) with Preview / Code tabs, copy, and open-in-new-tab.
- **Bench** — runs chat, code, and reasoning checks through the active route.

## Run

Requires Node.js 20 or newer. No dependencies to install.

```bash
npm start
# Dashboard: http://127.0.0.1:3456
# API base:  http://127.0.0.1:3456/v1
```

Useful environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3456` | Server port |
| `HOST` | `127.0.0.1` | Bind address |
| `DATA_DIR` | `./data` | State, encrypted keys, generated images |
| `NVIDIA_API_KEY` | — | Imported automatically as an NVIDIA NIM provider on startup (not duplicated on restart) |

The server prints the unified API key on startup. You can also copy it from the dashboard header or **API & Bench** tab.

## Add a provider

Open **Console → + Add** (or **API & Bench → + Add NVIDIA key**).

1. Pick a preset: NVIDIA NIM, FreeAI, Google AI Studio, OpenRouter, Groq, Custom OpenAI-compatible, or Demo.
2. Paste one or more API keys, one per line. More keys = more rotation capacity.
3. Keep the default model IDs, or leave the model list empty to load it from the provider after adding.

NVIDIA NIM preset:

- Chat: `https://integrate.api.nvidia.com/v1` (OpenAI-compatible)
- Images: `https://ai.api.nvidia.com/v1/genai` (e.g. `black-forest-labs/flux.1-schnell`)
- Get a key: <https://build.nvidia.com/settings/api-keys>

Use **Edit** to manage keys, **Models** to toggle models or refresh from the provider, and **Test** to check keys. The demo provider starts enabled so every feature works without any API key; disable or delete it when you only want real providers.

## Routing

| Strategy | Behavior |
| --- | --- |
| `decision` | A model picks `smartest` / `fastest` / `balanced` / `reliable` per request (rule-based fallback if it fails) |
| `fusion` | Panel drafts in parallel + judge synthesis |
| `balanced` | Score = quality 40% · reliability 35% · speed 25% |
| `smartest` | Prefers high-quality/reasoning models |
| `fastest` | Prefers low-latency models |
| `reliable` | Prefers models with the best success rate |
| `round-robin` | Rotates models (and keys) on every request |
| `priority` | Follows each model's priority number, then score |

Per-request overrides for `model`: `auto`, `fusion`, `decision`, `auto:fastest`, `auto:smartest`, `auto:balanced`, `auto:reliable`, `auto:round-robin`, `auto:decision`, or any model ID (for example `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`).

Fusion defaults to the top `k` ready models, preferring different providers. Configure it in **Console → Fusion** (click the Fusion button again when it is active).

## API examples

```bash
# Non-streaming chat
curl http://127.0.0.1:3456/v1/chat/completions \
  -H "Authorization: Bearer fr_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"auto","messages":[{"role":"user","content":"Hello"}]}'

# Fusion (multi-model synthesis)
curl http://127.0.0.1:3456/v1/chat/completions \
  -H "Authorization: Bearer fr_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"fusion","messages":[{"role":"user","content":"Compare REST and GraphQL"}]}'

# Streaming (SSE)
curl -N http://127.0.0.1:3456/v1/chat/completions \
  -H "Authorization: Bearer fr_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"auto","stream":true,"messages":[{"role":"user","content":"Write a haiku"}]}'

# Image generation
curl http://127.0.0.1:3456/v1/images/generations \
  -H "Authorization: Bearer fr_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"auto","prompt":"A neon-lit street in rain, cinematic","size":"1024x1024","n":1}'

# Typed decisions
curl http://127.0.0.1:3456/v1/decisions \
  -H "Authorization: Bearer fr_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"auto","state":{"amount":50,"approved":true},"questions":{"action":{"type":"choice","options":["approve","review","reject"],"instructions":"What next?"},"safe":{"type":"noul","instructions":"Is it approved?"},"confidence":{"type":"score","instructions":"Confidence 0-1"}}}'
```

Other endpoints: `GET /v1/models`, `GET /v1/usage`, `GET /v1/decisions/models`, `POST /v1/systemone` (alias of `/v1/decisions`), `POST /v1/completions` (legacy prompt wrapper), and `GET /health`.

Response headers show the route: `x-routed-via`, `x-fallback-trail`, `x-key-rotation`, `x-fusion-judge`, `x-fusion-panel`, `x-request-id`. With `response_format: "b64_json"` images also return `data[].b64_json`; otherwise `data[].url` points to the saved file under `/generated/...`.

## Image Studio

Open **Image Studio** in the dashboard. Pick a prompt, model, aspect ratio, count (1–4), optional steps and seed. Progress stages, provider details, and elapsed time stream live; each image appears as soon as it is ready and is saved in `data/generated/`.

- NVIDIA FLUX.1-schnell uses `steps <= 4` (default 4); other NVIDIA image models default to 40 steps with `cfg_scale: 3.5`.
- OpenAI-compatible image providers receive `POST {baseUrl}/images/generations` with `response_format: "b64_json"` (retried without it if the provider rejects that field).
- The built-in demo image model renders an SVG poster offline.

## Chat previews and the side panel

There is no separate Preview tab. Previews appear where the answer is:

- **HTML pages and SVG** (fenced `html` / `svg` blocks, or a complete HTML document): chat shows an `index.html` card with a live mini preview. Click the card, or **Open in panel**, to open it in the right-side panel. Preview and Code tabs switch between the running page and the source. Pages run in a sandboxed iframe: they can use scripts, forms, and links, but cannot read the dashboard or API keys.
- **Images** (Markdown `![alt](url)`, image URLs, or data URLs): chat shows the image itself. Click it to open the full image in the panel with **Open ↗** (new tab) and **Copy link**.
- **PDFs** (links ending in `.pdf`): chat shows a PDF card. The panel renders the pages with the bundled PDF.js build and shows the page count. If a cross-origin PDF blocks reading, the panel falls back to the browser viewer; **Open ↗** always opens the file in a new tab.
- **Documents** (links ending in `.md`, `.markdown`, `.txt`, `.csv`, `.json`, or a fenced Markdown / text / CSV block when you ask for a document): the panel shows formatted Markdown or preformatted text. Local files and CORS-enabled URLs load directly; otherwise use **Open ↗**.
- **Office files** (`.doc`, `.docx`, `.xls`, `.xlsx`, `.ppt`, `.pptx`, and similar): chat shows a file card; the panel offers **Open file ↗** because browsers cannot preview these inline.
- **Sites** (a link to `https://...` when you ask to show, open, preview, or visit a site, or when your prompt contains a URL): chat shows a site card. The panel loads the live page in an iframe with an **Open ↗** button. Some sites block embedding; if the frame is blank, use **Open ↗**.

Try these prompts on the demo provider (assets live in `public/demo-assets/`):

- `Show me a sample index.html landing page for a small coffee shop.` (HTML page)
- `Show me an image of a mountain lake at night.` (image)
- `Show me a sample PDF report.` (PDF)
- `Show a sample document brief.` (Markdown document)
- `Preview https://example.com` (live site)

Fusion works too: when the panel drafts contain a page or preview link, the judge keeps the complete preview so the card still appears in chat.

PDF rendering uses PDF.js 3.11.174 (Apache-2.0), vendored in `public/vendor/pdfjs/` (`pdf.min.js`, `pdf.worker.min.js`, `LICENSE`). It is loaded only when a PDF is opened, so no npm install is needed.

## Storage and security

- `data/state.json` holds settings, provider metadata, scores, logs, image history, and **encrypted** provider keys (AES-256-GCM). The master secret is in `data/.secret`. Back up `data/` to keep your setup.
- Provider keys are never returned by `/api/state`, logs, or headers; only labels, hints, and last 4 characters are shown.
- The dashboard API (`/api/*`) is same-origin only. The gateway (`/v1/*`) has CORS enabled and requires the unified key as `Authorization: Bearer fr_...` or `x-api-key`.
- Regenerate the unified key any time in **API & Bench**; the old key stops working immediately.
- Do not expose the dashboard to the public internet as-is. Put it behind a reverse proxy with authentication if you need remote access.

## Tests

```bash
npm test
```

Eight integration tests start real server instances against temporary data directories and a fake upstream. They cover:

1. Gateway auth, model listing, demo chat (JSON and SSE), health.
2. Continuous round-robin key rotation order, persisted cursor, 429 key cooldown + retry on the next key, and model-level failover on 5xx.
3. Typed decisions, decision routing, fusion (JSON, streamed drafts + judge, quorum abort), and bench.
4. Demo SVG images, Image Studio SSE events, OpenAI-compatible image b64, NVIDIA genai request shape, and per-provider key rotation for images.
5. Persistence across restart, encryption at rest, secret redaction, provider test, gateway key regeneration.
6. `NVIDIA_API_KEY` env import, no duplicates on restart, and dashboard CORS guard.
7. Demo builds a complete sample `index.html` page (normal and fusion routes); normal code requests stay code.
8. Demo preview formats: image, PDF, document, and site links (normal and fusion), plus the local demo assets served with the right content types.

The NVIDIA adapter tests use the documented NVIDIA request/response shape (`POST {imageBaseUrl}/{model}` with `artifacts[0].base64`). A live NVIDIA call needs your own `nvapi-...` key: add it in the dashboard, press **Test**, then **Run bench** on **API & Bench**.

## Notes

- The demo provider is rule-based and offline. It is meant for testing routing, fusion, rotation, previews, and the studio, not for real model quality.
- Preview cards come from the answer text: fenced HTML/SVG blocks, Markdown images and links, image / PDF / document links, and (on request) site links. Plain text answers stay plain text.
- Image generation streams progress and results over SSE; providers may not emit partial pixels, so the final image appears when the provider returns it.
- State is stored in one JSON file and is designed for a single local process.
