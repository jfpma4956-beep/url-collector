import { normalizeUrl } from "./url.js";

const cache = new Map();

function parseRobots(text) {
  const groups = [];
  let current = { agents: [], rules: [], sitemaps: [] };

  const flush = () => {
    if (current.agents.length || current.rules.length) groups.push(current);
    current = { agents: [], rules: [], sitemaps: current.sitemaps };
  };

  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();

    if (field === "sitemap") {
      current.sitemaps.push(value);
      continue;
    }

    if (field === "user-agent") {
      if (current.rules.length) flush();
      current.agents.push(value.toLowerCase());
      continue;
    }

    if (field === "allow" || field === "disallow") {
      current.rules.push({ type: field, path: value });
    }
  }

  flush();
  return groups;
}

function matchingGroup(groups, userAgent) {
  const ua = userAgent.toLowerCase();
  const specific = groups.find((group) => group.agents.some((agent) => agent !== "*" && ua.includes(agent)));
  if (specific) return specific;
  return groups.find((group) => group.agents.includes("*")) || { agents: ["*"], rules: [], sitemaps: [] };
}

function pathAllowed(group, pathname) {
  const path = pathname || "/";
  let winner = { type: "allow", length: -1 };

  for (const rule of group.rules) {
    if (!rule.path) {
      if (rule.type === "disallow") continue;
    }
    const pattern = rule.path || "/";
    if (path.startsWith(pattern) && pattern.length >= winner.length) {
      winner = { type: rule.type, length: pattern.length };
    }
  }

  return winner.type !== "disallow";
}

export async function loadRobots(origin, userAgent, fetchImpl = fetch) {
  if (cache.has(origin)) return cache.get(origin);

  const robotsUrl = `${origin}/robots.txt`;
  const result = { allowed: () => true, sitemaps: [], fetched: false };

  try {
    const response = await fetchImpl(robotsUrl, {
      headers: { "User-Agent": userAgent, Accept: "text/plain,*/*" },
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      cache.set(origin, result);
      return result;
    }

    const text = await response.text();
    const groups = parseRobots(text);
    const group = matchingGroup(groups, userAgent);
    const sitemaps = [...new Set(groups.flatMap((item) => item.sitemaps))]
      .map((item) => normalizeUrl(item, origin))
      .filter(Boolean);

    const parsed = {
      fetched: true,
      sitemaps,
      allowed(urlString) {
        try {
          const url = new URL(urlString);
          return pathAllowed(group, url.pathname + url.search);
        } catch {
          return false;
        }
      },
    };
    cache.set(origin, parsed);
    return parsed;
  } catch {
    cache.set(origin, result);
    return result;
  }
}

export function clearRobotsCache() {
  cache.clear();
}
