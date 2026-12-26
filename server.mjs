import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./src/app.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || process.env.FUSIONRELAY_PORT) || 3456;
const HOST = process.env.HOST || "127.0.0.1";
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data");

const app = createApp({ dataDir: DATA_DIR });

app.server.listen(PORT, HOST, () => {
  console.log(`FusionRelay gateway:   http://${HOST}:${PORT}`);
  console.log(`OpenAI-compatible API: http://${HOST}:${PORT}/v1`);
  console.log(`Dashboard:             http://${HOST}:${PORT}/`);
  console.log(`Unified API key:       ${app.store.gatewayKey()}`);
  if (process.env.NVIDIA_API_KEY) {
    console.log("NVIDIA_API_KEY found: the NVIDIA NIM provider was imported automatically.");
  }
});

function shutdown() {
  try {
    app.store.saveNow();
  } catch {}
  app.server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
