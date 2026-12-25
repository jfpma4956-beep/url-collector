import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { collectUrls } from "../lib/crawler.js";

function startSite(getPages) {
  const server = http.createServer((req, res) => {
    const pages = getPages();
    const page = pages[req.url] || pages[req.url.replace(/\/$/, "")];
    if (!page) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("missing");
      return;
    }
    res.writeHead(200, { "Content-Type": page.type || "text/html; charset=utf-8" });
    res.end(page.body);
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, origin: `http://127.0.0.1:${port}` });
    });
  });
}

test("collects URLs across two local domains", async () => {
  const siteB = await startSite(() => ({
    "/": { body: `<html><head><title>B</title></head><body><a href="/lanjut">Lanjut</a></body></html>` },
    "/lanjut": { body: `<html><head><title>B2</title></head><body>Selesai</body></html>` },
    "/robots.txt": { type: "text/plain", body: "User-agent: *\nAllow: /\n" },
  }));

  const siteA = await startSite(() => ({
    "/": {
      body: `<html><head><title>A</title></head><body>
        <a href="/dalam">Dalam</a>
        <a href="${siteB.origin}/">Ke B</a>
      </body></html>`,
    },
    "/dalam": { body: `<html><head><title>A2</title></head><body>Dalam</body></html>` },
    "/robots.txt": { type: "text/plain", body: "User-agent: *\nAllow: /\n" },
    "/sitemap.xml": {
      type: "application/xml",
      body: `<?xml version="1.0"?><urlset><url><loc>${siteA.origin}/dalam</loc></url></urlset>`,
    },
  }));

  try {
    const result = await collectUrls({
      seeds: [siteA.origin],
      mode: "all",
      maxPages: 20,
      maxDepth: 3,
      delayMs: 0,
      concurrency: 2,
      allowLocal: true,
      respectRobots: true,
      followSitemaps: true,
    });

    const urls = result.results.map((item) => item.url);
    assert.ok(urls.some((url) => url.startsWith(siteA.origin)));
    assert.ok(urls.some((url) => url.includes("/dalam")));
    assert.ok(urls.some((url) => url.startsWith(siteB.origin)));
    assert.ok(urls.some((url) => url.startsWith(siteB.origin) && url.includes("/lanjut")));
    const origins = new Set(result.results.map((item) => new URL(item.url).origin));
    assert.ok(origins.has(siteA.origin));
    assert.ok(origins.has(siteB.origin));
  } finally {
    siteA.server.close();
    siteB.server.close();
  }
});
