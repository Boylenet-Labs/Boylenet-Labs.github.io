/* Boylenet Labs — Interactive Hardware Advisor (advisor.js)
 * Exact algorithmic mirror of advisor.py + strict-CSP DOM UI controller.
 * Works offline via file:// (zero network requests, zero inline scripts, zero CDN).
 */

(function (root) {
  "use strict";

  var AXES = ["gpus", "cpus", "interconnects", "goals"];
  var HW_AXES = ["gpus", "cpus", "interconnects"];
  var SEVERITY_RANK = { "NO-GO": 0, "TRAP": 1, "CAVEAT": 2 };
  var COULD_NOT_LOOK_LABEL = "Unmeasured / Not Instrumented \u2014 Outside Measured Lab Corpus";

  function asciiCompare(a, b) {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }

  function normalizeSelection(selection, corpus) {
    var raw = selection || {};
    var options = corpus.options;
    var out = {};
    for (var i = 0; i < AXES.length; i++) {
      var axis = AXES[i];
      var validSet = Object.create(null);
      var opts = options[axis] || [];
      for (var j = 0; j < opts.length; j++) {
        validSet[opts[j].id] = true;
      }
      var seen = Object.create(null);
      var vals = Array.isArray(raw[axis]) ? raw[axis] : [];
      var cleaned = [];
      for (var k = 0; k < vals.length; k++) {
        var v = vals[k];
        if (validSet[v] && !seen[v]) {
          seen[v] = true;
          cleaned.push(v);
        }
      }
      cleaned.sort(asciiCompare);
      out[axis] = cleaned;
    }
    return out;
  }

  function intersects(left, right) {
    if (!left || !left.length || !right || !right.length) return false;
    var rightSet = Object.create(null);
    for (var i = 0; i < right.length; i++) {
      rightSet[right[i]] = true;
    }
    for (var j = 0; j < left.length; j++) {
      if (rightSet[left[j]]) return true;
    }
    return false;
  }

  function matchesRule(rule, sel) {
    var hits = 0;
    for (var i = 0; i < HW_AXES.length; i++) {
      var axis = HW_AXES[i];
      var req = rule[axis] || [];
      if (req.length > 0) {
        if (!intersects(sel[axis], req)) {
          return { matched: false, hits: 0 };
        }
        hits += 1;
      }
    }
    var ruleGoals = rule.goals || [];
    if (ruleGoals.length > 0 && sel.goals.length > 0) {
      if (!intersects(sel.goals, ruleGoals)) {
        return { matched: false, hits: 0 };
      }
      hits += 1;
    }
    return { matched: true, hits: hits };
  }

  function pairKey(a, b) {
    return a + "+" + b;
  }

  function toSet(pairs) {
    var s = Object.create(null);
    for (var i = 0; i < pairs.length; i++) {
      s[pairKey(pairs[i][0], pairs[i][1])] = true;
    }
    return s;
  }

  function evaluateCoverage(sel, corpus, recCount) {
    var hasHw = sel.gpus.length > 0 || sel.cpus.length > 0 || sel.interconnects.length > 0;
    if (!hasHw) {
      return {
        coverage_verdict: "NO_SELECTION",
        coverage_label: "Select Hardware to Begin",
        measured_pairs: [],
        unmeasured_pairs: [],
        unmeasured_disclosure:
          "Choose at least one GPU, CPU/NPU, or interconnect (or click a quick preset) " +
          "to inspect measured wins, NO-GO traps, and coverage status.",
      };
    }

    var cov = corpus.measured_coverage;
    var gcSet = toSet(cov.measured_gpu_cpu_pairs);
    var giSet = toSet(cov.measured_gpu_interconnect_pairs);
    var ciSet = toSet(cov.measured_cpu_interconnect_pairs);
    var notes = cov.unmeasured_pair_notes || {};

    var measuredPairs = [];
    var unmeasuredPairs = [];

    if (sel.gpus.indexOf("tesla_t4") !== -1 && sel.gpus.indexOf("rtx_2080ti") !== -1) {
      var mixedKey = "tesla_t4+rtx_2080ti";
      unmeasuredPairs.push({
        pair: mixedKey,
        reason:
          notes[mixedKey] ||
          "Mixed Tesla T4 + RTX 2080 Ti serving was NOT measured together.",
      });
    }

    for (var gi = 0; gi < sel.gpus.length; gi++) {
      for (var ci = 0; ci < sel.cpus.length; ci++) {
        var g = sel.gpus[gi];
        var c = sel.cpus[ci];
        var gcPk = pairKey(g, c);
        if (gcSet[gcPk]) {
          measuredPairs.push({ pair: gcPk, axis: "gpu+cpu" });
        } else {
          unmeasuredPairs.push({
            pair: gcPk,
            reason:
              notes[gcPk] ||
              g + " paired with " + c + " is outside the measured lab corpus.",
          });
        }
      }
    }

    for (var gi2 = 0; gi2 < sel.gpus.length; gi2++) {
      for (var ni = 0; ni < sel.interconnects.length; ni++) {
        var g2 = sel.gpus[gi2];
        var n = sel.interconnects[ni];
        var giPk = pairKey(g2, n);
        if (giSet[giPk]) {
          measuredPairs.push({ pair: giPk, axis: "gpu+interconnect" });
        } else {
          unmeasuredPairs.push({
            pair: giPk,
            reason:
              notes[giPk] ||
              g2 + " over " + n + " is outside the measured lab corpus.",
          });
        }
      }
    }

    for (var ci2 = 0; ci2 < sel.cpus.length; ci2++) {
      for (var ni2 = 0; ni2 < sel.interconnects.length; ni2++) {
        var c2 = sel.cpus[ci2];
        var n2 = sel.interconnects[ni2];
        var ciPk = pairKey(c2, n2);
        if (ciSet[ciPk]) {
          measuredPairs.push({ pair: ciPk, axis: "cpu+interconnect" });
        } else {
          unmeasuredPairs.push({
            pair: ciPk,
            reason:
              notes[ciPk] ||
              c2 + " over " + n2 + " is outside the measured lab corpus.",
          });
        }
      }
    }

    var seenU = Object.create(null);
    var uniqUnmeasured = [];
    for (var ui = 0; ui < unmeasuredPairs.length; ui++) {
      var uItem = unmeasuredPairs[ui];
      if (!seenU[uItem.pair]) {
        seenU[uItem.pair] = true;
        uniqUnmeasured.push(uItem);
      }
    }

    var verdict;
    var label;
    var disclosure;
    if (
      recCount === 0 ||
      (uniqUnmeasured.length > 0 && uniqUnmeasured.length >= measuredPairs.length)
    ) {
      verdict = "COULD_NOT_LOOK";
      label = COULD_NOT_LOOK_LABEL;
      disclosure =
        COULD_NOT_LOOK_LABEL +
        ". We have NOT measured this combined hardware path end-to-end " +
        "and refuse to invent projected throughput or power estimates. Individual component " +
        "receipts (if any) are shown strictly for reference.";
    } else if (uniqUnmeasured.length > 0) {
      verdict = "PARTIAL";
      label = "Partially Measured \u2014 Unmeasured Pair(s) Flagged";
      disclosure =
        "Some individual components are receipt-backed, but " +
        String(uniqUnmeasured.length) +
        " selected combination(s) fall under " +
        COULD_NOT_LOOK_LABEL +
        ". Do not extrapolate across unmeasured pairs.";
    } else {
      verdict = "MEASURED";
      label = "Measured Lab Corpus Coverage";
      disclosure =
        "All selected hardware axes map to pinned Boylenet Labs receipts (verify individual " +
        "repro tier, power basis, and synthetic-transport caveats below).";
    }

    return {
      coverage_verdict: verdict,
      coverage_label: label,
      measured_pairs: measuredPairs,
      unmeasured_pairs: uniqUnmeasured,
      unmeasured_disclosure: disclosure,
    };
  }

  function stripMatch(item, axisHits) {
    var out = {};
    var keys = Object.keys(item);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k !== "match") {
        out[k] = item[k];
      }
    }
    out.match_axis_hits = axisHits;
    return out;
  }

  function evaluateSelection(selection, corpus) {
    var data = corpus || root.BOYLENET_ADVISOR_DATA;
    if (!data) {
      throw new Error("Advisor corpus data is missing.");
    }
    var sel = normalizeSelection(selection, data);
    var hasHw = sel.gpus.length > 0 || sel.cpus.length > 0 || sel.interconnects.length > 0;

    var matchedRecs = [];
    var matchedTraps = [];

    if (hasHw) {
      for (var i = 0; i < data.recommendations.length; i++) {
        var rec = data.recommendations[i];
        var mr = matchesRule(rec.match, sel);
        if (mr.matched) {
          matchedRecs.push({
            negHits: -mr.hits,
            negPrio: -Number(rec.priority),
            id: rec.id,
            item: rec,
          });
        }
      }
      matchedRecs.sort(function (a, b) {
        if (a.negHits !== b.negHits) return a.negHits - b.negHits;
        if (a.negPrio !== b.negPrio) return a.negPrio - b.negPrio;
        return asciiCompare(a.id, b.id);
      });

      for (var j = 0; j < data.nogo_traps.length; j++) {
        var trap = data.nogo_traps[j];
        var mt = matchesRule(trap.match, sel);
        if (mt.matched) {
          var sr = Object.prototype.hasOwnProperty.call(SEVERITY_RANK, trap.severity)
            ? SEVERITY_RANK[trap.severity]
            : 9;
          matchedTraps.push({
            sevRank: sr,
            negHits: -mt.hits,
            negPrio: -Number(trap.priority),
            id: trap.id,
            item: trap,
          });
        }
      }
      matchedTraps.sort(function (a, b) {
        if (a.sevRank !== b.sevRank) return a.sevRank - b.sevRank;
        if (a.negHits !== b.negHits) return a.negHits - b.negHits;
        if (a.negPrio !== b.negPrio) return a.negPrio - b.negPrio;
        return asciiCompare(a.id, b.id);
      });
    }

    var recommendations = matchedRecs.map(function (row) {
      return stripMatch(row.item, -row.negHits);
    });
    var nogoTraps = matchedTraps.map(function (row) {
      return stripMatch(row.item, -row.negHits);
    });

    var coverage = evaluateCoverage(sel, data, recommendations.length);

    var distinctReceipts = Object.create(null);
    var evVerifiable = 0;
    var partialHw = 0;
    var allItems = recommendations.concat(nogoTraps);
    for (var ai = 0; ai < allItems.length; ai++) {
      var item = allItems[ai];
      var shas =
        Array.isArray(item.all_receipt_sha256) && item.all_receipt_sha256.length > 0
          ? item.all_receipt_sha256
          : [item.receipt_sha256];
      for (var si = 0; si < shas.length; si++) {
        if (shas[si]) distinctReceipts[shas[si]] = true;
      }
      if (item.repro_tier === "Evidence-Verifiable") {
        evVerifiable += 1;
      } else if (item.repro_tier === "Partial / Hardware-Dependent") {
        partialHw += 1;
      }
    }

    var nogoCount = 0;
    var trapCount = 0;
    var caveatCount = 0;
    for (var ti = 0; ti < nogoTraps.length; ti++) {
      var sev = nogoTraps[ti].severity;
      if (sev === "NO-GO") nogoCount += 1;
      else if (sev === "TRAP") trapCount += 1;
      else if (sev === "CAVEAT") caveatCount += 1;
    }

    return {
      selection: sel,
      coverage_verdict: coverage.coverage_verdict,
      coverage_label: coverage.coverage_label,
      unmeasured_disclosure: coverage.unmeasured_disclosure,
      measured_pairs: coverage.measured_pairs,
      unmeasured_pairs: coverage.unmeasured_pairs,
      recommendations: recommendations,
      nogo_traps: nogoTraps,
      summary: {
        rec_count: recommendations.length,
        nogo_count: nogoCount,
        trap_count: trapCount,
        caveat_count: caveatCount,
        warning_total: nogoTraps.length,
        distinct_receipt_count: Object.keys(distinctReceipts).length,
        evidence_verifiable_count: evVerifiable,
        partial_hw_count: partialHw,
        coverage_verdict: coverage.coverage_verdict,
        unmeasured_pair_count: coverage.unmeasured_pairs.length,
        measured_pair_count: coverage.measured_pairs.length,
      },
      recommendation_ids: recommendations.map(function (r) {
        return r.id;
      }),
      nogo_trap_ids: nogoTraps.map(function (t) {
        return t.id;
      }),
    };
  }

  var api = {
    AXES: AXES,
    HW_AXES: HW_AXES,
    COULD_NOT_LOOK_LABEL: COULD_NOT_LOOK_LABEL,
    normalizeSelection: normalizeSelection,
    matchesRule: matchesRule,
    evaluateSelection: evaluateSelection,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.BoylenetAdvisorEngine = api;

  /* -----------------------------------------------------------------------
   * Browser UI Controller (strict CSP-safe DOM creation, textContent only)
   * ----------------------------------------------------------------------- */
  if (typeof document === "undefined") {
    return;
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function shortSha(sha) {
    if (!sha) return "N/A";
    return sha.length > 16 ? sha.slice(0, 16) + "\u2026" : sha;
  }

  function shortCommit(commit) {
    if (!commit) return "N/A";
    if (commit.indexOf("local-") === 0) return commit;
    return commit.length > 12 ? commit.slice(0, 12) : commit;
  }

  function tierClass(tier) {
    if (tier === "Evidence-Verifiable") return "pill pill-mint";
    if (tier === "Partial / Hardware-Dependent") return "pill pill-orange";
    return "pill pill-neutral";
  }

  function statusClass(status) {
    if (status === "MEASURED") return "pill pill-mint";
    if (status === "NEGATIVE_RESULT" || status === "SKIPPED_VRAM_SPILL") {
      return "pill pill-danger";
    }
    if (status === "SYNTHETIC_TRANSPORT" || status === "OPEN_UPSTREAM_PR") {
      return "pill pill-purple";
    }
    return "pill pill-neutral";
  }

  function severityPillClass(severity) {
    if (severity === "NO-GO") return "pill pill-danger";
    if (severity === "TRAP") return "pill pill-orange";
    return "pill pill-purple";
  }

  function selectionEquals(a, b) {
    for (var i = 0; i < AXES.length; i++) {
      var axis = AXES[i];
      if (a[axis].length !== b[axis].length) return false;
      for (var j = 0; j < a[axis].length; j++) {
        if (a[axis][j] !== b[axis][j]) return false;
      }
    }
    return true;
  }

  function buildProvenanceBar(item) {
    var bar = el("div", "prov-bar");

    var row1 = el("div", "prov-row");
    row1.appendChild(el("span", "prov-label", "Repo:"));
    if (item.reference_url) {
      var link = el("a", "mono", item.repo);
      link.href = item.reference_url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      row1.appendChild(link);
    } else {
      row1.appendChild(el("span", "mono", item.repo));
    }
    row1.appendChild(el("span", "prov-label", "Commit:"));
    var commitChip = el("span", "sha-chip", shortCommit(item.pinned_commit));
    commitChip.title = item.pinned_commit || "";
    row1.appendChild(commitChip);

    if (item.power_basis && item.power_basis !== "N/A") {
      row1.appendChild(el("span", "prov-label", "Power:"));
      row1.appendChild(el("span", "pill pill-neutral", item.power_basis));
    }
    bar.appendChild(row1);

    var row2 = el("div", "prov-row");
    row2.appendChild(el("span", "prov-label", "Receipt:"));
    row2.appendChild(el("span", "mono", item.receipt_file || "—"));
    row2.appendChild(el("span", "prov-label", "SHA-256:"));
    var shaChip = el("span", "sha-chip", shortSha(item.receipt_sha256));
    shaChip.title = item.receipt_sha256 || "";
    row2.appendChild(shaChip);
    if (item.upstream_ref && item.upstream_url && item.upstream_url !== item.reference_url) {
      var uLink = el("a", "mono", item.upstream_ref);
      uLink.href = item.upstream_url;
      uLink.target = "_blank";
      uLink.rel = "noopener noreferrer";
      row2.appendChild(uLink);
    }
    bar.appendChild(row2);

    return bar;
  }

  function initApp() {
    var corpus = root.BOYLENET_ADVISOR_DATA;
    if (!corpus) return;

    var state = {
      selection: normalizeSelection(corpus.presets[0].selection, corpus),
      severityFilter: "ALL",
      lastResult: null,
    };

    var presetGrid = document.getElementById("preset-grid");
    var toastEl = document.getElementById("toast");
    var toastTimer = null;

    function showToast(msg) {
      toastEl.textContent = msg;
      toastEl.classList.remove("hidden");
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(function () {
        toastEl.classList.add("hidden");
      }, 2400);
    }

    function renderCorpusChrome() {
      var badge = document.getElementById("corpus-badge");
      badge.textContent =
        String(corpus.source_catalog_entries) +
        " Catalog Entries \u00b7 " +
        String(corpus.source_catalog_files) +
        " Receipts";

      var limList = document.getElementById("limitations-list");
      clearNode(limList);
      for (var i = 0; i < corpus.limitations_footer.length; i++) {
        limList.appendChild(el("li", "", corpus.limitations_footer[i]));
      }
      document.getElementById("footer-meta").textContent =
        "Corpus schema: " +
        corpus.schema +
        " \u00b7 Source: " +
        corpus.source_catalog_schema +
        " \u00b7 Catalog SHA-256: " +
        corpus.source_catalog_sha256;

      var matrixBody = document.getElementById("matrix-body");
      clearNode(matrixBody);
      var rows = corpus.measured_coverage.matrix_rows || [];
      for (var r = 0; r < rows.length; r++) {
        var row = rows[r];
        var tr = el("tr");
        tr.appendChild(el("td", "", row.config));
        tr.appendChild(el("td", "", row.interconnect));
        var stTd = el("td");
        stTd.appendChild(
          el(
            "span",
            row.status === "MEASURED" ? "pill pill-mint" : "pill pill-danger",
            row.status === "COULD_NOT_LOOK" ? "Unmeasured / Not Instrumented" : row.status
          )
        );
        tr.appendChild(stTd);
        tr.appendChild(el("td", "", row.scope));
        var shaTd = el("td");
        if (row.receipt_sha256) {
          var s = el("span", "sha-chip", shortSha(row.receipt_sha256));
          s.title = row.receipt_sha256;
          shaTd.appendChild(s);
        } else {
          shaTd.appendChild(el("span", "mono", "None (unmeasured)"));
        }
        tr.appendChild(shaTd);
        matrixBody.appendChild(tr);
      }
    }

    function renderPresets() {
      clearNode(presetGrid);
      for (var i = 0; i < corpus.presets.length; i++) {
        (function (preset) {
          var normPreset = normalizeSelection(preset.selection, corpus);
          var isActive = selectionEquals(state.selection, normPreset);
          var btn = el("button", isActive ? "preset-btn active" : "preset-btn", preset.label);
          btn.type = "button";
          btn.setAttribute("data-preset", preset.id);
          btn.setAttribute("aria-pressed", isActive ? "true" : "false");
          btn.title = preset.description;
          btn.addEventListener("click", function () {
            state.selection = normalizeSelection(preset.selection, corpus);
            renderAll();
          });
          presetGrid.appendChild(btn);
        })(corpus.presets[i]);
      }
    }

    function toggleAxisValue(axis, value) {
      var list = state.selection[axis].slice();
      var idx = list.indexOf(value);
      if (idx >= 0) {
        list.splice(idx, 1);
      } else {
        if (axis === "gpus") {
          if (value === "cpu_only") {
            list = ["cpu_only"];
          } else {
            var cpuIdx = list.indexOf("cpu_only");
            if (cpuIdx >= 0) list.splice(cpuIdx, 1);
            list.push(value);
          }
        } else {
          list.push(value);
        }
      }
      state.selection[axis] = list;
      state.selection = normalizeSelection(state.selection, corpus);
      renderAll();
    }

    function renderChips() {
      for (var a = 0; a < AXES.length; a++) {
        (function (axis) {
          var container = document.getElementById("chips-" + axis);
          clearNode(container);
          var opts = corpus.options[axis];
          for (var i = 0; i < opts.length; i++) {
            (function (opt) {
              var selected = state.selection[axis].indexOf(opt.id) !== -1;
              var btn = el("button", selected ? "chip selected" : "chip");
              btn.type = "button";
              btn.setAttribute("data-axis", axis);
              btn.setAttribute("data-id", opt.id);
              btn.setAttribute("aria-pressed", selected ? "true" : "false");
              btn.appendChild(el("span", "chip-main", opt.label));
              btn.appendChild(el("span", "chip-tag", opt.tag));
              btn.addEventListener("click", function () {
                toggleAxisValue(axis, opt.id);
              });
              container.appendChild(btn);
            })(opts[i]);
          }
        })(AXES[a]);
      }
    }

    function renderCoverage(res) {
      var card = document.getElementById("coverage-card");
      card.className = "coverage-card coverage-" + res.coverage_verdict;
      document.getElementById("coverage-title").textContent = res.coverage_label;

      var pill = document.getElementById("coverage-pill");
      if (res.coverage_verdict === "MEASURED") {
        pill.className = "pill pill-mint";
        pill.textContent = "MEASURED";
      } else if (res.coverage_verdict === "PARTIAL") {
        pill.className = "pill pill-orange";
        pill.textContent = "PARTIAL";
      } else if (res.coverage_verdict === "COULD_NOT_LOOK") {
        pill.className = "pill pill-danger";
        pill.textContent = "Unmeasured / Not Instrumented";
      } else {
        pill.className = "pill pill-purple";
        pill.textContent = "AWAITING INPUT";
      }

      document.getElementById("coverage-desc").textContent = res.unmeasured_disclosure;

      var pairPills = document.getElementById("measured-pair-pills");
      clearNode(pairPills);
      for (var i = 0; i < res.measured_pairs.length; i++) {
        var mp = res.measured_pairs[i];
        pairPills.appendChild(el("span", "pill pill-mint", "\u2713 " + mp.pair));
      }
      for (var j = 0; j < res.unmeasured_pairs.length; j++) {
        var up = res.unmeasured_pairs[j];
        pairPills.appendChild(el("span", "pill pill-danger", "? " + up.pair));
      }

      var ul = document.getElementById("unmeasured-list");
      clearNode(ul);
      if (res.unmeasured_pairs.length > 0) {
        ul.classList.remove("hidden");
        for (var k = 0; k < res.unmeasured_pairs.length; k++) {
          ul.appendChild(
            el(
              "li",
              "",
              res.unmeasured_pairs[k].pair + ": " + res.unmeasured_pairs[k].reason
            )
          );
        }
      } else {
        ul.classList.add("hidden");
      }
    }

    function renderKpis(res) {
      var kpiCovCard = document.getElementById("kpi-coverage-card");
      var kpiCov = document.getElementById("kpi-coverage");
      var kpiCovSub = document.getElementById("kpi-coverage-sub");
      if (res.coverage_verdict === "MEASURED") {
        kpiCovCard.className = "kpi-card kpi-mint";
        kpiCov.textContent = "MEASURED";
        kpiCovSub.textContent = String(res.summary.measured_pair_count) + " measured pair(s)";
      } else if (res.coverage_verdict === "PARTIAL") {
        kpiCovCard.className = "kpi-card kpi-orange";
        kpiCov.textContent = "PARTIAL";
        kpiCovSub.textContent =
          String(res.summary.unmeasured_pair_count) + " unmeasured pair(s)";
      } else if (res.coverage_verdict === "COULD_NOT_LOOK") {
        kpiCovCard.className = "kpi-card kpi-danger";
        kpiCov.textContent = "Unmeasured / Not Instrumented";
        kpiCovSub.textContent = "Outside lab corpus";
      } else {
        kpiCovCard.className = "kpi-card kpi-purple";
        kpiCov.textContent = "NO SELECTION";
        kpiCovSub.textContent = "Select hardware below";
      }

      document.getElementById("kpi-recs").textContent = String(res.summary.rec_count);
      document.getElementById("kpi-warnings").textContent = String(res.summary.warning_total);
      document.getElementById("kpi-warnings-sub").textContent =
        String(res.summary.nogo_count) +
        " NO-GO \u00b7 " +
        String(res.summary.trap_count) +
        " Trap \u00b7 " +
        String(res.summary.caveat_count) +
        " Caveat";
      document.getElementById("kpi-receipts").textContent = String(
        res.summary.distinct_receipt_count
      );
      document.getElementById("kpi-ev").textContent = String(
        res.summary.evidence_verifiable_count
      );
      document.getElementById("kpi-ev-sub").textContent =
        String(res.summary.partial_hw_count) + " Partial / HW-Dep.";
    }

    function renderWarnings(res) {
      var container = document.getElementById("warnings-container");
      clearNode(container);

      var filterBtns = document.querySelectorAll("[data-severity-filter]");
      for (var fb = 0; fb < filterBtns.length; fb++) {
        var fVal = filterBtns[fb].getAttribute("data-severity-filter");
        var active = fVal === state.severityFilter;
        filterBtns[fb].className = active ? "filter-btn active" : "filter-btn";
        filterBtns[fb].setAttribute("aria-pressed", active ? "true" : "false");
      }

      var filtered = res.nogo_traps.filter(function (item) {
        return state.severityFilter === "ALL" || item.severity === state.severityFilter;
      });

      if (filtered.length === 0) {
        container.appendChild(
          el(
            "div",
            "empty-state",
            res.coverage_verdict === "NO_SELECTION"
              ? "Select hardware to view applicable NO-GO traps and caveats."
              : "No warnings match this severity filter for the selected hardware."
          )
        );
        return;
      }

      for (var i = 0; i < filtered.length; i++) {
        var item = filtered[i];
        var card = el("article", "result-card result-card-" + item.severity);
        var head = el("div", "card-head");
        var titleBlock = el("div", "card-title-block");
        titleBlock.appendChild(el("h3", "card-title", item.title));
        head.appendChild(titleBlock);

        var badges = el("div", "card-badges");
        badges.appendChild(el("span", severityPillClass(item.severity), item.severity));
        badges.appendChild(el("span", tierClass(item.repro_tier), item.repro_tier));
        badges.appendChild(el("span", statusClass(item.outcome_status), item.outcome_status));
        head.appendChild(badges);
        card.appendChild(head);

        card.appendChild(el("div", "metric-banner", item.evidence_metric));
        card.appendChild(el("p", "card-body", item.summary));

        var fix = el("p", "card-callout");
        fix.appendChild(el("strong", "", "What to do instead: "));
        fix.appendChild(document.createTextNode(item.actionable_fix));
        card.appendChild(fix);

        card.appendChild(buildProvenanceBar(item));
        container.appendChild(card);
      }
    }

    function renderRecommendations(res) {
      var container = document.getElementById("recs-container");
      clearNode(container);

      if (res.recommendations.length === 0) {
        container.appendChild(
          el(
            "div",
            "empty-state",
            res.coverage_verdict === "NO_SELECTION"
              ? "Select at least one GPU, CPU/NPU, or interconnect to see proven recommendations."
              : COULD_NOT_LOOK_LABEL +
                  " \u2014 no direct recommendations match this filter combination. " +
                  "Try clearing a goal filter or choosing a measured preset."
          )
        );
        return;
      }

      for (var i = 0; i < res.recommendations.length; i++) {
        var item = res.recommendations[i];
        var card = el("article", "result-card result-card-win");
        var head = el("div", "card-head");
        var titleBlock = el("div", "card-title-block");
        titleBlock.appendChild(el("h3", "card-title", item.title));
        head.appendChild(titleBlock);

        var badges = el("div", "card-badges");
        badges.appendChild(el("span", "pill pill-purple", item.category));
        badges.appendChild(el("span", tierClass(item.repro_tier), item.repro_tier));
        badges.appendChild(el("span", statusClass(item.outcome_status), item.outcome_status));
        head.appendChild(badges);
        card.appendChild(head);

        card.appendChild(el("div", "metric-banner", item.headline_metric));
        card.appendChild(el("p", "card-body", item.summary));

        var fit = el("p", "card-callout");
        fit.appendChild(el("strong", "", "Why this fits: "));
        fit.appendChild(document.createTextNode(item.why_this_fits));
        card.appendChild(fit);

        if (item.caveat) {
          card.appendChild(el("p", "card-caveat", "Caveat: " + item.caveat));
        }

        card.appendChild(buildProvenanceBar(item));
        container.appendChild(card);
      }
    }

    function renderAll() {
      var res = evaluateSelection(state.selection, corpus);
      state.lastResult = res;
      renderPresets();
      renderChips();
      renderKpis(res);
      renderCoverage(res);
      renderWarnings(res);
      renderRecommendations(res);
    }

    function buildCopyText(res) {
      var lines = [
        "Boylenet Labs — What Can My Hardware Run? Summary",
        "Verdict: " + res.coverage_label,
        "Selection: " + JSON.stringify(res.selection),
        "Counts: " +
          res.summary.rec_count +
          " wins, " +
          res.summary.nogo_count +
          " NO-GO, " +
          res.summary.trap_count +
          " traps, " +
          res.summary.distinct_receipt_count +
          " distinct receipts",
        "",
        "Warnings:",
      ];
      for (var i = 0; i < res.nogo_traps.length; i++) {
        var t = res.nogo_traps[i];
        lines.push(
          "- [" + t.severity + "] " + t.title + " (" + t.repo + ", sha256=" + t.receipt_sha256 + ")"
        );
      }
      lines.push("", "Recommendations:");
      for (var j = 0; j < res.recommendations.length; j++) {
        var r = res.recommendations[j];
        lines.push(
          "- " + r.title + ": " + r.headline_metric + " (" + r.repo + ", sha256=" + r.receipt_sha256 + ")"
        );
      }
      return lines.join("\n");
    }

    document.getElementById("btn-clear").addEventListener("click", function () {
      state.selection = { gpus: [], cpus: [], interconnects: [], goals: [] };
      state.severityFilter = "ALL";
      renderAll();
    });

    document.getElementById("btn-copy-summary").addEventListener("click", function () {
      if (!state.lastResult) return;
      var text = buildCopyText(state.lastResult);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(
          function () {
            showToast("Copied receipt summary to clipboard.");
          },
          function () {
            showToast("Summary prepared (clipboard blocked on this origin).");
          }
        );
      } else {
        showToast("Summary prepared (clipboard API unavailable).");
      }
    });

    var themeBtn = document.getElementById("theme-toggle");
    try {
      var savedTheme = window.localStorage.getItem("boylenet-labs-theme");
      if (savedTheme === "light" || savedTheme === "dark") {
        document.documentElement.setAttribute("data-theme", savedTheme);
        themeBtn.textContent = savedTheme === "light" ? "Dark Mode" : "Light Mode";
      }
    } catch (_err) { /* ignore */ }
    themeBtn.addEventListener("click", function () {
      var html = document.documentElement;
      var next = html.getAttribute("data-theme") === "light" ? "dark" : "light";
      html.setAttribute("data-theme", next);
      try { window.localStorage.setItem("boylenet-labs-theme", next); } catch (_err) { /* ignore */ }
      themeBtn.textContent = next === "light" ? "Dark Mode" : "Light Mode";
    });

    var sevBtns = document.querySelectorAll("[data-severity-filter]");
    for (var sb = 0; sb < sevBtns.length; sb++) {
      (function (btn) {
        btn.addEventListener("click", function () {
          state.severityFilter = btn.getAttribute("data-severity-filter");
          if (state.lastResult) renderWarnings(state.lastResult);
        });
      })(sevBtns[sb]);
    }

    renderCorpusChrome();
    renderAll();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initApp);
  } else {
    initApp();
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
