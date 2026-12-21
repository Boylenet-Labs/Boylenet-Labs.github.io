/* Boylenet Labs — Repurposed Silicon vs Cloud Economics Calculator
 * Pure static client-side JavaScript. Zero CDN, zero fetch, zero inline styles.
 * Equations, constants, and presets mirror economics.py identically (< 1e-12 delta).
 */

(function (root) {
  "use strict";

  const SECONDS_PER_HOUR = 3600.0;
  const HOURS_PER_MONTH = 730.485;
  const UNITS_PER_MILLION = 1000000.0;
  const WATTS_TO_KW = 0.001;
  const DEFAULT_GRID_CO2_KG_PER_KWH = 0.386;
  const CURVE_UTIL_POINTS = [
    0.10, 0.15, 0.20, 0.25, 0.30, 0.35, 0.40, 0.45, 0.50,
    0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90, 0.95, 1.00,
  ];
  const SVG_NS = "http://www.w3.org/2000/svg";

  const HARDWARE_PRESETS = {
    t4_fa_turing_c8: {
      id: "t4_fa_turing_c8",
      short_label: "Tesla T4 (70W TDP)",
      name: "Tesla T4 · Qwen3-1.7B FP16 (C=8, FA-Turing CUDAGraph)",
      unit_label: "output tokens",
      unit_singular: "tok",
      unit_rate_label: "tok/s",
      throughput_per_s: 163.0,
      baseline_throughput_per_s: 0.0,
      power_instrumented: true,
      power_basis_short: "NVML board power (NOT AC wall meter)",
      power_modes: {
        measured_nvml_avg: {
          label: "Measured NVML Avg (58.73 W)",
          active_w: 58.73,
          idle_w: 10.98,
          host_overhead_w: 65.0,
          note: "Mean of 13 NVML samples (max 64.77 W) in C_patched CUDAGraph C=8.",
        },
        rated_tdp: {
          label: "Rated Board TDP (70.00 W)",
          active_w: 70.0,
          idle_w: 10.98,
          host_overhead_w: 65.0,
          note: "NVIDIA datasheet PCIe board TDP cap (conservative upper bound).",
        },
      },
      default_power_mode: "measured_nvml_avg",
      active_silicon_w: 58.73,
      idle_silicon_w: 10.98,
      idle_measured: true,
      idle_source_note: "p1a_vllm_serve_t4.json gpu_initial.power_w (P8, 65 C)",
      rated_tdp_w: 70.0,
      host_overhead_w: 65.0,
      psu_efficiency: 0.90,
      electricity_usd_per_kwh: 0.15,
      acquisition_cost_usd: 350.0,
      amort_months: 36.0,
      duty_cycle: 0.50,
      cloud_ref_usd_per_1m: 0.20,
      grid_co2_kg_per_kwh: DEFAULT_GRID_CO2_KG_PER_KWH,
      receipt_id: "t4_fa_turing",
      receipt_file: "boylenet-turing/benchmarks/receipts/p1a_fa_turing_serve_t4.json",
      receipt_sha256: "3503a90f95f640c6e762f0173ea906102b2fa6a6c284ef45f8eb7abb60164d0b",
      context_note:
        "Measured output_throughput_tok_s=163.0 (decode=269.2, prefill=3229.1, prompt=512, gen=64, waves=1). NVML board sensor excludes host CPU/PSU/chassis.",
      secondary_workload_note: "",
    },
    rtx2080ti_fa_turing_c8: {
      id: "rtx2080ti_fa_turing_c8",
      short_label: "RTX 2080 Ti (250W TDP)",
      name: "RTX 2080 Ti · Qwen3-1.7B FP16 (C=8, FA-Turing CUDAGraph)",
      unit_label: "output tokens",
      unit_singular: "tok",
      unit_rate_label: "tok/s",
      throughput_per_s: 541.2,
      baseline_throughput_per_s: 0.0,
      power_instrumented: true,
      power_basis_short: "NVML board power (NOT AC wall meter)",
      power_modes: {
        measured_nvml_avg: {
          label: "Measured NVML Avg (215.72 W)",
          active_w: 215.72,
          idle_w: 20.24,
          host_overhead_w: 75.0,
          note: "Mean of 15 NVML samples (max 270.69 W) in C_patched CUDAGraph C=8.",
        },
        rated_tdp: {
          label: "Rated Board TDP (250.00 W)",
          active_w: 250.0,
          idle_w: 20.24,
          host_overhead_w: 75.0,
          note: "NVIDIA datasheet board TDP cap (270.69 W transient peak seen).",
        },
      },
      default_power_mode: "measured_nvml_avg",
      active_silicon_w: 215.72,
      idle_silicon_w: 20.24,
      idle_measured: true,
      idle_source_note: "p1a_fa_turing_serve_2080ti.json gpu_initial.power_w (32 C)",
      rated_tdp_w: 250.0,
      host_overhead_w: 75.0,
      psu_efficiency: 0.90,
      electricity_usd_per_kwh: 0.15,
      acquisition_cost_usd: 320.0,
      amort_months: 36.0,
      duty_cycle: 0.50,
      cloud_ref_usd_per_1m: 0.20,
      grid_co2_kg_per_kwh: DEFAULT_GRID_CO2_KG_PER_KWH,
      receipt_id: "rtx2080ti_fa_turing",
      receipt_file: "boylenet-turing/benchmarks/receipts/p1a_fa_turing_serve_2080ti.json",
      receipt_sha256: "8ef6531e8145fb9ff7ddcce0cd303e22fa435d9a9ce42f3ee41cccb8394b22b1",
      context_note:
        "Measured output_throughput_tok_s=541.2 (decode=648.4, prefill=12600.5, prompt=512, gen=128, waves=2). NVML board sensor excludes host CPU/PSU/chassis.",
      secondary_workload_note: "",
    },
    triad_3node_embed: {
      id: "triad_3node_embed",
      short_label: "3x Arrow Lake Triad",
      name: "3x Core Ultra 5 235T Triad · Sync Embeddings (+23.90 LLM tok/s)",
      unit_label: "embed sentences",
      unit_singular: "sent",
      unit_rate_label: "sent/s",
      throughput_per_s: 709.51,
      baseline_throughput_per_s: 0.0,
      power_instrumented: true,
      power_basis_short: "Intel RAPL psys / pkg MSRs (NOT AC wall meter)",
      power_modes: {
        rapl_psys: {
          label: "Measured RAPL psys (313.65 W)",
          active_w: 313.65,
          idle_w: 95.22,
          host_overhead_w: 25.0,
          note: "Platform/SoC RAPL domain mean across N=3 trials (300.88–320.47 W).",
        },
        rapl_pkg: {
          label: "Measured RAPL pkg (175.18 W)",
          active_w: 175.18,
          idle_w: 31.48,
          host_overhead_w: 163.47,
          note: "Package-only RAPL mean (166.46–180.07 W); host overhead adds the 138.47 W psys-pkg delta + 25 W chassis/PSU-side baseline.",
        },
      },
      default_power_mode: "rapl_psys",
      active_silicon_w: 313.65,
      idle_silicon_w: 95.22,
      idle_measured: true,
      idle_source_note: "triad_3node_scaling.json idle_baseline (psys 95.22 W / pkg 31.48 W)",
      rated_tdp_w: 105.0,
      host_overhead_w: 25.0,
      psu_efficiency: 0.88,
      electricity_usd_per_kwh: 0.15,
      acquisition_cost_usd: 1650.0,
      amort_months: 36.0,
      duty_cycle: 0.50,
      cloud_ref_usd_per_1m: 0.02,
      grid_co2_kg_per_kwh: DEFAULT_GRID_CO2_KG_PER_KWH,
      receipt_id: "triad_3node_scaling",
      receipt_file: "boylenet-triad/benchmarks/receipts/triad_3node_scaling.json",
      receipt_sha256: "73b44661d57f57847c26b14b1807a08e702ace01182986b6f0eb49e38e16c914",
      context_note:
        "Measured N=3 counterbalanced mean: 709.51 embed sent/s (min 685.79, max 722.65) at 313.65 W RAPL psys / 175.18 W RAPL pkg combined across 3 nodes.",
      secondary_workload_note:
        "Concurrent bonus workload on the SAME power budget: +23.90 LLM tok/s (kernel 32.62 tok/s, qwen2.5-coder:0.5b Arc Vulkan). This calculator conservatively attributes 100% of 3-node power to embeddings.",
    },
    arl_1node_npu_embed: {
      id: "arl_1node_npu_embed",
      short_label: "1x Arrow Lake NPU",
      name: "1x Core Ultra 5 235T · Solo NPU 3720 Embeddings",
      unit_label: "embed sentences",
      unit_singular: "sent",
      unit_rate_label: "sent/s",
      throughput_per_s: 158.38,
      baseline_throughput_per_s: 0.0,
      power_instrumented: true,
      power_basis_short: "Intel RAPL psys / pkg MSRs (NOT AC wall meter)",
      power_modes: {
        rapl_psys: {
          label: "Measured RAPL psys (44.14 W)",
          active_w: 44.14,
          idle_w: 34.46,
          host_overhead_w: 10.0,
          note: "12 s aligned platform/SoC RAPL interval average.",
        },
        rapl_pkg: {
          label: "Measured RAPL pkg (17.20 W)",
          active_w: 17.20,
          idle_w: 12.21,
          host_overhead_w: 36.94,
          note: "Package-only RAPL (17.20 W); host overhead adds 26.94 W delta + 10 W.",
        },
      },
      default_power_mode: "rapl_psys",
      active_silicon_w: 44.14,
      idle_silicon_w: 34.46,
      idle_measured: true,
      idle_source_note: "arrow_lake_triad_benchmark.json phases.idle_baseline",
      rated_tdp_w: 35.0,
      host_overhead_w: 10.0,
      psu_efficiency: 0.88,
      electricity_usd_per_kwh: 0.15,
      acquisition_cost_usd: 550.0,
      amort_months: 36.0,
      duty_cycle: 0.50,
      cloud_ref_usd_per_1m: 0.02,
      grid_co2_kg_per_kwh: DEFAULT_GRID_CO2_KG_PER_KWH,
      receipt_id: "arrow_lake_single_triad",
      receipt_file: "boylenet-triad/benchmarks/receipts/arrow_lake_triad_benchmark.json",
      receipt_sha256: "6de66529bcc743cc1335aeeccaf3082965cbbfc059257a3a1011a985c1aded05",
      context_note:
        "Measured OpenVINO NPU FP32 all-MiniLM-L6-v2 batch=1 (openvino#40411 workaround), seq=256, AsyncInferQueue(4): 158.38 sent/s at 44.14 W psys / 17.20 W pkg.",
      secondary_workload_note: "",
    },
    arl_1node_arc_llm: {
      id: "arl_1node_arc_llm",
      short_label: "1x Arrow Lake Arc",
      name: "1x Core Ultra 5 235T · Solo Arc Vulkan LLM (0.5B)",
      unit_label: "output tokens",
      unit_singular: "tok",
      unit_rate_label: "tok/s",
      throughput_per_s: 21.94,
      baseline_throughput_per_s: 0.0,
      power_instrumented: true,
      power_basis_short: "Intel RAPL psys / pkg MSRs (NOT AC wall meter)",
      power_modes: {
        rapl_psys: {
          label: "Measured RAPL psys (49.89 W)",
          active_w: 49.89,
          idle_w: 34.46,
          host_overhead_w: 10.0,
          note: "12 s aligned platform/SoC RAPL interval average.",
        },
        rapl_pkg: {
          label: "Measured RAPL pkg (21.73 W)",
          active_w: 21.73,
          idle_w: 12.21,
          host_overhead_w: 38.16,
          note: "Package-only RAPL (21.73 W); host overhead adds 28.16 W delta + 10 W.",
        },
      },
      default_power_mode: "rapl_psys",
      active_silicon_w: 49.89,
      idle_silicon_w: 34.46,
      idle_measured: true,
      idle_source_note: "arrow_lake_triad_benchmark.json phases.idle_baseline",
      rated_tdp_w: 35.0,
      host_overhead_w: 10.0,
      psu_efficiency: 0.88,
      electricity_usd_per_kwh: 0.15,
      acquisition_cost_usd: 550.0,
      amort_months: 36.0,
      duty_cycle: 0.50,
      cloud_ref_usd_per_1m: 0.20,
      grid_co2_kg_per_kwh: DEFAULT_GRID_CO2_KG_PER_KWH,
      receipt_id: "arrow_lake_single_triad",
      receipt_file: "boylenet-triad/benchmarks/receipts/arrow_lake_triad_benchmark.json",
      receipt_sha256: "6de66529bcc743cc1335aeeccaf3082965cbbfc059257a3a1011a985c1aded05",
      context_note:
        "Measured Ollama Vulkan qwen2.5-coder:0.5b (25/25 layers on Arc iGPU): 21.94 wall tok/s (22.05 kernel tok/s) at 49.89 W psys / 21.73 W pkg.",
      secondary_workload_note: "",
    },
    broadwell_onednn347: {
      id: "broadwell_onednn347",
      short_label: "Broadwell E5-2690 v4",
      name: "Dual-Socket Xeon E5-2690 v4 · oneDNN#347 AVX2 IP (4.79x)",
      unit_label: "IP calls (mb64ic8192oc4096)",
      unit_singular: "op",
      unit_rate_label: "calls/s",
      throughput_per_s: 1000.0 / 12.2375,
      baseline_throughput_per_s: 1000.0 / 58.6377,
      power_instrumented: false,
      power_basis_short: "Unmeasured / Not Instrumented (not instrumented in receipt — chassis TDP assumption only)",
      power_modes: {
        tdp_assumption_1sock: {
          label: "Assumed 1-Socket Active TDP (135 W — NOT MEASURED)",
          active_w: 135.0,
          idle_w: 45.0,
          host_overhead_w: 100.0,
          note: "User-editable assumption only; receipt has zero power telemetry.",
        },
        tdp_assumption_2sock: {
          label: "Assumed 2-Socket Full TDP (270 W — NOT MEASURED)",
          active_w: 270.0,
          idle_w: 80.0,
          host_overhead_w: 100.0,
          note: "User-editable dual-socket TDP assumption only; NOT measured.",
        },
      },
      default_power_mode: "tdp_assumption_1sock",
      active_silicon_w: 135.0,
      idle_silicon_w: 45.0,
      idle_measured: false,
      idle_source_note: "Unmeasured / Not Instrumented — user-editable assumption only",
      rated_tdp_w: 135.0,
      host_overhead_w: 100.0,
      psu_efficiency: 0.88,
      electricity_usd_per_kwh: 0.15,
      acquisition_cost_usd: 280.0,
      amort_months: 36.0,
      duty_cycle: 0.50,
      cloud_ref_usd_per_1m: 2.50,
      grid_co2_kg_per_kwh: DEFAULT_GRID_CO2_KG_PER_KWH,
      receipt_id: "broadwell_onednn347",
      receipt_file: "wave2_research/broadwell_onednn347/broadwell_onednn347_consolidated.json",
      receipt_sha256: "998091e46c515e9b8ffb3e00eb60e604c88a0d9d4d73a50b5d13c12c9fbe60dd",
      context_note:
        "Measured 1500 ms steady-state latency: PR#347 12.2375 ms (81.72 calls/s, 353.17 GFLOPS) vs base 58.6377 ms (17.05 calls/s, 73.33 GFLOPS) = 4.7916x speedup. Power: Unmeasured / Not Instrumented (no RAPL/IPMI/wall meter in receipt).",
      secondary_workload_note:
        "Warning: E5-2690 v4 power is NOT measured in the receipt. Only the 4.7916x latency speedup is receipt-grounded; absolute $/1M and J/op depend entirely on your editable chassis TDP assumption.",
    },
  };

  const PROVENANCE_ROWS = [
    {
      preset_id: "t4_fa_turing_c8",
      label: "Tesla T4 (70 W TDP)",
      file: "boylenet-turing/benchmarks/receipts/p1a_fa_turing_serve_t4.json",
      basis: "NVML board power (NOT wall)",
      sha256: "3503a90f95f640c6e762f0173ea906102b2fa6a6c284ef45f8eb7abb60164d0b",
      figures: "163.0 out tok/s · 58.73 W avg (max 64.77 W, n=13) · 115,345 B (MANIFEST verified)",
      warn: false,
    },
    {
      preset_id: "t4_fa_turing_c8",
      label: "Tesla T4 (P8 idle cite)",
      file: "boylenet-turing/benchmarks/receipts/p1a_vllm_serve_t4.json",
      basis: "NVML board power (NOT wall)",
      sha256: "bff6b7a89c86bd5d50a854ab4fa581ac5196df1db4218a643a874a829955c98c",
      figures: "10.98 W P8 idle snapshot (300/405 MHz, 65 C) · 17,848 B (MANIFEST verified)",
      warn: false,
    },
    {
      preset_id: "rtx2080ti_fa_turing_c8",
      label: "RTX 2080 Ti (250 W TDP)",
      file: "boylenet-turing/benchmarks/receipts/p1a_fa_turing_serve_2080ti.json",
      basis: "NVML board power (NOT wall)",
      sha256: "8ef6531e8145fb9ff7ddcce0cd303e22fa435d9a9ce42f3ee41cccb8394b22b1",
      figures: "541.2 out tok/s · 215.72 W avg (max 270.69 W, n=15) · 20.24 W idle · 117,622 B",
      warn: false,
    },
    {
      preset_id: "triad_3node_embed",
      label: "3x Arrow Lake Triad",
      file: "boylenet-triad/benchmarks/receipts/triad_3node_scaling.json",
      basis: "Intel RAPL psys / pkg (NOT wall)",
      sha256: "73b44661d57f57847c26b14b1807a08e702ace01182986b6f0eb49e38e16c914",
      figures: "709.51 sent/s + 23.90 LLM tok/s · 313.65 W psys / 175.18 W pkg · idle 95.22/31.48 W",
      warn: false,
    },
    {
      preset_id: "arl_1node_npu_embed",
      label: "1x Arrow Lake NPU / Arc",
      file: "boylenet-triad/benchmarks/receipts/arrow_lake_triad_benchmark.json",
      basis: "Intel RAPL psys / pkg (NOT wall)",
      sha256: "6de66529bcc743cc1335aeeccaf3082965cbbfc059257a3a1011a985c1aded05",
      figures: "NPU 158.38 sent/s @ 44.14/17.20 W · Arc 21.94 tok/s @ 49.89/21.73 W · idle 34.46/12.21 W",
      warn: false,
    },
    {
      preset_id: "broadwell_onednn347",
      label: "Broadwell E5-2690 v4",
      file: "wave2_research/broadwell_onednn347/broadwell_onednn347_consolidated.json",
      basis: "Unmeasured / Not Instrumented (uninstrumented)",
      sha256: "998091e46c515e9b8ffb3e00eb60e604c88a0d9d4d73a50b5d13c12c9fbe60dd",
      figures: "12.2375 vs 58.6377 ms (4.7916x speedup, 353.17 vs 73.33 GFLOPS) · power NOT measured",
      warn: true,
    },
  ];

  function finiteOr(value, fallback) {
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
  }

  function clamp(value, lo, hi, fallback) {
    const v = finiteOr(value, fallback);
    if (v < lo) return lo;
    if (v > hi) return hi;
    return v;
  }

  function normalizeParams(raw) {
    return {
      throughput_per_s: Math.max(1.0e-6, finiteOr(raw.throughput_per_s, 1.0)),
      baseline_throughput_per_s: Math.max(0.0, finiteOr(raw.baseline_throughput_per_s, 0.0)),
      active_silicon_w: Math.max(0.0, finiteOr(raw.active_silicon_w, 0.0)),
      idle_silicon_w: Math.max(0.0, finiteOr(raw.idle_silicon_w, 0.0)),
      host_overhead_w: Math.max(0.0, finiteOr(raw.host_overhead_w, 0.0)),
      psu_efficiency: clamp(raw.psu_efficiency, 0.50, 1.00, 0.90),
      electricity_usd_per_kwh: Math.max(0.0, finiteOr(raw.electricity_usd_per_kwh, 0.15)),
      acquisition_cost_usd: Math.max(0.0, finiteOr(raw.acquisition_cost_usd, 0.0)),
      amort_months: clamp(raw.amort_months, 1.0, 120.0, 36.0),
      duty_cycle: clamp(raw.duty_cycle, 0.01, 1.00, 0.50),
      cloud_ref_usd_per_1m: Math.max(0.0, finiteOr(raw.cloud_ref_usd_per_1m, 0.0)),
      grid_co2_kg_per_kwh: Math.max(0.0, finiteOr(raw.grid_co2_kg_per_kwh, 0.0)),
      include_co2: Boolean(raw.include_co2),
    };
  }

  function computeEconomics(rawParams) {
    const p = normalizeParams(rawParams);

    const active_dc_total_w = p.active_silicon_w + p.host_overhead_w;
    const idle_dc_total_w = p.idle_silicon_w + p.host_overhead_w;
    const active_wall_w = active_dc_total_w / p.psu_efficiency;
    const idle_wall_w = idle_dc_total_w / p.psu_efficiency;
    const psu_loss_active_w = active_wall_w - active_dc_total_w;
    const psu_loss_idle_w = idle_wall_w - idle_dc_total_w;
    const avg_silicon_w = p.duty_cycle * p.active_silicon_w + (1.0 - p.duty_cycle) * p.idle_silicon_w;
    const avg_wall_w = p.duty_cycle * active_wall_w + (1.0 - p.duty_cycle) * idle_wall_w;

    const active_hours_per_month = HOURS_PER_MONTH * p.duty_cycle;
    const idle_hours_per_month = HOURS_PER_MONTH * (1.0 - p.duty_cycle);
    const units_per_month = p.throughput_per_s * SECONDS_PER_HOUR * active_hours_per_month;
    const millions_per_month = units_per_month / UNITS_PER_MILLION;

    const monthly_kwh_active = active_wall_w * WATTS_TO_KW * active_hours_per_month;
    const monthly_kwh_idle = idle_wall_w * WATTS_TO_KW * idle_hours_per_month;
    const monthly_kwh_total = monthly_kwh_active + monthly_kwh_idle;

    const monthly_elec_active_usd = monthly_kwh_active * p.electricity_usd_per_kwh;
    const monthly_elec_idle_usd = monthly_kwh_idle * p.electricity_usd_per_kwh;
    const monthly_elec_usd = monthly_kwh_total * p.electricity_usd_per_kwh;

    const monthly_capex_usd = p.acquisition_cost_usd / p.amort_months;
    const monthly_owned_total_usd = monthly_elec_usd + monthly_capex_usd;
    const monthly_cloud_usd = millions_per_month * p.cloud_ref_usd_per_1m;
    const monthly_savings_usd = monthly_cloud_usd - monthly_owned_total_usd;
    const monthly_operating_savings_usd = monthly_cloud_usd - monthly_elec_usd;

    const elec_active_usd_per_1m = monthly_elec_active_usd / millions_per_month;
    const elec_idle_usd_per_1m = monthly_elec_idle_usd / millions_per_month;
    const elec_usd_per_1m = monthly_elec_usd / millions_per_month;
    const capex_usd_per_1m = monthly_capex_usd / millions_per_month;
    const owned_usd_per_1m = elec_usd_per_1m + capex_usd_per_1m;
    const owned_marginal_usd_per_1m = elec_active_usd_per_1m;
    const delta_usd_per_1m = p.cloud_ref_usd_per_1m - owned_usd_per_1m;
    const cost_ratio_cloud_over_owned =
      owned_usd_per_1m > 0.0 ? p.cloud_ref_usd_per_1m / owned_usd_per_1m : 0.0;

    const silicon_j_per_unit_active = p.active_silicon_w / p.throughput_per_s;
    const silicon_j_per_unit_blended = avg_silicon_w / (p.duty_cycle * p.throughput_per_s);
    const wall_j_per_unit_active = active_wall_w / p.throughput_per_s;
    const wall_j_per_unit_blended = avg_wall_w / (p.duty_cycle * p.throughput_per_s);
    const wall_to_silicon_mult_active =
      silicon_j_per_unit_active > 0.0 ? wall_j_per_unit_active / silicon_j_per_unit_active : 0.0;
    const wall_to_silicon_mult_blended =
      silicon_j_per_unit_blended > 0.0 ? wall_j_per_unit_blended / silicon_j_per_unit_blended : 0.0;
    const silicon_kwh_per_1m_active =
      p.active_silicon_w * WATTS_TO_KW * (UNITS_PER_MILLION / (p.throughput_per_s * SECONDS_PER_HOUR));
    const wall_kwh_per_1m_blended = monthly_kwh_total / millions_per_month;

    const monthly_co2_kg = monthly_kwh_total * p.grid_co2_kg_per_kwh;
    const co2_kg_per_1m = wall_kwh_per_1m_blended * p.grid_co2_kg_per_kwh;

    let breakeven_status;
    let breakeven_finite;
    let breakeven_months;
    let breakeven_wall_hours;
    let breakeven_active_hours;
    let breakeven_millions;
    let breakeven_within_amort;

    if (p.acquisition_cost_usd === 0.0) {
      if (monthly_operating_savings_usd > 0.0) {
        breakeven_status = "ALREADY_OWNED";
        breakeven_finite = true;
        breakeven_months = 0.0;
        breakeven_wall_hours = 0.0;
        breakeven_active_hours = 0.0;
        breakeven_millions = 0.0;
        breakeven_within_amort = true;
      } else {
        breakeven_status = "NEVER_OPEX_EXCEEDS_CLOUD";
        breakeven_finite = false;
        breakeven_months = -1.0;
        breakeven_wall_hours = -1.0;
        breakeven_active_hours = -1.0;
        breakeven_millions = -1.0;
        breakeven_within_amort = false;
      }
    } else if (monthly_operating_savings_usd > 0.0) {
      breakeven_status = "FINITE";
      breakeven_finite = true;
      breakeven_months = p.acquisition_cost_usd / monthly_operating_savings_usd;
      breakeven_wall_hours = breakeven_months * HOURS_PER_MONTH;
      breakeven_active_hours = breakeven_months * active_hours_per_month;
      breakeven_millions = breakeven_months * millions_per_month;
      breakeven_within_amort = breakeven_months <= p.amort_months;
    } else {
      breakeven_status = "NEVER_OPEX_EXCEEDS_CLOUD";
      breakeven_finite = false;
      breakeven_months = -1.0;
      breakeven_wall_hours = -1.0;
      breakeven_active_hours = -1.0;
      breakeven_millions = -1.0;
      breakeven_within_amort = false;
    }

    const c_fixed =
      monthly_capex_usd + idle_wall_w * WATTS_TO_KW * HOURS_PER_MONTH * p.electricity_usd_per_kwh;
    const c_active_var =
      (active_wall_w - idle_wall_w) * WATTS_TO_KW * HOURS_PER_MONTH * p.electricity_usd_per_kwh;
    const r_cloud_full =
      ((p.throughput_per_s * SECONDS_PER_HOUR * HOURS_PER_MONTH) / UNITS_PER_MILLION) *
      p.cloud_ref_usd_per_1m;
    const net_margin_per_u = r_cloud_full - c_active_var;

    let crossover_duty_cycle;
    let crossover_reachable;
    if (c_fixed === 0.0) {
      if (net_margin_per_u >= 0.0) {
        crossover_duty_cycle = 0.0;
        crossover_reachable = true;
      } else {
        crossover_duty_cycle = -1.0;
        crossover_reachable = false;
      }
    } else if (net_margin_per_u > 0.0) {
      crossover_duty_cycle = c_fixed / net_margin_per_u;
      crossover_reachable = crossover_duty_cycle <= 1.0;
    } else {
      crossover_duty_cycle = -1.0;
      crossover_reachable = false;
    }

    let baseline_speedup_x = 0.0;
    let baseline_owned_usd_per_1m = 0.0;
    let baseline_wall_j_per_unit_blended = 0.0;
    if (p.baseline_throughput_per_s > 0.0) {
      const base_units_per_month =
        p.baseline_throughput_per_s * SECONDS_PER_HOUR * active_hours_per_month;
      const base_millions_per_month = base_units_per_month / UNITS_PER_MILLION;
      baseline_speedup_x = p.throughput_per_s / p.baseline_throughput_per_s;
      baseline_owned_usd_per_1m = monthly_owned_total_usd / base_millions_per_month;
      baseline_wall_j_per_unit_blended = avg_wall_w / (p.duty_cycle * p.baseline_throughput_per_s);
    }

    let verdict;
    if (Math.abs(delta_usd_per_1m) <= 1.0e-12) {
      verdict = "BREAK_EVEN";
    } else if (delta_usd_per_1m > 0.0) {
      verdict = "OWNED_CHEAPER";
    } else {
      verdict = "CLOUD_CHEAPER";
    }

    return {
      active_dc_total_w,
      idle_dc_total_w,
      active_wall_w,
      idle_wall_w,
      psu_loss_active_w,
      psu_loss_idle_w,
      avg_silicon_w,
      avg_wall_w,
      active_hours_per_month,
      idle_hours_per_month,
      units_per_month,
      millions_per_month,
      monthly_kwh_active,
      monthly_kwh_idle,
      monthly_kwh_total,
      monthly_elec_active_usd,
      monthly_elec_idle_usd,
      monthly_elec_usd,
      monthly_capex_usd,
      monthly_owned_total_usd,
      monthly_cloud_usd,
      monthly_savings_usd,
      monthly_operating_savings_usd,
      elec_active_usd_per_1m,
      elec_idle_usd_per_1m,
      elec_usd_per_1m,
      capex_usd_per_1m,
      owned_usd_per_1m,
      owned_marginal_usd_per_1m,
      cloud_ref_usd_per_1m: p.cloud_ref_usd_per_1m,
      delta_usd_per_1m,
      cost_ratio_cloud_over_owned,
      silicon_j_per_unit_active,
      silicon_j_per_unit_blended,
      wall_j_per_unit_active,
      wall_j_per_unit_blended,
      wall_to_silicon_mult_active,
      wall_to_silicon_mult_blended,
      silicon_kwh_per_1m_active,
      wall_kwh_per_1m_blended,
      monthly_co2_kg,
      co2_kg_per_1m,
      breakeven_status,
      breakeven_finite,
      breakeven_months,
      breakeven_wall_hours,
      breakeven_active_hours,
      breakeven_millions,
      breakeven_within_amort,
      crossover_duty_cycle,
      crossover_reachable,
      baseline_speedup_x,
      baseline_owned_usd_per_1m,
      baseline_wall_j_per_unit_blended,
      verdict,
    };
  }

  function computeUtilizationCurve(rawParams) {
    const p = normalizeParams(rawParams);
    return CURVE_UTIL_POINTS.map((u) => {
      const res = computeEconomics({
        throughput_per_s: p.throughput_per_s,
        baseline_throughput_per_s: p.baseline_throughput_per_s,
        active_silicon_w: p.active_silicon_w,
        idle_silicon_w: p.idle_silicon_w,
        host_overhead_w: p.host_overhead_w,
        psu_efficiency: p.psu_efficiency,
        electricity_usd_per_kwh: p.electricity_usd_per_kwh,
        acquisition_cost_usd: p.acquisition_cost_usd,
        amort_months: p.amort_months,
        duty_cycle: u,
        cloud_ref_usd_per_1m: p.cloud_ref_usd_per_1m,
        grid_co2_kg_per_kwh: p.grid_co2_kg_per_kwh,
        include_co2: p.include_co2,
      });
      return {
        duty_cycle: u,
        owned_usd_per_1m: res.owned_usd_per_1m,
        elec_usd_per_1m: res.elec_usd_per_1m,
        capex_usd_per_1m: res.capex_usd_per_1m,
        cloud_ref_usd_per_1m: res.cloud_ref_usd_per_1m,
      };
    });
  }

  function presetToParams(presetId, powerMode) {
    const preset = HARDWARE_PRESETS[presetId];
    const modeKey = powerMode || preset.default_power_mode;
    const mode = preset.power_modes[modeKey];
    return {
      throughput_per_s: preset.throughput_per_s,
      baseline_throughput_per_s: preset.baseline_throughput_per_s,
      active_silicon_w: mode.active_w,
      idle_silicon_w: mode.idle_w,
      host_overhead_w: mode.host_overhead_w,
      psu_efficiency: preset.psu_efficiency,
      electricity_usd_per_kwh: preset.electricity_usd_per_kwh,
      acquisition_cost_usd: preset.acquisition_cost_usd,
      amort_months: preset.amort_months,
      duty_cycle: preset.duty_cycle,
      cloud_ref_usd_per_1m: preset.cloud_ref_usd_per_1m,
      grid_co2_kg_per_kwh: preset.grid_co2_kg_per_kwh,
      include_co2: false,
    };
  }

  // Export for Node parity verification tests
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      HARDWARE_PRESETS,
      PROVENANCE_ROWS,
      SECONDS_PER_HOUR,
      HOURS_PER_MONTH,
      UNITS_PER_MILLION,
      computeEconomics,
      computeUtilizationCurve,
      presetToParams,
      normalizeParams,
    };
  }

  // Browser UI bootstrap
  if (typeof document === "undefined") {
    return;
  }

  const state = {
    presetId: "t4_fa_turing_c8",
    powerMode: HARDWARE_PRESETS.t4_fa_turing_c8.default_power_mode,
    params: presetToParams("t4_fa_turing_c8"),
    savedCapexUsd: HARDWARE_PRESETS.t4_fa_turing_c8.acquisition_cost_usd,
    theme: "dark",
  };

  function el(id) {
    return document.getElementById(id);
  }

  function svgNode(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach((k) => {
        node.setAttribute(k, String(attrs[k]));
      });
    }
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  }

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function fmtUsdPer1M(val) {
    if (!Number.isFinite(val)) return "—";
    if (val < 0.1) return "$" + val.toFixed(4);
    if (val < 10.0) return "$" + val.toFixed(3);
    return "$" + val.toFixed(2);
  }

  function fmtSignedUsd(val) {
    const sign = val >= 0 ? "+" : "−";
    return sign + "$" + Math.abs(val).toFixed(2);
  }

  function fmtNum(val, digits) {
    if (!Number.isFinite(val)) return "—";
    return val.toLocaleString("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  }

  function fmtEnergyJ(val) {
    if (!Number.isFinite(val)) return "—";
    if (val < 1.0) return val.toFixed(4) + " J";
    if (val < 100.0) return val.toFixed(2) + " J";
    return val.toFixed(1) + " J";
  }

  function niceAxisMax(rawMax) {
    const safe = Math.max(0.02, rawMax);
    const exp = Math.floor(Math.log10(safe));
    const base = Math.pow(10, exp);
    const frac = safe / base;
    let mult = 10;
    if (frac <= 1.2) mult = 1.2;
    else if (frac <= 1.5) mult = 1.5;
    else if (frac <= 2.0) mult = 2.0;
    else if (frac <= 2.5) mult = 2.5;
    else if (frac <= 3.0) mult = 3.0;
    else if (frac <= 4.0) mult = 4.0;
    else if (frac <= 5.0) mult = 5.0;
    else if (frac <= 6.0) mult = 6.0;
    else if (frac <= 8.0) mult = 8.0;
    return mult * base;
  }

  function renderProvenanceTable() {
    const tbody = el("provenance-tbody");
    clearNode(tbody);
    PROVENANCE_ROWS.forEach((row) => {
      const tr = document.createElement("tr");
      if (row.preset_id === state.presetId) {
        tr.setAttribute("class", "row-active");
      }
      const tdLabel = document.createElement("td");
      tdLabel.textContent = row.label;
      const tdFile = document.createElement("td");
      tdFile.setAttribute("class", "cell-file");
      tdFile.textContent = row.file;
      const tdBasis = document.createElement("td");
      tdBasis.textContent = row.basis;
      if (row.warn) {
        tdBasis.setAttribute("class", "badge-warn");
      }
      const tdHash = document.createElement("td");
      tdHash.setAttribute("class", "cell-hash");
      tdHash.textContent = row.sha256;
      const tdFig = document.createElement("td");
      tdFig.textContent = row.figures;

      tr.appendChild(tdLabel);
      tr.appendChild(tdFile);
      tr.appendChild(tdBasis);
      tr.appendChild(tdHash);
      tr.appendChild(tdFig);
      tbody.appendChild(tr);
    });
  }

  function populatePowerModeSelect(preset) {
    const sel = el("power-mode-select");
    clearNode(sel);
    Object.keys(preset.power_modes).forEach((key) => {
      const opt = document.createElement("option");
      opt.value = key;
      opt.textContent = preset.power_modes[key].label;
      if (key === state.powerMode) {
        opt.selected = true;
      }
      sel.appendChild(opt);
    });
  }

  function syncInputsFromState() {
    const preset = HARDWARE_PRESETS[state.presetId];
    const p = state.params;

    el("active-w-input").value = p.active_silicon_w.toFixed(2);
    el("idle-w-input").value = p.idle_silicon_w.toFixed(2);
    el("psu-eff-slider").value = p.psu_efficiency.toFixed(2);
    el("psu-eff-input").value = p.psu_efficiency.toFixed(2);
    el("host-ovh-slider").value = String(Math.min(300, Math.round(p.host_overhead_w)));
    el("host-ovh-input").value = p.host_overhead_w.toFixed(0);
    el("capex-input").value = p.acquisition_cost_usd.toFixed(0);
    el("amort-slider").value = String(Math.round(clamp(p.amort_months, 12, 60, 36)));
    el("amort-input").value = p.amort_months.toFixed(0);
    el("duty-slider").value = String(Math.round(clamp(p.duty_cycle * 100, 10, 100, 50)));
    el("duty-input").value = String(Math.round(p.duty_cycle * 100));
    el("elec-rate-slider").value = clamp(p.electricity_usd_per_kwh, 0.03, 0.60, 0.15).toFixed(2);
    el("elec-rate-input").value = p.electricity_usd_per_kwh.toFixed(2);
    el("cloud-ref-input").value = p.cloud_ref_usd_per_1m.toFixed(p.cloud_ref_usd_per_1m < 0.1 ? 3 : 2);
    el("co2-input").value = p.grid_co2_kg_per_kwh.toFixed(3);
    el("throughput-input").value = p.throughput_per_s.toFixed(2);
    el("toggle-co2").checked = p.include_co2;

    el("cloud-ref-label").textContent = "Ref. Cloud Price ($/1M " + preset.unit_singular + ")";
    el("throughput-label").textContent = preset.power_instrumented
      ? "Measured Throughput (" + preset.unit_rate_label + ")"
      : "Measured Latency Rate (" + preset.unit_rate_label + ")";
    el("unit-heading").textContent = "$/1M " + preset.unit_label;

    el("capex-toggle-btn").textContent =
      p.acquisition_cost_usd === 0 ? "Restore CapEx" : "Set $0 Owned";
    el("btn-zero-capex").textContent =
      p.acquisition_cost_usd === 0 ? "Restore CapEx" : "$0 Sunk CapEx";
  }

  function renderCostBar(svgId, segments, maxVal) {
    const svg = el(svgId);
    clearNode(svg);
    const W = 400;
    const H = 18;
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.appendChild(svgNode("rect", { x: 0, y: 0, width: W, height: H, rx: 4, class: "svg-bar-track" }));
    const denom = Math.max(1.0e-9, maxVal);
    let cursorX = 0;
    segments.forEach((seg) => {
      if (seg.val <= 0) return;
      const w = Math.max(1, (seg.val / denom) * W);
      svg.appendChild(svgNode("rect", { x: cursorX, y: 0, width: Math.min(w, W - cursorX), height: H, class: seg.cls }));
      cursorX += w;
    });
  }

  function renderEnergyChart(preset, p, res) {
    const svg = el("energy-svg");
    clearNode(svg);
    const W = 780;
    const H = 166;
    const labelW = 198;
    const rightPad = 104;
    const barW = W - labelW - rightPad;
    const barH = 22;

    svg.setAttribute("viewBox", "0 0 " + W + " " + H);

    const maxW = Math.max(10.0, res.active_wall_w * 1.05);
    const toW = (watts) => (Math.max(0, watts) / maxW) * barW;

    const rows = [
      {
        label: preset.power_instrumented ? "Measured Silicon (Active)" : "Assumed CPU TDP (NOT meas.)",
        total: p.active_silicon_w,
        segs: [{ w: p.active_silicon_w, cls: "svg-seg-si" }],
      },
      {
        label: "Modeled AC Wall (Active)",
        total: res.active_wall_w,
        segs: [
          { w: p.active_silicon_w, cls: "svg-seg-si" },
          { w: p.host_overhead_w, cls: "svg-seg-host" },
          { w: res.psu_loss_active_w, cls: "svg-seg-psu" },
        ],
      },
      {
        label: "Modeled AC Wall (Duty Avg)",
        total: res.avg_wall_w,
        segs: [
          { w: p.duty_cycle * p.active_silicon_w, cls: "svg-seg-si" },
          { w: (1.0 - p.duty_cycle) * p.idle_silicon_w, cls: "svg-seg-idle" },
          { w: p.host_overhead_w, cls: "svg-seg-host" },
          {
            w: p.duty_cycle * res.psu_loss_active_w + (1.0 - p.duty_cycle) * res.psu_loss_idle_w,
            cls: "svg-seg-psu",
          },
        ],
      },
    ];

    rows.forEach((row, idx) => {
      const y = 20 + idx * 39;
      svg.appendChild(svgNode("text", { x: 14, y: y + 15, class: "svg-label-muted" }, row.label));
      svg.appendChild(svgNode("rect", { x: labelW, y: y, width: barW, height: barH, rx: 4, class: "svg-bar-track" }));
      let cx = labelW;
      row.segs.forEach((seg) => {
        if (seg.w <= 0) return;
        const sw = Math.max(0.8, toW(seg.w));
        svg.appendChild(svgNode("rect", { x: cx, y: y, width: Math.min(sw, labelW + barW - cx), height: barH, class: seg.cls }));
        cx += sw;
      });
      svg.appendChild(
        svgNode("text", { x: labelW + barW + 10, y: y + 15, class: "svg-label-ink" }, row.total.toFixed(1) + " W")
      );
    });

    // Inline legend strip inside bottom of energy SVG
    const legItems = [
      { cls: "svg-seg-si", txt: preset.power_instrumented ? "Active Silicon (MSR/NVML)" : "Assumed Active TDP" },
      { cls: "svg-seg-idle", txt: "Idle Silicon (weighted)" },
      { cls: "svg-seg-host", txt: "Host/Chassis Overhead" },
      { cls: "svg-seg-psu", txt: "PSU Loss" },
    ];
    let lx = 14;
    const ly = 144;
    legItems.forEach((item) => {
      svg.appendChild(svgNode("rect", { x: lx, y: ly - 9, width: 11, height: 11, rx: 2, class: item.cls }));
      const txtEl = svgNode("text", { x: lx + 16, y: ly, class: "svg-tick" }, item.txt);
      svg.appendChild(txtEl);
      lx += 16 + item.txt.length * 6.8 + 18;
    });
  }

  function renderCrossoverSvg(p, res, preset) {
    const svg = el("crossover-svg");
    clearNode(svg);

    const W = 780;
    const H = 340;
    const padL = 68;
    const padR = 26;
    const padT = 24;
    const padB = 48;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    svg.setAttribute("viewBox", "0 0 " + W + " " + H);

    // Sample curve from 5% to 100% for smooth plotting; X-axis strictly starts at 0%
    const samples = [];
    for (let pct = 5; pct <= 100; pct += 1) {
      const u = pct / 100.0;
      const pt = computeEconomics({
        ...p,
        duty_cycle: u,
      });
      samples.push({ u, owned: pt.owned_usd_per_1m, elec: pt.elec_usd_per_1m, cloud: pt.cloud_ref_usd_per_1m, mo: pt.monthly_owned_total_usd });
    }

    const pt10 = samples.find((s) => Math.abs(s.u - 0.10) < 1.0e-9);
    const refCap = Math.max(
      pt10 ? pt10.owned * 1.15 : 0.1,
      p.cloud_ref_usd_per_1m * 1.65,
      res.owned_usd_per_1m * 1.25
    );
    const yMax = niceAxisMax(refCap);

    // Zero-origin linear coordinate mappers
    const xOf = (u) => padL + u * plotW;
    const yOf = (dollars) => padT + plotH - (Math.min(Math.max(dollars, 0.0), yMax) / yMax) * plotH;

    // Region shading polygons (Owned wins vs Cloud wins)
    const uStar = res.crossover_duty_cycle;
    if (res.crossover_reachable && uStar >= 0.0 && uStar <= 1.0) {
      const xCross = xOf(uStar);
      if (xCross > padL) {
        svg.appendChild(
          svgNode("rect", {
            x: padL,
            y: padT,
            width: Math.max(0, xCross - padL),
            height: plotH,
            class: "svg-cloud-shade",
          })
        );
      }
      if (xCross < padL + plotW) {
        svg.appendChild(
          svgNode("rect", {
            x: xCross,
            y: padT,
            width: Math.max(0, padL + plotW - xCross),
            height: plotH,
            class: "svg-owned-shade",
          })
        );
      }
    } else if (res.verdict === "OWNED_CHEAPER") {
      svg.appendChild(svgNode("rect", { x: padL, y: padT, width: plotW, height: plotH, class: "svg-owned-shade" }));
    } else {
      svg.appendChild(svgNode("rect", { x: padL, y: padT, width: plotW, height: plotH, class: "svg-cloud-shade" }));
    }

    // Horizontal grid & Y ticks starting at $0.00
    const ySteps = 5;
    for (let i = 0; i <= ySteps; i += 1) {
      const val = (yMax * i) / ySteps;
      const y = yOf(val);
      svg.appendChild(svgNode("line", { x1: padL, y1: y, x2: padL + plotW, y2: y, class: "svg-grid" }));
      const lbl = val === 0 ? "$0" : val < 0.1 ? "$" + val.toFixed(3) : "$" + val.toFixed(2);
      svg.appendChild(
        svgNode("text", { x: padL - 8, y: y + 4, "text-anchor": "end", class: "svg-tick" }, lbl)
      );
    }

    // Vertical grid & X ticks starting at 0%
    for (let pct = 0; pct <= 100; pct += 10) {
      const x = xOf(pct / 100.0);
      svg.appendChild(svgNode("line", { x1: x, y1: padT, x2: x, y2: padT + plotH, class: "svg-grid" }));
      svg.appendChild(
        svgNode("text", { x: x, y: padT + plotH + 18, "text-anchor": "middle", class: "svg-tick" }, pct + "%")
      );
    }

    // Axes
    svg.appendChild(svgNode("line", { x1: padL, y1: padT + plotH, x2: padL + plotW, y2: padT + plotH, class: "svg-axis" }));
    svg.appendChild(svgNode("line", { x1: padL, y1: padT, x2: padL, y2: padT + plotH, class: "svg-axis" }));

    // Axis titles
    svg.appendChild(
      svgNode(
        "text",
        { x: padL + plotW / 2, y: H - 10, "text-anchor": "middle", class: "svg-axis-title" },
        "Duty-Cycle Utilization (0% to 100%, zero-origin)"
      )
    );
    svg.appendChild(
      svgNode(
        "text",
        {
          x: 16,
          y: padT + plotH / 2,
          "text-anchor": "middle",
          transform: "rotate(-90 16 " + (padT + plotH / 2) + ")",
          class: "svg-axis-title",
        },
        "Effective $/1M " + preset.unit_singular
      )
    );

    // Build path strings (skip points above yMax with graceful clamp edge)
    const buildPath = (field) => {
      const parts = [];
      samples.forEach((s, idx) => {
        const px = xOf(s.u);
        const py = yOf(s[field]);
        parts.push((idx === 0 ? "M" : "L") + px.toFixed(2) + "," + py.toFixed(2));
      });
      return parts.join(" ");
    };

    // Clip curves cleanly to plot box
    const defs = svgNode("defs");
    const clip = svgNode("clipPath", { id: "curve-clip" });
    clip.appendChild(svgNode("rect", { x: padL, y: padT, width: plotW, height: plotH }));
    defs.appendChild(clip);
    svg.appendChild(defs);

    const gCurves = svgNode("g", { "clip-path": "url(#curve-clip)" });
    gCurves.appendChild(svgNode("path", { d: buildPath("elec"), class: "svg-line-elec" }));
    gCurves.appendChild(svgNode("path", { d: buildPath("owned"), class: "svg-line-owned" }));
    const yCloud = yOf(p.cloud_ref_usd_per_1m);
    gCurves.appendChild(svgNode("line", { x1: padL, y1: yCloud, x2: padL + plotW, y2: yCloud, class: "svg-line-cloud" }));
    svg.appendChild(gCurves);

    // Active duty-cycle vertical line & dot
    const xAct = xOf(p.duty_cycle);
    const yAct = yOf(res.owned_usd_per_1m);
    svg.appendChild(svgNode("line", { x1: xAct, y1: padT, x2: xAct, y2: padT + plotH, class: "svg-cursor-line" }));
    svg.appendChild(svgNode("circle", { cx: xAct, cy: yAct, r: 5.5, class: "svg-active-dot" }));

    const actText = "u=" + Math.round(p.duty_cycle * 100) + "% · " + fmtUsdPer1M(res.owned_usd_per_1m);
    const actBoxW = actText.length * 6.8 + 14;
    const actRight = xAct + 10 + actBoxW < padL + plotW;
    const actBx = actRight ? xAct + 10 : xAct - 10 - actBoxW;
    const actBy = Math.max(padT + 4, Math.min(padT + plotH - 26, yAct - 24));
    svg.appendChild(svgNode("rect", { x: actBx, y: actBy, width: actBoxW, height: 20, rx: 4, class: "svg-label-bg" }));
    svg.appendChild(svgNode("text", { x: actBx + 7, y: actBy + 14, class: "svg-label-ink" }, actText));

    // Break-even u* marker if reachable within [0%, 100%]
    if (res.crossover_reachable && uStar > 0.0 && uStar <= 1.0) {
      const bx = xOf(uStar);
      const by = yOf(p.cloud_ref_usd_per_1m);
      svg.appendChild(svgNode("circle", { cx: bx, cy: by, r: 6.5, class: "svg-be-dot" }));
      const beLabel = "Break-Even u*=" + (uStar * 100).toFixed(1) + "%";
      const bw = beLabel.length * 6.8 + 14;
      const bRight = bx + 10 + bw < padL + plotW;
      const lbx = bRight ? bx + 10 : Math.max(padL + 4, bx - 10 - bw);
      let lby = by + 12;
      if (lby + 20 > padT + plotH) lby = by - 28;
      // Avoid vertical overlap with active label
      if (Math.abs(lby - actBy) < 22 && Math.abs(lbx - actBx) < Math.max(bw, actBoxW)) {
        lby = actBy + 26 + 20 < padT + plotH ? actBy + 26 : Math.max(padT + 4, actBy - 24);
      }
      svg.appendChild(svgNode("rect", { x: lbx, y: lby, width: bw, height: 20, rx: 4, class: "svg-label-bg" }));
      svg.appendChild(svgNode("text", { x: lbx + 7, y: lby + 14, class: "svg-label-orange" }, beLabel));
    }

    // Hover crosshair + interactive readout
    const hoverLine = svgNode("line", { x1: xAct, y1: padT, x2: xAct, y2: padT + plotH, class: "svg-hover-line hidden" });
    svg.appendChild(hoverLine);

    const hit = svgNode("rect", { x: padL, y: padT, width: plotW, height: plotH, class: "svg-hit-rect" });
    hit.addEventListener("mousemove", (evt) => {
      const rect = svg.getBoundingClientRect();
      const relX = ((evt.clientX - rect.left) / rect.width) * W;
      const u = clamp((relX - padL) / plotW, 0.01, 1.0, p.duty_cycle);
      const hv = computeEconomics({ ...p, duty_cycle: u });
      const hx = xOf(u);
      hoverLine.setAttribute("x1", hx.toFixed(1));
      hoverLine.setAttribute("x2", hx.toFixed(1));
      hoverLine.setAttribute("class", "svg-hover-line");
      el("curve-readout").textContent =
        "u=" +
        (u * 100).toFixed(0) +
        "% | Owned=" +
        fmtUsdPer1M(hv.owned_usd_per_1m) +
        " (Elec=" +
        fmtUsdPer1M(hv.elec_usd_per_1m) +
        " + CapEx=" +
        fmtUsdPer1M(hv.capex_usd_per_1m) +
        ") | Ref Cloud=" +
        fmtUsdPer1M(hv.cloud_ref_usd_per_1m) +
        " | Net=" +
        fmtSignedUsd(hv.monthly_savings_usd) +
        "/mo";
    });
    hit.addEventListener("mouseleave", () => {
      hoverLine.setAttribute("class", "svg-hover-line hidden");
      el("curve-readout").textContent = "Hover over the curve to inspect $/1M cost across duty cycles.";
    });
    hit.addEventListener("click", (evt) => {
      const rect = svg.getBoundingClientRect();
      const relX = ((evt.clientX - rect.left) / rect.width) * W;
      const u = clamp((relX - padL) / plotW, 0.10, 1.0, p.duty_cycle);
      state.params.duty_cycle = Math.round(u * 100) / 100;
      syncInputsFromState();
      renderAll();
    });
    svg.appendChild(hit);
  }

  function renderAll() {
    const preset = HARDWARE_PRESETS[state.presetId];
    const p = state.params;
    const res = computeEconomics(p);
    const modeInfo = preset.power_modes[state.powerMode];

    // Banner & Context
    el("power-basis-pill").textContent = preset.power_instrumented
      ? preset.power_basis_short.replace(" (NOT AC wall meter)", "")
      : "POWER: UNMEASURED / NOT INSTRUMENTED";
    el("power-basis-pill").setAttribute(
      "class",
      preset.power_instrumented ? "pill pill-accent" : "pill pill-orange"
    );

    const vp = el("verdict-pill");
    if (res.verdict === "OWNED_CHEAPER") {
      vp.textContent = "Owned Cheaper (" + fmtNum(res.cost_ratio_cloud_over_owned, 2) + "x)";
      vp.setAttribute("class", "pill pill-mint");
    } else if (res.verdict === "CLOUD_CHEAPER") {
      vp.textContent = "Ref. Cloud Cheaper";
      vp.setAttribute("class", "pill pill-purple");
    } else {
      vp.textContent = "Exact Break-Even";
      vp.setAttribute("class", "pill pill-orange");
    }

    el("preset-title").textContent = preset.name;
    el("preset-note").textContent = preset.context_note;
    const secNote = el("secondary-note");
    if (preset.secondary_workload_note) {
      secNote.textContent = preset.secondary_workload_note;
      secNote.setAttribute("class", "secondary-note");
    } else {
      secNote.setAttribute("class", "secondary-note hidden");
    }

    const bChip = el("baseline-chip");
    if (res.baseline_speedup_x > 0) {
      bChip.setAttribute("class", "baseline-chip");
      el("baseline-speedup").textContent = res.baseline_speedup_x.toFixed(2) + "x";
      el("baseline-sub").textContent =
        "Base $/1M: " + fmtUsdPer1M(res.baseline_owned_usd_per_1m) + " (equal-W assumption)";
    } else {
      bChip.setAttribute("class", "baseline-chip hidden");
    }

    // Power Mode Notes
    el("power-mode-note").textContent = modeInfo.note;
    const meterNote = el("meter-status-note");
    if (!preset.power_instrumented) {
      meterNote.textContent =
        "Unmeasured / Not Instrumented — no RAPL/IPMI/wall telemetry in receipt. Values above are user-editable TDP assumptions ONLY.";
      meterNote.setAttribute("class", "meter-note uninstrumented");
      el("active-w-label").textContent = "Assumed TDP (W)";
      el("idle-w-label").textContent = "Assumed Idle (W)";
    } else {
      meterNote.textContent =
        "Idle source: " + preset.idle_source_note + ". Remember: silicon MSR/NVML != AC wall meter.";
      meterNote.setAttribute("class", "meter-note");
      el("active-w-label").textContent = "Active Silicon (W)";
      el("idle-w-label").textContent = "Idle Silicon (W)";
    }

    el("ac-wall-chip").textContent =
      "Active AC Wall: " +
      res.active_wall_w.toFixed(1) +
      " W (Idle: " +
      res.idle_wall_w.toFixed(1) +
      " W)";

    // KPI Cards
    el("kpi-owned").textContent = fmtUsdPer1M(res.owned_usd_per_1m);
    el("kpi-owned-sub").textContent =
      "Elec " + fmtUsdPer1M(res.elec_usd_per_1m) + " + CapEx " + fmtUsdPer1M(res.capex_usd_per_1m);
    el("kpi-cloud").textContent = fmtUsdPer1M(res.cloud_ref_usd_per_1m);
    el("kpi-cloud-sub").textContent = "editable $/1M " + preset.unit_singular;

    el("kpi-savings").textContent = fmtSignedUsd(res.monthly_savings_usd) + "/mo";
    el("kpi-savings-sub").textContent =
      res.monthly_savings_usd >= 0 ? "owned saves vs ref. cloud" : "ref. cloud saves vs owned";
    el("kpi-savings-card").setAttribute(
      "class",
      res.monthly_savings_usd >= 0 ? "kpi-card kpi-mint" : "kpi-card kpi-purple"
    );

    if (res.breakeven_status === "ALREADY_OWNED") {
      el("kpi-breakeven").textContent = "0.0 mo";
      el("kpi-breakeven-sub").textContent = "$0 CapEx · OpEx < Cloud";
    } else if (res.breakeven_finite) {
      el("kpi-breakeven").textContent = res.breakeven_months.toFixed(1) + " mo";
      el("kpi-breakeven-sub").textContent = res.breakeven_within_amort
        ? "within " + p.amort_months.toFixed(0) + "-mo amort window"
        : "exceeds " + p.amort_months.toFixed(0) + "-mo amort";
    } else {
      el("kpi-breakeven").textContent = "NEVER";
      el("kpi-breakeven-sub").textContent = "AC elec >= ref. cloud input";
    }

    el("kpi-wall-w").textContent = res.avg_wall_w.toFixed(1) + " W";
    el("kpi-wall-sub").textContent =
      "vs " + res.avg_silicon_w.toFixed(1) + " W " + (preset.power_instrumented ? "silicon avg" : "TDP est.");

    el("kpi-energy-j").textContent = fmtEnergyJ(res.wall_j_per_unit_blended) + "/" + preset.unit_singular;
    el("kpi-energy-sub").textContent =
      "vs " + fmtEnergyJ(res.silicon_j_per_unit_blended) + " si blended (" + res.wall_to_silicon_mult_blended.toFixed(2) + "x)";

    // Crossover pill
    const cp = el("crossover-pill");
    if (res.crossover_reachable && res.crossover_duty_cycle === 0.0) {
      cp.textContent = "u* = 0% (always cheaper)";
      cp.setAttribute("class", "pill pill-mint");
    } else if (res.crossover_reachable) {
      cp.textContent = "u* = " + (res.crossover_duty_cycle * 100).toFixed(1) + "%";
      cp.setAttribute("class", "pill pill-orange");
    } else if (res.crossover_duty_cycle > 1.0) {
      cp.textContent = "u* = " + (res.crossover_duty_cycle * 100).toFixed(0) + "% (>100%)";
      cp.setAttribute("class", "pill pill-purple");
    } else {
      cp.textContent = "u* = NONE (Cloud < elec)";
      cp.setAttribute("class", "pill pill-purple");
    }

    // Side-by-side comparison bars
    el("volume-pill").textContent = fmtNum(res.millions_per_month, 1) + " M " + preset.unit_singular + "/mo";
    el("cmp-owned-val").textContent = fmtUsdPer1M(res.owned_usd_per_1m);
    el("cmp-cloud-val").textContent = fmtUsdPer1M(res.cloud_ref_usd_per_1m);
    const barMax = Math.max(res.owned_usd_per_1m, res.cloud_ref_usd_per_1m, 1.0e-6);
    renderCostBar(
      "bar-owned-svg",
      [
        { val: res.elec_active_usd_per_1m, cls: "svg-seg-si" },
        { val: res.elec_idle_usd_per_1m, cls: "svg-seg-idle" },
        { val: res.capex_usd_per_1m, cls: "svg-seg-capex" },
      ],
      barMax
    );
    renderCostBar("bar-cloud-svg", [{ val: res.cloud_ref_usd_per_1m, cls: "svg-seg-cloud" }], barMax);

    el("cmp-elec-active").textContent = "Active elec: " + fmtUsdPer1M(res.elec_active_usd_per_1m);
    el("cmp-elec-idle").textContent = "Idle elec: " + fmtUsdPer1M(res.elec_idle_usd_per_1m);
    el("cmp-capex").textContent = "CapEx: " + fmtUsdPer1M(res.capex_usd_per_1m);
    el("cmp-cloud-monthly").textContent = "Cloud/mo: $" + fmtNum(res.monthly_cloud_usd, 2);
    el("cmp-owned-monthly").textContent = "Owned/mo: $" + fmtNum(res.monthly_owned_total_usd, 2);
    el("cmp-cost-ratio").textContent =
      res.owned_usd_per_1m > 0
        ? "Cloud/Owned: " + res.cost_ratio_cloud_over_owned.toFixed(2) + "x"
        : "Cloud/Owned: —";

    // Break-even grid
    if (res.breakeven_status === "ALREADY_OWNED") {
      el("be-months").textContent = "0.0 mo";
      el("be-active-hrs").textContent = "0 hrs";
      el("be-wall-hrs").textContent = "0 hrs";
      el("be-millions").textContent = "0 M";
    } else if (res.breakeven_finite) {
      el("be-months").textContent = fmtNum(res.breakeven_months, 2) + " mo";
      el("be-active-hrs").textContent = fmtNum(res.breakeven_active_hours, 0) + " hrs";
      el("be-wall-hrs").textContent = fmtNum(res.breakeven_wall_hours, 0) + " hrs";
      el("be-millions").textContent = fmtNum(res.breakeven_millions, 1) + " M";
    } else {
      el("be-months").textContent = "NEVER";
      el("be-active-hrs").textContent = "NEVER";
      el("be-wall-hrs").textContent = "NEVER";
      el("be-millions").textContent = "NEVER";
    }
    el("be-u-star").textContent =
      res.crossover_duty_cycle >= 0
        ? (res.crossover_duty_cycle * 100).toFixed(1) + "%"
        : "NONE";
    el("be-marginal").textContent = fmtUsdPer1M(res.owned_marginal_usd_per_1m);
    el("be-elec-mo").textContent = "$" + fmtNum(res.monthly_elec_usd, 2);
    el("be-capex-mo").textContent = "$" + fmtNum(res.monthly_capex_usd, 2);

    // Energy Breakdown grid
    el("en-si-label").textContent = preset.power_instrumented
      ? "Silicon Active J/" + preset.unit_singular
      : "Assumed TDP J/" + preset.unit_singular;
    el("en-si-active").textContent = fmtEnergyJ(res.silicon_j_per_unit_active);
    el("en-si-blended").textContent = fmtEnergyJ(res.silicon_j_per_unit_blended);
    el("en-wall-active").textContent = fmtEnergyJ(res.wall_j_per_unit_active);
    el("en-wall-blended").textContent = fmtEnergyJ(res.wall_j_per_unit_blended);
    el("en-mult-active").textContent = res.wall_to_silicon_mult_active.toFixed(2) + "x";
    el("en-mult-blended").textContent = res.wall_to_silicon_mult_blended.toFixed(2) + "x";
    el("en-kwh-1m").textContent = fmtNum(res.wall_kwh_per_1m_blended, 4) + " kWh";
    el("en-kwh-mo").textContent = fmtNum(res.monthly_kwh_total, 2) + " kWh";

    // Optional CO2e strip
    const co2Panel = el("co2-panel");
    if (p.include_co2) {
      co2Panel.setAttribute("class", "co2-strip");
      el("co2-intensity-out").textContent = p.grid_co2_kg_per_kwh.toFixed(3) + " kg CO₂e/kWh";
      el("co2-per-1m").textContent = fmtNum(res.co2_kg_per_1m, 4) + " kg CO₂e";
      el("co2-per-mo").textContent = fmtNum(res.monthly_co2_kg, 2) + " kg CO₂e";
    } else {
      co2Panel.setAttribute("class", "co2-strip hidden");
    }

    renderCrossoverSvg(p, res, preset);
    renderEnergyChart(preset, p, res);
    renderProvenanceTable();
  }

  function selectPreset(presetId) {
    state.presetId = presetId;
    const preset = HARDWARE_PRESETS[presetId];
    state.powerMode = preset.default_power_mode;
    const keepCo2 = state.params.include_co2;
    const keepRate = state.params.electricity_usd_per_kwh;
    state.params = presetToParams(presetId, state.powerMode);
    state.params.include_co2 = keepCo2;
    state.params.electricity_usd_per_kwh = keepRate;
    state.savedCapexUsd = preset.acquisition_cost_usd;

    document.querySelectorAll(".preset-btn").forEach((btn) => {
      const active = btn.getAttribute("data-preset") === presetId;
      btn.setAttribute("class", active ? "preset-btn active" : "preset-btn");
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });

    populatePowerModeSelect(preset);
    syncInputsFromState();
    renderAll();
  }

  function toggleZeroCapex() {
    if (state.params.acquisition_cost_usd > 0) {
      state.savedCapexUsd = state.params.acquisition_cost_usd;
      state.params.acquisition_cost_usd = 0.0;
    } else {
      state.params.acquisition_cost_usd =
        state.savedCapexUsd > 0 ? state.savedCapexUsd : HARDWARE_PRESETS[state.presetId].acquisition_cost_usd;
    }
    syncInputsFromState();
    renderAll();
  }

  function bindRangePair(sliderId, inputId, applyFn) {
    const slider = el(sliderId);
    const input = el(inputId);
    slider.addEventListener("input", () => {
      const val = parseFloat(slider.value);
      if (!Number.isFinite(val)) return;
      input.value = slider.value;
      applyFn(val);
      renderAll();
    });
    input.addEventListener("input", () => {
      const val = parseFloat(input.value);
      if (!Number.isFinite(val)) return;
      slider.value = String(clamp(val, parseFloat(slider.min), parseFloat(slider.max), val));
      applyFn(val);
      renderAll();
    });
  }

  function bindEvents() {
    document.querySelectorAll(".preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectPreset(btn.getAttribute("data-preset"));
      });
    });

    el("power-mode-select").addEventListener("change", (evt) => {
      const modeKey = evt.target.value;
      const preset = HARDWARE_PRESETS[state.presetId];
      const mode = preset.power_modes[modeKey];
      if (!mode) return;
      state.powerMode = modeKey;
      state.params.active_silicon_w = mode.active_w;
      state.params.idle_silicon_w = mode.idle_w;
      state.params.host_overhead_w = mode.host_overhead_w;
      syncInputsFromState();
      renderAll();
    });

    el("active-w-input").addEventListener("input", (evt) => {
      const v = parseFloat(evt.target.value);
      if (!Number.isFinite(v)) return;
      state.params.active_silicon_w = Math.max(0, v);
      renderAll();
    });
    el("idle-w-input").addEventListener("input", (evt) => {
      const v = parseFloat(evt.target.value);
      if (!Number.isFinite(v)) return;
      state.params.idle_silicon_w = Math.max(0, v);
      renderAll();
    });

    bindRangePair("psu-eff-slider", "psu-eff-input", (v) => {
      state.params.psu_efficiency = clamp(v, 0.50, 1.00, 0.90);
    });
    bindRangePair("host-ovh-slider", "host-ovh-input", (v) => {
      state.params.host_overhead_w = Math.max(0, v);
    });
    bindRangePair("amort-slider", "amort-input", (v) => {
      state.params.amort_months = clamp(v, 1, 120, 36);
    });
    bindRangePair("duty-slider", "duty-input", (v) => {
      state.params.duty_cycle = clamp(v / 100.0, 0.01, 1.0, 0.50);
    });
    bindRangePair("elec-rate-slider", "elec-rate-input", (v) => {
      state.params.electricity_usd_per_kwh = Math.max(0, v);
    });

    el("capex-input").addEventListener("input", (evt) => {
      const v = parseFloat(evt.target.value);
      if (!Number.isFinite(v)) return;
      state.params.acquisition_cost_usd = Math.max(0, v);
      if (v > 0) state.savedCapexUsd = v;
      el("capex-toggle-btn").textContent = v === 0 ? "Restore CapEx" : "Set $0 Owned";
      el("btn-zero-capex").textContent = v === 0 ? "Restore CapEx" : "$0 Sunk CapEx";
      renderAll();
    });
    el("cloud-ref-input").addEventListener("input", (evt) => {
      const v = parseFloat(evt.target.value);
      if (!Number.isFinite(v)) return;
      state.params.cloud_ref_usd_per_1m = Math.max(0, v);
      renderAll();
    });
    el("co2-input").addEventListener("input", (evt) => {
      const v = parseFloat(evt.target.value);
      if (!Number.isFinite(v)) return;
      state.params.grid_co2_kg_per_kwh = Math.max(0, v);
      renderAll();
    });
    el("throughput-input").addEventListener("input", (evt) => {
      const v = parseFloat(evt.target.value);
      if (!Number.isFinite(v) || v <= 0) return;
      state.params.throughput_per_s = v;
      renderAll();
    });
    el("toggle-co2").addEventListener("change", (evt) => {
      state.params.include_co2 = Boolean(evt.target.checked);
      renderAll();
    });

    el("capex-toggle-btn").addEventListener("click", toggleZeroCapex);
    el("btn-zero-capex").addEventListener("click", toggleZeroCapex);
    el("btn-reset").addEventListener("click", () => {
      const preset = HARDWARE_PRESETS[state.presetId];
      state.powerMode = preset.default_power_mode;
      state.params = presetToParams(state.presetId, state.powerMode);
      state.savedCapexUsd = preset.acquisition_cost_usd;
      syncInputsFromState();
      renderAll();
    });
    el("theme-toggle").addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", state.theme);
      try { window.localStorage.setItem("boylenet-labs-theme", state.theme); } catch (_err) { /* ignore */ }
      el("theme-toggle").textContent = state.theme === "dark" ? "Light Mode" : "Dark Mode";
    });
  }

  function init() {
    try {
      const saved = window.localStorage.getItem("boylenet-labs-theme");
      if (saved === "light" || saved === "dark") {
        state.theme = saved;
        document.documentElement.setAttribute("data-theme", state.theme);
        if (el("theme-toggle")) {
          el("theme-toggle").textContent = state.theme === "dark" ? "Light Mode" : "Dark Mode";
        }
      }
    } catch (_err) { /* ignore */ }
    populatePowerModeSelect(HARDWARE_PRESETS[state.presetId]);
    syncInputsFromState();
    bindEvents();
    renderAll();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(typeof window !== "undefined" ? window : globalThis);
