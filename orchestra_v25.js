/* Boylenet Labs V2.5 — Orchestra 2026 Live Campaign Overlay (Home & Architecture)
 * Safe DOM APIs only (zero innerHTML), zero external deps, strict CSP compatible.
 * Keeps architecture.js 100% network-free while dynamically loading Orchestra JSON packs.
 */
(function () {
  "use strict";

  function el(tag, className, text, attrs) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (attrs[k] !== null && attrs[k] !== undefined) {
          node.setAttribute(k, String(attrs[k]));
        }
      });
    }
    return node;
  }

  function clearNode(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function shortSha(sha) {
    if (!sha || typeof sha !== "string") return "Unavailable";
    return sha.slice(0, 12) + "…";
  }

  function modeBadgeClass(mode) {
    if (mode === "LIVE_MEASURED") return "orch-badge is-live";
    if (mode === "MODEL_SIMULATED") return "orch-badge is-sim";
    return "orch-badge is-warn";
  }

  function phaseBadgeClass(phase) {
    return phase === "CONFIRMATION" ? "orch-badge is-confirm" : "orch-badge is-explore";
  }

  function shaBadgeClass(status) {
    if (status === "VERIFIED_LOCAL_MATCH" || status === "VERIFIED_MANIFEST") return "orch-badge is-live";
    if (status === "SHA256_DRIFT") return "orch-badge is-warn";
    return "orch-badge";
  }

  function fetchJson(url) {
    return fetch(url, { cache: "no-store" }).then(function (resp) {
      if (!resp.ok) throw new Error(url + " HTTP " + resp.status);
      return resp.json();
    });
  }

  function renderCardsGrid(container, cards, opts) {
    clearNode(container);
    var allowFocus = Boolean(opts && opts.focusPanel);
    (cards || []).forEach(function (card) {
      var art = el("article", "orch-card");
      var top = el("div", "orch-card-top");
      top.appendChild(el("h3", "orch-card-title", card.card_title || card.panel_id));
      var badges = el("div", "orch-badge-row");
      badges.appendChild(el("span", "orch-badge", card.division || ""));
      badges.appendChild(el("span", modeBadgeClass(card.evidence_mode), card.evidence_mode || ""));
      badges.appendChild(el("span", phaseBadgeClass(card.study_phase), card.study_phase || ""));
      badges.appendChild(el("span", shaBadgeClass(card.sha256_verification), card.sha256_verification || ""));
      art.appendChild(top);
      art.appendChild(badges);

      var mGrid = el("div", "orch-metrics-mini");
      (card.headline_metrics || []).forEach(function (m) {
        var chip = el("div", "orch-metric-chip");
        chip.appendChild(el("span", "k", m.label || ""));
        var valStr = (m.value !== null && m.value !== undefined ? String(m.value) : "N/A") + (m.unit ? " " + m.unit : "");
        chip.appendChild(el("span", "v", valStr));
        mGrid.appendChild(chip);
      });
      art.appendChild(mGrid);

      if (card.caveats && card.caveats.length) {
        art.appendChild(el("p", "orch-note", card.caveats[0]));
      }

      var foot = el("div", "orch-panel-links");
      if (allowFocus && window.__archBlueprint && typeof window.__archBlueprint.focusPanel === "function") {
        var btn = el("button", "orch-mini-btn", "Focus " + card.panel_id + " in Blueprint", { type: "button" });
        btn.addEventListener("click", function () {
          window.__archBlueprint.focusPanel(card.panel_id, 2.0);
          window.__archBlueprint.selectPanel(card.panel_id);
          var ws = document.getElementById("arch-workspace");
          if (ws) ws.scrollIntoView({ behavior: "smooth", block: "start" });
        });
        foot.appendChild(btn);
      } else {
        var lnk = el("a", "orch-mini-btn", "Panel: " + card.panel_id + " →", {
          href: "./architecture.html#orchestra-replay"
        });
        foot.appendChild(lnk);
      }
      if (card.source_receipt_sha256s && card.source_receipt_sha256s.length) {
        foot.appendChild(
          el("span", "orch-sha-text", "SHA-256: " + shortSha(card.source_receipt_sha256s[0]), {
            title: card.source_receipt_sha256s.join(", ")
          })
        );
      }
      art.appendChild(foot);
      container.appendChild(art);
    });
  }

  function initHome() {
    var root = document.getElementById("orchestra-2026");
    if (!root) return;

    Promise.all([
      fetchJson("./data/orchestra_sync_manifest.json"),
      fetchJson("./data/orchestra_architecture_cards.json"),
      fetchJson("./data/orchestra_replay_pack.json")
    ]).then(function (results) {
      var manifest = results[0];
      var archCards = results[1];
      var replayPack = results[2];

      var catSum = manifest.catalog_summary || {};
      var byMode = catSum.by_evidence_mode || {};
      var byPhase = catSum.by_study_phase || {};
      var repSum = manifest.replay_summary || {};
      var totalOrch = catSum.total_entries || 0;
      var combined = 590 + totalOrch;

      var heroPill = document.getElementById("orch-hero-pill");
      if (heroPill) {
        heroPill.textContent =
          "Orchestra 2026: " + totalOrch + " synced · 51 cross-family audits · " +
          (repSum.track_count || 5) + " replay tracks ↓";
      }

      var setTxt = function (id, val) {
        var n = document.getElementById(id);
        if (n) n.textContent = String(val);
      };
      setTxt("orch-kpi-total", totalOrch);
      setTxt("orch-kpi-total-sub", "Alongside 590 baseline (" + combined + " total)");
      setTxt("orch-kpi-live", byMode.LIVE_MEASURED || 0);
      setTxt(
        "orch-kpi-live-sub",
        (byPhase.CONFIRMATION || 0) + " confirmation · " + (byPhase.EXPLORATION || 0) + " exploration"
      );
      setTxt("orch-kpi-tracks", (repSum.track_count || 0) + " / " + (repSum.total_steps || 0));
      setTxt("orch-kpi-tracks-sub", (manifest.architecture_card_count || 0) + " panel cards · 51 audits");
      setTxt("orch-kpi-opsec", manifest.opsec_gate ? manifest.opsec_gate.total_output_hits : "—");
      setTxt(
        "orch-kpi-opsec-sub",
        manifest.opsec_gate
          ? manifest.opsec_gate.custom_rules_fired + "/" + manifest.opsec_gate.custom_rules_total + " custom + " +
            manifest.opsec_gate.boylenet_bench_rules_fired + "/12 bench rules"
          : "OPSEC scan"
      );

      var expBtn = document.getElementById("orch-home-explorer-btn");
      if (expBtn) expBtn.textContent = "Browse " + totalOrch + " Orchestra Entries →";

      // Highlight the 4 requested Finale steps from Track 5 directly from orchestra_replay_pack.json.
      var hlGrid = document.getElementById("orch-highlight-grid");
      var finaleTrack = (replayPack.experiments || []).filter(function (t) {
        return t.id === "live-finale-f59-f60-20261221";
      })[0];
      if (hlGrid && finaleTrack && finaleTrack.steps) {
        clearNode(hlGrid);
        finaleTrack.steps.slice(0, 4).forEach(function (step) {
          var card = el("article", "orch-card");
          var top = el("div", "orch-card-top");
          top.appendChild(el("h3", "orch-card-title", step.label || step.short_label));
          card.appendChild(top);

          var badges = el("div", "orch-badge-row");
          badges.appendChild(el("span", modeBadgeClass(step.evidence_mode), step.evidence_mode || ""));
          badges.appendChild(el("span", phaseBadgeClass(step.study_phase), step.study_phase || ""));
          badges.appendChild(el("span", "orch-badge", step.status_tag || ""));
          badges.appendChild(el("span", shaBadgeClass(step.sha256_verification), step.sha256_verification || ""));
          card.appendChild(badges);

          var mg = el("div", "orch-metrics-mini");
          (step.metrics || []).forEach(function (m) {
            var ch = el("div", "orch-metric-chip");
            ch.appendChild(el("span", "k", m.k || ""));
            ch.appendChild(el("span", "v", m.v || "—"));
            mg.appendChild(ch);
          });
          card.appendChild(mg);
          if (step.note) card.appendChild(el("p", "orch-note", step.note));

          var foot = el("div", "orch-panel-links");
          foot.appendChild(
            el("span", "orch-sha-text", "SHA-256: " + shortSha(step.receipt_sha256), {
              title: step.receipt_sha256 || ""
            })
          );
          card.appendChild(foot);
          hlGrid.appendChild(card);
        });
      }

      // Explicit negative / exploration disclosures (zero hidden caveats).
      var discUl = document.getElementById("orch-disclosure-list");
      if (discUl) {
        clearNode(discUl);
        var h5 = manifest.live_h5_board50_disclosure || {};
        var purist = manifest.strict_purist_12of22_integrity || {};
        var items = [
          "Live-H5 F60 (" + (h5.r2_audit_verdict || "AUDIT #50") + "): live_measurement_eligible=" +
            String(h5.live_measurement_eligible) + ", system_a_uncontaminated=" +
            String(h5.system_a_uncontaminated) + " — mid-batch thermal guard lag (" +
            (h5.mid_batch_lag_disclosure || "~82 s past first >85 C reading") + "); B/C ran 0/16 requests.",
          "H4C-Gen4 onboarding: overall 3/4 PASS (Node 4: 75.44× error reduction), but unseen-host replication is 1/2 (Nodes 1 & 4 are development hosts; Gen 2 11.92% FAIL, Gen 3 10.73% PARTIAL).",
          "Strict Purist 12/22 leaderboard untouched (modified=" + String(purist.primary_leaderboard_modified) +
            "): H4B T5 NPU+Arc stays EXPLORATION and excluded from primary scoring.",
          "USB-C 10-node ring confirmation preserves QUALIFIED_OR_NOT_SUPPORTED (all_aa_passed=False); Passive-T4 Node A 2-node nested RMSE (4.98 °C) exceeds preregistered 3.5 °C target.",
          "Local-only staging pack: push_performed=" + String(manifest.push_performed) +
            ", deploy_performed=" + String(manifest.deploy_performed) +
            ", active_sha256_drift_count=" + String(manifest.active_sha256_drift_count) +
            ", superseded_sha256_drift_count=" + String(manifest.superseded_sha256_drift_count) + "."
        ];
        items.forEach(function (txt) { discUl.appendChild(el("li", "", txt)); });
      }

      var cardsContainer = document.getElementById("orch-home-cards-grid");
      var cardsCount = document.getElementById("orch-home-cards-count");
      if (cardsCount) cardsCount.textContent = (archCards.cards || []).length + " panel cards synced";
      if (cardsContainer) renderCardsGrid(cardsContainer, archCards.cards || [], { focusPanel: false });
    }).catch(function (err) {
      var st = document.getElementById("orch-home-status");
      if (st) st.textContent = "Orchestra campaign data unavailable (" + err.message + ").";
    });
  }

  function initArchitecture() {
    var root = document.getElementById("orchestra-replay");
    if (!root) return;

    Promise.all([
      fetchJson("./data/orchestra_replay_pack.json"),
      fetchJson("./data/orchestra_architecture_cards.json"),
      fetchJson("./data/orchestra_sync_manifest.json")
    ]).then(function (results) {
      var replayPack = results[0];
      var archCards = results[1];
      var manifest = results[2];

      var tracks = replayPack.experiments || [];
      if (!tracks.length) return;

      var badgeEl = document.getElementById("orch-arch-summary");
      if (badgeEl) {
        badgeEl.textContent =
          tracks.length + " tracks · " + ((replayPack.summary && replayPack.summary.total_steps) || 0) +
          " steps · " + (archCards.cards || []).length + " panel cards · " +
          ((manifest.catalog_summary && manifest.catalog_summary.total_entries) || 0) + " synced entries";
      }

      // Default to Track 5 (live-finale-f59-f60-20261221) to showcase the latest live campaign receipts.
      var activeTrackIdx = 0;
      for (var i = 0; i < tracks.length; i += 1) {
        if (tracks[i].id === "live-finale-f59-f60-20261221") {
          activeTrackIdx = i;
          break;
        }
      }
      var activeStepIdx = 0;

      var trackBar = document.getElementById("orch-track-bar");
      var scrub = document.getElementById("orch-replay-scrubber");
      var prevBtn = document.getElementById("orch-replay-prev");
      var nextBtn = document.getElementById("orch-replay-next");

      function renderStep() {
        var tr = tracks[activeTrackIdx];
        if (!tr || !tr.steps || !tr.steps.length) return;
        activeStepIdx = Math.max(0, Math.min(activeStepIdx, tr.steps.length - 1));
        var step = tr.steps[activeStepIdx];

        document.getElementById("orch-track-title").textContent = tr.title || tr.id;
        document.getElementById("orch-track-disclaimer").textContent = tr.disclaimer || "";
        document.getElementById("orch-step-label").textContent = step.label || step.short_label || "";
        document.getElementById("orch-step-badge").textContent = (activeStepIdx + 1) + " / " + tr.steps.length;

        var bRow = document.getElementById("orch-step-badges");
        clearNode(bRow);
        bRow.appendChild(el("span", modeBadgeClass(step.evidence_mode), step.evidence_mode || ""));
        bRow.appendChild(el("span", phaseBadgeClass(step.study_phase), step.study_phase || ""));
        bRow.appendChild(el("span", "orch-badge", step.status_tag || ""));
        if (step.sha256_verification) {
          bRow.appendChild(el("span", shaBadgeClass(step.sha256_verification), step.sha256_verification));
        }

        var mGrid = document.getElementById("orch-step-metrics");
        clearNode(mGrid);
        (step.metrics || []).forEach(function (m) {
          var ch = el("div", "orch-metric-chip");
          ch.appendChild(el("span", "k", m.k || ""));
          ch.appendChild(el("span", "v", m.v || "—"));
          mGrid.appendChild(ch);
        });

        document.getElementById("orch-step-note").textContent = step.note || "";
        var shaEl = document.getElementById("orch-step-sha");
        if (shaEl) {
          shaEl.textContent = step.receipt_sha256 ? "Receipt SHA-256: " + shortSha(step.receipt_sha256) : "Receipt SHA-256: Unavailable";
          shaEl.setAttribute("title", step.receipt_sha256 || "");
        }

        var pLinks = document.getElementById("orch-step-panels");
        clearNode(pLinks);
        (step.active_panels || []).forEach(function (pid) {
          var btn = el("button", "orch-mini-btn", "Highlight panel: " + pid, { type: "button" });
          btn.addEventListener("click", function () {
            if (window.__archBlueprint) {
              window.__archBlueprint.focusPanel(pid, 2.0);
              window.__archBlueprint.selectPanel(pid);
            }
            var ws = document.getElementById("arch-workspace");
            if (ws) ws.scrollIntoView({ behavior: "smooth", block: "start" });
          });
          pLinks.appendChild(btn);
        });

        if (scrub) {
          scrub.max = String(tr.steps.length - 1);
          scrub.value = String(activeStepIdx);
        }
        if (trackBar) {
          Array.prototype.slice.call(trackBar.querySelectorAll(".orch-track-btn")).forEach(function (b, idx) {
            var on = idx === activeTrackIdx;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-pressed", on ? "true" : "false");
          });
        }
      }

      if (trackBar) {
        clearNode(trackBar);
        tracks.forEach(function (tr, idx) {
          var label = (tr.short_title || tr.title || tr.id) + " (" + (tr.steps ? tr.steps.length : 0) + ")";
          var b = el("button", "orch-track-btn", label, {
            type: "button",
            "data-orch-track-id": tr.id,
            "aria-pressed": idx === activeTrackIdx ? "true" : "false"
          });
          b.addEventListener("click", function () {
            activeTrackIdx = idx;
            activeStepIdx = 0;
            renderStep();
          });
          trackBar.appendChild(b);
        });
      }

      if (prevBtn) {
        prevBtn.addEventListener("click", function () {
          activeStepIdx -= 1;
          renderStep();
        });
      }
      if (nextBtn) {
        nextBtn.addEventListener("click", function () {
          activeStepIdx += 1;
          renderStep();
        });
      }
      if (scrub) {
        scrub.addEventListener("input", function () {
          activeStepIdx = Number(scrub.value) || 0;
          renderStep();
        });
      }

      renderStep();

      var cardsContainer = document.getElementById("orch-arch-cards-grid");
      if (cardsContainer) {
        renderCardsGrid(cardsContainer, archCards.cards || [], { focusPanel: true });
      }
    }).catch(function (err) {
      var badgeEl = document.getElementById("orch-arch-summary");
      if (badgeEl) badgeEl.textContent = "Orchestra replay pack unavailable (" + err.message + ").";
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    initHome();
    initArchitecture();
  });
})();
