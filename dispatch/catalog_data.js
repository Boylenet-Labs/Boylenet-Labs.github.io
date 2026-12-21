// Auto-generated from src/boylenet_dispatch/data/dispatch_catalog.json and presets.py.
// Strictly offline, simulation-only catalog — zero CDN, zero fabricated numbers.
"use strict";

globalThis.BOYLENET_DISPATCH_CATALOG = {
  "schema": "boylenet.dispatch.catalog.v1",
  "version": "0.1.0",
  "disclaimer": "SIMULATION ONLY \u2014 NO PRODUCTION DISPATCH",
  "honesty_statement": "Every throughput, latency, negative-result, quality, and silicon power figure is pinned verbatim to verified local Boylenet Labs receipts. Unmeasured workload/hardware combinations fail closed to UNKNOWN / UNMEASURED (Not Instrumented). Silicon MSR readings (NVML board / Intel RAPL pkg & psys) are NOT external AC wall-outlet meters; Grid conservative safety factors apply for NEC 80% continuous branch admission.",
  "grid_policy": {
    "nec_continuous_fraction": 0.8,
    "warn_fraction_of_nec_limit": 0.9,
    "circuit_limits_w": {
      "15A": 1440.0,
      "20A": 1920.0
    },
    "provenance_safety_factors": {
      "wall_ups_w": 1.0,
      "rapl_psys_w": 1.15,
      "nvml_board_w": 1.25,
      "rapl_pkg_w": 1.3,
      "unmeasured": null
    }
  },
  "receipts": {
    "p1a_fa_turing_serve_t4": {
      "source": "boylenet-turing/benchmarks/receipts/p1a_fa_turing_serve_t4.json",
      "sha256": "3503a90f95f640c6e762f0173ea906102b2fa6a6c284ef45f8eb7abb60164d0b",
      "status_tag": "MEASURED",
      "power_basis": "NVML board power (NOT AC wall meter)",
      "note": "Qwen3-1.7B FP16 FA-Turing C_patched CUDAGraph serving (prompt=512, gen=64, waves=1, C=1..8); peak temp 83.0 C."
    },
    "p1a_fa_turing_serve_2080ti": {
      "source": "boylenet-turing/benchmarks/receipts/p1a_fa_turing_serve_2080ti.json",
      "sha256": "8ef6531e8145fb9ff7ddcce0cd303e22fa435d9a9ce42f3ee41cccb8394b22b1",
      "status_tag": "MEASURED",
      "power_basis": "NVML board power (NOT AC wall meter)",
      "note": "Qwen3-1.7B FP16 FA-Turing C_patched CUDAGraph serving (prompt=512, gen=128, waves=2, C=1..8); peak temp 57.0 C."
    },
    "p1a_vllm_serve_t4": {
      "source": "boylenet-turing/benchmarks/receipts/p1a_vllm_serve_t4.json",
      "sha256": "bff6b7a89c86bd5d50a854ab4fa581ac5196df1db4218a643a874a829955c98c",
      "status_tag": "MEASURED",
      "power_basis": "NVML board power (NOT AC wall meter)",
      "note": "T4 P8 idle snapshot 10.98 W (65 C); vLLM fp16_auto C=8 156.8 tok/s; fp8_e5m2 variants FAILED."
    },
    "p1a_vllm_serve_2080ti": {
      "source": "boylenet-turing/benchmarks/receipts/p1a_vllm_serve_2080ti.json",
      "sha256": "dc3e401df3c8683ae680ede2a53c208d564664da31c550da427be87958af39cf",
      "status_tag": "MEASURED",
      "power_basis": "NVML board power (NOT AC wall meter)",
      "note": "RTX 2080 Ti vLLM fp16_auto C=8 503.5 tok/s; fp8_e5m2 variants FAILED."
    },
    "p0a_t4_3way": {
      "source": "boylenet-turing/benchmarks/receipts/p0a_t4_3way.json",
      "sha256": "8b8cdd818f97fc19b4d14f806cb5b4aab19a95b0aeb7ad6774e8fbc6b236ebaf",
      "status_tag": "SKIPPED_VRAM_SPILL",
      "power_basis": "NVML board power (NOT AC wall meter)",
      "note": "Tesla T4 14.7413 GiB: SDPA MATH S=16384 SKIPPED_VRAM_SPILL (24576.0 MiB > 85% free 11638.2 MiB); FA-Turing C_patched S=16384 PASS 2782.9 tok/s (4.0341 GiB); S=8192 6.4321x vs A_sdpa."
    },
    "p0a_2080ti_3way": {
      "source": "boylenet-turing/benchmarks/receipts/p0a_2080ti_3way.json",
      "sha256": "0a313756b46f64c1a862f2b4a320ca8ca12bd93cf0045561c2d0bca5bca48b97",
      "status_tag": "SKIPPED_VRAM_SPILL",
      "power_basis": "NVML board power (NOT AC wall meter)",
      "note": "RTX 2080 Ti 10.9996 GiB: SDPA MATH S=8192 (6144.0 MiB) and S=16384 (24576.0 MiB) SKIPPED_VRAM_SPILL (> 85% free 6745.0 MiB); FA-Turing C_patched S=16384 PASS 9060.3 tok/s (4.0341 GiB)."
    },
    "p0c_2080ti_crossover": {
      "source": "boylenet-turing/benchmarks/receipts/p0c_2080ti_crossover.json",
      "sha256": "393aed623ee001cab9ce811c6de9ac51b13c0550d5c4f5994da144d0b81ae6db",
      "status_tag": "NEGATIVE_RESULT",
      "power_basis": "N/A",
      "note": "ExLlamaV3 hgemm_f16acc 72-shape sweep on RTX 2080 Ti: cfg64 wins 7/28 shapes at M<=128, 0/44 shapes at M>128 (worst 0.458x vs cuBLAS at M=192, N=11008, K=4096)."
    },
    "p0c_t4_crossover": {
      "source": "boylenet-turing/benchmarks/receipts/p0c_t4_crossover.json",
      "sha256": "159da9a4875774da2cdf3273f4271798b1706bc381b18d137055a3f1d945d4ce",
      "status_tag": "NEGATIVE_RESULT",
      "power_basis": "N/A",
      "note": "ExLlamaV3 hgemm_f16acc 72-shape sweep on Tesla T4: 71/72 shapes lose to cuBLAS (0/28 wins M<=128; worst 0.305x at M=320, N=4096, K=4096; lone win at cuBLAS 5.707 TF cliff)."
    },
    "p1b_kv_codec_ppl_2080ti": {
      "source": "boylenet-turing/benchmarks/receipts/p1b_kv_codec_ppl_2080ti.json",
      "sha256": "da7fc2f6a4013f708c2b0ae26793d1c90d26f015c77a6293851891eb7cec046b",
      "status_tag": "NEGATIVE_RESULT",
      "power_basis": "NVML",
      "note": "K4V4 degrades PPL by +14.97% (ctx=2048, gen128 exact match 43/128 = 33.59%) and +16.43% (ctx=3584). K8V4 preserves PPL (-0.07% / -0.11%, gen128 exact match 128/128)."
    },
    "fabric_v21_2080ti_quality_and_codec": {
      "source": "scratch/fabric_v21_2080ti/fabric_v21_2080ti_quality_and_codec.json",
      "sha256": "8056894d8b0b32aa947ff1d03be23e0d3d4351a12019da1af7cd7e9a2a8ed206",
      "status_tag": "MEASURED",
      "power_basis": "N/A",
      "note": "Fabric v2.1 single-node RTX 2080 Ti quality suite: K4V4_L01 drops coding acc 0.50->0.375, summarization factual recall 8/8->5/8, reasoning +2.24% delta-PPL (h512=44.14%). K8V4 holds reasoning -0.22% delta-PPL (h512=100%) and summarization 8/8."
    },
    "dual_t4_gpu_codec_ab": {
      "source": "boylenet-fabric/live_receipts/dual_t4_gpu_codec_ab.json",
      "sha256": "db8bd5ed32d15153808608a8dddf2b68f3e22257466aba8a2a1c37a40b40303f",
      "status_tag": "SYNTHETIC_TRANSPORT",
      "power_basis": "N/A",
      "note": "Fabric v2.0 10GbE TCP synthetic transport surrogate (roce_status=BLOCKED_TOPOLOGY_AND_STUB); arm3c K4V4_L01 S=4096 greedy match drops to 33/64 vs K8V4 64/64."
    },
    "dual_t4_live_matrix": {
      "source": "boylenet-fabric/live_receipts/dual_t4_live_matrix.json",
      "sha256": "b8e003d278d6a83e0d8a0c4c70e54b0e9dbf1f9e712cc22313a019239b13ec3b",
      "status_tag": "SYNTHETIC_TRANSPORT",
      "power_basis": "N/A",
      "note": "Fabric v2.0 CPU NumPy 10GbE TCP surrogate; RoCEv2 arms blocked pending physical RDMA wiring and v2.1 crossover."
    },
    "arrow_lake_triad_benchmark": {
      "source": "boylenet-triad/benchmarks/receipts/arrow_lake_triad_benchmark.json",
      "sha256": "6de66529bcc743cc1335aeeccaf3082965cbbfc059257a3a1011a985c1aded05",
      "status_tag": "MEASURED",
      "power_basis": "Intel RAPL psys / pkg MSRs (NOT AC wall meter)",
      "note": "Solo NPU 3720 MiniLM-L6-v2 batch=1: 158.38 sent/s at 17.20 W pkg / 44.14 W psys (45.0 C). Full 1-node Triad contends Arc Vulkan 22.05->12.29 tok/s (66.63 W pkg / 118.21 W psys)."
    },
    "triad_3node_scaling": {
      "source": "boylenet-triad/benchmarks/receipts/triad_3node_scaling.json",
      "sha256": "73b44661d57f57847c26b14b1807a08e702ace01182986b6f0eb49e38e16c914",
      "status_tag": "MEASURED",
      "power_basis": "Intel RAPL psys / pkg MSRs (NOT AC wall meter)",
      "note": "NTP-synced 3-node Arrow Lake Triad (N=3 counterbalanced): 709.51 sent/s + 23.90 tok/s wall (32.62 kernel) at 175.18 W pkg / 313.65 W psys combined."
    },
    "arrow_lake_npu_40411": {
      "source": "boylenet-triad/benchmarks/receipts/arrow_lake_npu_40411.json",
      "sha256": "f8f97f1e113e6dd0ec67d77d589026b8df7d4c60fa477db06a172aa579b43977",
      "status_tag": "NEGATIVE_RESULT",
      "power_basis": "N/A",
      "note": "OpenVINO #40411 dynamic/static batch>1 corruption on Arrow Lake NPU 3720 (driver fp32): batch=1 PASS cos_min=0.999996; batch=2 FAIL cos_min=0.320548; batch=6 FAIL cos_min=0.347523."
    },
    "broadwell_onednn347": {
      "source": "wave2_research/broadwell_onednn347/broadwell_onednn347_consolidated.json",
      "sha256": "998091e46c515e9b8ffb3e00eb60e604c88a0d9d4d73a50b5d13c12c9fbe60dd",
      "status_tag": "MEASURED",
      "power_basis": "Unmeasured / Not Instrumented (not instrumented in receipt)",
      "note": "Xeon E5-2690 v4 8T AVX2 oneDNN#347 ic8192 (mb64ic8192oc4096, 1500ms steady-state): 58.6377 ms -> 12.2375 ms (4.7916x, 353.17 GFLOPS, 81.72 calls/s). No power sensor in receipt."
    },
    "sageattention_sm75_nogo": {
      "source": "boylenet-pub03-turing/ARTICLE.md#L209-L217",
      "sha256": "fb3ddef6d3aeb537e5bad3f6fe494ad9795b8939a369e8ae78999ebb30b4f55e",
      "status_tag": "NEGATIVE_RESULT",
      "power_basis": "N/A",
      "note": "Static Amdahl roofline audit of thu-ml/SageAttention@eed55af (INT8 QK + FP16 PV) on sm_75 caps at 1.29x kernel / 1.05x-1.14x LLM prefill; Unmeasured / Not Instrumented (no port built). VERDICT: NO-GO."
    },
    "vllm_47549_t4": {
      "source": "boylenet-turing/benchmarks/receipts/vllm_47549_t4_receipt.json",
      "sha256": "5058ed595807f2d0de7a1281af83c4c784483b111140245f13f721df67e90416",
      "status_tag": "NEGATIVE_RESULT",
      "power_basis": "NVML",
      "note": "vLLM #47549 on physical T4: FP8 E4M3FN decode latency is 2.78x-5.41x slower than FP16."
    }
  },
  "targets": [
    {
      "id": "single_t4",
      "label": "Single T4",
      "architecture": "Tesla T4 (sm_75, PCIe, 14.7413 GiB)",
      "isa_family": "sm_75",
      "vram_gib": 14.7413,
      "free_vram_guard_mib": 11638.2,
      "power_provenance": "nvml_board_w",
      "power_basis_label": "NVML board sensor (1.25x modeled provisional PSU multiplier; NOT calibrated AC wall meter)",
      "idle_power_w": 10.98,
      "avg_power_w": 58.73,
      "peak_power_w": 64.77,
      "peak_temp_c": 83.0,
      "thermal_note": "T4 peaks at 83.0 C (P1-A C=8) / 84.0 C (P0-A) with SwPowerCap & SwThermalSlowdown events disclosed.",
      "primary_receipt_id": "p1a_fa_turing_serve_t4",
      "power_receipt_id": "p1a_fa_turing_serve_t4",
      "sdpa_math_spill_min_s": 16384,
      "sdpa_math_spill_receipt_id": "p0a_t4_3way",
      "sdpa_math_spill_detail": "SDPA backend=MATH; est O(S^2) attn buffers 24576.0 MiB > 85% free VRAM 11638.2 MiB",
      "capabilities": [
        "llm_decode",
        "llm_prefill_disagg"
      ],
      "serving_c_points": {
        "1": {
          "out_tok_s": 38.4,
          "dec_tok_s": 40.9,
          "pf_tok_s": 4042.6,
          "avg_power_w": 57.88,
          "peak_power_w": 62.7,
          "peak_temp_c": 78.0
        },
        "2": {
          "out_tok_s": 69.6,
          "dec_tok_s": 79.6,
          "pf_tok_s": 3992.1,
          "avg_power_w": 56.4,
          "peak_power_w": 62.19,
          "peak_temp_c": 79.0
        },
        "4": {
          "out_tok_s": 108.8,
          "dec_tok_s": 141.1,
          "pf_tok_s": 3603.3,
          "avg_power_w": 54.72,
          "peak_power_w": 61.86,
          "peak_temp_c": 80.0
        },
        "8": {
          "out_tok_s": 163.0,
          "dec_tok_s": 269.2,
          "pf_tok_s": 3229.1,
          "avg_power_w": 58.73,
          "peak_power_w": 64.77,
          "peak_temp_c": 83.0
        }
      },
      "prefill_s_points": {
        "2048": {
          "tok_s": 4000.2,
          "ms": 511.976,
          "vram_gib": null,
          "receipt_id": "p0a_t4_3way"
        },
        "4096": {
          "tok_s": 3916.4,
          "ms": 1045.867,
          "vram_gib": null,
          "receipt_id": "p0a_t4_3way"
        },
        "8192": {
          "tok_s": 3545.1,
          "ms": 2310.82,
          "vram_gib": 3.6238,
          "receipt_id": "p0a_t4_3way"
        },
        "16384": {
          "tok_s": 2782.9,
          "ms": 5887.343,
          "vram_gib": 4.0341,
          "receipt_id": "p0a_t4_3way"
        }
      },
      "disagg_max_measured_s": 4096,
      "disagg_synthetic_receipt_ids": [
        "dual_t4_gpu_codec_ab",
        "dual_t4_live_matrix"
      ]
    },
    {
      "id": "rtx_2080ti",
      "label": "RTX 2080 Ti",
      "architecture": "NVIDIA GeForce RTX 2080 Ti (sm_75, 10.9996 GiB)",
      "isa_family": "sm_75",
      "vram_gib": 10.9996,
      "free_vram_guard_mib": 6745.0,
      "power_provenance": "nvml_board_w",
      "power_basis_label": "NVML board sensor (1.25x modeled provisional PSU multiplier; NOT calibrated AC wall meter)",
      "idle_power_w": 20.24,
      "avg_power_w": 215.72,
      "peak_power_w": 270.69,
      "peak_temp_c": 57.0,
      "thermal_note": "RTX 2080 Ti peaks at 57.0 C (P1-A C=8) / 54.0 C (P0-A) with SwPowerCap disclosed.",
      "primary_receipt_id": "p1a_fa_turing_serve_2080ti",
      "power_receipt_id": "p1a_fa_turing_serve_2080ti",
      "sdpa_math_spill_min_s": 8192,
      "sdpa_math_spill_receipt_id": "p0a_2080ti_3way",
      "sdpa_math_spill_detail": "SDPA backend=MATH; est O(S^2) attn buffers 6144.0 MiB (S=8192) / 24576.0 MiB (S=16384) > 85% free VRAM 6745.0 MiB",
      "capabilities": [
        "llm_decode"
      ],
      "serving_c_points": {
        "1": {
          "out_tok_s": 86.7,
          "dec_tok_s": 88.9,
          "pf_tok_s": 10701.9,
          "avg_power_w": 210.86,
          "peak_power_w": 242.65,
          "peak_temp_c": 55.0
        },
        "2": {
          "out_tok_s": 162.1,
          "dec_tok_s": 169.8,
          "pf_tok_s": 12264.4,
          "avg_power_w": 193.01,
          "peak_power_w": 198.63,
          "peak_temp_c": 54.0
        },
        "4": {
          "out_tok_s": 305.5,
          "dec_tok_s": 336.6,
          "pf_tok_s": 12292.7,
          "avg_power_w": 205.55,
          "peak_power_w": 245.52,
          "peak_temp_c": 55.0
        },
        "8": {
          "out_tok_s": 541.2,
          "dec_tok_s": 648.4,
          "pf_tok_s": 12600.5,
          "avg_power_w": 215.72,
          "peak_power_w": 270.69,
          "peak_temp_c": 57.0
        }
      },
      "prefill_s_points": {
        "2048": {
          "tok_s": 12489.4,
          "ms": 163.979,
          "vram_gib": null,
          "receipt_id": "p0a_2080ti_3way"
        },
        "4096": {
          "tok_s": 12137.2,
          "ms": 337.474,
          "vram_gib": null,
          "receipt_id": "p0a_2080ti_3way"
        },
        "8192": {
          "tok_s": 10934.9,
          "ms": 749.163,
          "vram_gib": 3.6238,
          "receipt_id": "p0a_2080ti_3way"
        },
        "16384": {
          "tok_s": 9060.3,
          "ms": 1808.336,
          "vram_gib": 4.0341,
          "receipt_id": "p0a_2080ti_3way"
        }
      },
      "disagg_max_measured_s": null,
      "disagg_synthetic_receipt_ids": []
    },
    {
      "id": "arrow_lake_npu_3720",
      "label": "Arrow Lake NPU 3720",
      "architecture": "Intel Core Ultra 5 235T NPU 3720 (8086:ad1d, OpenVINO 2026.4.1)",
      "isa_family": "intel_npu_3720",
      "vram_gib": null,
      "free_vram_guard_mib": null,
      "power_provenance": "rapl_psys_w",
      "power_basis_label": "Intel RAPL psys MSR (1.15x modeled provisional PSU multiplier; NOT calibrated AC wall meter)",
      "idle_power_w": 34.46,
      "avg_power_w": 44.14,
      "peak_power_w": 44.14,
      "peak_temp_c": 45.0,
      "thermal_note": "Solo NPU 3720 ran at 45.0 C peak package temp (RAPL pkg 17.20 W / psys 44.14 W).",
      "primary_receipt_id": "arrow_lake_triad_benchmark",
      "power_receipt_id": "arrow_lake_triad_benchmark",
      "sdpa_math_spill_min_s": null,
      "sdpa_math_spill_receipt_id": null,
      "sdpa_math_spill_detail": null,
      "capabilities": [
        "embeddings"
      ],
      "embed_measured_sent_s": 158.38,
      "embed_max_measured_s": 256,
      "npu_40411_receipt_id": "arrow_lake_npu_40411",
      "disagg_max_measured_s": null,
      "disagg_synthetic_receipt_ids": []
    },
    {
      "id": "arrow_lake_triad_3node",
      "label": "3\u00d7 Arrow Lake Triad",
      "architecture": "3x Intel Core Ultra 5 235T (CPU+NPU+Arc Vulkan 1.4, NTP-synced)",
      "isa_family": "arrow_lake_triad",
      "vram_gib": 22.6,
      "free_vram_guard_mib": 20787.2,
      "power_provenance": "rapl_psys_w",
      "power_basis_label": "Combined 3-node Intel RAPL psys MSR (1.15x modeled provisional PSU multiplier; NOT calibrated AC wall meter)",
      "idle_power_w": 95.22,
      "avg_power_w": 313.65,
      "peak_power_w": 313.65,
      "peak_temp_c": 64.0,
      "thermal_note": "Single-node full Triad ref peaked at 64.0 C (Arc contends 22.05->12.29 tok/s); 3-node combined RAPL pkg 175.18 W / psys 313.65 W.",
      "primary_receipt_id": "triad_3node_scaling",
      "power_receipt_id": "triad_3node_scaling",
      "sdpa_math_spill_min_s": null,
      "sdpa_math_spill_receipt_id": null,
      "sdpa_math_spill_detail": null,
      "capabilities": [
        "embeddings",
        "mixed_triad"
      ],
      "embed_measured_sent_s": 709.51,
      "embed_max_measured_s": 256,
      "triad_llm_win_tok_s": 23.9,
      "triad_llm_kernel_tok_s": 32.62,
      "npu_40411_receipt_id": "arrow_lake_npu_40411",
      "disagg_max_measured_s": null,
      "disagg_synthetic_receipt_ids": []
    },
    {
      "id": "broadwell_xeon_avx2",
      "label": "Broadwell Xeon AVX2",
      "architecture": "Intel Xeon E5-2690 v4 (8T NUMA0, brgemm:avx2, oneDNN#347)",
      "isa_family": "x86_avx2_broadwell",
      "vram_gib": null,
      "free_vram_guard_mib": null,
      "power_provenance": "unmeasured",
      "power_basis_label": "Unmeasured / Not Instrumented (no RAPL/IPMI/wall meter in receipt)",
      "idle_power_w": null,
      "avg_power_w": null,
      "peak_power_w": null,
      "peak_temp_c": null,
      "thermal_note": "No thermal or power sensor recorded in broadwell_onednn347_consolidated.json (Unmeasured / Not Instrumented).",
      "primary_receipt_id": "broadwell_onednn347",
      "power_receipt_id": "broadwell_onednn347",
      "sdpa_math_spill_min_s": null,
      "sdpa_math_spill_receipt_id": null,
      "sdpa_math_spill_detail": null,
      "capabilities": [
        "avx2_matmul"
      ],
      "avx2_measured_calls_s": 81.716,
      "avx2_measured_ms": 12.2375,
      "avx2_measured_gflops": 353.17,
      "avx2_speedup_x": 4.7916,
      "avx2_measured_ic": 8192,
      "disagg_max_measured_s": null,
      "disagg_synthetic_receipt_ids": []
    }
  ],
  "empirical_guards": [
    {
      "id": "NO_GO_SAGEATTENTION_SM75",
      "verdict": "BLOCKED",
      "status_tag": "NO-GO",
      "receipt_ids": [
        "sageattention_sm75_nogo"
      ],
      "summary": "SageAttention INT8-QK/FP16-PV on sm_75 caps at 1.29x kernel / 1.05x-1.14x LLM prefill (Amdahl ceiling; no port built \u2014 Unmeasured / Not Instrumented)."
    },
    {
      "id": "REGRESSION_EXLLAMAV3_GT_M128",
      "verdict": "BLOCKED",
      "status_tag": "REGRESSION_CONFIRMED",
      "receipt_ids": [
        "p0c_2080ti_crossover",
        "p0c_t4_crossover"
      ],
      "summary": "ExLlamaV3 hgemm_f16acc loses to cuBLAS at M > 128 (RTX 2080 Ti: 0/44 wins, worst 0.458x; T4: 71/72 lose, worst 0.305x)."
    },
    {
      "id": "NO_GO_K4V4_QUALITY",
      "verdict": "BLOCKED",
      "status_tag": "REGRESSION_CONFIRMED",
      "receipt_ids": [
        "p1b_kv_codec_ppl_2080ti",
        "fabric_v21_2080ti_quality_and_codec",
        "dual_t4_gpu_codec_ab"
      ],
      "summary": "K4V4 degrades PPL +14.97% (ctx=2048) / +16.43% (ctx=3584), coding acc 0.50->0.375, summarization recall 8/8->5/8, reasoning h512=44.14%, greedy S=4096 33/64."
    },
    {
      "id": "NO_GO_OPENVINO_40411_DYNAMIC_BATCH",
      "verdict": "BLOCKED",
      "status_tag": "REGRESSION_CONFIRMED",
      "receipt_ids": [
        "arrow_lake_npu_40411"
      ],
      "summary": "OpenVINO #40411 corrupts Arrow Lake NPU 3720 outputs for batch > 1 (batch=2 cos_min=0.320548, batch=6 cos_min=0.347523 vs batch=1 PASS 0.999996)."
    },
    {
      "id": "SYNTHETIC_ONLY_PENDING_V21",
      "verdict": "DEFER",
      "status_tag": "SYNTHETIC_TRANSPORT",
      "receipt_ids": [
        "dual_t4_gpu_codec_ab",
        "dual_t4_live_matrix"
      ],
      "summary": "Fabric v2.0 Dual-T4 disaggregation is a 10GbE TCP synthetic surrogate (roce_status=BLOCKED_TOPOLOGY_AND_STUB); load --fabric-v21-operating-regions JSON for real crossover."
    },
    {
      "id": "WARN_FP8_E4M3FN_SM75_SLOWER",
      "verdict": "WARN",
      "status_tag": "NEGATIVE_RESULT",
      "receipt_ids": [
        "vllm_47549_t4"
      ],
      "summary": "vLLM #47549: FP8 E4M3FN is 2.78x-5.41x slower than FP16 on physical T4; keep FP16/K8V4 on sm_75."
    }
  ]
};

globalThis.BOYLENET_DISPATCH_PRESETS = [
  {
    "id": "decode_t4_low_power",
    "title": "LLM Decode C=8 (120 W Budget)",
    "short_label": "Low-Power T4",
    "expected_status": "SELECTED",
    "expected_target_id": "single_t4",
    "spec": {
      "task_type": "llm_decode",
      "context_len": 512,
      "gen_len": 64,
      "concurrency": 8,
      "quality_floor": "fp16_strict",
      "max_power_w": 120.0,
      "circuit": "15A",
      "existing_circuit_load_w": 0.0,
      "attention_backend": "auto",
      "embedding_batch_size": 1,
      "gemm_m": null,
      "prefer_low_power": false,
      "strict_measured_only": true
    }
  },
  {
    "id": "decode_2080ti_peak",
    "title": "LLM Decode C=8 (Peak Throughput)",
    "short_label": "Peak 2080 Ti",
    "expected_status": "SELECTED",
    "expected_target_id": "rtx_2080ti",
    "spec": {
      "task_type": "llm_decode",
      "context_len": 512,
      "gen_len": 128,
      "concurrency": 8,
      "quality_floor": "fp16_strict",
      "max_power_w": null,
      "circuit": "20A",
      "existing_circuit_load_w": 0.0,
      "attention_backend": "auto",
      "embedding_batch_size": 1,
      "gemm_m": null,
      "prefer_low_power": false,
      "strict_measured_only": true
    }
  },
  {
    "id": "decode_k8v4_validated",
    "title": "LLM Decode K8V4 Validated Codec",
    "short_label": "K8V4 OK",
    "expected_status": "SELECTED",
    "expected_target_id": "rtx_2080ti",
    "spec": {
      "task_type": "llm_decode",
      "context_len": 512,
      "gen_len": 128,
      "concurrency": 8,
      "quality_floor": "k8v4_validated",
      "max_power_w": null,
      "circuit": "20A",
      "existing_circuit_load_w": 0.0,
      "attention_backend": "auto",
      "embedding_batch_size": 1,
      "gemm_m": null,
      "prefer_low_power": false,
      "strict_measured_only": true
    }
  },
  {
    "id": "decode_k4v4_blocked",
    "title": "K4V4 Experimental Quality Block",
    "short_label": "K4V4 Fail",
    "expected_status": "BLOCKED",
    "expected_target_id": null,
    "spec": {
      "task_type": "llm_decode",
      "context_len": 2048,
      "gen_len": 128,
      "concurrency": 1,
      "quality_floor": "k4v4_experimental",
      "max_power_w": null,
      "circuit": null,
      "existing_circuit_load_w": 0.0,
      "attention_backend": "auto",
      "embedding_batch_size": 1,
      "gemm_m": null,
      "prefer_low_power": false,
      "strict_measured_only": true
    }
  },
  {
    "id": "decode_sage_nogo",
    "title": "SageAttention sm_75 NO-GO Guard",
    "short_label": "Sage NO-GO",
    "expected_status": "BLOCKED",
    "expected_target_id": null,
    "spec": {
      "task_type": "llm_decode",
      "context_len": 4096,
      "gen_len": 64,
      "concurrency": 1,
      "quality_floor": "fp16_strict",
      "max_power_w": null,
      "circuit": null,
      "existing_circuit_load_w": 0.0,
      "attention_backend": "sage_int8_sm75",
      "embedding_batch_size": 1,
      "gemm_m": null,
      "prefer_low_power": false,
      "strict_measured_only": true
    }
  },
  {
    "id": "decode_exl3_m256_regression",
    "title": "ExLlamaV3 M=256 cuBLAS Regression",
    "short_label": "EXL3 M>128",
    "expected_status": "BLOCKED",
    "expected_target_id": null,
    "spec": {
      "task_type": "llm_decode",
      "context_len": 512,
      "gen_len": 64,
      "concurrency": 1,
      "quality_floor": "fp16_strict",
      "max_power_w": null,
      "circuit": null,
      "existing_circuit_load_w": 0.0,
      "attention_backend": "exl3_hgemm_gt128",
      "embedding_batch_size": 1,
      "gemm_m": 256,
      "prefer_low_power": false,
      "strict_measured_only": true
    }
  },
  {
    "id": "prefill_16k_sdpa_math_spill",
    "title": "16K Context SDPA MATH VRAM Spill",
    "short_label": "16K Spill",
    "expected_status": "BLOCKED",
    "expected_target_id": null,
    "spec": {
      "task_type": "llm_decode",
      "context_len": 16384,
      "gen_len": 0,
      "concurrency": 1,
      "quality_floor": "fp16_strict",
      "max_power_w": null,
      "circuit": null,
      "existing_circuit_load_w": 0.0,
      "attention_backend": "sdpa_math",
      "embedding_batch_size": 1,
      "gemm_m": null,
      "prefer_low_power": false,
      "strict_measured_only": true
    }
  },
  {
    "id": "prefill_16k_fa_turing_t4",
    "title": "16K Context FA-Turing (120 W Cap)",
    "short_label": "16K FA-T4",
    "expected_status": "SELECTED",
    "expected_target_id": "single_t4",
    "spec": {
      "task_type": "llm_decode",
      "context_len": 16384,
      "gen_len": 0,
      "concurrency": 1,
      "quality_floor": "fp16_strict",
      "max_power_w": 120.0,
      "circuit": null,
      "existing_circuit_load_w": 0.0,
      "attention_backend": "fa_turing",
      "embedding_batch_size": 1,
      "gemm_m": null,
      "prefer_low_power": false,
      "strict_measured_only": true
    }
  },
  {
    "id": "disagg_prefill_v20_synthetic",
    "title": "Disagg Prefill (Fabric v2.0 Pending V2.1)",
    "short_label": "Fabric v2.0",
    "expected_status": "DEFER",
    "expected_target_id": null,
    "spec": {
      "task_type": "llm_prefill_disagg",
      "context_len": 4096,
      "gen_len": 64,
      "concurrency": 1,
      "quality_floor": "k8v4_validated",
      "max_power_w": null,
      "circuit": null,
      "existing_circuit_load_w": 0.0,
      "attention_backend": "auto",
      "embedding_batch_size": 1,
      "gemm_m": null,
      "prefer_low_power": false,
      "strict_measured_only": true
    }
  },
  {
    "id": "embeddings_npu_b1",
    "title": "Embeddings MiniLM (Low-Power NPU b=1)",
    "short_label": "NPU b=1",
    "expected_status": "SELECTED",
    "expected_target_id": "arrow_lake_npu_3720",
    "spec": {
      "task_type": "embeddings",
      "context_len": 256,
      "gen_len": 0,
      "concurrency": 4,
      "quality_floor": "fp16_strict",
      "max_power_w": null,
      "circuit": null,
      "existing_circuit_load_w": 0.0,
      "attention_backend": "auto",
      "embedding_batch_size": 1,
      "gemm_m": null,
      "prefer_low_power": true,
      "strict_measured_only": true
    }
  },
  {
    "id": "embeddings_npu_b6_40411_blocked",
    "title": "Embeddings NPU b=6 (OpenVINO #40411)",
    "short_label": "NPU #40411",
    "expected_status": "BLOCKED",
    "expected_target_id": null,
    "spec": {
      "task_type": "embeddings",
      "context_len": 256,
      "gen_len": 0,
      "concurrency": 4,
      "quality_floor": "fp16_strict",
      "max_power_w": null,
      "circuit": null,
      "existing_circuit_load_w": 0.0,
      "attention_backend": "auto",
      "embedding_batch_size": 6,
      "gemm_m": null,
      "prefer_low_power": false,
      "strict_measured_only": true
    }
  },
  {
    "id": "mixed_triad_3node",
    "title": "3-Node Mixed Triad (Embed + Arc LLM)",
    "short_label": "3x Triad",
    "expected_status": "SELECTED",
    "expected_target_id": "arrow_lake_triad_3node",
    "spec": {
      "task_type": "mixed_triad",
      "context_len": 256,
      "gen_len": 256,
      "concurrency": 3,
      "quality_floor": "fp16_strict",
      "max_power_w": null,
      "circuit": "15A",
      "existing_circuit_load_w": 0.0,
      "attention_backend": "auto",
      "embedding_batch_size": 1,
      "gemm_m": null,
      "prefer_low_power": false,
      "strict_measured_only": true
    }
  },
  {
    "id": "avx2_matmul_broadwell",
    "title": "Broadwell AVX2 oneDNN#347 ic8192",
    "short_label": "Broadwell",
    "expected_status": "SELECTED",
    "expected_target_id": "broadwell_xeon_avx2",
    "spec": {
      "task_type": "avx2_matmul",
      "context_len": 8192,
      "gen_len": 0,
      "concurrency": 1,
      "quality_floor": "fp16_strict",
      "max_power_w": null,
      "circuit": null,
      "existing_circuit_load_w": 0.0,
      "attention_backend": "auto",
      "embedding_batch_size": 1,
      "gemm_m": null,
      "prefer_low_power": false,
      "strict_measured_only": true
    }
  },
  {
    "id": "nec_15a_circuit_deny",
    "title": "NEC 15A Branch Limit DENY (1,380 W Base)",
    "short_label": "15A DENY",
    "expected_status": "BLOCKED",
    "expected_target_id": null,
    "spec": {
      "task_type": "llm_decode",
      "context_len": 512,
      "gen_len": 128,
      "concurrency": 8,
      "quality_floor": "fp16_strict",
      "max_power_w": null,
      "circuit": "15A",
      "existing_circuit_load_w": 1380.0,
      "attention_backend": "auto",
      "embedding_batch_size": 1,
      "gemm_m": null,
      "prefer_low_power": false,
      "strict_measured_only": true
    }
  },
  {
    "id": "nec_15a_circuit_defer",
    "title": "NEC 15A Branch Warn DEFER (1,280 W Base)",
    "short_label": "15A DEFER",
    "expected_status": "DEFER",
    "expected_target_id": null,
    "spec": {
      "task_type": "llm_decode",
      "context_len": 512,
      "gen_len": 64,
      "concurrency": 8,
      "quality_floor": "fp16_strict",
      "max_power_w": null,
      "circuit": "15A",
      "existing_circuit_load_w": 1280.0,
      "attention_backend": "auto",
      "embedding_batch_size": 1,
      "gemm_m": null,
      "prefer_low_power": false,
      "strict_measured_only": true
    }
  },
  {
    "id": "unmeasured_32k_context",
    "title": "32K Context (Unmeasured Control)",
    "short_label": "32K Unmeas.",
    "expected_status": "UNMEASURED",
    "expected_target_id": null,
    "spec": {
      "task_type": "llm_decode",
      "context_len": 32768,
      "gen_len": 128,
      "concurrency": 1,
      "quality_floor": "fp16_strict",
      "max_power_w": null,
      "circuit": null,
      "existing_circuit_load_w": 0.0,
      "attention_backend": "auto",
      "embedding_batch_size": 1,
      "gemm_m": null,
      "prefer_low_power": false,
      "strict_measured_only": true
    }
  }
];
