import { extractFromHtml, extractFromSitemap, extractFromText } from "./extract.js";
import { loadRobots } from "./robots.js";
import {
  domainAllowed,
  hostnameOf,
  isPrivateHostname,
  looksLikeAsset,
  normalizeUrl,
  parseSeedList,
} from "./url.js";

const DEFAULTS = {
  mode: "all",
  maxPages: 200,
  maxDepth: 3,
  delayMs: 350,
  concurrency: 3,
  timeoutMs: 12000,
  respectRobots: true,
  includeAssets: true,
  followSitemaps: true,
  allowLocal: false,
};

function clamp(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (!signal) return;
    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function originOf(urlString) {
  const url = new URL(urlString);
  return url.origin;
}

export function resolveOptions(input = {}) {
  const seeds = parseSeedList(input.seeds || input.urls || "");
  const allowlist = parseSeedList(input.allowlist || []).map(hostnameOf).filter(Boolean);
  const extraDomains = String(input.allowlist || "")
    .split(/[\s,;]+/)
    .map((item) => item.replace(/^https?:\/\//i, "").split("/")[0].toLowerCase())
    .filter(Boolean);

  return {
    seeds,
    allowlist: [...new Set([...allowlist, ...extraDomains])],
    mode: ["same-origin", "same-domain", "allowlist", "all"].includes(input.mode) ? input.mode : DEFAULTS.mode,
    maxPages: clamp(input.maxPages, 1, 5000, DEFAULTS.maxPages),
    maxDepth: clamp(input.maxDepth, 0, 8, DEFAULTS.maxDepth),
    delayMs: clamp(input.delayMs, 0, 10000, DEFAULTS.delayMs),
    concurrency: clamp(input.concurrency, 1, 8, DEFAULTS.concurrency),
    timeoutMs: clamp(input.timeoutMs, 2000, 30000, DEFAULTS.timeoutMs),
    respectRobots: input.respectRobots !== false,
    includeAssets: input.includeAssets !== false,
    followSitemaps: input.followSitemaps !== false,
    allowLocal: Boolean(input.allowLocal),
    userAgent:
      String(input.userAgent || "").trim() ||
      "UrlCollector/1.0 (+https://github.com; polite multi-domain URL collector)",
  };
}

export class UrlCrawler {
  constructor(options, hooks = {}) {
    this.options = resolveOptions(options);
    this.hooks = hooks;
    this.abort = new AbortController();
    this.paused = false;
    this.running = false;
    this.queue = [];
    this.queued = new Set();
    this.crawled = new Set();
    this.found = new Map();
    this.errors = [];
    this.startedAt = 0;
    this.finishedAt = 0;
    this.active = 0;
  }

  stop() {
    this.abort.abort();
  }

  pause() {
    this.paused = true;
    this.emit("status", this.snapshot());
  }

  resume() {
    this.paused = false;
    this.emit("status", this.snapshot());
  }

  emit(event, payload) {
    if (typeof this.hooks.onEvent === "function") this.hooks.onEvent(event, payload);
  }

  snapshot() {
    const domains = new Set([...this.found.keys()].map(hostnameOf).filter(Boolean));
    return {
      running: this.running,
      paused: this.paused,
      queued: this.queue.length,
      crawled: this.crawled.size,
      found: this.found.size,
      domains: domains.size,
      errors: this.errors.length,
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      options: this.options,
    };
  }

  results() {
    return [...this.found.values()].sort((a, b) => a.url.localeCompare(b.url));
  }

  remember(entry) {
    const existing = this.found.get(entry.url);
    if (existing) {
      existing.sources.add(entry.source);
      if (!existing.status && entry.status) existing.status = entry.status;
      if (!existing.title && entry.title) existing.title = entry.title;
      if (entry.crawled) existing.crawled = true;
      return existing;
    }

    const record = {
      url: entry.url,
      domain: hostnameOf(entry.url),
      kind: entry.kind || "discovered",
      asset: Boolean(entry.asset),
      crawled: Boolean(entry.crawled),
      status: entry.status || null,
      title: entry.title || "",
      depth: entry.depth ?? null,
      sources: new Set(entry.source ? [entry.source] : []),
    };
    this.found.set(entry.url, record);
    this.emit("url", this.serialize(record));
    return record;
  }

  serialize(record) {
    return {
      ...record,
      sources: [...record.sources],
    };
  }

  canVisitHost(urlString) {
    const host = hostnameOf(urlString);
    if (!host) return false;
    if (!this.options.allowLocal && isPrivateHostname(host)) return false;
    return true;
  }

  enqueue(urlString, depth, source, kind = "page") {
    const url = normalizeUrl(urlString);
    if (!url || this.queued.has(url) || this.crawled.has(url)) return;
    if (depth > this.options.maxDepth) return;
    if (!this.canVisitHost(url)) return;
    if (!domainAllowed(url, this.options.mode, this.options.seeds, this.options.allowlist) && kind !== "sitemap") {
      return;
    }
    if (looksLikeAsset(url) && kind !== "sitemap") return;

    this.queued.add(url);
    this.queue.push({ url, depth, source, kind });
  }

  async waitIfPaused() {
    while (this.paused && !this.abort.signal.aborted) {
      await sleep(150, this.abort.signal);
    }
  }

  async fetchUrl(urlString) {
    const response = await fetch(urlString, {
      headers: {
        "User-Agent": this.options.userAgent,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5",
      },
      redirect: "follow",
      signal: AbortSignal.any
        ? AbortSignal.any([this.abort.signal, AbortSignal.timeout(this.options.timeoutMs)])
        : this.abort.signal,
    });
    return response;
  }

  async processSitemaps(pageUrl) {
    if (!this.options.followSitemaps) return;
    const origin = originOf(pageUrl);
    const robots = await loadRobots(origin, this.options.userAgent);
    for (const sitemap of robots.sitemaps) {
      this.remember({ url: sitemap, source: pageUrl, kind: "sitemap", asset: false });
      this.enqueue(sitemap, 0, pageUrl, "sitemap");
    }
  }

  async crawlOne(job) {
    const { url, depth, kind } = job;
    this.crawled.add(url);

    if (this.options.respectRobots && kind !== "sitemap") {
      const robots = await loadRobots(originOf(url), this.options.userAgent);
      if (!robots.allowed(url)) {
        this.remember({ url, source: job.source, kind: "blocked", depth, crawled: false });
        this.emit("skip", { url, reason: "robots.txt" });
        return;
      }
    }

    let response;
    try {
      response = await this.fetchUrl(url);
    } catch (error) {
      if (error.name === "AbortError") throw error;
      this.errors.push({ url, message: error.message });
      this.remember({ url, source: job.source, kind, depth, crawled: true, status: 0, title: error.message });
      this.emit("error", { url, message: error.message });
      return;
    }

    const finalUrl = normalizeUrl(response.url) || url;
    const contentType = String(response.headers.get("content-type") || "").toLowerCase();
    const record = this.remember({
      url: finalUrl,
      source: job.source || finalUrl,
      kind,
      depth,
      crawled: true,
      status: response.status,
    });

    if (!response.ok) {
      if (kind === "sitemap" && response.status === 404) {
        this.emit("skip", { url: finalUrl, reason: "sitemap tidak ada" });
        return;
      }
      this.errors.push({ url: finalUrl, message: `HTTP ${response.status}` });
      return;
    }

    const body = await response.text();

    if (contentType.includes("xml") || kind === "sitemap" || finalUrl.endsWith(".xml")) {
      const sitemap = extractFromSitemap(body, finalUrl);
      for (const item of sitemap.found) {
        if (!this.options.includeAssets && item.asset) continue;
        this.remember({ ...item, depth: depth + 1 });
        if (!item.asset) this.enqueue(item.url, depth + 1, finalUrl, "page");
      }
      for (const nested of sitemap.nested) {
        this.remember({ url: nested, source: finalUrl, kind: "sitemap" });
        this.enqueue(nested, depth, finalUrl, "sitemap");
      }
      return;
    }

    if (contentType.includes("html") || contentType.includes("xhtml") || body.includes("<html")) {
      const extracted = extractFromHtml(body, finalUrl);
      record.title = extracted.title;
      this.emit("url", this.serialize(record));

      for (const item of extracted.found) {
        if (!this.options.includeAssets && item.asset) continue;
        this.remember({ ...item, depth: depth + 1 });
        if (!item.asset) this.enqueue(item.url, depth + 1, finalUrl, "page");
      }

      await this.processSitemaps(finalUrl);
      return;
    }

    if (contentType.includes("text/plain")) {
      for (const item of extractFromText(body, finalUrl)) {
        this.remember({ ...item, depth: depth + 1 });
        this.enqueue(item.url, depth + 1, finalUrl, "page");
      }
    }
  }

  async run() {
    if (!this.options.seeds.length) {
      throw new Error("Masukkan minimal satu URL atau domain awal.");
    }

    this.running = true;
    this.startedAt = Date.now();
    this.emit("status", this.snapshot());

    for (const seed of this.options.seeds) {
      if (!this.canVisitHost(seed) && !this.options.allowLocal) {
        this.errors.push({ url: seed, message: "Host lokal atau privat diblokir." });
        continue;
      }
      this.remember({ url: seed, source: seed, kind: "seed", depth: 0 });
      this.enqueue(seed, 0, seed, "page");
      if (this.options.followSitemaps) {
        this.enqueue(`${originOf(seed)}/sitemap.xml`, 0, seed, "sitemap");
      }
    }

    try {
      while ((this.queue.length || this.active) && this.crawled.size < this.options.maxPages) {
        if (this.abort.signal.aborted) break;
        await this.waitIfPaused();

        while (
          this.queue.length &&
          this.active < this.options.concurrency &&
          this.crawled.size + this.active < this.options.maxPages
        ) {
          const job = this.queue.shift();
          this.active += 1;
          this.crawlOne(job)
            .catch((error) => {
              if (error.name !== "AbortError") {
                this.errors.push({ url: job.url, message: error.message });
                this.emit("error", { url: job.url, message: error.message });
              }
            })
            .finally(() => {
              this.active -= 1;
              this.emit("status", this.snapshot());
            });

          if (this.options.delayMs) {
            try {
              await sleep(this.options.delayMs, this.abort.signal);
            } catch {
              break;
            }
          }
        }

        await sleep(40, this.abort.signal).catch(() => {});
      }

      while (this.active) {
        await sleep(40).catch(() => {});
      }
    } finally {
      this.running = false;
      this.finishedAt = Date.now();
      this.emit("status", this.snapshot());
      this.emit("done", {
        ...this.snapshot(),
        results: this.results().map((item) => this.serialize(item)),
        errorList: this.errors,
      });
    }

    return {
      ...this.snapshot(),
      results: this.results().map((item) => this.serialize(item)),
      errorList: this.errors,
    };
  }
}

export async function collectUrls(options, hooks) {
  const crawler = new UrlCrawler(options, hooks);
  return crawler.run();
}
