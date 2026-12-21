/* Boylenet Labs V2.5 — Explorer Orchestra Campaign Supplement Controller
 * Keeps V2.4 explorer.js and comparable-workload chart groups untouched.
 * Safe DOM APIs only (zero innerHTML), zero external deps, strict CSP compatible.
 */
(() => {
  "use strict";

  const PAGE_SIZE = 40;
  const state = {
    source: "baseline",
    entries: [],
    summary: {},
    search: "",
    division: "",
    shaFilter: "",
    chip: "all",
    page: 1,
    filtered: [],
  };

  function el(tag, className, text, attrs) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== null && v !== undefined) node.setAttribute(k, String(v));
      }
    }
    return node;
  }

  function clearNode(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function modeClass(mode) {
    if (mode === "LIVE_MEASURED") return "orch-badge is-live";
    if (mode === "MODEL_SIMULATED") return "orch-badge is-sim";
    return "orch-badge is-warn";
  }

  function phaseClass(phase) {
    return phase === "CONFIRMATION" ? "orch-badge is-confirm" : "orch-badge is-explore";
  }

  function shaClass(s) {
    if (s === "VERIFIED_LOCAL_MATCH" || s === "VERIFIED_MANIFEST") return "orch-badge is-live";
    if (s === "SHA256_DRIFT") return "orch-badge is-warn";
    return "orch-badge";
  }

  function switchSource(src) {
    state.source = src === "orchestra" ? "orchestra" : "baseline";
    const isOrch = state.source === "orchestra";
    const baseTab = document.getElementById("tab-src-baseline");
    const orchTab = document.getElementById("tab-src-orchestra");
    const basePanel = document.getElementById("baseline-explorer-panel");
    const orchPanel = document.getElementById("orch-explorer-panel");

    if (baseTab) {
      baseTab.classList.toggle("is-active", !isOrch);
      baseTab.setAttribute("aria-selected", !isOrch ? "true" : "false");
    }
    if (orchTab) {
      orchTab.classList.toggle("is-active", isOrch);
      orchTab.setAttribute("aria-selected", isOrch ? "true" : "false");
    }
    if (basePanel) basePanel.hidden = isOrch;
    if (orchPanel) orchPanel.hidden = !isOrch;

    try {
      const u = new URL(window.location.href);
      if (isOrch) u.searchParams.set("source", "orchestra");
      else u.searchParams.delete("source");
      window.history.replaceState({}, "", u.toString());
    } catch (_err) { /* ignore */ }
  }

  function openDetail(entry) {
    const modal = document.getElementById("orch-detail-modal");
    const backdrop = document.getElementById("orch-detail-backdrop");
    const title = document.getElementById("orch-detail-title");
    const body = document.getElementById("orch-detail-body");
    if (!modal || !backdrop || !body) return;

    title.textContent = entry.title || entry.id;
    clearNode(body);

    const kv = el("div", "orch-detail-kv");
    const fields = [
      ["Entry ID", entry.id],
      ["Division", entry.division],
      ["Source Table", entry.source_table],
      ["Evidence Mode", entry.evidence_mode],
      ["Study Phase", entry.study_phase],
      ["Status", entry.status],
      ["SHA-256 Check", entry.sha256_verification],
      ["Receipt SHA-256", entry.receipt_sha256 || "Unavailable"],
      ["Power Boundary", entry.power_boundary || "N/A"],
      ["AC Wall Meter?", entry.is_ac_wall === true ? "Yes" : entry.is_ac_wall === false ? "No" : "N/A"],
      ["Timestamp (UTC)", entry.timestamp_utc || "N/A"],
      ["Superseded By", entry.superseded_by || "None"],
    ];
    for (const [k, v] of fields) {
      const item = el("div", "item");
      item.appendChild(el("span", "k", k));
      item.appendChild(el("span", "v mono", v || "—"));
      kv.appendChild(item);
    }
    body.appendChild(kv);

    if (entry.hardware) {
      body.appendChild(el("h3", "orch-card-title", "Hardware"));
      body.appendChild(el("p", "orch-note", entry.hardware));
    }
    if (entry.workload) {
      body.appendChild(el("h3", "orch-card-title", "Workload"));
      body.appendChild(el("p", "orch-note", entry.workload));
    }
    if (entry.outcome_summary) {
      body.appendChild(el("h3", "orch-card-title", "Outcome Summary"));
      body.appendChild(el("p", "orch-note", entry.outcome_summary));
    }
    if (entry.source_ref) {
      body.appendChild(el("h3", "orch-card-title", "Sanitized Source Reference"));
      body.appendChild(el("p", "orch-sha-text", entry.source_ref));
    }
    if (Array.isArray(entry.caveats) && entry.caveats.length) {
      body.appendChild(el("h3", "orch-card-title", "Caveats & Audit Notes"));
      const ul = el("ul", "orch-caveat-ul");
      for (const c of entry.caveats) ul.appendChild(el("li", "", c));
      body.appendChild(ul);
    }

    backdrop.classList.remove("hidden");
    modal.classList.remove("hidden");
    const closeBtn = document.getElementById("orch-detail-close");
    if (closeBtn) closeBtn.focus();
  }

  function closeDetail() {
    const modal = document.getElementById("orch-detail-modal");
    const backdrop = document.getElementById("orch-detail-backdrop");
    if (modal) modal.classList.add("hidden");
    if (backdrop) backdrop.classList.add("hidden");
  }

  function computeFiltered() {
    const q = state.search.trim().toLowerCase();
    return state.entries.filter((e) => {
      if (state.division && e.division !== state.division) return false;
      if (state.shaFilter && e.sha256_verification !== state.shaFilter) return false;
      if (state.chip === "LIVE_MEASURED" || state.chip === "MODEL_SIMULATED" || state.chip === "CALIBRATED_ROOFLINE") {
        if (e.evidence_mode !== state.chip) return false;
      } else if (state.chip === "EXPLORATION" || state.chip === "CONFIRMATION") {
        if (e.study_phase !== state.chip) return false;
      }
      if (q) {
        const hay = [
          e.id,
          e.title,
          e.division,
          e.outcome_summary,
          e.hardware,
          e.workload,
          e.source_ref,
          Array.isArray(e.caveats) ? e.caveats.join(" ") : "",
        ].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderTable() {
    const tbody = document.getElementById("orch-tbody");
    const cap = document.getElementById("orch-table-caption");
    const pageInfo = document.getElementById("orch-page-info");
    const prevBtn = document.getElementById("orch-prev");
    const nextBtn = document.getElementById("orch-next");
    if (!tbody) return;

    const matched = computeFiltered();
    state.filtered = matched;
    const totalPages = Math.max(1, Math.ceil(matched.length / PAGE_SIZE));
    state.page = Math.max(1, Math.min(state.page, totalPages));
    const start = (state.page - 1) * PAGE_SIZE;
    const slice = matched.slice(start, start + PAGE_SIZE);

    clearNode(tbody);
    if (!slice.length) {
      const tr = el("tr");
      const td = el("td", "panel-sub", "No Orchestra entries match the active filters.", { colspan: "6" });
      tr.appendChild(td);
      tbody.appendChild(tr);
    } else {
      for (const e of slice) {
        const tr = el("tr", "orch-exp-row", null, { tabindex: "0" });
        const tdTitle = el("td");
        tdTitle.appendChild(el("div", "", e.title || e.id));
        tdTitle.appendChild(el("div", "orch-sha-text", e.id));
        tr.appendChild(tdTitle);
        tr.appendChild(el("td", "mono", e.division || "—"));
        const tdMode = el("td");
        tdMode.appendChild(el("span", modeClass(e.evidence_mode), e.evidence_mode || "—"));
        tr.appendChild(tdMode);
        const tdPhase = el("td");
        tdPhase.appendChild(el("span", phaseClass(e.study_phase), e.study_phase || "—"));
        tr.appendChild(tdPhase);
        tr.appendChild(el("td", "mono", e.status || "—"));
        const tdSha = el("td");
        tdSha.appendChild(el("span", shaClass(e.sha256_verification), e.sha256_verification || "—"));
        tr.appendChild(tdSha);

        tr.addEventListener("click", () => openDetail(e));
        tr.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            openDetail(e);
          }
        });
        tbody.appendChild(tr);
      }
    }

    if (cap) {
      cap.textContent = `Showing ${slice.length} of ${matched.length} matched (${state.entries.length} total) — click any row for SHA-256 provenance.`;
    }
    if (pageInfo) pageInfo.textContent = `Page ${state.page} of ${totalPages}`;
    if (prevBtn) prevBtn.disabled = state.page <= 1;
    if (nextBtn) nextBtn.disabled = state.page >= totalPages;
  }

  function wireEvents() {
    const baseTab = document.getElementById("tab-src-baseline");
    const orchTab = document.getElementById("tab-src-orchestra");
    if (baseTab) baseTab.addEventListener("click", () => switchSource("baseline"));
    if (orchTab) orchTab.addEventListener("click", () => switchSource("orchestra"));

    const searchEl = document.getElementById("orch-search");
    if (searchEl) {
      searchEl.addEventListener("input", (ev) => {
        state.search = ev.target.value;
        state.page = 1;
        renderTable();
      });
    }
    const divEl = document.getElementById("orch-filter-division");
    if (divEl) {
      divEl.addEventListener("change", (ev) => {
        state.division = ev.target.value;
        state.page = 1;
        renderTable();
      });
    }
    const shaEl = document.getElementById("orch-filter-sha");
    if (shaEl) {
      shaEl.addEventListener("change", (ev) => {
        state.shaFilter = ev.target.value;
        state.page = 1;
        renderTable();
      });
    }
    for (const btn of document.querySelectorAll("#orch-mode-chips .chip")) {
      btn.addEventListener("click", () => {
        state.chip = btn.dataset.orchChip || "all";
        for (const other of document.querySelectorAll("#orch-mode-chips .chip")) {
          const on = other === btn;
          other.classList.toggle("is-active", on);
          other.setAttribute("aria-pressed", on ? "true" : "false");
        }
        state.page = 1;
        renderTable();
      });
    }
    const resetBtn = document.getElementById("orch-reset");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        state.search = "";
        state.division = "";
        state.shaFilter = "";
        state.chip = "all";
        state.page = 1;
        if (searchEl) searchEl.value = "";
        if (divEl) divEl.value = "";
        if (shaEl) shaEl.value = "";
        for (const other of document.querySelectorAll("#orch-mode-chips .chip")) {
          const on = other.dataset.orchChip === "all";
          other.classList.toggle("is-active", on);
          other.setAttribute("aria-pressed", on ? "true" : "false");
        }
        renderTable();
      });
    }
    const prevBtn = document.getElementById("orch-prev");
    const nextBtn = document.getElementById("orch-next");
    if (prevBtn) prevBtn.addEventListener("click", () => { if (state.page > 1) { state.page -= 1; renderTable(); } });
    if (nextBtn) nextBtn.addEventListener("click", () => { state.page += 1; renderTable(); });

    const closeBtn = document.getElementById("orch-detail-close");
    const backdrop = document.getElementById("orch-detail-backdrop");
    if (closeBtn) closeBtn.addEventListener("click", closeDetail);
    if (backdrop) backdrop.addEventListener("click", closeDetail);
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") closeDetail();
    });
  }

  async function boot() {
    wireEvents();
    const params = new URLSearchParams(window.location.search);
    if (params.get("source") === "orchestra") switchSource("orchestra");

    try {
      const resp = await fetch("../data/orchestra_catalog_supplement.json", { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const supp = await resp.json();
      state.entries = supp.entries || [];
      state.summary = supp.summary || {};

      const total = state.summary.total_entries || state.entries.length;
      const byMode = state.summary.by_evidence_mode || {};
      const byPhase = state.summary.by_study_phase || {};
      const byDiv = state.summary.by_division || {};

      const tabCount = document.getElementById("tab-orch-count");
      if (tabCount) tabCount.textContent = String(total);
      const pill = document.getElementById("src-total-pill");
      if (pill) pill.textContent = `590 baseline + ${total} Orchestra (${590 + total} total)`;

      const setTxt = (id, v) => { const n = document.getElementById(id); if (n) n.textContent = String(v); };
      setTxt("orch-exp-total", total);
      setTxt("orch-exp-schema", supp.schema || "orchestra supplement");
      setTxt("orch-exp-live", byMode.LIVE_MEASURED || 0);
      setTxt("orch-exp-confirm", byPhase.CONFIRMATION || 0);
      setTxt("orch-exp-explore-sub", `${byPhase.EXPLORATION || 0} exploration`);
      setTxt("orch-exp-model", (byMode.MODEL_SIMULATED || 0) + (byMode.CALIBRATED_ROOFLINE || 0));
      setTxt(
        "orch-exp-manifest-note",
        `Loaded ${total} entries (${supp.generated_utc || "synced"}) · zero_fabricated_telemetry=${String(supp.zero_fabricated_telemetry)} · strict_purist_12of22_separated=${String(supp.strict_purist_12of22_separated)}.`
      );

      const divSel = document.getElementById("orch-filter-division");
      if (divSel) {
        clearNode(divSel);
        divSel.appendChild(el("option", null, "All Divisions", { value: "" }));
        for (const div of Object.keys(byDiv).sort()) {
          divSel.appendChild(el("option", null, `${div} (${byDiv[div]})`, { value: div }));
        }
      }

      renderTable();
    } catch (err) {
      const note = document.getElementById("orch-exp-manifest-note");
      if (note) note.textContent = `Could not load Orchestra supplement (${err.message}).`;
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
