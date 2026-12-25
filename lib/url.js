const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "gclid",
  "fbclid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "msclkid",
]);

const SKIP_EXTENSIONS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".svg",
  ".ico",
  ".bmp",
  ".mp3",
  ".mp4",
  ".avi",
  ".mov",
  ".wmv",
  ".webm",
  ".mkv",
  ".zip",
  ".rar",
  ".7z",
  ".gz",
  ".tar",
  ".exe",
  ".dmg",
  ".iso",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
  ".otf",
  ".pdf",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".ppt",
  ".pptx",
]);

const BLOCKED_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "metadata.google.internal",
]);

export function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function hostnameOf(value) {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function registrableHint(hostname) {
  const host = String(hostname || "")
    .toLowerCase()
    .replace(/\.$/, "");
  if (!host) return "";
  const parts = host.split(".").filter(Boolean);
  if (parts.length <= 2) return host;
  const lastTwo = parts.slice(-2).join(".");
  const secondLevel = new Set(["co", "com", "net", "org", "ac", "gov", "edu"]);
  if (parts.length >= 3 && secondLevel.has(parts[parts.length - 2]) && parts[parts.length - 1].length === 2) {
    return parts.slice(-3).join(".");
  }
  return lastTwo;
}

export function normalizeUrl(raw, base, { stripTracking = true } = {}) {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("#")) return null;
  if (/^(javascript|mailto|tel|data|blob|file|about):/i.test(trimmed)) return null;

  let url;
  try {
    url = base ? new URL(trimmed, base) : new URL(trimmed);
  } catch {
    return null;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  url.hash = "";
  url.hostname = url.hostname.toLowerCase();
  url.username = "";
  url.password = "";

  if ((url.protocol === "http:" && url.port === "80") || (url.protocol === "https:" && url.port === "443")) {
    url.port = "";
  }

  if (stripTracking) {
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) url.searchParams.delete(key);
    }
  }

  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.replace(/\/+$/, "") || "/";
  }

  const href = url.toString();
  if (href.length > 2048) return null;
  return href;
}

export function extensionOf(urlString) {
  try {
    const pathname = new URL(urlString).pathname.toLowerCase();
    const match = pathname.match(/(\.[a-z0-9]{1,8})$/);
    return match ? match[1] : "";
  } catch {
    return "";
  }
}

export function looksLikeAsset(urlString) {
  return SKIP_EXTENSIONS.has(extensionOf(urlString));
}

export function isPrivateHostname(hostname) {
  const host = String(hostname || "").toLowerCase();
  if (!host) return true;
  if (BLOCKED_HOSTS.has(host)) return true;
  if (host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (/^127\./.test(host)) return true;
  if (/^10\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
  if (host === "[::1]" || host.startsWith("[fc") || host.startsWith("[fd") || host.startsWith("[fe80")) return true;
  return false;
}

export function parseSeedList(input) {
  const lines = Array.isArray(input) ? input : String(input || "").split(/[\s,;]+/);
  const seeds = [];
  const seen = new Set();
  for (const line of lines) {
    const value = String(line || "").trim();
    if (!value) continue;
    const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    const normalized = normalizeUrl(withProtocol);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    seeds.push(normalized);
  }
  return seeds;
}

export function domainAllowed(urlString, mode, seeds, allowlist) {
  const host = hostnameOf(urlString);
  if (!host) return false;

  if (mode === "all") return true;

  const seedHosts = seeds.map(hostnameOf).filter(Boolean);
  const seedRoots = seedHosts.map(registrableHint);

  if (mode === "same-origin") {
    return seedHosts.includes(host);
  }

  if (mode === "same-domain") {
    const root = registrableHint(host);
    return seedRoots.includes(root);
  }

  if (mode === "allowlist") {
    const allowed = (allowlist || []).map((item) => String(item).trim().toLowerCase()).filter(Boolean);
    return allowed.some((entry) => host === entry || host.endsWith(`.${entry}`) || registrableHint(host) === registrableHint(entry));
  }

  return false;
}
