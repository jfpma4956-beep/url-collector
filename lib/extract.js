import * as cheerio from "cheerio";
import { looksLikeAsset, normalizeUrl } from "./url.js";

function pushUrl(bucket, raw, base, source, kind) {
  const href = normalizeUrl(raw, base);
  if (!href) return;
  bucket.push({ url: href, source, kind, asset: looksLikeAsset(href) });
}

export function extractFromHtml(html, pageUrl) {
  const $ = cheerio.load(html);
  const found = [];

  $("a[href], area[href], link[href]").each((_, el) => {
    const href = $(el).attr("href");
    const rel = String($(el).attr("rel") || "").toLowerCase();
    const kind = el.tagName === "link" ? (rel.includes("canonical") ? "canonical" : "link") : "anchor";
    pushUrl(found, href, pageUrl, pageUrl, kind);
  });

  $("[src]").each((_, el) => {
    pushUrl(found, $(el).attr("src"), pageUrl, pageUrl, "resource");
  });

  $("[srcset]").each((_, el) => {
    const srcset = String($(el).attr("srcset") || "");
    for (const part of srcset.split(",")) {
      const candidate = part.trim().split(/\s+/)[0];
      pushUrl(found, candidate, pageUrl, pageUrl, "resource");
    }
  });

  const canonical = $('link[rel="canonical"]').attr("href");
  if (canonical) pushUrl(found, canonical, pageUrl, pageUrl, "canonical");

  const title = $("title").first().text().trim();
  return { title, found };
}

export function extractFromSitemap(xml, sitemapUrl) {
  const $ = cheerio.load(xml, { xmlMode: true });
  const found = [];
  const nested = [];

  $("url > loc").each((_, el) => {
    pushUrl(found, $(el).text(), sitemapUrl, sitemapUrl, "sitemap");
  });

  $("sitemap > loc").each((_, el) => {
    const href = normalizeUrl($(el).text(), sitemapUrl);
    if (href) nested.push(href);
  });

  if (!found.length && !nested.length) {
    $("loc").each((_, el) => {
      pushUrl(found, $(el).text(), sitemapUrl, sitemapUrl, "sitemap");
    });
  }

  return { found, nested };
}

export function extractFromText(text, pageUrl) {
  const found = [];
  const matches = String(text || "").match(/https?:\/\/[^\s"'<>]+/gi) || [];
  for (const match of matches) {
    pushUrl(found, match.replace(/[),.;]+$/, ""), pageUrl, pageUrl, "text");
  }
  return found;
}
