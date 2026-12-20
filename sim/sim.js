/* Boylenet Labs — Analytical KV-vs-Recompute & Hardware Roofline Simulator
 * Pure static client-side JavaScript. Zero CDN, zero external requests.
 * Physics constants and equations mirror physics.py identically (< 1e-12 delta).
 */

(function (root) {
  "use strict";

  const BYTES_PER_MIB = 1024.0 * 1024.0;
  const BYTES_PER_GIB = 1024.0 * 1024.0 * 1024.0;
  const MARGINAL_REL_BAND = 0.03;
  const IDLE_POWER_FRACTION = 0.25;
  const CUDA_BASE_OVERHEAD_GIB = 0.5;
  const WORKSPACE_WEIGHT_FRACTION = 0.05;

  const GPU_CATALOG = {
    tesla_t4: {
      id: "tesla_t4",
      name: "Tesla T4",
      fp16_tflops: 65.1,
      hbm_gbps: 320.0,
      tdp_w: 70.0,
      vram_gib: 16.0,
      note: "Turing sm_75 Tensor Core peak FP16, GDDR6 256-bit.",
    },
    rtx_2080ti: {
      id: "rtx_2080ti",
      name: "RTX 2080 Ti",
      fp16_tflops: 107.6,
      hbm_gbps: 616.0,
      tdp_w: 250.0,
      vram_gib: 11.0,
      note: "Turing sm_75 Tensor Core peak FP16, GDDR6 352-bit.",
    },
    h100_sxm: {
      id: "h100_sxm",
      name: "H100 SXM5",
      fp16_tflops: 989.4,
      hbm_gbps: 3350.0,
      tdp_w: 700.0,
      vram_gib: 80.0,
      note: "Hopper dense FP16 Tensor Core peak, HBM3.",
    },
    arrow_lake_s: {
      id: "arrow_lake_s",
      name: "Arrow Lake-S Edge",
      fp16_tflops: 12.0,
      hbm_gbps: 89.6,
      tdp_w: 35.0,
      vram_gib: 30.1,
      note: "Analytical per-node DDR5-5600 / edge envelope estimate.",
    },
  };

  const MODEL_PRESETS = {
    qwen3_1_7b: {
      id: "qwen3_1_7b",
      name: "Qwen3-1.7B",
      num_layers: 28,
      num_q_heads: 16,
      num_kv_heads: 8,
      head_dim: 128,
      active_params_b: 1.72,
      total_params_b: 1.72,
      weight_bytes: 2.0,
    },
    qwen2_5_7b: {
      id: "qwen2_5_7b",
      name: "Qwen2.5-7B",
      num_layers: 28,
      num_q_heads: 28,
      num_kv_heads: 4,
      head_dim: 128,
      active_params_b: 7.62,
      total_params_b: 7.62,
      weight_bytes: 2.0,
    },
    qwen3_30b_a3b: {
      id: "qwen3_30b_a3b",
      name: "Qwen3-30B-A3B MoE",
      num_layers: 48,
      num_q_heads: 32,
      num_kv_heads: 4,
      head_dim: 128,
      active_params_b: 3.3,
      total_params_b: 30.5,
      weight_bytes: 2.0,
    },
    llama3_1_70b: {
      id: "llama3_1_70b",
      name: "Llama-3.1-70B",
      num_layers: 80,
      num_q_heads: 64,
      num_kv_heads: 8,
      head_dim: 128,
      active_params_b: 70.6,
      total_params_b: 70.6,
      weight_bytes: 2.0,
    },
  };

  const CODEC_PRESETS = {
    fp16: {
      id: "fp16",
      name: "FP16 (1.00×)",
      compression_ratio: 1.0,
      bits_per_elem: 16.0,
      default_overhead_ms: 0.0,
      note: "Uncompressed FP16 baseline (16 bits/element).",
    },
    affine_k8v4: {
      id: "affine_k8v4",
      name: "AffineK8V4 (~2.67×)",
      compression_ratio: 16.0 / 6.0,
      bits_per_elem: 6.0,
      default_overhead_ms: 1.5,
      note: "Ideal packed 8b K + 4b V (16/6×). Scale/zero metadata reduces wire shrinkage.",
    },
    rotated_k4v4_l01fp16: {
      id: "rotated_k4v4_l01fp16",
      name: "RotatedK4V4_L01Fp16 (~3.78×)",
      compression_ratio: 3.78,
      bits_per_elem: 16.0 / 3.78,
      default_overhead_ms: 4.0,
      note: "Nominal ~3.78× factor. Layers 0–1 keep FP16 K before rotation and metadata.",
    },
  };

  const INTERCONNECT_PRESETS = {
    gbe_1: {
      id: "gbe_1",
      name: "1 GbE TCP",
      line_rate_gbps: 1.0,
      goodput_eff: 0.92,
      frame_overhead_pct: 4.5,
      rtt_ms: 0.35,
    },
    gbe_10_tcp: {
      id: "gbe_10_tcp",
      name: "10 GbE TCP",
      line_rate_gbps: 10.0,
      goodput_eff: 0.9,
      frame_overhead_pct: 4.5,
      rtt_ms: 0.18,
    },
    gbe_25_tcp: {
      id: "gbe_25_tcp",
      name: "25 GbE TCP",
      line_rate_gbps: 25.0,
      goodput_eff: 0.86,
      frame_overhead_pct: 4.5,
      rtt_ms: 0.15,
    },
    gbe_25_roce: {
      id: "gbe_25_roce",
      name: "25 GbE RoCEv2",
      line_rate_gbps: 25.0,
      goodput_eff: 0.95,
      frame_overhead_pct: 3.5,
      rtt_ms: 0.02,
    },
    usbc_10g: {
      id: "usbc_10g",
      name: "USB-C 10G xhci_dbc",
      line_rate_gbps: 10.0,
      goodput_eff: 0.72,
      frame_overhead_pct: 8.0,
      rtt_ms: 0.25,
    },
    ib_400g: {
      id: "ib_400g",
      name: "400G IB",
      line_rate_gbps: 400.0,
      goodput_eff: 0.94,
      frame_overhead_pct: 2.5,
      rtt_ms: 0.004,
    },
  };

  const HARDWARE_PRESETS = {
    dual_t4_10g_tcp: {
      id: "dual_t4_10g_tcp",
      name: "Dual Tesla T4 (10GbE TCP)",
      prefill_gpu: "tesla_t4",
      decode_gpu: "tesla_t4",
      interconnect: "gbe_10_tcp",
      model: "qwen3_1_7b",
      codec: "fp16",
      context_len: 4096,
      gen_len: 256,
      concurrency: 1,
    },
    dual_t4_25g_roce: {
      id: "dual_t4_25g_roce",
      name: "Dual Tesla T4 (25GbE RoCEv2)",
      prefill_gpu: "tesla_t4",
      decode_gpu: "tesla_t4",
      interconnect: "gbe_25_roce",
      model: "qwen3_1_7b",
      codec: "affine_k8v4",
      context_len: 8192,
      gen_len: 256,
      concurrency: 1,
    },
    "2080ti_t4_25g": {
      id: "2080ti_t4_25g",
      name: "RTX 2080 Ti + T4 (25GbE)",
      prefill_gpu: "rtx_2080ti",
      decode_gpu: "tesla_t4",
      interconnect: "gbe_25_roce",
      model: "qwen3_1_7b",
      codec: "affine_k8v4",
      context_len: 8192,
      gen_len: 256,
      concurrency: 1,
    },
    dual_h100_400g_ib: {
      id: "dual_h100_400g_ib",
      name: "Dual H100 (400G IB)",
      prefill_gpu: "h100_sxm",
      decode_gpu: "h100_sxm",
      interconnect: "ib_400g",
      model: "qwen3_30b_a3b",
      codec: "fp16",
      context_len: 16384,
      gen_len: 512,
      concurrency: 4,
    },
    edge_3x_arrow_lake_usbc: {
      id: "edge_3x_arrow_lake_usbc",
      name: "3× Arrow Lake-S Edge (USB-C 10G)",
      prefill_gpu: "arrow_lake_s",
      decode_gpu: "arrow_lake_s",
      interconnect: "usbc_10g",
      model: "qwen2_5_7b",
      codec: "affine_k8v4",
      context_len: 4096,
      gen_len: 256,
      concurrency: 1,
    },
  };

  function clamp(value, lo, hi) {
    const n = Number(value);
    if (!Number.isFinite(n)) return lo;
    if (n < lo) return lo;
    if (n > hi) return hi;
    return n;
  }

  function normalizeParams(p) {
    const nActive = clamp(p.active_params_b, 0.05, 2000.0);
    const nTotal = clamp(p.total_params_b, nActive, 2000.0);
    const kvHeads = Math.round(clamp(p.num_kv_heads, 1.0, 256.0));
    const qHeads = Math.round(clamp(p.num_q_heads, kvHeads, 512.0));
    return {
      prefill_tflops: clamp(p.prefill_tflops, 0.1, 10000.0),
      prefill_hbm_gbps: clamp(p.prefill_hbm_gbps, 1.0, 100000.0),
      prefill_tdp_w: clamp(p.prefill_tdp_w, 1.0, 5000.0),
      prefill_vram_gib: clamp(p.prefill_vram_gib, 1.0, 2048.0),
      decode_tflops: clamp(p.decode_tflops, 0.1, 10000.0),
      decode_hbm_gbps: clamp(p.decode_hbm_gbps, 1.0, 100000.0),
      decode_tdp_w: clamp(p.decode_tdp_w, 1.0, 5000.0),
      decode_vram_gib: clamp(p.decode_vram_gib, 1.0, 2048.0),
      compute_eff: clamp(p.compute_eff, 0.05, 1.0),
      mem_eff: clamp(p.mem_eff, 0.05, 1.0),
      num_layers: Math.round(clamp(p.num_layers, 1.0, 512.0)),
      num_q_heads: qHeads,
      num_kv_heads: kvHeads,
      head_dim: Math.round(clamp(p.head_dim, 16.0, 1024.0)),
      active_params_b: nActive,
      total_params_b: nTotal,
      weight_bytes: clamp(p.weight_bytes, 0.25, 4.0),
      compression_ratio: clamp(p.compression_ratio, 1.0, 32.0),
      codec_overhead_ms: clamp(p.codec_overhead_ms, 0.0, 5000.0),
      line_rate_gbps: clamp(p.line_rate_gbps, 0.05, 10000.0),
      goodput_eff: clamp(p.goodput_eff, 0.05, 1.0),
      frame_overhead_pct: clamp(p.frame_overhead_pct, 0.0, 100.0),
      rtt_ms: clamp(p.rtt_ms, 0.0, 1000.0),
      context_len: clamp(p.context_len, 1.0, 1048576.0),
      gen_len: clamp(p.gen_len, 1.0, 65536.0),
      concurrency: clamp(p.concurrency, 1.0, 1024.0),
    };
  }

  function kvBytesPerTokenFp16(p) {
    return 2.0 * p.num_layers * p.num_kv_heads * p.head_dim * 2.0;
  }

  function effectiveBandwidthGbps(p) {
    return (p.line_rate_gbps * p.goodput_eff) / (1.0 + p.frame_overhead_pct / 100.0);
  }

  function effectiveBandwidthBytesPerS(p) {
    return (effectiveBandwidthGbps(p) * 1.0e9) / 8.0;
  }

  function prefillCoeffs(p, gpuTflops, gpuHbmGbps) {
    const peakFlopsS = gpuTflops * 1.0e12 * p.compute_eff;
    const peakBytesS = gpuHbmGbps * 1.0e9 * p.mem_eff;
    const nActive = p.active_params_b * 1.0e9;
    const nTotal = p.total_params_b * 1.0e9;
    const kvTok = kvBytesPerTokenFp16(p);
    const c = p.concurrency;

    const a1 = ((2.0 * nActive * c) / peakFlopsS) * 1000.0;
    const a2 =
      ((2.0 * p.num_layers * p.num_q_heads * p.head_dim * c) / peakFlopsS) * 1000.0;
    const m0 = ((nTotal * p.weight_bytes) / peakBytesS) * 1000.0;
    const m1 = ((kvTok * c) / peakBytesS) * 1000.0;
    return { a1, a2, m0, m1 };
  }

  function solveCrossoverContextS(rawParams) {
    const p = normalizeParams(rawParams);
    const coeffs = prefillCoeffs(p, p.decode_tflops, p.decode_hbm_gbps);
    const a1 = coeffs.a1;
    const a2 = coeffs.a2;
    const m0 = coeffs.m0;
    const m1 = coeffs.m1;

    const kvTok = kvBytesPerTokenFp16(p);
    const effBwBps = effectiveBandwidthBytesPerS(p);
    const t0 = p.rtt_ms + p.codec_overhead_ms;
    const b = ((kvTok * p.concurrency) / p.compression_ratio / effBwBps) * 1000.0;

    const diff = b - a1;
    const disc = diff * diff + 4.0 * a2 * t0;
    const sqrtDisc = Math.sqrt(Math.max(0.0, disc));
    let rC = (diff + sqrtDisc) / (2.0 * a2);
    if (rC < 0.0) rC = 0.0;

    let sStar = 0.0;
    let hasLowSDip = false;
    if (Math.abs(m1 - b) <= 1.0e-18) {
      sStar = m0 <= t0 ? rC : 0.0;
    } else if (m1 < b) {
      const sLo = Math.max(0.0, (m0 - t0) / (b - m1));
      if (sLo <= rC) {
        sStar = rC;
        hasLowSDip = m0 > t0 && sLo > 0.0;
      } else {
        sStar = 0.0;
      }
    } else {
      if (t0 < m0) {
        sStar = 0.0;
      } else {
        const sHi = (t0 - m0) / (m1 - b);
        sStar = Math.min(rC, sHi);
      }
    }

    if (!Number.isFinite(sStar) || sStar < 0.0) sStar = 0.0;

    return {
      crossover_s: sStar,
      transfer_always_wins: sStar === 0.0,
      has_low_s_dip: hasLowSDip,
      compute_root_s: rC,
      t_fixed_ms: t0,
      wire_slope_ms_per_tok: b,
    };
  }

  function vramMaxContextS(rawParams, vramGib) {
    const p = normalizeParams(rawParams);
    const weightGib = (p.total_params_b * 1.0e9 * p.weight_bytes) / BYTES_PER_GIB;
    const overheadGib = CUDA_BASE_OVERHEAD_GIB + WORKSPACE_WEIGHT_FRACTION * weightGib;
    const availGib = vramGib - weightGib - overheadGib;
    if (availGib <= 0.0) return 0.0;
    const kvGibPerTok = (kvBytesPerTokenFp16(p) * p.concurrency) / BYTES_PER_GIB;
    return Math.max(0.0, availGib / kvGibPerTok - p.gen_len);
  }

  function computePoint(rawParams) {
    const p = normalizeParams(rawParams);
    const s = p.context_len;
    const g = p.gen_len;
    const c = p.concurrency;
    const nActive = p.active_params_b * 1.0e9;
    const nTotal = p.total_params_b * 1.0e9;
    const kvTokFp16 = kvBytesPerTokenFp16(p);

    const kvBytesFp16 = kvTokFp16 * s * c;
    const kvBytesWire = kvBytesFp16 / p.compression_ratio;
    const kvBytesTotalSg = kvTokFp16 * (s + g) * c;
    const kvMibFp16 = kvBytesFp16 / BYTES_PER_MIB;
    const kvMibWire = kvBytesWire / BYTES_PER_MIB;
    const kvGibFp16 = kvBytesFp16 / BYTES_PER_GIB;
    const kvGibWire = kvBytesWire / BYTES_PER_GIB;

    const effBwGbps = effectiveBandwidthGbps(p);
    const effBwBps = effectiveBandwidthBytesPerS(p);
    const effBwMibS = effBwBps / BYTES_PER_MIB;

    const wireOnlyMs = (kvBytesWire / effBwBps) * 1000.0;
    const tFixedMs = p.rtt_ms + p.codec_overhead_ms;
    const transferMs = tFixedMs + wireOnlyMs;

    const flopsPrefillLinear = 2.0 * nActive * s * c;
    const flopsPrefillAttn =
      2.0 * p.num_layers * p.num_q_heads * p.head_dim * s * s * c;
    const flopsPrefill = flopsPrefillLinear + flopsPrefillAttn;
    const bytesPrefill = nTotal * p.weight_bytes + kvBytesFp16;
    const aiPrefill = flopsPrefill / bytesPrefill;

    const prefillComputeMs =
      (flopsPrefill / (p.prefill_tflops * 1.0e12 * p.compute_eff)) * 1000.0;
    const prefillMemMs =
      (bytesPrefill / (p.prefill_hbm_gbps * 1.0e9 * p.mem_eff)) * 1000.0;
    const prefillMs = Math.max(prefillComputeMs, prefillMemMs);
    const prefillAchievedTflops = flopsPrefill / (prefillMs / 1000.0) / 1.0e12;
    const prefillRidgeAi = (p.prefill_tflops * 1.0e12) / (p.prefill_hbm_gbps * 1.0e9);
    const prefillRegime =
      prefillComputeMs >= prefillMemMs ? "compute-bound" : "memory-bound";

    const recomputeComputeMs =
      (flopsPrefill / (p.decode_tflops * 1.0e12 * p.compute_eff)) * 1000.0;
    const recomputeMemMs =
      (bytesPrefill / (p.decode_hbm_gbps * 1.0e9 * p.mem_eff)) * 1000.0;
    const recomputeMs = Math.max(recomputeComputeMs, recomputeMemMs);

    const sAvg = s + 0.5 * (g - 1.0);
    const flopsDecodeStep =
      2.0 * nActive * c +
      4.0 * p.num_layers * p.num_q_heads * p.head_dim * sAvg * c;
    const bytesDecodeStep = nActive * p.weight_bytes + kvTokFp16 * sAvg * c;
    const flopsDecode = g * flopsDecodeStep;
    const bytesDecode = g * bytesDecodeStep;
    const aiDecode = flopsDecode / bytesDecode;

    const decodeComputeMs =
      (flopsDecode / (p.decode_tflops * 1.0e12 * p.compute_eff)) * 1000.0;
    const decodeMemMs =
      (bytesDecode / (p.decode_hbm_gbps * 1.0e9 * p.mem_eff)) * 1000.0;
    const decodeMs = Math.max(decodeComputeMs, decodeMemMs);
    const decodeAchievedTflops = flopsDecode / (decodeMs / 1000.0) / 1.0e12;
    const decodeRidgeAi = (p.decode_tflops * 1.0e12) / (p.decode_hbm_gbps * 1.0e9);
    const decodeRegime =
      decodeComputeMs >= decodeMemMs ? "compute-bound" : "memory-bound";
    const decodeTokS = (g * c) / (decodeMs / 1000.0);

    const ratioRecomputeVsTransfer = recomputeMs / transferMs;
    const ratioPrefillVsTransfer = prefillMs / transferMs;
    const monoE2eMs = recomputeMs + decodeMs;
    const disaggPrefixE2eMs = transferMs + decodeMs;
    const disaggColdE2eMs = prefillMs + transferMs + decodeMs;

    const weightGib = (nTotal * p.weight_bytes) / BYTES_PER_GIB;
    const overheadGib = CUDA_BASE_OVERHEAD_GIB + WORKSPACE_WEIGHT_FRACTION * weightGib;
    const kvGibTotalSg = kvBytesTotalSg / BYTES_PER_GIB;
    const peakVramGib = weightGib + kvGibTotalSg + overheadGib;
    const prefillVramSpill = peakVramGib > p.prefill_vram_gib;
    const decodeVramSpill = peakVramGib > p.decode_vram_gib;
    const vramSpill = prefillVramSpill || decodeVramSpill;
    const minVramGib = Math.min(p.prefill_vram_gib, p.decode_vram_gib);
    const vramMaxS = vramMaxContextS(p, minVramGib);

    const crossover = solveCrossoverContextS(p);
    const crossoverS = crossover.crossover_s;

    const relDiffKv =
      Math.abs(recomputeMs - transferMs) / Math.max(recomputeMs, transferMs);
    let regionBw = "local";
    if (vramSpill) regionBw = "vram_spill";
    else if (relDiffKv <= MARGINAL_REL_BAND) regionBw = "marginal";
    else if (transferMs < recomputeMs) regionBw = "disaggregated";

    const relDiffE2e =
      Math.abs(monoE2eMs - disaggPrefixE2eMs) /
      Math.max(monoE2eMs, disaggPrefixE2eMs);
    let regionGen = "local";
    if (vramSpill) regionGen = "vram_spill";
    else if (relDiffE2e <= MARGINAL_REL_BAND) regionGen = "marginal";
    else if (disaggPrefixE2eMs < monoE2eMs) regionGen = "disaggregated";

    const totalGenTokens = g * c;
    const energyMonoJ = p.decode_tdp_w * (monoE2eMs / 1000.0);
    const energyDisaggJ =
      p.prefill_tdp_w * (prefillMs / 1000.0) +
      p.decode_tdp_w * (decodeMs / 1000.0) +
      IDLE_POWER_FRACTION *
        (p.prefill_tdp_w + p.decode_tdp_w) *
        (transferMs / 1000.0);
    const energyJPerTokMono = energyMonoJ / totalGenTokens;
    const energyJPerTokDisagg = energyDisaggJ / totalGenTokens;

    return {
      kv_bytes_per_tok_fp16: kvTokFp16,
      kv_bytes_fp16: kvBytesFp16,
      kv_bytes_wire: kvBytesWire,
      kv_mib_fp16: kvMibFp16,
      kv_mib_wire: kvMibWire,
      kv_gib_fp16: kvGibFp16,
      kv_gib_wire: kvGibWire,
      effective_bw_gbps: effBwGbps,
      effective_bw_mib_s: effBwMibS,
      wire_only_ms: wireOnlyMs,
      t_fixed_ms: tFixedMs,
      transfer_ms: transferMs,
      flops_prefill: flopsPrefill,
      bytes_prefill: bytesPrefill,
      ai_prefill: aiPrefill,
      prefill_compute_ms: prefillComputeMs,
      prefill_mem_ms: prefillMemMs,
      prefill_ms: prefillMs,
      prefill_achieved_tflops: prefillAchievedTflops,
      prefill_ridge_ai: prefillRidgeAi,
      prefill_regime: prefillRegime,
      recompute_ms: recomputeMs,
      flops_decode: flopsDecode,
      bytes_decode: bytesDecode,
      ai_decode: aiDecode,
      decode_compute_ms: decodeComputeMs,
      decode_mem_ms: decodeMemMs,
      decode_ms: decodeMs,
      decode_achieved_tflops: decodeAchievedTflops,
      decode_ridge_ai: decodeRidgeAi,
      decode_regime: decodeRegime,
      decode_tok_s: decodeTokS,
      ratio_recompute_vs_transfer: ratioRecomputeVsTransfer,
      ratio_prefill_vs_transfer: ratioPrefillVsTransfer,
      mono_e2e_ms: monoE2eMs,
      disagg_prefix_e2e_ms: disaggPrefixE2eMs,
      disagg_cold_e2e_ms: disaggColdE2eMs,
      weight_gib: weightGib,
      overhead_gib: overheadGib,
      kv_gib_total_sg: kvGibTotalSg,
      peak_vram_gib: peakVramGib,
      prefill_vram_spill: prefillVramSpill,
      decode_vram_spill: decodeVramSpill,
      vram_spill: vramSpill,
      vram_max_s: vramMaxS,
      crossover_s: crossoverS,
      transfer_always_wins: Boolean(crossover.transfer_always_wins),
      has_low_s_dip: Boolean(crossover.has_low_s_dip),
      rel_diff_kv: relDiffKv,
      rel_diff_e2e: relDiffE2e,
      region_bw: regionBw,
      region_gen: regionGen,
      energy_mono_j: energyMonoJ,
      energy_disagg_j: energyDisaggJ,
      energy_j_per_tok_mono: energyJPerTokMono,
      energy_j_per_tok_disagg: energyJPerTokDisagg,
    };
  }

  function rooflineCeilingTflops(aiFlopPerByte, peakTflops, hbmGbps, efficiency) {
    const ai = Math.max(0.0, Number(aiFlopPerByte));
    const eff = clamp(efficiency === undefined ? 1.0 : efficiency, 0.05, 1.0);
    const computeCap = Math.max(0.0, Number(peakTflops)) * eff;
    const memCap = (ai * Math.max(0.0, Number(hbmGbps)) * eff) / 1000.0;
    return Math.min(computeCap, memCap);
  }

  const API = {
    BYTES_PER_MIB,
    BYTES_PER_GIB,
    MARGINAL_REL_BAND,
    IDLE_POWER_FRACTION,
    CUDA_BASE_OVERHEAD_GIB,
    WORKSPACE_WEIGHT_FRACTION,
    GPU_CATALOG,
    MODEL_PRESETS,
    CODEC_PRESETS,
    INTERCONNECT_PRESETS,
    HARDWARE_PRESETS,
    normalizeParams,
    kvBytesPerTokenFp16,
    effectiveBandwidthGbps,
    effectiveBandwidthBytesPerS,
    solveCrossoverContextS,
    vramMaxContextS,
    computePoint,
    rooflineCeilingTflops,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = API;
  }
  root.BoylenetRoofline = API;

  if (typeof document === "undefined") {
    return;
  }

  /* ---------------------------------------------------------------------- */
  /* Interactive Browser Application                                         */
  /* ---------------------------------------------------------------------- */

  const SVG_NS = "http://www.w3.org/2000/svg";
  const PHASE_BW_MIN = 0.5;
  const PHASE_BW_MAX = 400.0;
  const PHASE_S_MIN = 512.0;
  const PHASE_S_MAX = 65536.0;
  const PHASE_G_MIN = 32.0;
  const PHASE_G_MAX = 2048.0;
  const ROOF_AI_MIN = 0.5;
  const ROOF_AI_MAX = 16384.0;
  const ROOF_TF_MIN = 0.1;
  const ROOF_TF_MAX = 1500.0;

  const PHASE_VIEW = { w: 760, h: 390, padL: 64, padR: 22, padT: 20, padB: 46 };
  const ROOF_VIEW = { w: 760, h: 340, padL: 64, padR: 24, padT: 20, padB: 46 };

  const REGION_META = {
    local: { label: "Local Monolithic Wins", cls: "badge-local" },
    disaggregated: { label: "Disaggregated KV Transfer Wins", cls: "badge-disagg" },
    marginal: { label: "Bandwidth-Bound / Marginal ±3%", cls: "badge-marginal" },
    vram_spill: { label: "VRAM Spill", cls: "badge-spill" },
  };

  const state = {
    theme: "dark",
    phaseMode: "bw", // "bw" | "gen"
    activePreset: "dual_t4_10g_tcp",
    activeModel: "qwen3_1_7b",
    activeCodec: "fp16",
    activeInterconnect: "gbe_10_tcp",
    showTuringRefs: true,
    overlayEnabled: true,
    overlayPoints: [],
    overlaySource: "",
    params: {
      prefill_tflops: 65.1,
      prefill_hbm_gbps: 320.0,
      prefill_tdp_w: 70.0,
      prefill_vram_gib: 16.0,
      decode_tflops: 65.1,
      decode_hbm_gbps: 320.0,
      decode_tdp_w: 70.0,
      decode_vram_gib: 16.0,
      compute_eff: 0.45,
      mem_eff: 0.65,
      num_layers: 28,
      num_q_heads: 16,
      num_kv_heads: 8,
      head_dim: 128,
      active_params_b: 1.72,
      total_params_b: 1.72,
      weight_bytes: 2.0,
      compression_ratio: 1.0,
      codec_overhead_ms: 0.0,
      line_rate_gbps: 10.0,
      goodput_eff: 0.9,
      frame_overhead_pct: 4.5,
      rtt_ms: 0.18,
      context_len: 4096,
      gen_len: 256,
      concurrency: 1,
    },
    prefillName: "Tesla T4",
    decodeName: "Tesla T4",
    lastHoverPhase: null,
    lastHoverRoof: null,
  };

  const dom = {};

  function byId(id) {
    return document.getElementById(id);
  }

  function svgEl(tag, attrs, text) {
    const el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const key of Object.keys(attrs)) {
        el.setAttribute(key, String(attrs[key]));
      }
    }
    if (text !== undefined) {
      el.textContent = String(text);
    }
    return el;
  }

  function clearEl(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function fmtNum(val, decimals) {
    if (!Number.isFinite(val)) return "—";
    const d = decimals === undefined ? 1 : decimals;
    return val.toLocaleString("en-US", {
      minimumFractionDigits: d,
      maximumFractionDigits: d,
    });
  }

  function fmtMs(val) {
    if (!Number.isFinite(val)) return "—";
    if (val >= 1000) return fmtNum(val, 1) + " ms";
    if (val >= 10) return fmtNum(val, 2) + " ms";
    if (val >= 1) return fmtNum(val, 2) + " ms";
    return fmtNum(val, 3) + " ms";
  }

  function fmtTokens(val) {
    if (!Number.isFinite(val)) return "—";
    if (val <= 0) return "0";
    if (val >= 1000) return Math.round(val).toLocaleString("en-US");
    return fmtNum(val, 1);
  }

  function fmtShortTok(val) {
    if (val >= 1024 && val % 1024 === 0) return val / 1024 + "k";
    return String(Math.round(val));
  }

  function logMap(val, minV, maxV, px0, px1) {
    const lmin = Math.log(minV);
    const lmax = Math.log(maxV);
    const t = (Math.log(clamp(val, minV, maxV)) - lmin) / (lmax - lmin);
    return px0 + t * (px1 - px0);
  }

  function invLogMap(px, px0, px1, minV, maxV) {
    const t = clamp((px - px0) / (px1 - px0), 0.0, 1.0);
    return Math.exp(Math.log(minV) + t * (Math.log(maxV) - Math.log(minV)));
  }

  function themePalette() {
    if (state.theme === "light") {
      return {
        bg: "#f8faff",
        grid: "rgba(12, 18, 36, 0.11)",
        axis: "#586885",
        ink: "#0c1224",
        muted: "#3e4c66",
        localRgb: [110, 96, 214, 0.2],
        disaggRgb: [6, 148, 118, 0.22],
        marginalRgb: [100, 116, 139, 0.3],
        spillBaseRgb: [224, 92, 18, 0.17],
        spillStripe: "rgba(176, 58, 7, 0.42)",
        mint: "#046b58",
        purple: "#4934bd",
        orange: "#b03a07",
        frontier: "#0c1224",
        frontierGlow: "#ffffff",
        vramLine: "#b03a07",
        refT4: "#5c6c8a",
        ref2080: "#8254c7",
        tooltipBg: "#ffffff",
        tooltipBorder: "#b6c2d8",
        pointStroke: "#ffffff",
      };
    }
    return {
      bg: "#070b1a",
      grid: "rgba(140, 158, 255, 0.11)",
      axis: "#6c7fa3",
      ink: "#f1f5ff",
      muted: "#a9b8d6",
      localRgb: [140, 158, 255, 0.24],
      disaggRgb: [116, 231, 199, 0.24],
      marginalRgb: [148, 163, 184, 0.3],
      spillBaseRgb: [255, 123, 28, 0.18],
      spillStripe: "rgba(255, 123, 28, 0.48)",
      mint: "#74e7c7",
      purple: "#8c9eff",
      orange: "#ff7b1c",
      frontier: "#f1f5ff",
      frontierGlow: "#050814",
      vramLine: "#ff7b1c",
      refT4: "#74e7c7",
      ref2080: "#8c9eff",
      tooltipBg: "#0e152c",
      tooltipBorder: "#2e3b63",
      pointStroke: "#050814",
    };
  }

  function applyPreset(presetId) {
    const preset = HARDWARE_PRESETS[presetId];
    if (!preset) return;
    state.activePreset = presetId;
    const pre = GPU_CATALOG[preset.prefill_gpu];
    const dec = GPU_CATALOG[preset.decode_gpu];
    const ic = INTERCONNECT_PRESETS[preset.interconnect];
    const mdl = MODEL_PRESETS[preset.model];
    const cdc = CODEC_PRESETS[preset.codec];

    state.prefillName = pre.name;
    state.decodeName = dec.name;
    state.activeModel = mdl.id;
    state.activeCodec = cdc.id;
    state.activeInterconnect = ic.id;

    state.params = normalizeParams({
      ...state.params,
      prefill_tflops: pre.fp16_tflops,
      prefill_hbm_gbps: pre.hbm_gbps,
      prefill_tdp_w: pre.tdp_w,
      prefill_vram_gib: pre.vram_gib,
      decode_tflops: dec.fp16_tflops,
      decode_hbm_gbps: dec.hbm_gbps,
      decode_tdp_w: dec.tdp_w,
      decode_vram_gib: dec.vram_gib,
      num_layers: mdl.num_layers,
      num_q_heads: mdl.num_q_heads,
      num_kv_heads: mdl.num_kv_heads,
      head_dim: mdl.head_dim,
      active_params_b: mdl.active_params_b,
      total_params_b: mdl.total_params_b,
      weight_bytes: mdl.weight_bytes,
      compression_ratio: cdc.compression_ratio,
      codec_overhead_ms: cdc.default_overhead_ms,
      line_rate_gbps: ic.line_rate_gbps,
      goodput_eff: ic.goodput_eff,
      frame_overhead_pct: ic.frame_overhead_pct,
      rtt_ms: ic.rtt_ms,
      context_len: preset.context_len,
      gen_len: preset.gen_len,
      concurrency: preset.concurrency,
    });

    syncInputsFromState();
    renderAll();
  }

  function sliderToLog(val, minV, maxV) {
    const t = clamp(Number(val) / 1000.0, 0.0, 1.0);
    return Math.exp(Math.log(minV) + t * (Math.log(maxV) - Math.log(minV)));
  }

  function logToSlider(val, minV, maxV) {
    const t =
      (Math.log(clamp(val, minV, maxV)) - Math.log(minV)) /
      (Math.log(maxV) - Math.log(minV));
    return Math.round(t * 1000.0);
  }

  function syncInputsFromState() {
    const p = state.params;

    for (const btn of document.querySelectorAll("[data-preset]")) {
      const active = btn.getAttribute("data-preset") === state.activePreset;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    }

    dom.modelSelect.value = state.activeModel;
    dom.weightBytes.value = String(p.weight_bytes);
    dom.numLayers.value = String(p.num_layers);
    dom.numQHeads.value = String(p.num_q_heads);
    dom.numKvHeads.value = String(p.num_kv_heads);
    dom.headDim.value = String(p.head_dim);
    dom.activeParamsB.value = String(p.active_params_b);
    dom.totalParamsB.value = String(p.total_params_b);

    dom.codecSelect.value = state.activeCodec;
    dom.codecOverhead.value = String(p.codec_overhead_ms);
    dom.codecOverheadSlider.value = String(Math.min(250, p.codec_overhead_ms));
    const codecObj = CODEC_PRESETS[state.activeCodec];
    dom.codecNote.textContent = codecObj
      ? codecObj.note
      : "Custom KV compression ratio.";

    dom.icSelect.value = state.activeInterconnect;
    dom.lineRate.value = String(p.line_rate_gbps);
    dom.goodputEff.value = String(p.goodput_eff);
    dom.frameOverhead.value = String(p.frame_overhead_pct);
    dom.rttMs.value = String(p.rtt_ms);

    dom.prefillTflops.value = String(p.prefill_tflops);
    dom.prefillHbm.value = String(p.prefill_hbm_gbps);
    dom.prefillTdp.value = String(p.prefill_tdp_w);
    dom.prefillVram.value = String(p.prefill_vram_gib);

    dom.decodeTflops.value = String(p.decode_tflops);
    dom.decodeHbm.value = String(p.decode_hbm_gbps);
    dom.decodeTdp.value = String(p.decode_tdp_w);
    dom.decodeVram.value = String(p.decode_vram_gib);

    dom.computeEff.value = String(p.compute_eff);
    dom.computeEffVal.textContent = Math.round(p.compute_eff * 100) + "%";
    dom.memEff.value = String(p.mem_eff);
    dom.memEffVal.textContent = Math.round(p.mem_eff * 100) + "%";

    dom.contextSlider.value = String(
      logToSlider(p.context_len, PHASE_S_MIN, PHASE_S_MAX)
    );
    dom.contextInput.value = String(Math.round(p.context_len));
    dom.genSlider.value = String(logToSlider(p.gen_len, PHASE_G_MIN, PHASE_G_MAX));
    dom.genInput.value = String(Math.round(p.gen_len));
    dom.concSlider.value = String(Math.round(p.concurrency));
    dom.concInput.value = String(Math.round(p.concurrency));

    dom.modeBwBtn.classList.toggle("active", state.phaseMode === "bw");
    dom.modeBwBtn.setAttribute(
      "aria-pressed",
      state.phaseMode === "bw" ? "true" : "false"
    );
    dom.modeGenBtn.classList.toggle("active", state.phaseMode === "gen");
    dom.modeGenBtn.setAttribute(
      "aria-pressed",
      state.phaseMode === "gen" ? "true" : "false"
    );

    dom.toggleTuringRefs.checked = state.showTuringRefs;
    dom.overlayToggle.checked = state.overlayEnabled;
  }

  function clearActivePreset() {
    state.activePreset = "";
    for (const btn of document.querySelectorAll("[data-preset]")) {
      btn.classList.remove("active");
      btn.setAttribute("aria-pressed", "false");
    }
  }

  function renderKPIs(res) {
    const p = state.params;
    const hetero =
      Math.abs(p.prefill_tflops - p.decode_tflops) > 0.05 ||
      Math.abs(p.prefill_hbm_gbps - p.decode_hbm_gbps) > 0.5;

    dom.kpiPrefill.textContent = fmtMs(res.prefill_ms);
    dom.kpiPrefillSub.textContent = hetero
      ? state.prefillName +
        " · Local " +
        state.decodeName +
        ": " +
        fmtMs(res.recompute_ms)
      : state.prefillName + " · " + res.prefill_regime;

    dom.kpiKv.textContent = fmtNum(res.kv_mib_wire, 1) + " MiB";
    dom.kpiKvSub.textContent =
      "FP16: " +
      fmtNum(res.kv_mib_fp16, 1) +
      " MiB · " +
      fmtNum(p.compression_ratio, 2) +
      "× shrink";

    dom.kpiTransfer.textContent = fmtMs(res.transfer_ms);
    dom.kpiTransferSub.textContent =
      "wire " +
      fmtMs(res.wire_only_ms) +
      " + fixed " +
      fmtMs(res.t_fixed_ms) +
      " (" +
      fmtNum(res.effective_bw_gbps, 2) +
      " Gbps)";

    dom.kpiRatio.textContent = fmtNum(res.ratio_recompute_vs_transfer, 2) + "×";
    const regKey = state.phaseMode === "bw" ? res.region_bw : res.region_gen;
    const reg = REGION_META[regKey];
    dom.kpiRatioCard.className = "kpi-card " + reg.cls;
    let ratioDetail = reg.label;
    if (hetero) {
      ratioDetail =
        "Prefill GPU/xfer: " + fmtNum(res.ratio_prefill_vs_transfer, 2) + "×";
    }
    dom.kpiRatioSub.textContent = ratioDetail;

    if (res.transfer_always_wins) {
      dom.kpiCrossover.textContent = "≤ 1 tok";
      dom.kpiCrossoverSub.textContent =
        "Transfer faster for all S (within VRAM)";
    } else {
      dom.kpiCrossover.textContent = fmtTokens(res.crossover_s) + " tok";
      if (res.crossover_s > res.vram_max_s) {
        dom.kpiCrossoverSub.textContent =
          "Exceeds VRAM cap (" + fmtTokens(res.vram_max_s) + " tok)";
      } else if (res.has_low_s_dip) {
        dom.kpiCrossoverSub.textContent =
          "Sustained S* (weight-bound dip at tiny S)";
      } else {
        dom.kpiCrossoverSub.textContent =
          "VRAM cap: " + fmtTokens(res.vram_max_s) + " tok";
      }
    }

    dom.kpiEnergy.textContent = fmtNum(res.energy_j_per_tok_disagg, 3) + " J/tok";
    dom.kpiEnergySub.textContent =
      "Analytical TDP env. · Mono: " +
      fmtNum(res.energy_j_per_tok_mono, 3) +
      " J/tok";

    dom.effBwChip.textContent =
      "Eff. Goodput: " +
      fmtNum(res.effective_bw_gbps, 2) +
      " Gbps (" +
      fmtNum(res.effective_bw_mib_s, 0) +
      " MiB/s)";
  }

  function renderBreakdown(res) {
    const p = state.params;
    dom.bdDecodeTime.textContent = fmtMs(res.decode_ms);
    dom.bdDecodeRate.textContent = fmtNum(res.decode_tok_s, 1) + " tok/s";
    dom.bdPrefillAi.textContent =
      fmtNum(res.ai_prefill, 1) +
      " FLOP/B (" +
      fmtNum(res.prefill_achieved_tflops, 1) +
      " TF)";
    dom.bdDecodeAi.textContent =
      fmtNum(res.ai_decode, 2) +
      " FLOP/B (" +
      fmtNum(res.decode_achieved_tflops, 2) +
      " TF)";
    dom.bdMonoE2e.textContent = fmtMs(res.mono_e2e_ms);
    dom.bdDisaggPrefix.textContent = fmtMs(res.disagg_prefix_e2e_ms);
    dom.bdDisaggCold.textContent = fmtMs(res.disagg_cold_e2e_ms);
    dom.bdKvPerTok.textContent =
      fmtNum(res.kv_bytes_per_tok_fp16 / 1024.0, 1) + " KiB/tok (FP16)";

    renderVramBar(
      dom.vramBarPrefill,
      dom.vramLabelPrefill,
      res.peak_vram_gib,
      p.prefill_vram_gib,
      "Prefill GPU (" + state.prefillName + ")",
      res.prefill_vram_spill
    );
    renderVramBar(
      dom.vramBarDecode,
      dom.vramLabelDecode,
      res.peak_vram_gib,
      p.decode_vram_gib,
      "Decode GPU (" + state.decodeName + ")",
      res.decode_vram_spill
    );

    dom.vramComponents.textContent =
      "Weights " +
      fmtNum(res.weight_gib, 2) +
      " GiB + KV(S+G) " +
      fmtNum(res.kv_gib_total_sg, 2) +
      " GiB + CUDA/work " +
      fmtNum(res.overhead_gib, 2) +
      " GiB = " +
      fmtNum(res.peak_vram_gib, 2) +
      " GiB";

    const activeReg = state.phaseMode === "bw" ? res.region_bw : res.region_gen;
    const meta = REGION_META[activeReg];
    dom.activeRegionPill.textContent = meta.label;
    dom.activeRegionPill.className = "region-pill " + meta.cls;
  }

  function renderVramBar(svgElTarget, labelEl, usedGib, capGib, name, isSpill) {
    const pal = themePalette();
    const ratio = capGib > 0 ? usedGib / capGib : 1.0;
    const fillFrac = clamp(ratio, 0.0, 1.0);
    labelEl.textContent =
      name +
      ": " +
      fmtNum(usedGib, 2) +
      " / " +
      fmtNum(capGib, 1) +
      " GiB (" +
      fmtNum(ratio * 100.0, 0) +
      "%)" +
      (isSpill ? " — SPILL" : "");
    labelEl.classList.toggle("spill-text", isSpill);

    clearEl(svgElTarget);
    svgElTarget.setAttribute("viewBox", "0 0 320 12");
    svgElTarget.appendChild(
      svgEl("rect", {
        x: 0,
        y: 1,
        width: 320,
        height: 10,
        rx: 5,
        fill: state.theme === "light" ? "#e2e8f0" : "#151d36",
      })
    );
    svgElTarget.appendChild(
      svgEl("rect", {
        x: 0,
        y: 1,
        width: Math.max(4, fillFrac * 320),
        height: 10,
        rx: 5,
        fill: isSpill ? pal.orange : ratio > 0.85 ? "#d97706" : pal.mint,
      })
    );
  }

  function renderPhaseDiagram(currentRes) {
    const pal = themePalette();
    const { w, h, padL, padR, padT, padB } = PHASE_VIEW;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const mode = state.phaseMode;
    const xMin = mode === "bw" ? PHASE_BW_MIN : PHASE_G_MIN;
    const xMax = mode === "bw" ? PHASE_BW_MAX : PHASE_G_MAX;

    const canvas = dom.phaseCanvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetCw = Math.round(w * dpr);
    const targetCh = Math.round(h * dpr);
    if (canvas.width !== targetCw || canvas.height !== targetCh) {
      canvas.width = targetCw;
      canvas.height = targetCh;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    // Rasterize operating regions onto an offscreen grid for crisp 60fps updates
    const cols = 190;
    const rows = 130;
    const off = document.createElement("canvas");
    off.width = cols;
    off.height = rows;
    const octx = off.getContext("2d");
    const img = octx.createImageData(cols, rows);
    const data = img.data;
    const pBase = state.params;

    for (let j = 0; j < rows; j++) {
      const yPx = padT + (j + 0.5) * (plotH / rows);
      const sVal = invLogMap(yPx, padT + plotH, padT, PHASE_S_MIN, PHASE_S_MAX);
      for (let i = 0; i < cols; i++) {
        const xPx = padL + (i + 0.5) * (plotW / cols);
        const xVal = invLogMap(xPx, padL, padL + plotW, xMin, xMax);
        const ptParams =
          mode === "bw"
            ? { ...pBase, line_rate_gbps: xVal, context_len: sVal }
            : { ...pBase, gen_len: xVal, context_len: sVal };
        const r = computePoint(ptParams);
        const region = mode === "bw" ? r.region_bw : r.region_gen;

        let rgba = pal.localRgb;
        if (region === "disaggregated") rgba = pal.disaggRgb;
        else if (region === "marginal") rgba = pal.marginalRgb;
        else if (region === "vram_spill") rgba = pal.spillBaseRgb;

        const idx = (j * cols + i) * 4;
        data[idx] = rgba[0];
        data[idx + 1] = rgba[1];
        data[idx + 2] = rgba[2];
        data[idx + 3] = Math.round(rgba[3] * 255);
      }
    }
    octx.putImageData(img, 0, 0);
    ctx.drawImage(off, padL, padT, plotW, plotH);

    // Crisp diagonal orange hatching overlaid strictly inside VRAM spill region
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.clip();

    const minVram = Math.min(pBase.prefill_vram_gib, pBase.decode_vram_gib);
    ctx.beginPath();
    if (mode === "bw") {
      const capS = vramMaxContextS(pBase, minVram);
      if (capS < PHASE_S_MAX) {
        const yCap =
          capS <= PHASE_S_MIN
            ? padT + plotH
            : logMap(capS, PHASE_S_MIN, PHASE_S_MAX, padT + plotH, padT);
        ctx.rect(padL, padT, plotW, Math.max(0, yCap - padT));
      }
    } else {
      ctx.moveTo(padL, padT);
      const samples = 64;
      for (let k = 0; k <= samples; k++) {
        const px = padL + (k / samples) * plotW;
        const gVal = invLogMap(px, padL, padL + plotW, xMin, xMax);
        const capS = vramMaxContextS({ ...pBase, gen_len: gVal }, minVram);
        const yCap =
          capS <= PHASE_S_MIN
            ? padT + plotH
            : capS >= PHASE_S_MAX
              ? padT
              : logMap(capS, PHASE_S_MIN, PHASE_S_MAX, padT + plotH, padT);
        ctx.lineTo(px, yCap);
      }
      ctx.lineTo(padL + plotW, padT);
      ctx.closePath();
    }
    ctx.clip();

    ctx.strokeStyle = pal.spillStripe;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let d = -plotH; d < plotW + plotH; d += 12) {
      ctx.moveTo(padL + d, padT);
      ctx.lineTo(padL + d - plotH, padT + plotH);
    }
    ctx.stroke();
    ctx.restore();

    // SVG vector overlay for razor-sharp axes, frontier curve, crosshair & receipts
    const svg = dom.phaseSvg;
    clearEl(svg);
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);

    // Clip path for plotted curves
    const defs = svgEl("defs");
    const clip = svgEl("clipPath", { id: "phase-clip" });
    clip.appendChild(svgEl("rect", { x: padL, y: padT, width: plotW, height: plotH }));
    defs.appendChild(clip);
    svg.appendChild(defs);

    const xTicks =
      mode === "bw"
        ? [0.5, 1, 2.5, 5, 10, 25, 50, 100, 200, 400]
        : [32, 64, 128, 256, 512, 1024, 2048];
    const yTicks = [512, 1024, 2048, 4096, 8192, 16384, 32768, 65536];

    for (const xt of xTicks) {
      const px = logMap(xt, xMin, xMax, padL, padL + plotW);
      svg.appendChild(
        svgEl("line", {
          x1: px,
          y1: padT,
          x2: px,
          y2: padT + plotH,
          stroke: pal.grid,
          "stroke-width": 1,
        })
      );
      const lbl =
        mode === "bw"
          ? (xt < 1 ? String(xt) : String(xt)) + "G"
          : String(xt);
      svg.appendChild(
        svgEl(
          "text",
          {
            x: px,
            y: padT + plotH + 17,
            fill: pal.muted,
            "font-size": 11,
            "font-family": "var(--font-mono)",
            "text-anchor": "middle",
          },
          lbl
        )
      );
    }

    for (const yt of yTicks) {
      const py = logMap(yt, PHASE_S_MIN, PHASE_S_MAX, padT + plotH, padT);
      svg.appendChild(
        svgEl("line", {
          x1: padL,
          y1: py,
          x2: padL + plotW,
          y2: py,
          stroke: pal.grid,
          "stroke-width": 1,
        })
      );
      svg.appendChild(
        svgEl(
          "text",
          {
            x: padL - 9,
            y: py + 4,
            fill: pal.muted,
            "font-size": 11,
            "font-family": "var(--font-mono)",
            "text-anchor": "end",
          },
          fmtShortTok(yt)
        )
      );
    }

    // Plot border
    svg.appendChild(
      svgEl("rect", {
        x: padL,
        y: padT,
        width: plotW,
        height: plotH,
        fill: "none",
        stroke: pal.axis,
        "stroke-width": 1.2,
      })
    );

    const curveGroup = svgEl("g", { "clip-path": "url(#phase-clip)" });

    // VRAM ceiling line
    const vramPts = [];
    for (let k = 0; k <= 80; k++) {
      const px = padL + (k / 80) * plotW;
      const xVal = invLogMap(px, padL, padL + plotW, xMin, xMax);
      const capS =
        mode === "bw"
          ? vramMaxContextS(pBase, minVram)
          : vramMaxContextS({ ...pBase, gen_len: xVal }, minVram);
      if (capS >= PHASE_S_MIN && capS <= PHASE_S_MAX) {
        const py = logMap(capS, PHASE_S_MIN, PHASE_S_MAX, padT + plotH, padT);
        vramPts.push(px.toFixed(1) + "," + py.toFixed(1));
      }
    }
    if (vramPts.length >= 2) {
      curveGroup.appendChild(
        svgEl("polyline", {
          points: vramPts.join(" "),
          fill: "none",
          stroke: pal.vramLine,
          "stroke-width": 1.8,
          "stroke-dasharray": "6,4",
        })
      );
    }

    // Exact Crossover Frontier Curve S*
    let segPts = [];
    const drawSeg = (pts) => {
      if (pts.length < 2) return;
      const d = pts.join(" ");
      curveGroup.appendChild(
        svgEl("polyline", {
          points: d,
          fill: "none",
          stroke: pal.frontierGlow,
          "stroke-width": 4.8,
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
          opacity: 0.78,
        })
      );
      curveGroup.appendChild(
        svgEl("polyline", {
          points: d,
          fill: "none",
          stroke: pal.frontier,
          "stroke-width": 2.4,
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
        })
      );
    };
    const samples = 140;
    for (let k = 0; k <= samples; k++) {
      const px = padL + (k / samples) * plotW;
      const xVal = invLogMap(px, padL, padL + plotW, xMin, xMax);
      const cross =
        mode === "bw"
          ? solveCrossoverContextS({ ...pBase, line_rate_gbps: xVal })
          : solveCrossoverContextS(pBase);
      const sStar = cross.crossover_s;
      if (sStar >= PHASE_S_MIN && sStar <= PHASE_S_MAX) {
        const py = logMap(sStar, PHASE_S_MIN, PHASE_S_MAX, padT + plotH, padT);
        segPts.push(px.toFixed(1) + "," + py.toFixed(1));
      } else {
        drawSeg(segPts);
        segPts = [];
      }
    }
    drawSeg(segPts);

    // Measured Receipt Overlay pins (if enabled & loaded)
    if (state.overlayEnabled && state.overlayPoints.length > 0 && mode === "bw") {
      for (const pt of state.overlayPoints) {
        if (
          !Number.isFinite(pt.bandwidth_gbps) ||
          !Number.isFinite(pt.context_tokens)
        ) {
          continue;
        }
        const ox = logMap(pt.bandwidth_gbps, xMin, xMax, padL, padL + plotW);
        const oy = logMap(
          pt.context_tokens,
          PHASE_S_MIN,
          PHASE_S_MAX,
          padT + plotH,
          padT
        );
        const tri =
          ox +
          "," +
          (oy - 6.5) +
          " " +
          (ox - 5.5) +
          "," +
          (oy + 4.5) +
          " " +
          (ox + 5.5) +
          "," +
          (oy + 4.5);
        curveGroup.appendChild(
          svgEl("polygon", {
            points: tri,
            fill: pal.orange,
            stroke: pal.pointStroke,
            "stroke-width": 1.6,
          })
        );
        curveGroup.appendChild(
          svgEl(
            "text",
            {
              x: ox + 8,
              y: oy + 3,
              fill: pal.ink,
              "font-size": 10,
              "font-family": "var(--font-mono)",
            },
            pt.label || "receipt"
          )
        );
      }
    }

    // Current Operating Point Crosshair
    const curXVal = mode === "bw" ? pBase.line_rate_gbps : pBase.gen_len;
    const curX = logMap(curXVal, xMin, xMax, padL, padL + plotW);
    const curY = logMap(
      pBase.context_len,
      PHASE_S_MIN,
      PHASE_S_MAX,
      padT + plotH,
      padT
    );
    curveGroup.appendChild(
      svgEl("line", {
        x1: curX,
        y1: padT,
        x2: curX,
        y2: padT + plotH,
        stroke: pal.mint,
        "stroke-width": 1,
        "stroke-dasharray": "3,3",
        opacity: 0.7,
      })
    );
    curveGroup.appendChild(
      svgEl("line", {
        x1: padL,
        y1: curY,
        x2: padL + plotW,
        y2: curY,
        stroke: pal.mint,
        "stroke-width": 1,
        "stroke-dasharray": "3,3",
        opacity: 0.7,
      })
    );
    const curRegion = mode === "bw" ? currentRes.region_bw : currentRes.region_gen;
    const dotFill =
      curRegion === "disaggregated"
        ? pal.mint
        : curRegion === "vram_spill"
          ? pal.orange
          : curRegion === "marginal"
            ? "#94a3b8"
            : pal.purple;
    curveGroup.appendChild(
      svgEl("circle", {
        cx: curX,
        cy: curY,
        r: 9,
        fill: dotFill,
        opacity: 0.28,
      })
    );
    curveGroup.appendChild(
      svgEl("circle", {
        cx: curX,
        cy: curY,
        r: 5,
        fill: dotFill,
        stroke: pal.pointStroke,
        "stroke-width": 2,
      })
    );

    svg.appendChild(curveGroup);

    // Interactive hover layer (empty group mutated on mousemove)
    const hoverGroup = svgEl("g", { id: "phase-hover-layer", "clip-path": "url(#phase-clip)" });
    svg.appendChild(hoverGroup);

    // Axis titles
    svg.appendChild(
      svgEl(
        "text",
        {
          x: padL + plotW / 2,
          y: h - 10,
          fill: pal.ink,
          "font-size": 12,
          "font-weight": 600,
          "text-anchor": "middle",
        },
        mode === "bw"
          ? "Interconnect Nominal Line Rate (Gbps, log scale)"
          : "Generation Length G (tokens, log scale)"
      )
    );
    svg.appendChild(
      svgEl(
        "text",
        {
          x: 16,
          y: padT + plotH / 2,
          fill: pal.ink,
          "font-size": 12,
          "font-weight": 600,
          "text-anchor": "middle",
          transform: "rotate(-90 16 " + (padT + plotH / 2) + ")",
        },
        "Context Length S (tokens, log scale)"
      )
    );

    // Update phase caption
    if (mode === "bw") {
      dom.phaseReadout.textContent =
        "Current: " +
        fmtNum(pBase.line_rate_gbps, 1) +
        " Gbps, S=" +
        Math.round(pBase.context_len).toLocaleString("en-US") +
        " · Hover to inspect · Click to jump";
    } else {
      dom.phaseReadout.textContent =
        "Current: G=" +
        Math.round(pBase.gen_len) +
        ", S=" +
        Math.round(pBase.context_len).toLocaleString("en-US") +
        " · E2E ±3% band · Click to jump";
    }
  }

  function renderRooflinePlot(res) {
    const pal = themePalette();
    const p = state.params;
    const { w, h, padL, padR, padT, padB } = ROOF_VIEW;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const svg = dom.roofSvg;
    clearEl(svg);
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);

    const defs = svgEl("defs");
    const clip = svgEl("clipPath", { id: "roof-clip" });
    clip.appendChild(svgEl("rect", { x: padL, y: padT, width: plotW, height: plotH }));
    defs.appendChild(clip);
    svg.appendChild(defs);

    svg.appendChild(
      svgEl("rect", {
        x: padL,
        y: padT,
        width: plotW,
        height: plotH,
        fill: pal.bg,
      })
    );

    const xTicks = [0.5, 1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384];
    const xLabelSet = new Set([0.5, 1, 4, 16, 64, 256, 1024, 4096, 16384]);
    const yTicks = [0.1, 0.5, 1, 5, 10, 50, 100, 500, 1000];

    for (const xt of xTicks) {
      const px = logMap(xt, ROOF_AI_MIN, ROOF_AI_MAX, padL, padL + plotW);
      svg.appendChild(
        svgEl("line", {
          x1: px,
          y1: padT,
          x2: px,
          y2: padT + plotH,
          stroke: pal.grid,
          "stroke-width": 1,
        })
      );
      if (xLabelSet.has(xt)) {
        svg.appendChild(
          svgEl(
            "text",
            {
              x: px,
              y: padT + plotH + 17,
              fill: pal.muted,
              "font-size": 11,
              "font-family": "var(--font-mono)",
              "text-anchor": "middle",
            },
            xt >= 1024 ? xt / 1024 + "k" : String(xt)
          )
        );
      }
    }
    for (const yt of yTicks) {
      const py = logMap(yt, ROOF_TF_MIN, ROOF_TF_MAX, padT + plotH, padT);
      svg.appendChild(
        svgEl("line", {
          x1: padL,
          y1: py,
          x2: padL + plotW,
          y2: py,
          stroke: pal.grid,
          "stroke-width": 1,
        })
      );
      svg.appendChild(
        svgEl(
          "text",
          {
            x: padL - 9,
            y: py + 4,
            fill: pal.muted,
            "font-size": 11,
            "font-family": "var(--font-mono)",
            "text-anchor": "end",
          },
          yt < 1 ? String(yt) : String(yt)
        )
      );
    }

    const g = svgEl("g", { "clip-path": "url(#roof-clip)" });

    function drawTag(tx, ty, text, fillColor, anchor, weight) {
      const fs = 10.5;
      const padX = 4;
      const estW = text.length * 6.35 + padX * 2;
      const rx =
        anchor === "end"
          ? tx - estW + padX
          : anchor === "middle"
            ? tx - estW / 2
            : tx - padX;
      const ry = ty - fs + 1;
      const clampedRx = clamp(rx, padL + 2, padL + plotW - estW - 2);
      const adjTx =
        anchor === "end"
          ? clampedRx + estW - padX
          : anchor === "middle"
            ? clampedRx + estW / 2
            : clampedRx + padX;
      const clampedRy = clamp(ry, padT + 2, padT + plotH - 16);
      const adjTy = clampedRy + fs - 1;
      g.appendChild(
        svgEl("rect", {
          x: clampedRx.toFixed(1),
          y: clampedRy.toFixed(1),
          width: estW.toFixed(1),
          height: 15,
          rx: 3,
          fill: pal.bg,
          opacity: 0.9,
        })
      );
      g.appendChild(
        svgEl(
          "text",
          {
            x: adjTx.toFixed(1),
            y: adjTy.toFixed(1),
            fill: fillColor,
            "font-size": fs,
            "font-weight": weight || 600,
            "font-family": "var(--font-mono)",
            "text-anchor": anchor || "start",
          },
          text
        )
      );
    }

    function polylineForGpu(peakTf, hbmGbps, cEff, mEff, stroke, width, dash, opacity) {
      const pts = [];
      const ridge = (peakTf * cEff * 1000.0) / (hbmGbps * mEff);
      const aiStops = [ROOF_AI_MIN];
      if (ridge > ROOF_AI_MIN && ridge < ROOF_AI_MAX) aiStops.push(ridge);
      aiStops.push(ROOF_AI_MAX);
      for (const ai of aiStops) {
        const tf = Math.min(peakTf * cEff, (ai * hbmGbps * mEff) / 1000.0);
        const px = logMap(ai, ROOF_AI_MIN, ROOF_AI_MAX, padL, padL + plotW);
        const py = logMap(
          Math.max(ROOF_TF_MIN, tf),
          ROOF_TF_MIN,
          ROOF_TF_MAX,
          padT + plotH,
          padT
        );
        pts.push(px.toFixed(1) + "," + py.toFixed(1));
      }
      const attrs = {
        points: pts.join(" "),
        fill: "none",
        stroke,
        "stroke-width": width,
        opacity,
      };
      if (dash) attrs["stroke-dasharray"] = dash;
      g.appendChild(svgEl("polyline", attrs));
    }

    // Subtle reference rooflines for Turing T4 & RTX 2080 Ti when toggled on
    const isT4Active =
      (Math.abs(p.prefill_tflops - 65.1) < 0.2 && Math.abs(p.prefill_hbm_gbps - 320) < 1) ||
      (Math.abs(p.decode_tflops - 65.1) < 0.2 && Math.abs(p.decode_hbm_gbps - 320) < 1);
    const is2080Active =
      (Math.abs(p.prefill_tflops - 107.6) < 0.2 && Math.abs(p.prefill_hbm_gbps - 616) < 1) ||
      (Math.abs(p.decode_tflops - 107.6) < 0.2 && Math.abs(p.decode_hbm_gbps - 616) < 1);

    if (state.showTuringRefs) {
      if (!isT4Active) {
        polylineForGpu(65.1, 320.0, 1.0, 1.0, pal.refT4, 1.3, "2,4", 0.55);
        drawTag(
          padL + plotW - 6,
          logMap(65.1, ROOF_TF_MIN, ROOF_TF_MAX, padT + plotH, padT) + 15,
          "ref T4 (65.1 TF)",
          pal.muted,
          "end",
          500
        );
      }
      if (!is2080Active) {
        polylineForGpu(107.6, 616.0, 1.0, 1.0, pal.ref2080, 1.3, "2,4", 0.55);
        drawTag(
          padL + plotW - 6,
          logMap(107.6, ROOF_TF_MIN, ROOF_TF_MAX, padT + plotH, padT) - 7,
          "ref RTX 2080 Ti (107.6 TF)",
          pal.muted,
          "end",
          500
        );
      }
    }

    // Active Prefill GPU roofline (mint) + Decode GPU roofline (purple)
    polylineForGpu(p.decode_tflops, p.decode_hbm_gbps, 1.0, 1.0, pal.purple, 2.3, "", 0.95);
    polylineForGpu(
      p.decode_tflops,
      p.decode_hbm_gbps,
      p.compute_eff,
      p.mem_eff,
      pal.purple,
      1.3,
      "5,4",
      0.68
    );
    polylineForGpu(p.prefill_tflops, p.prefill_hbm_gbps, 1.0, 1.0, pal.mint, 2.3, "", 0.95);
    polylineForGpu(
      p.prefill_tflops,
      p.prefill_hbm_gbps,
      p.compute_eff,
      p.mem_eff,
      pal.mint,
      1.3,
      "5,4",
      0.68
    );

    // Ridge point labels (pill-backed & vertically separated so zero overlap)
    const pRidgeX = logMap(
      res.prefill_ridge_ai,
      ROOF_AI_MIN,
      ROOF_AI_MAX,
      padL,
      padL + plotW
    );
    const pRidgeY = logMap(
      clamp(p.prefill_tflops, ROOF_TF_MIN, ROOF_TF_MAX),
      ROOF_TF_MIN,
      ROOF_TF_MAX,
      padT + plotH,
      padT
    );
    g.appendChild(
      svgEl("circle", {
        cx: pRidgeX,
        cy: pRidgeY,
        r: 3.5,
        fill: pal.mint,
        opacity: 0.9,
      })
    );
    drawTag(
      pRidgeX + 4,
      pRidgeY - 9,
      state.prefillName + " ridge " + fmtNum(res.prefill_ridge_ai, 0) + " FLOP/B",
      pal.mint,
      "start",
      600
    );

    const sameGpu =
      Math.abs(p.prefill_tflops - p.decode_tflops) < 0.05 &&
      Math.abs(p.prefill_hbm_gbps - p.decode_hbm_gbps) < 0.5;
    if (!sameGpu) {
      const dRidgeX = logMap(
        res.decode_ridge_ai,
        ROOF_AI_MIN,
        ROOF_AI_MAX,
        padL,
        padL + plotW
      );
      const dRidgeY = logMap(
        clamp(p.decode_tflops, ROOF_TF_MIN, ROOF_TF_MAX),
        ROOF_TF_MIN,
        ROOF_TF_MAX,
        padT + plotH,
        padT
      );
      g.appendChild(
        svgEl("circle", {
          cx: dRidgeX,
          cy: dRidgeY,
          r: 3.5,
          fill: pal.purple,
          opacity: 0.9,
        })
      );
      drawTag(
        dRidgeX - 8,
        dRidgeY + 22,
        state.decodeName + " ridge " + fmtNum(res.decode_ridge_ai, 0) + " FLOP/B",
        pal.purple,
        "end",
        600
      );
    }

    // Active Prefill point (diamond) — clearly labeled above/below with pill backing
    const preX = logMap(res.ai_prefill, ROOF_AI_MIN, ROOF_AI_MAX, padL, padL + plotW);
    const preY = logMap(
      clamp(res.prefill_achieved_tflops, ROOF_TF_MIN, ROOF_TF_MAX),
      ROOF_TF_MIN,
      ROOF_TF_MAX,
      padT + plotH,
      padT
    );
    const preDia =
      preX +
      "," +
      (preY - 7) +
      " " +
      (preX + 7) +
      "," +
      preY +
      " " +
      preX +
      "," +
      (preY + 7) +
      " " +
      (preX - 7) +
      "," +
      preY;
    g.appendChild(
      svgEl("polygon", {
        points: preDia,
        fill: pal.mint,
        stroke: pal.pointStroke,
        "stroke-width": 1.8,
      })
    );
    drawTag(
      preX,
      preY + 24,
      "Prefill (" +
        fmtNum(res.prefill_achieved_tflops, 1) +
        " TF" +
        (res.ai_prefill > ROOF_AI_MAX ? " →" : "") +
        ")",
      pal.ink,
      preX > padL + plotW - 150 ? "end" : "middle",
      700
    );

    // Active Decode point (circle)
    const decX = logMap(res.ai_decode, ROOF_AI_MIN, ROOF_AI_MAX, padL, padL + plotW);
    const decY = logMap(
      clamp(res.decode_achieved_tflops, ROOF_TF_MIN, ROOF_TF_MAX),
      ROOF_TF_MIN,
      ROOF_TF_MAX,
      padT + plotH,
      padT
    );
    g.appendChild(
      svgEl("circle", {
        cx: decX,
        cy: decY,
        r: 6,
        fill: pal.purple,
        stroke: pal.pointStroke,
        "stroke-width": 1.8,
      })
    );
    drawTag(
      decX + 10,
      decY + 4,
      "Decode (" + fmtNum(res.decode_achieved_tflops, 2) + " TF)",
      pal.ink,
      "start",
      700
    );

    // Overlay measured receipt roofline points (if enabled & loaded)
    if (state.overlayEnabled && state.overlayPoints.length > 0) {
      for (const pt of state.overlayPoints) {
        if (
          !Number.isFinite(pt.arithmetic_intensity) ||
          !Number.isFinite(pt.tflops)
        ) {
          continue;
        }
        const ox = logMap(
          pt.arithmetic_intensity,
          ROOF_AI_MIN,
          ROOF_AI_MAX,
          padL,
          padL + plotW
        );
        const oy = logMap(
          clamp(pt.tflops, ROOF_TF_MIN, ROOF_TF_MAX),
          ROOF_TF_MIN,
          ROOF_TF_MAX,
          padT + plotH,
          padT
        );
        const tri =
          ox +
          "," +
          (oy - 6.5) +
          " " +
          (ox - 5.5) +
          "," +
          (oy + 4.5) +
          " " +
          (ox + 5.5) +
          "," +
          (oy + 4.5);
        g.appendChild(
          svgEl("polygon", {
            points: tri,
            fill: pal.orange,
            stroke: pal.pointStroke,
            "stroke-width": 1.6,
          })
        );
        g.appendChild(
          svgEl(
            "text",
            {
              x: ox + 8,
              y: oy + 3,
              fill: pal.ink,
              "font-size": 10,
              "font-family": "var(--font-mono)",
            },
            pt.label || "measured"
          )
        );
      }
    }

    svg.appendChild(g);

    // Border & titles
    svg.appendChild(
      svgEl("rect", {
        x: padL,
        y: padT,
        width: plotW,
        height: plotH,
        fill: "none",
        stroke: pal.axis,
        "stroke-width": 1.2,
      })
    );
    svg.appendChild(
      svgEl(
        "text",
        {
          x: padL + plotW / 2,
          y: h - 10,
          fill: pal.ink,
          "font-size": 12,
          "font-weight": 600,
          "text-anchor": "middle",
        },
        "Arithmetic Intensity (FLOP / Byte, log scale)"
      )
    );
    svg.appendChild(
      svgEl(
        "text",
        {
          x: 16,
          y: padT + plotH / 2,
          fill: pal.ink,
          "font-size": 12,
          "font-weight": 600,
          "text-anchor": "middle",
          transform: "rotate(-90 16 " + (padT + plotH / 2) + ")",
        },
        "Attainable Throughput (TFLOPS, log scale)"
      )
    );

    const pPct = (res.prefill_achieved_tflops / p.prefill_tflops) * 100.0;
    const dPct = (res.decode_achieved_tflops / p.decode_tflops) * 100.0;
    dom.roofReadout.textContent =
      "Prefill: " +
      fmtNum(res.ai_prefill, 1) +
      " FLOP/B, " +
      fmtNum(res.prefill_achieved_tflops, 1) +
      " TF (" +
      fmtNum(pPct, pPct < 1 ? 2 : 0) +
      "% peak, " +
      res.prefill_regime +
      ") · Decode: " +
      fmtNum(res.ai_decode, 2) +
      " FLOP/B, " +
      fmtNum(res.decode_achieved_tflops, 2) +
      " TF (" +
      fmtNum(dPct, dPct < 1 ? 2 : 0) +
      "% peak, " +
      res.decode_regime +
      ")";
  }

  function renderOverlayTable() {
    const pts = state.overlayPoints;
    const badge = dom.overlayStatus;
    if (!pts.length) {
      badge.textContent = "No receipt loaded — analytical bounds only";
      badge.className = "pill pill-muted";
      clearEl(dom.overlayTableBody);
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 6;
      td.className = "empty-cell";
      td.textContent =
        "Load a boylenet-turing RoCEv2, Fabric V2.1, or boylenet-bench receipt JSON to overlay empirical markers.";
      tr.appendChild(td);
      dom.overlayTableBody.appendChild(tr);
      return;
    }
    badge.textContent =
      pts.length +
      " point" +
      (pts.length === 1 ? "" : "s") +
      (state.overlayEnabled ? " overlaid" : " loaded (hidden)") +
      (state.overlaySource ? " · " + state.overlaySource : "");
    badge.className = "pill pill-accent";

    clearEl(dom.overlayTableBody);
    for (const pt of pts.slice(0, 40)) {
      const tr = document.createElement("tr");
      const cells = [
        pt.label || "—",
        pt.kind || "RECEIPT",
        Number.isFinite(pt.context_tokens) ? String(pt.context_tokens) : "—",
        Number.isFinite(pt.bandwidth_gbps)
          ? fmtNum(pt.bandwidth_gbps, 2) + "G"
          : "—",
        Number.isFinite(pt.transfer_ms) ? fmtMs(pt.transfer_ms) : "—",
        Number.isFinite(pt.tflops) ? fmtNum(pt.tflops, 2) + " TF" : "—",
      ];
      for (const text of cells) {
        const td = document.createElement("td");
        td.textContent = text;
        tr.appendChild(td);
      }
      dom.overlayTableBody.appendChild(tr);
    }
  }

  function parseOverlayJson(obj, filename) {
    const out = [];
    const pushPoint = (raw, defaultKind) => {
      if (!raw || typeof raw !== "object") return;
      const bw = Number(
        raw.bandwidth_gbps ?? raw.gbps ?? raw.goodput_gbps ?? raw.link_gbps
      );
      const ctx = Number(
        raw.context_tokens ?? raw.context_len ?? raw.seq_len ?? raw.S
      );
      const ai = Number(raw.arithmetic_intensity ?? raw.ai_flop_per_byte);
      const tf = Number(raw.tflops ?? raw.measured_tflops);
      const xfer = Number(raw.transfer_ms ?? raw.wire_ms);
      const hasPhase = Number.isFinite(bw) && bw > 0 && Number.isFinite(ctx) && ctx > 0;
      const hasRoof = Number.isFinite(ai) && ai > 0 && Number.isFinite(tf) && tf > 0;
      if (!hasPhase && !hasRoof) return;
      out.push({
        label: String(raw.label ?? raw.trial_id ?? raw.id ?? "point"),
        kind: String(raw.kind ?? raw.status ?? defaultKind ?? "MEASURED"),
        bandwidth_gbps: hasPhase ? bw : NaN,
        context_tokens: hasPhase ? ctx : NaN,
        arithmetic_intensity: hasRoof ? ai : NaN,
        tflops: hasRoof ? tf : NaN,
        transfer_ms: Number.isFinite(xfer) ? xfer : NaN,
      });
    };

    if (Array.isArray(obj)) {
      for (const item of obj) pushPoint(item, "MEASURED");
    } else if (obj && typeof obj === "object") {
      if (Array.isArray(obj.points)) {
        for (const item of obj.points) pushPoint(item, obj.kind || "MEASURED");
      } else if (Array.isArray(obj.trials)) {
        for (const t of obj.trials) {
          pushPoint(
            {
              label: t.trial_id || t.name || t.label,
              kind: t.status || "MEASURED",
              bandwidth_gbps:
                t.bandwidth_gbps ??
                (t.metrics && (t.metrics.bandwidth_gbps || t.metrics.goodput_gbps)),
              context_tokens:
                t.context_tokens ??
                (t.workload && (t.workload.context_len || t.workload.seq_len)),
              arithmetic_intensity:
                t.arithmetic_intensity ??
                (t.metrics && t.metrics.arithmetic_intensity),
              tflops:
                t.tflops ?? (t.metrics && (t.metrics.tflops || t.metrics.measured_tflops)),
              transfer_ms:
                t.transfer_ms ??
                (t.metrics && (t.metrics.transfer_ms || t.metrics.wire_ms)),
            },
            t.status || "MEASURED"
          );
        }
      } else {
        pushPoint(obj, obj.kind || "MEASURED");
      }
    }
    return {
      points: out,
      source:
        (obj && typeof obj === "object" && (obj.run_id || obj.source)) ||
        filename ||
        "JSON",
    };
  }

  function handleOverlayFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const parsed = JSON.parse(String(reader.result));
        const res = parseOverlayJson(parsed, file.name);
        state.overlayPoints = res.points;
        state.overlaySource = res.source;
        state.overlayEnabled = res.points.length > 0;
        dom.overlayToggle.checked = state.overlayEnabled;
        dom.overlayError.textContent =
          res.points.length > 0
            ? ""
            : "Loaded JSON contained 0 plottable phase/roofline points (need bandwidth_gbps+context_tokens or arithmetic_intensity+tflops).";
        dom.overlayError.classList.toggle("hidden", res.points.length > 0);
        renderAll();
      } catch (err) {
        dom.overlayError.textContent =
          "Could not parse JSON receipt: " + (err && err.message ? err.message : String(err));
        dom.overlayError.classList.remove("hidden");
      }
    };
    reader.readAsText(file);
  }

  function downloadTemplateJson() {
    const template = {
      schema: "boylenet-roofline-overlay/v1",
      source: "REPLACE_WITH_RECEIPT_RUN_ID",
      note: "Drop-in template only (null placeholders, NOT measured data). Populate real boylenet-turing RoCEv2 or Fabric V2.1 values.",
      points: [
        {
          label: "example_roce_k8v4_s8192",
          kind: "SYNTHETIC_TRANSPORT",
          context_tokens: null,
          bandwidth_gbps: null,
          transfer_ms: null,
          arithmetic_intensity: null,
          tflops: null,
        },
      ],
    };
    const blob = new Blob([JSON.stringify(template, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "roofline-overlay-template.json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function renderAll() {
    const res = computePoint(state.params);
    renderKPIs(res);
    renderBreakdown(res);
    renderPhaseDiagram(res);
    renderRooflinePlot(res);
    renderOverlayTable();
  }

  function phasePointerCoords(evt) {
    const rect = dom.phaseSvg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = ((evt.clientX - rect.left) / rect.width) * PHASE_VIEW.w;
    const y = ((evt.clientY - rect.top) / rect.height) * PHASE_VIEW.h;
    const { padL, padR, padT, padB, w, h } = PHASE_VIEW;
    if (x < padL || x > w - padR || y < padT || y > h - padB) return null;
    const xMin = state.phaseMode === "bw" ? PHASE_BW_MIN : PHASE_G_MIN;
    const xMax = state.phaseMode === "bw" ? PHASE_BW_MAX : PHASE_G_MAX;
    return {
      px: x,
      py: y,
      xVal: invLogMap(x, padL, w - padR, xMin, xMax),
      sVal: invLogMap(y, h - padB, padT, PHASE_S_MIN, PHASE_S_MAX),
    };
  }

  function bindEvents() {
    dom.themeToggle.addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", state.theme);
      try { window.localStorage.setItem("boylenet-labs-theme", state.theme); } catch (_err) { /* ignore */ }
      dom.themeToggle.textContent =
        state.theme === "dark" ? "Light Mode" : "Dark Mode";
      renderAll();
    });

    dom.resetBtn.addEventListener("click", () => {
      state.params.compute_eff = 0.45;
      state.params.mem_eff = 0.65;
      applyPreset("dual_t4_10g_tcp");
    });

    for (const btn of document.querySelectorAll("[data-preset]")) {
      btn.addEventListener("click", () => {
        applyPreset(btn.getAttribute("data-preset"));
      });
    }

    dom.modeBwBtn.addEventListener("click", () => {
      state.phaseMode = "bw";
      syncInputsFromState();
      renderAll();
    });
    dom.modeGenBtn.addEventListener("click", () => {
      state.phaseMode = "gen";
      syncInputsFromState();
      renderAll();
    });

    dom.toggleTuringRefs.addEventListener("change", () => {
      state.showTuringRefs = dom.toggleTuringRefs.checked;
      renderAll();
    });

    dom.overlayToggle.addEventListener("change", () => {
      state.overlayEnabled = dom.overlayToggle.checked;
      renderAll();
    });

    dom.overlayFile.addEventListener("change", () => {
      if (dom.overlayFile.files && dom.overlayFile.files[0]) {
        handleOverlayFile(dom.overlayFile.files[0]);
      }
      dom.overlayFile.value = "";
    });

    dom.overlayClear.addEventListener("click", () => {
      state.overlayPoints = [];
      state.overlaySource = "";
      dom.overlayError.textContent = "";
      dom.overlayError.classList.add("hidden");
      renderAll();
    });

    dom.overlayTemplate.addEventListener("click", downloadTemplateJson);

    // Drag & drop receipt JSON onto overlay dropzone
    const drop = dom.overlayPanel;
    drop.addEventListener("dragover", (e) => {
      e.preventDefault();
      drop.classList.add("drag-over");
    });
    drop.addEventListener("dragleave", () => {
      drop.classList.remove("drag-over");
    });
    drop.addEventListener("drop", (e) => {
      e.preventDefault();
      drop.classList.remove("drag-over");
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleOverlayFile(e.dataTransfer.files[0]);
      }
    });

    // Model selector
    dom.modelSelect.addEventListener("change", () => {
      clearActivePreset();
      const id = dom.modelSelect.value;
      state.activeModel = id;
      const mdl = MODEL_PRESETS[id];
      if (mdl) {
        state.params = normalizeParams({
          ...state.params,
          num_layers: mdl.num_layers,
          num_q_heads: mdl.num_q_heads,
          num_kv_heads: mdl.num_kv_heads,
          head_dim: mdl.head_dim,
          active_params_b: mdl.active_params_b,
          total_params_b: mdl.total_params_b,
          weight_bytes: Number(dom.weightBytes.value) || mdl.weight_bytes,
        });
      }
      syncInputsFromState();
      renderAll();
    });

    const bindCustomModel = (el, key) => {
      el.addEventListener("input", () => {
        clearActivePreset();
        const val = Number(el.value);
        if (!Number.isFinite(val)) return;
        const next = { ...state.params };
        next[key] = val;
        if (key === "active_params_b" && next.total_params_b < val) {
          next.total_params_b = val;
        }
        state.activeModel = key === "weight_bytes" ? state.activeModel : "custom";
        state.params = normalizeParams(next);
        dom.modelSelect.value = state.activeModel;
        renderAll();
      });
    };
    bindCustomModel(dom.weightBytes, "weight_bytes");
    bindCustomModel(dom.numLayers, "num_layers");
    bindCustomModel(dom.numQHeads, "num_q_heads");
    bindCustomModel(dom.numKvHeads, "num_kv_heads");
    bindCustomModel(dom.headDim, "head_dim");
    bindCustomModel(dom.activeParamsB, "active_params_b");
    bindCustomModel(dom.totalParamsB, "total_params_b");

    // Codec selector
    dom.codecSelect.addEventListener("change", () => {
      clearActivePreset();
      const id = dom.codecSelect.value;
      state.activeCodec = id;
      const cdc = CODEC_PRESETS[id];
      if (cdc) {
        state.params = normalizeParams({
          ...state.params,
          compression_ratio: cdc.compression_ratio,
          codec_overhead_ms: cdc.default_overhead_ms,
        });
      }
      syncInputsFromState();
      renderAll();
    });

    dom.codecOverheadSlider.addEventListener("input", () => {
      clearActivePreset();
      const val = Number(dom.codecOverheadSlider.value);
      state.params = normalizeParams({ ...state.params, codec_overhead_ms: val });
      dom.codecOverhead.value = String(val);
      renderAll();
    });
    dom.codecOverhead.addEventListener("input", () => {
      clearActivePreset();
      const val = Number(dom.codecOverhead.value);
      if (!Number.isFinite(val)) return;
      state.params = normalizeParams({ ...state.params, codec_overhead_ms: val });
      dom.codecOverheadSlider.value = String(Math.min(250, val));
      renderAll();
    });

    // Interconnect selector & inputs
    dom.icSelect.addEventListener("change", () => {
      clearActivePreset();
      const id = dom.icSelect.value;
      state.activeInterconnect = id;
      const ic = INTERCONNECT_PRESETS[id];
      if (ic) {
        state.params = normalizeParams({
          ...state.params,
          line_rate_gbps: ic.line_rate_gbps,
          goodput_eff: ic.goodput_eff,
          frame_overhead_pct: ic.frame_overhead_pct,
          rtt_ms: ic.rtt_ms,
        });
      }
      syncInputsFromState();
      renderAll();
    });

    const bindIc = (el, key) => {
      el.addEventListener("input", () => {
        clearActivePreset();
        const val = Number(el.value);
        if (!Number.isFinite(val)) return;
        const next = { ...state.params };
        next[key] = val;
        state.params = normalizeParams(next);
        renderAll();
      });
    };
    bindIc(dom.lineRate, "line_rate_gbps");
    bindIc(dom.goodputEff, "goodput_eff");
    bindIc(dom.frameOverhead, "frame_overhead_pct");
    bindIc(dom.rttMs, "rtt_ms");

    // GPU inputs
    const bindGpu = (el, key, isPrefill) => {
      el.addEventListener("input", () => {
        clearActivePreset();
        const val = Number(el.value);
        if (!Number.isFinite(val)) return;
        const next = { ...state.params };
        next[key] = val;
        state.params = normalizeParams(next);
        if (isPrefill) state.prefillName = "Custom Prefill GPU";
        else state.decodeName = "Custom Decode GPU";
        renderAll();
      });
    };
    bindGpu(dom.prefillTflops, "prefill_tflops", true);
    bindGpu(dom.prefillHbm, "prefill_hbm_gbps", true);
    bindGpu(dom.prefillTdp, "prefill_tdp_w", true);
    bindGpu(dom.prefillVram, "prefill_vram_gib", true);
    bindGpu(dom.decodeTflops, "decode_tflops", false);
    bindGpu(dom.decodeHbm, "decode_hbm_gbps", false);
    bindGpu(dom.decodeTdp, "decode_tdp_w", false);
    bindGpu(dom.decodeVram, "decode_vram_gib", false);

    dom.computeEff.addEventListener("input", () => {
      const val = Number(dom.computeEff.value);
      state.params = normalizeParams({ ...state.params, compute_eff: val });
      dom.computeEffVal.textContent = Math.round(state.params.compute_eff * 100) + "%";
      renderAll();
    });
    dom.memEff.addEventListener("input", () => {
      const val = Number(dom.memEff.value);
      state.params = normalizeParams({ ...state.params, mem_eff: val });
      dom.memEffVal.textContent = Math.round(state.params.mem_eff * 100) + "%";
      renderAll();
    });

    // Workload sliders & inputs
    dom.contextSlider.addEventListener("input", () => {
      const sVal = Math.round(
        sliderToLog(dom.contextSlider.value, PHASE_S_MIN, PHASE_S_MAX)
      );
      state.params = normalizeParams({ ...state.params, context_len: sVal });
      dom.contextInput.value = String(sVal);
      renderAll();
    });
    dom.contextInput.addEventListener("input", () => {
      const val = Number(dom.contextInput.value);
      if (!Number.isFinite(val)) return;
      state.params = normalizeParams({ ...state.params, context_len: val });
      dom.contextSlider.value = String(
        logToSlider(state.params.context_len, PHASE_S_MIN, PHASE_S_MAX)
      );
      renderAll();
    });

    dom.genSlider.addEventListener("input", () => {
      const gVal = Math.round(
        sliderToLog(dom.genSlider.value, PHASE_G_MIN, PHASE_G_MAX)
      );
      state.params = normalizeParams({ ...state.params, gen_len: gVal });
      dom.genInput.value = String(gVal);
      renderAll();
    });
    dom.genInput.addEventListener("input", () => {
      const val = Number(dom.genInput.value);
      if (!Number.isFinite(val)) return;
      state.params = normalizeParams({ ...state.params, gen_len: val });
      dom.genSlider.value = String(
        logToSlider(state.params.gen_len, PHASE_G_MIN, PHASE_G_MAX)
      );
      renderAll();
    });

    dom.concSlider.addEventListener("input", () => {
      const cVal = Math.round(Number(dom.concSlider.value));
      state.params = normalizeParams({ ...state.params, concurrency: cVal });
      dom.concInput.value = String(cVal);
      renderAll();
    });
    dom.concInput.addEventListener("input", () => {
      const val = Number(dom.concInput.value);
      if (!Number.isFinite(val)) return;
      state.params = normalizeParams({ ...state.params, concurrency: val });
      dom.concSlider.value = String(Math.min(32, Math.round(state.params.concurrency)));
      renderAll();
    });

    // Interactive Phase Diagram hover & click-to-jump
    dom.phaseSvg.addEventListener("pointermove", (evt) => {
      const c = phasePointerCoords(evt);
      const layer = byId("phase-hover-layer");
      if (!c || !layer) {
        if (layer) clearEl(layer);
        return;
      }
      const pal = themePalette();
      const pt =
        state.phaseMode === "bw"
          ? { ...state.params, line_rate_gbps: c.xVal, context_len: c.sVal }
          : { ...state.params, gen_len: c.xVal, context_len: c.sVal };
      const r = computePoint(pt);
      const regKey = state.phaseMode === "bw" ? r.region_bw : r.region_gen;
      const meta = REGION_META[regKey];

      clearEl(layer);
      layer.appendChild(
        svgEl("line", {
          x1: c.px,
          y1: PHASE_VIEW.padT,
          x2: c.px,
          y2: PHASE_VIEW.h - PHASE_VIEW.padB,
          stroke: pal.ink,
          "stroke-width": 0.9,
          opacity: 0.45,
        })
      );
      layer.appendChild(
        svgEl("line", {
          x1: PHASE_VIEW.padL,
          y1: c.py,
          x2: PHASE_VIEW.w - PHASE_VIEW.padR,
          y2: c.py,
          stroke: pal.ink,
          "stroke-width": 0.9,
          opacity: 0.45,
        })
      );
      layer.appendChild(
        svgEl("circle", {
          cx: c.px,
          cy: c.py,
          r: 4,
          fill: pal.ink,
          stroke: pal.pointStroke,
          "stroke-width": 1.2,
        })
      );

      dom.phaseReadout.textContent =
        (state.phaseMode === "bw"
          ? fmtNum(c.xVal, 1) + " Gbps"
          : "G=" + Math.round(c.xVal)) +
        ", S=" +
        Math.round(c.sVal).toLocaleString("en-US") +
        " · " +
        meta.label +
        " · Recomp " +
        fmtMs(r.recompute_ms) +
        " vs Xfer " +
        fmtMs(r.transfer_ms) +
        " (" +
        fmtNum(r.ratio_recompute_vs_transfer, 2) +
        "×) · KV " +
        fmtNum(r.kv_mib_wire, 1) +
        " MiB · VRAM " +
        fmtNum(r.peak_vram_gib, 1) +
        " GiB";
    });

    dom.phaseSvg.addEventListener("pointerleave", () => {
      const layer = byId("phase-hover-layer");
      if (layer) clearEl(layer);
      const res = computePoint(state.params);
      renderPhaseDiagram(res);
    });

    dom.phaseSvg.addEventListener("click", (evt) => {
      const c = phasePointerCoords(evt);
      if (!c) return;
      clearActivePreset();
      if (state.phaseMode === "bw") {
        state.params = normalizeParams({
          ...state.params,
          line_rate_gbps: Math.round(c.xVal * 10) / 10,
          context_len: Math.round(c.sVal),
        });
      } else {
        state.params = normalizeParams({
          ...state.params,
          gen_len: Math.round(c.xVal),
          context_len: Math.round(c.sVal),
        });
      }
      syncInputsFromState();
      renderAll();
    });

    // Interactive Roofline hover readout
    dom.roofSvg.addEventListener("pointermove", (evt) => {
      const rect = dom.roofSvg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const x = ((evt.clientX - rect.left) / rect.width) * ROOF_VIEW.w;
      const y = ((evt.clientY - rect.top) / rect.height) * ROOF_VIEW.h;
      const { padL, padR, padT, padB, w, h } = ROOF_VIEW;
      if (x < padL || x > w - padR || y < padT || y > h - padB) return;
      const ai = invLogMap(x, padL, w - padR, ROOF_AI_MIN, ROOF_AI_MAX);
      const p = state.params;
      const pPeak = rooflineCeilingTflops(ai, p.prefill_tflops, p.prefill_hbm_gbps, 1.0);
      const dPeak = rooflineCeilingTflops(ai, p.decode_tflops, p.decode_hbm_gbps, 1.0);
      dom.roofReadout.textContent =
        "Cursor AI: " +
        fmtNum(ai, 1) +
        " FLOP/B · " +
        state.prefillName +
        " ceiling: " +
        fmtNum(pPeak, 1) +
        " TF · " +
        state.decodeName +
        " ceiling: " +
        fmtNum(dPeak, 1) +
        " TF";
    });
    dom.roofSvg.addEventListener("pointerleave", () => {
      renderRooflinePlot(computePoint(state.params));
    });
  }

  function cacheDom() {
    const ids = [
      ["themeToggle", "theme-toggle"],
      ["resetBtn", "btn-reset"],
      ["modeBwBtn", "mode-bw"],
      ["modeGenBtn", "mode-gen"],
      ["toggleTuringRefs", "toggle-turing-refs"],
      ["overlayPanel", "overlay-panel"],
      ["overlayToggle", "overlay-toggle"],
      ["overlayFile", "overlay-file"],
      ["overlayClear", "overlay-clear"],
      ["overlayTemplate", "overlay-template"],
      ["overlayStatus", "overlay-status"],
      ["overlayError", "overlay-error"],
      ["overlayTableBody", "overlay-table-body"],
      ["kpiPrefill", "kpi-prefill"],
      ["kpiPrefillSub", "kpi-prefill-sub"],
      ["kpiKv", "kpi-kv"],
      ["kpiKvSub", "kpi-kv-sub"],
      ["kpiTransfer", "kpi-transfer"],
      ["kpiTransferSub", "kpi-transfer-sub"],
      ["kpiRatio", "kpi-ratio"],
      ["kpiRatioSub", "kpi-ratio-sub"],
      ["kpiRatioCard", "kpi-ratio-card"],
      ["kpiCrossover", "kpi-crossover"],
      ["kpiCrossoverSub", "kpi-crossover-sub"],
      ["kpiEnergy", "kpi-energy"],
      ["kpiEnergySub", "kpi-energy-sub"],
      ["effBwChip", "eff-bw-chip"],
      ["phaseCanvas", "phase-canvas"],
      ["phaseSvg", "phase-svg"],
      ["phaseReadout", "phase-readout"],
      ["activeRegionPill", "active-region-pill"],
      ["roofSvg", "roof-svg"],
      ["roofReadout", "roof-readout"],
      ["bdDecodeTime", "bd-decode-time"],
      ["bdDecodeRate", "bd-decode-rate"],
      ["bdPrefillAi", "bd-prefill-ai"],
      ["bdDecodeAi", "bd-decode-ai"],
      ["bdMonoE2e", "bd-mono-e2e"],
      ["bdDisaggPrefix", "bd-disagg-prefix"],
      ["bdDisaggCold", "bd-disagg-cold"],
      ["bdKvPerTok", "bd-kv-per-tok"],
      ["vramBarPrefill", "vram-bar-prefill"],
      ["vramLabelPrefill", "vram-label-prefill"],
      ["vramBarDecode", "vram-bar-decode"],
      ["vramLabelDecode", "vram-label-decode"],
      ["vramComponents", "vram-components"],
      ["modelSelect", "model-select"],
      ["weightBytes", "weight-bytes"],
      ["numLayers", "num-layers"],
      ["numQHeads", "num-q-heads"],
      ["numKvHeads", "num-kv-heads"],
      ["headDim", "head-dim"],
      ["activeParamsB", "active-params-b"],
      ["totalParamsB", "total-params-b"],
      ["codecSelect", "codec-select"],
      ["codecOverheadSlider", "codec-overhead-slider"],
      ["codecOverhead", "codec-overhead"],
      ["codecNote", "codec-note"],
      ["icSelect", "ic-select"],
      ["lineRate", "line-rate"],
      ["goodputEff", "goodput-eff"],
      ["frameOverhead", "frame-overhead"],
      ["rttMs", "rtt-ms"],
      ["prefillTflops", "prefill-tflops"],
      ["prefillHbm", "prefill-hbm"],
      ["prefillTdp", "prefill-tdp"],
      ["prefillVram", "prefill-vram"],
      ["decodeTflops", "decode-tflops"],
      ["decodeHbm", "decode-hbm"],
      ["decodeTdp", "decode-tdp"],
      ["decodeVram", "decode-vram"],
      ["computeEff", "compute-eff"],
      ["computeEffVal", "compute-eff-val"],
      ["memEff", "mem-eff"],
      ["memEffVal", "mem-eff-val"],
      ["contextSlider", "context-slider"],
      ["contextInput", "context-input"],
      ["genSlider", "gen-slider"],
      ["genInput", "gen-input"],
      ["concSlider", "conc-slider"],
      ["concInput", "conc-input"],
    ];
    for (const [k, id] of ids) {
      dom[k] = byId(id);
    }
  }

  function init() {
    cacheDom();
    try {
      const savedTheme = window.localStorage.getItem("boylenet-labs-theme");
      if (savedTheme === "light" || savedTheme === "dark") {
        state.theme = savedTheme;
        document.documentElement.setAttribute("data-theme", state.theme);
        if (dom.themeToggle) {
          dom.themeToggle.textContent = state.theme === "dark" ? "Light Mode" : "Dark Mode";
        }
      }
    } catch (_err) { /* ignore */ }
    bindEvents();
    applyPreset("dual_t4_10g_tcp");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
