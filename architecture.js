/* Boylenet Labs — Interactive 4K Architecture Blueprint Controller
 * Zero external deps, safe DOM APIs only, zero network calls.
 * Works identically over http://127.0.0.1 and file:// under strict CSP.
 */
(function () {
  "use strict";

  var W = 3840;
  var H = 2160;
  var MIN_SCALE = 1.0;
  var MAX_SCALE = 4.0;

  var svg = document.getElementById("arch-stage-svg");
  var vpG = document.getElementById("arch-viewport-g");
  var canvas = document.getElementById("arch-canvas");
  var workspace = document.getElementById("arch-workspace");
  var readout = document.getElementById("arch-zoom-readout");
  var inspector = document.getElementById("arch-inspector");
  var dataEl = document.getElementById("arch-panels-data");
  if (!svg || !vpG || !canvas || !dataEl) return;

  var parsed = JSON.parse(dataEl.textContent || '{"panels":[]}');
  var panels = parsed.panels || [];
  var byId = Object.create(null);
  panels.forEach(function (p) { byId[p.id] = p; });

  var state = {
    scale: 1.0,
    tx: 0.0,
    ty: 0.0,
    selectedId: null,
    lastTrigger: null,
  };

  var activePointers = new Map();
  var dragInfo = null;
  var pinchInfo = null;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function clampTransform() {
    state.scale = clamp(state.scale, MIN_SCALE, MAX_SCALE);
    var minTx = W * (1 - state.scale);
    var minTy = H * (1 - state.scale);
    state.tx = clamp(state.tx, minTx, 0);
    state.ty = clamp(state.ty, minTy, 0);
  }

  function applyTransform() {
    clampTransform();
    vpG.setAttribute(
      "transform",
      "translate(" + state.tx.toFixed(2) + " " + state.ty.toFixed(2) + ") scale(" + state.scale.toFixed(4) + ")"
    );
    var pct = Math.round(state.scale * 100);
    if (readout) {
      readout.textContent = pct + "%";
      readout.setAttribute("data-zoom-pct", String(pct));
    }
  }

  function clientToSvg(clientX, clientY) {
    var r = svg.getBoundingClientRect();
    var sx = ((clientX - r.left) / (r.width || 1)) * W;
    var sy = ((clientY - r.top) / (r.height || 1)) * H;
    return { x: sx, y: sy };
  }

  function zoomAt(targetScale, anchorSx, anchorSy) {
    var nextScale = clamp(targetScale, MIN_SCALE, MAX_SCALE);
    var bx = (anchorSx - state.tx) / state.scale;
    var by = (anchorSy - state.ty) / state.scale;
    state.scale = nextScale;
    state.tx = anchorSx - bx * state.scale;
    state.ty = anchorSy - by * state.scale;
    applyTransform();
  }

  function resetView() {
    state.scale = 1.0;
    state.tx = 0.0;
    state.ty = 0.0;
    applyTransform();
  }

  function focusRegion(cx, cy, targetScale) {
    state.scale = clamp(targetScale, MIN_SCALE, MAX_SCALE);
    state.tx = W / 2 - cx * state.scale;
    state.ty = H / 2 - cy * state.scale;
    applyTransform();
  }

  function clearNode(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function selectPanel(id, triggerEl, shouldFocusInspector) {
    var p = byId[id];
    if (!p || !inspector) return;
    state.selectedId = id;
    if (triggerEl) state.lastTrigger = triggerEl;

    svg.querySelectorAll(".arch-hit").forEach(function (rect) {
      var active = rect.getAttribute("data-panel-id") === id;
      rect.classList.toggle("is-selected", active);
      rect.setAttribute("aria-pressed", active ? "true" : "false");
    });

    document.getElementById("arch-insp-layer").textContent = p.layer + " · " + p.layer_name;
    document.getElementById("arch-insp-title").textContent = p.title;
    var badges = document.getElementById("arch-insp-badges");
    clearNode(badges);
    var bCls = "tag " + (p.is_staging || p.status_kind === "negative" ? "tag-amber" : "tag-teal");
    badges.appendChild(el("span", bCls, p.status));
    if (p.is_staging) {
      badges.appendChild(el("span", "tag", "Public repo pending release"));
    }

    document.getElementById("arch-insp-summary").textContent = p.summary;
    var ul = document.getElementById("arch-insp-metrics");
    clearNode(ul);
    (p.metrics || []).forEach(function (m) {
      ul.appendChild(el("li", "", m));
    });
    document.getElementById("arch-insp-caveat").textContent = p.caveats;

    var links = document.getElementById("arch-insp-links");
    clearNode(links);
    (p.links || []).forEach(function (lnk, idx) {
      var a = el("a", "btn " + (idx === 0 ? "btn-primary" : "btn-secondary"), lnk.label);
      a.setAttribute("href", lnk.href);
      if (lnk.kind === "external") {
        a.setAttribute("target", "_blank");
        a.setAttribute("rel", "noopener noreferrer");
      }
      links.appendChild(a);
    });

    inspector.hidden = false;
    if (workspace) workspace.classList.add("has-inspector");
    if (shouldFocusInspector) {
      var closeBtn = document.getElementById("arch-insp-close");
      if (closeBtn) closeBtn.focus();
    }
  }

  function closeInspector() {
    if (!inspector) return;
    inspector.hidden = true;
    if (workspace) workspace.classList.remove("has-inspector");
    state.selectedId = null;
    svg.querySelectorAll(".arch-hit").forEach(function (rect) {
      rect.classList.remove("is-selected");
      rect.setAttribute("aria-pressed", "false");
    });
    if (state.lastTrigger && typeof state.lastTrigger.focus === "function") {
      state.lastTrigger.focus();
    }
  }

  // Bind hit targets inside the SVG coordinate system
  svg.querySelectorAll(".arch-hit").forEach(function (rect) {
    var pid = rect.getAttribute("data-panel-id");
    rect.addEventListener("click", function (ev) {
      if (dragInfo && dragInfo.moved) return;
      ev.stopPropagation();
      selectPanel(pid, rect, false);
    });
    rect.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        selectPanel(pid, rect, true);
      }
    });
  });

  // Bind directory cards below blueprint
  document.querySelectorAll("[data-dir-panel-id]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var pid = btn.getAttribute("data-dir-panel-id");
      selectPanel(pid, btn, true);
      inspector.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });

  var closeBtn = document.getElementById("arch-insp-close");
  if (closeBtn) closeBtn.addEventListener("click", closeInspector);

  // Toolbar controls
  var zoomInBtn = document.getElementById("arch-zoom-in");
  var zoomOutBtn = document.getElementById("arch-zoom-out");
  var resetBtn = document.getElementById("arch-reset");
  var fsBtn = document.getElementById("arch-fullscreen");

  if (zoomInBtn) zoomInBtn.addEventListener("click", function () { zoomAt(state.scale * 1.25, W / 2, H / 2); });
  if (zoomOutBtn) zoomOutBtn.addEventListener("click", function () { zoomAt(state.scale / 1.25, W / 2, H / 2); });
  if (resetBtn) resetBtn.addEventListener("click", resetView);
  if (fsBtn && workspace) {
    fsBtn.addEventListener("click", function () {
      if (!document.fullscreenElement && workspace.requestFullscreen) {
        workspace.requestFullscreen().catch(function () {});
      } else if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(function () {});
      }
    });
    document.addEventListener("fullscreenchange", function () {
      var isFs = Boolean(document.fullscreenElement);
      fsBtn.setAttribute("aria-pressed", isFs ? "true" : "false");
      fsBtn.textContent = isFs ? "Exit Fullscreen" : "Fullscreen";
    });
  }

  // Wheel zoom anchored at cursor
  canvas.addEventListener("wheel", function (ev) {
    ev.preventDefault();
    var pt = clientToSvg(ev.clientX, ev.clientY);
    var factor = ev.deltaY < 0 ? 1.18 : 1 / 1.18;
    zoomAt(state.scale * factor, pt.x, pt.y);
  }, { passive: false });

  // Pointer drag pan + multi-touch pinch zoom
  canvas.addEventListener("pointerdown", function (ev) {
    if (ev.button !== 0 && ev.pointerType === "mouse") return;
    activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (activePointers.size === 1) {
      dragInfo = { startX: ev.clientX, startY: ev.clientY, startTx: state.tx, startTy: state.ty, moved: false };
      pinchInfo = null;
    } else if (activePointers.size === 2) {
      var pts = Array.from(activePointers.values());
      var dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      pinchInfo = {
        dist: dist,
        scale: state.scale,
        mid: clientToSvg((pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2),
      };
      dragInfo = null;
    }
  });

  canvas.addEventListener("pointermove", function (ev) {
    if (!activePointers.has(ev.pointerId)) return;
    activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (activePointers.size === 2 && pinchInfo) {
      var pts = Array.from(activePointers.values());
      var dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      zoomAt(pinchInfo.scale * (dist / pinchInfo.dist), pinchInfo.mid.x, pinchInfo.mid.y);
    } else if (dragInfo && state.scale > 1.0) {
      var r = svg.getBoundingClientRect();
      var dxPx = ev.clientX - dragInfo.startX;
      var dyPx = ev.clientY - dragInfo.startY;
      if (Math.hypot(dxPx, dyPx) > 4) dragInfo.moved = true;
      state.tx = dragInfo.startTx + (dxPx / (r.width || 1)) * W;
      state.ty = dragInfo.startTy + (dyPx / (r.height || 1)) * H;
      applyTransform();
    }
  });

  function releasePointer(ev) {
    activePointers.delete(ev.pointerId);
    if (activePointers.size < 2) pinchInfo = null;
    if (activePointers.size === 0) {
      window.setTimeout(function () { dragInfo = null; }, 0);
    }
  }
  canvas.addEventListener("pointerup", releasePointer);
  canvas.addEventListener("pointercancel", releasePointer);

  // Keyboard shortcuts
  document.addEventListener("keydown", function (ev) {
    var tag = (ev.target && ev.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (ev.key === "Escape") {
      if (inspector && !inspector.hidden) closeInspector();
      return;
    }
    var inside = canvas.contains(ev.target) || ev.target === canvas || workspace.contains(ev.target);
    if (!inside) return;
    if (ev.key === "+" || ev.key === "=") {
      ev.preventDefault();
      zoomAt(state.scale * 1.25, W / 2, H / 2);
    } else if (ev.key === "-" || ev.key === "_") {
      ev.preventDefault();
      zoomAt(state.scale / 1.25, W / 2, H / 2);
    } else if (ev.key === "0" || ev.key === "f" || ev.key === "F") {
      ev.preventDefault();
      resetView();
    } else if (ev.key === "ArrowLeft") {
      ev.preventDefault();
      state.tx += 220;
      applyTransform();
    } else if (ev.key === "ArrowRight") {
      ev.preventDefault();
      state.tx -= 220;
      applyTransform();
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      state.ty += 160;
      applyTransform();
    } else if (ev.key === "ArrowDown") {
      ev.preventDefault();
      state.ty -= 160;
      applyTransform();
    }
  });


  // Expose deterministic read-only inspection / navigation hook for testing & deep links
  window.__archBlueprint = {
    getState: function () {
      return {
        scale: state.scale,
        tx: state.tx,
        ty: state.ty,
        selectedId: state.selectedId,
      };
    },
    focusPanel: function (id, scale) {
      var p = byId[id];
      if (!p) return false;
      focusRegion(p.x + p.w / 2, p.y + p.h / 2, scale || 2.2);
      return true;
    },
    focusRegion: focusRegion,
    resetView: resetView,
    selectPanel: function (id) {
      selectPanel(id, null, false);
    },
    setZoom: function (scale) {
      zoomAt(scale, W / 2, H / 2);
    },
  };

  applyTransform();
})();
