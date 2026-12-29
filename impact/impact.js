/* Boylenet Labs — Research Impact Dashboard & Interactive Evolution Timeline
 * Pure vanilla ES2022 · zero external deps · DOM APIs only · zero inline styles.
 * Strict CSP safe and offline file:// ready via window.BOYLENET_IMPACT_DATA.
 */
(function () {
  "use strict";

  const DATA = window.BOYLENET_IMPACT_DATA;
  const SVG_NS = "http://www.w3.org/2000/svg";

  if (!DATA || !DATA.kpis) {
    return;
  }

  const state = {
    view: "impact",
    theme: "dark",
    domain: "all",
    itemType: "all",
    query: "",
    includeNonExternal: false,
    track: "all",
    outcome: "all",
    layout: "vertical",
    selectedMilestoneId: DATA.timeline_milestones[0] ? DATA.timeline_milestones[0].id : null,
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  function svgEl(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        node.setAttribute(k, String(v));
      }
    }
    return node;
  }

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function externalLink(href, text, className) {
    const a = el("a", className || "", text);
    a.setAttribute("href", href);
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener noreferrer");
    return a;
  }

  function setText(id, value) {
    const node = document.getElementById(id);
    if (node) {
      node.textContent = String(value);
    }
  }

  function niceMax(maxVal) {
    if (maxVal <= 0) return 5;
    if (maxVal <= 6) return Math.ceil(maxVal);
    if (maxVal <= 12) return Math.ceil(maxVal / 2) * 2;
    if (maxVal <= 25) return Math.ceil(maxVal / 5) * 5;
    if (maxVal <= 100) return Math.ceil(maxVal / 20) * 20;
    return Math.ceil(maxVal / 100) * 100;
  }

  function makeTicks(axisMax) {
    if (axisMax <= 6) {
      const out = [];
      for (let i = 0; i <= axisMax; i += 1) out.push(i);
      return out;
    }
    const step = axisMax / 4;
    const out = [];
    for (let i = 0; i <= 4; i += 1) out.push(Math.round(i * step));
    return Array.from(new Set(out));
  }

  /* Theme */
  function loadTheme() {
    try {
      const saved = window.localStorage.getItem("boylenet-labs-theme");
      if (saved === "light" || saved === "dark") {
        return saved;
      }
    } catch (_err) {
      /* Ignore storage restrictions on file:// */
    }
    return "dark";
  }

  function applyTheme(theme) {
    state.theme = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", state.theme);
    const btn = document.getElementById("theme-toggle");
    if (btn) {
      btn.textContent = state.theme === "dark" ? "Light Mode" : "Dark Mode";
      btn.setAttribute("aria-pressed", state.theme === "light" ? "true" : "false");
    }
    try {
      window.localStorage.setItem("boylenet-labs-theme", state.theme);
    } catch (_err) {
      /* Ignore storage restrictions on file:// */
    }
  }

  /* View Tabs */
  function setView(viewName) {
    state.view = viewName === "timeline" ? "timeline" : "impact";
    const tabImpact = document.getElementById("tab-impact");
    const tabTimeline = document.getElementById("tab-timeline");
    const panelImpact = document.getElementById("view-impact");
    const panelTimeline = document.getElementById("view-timeline");

    const isImpact = state.view === "impact";
    tabImpact.classList.toggle("is-active", isImpact);
    tabImpact.setAttribute("aria-selected", isImpact ? "true" : "false");
    tabTimeline.classList.toggle("is-active", !isImpact);
    tabTimeline.setAttribute("aria-selected", !isImpact ? "true" : "false");
    panelImpact.hidden = !isImpact;
    panelTimeline.hidden = isImpact;
  }

  /* Populate Header Metadata & KPI Strip */
  function renderHeaderAndKpis() {
    const k = DATA.kpis;
    setText("last-synced", DATA.last_synced_utc);
    const shortSha = DATA.source_provenance.contributions_catalog_sha256.slice(0, 12);
    setText("provenance-hash", "catalog SHA-256: " + shortSha);

    const banner = document.getElementById("honesty-banner-text");
    clearNode(banner);
    banner.appendChild(document.createTextNode("Zero fabricated adoption: "));
    banner.appendChild(el("strong", "", k.external_prs_merged + " merged external PRs"));
    banner.appendChild(document.createTextNode(" and "));
    banner.appendChild(
      el("strong", "", k.independently_reproduced + " independently reproduced")
    );
    banner.appendChild(
      document.createTextNode(
        " catalog entries so far. Internal org merges (" +
          k.org_merged_total +
          ") and locally verified drafts (" +
          k.local_pending_total +
          ") are tracked separately from live external contributions."
      )
    );

    setText("kpi-external-total", k.external_total);
    const closedPrs = k.external_prs_closed_unmerged || 0;
    const extBreakdownParts = [
      k.external_prs_merged + " merged",
      k.external_prs_submitted + " open",
    ];
    if (closedPrs > 0) {
      extBreakdownParts.push(closedPrs + " closed/unmerged");
    }
    extBreakdownParts.push(
      k.external_issues + (k.external_issues === 1 ? " issue" : " issues")
    );
    extBreakdownParts.push(
      k.external_comments + (k.external_comments === 1 ? " comment" : " comments")
    );
    setText("kpi-external-breakdown", extBreakdownParts.join(" · "));
    setText("kpi-external-merged", k.external_prs_merged);
    setText(
      "kpi-external-merged-note",
      k.external_prs_submitted +
        " open PRs await review" +
        (closedPrs > 0 ? " · " + closedPrs + " closed/unmerged" : "")
    );
    setText("kpi-external-repos", k.unique_external_repo_slugs);
    setText(
      "kpi-external-repos-note",
      k.unique_upstream_projects + " projects (oneDNN under 2 org slugs)"
    );
    setText("kpi-org-repos", k.published_org_repos);
    setText("kpi-board-papers", k.audited_preprints + " audited preprints");
    setText("kpi-benchmarks", k.validated_benchmark_entries);
    setText("kpi-datasets", k.source_datasets + " source datasets");
    setText("kpi-opsec-findings", k.opsec_findings);
    setText(
      "kpi-opsec-controls",
      k.opsec_rules_fired + "/" + k.opsec_rules_total + " positive controls fired"
    );

    setText(
      "include-non-external-label",
      "Show separated non-external (" +
        k.local_pending_total +
        " local + " +
        k.org_merged_total +
        " org)"
    );
    setText("gates-count-badge", DATA.pre_submission_gates.length + " gates");
    setText(
      "benchmark-integrity-note",
      "Strict RFC 8259 receipts: " +
        k.source_datasets +
        "/" +
        k.source_datasets +
        " · binary GiB checks: " +
        k.binary_gib_entries_checked +
        " · RAPL wall-label violations: 0 · independently reproduced: " +
        k.independently_reproduced
    );
  }

  /* Chart A: Zero-Origin Stacked Horizontal Bar Chart by Domain */
  function renderDomainChart() {
    const wrap = document.getElementById("chart-domains");
    clearNode(wrap);

    const rows = DATA.domain_breakdown;
    const w = 600;
    const labelW = 224;
    const rightPad = 42;
    const topPad = 14;
    const rowH = 38;
    const barH = 20;
    const plotW = w - labelW - rightPad;
    const h = topPad + rows.length * rowH + 34;

    const maxVal = niceMax(Math.max(...rows.map((r) => r.total), 1));
    const ticks = makeTicks(maxVal);

    const svg = svgEl("svg", {
      viewBox: "0 0 " + w + " " + h,
      class: "chart-svg",
      role: "img",
      "aria-label":
        "Zero-origin stacked bar chart of " +
        DATA.kpis.external_total +
        " external contributions by domain",
    });

    ticks.forEach((t) => {
      const x = labelW + (t / maxVal) * plotW;
      svg.appendChild(
        svgEl("line", {
          x1: x,
          y1: topPad,
          x2: x,
          y2: topPad + rows.length * rowH,
          class: t === 0 ? "chart-axis-line" : "chart-grid-line",
        })
      );
      const lbl = svgEl("text", {
        x: x,
        y: topPad + rows.length * rowH + 18,
        "text-anchor": "middle",
        class: "chart-tick-label",
      });
      lbl.textContent = String(t);
      svg.appendChild(lbl);
    });

    rows.forEach((r, idx) => {
      const y = topPad + idx * rowH;
      const barY = y + (rowH - barH) / 2;
      const group = svgEl("g", {
        class: "chart-row-hit" + (state.domain === r.domain ? " is-selected" : ""),
        role: "button",
        tabindex: "0",
        "aria-label":
          r.domain + ": " + r.total + " total (" + r.prs + " PRs, " + r.issues + " issues, " + r.comments + " comments). Click to filter.",
      });

      group.appendChild(
        svgEl("rect", {
          x: 2,
          y: y + 2,
          width: w - 4,
          height: rowH - 4,
          rx: 6,
          class: "chart-row-bg",
        })
      );

      const textNode = svgEl("text", {
        x: labelW - 10,
        y: barY + barH / 2 + 4,
        "text-anchor": "end",
        class: "chart-row-label",
      });
      textNode.textContent = r.domain;
      group.appendChild(textNode);

      let cursorX = labelW;
      const segments = [
        { val: r.prs, cls: "chart-bar-pr" },
        { val: r.issues, cls: "chart-bar-issue" },
        { val: r.comments, cls: "chart-bar-comment" },
      ];
      segments.forEach((seg) => {
        if (seg.val <= 0) return;
        const segW = (seg.val / maxVal) * plotW;
        group.appendChild(
          svgEl("rect", {
            x: cursorX,
            y: barY,
            width: Math.max(segW - 1, 2),
            height: barH,
            rx: 2,
            class: seg.cls,
          })
        );
        cursorX += segW;
      });

      const valText = svgEl("text", {
        x: Math.min(cursorX + 8, w - 8),
        y: barY + barH / 2 + 4,
        "text-anchor": "start",
        class: "chart-value-label",
      });
      valText.textContent = String(r.total);
      group.appendChild(valText);

      const toggle = () => {
        state.domain = state.domain === r.domain ? "all" : r.domain;
        renderDomainChart();
        renderFilterPills();
        renderContribTable();
      };
      group.addEventListener("click", toggle);
      group.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          toggle();
        }
      });

      svg.appendChild(group);
    });

    wrap.appendChild(svg);
  }

  /* Chart B: Zero-Origin External Funnel vs Separated Non-External */
  function renderFunnelChart() {
    const wrap = document.getElementById("chart-funnel");
    clearNode(wrap);

    const k = DATA.kpis;
    const closedPrs = k.external_prs_closed_unmerged || 0;
    const rows = [
      { kind: "kicker", label: "EXTERNAL UPSTREAM (" + k.external_total + " TOTAL)" },
      { label: "Open PRs (Submitted)", val: k.external_prs_submitted, cls: "chart-bar-pr" },
      { label: "Technical Comments", val: k.external_comments, cls: "chart-bar-comment" },
      { label: "Open Issues / Repros", val: k.external_issues, cls: "chart-bar-issue" },
      ...(closedPrs > 0
        ? [{ label: "Closed PRs (Unmerged)", val: closedPrs, cls: "chart-bar-danger" }]
        : []),
      { label: "Merged External PRs", val: k.external_prs_merged, cls: "zero" },
      { kind: "divider" },
      { kind: "kicker", label: "SEPARATED (NEVER POOLED)" },
      { label: "Local Pending Drafts", val: k.local_pending_total, cls: "chart-bar-sky", muted: true },
      { label: "Org PRs Merged", val: k.org_merged_total, cls: "chart-bar-sky", muted: true },
    ];

    const w = 560;
    const labelW = 190;
    const rightPad = 56;
    const plotW = w - labelW - rightPad;
    const maxVal = niceMax(
      Math.max(
        k.external_prs_submitted,
        k.external_comments,
        k.org_merged_total,
        1
      )
    );
    const ticks = makeTicks(maxVal);

    let y = 10;
    const laidOut = rows.map((r) => {
      if (r.kind === "kicker") {
        const out = { ...r, y, h: 18 };
        y += 20;
        return out;
      }
      if (r.kind === "divider") {
        const out = { ...r, y: y + 6, h: 12 };
        y += 14;
        return out;
      }
      const out = { ...r, y, h: 28 };
      y += 28;
      return out;
    });
    const axisBottom = y + 4;
    const h = axisBottom + 26;

    const svg = svgEl("svg", {
      viewBox: "0 0 " + w + " " + h,
      class: "chart-svg",
      role: "img",
      "aria-label":
        "Zero-origin chart comparing external upstream counts including " +
        k.external_prs_merged +
        " merged external PRs against separated internal counts",
    });

    ticks.forEach((t) => {
      const x = labelW + (t / maxVal) * plotW;
      svg.appendChild(
        svgEl("line", {
          x1: x,
          y1: 12,
          x2: x,
          y2: axisBottom,
          class: t === 0 ? "chart-axis-line" : "chart-grid-line",
        })
      );
      const lbl = svgEl("text", {
        x,
        y: axisBottom + 18,
        "text-anchor": "middle",
        class: "chart-tick-label",
      });
      lbl.textContent = String(t);
      svg.appendChild(lbl);
    });

    laidOut.forEach((r) => {
      if (r.kind === "kicker") {
        const t = svgEl("text", {
          x: 8,
          y: r.y + 13,
          class: "chart-section-kicker",
        });
        t.textContent = r.label;
        svg.appendChild(t);
        return;
      }
      if (r.kind === "divider") {
        svg.appendChild(
          svgEl("line", {
            x1: 8,
            y1: r.y,
            x2: w - 8,
            y2: r.y,
            class: "chart-divider",
          })
        );
        return;
      }

      const barH = 16;
      const barY = r.y + (r.h - barH) / 2;
      const lbl = svgEl("text", {
        x: labelW - 10,
        y: barY + barH / 2 + 4,
        "text-anchor": "end",
        class: r.muted ? "chart-row-label-muted" : "chart-row-label",
      });
      lbl.textContent = r.label;
      svg.appendChild(lbl);

      const barW = (r.val / maxVal) * plotW;
      if (r.val === 0) {
        svg.appendChild(
          svgEl("line", {
            x1: labelW,
            y1: barY,
            x2: labelW,
            y2: barY + barH,
            class: "chart-bar-zero",
          })
        );
        const zeroTxt = svgEl("text", {
          x: labelW + 8,
          y: barY + barH / 2 + 4,
          class: "chart-value-label",
        });
        zeroTxt.textContent = "0 (none yet)";
        svg.appendChild(zeroTxt);
      } else {
        svg.appendChild(
          svgEl("rect", {
            x: labelW,
            y: barY,
            width: Math.max(barW, 3),
            height: barH,
            rx: 3,
            class: r.cls,
          })
        );
        const valTxt = svgEl("text", {
          x: labelW + barW + 8,
          y: barY + barH / 2 + 4,
          class: "chart-value-label",
        });
        valTxt.textContent = String(r.val);
        svg.appendChild(valTxt);
      }
    });

    wrap.appendChild(svg);
  }

  /* Chart C: Validated Benchmark Outcomes (590 entries, zero-origin) */
  function renderBenchmarkChart() {
    const wrap = document.getElementById("chart-benchmarks");
    clearNode(wrap);

    const rows = DATA.benchmark_status_breakdown;
    const classMap = {
      MEASURED: "chart-bar-pr",
      NEGATIVE_RESULT: "chart-bar-issue",
      SYNTHETIC_TRANSPORT: "chart-bar-comment",
      INCONCLUSIVE: "chart-bar-sky",
      SKIPPED_VRAM_SPILL: "chart-bar-danger",
    };

    const w = 540;
    const labelW = 152;
    const rightPad = 56;
    const topPad = 10;
    const rowH = 34;
    const barH = 18;
    const plotW = w - labelW - rightPad;
    const maxVal = niceMax(Math.max(...rows.map((r) => r.count), 1));
    const ticks = makeTicks(maxVal);
    const h = topPad + rows.length * rowH + 30;

    const svg = svgEl("svg", {
      viewBox: "0 0 " + w + " " + h,
      class: "chart-svg",
      role: "img",
      "aria-label":
        "Zero-origin bar chart of " +
        DATA.kpis.validated_benchmark_entries +
        " validated benchmark outcomes",
    });

    ticks.forEach((t) => {
      const x = labelW + (t / maxVal) * plotW;
      svg.appendChild(
        svgEl("line", {
          x1: x,
          y1: topPad,
          x2: x,
          y2: topPad + rows.length * rowH,
          class: t === 0 ? "chart-axis-line" : "chart-grid-line",
        })
      );
      const lbl = svgEl("text", {
        x,
        y: topPad + rows.length * rowH + 17,
        "text-anchor": "middle",
        class: "chart-tick-label",
      });
      lbl.textContent = String(t);
      svg.appendChild(lbl);
    });

    rows.forEach((r, idx) => {
      const y = topPad + idx * rowH;
      const barY = y + (rowH - barH) / 2;
      const lbl = svgEl("text", {
        x: labelW - 10,
        y: barY + barH / 2 + 4,
        "text-anchor": "end",
        class: "chart-row-label",
      });
      lbl.textContent = r.label;
      svg.appendChild(lbl);

      const barW = (r.count / maxVal) * plotW;
      svg.appendChild(
        svgEl("rect", {
          x: labelW,
          y: barY,
          width: Math.max(barW, 2),
          height: barH,
          rx: 3,
          class: classMap[r.key] || "chart-bar-pr",
        })
      );

      const valTxt = svgEl("text", {
        x: labelW + Math.max(barW, 2) + 8,
        y: barY + barH / 2 + 4,
        class: "chart-value-label",
      });
      valTxt.textContent = String(r.count);
      svg.appendChild(valTxt);
    });

    wrap.appendChild(svg);
  }

  /* Filter Pills */
  function renderFilterPills() {
    const domainWrap = document.getElementById("domain-filters");
    clearNode(domainWrap);
    const allDomainBtn = el(
      "button",
      "pill-btn" + (state.domain === "all" ? " is-active" : ""),
      "All Domains (" + DATA.kpis.external_total + ")"
    );
    allDomainBtn.type = "button";
    allDomainBtn.setAttribute("aria-pressed", state.domain === "all" ? "true" : "false");
    allDomainBtn.addEventListener("click", () => {
      state.domain = "all";
      renderDomainChart();
      renderFilterPills();
      renderContribTable();
    });
    domainWrap.appendChild(allDomainBtn);

    DATA.domain_breakdown.forEach((d) => {
      const active = state.domain === d.domain;
      const btn = el(
        "button",
        "pill-btn" + (active ? " is-active" : ""),
        d.domain + " (" + d.total + ")"
      );
      btn.type = "button";
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      btn.addEventListener("click", () => {
        state.domain = active ? "all" : d.domain;
        renderDomainChart();
        renderFilterPills();
        renderContribTable();
      });
      domainWrap.appendChild(btn);
    });

    const typeWrap = document.getElementById("type-filters");
    clearNode(typeWrap);
    const k = DATA.kpis;
    const closedPrs = k.external_prs_closed_unmerged || 0;
    const typeDefs = [
      { id: "all", label: "All Types" },
      {
        id: "pr",
        label:
          "PR (" +
          (k.external_prs_submitted + k.external_prs_merged + closedPrs) +
          ")",
      },
      { id: "issue", label: "Open Issue (" + k.external_issues + ")" },
      { id: "comment", label: "Comment (" + k.external_comments + ")" },
    ];
    typeDefs.forEach((td) => {
      const active = state.itemType === td.id;
      const btn = el("button", "pill-btn" + (active ? " is-active" : ""), td.label);
      btn.type = "button";
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      btn.addEventListener("click", () => {
        state.itemType = td.id;
        renderFilterPills();
        renderContribTable();
      });
      typeWrap.appendChild(btn);
    });
  }

  function itemTagClass(item) {
    if (item.scope === "local_pending") return "tag-orange";
    if (item.scope === "org_merged") return "tag-sky";
    if (item.item_class === "pr") return "tag-mint";
    if (item.item_class === "issue") return "tag-orange";
    return "tag-purple";
  }

  function statusTagClass(item) {
    if (item.scope === "org_merged") return "tag-sky";
    if (item.scope === "local_pending") return "tag-orange";
    return "tag-mint";
  }

  function renderContribTable() {
    const tbody = document.getElementById("contrib-tbody");
    const empty = document.getElementById("contrib-empty");
    clearNode(tbody);

    const pool = state.includeNonExternal
      ? DATA.external_contributions.concat(DATA.non_external_contributions)
      : DATA.external_contributions;

    const q = state.query.trim().toLowerCase();
    const filtered = pool.filter((item) => {
      if (state.domain !== "all" && item.domain !== state.domain) return false;
      if (state.itemType !== "all") {
        if (item.scope === "external" && item.item_class !== state.itemType) return false;
        if (item.scope !== "external") return false;
      }
      if (q) {
        const hay = (
          item.repo +
          " " +
          item.domain +
          " " +
          item.kind +
          " " +
          item.title +
          " " +
          item.evidence +
          " " +
          item.state_label
        ).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const scopeDesc = state.includeNonExternal
      ? "external + separated non-external"
      : "live external";
    setText(
      "contrib-count-label",
      "Showing " + filtered.length + " " + scopeDesc + (filtered.length === 1 ? " item" : " items")
    );

    if (filtered.length === 0) {
      empty.hidden = false;
      return;
    }
    empty.hidden = true;

    filtered.forEach((item) => {
      const tr = el("tr");

      const tdDomain = el("td");
      tdDomain.setAttribute("data-label", "Domain & Type");
      const stack1 = el("div", "cell-stack");
      stack1.appendChild(el("span", "cell-sub", item.domain));
      stack1.appendChild(el("span", "tag " + itemTagClass(item), item.kind));
      tdDomain.appendChild(stack1);

      const tdRepo = el("td");
      tdRepo.setAttribute("data-label", "Repository / Permalink");
      const stack2 = el("div", "cell-stack");
      stack2.appendChild(externalLink(item.url, item.repo + " ↗", "mono-link"));
      stack2.appendChild(el("span", "cell-sub", item.ext_repo));
      tdRepo.appendChild(stack2);

      const tdBody = el("td");
      tdBody.setAttribute("data-label", "Title & Evidence");
      const stack3 = el("div", "cell-stack");
      stack3.appendChild(el("span", "cell-title", item.title));
      stack3.appendChild(el("span", "cell-evidence", item.evidence));
      tdBody.appendChild(stack3);

      const tdStatus = el("td");
      tdStatus.setAttribute("data-label", "Status");
      tdStatus.appendChild(el("span", "tag " + statusTagClass(item), item.state_label));

      tr.appendChild(tdDomain);
      tr.appendChild(tdRepo);
      tr.appendChild(tdBody);
      tr.appendChild(tdStatus);
      tbody.appendChild(tr);
    });
  }

  function renderGates() {
    const grid = document.getElementById("gates-grid");
    clearNode(grid);

    const badgeMap = {
      blocked: "tag-danger",
      held: "tag-orange",
      scoped: "tag-purple",
      avoided: "tag-mint",
    };

    DATA.pre_submission_gates.forEach((g) => {
      const card = el("article", "gate-card");
      const head = el("div", "gate-head");
      head.appendChild(el("span", "tag " + (badgeMap[g.severity] || "tag-purple"), g.triage));
      head.appendChild(el("span", "gate-target", g.target));
      head.appendChild(el("span", "gate-reviewer", g.reviewer));
      card.appendChild(head);

      const blocker = el("p", "gate-body");
      blocker.appendChild(el("strong", "", "Caught: "));
      blocker.appendChild(document.createTextNode(g.blocker));
      card.appendChild(blocker);

      const action = el("p", "gate-body");
      action.appendChild(el("strong", "", "Resolution: "));
      action.appendChild(document.createTextNode(g.action));
      card.appendChild(action);

      card.appendChild(externalLink(g.url, g.url_label + " ↗", "gate-link"));
      grid.appendChild(card);
    });
  }

  function renderPapers() {
    const list = document.getElementById("papers-list");
    clearNode(list);

    DATA.papers.forEach((p) => {
      const isHeld = p.status !== "Published";
      const card = el("article", "paper-card" + (isHeld ? " is-held" : ""));
      card.appendChild(el("div", "paper-kicker", p.label));
      const h3 = el("h3");
      h3.appendChild(externalLink(p.url, p.title + " ↗"));
      card.appendChild(h3);
      card.appendChild(el("p", "", p.summary));
      card.appendChild(el("div", "paper-meta", p.metadata));
      list.appendChild(card);
    });
  }

  function renderPortfolio() {
    const tbody = document.getElementById("portfolio-tbody");
    clearNode(tbody);

    DATA.portfolio_repos.forEach((r) => {
      const tr = el("tr");

      const tdRepo = el("td");
      tdRepo.setAttribute("data-label", "Repository");
      tdRepo.appendChild(externalLink(r.url, r.repo + " ↗", "mono-link"));

      const tdRole = el("td");
      tdRole.setAttribute("data-label", "Role & License");
      const sRole = el("div", "cell-stack");
      sRole.appendChild(el("span", "cell-title", r.role));
      sRole.appendChild(el("span", "tag tag-purple", r.license));
      tdRole.appendChild(sRole);

      const tdRel = el("td");
      tdRel.setAttribute("data-label", "Release State");
      const sRel = el("div", "cell-stack");
      sRel.appendChild(el("span", "cell-title", r.release_version));
      const isPub = r.release_status.includes("Published");
      sRel.appendChild(el("span", "tag " + (isPub ? "tag-mint" : "tag-sky"), r.release_status));
      tdRel.appendChild(sRel);

      const tdCit = el("td");
      tdCit.setAttribute("data-label", "CITATION.cff / Zenodo");
      const sCit = el("div", "cell-stack");
      sCit.appendChild(el("span", "cell-evidence", "CFF: " + r.citation_cff));
      sCit.appendChild(el("span", "cell-evidence", "Zenodo: " + r.zenodo_json));
      tdCit.appendChild(sCit);

      const tdDoi = el("td");
      tdDoi.setAttribute("data-label", "DOI & Pinned Ref");
      const sDoi = el("div", "cell-stack");
      sDoi.appendChild(el("span", "tag tag-orange", r.doi_status));
      sDoi.appendChild(el("span", "cell-sub", "ref: " + r.pinned_ref));
      tdDoi.appendChild(sDoi);

      tr.appendChild(tdRepo);
      tr.appendChild(tdRole);
      tr.appendChild(tdRel);
      tr.appendChild(tdCit);
      tr.appendChild(tdDoi);
      tbody.appendChild(tr);
    });
  }

  /* VIEW 2: Timeline */
  function outcomeCategory(m) {
    if (m.outcome === "negative" || m.outcome === "postmortem") return "negative";
    if (m.outcome === "release") return "release";
    return "breakthrough";
  }

  function filteredMilestones() {
    return DATA.timeline_milestones.filter((m) => {
      if (state.track !== "all" && m.track !== state.track) return false;
      if (state.outcome !== "all" && outcomeCategory(m) !== state.outcome) return false;
      return true;
    });
  }

  function renderTimelineFilters() {
    const trackWrap = document.getElementById("track-filters");
    clearNode(trackWrap);

    const allBtn = el(
      "button",
      "pill-btn" + (state.track === "all" ? " is-active" : ""),
      "All Tracks (" + DATA.timeline_milestones.length + ")"
    );
    allBtn.type = "button";
    allBtn.setAttribute("aria-pressed", state.track === "all" ? "true" : "false");
    allBtn.addEventListener("click", () => {
      state.track = "all";
      renderTimeline();
    });
    trackWrap.appendChild(allBtn);

    DATA.timeline_tracks.forEach((tr) => {
      const count = DATA.timeline_milestones.filter((m) => m.track === tr).length;
      const active = state.track === tr;
      const btn = el("button", "pill-btn" + (active ? " is-active" : ""), tr + " (" + count + ")");
      btn.type = "button";
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      btn.addEventListener("click", () => {
        state.track = active ? "all" : tr;
        renderTimeline();
      });
      trackWrap.appendChild(btn);
    });

    const outWrap = document.getElementById("outcome-filters");
    clearNode(outWrap);
    const outDefs = [
      { id: "all", label: "All Outcomes" },
      { id: "breakthrough", label: "Breakthroughs & Fixes" },
      { id: "negative", label: "Negative Results & Postmortems" },
      { id: "release", label: "Releases & Open Source" },
    ];
    outDefs.forEach((od) => {
      const active = state.outcome === od.id;
      const btn = el("button", "pill-btn" + (active ? " is-active" : ""), od.label);
      btn.type = "button";
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      btn.addEventListener("click", () => {
        state.outcome = od.id;
        renderTimeline();
      });
      outWrap.appendChild(btn);
    });
  }

  function renderTimelineOutcomeChart(items) {
    const wrap = document.getElementById("chart-timeline-outcomes");
    clearNode(wrap);

    const rows = [
      {
        label: "Breakthroughs / Fixes",
        val: items.filter((m) => outcomeCategory(m) === "breakthrough").length,
        cls: "chart-bar-pr",
      },
      {
        label: "Setbacks / NO-GO / Errata",
        val: items.filter((m) => outcomeCategory(m) === "negative").length,
        cls: "chart-bar-issue",
      },
      {
        label: "Releases / Open Source",
        val: items.filter((m) => outcomeCategory(m) === "release").length,
        cls: "chart-bar-comment",
      },
    ];

    const w = 480;
    const labelW = 204;
    const rightPad = 36;
    const topPad = 10;
    const rowH = 30;
    const barH = 16;
    const plotW = w - labelW - rightPad;
    const maxVal = niceMax(Math.max(...rows.map((r) => r.val), 1));
    const ticks = makeTicks(maxVal);
    const h = topPad + rows.length * rowH + 26;

    const svg = svgEl("svg", {
      viewBox: "0 0 " + w + " " + h,
      class: "chart-svg",
      role: "img",
      "aria-label": "Zero-origin bar chart of filtered timeline milestone outcomes",
    });

    ticks.forEach((t) => {
      const x = labelW + (t / maxVal) * plotW;
      svg.appendChild(
        svgEl("line", {
          x1: x,
          y1: topPad,
          x2: x,
          y2: topPad + rows.length * rowH,
          class: t === 0 ? "chart-axis-line" : "chart-grid-line",
        })
      );
      const lbl = svgEl("text", {
        x,
        y: topPad + rows.length * rowH + 16,
        "text-anchor": "middle",
        class: "chart-tick-label",
      });
      lbl.textContent = String(t);
      svg.appendChild(lbl);
    });

    rows.forEach((r, idx) => {
      const y = topPad + idx * rowH;
      const barY = y + (rowH - barH) / 2;
      const lbl = svgEl("text", {
        x: labelW - 8,
        y: barY + barH / 2 + 4,
        "text-anchor": "end",
        class: "chart-row-label",
      });
      lbl.textContent = r.label;
      svg.appendChild(lbl);

      if (r.val > 0) {
        const barW = (r.val / maxVal) * plotW;
        svg.appendChild(
          svgEl("rect", {
            x: labelW,
            y: barY,
            width: Math.max(barW, 3),
            height: barH,
            rx: 3,
            class: r.cls,
          })
        );
        const valTxt = svgEl("text", {
          x: labelW + barW + 7,
          y: barY + barH / 2 + 4,
          class: "chart-value-label",
        });
        valTxt.textContent = String(r.val);
        svg.appendChild(valTxt);
      } else {
        const valTxt = svgEl("text", {
          x: labelW + 7,
          y: barY + barH / 2 + 4,
          class: "chart-value-label",
        });
        valTxt.textContent = "0";
        svg.appendChild(valTxt);
      }
    });

    wrap.appendChild(svg);
  }

  function milestoneTagClass(m) {
    if (m.outcome === "negative" || m.outcome === "postmortem") return "tag-orange";
    if (m.outcome === "release") return "tag-purple";
    return "tag-mint";
  }

  function renderInspector(items) {
    const box = document.getElementById("milestone-inspector");
    clearNode(box);

    if (items.length === 0) {
      box.appendChild(el("p", "inspector-summary", "Select a track/outcome filter with milestones."));
      return;
    }

    let current = items.find((m) => m.id === state.selectedMilestoneId);
    if (!current) {
      current = items[0];
      state.selectedMilestoneId = current.id;
    }

    const top = el("div", "inspector-top");
    top.appendChild(el("span", "tag " + milestoneTagClass(current), current.outcome_label));
    top.appendChild(el("span", "milestone-phase", current.phase + " · " + current.track));
    box.appendChild(top);

    box.appendChild(el("h3", "inspector-title", current.title));
    box.appendChild(el("div", "inspector-metric", current.headline_metric));
    box.appendChild(el("p", "inspector-summary", current.summary));

    const cav = el("p", "inspector-caveat");
    cav.appendChild(el("strong", "", "Scope / Honesty Boundary: "));
    cav.appendChild(document.createTextNode(current.caveat));
    box.appendChild(cav);

    const foot = el("div", "inspector-foot");
    foot.appendChild(el("span", "milestone-phase", "ref: " + current.pinned_ref));
    foot.appendChild(externalLink(current.url, "Open " + current.ref_label + " ↗"));
    box.appendChild(foot);
  }

  function renderTimelineList(items) {
    const list = document.getElementById("timeline-list");
    const empty = document.getElementById("timeline-empty");
    clearNode(list);

    list.classList.toggle("is-vertical", state.layout === "vertical");
    list.classList.toggle("is-horizontal", state.layout === "horizontal");

    if (items.length === 0) {
      empty.hidden = false;
      return;
    }
    empty.hidden = true;

    items.forEach((m) => {
      const cat = outcomeCategory(m);
      const isSelected = m.id === state.selectedMilestoneId;
      const li = el(
        "li",
        "milestone-item is-" + cat + (isSelected ? " is-selected" : "")
      );
      li.appendChild(el("span", "milestone-node"));

      const card = el("div", "milestone-card");
      card.setAttribute("role", "button");
      card.setAttribute("tabindex", "0");
      card.setAttribute("aria-pressed", isSelected ? "true" : "false");

      const meta = el("div", "milestone-meta-row");
      meta.appendChild(el("span", "milestone-phase", m.phase + " · " + m.stage));
      meta.appendChild(el("span", "tag " + milestoneTagClass(m), m.outcome_label));
      card.appendChild(meta);

      card.appendChild(el("h3", "milestone-title", m.title));
      card.appendChild(el("div", "milestone-metric", m.headline_metric));
      card.appendChild(el("p", "milestone-desc", m.summary));

      const links = el("div", "milestone-links-row");
      links.appendChild(el("span", "milestone-phase", m.track));
      const a = externalLink(m.url, m.ref_label + " ↗");
      a.addEventListener("click", (ev) => {
        ev.stopPropagation();
      });
      links.appendChild(a);
      card.appendChild(links);

      const select = () => {
        state.selectedMilestoneId = m.id;
        renderTimelineList(items);
        renderInspector(items);
      };
      card.addEventListener("click", select);
      card.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          select();
        }
      });

      li.appendChild(card);
      list.appendChild(li);
    });
  }

  function renderTimeline() {
    renderTimelineFilters();
    const items = filteredMilestones();
    renderTimelineOutcomeChart(items);
    renderInspector(items);
    renderTimelineList(items);
  }

  /* Wiring */
  function init() {
    applyTheme(loadTheme());
    renderHeaderAndKpis();
    renderDomainChart();
    renderFunnelChart();
    renderFilterPills();
    renderContribTable();
    renderGates();
    renderBenchmarkChart();
    renderPapers();
    renderPortfolio();
    renderTimeline();

    document.getElementById("theme-toggle").addEventListener("click", () => {
      applyTheme(state.theme === "dark" ? "light" : "dark");
    });

    const tabButtons = [
      document.getElementById("tab-impact"),
      document.getElementById("tab-timeline"),
    ];
    tabButtons.forEach((btn, idx) => {
      btn.addEventListener("click", () => {
        setView(btn.getAttribute("data-view"));
      });
      btn.addEventListener("keydown", (ev) => {
        if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") {
          ev.preventDefault();
          const next = tabButtons[(idx + 1) % tabButtons.length];
          setView(next.getAttribute("data-view"));
          next.focus();
        }
      });
    });

    document.getElementById("contrib-search").addEventListener("input", (ev) => {
      state.query = ev.target.value || "";
      renderContribTable();
    });

    document.getElementById("include-non-external").addEventListener("change", (ev) => {
      state.includeNonExternal = Boolean(ev.target.checked);
      renderContribTable();
    });

    const layoutBtns = Array.from(document.querySelectorAll(".layout-toggle .pill-btn"));
    layoutBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        state.layout = btn.getAttribute("data-layout") === "horizontal" ? "horizontal" : "vertical";
        layoutBtns.forEach((b) => {
          const active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-pressed", active ? "true" : "false");
        });
        renderTimelineList(filteredMilestones());
      });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
