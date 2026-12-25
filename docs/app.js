import {
  ALL_RULES,
  DEFAULT_CONFIG,
  autoFixStrictCatalog,
  checkCatalog,
  diffCatalogs,
  formatCheckJson,
  formatCheckMarkdown,
  formatCheckSarif,
  formatDiffMarkdown,
  mergeConfig,
  normalizeCatalog,
} from "./engine/browser.js";
import { DIFF_PRESET, PRESETS } from "./presets.js";

const TOKEN_COLORS = ["#e5a93c", "#38bdf8", "#34d399", "#fb7185", "#a78bfa", "#f97316"];

const state = {
  tab: "check",
  providers: new Set(["openai-strict", "mcp"]),
  maxTotalTokens: 4000,
  maxToolTokens: 500,
  sevFilter: "all",
  diffView: "changes",
  rulesCat: "all",
  rulesQuery: "",
  localBridgeAvailable: false,
  lastCheckReport: null,
  lastDiffReport: null,
};

const el = {
  modeBadge: document.getElementById("mode-badge"),
  bridgeBar: document.getElementById("bridge-bar"),
  bridgeKind: document.getElementById("bridge-kind"),
  bridgeTarget: document.getElementById("bridge-target"),
  bridgeConnectBtn: document.getElementById("bridge-connect-btn"),
  bridgeHint: document.getElementById("bridge-hint"),
  maxTotalInput: document.getElementById("max-total-input"),
  maxToolInput: document.getElementById("max-tool-input"),
  checkEditor: document.getElementById("check-editor"),
  checkParseError: document.getElementById("check-parse-error"),
  detectedFormatPill: document.getElementById("detected-format-pill"),
  presetButtons: document.getElementById("preset-buttons"),
  fileUpload: document.getElementById("file-upload"),
  formatJsonBtn: document.getElementById("format-json-btn"),
  autofixBtn: document.getElementById("autofix-btn"),
  copyMdBtn: document.getElementById("copy-md-btn"),
  downloadSarifBtn: document.getElementById("download-sarif-btn"),
  copyJsonBtn: document.getElementById("copy-json-btn"),
  kpiStatus: document.getElementById("kpi-status"),
  kpiTools: document.getElementById("kpi-tools"),
  kpiTokens: document.getElementById("kpi-tokens"),
  kpiCounts: document.getElementById("kpi-counts"),
  budgetRatio: document.getElementById("budget-ratio"),
  tokenTrack: document.getElementById("token-track"),
  tokenLegend: document.getElementById("token-legend"),
  findingsSummaryLabel: document.getElementById("findings-summary-label"),
  findingsList: document.getElementById("findings-list"),
  diffBaseEditor: document.getElementById("diff-base-editor"),
  diffHeadEditor: document.getElementById("diff-head-editor"),
  diffBaseError: document.getElementById("diff-base-error"),
  diffHeadError: document.getElementById("diff-head-error"),
  diffPresetBtn: document.getElementById("diff-preset-btn"),
  diffSwapBtn: document.getElementById("diff-swap-btn"),
  copyDiffMdBtn: document.getElementById("copy-diff-md-btn"),
  diffKpiStatus: document.getElementById("diff-kpi-status"),
  diffKpiTokens: document.getElementById("diff-kpi-tokens"),
  diffKpiBreaking: document.getElementById("diff-kpi-breaking"),
  diffKpiErrors: document.getElementById("diff-kpi-errors"),
  diffChangesList: document.getElementById("diff-changes-list"),
  diffMarkdownBox: document.getElementById("diff-markdown-box"),
  rulesSearch: document.getElementById("rules-search"),
  rulesTbody: document.getElementById("rules-tbody"),
  toast: document.getElementById("toast"),
};

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

let toastTimer = null;
function showToast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.add("hidden"), 2400);
}

function getConfig() {
  const providers = state.providers.size > 0 ? [...state.providers] : ["openai-strict"];
  return mergeConfig(DEFAULT_CONFIG, {}, {
    providers,
    maxTotalTokens: state.maxTotalTokens,
    maxToolTokens: state.maxToolTokens,
  });
}

function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  document.getElementById("view-check").classList.toggle("hidden", tab !== "check");
  document.getElementById("view-diff").classList.toggle("hidden", tab !== "diff");
  document.getElementById("view-rules").classList.toggle("hidden", tab !== "rules");
  if (tab === "diff") runDiff();
  if (tab === "rules") renderRules();
}

function runCheck() {
  try {
    const parsed = JSON.parse(el.checkEditor.value);
    el.checkParseError.classList.add("hidden");
    const catalog = normalizeCatalog(parsed, { source: "playground.json" });
    const report = checkCatalog(catalog, getConfig());
    state.lastCheckReport = report;
    renderCheckReport(report);
  } catch (err) {
    el.checkParseError.textContent = err instanceof Error ? err.message : String(err);
    el.checkParseError.classList.remove("hidden");
  }
}

function renderCheckReport(report) {
  const { catalog, summary, findings, config } = report;
  el.detectedFormatPill.textContent = catalog.sourceFormat;

  el.kpiStatus.textContent = summary.passed ? "PASSED" : "FAILED";
  el.kpiStatus.className = `kpi-value ${summary.passed ? "status-pass" : "status-fail"}`;
  el.kpiTools.textContent = String(summary.toolCount);
  el.kpiTokens.textContent = `~${summary.totalTokens}`;
  el.kpiTokens.className = `kpi-value ${
    summary.totalTokens > config.maxTotalTokens ? "status-fail" : ""
  }`;
  el.kpiCounts.textContent = `${summary.errors} / ${summary.warnings}`;
  el.kpiCounts.className = `kpi-value ${
    summary.errors > 0 ? "status-fail" : summary.warnings > 0 ? "status-warn" : "status-pass"
  }`;

  const budget = Math.max(1, config.maxTotalTokens);
  const pct = Math.min(100, Math.round((summary.totalTokens / budget) * 100));
  el.budgetRatio.textContent = `${summary.totalTokens} / ${budget} tokens (${pct}%)`;

  const sortedTools = [...catalog.tools].sort((a, b) => b.estimatedTokens - a.estimatedTokens);
  const denom = Math.max(budget, summary.totalTokens, 1);
  el.tokenTrack.innerHTML = sortedTools
    .map((tool, i) => {
      const widthPct = ((tool.estimatedTokens / denom) * 100).toFixed(2);
      const col = TOKEN_COLORS[i % TOKEN_COLORS.length];
      return `<div class="token-seg" style="width:${widthPct}%;background:${col}" title="${escapeHtml(tool.name)}: ~${tool.estimatedTokens} tokens"></div>`;
    })
    .join("");

  el.tokenLegend.innerHTML = sortedTools
    .map((tool, i) => {
      const col = TOKEN_COLORS[i % TOKEN_COLORS.length];
      return `<span class="token-pill"><span class="token-dot" style="background:${col}"></span>${escapeHtml(tool.name)} · ~${tool.estimatedTokens}t</span>`;
    })
    .join("");

  const visible =
    state.sevFilter === "all"
      ? findings
      : findings.filter((f) => f.severity === state.sevFilter);

  el.findingsSummaryLabel.textContent = `Showing ${visible.length} of ${findings.length} finding(s)`;

  if (visible.length === 0) {
    el.findingsList.innerHTML = `<div class="empty-state">No matching issues — catalog satisfies active provider &amp; safety checks.</div>`;
    return;
  }

  el.findingsList.innerHTML = visible
    .map(
      (f) => `
      <article class="finding-card sev-${escapeHtml(f.severity)}">
        <div class="finding-top">
          <span class="sev-badge ${escapeHtml(f.severity)}">${escapeHtml(f.severity)}</span>
          <span class="finding-tool">${escapeHtml(f.toolName)}</span>
          <span class="finding-path">${escapeHtml(f.path)}</span>
          <span class="finding-rule">${escapeHtml(f.ruleId)}</span>
        </div>
        <div class="finding-msg">${escapeHtml(f.message)}</div>
        ${f.suggestion ? `<div class="finding-fix">Fix: ${escapeHtml(f.suggestion)}</div>` : ""}
      </article>`,
    )
    .join("");
}

function runDiff() {
  let baseParsed;
  let headParsed;

  try {
    baseParsed = JSON.parse(el.diffBaseEditor.value);
    el.diffBaseError.classList.add("hidden");
  } catch (err) {
    el.diffBaseError.textContent = err instanceof Error ? err.message : String(err);
    el.diffBaseError.classList.remove("hidden");
    return;
  }

  try {
    headParsed = JSON.parse(el.diffHeadEditor.value);
    el.diffHeadError.classList.add("hidden");
  } catch (err) {
    el.diffHeadError.textContent = err instanceof Error ? err.message : String(err);
    el.diffHeadError.classList.remove("hidden");
    return;
  }

  const baseCatalog = normalizeCatalog(baseParsed, { source: "base.json" });
  const headCatalog = normalizeCatalog(headParsed, { source: "head.json" });
  const report = diffCatalogs(baseCatalog, headCatalog, {
    config: getConfig(),
    failOn: "breaking",
  });
  state.lastDiffReport = report;
  renderDiffReport(report);
}

function renderDiffReport(report) {
  el.diffKpiStatus.textContent = report.summary.passed ? "PASSED" : "FAILED";
  el.diffKpiStatus.className = `kpi-value ${report.summary.passed ? "status-pass" : "status-fail"}`;
  const sign = report.tokenDelta >= 0 ? "+" : "";
  el.diffKpiTokens.textContent = `${sign}${report.tokenDelta} (${sign}${report.tokenDeltaPercent}%)`;
  el.diffKpiBreaking.textContent = String(report.summary.breaking);
  el.diffKpiBreaking.className = `kpi-value ${report.summary.breaking > 0 ? "status-fail" : "status-pass"}`;
  el.diffKpiErrors.textContent = String(report.summary.newErrors);
  el.diffKpiErrors.className = `kpi-value ${report.summary.newErrors > 0 ? "status-fail" : "status-pass"}`;

  el.diffMarkdownBox.textContent = formatDiffMarkdown(report);

  const cards = [];
  for (const item of report.items) {
    const sevClass = item.impact === "breaking" ? "error" : item.impact === "warn" ? "warn" : "info";
    cards.push(`
      <article class="finding-card sev-${sevClass}">
        <div class="finding-top">
          <span class="sev-badge ${sevClass}">${escapeHtml(item.impact)}</span>
          <span class="finding-tool">${escapeHtml(item.toolName)}</span>
          <span class="finding-path">${escapeHtml(item.path)}</span>
          <span class="finding-rule">${escapeHtml(item.kind)}</span>
        </div>
        <div class="finding-msg">${escapeHtml(item.message)}</div>
      </article>
    `);
  }

  for (const f of report.newFindings) {
    cards.push(`
      <article class="finding-card sev-${escapeHtml(f.severity)}">
        <div class="finding-top">
          <span class="sev-badge ${escapeHtml(f.severity)}">new ${escapeHtml(f.severity)}</span>
          <span class="finding-tool">${escapeHtml(f.toolName)}</span>
          <span class="finding-path">${escapeHtml(f.path)}</span>
          <span class="finding-rule">${escapeHtml(f.ruleId)}</span>
        </div>
        <div class="finding-msg">${escapeHtml(f.message)}</div>
      </article>
    `);
  }

  el.diffChangesList.innerHTML =
    cards.length > 0
      ? cards.join("")
      : `<div class="empty-state">No contract changes or new regressions detected between base and head.</div>`;
}

function renderRules() {
  const q = state.rulesQuery.trim().toLowerCase();
  const filtered = ALL_RULES.filter((r) => {
    const catOk = state.rulesCat === "all" || r.category === state.rulesCat;
    const queryOk =
      !q || r.id.toLowerCase().includes(q) || r.description.toLowerCase().includes(q);
    return catOk && queryOk;
  });

  el.rulesTbody.innerHTML = filtered
    .map(
      (r) => `
      <tr>
        <td><code>${escapeHtml(r.id)}</code></td>
        <td><span class="sev-badge ${escapeHtml(r.defaultSeverity)}">${escapeHtml(r.defaultSeverity)}</span></td>
        <td><span class="pill">${escapeHtml(r.category)}</span></td>
        <td>${escapeHtml(r.description)}</td>
      </tr>`,
    )
    .join("");
}

function renderPresets() {
  el.presetButtons.innerHTML = Object.entries(PRESETS)
    .map(
      ([id, preset], idx) =>
        `<button type="button" class="chip-btn${idx === 0 ? " active" : ""}" data-preset="${id}">${escapeHtml(preset.label)}</button>`,
    )
    .join("");

  el.presetButtons.addEventListener("click", (evt) => {
    const btn = evt.target.closest("[data-preset]");
    if (!btn) return;
    const preset = PRESETS[btn.dataset.preset];
    if (!preset) return;
    el.presetButtons.querySelectorAll(".chip-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    el.checkEditor.value = JSON.stringify(preset.json, null, 2);
    runCheck();
  });
}

async function copyText(text, label) {
  await navigator.clipboard.writeText(text);
  showToast(`${label} copied to clipboard`);
}

function wireEvents() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll("[data-provider]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = btn.dataset.provider;
      if (state.providers.has(p)) {
        if (state.providers.size === 1) return;
        state.providers.delete(p);
      } else {
        state.providers.add(p);
      }
      btn.classList.toggle("provider-active", state.providers.has(p));
      runCheck();
      if (state.tab === "diff") runDiff();
    });
  });

  el.maxTotalInput.addEventListener("input", () => {
    const val = Number.parseInt(el.maxTotalInput.value, 10);
    if (Number.isFinite(val) && val > 0) {
      state.maxTotalTokens = val;
      runCheck();
    }
  });

  el.maxToolInput.addEventListener("input", () => {
    const val = Number.parseInt(el.maxToolInput.value, 10);
    if (Number.isFinite(val) && val > 0) {
      state.maxToolTokens = val;
      runCheck();
    }
  });

  el.checkEditor.addEventListener("input", runCheck);
  el.diffBaseEditor.addEventListener("input", runDiff);
  el.diffHeadEditor.addEventListener("input", runDiff);

  document.querySelectorAll("[data-sev-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.sevFilter = btn.dataset.sevFilter;
      document
        .querySelectorAll("[data-sev-filter]")
        .forEach((b) => b.classList.toggle("active", b === btn));
      if (state.lastCheckReport) renderCheckReport(state.lastCheckReport);
    });
  });

  document.querySelectorAll("[data-diff-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.diffView = btn.dataset.diffView;
      document
        .querySelectorAll("[data-diff-view]")
        .forEach((b) => b.classList.toggle("active", b === btn));
      el.diffChangesList.classList.toggle("hidden", state.diffView !== "changes");
      el.diffMarkdownBox.classList.toggle("hidden", state.diffView !== "markdown");
    });
  });

  el.formatJsonBtn.addEventListener("click", () => {
    try {
      el.checkEditor.value = JSON.stringify(JSON.parse(el.checkEditor.value), null, 2);
      runCheck();
      showToast("JSON formatted");
    } catch {
      showToast("Fix JSON syntax before formatting");
    }
  });

  el.autofixBtn.addEventListener("click", () => {
    try {
      const catalog = normalizeCatalog(JSON.parse(el.checkEditor.value));
      const fixed = autoFixStrictCatalog(catalog);
      el.checkEditor.value = JSON.stringify({ tools: fixed.tools }, null, 2);
      runCheck();
      showToast("Applied OpenAI Strict Mode schema fixes");
    } catch {
      showToast("Cannot auto-fix invalid JSON");
    }
  });

  el.fileUpload.addEventListener("change", async () => {
    const file = el.fileUpload.files?.[0];
    if (!file) return;
    el.checkEditor.value = await file.text();
    runCheck();
    showToast(`Loaded ${file.name}`);
  });

  el.copyMdBtn.addEventListener("click", () => {
    if (state.lastCheckReport) {
      copyText(formatCheckMarkdown(state.lastCheckReport), "PR Markdown");
    }
  });

  el.copyJsonBtn.addEventListener("click", () => {
    if (state.lastCheckReport) {
      copyText(formatCheckJson(state.lastCheckReport), "JSON report");
    }
  });

  el.downloadSarifBtn.addEventListener("click", () => {
    if (!state.lastCheckReport) return;
    const blob = new Blob([formatCheckSarif(state.lastCheckReport)], {
      type: "application/sarif+json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "toolrift.sarif";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Downloaded toolrift.sarif");
  });

  el.diffPresetBtn.addEventListener("click", () => {
    el.diffBaseEditor.value = JSON.stringify(DIFF_PRESET.base, null, 2);
    el.diffHeadEditor.value = JSON.stringify(DIFF_PRESET.head, null, 2);
    runDiff();
  });

  el.diffSwapBtn.addEventListener("click", () => {
    const tmp = el.diffBaseEditor.value;
    el.diffBaseEditor.value = el.diffHeadEditor.value;
    el.diffHeadEditor.value = tmp;
    runDiff();
  });

  el.copyDiffMdBtn.addEventListener("click", () => {
    if (state.lastDiffReport) {
      copyText(formatDiffMarkdown(state.lastDiffReport), "Diff Markdown");
    }
  });

  el.rulesSearch.addEventListener("input", () => {
    state.rulesQuery = el.rulesSearch.value;
    renderRules();
  });

  document.getElementById("rules-category-pills").addEventListener("click", (evt) => {
    const btn = evt.target.closest("[data-cat]");
    if (!btn) return;
    state.rulesCat = btn.dataset.cat;
    document
      .querySelectorAll("[data-cat]")
      .forEach((b) => b.classList.toggle("active", b === btn));
    renderRules();
  });

  el.bridgeConnectBtn.addEventListener("click", async () => {
    if (!state.localBridgeAvailable) {
      showToast("Run `npx toolrift ui` locally to inspect live MCP servers");
      return;
    }
    const kind = el.bridgeKind.value;
    const target = el.bridgeTarget.value.trim();
    if (!target) return;
    el.bridgeConnectBtn.disabled = true;
    el.bridgeConnectBtn.textContent = "Inspecting...";
    try {
      const res = await fetch("/api/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(kind === "stdio" ? { stdio: target } : { url: target }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      el.checkEditor.value = JSON.stringify({ tools: data.catalog.tools }, null, 2);
      switchTab("check");
      runCheck();
      showToast(`Loaded ${data.catalog.tools.length} tool(s) from live MCP server`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      el.bridgeConnectBtn.disabled = false;
      el.bridgeConnectBtn.textContent = "Connect & Inspect";
    }
  });
}

async function tryBootstrapLocalBridge() {
  try {
    const res = await fetch("/api/bootstrap");
    if (!res.ok) return;
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) return;
    const data = await res.json();
    if (!data || data.mode !== "local") return;

    state.localBridgeAvailable = true;
    el.modeBadge.textContent = "Live Local Bridge";
    el.modeBadge.classList.add("pill-live");
    el.bridgeHint.textContent = "Connected to local toolrift server — live stdio/HTTP inspection enabled.";

    if (data.config) {
      state.providers = new Set(data.config.providers || ["openai-strict", "mcp"]);
      state.maxTotalTokens = data.config.maxTotalTokens || 4000;
      state.maxToolTokens = data.config.maxToolTokens || 500;
      el.maxTotalInput.value = String(state.maxTotalTokens);
      el.maxToolInput.value = String(state.maxToolTokens);
      document.querySelectorAll("[data-provider]").forEach((btn) => {
        btn.classList.toggle("provider-active", state.providers.has(btn.dataset.provider));
      });
    }

    if (data.headCatalog) {
      el.checkEditor.value = JSON.stringify({ tools: data.headCatalog.tools }, null, 2);
      el.diffHeadEditor.value = JSON.stringify({ tools: data.headCatalog.tools }, null, 2);
    }
    if (data.baseCatalog) {
      el.diffBaseEditor.value = JSON.stringify({ tools: data.baseCatalog.tools }, null, 2);
    }
    if (data.initialTab === "diff") {
      switchTab("diff");
    } else {
      runCheck();
    }
  } catch {
    // Running as static browser playground (GitHub Pages); ignore silently.
  }
}

async function init() {
  renderPresets();
  el.checkEditor.value = JSON.stringify(PRESETS["clean-mcp"].json, null, 2);
  el.diffBaseEditor.value = JSON.stringify(DIFF_PRESET.base, null, 2);
  el.diffHeadEditor.value = JSON.stringify(DIFF_PRESET.head, null, 2);
  wireEvents();
  runCheck();
  renderRules();
  await tryBootstrapLocalBridge();
}

init();
