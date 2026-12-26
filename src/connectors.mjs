import fs from "node:fs";
import path from "node:path";

export const SCOPES = [
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
];

export function getFirebaseConfig() {
  try {
    const cfgPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(cfgPath)) {
      return JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    }
  } catch {}
  return null;
}

export async function proxyDriveFiles(token, { q = "trashed = false", pageSize = 20 } = {}) {
  if (!token) throw new Error("Missing Google access token");
  const url = new URL("https://www.googleapis.com/drive/v3/files");
  url.searchParams.set("pageSize", String(pageSize));
  url.searchParams.set("fields", "files(id,name,mimeType,size,modifiedTime,webViewLink,iconLink)");
  if (q) url.searchParams.set("q", q);

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Google Drive API error (${res.status}): ${err}`);
  }
  return res.json();
}

export async function proxyDriveUpload(token, { name, mimeType = "text/plain", content = "" }) {
  if (!token) throw new Error("Missing Google access token");
  if (!name) throw new Error("File name is required");

  const boundary = "-------314159265358979323846";
  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;

  const metadata = {
    name,
    mimeType,
  };

  const multipartBody =
    delimiter +
    "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
    JSON.stringify(metadata) +
    delimiter +
    `Content-Type: ${mimeType}\r\n\r\n` +
    content +
    closeDelimiter;

  const res = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Google Drive upload error (${res.status}): ${err}`);
  }
  return res.json();
}

export async function proxyGmailMessages(token, { q = "", maxResults = 15 } = {}) {
  if (!token) throw new Error("Missing Google access token");
  const url = new URL("https://www.googleapis.com/gmail/v1/users/me/messages");
  url.searchParams.set("maxResults", String(maxResults));
  if (q) url.searchParams.set("q", q);

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gmail API error (${res.status}): ${err}`);
  }
  const list = await res.json();
  const messages = list.messages || [];

  // Fetch headers for top messages in parallel
  const details = await Promise.all(
    messages.slice(0, 10).map(async (m) => {
      try {
        const dRes = await fetch(
          `https://www.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!dRes.ok) return { id: m.id };
        const data = await dRes.json();
        const headers = data.payload?.headers || [];
        const subject = headers.find((h) => h.name.toLowerCase() === "subject")?.value || "(no subject)";
        const from = headers.find((h) => h.name.toLowerCase() === "from")?.value || "(unknown sender)";
        const date = headers.find((h) => h.name.toLowerCase() === "date")?.value || "";
        return {
          id: m.id,
          threadId: m.threadId,
          snippet: data.snippet || "",
          subject,
          from,
          date,
        };
      } catch {
        return { id: m.id };
      }
    })
  );

  return { messages: details, resultSizeEstimate: list.resultSizeEstimate };
}

export async function proxyGmailDraft(token, { to = "", subject = "", body = "" }) {
  if (!token) throw new Error("Missing Google access token");
  if (!to && !subject && !body) throw new Error("Draft requires at least a recipient, subject, or message body");

  const emailLines = [
    to ? `To: ${to}` : "",
    `Subject: =?utf-8?B?${Buffer.from(subject || "(no subject)").toString("base64")}?=`,
    "Content-Type: text/plain; charset=utf-8",
    "MIME-Version: 1.0",
    "",
    body || "",
  ]
    .filter((l) => l !== null)
    .join("\r\n");

  const raw = Buffer.from(emailLines)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  const res = await fetch("https://www.googleapis.com/gmail/v1/users/me/drafts", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message: { raw },
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gmail Draft error (${res.status}): ${err}`);
  }
  return res.json();
}

export async function proxyGitHubSearch({ q = "topic:artificial-intelligence", token = "", limit = 15 } = {}) {
  const url = new URL("https://api.github.com/search/repositories");
  url.searchParams.set("q", q || "stars:>1000");
  url.searchParams.set("per_page", String(limit));
  url.searchParams.set("sort", "stars");

  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "FusionRelay-Connectors",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url.toString(), { headers });
  if (!res.ok) {
    if (res.status === 403) {
      return { total_count: 0, items: [], rateLimited: true, message: "GitHub API rate limit reached. Add a personal token in Token Settings to increase limits." };
    }
    const err = await res.text();
    throw new Error(`GitHub API error (${res.status}): ${err}`);
  }
  const data = await res.json();
  const items = (data.items || []).map((r) => ({
    id: r.id,
    name: r.name,
    fullName: r.full_name,
    description: r.description,
    stars: r.stargazers_count,
    forks: r.forks_count,
    url: r.html_url,
    language: r.language,
    updatedAt: r.updated_at,
  }));
  return { total_count: data.total_count, items };
}
