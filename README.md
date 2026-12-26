# Boylenet Labs

**Live Site:** [https://boylenet-labs.github.io/](https://boylenet-labs.github.io/)

> *"How much useful computation can we extract from hardware people already own?"*

Static research website and Interactive Benchmark Explorer for **Boylenet Labs** — independent systems research exploring AI inference, heterogeneous computing, high-speed networking, and energy efficiency on real hardware.

## Highlights

- **Single Authoritative Catalog:** `data/validated_catalog.json` (590 validated entries across 34 source datasets, strict RFC 8259 finite JSON, binary GiB/MiB accounting, explicit RAPL vs NVML vs wall-meter labeling).
- **Honest Negative & Inconclusive Results:** 73 non-positive outcomes (48 negative, 3 VRAM-guard skipped, 22 inconclusive) preserved and visible by default.
- **12-Field Clickable Traceability:** Shared Evidence Drawer (`assets/evidence-drawer.js`) on both the site and the Interactive Benchmark Explorer links every published figure and chart point to raw field paths, SHA-256 digests, pinned immutable commits, individual trials, uncertainty status, limitations, and BibTeX export.
- **Strictly Comparable Charts:** Explorer plots only homogeneous workloads side-by-side and pauses charts honestly when heterogeneous search results are selected.
- **Zero Backend · Zero Telemetry · Zero External CDNs.**

## V2.7 Public Open-Source Releases (2026-12-26)

- **[`Boylenet-Labs/silicon-research`](https://github.com/Boylenet-Labs/silicon-research) (All `20/20` Bundles Merged, Apache-2.0):** Bridges [`#8` Bundle 14 (`E42`)](https://github.com/Boylenet-Labs/silicon-research/pull/8) (`1M` 1-bit `36 B/kv`, live 32L `13,973.0 MiB` nvidia-smi / `14,420.2 MiB` NVML), [`#9` Bundle 15 (`E43+E43b`)](https://github.com/Boylenet-Labs/silicon-research/pull/9) (`Qwen2.5-1.5B-Instruct`), and [`#10` Bundle 16 (`E44–E46`)](https://github.com/Boylenet-Labs/silicon-research/pull/10) (4-LLM factorial incl. `D=64` 1-bit collapse), and adds [`#11` Bundle 17 (`E47`)](https://github.com/Boylenet-Labs/silicon-research/pull/11) (compiled `sm_75` `K3V2` `84 B/kv`, `50/50` PTXAS + `40/40` runtime zero spills, `16/16` ABBA median wins (clock-confounded `+36.78` to `+163.31 MHz` on `13/16` cells; `13/16` mean-wall wins vs `K2V3`), `3.72×`/`4.37×` lower KL on 480 `Qwen2.5-1.5B` heads; Suite 2b `85 °C` throttle disclosed), [`#12` Bundle 18 (`E48+E49+E49b`)](https://github.com/Boylenet-Labs/silicon-research/pull/12) (`sigma_perp` law `97.50%–99.79%`, `111.15×–111.60×` norm-std collapse vs `alpha75`, `uip_det` falsified, full-`N=60` H4 `48/60` vs `50/60`), [`#13` Bundle 19 (`E50`)](https://github.com/Boylenet-Labs/silicon-research/pull/13) (compiled `sm_75` `s_cn` 1-bit `1M`, `19/19` zero spills, `-104` SASS insns, `RCP 2→0`, live 32L `13,880.19 MiB` NVML, 4K PPL `-9.11`/`-3.61` `8/8` each), and [`#14` Bundle 20 (`E51+E52`)](https://github.com/Boylenet-Labs/silicon-research/pull/14) (zero-cal `sigma_perp` hetero NIAH `44/48` vs `37/48` & `V1→V2` closes `41.24%` NLL / `46.15%` NIAH gap; `768K` live 32L `13,878.19`/`14,638.19 MiB` NVML; 4K real-LLM eval only (not 768K task accuracy); honest PPL & `512K` latency falsifications vs `uniform_k2v2`). Synthetic 32L runs exclude `2,004 MiB` untied FP16 embeddings (NVML board sensors only, `0.0 W` fleet watt credit).
- **[`Boylenet-Labs/grid#6`](https://github.com/Boylenet-Labs/grid/pull/6) (Apache-2.0):** Pure-stdlib, zero-assert, strictly simulation-only `grid rapl-envelope` PL1/PL2 transient-surge auditor & exact 2-level nested KKT circuit-headroom co-optimizer (`HostRaplSpec`, `UNKNOWN` on uninstrumented UPS banks, immutable `simulation_only=True`, `475/475` tests normal & `-B -O`, `mypy --strict` across 10 files, zero sysfs/MSR/RAPL/UPS/BMC writes).
- **[`Boylenet-Labs/publications`](https://github.com/Boylenet-Labs/publications) (5 Articles):** Added [`04-turing-512k-unbiased-kv`](https://github.com/Boylenet-Labs/publications/blob/main/articles/04-turing-512k-unbiased-kv/ARTICLE.md) (8 receipts: `E36`–`E41`, `E43`, `E43b`) and [`05-single-l2-norm-1bit-1m-kv`](https://github.com/Boylenet-Labs/publications/blob/main/articles/05-single-l2-norm-1bit-1m-kv/README.md) (11 receipts: `E42`–`E50`).
- **Sibling Merged PRs:** [`turing#12`](https://github.com/Boylenet-Labs/turing/pull/12) (`K3V2` `84 B/kv` Rust packer) & [`turing#13`](https://github.com/Boylenet-Labs/turing/pull/13) (`sigma_perp` hetero allocator & `K1V2-s_cn` `52 B/kv`), [`bench#6`](https://github.com/Boylenet-Labs/bench/pull/6) (`abba-audit`), [`fabric#3`](https://github.com/Boylenet-Labs/fabric/pull/3) (V2.1, merged `2026-12-21`) & [`fabric#7`](https://github.com/Boylenet-Labs/fabric/pull/7) (`MAGKV02` sub-3-bit), [`atlas#5`](https://github.com/Boylenet-Labs/atlas/pull/5) (thermal-power envelope), [`flight-recorder#5`](https://github.com/Boylenet-Labs/flight-recorder/pull/5), and [`boylenet-ecosystem#3`](https://github.com/Boylenet-Labs/boylenet-ecosystem/pull/3).

## V2.6 Public Open-Source Releases (2026-12-25)

- **[`Boylenet-Labs/silicon-research`](https://github.com/Boylenet-Labs/silicon-research) (Bundles `01–13`, Apache-2.0):** Self-contained, OPSEC-scrubbed SM75 Tesla T4 & systems reproducibility bundles with pure-stdlib offline validators — including `E39` (`128K` SignFWHT128 `K8V4` `9.540 GiB` / `K4V4` `7.602 GiB` projected 32L, `K4V4` `23.1–200.5 tok/s` projected 32L (1 layer × 32)), `E40` (`256K` `K4V6` `4+2` `lop3.b32` near-lossless `cos >= 0.998`, live 32L synthetic-residency `14.71 tok/s` `M=1` / `124.91 tok/s` `M=16`), and [`E41` (Bundle 13)](https://github.com/Boylenet-Labs/silicon-research/pull/7) (`512K` sub-3-bit unbiased-IP `K2V3`/`K2V2`: single-stream `M=1` `8.57`/`9.51 tok/s` projected 32L (1 layer × 32, without RoPE or KV append) [`9.35`/`10.20 tok/s` live 32L synthetic-residency], `M=16` shared-prefix/speculative verification `65.60`/`68.21 tok/s` projected 32L (1 layer × 32) [`72.49`/`79.84 tok/s` live 32L synthetic-residency], NVML `14,786.2`/`12,746.2 MiB` vs `15,360 MiB` total / `15,095.1 MiB` usable ECC VRAM, with explicit synthetic-residency `run_32l` and excluded `2,004 MiB` untied FP16 `embed_tokens` + `lm_head` disclosures).
- **[`Boylenet-Labs/turing#11`](https://github.com/Boylenet-Labs/turing/pull/11) (Apache-2.0):** Merged `sm75_unbiased_kv_codec` (SignFWHT128) and `32K–1M` Tesla T4 residency planner (`15,095.1 MiB` usable / `15,360 MiB` NVML total, explicit `2,004 MiB` FP16 embedding accounting, prior-art citations, `177/177` `-O`-safe tests).
- **[`Boylenet-Labs/bench#5`](https://github.com/Boylenet-Labs/bench/pull/5) (Apache-2.0):** Merged pure-stdlib `boylenet-bench llm-eval` paired-stats & byte-iso gate (`wilson_ci`, log-space `mcnemar_exact`, seeded `paired_bootstrap_ci`, fail-closed `evaluate_byte_iso_arms`).
- **[`Boylenet-Labs/grid#5`](https://github.com/Boylenet-Labs/grid/pull/5) (Apache-2.0):** Merged pure-stdlib, simulation-only multi-UPS surge & Peukert runtime rebalancer (`grid rebalance`, voltage-sag NEC 80% ceilings, polling-lag surge margins, redundant-PSU anti-affinity, zero I/O or network calls).
- **Five Newly Published Pure-Stdlib Repositories:** [`boylenet-ecosystem`](https://github.com/Boylenet-Labs/boylenet-ecosystem) (MIT contracts & JCS receipts), [`flight-recorder`](https://github.com/Boylenet-Labs/flight-recorder) (Apache-2.0 causal telemetry timeline & zero-network HTML replay), [`frontier-50`](https://github.com/Boylenet-Labs/frontier-50) (Apache-2.0 50 deterministic `OFFLINE_ANALYTICAL`/`SIMULATION_ONLY` modules with RFC 6962 Merkle proofs), [`showcase-kit`](https://github.com/Boylenet-Labs/showcase-kit) (Apache-2.0 zero-network showcase, receipt verifier & OPSEC gate), and [`thermal-digital-twin`](https://github.com/Boylenet-Labs/thermal-digital-twin) (Apache-2.0 offline 2-node RC thermal digital twin with immutable `85.0 °C` ceiling).

## Pages

- [Home](https://boylenet-labs.github.io/)
- [Research Highlights](https://boylenet-labs.github.io/highlights.html)
- [Releases & Changelog](https://boylenet-labs.github.io/changelog.html)
- [Interactive Benchmark Explorer](https://boylenet-labs.github.io/explorer/)
- [Research Integrity & Methodology](https://boylenet-labs.github.io/methodology.html)
- [Hardware Testbed Inventory](https://boylenet-labs.github.io/hardware.html)
- [Upstream Contributions Tracker](https://boylenet-labs.github.io/upstream.html)
- [About](https://boylenet-labs.github.io/about.html)
- Projects: [triad](https://boylenet-labs.github.io/projects/triad.html) · [fabric](https://boylenet-labs.github.io/projects/fabric.html) · [turing](https://boylenet-labs.github.io/projects/turing.html) · [usbc-net](https://boylenet-labs.github.io/projects/usbc-net.html) · [multipath](https://boylenet-labs.github.io/projects/multipath.html) · [security-showcase](https://boylenet-labs.github.io/projects/security-showcase.html)

## License

Site assets, catalog tooling, and documentation are licensed under the Apache License 2.0 (`LICENSE`). Per-repository licenses apply to linked Boylenet Labs projects (Apache-2.0 · GPL-2.0-only · MIT).
