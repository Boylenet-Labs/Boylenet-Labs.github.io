/* Shared Unified Evidence Drawer — Boylenet Labs (zero CDN, safe DOM APIs) */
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

  function fmtExact(val, unit) {
    if (typeof val !== "number" || !Number.isFinite(val)) return "Unavailable";
    if (unit === "sent/s") return val.toFixed(2);
    return Number.isInteger(val) ? String(val) : String(val);
  }

  function fmtSpeedup(entry) {
    var v = entry.speedup_or_delta;
    if (typeof v !== "number" || !Number.isFinite(v)) return "—";
    var kind = (entry.meta && entry.meta.comparison_kind) || "";
    if (kind.indexOf("pct") !== -1) {
      return (v > 0 ? "+" : "") + v.toFixed(2) + "%";
    }
    return v.toFixed(v >= 10 ? 2 : 3) + "×";
  }

  function shortHash(h) {
    if (!h || h.length < 20) return h || "Unavailable";
    return h.slice(0, 8) + "…" + h.slice(-7);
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
    var powerBadge = el("span", "ev-badge", "Power: N/A", { id: "ev-power" });
    badgeRow.appendChild(kindBadge);
    badgeRow.appendChild(statusBadge);
    badgeRow.appendChild(powerBadge);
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

    // 6-tile scannable summary
    var kpiGrid = el("div", "ev-kpi-grid");
    var makeKpi = function (label, id, extraCls) {
      var box = el("div", "ev-kpi" + (extraCls ? " " + extraCls : ""));
      box.appendChild(el("span", "ev-kpi-label", label));
      var val = el("strong", "ev-kpi-val", "—", { id: id });
      box.appendChild(val);
      kpiGrid.appendChild(box);
      return val;
    };
    var kPrimary = makeKpi("Primary Result", "ev-primary", "ev-kpi-primary");
    var kBaseline = makeKpi("Baseline", "ev-baseline");
    var kDelta = makeKpi("Scaling / Δ", "ev-delta");
    var kN = makeKpi("Sample Size", "ev-n");
    var kRange = makeKpi("Observed Range", "ev-range");
    var kDate = makeKpi("Date (UTC)", "ev-date");

    var limBox = el("div", "ev-limitation-box", null, { id: "ev-lim-box" });

    // Action Bar
    var actions = el("div", "ev-actions");
    var btnLink = el("button", "ev-action-btn ev-action-primary", "Copy link", { type: "button", id: "ev-copy-link" });
    var btnCite = el("button", "ev-action-btn", "Copy citation", { type: "button", id: "ev-copy-cite" });
    var btnBib = el("button", "ev-action-btn", "Copy BibTeX", { type: "button", id: "ev-copy-bibtex" });
    var btnRaw = el("button", "ev-action-btn", "View raw data", { type: "button", id: "ev-view-raw" });
    var aGh = el("a", "ev-action-btn", "Open in GitHub ↗", {
      id: "ev-gh-link",
      href: "#",
      target: "_blank",
      rel: "noopener noreferrer"
    });
    var btnRepro = el("button", "ev-action-btn", "Copy repro command", { type: "button", id: "ev-copy-repro" });
    actions.appendChild(btnLink);
    actions.appendChild(btnCite);
    actions.appendChild(btnBib);
    actions.appendChild(btnRaw);
    actions.appendChild(aGh);
    actions.appendChild(btnRepro);

    // Visual runs strip
    var runsCard = el("div", "ev-runs-card", null, { id: "ev-runs-card" });
    var runsHead = el("div", "ev-runs-head");
    runsHead.appendChild(el("span", "ev-runs-title", "Individual Runs & Uncertainty"));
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
    var accHw = makeAccordion("Hardware & Software Configuration", "ev-acc-hw", false);
    var accRaw = makeAccordion("Raw JSON Field Path & Snippet", "ev-acc-raw", false);
    var accInt = makeAccordion("Source Integrity (Hash & Pinned Commit)", "ev-acc-integrity", false);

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
      powerBadge: powerBadge,
      titleEl: titleEl,
      subEl: subEl,
      kPrimary: kPrimary,
      kBaseline: kBaseline,
      kDelta: kDelta,
      kN: kN,
      kRange: kRange,
      kDate: kDate,
      limBox: limBox,
      btnLink: btnLink,
      btnCite: btnCite,
      btnRaw: btnRaw,
      aGh: aGh,
      btnRepro: btnRepro,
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
      var u = new URL(window.location.href);
      u.searchParams.set("evidence", state.activeEntry.id);
      copyText(u.toString(), btnLink, "Copy link");
    });
    btnCite.addEventListener("click", function () {
      var e = state.activeEntry;
      if (!e) return;
      var cite =
        "Boylenet Labs (" + (e.measurement_date || "2026") + "). " +
        e.title + " [" + e.id + "]: " + fmtExact(e.primary_metric, e.primary_unit) + " " + e.primary_unit +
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
        "  title = {" + e.title + " (" + fmtExact(e.primary_metric, e.primary_unit) + " " + e.primary_unit + ")},\n" +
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
      copyText(e.repro_command, btnRepro, "Copy repro command");
    });

    // Keyboard Escape + Focus Trap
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

  function renderRunsStrip(entry) {
    var wrap = state.dom.runsSvgWrap;
    clearNode(wrap);
    var trials = Array.isArray(entry.trials) ? entry.trials : [];
    var isLight = document.documentElement.getAttribute("data-theme") === "light";
    void isLight;

    if (!trials.length) {
      wrap.appendChild(
        el(
          "p",
          "ev-uncertainty ev-mono",
          "Individual trial strip unavailable for this single summary row (see Raw JSON snippet below)."
        )
      );
      return;
    }

    var vals = trials.map(function (t) { return Number(t.value); }).filter(Number.isFinite);
    if (typeof entry.baseline_metric === "number" && Number.isFinite(entry.baseline_metric)) {
      vals.push(entry.baseline_metric);
    }
    if (typeof entry.primary_metric === "number" && Number.isFinite(entry.primary_metric)) {
      vals.push(entry.primary_metric);
    }
    var minV = Math.min.apply(null, vals);
    var maxV = Math.max.apply(null, vals);
    var pad = Math.max((maxV - minV) * 0.14, maxV * 0.05, 1);
    var lo = Math.max(0, minV - pad);
    var hi = maxV + pad;
    var left = 82;
    var plotW = 390;
    var valColX = left + plotW + 18;
    var rowH = 30;
    var top = 28;
    var height = top + trials.length * rowH + 28;
    var xOf = function (v) { return left + ((v - lo) / (hi - lo)) * plotW; };

    var svg = svgEl("svg", {
      viewBox: "0 0 640 " + height,
      class: "ev-runs-svg",
      role: "img",
      "aria-label": "Individual trial dot and bar plot for " + entry.title
    });

    // Dedicated plot track subtle background separator
    svg.appendChild(svgEl("line", { x1: left + plotW + 6, y1: top - 8, x2: left + plotW + 6, y2: height - 22, stroke: "var(--ev-chart-grid)", "stroke-width": 1 }));

    // Grid lines
    [lo, (lo + hi) / 2, hi].forEach(function (tick) {
      var tx = xOf(tick);
      svg.appendChild(svgEl("line", { x1: tx, y1: top - 6, x2: tx, y2: height - 22, stroke: "var(--ev-chart-grid)", "stroke-dasharray": "3 3" }));
      svg.appendChild(svgEl("text", { x: tx, y: height - 7, "text-anchor": "middle", fill: "var(--ev-muted)", "font-size": 10.5, "font-family": "ui-monospace, monospace" }, tick.toFixed(1)));
    });

    // Baseline marker
    if (typeof entry.baseline_metric === "number" && Number.isFinite(entry.baseline_metric) && entry.baseline_metric >= lo) {
      var bx = xOf(entry.baseline_metric);
      svg.appendChild(svgEl("line", { x1: bx, y1: top - 8, x2: bx, y2: height - 22, stroke: "var(--ev-purple)", "stroke-width": 2 }));
      svg.appendChild(svgEl("text", { x: bx, y: top - 12, "text-anchor": "middle", fill: "var(--ev-purple)", "font-size": 10, "font-weight": 700, "font-family": "ui-monospace, monospace" }, "Base " + fmtExact(entry.baseline_metric, entry.primary_unit)));
    }

    // Mean dashed line
    if (typeof entry.primary_metric === "number" && Number.isFinite(entry.primary_metric)) {
      var mx = xOf(entry.primary_metric);
      svg.appendChild(svgEl("line", { x1: mx, y1: top - 8, x2: mx, y2: height - 22, stroke: "var(--ev-orange)", "stroke-width": 2, "stroke-dasharray": "4 3" }));
      svg.appendChild(svgEl("text", { x: mx, y: top - 12, "text-anchor": "end", dx: "-4", fill: "var(--ev-orange)", "font-size": 10, "font-weight": 700, "font-family": "ui-monospace, monospace" }, "Mean " + fmtExact(entry.primary_metric, entry.primary_unit)));
    }

    // Bars & dots with numeric value in dedicated right column outside plot track (zero overlap!)
    trials.forEach(function (t, i) {
      var y = top + i * rowH;
      var v = Number(t.value);
      var x = xOf(v);
      svg.appendChild(svgEl("text", { x: left - 8, y: y + 17, "text-anchor": "end", fill: "var(--ev-ink)", "font-size": 11, "font-family": "ui-monospace, monospace" }, t.trial || ("Run " + (i + 1))));
      svg.appendChild(svgEl("rect", { x: left, y: y + 7, width: Math.max(4, x - left), height: 12, rx: 4, fill: "var(--ev-mint)", opacity: "0.84" }));
      svg.appendChild(svgEl("circle", { cx: x, cy: y + 13, r: 5, fill: "var(--ev-mint)", stroke: "var(--ev-ink)", "stroke-width": 1.2 }));
      svg.appendChild(svgEl("text", { x: valColX, y: y + 17, fill: "var(--ev-ink)", "font-size": 11.5, "font-weight": 700, "font-family": "ui-monospace, monospace" }, fmtExact(v, t.unit || entry.primary_unit) + " " + (t.unit || entry.primary_unit)));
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

    // Badges
    state.dom.kindBadge.textContent = entry.kind === "derived" ? "Derived" : "Measured";
    state.dom.kindBadge.className = "ev-badge " + (entry.kind === "derived" ? "ev-badge-orange" : "ev-badge-mint");
    state.dom.statusBadge.textContent = humanStatus(entry.status_tag);
    state.dom.statusBadge.className = "ev-badge " + (
      entry.status_tag === "NEGATIVE_RESULT" ? "ev-badge-orange"
      : entry.status_tag === "SYNTHETIC_TRANSPORT" || entry.status_tag === "SKIPPED_VRAM_SPILL" ? "ev-badge-purple"
      : "ev-badge-mint"
    );
    state.dom.powerBadge.textContent = "Power: " + (entry.power_basis || "N/A");

    state.dom.titleEl.textContent = entry.title || metricId;
    state.dom.subEl.textContent = entry.id;

    // Above-the-fold KPIs
    state.dom.kPrimary.textContent = entry.primary_metric !== null && entry.primary_metric !== undefined
      ? fmtExact(entry.primary_metric, entry.primary_unit) + " " + entry.primary_unit
      : "Unavailable (" + entry.primary_unit + ")";
    state.dom.kBaseline.textContent = entry.baseline_metric !== null && entry.baseline_metric !== undefined
      ? fmtExact(entry.baseline_metric, entry.primary_unit) + " " + entry.primary_unit
      : "Unavailable";
    state.dom.kDelta.textContent = fmtSpeedup(entry);
    state.dom.kN.textContent = entry.sample_count !== null && entry.sample_count !== undefined && entry.sample_count !== "UNAVAILABLE"
      ? (typeof entry.sample_count === "number" ? "N=" + entry.sample_count : String(entry.sample_count))
      : "Unavailable";
    state.dom.kRange.textContent = entry.observed_range || "Unavailable";
    state.dom.kDate.textContent = entry.measurement_date || "Unavailable";

    // Key limitation box
    clearNode(state.dom.limBox);
    state.dom.limBox.appendChild(el("strong", null, "Key Limitations: "));
    state.dom.limBox.appendChild(document.createTextNode(entry.key_limitation_short || entry.limitations || entry.caveats || "None recorded."));

    // Action bar
    state.dom.aGh.href = entry.github_blob_url || "#";
    var hasRepro = entry.repro_command && entry.repro_command !== "UNAVAILABLE";
    state.dom.btnRepro.disabled = !hasRepro;
    state.dom.btnRepro.textContent = hasRepro ? "Copy repro command" : "Repro unavailable";

    // Uncertainty plain-English + structured tag
    var uncStr = entry.uncertainty || "UNAVAILABLE";
    state.dom.uncBadge.textContent = uncStr.indexOf("UNAVAILABLE") !== -1 ? "UNAVAILABLE (No CI)" : "Reported";
    state.dom.uncPlain.textContent = entry.uncertainty_plain || uncStr;
    renderRunsStrip(entry);

    // Accordion 1: Individual trials
    clearNode(state.dom.accTrials.body);
    if (Array.isArray(entry.trials) && entry.trials.length) {
      var ul = el("ul", "ev-trial-list");
      entry.trials.forEach(function (t) {
        var li = el("li", "ev-trial-item");
        li.appendChild(el("strong", "ev-mono", (t.trial || "trial") + ": " + fmtExact(t.value, t.unit || entry.primary_unit) + " " + (t.unit || entry.primary_unit)));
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
    addDlRow(dlCalc, "Metric Kind", entry.kind === "derived" ? "DERIVED (computed from raw runs)" : "MEASURED (direct observation)");
    addDlRow(dlCalc, "Formula", entry.kind === "derived" ? entry.formula : "None — directly measured value.", true);
    addDlRow(dlCalc, "Baseline", entry.baseline || "UNAVAILABLE");
    addDlRow(dlCalc, "Uncertainty", entry.uncertainty || "UNAVAILABLE");
    state.dom.accCalc.body.appendChild(dlCalc);

    // Accordion 3: Hardware & Software
    clearNode(state.dom.accHw.body);
    var dlHw = el("dl", "ev-dl");
    addDlRow(dlHw, "Hardware / Software", entry.hardware_software_config || entry.silicon);
    addDlRow(dlHw, "Power Domain", entry.power_basis || "N/A");
    addDlRow(dlHw, "Workload Class", entry.workload_class || "—");
    addDlRow(dlHw, "Full Limitations", entry.limitations || entry.caveats || "—");
    if (hasRepro) {
      addDlRow(dlHw, "Repro Command", entry.repro_command, true);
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

    // Accordion 5: Source Integrity (collapsed hash + copy buttons)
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

    // Auto-open deep link ?evidence=<id>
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
