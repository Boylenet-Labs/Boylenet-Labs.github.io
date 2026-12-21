// SPDX-License-Identifier: Apache-2.0
// Boylenet Dispatch v0.1 — Offline, simulation-only 4-stage router + strict-CSP UI.
// Zero network requests, zero inline styles, zero untrusted innerHTML.
"use strict";

(function () {
  const SIMULATION_DISCLAIMER = "SIMULATION ONLY — NO PRODUCTION DISPATCH";
  const STATUS_SEVERITY = {
    PASS: 0,
    WARN: 1,
    DEFER: 2,
    UNMEASURED: 3,
    DENY: 4,
    BLOCKED: 5,
  };
  const VALID_V21_VERDICTS = [
    "WIN_STAT_AND_PRACTICAL",
    "WIN_STAT_MARGINAL",
    "INCONCLUSIVE",
    "REGRESSION_CONFIRMED",
  ];
  const HEX64_RE = /^[0-9a-f]{64}$/;
  const CONTEXT_STOPS = [256, 512, 2048, 4096, 8192, 16384, 32768];
  const CONCURRENCY_STOPS = [1, 2, 4, 8, 16];

  function worstStatus(a, b) {
    return STATUS_SEVERITY[a] >= STATUS_SEVERITY[b] ? a : b;
  }

  function roundTo(val, digits) {
    if (val === null || val === undefined) {
      return null;
    }
    const factor = Math.pow(10, digits);
    return Math.round(val * factor) / factor;
  }

  function codecForQualityFloor(qualityFloor) {
    if (qualityFloor === "fp16_strict") {
      return "fp16";
    }
    if (qualityFloor === "k8v4_validated") {
      return "k8v4";
    }
    return "k4v4";
  }

  function matchFabricV21(bundle, targetId, spec) {
    if (!bundle || spec.task_type !== "llm_prefill_disagg") {
      return null;
    }
    const wantedCodec = codecForQualityFloor(spec.quality_floor);
    for (const region of bundle.regions) {
      if (
        region.target_id === targetId &&
        region.context_len === spec.context_len &&
        region.concurrency === spec.concurrency &&
        region.codec.startsWith(wantedCodec)
      ) {
        return region;
      }
    }
    return null;
  }

  function parseFabricV21Text(rawText, allowSynthetic) {
    const raw = JSON.parse(rawText);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("Expected top-level JSON object");
    }
    if (raw.schema !== "boylenet.fabric.v21.operating_regions.v1") {
      throw new Error("Unexpected schema: " + String(raw.schema));
    }
    const synthetic = Boolean(raw.synthetic_fixture);
    if (synthetic && !allowSynthetic) {
      throw new Error("synthetic_fixture=true rejected (must be reviewed Fabric V2.1 data)");
    }
    if (!Array.isArray(raw.operating_regions) || raw.operating_regions.length === 0) {
      throw new Error("operating_regions must be a non-empty list");
    }
    const regions = raw.operating_regions.map((item, idx) => {
      if (!item || typeof item !== "object") {
        throw new Error("operating_regions[" + idx + "] must be an object");
      }
      if (!VALID_V21_VERDICTS.includes(item.verdict)) {
        throw new Error("Invalid verdict at index " + idx + ": " + String(item.verdict));
      }
      if (item.p_holm !== null && item.p_holm !== undefined) {
        if (typeof item.p_holm !== "number" || !Number.isFinite(item.p_holm) || item.p_holm < 0 || item.p_holm > 1) {
          throw new Error("Invalid p_holm at index " + idx);
        }
      }
      if (item.speedup_x !== null && item.speedup_x !== undefined) {
        if (typeof item.speedup_x !== "number" || !Number.isFinite(item.speedup_x) || item.speedup_x <= 0) {
          throw new Error("Invalid speedup_x at index " + idx);
        }
      }
      if (typeof item.receipt_sha256 !== "string" || !HEX64_RE.test(item.receipt_sha256)) {
        throw new Error("Invalid receipt_sha256 at index " + idx);
      }
      const ctx = Number(item.context_len);
      const conc = Number(item.concurrency === undefined ? 1 : item.concurrency);
      if (!Number.isInteger(ctx) || ctx <= 0) {
        throw new Error("Invalid context_len at index " + idx);
      }
      if (!Number.isInteger(conc) || conc < 1) {
        throw new Error("Invalid concurrency at index " + idx);
      }
      return {
        region_id: String(item.region_id),
        target_id: String(item.target_id || "single_t4"),
        context_len: ctx,
        codec: String(item.codec).toLowerCase(),
        concurrency: conc,
        verdict: String(item.verdict),
        p_holm: item.p_holm === undefined ? null : item.p_holm,
        speedup_x: item.speedup_x === undefined ? null : item.speedup_x,
        receipt_source: String(item.receipt_source),
        receipt_sha256: item.receipt_sha256,
        notes: String(item.notes || ""),
      };
    });
    return {
      source_sha256: "browser-local-file",
      synthetic_fixture: synthetic,
      regions,
    };
  }

  function evaluateStage1Atlas(target, spec, v21Region) {
    if (
      (spec.task_type === "llm_decode" || spec.task_type === "llm_prefill_disagg") &&
      target.sdpa_math_spill_min_s != null &&
      target.sdpa_math_spill_receipt_id != null &&
      spec.attention_backend === "sdpa_math" &&
      spec.context_len >= target.sdpa_math_spill_min_s
    ) {
      return {
        status: "BLOCKED",
        codes: ["SKIPPED_VRAM_SPILL"],
        summary: "Rejected at S=" + spec.context_len + " under SDPA MATH: " + target.sdpa_math_spill_detail,
        receipt_ids: [target.sdpa_math_spill_receipt_id],
        metric_value: null,
        metric_unit: null,
        metric_label: null,
        secondary_note: null,
        silicon_avg_power_w: null,
        silicon_peak_power_w: null,
        peak_temp_c: target.peak_temp_c,
      };
    }

    if (spec.task_type === "avx2_matmul") {
      if (!target.capabilities.includes("avx2_matmul")) {
        return {
          status: "BLOCKED",
          codes: ["CAPABILITY_MISMATCH"],
          summary: target.label + " does not execute native Broadwell brgemm:avx2 inner-product.",
          receipt_ids: [],
          metric_value: null,
          metric_unit: null,
          metric_label: null,
          secondary_note: null,
          silicon_avg_power_w: null,
          silicon_peak_power_w: null,
          peak_temp_c: null,
        };
      }
      if (spec.context_len !== target.avx2_measured_ic) {
        return {
          status: "UNMEASURED",
          codes: ["UNMEASURED_ENVELOPE", "COULD_NOT_LOOK"],
          summary: "No measured oneDNN#347 receipt for ic=" + spec.context_len + " (pinned envelope: ic=" + target.avx2_measured_ic + ").",
          receipt_ids: [target.primary_receipt_id],
          metric_value: null,
          metric_unit: null,
          metric_label: null,
          secondary_note: null,
          silicon_avg_power_w: null,
          silicon_peak_power_w: null,
          peak_temp_c: null,
        };
      }
      return {
        status: "PASS",
        codes: ["ATLAS_OK"],
        summary: "Broadwell AVX2 receipt matched: ic=" + target.avx2_measured_ic + " (" + target.avx2_measured_ms + " ms, " + target.avx2_speedup_x + "x speedup).",
        receipt_ids: [target.primary_receipt_id],
        metric_value: target.avx2_measured_calls_s,
        metric_unit: "calls/s",
        metric_label: "oneDNN#347 ic8192 throughput",
        secondary_note: target.avx2_measured_ms + " ms (" + target.avx2_measured_gflops + " GFLOPS, " + target.avx2_speedup_x + "x vs baseline)",
        silicon_avg_power_w: null,
        silicon_peak_power_w: null,
        peak_temp_c: null,
      };
    }

    if (spec.task_type === "mixed_triad") {
      if (!target.capabilities.includes("mixed_triad")) {
        const note = target.id === "arrow_lake_npu_3720"
          ? "Single-node Triad Arc Vulkan contends 22.05->12.29 tok/s; use 3x Arrow Lake Triad for measured mixed execution."
          : target.label + " lacks concurrent CPU+NPU+Arc Triad topology.";
        return {
          status: "BLOCKED",
          codes: ["CAPABILITY_MISMATCH"],
          summary: note,
          receipt_ids: target.id === "arrow_lake_npu_3720" ? [target.primary_receipt_id] : [],
          metric_value: null,
          metric_unit: null,
          metric_label: null,
          secondary_note: null,
          silicon_avg_power_w: null,
          silicon_peak_power_w: null,
          peak_temp_c: target.peak_temp_c,
        };
      }
      if (target.embed_max_measured_s != null && spec.context_len > target.embed_max_measured_s) {
        return {
          status: "UNMEASURED",
          codes: ["UNMEASURED_ENVELOPE", "COULD_NOT_LOOK"],
          summary: "No measured Triad receipt for seq=" + spec.context_len + " (pinned seq<=" + target.embed_max_measured_s + ").",
          receipt_ids: [target.primary_receipt_id],
          metric_value: null,
          metric_unit: null,
          metric_label: null,
          secondary_note: null,
          silicon_avg_power_w: null,
          silicon_peak_power_w: null,
          peak_temp_c: target.peak_temp_c,
        };
      }
      return {
        status: "PASS",
        codes: ["ATLAS_OK"],
        summary: "3x Arrow Lake NTP-synced Triad receipt matched (CPU+NPU+Arc Vulkan 1.4).",
        receipt_ids: [target.primary_receipt_id],
        metric_value: target.embed_measured_sent_s,
        metric_unit: "sent/s",
        metric_label: "Joint Triad embed throughput (+23.90 tok/s LLM)",
        secondary_note: "Concurrent LLM: " + target.triad_llm_win_tok_s + " tok/s wall / " + target.triad_llm_kernel_tok_s + " tok/s kernel",
        silicon_avg_power_w: target.avg_power_w,
        silicon_peak_power_w: target.peak_power_w,
        peak_temp_c: target.peak_temp_c,
      };
    }

    if (spec.task_type === "embeddings") {
      if (!target.capabilities.includes("embeddings")) {
        return {
          status: "UNMEASURED",
          codes: ["NO_MEASURED_RECEIPT", "COULD_NOT_LOOK"],
          summary: "No verified embedding throughput receipt on " + target.label + " (UNKNOWN / UNMEASURED).",
          receipt_ids: [],
          metric_value: null,
          metric_unit: null,
          metric_label: null,
          secondary_note: null,
          silicon_avg_power_w: null,
          silicon_peak_power_w: null,
          peak_temp_c: target.peak_temp_c,
        };
      }
      if (target.embed_max_measured_s != null && spec.context_len > target.embed_max_measured_s) {
        return {
          status: "UNMEASURED",
          codes: ["UNMEASURED_ENVELOPE", "COULD_NOT_LOOK"],
          summary: "No embedding receipt for seq=" + spec.context_len + " on " + target.label + " (pinned seq<=" + target.embed_max_measured_s + ").",
          receipt_ids: [target.primary_receipt_id],
          metric_value: null,
          metric_unit: null,
          metric_label: null,
          secondary_note: null,
          silicon_avg_power_w: null,
          silicon_peak_power_w: null,
          peak_temp_c: target.peak_temp_c,
        };
      }
      const sec = target.triad_llm_win_tok_s !== null && target.triad_llm_win_tok_s !== undefined
        ? "Joint run also outputs " + target.triad_llm_win_tok_s + " tok/s LLM decode"
        : "Solo OpenVINO FP32 MiniLM-L6-v2 (batch=1 workaround for #40411)";
      return {
        status: "PASS",
        codes: ["ATLAS_OK"],
        summary: "Measured MiniLM-L6-v2 embedding receipt on " + target.label + ".",
        receipt_ids: [target.primary_receipt_id],
        metric_value: target.embed_measured_sent_s,
        metric_unit: "sent/s",
        metric_label: "Embedding throughput",
        secondary_note: sec,
        silicon_avg_power_w: target.avg_power_w,
        silicon_peak_power_w: target.peak_power_w,
        peak_temp_c: target.peak_temp_c,
      };
    }

    if (spec.task_type === "llm_prefill_disagg") {
      if (v21Region !== null) {
        return {
          status: "PASS",
          codes: ["ATLAS_OK", "FABRIC_V21_REGION_MATCHED"],
          summary: "Fabric V2.1 operating region matched on " + target.label + " (S=" + v21Region.context_len + ", codec=" + v21Region.codec + ", C=" + v21Region.concurrency + ").",
          receipt_ids: [target.primary_receipt_id],
          metric_value: v21Region.speedup_x,
          metric_unit: "x speedup",
          metric_label: "Fabric V2.1 (" + v21Region.verdict + ")",
          secondary_note: "p_holm=" + v21Region.p_holm + "; region=" + v21Region.region_id,
          silicon_avg_power_w: target.avg_power_w,
          silicon_peak_power_w: target.peak_power_w,
          peak_temp_c: target.peak_temp_c,
        };
      }
      if (
        target.disagg_max_measured_s != null &&
        (spec.context_len === 2048 || spec.context_len === 4096) &&
        spec.concurrency === 1
      ) {
        return {
          status: "WARN",
          codes: ["ATLAS_OK", "FABRIC_V20_LEGACY_SCOPE"],
          summary: "Hardware capable on " + target.label + " (" + target.vram_gib + " GiB); only Fabric v2.0 synthetic TCP receipts exist for S=2048/4096.",
          receipt_ids: target.disagg_synthetic_receipt_ids.slice(),
          metric_value: null,
          metric_unit: null,
          metric_label: null,
          secondary_note: null,
          silicon_avg_power_w: target.avg_power_w,
          silicon_peak_power_w: target.peak_power_w,
          peak_temp_c: target.peak_temp_c,
        };
      }
      return {
        status: "UNMEASURED",
        codes: ["NO_MEASURED_RECEIPT", "COULD_NOT_LOOK"],
        summary: "No measured disaggregated prefill receipt on " + target.label + " for S=" + spec.context_len + ", C=" + spec.concurrency + " (Unmeasured / Not Instrumented).",
        receipt_ids: [],
        metric_value: null,
        metric_unit: null,
        metric_label: null,
        secondary_note: null,
        silicon_avg_power_w: null,
        silicon_peak_power_w: null,
        peak_temp_c: target.peak_temp_c,
      };
    }

    // llm_decode
    if (!target.capabilities.includes("llm_decode")) {
      return {
        status: "UNMEASURED",
        codes: ["NO_MEASURED_RECEIPT", "COULD_NOT_LOOK"],
        summary: "No Qwen3-1.7B llm_decode receipt on " + target.label + " (UNKNOWN / UNMEASURED — avoids cross-model apples-to-oranges).",
        receipt_ids: [],
        metric_value: null,
        metric_unit: null,
        metric_label: null,
        secondary_note: null,
        silicon_avg_power_w: null,
        silicon_peak_power_w: null,
        peak_temp_c: target.peak_temp_c,
      };
    }

    if (spec.context_len <= 512) {
      const sp = target.serving_c_points ? target.serving_c_points[String(spec.concurrency)] : undefined;
      if (!sp) {
        return {
          status: "UNMEASURED",
          codes: ["UNMEASURED_ENVELOPE", "COULD_NOT_LOOK"],
          summary: "Concurrency C=" + spec.concurrency + " is outside pinned P1-A serving sweep {1, 2, 4, 8} (Unmeasured / Not Instrumented — no interpolation).",
          receipt_ids: [target.primary_receipt_id],
          metric_value: null,
          metric_unit: null,
          metric_label: null,
          secondary_note: null,
          silicon_avg_power_w: target.avg_power_w,
          silicon_peak_power_w: target.peak_power_w,
          peak_temp_c: target.peak_temp_c,
        };
      }
      return {
        status: "PASS",
        codes: ["ATLAS_OK"],
        summary: "VRAM fits on " + target.label + " (" + target.vram_gib + " GiB); P1-A FA-Turing C_patched serving point matched (C=" + spec.concurrency + ").",
        receipt_ids: [target.primary_receipt_id],
        metric_value: sp.out_tok_s,
        metric_unit: "tok/s",
        metric_label: "P1-A output throughput (C=" + spec.concurrency + ")",
        secondary_note: "decode=" + sp.dec_tok_s + " tok/s; prefill=" + sp.pf_tok_s + " tok/s; temp=" + sp.peak_temp_c + " C",
        silicon_avg_power_w: sp.avg_power_w,
        silicon_peak_power_w: sp.peak_power_w,
        peak_temp_c: sp.peak_temp_c,
      };
    }

    const pp = target.prefill_s_points ? target.prefill_s_points[String(spec.context_len)] : undefined;
    if (pp && spec.concurrency === 1) {
      const spillAvoided = target.sdpa_math_spill_min_s != null && spec.context_len >= target.sdpa_math_spill_min_s;
      return {
        status: spillAvoided ? "WARN" : "PASS",
        codes: spillAvoided ? ["ATLAS_OK", "SDPA_MATH_SPILL_AVOIDED_BY_FA_TURING"] : ["ATLAS_OK"],
        summary: spillAvoided
          ? "FA-Turing C_patched fits at S=" + spec.context_len + " (" + pp.vram_gib + " GiB); default SDPA MATH triggers SKIPPED_VRAM_SPILL on this GPU."
          : "P0-A FA-Turing C_patched prefill receipt matched at S=" + spec.context_len + " (C=1).",
        receipt_ids: [pp.receipt_id, target.power_receipt_id],
        metric_value: pp.tok_s,
        metric_unit: "tok/s",
        metric_label: "P0-A prefill throughput (S=" + spec.context_len + ")",
        secondary_note: "latency=" + pp.ms + " ms (FA-Turing C_patched, batch=1)",
        silicon_avg_power_w: target.avg_power_w,
        silicon_peak_power_w: target.peak_power_w,
        peak_temp_c: target.peak_temp_c,
      };
    }

    return {
      status: "UNMEASURED",
      codes: ["UNMEASURED_ENVELOPE", "COULD_NOT_LOOK"],
      summary: "No measured receipt for S=" + spec.context_len + ", C=" + spec.concurrency + " on " + target.label + " (pinned: S<=512 C in {1,2,4,8}, or S in {2048,4096,8192,16384} C=1).",
      receipt_ids: [target.primary_receipt_id],
      metric_value: null,
      metric_unit: null,
      metric_label: null,
      secondary_note: null,
      silicon_avg_power_w: target.avg_power_w,
      silicon_peak_power_w: target.peak_power_w,
      peak_temp_c: target.peak_temp_c,
    };
  }

  function evaluateStage2Grid(catalog, target, spec, stage1) {
    const policy = catalog.grid_policy;
    const rawFactor = policy.provenance_safety_factors[target.power_provenance];
    const safetyFactor = rawFactor === undefined ? null : rawFactor;
    const siliconPeakW = stage1.silicon_peak_power_w !== null ? stage1.silicon_peak_power_w : target.peak_power_w;
    const peakTempC = stage1.peak_temp_c !== null ? stage1.peak_temp_c : target.peak_temp_c;
    const estWallW = siliconPeakW !== null && safetyFactor !== null ? siliconPeakW * safetyFactor : null;
    const circuitLimitW = spec.circuit ? policy.circuit_limits_w[spec.circuit] : null;
    const existingLoadW = Number(spec.existing_circuit_load_w || 0);
    const codes = [];
    const notes = [];
    let status = "PASS";
    let marginW = null;
    let projectedW = null;

    if (estWallW === null) {
      if (spec.max_power_w !== null && spec.max_power_w !== undefined) {
        status = worstStatus(status, "DEFER");
        codes.push("POWER_UNMEASURED_CANNOT_VERIFY_CAP");
        notes.push("Cannot verify max_power_w=" + spec.max_power_w.toFixed(1) + " W: no power sensor in receipt (Unmeasured / Not Instrumented).");
      } else {
        status = worstStatus(status, "WARN");
        codes.push("POWER_UNMEASURED_DISCLOSED");
        notes.push("Power telemetry uninstrumented in receipt (Unmeasured / Not Instrumented).");
      }
      if (circuitLimitW !== null) {
        const warnW = circuitLimitW * policy.warn_fraction_of_nec_limit;
        marginW = circuitLimitW - existingLoadW;
        projectedW = existingLoadW;
        if (existingLoadW > circuitLimitW) {
          status = worstStatus(status, "DENY");
          codes.push("NEC_80_PCT_EXCEEDED");
          notes.push("Existing load " + existingLoadW.toFixed(1) + " W exceeds " + spec.circuit + " NEC 80% limit " + circuitLimitW.toFixed(0) + " W.");
        } else if (existingLoadW >= warnW) {
          status = worstStatus(status, "DEFER");
          codes.push("POWER_UNMEASURED_IN_WARN_BAND");
          notes.push("Existing load " + existingLoadW.toFixed(1) + " W is inside " + spec.circuit + " 90% warn band.");
        }
      }
    } else {
      notes.push("Est. wall draw: " + estWallW.toFixed(2) + " W (" + siliconPeakW.toFixed(2) + " W " + target.power_provenance + " x " + safetyFactor.toFixed(2) + " Grid factor).");
      if (spec.max_power_w !== null && spec.max_power_w !== undefined) {
        const capMargin = spec.max_power_w - estWallW;
        marginW = capMargin;
        if (estWallW > spec.max_power_w) {
          status = worstStatus(status, "DENY");
          codes.push("EXCEEDS_MAX_POWER_BUDGET");
          notes.push("DENY: exceeds workload cap " + spec.max_power_w.toFixed(1) + " W (margin " + (capMargin >= 0 ? "+" : "") + capMargin.toFixed(2) + " W).");
        } else {
          notes.push("Within workload cap " + spec.max_power_w.toFixed(1) + " W (margin +" + capMargin.toFixed(2) + " W).");
        }
      }
      if (circuitLimitW !== null) {
        projectedW = existingLoadW + estWallW;
        const circMargin = circuitLimitW - projectedW;
        const warnW = circuitLimitW * policy.warn_fraction_of_nec_limit;
        if (marginW === null || circMargin < marginW) {
          marginW = circMargin;
        }
        if (projectedW > circuitLimitW) {
          status = worstStatus(status, "DENY");
          codes.push("NEC_80_PCT_EXCEEDED");
          notes.push("DENY: " + projectedW.toFixed(2) + " W > " + spec.circuit + " NEC 80% limit " + circuitLimitW.toFixed(0) + " W (margin " + circMargin.toFixed(2) + " W).");
        } else if (projectedW > warnW) {
          status = worstStatus(status, "DEFER");
          codes.push("NEC_80_PCT_WARN_HEADROOM");
          notes.push("DEFER: " + projectedW.toFixed(2) + " W enters " + spec.circuit + " 90%-100% warn zone (margin +" + circMargin.toFixed(2) + " W).");
        } else {
          notes.push("ALLOW: " + projectedW.toFixed(2) + " W <= " + spec.circuit + " NEC 80% limit " + circuitLimitW.toFixed(0) + " W (margin +" + circMargin.toFixed(2) + " W).");
        }
      }
      if (peakTempC !== null && peakTempC >= 80.0 && (status === "PASS" || status === "WARN")) {
        status = worstStatus(status, "WARN");
        codes.push("THERMAL_THROTTLE_DISCLOSED");
        notes.push("Peak measured temp " + peakTempC.toFixed(1) + " C (SwPowerCap/Thermal disclosed).");
      }
    }

    if (codes.length === 0) {
      codes.push("GRID_ALLOW");
    }

    return {
      stage: {
        stage: "GRID_POWER_ADMISSION_GATE",
        status,
        codes,
        summary: notes.join(" "),
        receipt_ids: [target.power_receipt_id],
        margin_w: roundTo(marginW, 2),
        estimated_wall_w: roundTo(estWallW, 2),
        projected_circuit_w: roundTo(projectedW, 2),
        circuit_limit_w: roundTo(circuitLimitW, 2),
      },
      siliconPeakW,
      safetyFactor,
      estWallW,
    };
  }

  function evaluateStage3Empirical(catalog, target, spec, v21Region) {
    const guardsById = {};
    for (const g of catalog.empirical_guards) {
      guardsById[g.id] = g;
    }
    let status = "PASS";
    const codes = [];
    const notes = [];
    const rids = [];

    if (spec.attention_backend === "sage_int8_sm75" && target.isa_family === "sm_75") {
      const g = guardsById.NO_GO_SAGEATTENTION_SM75;
      status = worstStatus(status, "BLOCKED");
      codes.push(g.id);
      notes.push(g.summary);
      rids.push(...g.receipt_ids);
    }

    if (
      target.isa_family === "sm_75" &&
      (spec.attention_backend === "exl3_hgemm_gt128" || (spec.gemm_m !== null && spec.gemm_m !== undefined && spec.gemm_m > 128))
    ) {
      const g = guardsById.REGRESSION_EXLLAMAV3_GT_M128;
      status = worstStatus(status, "BLOCKED");
      codes.push(g.id);
      notes.push(g.summary);
      rids.push(...g.receipt_ids);
    }

    if (
      spec.quality_floor === "k4v4_experimental" &&
      (spec.task_type === "llm_decode" || spec.task_type === "llm_prefill_disagg") &&
      target.isa_family === "sm_75"
    ) {
      const g = guardsById.NO_GO_K4V4_QUALITY;
      status = worstStatus(status, "BLOCKED");
      codes.push(g.id);
      notes.push(g.summary);
      rids.push(...g.receipt_ids);
    }

    if (
      spec.embedding_batch_size > 1 &&
      Boolean(target.npu_40411_receipt_id) &&
      (spec.task_type === "embeddings" || spec.task_type === "mixed_triad")
    ) {
      const g = guardsById.NO_GO_OPENVINO_40411_DYNAMIC_BATCH;
      status = worstStatus(status, "BLOCKED");
      codes.push(g.id);
      notes.push(g.summary);
      rids.push(...g.receipt_ids);
    }

    if (spec.task_type === "llm_prefill_disagg") {
      if (v21Region !== null) {
        if (v21Region.verdict === "WIN_STAT_AND_PRACTICAL") {
          codes.push("FABRIC_V21_WIN_STAT_AND_PRACTICAL");
          notes.push("Fabric V2.1 plug-in verified WIN_STAT_AND_PRACTICAL (p_holm=" + v21Region.p_holm + ", speedup=" + v21Region.speedup_x + "x).");
        } else if (v21Region.verdict === "WIN_STAT_MARGINAL") {
          status = worstStatus(status, "WARN");
          codes.push("FABRIC_V21_WIN_STAT_MARGINAL");
          notes.push("Fabric V2.1 plug-in verified WIN_STAT_MARGINAL (p_holm=" + v21Region.p_holm + ", speedup=" + v21Region.speedup_x + "x).");
        } else if (v21Region.verdict === "INCONCLUSIVE") {
          status = worstStatus(status, "DEFER");
          codes.push("FABRIC_V21_INCONCLUSIVE");
          notes.push("Fabric V2.1 plug-in reports INCONCLUSIVE (p_holm=" + v21Region.p_holm + ") — deferring disaggregation.");
        } else {
          status = worstStatus(status, "BLOCKED");
          codes.push("FABRIC_V21_REGRESSION_CONFIRMED");
          notes.push("Fabric V2.1 plug-in reports REGRESSION_CONFIRMED (p_holm=" + v21Region.p_holm + ", speedup=" + v21Region.speedup_x + "x).");
        }
      } else if (
        target.id === "single_t4" &&
        (spec.context_len === 2048 || spec.context_len === 4096) &&
        spec.concurrency === 1
      ) {
        const g = guardsById.SYNTHETIC_ONLY_PENDING_V21;
        status = worstStatus(status, "DEFER");
        codes.push(g.id);
        notes.push(g.summary);
        rids.push(...g.receipt_ids);
      }
    }

    if (codes.length === 0) {
      codes.push("EMPIRICAL_CLEAR");
      notes.push("No NO-GO, REGRESSION_CONFIRMED, or synthetic-only guard triggered.");
    }

    const dedupRids = [];
    for (const rid of rids) {
      if (!dedupRids.includes(rid)) {
        dedupRids.push(rid);
      }
    }
    return {
      stage: "EMPIRICAL_GUARD",
      status,
      codes,
      summary: notes.join(" "),
      receipt_ids: dedupRids,
      margin_w: null,
      estimated_wall_w: null,
      projected_circuit_w: null,
      circuit_limit_w: null,
    };
  }

  function deriveCandidateVerdict(s1, s2, s3) {
    if (
      s1.status === "BLOCKED" || s1.status === "DENY" ||
      s2.status === "BLOCKED" || s2.status === "DENY" ||
      s3.status === "BLOCKED" || s3.status === "DENY"
    ) {
      return "BLOCKED";
    }
    if (s1.status === "UNMEASURED") {
      return "UNMEASURED";
    }
    if (s2.status === "DEFER" || s3.status === "DEFER") {
      return "DEFER";
    }
    return "ALTERNATIVE";
  }

  function routeWorkload(spec, catalog, fabricV21Bundle) {
    const rawCandidates = [];
    const citedSet = new Set();

    for (const target of catalog.targets) {
      const v21Region = matchFabricV21(fabricV21Bundle || null, target.id, spec);
      const m1 = evaluateStage1Atlas(target, spec, v21Region);
      const stage1 = {
        stage: "ATLAS_HARDWARE_GATE",
        status: m1.status,
        codes: m1.codes,
        summary: m1.summary,
        receipt_ids: m1.receipt_ids,
        margin_w: null,
        estimated_wall_w: null,
        projected_circuit_w: null,
        circuit_limit_w: null,
      };
      const s2Res = evaluateStage2Grid(catalog, target, spec, m1);
      const stage2 = s2Res.stage;
      const stage3 = evaluateStage3Empirical(catalog, target, spec, v21Region);
      const preVerdict = deriveCandidateVerdict(stage1, stage2, stage3);

      const receiptShas = [];
      for (const st of [stage1, stage2, stage3]) {
        for (const rid of st.receipt_ids) {
          const ref = catalog.receipts[rid];
          if (ref) {
            citedSet.add(rid);
            if (!receiptShas.includes(ref.sha256)) {
              receiptShas.push(ref.sha256);
            }
          }
        }
      }
      if (v21Region && !receiptShas.includes(v21Region.receipt_sha256)) {
        receiptShas.push(v21Region.receipt_sha256);
      }

      const eff =
        m1.metric_value !== null && s2Res.estWallW !== null && s2Res.estWallW > 0
          ? m1.metric_value / s2Res.estWallW
          : null;

      const failureCodes = [];
      for (const st of [stage1, stage2, stage3]) {
        if (st.status === "BLOCKED" || st.status === "DENY" || st.status === "DEFER" || st.status === "UNMEASURED") {
          for (const code of st.codes) {
            if (!failureCodes.includes(code)) {
              failureCodes.push(code);
            }
          }
        }
      }

      rawCandidates.push({
        target_id: target.id,
        target_label: target.label,
        architecture: target.architecture,
        verdict: preVerdict,
        rank: null,
        measured_metric_value: roundTo(m1.metric_value, 4),
        measured_metric_unit: m1.metric_unit,
        measured_metric_label: m1.metric_label,
        secondary_metric_note: m1.secondary_note,
        measured_silicon_power_w: roundTo(s2Res.siliconPeakW, 2),
        power_provenance: target.power_provenance,
        power_safety_factor: s2Res.safetyFactor,
        estimated_wall_power_w: roundTo(s2Res.estWallW, 2),
        power_basis_label: target.power_basis_label,
        peak_temp_c: m1.peak_temp_c !== null ? m1.peak_temp_c : target.peak_temp_c,
        thermal_note: target.thermal_note,
        efficiency_per_wall_w: roundTo(eff, 4),
        _raw_metric: m1.metric_value,
        _raw_wall: s2Res.estWallW,
        _raw_eff: eff,
        failure_codes: failureCodes,
        stages: [stage1, stage2, stage3, null],
        receipt_sha256s: receiptShas,
        fabric_v21_region: v21Region,
      });
    }

    const eligible = rawCandidates.filter((c) => c.verdict === "ALTERNATIVE");
    eligible.sort((a, b) => {
      if (spec.prefer_low_power) {
        const ae = a._raw_eff !== null ? 0 : 1;
        const be = b._raw_eff !== null ? 0 : 1;
        if (ae !== be) return ae - be;
        if ((a._raw_eff || 0) !== (b._raw_eff || 0)) return (b._raw_eff || 0) - (a._raw_eff || 0);
        const aw = a._raw_wall !== null ? 0 : 1;
        const bw = b._raw_wall !== null ? 0 : 1;
        if (aw !== bw) return aw - bw;
        if ((a._raw_wall || 0) !== (b._raw_wall || 0)) return (a._raw_wall || 0) - (b._raw_wall || 0);
        if ((a._raw_metric || 0) !== (b._raw_metric || 0)) return (b._raw_metric || 0) - (a._raw_metric || 0);
        return a.target_id < b.target_id ? -1 : a.target_id > b.target_id ? 1 : 0;
      }
      const am = a._raw_metric !== null ? 0 : 1;
      const bm = b._raw_metric !== null ? 0 : 1;
      if (am !== bm) return am - bm;
      if ((a._raw_metric || 0) !== (b._raw_metric || 0)) return (b._raw_metric || 0) - (a._raw_metric || 0);
      const aw = a._raw_wall !== null ? 0 : 1;
      const bw = b._raw_wall !== null ? 0 : 1;
      if (aw !== bw) return aw - bw;
      if ((a._raw_wall || 0) !== (b._raw_wall || 0)) return (a._raw_wall || 0) - (b._raw_wall || 0);
      return a.target_id < b.target_id ? -1 : a.target_id > b.target_id ? 1 : 0;
    });

    const rankMap = {};
    eligible.forEach((c, idx) => {
      rankMap[c.target_id] = idx + 1;
    });

    const finalCandidates = rawCandidates.map((c) => {
      const r = rankMap[c.target_id] || null;
      let verdict = c.verdict;
      let s4Code = "EXCLUDED_" + c.verdict;
      let s4Summary = "Not eligible (" + c.verdict + ": " + (c.failure_codes.join(", ") || "NONE") + ").";
      let s4Status = verdict === "UNMEASURED" ? "UNMEASURED" : verdict;
      if (r === 1) {
        verdict = "SELECTED";
        s4Status = "PASS";
        s4Code = "RANK_1_SELECTED";
        s4Summary = "Selected rank #1 (" + (spec.prefer_low_power ? "efficiency" : "throughput") + ").";
      } else if (r !== null) {
        verdict = "ALTERNATIVE";
        s4Status = "PASS";
        s4Code = "RANK_" + r + "_ALTERNATIVE";
        s4Summary = "Eligible alternative (rank #" + r + ").";
      }
      return {
        target_id: c.target_id,
        target_label: c.target_label,
        architecture: c.architecture,
        verdict,
        rank: r,
        measured_metric_value: c.measured_metric_value,
        measured_metric_unit: c.measured_metric_unit,
        measured_metric_label: c.measured_metric_label,
        secondary_metric_note: c.secondary_metric_note,
        measured_silicon_power_w: c.measured_silicon_power_w,
        power_provenance: c.power_provenance,
        power_safety_factor: c.power_safety_factor,
        estimated_wall_power_w: c.estimated_wall_power_w,
        power_basis_label: c.power_basis_label,
        peak_temp_c: c.peak_temp_c,
        thermal_note: c.thermal_note,
        efficiency_per_wall_w: c.efficiency_per_wall_w,
        failure_codes: c.failure_codes,
        stages: [
          c.stages[0],
          c.stages[1],
          c.stages[2],
          {
            stage: "DECISION_RANKING",
            status: s4Status,
            codes: [s4Code],
            summary: s4Summary,
            receipt_ids: [],
            margin_w: null,
            estimated_wall_w: null,
            projected_circuit_w: null,
            circuit_limit_w: null,
          },
        ],
        receipt_sha256s: c.receipt_sha256s,
        fabric_v21_region: c.fabric_v21_region,
      };
    });

    let planStatus = "UNMEASURED";
    let recId = null;
    let recLabel = "UNKNOWN / UNMEASURED (Not Instrumented)";
    let rationale = "No measured Boylenet Labs receipt covers this workload/hardware combination (fail-closed: Unmeasured / Not Instrumented).";

    if (eligible.length > 0) {
      const winner = eligible[0];
      planStatus = "SELECTED";
      recId = winner.target_id;
      recLabel = winner.target_label;
      const metricStr = winner.measured_metric_value !== null
        ? winner.measured_metric_value + " " + winner.measured_metric_unit
        : "verified";
      rationale = "Selected " + winner.target_label + " (" + metricStr + "); mode=" + (spec.prefer_low_power ? "low_power_efficiency" : "throughput") + ".";
    } else if (finalCandidates.some((c) => c.verdict === "DEFER")) {
      planStatus = "DEFER";
      recLabel = "DEFER / INCONCLUSIVE";
      const deferred = finalCandidates.filter((c) => c.verdict === "DEFER").map((c) => c.target_label);
      rationale = "No immediate ALLOW target; deferred pending margin/evidence on: " + deferred.join(", ") + ".";
    } else if (
      finalCandidates.some(
        (c) => c.verdict === "BLOCKED" && c.failure_codes.some((code) => code !== "CAPABILITY_MISMATCH")
      )
    ) {
      planStatus = "BLOCKED";
      recLabel = "DEFER / INCONCLUSIVE";
      rationale = "All applicable targets were blocked by Atlas VRAM, Grid NEC, or NO-GO guards.";
    }

    const citedReceipts = Array.from(citedSet)
      .sort()
      .map((rid) => Object.assign({ id: rid }, catalog.receipts[rid]));

    return {
      schema: "boylenet.dispatch.plan.v1",
      disclaimer: SIMULATION_DISCLAIMER,
      plan_status: planStatus,
      recommended_target_id: recId,
      recommended_target_label: recLabel,
      rationale,
      workload: Object.assign({}, spec),
      fabric_v21_loaded: Boolean(fabricV21Bundle),
      fabric_v21_source_sha256: fabricV21Bundle ? fabricV21Bundle.source_sha256 : null,
      fabric_v21_synthetic_fixture: fabricV21Bundle ? fabricV21Bundle.synthetic_fixture : false,
      candidates: finalCandidates,
      cited_receipts: citedReceipts,
    };
  }

  // Export for Node parity test runner.
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { routeWorkload, parseFabricV21Text };
    return;
  }

  // ---- Browser UI ----
  const catalog = globalThis.BOYLENET_DISPATCH_CATALOG;
  const presets = globalThis.BOYLENET_DISPATCH_PRESETS;
  let fabricV21Bundle = null;
  let activePresetId = "decode_2080ti_peak";
  let lastPlan = null;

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
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      node.setAttribute(k, String(v));
    }
    return node;
  }

  function statusPillClass(status) {
    return "pill pill-" + String(status).toLowerCase();
  }

  function readSpecFromControls() {
    const ctxIdx = Number(document.getElementById("ctrl-context").value);
    const concIdx = Number(document.getElementById("ctrl-concurrency").value);
    const circuitVal = document.getElementById("ctrl-circuit").value;
    const maxPowerOn = document.getElementById("ctrl-max-power-enabled").checked;
    const gemmVal = document.getElementById("ctrl-gemm-m").value;
    return {
      task_type: document.getElementById("ctrl-task").value,
      context_len: CONTEXT_STOPS[ctxIdx],
      gen_len: Number(document.getElementById("ctrl-gen").value),
      concurrency: CONCURRENCY_STOPS[concIdx],
      quality_floor: document.getElementById("ctrl-quality").value,
      max_power_w: maxPowerOn ? Number(document.getElementById("ctrl-max-power").value) : null,
      circuit: circuitVal === "" ? null : circuitVal,
      existing_circuit_load_w: Number(document.getElementById("ctrl-existing-load").value),
      attention_backend: document.getElementById("ctrl-attn").value,
      embedding_batch_size: Number(document.getElementById("ctrl-embed-batch").value),
      gemm_m: gemmVal === "" ? null : Number(gemmVal),
      prefer_low_power: document.getElementById("ctrl-low-power").checked,
      strict_measured_only: true,
    };
  }

  function applySpecToControls(spec) {
    document.getElementById("ctrl-task").value = spec.task_type;
    const ctxIdx = CONTEXT_STOPS.indexOf(spec.context_len);
    document.getElementById("ctrl-context").value = String(ctxIdx >= 0 ? ctxIdx : 1);
    document.getElementById("ctrl-gen").value = String(spec.gen_len);
    const concIdx = CONCURRENCY_STOPS.indexOf(spec.concurrency);
    document.getElementById("ctrl-concurrency").value = String(concIdx >= 0 ? concIdx : 0);
    document.getElementById("ctrl-quality").value = spec.quality_floor;
    document.getElementById("ctrl-attn").value = spec.attention_backend || "auto";
    document.getElementById("ctrl-embed-batch").value = String(spec.embedding_batch_size || 1);
    document.getElementById("ctrl-gemm-m").value = spec.gemm_m === null || spec.gemm_m === undefined ? "" : String(spec.gemm_m);
    document.getElementById("ctrl-circuit").value = spec.circuit || "";
    document.getElementById("ctrl-existing-load").value = String(spec.existing_circuit_load_w || 0);
    const hasCap = spec.max_power_w !== null && spec.max_power_w !== undefined;
    document.getElementById("ctrl-max-power-enabled").checked = hasCap;
    document.getElementById("ctrl-max-power").disabled = !hasCap;
    if (hasCap) {
      document.getElementById("ctrl-max-power").value = String(spec.max_power_w);
    }
    document.getElementById("ctrl-low-power").checked = Boolean(spec.prefer_low_power);
    updateControlLabels();
  }

  function updateControlLabels() {
    const ctxIdx = Number(document.getElementById("ctrl-context").value);
    const concIdx = Number(document.getElementById("ctrl-concurrency").value);
    document.getElementById("val-context").textContent = String(CONTEXT_STOPS[ctxIdx]);
    document.getElementById("val-gen").textContent = document.getElementById("ctrl-gen").value;
    document.getElementById("val-concurrency").textContent = String(CONCURRENCY_STOPS[concIdx]);
    document.getElementById("val-existing-load").textContent = document.getElementById("ctrl-existing-load").value + " W";
    const capOn = document.getElementById("ctrl-max-power-enabled").checked;
    document.getElementById("ctrl-max-power").disabled = !capOn;
    document.getElementById("val-max-power").textContent = capOn
      ? document.getElementById("ctrl-max-power").value + " W"
      : "Off";
  }

  function renderPresetChips() {
    const container = document.getElementById("preset-chips");
    container.textContent = "";
    for (const preset of presets) {
      const btn = el("button", "preset-chip" + (preset.id === activePresetId ? " active" : ""), preset.short_label);
      btn.type = "button";
      btn.title = preset.title;
      btn.addEventListener("click", () => {
        activePresetId = preset.id;
        applySpecToControls(preset.spec);
        renderPresetChips();
        renderPlan();
      });
      container.appendChild(btn);
    }
    const found = presets.find((p) => p.id === activePresetId);
    document.getElementById("active-preset-label").textContent = found ? found.title : "Custom workload";
  }

  function renderNecChart(plan) {
    const svg = document.getElementById("nec-svg");
    while (svg.firstChild) {
      svg.removeChild(svg.firstChild);
    }
    const circuit = plan.workload.circuit;
    const limitW = circuit ? catalog.grid_policy.circuit_limits_w[circuit] : 1920.0;
    const warnW = limitW * catalog.grid_policy.warn_fraction_of_nec_limit;
    const existingW = Number(plan.workload.existing_circuit_load_w || 0);
    const maxScale = Math.max(limitW * 1.15, existingW + 450, 500);

    document.getElementById("nec-chart-subtitle").textContent = circuit
      ? circuit + " continuous limit = " + limitW.toFixed(0) + " W (90% warn = " + warnW.toFixed(0) + " W)"
      : "Unconstrained (showing 20A / 1,920 W reference scale)";

    const leftPad = 178;
    const rightPad = 95;
    const barW = 760 - leftPad - rightPad;
    const toX = (w) => leftPad + (Math.min(w, maxScale) / maxScale) * barW;

    plan.candidates.forEach((cand, idx) => {
      const y = 26 + idx * 36;
      svg.appendChild(svgEl("text", { x: 8, y: y + 16, class: "svg-axis-label" })).textContent = cand.target_label;
      svg.appendChild(svgEl("rect", { x: leftPad, y, width: barW, height: 22, rx: 4, class: "svg-bar-bg" }));

      if (existingW > 0) {
        svg.appendChild(svgEl("rect", {
          x: leftPad,
          y: y + 2,
          width: Math.max(0, toX(existingW) - leftPad),
          height: 18,
          rx: 2,
          class: "svg-bar-base",
        }));
      }

      if (cand.estimated_wall_power_w === null) {
        svg.appendChild(svgEl("text", {
          x: leftPad + 10,
          y: y + 15,
          class: "svg-value-label",
        })).textContent = "Unmeasured / Not Instrumented (no power sensor in receipt)";
      } else {
        const startX = toX(existingW);
        const endX = toX(existingW + cand.estimated_wall_power_w);
        const s2Status = cand.stages[1].status;
        const barClass = s2Status === "DENY" ? "svg-bar-deny" : s2Status === "DEFER" ? "svg-bar-defer" : "svg-bar-pass";
        svg.appendChild(svgEl("rect", {
          x: startX,
          y: y + 2,
          width: Math.max(3, endX - startX),
          height: 18,
          rx: 3,
          class: barClass,
        }));
        const totalW = existingW + cand.estimated_wall_power_w;
        svg.appendChild(svgEl("text", {
          x: leftPad + barW + 8,
          y: y + 15,
          class: "svg-value-label",
        })).textContent = totalW.toFixed(0) + " W";
      }
    });

    const warnX = toX(warnW);
    const limX = toX(limitW);
    svg.appendChild(svgEl("line", { x1: warnX, y1: 16, x2: warnX, y2: 206, class: "svg-warn-line" }));
    svg.appendChild(svgEl("text", { x: warnX - 2, y: 12, class: "svg-warn-label", "text-anchor": "end" })).textContent = "90% " + warnW.toFixed(0) + "W";
    svg.appendChild(svgEl("line", { x1: limX, y1: 16, x2: limX, y2: 206, class: "svg-limit-line" }));
    svg.appendChild(svgEl("text", { x: limX + 4, y: 12, class: "svg-limit-label" })).textContent = "NEC " + limitW.toFixed(0) + "W";
  }

  function renderPlan() {
    const spec = readSpecFromControls();
    const plan = routeWorkload(spec, catalog, fabricV21Bundle);
    lastPlan = plan;

    const hero = document.getElementById("decision-hero");
    hero.className = "panel decision-hero status-" + plan.plan_status.toLowerCase();
    document.getElementById("hero-target").textContent = plan.recommended_target_label;
    document.getElementById("hero-rationale").textContent = plan.rationale;

    const pill = document.getElementById("hero-status-pill");
    pill.className = statusPillClass(plan.plan_status);
    pill.textContent = plan.plan_status;

    const winner = plan.candidates.find((c) => c.target_id === plan.recommended_target_id);
    document.getElementById("hero-metric").textContent = winner && winner.measured_metric_value !== null
      ? winner.measured_metric_value + " " + winner.measured_metric_unit
      : "—";
    document.getElementById("hero-power").textContent = winner
      ? (winner.estimated_wall_power_w !== null
          ? winner.estimated_wall_power_w.toFixed(2) + " W est. wall (" + winner.power_provenance + ")"
          : "Power: Unmeasured / Not Instrumented")
      : "Fail-closed guard active";
    document.getElementById("hero-digest").textContent =
      "schema: " + plan.schema + " · " + plan.cited_receipts.length + " pinned receipt(s) cited";
    document.getElementById("hero-v21-badge").textContent = plan.fabric_v21_loaded
      ? "Fabric V2.1: UNVERIFIED LOCAL FILE (self-declared, " + fabricV21Bundle.regions.length + " region(s))"
      : "Fabric V2.1: NOT LOADED (v2.0 synthetic-only guard active)";

    const matrix = document.getElementById("pipeline-matrix");
    matrix.textContent = "";
    for (const cand of plan.candidates) {
      const row = el("div", "pipeline-row" + (cand.verdict === "SELECTED" ? " row-selected" : ""));
      const tCell = el("div", "target-cell");
      tCell.appendChild(el("div", "target-name", cand.target_label));
      tCell.appendChild(el("div", "target-sub", cand.architecture));
      const mText = cand.measured_metric_value !== null
        ? cand.measured_metric_value + " " + cand.measured_metric_unit
        : (cand.verdict === "UNMEASURED" ? "Unmeasured / Not Instrumented" : cand.verdict);
      tCell.appendChild(el("div", "target-metric", mText));
      tCell.appendChild(el("span", statusPillClass(cand.verdict), cand.verdict));
      row.appendChild(tCell);

      for (const st of cand.stages) {
        const sCell = el("div", "stage-cell st-" + st.status.toLowerCase());
        const top = el("div", "stage-top");
        top.appendChild(el("span", statusPillClass(st.status), st.status));
        top.appendChild(el("span", "stage-code", st.codes[0] || ""));
        sCell.appendChild(top);
        sCell.appendChild(el("div", "stage-summary", st.summary));
        row.appendChild(sCell);
      }
      matrix.appendChild(row);
    }

    renderNecChart(plan);

    const tbody = document.getElementById("receipts-tbody");
    tbody.textContent = "";
    document.getElementById("receipt-count").textContent = plan.cited_receipts.length + " pinned receipt(s)";
    for (const ref of plan.cited_receipts) {
      const tr = document.createElement("tr");
      const tdId = document.createElement("td");
      tdId.appendChild(el("code", "", ref.id));
      tr.appendChild(tdId);

      const tdTag = document.createElement("td");
      const tagClass = ref.status_tag === "MEASURED"
        ? "pill pill-pass"
        : ref.status_tag === "SYNTHETIC_TRANSPORT"
          ? "pill pill-defer"
          : "pill pill-blocked";
      tdTag.appendChild(el("span", tagClass, ref.status_tag));
      tr.appendChild(tdTag);

      const tdSha = document.createElement("td");
      tdSha.className = "mono muted-sm";
      tdSha.title = ref.sha256;
      tdSha.textContent = ref.sha256.slice(0, 16) + "…";
      tr.appendChild(tdSha);

      const tdSrc = document.createElement("td");
      tdSrc.appendChild(el("div", "mono muted-sm", ref.source));
      tdSrc.appendChild(el("div", "muted-sm", ref.power_basis + " — " + ref.note));
      tr.appendChild(tdSrc);
      tbody.appendChild(tr);
    }
  }

  function wireEvents() {
    const controlIds = [
      "ctrl-task", "ctrl-context", "ctrl-gen", "ctrl-concurrency",
      "ctrl-quality", "ctrl-attn", "ctrl-embed-batch", "ctrl-gemm-m",
      "ctrl-circuit", "ctrl-existing-load", "ctrl-max-power-enabled",
      "ctrl-max-power", "ctrl-low-power",
    ];
    for (const id of controlIds) {
      const node = document.getElementById(id);
      const evt = node.tagName === "INPUT" && node.type === "range" ? "input" : "change";
      node.addEventListener(evt, () => {
        activePresetId = "";
        updateControlLabels();
        renderPresetChips();
        renderPlan();
      });
    }

    document.getElementById("btn-reset").addEventListener("click", () => {
      fabricV21Bundle = null;
      const v21Status = document.getElementById("v21-status");
      v21Status.className = "v21-status mono";
      v21Status.textContent = "Not loaded — v2.0 synthetic-only guard active.";
      activePresetId = "decode_2080ti_peak";
      const defPreset = presets.find((p) => p.id === activePresetId);
      applySpecToControls(defPreset.spec);
      renderPresetChips();
      renderPlan();
    });

    document.getElementById("btn-export-json").addEventListener("click", () => {
      if (!lastPlan) return;
      const blob = new Blob([JSON.stringify(lastPlan, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "boylenet_dispatch_plan.json";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    });

    try {
      const savedTheme = window.localStorage.getItem("boylenet-labs-theme");
      if (savedTheme === "light" || savedTheme === "dark") {
        document.documentElement.setAttribute("data-theme", savedTheme);
        document.getElementById("theme-toggle").textContent = savedTheme === "dark" ? "Light Mode" : "Dark Mode";
      }
    } catch (_err) { /* ignore */ }
    document.getElementById("theme-toggle").addEventListener("click", () => {
      const html = document.documentElement;
      const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
      html.setAttribute("data-theme", next);
      try { window.localStorage.setItem("boylenet-labs-theme", next); } catch (_err) { /* ignore */ }
      document.getElementById("theme-toggle").textContent = next === "dark" ? "Light Mode" : "Dark Mode";
    });

    document.getElementById("ctrl-v21-file").addEventListener("change", (ev) => {
      const file = ev.target.files && ev.target.files[0];
      const statusNode = document.getElementById("v21-status");
      if (!file) {
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        try {
          fabricV21Bundle = parseFabricV21Text(String(reader.result), false);
          statusNode.className = "v21-status mono loaded";
          statusNode.textContent = "UNVERIFIED LOCAL FILE (self-declared) — loaded " + fabricV21Bundle.regions.length + " region(s) from " + file.name + " (not cryptographically verified)";
        } catch (err) {
          fabricV21Bundle = null;
          statusNode.className = "v21-status mono error";
          statusNode.textContent = "Rejected: " + String(err.message || err);
        }
        renderPlan();
      };
      reader.readAsText(file);
    });
  }

  // Initialize UI with Peak RTX 2080 Ti canonical preset (or query param ?preset=...).
  const params = new URLSearchParams(window.location.search);
  const qPreset = params.get("preset");
  const initialPreset = presets.find((p) => p.id === qPreset) || presets.find((p) => p.id === "decode_2080ti_peak") || presets[0];
  activePresetId = initialPreset.id;
  applySpecToControls(initialPreset.spec);
  renderPresetChips();
  wireEvents();
  renderPlan();
})();
