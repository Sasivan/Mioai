import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

/**
 * Encrypts provider keys at rest with AES-256-GCM.
 * The master secret lives in <dataDir>/.secret (mode 0600 where supported).
 */
export function createSecure(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const secretPath = path.join(dataDir, ".secret");
  let secret;
  if (fs.existsSync(secretPath)) {
    const raw = fs.readFileSync(secretPath, "utf8").trim();
    secret = Buffer.from(raw, "hex");
    if (secret.length !== 32) throw new Error("Invalid secret file: " + secretPath);
  } else {
    secret = crypto.randomBytes(32);
    fs.writeFileSync(secretPath, secret.toString("hex"), { mode: 0o600 });
  }

  function encrypt(plain) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", secret, iv);
    const ct = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1.${iv.toString("base64url")}.${tag.toString("base64url")}.${ct.toString("base64url")}`;
  }

  function decrypt(payload) {
    if (typeof payload !== "string") return "";
    const [ver, ivB64, tagB64, ctB64] = payload.split(".");
    if (ver !== "v1" || !ivB64 || !tagB64 || !ctB64) throw new Error("Bad ciphertext");
    const decipher = crypto.createDecipheriv("aes-256-gcm", secret, Buffer.from(ivB64, "base64url"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(ctB64, "base64url")), decipher.final()]).toString("utf8");
  }

  function fingerprint(plain) {
    return crypto.createHash("sha256").update(String(plain)).digest("hex").slice(0, 16);
  }

  return { encrypt, decrypt, fingerprint, secret };
}

export function safeEqual(a, b) {
  const ab = Buffer.from(String(a ?? ""));
  const bb = Buffer.from(String(b ?? ""));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}
