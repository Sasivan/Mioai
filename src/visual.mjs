/* ============================================================
   Visual blueprint parsing, source image dimensions, and HTML
   replication verification. Catches JS syntax errors, frozen
   rAF loops, unscaled clipping canvases, fake ASCII placeholders,
   flickering random loops, and missing focal elements.
   ============================================================ */

import vm from "node:vm";

/** Extract pixel dimensions from a data:image/...;base64 URL (PNG, JPEG, GIF, WebP). */
export function getImageDimensions(url) {
  const s = String(url || "");
  const m = s.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  let buf;
  try {
    // Only decode first 64KB of base64 (headers/SOF markers live near start).
    const b64Head = m[2].slice(0, 87384);
    buf = Buffer.from(b64Head, "base64");
  } catch {
    return null;
  }
  if (!buf || buf.length < 24) return null;

  // PNG: 89 50 4E 47 ... IHDR width @16..19, height @20..23
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width > 0 && height > 0) return { width, height, mime };
  }

  // GIF: GIF87a / GIF89a
  if (buf.subarray(0, 3).toString("ascii") === "GIF" && buf.length >= 10) {
    const width = buf.readUInt16LE(6);
    const height = buf.readUInt16LE(8);
    if (width > 0 && height > 0) return { width, height, mime };
  }

  // WebP: RIFF....WEBP
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP" && buf.length >= 30) {
    const chunk = buf.subarray(12, 16).toString("ascii");
    if (chunk === "VP8X") {
      const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      if (width > 0 && height > 0) return { width, height, mime };
    } else if (chunk === "VP8 " && buf.length >= 30) {
      const width = buf.readUInt16LE(26) & 0x3fff;
      const height = buf.readUInt16LE(28) & 0x3fff;
      if (width > 0 && height > 0) return { width, height, mime };
    } else if (chunk === "VP8L" && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      if (width > 0 && height > 0) return { width, height, mime };
    }
  }

  // JPEG: scan SOF0..SOF3 / SOF5..SOF7 / SOF9..SOF11 / SOF13..SOF15
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      while (i < buf.length && buf[i] === 0xff) i++;
      if (i >= buf.length) break;
      const marker = buf[i++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (i + 2 > buf.length) break;
      const segLen = buf.readUInt16BE(i);
      if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
        if (i + 7 <= buf.length) {
          const height = buf.readUInt16BE(i + 3);
          const width = buf.readUInt16BE(i + 5);
          if (width > 0 && height > 0) return { width, height, mime };
        }
        break;
      }
      if (segLen < 2) break;
      i += segLen;
    }
  }

  return null;
}

/** Extract the primary HTML document/snippet from a Markdown reply. */
export function extractHtmlFromReply(text) {
  const src = String(text || "").replace(/\r\n/g, "\n");
  const fenceRe = /```[ \t]*(html?|htm)?[^\n]*\n([\s\S]*?)```/gi;
  let m;
  while ((m = fenceRe.exec(src)) !== null) {
    const code = m[2].trim();
    if (/<!doctype\s+html|<html[\s>]|<canvas[\s>]|<svg[\s>]/i.test(code)) {
      return { html: code, fenced: true, start: m.index, end: m.index + m[0].length };
    }
  }
  const bare = src.match(/<!doctype\s+html[\s\S]*<\/html>|<html[\s>][\s\S]*<\/html>/i);
  if (bare) {
    return { html: bare[0].trim(), fenced: false, start: bare.index, end: bare.index + bare[0].length };
  }
  return null;
}

/** Extract structured MUST_INCLUDE keywords and medium hints from a Visual Blueprint. */
export function parseBlueprintHints(blueprintText) {
  const bp = String(blueprintText || "");
  if (!bp.trim()) return { wantsCharArt: false, mustInclude: [] };
  const wantsCharArt = /\b(braille|unicode|ascii|text[- ]art|character[- ]art|glyph|monospac|dot[- ]matrix)\b/i.test(bp);
  const mustLine = bp.match(/MUST_INCLUDE\s*:\s*([^\n]+)/i)?.[1] || "";
  const stop = new Set(["image", "art", "pixel", "style", "background", "color", "colors", "scene", "view", "dark", "light", "small", "large", "center", "top", "bottom", "left", "right", "with", "and", "the", "that", "from", "into"]);
  const mustInclude = mustLine
    .split(/[,;|]/)
    .map((s) => s.trim().toLowerCase())
    .map((s) => s.replace(/^\d+\s+/, "").replace(/[/+&]+/g, " ").replace(/[^a-z0-9\s-]/g, "").replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 3 && !stop.has(s))
    .slice(0, 8);
  return { wantsCharArt, mustInclude };
}

/** Detect canvas width & height from HTML attributes or JS constants. */
function detectCanvasDimensions(html) {
  const wAttr = html.match(/<canvas\b[^>]*\bwidth\s*=\s*["']?(\d{2,4})["']?/i)?.[1];
  const hAttr = html.match(/<canvas\b[^>]*\bheight\s*=\s*["']?(\d{2,4})["']?/i)?.[1];
  if (wAttr && hAttr) return { width: Number(wAttr), height: Number(hAttr) };
  const wVar = html.match(/(?:const|let|var)\s+(?:WIDTH|W|canvasWidth)\s*=\s*(\d{2,4})\b/i)?.[1];
  const hVar = html.match(/(?:const|let|var)\s+(?:HEIGHT|H|canvasHeight)\s*=\s*(\d{2,4})\b/i)?.[1];
  if (wVar && hVar) return { width: Number(wVar), height: Number(hVar) };
  return null;
}

/**
 * Audit a generated HTML replication reply for runtime, layout, medium, and visual fidelity bugs.
 * Returns { ok, issues, warnings, html, charArtQuality }.
 */
export function auditHtmlReplication(replyText, blueprintText = "", { userText = "", expectedSize = null } = {}) {
  const found = extractHtmlFromReply(replyText);
  if (!found) {
    return { ok: false, issues: ["No runnable HTML block (`<!doctype html>...</html>`) was produced."], warnings: [], html: "" };
  }
  const html = found.html;
  const issues = [];
  const warnings = [];

  if (!/<\/html>/i.test(html)) {
    issues.push("HTML document appears truncated (missing closing </html>).");
  }

  // 1. Parse-check every inline <script> block using node:vm (syntax check only; never executes).
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let sm;
  let scriptIndex = 0;
  const allJs = [];
  while ((sm = scriptRe.exec(html)) !== null) {
    const attrs = sm[1] || "";
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const js = sm[2].trim();
    if (!js) continue;
    scriptIndex++;
    allJs.push(js);
    try {
      new vm.Script(js, { filename: `preview-script-${scriptIndex}.js` });
    } catch (e) {
      issues.push(`JavaScript syntax error in <script> #${scriptIndex}: ${e?.message || "invalid syntax"}.`);
    }
  }
  const joinedJs = allJs.join("\n");

  // 2. Detect frozen requestAnimationFrame throttle bug: returning before scheduling next rAF.
  if (/requestAnimationFrame/i.test(joinedJs)) {
    const fnBodies = joinedJs.match(/function\s+\w+\s*\([^)]*\)\s*\{[\s\S]{0,1200}?\brequestAnimationFrame\s*\(/g) || [];
    for (const body of fnBodies) {
      const idxRaf = body.lastIndexOf("requestAnimationFrame");
      const beforeRaf = body.slice(0, idxRaf);
      if (/\bif\s*\([^\n;]{1,120}\)\s*(?:\{\s*)?return\s*;?/i.test(beforeRaf)) {
        issues.push("Animation loop returns early before calling requestAnimationFrame(), which freezes animation.");
        break;
      }
    }
  }

  // 3. Detect unscaled oversized canvas that clips inside the 340px inline chat preview.
  const hasCanvas = /<canvas\b/i.test(html);
  const canvasDims = hasCanvas ? detectCanvasDimensions(html) : null;
  const fixedSizeMatch = html.match(/(?:const|let|var)\s+(?:HEIGHT|H|canvasHeight)\s*=\s*(\d{3,4})\b|height\s*=\s*["']?(\d{3,4})["']?/i);
  const heightVal = canvasDims?.height || Number(fixedSizeMatch?.[1] || fixedSizeMatch?.[2] || 0);
  const hasResponsiveFit = /max-height\s*:\s*100|max-width\s*:\s*100|object-fit\s*:\s*contain|window\.innerHeight|clientHeight|resizeCanvas/i.test(html);
  if (hasCanvas && heightVal >= 420 && !hasResponsiveFit) {
    issues.push(`Canvas height (${heightVal}px) lacks responsive scaling (max-width:100%; max-height:100%; width:auto; height:auto or dynamic viewport sizing) and will clip in the 340px chat preview.`);
  }

  // 3b. Check exact source dimensions / aspect ratio when caller asks for same size or image replication.
  const wantsSameSize = /\b(same\s+size|exact\s+size|actual\s+(?:image\s+)?size)\b/i.test(userText);
  if (expectedSize?.width >= 32 && expectedSize?.height >= 32 && canvasDims) {
    if (wantsSameSize && (Math.abs(canvasDims.width - expectedSize.width) > 4 || Math.abs(canvasDims.height - expectedSize.height) > 4)) {
      issues.push(`Canvas size (${canvasDims.width}×${canvasDims.height}) does not match the actual image size (${expectedSize.width}×${expectedSize.height}). Set canvas width="${expectedSize.width}" height="${expectedSize.height}" with responsive CSS fit.`);
    } else {
      const expRatio = expectedSize.width / expectedSize.height;
      const gotRatio = canvasDims.width / canvasDims.height;
      if (Math.abs(expRatio - gotRatio) > 0.22) {
        issues.push(`Canvas aspect ratio (${canvasDims.width}×${canvasDims.height}) diverges sharply from source image (${expectedSize.width}×${expectedSize.height}).`);
      }
    }
  }

  // 4. True character-art / ASCII-tile verification (do not let a single '✿' fillText fool the check).
  const hints = parseBlueprintHints(blueprintText);
  const userWantsCharArt = /\b(ascii|braille|unicode|text[- ]?art|glyph|character[- ]?art|dot[- ]?matrix)\b/i.test(userText);
  const wantsCharArt = hints.wantsCharArt || userWantsCharArt;
  let charArtQuality = "none";
  if (wantsCharArt && hasCanvas) {
    const hasFillText = /\bfillText\s*\(|\bstrokeText\s*\(/.test(joinedJs);
    const hasCharRamp = /["'`][^"'`\n]{4,}(?:[#@*+=:;.~-]|[\u2800-\u28ff]|[\u2580-\u259f])[^"'`\n]*["'`]/.test(joinedJs) || /[\u2800-\u28ff\u2580-\u259f]{2,}/.test(joinedJs);
    const hasGridLoop = /\bfor\s*\([^)]*\)\s*\{[\s\S]{0,600}\bfillText\s*\(/i.test(joinedJs) || /\bdraw(?:Cell|Tile|Glyph|Pixel|Ascii|Char)\b/i.test(joinedJs) || /\bcharGrid\b|\bcellSize\b|\bTILE\b|\bCELL\b/.test(joinedJs);
    const fillTextCalls = (joinedJs.match(/\bfillText\s*\(/g) || []).length;
    const onlyFlowerEmoji = fillTextCalls === 1 && /fillText\s*\(\s*['"][✿❀✾*]['"]/.test(joinedJs);
    const toyShapesOnly = /\bctx\.arc\s*\(/.test(joinedJs) && /\bfillRect\s*\(\s*-\d+/.test(joinedJs) && !hasCharRamp;
    if (!hasFillText || onlyFlowerEmoji || (!hasCharRamp && !hasGridLoop) || toyShapesOnly) {
      issues.push("Reference uses ASCII/Unicode/Braille character-tile art, but the code draws plain geometric arcs/rectangles instead of a colored ASCII/glyph cell grid (`ctx.fillText` with character ramp across fish, lily pads, and flowers).");
    } else {
      charArtQuality = "grid";
      const wantsTiledMosaic = /\b(square\s+cells?|character[- ]?tiles?|glyph[- ]?tiles?|tinted\s+(?:square|tile|cell)|dark-framed)\b/i.test(`${userText}\n${blueprintText}`);
      const hasTileFillRect = /\bfor\s*\([^)]*\)\s*\{[\s\S]{0,1600}\bfillRect\s*\(/i.test(joinedJs) && /\bfillText\s*\(/.test(joinedJs);
      if (wantsTiledMosaic && !hasTileFillRect) {
        issues.push("ASCII tile mosaic should draw colored square cell backgrounds (`ctx.fillRect` per cell with 1px dark framing) behind each `ctx.fillText` glyph rather than bare faint characters on empty background.");
      }
      const tileMatch = joinedJs.match(/\b(?:TILE|TILE_SIZE|CELL)\s*=\s*(\d{1,2})\b/);
      const fontPxMatch = joinedJs.match(/\.font\s*=\s*['"`]\s*(\d{1,2})px\b/i);
      if (tileMatch && fontPxMatch && Number(fontPxMatch[1]) > Number(tileMatch[1]) * 1.5) {
        issues.push(`Canvas glyph font (${fontPxMatch[1]}px) overflows the ${tileMatch[1]}px tile cell size — match font size close to TILE (${tileMatch[1]}px–${Number(tileMatch[1]) + 1}px) so characters sit crisply inside each cell.`);
      }
    }
  }

  // 5. Reject noisy per-frame random flashing in animation loops & glyph pickers.
  if (/requestAnimationFrame/i.test(joinedJs) && /\bfunction\s+(?:loop|render|draw|animate)\b[\s\S]{0,1600}\bMath\.random\s*\(\s*\)\s*\*\s*(?:width|W|400|335|height|H|600|597)/i.test(joinedJs)) {
    issues.push("Animation loop calls Math.random() * width/height every frame, making pond speckles strobe wildly instead of drifting smoothly from seeded particle coordinates.");
  }
  if (/requestAnimationFrame/i.test(joinedJs) && (/\b(?:glyph|charIdx|ch|char)\s*[:=][^\n;]{0,80}Math\.random\s*\(/.test(joinedJs) || /\bgetTileData\b[\s\S]{0,1400}\bMath\.random\s*\(/.test(joinedJs))) {
    issues.push("Tile/glyph renderer calls Math.random() per frame when selecting ASCII characters, causing chaotic flickering. Use deterministic spatial/time hashing instead.");
  }

  // 5b. Catch frame-0 collapsed fish spines (all spine segments initialized at identical {x, y}).
  if (/\bsegments\.push\s*\(\s*\{\s*x\s*:\s*x\s*,\s*y\s*:\s*y\s*\}\s*\)/.test(joinedJs) || /\bsegments\.push\s*\(\s*\{\s*x\s*,\s*y\s*\}\s*\)/.test(joinedJs)) {
    issues.push("Fish spine segments initialize stacked at identical (x, y) coordinates, collapsing fish on frame 0 — offset each initial segment backward along `-Math.cos(angle) * i * segLen`.");
  }

  // 5c. Catch Unicode non-breaking hyphens/dashes inside CSS/HTML tags (e.g., `image‑rendering`) which silently break CSS properties.
  if (/[\u2010-\u2015]/.test(html.replace(/<!--[\s\S]*?-->/g, ""))) {
    const cssNonAscii = (html.match(/<style\b[^>]*>([\s\S]*?)<\/style>/gi) || []).join("\n");
    if (/[\u2010-\u2015]/.test(cssNonAscii)) {
      issues.push("CSS contains Unicode non-ASCII hyphen/dash characters (such as U+2011 in `image‑rendering`) — replace with standard ASCII `-`.");
    }
  }

  // 5d. Catch world-grid spatial hash used for koi body pattern colors (creates flickering confetti instead of smooth Kohaku/Sanke patches).
  if (/\b(kohaku|sanke)\b[\s\S]{0,450}\bglyphFromHash\s*\(\s*(?:col|row|tx|ty)\s*,/i.test(joinedJs)) {
    issues.push("Koi color patches hash world grid `(col, row)` coordinates, creating salt-and-pepper confetti noise as fish swim — use smooth body-local `(segIdx, side)` coordinates for patches.");
  }

  // 5e. Catch direct-to-center steering (`atan2(cy - y, cx - x)`) that piles every koi onto the center lily pad.
  if (/\btarget\w*\s*=\s*Math\.atan2\s*\(\s*c[xy]\s*-\s*this\.y\s*,\s*c[xy]\s*-\s*this\.x\s*\)/i.test(joinedJs) && !/orbit|tangent|repul|avoid|Math\.PI\s*\/\s*2/i.test(joinedJs)) {
    issues.push("Fish steer directly at the center point `(cx, cy)` without tangential orbit or center avoidance, causing all koi to pile onto the center lily pad.");
  }

  // 5f. Check notched lily pads when reference/prompt specifies notched lily pads.
  if (/\bnotched?\b/i.test(`${userText}\n${blueprintText}`) && /\blily|pad\b/i.test(joinedJs)) {
    const hasNotchMath = /\bnotch\b|Math\.abs\s*\(\s*[^;{}]{1,60}atan2[^;{}]{1,60}\)\s*[><]|Math\.abs\s*\(\s*\w*ang\w*\s*[-+][^)]{1,30}\)\s*[><]|sin\s*\([^)]*notch/i.test(joinedJs);
    if (!hasNotchMath) {
      issues.push("Lily pads lack the characteristic V-shaped notch cutout seen in the reference image.");
    }
  }

  // 5g. Catch angle steering without [-PI, PI] shortest-arc wrap, causing sudden 360-degree spinning.
  if (/\.angle\s*\+=\s*\(\s*target\w*\s*-\s*this\.angle\s*\)\s*\*/i.test(joinedJs) && !/Math\.PI/.test(joinedJs.slice(Math.max(0, joinedJs.indexOf("target") - 120), joinedJs.indexOf("target") + 280))) {
    issues.push("Fish steering updates `this.angle += (target - this.angle) * k` without normalizing `diff` to [-PI, PI], causing sudden 360-degree spinning across ±PI.");
  }

  // 5h. Catch unsafe hex luminance parsers receiving rgba(...) strings (returns NaN).
  if (/parseInt\s*\(\s*\w+\.slice\s*\(\s*1\s*,\s*3\s*\)/.test(joinedJs) && /rgba\(/i.test(joinedJs) && !/startsWith\s*\(\s*['"]#['"]\s*\)/.test(joinedJs)) {
    issues.push("Color luminance helper slices hex offsets on `rgba(...)` strings without checking `startsWith('#')`, producing NaN.");
  }

  // 5i. Catch Kohaku koi rendered purely monochrome white with no orange/red patches across its draw block.
  if (/kohaku/i.test(joinedJs) && /\bfish|koi\b/i.test(joinedJs)) {
    const kIdx = joinedJs.search(/(?:===?\s*['"]kohaku['"])/i);
    if (kIdx >= 0) {
      const kTernary = joinedJs.slice(Math.max(0, kIdx - 20), Math.min(joinedJs.length, kIdx + 180));
      const isSimpleTernary = /\?\s*[^:;]+\s*:\s*[^;]+/.test(kTernary) && !/\b(?:orange|red|c4432a|ea580c|d9480f|c2410c)\b/i.test(kTernary.split(":")[0]);
      const kBlock = joinedJs.slice(Math.max(0, kIdx - 40), Math.min(joinedJs.length, kIdx + 1200));
      const hasKohakuOrange = /\b(?:orange|red|c4432a|ea580c|d9480f|c2410c)\b/i.test(kBlock) && /kohaku[\s\S]{0,600}(?:orange|red|c4432a|ea580c|d9480f|c2410c)/i.test(kBlock);
      if ((isSimpleTernary && /white|#fff|#e2e8f0|#d9d9d9|#d1d5db/i.test(kTernary.split(":")[0]) && !/if\s*\([^)]*kohaku[^)]*&&/i.test(kBlock)) || !hasKohakuOrange) {
        issues.push("Kohaku koi is missing its orange-red dorsal patches (renders solid white only).");
      }
    }
  }

  // 5j. Catch inverted spine IK sign bug: atan2(segs[i] - segs[i-1]) followed by segs[i-1] - Math.cos(ang).
  if (/Math\.atan2\s*\(\s*this\.segs\[i\]\.y\s*-\s*this\.segs\[i\s*-\s*1\]\.y\s*,\s*this\.segs\[i\]\.x\s*-\s*this\.segs\[i\s*-\s*1\]\.x\s*\)[\s\S]{0,160}this\.segs\[i\s*-\s*1\]\.x\s*-\s*Math\.cos/i.test(joinedJs)) {
    issues.push("Spine IK subtracts Math.cos(ang) from `segs[i-1]` when `ang` already points from `i-1` to `i`, collapsing fish segments into the head — use `+ Math.cos(ang)`.");
  }

  // 5k. Catch undeclared canvas/ctx casing mismatch (e.g. `const CANVAS = ...` but `canvas.addEventListener(...)` throws ReferenceError).
  if (/\b(?:const|let|var)\s+CANVAS\b/.test(joinedJs) && !/\b(?:const|let|var)\s+canvas\b/.test(joinedJs) && /\bcanvas\s*\./.test(joinedJs)) {
    issues.push("Runtime ReferenceError: script declares `CANVAS` in uppercase but references lowercase `canvas.*` — unify variable casing.");
  }
  if (/\b(?:const|let|var)\s+CTX\b/.test(joinedJs) && !/\b(?:const|let|var)\s+ctx\b/.test(joinedJs) && /\bctx\s*\./.test(joinedJs)) {
    issues.push("Runtime ReferenceError: script declares `CTX` in uppercase but references lowercase `ctx.*` — unify variable casing.");
  }

  // 5l. Catch toaster occluded behind lily pad when wrapped in `if (!color)` AFTER lily pads already set `color`.
  const padLoopIdx = joinedJs.search(/\bpads?\b[\s\S]{0,300}\bcolor\s*=/i);
  const toasterIdx = joinedJs.search(/\btoaster\b/i);
  if (padLoopIdx >= 0 && toasterIdx > padLoopIdx) {
    const beforeToaster = joinedJs.slice(Math.max(0, toasterIdx - 120), toasterIdx + 120);
    if (/if\s*\(\s*!\s*color\s*\)/.test(beforeToaster)) {
      issues.push("Central toaster is inside `if (!color)` AFTER lily pads already set `color`, causing the center lily pad to hide the toaster completely.");
    }
  }

  // 5m. Catch sub-tile pixel-exact checks inside `col * TILE` grid loops (relY === 2 / Math.abs(dx) < 1 never match when px jumps by TILE).
  const tileSizeNum = Number(joinedJs.match(/\b(?:TILE|TILE_SIZE|CELL)\s*=\s*(\d{1,2})\b/)?.[1] || 0);
  if (tileSizeNum >= 3 && /\bpx\s*=\s*col\s*\*\s*TILE|\bpx\s*=\s*x\s*\*\s*TILE/i.test(joinedJs)) {
    if (/(?:relY\s*===\s*(?:1|2|15|19)|relX\s*===\s*(?:6|15|17|23))/.test(joinedJs) || /Math\.abs\s*\(\s*d[xy]\s*\)\s*<\s*[12]\b[\s\S]{0,80}Math\.abs\s*\(\s*d[xy]\s*\)\s*<\s*[12]\b/.test(joinedJs)) {
      issues.push(`Toaster or lotus geometry uses pixel-exact checks smaller than or unaligned with TILE (${tileSizeNum}px), causing details to vanish on the tile grid — test in tile/cell units (e.g. Math.round(dx/TILE)).`);
    }
  }

  // 5n. Catch defined spatial glyph hash function left unused while glyphs are hardcoded constants.
  if (/\bfunction\s+glyphHash\b/.test(joinedJs) && (joinedJs.match(/\bglyphHash\s*\(/g) || []).length <= 1) {
    issues.push("Spatial glyphHash(x, y) helper is declared but never called — use deterministic `(col, row)` glyph selection instead of uniform constant glyphs.");
  }

  // 5o. Catch identical orbit phase derived from `this.type.charCodeAt(0)` making both Sanke koi steer to the exact same point.
  if (/this\.type\.charCodeAt\s*\(\s*0\s*\)/.test(joinedJs)) {
    issues.push("Orbit phase derives from `this.type.charCodeAt(0)`, causing both Sanke koi to share an identical orbit target — give each koi its own phase offset.");
  }

  // 6. Key focal object check from blueprint MUST_INCLUDE keywords (with koi/lotus/notch synonyms).
  const hasVerifiedNotch = /\bnotch\b|Math\.abs\s*\(\s*[^;{}]{1,60}atan2[^;{}]{1,60}\)\s*[><]|Math\.abs\s*\(\s*\w*ang\w*\s*[-+][^)]{1,30}\)\s*[><]/i.test(joinedJs);
  if (hints.mustInclude.length) {
    const lowerHtml = html.toLowerCase();
    for (const kw of hints.mustInclude) {
      if (/^(?:braille|unicode|ascii|text|dot|pixel|water|pond|background|dark|green|white)$/.test(kw)) continue;
      if (/\b(yamabuki|ogon)\b/.test(kw)) {
        const hasGoldKoi = /\b(gold|golden|yellow|ogon|yamabuki|ca8a04|eab308|facc15)\b/.test(lowerHtml) && /\b(koi|fish)\b/.test(lowerHtml);
        if (hasGoldKoi) continue;
      }
      if (/\b(kohaku|sanke|showa)\b/.test(kw)) {
        const hasKoi = /\b(koi|fish)\b/.test(lowerHtml);
        if (hasKoi) continue;
      }
      if (/\b(lily|pads?)\b/.test(kw) && hasVerifiedNotch && /\bpads?\b/.test(lowerHtml)) continue;
      const tokens = kw
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !/^(the|and|for|with|from|into|red|blue|pink|grey|gray|one|two|six|top|end|big|old|new|art|box|row|col|dot|line|grid|view|pixel|dark|light|bright|small|large|center|central|green|white|purple|orange|gold|yellow|black|water|pond|background)$/.test(w));
      if (!tokens.length) continue;
      const anyMatch = tokens.some((tok) => {
        const stem = tok.replace(/ies$/, "y").replace(/(?:es|s)$/, "");
        if (lowerHtml.includes(tok) || (stem.length >= 3 && lowerHtml.includes(stem))) return true;
        if (stem === "lily" && /lotus|flower/.test(lowerHtml)) return true;
        if (stem === "lotus" && /lily|flower/.test(lowerHtml)) return true;
        return false;
      });
      if (!anyMatch) {
        issues.push(`Missing visual element from reference blueprint: "${kw}".`);
      }
    }
  }

  return { ok: issues.length === 0, issues, warnings, html, charArtQuality };
}
