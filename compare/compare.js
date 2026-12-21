/* Boylenet Labs — Side-by-Side Comparison Card Builder (client-side engine).
 * Strict CSP-safe: zero CDN, zero inline styles, zero eval, zero innerHTML.
 * Mirrors compare_engine.py exactly for apples-to-apples validation, zero-origin
 * 1200x675 SVG bar geometry, and publication Markdown export.
 */
(function () {
  "use strict";

  const SVG_WIDTH = 1200;
  const SVG_HEIGHT = 675;
  const PLOT_X = 408;
  const PLOT_W = 540;
  const INCONCLUSIVE_REL_TOL = 0.01;

  const POWER_DOMAIN_LABELS = {
    NVML: "NVML (board, != wall)",
    RAPL_pkg: "RAPL pkg (MSR, != wall)",
    RAPL_psys: "RAPL psys (MSR, != wall)",
    "N/A": "N/A (uninstrumented)",
  };

  const PALETTES = {
    dark: {
      bg: "#050814",
      grid: "#111a33",
      card: "#0b1022",
      card_inner: "#0e152c",
      border: "#243154",
      border_strong: "#3a4d7e",
      ink: "#f1f5ff",
      ink_muted: "#b8c6e0",
      ink_subtle: "#95a8c9",
      axis: "#8fa4cb",
      axis_grid: "#1e2948",
      mint: "#74e7c7",
      mint_text: "#74e7c7",
      mint_bg: "#103235",
      purple: "#8c9eff",
      purple_text: "#b5c1ff",
      purple_bg: "#1b2449",
      orange: "#ff8c38",
      orange_text: "#ffb278",
      orange_bg: "#381f12",
      slate: "#94a3b8",
      slate_text: "#cbd5e1",
      slate_bg: "#1a2338",
      hatch_reg: "#5c1f06",
      synth_bg: "#342614",
      synth_border: "#ffb25c",
      synth_text: "#ffd59e",
    },
    light: {
      bg: "#f4f6fb",
      grid: "#e4e9f4",
      card: "#ffffff",
      card_inner: "#f6f8fd",
      border: "#cbd5e7",
      border_strong: "#8ea2c4",
      ink: "#0c1224",
      ink_muted: "#33415c",
      ink_subtle: "#475569",
      axis: "#33415c",
      axis_grid: "#dce3f0",
      mint: "#046b58",
      mint_text: "#045a4a",
      mint_bg: "#e2f5f0",
      purple: "#432fb3",
      purple_text: "#372696",
      purple_bg: "#ece9fc",
      orange: "#c2410c",
      orange_text: "#9a3412",
      orange_bg: "#fff0e6",
      slate: "#475569",
      slate_text: "#33415c",
      slate_bg: "#edf1f7",
      hatch_reg: "#ffedd5",
      synth_bg: "#fff4e5",
      synth_border: "#b45309",
      synth_text: "#78350f",
    },
  };

  const FEATURED_GROUP_IDS = [
    "fa-turing-t4-s8192",
    "triad-3node-scaling",
    "mptcp-phys-nodeb-recovery",
    "onednn-ic8192-avx2",
    "fabric-gpu-codec-e2e",
    "exl3-2080ti-serving-c8",
    "vllm47549-fp8-t4",
  ];

  const FEATURED_LABELS = {
    "fa-turing-t4-s8192": "FA-Turing 3-Way",
    "triad-3node-scaling": "Triad 1 vs 3-Node",
    "mptcp-phys-nodeb-recovery": "MPTCP Recovery",
    "onednn-ic8192-avx2": "oneDNN AVX2",
    "fabric-gpu-codec-e2e": "Fabric [Synthetic]",
    "exl3-2080ti-serving-c8": "ExLlamaV3 [Flat/Neg]",
    "vllm47549-fp8-t4": "vLLM FP8 [Neg]",
  };

  const DATA = window.BOYLENET_CATALOG_DATA;
  if (!DATA || !Array.isArray(DATA.entries) || !Array.isArray(DATA.groups)) {
    throw new Error("Offline catalog data (data/catalog_data.js) failed to load.");
  }

  const ENTRIES_BY_ID = new Map();
  DATA.entries.forEach((e) => ENTRIES_BY_ID.set(e.id, e));
  const GROUPS_BY_ID = new Map();
  DATA.groups.forEach((g) => GROUPS_BY_ID.set(g.id, g));

  const state = {
    theme: "dark",
    groupId: DATA.groups[0].id,
    selectedIds: [...DATA.groups[0].default_entry_ids],
    baselineId: DATA.groups[0].default_baseline_id,
    lastComparison: null,
    lastSvg: "",
    lastMarkdown: "",
  };

  // DOM refs
  const $ = (id) => document.getElementById(id);
  const el = {
    html: document.documentElement,
    hdrCounts: $("hdr-counts"),
    catalogShaShort: $("catalog-sha-short"),
    footerSha: $("footer-sha"),
    dirBadge: $("dir-badge"),
    synthBadge: $("synth-badge"),
    quickPresets: $("quick-presets"),
    groupCount: $("group-count"),
    groupSelect: $("group-select"),
    groupSourcePill: $("group-source-pill"),
    metaUnitDir: $("meta-unit-dir"),
    metaFixed: $("meta-fixed"),
    metaVarying: $("meta-varying"),
    metaShortNote: $("meta-short-note"),
    selCountPill: $("sel-count-pill"),
    selectionErrorInline: $("selection-error-inline"),
    rowPicker: $("row-picker"),
    catalogSearch: $("catalog-search"),
    catalogStatusFilter: $("catalog-status-filter"),
    catalogResults: $("catalog-results"),
    guardRefusalBanner: $("guard-refusal-banner"),
    refusalTitle: $("refusal-title"),
    refusalCandidate: $("refusal-candidate"),
    refusalList: $("refusal-list"),
    btnDismissRefusal: $("btn-dismiss-refusal"),
    warningsStrip: $("warnings-strip"),
    exportStatus: $("export-status"),
    svgStage: $("svg-stage"),
    axisAuditPill: $("axis-audit-pill"),
    provTbody: $("prov-tbody"),
    mdPreview: $("md-preview"),
    themeToggle: $("theme-toggle"),
    btnReset: $("btn-reset"),
    btnExportPng: $("btn-export-png"),
    btnExportSvg: $("btn-export-svg"),
    btnCopyMd: $("btn-copy-md"),
    btnCopyMd2: $("btn-copy-md-2"),
    btnTestUnit: $("btn-test-unit"),
    btnTestSynth: $("btn-test-synth"),
    btnTestMethod: $("btn-test-method"),
    btnTestNull: $("btn-test-null"),
  };

  function isFinitePositive(val) {
    return typeof val === "number" && Number.isFinite(val) && val > 0;
  }

  function escapeXml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatPowerDomain(basis) {
    const k = basis || "N/A";
    return POWER_DOMAIN_LABELS[k] || `${k} (!= wall)`;
  }

  function formatMetric(value, unit) {
    if (unit === "PPL") return value.toFixed(4);
    if (unit === "latency×") return `${value.toFixed(2)}×`;
    if (Math.abs(value) >= 1000) {
      return value.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    }
    if (Math.abs(value) >= 100) return value.toFixed(1);
    if (Math.abs(value) >= 10) return value.toFixed(2);
    if (Math.abs(value) >= 1) return value.toFixed(3);
    return value.toFixed(4);
  }

  function niceAxisMax(maxValue) {
    if (!Number.isFinite(maxValue) || maxValue <= 0) return 1.0;
    const target = maxValue * 1.12;
    const exp = Math.floor(Math.log10(target));
    const mag = Math.pow(10, exp);
    const norm = target / mag;
    const steps = [1.0, 1.2, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 8.0, 10.0];
    for (const step of steps) {
      if (norm <= step + 1e-12) return Number((step * mag).toPrecision(10));
    }
    return Number((10.0 * mag).toPrecision(10));
  }

  function formatTick(value) {
    if (value === 0) return "0";
    if (value >= 1000) return Math.round(value).toLocaleString("en-US");
    if (value >= 10) return String(Number(value.toPrecision(6)));
    return String(Number(value.toPrecision(3)));
  }

  function compatibilityFamily(entry) {
    const wc = String(entry.workload_class || "UNKNOWN");
    const cmpKind = entry.meta && entry.meta.comparison_kind ? String(entry.meta.comparison_kind) : "";
    return cmpKind === "latency_ratio_vs_fp16" ? `${wc}|${cmpKind}` : wc;
  }

  function validateSelection(entries, opts) {
    const options = opts || {};
    const baselineId = options.baselineId || null;
    const allowedIds = options.allowedIds || null;
    const groupId = options.groupId || null;
    const errors = [];
    const warnings = [];

    if (entries.length < 2) {
      errors.push({
        code: "MIN_ROWS_REQUIRED",
        message: `Select at least 2 entries to build a comparison card (got ${entries.length}).`,
        detail: "Side-by-side comparison requires 2 to 4 compatible entries.",
      });
    }
    if (entries.length > 4) {
      errors.push({
        code: "MAX_ROWS_EXCEEDED",
        message: `Select at most 4 entries per card (got ${entries.length}).`,
        detail: "Limit preserves label clarity and zero-origin bar readability on 1200×675 cards.",
      });
    }

    const ids = entries.map((e) => String(e.id || ""));
    if (new Set(ids).size !== ids.length) {
      errors.push({
        code: "DUPLICATE_ENTRIES",
        message: "Duplicate entries cannot be plotted side-by-side.",
        detail: "Each bar must represent a distinct catalog entry ID.",
      });
    }

    const unplottable = entries.filter((e) => !isFinitePositive(e.primary_metric));
    if (unplottable.length > 0) {
      const desc = unplottable
        .map((e) => `${e.id} (${e.outcome_status}: ${String(e.primary_metric)})`)
        .join(", ");
      errors.push({
        code: "MISSING_PRIMARY_METRIC",
        message: "Cannot plot entries with null, skipped, or non-positive metrics on a zero-origin chart.",
        detail: `Non-plottable entry(s): ${desc}`,
      });
    }

    const units = Array.from(new Set(entries.map((e) => String(e.primary_unit || "MISSING")))).sort();
    if (units.length > 1) {
      errors.push({
        code: "UNIT_MISMATCH",
        message: `Apples-to-oranges unit mismatch: cannot cross-plot ${units.join(", ")} on one axis.`,
        detail: "Every bar in a comparison card must share the exact same primary_unit.",
      });
    }

    const dirs = Array.from(new Set(entries.map((e) => Boolean(e.higher_is_better)))).sort();
    if (dirs.length > 1) {
      errors.push({
        code: "DIRECTION_MISMATCH",
        message: "Cannot mix higher-is-better and lower-is-better metrics on the same bar chart.",
        detail: "Direction inversion would make Improvement vs Regression colors misleading.",
      });
    }

    const synthFlags = new Set(entries.map((e) => e.outcome_status === "SYNTHETIC_TRANSPORT"));
    if (synthFlags.size > 1) {
      const synthIds = entries
        .filter((e) => e.outcome_status === "SYNTHETIC_TRANSPORT")
        .map((e) => e.id);
      const realIds = entries
        .filter((e) => e.outcome_status !== "SYNTHETIC_TRANSPORT")
        .map((e) => e.id);
      errors.push({
        code: "SYNTHETIC_VS_REAL_MIX",
        message: "Cannot mix SYNTHETIC_TRANSPORT entries with real-serving/measured entries.",
        detail: `Synthetic (${synthIds.join(", ")}) must never share bars with non-synthetic (${realIds.join(", ")}).`,
      });
    }

    const families = Array.from(new Set(entries.map(compatibilityFamily))).sort();
    if (families.length > 1) {
      errors.push({
        code: "WORKLOAD_METHOD_MISMATCH",
        message: "Cannot mix different workload methods even when units appear identical.",
        detail: `Conflicting workload families: ${families.join(", ")}.`,
      });
    }

    const declaredGroups = Array.from(
      new Set(entries.filter((e) => e.comparison_group).map((e) => String(e.comparison_group)))
    ).sort();
    if (declaredGroups.length > 1) {
      errors.push({
        code: "GROUP_MISMATCH",
        message: "Selected entries belong to different catalog comparison_group definitions.",
        detail: `Conflicting groups: ${declaredGroups.join(", ")}.`,
      });
    }

    if (allowedIds) {
      const outside = entries.filter((e) => !allowedIds.has(e.id)).map((e) => e.id);
      if (outside.length > 0) {
        errors.push({
          code: "OUTSIDE_COMPATIBLE_GROUP",
          message: `Entry(s) ${outside.join(", ")} do not belong to compatible group '${groupId || "selected"}'.`,
          detail: "Switch to the matching comparison group to preserve fixed-condition parity.",
        });
      }
    }

    if (baselineId && entries.length > 0 && !ids.includes(baselineId)) {
      errors.push({
        code: "INVALID_BASELINE",
        message: `Baseline '${baselineId}' is not among the selected comparison rows.`,
        detail: `Available IDs: ${ids.join(", ")}`,
      });
    }

    if (errors.length === 0) {
      const linkDirs = Array.from(
        new Set(entries.map((e) => (e.meta && e.meta.direction ? String(e.meta.direction) : "")).filter(Boolean))
      ).sort();
      if (linkDirs.length > 1) {
        warnings.push({
          code: "MIXED_LINK_DIRECTION",
          message: `Advisory: selection spans multiple transfer directions (${linkDirs.join(", ")}). Physical USB-C link speeds are asymmetric.`,
        });
      }

      const seqLens = Array.from(
        new Set(
          entries
            .map((e) => (e.meta && e.meta.seq_len != null ? String(e.meta.seq_len) : ""))
            .filter(Boolean)
        )
      ).sort();
      if (seqLens.length > 1) {
        warnings.push({
          code: "MIXED_SEQ_LEN",
          message: `Advisory: selection spans multiple sequence lengths (${seqLens.join(", ")}).`,
        });
      }

      const titleBlob = entries.map((e) => String(e.title || "")).join(" ");
      if (titleBlob.includes("1500ms") && titleBlob.includes("550ms")) {
        warnings.push({
          code: "MIXED_BENCH_WINDOW",
          message: "Advisory: Broadwell uses 1500ms steady-state window while Skylake-SP/Arrow Lake use 550ms cross-gen window.",
        });
      }

      const powerDomains = Array.from(new Set(entries.map((e) => String(e.power_basis || "N/A")))).sort();
      if (powerDomains.some((p) => p === "RAPL_pkg" || p === "RAPL_psys" || p === "NVML")) {
        warnings.push({
          code: "SILICON_POWER_NOT_WALL",
          message: `Power domain (${powerDomains.join(", ")}): on-package RAPL/NVML MSRs are NOT external AC wall-outlet power meters.`,
        });
      }
    }

    return {
      ok: errors.length === 0,
      errors,
      warnings,
      unit: units.length === 1 ? units[0] : null,
      higher_is_better: dirs.length === 1 ? dirs[0] : null,
      synthetic_present: synthFlags.has(true),
      baseline_id: baselineId && ids.includes(baselineId) ? baselineId : ids[0] || null,
    };
  }

  function classifyRow(entry, isBaseline, pctDelta, higherIsBetter) {
    if (isBaseline) return "baseline";
    if (entry.outcome_status === "NEGATIVE_RESULT") return "regression";
    if (entry.outcome_status === "INCONCLUSIVE") return "inconclusive";
    if (Math.abs(pctDelta) < INCONCLUSIVE_REL_TOL * 100.0) return "inconclusive";
    const isBetter = higherIsBetter ? pctDelta > 0 : pctDelta < 0;
    return isBetter ? "improvement" : "regression";
  }

  function shortLabel(entry) {
    let raw = String(entry.title || entry.id);
    const prefixes = [
      "P0-A Qwen3-1.7B Prefill S=8192 ",
      "P1-A ExLlamaV3 ",
      "P1-B KV Codec ",
      "vLLM#47549 Decode Latency Ratio ",
      "Fabric v2.1 Triton Codec ",
      "Fabric ",
      "MPTCP v2 Fixed ",
      "MPTCP Active-Active ",
      "Triad ",
      "oneDNN#347 ic8192 ",
      "P1-B RoCEv2 ",
    ];
    for (const p of prefixes) {
      if (raw.startsWith(p)) {
        raw = raw.slice(p.length);
        break;
      }
    }
    raw = raw.replace(/\s+\(nobackup,\s*node-([ab])_to_node-([ab])[^)]*\)/g, " (n$1→n$2)");
    raw = raw.replace(/\s+\(active_active_node-([ab])_to_node-([ab])[^)]*\)/g, " (pre-fix n$1→n$2)");
    raw = raw.replace(/^[ ()]+|[ ()]+$/g, "");
    return raw.length <= 44 ? raw : `${raw.slice(0, 41)}…`;
  }

  function formatDelta(isBaseline, pctDelta, speedupX, higherIsBetter) {
    if (isBaseline) return "Baseline (1.00×)";
    const sign = pctDelta >= 0 ? "+" : "";
    if (higherIsBetter) {
      const word = speedupX >= 1.0 ? "faster" : "of base";
      return `${sign}${pctDelta.toFixed(1)}% (${speedupX.toFixed(2)}× ${word})`;
    }
    if (speedupX >= 1.0) {
      return `${sign}${pctDelta.toFixed(1)}% (${speedupX.toFixed(2)}× better)`;
    }
    const worseX = speedupX > 0 ? 1.0 / speedupX : Infinity;
    return `${sign}${pctDelta.toFixed(1)}% (${worseX.toFixed(2)}× worse)`;
  }

  function clip(text, maxChars) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (clean.length <= maxChars) return clean;
    return `${clean.slice(0, maxChars - 1).trimEnd()}…`;
  }

  function wrapText(text, maxChars, maxLines) {
    const words = String(text || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
    const lines = [];
    let idx = 0;
    while (idx < words.length && lines.length < maxLines) {
      let line = "";
      if (lines.length === maxLines - 1) {
        line = words.slice(idx).join(" ");
        lines.push(clip(line, maxChars));
        break;
      }
      while (idx < words.length) {
        const cand = line ? `${line} ${words[idx]}` : words[idx];
        if (cand.length <= maxChars || !line) {
          line = cand;
          idx += 1;
        } else {
          break;
        }
      }
      lines.push(clip(line, maxChars));
    }
    return lines;
  }

  function barColors(row, pal) {
    if (row.classification === "improvement") {
      return { fill: pal.mint, stroke: pal.mint, bg: pal.mint_bg, fg: pal.mint_text, label: "IMPROVEMENT" };
    }
    if (row.classification === "baseline") {
      return { fill: pal.purple, stroke: pal.purple, bg: pal.purple_bg, fg: pal.purple_text, label: "BASELINE" };
    }
    if (row.classification === "regression") {
      return { fill: pal.orange, stroke: pal.orange, bg: pal.orange_bg, fg: pal.orange_text, label: "REGRESSION" };
    }
    return { fill: pal.slate, stroke: pal.slate, bg: pal.slate_bg, fg: pal.slate_text, label: "INCONCLUSIVE" };
  }

  function computeComparison(entries, groupMeta, baselineId) {
    const allowedIds = new Set(groupMeta.entry_ids);
    const check = validateSelection(entries, {
      baselineId,
      allowedIds,
      groupId: groupMeta.id,
    });
    if (!check.ok) return { ok: false, check };

    const unit = check.unit;
    const higherIsBetter = check.higher_is_better;
    const chosenBaseId = check.baseline_id;
    const byId = new Map(entries.map((e) => [e.id, e]));
    const baseVal = Number(byId.get(chosenBaseId).primary_metric);
    const maxVal = Math.max(...entries.map((e) => Number(e.primary_metric)));
    const axisMax = niceAxisMax(maxVal);

    const receiptHashes = [];
    const seenHashes = new Set();
    const rows = entries.map((entry) => {
      const val = Number(entry.primary_metric);
      const isBaseline = entry.id === chosenBaseId;
      const pctDelta = isBaseline ? 0.0 : ((val - baseVal) / baseVal) * 100.0;
      const speedupX = isBaseline ? 1.0 : higherIsBetter ? val / baseVal : baseVal / val;
      const classification = classifyRow(entry, isBaseline, pctDelta, higherIsBetter);
      const synthetic = entry.outcome_status === "SYNTHETIC_TRANSPORT";
      const barRatio = val / axisMax;
      const barWidth = barRatio * PLOT_W;
      const sha = String(entry.receipt_sha256 || "");
      if (sha && !seenHashes.has(sha)) {
        seenHashes.add(sha);
        receiptHashes.push(sha);
      }

      return {
        id: entry.id,
        title: String(entry.title || entry.id),
        short_label: shortLabel(entry),
        platform: String(entry.platform || ""),
        hardware_software_config: String(entry.hardware_software_config || ""),
        value: val,
        value_display: `${formatMetric(val, unit)} ${unit}`,
        unit,
        is_baseline: isBaseline,
        pct_delta: pctDelta,
        speedup_x: speedupX,
        delta_display: formatDelta(isBaseline, pctDelta, speedupX, higherIsBetter),
        classification,
        outcome_status: String(entry.outcome_status || "MEASURED"),
        synthetic,
        power_basis: String(entry.power_basis || "N/A"),
        power_label: formatPowerDomain(entry.power_basis),
        receipt_source: String(entry.receipt_source || ""),
        receipt_sha256: sha,
        commit_sha: String(entry.commit_sha || entry.pinned_commit || ""),
        caveats: String(entry.caveats || entry.key_limitation_short || ""),
        limitations: String(entry.limitations || entry.caveats || ""),
        confidence_label: String(entry.confidence_label || "No 95% CI reported"),
        sample_count: entry.sample_count,
        bar_ratio: barRatio,
        bar_width: barWidth,
      };
    });

    const powerDomains = Array.from(new Set(rows.map((r) => r.power_basis))).sort();

    return {
      ok: true,
      comparison: {
        group_id: groupMeta.id,
        title: groupMeta.title,
        fixed_conditions: groupMeta.fixed_conditions,
        short_note: groupMeta.short_note || "",
        unit,
        higher_is_better: higherIsBetter,
        direction_label: higherIsBetter ? "Higher is Better ↑" : "Lower is Better ↓",
        synthetic_present: check.synthetic_present,
        baseline_id: chosenBaseId,
        axis_min: 0,
        axis_max: axisMax,
        plot_x: PLOT_X,
        plot_w: PLOT_W,
        rows,
        receipt_hashes: receiptHashes,
        warnings: check.warnings,
        power_domains: powerDomains,
      },
    };
  }

  function renderComparisonSvg(cmp, theme) {
    const pal = theme === "light" ? PALETTES.light : PALETTES.dark;
    const rows = cmp.rows;
    const axisMax = cmp.axis_max;
    const unit = cmp.unit;
    const fontSans =
      'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
    const fontMono =
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace';
    const safeTheme = theme === "light" ? "light" : "dark";

    const parts = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${SVG_WIDTH}" height="${SVG_HEIGHT}" viewBox="0 0 ${SVG_WIDTH} ${SVG_HEIGHT}" role="img" aria-label="${escapeXml(cmp.title)} zero-origin comparison card" data-axis-min="0" data-axis-max="${axisMax}" data-unit="${escapeXml(unit)}" data-theme="${safeTheme}">`,
      "<defs>",
      '  <pattern id="bn-grid" width="40" height="40" patternUnits="userSpaceOnUse">',
      `    <path d="M 40 0 L 0 0 0 40" fill="none" stroke="${pal.grid}" stroke-width="1"/>`,
      "  </pattern>",
      '  <pattern id="bn-hatch-reg" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">',
      `    <line x1="0" y1="0" x2="0" y2="10" stroke="${pal.hatch_reg}" stroke-width="2.6" stroke-opacity="0.62"/>`,
      "  </pattern>",
      "</defs>",
      `<rect width="${SVG_WIDTH}" height="${SVG_HEIGHT}" fill="${pal.bg}"/>`,
      `<rect width="${SVG_WIDTH}" height="${SVG_HEIGHT}" fill="url(#bn-grid)"/>`,
      `<rect x="20" y="18" width="1160" height="639" rx="14" fill="${pal.card}" stroke="${pal.border_strong}" stroke-width="1.5"/>`,
      `<rect x="20" y="18" width="1160" height="4" rx="2" fill="${pal.mint}"/>`,
      `<text x="46" y="51" font-family='${fontMono}' font-size="11.5" font-weight="700" letter-spacing="1.2" fill="${pal.mint_text}">BOYLENET LABS · ZERO-ORIGIN COMPARISON CARD</text>`,
      `<text x="46" y="79" font-family='${fontSans}' font-size="23" font-weight="700" fill="${pal.ink}">${escapeXml(clip(cmp.title, 62))}</text>`,
      `<text x="46" y="102" font-family='${fontSans}' font-size="12.5" fill="${pal.ink_muted}">${escapeXml(clip(cmp.fixed_conditions, 108))}</text>`,
    ];

    const dirBg = cmp.higher_is_better ? pal.mint_bg : pal.purple_bg;
    const dirFg = cmp.higher_is_better ? pal.mint_text : pal.purple_text;
    const dirStroke = cmp.higher_is_better ? pal.mint : pal.purple;
    parts.push(
      `<rect x="980" y="38" width="174" height="28" rx="14" fill="${dirBg}" stroke="${dirStroke}" stroke-width="1.2"/>`
    );
    parts.push(
      `<text x="1067" y="56" text-anchor="middle" font-family='${fontMono}' font-size="11.5" font-weight="700" fill="${dirFg}">${escapeXml(cmp.direction_label)}</text>`
    );

    if (cmp.synthetic_present) {
      parts.push(
        `<rect x="920" y="73" width="234" height="23" rx="11.5" fill="${pal.synth_bg}" stroke="${pal.synth_border}" stroke-width="1.2" stroke-dasharray="5 3"/>`
      );
      parts.push(
        `<text x="1037" y="88.5" text-anchor="middle" font-family='${fontMono}' font-size="10.5" font-weight="700" fill="${pal.synth_text}">SYNTHETIC TRANSPORT DISCLOSED</text>`
      );
    } else {
      const pwrTxt = `PWR: ${cmp.power_domains.join(", ")}`;
      parts.push(
        `<text x="1154" y="89" text-anchor="end" font-family='${fontMono}' font-size="11" fill="${pal.ink_subtle}">${escapeXml(clip(pwrTxt, 32))}</text>`
      );
    }

    parts.push(`<line x1="44" y1="116" x2="1156" y2="116" stroke="${pal.border}" stroke-width="1"/>`);
    parts.push(
      `<text x="46" y="138" font-family='${fontMono}' font-size="10.5" font-weight="700" fill="${pal.ink_subtle}" letter-spacing="0.8">VARIANT / CONFIG</text>`
    );
    parts.push(
      `<text x="${PLOT_X}" y="138" font-family='${fontMono}' font-size="10.5" font-weight="700" fill="${pal.ink_subtle}" letter-spacing="0.8">PROPORTIONAL SCALE (axis_min = 0 · ${escapeXml(unit)})</text>`
    );
    parts.push(
      `<text x="1154" y="138" text-anchor="end" font-family='${fontMono}' font-size="10.5" font-weight="700" fill="${pal.ink_subtle}" letter-spacing="0.8">VALUE · DELTA VS BASELINE</text>`
    );

    const plotTop = 152;
    const plotBottom = 442;
    [0.0, 0.25, 0.5, 0.75, 1.0].forEach((frac) => {
      const gx = PLOT_X + frac * PLOT_W;
      const tickVal = frac * axisMax;
      const stroke = frac === 0 ? pal.axis : pal.axis_grid;
      const sw = frac === 0 ? "2" : "1";
      const dash = frac === 0 ? "" : ' stroke-dasharray="3 4"';
      parts.push(
        `<line x1="${gx.toFixed(2)}" y1="${plotTop}" x2="${gx.toFixed(2)}" y2="${plotBottom}" stroke="${stroke}" stroke-width="${sw}"${dash}/>`
      );
      const anchor = frac === 0 ? "start" : frac === 1 ? "end" : "middle";
      parts.push(
        `<text x="${gx.toFixed(2)}" y="${plotBottom + 18}" text-anchor="${anchor}" font-family='${fontMono}' font-size="11" fill="${pal.ink_subtle}">${escapeXml(formatTick(tickVal))}</text>`
      );
    });

    const rowSlot = (plotBottom - plotTop) / Math.max(rows.length, 1);
    const barH = Math.min(40, Math.max(28, rowSlot * 0.5));

    rows.forEach((row, idx) => {
      const cy = plotTop + rowSlot * (idx + 0.5);
      const by = cy - barH / 2;
      const col = barColors(row, pal);
      const barW = row.bar_width;

      if (idx > 0) {
        const ry = plotTop + rowSlot * idx;
        parts.push(
          `<line x1="46" y1="${ry.toFixed(2)}" x2="1154" y2="${ry.toFixed(2)}" stroke="${pal.border}" stroke-opacity="0.65" stroke-width="1"/>`
        );
      }

      parts.push(
        `<text x="46" y="${(cy - 9).toFixed(2)}" font-family='${fontSans}' font-size="14" font-weight="700" fill="${pal.ink}">${escapeXml(clip(row.short_label, 40))}</text>`
      );
      parts.push(
        `<text x="46" y="${(cy + 10).toFixed(2)}" font-family='${fontMono}' font-size="10.5" fill="${pal.ink_subtle}">${escapeXml(clip(`${row.platform} · ${row.power_basis}`, 44))}</text>`
      );

      const pillY = cy + 16;
      const pillW = Math.max(84, col.label.length * 7 + 16);
      parts.push(
        `<rect x="46" y="${pillY.toFixed(2)}" width="${pillW}" height="17" rx="8.5" fill="${col.bg}" stroke="${col.stroke}" stroke-width="0.9"/>`
      );
      parts.push(
        `<text x="${(46 + pillW / 2).toFixed(2)}" y="${(pillY + 12).toFixed(2)}" text-anchor="middle" font-family='${fontMono}' font-size="9.2" font-weight="700" fill="${col.fg}">${col.label}</text>`
      );
      if (row.synthetic) {
        const sx = 46 + pillW + 6;
        parts.push(
          `<rect x="${sx}" y="${pillY.toFixed(2)}" width="78" height="17" rx="8.5" fill="${pal.synth_bg}" stroke="${pal.synth_border}" stroke-width="0.9" stroke-dasharray="4 2"/>`
        );
        parts.push(
          `<text x="${sx + 39}" y="${(pillY + 12).toFixed(2)}" text-anchor="middle" font-family='${fontMono}' font-size="9.2" font-weight="700" fill="${pal.synth_text}">SYNTHETIC</text>`
        );
      }

      parts.push(
        `<rect x="${PLOT_X}" y="${by.toFixed(2)}" width="${PLOT_W}" height="${barH.toFixed(2)}" rx="4" fill="${pal.card_inner}" fill-opacity="0.72"/>`
      );
      const dashAttr = row.synthetic ? ' stroke-dasharray="7 4"' : "";
      const strokeW = row.synthetic ? "2" : "1";
      parts.push(
        `<rect class="cmp-bar" x="${PLOT_X}" y="${by.toFixed(2)}" width="${barW.toFixed(4)}" height="${barH.toFixed(2)}" rx="3" fill="${col.fill}" stroke="${col.stroke}" stroke-width="${strokeW}"${dashAttr} data-entry-id="${escapeXml(row.id)}" data-value="${row.value}" data-axis-min="0" data-axis-max="${axisMax}" data-expected-ratio="${row.bar_ratio.toFixed(10)}" data-bar-width="${barW.toFixed(6)}" data-plot-width="${PLOT_W}" data-classification="${escapeXml(row.classification)}" data-synthetic="${row.synthetic ? "true" : "false"}"/>`
      );
      if (row.classification === "regression") {
        parts.push(
          `<rect x="${PLOT_X}" y="${by.toFixed(2)}" width="${barW.toFixed(4)}" height="${barH.toFixed(2)}" rx="3" fill="url(#bn-hatch-reg)" pointer-events="none"/>`
        );
      }
      if (barW < 3.0) {
        parts.push(
          `<line x1="${PLOT_X + 1}" y1="${(by - 2).toFixed(2)}" x2="${PLOT_X + 1}" y2="${(by + barH + 2).toFixed(2)}" stroke="${col.stroke}" stroke-width="2" class="cmp-zero-hairline"/>`
        );
      }

      parts.push(
        `<text x="1154" y="${(cy - 4).toFixed(2)}" text-anchor="end" font-family='${fontMono}' font-size="16" font-weight="700" fill="${pal.ink}">${escapeXml(row.value_display)}</text>`
      );
      const deltaFg = row.classification !== "baseline" ? col.fg : pal.purple_text;
      parts.push(
        `<text x="1154" y="${(cy + 15).toFixed(2)}" text-anchor="end" font-family='${fontMono}' font-size="11.2" font-weight="600" fill="${deltaFg}">${escapeXml(row.delta_display)}</text>`
      );
    });

    // Footer provenance panel
    parts.push(
      `<rect x="44" y="476" width="1112" height="136" rx="10" fill="${pal.card_inner}" stroke="${pal.border}" stroke-width="1"/>`
    );
    parts.push(
      `<text x="62" y="497" font-family='${fontMono}' font-size="10.5" font-weight="700" letter-spacing="0.8" fill="${pal.orange_text}">CAVEATS, LIMITATIONS &amp; PINNED RECEIPT PROVENANCE (VERBATIM)</text>`
    );

    const caveatParts = [];
    if (cmp.short_note) caveatParts.push(cmp.short_note);
    rows.slice(0, 2).forEach((r) => {
      if (r.caveats) caveatParts.push(`[${r.id}] ${r.caveats}`);
    });
    wrapText(caveatParts.join(" | "), 134, 3).forEach((line, li) => {
      parts.push(
        `<text x="62" y="${517 + li * 16}" font-family='${fontSans}' font-size="11.2" fill="${pal.ink_muted}">${escapeXml(line)}</text>`
      );
    });

    parts.push(`<line x1="62" y1="564" x2="1138" y2="564" stroke="${pal.border}" stroke-width="1"/>`);
    const hashItems = cmp.receipt_hashes.slice(0, 3).map((h) => h.slice(0, 16));
    if (cmp.receipt_hashes.length > 3) hashItems.push(`+${cmp.receipt_hashes.length - 3} more`);
    let hashLine = `Receipt SHA-256: ${hashItems.length ? hashItems.join(", ") : "N/A"}`;
    if (DATA.source_sha256) hashLine += `  ·  Catalog SHA-256: ${DATA.source_sha256.slice(0, 16)}`;
    parts.push(
      `<text x="62" y="583" font-family='${fontMono}' font-size="10.5" fill="${pal.ink_subtle}">${escapeXml(hashLine)}</text>`
    );
    parts.push(
      `<text x="62" y="600" font-family='${fontMono}' font-size="10.2" fill="${pal.ink_subtle}">RAPL pkg/psys &amp; NVML board MSRs != AC wall-outlet meters · Zero-origin proportional bars (no truncated axes) · Exported from local offline catalog</text>`
    );

    parts.push(
      `<text x="46" y="639" font-family='${fontMono}' font-size="10.5" fill="${pal.ink_subtle}">axis_min=0 · axis_max=${escapeXml(formatTick(axisMax))} ${escapeXml(unit)} · group=${escapeXml(cmp.group_id)}</text>`
    );
    parts.push(
      `<text x="1154" y="639" text-anchor="end" font-family='${fontMono}' font-size="10.5" fill="${pal.ink_subtle}">boylenet-compare · Boylenet Labs Validated Catalog (${DATA.counts.total_entries} entries · ${DATA.counts.receipts} receipts)</text>`
    );
    parts.push("</svg>");
    return parts.join("\n");
  }

  function renderMarkdownTable(cmp) {
    const lines = [
      `### ${cmp.title}`,
      "",
      `- **Direction:** ${cmp.direction_label} · **Unit:** \`${cmp.unit}\` · **Axis Origin:** \`0\` (\`axis_min = 0\`)`,
      `- **Fixed Conditions:** ${cmp.fixed_conditions}`,
    ];
    if (cmp.synthetic_present) {
      lines.push(
        "- **Disclosure:** Contains `SYNTHETIC_TRANSPORT` entries (NOT real production multi-node serving)."
      );
    }
    lines.push(
      "",
      "| Entry | Status | Value | Delta / Ratio vs Baseline | Power Domain | HW/SW Config | Receipt SHA-256 |",
      "| :--- | :--- | ---: | :--- | :--- | :--- | :--- |"
    );
    const footnotes = [];
    cmp.rows.forEach((row, idx) => {
      const n = idx + 1;
      let statusTxt = row.classification.toUpperCase();
      if (row.synthetic) statusTxt += " `[SYNTHETIC]`";
      const shaDisp = row.receipt_sha256 ? `\`${row.receipt_sha256.slice(0, 16)}…\`` : "`N/A`";
      const safeTitle = row.title.replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
      const safeCfg = row.hardware_software_config.replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
      lines.push(
        `| ${safeTitle} [^${n}] | ${statusTxt} | \`${row.value_display}\` | ${row.delta_display} | ${row.power_label} | ${safeCfg} | ${shaDisp} |`
      );
      const fullSha = row.receipt_sha256 || "N/A";
      const commit = row.commit_sha ? row.commit_sha.slice(0, 12) : "N/A";
      const cav =
        row.limitations && row.caveats && !row.limitations.includes(row.caveats)
          ? `${row.caveats} | ${row.limitations}`
          : row.limitations || row.caveats || "None recorded.";
      footnotes.push(
        `[^${n}]: \`${row.id}\` — Receipt \`${row.receipt_source}\` (SHA-256: \`${fullSha}\`, commit: \`${commit}\`). CI/Uncertainty: ${row.confidence_label}. Limitations: ${cav}`
      );
    });
    lines.push("");
    if (cmp.warnings.length > 0) {
      cmp.warnings.forEach((w) => lines.push(`> **${w.code}:** ${w.message}`));
      lines.push("");
    }
    if (DATA.source_sha256) {
      lines.push(
        `> **Provenance:** Generated by \`boylenet-compare\` from \`validated_catalog.json\` (SHA-256: \`${DATA.source_sha256}\`). RAPL \`pkg\`/\`psys\` and NVML board readings are silicon-level MSR counters, never AC wall-outlet power meters.`
      );
      lines.push("");
    }
    lines.push(...footnotes);
    return lines.join("\n") + "\n";
  }

  function showRefusal(candidateLabel, errors) {
    el.refusalCandidate.textContent = `Attempted to combine: ${candidateLabel}`;
    el.refusalList.replaceChildren();
    errors.forEach((err) => {
      const li = document.createElement("li");
      const code = document.createElement("strong");
      code.textContent = `${err.code}: `;
      li.appendChild(code);
      li.appendChild(document.createTextNode(`${err.message} (${err.detail})`));
      el.refusalList.appendChild(li);
    });
    el.guardRefusalBanner.classList.remove("hidden");
    el.exportStatus.textContent = `Guard refused cross-plot (${errors.map((e) => e.code).join(", ")}) — valid card preserved.`;
  }

  function hideRefusal() {
    el.guardRefusalBanner.classList.add("hidden");
  }

  function testAddCrossCatalogEntry(candidateEntry) {
    const activeEntries = state.selectedIds
      .map((id) => ENTRIES_BY_ID.get(id))
      .filter(Boolean);
    const baseEntries = activeEntries.slice(0, 3);
    const candidateList = [...baseEntries, candidateEntry];
    const check = validateSelection(candidateList, {
      allowedIds: new Set(GROUPS_BY_ID.get(state.groupId).entry_ids),
      groupId: state.groupId,
    });
    if (!check.ok) {
      showRefusal(
        `${candidateEntry.id} [${candidateEntry.primary_unit}, ${candidateEntry.outcome_status}, ${candidateEntry.workload_class}]`,
        check.errors
      );
    } else {
      // Compatible entry in the active group: add it cleanly if room!
      hideRefusal();
      if (!state.selectedIds.includes(candidateEntry.id) && state.selectedIds.length < 4) {
        state.selectedIds.push(candidateEntry.id);
        renderAll();
        el.exportStatus.textContent = `Compatible entry ${candidateEntry.id} added to comparison card.`;
      } else {
        el.exportStatus.textContent = `Entry ${candidateEntry.id} is compatible with the active group (already selected or 4/4 full).`;
      }
    }
  }

  function mountSvg(svgMarkup) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgMarkup, "image/svg+xml");
    if (doc.querySelector("parsererror")) {
      throw new Error("SVG XML parsererror during comparison card render.");
    }
    const imported = document.importNode(doc.documentElement, true);
    el.svgStage.replaceChildren(imported);
  }

  function renderQuickPresets() {
    el.quickPresets.replaceChildren();
    FEATURED_GROUP_IDS.forEach((gid) => {
      const grp = GROUPS_BY_ID.get(gid);
      if (!grp) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-btn" + (state.groupId === gid ? " active" : "");
      btn.dataset.groupId = gid;
      btn.setAttribute("aria-pressed", state.groupId === gid ? "true" : "false");
      btn.textContent = FEATURED_LABELS[gid] || grp.title;
      btn.addEventListener("click", () => selectGroup(gid));
      el.quickPresets.appendChild(btn);
    });
  }

  function renderGroupSelect() {
    el.groupSelect.replaceChildren();
    DATA.groups.forEach((g) => {
      const opt = document.createElement("option");
      opt.value = g.id;
      opt.textContent = g.title;
      opt.selected = g.id === state.groupId;
      el.groupSelect.appendChild(opt);
    });
    el.groupCount.textContent = String(DATA.groups.length);
  }

  function renderRowPicker(group) {
    el.rowPicker.replaceChildren();
    el.selCountPill.textContent = `${state.selectedIds.length} / 4`;

    group.entry_ids.forEach((eid) => {
      const entry = ENTRIES_BY_ID.get(eid);
      if (!entry) return;
      const isChecked = state.selectedIds.includes(eid);
      const isBase = state.baselineId === eid;
      const synth = entry.outcome_status === "SYNTHETIC_TRANSPORT";
      const isNeg = entry.outcome_status === "NEGATIVE_RESULT";

      const card = document.createElement("div");
      card.className = "row-card" + (isChecked ? " selected" : "") + (synth ? " synth" : "");

      const chk = document.createElement("input");
      chk.type = "checkbox";
      chk.className = "row-check";
      chk.checked = isChecked;
      chk.id = `chk-${eid}`;
      chk.setAttribute("aria-label", `Include ${entry.title} in comparison`);
      chk.addEventListener("change", () => onToggleRow(eid, chk.checked));

      const body = document.createElement("div");
      body.className = "row-body";
      const lbl = document.createElement("label");
      lbl.className = "row-title";
      lbl.setAttribute("for", chk.id);
      lbl.textContent = shortLabel(entry);
      const sub = document.createElement("span");
      sub.className = "row-sub";
      sub.textContent = `${entry.platform} · ${entry.power_basis || "N/A"}`;
      const tags = document.createElement("div");
      tags.className = "row-tags";
      const stTag = document.createElement("span");
      stTag.className = "tag" + (isNeg ? " tag-neg" : synth ? " tag-syn" : "");
      stTag.textContent = entry.outcome_status;
      tags.appendChild(stTag);
      body.appendChild(lbl);
      body.appendChild(sub);
      body.appendChild(tags);

      const right = document.createElement("div");
      right.className = "row-right";
      const metric = document.createElement("span");
      metric.className = "row-metric";
      metric.textContent = isFinitePositive(entry.primary_metric)
        ? `${formatMetric(Number(entry.primary_metric), group.unit)} ${group.unit}`
        : String(entry.primary_metric);
      const baseLbl = document.createElement("label");
      baseLbl.className = "base-label";
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "baseline-row";
      radio.value = eid;
      radio.checked = isBase;
      radio.disabled = !isChecked;
      radio.addEventListener("change", () => {
        if (radio.checked && state.selectedIds.includes(eid)) {
          state.baselineId = eid;
          renderAll();
        }
      });
      baseLbl.appendChild(radio);
      baseLbl.appendChild(document.createTextNode("Base"));
      right.appendChild(metric);
      right.appendChild(baseLbl);

      card.appendChild(chk);
      card.appendChild(body);
      card.appendChild(right);
      el.rowPicker.appendChild(card);
    });
  }

  function onToggleRow(eid, wantChecked) {
    el.selectionErrorInline.classList.add("hidden");
    if (wantChecked) {
      if (state.selectedIds.includes(eid)) return;
      if (state.selectedIds.length >= 4) {
        el.selectionErrorInline.textContent =
          "Maximum 4 rows per 1200×675 card (MAX_ROWS_EXCEEDED). Uncheck one row first.";
        el.selectionErrorInline.classList.remove("hidden");
        renderRowPicker(GROUPS_BY_ID.get(state.groupId));
        return;
      }
      state.selectedIds.push(eid);
    } else {
      if (state.selectedIds.length <= 2) {
        el.selectionErrorInline.textContent =
          "Minimum 2 rows required for side-by-side comparison (MIN_ROWS_REQUIRED).";
        el.selectionErrorInline.classList.remove("hidden");
        renderRowPicker(GROUPS_BY_ID.get(state.groupId));
        return;
      }
      state.selectedIds = state.selectedIds.filter((id) => id !== eid);
      if (state.baselineId === eid) {
        state.baselineId = state.selectedIds[0];
      }
    }
    renderAll();
  }

  function renderCatalogResults() {
    const query = el.catalogSearch.value.trim().toLowerCase();
    const statusFilter = el.catalogStatusFilter.value;
    const matches = [];
    for (const entry of DATA.entries) {
      if (statusFilter !== "ALL" && entry.outcome_status !== statusFilter) continue;
      if (query) {
        const hay = `${entry.id} ${entry.title} ${entry.platform} ${entry.primary_unit} ${entry.workload_class} ${entry.outcome_status}`.toLowerCase();
        if (!hay.includes(query)) continue;
      }
      matches.push(entry);
      if (matches.length >= 16) break;
    }

    el.catalogResults.replaceChildren();
    if (matches.length === 0) {
      const empty = document.createElement("p");
      empty.className = "cat-item-meta";
      empty.textContent = "No matching entries across 590 catalog rows.";
      el.catalogResults.appendChild(empty);
      return;
    }
    matches.forEach((entry) => {
      const item = document.createElement("div");
      item.className = "cat-item";
      const info = document.createElement("div");
      info.className = "cat-item-info";
      const title = document.createElement("span");
      title.className = "cat-item-title";
      title.textContent = entry.title;
      const meta = document.createElement("span");
      meta.className = "cat-item-meta";
      const valTxt = entry.primary_metric == null ? "null" : `${entry.primary_metric} ${entry.primary_unit}`;
      meta.textContent = `${entry.id} · ${valTxt} · ${entry.outcome_status}`;
      info.appendChild(title);
      info.appendChild(meta);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-sm";
      btn.textContent = "Test Add";
      btn.addEventListener("click", () => testAddCrossCatalogEntry(entry));
      item.appendChild(info);
      item.appendChild(btn);
      el.catalogResults.appendChild(item);
    });
  }

  function renderProvenanceTable(cmp) {
    el.provTbody.replaceChildren();
    cmp.rows.forEach((row) => {
      const tr = document.createElement("tr");

      const tdEntry = document.createElement("td");
      const strong = document.createElement("strong");
      strong.textContent = row.title;
      const idSpan = document.createElement("span");
      idSpan.className = "prov-id mono";
      idSpan.textContent = row.id;
      tdEntry.appendChild(strong);
      tdEntry.appendChild(idSpan);

      const tdStatus = document.createElement("td");
      const clsTag = document.createElement("span");
      clsTag.className = "tag" + (row.classification === "regression" ? " tag-neg" : "");
      clsTag.textContent = row.classification.toUpperCase();
      tdStatus.appendChild(clsTag);
      if (row.synthetic) {
        tdStatus.appendChild(document.createTextNode(" "));
        const synTag = document.createElement("span");
        synTag.className = "tag tag-syn";
        synTag.textContent = "SYNTHETIC";
        tdStatus.appendChild(synTag);
      }

      const tdVal = document.createElement("td");
      tdVal.className = "num";
      tdVal.textContent = row.value_display;

      const tdDelta = document.createElement("td");
      tdDelta.className = "mono";
      tdDelta.textContent = row.delta_display;

      const tdPower = document.createElement("td");
      tdPower.className = "mono";
      tdPower.textContent = row.power_label;

      const tdCfg = document.createElement("td");
      tdCfg.textContent = row.hardware_software_config;

      const tdSha = document.createElement("td");
      const code = document.createElement("code");
      code.className = "prov-hash";
      code.textContent = row.receipt_sha256 || "N/A";
      const srcLine = document.createElement("span");
      srcLine.className = "prov-id mono";
      srcLine.textContent = row.receipt_source;
      tdSha.appendChild(code);
      tdSha.appendChild(srcLine);

      const tdLim = document.createElement("td");
      const fullCav =
        row.limitations && row.caveats && !row.limitations.includes(row.caveats)
          ? `${row.caveats} | ${row.limitations}`
          : row.limitations || row.caveats || "None recorded.";
      tdLim.textContent = `${fullCav} [CI: ${row.confidence_label}]`;

      tr.append(tdEntry, tdStatus, tdVal, tdDelta, tdPower, tdCfg, tdSha, tdLim);
      el.provTbody.appendChild(tr);
    });
  }

  function renderWarnings(warnings) {
    el.warningsStrip.replaceChildren();
    if (!warnings || warnings.length === 0) {
      el.warningsStrip.classList.add("hidden");
      return;
    }
    el.warningsStrip.classList.remove("hidden");
    warnings.forEach((w) => {
      const div = document.createElement("div");
      div.className = "warn-item";
      const strong = document.createElement("strong");
      strong.textContent = `${w.code}: `;
      div.appendChild(strong);
      div.appendChild(document.createTextNode(w.message));
      el.warningsStrip.appendChild(div);
    });
  }

  function selectGroup(gid) {
    const grp = GROUPS_BY_ID.get(gid);
    if (!grp) return;
    state.groupId = gid;
    state.selectedIds = [...grp.default_entry_ids];
    state.baselineId = grp.default_baseline_id;
    hideRefusal();
    el.selectionErrorInline.classList.add("hidden");
    renderAll();
  }

  function renderAll() {
    const grp = GROUPS_BY_ID.get(state.groupId);
    renderQuickPresets();
    el.groupSelect.value = grp.id;
    el.groupSourcePill.textContent =
      grp.source === "catalog_comparable_group" ? "Catalog Group" : "Curated Subset";
    el.metaUnitDir.textContent = `${grp.unit} · ${grp.higher_is_better ? "Higher is Better ↑" : "Lower is Better ↓"}`;
    el.metaFixed.textContent = grp.fixed_conditions;
    el.metaVarying.textContent = grp.varying_dimension;
    if (grp.short_note) {
      el.metaShortNote.textContent = grp.short_note;
      el.metaShortNote.classList.remove("hidden");
    } else {
      el.metaShortNote.classList.add("hidden");
    }

    renderRowPicker(grp);

    const selectedEntries = state.selectedIds.map((id) => ENTRIES_BY_ID.get(id)).filter(Boolean);
    const result = computeComparison(selectedEntries, grp, state.baselineId);
    if (!result.ok) {
      showRefusal(state.selectedIds.join(", "), result.check.errors);
      return;
    }

    const cmp = result.comparison;
    state.lastComparison = cmp;
    state.lastSvg = renderComparisonSvg(cmp, state.theme);
    state.lastMarkdown = renderMarkdownTable(cmp);

    el.dirBadge.textContent = cmp.direction_label;
    el.dirBadge.className = "pill " + (cmp.higher_is_better ? "pill-mint" : "pill-purple");
    el.synthBadge.classList.toggle("hidden", !cmp.synthetic_present);
    el.axisAuditPill.textContent = `axis_min = 0 · axis_max = ${formatTick(cmp.axis_max)} ${cmp.unit}`;

    renderWarnings(cmp.warnings);
    mountSvg(state.lastSvg);
    renderProvenanceTable(cmp);
    el.mdPreview.value = state.lastMarkdown;
  }

  function svgToBase64DataUrl(svgString) {
    const bytes = new TextEncoder().encode(svgString);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 1) {
      bin += String.fromCharCode(bytes[i]);
    }
    return "data:image/svg+xml;base64," + btoa(bin);
  }

  function downloadDataUrl(href, filename) {
    const a = document.createElement("a");
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function exportSvg() {
    if (!state.lastSvg || !state.lastComparison) return;
    const dataUrl = svgToBase64DataUrl(state.lastSvg);
    const fname = `boylenet-${state.lastComparison.group_id}-1200x675.svg`;
    downloadDataUrl(dataUrl, fname);
    el.exportStatus.textContent = `Exported self-contained SVG (${fname}, ${state.lastSvg.length.toLocaleString("en-US")} bytes).`;
  }

  function rasterizeSvgToPngDataUrl(svgString) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = SVG_WIDTH;
        canvas.height = SVG_HEIGHT;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas 2D context unavailable."));
          return;
        }
        ctx.drawImage(img, 0, 0, SVG_WIDTH, SVG_HEIGHT);
        try {
          resolve(canvas.toDataURL("image/png"));
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error("Failed to decode self-contained SVG onto canvas."));
      img.src = svgToBase64DataUrl(svgString);
    });
  }

  async function exportPng() {
    if (!state.lastSvg || !state.lastComparison) return;
    el.exportStatus.textContent = "Rasterizing 1200×675 PNG via CSP-safe <canvas>...";
    try {
      const pngUrl = await rasterizeSvgToPngDataUrl(state.lastSvg);
      const fname = `boylenet-${state.lastComparison.group_id}-1200x675.png`;
      downloadDataUrl(pngUrl, fname);
      el.exportStatus.textContent = `Exported PNG 1200×675 (${fname}, ${Math.round((pngUrl.length * 3) / 4 / 1024)} KB).`;
    } catch (err) {
      el.exportStatus.textContent = `PNG export failed: ${err.message}`;
    }
  }

  async function copyMarkdown() {
    if (!state.lastMarkdown) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(state.lastMarkdown);
        el.exportStatus.textContent = `Copied Publication Markdown (${state.lastMarkdown.length.toLocaleString("en-US")} chars, full receipt SHA-256 footnotes).`;
        return;
      }
    } catch (_err) {
      // Fallback below under file:// or restricted permissions
    }
    el.mdPreview.focus();
    el.mdPreview.select();
    el.exportStatus.textContent = `Markdown selected in preview (${state.lastMarkdown.length.toLocaleString("en-US")} chars) — press Ctrl/Cmd+C if clipboard permission is restricted.`;
  }

  function toggleTheme() {
    state.theme = state.theme === "dark" ? "light" : "dark";
    el.html.setAttribute("data-theme", state.theme);
    try { window.localStorage.setItem("boylenet-labs-theme", state.theme); } catch (_err) { /* ignore */ }
    el.themeToggle.textContent = state.theme === "dark" ? "Light Mode" : "Dark Mode";
    renderAll();
  }

  function bindEvents() {
    el.groupSelect.addEventListener("change", () => selectGroup(el.groupSelect.value));
    el.themeToggle.addEventListener("click", toggleTheme);
    el.btnReset.addEventListener("click", () => selectGroup(DATA.groups[0].id));
    el.btnDismissRefusal.addEventListener("click", hideRefusal);
    el.btnExportSvg.addEventListener("click", exportSvg);
    el.btnExportPng.addEventListener("click", exportPng);
    el.btnCopyMd.addEventListener("click", copyMarkdown);
    el.btnCopyMd2.addEventListener("click", copyMarkdown);
    el.catalogSearch.addEventListener("input", renderCatalogResults);
    el.catalogStatusFilter.addEventListener("change", renderCatalogResults);

    el.btnTestUnit.addEventListener("click", () => {
      const target =
        state.lastComparison && state.lastComparison.unit === "ms"
          ? ENTRIES_BY_ID.get("p0a-e2e-pf-t4-s8192-a_sdpa_eff")
          : ENTRIES_BY_ID.get("onednn347-bdw2690v4-ic8192");
      if (target) testAddCrossCatalogEntry(target);
    });
    el.btnTestSynth.addEventListener("click", () => {
      const target =
        state.lastComparison && state.lastComparison.synthetic_present
          ? ENTRIES_BY_ID.get("p0a-e2e-pf-t4-s8192-a_sdpa_eff")
          : ENTRIES_BY_ID.get("fab-gpu-arm3_disagg_tcp_fp16-fp16-s2048");
      if (target) testAddCrossCatalogEntry(target);
    });
    el.btnTestMethod.addEventListener("click", () => {
      const target =
        state.groupId === "exl3-2080ti-serving-c8"
          ? ENTRIES_BY_ID.get("p0a-e2e-pf-t4-s8192-a_sdpa_eff")
          : ENTRIES_BY_ID.get("p1a-exl3-2080ti-upstream_master_4a6d9e2-c8");
      if (target) testAddCrossCatalogEntry(target);
    });
    el.btnTestNull.addEventListener("click", () => {
      const target = ENTRIES_BY_ID.get("p0a-e2e-pf-2080ti-s16384-a_sdpa");
      if (target) testAddCrossCatalogEntry(target);
    });
  }

  function init() {
    try {
      const saved = window.localStorage.getItem("boylenet-labs-theme");
      if (saved === "light" || saved === "dark") {
        state.theme = saved;
        el.html.setAttribute("data-theme", state.theme);
        if (el.themeToggle) el.themeToggle.textContent = state.theme === "dark" ? "Light Mode" : "Dark Mode";
      }
    } catch (_err) { /* ignore */ }
    const c = DATA.counts;
    el.hdrCounts.textContent = `${c.total_entries} entries · ${c.receipts} receipts · ${c.non_positive} non-positive`;
    el.catalogShaShort.textContent = `validated_catalog.json (${DATA.source_sha256.slice(0, 12)}…)`;
    el.footerSha.textContent = `Catalog SHA-256: ${DATA.source_sha256}`;
    renderGroupSelect();
    bindEvents();
    renderCatalogResults();
    renderAll();
  }

  init();
})();
