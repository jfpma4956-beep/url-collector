#!/usr/bin/env node
import fs from "node:fs";
import { collectUrls, resolveOptions } from "./lib/crawler.js";

function parseArgs(argv) {
  const options = { seeds: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--mode") options.mode = next, i += 1;
    else if (arg === "--max-pages") options.maxPages = next, i += 1;
    else if (arg === "--max-depth") options.maxDepth = next, i += 1;
    else if (arg === "--delay") options.delayMs = next, i += 1;
    else if (arg === "--concurrency") options.concurrency = next, i += 1;
    else if (arg === "--allowlist") options.allowlist = next, i += 1;
    else if (arg === "--out") options.out = next, i += 1;
    else if (arg === "--format") options.format = next, i += 1;
    else if (arg === "--no-robots") options.respectRobots = false;
    else if (arg === "--no-assets") options.includeAssets = false;
    else if (arg === "--allow-local") options.allowLocal = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (!arg.startsWith("-")) options.seeds.push(arg);
  }
  return options;
}

function printHelp() {
  console.log(`URL Collector

Cara pakai:
  node cli.js https://example.com https://example.org --mode all --max-pages 100

Opsi:
  --mode same-origin|same-domain|allowlist|all
  --max-pages 200
  --max-depth 3
  --delay 350
  --concurrency 3
  --allowlist "contoh.com, lain.org"
  --out hasil.json
  --format json|csv|txt
  --no-robots
  --no-assets
  --allow-local
`);
}

function toCsv(results) {
  const header = "url,domain,kind,status,title,crawled";
  const rows = results.map((row) =>
    [row.url, row.domain, row.kind, row.status ?? "", JSON.stringify(row.title || ""), row.crawled ? "yes" : "no"].join(",")
  );
  return [header, ...rows].join("\n");
}

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.seeds.length) {
  printHelp();
  process.exit(args.help ? 0 : 1);
}

const options = resolveOptions(args);
console.error(`Mulai mengumpulkan dari ${options.seeds.length} sumber, mode ${options.mode}...`);

const result = await collectUrls(options, {
  onEvent(event, payload) {
    if (event === "status") {
      process.stderr.write(`\rDitemukan ${payload.found} URL | dirayapi ${payload.crawled} | domain ${payload.domains}   `);
    }
  },
});

process.stderr.write("\n");

const format = args.format || (args.out?.endsWith(".csv") ? "csv" : args.out?.endsWith(".txt") ? "txt" : "json");
let output;
if (format === "csv") output = toCsv(result.results);
else if (format === "txt") output = result.results.map((item) => item.url).join("\n");
else output = JSON.stringify(result, null, 2);

if (args.out) {
  fs.writeFileSync(args.out, output);
  console.error(`Disimpan ke ${args.out} (${result.results.length} URL)`);
} else {
  console.log(output);
}
