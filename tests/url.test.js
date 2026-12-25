import test from "node:test";
import assert from "node:assert/strict";
import { domainAllowed, normalizeUrl, parseSeedList, registrableHint } from "../lib/url.js";
import { extractFromHtml, extractFromSitemap } from "../lib/extract.js";

test("normalizeUrl resolves relative links and strips tracking", () => {
  const url = normalizeUrl("/about?utm_source=x&id=2#top", "https://Example.com/blog/");
  assert.equal(url, "https://example.com/about?id=2");
});

test("parseSeedList accepts domains without protocol", () => {
  assert.deepEqual(parseSeedList("example.com\nhttps://example.org"), [
    "https://example.com/",
    "https://example.org/",
  ]);
});

test("domainAllowed supports multi-domain mode", () => {
  const seeds = ["https://example.com/"];
  assert.equal(domainAllowed("https://other.org/a", "all", seeds, []), true);
  assert.equal(domainAllowed("https://other.org/a", "same-domain", seeds, []), false);
  assert.equal(domainAllowed("https://blog.example.com/a", "same-domain", seeds, []), true);
  assert.equal(registrableHint("blog.example.com"), "example.com");
});

test("extractFromHtml finds anchors and resources", () => {
  const html = `<html><head><title>Halo</title></head><body>
    <a href="/satu">Satu</a>
    <a href="https://lain.org/dua">Dua</a>
    <img src="/foto.png" />
  </body></html>`;
  const { title, found } = extractFromHtml(html, "https://example.com/");
  assert.equal(title, "Halo");
  const urls = found.map((item) => item.url);
  assert.ok(urls.includes("https://example.com/satu"));
  assert.ok(urls.includes("https://lain.org/dua"));
  assert.ok(urls.includes("https://example.com/foto.png"));
});

test("extractFromSitemap reads loc entries", () => {
  const xml = `<?xml version="1.0"?><urlset>
    <url><loc>https://example.com/a</loc></url>
    <url><loc>https://example.com/b</loc></url>
  </urlset>`;
  const { found } = extractFromSitemap(xml, "https://example.com/sitemap.xml");
  assert.deepEqual(
    found.map((item) => item.url),
    ["https://example.com/a", "https://example.com/b"]
  );
});
