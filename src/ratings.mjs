/* ============================================================
   Task ratings + task intent. Pure functions, no imports.
   The decision model refines these marks; they are the fallback
   and the starting point ("marking system by decision model").
   ============================================================ */

export const TASKS = [
  { id: "img", dim: "img", label: "IMAGE", title: "Image", group: "image" },
  { id: "code", dim: "code", label: "CODE", title: "Code", group: "code" },
  { id: "long", dim: "long", label: "LONG TEXT", title: "Long text", group: "long" },
  { id: "vision", dim: "vision", label: "VISION", title: "Vision (read images)", group: "vision" },
  { id: "chat", dim: "chat", label: "CHAT", title: "Chat", group: "chat" },
];

export const RATING_DIMS = ["img", "code", "long", "chat", "vision"];

/** Auto task focus choices. "all" lets the decision model pick the task. */
export const TASK_FOCUS = [
  { id: "all", label: "All", title: "The decision model picks the task (image, code, long, vision, chat) and the best model." },
  { id: "fastest", label: "Fastest", title: "Quick answers from the fastest ready chat model. Backups answer if it fails." },
  { id: "vision", label: "Vision", title: "Read images, screenshots, and image links with a vision model." },
  { id: "chat", label: "Chat", title: "General questions and conversation." },
  { id: "code", label: "Code", title: "Write, fix, and explain code." },
];
export const TASK_FOCUS_IDS = TASK_FOCUS.map((t) => t.id);

/** True when a model name points to a model that can read images. */
export function guessVision(remoteId) {
  const id = String(remoteId || "").toLowerCase();
  if (!id) return false;
  if (/(tts|transcribe|embedding|embed|lyria|live|robotics|computer-use|deep-research|genie|antigravity|aqa|-image\b|image-|imagen|banana|\.image\b)/i.test(id)) return false;
  return /(gemini|gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|claude-(3|4)|llama-?4|llama-3\.2[^,]*vision|nemotron[^,]*omni|\bomni\b|qwen[^,]*vl(?:\b|-)|pixtral|llava|internvl|minicpm-v|gemma-3|grok[^,]*vision|\bvision\b)/i.test(id);
}

/** Deterministic name-based marks (0-100) for the four task rings. */
export function heuristicRatings(model = {}) {
  const id = String(model.remoteId || model.name || "").toLowerCase();
  const isImage = !!model.image || model.kind === "image";
  if (isImage) {
    let img = 82;
    if (/flux[.-]?1[.-]?dev|flux[.-]?2|flux[.-]?ultra|flux[.-]?pro|sd3|stable-diffusion-3\.5|qwen-image|imagen-4|ideogram|recraft/i.test(id)) img = 92;
    else if (/schnell|turbo|lightning|fast/i.test(id)) img = 84;
    else if (/demo-image/.test(id)) img = 70;
    return { img, code: 0, long: 0, chat: 0, vision: 0 };
  }
  let code = 72;
  let long = 68;
  let chat = 76;
  let vision = 0;
  if (guessVision(id)) {
    vision = 78;
    if (/gemini-2\.5-pro|gemini-3|gpt-5|gpt-4\.1|claude-(3\.7|4)|opus/i.test(id)) vision = 95;
    else if (/gemini|pro\b|gpt-4o/i.test(id)) vision = 88;
    else if (/omni|llama-?4|maverick|scout/i.test(id)) vision = 84;
    else if (/flash|mini|nano/i.test(id)) vision = 80;
  }
  if (/demo-alpha/.test(id)) {
    code = 58;
    long = 52;
    chat = 64;
  } else if (/demo-beta/.test(id)) {
    code = 72;
    long = 68;
    chat = 76;
  } else if (/demo-gamma/.test(id)) {
    code = 82;
    long = 88;
    chat = 80;
  } else {
    const strong = /(opus|gpt-5|o3|o4|gemini-2\.5-pro|gemini-3|deepseek-r1|deepseek-v3|deepseek-r1|405b|671b|253b|550b|ultra|command-a|grok-4)/i.test(id);
    const coder = /(coder|coding|codestral|devstral|codex|granite-code|deepseek-coder|qwen.*coder|qwen3-coder|code-|autocoder)/i.test(id);
    const reason = /(reason|thinking|think|\br1\b|\bo[134]\b|qwq|nemotron.*reason|deepseek-r1)/i.test(id);
    const mid = /(70b|72b|49b|32b|30b|super|large|versatile|nemotron|gpt-4|sonnet|llama-3\.3|llama-4|mistral-large|command-r)/i.test(id);
    const small = /(mini|flash-?lite|nano|\b[1-9]b\b|\b1[0-4]b\b|small|lite|lightning|instant|haiku|free\b)/i.test(id);
    if (strong) {
      code = 88;
      long = 93;
      chat = 86;
    }
    if (coder) {
      code = Math.max(code, 93);
      long = Math.max(long, 74);
      chat = Math.max(chat, 76);
    }
    if (reason) {
      long = Math.max(long, 89);
      code = Math.max(code, 84);
      chat = Math.max(chat, 80);
    }
    if (!strong && mid) {
      code = Math.max(code, 82);
      long = Math.max(long, 80);
      chat = Math.max(chat, 82);
    }
    if (!strong && !coder && !reason && small) {
      code = Math.min(code, 64);
      long = Math.min(long, 60);
      chat = Math.max(chat, 70);
    }
    if (/auto\/coding/.test(id)) {
      code = 90;
      long = 68;
      chat = 72;
    }
    if (/auto\/reasoning|auto\/think/.test(id)) {
      long = 92;
      code = 78;
      chat = 72;
    }
    if (/auto\/chat/.test(id)) {
      chat = 84;
      code = 66;
      long = 60;
    }
    if (/(embed|rerank|guard|moderation|vision-only|ocr)/i.test(id)) {
      code = 40;
      long = 40;
      chat = 50;
    }
  }
  return { img: 0, code: Math.round(code), long: Math.round(long), chat: Math.round(chat), vision: Math.round(vision) };
}

/** Rule-based task intent: image | vision | code | long | chat. */
export function heuristicTask(prompt) {
  const t = String(prompt || "");
  const imageVerb = /\b(generate|create|draw|make|render|design|paint|produce|sketch|imagine)\b[^.!?\n]{0,60}\b(image|images|picture|photo|photograph|illustration|artwork|poster|logo|wallpaper|icon|banner|scene|painting)\b/i.test(t);
  const drawVerb = /\b(draw|sketch|paint)\b\s+(me\s+)?(a|an|the|some)\b/i.test(t);
  if (imageVerb || drawVerb) {
    return { task: "image", confidence: 0.9, reason: "Asks to create an image" };
  }
  const imageUrl = /https?:\/\/[^\s<>"')]+\.(?:png|jpe?g|webp|gif|bmp|avif)(?:\?[^\s<>"')]*)?/i.test(t);
  const visionAsk =
    /\b(what(?:'s| is| are)?|describe|read|explain|analy[sz]e|tell me about|look at|check|summari[sz]e|translate)\b[^.!?\n]{0,60}\b(this|the|that|attached|uploaded|above|following)\s+(image|picture|photo|screenshot|diagram|chart|graph|poster|logo|graphic)\b/i.test(t) ||
    /\b(image|picture|photo|screenshot|diagram)\s+(above|attached|below)\b/i.test(t);
  if (imageUrl || visionAsk) {
    return { task: "vision", confidence: 0.88, reason: "Asks about an image" };
  }
  const hasFence = /```/.test(t);
  const code =
    /\b(code|coding|function|class|bug|debug|refactor|api|endpoint|regex|sql|query|html|css|javascript|typescript|python|java|rust|golang|component|algorithm|implement|script|compile|stack trace|unit test|coder|debounce|index\.html|landing page|web ?page|website|cli|sdk|database|schema|exception|fix the|fix this|write a (function|program|script|query|class|component|helper))\b/i.test(
      t,
    );
  if (hasFence || code) {
    return { task: "code", confidence: 0.85, reason: "Code or build request" };
  }
  const deep =
    /\b(prove|theorem|step[- ]by[- ]step|analy[sz]e|analysis|reason|compare|contrast|evaluate|trade-?off|architecture|risks?|strategy|math|calculate|derive|explain why|design a|system design|research|plan|roadmap|essay|story|article|summari[sz]e|in depth|detailed)\b/i.test(
      t,
    ) || t.length > 600;
  if (deep) {
    return { task: "long", confidence: 0.8, reason: "Needs analysis or long-form writing" };
  }
  return { task: "chat", confidence: 0.8, reason: "General question" };
}

export function taskDim(task) {
  if (task === "image") return "img";
  return ["code", "long", "chat", "vision"].includes(task) ? task : "chat";
}
