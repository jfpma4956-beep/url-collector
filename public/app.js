const form = document.getElementById("crawl-form");
const startBtn = document.getElementById("start-btn");
const pauseBtn = document.getElementById("pause-btn");
const stopBtn = document.getElementById("stop-btn");
const statusText = document.getElementById("status-text");
const queueText = document.getElementById("queue-text");
const progressBar = document.getElementById("progress-bar");
const resultsBody = document.getElementById("results-body");
const resultCount = document.getElementById("result-count");
const filterInput = document.getElementById("filter");
const domainFilter = document.getElementById("domain-filter");
const exportButtons = ["export-txt", "export-csv", "export-json"].map((id) => document.getElementById(id));

const state = {
  jobId: null,
  source: null,
  paused: false,
  rows: new Map(),
  maxPages: 150,
};

function setBusy(busy) {
  startBtn.disabled = busy;
  pauseBtn.disabled = !busy;
  stopBtn.disabled = !busy;
  exportButtons.forEach((button) => {
    button.disabled = !state.jobId;
  });
}

function updateStats(snapshot) {
  document.getElementById("stat-found").textContent = snapshot.found ?? state.rows.size;
  document.getElementById("stat-crawled").textContent = snapshot.crawled ?? 0;
  document.getElementById("stat-domains").textContent = snapshot.domains ?? 0;
  document.getElementById("stat-errors").textContent = snapshot.errors ?? 0;
  queueText.textContent = `Antrean ${snapshot.queued ?? 0}`;
  const crawled = snapshot.crawled ?? 0;
  const maxPages = snapshot.options?.maxPages || state.maxPages;
  const pct = Math.min(100, Math.round((crawled / Math.max(1, maxPages)) * 100));
  progressBar.style.width = `${snapshot.running ? pct : snapshot.finishedAt ? 100 : pct}%`;

  if (snapshot.paused) statusText.textContent = "Dijeda.";
  else if (snapshot.running) statusText.textContent = "Sedang mengumpulkan URL...";
  else if (snapshot.finishedAt) statusText.textContent = "Selesai.";
}

function visibleRows() {
  const query = filterInput.value.trim().toLowerCase();
  const domain = domainFilter.value;
  return [...state.rows.values()].filter((row) => {
    if (domain && row.domain !== domain) return false;
    if (!query) return true;
    return [row.url, row.domain, row.title, row.kind].join(" ").toLowerCase().includes(query);
  });
}

function renderTable() {
  const rows = visibleRows().sort((a, b) => a.url.localeCompare(b.url));
  resultCount.textContent = `${rows.length} URL ditampilkan dari ${state.rows.size} yang ditemukan.`;

  const domains = [...new Set([...state.rows.values()].map((row) => row.domain).filter(Boolean))].sort();
  const current = domainFilter.value;
  domainFilter.innerHTML = `<option value="">Semua domain</option>${domains
    .map((domain) => `<option value="${domain}">${domain}</option>`)
    .join("")}`;
  domainFilter.value = domains.includes(current) ? current : "";

  if (!rows.length) {
    resultsBody.innerHTML = `<tr class="empty"><td colspan="5">${
      state.rows.size ? "Tidak ada URL yang cocok dengan filter." : "Hasil akan muncul di sini setelah pengumpulan dimulai."
    }</td></tr>`;
    return;
  }

  resultsBody.innerHTML = rows
    .slice(0, 1000)
    .map(
      (row) => `<tr>
        <td><a href="${row.url}" target="_blank" rel="noreferrer">${row.url}</a></td>
        <td>${row.domain || "-"}</td>
        <td>${row.kind || "-"}</td>
        <td>${row.status ?? "-"}</td>
        <td>${row.title || "-"}</td>
      </tr>`
    )
    .join("");
}

function upsert(row) {
  state.rows.set(row.url, row);
  renderTable();
}

function connect(jobId) {
  if (state.source) state.source.close();
  const source = new EventSource(`/api/jobs/${jobId}/events`);
  state.source = source;

  source.addEventListener("status", (event) => updateStats(JSON.parse(event.data)));
  source.addEventListener("url", (event) => upsert(JSON.parse(event.data)));
  source.addEventListener("error", (event) => {
    if (event.data) {
      const payload = JSON.parse(event.data);
      if (payload.message && !payload.url) statusText.textContent = payload.message;
    }
  });
  source.addEventListener("done", (event) => {
    const payload = JSON.parse(event.data);
    updateStats(payload);
    for (const row of payload.results || []) state.rows.set(row.url, row);
    renderTable();
    setBusy(false);
    pauseBtn.textContent = "Jeda";
    state.paused = false;
    source.close();
  });
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  state.rows.clear();
  renderTable();
  state.maxPages = Number(document.getElementById("maxPages").value) || 150;

  const payload = {
    seeds: document.getElementById("seeds").value,
    mode: document.getElementById("mode").value,
    allowlist: document.getElementById("allowlist").value,
    maxPages: state.maxPages,
    maxDepth: Number(document.getElementById("maxDepth").value),
    delayMs: Number(document.getElementById("delayMs").value),
    respectRobots: document.getElementById("respectRobots").checked,
    includeAssets: document.getElementById("includeAssets").checked,
    followSitemaps: document.getElementById("followSitemaps").checked,
    allowLocal: document.getElementById("allowLocal").checked,
  };

  const response = await fetch("/api/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok) {
    statusText.textContent = data.error || "Gagal memulai.";
    return;
  }

  state.jobId = data.id;
  setBusy(true);
  statusText.textContent = "Sedang mengumpulkan URL...";
  connect(data.id);
});

pauseBtn.addEventListener("click", async () => {
  if (!state.jobId) return;
  state.paused = !state.paused;
  await fetch(`/api/jobs/${state.jobId}/${state.paused ? "pause" : "resume"}`, { method: "POST" });
  pauseBtn.textContent = state.paused ? "Lanjut" : "Jeda";
});

stopBtn.addEventListener("click", async () => {
  if (!state.jobId) return;
  await fetch(`/api/jobs/${state.jobId}/stop`, { method: "POST" });
});

filterInput.addEventListener("input", renderTable);
domainFilter.addEventListener("change", renderTable);

for (const format of ["txt", "csv", "json"]) {
  document.getElementById(`export-${format}`).addEventListener("click", () => {
    if (!state.jobId) return;
    window.location.href = `/api/jobs/${state.jobId}/export?format=${format}`;
  });
}
