/* Boylenet Labs — Methodology page filtering, copy-hash buttons & shared Evidence Drawer */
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
  }

  function applyFilters() {
    var statusVal = (document.getElementById("neg-status-filter") || {}).value || "";
    var query = ((document.getElementById("neg-search") || {}).value || "").trim().toLowerCase();
    document.querySelectorAll("#negative-tbody tr").forEach(function (tr) {
      var text = (tr.textContent || "").toLowerCase();
      var okStatus = !statusVal || text.indexOf(statusVal.toLowerCase()) !== -1;
      var okQuery = !query || text.indexOf(query) !== -1;
      tr.hidden = !(okStatus && okQuery);
    });
  }

  var stFilter = document.getElementById("neg-status-filter");
  var qFilter = document.getElementById("neg-search");
  if (stFilter) stFilter.addEventListener("change", applyFilters);
  if (qFilter) qFilter.addEventListener("input", applyFilters);

  document.querySelectorAll(".copy-hash-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var val = btn.dataset.copy || "";
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(val).then(function () {
          btn.textContent = "Copied!";
          setTimeout(function () { btn.textContent = "Copy hash"; }, 1500);
        }).catch(function () {
          btn.textContent = "Copied!";
          setTimeout(function () { btn.textContent = "Copy hash"; }, 1500);
        });
      }
    });
  });

  document.querySelectorAll("[data-metric-id]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      if (window.BoylenetEvidenceDrawer) {
        window.BoylenetEvidenceDrawer.open(btn.dataset.metricId, btn);
      }
    });
  });

  fetch("./data/validated_catalog.json", { cache: "no-store" })
    .then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    })
    .then(function (catalog) {
      if (window.BoylenetEvidenceDrawer) {
        window.BoylenetEvidenceDrawer.init({
          catalog: catalog,
          localBasePrefix: "./",
          explorerHref: "./explorer/index.html"
        });
      }
    })
    .catch(function (err) {
      console.error("Failed to load validated_catalog.json:", err);
    });
})();
