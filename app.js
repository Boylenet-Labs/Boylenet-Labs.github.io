/* Boylenet Labs — Homepage interactivity wired to shared Evidence Drawer (zero CDN) */
(function () {
  "use strict";

  var THEME_KEY = "boylenet-labs-theme";

  var STACK_LAYERS = {
    accel: {
      badge: "LAYER 01 · SILICON EXECUTION",
      title: "Hardware Acceleration",
      desc: "Low-level compute kernels and concurrent heterogeneous execution extracted directly from Turing GPUs and consumer Arrow Lake silicon.",
      items: [
        {
          name: "mcboyle/boylenet-turing",
          role: "Inline-PTX sm_75 sparse QSA (52.12× T4 FP16 kernel), FlashAttention-Turing 3-way attribution, ExLlamaV3 crossover, Humming ladder, and SageAttention NO-GO roofline.",
          href: "https://github.com/mcboyle/boylenet-turing"
        },
        {
          name: "Boylenet-Labs/triad",
          role: "Concurrent CPU (6P+8E) + Arc iGPU Vulkan 1.4 + NPU 3720 runtime with RAPL pkg/psys tracking, 3-node counterbalanced scaling (709.51 sent/s), and #40411 / f16 overflow guards.",
          href: "https://github.com/Boylenet-Labs/triad"
        }
      ],
      constraint: "Measured constraint: Triton 3.x lowers sm_75 tl.dot to scalar FMA (0 mma instructions); NPU compiler 524293 triggers odd(b) corruption at batch >= 2."
    },
    runtime: {
      badge: "LAYER 02 · SERVING PIPELINE",
      title: "Disaggregated Runtime",
      desc: "Separates compute-bound prefill from bandwidth-bound decode over hardened, chunked, checksummed wire frames without silent fallback.",
      items: [
        {
          name: "Boylenet-Labs/fabric",
          role: "Prefill → fused Triton sm_75 KV Codec (AffineK8V4 / RotatedK4V4_L01Fp16) → validated <=256 MiB MAGKV02 chunks with SSE4.2 CRC32C → Decode.",
          href: "https://github.com/Boylenet-Labs/fabric"
        }
      ],
      constraint: "Fail-closed boundary: max_frame_bytes = 256 MiB hard cap; native 25GbE RoCEv2 Arms 4–7 stay fail-closed with zero silent TCP fallback."
    },
    transport: {
      badge: "LAYER 03 · KERNEL & WIRE",
      title: "Interconnect & Transport",
      desc: "Turns commodity USB-C cables and asymmetric Ethernet links into low-latency, multipath-routed L3 fabric links using Linux kernel primitives.",
      items: [
        {
          name: "mcboyle/boylenet-usbc-net",
          role: "In-kernel xHCI Debug Capability (xhci_dbc) L3 net_device with v5 CRC32C superframes + TSO (4.379 Gbps bidir, 65 µs min RTT) and XDP DEVMAP_HASH forwarding.",
          href: "https://github.com/mcboyle/boylenet-usbc-net"
        },
        {
          name: "mcboyle/boylenet-multipath",
          role: "usbc_blest MPTCP scheduler (4 runtime modes: agg, usbc_pref, low_lat, adaptive), cgroup-v2 CO-RE eBPF TCP→MPTCP upgrader, and FRR OSPF+BFD templates.",
          href: "https://github.com/mcboyle/boylenet-multipath"
        }
      ],
      constraint: "Measured constraint: Arrow Lake PCH xHCI hardwires DCCTRL.bMaxBurst = 0; Ubuntu 7.0.0-48 hits MPTCP backlog_list livelock without buffer/settle guard."
    },
    verify: {
      badge: "LAYER 04 · TRUST & INTEGRITY",
      title: "Reproducibility & Sanitization",
      desc: "Every published claim passes strict finite-JSON checks, binary GiB audits, privacy & sanitization checks, and runtime containment gates.",
      items: [
        {
          name: "Research Integrity & Methodology",
          role: "Single validated catalog powering Home, Methodology, and Benchmarks Explorer with immutable commit links and explicit UNAVAILABLE flags.",
          href: "./methodology.html"
        },
        {
          name: "mcboyle/boylenet-security-showcase",
          role: "Runtime DLP, AppArmor/bubblewrap containment, SHA-bound CI provenance gates, sanitization checks, and Linux xhci_dbc Bugzilla #222348 RCA.",
          href: "https://github.com/mcboyle/boylenet-security-showcase"
        }
      ],
      constraint: "Zero-leak invariant: RFC 5737 documentation IPs only, zero hardcoded tokens or local host paths, and positive controls beside every zero result."
    }
  };

  function applyTheme(theme) {
    var next = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    var toggle = document.getElementById("theme-toggle");
    var label = document.getElementById("theme-label");
    if (toggle) toggle.setAttribute("aria-pressed", next === "light" ? "true" : "false");
    if (label) label.textContent = next === "light" ? "Dark" : "Light";
  }

  var initial = "dark";
  try {
    var stored = window.localStorage.getItem(THEME_KEY);
    if (stored === "light" || stored === "dark") initial = stored;
  } catch (_err) { /* ignore */ }
  applyTheme(initial);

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

  function bindEvidenceTriggers() {
    document.querySelectorAll("[data-metric-id]").forEach(function (node) {
      node.addEventListener("click", function () {
        if (window.BoylenetEvidenceDrawer) {
          window.BoylenetEvidenceDrawer.open(node.dataset.metricId, node);
        }
      });
      if (node.tagName.toLowerCase() !== "button" && node.tagName.toLowerCase() !== "a") {
        node.addEventListener("keydown", function (ev) {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            if (window.BoylenetEvidenceDrawer) {
              window.BoylenetEvidenceDrawer.open(node.dataset.metricId, node);
            }
          }
        });
      }
    });
  }

  bindEvidenceTriggers();

  fetch("./data/validated_catalog.json", { cache: "no-store" })
    .then(function (resp) {
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      return resp.json();
    })
    .then(function (catalog) {
      var summary = catalog.summary || {};
      var st = summary.by_status || {};
      var map = {
        "stat-total": summary.total_entries,
        "stat-sources": summary.source_files_ingested,
        "stat-measured": st.MEASURED || 0,
        "stat-synthetic": st.SYNTHETIC_TRANSPORT || 0,
        "stat-negative": st.NEGATIVE_RESULT || 0,
        "stat-skipped": st.SKIPPED_VRAM_SPILL || 0,
        "stat-inconclusive": st.INCONCLUSIVE || 0
      };
      Object.keys(map).forEach(function (id) {
        var el = document.getElementById(id);
        if (el && map[id] !== undefined) el.textContent = String(map[id]);
      });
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

  /* Interactive Architecture Stack Inspector */
  var stackLayers = Array.prototype.slice.call(document.querySelectorAll(".stack-layer"));
  var inspectorBadge = document.getElementById("insp-badge");
  var inspectorTitle = document.getElementById("insp-title");
  var inspectorDesc = document.getElementById("insp-desc");
  var inspectorList = document.getElementById("insp-list");
  var inspectorConstraint = document.getElementById("insp-constraint");

  function selectLayer(layerId) {
    var data = STACK_LAYERS[layerId];
    if (!data || !inspectorList) return;
    stackLayers.forEach(function (node) {
      node.classList.toggle("is-active", node.dataset.layer === layerId);
    });
    inspectorBadge.textContent = data.badge;
    inspectorTitle.textContent = data.title;
    inspectorDesc.textContent = data.desc;
    inspectorConstraint.textContent = data.constraint;
    while (inspectorList.firstChild) inspectorList.removeChild(inspectorList.firstChild);
    data.items.forEach(function (item) {
      var li = document.createElement("li");
      var strong = document.createElement("strong");
      var link = document.createElement("a");
      link.href = item.href;
      if (item.href.indexOf("https://") === 0) {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      }
      link.textContent = item.name;
      strong.appendChild(link);
      li.appendChild(strong);
      li.appendChild(document.createElement("br"));
      var span = document.createElement("span");
      span.textContent = item.role;
      li.appendChild(span);
      inspectorList.appendChild(li);
    });
  }

  stackLayers.forEach(function (node) {
    node.addEventListener("click", function () { selectLayer(node.dataset.layer); });
    node.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        selectLayer(node.dataset.layer);
      }
    });
  });
  if (stackLayers.length > 0) selectLayer("accel");

  /* Category filter pills */
  function bindFilterGroup(groupId, cardSelector) {
    var group = document.getElementById(groupId);
    if (!group) return;
    var pills = Array.prototype.slice.call(group.querySelectorAll(".filter-pill"));
    var cards = Array.prototype.slice.call(document.querySelectorAll(cardSelector));
    pills.forEach(function (pill) {
      pill.addEventListener("click", function () {
        var filter = pill.dataset.filter;
        pills.forEach(function (p) {
          p.classList.toggle("is-active", p === pill);
          p.setAttribute("aria-pressed", p === pill ? "true" : "false");
        });
        cards.forEach(function (card) {
          var cats = (card.dataset.category || "").split(/\s+/);
          card.hidden = filter !== "all" && cats.indexOf(filter) === -1;
        });
      });
    });
  }
  bindFilterGroup("repo-filters", ".repo-card");
  bindFilterGroup("gallery-filters", ".gallery-card");

  /* Accessible Lightbox */
  var lightbox = document.getElementById("lightbox");
  var lbImg = document.getElementById("lightbox-img");
  var lbTitle = document.getElementById("lightbox-title");
  var lbCaption = document.getElementById("lightbox-caption");
  var lbReceipt = document.getElementById("lightbox-receipt");
  var galleryTriggers = Array.prototype.slice.call(document.querySelectorAll(".gallery-trigger"));
  var currentIndex = -1;
  var lastLbFocus = null;

  function visibleTriggers() {
    return galleryTriggers.filter(function (btn) {
      var card = btn.closest(".gallery-card");
      return !card || !card.hidden;
    });
  }

  function showLightboxAt(triggerBtn) {
    if (!lightbox || !lbImg || !triggerBtn) return;
    var list = visibleTriggers();
    currentIndex = list.indexOf(triggerBtn);
    var img = triggerBtn.querySelector("img");
    var card = triggerBtn.closest(".gallery-card");
    if (!img || !card) return;
    lbImg.src = img.currentSrc || img.src;
    lbImg.alt = img.alt;
    lbTitle.textContent = card.dataset.title || img.alt;
    lbCaption.textContent = card.dataset.caption || "";
    lbReceipt.textContent = card.dataset.receipt || "";
    lightbox.hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeLightbox() {
    if (!lightbox || lightbox.hidden) return;
    lightbox.hidden = true;
    document.body.style.overflow = "";
    if (lastLbFocus && typeof lastLbFocus.focus === "function") lastLbFocus.focus();
  }

  function stepLightbox(delta) {
    var list = visibleTriggers();
    if (!list.length) return;
    currentIndex = (currentIndex + delta + list.length) % list.length;
    showLightboxAt(list[currentIndex]);
  }

  galleryTriggers.forEach(function (btn) {
    btn.addEventListener("click", function () {
      lastLbFocus = btn;
      showLightboxAt(btn);
      var closeBtn = document.getElementById("lb-close");
      if (closeBtn) closeBtn.focus();
    });
  });

  if (lightbox) {
    lightbox.addEventListener("click", function (ev) { if (ev.target === lightbox) closeLightbox(); });
    document.getElementById("lb-close").addEventListener("click", closeLightbox);
    document.getElementById("lb-prev").addEventListener("click", function () { stepLightbox(-1); });
    document.getElementById("lb-next").addEventListener("click", function () { stepLightbox(1); });
    document.addEventListener("keydown", function (ev) {
      if (lightbox.hidden) return;
      if (ev.key === "Escape") closeLightbox();
      if (ev.key === "ArrowLeft") stepLightbox(-1);
      if (ev.key === "ArrowRight") stepLightbox(1);
    });
  }
})();
