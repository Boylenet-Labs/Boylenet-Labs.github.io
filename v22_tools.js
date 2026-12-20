/* Boylenet Labs V2.2 Client-Side Tools — zero CDN, zero backend, safe DOM APIs.
 * Powers:
 *   - Hardware spec filter tabs (hardware.html)
 *   - Global search across pages, projects, hardware, highlights, contributions & 590 entries (search.html)
 *   - Grounded Arrow Lake RAPL Efficiency Calculator (calculator.html)
 *   - Static External Reproduction Report Generator (reproduce.html)
 */
(function () {
  "use strict";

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

  function clearNode(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  var basePrefix = document.body.dataset.basePrefix || "./";

  /* 1. Hardware interactive filter tabs */
  var hwTabs = document.getElementById("hw-spec-tabs");
  if (hwTabs) {
    var pills = Array.prototype.slice.call(hwTabs.querySelectorAll(".filter-pill"));
    var cards = Array.prototype.slice.call(document.querySelectorAll("[data-hw-tier]"));
    pills.forEach(function (pill) {
      pill.addEventListener("click", function () {
        var tier = pill.dataset.tier || "all";
        pills.forEach(function (p) {
          var on = p === pill;
          p.classList.toggle("is-active", on);
          p.setAttribute("aria-pressed", on ? "true" : "false");
        });
        cards.forEach(function (c) {
          c.hidden = tier !== "all" && c.dataset.hwTier !== tier;
        });
      });
    });
  }

  /* 2. Global Client-Side Search (search.html) */
  var searchInput = document.getElementById("global-search-input");
  var searchResults = document.getElementById("global-search-results");
  var searchCount = document.getElementById("global-search-count");
  var searchType = document.getElementById("global-search-type");
  if (searchInput && searchResults) {
    var docs = [];
    var renderSearch = function () {
      var q = (searchInput.value || "").trim().toLowerCase();
      var kind = (searchType && searchType.value) || "all";
      clearNode(searchResults);
      var matched = docs.filter(function (d) {
        if (kind !== "all" && d.type !== kind) return false;
        if (!q) return d.featured;
        return (d.hay || "").indexOf(q) !== -1;
      }).slice(0, 60);
      if (searchCount) {
        searchCount.textContent = q
          ? "Showing " + matched.length + " match(es)" + (matched.length === 60 ? " (top 60)" : "")
          : "Showing " + matched.length + " featured pages & items — type to search all 590 catalog results, pages & contributions.";
      }
      if (!matched.length) {
        searchResults.appendChild(el("p", "row-sub", "No results matched your query. Try terms like triad, 709.51, oneDNN, qdrant, xhci_dbc, or security."));
        return;
      }
      matched.forEach(function (d) {
        var card = el("article", "search-result-card");
        var left = el("div", null);
        left.appendChild(el("span", "tag", d.type_label));
        var h3 = el("h3", null);
        if (d.metric_id) {
          var btn = el("button", "link-btn", d.title, { type: "button", "data-metric-id": d.metric_id });
          btn.addEventListener("click", function () {
            if (window.BoylenetEvidenceDrawer) window.BoylenetEvidenceDrawer.open(d.metric_id, btn);
          });
          h3.appendChild(btn);
        } else {
          var a = el("a", null, d.title, { href: d.href });
          if (String(d.href).indexOf("https://") === 0) {
            a.setAttribute("target", "_blank");
            a.setAttribute("rel", "noopener noreferrer");
          }
          h3.appendChild(a);
        }
        left.appendChild(h3);
        left.appendChild(el("p", null, d.summary));
        card.appendChild(left);
        if (d.badge) card.appendChild(el("span", "tag tag-teal", d.badge));
        searchResults.appendChild(card);
      });
    };

    Promise.all([
      fetch(basePrefix + "data/search_index.json", { cache: "no-store" }).then(function (r) { return r.json(); }),
      fetch(basePrefix + "data/validated_catalog.json", { cache: "no-store" }).then(function (r) { return r.json(); })
    ]).then(function (res) {
      var idx = res[0];
      var cat = res[1];
      (idx.items || []).forEach(function (it) {
        docs.push({
          type: it.type,
          type_label: it.type_label,
          title: it.title,
          summary: it.summary,
          href: it.href,
          badge: it.badge || "",
          featured: Boolean(it.featured),
          hay: (it.title + " " + it.summary + " " + (it.keywords || "")).toLowerCase()
        });
      });
      (cat.entries || []).forEach(function (e) {
        docs.push({
          type: "benchmark",
          type_label: "Benchmark Result",
          title: e.title,
          summary: (e.primary_metric !== null ? e.primary_metric + " " + e.primary_unit + " · " : "") + e.silicon + " · " + e.human_status,
          metric_id: e.id,
          badge: e.repro_tier || "",
          featured: e.id === "triad-3node-sync-embed-mean" || e.id === "mp-phys-v2-4-nobackup-v2_agg",
          hay: (e.id + " " + e.title + " " + e.silicon + " " + e.project + " " + e.caveats + " " + e.human_status).toLowerCase()
        });
      });
      var params = new URLSearchParams(window.location.search);
      if (params.has("q")) searchInput.value = params.get("q") || "";
      renderSearch();
    }).catch(function () {
      if (searchCount) searchCount.textContent = "Could not load search index over this protocol.";
    });
    searchInput.addEventListener("input", renderSearch);
    if (searchType) searchType.addEventListener("change", renderSearch);
  }

  /* 3. Grounded Arrow Lake RAPL Efficiency Calculator (calculator.html) */
  var calcRoot = document.getElementById("rapl-calculator");
  if (calcRoot) {
    var modeSel = document.getElementById("calc-power-mode");
    var domainSel = document.getElementById("calc-power-domain");
    var targetInput = document.getElementById("calc-target-sent");
    var outGrid = document.getElementById("calc-output-grid");

    var updateCalc = function () {
      var data;
      try { data = JSON.parse(calcRoot.dataset.measured || "{}"); } catch (_err) { return; }
      var domain = domainSel.value; // pkg_w | psys_w
      var net = modeSel.value === "net";
      var target = Math.max(1, Number(targetInput.value) || 1000000);
      var idleW = data.idle[domain];
      clearNode(outGrid);

      [
        { key: "cpu", label: "Arrow Lake CPU Solo (b=6)", row: data.cpu },
        { key: "npu", label: "Arrow Lake NPU 3720 Solo (b=1)", row: data.npu },
        { key: "triad", label: "Arrow Lake Triad (CPU + NPU + Arc)", row: data.triad }
      ].forEach(function (item) {
        var grossW = item.row[domain];
        var w = net ? Math.max(0.1, grossW - idleW) : grossW;
        var sps = item.row.sent_per_s;
        var eff = sps / w;
        var secs = target / sps;
        var wh = (w * secs) / 3600.0;

        var c = el("div", "calc-card");
        c.appendChild(el("h3", null, item.label));
        c.appendChild(el("div", "calc-big", eff.toFixed(2) + " sent/s/W"));
        c.appendChild(el("p", "row-sub", "Measured rate: " + sps.toFixed(2) + " sentences/s · Power (" + (net ? "net-of-idle" : "gross") + " " + domain + "): " + w.toFixed(2) + " W"));
        c.appendChild(el("p", "row-sub", "Estimated duration for " + target.toLocaleString() + " sentences: " + (secs / 60).toFixed(1) + " min · On-package RAPL energy: " + wh.toFixed(3) + " Wh"));
        outGrid.appendChild(c);
      });
    };
    modeSel.addEventListener("change", updateCalc);
    domainSel.addEventListener("change", updateCalc);
    targetInput.addEventListener("input", updateCalc);
    updateCalc();
  }

  /* 4. Static External Reproduction Report Generator (reproduce.html) */
  var reproForm = document.getElementById("repro-generator");
  if (reproForm) {
    var rProj = document.getElementById("rg-project");
    var rEntry = document.getElementById("rg-entry");
    var rHw = document.getElementById("rg-hw");
    var rOutcome = document.getElementById("rg-outcome");
    var rNotes = document.getElementById("rg-notes");
    var rPreview = document.getElementById("rg-markdown");
    var rCopy = document.getElementById("rg-copy");
    var rGh = document.getElementById("rg-gh-link");

    var REPO_URLS = {
      triad: "https://github.com/Boylenet-Labs/triad",
      fabric: "https://github.com/Boylenet-Labs/fabric",
      turing: "https://github.com/mcboyle/boylenet-turing",
      multipath: "https://github.com/mcboyle/boylenet-multipath",
      "usbc-net": "https://github.com/mcboyle/boylenet-usbc-net",
      "security-showcase": "https://github.com/mcboyle/boylenet-security-showcase"
    };

    var updateRepro = function () {
      var proj = rProj.value;
      var entry = (rEntry.value || "").trim() || "(entry ID or benchmark command)";
      var hw = (rHw.value || "").trim() || "(CPU/GPU/kernel/driver versions)";
      var outcome = rOutcome.value;
      var notes = (rNotes.value || "").trim() || "(observed measurements, variance, power telemetry domain, and caveats)";
      var md =
        "### External Reproduction Report\n\n" +
        "- **Project:** `boylenet-" + proj + "`\n" +
        "- **Result / Benchmark ID:** `" + entry + "`\n" +
        "- **Reproduction Outcome:** `" + outcome + "`\n" +
        "- **Hardware / Software Environment:** " + hw + "\n\n" +
        "#### Measurements & Caveats\n" + notes + "\n\n" +
        "*(Sanitize private IPs, hostnames, credentials, and local paths before submitting.)*\n";
      rPreview.textContent = md;
      var repoBase = REPO_URLS[proj] || "https://github.com/Boylenet-Labs/triad";
      var title = encodeURIComponent("[Reproduction] " + entry + " (" + outcome + ")");
      var body = encodeURIComponent(md);
      rGh.href = repoBase + "/issues/new?title=" + title + "&body=" + body;
    };

    [rProj, rEntry, rHw, rOutcome, rNotes].forEach(function (n) {
      n.addEventListener("input", updateRepro);
      n.addEventListener("change", updateRepro);
    });
    rCopy.addEventListener("click", function () {
      var txt = rPreview.textContent || "";
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).catch(function () {});
      }
      rCopy.textContent = "Markdown Copied!";
      setTimeout(function () { rCopy.textContent = "Copy Markdown report"; }, 1600);
    });
    updateRepro();
  }
})();
