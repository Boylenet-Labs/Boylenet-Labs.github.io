/* Shared Unified Evidence Drawer V2.1 — Boylenet Labs
 * Strictly zero-origin magnitude bar charts, separate zoomed dot plot for trial spread,
 * plain-English hierarchy, mobile compact action disclosure, zero CDN, safe DOM APIs.
 */
(function (global) {
  "use strict";

  var SVG_NS = "http://www.w3.org/2000/svg";
  var HUMAN_STATUS = {
    MEASURED: "Measured",
    SYNTHETIC_TRANSPORT: "Synthetic Transport",
    NEGATIVE_RESULT: "Negative Result",
    SKIPPED_VRAM_SPILL: "Skipped (VRAM Guard)",
    INCONCLUSIVE: "Inconclusive"
  };

  var READABLE_TITLES = {
    "triad-3node-sync-embed-mean": "Three-node synchronized embedding throughput",
    "triad-1node-sync-embed-mean": "Single-node synchronized embedding baseline",
    "triad-3node-sync-embed-t1": "Three-node embedding throughput (Trial 1)",
    "triad-3node-sync-embed-t2": "Three-node embedding throughput (Trial 2)",
    "triad-3node-sync-embed-t3": "Three-node embedding throughput (Trial 3)",
    "mp-phys-v2-4-nobackup-v2_agg": "USB-C + Ethernet multipath (v2_agg, no-backup)",
    "mp-phys-v2-0-nobackup-default": "Stock MPTCP default baseline (no-backup)",
    "mp-phys-aa-3-usbc_blest": "USB-C + Ethernet v1 reverse-direction stall (regression)",
    "onednn347-bdw2690v4-ic8192": "Broadwell Xeon E5-2690 v4 AVX2 inner-product",
    "onednn347-bdw2699v4-ic8192": "Broadwell Xeon E5-2699 v4 AVX2 inner-product"
  };

  var POWER_LABELS = {
    RAPL_pkg: "Intel RAPL package power (not AC wall meter)",
    RAPL_psys: "Intel RAPL platform power (not AC wall meter)",
    RAPL_pkg_psys: "Intel RAPL package/platform power (not AC wall meter)",
    NVML: "NVIDIA NVML GPU board power (excludes host CPU/DRAM/PSU)",
    NVML_board: "NVIDIA NVML GPU board power (excludes host CPU/DRAM/PSU)"
  };

  var state = {
    entriesById: new Map(),
    localBasePrefix: "./",
    explorerHref: "./explorer/index.html",
    activeEntry: null,
    lastFocused: null,
    mounted: false,
    onOpenChange: null,
    dom: {}
  };

  function el(tag, className, text, attrs) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, String(attrs[k]));
      });
    }
    return node;
  }

  function svgEl(tag, attrs, text) {
    var node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, String(attrs[k]));
      });
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clearNode(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function humanStatus(tag) {
    return HUMAN_STATUS[tag] || String(tag || "Unknown");
  }

  function displayUnit(unit) {
    return unit === "sent/s" ? "sentences/s" : String(unit || "");
  }

  function readableTitle(entry) {
    if (!entry) return "";
    if (READABLE_TITLES[entry.id]) return READABLE_TITLES[entry.id];
    if (entry.readable_title) return entry.readable_title;
    return String(entry.title || entry.id || "");
  }

  function powerPlainLabel(basis) {
    if (!basis || basis === "N/A" || basis === "none") return "No power sensor attached (N/A)";
    if (POWER_LABELS[basis]) return POWER_LABELS[basis];
    if (String(basis).toUpperCase().indexOf("RAPL") !== -1) {
      return "Intel RAPL package/platform power (not AC wall meter)";
    }
    if (String(basis).toUpperCase().indexOf("NVML") !== -1) {
      return "NVIDIA NVML GPU board power (excludes host CPU/DRAM/PSU)";
    }
    return String(basis);
  }

  function fmtExact(val, unit) {
    if (typeof val !== "number" || !Number.isFinite(val)) return "Unavailable";
    if (unit === "sent/s") return val.toFixed(2);
    if (unit === "Gbps") return val.toFixed(3);
    return Number.isInteger(val) ? String(val) : String(val);
  }

  function fmtSpeedup(entry) {
    var v = entry.speedup_or_delta;
    if (typeof v !== "number" || !Number.isFinite(v)) return "—";
    var kind = (entry.meta && entry.meta.comparison_kind) || "";
    if (kind.indexOf("pct") !== -1) {
      return (v > 0 ? "+" : "") + v.toFixed(2) + "%";
    }
    var base = v.toFixed(v >= 10 ? 2 : 3) + "×";
    var eff = (entry.meta && entry.meta.embed_efficiency_pct_of_3x) || entry.scaling_efficiency_pct;
    if (typeof eff === "number" && Number.isFinite(eff)) {
      return base + " scaling (" + eff.toFixed(2) + "% of ideal)";
    }
    return base;
  }

  function niceAxisMax(rawMax) {
    var m = Math.max(rawMax, 0.0001);
    var exp = Math.floor(Math.log10(m));
    var base = Math.pow(10, exp);
    var frac = m / base;
    var nice;
    if (frac <= 1) nice = 1;
    else if (frac <= 2) nice = 2;
    else if (frac <= 4) nice = 4;
    else if (frac <= 5) nice = 5;
    else if (frac <= 8) nice = 8;
    else nice = 10;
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

  function shortHash(h) {
    if (!h || h.length < 20) return h || "Unavailable";
    return h.slice(0, 8) + "…" + h.slice(-7);
  }

  function friendlyTrialLabel(raw, idx) {
    var s = String(raw || "");
    var m = s.match(/(\d+)/);
    if (s.toLowerCase().indexOf("trial") !== -1 && m) return "Trial " + m[1];
    return s || ("Trial " + (idx + 1));
  }

  function copyText(text, btn, origLabel) {
    var done = function () {
      if (btn) {
        btn.textContent = "Copied!";
        setTimeout(function () { btn.textContent = origLabel; }, 1600);
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(done);
    } else {
      var ta = el("textarea", null, text);
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch (_err) { /* ignore */ }
      document.body.removeChild(ta);
      done();
    }
  }

  function syncUrlEvidence(entryId) {
    try {
      var url = new URL(window.location.href);
      if (entryId) {
        url.searchParams.set("evidence", entryId);
      } else {
        url.searchParams.delete("evidence");
      }
      window.history.replaceState({}, "", url.toString());
    } catch (_err) { /* ignore */ }
  }

  function permalinkFor(entryId) {
    try {
      var u = new URL(window.location.href);
      u.searchParams.set("evidence", entryId);
      return u.toString();
    } catch (_err) {
      return "?evidence=" + encodeURIComponent(entryId);
    }
  }

  function mount() {
    if (state.mounted) return;
    state.mounted = true;

    var backdrop = el("div", "ev-backdrop", null, { id: "ev-backdrop", hidden: "" });
    var drawer = el("aside", "ev-drawer", null, {
      id: "ev-drawer",
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "ev-title",
      hidden: ""
    });

    var header = el("div", "ev-header");
    var headerText = el("div", "ev-header-text");
    var badgeRow = el("div", "ev-badge-row");
    var kindBadge = el("span", "ev-badge ev-badge-mint", "Measured", { id: "ev-kind" });
    var statusBadge = el("span", "ev-badge ev-badge-purple", "Measured", { id: "ev-status" });
    var reproBadge = el("span", "ev-badge", "Reproducible", { id: "ev-repro-status" });
    var confBadge = el("span", "ev-badge", "Evidence", { id: "ev-confidence" });
    badgeRow.appendChild(kindBadge);
    badgeRow.appendChild(statusBadge);
    badgeRow.appendChild(reproBadge);
    badgeRow.appendChild(confBadge);
    var titleEl = el("h2", "ev-title", "Evidence Summary", { id: "ev-title" });
    var subEl = el("p", "ev-subtitle", "", { id: "ev-id" });
    headerText.appendChild(badgeRow);
    headerText.appendChild(titleEl);
    headerText.appendChild(subEl);
    var closeBtn = el("button", "ev-close-btn", "Close ✕", {
      type: "button",
      id: "ev-close",
      "aria-label": "Close evidence drawer"
    });
    header.appendChild(headerText);
    header.appendChild(closeBtn);

    var body = el("div", "ev-body");

    // V2.1 Hero Result Headline (largest & clearest above everything else!)
    var heroBox = el("div", "ev-hero-result");
    var heroMain = el("div", "ev-hero-primary", "—", { id: "ev-hero-primary" });
    var heroSub = el("div", "ev-hero-scaling", "—", { id: "ev-hero-scaling" });
    var heroPower = el("div", "ev-hero-power", "", { id: "ev-hero-power" });
    heroBox.appendChild(heroMain);
    heroBox.appendChild(heroSub);
    heroBox.appendChild(heroPower);

    // Zero-origin magnitude bar chart RIGHT BELOW headline!
    var magCard = el("div", "ev-runs-card", null, { id: "ev-mag-card" });
    var magHead = el("div", "ev-runs-head");
    magHead.appendChild(el("span", "ev-runs-title", "Comparison Magnitude (Zero-Origin Bar Chart)"));
    var dirBadge = el("span", "ev-badge ev-badge-mint", "Higher is better", { id: "ev-dir-badge" });
    magHead.appendChild(dirBadge);
    var magSvgWrap = el("div", null, null, { id: "ev-mag-svg-wrap" });
    magCard.appendChild(magHead);
    magCard.appendChild(magSvgWrap);

    // Compact secondary summary grid (Baseline, Range, Sample Size, Date)
    var kpiGrid = el("div", "ev-kpi-grid ev-kpi-grid-4");
    var makeKpi = function (label, id) {
      var box = el("div", "ev-kpi");
      box.appendChild(el("span", "ev-kpi-label", label));
      var val = el("strong", "ev-kpi-val", "—", { id: id });
      box.appendChild(val);
      kpiGrid.appendChild(box);
      return val;
    };
    var kBaseline = makeKpi("Baseline", "ev-baseline");
    var kRange = makeKpi("Observed Range", "ev-range");
    var kN = makeKpi("Trials / Sample Size", "ev-n");
    var kDate = makeKpi("Date (UTC)", "ev-date");

    var limBox = el("div", "ev-limitation-box", null, { id: "ev-lim-box" });

    // Action Bar (desktop shows all cleanly; mobile collapses secondary actions into "More actions" disclosure!)
    var actions = el("div", "ev-actions", null, { id: "ev-actions-bar" });
    var btnLink = el("button", "ev-action-btn ev-action-primary", "Copy link", { type: "button", id: "ev-copy-link" });
    var btnRaw = el("button", "ev-action-btn", "View raw data", { type: "button", id: "ev-view-raw" });

    var moreWrap = el("details", "ev-more-actions", null, { id: "ev-more-actions" });
    moreWrap.appendChild(el("summary", "ev-action-btn ev-more-summary", "More actions ▾"));
    var morePanel = el("div", "ev-more-panel");
    var btnCite = el("button", "ev-action-btn", "Copy citation", { type: "button", id: "ev-copy-cite" });
    var btnBib = el("button", "ev-action-btn", "Copy BibTeX", { type: "button", id: "ev-copy-bibtex" });
    var btnRepro = el("button", "ev-action-btn", "Copy reproduction command", { type: "button", id: "ev-copy-repro" });
    var aGh = el("a", "ev-action-btn", "Open in GitHub ↗", {
      id: "ev-gh-link",
      href: "#",
      target: "_blank",
      rel: "noopener noreferrer"
    });
    var aPerma = el("a", "ev-action-btn", "Stable permalink", {
      id: "ev-permalink",
      href: "#"
    });
    morePanel.appendChild(btnCite);
    morePanel.appendChild(btnBib);
    morePanel.appendChild(btnRepro);
    morePanel.appendChild(aGh);
    morePanel.appendChild(aPerma);
    moreWrap.appendChild(morePanel);

    actions.appendChild(btnLink);
    actions.appendChild(btnRaw);
    actions.appendChild(moreWrap);

    // Separate Zoomed Trial Variation DOT PLOT (NEVER truncated bar chart!)
    var runsCard = el("div", "ev-runs-card", null, { id: "ev-runs-card" });
    var runsHead = el("div", "ev-runs-head");
    runsHead.appendChild(el("span", "ev-runs-title", "Zoomed trial variation (dot plot — non-zero axis)"));
    var uncBadge = el("span", "ev-badge ev-badge-orange", "UNAVAILABLE", { id: "ev-unc-tag" });
    runsHead.appendChild(uncBadge);
    var runsSvgWrap = el("div", null, null, { id: "ev-runs-svg-wrap" });
    var uncPlain = el("p", "ev-uncertainty", "", { id: "ev-unc-plain" });
    runsCard.appendChild(runsHead);
    runsCard.appendChild(runsSvgWrap);
    runsCard.appendChild(uncPlain);

    // Expandable accordions preserving all 12 provenance fields
    var makeAccordion = function (title, id, isOpen) {
      var d = el("details", "ev-accordion", null, { id: id });
      if (isOpen) d.setAttribute("open", "");
      d.appendChild(el("summary", null, title));
      var inner = el("div", "ev-acc-body");
      d.appendChild(inner);
      return { details: d, body: inner };
    };
    var accTrials = makeAccordion("Individual Trial Data", "ev-acc-trials", false);
    var accCalc = makeAccordion("Calculation & Formula", "ev-acc-calc", false);
    var accHw = makeAccordion("Hardware, Software & Power Telemetry", "ev-acc-hw", false);
    var accRaw = makeAccordion("Raw JSON Field Path & Snippet", "ev-acc-raw", false);
    var accInt = makeAccordion("Source Integrity (Hash & Pinned Commit)", "ev-acc-integrity", false);

    body.appendChild(heroBox);
    body.appendChild(magCard);
    body.appendChild(kpiGrid);
    body.appendChild(limBox);
    body.appendChild(actions);
    body.appendChild(runsCard);
    body.appendChild(accTrials.details);
    body.appendChild(accCalc.details);
    body.appendChild(accHw.details);
    body.appendChild(accRaw.details);
    body.appendChild(accInt.details);

    drawer.appendChild(header);
    drawer.appendChild(body);
    document.body.appendChild(backdrop);
    document.body.appendChild(drawer);

    state.dom = {
      backdrop: backdrop,
      drawer: drawer,
      closeBtn: closeBtn,
      kindBadge: kindBadge,
      statusBadge: statusBadge,
      reproBadge: reproBadge,
      confBadge: confBadge,
      titleEl: titleEl,
      subEl: subEl,
      heroMain: heroMain,
      heroSub: heroSub,
      heroPower: heroPower,
      dirBadge: dirBadge,
      magCard: magCard,
      magSvgWrap: magSvgWrap,
      kBaseline: kBaseline,
      kRange: kRange,
      kN: kN,
      kDate: kDate,
      limBox: limBox,
      btnLink: btnLink,
      btnCite: btnCite,
      btnBib: btnBib,
      btnRaw: btnRaw,
      aGh: aGh,
      aPerma: aPerma,
      btnRepro: btnRepro,
      moreWrap: moreWrap,
      runsCard: runsCard,
      uncBadge: uncBadge,
      runsSvgWrap: runsSvgWrap,
      uncPlain: uncPlain,
      accTrials: accTrials,
      accCalc: accCalc,
      accHw: accHw,
      accRaw: accRaw,
      accInt: accInt
    };

    closeBtn.addEventListener("click", close);
    backdrop.addEventListener("click", close);
    btnLink.addEventListener("click", function () {
      if (!state.activeEntry) return;
      copyText(permalinkFor(state.activeEntry.id), btnLink, "Copy link");
    });
    btnCite.addEventListener("click", function () {
      var e = state.activeEntry;
      if (!e) return;
      var cite =
        "Boylenet Labs (" + (e.measurement_date || "2026") + "). " +
        readableTitle(e) + " [" + e.id + "]: " + fmtExact(e.primary_metric, e.primary_unit) + " " + displayUnit(e.primary_unit) +
        ". Commit " + e.pinned_commit + ", SHA-256 " + e.receipt_sha256 +
        ". " + e.github_blob_url;
      copyText(cite, btnCite, "Copy citation");
    });
    btnBib.addEventListener("click", function () {
      var e = state.activeEntry;
      if (!e) return;
      var key = "boylenet_" + String(e.id || "result").replace(/[^a-zA-Z0-9]+/g, "_");
      var yr = String(e.measurement_date || "2026").slice(0, 4);
      var bib =
        "@misc{" + key + ",\n" +
        "  author = {Boyle, Matthew and Boylenet Labs},\n" +
        "  title = {" + readableTitle(e) + " (" + fmtExact(e.primary_metric, e.primary_unit) + " " + displayUnit(e.primary_unit) + ")},\n" +
        "  year = {" + yr + "},\n" +
        "  howpublished = {\\url{" + e.github_blob_url + "}},\n" +
        "  note = {Pinned commit " + e.pinned_commit + "; source SHA-256 " + e.receipt_sha256 + "; DOI pending Zenodo mint}\n" +
        "}";
      copyText(bib, btnBib, "Copy BibTeX");
    });
    btnRaw.addEventListener("click", function () {
      state.dom.accRaw.details.setAttribute("open", "");
      state.dom.accRaw.details.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
    btnRepro.addEventListener("click", function () {
      var e = state.activeEntry;
      if (!e || !e.repro_command || e.repro_command === "UNAVAILABLE") return;
      copyText(e.repro_command, btnRepro, "Copy reproduction command");
    });

    window.addEventListener("resize", function () {
      if (!state.dom.moreWrap) return;
      if (window.innerWidth > 640) state.dom.moreWrap.setAttribute("open", "");
      else if (state.dom.drawer.hidden) state.dom.moreWrap.removeAttribute("open");
    });

    document.addEventListener("keydown", function (ev) {
      if (state.dom.drawer.hidden) return;
      if (ev.key === "Escape") {
        ev.preventDefault();
        close();
        return;
      }
      if (ev.key === "Tab") {
        var focusable = Array.prototype.slice.call(
          state.dom.drawer.querySelectorAll(
            'button:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])'
          )
        ).filter(function (n) { return n.offsetParent !== null; });
        if (!focusable.length) return;
        var first = focusable[0];
        var last = focusable[focusable.length - 1];
        if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    });
  }

  function renderZeroOriginBarChart(entry) {
    var wrap = state.dom.magSvgWrap;
    clearNode(wrap);
    var rows = [];
    var hasBase = typeof entry.baseline_metric === "number" && Number.isFinite(entry.baseline_metric) && entry.baseline_metric >= 0;
    var hasPrim = typeof entry.primary_metric === "number" && Number.isFinite(entry.primary_metric) && entry.primary_metric >= 0;
    var isSynthetic = entry.status_tag === "SYNTHETIC_TRANSPORT";
    var unitLbl = displayUnit(entry.primary_unit);

    if (!hasPrim && !hasBase) {
      state.dom.magCard.hidden = true;
      return;
    }
    state.dom.magCard.hidden = false;

    if (hasBase) {
      rows.push({
        label: "Baseline",
        value: entry.baseline_metric,
        fill: "var(--ev-purple)",
        role: "baseline",
        dashed: false
      });
    }
    if (hasPrim) {
      rows.push({
        label: entry.kind === "derived" && Array.isArray(entry.trials) && entry.trials.length > 1
          ? "Mean (" + entry.trials.length + " trials)"
          : "Result",
        value: entry.primary_metric,
        fill: entry.status_tag === "NEGATIVE_RESULT"
          ? "var(--ev-orange)"
          : (entry.status_tag === "INCONCLUSIVE" || entry.status_tag === "SKIPPED_VRAM_SPILL"
            ? "var(--ev-muted)"
            : "var(--ev-mint)"),
        role: entry.status_tag === "NEGATIVE_RESULT" ? "regression" : "primary",
        dashed: isSynthetic
      });
    }

    var rawMax = Math.max.apply(null, rows.map(function (r) { return r.value; }));
    var axisMax = niceAxisMax(rawMax * 1.04);
    var ticks = niceTicks(axisMax);

    var left = 104;
    var plotW = 346;
    var rightX = left + plotW + 14;
    var top = 22;
    var rowH = 38;
    var height = top + rows.length * rowH + 34;
    var xOf = function (v) { return left + (v / axisMax) * plotW; };

    var svg = svgEl("svg", {
      viewBox: "0 0 640 " + height,
      class: "ev-runs-svg ev-zero-bar-svg",
      role: "img",
      "data-chart-type": "bar",
      "data-axis-min": "0",
      "data-axis-max": String(axisMax),
      "data-direction": entry.higher_is_better === false ? "lower-is-better" : "higher-is-better",
      "aria-label": "Zero-origin bar chart comparing " + rows.map(function (r) {
        return r.label + " " + fmtExact(r.value, entry.primary_unit) + " " + unitLbl;
      }).join(" vs ")
    });

    ticks.forEach(function (tick) {
      var tx = xOf(tick);
      svg.appendChild(svgEl("line", {
        x1: tx, y1: top - 6, x2: tx, y2: height - 26,
        stroke: tick === 0 ? "var(--ev-ink)" : "var(--ev-chart-grid)",
        "stroke-width": tick === 0 ? 1.5 : 1,
        "stroke-dasharray": tick === 0 ? "" : "3 3"
      }));
      svg.appendChild(svgEl("text", {
        x: tx, y: height - 9, "text-anchor": "middle",
        fill: "var(--ev-muted)", "font-size": 10.5,
        "font-family": "ui-monospace, monospace"
      }, fmtTick(tick, axisMax)));
    });

    rows.forEach(function (r, idx) {
      var y = top + idx * rowH;
      var bw = Math.max(2, (r.value / axisMax) * plotW);
      svg.appendChild(svgEl("text", {
        x: left - 10, y: y + 19, "text-anchor": "end",
        fill: "var(--ev-ink)", "font-size": 11.5, "font-weight": 700
      }, r.label));
      var rectAttrs = {
        x: left,
        y: y + 4,
        width: bw.toFixed(2),
        height: 22,
        rx: 4,
        fill: r.dashed ? "transparent" : r.fill,
        stroke: r.fill,
        "stroke-width": r.dashed ? 2 : 0,
        "stroke-dasharray": r.dashed ? "5 3" : "",
        "data-bar-role": r.role,
        "data-bar-value": String(r.value),
        "data-bar-x": String(left)
      };
      svg.appendChild(svgEl("rect", rectAttrs));
      svg.appendChild(svgEl("text", {
        x: rightX, y: y + 19,
        fill: "var(--ev-ink)", "font-size": 11.5, "font-weight": 700,
        "font-family": "ui-monospace, monospace"
      }, fmtExact(r.value, entry.primary_unit) + " " + unitLbl));
    });

    wrap.appendChild(svg);
  }

  function renderZoomedTrialDotPlot(entry) {
    var wrap = state.dom.runsSvgWrap;
    clearNode(wrap);
    var trials = Array.isArray(entry.trials) ? entry.trials : [];
    if (trials.length < 2) {
      state.dom.runsCard.hidden = false;
      wrap.appendChild(
        el(
          "p",
          "ev-uncertainty ev-mono",
          trials.length === 1
            ? "Single measurement recorded (no multi-trial spread dot plot applicable)."
            : "No per-trial array extracted from source dataset (see Raw JSON snippet below)."
        )
      );
      return;
    }

    var vals = trials.map(function (t) { return Number(t.value); }).filter(Number.isFinite);
    if (typeof entry.primary_metric === "number" && Number.isFinite(entry.primary_metric)) {
      vals.push(entry.primary_metric);
    }
    var minV = Math.min.apply(null, vals);
    var maxV = Math.max.apply(null, vals);
    var span = Math.max(maxV - minV, maxV * 0.02, 1);
    var lo = Math.floor((minV - span * 0.25) / 5) * 5;
    var hi = Math.ceil((maxV + span * 0.25) / 5) * 5;
    if (hi <= lo) hi = lo + 10;
    lo = Math.max(0, lo);

    var left = 86;
    var plotW = 374;
    var valColX = left + plotW + 18;
    var rowH = 30;
    var top = 28;
    var height = top + trials.length * rowH + 28;
    var xOf = function (v) { return left + ((v - lo) / (hi - lo)) * plotW; };
    var unitLbl = displayUnit(entry.primary_unit);

    var svg = svgEl("svg", {
      viewBox: "0 0 620 " + height,
      class: "ev-runs-svg ev-dot-plot-svg",
      role: "img",
      "data-chart-type": "dot-plot",
      "data-axis-min": String(lo),
      "data-axis-max": String(hi),
      "aria-label": "Zoomed dot plot showing trial variation (non-zero axis from " + lo + " to " + hi + ") for " + readableTitle(entry)
    });

    svg.appendChild(svgEl("line", {
      x1: left + plotW + 6, y1: top - 8, x2: left + plotW + 6, y2: height - 22,
      stroke: "var(--ev-chart-grid)", "stroke-width": 1
    }));

    [lo, (lo + hi) / 2, hi].forEach(function (tick) {
      var tx = xOf(tick);
      svg.appendChild(svgEl("line", {
        x1: tx, y1: top - 6, x2: tx, y2: height - 22,
        stroke: "var(--ev-chart-grid)", "stroke-dasharray": "3 3"
      }));
      svg.appendChild(svgEl("text", {
        x: tx, y: height - 7, "text-anchor": "middle",
        fill: "var(--ev-muted)", "font-size": 10.5,
        "font-family": "ui-monospace, monospace"
      }, tick.toFixed(0)));
    });

    if (typeof entry.primary_metric === "number" && Number.isFinite(entry.primary_metric)) {
      var mx = xOf(entry.primary_metric);
      svg.appendChild(svgEl("line", {
        x1: mx, y1: top - 8, x2: mx, y2: height - 22,
        stroke: "var(--ev-orange)", "stroke-width": 2, "stroke-dasharray": "4 3"
      }));
      svg.appendChild(svgEl("text", {
        x: mx, y: top - 12, "text-anchor": "middle",
        fill: "var(--ev-orange)", "font-size": 10, "font-weight": 700,
        "font-family": "ui-monospace, monospace"
      }, "Mean " + fmtExact(entry.primary_metric, entry.primary_unit)));
    }

    // Pure DOT PLOT (horizontal thin guide track + dots, ZERO bars!)
    trials.forEach(function (t, i) {
      var y = top + i * rowH;
      var v = Number(t.value);
      var x = xOf(v);
      svg.appendChild(svgEl("text", {
        x: left - 10, y: y + 17, "text-anchor": "end",
        fill: "var(--ev-ink)", "font-size": 11, "font-weight": 600
      }, friendlyTrialLabel(t.trial, i)));
      svg.appendChild(svgEl("line", {
        x1: left, y1: y + 13, x2: left + plotW, y2: y + 13,
        stroke: "var(--ev-chart-grid)", "stroke-width": 2
      }));
      svg.appendChild(svgEl("circle", {
        cx: x, cy: y + 13, r: 6,
        fill: "var(--ev-mint)", stroke: "var(--ev-ink)", "stroke-width": 1.5
      }));
      svg.appendChild(svgEl("text", {
        x: valColX, y: y + 17,
        fill: "var(--ev-ink)", "font-size": 11, "font-weight": 700,
        "font-family": "ui-monospace, monospace"
      }, fmtExact(v, t.unit || entry.primary_unit) + " " + displayUnit(t.unit || entry.primary_unit)));
    });

    wrap.appendChild(svg);
  }

  function addDlRow(dl, label, contentNodeOrText, mono) {
    dl.appendChild(el("dt", null, label));
    var dd = el("dd", mono ? "ev-mono ev-break" : null);
    if (typeof contentNodeOrText === "string") {
      dd.textContent = contentNodeOrText;
    } else {
      dd.appendChild(contentNodeOrText);
    }
    dl.appendChild(dd);
  }

  function open(metricId, triggerEl) {
    mount();
    var entry = state.entriesById.get(metricId);
    if (!entry) return false;
    state.activeEntry = entry;
    state.lastFocused = triggerEl || document.activeElement;
    if (state.dom.moreWrap) {
      if (window.innerWidth > 640) state.dom.moreWrap.setAttribute("open", "");
      else state.dom.moreWrap.removeAttribute("open");
    }

    // Badges (Reproducibility + Evidence/Confidence + Kind + Outcome)
    var isDerived = entry.kind === "derived";
    state.dom.kindBadge.textContent = isDerived ? "Derived from measured data" : "Measured";
    state.dom.kindBadge.className = "ev-badge " + (isDerived ? "ev-badge-orange" : "ev-badge-mint");
    state.dom.statusBadge.textContent = humanStatus(entry.status_tag);
    state.dom.statusBadge.className = "ev-badge " + (
      entry.status_tag === "NEGATIVE_RESULT" ? "ev-badge-orange"
      : entry.status_tag === "SYNTHETIC_TRANSPORT" || entry.status_tag === "SKIPPED_VRAM_SPILL" ? "ev-badge-purple"
      : "ev-badge-mint"
    );
    var hasRepro = entry.repro_command && entry.repro_command !== "UNAVAILABLE";
    state.dom.reproBadge.textContent = entry.repro_tier || entry.repro_status || "Evidence-Verifiable";
    var uncStr = entry.uncertainty || "UNAVAILABLE";
    state.dom.confBadge.textContent = entry.confidence_label || (
      uncStr.indexOf("UNAVAILABLE") !== -1 ? "No CI reported" : "Uncertainty reported"
    );

    state.dom.titleEl.textContent = readableTitle(entry);
    state.dom.subEl.textContent = entry.id;

    // Hero primary + scaling + plain-English power line
    var unitLbl = displayUnit(entry.primary_unit);
    state.dom.heroMain.textContent = entry.primary_metric !== null && entry.primary_metric !== undefined
      ? fmtExact(entry.primary_metric, entry.primary_unit) + " " + unitLbl
      : "Unavailable (" + unitLbl + ")";
    state.dom.heroSub.textContent = fmtSpeedup(entry) !== "—"
      ? fmtSpeedup(entry)
      : (entry.baseline_metric !== null && entry.baseline_metric !== undefined ? "vs " + fmtExact(entry.baseline_metric, entry.primary_unit) + " " + unitLbl : "Single summary measurement");
    state.dom.heroPower.textContent = "Power: " + powerPlainLabel(entry.power_basis);

    state.dom.dirBadge.textContent = entry.higher_is_better === false ? "Lower is better" : "Higher is better";
    renderZeroOriginBarChart(entry);

    // Compact summary grid
    state.dom.kBaseline.textContent = entry.baseline_metric !== null && entry.baseline_metric !== undefined
      ? fmtExact(entry.baseline_metric, entry.primary_unit) + " " + unitLbl
      : "Unavailable";
    state.dom.kRange.textContent = entry.observed_range
      ? String(entry.observed_range).replace("sent/s", "sentences/s")
      : "Unavailable";
    state.dom.kN.textContent = entry.sample_count !== null && entry.sample_count !== undefined && entry.sample_count !== "UNAVAILABLE"
      ? (typeof entry.sample_count === "number" ? entry.sample_count + (entry.sample_count === 1 ? " trial" : " short-window trials") : String(entry.sample_count))
      : "Unavailable";
    state.dom.kDate.textContent = entry.measurement_date || "Unavailable";

    clearNode(state.dom.limBox);
    state.dom.limBox.appendChild(el("strong", null, "Key Limitations: "));
    state.dom.limBox.appendChild(document.createTextNode(entry.key_limitation_short || entry.limitations || entry.caveats || "None recorded."));

    // Action bar
    state.dom.aGh.href = entry.github_blob_url || "#";
    state.dom.aPerma.href = permalinkFor(entry.id);
    state.dom.btnRepro.disabled = !hasRepro;
    state.dom.btnRepro.textContent = hasRepro ? "Copy reproduction command" : "Reproduction command unavailable";

    // Plain-English uncertainty + Zoomed dot plot (never truncated bars!)
    state.dom.uncBadge.textContent = uncStr.indexOf("UNAVAILABLE") !== -1 ? "No 95% CI" : "CI Reported";
    var plainUnc;
    if (entry.id === "triad-3node-sync-embed-mean") {
      plainUnc = "3 short 32 s runs; no 95% confidence interval reported. Observed range: 685.79–722.65 sentences/s (stdev 20.58).";
    } else if (entry.uncertainty_plain) {
      plainUnc = String(entry.uncertainty_plain).replace("sent/s", "sentences/s");
    } else {
      plainUnc = uncStr;
    }
    state.dom.uncPlain.textContent = plainUnc;
    renderZoomedTrialDotPlot(entry);

    // Accordion 1: Individual trials
    clearNode(state.dom.accTrials.body);
    if (Array.isArray(entry.trials) && entry.trials.length) {
      var ul = el("ul", "ev-trial-list");
      entry.trials.forEach(function (t, i) {
        var li = el("li", "ev-trial-item");
        li.appendChild(el("strong", "ev-mono", friendlyTrialLabel(t.trial, i) + ": " + fmtExact(t.value, t.unit || entry.primary_unit) + " " + displayUnit(t.unit || entry.primary_unit)));
        var parts = [];
        if (t.order) parts.push("order=" + t.order);
        if (t.nodes) parts.push("A:" + t.nodes.node_a + " + B:" + t.nodes.node_b + " + C:" + t.nodes.node_c);
        if (t.rapl_pkg_w !== undefined) parts.push("RAPL pkg=" + t.rapl_pkg_w + "W");
        if (t.rapl_psys_w !== undefined) parts.push("psys=" + t.rapl_psys_w + "W");
        if (t.pl1_any !== undefined) parts.push("PL1=" + t.pl1_any);
        if (t.prochot_any !== undefined) parts.push("PROCHOT=" + t.prochot_any);
        if (t.max_temp_c !== undefined) parts.push("Tmax=" + t.max_temp_c + "°C");
        if (parts.length) li.appendChild(el("div", "ev-trial-meta ev-mono", parts.join(" · ")));
        ul.appendChild(li);
      });
      state.dom.accTrials.body.appendChild(ul);
    } else {
      state.dom.accTrials.body.appendChild(el("p", "ev-mono", "UNAVAILABLE — no per-trial array extracted from source dataset."));
    }

    // Accordion 2: Calculation & Formula
    clearNode(state.dom.accCalc.body);
    var dlCalc = el("dl", "ev-dl");
    addDlRow(dlCalc, "Metric Kind", isDerived ? "Derived from measured data" : "Measured (direct observation)");
    addDlRow(dlCalc, "Reproducibility Tier", (entry.repro_tier || "Evidence-Verifiable") + (entry.repro_tier_detail ? " — " + entry.repro_tier_detail : ""));
    addDlRow(dlCalc, "Formula", isDerived ? entry.formula : "None — directly measured value.", true);
    addDlRow(dlCalc, "Baseline", entry.baseline || "UNAVAILABLE");
    addDlRow(dlCalc, "Uncertainty", entry.uncertainty || "UNAVAILABLE");
    state.dom.accCalc.body.appendChild(dlCalc);

    // Accordion 3: Hardware, Software & Exact Power Domain
    clearNode(state.dom.accHw.body);
    var dlHw = el("dl", "ev-dl");
    addDlRow(dlHw, "Hardware / Software", entry.hardware_software_config || entry.silicon);
    addDlRow(dlHw, "Power Domain (Plain)", powerPlainLabel(entry.power_basis));
    addDlRow(dlHw, "Power Domain (Raw)", entry.power_basis || "N/A", true);
    addDlRow(dlHw, "Workload Class", entry.workload_class || "—");
    addDlRow(dlHw, "Full Limitations", entry.limitations || entry.caveats || "—");
    if (hasRepro) {
      addDlRow(dlHw, "Reproduction Command", entry.repro_command, true);
    }
    state.dom.accHw.body.appendChild(dlHw);

    // Accordion 4: Raw JSON field path & snippet
    clearNode(state.dom.accRaw.body);
    var dlRaw = el("dl", "ev-dl");
    addDlRow(dlRaw, "JSON Field Path", entry.raw_field_path || "UNAVAILABLE", true);
    addDlRow(dlRaw, "Sanitized Raw Value", entry.raw_value || "UNAVAILABLE", true);
    if (entry.local_receipt_url && entry.local_receipt_url !== "UNAVAILABLE") {
      var localA = el("a", null, "Open sanitized source JSON ↗", {
        href: state.localBasePrefix + entry.local_receipt_url,
        target: "_blank",
        rel: "noopener noreferrer"
      });
      addDlRow(dlRaw, "Local Source Copy", localA);
    }
    state.dom.accRaw.body.appendChild(dlRaw);
    state.dom.accRaw.body.appendChild(el("pre", "ev-pre", JSON.stringify(entry, null, 2)));

    // Accordion 5: Source Integrity
    clearNode(state.dom.accInt.body);
    var dlInt = el("dl", "ev-dl");
    var hashRow = el("div", "ev-hash-row");
    hashRow.appendChild(el("span", "ev-mono", shortHash(entry.receipt_sha256)));
    var bCopyHash = el("button", "ev-inline-btn", "Copy hash", { type: "button" });
    bCopyHash.addEventListener("click", function () { copyText(entry.receipt_sha256, bCopyHash, "Copy hash"); });
    hashRow.appendChild(bCopyHash);
    var fullHashDet = el("details", null);
    fullHashDet.appendChild(el("summary", "ev-mono", "Show full 64-char SHA-256"));
    fullHashDet.appendChild(el("div", "ev-mono ev-break", entry.receipt_sha256 || "UNAVAILABLE"));
    hashRow.appendChild(fullHashDet);
    addDlRow(dlInt, "Source SHA-256", hashRow);

    var commitRow = el("div", "ev-hash-row");
    commitRow.appendChild(el("span", "ev-mono", entry.pinned_commit || "UNAVAILABLE"));
    var bCopyCommit = el("button", "ev-inline-btn", "Copy commit", { type: "button" });
    bCopyCommit.addEventListener("click", function () { copyText(entry.pinned_commit, bCopyCommit, "Copy commit"); });
    commitRow.appendChild(bCopyCommit);
    addDlRow(dlInt, "Pinned Commit", commitRow);
    addDlRow(dlInt, "Measurement Date", entry.measurement_date || "UNAVAILABLE", true);
    addDlRow(dlInt, "Source File", entry.receipt_source || "UNAVAILABLE", true);
    state.dom.accInt.body.appendChild(dlInt);

    state.dom.backdrop.hidden = false;
    state.dom.drawer.hidden = false;
    document.body.style.overflow = "hidden";
    syncUrlEvidence(entry.id);
    if (state.onOpenChange) state.onOpenChange(entry);
    state.dom.closeBtn.focus();
    return true;
  }

  function close() {
    if (!state.mounted || state.dom.drawer.hidden) return;
    state.dom.drawer.hidden = true;
    state.dom.backdrop.hidden = true;
    document.body.style.overflow = "";
    state.activeEntry = null;
    syncUrlEvidence(null);
    if (state.onOpenChange) state.onOpenChange(null);
    if (state.lastFocused && typeof state.lastFocused.focus === "function") {
      state.lastFocused.focus();
    }
  }

  function init(opts) {
    mount();
    state.entriesById.clear();
    ((opts && opts.catalog && opts.catalog.entries) || []).forEach(function (e) {
      state.entriesById.set(e.id, e);
    });
    if (opts && opts.localBasePrefix) state.localBasePrefix = opts.localBasePrefix;
    if (opts && opts.explorerHref) state.explorerHref = opts.explorerHref;
    if (opts && opts.onOpenChange) state.onOpenChange = opts.onOpenChange;

    try {
      var params = new URLSearchParams(window.location.search);
      var eid = params.get("evidence");
      if (eid && state.entriesById.has(eid)) {
        open(eid, null);
      }
    } catch (_err) { /* ignore */ }
  }

  global.BoylenetEvidenceDrawer = {
    init: init,
    open: open,
    close: close,
    humanStatus: humanStatus
  };
})(window);
