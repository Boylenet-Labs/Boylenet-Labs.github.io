/* Boylenet Labs Interactive Benchmarks Explorer V2.1
 * Zero-origin charts, mean-vs-trial separation, distinct outcome/type encoding,
 * stacked mobile bars (320-430px), SVG/PNG export, shareable URLs.
 */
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

  const READABLE_TITLES = {
    "triad-1node-sync-embed-mean": "Single-node mean (Arrow Lake A/B/C)",
    "triad-3node-sync-embed-mean": "Three-node mean (Arrow Lake cluster)",
    "triad-3node-sync-embed-t1": "Three-node Trial 1 (A then 3-node)",
    "triad-3node-sync-embed-t2": "Three-node Trial 2 (3-node then B)",
    "triad-3node-sync-embed-t3": "Three-node Trial 3 (C then 3-node)",
    "mp-phys-v2-0-nobackup-default": "Stock MPTCP default (fwd, no-backup)",
    "mp-phys-v2-1-nobackup-default": "Stock MPTCP default (rev, no-backup)",
    "mp-phys-v2-2-nobackup-usbc_blest_v1": "usbc_blest v1 (fwd, no-backup)",
    "mp-phys-v2-3-nobackup-usbc_blest_v1": "usbc_blest v1 (rev, no-backup)",
    "mp-phys-v2-4-nobackup-v2_agg": "usbc_blest v2_agg (fwd, no-backup)",
    "mp-phys-v2-5-nobackup-v2_agg": "usbc_blest v2_agg (rev, no-backup)",
    "mp-phys-v2-6-nobackup-v2_usbc_pref": "usbc_blest v2_usbc_pref (fwd, no-backup)",
    "mp-phys-v2-7-nobackup-v2_usbc_pref": "usbc_blest v2_usbc_pref (rev, no-backup)",
    "mp-phys-v2-8-nobackup-v2_low_lat": "usbc_blest v2_low_lat (fwd, no-backup)",
    "mp-phys-v2-9-nobackup-v2_low_lat": "usbc_blest v2_low_lat (rev, no-backup)",
    "mp-phys-v2-10-nobackup-v2_adaptive": "usbc_blest v2_adaptive (fwd, no-backup)",
    "mp-phys-v2-11-nobackup-v2_adaptive": "usbc_blest v2_adaptive (rev, no-backup)",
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
    showTrials: false,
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

  function displayTitle(e) {
    if (READABLE_TITLES[e.id]) return READABLE_TITLES[e.id];
    if (e.readable_title) return e.readable_title;
    return String(e.title || e.id)
      .replace(/node-a_to_node-b_usbc3\.4G_eth1G/g, "fwd")
      .replace(/node-b_to_node-a_usbc2\.2G_eth1G/g, "rev");
  }

  function displayUnit(u) {
    return u === "sent/s" ? "sentences/s" : String(u || "");
  }

  function fmtExact(v, unit) {
    if (!isFiniteNum(v)) return "—";
    if (unit === "sent/s") return v.toFixed(2);
    if (unit === "Gbps") return v.toFixed(3);
    return Number.isInteger(v) ? String(v) : String(v);
  }

  function fmtDelta(e) {
    const v = e.speedup_or_delta;
    if (e.id === "triad-1node-sync-embed-mean") return "1.00× (baseline)";
    if (!isFiniteNum(v)) return "—";
    const k = (e.meta && e.meta.comparison_kind) || "";
    if (k.includes("pct")) return `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;
    const ratio = `${v.toFixed(v >= 10 ? 2 : 3)}×`;
    const eff = (e.meta && e.meta.embed_efficiency_pct_of_3x) || e.scaling_efficiency_pct;
    if (isFiniteNum(eff)) return `${ratio} (${eff.toFixed(2)}% of 3×)`;
    return ratio;
  }

  function isTrialEntry(e) {
    return Boolean(e.is_trial) || /^triad-3node-sync-embed-t[123]$/.test(e.id);
  }

  function classifyVisual(e) {
    const isSynthetic = e.status_tag === "SYNTHETIC_TRANSPORT";
    const isBaseline =
      e.id === "triad-1node-sync-embed-mean" ||
      e.id === "mp-phys-v2-0-nobackup-default" ||
      e.id === "mp-phys-v2-1-nobackup-default" ||
      /-a_sdpa$|-baseline$/.test(e.id);

    if (e.status_tag === "NEGATIVE_RESULT") {
      return { role: "regression", label: "Negative", fillClass: "fill-orange", colorKey: "orange", isSynthetic, badgeCls: "st-NEGATIVE_RESULT" };
    }
    if (e.status_tag === "SKIPPED_VRAM_SPILL" || e.status_tag === "INCONCLUSIVE") {
      return { role: "inconclusive", label: HUMAN_STATUS[e.status_tag], fillClass: "fill-gray", colorKey: "gray", isSynthetic, badgeCls: `st-${e.status_tag}` };
    }
    if (isBaseline) {
      return { role: "baseline", label: "Baseline", fillClass: "fill-purple", colorKey: "purple", isSynthetic, badgeCls: "st-baseline" };
    }
    if (isSynthetic) {
      return { role: "synthetic", label: "Synthetic", fillClass: "fill-synthetic", colorKey: "purple", isSynthetic: true, badgeCls: "st-SYNTHETIC_TRANSPORT" };
    }
    const improved = isFiniteNum(e.speedup_or_delta) && e.speedup_or_delta > 1.001;
    return {
      role: improved ? "improvement" : "measured",
      label: improved ? "Improvement" : "Measured",
      fillClass: "fill-mint",
      colorKey: "mint",
      isSynthetic: false,
      badgeCls: "st-improvement",
    };
  }

  function niceAxisMax(rawMax) {
    const m = Math.max(rawMax, 0.0001);
    const exp = Math.floor(Math.log10(m));
    const base = Math.pow(10, exp);
    const frac = m / base;
    const nice = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 4 ? 4 : frac <= 5 ? 5 : frac <= 8 ? 8 : 10;
    return nice * base;
  }

  function niceTicks(axisMax) {
    if (axisMax === 800) return [0, 200, 400, 600, 800];
    return [0, axisMax * 0.25, axisMax * 0.5, axisMax * 0.75, axisMax];
  }

  function fmtTick(t, axisMax) {
    if (t === 0) return "0";
    if (axisMax >= 10) return Number.isInteger(Math.round(t * 100) / 100) ? String(Math.round(t)) : t.toFixed(1);
    return t.toFixed(2);
  }

  function themeColors() {
    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    return {
      bg: isLight ? "#ffffff" : "#0b1022",
      ink: isLight ? "#0c1224" : "#f1f5ff",
      muted: isLight ? "#33405c" : "#b3c0dc",
      mint: isLight ? "#046b58" : "#74e7c7",
      purple: isLight ? "#4934bd" : "#9aa7ff",
      orange: isLight ? "#b03a07" : "#ff8a34",
      gray: isLight ? "#4b5875" : "#9aa5bc",
      grid: isLight ? "rgba(12,18,36,0.14)" : "rgba(179,192,220,0.2)",
    };
  }

  function hasActiveFilters() {
    return (
      state.activeGroup !== "triad-3node-scaling" ||
      state.hwChip !== "" ||
      state.search.trim() !== "" ||
      state.project !== "" ||
      state.silicon !== "" ||
      state.workload !== "" ||
      state.showTrials ||
      !Object.values(state.statuses).every(Boolean)
    );
  }

  function syncUrl() {
    try {
      const u = new URL(window.location.href);
      u.searchParams.set("group", state.activeGroup);
      if (state.hwChip) u.searchParams.set("hw", state.hwChip);
      else u.searchParams.delete("hw");
      if (state.search) u.searchParams.set("q", state.search);
      else u.searchParams.delete("q");
      if (state.showTrials) u.searchParams.set("trials", "1");
      else u.searchParams.delete("trials");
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
    if (p.get("trials") === "1") state.showTrials = true;
    const q = p.get("q") || p.get("search") || "";
    if (q) {
      state.search = q;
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
    gSel.appendChild(el("option", { value: "all" }, `All ${entries.length} Results (Table View)`));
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
    document.getElementById("chk-show-trials").checked = state.showTrials;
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
    document.getElementById("chk-show-trials").checked = state.showTrials;

    const topReset = document.getElementById("btn-reset-top");
    if (topReset) topReset.classList.toggle("hidden", !hasActiveFilters());

    for (const btn of document.querySelectorAll(".kpi-card[data-kpi-filter]")) {
      const f = btn.dataset.kpiFilter;
      if (f === "all") continue;
      btn.setAttribute("aria-pressed", state.statuses[f] ? "true" : "false");
    }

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
        ? `All ${liveNegTot} non-positive shown`
        : `${liveNegShown} of ${liveNegTot} non-positive shown`;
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
      // V2.2: Always keep constituent trials separate from ranked aggregate bars in a group!
      if (state.activeGroup !== "all" && isTrialEntry(e)) return false;
      if (state.project && e.project !== state.project) return false;
      if (state.silicon && e.silicon !== state.silicon) return false;
      if (state.workload && e.workload_class !== state.workload) return false;
      if (hw && !`${e.silicon} ${e.title}`.toLowerCase().includes(hw)) return false;
      if (q) {
        const hay = `${e.id} ${displayTitle(e)} ${e.title} ${e.silicon} ${e.project} ${e.workload_class} ${e.codec_or_precision} ${e.caveats} ${e.receipt_source} ${e.human_status}`.toLowerCase();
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
    const mobileList = document.getElementById("mobile-bars-list");
    const paused = document.getElementById("chart-paused");
    const emptyBox = document.getElementById("chart-empty");
    const metaBanner = document.getElementById("group-meta-banner");
    const trialsNote = document.getElementById("gm-trials-note");
    const titleEl = document.getElementById("chart-title");
    const capEl = document.getElementById("chart-caption");
    const dirBadge = document.getElementById("chart-direction-badge");
    clearNode(svg);
    clearNode(mobileList);

    const activeGroupObj = state.groupsById.get(state.activeGroup);
    const distinctGroups = [...new Set(rows.map((r) => r.comparison_group).filter(Boolean))];
    const distinctUnits = [...new Set(rows.map((r) => r.primary_unit))];
    const isHomogeneous = Boolean(activeGroupObj) && distinctUnits.length <= 1;

    if (rows.length === 0) {
      wrap.classList.add("hidden");
      mobileList.classList.add("hidden");
      metaBanner.classList.add("hidden");
      paused.classList.add("hidden");
      emptyBox.classList.remove("hidden");
      titleEl.textContent = "Comparison Chart";
      capEl.textContent = "No matching results for current filters.";
      return;
    }
    emptyBox.classList.add("hidden");

    if (!isHomogeneous) {
      wrap.classList.add("hidden");
      mobileList.classList.add("hidden");
      metaBanner.classList.add("hidden");
      titleEl.textContent = "Comparison Chart (Paused)";
      capEl.textContent = "Heterogeneous workloads or units selected — pick a compatible group below to plot safely.";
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
    mobileList.classList.remove("hidden");
    metaBanner.classList.remove("hidden");
    const unitLbl = displayUnit(activeGroupObj.unit);
    const higherBetter = activeGroupObj.higher_is_better !== false && rows[0].higher_is_better !== false;
    dirBadge.textContent = higherBetter ? "Higher is better" : "Lower is better";
    titleEl.textContent = activeGroupObj.title;
    capEl.textContent = `${rows.length} compatible results (${unitLbl}). Zero-origin scale — click or press Enter to inspect evidence.`;
    document.getElementById("gm-varies").textContent = activeGroupObj.varying_dimension;
    document.getElementById("gm-fixed").textContent = activeGroupObj.fixed_conditions;

    const groupTrials = (state.catalog.entries || []).filter(
      (e) => e.comparison_group === activeGroupObj.id && isTrialEntry(e) && isFiniteNum(e.primary_metric)
    );
    const trialSec = document.getElementById("trial-dots-section");
    const trialSvg = document.getElementById("trial-dots-svg");
    if (trialSvg) clearNode(trialSvg);
    const groupHasHiddenTrials = groupTrials.length > 0;
    trialsNote.classList.toggle("hidden", !(groupHasHiddenTrials && !state.showTrials));
    if (trialSec) trialSec.classList.toggle("hidden", !(groupHasHiddenTrials && state.showTrials));

    const plottable = rows.filter((r) => isFiniteNum(r.primary_metric));
    if (!plottable.length) {
      wrap.classList.add("hidden");
      mobileList.classList.add("hidden");
      if (trialSec) trialSec.classList.add("hidden");
      return;
    }

    // Strictly ZERO-ORIGIN rounded axis shared by aggregate bars and optional trial dots!
    const allPlotVals = [...plottable.map((r) => r.primary_metric), ...groupTrials.map((t) => t.primary_metric)];
    const rawMax = Math.max(...allPlotVals);
    const axisMax = niceAxisMax(rawMax * 1.04);
    const ticks = niceTicks(axisMax);

    // Desktop SVG
    const col = themeColors();
    const labelW = 300;
    const rightPad = 290;
    const plotW = 410;
    const width = labelW + plotW + rightPad;
    const rowH = 44;
    const top = 26;
    const height = top + plottable.length * rowH + 38;
    const xOf = (v) => labelW + (Math.max(0, v) / axisMax) * plotW;

    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.setAttribute("data-chart-type", "bar");
    svg.setAttribute("data-axis-min", "0");
    svg.setAttribute("data-axis-max", String(axisMax));
    svg.setAttribute("data-direction", higherBetter ? "higher-is-better" : "lower-is-better");

    ticks.forEach((tv) => {
      const tx = xOf(tv);
      svg.appendChild(svgEl("line", {
        x1: tx, y1: top - 6, x2: tx, y2: height - 28,
        stroke: tv === 0 ? col.ink : col.grid,
        "stroke-width": tv === 0 ? 1.5 : 1,
        "stroke-dasharray": tv === 0 ? "" : "3 3",
      }));
      svg.appendChild(svgEl("text", {
        x: tx, y: height - 10, "text-anchor": "middle",
        fill: col.muted, "font-size": 11, "font-family": "ui-monospace, monospace",
      }, fmtTick(tv, axisMax)));
    });

    plottable.forEach((entry, idx) => {
      const y = top + idx * rowH;
      const cls = classifyVisual(entry);
      const barCol = col[cls.colorKey] || col.mint;
      const ttl = displayTitle(entry);

      const g = svgEl("g", {
        class: "chart-bar-group",
        tabindex: "0",
        role: "button",
        "data-metric-id": entry.id,
        "aria-label": `Inspect ${ttl}: ${fmtExact(entry.primary_metric, entry.primary_unit)} ${unitLbl}`,
      });

      const lblNode = svgEl("text", {
        x: labelW - 14, y: y + 19, "text-anchor": "end",
        fill: col.ink, "font-size": 12.5, "font-weight": 650,
      }, ttl.length > 44 ? `${ttl.slice(0, 42)}…` : ttl);
      g.appendChild(lblNode);

      const bw = Math.max(2, (entry.primary_metric / axisMax) * plotW);
      g.appendChild(svgEl("rect", {
        x: labelW,
        y: y + 5,
        width: bw.toFixed(2),
        height: 22,
        rx: 4,
        fill: cls.isSynthetic ? "transparent" : barCol,
        stroke: barCol,
        "stroke-width": cls.isSynthetic ? 2 : 0,
        "stroke-dasharray": cls.isSynthetic ? "6 3" : "",
        class: "chart-bar-rect",
        "data-bar-value": String(entry.primary_metric),
        "data-bar-role": cls.role,
      }));

      const valTxt = `${fmtExact(entry.primary_metric, entry.primary_unit)} ${unitLbl}`;
      const deltaTxt = fmtDelta(entry);
      g.appendChild(svgEl("text", {
        x: labelW + plotW + 14,
        y: y + 19,
        fill: col.ink,
        "font-size": 12,
        "font-weight": 700,
        "font-family": "ui-monospace, monospace",
      }, deltaTxt !== "—" && deltaTxt !== "1.00× (baseline)" ? `${valTxt} · ${deltaTxt.replace(" of 3×", "")}` : valTxt));

      g.addEventListener("click", () => window.BoylenetEvidenceDrawer.open(entry.id, g));
      g.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          window.BoylenetEvidenceDrawer.open(entry.id, g);
        }
      });
      svg.appendChild(g);

      // Mobile stacked card (100% visible zero-origin bar, zero horizontal scroll!)
      const card = el("div", {
        class: `m-bar-card${cls.isSynthetic ? " is-synthetic" : ""}`,
        "data-metric-id": entry.id,
      });
      card.appendChild(el("p", { class: "m-bar-title" }, ttl));
      const metricsRow = el("div", { class: "m-bar-metrics" });
      metricsRow.appendChild(el("span", { class: "m-bar-val" }, `${fmtExact(entry.primary_metric, entry.primary_unit)} ${unitLbl}`));
      if (deltaTxt !== "—") {
        metricsRow.appendChild(el("span", { class: "m-bar-ratio" }, deltaTxt));
      }
      card.appendChild(metricsRow);

      const metaRow = el("div", { class: "m-bar-meta" });
      metaRow.appendChild(el("span", { class: `st-badge ${cls.badgeCls}` }, cls.label));
      metaRow.appendChild(el("span", { class: "st-badge" }, cls.isSynthetic ? "Synthetic / netns" : "Real hardware"));
      card.appendChild(metaRow);

      const track = el("div", { class: "m-bar-track", "data-axis-min": "0", "data-axis-max": String(axisMax) });
      const pct = Math.max(1, (entry.primary_metric / axisMax) * 100);
      const fill = el("div", { class: `m-bar-fill ${cls.fillClass}`, "data-bar-value": String(entry.primary_metric) });
      fill.style.width = `${pct.toFixed(2)}%`;
      track.appendChild(fill);
      card.appendChild(track);

      const axisRow = el("div", { class: "m-bar-axis" });
      axisRow.appendChild(el("span", null, "0"));
      axisRow.appendChild(el("span", null, `${fmtTick(axisMax, axisMax)} ${unitLbl}`));
      card.appendChild(axisRow);

      const actBtn = el("button", { type: "button", class: "m-bar-action" }, "Inspect evidence →");
      actBtn.addEventListener("click", () => window.BoylenetEvidenceDrawer.open(entry.id, actBtn));
      card.appendChild(actBtn);
      mobileList.appendChild(card);
    });

    // V2.2: Render constituent trials strictly as SEPARATE dots (NEVER interleaved bars!)
    if (groupTrials.length && state.showTrials && trialSvg) {
      const tOrdered = groupTrials.slice().sort((a, b) => a.id.localeCompare(b.id));
      const dLeft = 220;
      const dPlotW = 470;
      const dWidth = 920;
      const dRowH = 34;
      const dTop = 26;
      const dHeight = dTop + tOrdered.length * dRowH + 34;
      const dxOf = (v) => dLeft + (Math.max(0, v) / axisMax) * dPlotW;

      trialSvg.setAttribute("viewBox", `0 0 ${dWidth} ${dHeight}`);
      trialSvg.setAttribute("data-axis-min", "0");
      trialSvg.setAttribute("data-axis-max", String(axisMax));

      ticks.forEach((tv) => {
        const tx = dxOf(tv);
        trialSvg.appendChild(svgEl("line", {
          x1: tx, y1: dTop - 8, x2: tx, y2: dHeight - 26,
          stroke: tv === 0 ? col.ink : col.grid,
          "stroke-width": tv === 0 ? 1.5 : 1,
          "stroke-dasharray": tv === 0 ? "" : "3 3",
        }));
        trialSvg.appendChild(svgEl("text", {
          x: tx, y: dHeight - 8, "text-anchor": "middle",
          fill: col.muted, "font-size": 11, "font-family": "ui-monospace, monospace",
        }, fmtTick(tv, axisMax)));
      });

      const aggMean = plottable.find((r) => r.id === "triad-3node-sync-embed-mean");
      if (aggMean && isFiniteNum(aggMean.primary_metric)) {
        const mx = dxOf(aggMean.primary_metric);
        trialSvg.appendChild(svgEl("line", {
          x1: mx, y1: dTop - 10, x2: mx, y2: dHeight - 26,
          stroke: col.orange, "stroke-width": 2, "stroke-dasharray": "4 3",
        }));
        trialSvg.appendChild(svgEl("text", {
          x: mx, y: dTop - 13, "text-anchor": "middle",
          fill: col.orange, "font-size": 10.5, "font-weight": 700, "font-family": "ui-monospace, monospace",
        }, `Mean ${fmtExact(aggMean.primary_metric, aggMean.primary_unit)}`));
      }

      tOrdered.forEach((te, i) => {
        const y = dTop + i * dRowH;
        const cx = dxOf(te.primary_metric);
        const tg = svgEl("g", {
          class: "chart-bar-group trial-dot-group",
          tabindex: "0",
          role: "button",
          "data-metric-id": te.id,
          "aria-label": `Inspect ${displayTitle(te)}: ${fmtExact(te.primary_metric, te.primary_unit)} ${unitLbl}`,
        });
        tg.appendChild(svgEl("text", {
          x: dLeft - 14, y: y + 18, "text-anchor": "end",
          fill: col.ink, "font-size": 12, "font-weight": 650,
        }, displayTitle(te).replace(/^Three-node /, "")));
        tg.appendChild(svgEl("line", {
          x1: dLeft, y1: y + 14, x2: dLeft + dPlotW, y2: y + 14,
          stroke: col.grid, "stroke-width": 2,
        }));
        tg.appendChild(svgEl("circle", {
          cx: cx.toFixed(2), cy: y + 14, r: 6.5,
          fill: col.mint, stroke: col.ink, "stroke-width": 1.6,
          "data-trial-value": String(te.primary_metric),
        }));
        tg.appendChild(svgEl("text", {
          x: dLeft + dPlotW + 16, y: y + 18,
          fill: col.ink, "font-size": 12, "font-weight": 700, "font-family": "ui-monospace, monospace",
        }, `${fmtExact(te.primary_metric, te.primary_unit)} ${unitLbl}`));
        tg.addEventListener("click", () => window.BoylenetEvidenceDrawer.open(te.id, tg));
        tg.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            window.BoylenetEvidenceDrawer.open(te.id, tg);
          }
        });
        trialSvg.appendChild(tg);
      });
    }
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
      const cls = classifyVisual(entry);

      const cmpTd = el("td", { class: "col-cmp" });
      const chk = el("input", {
        type: "checkbox",
        "aria-label": `Select ${displayTitle(entry)} for side-by-side comparison`,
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
      titleTd.appendChild(el("strong", null, displayTitle(entry)));
      titleTd.appendChild(el("span", { class: "cell-id" }, entry.id));
      tr.appendChild(titleTd);
      tr.appendChild(el("td", null, entry.project));
      tr.appendChild(el("td", null, entry.silicon));
      const stTd = el("td");
      stTd.appendChild(el("span", { class: `st-badge ${cls.badgeCls}` }, HUMAN_STATUS[entry.status_tag] || entry.status_tag));
      if (entry.repro_tier) {
        stTd.appendChild(el("div", { class: "cell-id" }, entry.repro_tier));
      }
      tr.appendChild(stTd);
      tr.appendChild(el("td", { class: "num" }, isFiniteNum(entry.primary_metric) ? `${fmtExact(entry.primary_metric, entry.primary_unit)} ${displayUnit(entry.primary_unit)}` : "—"));
      tr.appendChild(el("td", { class: "num" }, isFiniteNum(entry.baseline_metric) ? `${fmtExact(entry.baseline_metric, entry.primary_unit)} ${displayUnit(entry.primary_unit)}` : "—"));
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
      col.appendChild(el("h3", null, displayTitle(e)));
      const dl = el("dl");
      [
        ["ID", e.id],
        ["Outcome", HUMAN_STATUS[e.status_tag] || e.status_tag],
        ["Reproducibility", e.repro_tier || "Evidence-Verifiable"],
        ["Primary", isFiniteNum(e.primary_metric) ? `${fmtExact(e.primary_metric, e.primary_unit)} ${displayUnit(e.primary_unit)}` : "Unavailable"],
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

  function serializeChartSvg() {
    const svg = document.getElementById("bar-chart");
    if (!svg || !svg.firstChild) return null;
    const clone = svg.cloneNode(true);
    clone.setAttribute("xmlns", SVG_NS);
    const vb = (clone.getAttribute("viewBox") || "0 0 1000 200").split(/\s+/).map(Number);
    clone.setAttribute("width", String(vb[2] || 1000));
    clone.setAttribute("height", String(vb[3] || 200));
    const bg = document.createElementNS(SVG_NS, "rect");
    bg.setAttribute("width", "100%");
    bg.setAttribute("height", "100%");
    bg.setAttribute("fill", themeColors().bg);
    clone.insertBefore(bg, clone.firstChild);
    return new XMLSerializer().serializeToString(clone);
  }

  function exportChartSvg() {
    const data = serializeChartSvg();
    if (!data) return;
    const blob = new Blob([data], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = el("a", { href: url, download: `boylenet_${state.activeGroup}.svg` });
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function exportChartPng() {
    const data = serializeChartSvg();
    if (!data) return;
    const svg = document.getElementById("bar-chart");
    const vb = (svg.getAttribute("viewBox") || "0 0 1000 200").split(/\s+/).map(Number);
    const w = Math.max(800, vb[2] || 1000);
    const h = Math.max(160, vb[3] || 200);
    const img = new Image();
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(data)}`;
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = w * 2;
      canvas.height = h * 2;
      const ctx = canvas.getContext("2d");
      ctx.scale(2, 2);
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob((pngBlob) => {
        if (!pngBlob) return;
        const pngUrl = URL.createObjectURL(pngBlob);
        const a = el("a", { href: pngUrl, download: `boylenet_${state.activeGroup}.png` });
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(pngUrl);
      }, "image/png");
    };
    img.src = dataUrl;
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

  function resetAllFilters() {
    state.activeGroup = "triad-3node-scaling";
    state.hwChip = "";
    state.search = "";
    state.project = "";
    state.silicon = "";
    state.workload = "";
    state.showTrials = false;
    Object.keys(state.statuses).forEach((k) => { state.statuses[k] = true; });
    document.getElementById("filter-group").value = state.activeGroup;
    document.getElementById("filter-search").value = "";
    document.getElementById("filter-project").value = "";
    document.getElementById("filter-silicon").value = "";
    document.getElementById("filter-workload").value = "";
    document.getElementById("chk-show-trials").checked = false;
    syncChipUI();
    state.page = 1;
    render();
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
    document.getElementById("chk-show-trials").addEventListener("change", (ev) => {
      state.showTrials = ev.target.checked;
      state.page = 1;
      render();
    });
    document.getElementById("filter-search").addEventListener("input", (ev) => {
      state.search = ev.target.value;
      if (state.search.trim().length > 0 && state.activeGroup === "triad-3node-scaling") {
        const matchInGroup = (state.catalog.entries || []).some(
          (e) => e.comparison_group === state.activeGroup && `${e.id} ${displayTitle(e)} ${e.title}`.toLowerCase().includes(state.search.trim().toLowerCase())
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
    document.getElementById("btn-reset").addEventListener("click", resetAllFilters);
    document.getElementById("btn-reset-top").addEventListener("click", resetAllFilters);
    document.getElementById("btn-reset-empty").addEventListener("click", resetAllFilters);
    document.getElementById("btn-export-csv").addEventListener("click", () => exportData("csv"));
    document.getElementById("btn-export-json").addEventListener("click", () => exportData("json"));
    document.getElementById("btn-export-svg").addEventListener("click", exportChartSvg);
    document.getElementById("btn-export-png").addEventListener("click", exportChartPng);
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
