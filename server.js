import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { UrlCrawler, resolveOptions } from "./lib/crawler.js";
import { clearRobotsCache } from "./lib/robots.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3780;

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const jobs = new Map();

function csvEscape(value) {
  const text = String(value ?? "");
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function toCsv(results) {
  const header = ["url", "domain", "kind", "status", "title", "crawled", "asset", "depth", "sources"];
  const lines = [header.join(",")];
  for (const row of results) {
    lines.push(
      [
        row.url,
        row.domain,
        row.kind,
        row.status ?? "",
        row.title ?? "",
        row.crawled ? "yes" : "no",
        row.asset ? "yes" : "no",
        row.depth ?? "",
        (row.sources || []).join(" | "),
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  return lines.join("\n");
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, name: "url-collector" });
});

app.post("/api/jobs", (req, res) => {
  const options = resolveOptions(req.body || {});
  if (!options.seeds.length) {
    res.status(400).json({ error: "Masukkan minimal satu URL atau domain." });
    return;
  }

  clearRobotsCache();
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const listeners = new Set();
  const history = [];

  const job = {
    id,
    crawler: null,
    listeners,
    history,
    result: null,
  };

  const crawler = new UrlCrawler(options, {
    onEvent(event, payload) {
      const message = { event, payload, at: Date.now() };
      history.push(message);
      if (history.length > 5000) history.shift();
      for (const listener of listeners) listener(message);
      if (event === "done") job.result = payload;
    },
  });

  job.crawler = crawler;
  jobs.set(id, job);

  crawler.run().catch((error) => {
    const message = { event: "error", payload: { message: error.message }, at: Date.now() };
    history.push(message);
    for (const listener of listeners) listener(message);
  });

  res.json({ id, options });
});

app.get("/api/jobs/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: "Job tidak ditemukan." });
    return;
  }
  res.json({
    id: job.id,
    snapshot: job.crawler.snapshot(),
    results: job.crawler.results().map((item) => job.crawler.serialize(item)),
    errors: job.crawler.errors,
  });
});

app.get("/api/jobs/:id/events", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: "Job tidak ditemukan." });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const send = (message) => {
    res.write(`event: ${message.event}\n`);
    res.write(`data: ${JSON.stringify(message.payload)}\n\n`);
  };

  for (const message of job.history) send(message);

  const listener = (message) => send(message);
  job.listeners.add(listener);
  req.on("close", () => job.listeners.delete(listener));
});

app.post("/api/jobs/:id/stop", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: "Job tidak ditemukan." });
    return;
  }
  job.crawler.stop();
  res.json({ ok: true });
});

app.post("/api/jobs/:id/pause", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: "Job tidak ditemukan." });
    return;
  }
  job.crawler.pause();
  res.json({ ok: true });
});

app.post("/api/jobs/:id/resume", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: "Job tidak ditemukan." });
    return;
  }
  job.crawler.resume();
  res.json({ ok: true });
});

app.get("/api/jobs/:id/export", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: "Job tidak ditemukan." });
    return;
  }

  const format = String(req.query.format || "json").toLowerCase();
  const results = job.crawler.results().map((item) => job.crawler.serialize(item));

  if (format === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="urls-${job.id}.csv"`);
    res.send(toCsv(results));
    return;
  }

  if (format === "txt") {
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="urls-${job.id}.txt"`);
    res.send(results.map((item) => item.url).join("\n"));
    return;
  }

  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="urls-${job.id}.json"`);
  res.send(JSON.stringify({ snapshot: job.crawler.snapshot(), results }, null, 2));
});

app.use((err, _req, res, _next) => {
  res.status(400).json({ error: err.message || "Permintaan tidak valid." });
});

app.listen(PORT, () => {
  console.log(`URL Collector berjalan di http://localhost:${PORT}`);
});
