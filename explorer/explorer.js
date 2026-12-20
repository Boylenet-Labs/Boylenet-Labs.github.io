/* Boylenet Labs Interactive Benchmarks Explorer — Strict Comparable Groups + Shared Evidence Drawer */
(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const THEME_KEY = "boylenet-labs-theme";
  const PAGE_SIZE = 40;
  const HUMAN_STATUS = {
    MEASURED: "Measured",
    SYNTHETIC_TRANSPORT: "Synthetic Transport",
    NEGATIVE_RESULT: "Negative Result",
    SKIPPED_VRAM_SPILL: "Skipped (VRAM Guard)",
    INCONCLUSIVE: "Inconclusive",
  };

  const state = {
    catalog: null,
    groupsById: new Map(),
    activeGroup: "triad-3node-scaling",
    hwChip: "",
    search: "",
    project: "",
    silicon: "",
    workload: "",
    statuses: {
      MEASURED: true,
      SYNTHETIC_TRANSPORT: true,
      NEGATIVE_RESULT: true,
      SKIPPED_VRAM_SPILL: true,
      INCONCLUSIVE: true,
    },
    sortKey: "primary_metric",
    sortDir: "desc",
    page: 1,
    showAll: false,
    compareIds: [],
    filtered: [],
  };

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== null && v !== undefined) node.setAttribute(k, String(v));
      }
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function svgEl(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== null && v !== undefined) node.setAttribute(k, String(v));
      }
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function isFiniteNum(v) {
    return typeof v === "number" && Number.isFinite(v);
  }

  function fmtExact(v, unit) {
    if (!isFiniteNum(v)) return "—";
    if (unit === "sent/s") return v.toFixed(2);
    return Number.isInteger(v) ? String(v) : String(v);
  }

  function fmtDelta(e) {
    const v = e.speedup_or_delta;
    if (!isFiniteNum(v)) return "—";
    const k = (e.meta && e.meta.comparison_kind) || "";
    if (k.includes("pct")) return `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;
    return `${v.toFixed(v >= 10 ? 2 : 3)}×`;
  }

  function themeColors() {
    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    return {
      ink: isLight ? "#0c1224" : "#f1f5ff",
      muted: isLight ? "#33405c" : "#b3c0dc",
      mint: isLight ? "#046b58" : "#74e7c7",
      purple: isLight ? "#4934bd" : "#9aa7ff",
      orange: isLight ? "#b03a07" : "#ff8a34",
      grid: isLight ? "rgba(12,18,36,0.14)" : "rgba(179,192,220,0.2)",
    };
  }

  function syncUrl() {
    try {
      const u = new URL(window.location.href);
      u.searchParams.set("group", state.activeGroup);
      if (state.hwChip) u.searchParams.set("hw", state.hwChip);
      else u.searchParams.delete("hw");
      if (state.search) u.searchParams.set("q", state.search);
      else u.searchParams.delete("q");
      u.searchParams.set("m", state.statuses.MEASURED ? "1" : "0");
      u.searchParams.set("syn", state.statuses.SYNTHETIC_TRANSPORT ? "1" : "0");
      u.searchParams.set("neg", state.statuses.NEGATIVE_RESULT ? "1" : "0");
      u.searchParams.set("skip", state.statuses.SKIPPED_VRAM_SPILL ? "1" : "0");
      u.searchParams.set("inc", state.statuses.INCONCLUSIVE ? "1" : "0");
      if (state.compareIds.length) u.searchParams.set("compare", state.compareIds.join(","));
      else u.searchParams.delete("compare");
      window.history.replaceState({}, "", u.toString());
    } catch (_err) { /* ignore */ }
  }

  function loadUrlParams() {
    const p = new URLSearchParams(window.location.search);
    if (p.has("group")) state.activeGroup = p.get("group") || "all";
    if (p.has("hw")) state.hwChip = p.get("hw") || "";
    const q = p.get("q") || p.get("search") || "";
    if (q) {
      state.search = q;
      // If user lands via ?search=<id> without explicit group, show all rows matching!
      if (!p.has("group")) state.activeGroup = "all";
    }
    const boolParam = (key, stKey) => {
      if (p.has(key)) state.statuses[stKey] = p.get(key) !== "0";
    };
    boolParam("m", "MEASURED");
    boolParam("syn", "SYNTHETIC_TRANSPORT");
    boolParam("neg", "NEGATIVE_RESULT");
    boolParam("skip", "SKIPPED_VRAM_SPILL");
    boolParam("inc", "INCONCLUSIVE");
    if (p.has("compare")) {
      state.compareIds = (p.get("compare") || "").split(",").filter(Boolean).slice(0, 3);
    }
  }

  function populateControls() {
    const entries = state.catalog.entries || [];
    const groups = state.catalog.comparable_groups || [];
    state.groupsById.clear();
    groups.forEach((g) => state.groupsById.set(g.id, g));

    const gSel = document.getElementById("filter-group");
    clearNode(gSel);
    for (const g of groups) {
      const cnt = entries.filter((e) => e.comparison_group === g.id).length;
      gSel.appendChild(el("option", { value: g.id }, `${g.title} (${cnt})`));
    }
    gSel.appendChild(el("option", { value: "all" }, `All ${entries.length} Results (Table Only)`));
    gSel.value = state.groupsById.has(state.activeGroup) || state.activeGroup === "all"
      ? state.activeGroup
      : "triad-3node-scaling";
    state.activeGroup = gSel.value;

    const fillSelect = (id, vals, allLabel) => {
      const s = document.getElementById(id);
      clearNode(s);
      s.appendChild(el("option", { value: "" }, allLabel));
      vals.forEach((v) => s.appendChild(el("option", { value: v }, v)));
    };
    fillSelect("filter-project", [...new Set(entries.map((e) => e.project))].sort(), "All Projects");
    fillSelect("filter-silicon", [...new Set(entries.map((e) => e.silicon))].sort(), "All Silicon");
    fillSelect("filter-workload", [...new Set(entries.map((e) => e.workload_class))].sort(), "All Workloads");

    document.getElementById("filter-search").value = state.search;
    syncChipUI();
    syncOutcomeUI();
  }

  function syncChipUI() {
    for (const btn of document.querySelectorAll("#hw-chips .chip")) {
      const active = (btn.dataset.hw || "") === state.hwChip;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    }
  }

  function syncOutcomeUI() {
    document.getElementById("chk-measured").checked = state.statuses.MEASURED;
    document.getElementById("chk-synthetic").checked = state.statuses.SYNTHETIC_TRANSPORT;
    document.getElementById("chk-negative").checked = state.statuses.NEGATIVE_RESULT;
    document.getElementById("chk-skipped").checked = state.statuses.SKIPPED_VRAM_SPILL;
    document.getElementById("chk-inconclusive").checked = state.statuses.INCONCLUSIVE;

    for (const btn of document.querySelectorAll(".kpi-card[data-kpi-filter]")) {
      const f = btn.dataset.kpiFilter;
      if (f === "all") continue;
      btn.setAttribute("aria-pressed", state.statuses[f] ? "true" : "false");
    }

    const negShown =
      (state.statuses.NEGATIVE_RESULT ? 48 : 0) +
      (state.statuses.SKIPPED_VRAM_SPILL ? 3 : 0) +
      (state.statuses.INCONCLUSIVE ? 22 : 0);
    const allCounts = (state.catalog && state.catalog.summary && state.catalog.summary.by_status) || {};
    const liveNegShown =
      (state.statuses.NEGATIVE_RESULT ? (allCounts.NEGATIVE_RESULT || 0) : 0) +
      (state.statuses.SKIPPED_VRAM_SPILL ? (allCounts.SKIPPED_VRAM_SPILL || 0) : 0) +
      (state.statuses.INCONCLUSIVE ? (allCounts.INCONCLUSIVE || 0) : 0);
    const liveNegTot =
      (allCounts.NEGATIVE_RESULT || 0) +
      (allCounts.SKIPPED_VRAM_SPILL || 0) +
      (allCounts.INCONCLUSIVE || 0);
    document.getElementById("active-filter-badge").textContent =
      liveNegShown === liveNegTot
        ? `All ${liveNegTot || negShown} non-positive outcomes shown`
        : `${liveNegShown} of ${liveNegTot} non-positive outcomes shown`;
  }

  function updateCatalogCounts() {
    const sum = state.catalog.summary || {};
    const st = sum.by_status || {};
    document.getElementById("kpi-total").textContent = String(sum.total_entries || 0);
    document.getElementById("kpi-sources").textContent = `${sum.source_files_ingested || 0} datasets`;
    document.getElementById("kpi-measured").textContent = String(st.MEASURED || 0);
    document.getElementById("kpi-synthetic").textContent = String(st.SYNTHETIC_TRANSPORT || 0);
    document.getElementById("kpi-negative").textContent = String(st.NEGATIVE_RESULT || 0);
    document.getElementById("kpi-skipped").textContent = String(st.SKIPPED_VRAM_SPILL || 0);
    document.getElementById("kpi-inconclusive").textContent = String(st.INCONCLUSIVE || 0);

    document.getElementById("cnt-measured").textContent = String(st.MEASURED || 0);
    document.getElementById("cnt-synthetic").textContent = String(st.SYNTHETIC_TRANSPORT || 0);
    document.getElementById("cnt-negative").textContent = String(st.NEGATIVE_RESULT || 0);
    document.getElementById("cnt-skipped").textContent = String(st.SKIPPED_VRAM_SPILL || 0);
    document.getElementById("cnt-inconclusive").textContent = String(st.INCONCLUSIVE || 0);
  }

  function computeFiltered() {
    const q = state.search.trim().toLowerCase();
    const hw = state.hwChip.toLowerCase();
    return (state.catalog.entries || []).filter((e) => {
      if (!state.statuses[e.status_tag]) return false;
      if (state.activeGroup !== "all" && e.comparison_group !== state.activeGroup) return false;
      if (state.project && e.project !== state.project) return false;
      if (state.silicon && e.silicon !== state.silicon) return false;
      if (state.workload && e.workload_class !== state.workload) return false;
      if (hw && !`${e.silicon} ${e.title}`.toLowerCase().includes(hw)) return false;
      if (q) {
        const hay = `${e.id} ${e.title} ${e.silicon} ${e.project} ${e.workload_class} ${e.codec_or_precision} ${e.caveats} ${e.receipt_source} ${e.human_status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function sortRows(rows) {
    const key = state.sortKey;
    const mul = state.sortDir === "asc" ? 1 : -1;
    return rows.slice().sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * mul;
      return String(av).localeCompare(String(bv)) * mul;
    });
  }

  function renderChart(rows) {
    const svg = document.getElementById("bar-chart");
    const wrap = document.getElementById("chart-wrap");
    const paused = document.getElementById("chart-paused");
    const metaBanner = document.getElementById("group-meta-banner");
    const titleEl = document.getElementById("chart-title");
    const capEl = document.getElementById("chart-caption");
    clearNode(svg);

    const activeGroupObj = state.groupsById.get(state.activeGroup);
    const distinctGroups = [...new Set(rows.map((r) => r.comparison_group).filter(Boolean))];
    const distinctUnits = [...new Set(rows.map((r) => r.primary_unit))];
    const isHomogeneous = Boolean(activeGroupObj) && distinctUnits.length <= 1;

    if (!isHomogeneous || rows.length === 0) {
      wrap.classList.add("hidden");
      metaBanner.classList.add("hidden");
      if (rows.length === 0) {
        paused.classList.add("hidden");
        titleEl.textContent = "Comparison Chart";
        capEl.textContent = "No matching results for current filters.";
        return;
      }
      titleEl.textContent = "Comparison Chart (Paused)";
      capEl.textContent = "Heterogeneous workloads or units selected — pick a comparable group below to plot safely.";
      paused.classList.remove("hidden");
      const btns = document.getElementById("paused-group-buttons");
      clearNode(btns);
      const offer = distinctGroups.length
        ? distinctGroups
        : (state.catalog.comparable_groups || []).map((g) => g.id);
      offer.slice(0, 8).forEach((gid) => {
        const g = state.groupsById.get(gid);
        if (!g) return;
        const b = el("button", { type: "button", class: "btn btn-ghost" }, g.title);
        b.addEventListener("click", () => {
          state.activeGroup = gid;
          state.search = "";
          document.getElementById("filter-group").value = gid;
          document.getElementById("filter-search").value = "";
          render();
        });
        btns.appendChild(b);
      });
      return;
    }

    paused.classList.add("hidden");
    wrap.classList.remove("hidden");
    metaBanner.classList.remove("hidden");
    titleEl.textContent = activeGroupObj.title;
    capEl.textContent = `${rows.length} comparable results (${activeGroupObj.unit}). Click or press Enter on any bar to open full evidence.`;
    document.getElementById("gm-varies").textContent = activeGroupObj.varying_dimension;
    document.getElementById("gm-fixed").textContent = activeGroupObj.fixed_conditions;

    const plottable = rows.filter((r) => isFiniteNum(r.primary_metric));
    if (!plottable.length) {
      wrap.classList.add("hidden");
      return;
    }

    const col = themeColors();
    const labelW = 470;
    const rightPad = 148;
    const plotW = 400;
    const width = labelW + plotW + rightPad;
    const rowH = 40;
    const top = 26;
    const height = top + plottable.length * rowH + 34;

    const vals = plottable.map((r) => r.primary_metric);
    plottable.forEach((r) => {
      if (isFiniteNum(r.baseline_metric)) vals.push(r.baseline_metric);
    });
    const maxV = Math.max(...vals, 0.001) * 1.06;
    const xOf = (v) => labelW + (Math.max(0, v) / maxV) * plotW;

    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    // Grid ticks
    [0, 0.25, 0.5, 0.75, 1].forEach((f) => {
      const tv = f * maxV;
      const tx = xOf(tv);
      svg.appendChild(svgEl("line", { x1: tx, y1: top - 6, x2: tx, y2: height - 26, stroke: col.grid, "stroke-dasharray": "3 3" }));
      svg.appendChild(svgEl("text", { x: tx, y: height - 10, "text-anchor": "middle", fill: col.muted, "font-size": 11, "font-family": "ui-monospace, monospace" }, tv >= 100 ? tv.toFixed(0) : tv.toFixed(2)));
    });

    plottable.forEach((entry, idx) => {
      const y = top + idx * rowH;
      const barColor =
        entry.status_tag === "NEGATIVE_RESULT"
          ? col.orange
          : entry.status_tag === "SYNTHETIC_TRANSPORT" || entry.status_tag === "SKIPPED_VRAM_SPILL"
            ? col.purple
            : col.mint;

      const g = svgEl("g", {
        class: "chart-bar-group",
        tabindex: "0",
        role: "button",
        "data-metric-id": entry.id,
        "aria-label": `Inspect ${entry.title}: ${fmtExact(entry.primary_metric)} ${entry.primary_unit}`,
      });

      // Full readable label (never clipped!)
      const lblNode = svgEl("text", {
        x: labelW - 14,
        y: y + 18,
        "text-anchor": "end",
        fill: col.ink,
        "font-size": 12,
        "font-weight": 600,
      });
      if (entry.title.length > 56) {
        const splitIdx = entry.title.lastIndexOf(" ", 52);
        const cut = splitIdx > 20 ? splitIdx : 52;
        lblNode.setAttribute("y", String(y + 12));
        lblNode.appendChild(svgEl("tspan", { x: labelW - 14, dy: "0" }, entry.title.slice(0, cut)));
        lblNode.appendChild(svgEl("tspan", { x: labelW - 14, dy: "14" }, entry.title.slice(cut).trim()));
      } else {
        lblNode.textContent = entry.title;
      }
      g.appendChild(lblNode);

      const bw = Math.max(4, xOf(entry.primary_metric) - labelW);
      g.appendChild(
        svgEl("rect", {
          x: labelW,
          y: y + 4,
          width: bw,
          height: 20,
          rx: 4,
          fill: barColor,
          class: "chart-bar-rect",
        })
      );

      if (isFiniteNum(entry.baseline_metric)) {
        const bx = xOf(entry.baseline_metric);
        g.appendChild(
          svgEl("line", {
            x1: bx,
            y1: y + 1,
            x2: bx,
            y2: y + 27,
            stroke: col.ink,
            "stroke-width": 2,
          })
        );
      }

      g.appendChild(
        svgEl(
          "text",
          {
            x: xOf(entry.primary_metric) + 10,
            y: y + 18,
            fill: col.ink,
            "font-size": 12,
            "font-weight": 700,
            "font-family": "ui-monospace, monospace",
          },
          `${fmtExact(entry.primary_metric, entry.primary_unit)} ${entry.primary_unit}`
        )
      );

      g.addEventListener("click", () => window.BoylenetEvidenceDrawer.open(entry.id, g));
      g.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          window.BoylenetEvidenceDrawer.open(entry.id, g);
        }
      });
      svg.appendChild(g);
    });
  }

  function renderTable(rows) {
    const tbody = document.getElementById("bench-tbody");
    clearNode(tbody);

    const total = rows.length;
    const totalPages = state.showAll ? 1 : Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (state.page > totalPages) state.page = totalPages;
    const start = state.showAll ? 0 : (state.page - 1) * PAGE_SIZE;
    const slice = state.showAll ? rows : rows.slice(start, start + PAGE_SIZE);

    for (const entry of slice) {
      const tr = el("tr", { tabindex: "0", "data-metric-id": entry.id });

      const cmpTd = el("td", { class: "col-cmp" });
      const chk = el("input", {
        type: "checkbox",
        "aria-label": `Select ${entry.title} for side-by-side comparison`,
      });
      chk.checked = state.compareIds.includes(entry.id);
      chk.addEventListener("click", (ev) => ev.stopPropagation());
      chk.addEventListener("change", () => {
        if (chk.checked) {
          if (state.compareIds.length >= 3) {
            chk.checked = false;
            return;
          }
          state.compareIds.push(entry.id);
        } else {
          state.compareIds = state.compareIds.filter((id) => id !== entry.id);
        }
        syncCompareButton();
        syncUrl();
      });
      cmpTd.appendChild(chk);
      tr.appendChild(cmpTd);

      const titleTd = el("td", { class: "cell-title" });
      titleTd.appendChild(el("strong", null, entry.title));
      titleTd.appendChild(el("span", { class: "cell-id" }, entry.id));
      tr.appendChild(titleTd);
      tr.appendChild(el("td", null, entry.project));
      tr.appendChild(el("td", null, entry.silicon));
      const stTd = el("td");
      stTd.appendChild(el("span", { class: `st-badge st-${entry.status_tag}` }, HUMAN_STATUS[entry.status_tag] || entry.status_tag));
      tr.appendChild(stTd);
      tr.appendChild(el("td", { class: "num" }, isFiniteNum(entry.primary_metric) ? `${fmtExact(entry.primary_metric)} ${entry.primary_unit}` : "—"));
      tr.appendChild(el("td", { class: "num" }, isFiniteNum(entry.baseline_metric) ? `${fmtExact(entry.baseline_metric)} ${entry.primary_unit}` : "—"));
      tr.appendChild(el("td", { class: "num" }, fmtDelta(entry)));
      tr.appendChild(el("td", null, entry.power_basis || "N/A"));

      tr.addEventListener("click", () => window.BoylenetEvidenceDrawer.open(entry.id, tr));
      tr.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          window.BoylenetEvidenceDrawer.open(entry.id, tr);
        }
      });
      tbody.appendChild(tr);
    }

    if (!slice.length) {
      const tr = el("tr");
      tr.appendChild(el("td", { colspan: "9" }, "No benchmark results match current filters."));
      tbody.appendChild(tr);
    }

    document.getElementById("table-caption").textContent =
      total === 0 ? "Showing 0 rows" : `Showing ${start + 1}–${start + slice.length} of ${total} matching rows`;
    document.getElementById("page-info").textContent = `Page ${state.page} of ${totalPages}`;
    document.getElementById("page-prev").disabled = state.showAll || state.page <= 1;
    document.getElementById("page-next").disabled = state.showAll || state.page >= totalPages;
    document.getElementById("btn-show-all").textContent = state.showAll ? `Paginate (${PAGE_SIZE}/pg)` : `Show All (${total})`;

    for (const th of document.querySelectorAll("thead th[data-sort]")) {
      const ind = th.querySelector(".sort-ind");
      ind.textContent = th.dataset.sort === state.sortKey ? (state.sortDir === "asc" ? " ▲" : " ▼") : "";
    }
  }

  function syncCompareButton() {
    const btn = document.getElementById("btn-compare");
    btn.textContent = `Compare (${state.compareIds.length}/3)`;
    btn.disabled = state.compareIds.length < 2;
  }

  function openCompareModal() {
    const body = document.getElementById("cmp-body");
    clearNode(body);
    const grid = el("div", { class: "cmp-grid" });
    const byId = new Map((state.catalog.entries || []).map((e) => [e.id, e]));
    for (const id of state.compareIds) {
      const e = byId.get(id);
      if (!e) continue;
      const col = el("div", { class: "cmp-col" });
      col.appendChild(el("h3", null, e.title));
      const dl = el("dl");
      [
        ["ID", e.id],
        ["Outcome", HUMAN_STATUS[e.status_tag] || e.status_tag],
        ["Primary", isFiniteNum(e.primary_metric) ? `${fmtExact(e.primary_metric)} ${e.primary_unit}` : "Unavailable"],
        ["Baseline", e.baseline || "Unavailable"],
        ["Scaling / Δ", fmtDelta(e)],
        ["Hardware", e.silicon],
        ["Power", e.power_basis],
        ["Sample Size", String(e.sample_count)],
        ["Range", e.observed_range || "Unavailable"],
        ["Key Limits", e.key_limitation_short || e.caveats],
      ].forEach(([k, v]) => {
        dl.appendChild(el("dt", null, k));
        dl.appendChild(el("dd", null, v));
      });
      col.appendChild(dl);
      grid.appendChild(col);
    }
    body.appendChild(grid);
    document.getElementById("cmp-backdrop").classList.remove("hidden");
    document.getElementById("cmp-modal").classList.remove("hidden");
    document.getElementById("cmp-close").focus();
  }

  function closeCompareModal() {
    document.getElementById("cmp-backdrop").classList.add("hidden");
    document.getElementById("cmp-modal").classList.add("hidden");
  }

  function exportData(format) {
    const rows = state.filtered;
    let content;
    let name;
    let mime;
    if (format === "json") {
      content = JSON.stringify({ schema: state.catalog.schema, count: rows.length, entries: rows }, null, 2) + "\n";
      name = "boylenet_benchmarks_filtered.json";
      mime = "application/json";
    } else {
      const cols = ["id", "title", "project", "silicon", "human_status", "primary_metric", "primary_unit", "baseline_metric", "speedup_or_delta", "power_basis", "receipt_sha256"];
      const esc = (v) => {
        const s = v === null || v === undefined ? "" : String(v).replaceAll('"', '""');
        return /[",\n]/.test(s) ? `"${s}"` : s;
      };
      content = [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n") + "\n";
      name = "boylenet_benchmarks_filtered.csv";
      mime = "text/csv";
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = el("a", { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function render() {
    const matched = sortRows(computeFiltered());
    state.filtered = matched;
    renderChart(matched);
    renderTable(matched);
    syncOutcomeUI();
    syncCompareButton();
    syncUrl();
  }

  function initTheme() {
    const btn = document.getElementById("theme-toggle");
    let saved = "dark";
    try { saved = localStorage.getItem(THEME_KEY) || "dark"; } catch (_err) { /* ignore */ }
    const apply = (mode) => {
      const next = mode === "light" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      btn.textContent = next === "dark" ? "Light" : "Dark";
      btn.setAttribute("aria-pressed", next === "light" ? "true" : "false");
    };
    apply(saved);
    btn.addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      apply(next);
      try { localStorage.setItem(THEME_KEY, next); } catch (_err) { /* ignore */ }
      if (state.catalog) renderChart(state.filtered);
    });
  }

  function wireEvents() {
    const expNavBtn = document.getElementById("exp-nav-toggle");
    const expNav = document.getElementById("exp-site-nav");
    if (expNavBtn && expNav) {
      expNavBtn.addEventListener("click", () => {
        const open = expNav.classList.toggle("is-open");
        expNavBtn.setAttribute("aria-expanded", open ? "true" : "false");
      });
    }
    document.getElementById("filter-group").addEventListener("change", (ev) => {
      state.activeGroup = ev.target.value;
      state.page = 1;
      render();
    });
    document.getElementById("filter-search").addEventListener("input", (ev) => {
      state.search = ev.target.value;
      // Searching across catalog should not be hidden behind a narrow default group.
      if (state.search.trim().length > 0 && state.activeGroup === "triad-3node-scaling") {
        const matchInGroup = (state.catalog.entries || []).some(
          (e) => e.comparison_group === state.activeGroup && `${e.id} ${e.title}`.toLowerCase().includes(state.search.trim().toLowerCase())
        );
        if (!matchInGroup) {
          state.activeGroup = "all";
          document.getElementById("filter-group").value = "all";
        }
      }
      state.page = 1;
      render();
    });
    for (const btn of document.querySelectorAll("#hw-chips .chip")) {
      btn.addEventListener("click", () => {
        state.hwChip = btn.dataset.hw || "";
        // When user clicks a hardware chip that has 0 entries in the current narrow group, broaden to all rows cleanly!
        if (state.hwChip && state.activeGroup !== "all") {
          const anyInGroup = (state.catalog.entries || []).some(
            (e) => e.comparison_group === state.activeGroup && `${e.silicon} ${e.title}`.toLowerCase().includes(state.hwChip.toLowerCase())
          );
          if (!anyInGroup) {
            state.activeGroup = "all";
            document.getElementById("filter-group").value = "all";
          }
        }
        syncChipUI();
        state.page = 1;
        render();
      });
    }
    for (const card of document.querySelectorAll(".kpi-card[data-kpi-filter]")) {
      card.addEventListener("click", () => {
        const f = card.dataset.kpiFilter;
        if (f === "all") {
          Object.keys(state.statuses).forEach((k) => { state.statuses[k] = true; });
          state.activeGroup = "all";
          document.getElementById("filter-group").value = "all";
        } else {
          // Clicking isolates that outcome if multiple active, or restores all if it was the sole active one.
          const activeKeys = Object.keys(state.statuses).filter((k) => state.statuses[k]);
          if (activeKeys.length === 1 && activeKeys[0] === f) {
            Object.keys(state.statuses).forEach((k) => { state.statuses[k] = true; });
          } else {
            Object.keys(state.statuses).forEach((k) => { state.statuses[k] = k === f; });
            state.activeGroup = "all";
            document.getElementById("filter-group").value = "all";
          }
        }
        state.page = 1;
        render();
      });
    }
    const chkMap = [
      ["chk-measured", "MEASURED"],
      ["chk-synthetic", "SYNTHETIC_TRANSPORT"],
      ["chk-negative", "NEGATIVE_RESULT"],
      ["chk-skipped", "SKIPPED_VRAM_SPILL"],
      ["chk-inconclusive", "INCONCLUSIVE"],
    ];
    for (const [id, stKey] of chkMap) {
      document.getElementById(id).addEventListener("change", (ev) => {
        state.statuses[stKey] = ev.target.checked;
        state.page = 1;
        render();
      });
    }
    for (const [id, prop] of [["filter-project", "project"], ["filter-silicon", "silicon"], ["filter-workload", "workload"]]) {
      document.getElementById(id).addEventListener("change", (ev) => {
        state[prop] = ev.target.value;
        state.page = 1;
        render();
      });
    }
    document.getElementById("btn-reset").addEventListener("click", () => {
      state.activeGroup = "triad-3node-scaling";
      state.hwChip = "";
      state.search = "";
      state.project = "";
      state.silicon = "";
      state.workload = "";
      Object.keys(state.statuses).forEach((k) => { state.statuses[k] = true; });
      document.getElementById("filter-group").value = state.activeGroup;
      document.getElementById("filter-search").value = "";
      document.getElementById("filter-project").value = "";
      document.getElementById("filter-silicon").value = "";
      document.getElementById("filter-workload").value = "";
      syncChipUI();
      state.page = 1;
      render();
    });
    document.getElementById("btn-export-csv").addEventListener("click", () => exportData("csv"));
    document.getElementById("btn-export-json").addEventListener("click", () => exportData("json"));
    document.getElementById("btn-show-all").addEventListener("click", () => {
      state.showAll = !state.showAll;
      state.page = 1;
      render();
    });
    document.getElementById("page-prev").addEventListener("click", () => { if (state.page > 1) { state.page -= 1; renderTable(state.filtered); } });
    document.getElementById("page-next").addEventListener("click", () => { state.page += 1; renderTable(state.filtered); });

    document.getElementById("btn-copy-url").addEventListener("click", (ev) => {
      const btn = ev.currentTarget;
      syncUrl();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(window.location.href).catch(() => {});
      }
      btn.textContent = "URL Copied!";
      setTimeout(() => { btn.textContent = "Copy filtered URL"; }, 1600);
    });

    document.getElementById("btn-compare").addEventListener("click", openCompareModal);
    document.getElementById("cmp-close").addEventListener("click", closeCompareModal);
    document.getElementById("cmp-backdrop").addEventListener("click", closeCompareModal);
    document.getElementById("cmp-clear").addEventListener("click", () => {
      state.compareIds = [];
      closeCompareModal();
      render();
    });

    for (const th of document.querySelectorAll("thead th[data-sort]")) {
      const doSort = () => {
        const key = th.dataset.sort;
        if (state.sortKey === key) state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
        else { state.sortKey = key; state.sortDir = key === "primary_metric" || key === "speedup_or_delta" ? "desc" : "asc"; }
        state.page = 1;
        renderTable(sortRows(state.filtered));
      };
      th.addEventListener("click", doSort);
      th.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); doSort(); } });
    }
  }

  async function boot() {
    initTheme();
    loadUrlParams();
    wireEvents();
    try {
      const resp = await fetch("../data/validated_catalog.json", { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      state.catalog = await resp.json();
      document.getElementById("footer-schema").textContent = state.catalog.schema;
      updateCatalogCounts();
      populateControls();
      render();
      if (window.BoylenetEvidenceDrawer) {
        window.BoylenetEvidenceDrawer.init({
          catalog: state.catalog,
          localBasePrefix: "../",
          explorerHref: "./index.html",
        });
      }
    } catch (err) {
      document.getElementById("load-error-detail").textContent = `Fetch failed (${err.message}).`;
      document.getElementById("load-error").classList.remove("hidden");
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
