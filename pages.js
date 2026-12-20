/* Boylenet Labs — Shared P1/P2 subpage script (theme, nav, upstream filters, Copy BibTeX, Evidence Drawer) */
(function () {
  "use strict";

  var THEME_KEY = "boylenet-labs-theme";

  function applyTheme(theme) {
    var next = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    var toggle = document.getElementById("theme-toggle");
    var label = document.getElementById("theme-label");
    if (toggle) toggle.setAttribute("aria-pressed", next === "light" ? "true" : "false");
    if (label) label.textContent = next === "light" ? "Dark" : "Light";
  }

  try {
    var saved = window.localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") applyTheme(saved);
  } catch (_err) { /* ignore */ }

  var themeToggle = document.getElementById("theme-toggle");
  if (themeToggle) {
    themeToggle.addEventListener("click", function () {
      var next = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
      applyTheme(next);
      try { window.localStorage.setItem(THEME_KEY, next); } catch (_err) { /* ignore */ }
    });
  }

  var navToggle = document.getElementById("nav-toggle");
  var siteNav = document.getElementById("site-nav");
  if (navToggle && siteNav) {
    navToggle.addEventListener("click", function () {
      var open = siteNav.classList.toggle("is-open");
      navToggle.setAttribute("aria-expanded", open ? "true" : "false");
    });
    siteNav.addEventListener("click", function (ev) {
      if (ev.target && ev.target.tagName === "A") {
        siteNav.classList.remove("is-open");
        navToggle.setAttribute("aria-expanded", "false");
      }
    });
  }

  /* Upstream Tracker state filter pills */
  var upFilterGroup = document.getElementById("upstream-filters");
  if (upFilterGroup) {
    var pills = Array.prototype.slice.call(upFilterGroup.querySelectorAll(".filter-pill"));
    var rows = Array.prototype.slice.call(document.querySelectorAll("[data-up-state]"));
    pills.forEach(function (pill) {
      pill.addEventListener("click", function () {
        var st = pill.dataset.state || "all";
        pills.forEach(function (p) {
          var on = p === pill;
          p.classList.toggle("is-active", on);
          p.setAttribute("aria-pressed", on ? "true" : "false");
        });
        rows.forEach(function (r) {
          r.hidden = st !== "all" && r.dataset.upState !== st;
        });
      });
    });
  }

  /* Copy BibTeX buttons */
  document.querySelectorAll(".copy-bib-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var targetId = btn.dataset.target;
      var code = targetId ? document.getElementById(targetId) : null;
      var text = code ? (code.textContent || "") : "";
      var done = function () {
        btn.textContent = "BibTeX Copied!";
        setTimeout(function () { btn.textContent = "Copy BibTeX"; }, 1600);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(done);
      } else {
        done();
      }
    });
  });

  /* Print summary buttons */
  document.querySelectorAll(".print-summary-btn").forEach(function (btn) {
    btn.addEventListener("click", function () { window.print(); });
  });

  /* Clickable evidence triggers */
  var basePrefix = document.body.dataset.basePrefix || "./";
  document.querySelectorAll("[data-metric-id]").forEach(function (node) {
    node.addEventListener("click", function () {
      var metricNodes = document.querySelectorAll("[data-metric-id]");
  var hasEvidenceParam = /[?&]evidence=/.test(window.location.search || "");
  if (window.BoylenetEvidenceDrawer && (metricNodes.length > 0 || hasEvidenceParam)) {
        window.BoylenetEvidenceDrawer.open(node.dataset.metricId, node);
      }
    });
  });

  var metricNodes = document.querySelectorAll("[data-metric-id]");
  var hasEvidenceParam = /[?&]evidence=/.test(window.location.search || "");
  if (window.BoylenetEvidenceDrawer && (metricNodes.length > 0 || hasEvidenceParam)) {
    fetch(basePrefix + "data/validated_catalog.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (catalog) {
        if (!catalog) return;
        window.BoylenetEvidenceDrawer.init({
          catalog: catalog,
          localBasePrefix: basePrefix,
          explorerHref: basePrefix + "explorer/index.html"
        });
      })
      .catch(function (err) {
        console.error("Failed to load validated_catalog.json:", err);
      });
  }
})();
