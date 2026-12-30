# Boylenet Labs

**Live Site:** [https://boylenet-labs.github.io/](https://boylenet-labs.github.io/) · **Engineering Portfolio:** [https://boylenet-labs.github.io/portfolio.html](https://boylenet-labs.github.io/portfolio.html)

> *"How much useful computation can we extract from hardware people already own?"*

Static research website, engineering portfolio, and Interactive Benchmark Explorer for **Boylenet Labs** — independent systems research exploring AI inference, heterogeneous computing, high-speed networking, security controls, and energy efficiency on real hardware.

Matthew Boyle directs the research, reviews the work, and is responsible for the results. AI tools assist with implementation, testing, and documentation.

## Highlights

- **Single Authoritative Catalog:** `data/validated_catalog.json` (590 validated entries across 34 source datasets, strict RFC 8259 finite JSON, binary GiB/MiB accounting, explicit RAPL vs NVML vs wall-meter labeling).
- **Engineering Portfolio (`portfolio.html`):** Live résumé and architecture summary (merged via [PR #9](https://github.com/Boylenet-Labs/Boylenet-Labs.github.io/pull/9)) linking measured outcomes across networking, AI inference, infrastructure, and security with print-ready styling (`assets/portfolio.css`).
- **Site Quality & Sanitization CI Gate:** [`scripts/validate_site.py`](scripts/validate_site.py) and [`.github/workflows/site-quality.yml`](.github/workflows/site-quality.yml) (merged via [PR #10](https://github.com/Boylenet-Labs/Boylenet-Labs.github.io/pull/10)) validate CSP equality, internal links, accessibility attributes, viewport tags, print stylesheets, image/SVG metadata hygiene, generic public sanitization rules, and git diff/history hygiene on every push and pull request.
- **Preserved Negative & Inconclusive Results:** 73 non-positive outcomes (48 negative, 3 VRAM-guard skipped, 22 inconclusive) remain visible by default.
- **12-Field Clickable Traceability:** Shared Evidence Drawer (`assets/evidence-drawer.js`) connects published figures and chart points to raw field paths, SHA-256 digests, pinned immutable commits, individual trials, uncertainty status, limitations, and BibTeX export.
- **Strictly Comparable Charts:** Explorer plots only homogeneous workloads side-by-side and pauses charts when heterogeneous search results are selected.
- **Zero Backend · Zero Telemetry · Zero External CDNs.**

## Public Organization Repositories (18 Total, as of 2026-12-29)

All 18 public repositories under [`Boylenet-Labs`](https://github.com/Boylenet-Labs) total **123 merged internal pull requests**. None has a minted Zenodo DOI yet (`DOI pending`). Three repositories (`boylenet-ecosystem`, `frontier-50`, and `silicon-research`) include test files on disk but do not yet run a pytest workflow in GitHub Actions; `publications` CI currently verifies Articles 01–04 only.

| Repository | License | Release / Metadata | Pillar & Summary | CI & Verification Status (2026-12-29) |
|---|---|---|---|---|
| [`.github`](https://github.com/Boylenet-Labs/.github) | Apache-2.0 | Unreleased | Org profile, benchmark methodology, and AI-assisted development policy | 0 unit tests; [`benchmark-verify` 51858727276](https://github.com/Boylenet-Labs/.github/actions/runs/51858727276) passed |
| [`Boylenet-Labs.github.io`](https://github.com/Boylenet-Labs/Boylenet-Labs.github.io) | Apache-2.0 | Unreleased | Static site, `portfolio.html`, Interactive Benchmark Explorer, and CI validator | [`refresh-contributions` 52607882899](https://github.com/Boylenet-Labs/Boylenet-Labs.github.io/actions/runs/52607882899) (11 unittest passed) + `site-quality.yml` |
| [`atlas`](https://github.com/Boylenet-Labs/atlas) | Apache-2.0 | [`v0.1.0`](https://github.com/Boylenet-Labs/atlas/releases/tag/v0.1.0) | Hardware capability, topology, and virtualization-masking profiler (5-tier SHA-256 fingerprinting) | [`CI` 51874272920](https://github.com/Boylenet-Labs/atlas/actions/runs/51874272920): 227 passed (Py 3.12/3.13); `CITATION.cff` only |
| [`bench`](https://github.com/Boylenet-Labs/bench) | Apache-2.0 | [`v0.1.0`](https://github.com/Boylenet-Labs/bench/releases/tag/v0.1.0) | Strict RFC 8259 receipt validation, paired non-parametric stats, `llm-eval`, and `abba-audit` | [`CI` 51875074838](https://github.com/Boylenet-Labs/bench/actions/runs/51875074838): 286 passed (Py 3.12/3.13); `CITATION.cff` only |
| [`boylenet-ecosystem`](https://github.com/Boylenet-Labs/boylenet-ecosystem) | MIT | `0.1.0` (no tag) | Pure-stdlib v1 contracts, strict JCS receipts, and simulation-only safety firewall | No pytest CI workflow (9 test files on disk; CodeQL only); synthetic fixtures |
| [`fabric`](https://github.com/Boylenet-Labs/fabric) | Apache-2.0 | [`v1.0.0`](https://github.com/Boylenet-Labs/fabric/releases/tag/v1.0.0) (metadata `0.1.0`) | Disaggregated LLM serving with Triton `sm_75` KV codecs and checksummed `MAGKV02` chunks | [`CI` 51862755342](https://github.com/Boylenet-Labs/fabric/actions/runs/51862755342): 200 passed, 29 skipped; 32/32 codec checks (FP16 byte-exact, compressed within tolerances) |
| [`flight-recorder`](https://github.com/Boylenet-Labs/flight-recorder) | Apache-2.0 | `0.1.0` (no tag) | Offline causal telemetry timeline reconstructor, anomaly detector, and HTML replay | [`CI` 51880122956](https://github.com/Boylenet-Labs/flight-recorder/actions/runs/51880122956): 172 passed (Py 3.12/3.13) |
| [`frontier-50`](https://github.com/Boylenet-Labs/frontier-50) | Apache-2.0 | `0.1.0` (no tag) | 50 deterministic offline analytical and simulation-only modules with Merkle proofs | No pytest CI workflow (9 test files on disk; CodeQL only); simulation only |
| [`grid`](https://github.com/Boylenet-Labs/grid) | Apache-2.0 | [`v0.1.0`](https://github.com/Boylenet-Labs/grid/releases/tag/v0.1.0) | Simulation-only NEC 80% branch-circuit, multi-UPS, and RAPL PL1/PL2 surge solver | [`CI` 51895335669](https://github.com/Boylenet-Labs/grid/actions/runs/51895335669): 521 passed (Py 3.12/3.13); simulation only |
| [`multipath`](https://github.com/Boylenet-Labs/multipath) | GPL-2.0-only | [`v1.0.0`](https://github.com/Boylenet-Labs/multipath/releases/tag/v1.0.0) | Asymmetric USB-C + Ethernet `usbc_blest` MPTCP scheduler, eBPF upgrader, and FRR templates | [`CI` 51803623538](https://github.com/Boylenet-Labs/multipath/actions/runs/51803623538): 254 passed + compile checks; DOI pending |
| [`publications`](https://github.com/Boylenet-Labs/publications) | Apache-2.0 (Art. 02 GPL-2.0-only) | [`v1.0.0`](https://github.com/Boylenet-Labs/publications/releases/tag/v1.0.0) (Art. 01 `1.0.0-draft`) | Five reproducible research articles with SHA-256 manifests and claim verifiers | [`CI` 51873696078](https://github.com/Boylenet-Labs/publications/actions/runs/51873696078): 29 passed, 4 skipped (Articles 01–04 only; Art. 05 not in CI); DOI pending |
| [`security-showcase`](https://github.com/Boylenet-Labs/security-showcase) | MIT | [`v1.0.1`](https://github.com/Boylenet-Labs/security-showcase/releases/tag/v1.0.1) | Linear-time DLP redactor, AppArmor/bubblewrap auditor, CI provenance gates, worked-example assurance case, and xHCI DbC RCA | Release `v1.0.1`; latest verified `main` (`17b94ed040`): [`CI` 52633587233](https://github.com/Boylenet-Labs/security-showcase/actions/runs/52633587233) passed 592 synthetic tests (`apparmor_parser` syntax verified), separate [`verify-benchmarks` 52633587100](https://github.com/Boylenet-Labs/security-showcase/actions/runs/52633587100) reported `opsec=57 yaml=6 errors=0`; DOI pending |
| [`showcase-kit`](https://github.com/Boylenet-Labs/showcase-kit) | Apache-2.0 | `0.2.0` (no tag) | Offline ecosystem showcase, SVG diagram, schema walkthrough, and leak-check gate | [`CI` 51813816557](https://github.com/Boylenet-Labs/showcase-kit/actions/runs/51813816557): 180 passed (Py 3.12/3.13); synthetic fixtures |
| [`silicon-research`](https://github.com/Boylenet-Labs/silicon-research) | Apache-2.0 | Unreleased | 20/20 merged SM75 Tesla T4 and systems reproducibility bundles (incl. disconfirmed Bundle 04) | No pytest CI workflow (15 test files on disk; CodeQL only) |
| [`thermal-digital-twin`](https://github.com/Boylenet-Labs/thermal-digital-twin) | Apache-2.0 | `0.1.0` (no tag) | Offline 2-node RC thermal digital twin (8-fold LONO CV, 85.0 °C trip threshold; observed peak 90 °C) | [`CI` 51866402334](https://github.com/Boylenet-Labs/thermal-digital-twin/actions/runs/51866402334): 177 passed (Py 3.12/3.13); simulation only |
| [`triad`](https://github.com/Boylenet-Labs/triad) | Apache-2.0 | [`v1.0.0`](https://github.com/Boylenet-Labs/triad/releases/tag/v1.0.0) (`pyproject.toml` `0.1.0`) | Concurrent CPU + Arc Vulkan 1.4 + NPU 3720 harness with wrap-safe RAPL package tracking | [`CI` 51798789113](https://github.com/Boylenet-Labs/triad/actions/runs/51798789113): 40 passed; DOI pending |
| [`turing`](https://github.com/Boylenet-Labs/turing) | Apache-2.0 | [`v1.0.1`](https://github.com/Boylenet-Labs/turing/releases/tag/v1.0.1) (CFF/Zenodo `1.0.0`) | Turing `sm_75` CUDA/Triton kernels, KV codecs, 3-way FA attribution, and 25GbE RoCEv2 studies | [`CI` 51890034656](https://github.com/Boylenet-Labs/turing/actions/runs/51890034656): 11 pytest + 19 Rust cargo tests passed; DOI pending |
| [`usbc-net`](https://github.com/Boylenet-Labs/usbc-net) | GPL-2.0-only (`crc32c_ring_bench.c` MIT) | [`v1.0.0`](https://github.com/Boylenet-Labs/usbc-net/releases/tag/v1.0.0) (`pyproject.toml` `0.1.0`) | In-kernel Linux L3 `net_device` driver over USB-C `xhci_dbc` with v5 CRC32C superframes & XDP | [`CI` 51880627989](https://github.com/Boylenet-Labs/usbc-net/actions/runs/51880627989): 408 passed, 11 skipped; DOI pending |

Separately, external upstream forks under [`mcboyle`](https://github.com/mcboyle) are used only to prepare upstream patches and are not counted among the 18 lab repositories. In upstream Linux kernel work, the `xhci_dbc` transfer-ring stall reported via [Bugzilla #222348](https://bugzilla.kernel.org/show_bug.cgi?id=222348) was fixed by maintainer Mathias Nyman in commit [`07c25043b233`](https://github.com/torvalds/linux/commit/07c25043b233834ee0c407f41875161f4fea1bb6), merged into `torvalds/linux` master on 2026-12-28 via `usb-7.5-rc1` (`8561eff870a7`; not yet in a tagged release as of 2026-12-29).

## Local Verification & CI Gate

The site quality workflow ([`.github/workflows/site-quality.yml`](.github/workflows/site-quality.yml)) runs pure-stdlib Python 3.12 checks via [`scripts/validate_site.py`](scripts/validate_site.py) with SHA-pinned GitHub Actions and read-only permissions:

```bash
# Built-in positive (14) and negative (7) self-test controls
python3 scripts/validate_site.py --self-test

# Unit tests
python3 -m unittest discover -s tests -v

# Full-tree validation (baseline-aware; add --strict to fail on tracked baseline warnings)
python3 scripts/validate_site.py --root . --skip-self-test

# Diff, commit-history, and filename checks against a base commit
python3 scripts/validate_site.py --root . --skip-self-test --check-diff "${BASE_SHA}...HEAD"
```

What `validate_site.py` checks:
- Exact Content-Security-Policy header equality across pages (no trailing semicolon, no inline scripts, styles, or event handlers).
- Broken internal links, `rel="noopener noreferrer"` on `target="_blank"`, `<html lang>`, viewport meta tags, `.skip-link` anchors, and `@media print` stylesheet coverage.
- Metadata hygiene for PNG, JPEG, WebP, and standalone or inline SVG assets, plus no absolute symlinks or forbidden file extensions.
- Generic standards-based public sanitization rules (zero private literals committed to the repository; optional local-only `--local-rules` and `--hmac-denylist` flags are supported for private pre-push verification).

## Recent Public Releases (2026-12-25 to 2026-12-26)

- **[`Boylenet-Labs/silicon-research`](https://github.com/Boylenet-Labs/silicon-research) (20/20 Bundles Merged, Apache-2.0):** Self-contained SM75 Tesla T4 and systems reproducibility bundles from `E39`–`E41` (128K–512K KV codecs) through `E42`–`E52` (PRs [`#8`](https://github.com/Boylenet-Labs/silicon-research/pull/8)–[`#14`](https://github.com/Boylenet-Labs/silicon-research/pull/14)), including preserved disconfirmations (`Bundle 04`, `uip_det`, `D=64` 1-bit collapse, PPL/latency falsifications vs `uniform_k2v2`, and clock-confound disclosures). Synthetic 32-layer residency runs exclude 2,004 MiB untied FP16 embeddings and report NVML board sensors only (not wall-meter watts).
- **[`Boylenet-Labs/grid`](https://github.com/Boylenet-Labs/grid) ([`#5`](https://github.com/Boylenet-Labs/grid/pull/5), [`#6`](https://github.com/Boylenet-Labs/grid/pull/6)):** Simulation-only multi-UPS surge/Peukert rebalancer and RAPL PL1/PL2 transient-surge nested KKT co-optimizer (`521` tests passing in CI as of 2026-12-29; zero live sysfs/MSR/UPS/BMC writes).
- **[`Boylenet-Labs/publications`](https://github.com/Boylenet-Labs/publications) (5 Articles):** Added [`04-turing-512k-unbiased-kv`](https://github.com/Boylenet-Labs/publications/blob/main/articles/04-turing-512k-unbiased-kv/ARTICLE.md) and [`05-single-l2-norm-1bit-1m-kv`](https://github.com/Boylenet-Labs/publications/blob/main/articles/05-single-l2-norm-1bit-1m-kv/README.md).
- **Sibling Merged PRs:** [`turing#11`](https://github.com/Boylenet-Labs/turing/pull/11) (`sm75_unbiased_kv_codec`), [`turing#12`](https://github.com/Boylenet-Labs/turing/pull/12) (`K3V2` 84 B/kv Rust packer), [`turing#13`](https://github.com/Boylenet-Labs/turing/pull/13) (`sigma_perp` hetero allocator & `K1V2-s_cn`), [`bench#5`](https://github.com/Boylenet-Labs/bench/pull/5) (`llm-eval`), [`bench#6`](https://github.com/Boylenet-Labs/bench/pull/6) (`abba-audit`), [`fabric#3`](https://github.com/Boylenet-Labs/fabric/pull/3) & [`fabric#7`](https://github.com/Boylenet-Labs/fabric/pull/7) (`MAGKV02` sub-3-bit), [`atlas#5`](https://github.com/Boylenet-Labs/atlas/pull/5), [`flight-recorder#5`](https://github.com/Boylenet-Labs/flight-recorder/pull/5), and [`boylenet-ecosystem#3`](https://github.com/Boylenet-Labs/boylenet-ecosystem/pull/3).

## Pages

- [Home](https://boylenet-labs.github.io/) · [Engineering Portfolio](https://boylenet-labs.github.io/portfolio.html)
- [Projects Directory](https://boylenet-labs.github.io/projects/) · [Interactive Benchmark Explorer](https://boylenet-labs.github.io/explorer/)
- [Research Highlights](https://boylenet-labs.github.io/highlights.html) · [Releases & Changelog](https://boylenet-labs.github.io/changelog.html)
- [Architecture Blueprint](https://boylenet-labs.github.io/architecture.html) · [Research Tools](https://boylenet-labs.github.io/tools/)
- [Research Integrity & Methodology](https://boylenet-labs.github.io/methodology.html) · [Publications](https://boylenet-labs.github.io/publications.html)
- [Hardware Testbed Inventory](https://boylenet-labs.github.io/hardware.html) · [Upstream Contributions Tracker](https://boylenet-labs.github.io/upstream.html)
- [About](https://boylenet-labs.github.io/about.html) · [Search](https://boylenet-labs.github.io/search.html)
- Project Pages: [triad](https://boylenet-labs.github.io/projects/triad.html) · [fabric](https://boylenet-labs.github.io/projects/fabric.html) · [turing](https://boylenet-labs.github.io/projects/turing.html) · [usbc-net](https://boylenet-labs.github.io/projects/usbc-net.html) · [multipath](https://boylenet-labs.github.io/projects/multipath.html) · [security-showcase](https://boylenet-labs.github.io/projects/security-showcase.html)

## License

Site assets, catalog tooling, and documentation are licensed under the Apache License 2.0 (`LICENSE`). Per-repository licenses apply to linked Boylenet Labs projects (Apache-2.0 · GPL-2.0-only · MIT).
