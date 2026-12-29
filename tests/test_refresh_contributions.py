"""Unit tests for scripts/refresh_contributions.py."""

from __future__ import annotations

import contextlib
import io
import json
import subprocess
import tempfile
import unittest
import urllib.error
import urllib.parse
from email.message import Message
from pathlib import Path
from typing import Self
from unittest import mock

from scripts import refresh_contributions as rc

REPO_ROOT = Path(__file__).resolve().parents[1]


def _http_error(api_path: str, code: int, msg: str) -> urllib.error.HTTPError:
    return urllib.error.HTTPError(
        f"https://api.github.com/{api_path}",
        code,
        msg,
        hdrs=Message(),
        fp=None,
    )


def _search_pr_item(
    owner: str,
    repo: str,
    number: int,
    *,
    title: str,
    state: str = "open",
    merged_at: str | None = None,
    closed_at: str | None = None,
    draft: bool = False,
    private: bool = False,
) -> dict[str, object]:
    return {
        "number": number,
        "title": title,
        "state": state,
        "draft": draft,
        "closed_at": closed_at,
        "private": private,
        "html_url": f"https://github.com/{owner}/{repo}/pull/{number}",
        "repository_url": f"https://api.github.com/repos/{owner}/{repo}",
        "pull_request": {
            "url": f"https://api.github.com/repos/{owner}/{repo}/pulls/{number}",
            "merged_at": merged_at,
        },
    }


def _rest_pr_item(
    owner: str,
    repo: str,
    number: int,
    *,
    title: str,
    state: str = "open",
    merged: bool = False,
    merged_at: str | None = None,
    closed_at: str | None = None,
    merge_commit_sha: str | None = None,
    draft: bool = False,
) -> dict[str, object]:
    payload: dict[str, object] = {
        "number": number,
        "title": title,
        "state": state,
        "merged": merged,
        "merged_at": merged_at,
        "closed_at": closed_at,
        "draft": draft,
        "html_url": f"https://github.com/{owner}/{repo}/pull/{number}",
    }
    if merge_commit_sha is not None:
        payload["merge_commit_sha"] = merge_commit_sha
    return payload


class RefreshContributionsTests(unittest.TestCase):
    def test_github_url_to_api_path_valid_and_invalid(self) -> None:
        self.assertEqual(
            rc._github_url_to_api_path("https://github.com/open-mpi/hwloc/pull/887"),
            "repos/open-mpi/hwloc/pulls/887",
        )
        self.assertEqual(
            rc._github_url_to_api_path("https://github.com/openvinotoolkit/openvino/issues/41354"),
            "repos/openvinotoolkit/openvino/issues/41354",
        )
        self.assertEqual(
            rc._github_url_to_api_path(
                "https://github.com/qdrant/qdrant/pull/11838#issuecomment-7895376457"
            ),
            "repos/qdrant/qdrant/issues/comments/7895376457",
        )
        self.assertEqual(
            rc._github_url_to_api_path(
                "https://github.com/restic/restic/issues/4371#issuecomment-7892081303"
            ),
            "repos/restic/restic/issues/comments/7892081303",
        )
        # Reject non-GitHub, non-HTTPS, traversal, and malformed URLs
        for bad_url in (
            "",
            "http://github.com/open-mpi/hwloc/pull/887",
            "https://evil.example/github.com/open-mpi/hwloc/pull/887",
            "https://github.com/../etc/pull/1",
            "https://github.com/open-mpi/hwloc/pull/not-a-number",
            "https://github.com/open-mpi/hwloc/pull/\u0661",
            "https://github.com/open-mpi/hwloc/tree/main#issuecomment-123",
            "https://github.com/open-mpi/hwloc/pull/887#issuecomment-abc",
        ):
            self.assertIsNone(rc._github_url_to_api_path(bad_url), bad_url)

    def test_valid_200_responses_update_pr_verify_comment_and_preserve_local_pending(self) -> None:
        catalog = {
            "schema": "boylenet.labs.contributions_catalog.v1",
            "items": [
                {
                    "repo": "open-mpi/hwloc#887",
                    "scope": "external",
                    "upstream_state": "open",
                    "url": "https://github.com/open-mpi/hwloc/pull/887",
                },
                {
                    "repo": "vllm-project/vllm#55380",
                    "scope": "external",
                    "upstream_state": "open",
                    "url": "https://github.com/vllm-project/vllm/pull/55380#issuecomment-7896365788",
                },
                {
                    "repo": "ggml-org/llama.cpp#30954",
                    "scope": "local_pending",
                    "upstream_state": "pending",
                    "url": "https://github.com/ggml-org/llama.cpp/issues/30954",
                },
            ],
        }

        responses = {
            "repos/open-mpi/hwloc/pulls/887": {
                "state": "closed",
                "merged_at": "2026-12-21T16:15:51Z",
            },
            "repos/vllm-project/vllm/issues/comments/7896365788": {
                "html_url": "https://github.com/vllm-project/vllm/pull/55380#issuecomment-7896365788",
            },
            "repos/ggml-org/llama.cpp/issues/30954": {
                "state": "open",
                "merged_at": None,
            },
        }

        report = rc.compute_refresh_report(
            catalog,
            fetch_fn=lambda api_path: responses[api_path],
            now_utc="2026-12-25T13:00:00Z",
        )

        self.assertEqual(report["errors"], [])
        self.assertEqual(report["warnings"], [])
        self.assertEqual(report["items_checked"], 3)
        self.assertEqual(
            report["updates"],
            [
                {
                    "repo": "open-mpi/hwloc#887",
                    "from": "open",
                    "to": "merged",
                    "url": "https://github.com/open-mpi/hwloc/pull/887",
                }
            ],
        )
        items = report["updated_catalog"]["items"]
        self.assertEqual(items[0]["upstream_state"], "merged")
        self.assertEqual(items[0]["pr_state"], "MERGED")
        self.assertTrue(items[0]["merged"])
        self.assertTrue(items[0]["live_verified"])
        self.assertTrue(items[1]["live_verified"])
        self.assertEqual(items[2]["upstream_state"], "pending")
        self.assertEqual(items[2]["referenced_upstream_state"], "open")
        self.assertTrue(items[2]["live_verified"])

    def test_closed_unmerged_pr_tracked_separately_with_upstream_fix_ref(self) -> None:
        fix_ref = {
            "sha": "663c9f084bf7f3d8953c76d476dab3b5e91ba29e",
            "url": "https://github.com/herumi/xbyak/commit/663c9f084bf7f3d8953c76d476dab3b5e91ba29e",
            "message": "fix getPhysicalCoreNum() of CpuTopology on Linux",
            "on_master": True,
        }
        side_effect_ref = {
            "sha": "663c9f084bf7f3d8953c76d476dab3b5e91ba29e",
            "url": "https://github.com/herumi/xbyak/commit/663c9f084bf7f3d8953c76d476dab3b5e91ba29e",
        }
        catalog = {
            "schema": "boylenet.labs.contributions_catalog.v1",
            "counts": {"org_merged_total": 25},
            "items": [
                {
                    "repo": "herumi/xbyak#282",
                    "ext_repo": "herumi/xbyak",
                    "item_class": "pr",
                    "kind": "Open PR",
                    "scope": "external",
                    "state": "submitted",
                    "state_label": "PR Open (Awaiting Maintainer Review)",
                    "upstream_state": "open",
                    "merged_at": "stale-should-be-cleared",
                    "merge_commit": "stale-should-be-cleared",
                    "url": "https://github.com/herumi/xbyak/pull/282",
                    "upstream_fix_ref": fix_ref,
                },
                {
                    "repo": "example/closed-no-merged-field#9",
                    "ext_repo": "example/closed-no-merged-field",
                    "item_class": "pr",
                    "kind": "Open PR",
                    "scope": "external",
                    "state": "submitted",
                    "upstream_state": "open",
                    "url": "https://github.com/example/closed-no-merged-field/pull/9",
                    "side_effect_upstream_fix_commit": side_effect_ref,
                },
                {
                    "repo": "open-mpi/hwloc#887",
                    "ext_repo": "open-mpi/hwloc",
                    "item_class": "pr",
                    "kind": "Merged PR",
                    "scope": "external",
                    "state": "merged",
                    "upstream_state": "merged",
                    "url": "https://github.com/open-mpi/hwloc/pull/887",
                },
                {
                    "repo": "vmware/govmomi#4235",
                    "ext_repo": "vmware/govmomi",
                    "item_class": "pr",
                    "kind": "Open PR",
                    "scope": "external",
                    "state": "submitted",
                    "upstream_state": "open",
                    "url": "https://github.com/vmware/govmomi/pull/4235",
                },
            ],
        }

        responses = {
            "repos/herumi/xbyak/pulls/282": _rest_pr_item(
                "herumi",
                "xbyak",
                282,
                title="xbyak_util: cap CPUID leaf 4 sharing by leaf 0x1F/0xB logical procs",
                state="closed",
                merged=False,
                merged_at=None,
                closed_at="2026-12-21T02:18:52Z",
            ),
            # Missing `merged` / `merged_at` must fail closed to CLOSED_UNMERGED
            "repos/example/closed-no-merged-field/pulls/9": {
                "state": "closed",
                "html_url": "https://github.com/example/closed-no-merged-field/pull/9",
            },
            "repos/open-mpi/hwloc/pulls/887": _rest_pr_item(
                "open-mpi",
                "hwloc",
                887,
                title="linux: fill fullmask with 0xff",
                state="closed",
                merged=True,
                merged_at="2026-12-21T16:15:51Z",
                merge_commit_sha="c5a2f5a816ecfdee44fff7e28321d275252a0bcb",
            ),
            "repos/vmware/govmomi/pulls/4235": _rest_pr_item(
                "vmware",
                "govmomi",
                4235,
                title="govc: support attaching existing RDM mapping VMDK",
                state="open",
                merged=False,
                draft=False,
            ),
        }

        report = rc.compute_refresh_report(
            catalog,
            fetch_fn=lambda api_path: responses[api_path],
            now_utc="2026-12-29T22:00:00Z",
        )

        self.assertEqual(report["errors"], [])
        self.assertEqual(report["warnings"], [])
        self.assertEqual(
            report["updates"],
            [
                {
                    "repo": "herumi/xbyak#282",
                    "from": "open",
                    "to": "closed",
                    "url": "https://github.com/herumi/xbyak/pull/282",
                },
                {
                    "repo": "example/closed-no-merged-field#9",
                    "from": "open",
                    "to": "closed",
                    "url": "https://github.com/example/closed-no-merged-field/pull/9",
                },
            ],
        )

        items = report["updated_catalog"]["items"]
        xbyak = items[0]
        self.assertEqual(xbyak["upstream_state"], "closed")
        self.assertEqual(xbyak["state"], "closed_unmerged")
        self.assertEqual(xbyak["pr_state"], "CLOSED_UNMERGED")
        self.assertFalse(xbyak["merged"])
        self.assertEqual(xbyak["kind"], "Closed PR (Unmerged)")
        self.assertEqual(xbyak["closed_at"], "2026-12-21T02:18:52Z")
        self.assertEqual(xbyak["state_label"], "Closed Unmerged (2026-12-21T02:18Z)")
        self.assertEqual(xbyak["upstream_fix_ref"], fix_ref)
        self.assertNotIn("merged_at", xbyak)
        self.assertNotIn("merge_commit", xbyak)

        self.assertEqual(items[1]["pr_state"], "CLOSED_UNMERGED")
        self.assertEqual(items[1]["side_effect_upstream_fix_commit"], side_effect_ref)
        self.assertEqual(items[2]["pr_state"], "MERGED")
        self.assertTrue(items[2]["merged"])
        self.assertEqual(items[3]["pr_state"], "OPEN")
        self.assertFalse(items[3]["merged"])

        self.assertEqual(len(report["closed_unmerged_prs"]), 2)
        self.assertEqual(report["closed_unmerged_prs"][0]["upstream_fix_ref"], fix_ref)
        self.assertEqual(report["closed_unmerged_prs"][1]["upstream_fix_ref"], side_effect_ref)

        counts = report["counts"]
        self.assertEqual(counts["external_prs_closed_unmerged"], 2)
        self.assertEqual(counts["external_prs_merged"], 1)
        self.assertEqual(counts["external_prs_open"], 1)
        self.assertEqual(counts["external_prs_submitted"], 1)
        self.assertEqual(counts["external_total"], 4)

        # Idempotent re-run emits no spurious updates for already-closed PRs
        second = rc.compute_refresh_report(
            report["updated_catalog"],
            fetch_fn=lambda api_path: responses[api_path],
            now_utc="2026-12-29T22:05:00Z",
        )
        self.assertEqual(second["updates"], [])
        self.assertEqual(second["counts"]["external_prs_closed_unmerged"], 2)

        # Pre-existing `upstream_state: "closed_unmerged"` also avoids spurious diff
        pre_closed = {
            "items": [
                {
                    "repo": "herumi/xbyak#282",
                    "ext_repo": "herumi/xbyak",
                    "item_class": "pr",
                    "scope": "external",
                    "upstream_state": "closed_unmerged",
                    "url": "https://github.com/herumi/xbyak/pull/282",
                    "upstream_fix_ref": fix_ref,
                }
            ]
        }
        third = rc.compute_refresh_report(
            pre_closed,
            fetch_fn=lambda api_path: responses[api_path],
            now_utc="2026-12-29T22:10:00Z",
        )
        self.assertEqual(third["updates"], [])
        self.assertEqual(third["updated_catalog"]["items"][0]["pr_state"], "CLOSED_UNMERGED")

    def test_preserves_catalog_closed_state_upstream_fix_commit_url_and_external_kernel_counts(
        self,
    ) -> None:
        catalog = {
            "schema": "boylenet.labs.contributions_catalog.v1",
            "counts": {"org_merged_total": 123, "org_public_repos": 18},
            "items": [
                {
                    "repo": "herumi/xbyak#282",
                    "ext_repo": "herumi/xbyak",
                    "item_class": "pr",
                    "kind": "Closed PR (Unmerged)",
                    "scope": "external",
                    "state": "closed",
                    "state_label": "Closed Unmerged (Separate Upstream Fix 663c9f084bf7)",
                    "upstream_state": "closed",
                    "upstream_fix_commit": "663c9f084bf7f3d8953c76d476dab3b5e91ba29e",
                    "upstream_fix_url": "https://github.com/herumi/xbyak/commit/663c9f084bf7f3d8953c76d476dab3b5e91ba29e",
                    "url": "https://github.com/herumi/xbyak/pull/282",
                },
                {
                    "repo": "LMCache/LMCache#7693",
                    "ext_repo": "LMCache/LMCache",
                    "item_class": "pr",
                    "kind": "Open PR (Draft)",
                    "scope": "external",
                    "state": "submitted",
                    "state_label": "Draft PR Open (3/3 CI Passing)",
                    "upstream_state": "open",
                    "url": "https://github.com/LMCache/LMCache/pull/7693",
                },
                {
                    "repo": "torvalds/linux@07c25043b233 (Bugzilla #222348)",
                    "ext_repo": "torvalds/linux",
                    "item_class": "kernel_fix",
                    "scope": "external_kernel",
                    "state": "merged",
                    "upstream_state": "merged",
                    "url": "https://github.com/torvalds/linux/commit/07c25043b233834ee0c407f41875161f4fea1bb6",
                },
            ],
        }
        responses = {
            "repos/herumi/xbyak/pulls/282": _rest_pr_item(
                "herumi",
                "xbyak",
                282,
                title="cap CPUID leaf 4 sharing",
                state="closed",
                merged=False,
                closed_at="2026-12-21T02:18:52Z",
            ),
            "repos/LMCache/LMCache/pulls/7693": _rest_pr_item(
                "LMCache",
                "LMCache",
                7693,
                title="validate L1 ranges",
                state="open",
                draft=True,
            ),
        }

        report = rc.compute_refresh_report(
            catalog,
            fetch_fn=lambda api_path: responses[api_path],
            now_utc="2026-12-29T22:15:00Z",
        )
        self.assertEqual(report["errors"], [])
        self.assertEqual(report["warnings"], [])
        self.assertEqual(report["updates"], [])
        xbyak, lmcache, kernel = report["updated_catalog"]["items"]
        self.assertEqual(xbyak["state"], "closed")
        self.assertEqual(xbyak["state_label"], "Closed Unmerged (Separate Upstream Fix 663c9f084bf7)")
        self.assertEqual(xbyak["pr_state"], "CLOSED_UNMERGED")
        self.assertEqual(
            report["closed_unmerged_prs"][0]["upstream_fix_ref"],
            {
                "sha": "663c9f084bf7f3d8953c76d476dab3b5e91ba29e",
                "url": "https://github.com/herumi/xbyak/commit/663c9f084bf7f3d8953c76d476dab3b5e91ba29e",
            },
        )
        self.assertEqual(lmcache["kind"], "Open PR (Draft)")
        self.assertEqual(lmcache["state_label"], "Draft PR Open (3/3 CI Passing)")
        self.assertEqual(kernel["upstream_state"], "merged")
        self.assertEqual(report["counts"]["external_github_total"], 2)
        self.assertEqual(report["counts"]["external_kernel_fixes_merged"], 1)
        self.assertEqual(report["counts"]["external_total"], 3)
        self.assertEqual(report["counts"]["unique_external_github_repos"], 2)
        self.assertEqual(report["counts"]["unique_external_repos"], 3)
        self.assertEqual(report["counts"]["org_public_repos"], 18)

    def test_discover_external_prs_with_enrichment_and_404_skip(self) -> None:
        catalog = {
            "schema": "boylenet.labs.contributions_catalog.v1",
            "counts": {"org_merged_total": 25},
            "items": [
                {
                    "repo": "open-mpi/hwloc#887",
                    "ext_repo": "open-mpi/hwloc",
                    "item_class": "pr",
                    "kind": "Merged PR",
                    "scope": "external",
                    "state": "merged",
                    "upstream_state": "merged",
                    "url": "https://github.com/open-mpi/hwloc/pull/887",
                }
            ],
        }
        query = "is:pr author:mcboyle -org:Boylenet-Labs is:public"
        enc = urllib.parse.quote(query, safe="")
        search_page_1 = f"search/issues?q={enc}&per_page=4&page=1"
        search_page_2 = f"search/issues?q={enc}&per_page=4&page=2"
        search_page_3 = f"search/issues?q={enc}&per_page=4&page=3"

        page_map = {
            search_page_1: {
                "total_count": 10,
                "incomplete_results": False,
                "items": [
                    # Case-variant duplicate of existing hwloc#887 must be ignored
                    _search_pr_item(
                        "Open-MPI",
                        "hwloc",
                        887,
                        title="linux: fill fullmask with 0xff",
                        state="closed",
                        merged_at="2026-12-21T16:15:51Z",
                    ),
                    _search_pr_item(
                        "numactl",
                        "numactl",
                        293,
                        title="numactl: honor --weighted-interleave for --shm/--file mappings",
                        state="closed",
                        merged_at="2026-12-21T20:24:27Z",
                    ),
                    _search_pr_item(
                        "numactl",
                        "numactl",
                        294,
                        title="numactl: guard NULL and free sysfs_read() buffer",
                        state="closed",
                        merged_at="2026-12-21T20:23:25Z",
                    ),
                    _search_pr_item(
                        "LMCache",
                        "LMCache",
                        7693,
                        title="[Bugfix] mooncake: Validate L1 and buffer ranges without uintptr_t wrap",
                        state="open",
                        draft=True,
                    ),
                ],
            },
            search_page_2: {
                "total_count": 10,
                "incomplete_results": False,
                "items": [
                    _search_pr_item(
                        "LMCache",
                        "LMCache",
                        7694,
                        title="[Bugfix] transfer_channel: Reject non-positive sizes",
                        state="open",
                        draft=True,
                    ),
                    _search_pr_item(
                        "ai-dynamo",
                        "nixl",
                        3013,
                        title="gpunetio: Add port_num and opt-in gid_index=auto RoCE v2 discovery",
                        state="open",
                    ),
                    _search_pr_item(
                        "ai-dynamo",
                        "nixl",
                        3014,
                        title="mooncake: Reject same-base registrations larger than existing MR",
                        state="open",
                    ),
                    # Stale search hit whose REST PR lookup returns HTTP 404
                    _search_pr_item(
                        "qdrant",
                        "qdrant",
                        11838,
                        title="stale deleted PR",
                        state="open",
                    ),
                ],
            },
            search_page_3: {
                "total_count": 10,
                "incomplete_results": False,
                "items": [
                    # Must be skipped (excluded org)
                    _search_pr_item(
                        "Boylenet-Labs",
                        "triad",
                        99,
                        title="org PR should not be treated as external",
                        state="closed",
                        merged_at="2026-12-21T12:00:00Z",
                    ),
                    # Must be skipped (non-PR issue)
                    {
                        "number": 41354,
                        "title": "issue not PR",
                        "state": "open",
                        "html_url": "https://github.com/openvinotoolkit/openvino/issues/41354",
                    },
                    # Must be skipped (private flag)
                    _search_pr_item(
                        "example",
                        "hidden",
                        1,
                        title="private entry",
                        state="open",
                        private=True,
                    ),
                ],
            },
        }

        rest_map = {
            "repos/open-mpi/hwloc/pulls/887": _rest_pr_item(
                "open-mpi",
                "hwloc",
                887,
                title="linux: fill fullmask with 0xff",
                state="closed",
                merged=True,
                merged_at="2026-12-21T16:15:51Z",
            ),
            "repos/numactl/numactl/pulls/293": _rest_pr_item(
                "numactl",
                "numactl",
                293,
                title="numactl: honor --weighted-interleave for --shm/--file mappings",
                state="closed",
                merged=True,
                merged_at="2026-12-21T20:24:27Z",
                merge_commit_sha="d8336074b54313879825f7bdcd1f6ff736191736",
            ),
            "repos/numactl/numactl/pulls/294": _rest_pr_item(
                "numactl",
                "numactl",
                294,
                title="numactl: guard NULL and free sysfs_read() buffer",
                state="closed",
                merged=True,
                merged_at="2026-12-21T20:23:25Z",
                merge_commit_sha="ba844ae7ff1eff78cae0a94a565dafb329e63558",
            ),
            "repos/LMCache/LMCache/pulls/7693": _rest_pr_item(
                "LMCache",
                "LMCache",
                7693,
                title="[Bugfix] mooncake: Validate L1 and buffer ranges without uintptr_t wrap",
                state="open",
                draft=True,
            ),
            "repos/LMCache/LMCache/pulls/7694": _rest_pr_item(
                "LMCache",
                "LMCache",
                7694,
                title="[Bugfix] transfer_channel: Reject non-positive sizes",
                state="open",
                draft=True,
            ),
            "repos/ai-dynamo/nixl/pulls/3013": _rest_pr_item(
                "ai-dynamo",
                "nixl",
                3013,
                title="gpunetio: Add port_num and opt-in gid_index=auto RoCE v2 discovery",
                state="open",
                draft=False,
            ),
            "repos/ai-dynamo/nixl/pulls/3014": _rest_pr_item(
                "ai-dynamo",
                "nixl",
                3014,
                title="mooncake: Reject same-base registrations larger than existing MR",
                state="open",
                draft=False,
            ),
        }

        def fake_fetch(api_path: str) -> object:
            if api_path in page_map:
                return page_map[api_path]
            if api_path == "repos/qdrant/qdrant/pulls/11838":
                raise _http_error(api_path, 404, "Not Found")
            return rest_map[api_path]

        report = rc.compute_refresh_report(
            catalog,
            fetch_fn=fake_fetch,
            now_utc="2026-12-29T22:00:00Z",
            discover_external=True,
            per_page=4,
            search_max_pages=5,
        )

        self.assertEqual(report["errors"], [])
        self.assertEqual(len(report["warnings"]), 1)
        self.assertEqual(report["warnings"][0]["repo"], "qdrant/qdrant#11838")
        self.assertEqual(report["warnings"][0]["http_status"], 404)
        self.assertEqual(report["warnings"][0]["action"], "skipped_unverified_discovery")

        discovered = {item["repo"]: item for item in report["discovered_external_prs"]}
        self.assertEqual(
            set(discovered),
            {
                "numactl/numactl#293",
                "numactl/numactl#294",
                "LMCache/LMCache#7693",
                "LMCache/LMCache#7694",
                "ai-dynamo/nixl#3013",
                "ai-dynamo/nixl#3014",
            },
        )
        self.assertEqual(discovered["numactl/numactl#293"]["pr_state"], "MERGED")
        self.assertEqual(
            discovered["numactl/numactl#293"]["merge_commit"],
            "d8336074b54313879825f7bdcd1f6ff736191736",
        )
        self.assertEqual(discovered["numactl/numactl#294"]["pr_state"], "MERGED")
        self.assertEqual(discovered["LMCache/LMCache#7693"]["state_label"], "PR Open (Draft)")
        self.assertTrue(discovered["LMCache/LMCache#7693"]["draft"])
        self.assertEqual(discovered["LMCache/LMCache#7694"]["pr_state"], "OPEN")
        self.assertEqual(
            discovered["ai-dynamo/nixl#3013"]["state_label"],
            "PR Open (Awaiting Maintainer Review)",
        )
        self.assertEqual(discovered["ai-dynamo/nixl#3014"]["pr_state"], "OPEN")

        self.assertEqual(report["external_discovery"]["pages_fetched"], 3)
        self.assertEqual(report["counts"]["external_prs_merged"], 3)
        self.assertEqual(report["counts"]["external_prs_open"], 4)
        self.assertEqual(report["counts"]["external_prs_submitted"], 4)
        self.assertEqual(report["counts"]["external_total"], 7)

    def test_discover_external_prs_without_enrichment_uses_search_merged_at(self) -> None:
        query = "is:pr author:mcboyle -org:Boylenet-Labs is:public"
        enc = urllib.parse.quote(query, safe="")
        search_path = f"search/issues?q={enc}&per_page=100&page=1"
        payload = {
            "total_count": 2,
            "incomplete_results": False,
            "items": [
                _search_pr_item(
                    "numactl",
                    "numactl",
                    293,
                    title="honor --weighted-interleave",
                    state="closed",
                    merged_at="2026-12-21T20:24:27Z",
                ),
                _search_pr_item(
                    "herumi",
                    "xbyak",
                    282,
                    title="cap CPUID leaf 4 sharing",
                    state="closed",
                    merged_at=None,
                    closed_at="2026-12-21T02:18:52Z",
                ),
            ],
        }

        report = rc.compute_refresh_report(
            {"items": []},
            fetch_fn=lambda api_path: payload if api_path == search_path else (_ for _ in ()).throw(AssertionError(api_path)),
            discover_external=True,
            enrich_discovered=False,
        )
        self.assertEqual(report["errors"], [])
        by_repo = {item["repo"]: item for item in report["discovered_external_prs"]}
        self.assertEqual(by_repo["numactl/numactl#293"]["pr_state"], "MERGED")
        self.assertEqual(by_repo["herumi/xbyak#282"]["pr_state"], "CLOSED_UNMERGED")
        self.assertEqual(report["counts"]["external_prs_merged"], 1)
        self.assertEqual(report["counts"]["external_prs_closed_unmerged"], 1)

    def test_search_issues_pagination_over_100_and_truncation_guard(self) -> None:
        query = "org:Boylenet-Labs is:pr is:merged is:public"
        enc = urllib.parse.quote(query, safe="")
        p1_items = [
            _search_pr_item("Boylenet-Labs", "repo-a", i, title=f"PR {i}", state="closed", merged_at="2026-12-20T00:00:00Z")
            for i in range(1, 101)
        ]
        # Include 1 overlapping item (#100) + 23 new items (#101..#123) on page 2
        p2_items = [
            _search_pr_item("Boylenet-Labs", "repo-a", i, title=f"PR {i}", state="closed", merged_at="2026-12-20T00:00:00Z")
            for i in range(100, 124)
        ]
        pages = {
            f"search/issues?q={enc}&per_page=100&page=1": {
                "total_count": 123,
                "incomplete_results": False,
                "items": p1_items,
            },
            f"search/issues?q={enc}&per_page=100&page=2": {
                "total_count": 123,
                "incomplete_results": False,
                "items": p2_items,
            },
        }

        res = rc.search_issues_paginated(query, fetch_fn=lambda api_path: pages[api_path])
        self.assertEqual(res["total_count"], 123)
        self.assertEqual(res["returned_count"], 123)
        self.assertEqual(len(res["items"]), 123)
        self.assertEqual(res["pages_fetched"], 2)
        self.assertFalse(res["truncated"])
        self.assertFalse(res["incomplete_results"])

        # Truncation when max_pages=1 must NOT silently claim 100 is complete
        report_trunc = rc.compute_refresh_report(
            {"counts": {"org_merged_total": 25}, "items": []},
            fetch_fn=lambda api_path: pages[api_path],
            discover_org_merged=True,
            org_count_mode="search",
            search_max_pages=1,
        )
        self.assertEqual(report_trunc["counts"]["org_merged_total"], 25)
        self.assertEqual(len(report_trunc["warnings"]), 1)
        self.assertEqual(report_trunc["warnings"][0]["reason"], "org_search_truncated")
        self.assertTrue(report_trunc["org_merged_counts"]["search_api"]["truncated"])

        # Full >100 pagination updates stale 25 -> exact 123
        report_full = rc.compute_refresh_report(
            {"counts": {"org_merged_total": 25}, "items": []},
            fetch_fn=lambda api_path: pages[api_path],
            discover_org_merged=True,
            org_count_mode="search",
        )
        self.assertEqual(report_full["errors"], [])
        self.assertEqual(report_full["warnings"], [])
        self.assertEqual(report_full["counts"]["org_merged_total"], 123)
        self.assertEqual(report_full["org_merged_counts"]["delta"], 98)

    def test_count_org_merged_prs_rest_exact_123_and_both_mode_vs_search_122(self) -> None:
        per_repo_expected = {
            "atlas": 5,
            "bench": 6,
            "boylenet-ecosystem": 3,
            "Boylenet-Labs.github.io": 8,
            "fabric": 7,
            "flight-recorder": 5,
            "frontier-50": 1,
            ".github": 10,
            "grid": 6,
            "multipath": 10,
            "publications": 5,
            "security-showcase": 9,
            "showcase-kit": 3,
            "silicon-research": 14,
            "thermal-digital-twin": 4,
            "triad": 8,
            "turing": 13,
            "usbc-net": 6,
        }
        self.assertEqual(sum(per_repo_expected.values()), 123)

        repos_payload = [
            {"name": name, "private": False} for name in per_repo_expected
        ] + [{"name": "internal-ignored", "private": True}]

        def make_repo_pulls(name: str, merged_count: int) -> dict[str, list[dict[str, object]]]:
            if name == "silicon-research":
                # Force 2 REST pages (>100 closed PRs) mixing merged + closed-unmerged PRs
                page_1 = [
                    _rest_pr_item(
                        "Boylenet-Labs",
                        name,
                        i,
                        title=f"unmerged {i}",
                        state="closed",
                        merged=False,
                        merged_at=None,
                    )
                    for i in range(1, 101)
                ]
                page_2 = [
                    _rest_pr_item(
                        "Boylenet-Labs",
                        name,
                        100 + i,
                        title=f"merged {i}",
                        state="closed",
                        merged=True,
                        merged_at="2026-12-26T14:35:59Z",
                    )
                    for i in range(1, merged_count + 1)
                ]
                return {
                    f"repos/Boylenet-Labs/{name}/pulls?state=closed&per_page=100&page=1": page_1,
                    f"repos/Boylenet-Labs/{name}/pulls?state=closed&per_page=100&page=2": page_2,
                }
            pulls = [
                _rest_pr_item(
                    "Boylenet-Labs",
                    name,
                    i,
                    title=f"merged {i}",
                    state="closed",
                    merged=True,
                    merged_at="2026-12-26T00:00:00Z",
                )
                for i in range(1, merged_count + 1)
            ] + [
                _rest_pr_item(
                    "Boylenet-Labs",
                    name,
                    1000 + i,
                    title="closed unmerged",
                    state="closed",
                    merged=False,
                    merged_at=None,
                )
                for i in range(1, 3)
            ]
            return {f"repos/Boylenet-Labs/{name}/pulls?state=closed&per_page=100&page=1": pulls}

        responses: dict[str, object] = {
            "orgs/Boylenet-Labs/repos?type=public&per_page=100&page=1": repos_payload,
        }
        for name, count in per_repo_expected.items():
            responses.update(make_repo_pulls(name, count))

        query = "org:Boylenet-Labs is:pr is:merged is:public"
        enc = urllib.parse.quote(query, safe="")
        responses[f"search/issues?q={enc}&per_page=100&page=1"] = {
            "total_count": 122,
            "incomplete_results": False,
            "items": [
                _search_pr_item("Boylenet-Labs", "triad", i, title=f"PR {i}", state="closed", merged_at="2026-12-20T00:00:00Z")
                for i in range(1, 101)
            ],
        }
        responses[f"search/issues?q={enc}&per_page=100&page=2"] = {
            "total_count": 122,
            "incomplete_results": False,
            "items": [
                _search_pr_item("Boylenet-Labs", "triad", i, title=f"PR {i}", state="closed", merged_at="2026-12-20T00:00:00Z")
                for i in range(101, 123)
            ],
        }

        report = rc.compute_refresh_report(
            {"counts": {"org_merged_total": 25}, "items": []},
            fetch_fn=lambda api_path: responses[api_path],
            discover_org_merged=True,
            org_count_mode="both",
        )

        self.assertEqual(report["errors"], [])
        self.assertEqual(report["warnings"], [])
        self.assertEqual(report["counts"]["org_merged_total"], 123)
        org_meta = report["org_merged_counts"]
        self.assertEqual(org_meta["previous_org_merged_total"], 25)
        self.assertEqual(org_meta["authoritative_total"], 123)
        self.assertEqual(org_meta["delta"], 98)
        self.assertEqual(org_meta["rest_per_repo"]["public_repos_count"], 18)
        self.assertEqual(org_meta["rest_per_repo"]["per_repo"], per_repo_expected)
        self.assertEqual(org_meta["search_api"]["returned_count"], 122)
        self.assertEqual(org_meta["search_api"]["pages_fetched"], 2)
        self.assertEqual(org_meta["rest_vs_search_delta"], 1)

    def test_count_org_merged_prs_rest_handles_repo_404_without_overwriting_count(self) -> None:
        responses: dict[str, object] = {
            "orgs/Boylenet-Labs/repos?type=public&per_page=100&page=1": [
                {"name": "triad", "private": False},
                {"name": "gone-repo", "private": False},
            ],
            "repos/Boylenet-Labs/triad/pulls?state=closed&per_page=100&page=1": [
                _rest_pr_item("Boylenet-Labs", "triad", 1, title="ok", state="closed", merged=True, merged_at="2026-12-20T00:00:00Z")
            ],
        }

        def fake_fetch(api_path: str) -> object:
            if api_path.startswith("repos/Boylenet-Labs/gone-repo/"):
                raise _http_error(api_path, 404, "Not Found")
            return responses[api_path]

        report = rc.compute_refresh_report(
            {"counts": {"org_merged_total": 25}, "items": []},
            fetch_fn=fake_fetch,
            discover_org_merged=True,
            org_count_mode="rest",
        )
        self.assertEqual(report["errors"], [])
        self.assertEqual(report["counts"]["org_merged_total"], 25)
        self.assertTrue(report["org_merged_counts"]["rest_per_repo"]["partial"])
        reasons = [w["reason"] for w in report["warnings"]]
        self.assertIn("upstream_not_found", reasons)
        self.assertIn("org_rest_enumeration_partial", reasons)

    def test_http_404_handled_gracefully_with_structured_warning_and_preserved_state(self) -> None:
        catalog = {
            "schema": "boylenet.labs.contributions_catalog.v1",
            "items": [
                {
                    "repo": "qdrant/qdrant#11838",
                    "ext_repo": "qdrant/qdrant",
                    "item_class": "comment",
                    "scope": "external",
                    "state": "submitted",
                    "state_label": "Technical Comment Posted",
                    "title": "Review catch: missing memoryBarrierBuffer() at run_insert_vector.comp:117",
                    "upstream_state": "open",
                    "url": "https://github.com/qdrant/qdrant/pull/11838#issuecomment-7895376457",
                },
                {
                    "repo": "open-mpi/hwloc#888",
                    "ext_repo": "open-mpi/hwloc",
                    "item_class": "pr",
                    "scope": "external",
                    "upstream_state": "open",
                    "url": "https://github.com/open-mpi/hwloc/pull/888",
                },
            ],
        }

        def fake_fetch(api_path: str) -> dict[str, object]:
            if api_path == "repos/qdrant/qdrant/issues/comments/7895376457":
                raise _http_error(api_path, 404, "Not Found")
            return {"state": "closed", "merged_at": "2026-12-21T16:15:21Z"}

        report = rc.compute_refresh_report(
            catalog,
            fetch_fn=fake_fetch,
            now_utc="2026-12-25T13:00:00Z",
        )

        self.assertEqual(report["errors"], [])
        self.assertEqual(len(report["warnings"]), 1)
        warn = report["warnings"][0]
        self.assertEqual(warn["repo"], "qdrant/qdrant#11838")
        self.assertEqual(warn["http_status"], 404)
        self.assertEqual(warn["reason"], "upstream_not_found")
        self.assertEqual(warn["action"], "preserved_existing")
        self.assertEqual(warn["api_path"], "repos/qdrant/qdrant/issues/comments/7895376457")
        self.assertIn("404", warn["error"])

        # Existing metadata is preserved verbatim; live_verified accurately records False
        preserved = report["updated_catalog"]["items"][0]
        self.assertEqual(preserved["upstream_state"], "open")
        self.assertEqual(preserved["state"], "submitted")
        self.assertEqual(preserved["state_label"], "Technical Comment Posted")
        self.assertFalse(preserved["live_verified"])

        # Counts distinguish verified vs unverified entries cleanly
        self.assertEqual(report["counts"]["external_comments"], 1)
        self.assertEqual(report["counts"]["external_comments_verified"], 0)
        self.assertEqual(report["counts"]["external_unverified"], 1)
        self.assertEqual(report["counts"]["unique_external_repos"], 2)
        self.assertEqual(report["counts"]["unique_external_repos_verified"], 1)

        # Other valid 200 items still refresh normally in the same run
        self.assertEqual(report["updated_catalog"]["items"][1]["upstream_state"], "merged")
        self.assertEqual(len(report["updates"]), 1)

    def test_http_410_gone_handled_gracefully(self) -> None:
        catalog = {
            "schema": "boylenet.labs.contributions_catalog.v1",
            "items": [
                {
                    "repo": "example/repo#42",
                    "scope": "external",
                    "upstream_state": "open",
                    "url": "https://github.com/example/repo/issues/42",
                }
            ],
        }

        def fake_fetch(api_path: str) -> dict[str, object]:
            raise _http_error(api_path, 410, "Gone")

        report = rc.compute_refresh_report(
            catalog,
            fetch_fn=fake_fetch,
            now_utc="2026-12-25T13:00:00Z",
        )

        self.assertEqual(report["errors"], [])
        self.assertEqual(len(report["warnings"]), 1)
        self.assertEqual(report["warnings"][0]["http_status"], 410)
        self.assertEqual(report["warnings"][0]["reason"], "upstream_gone")
        self.assertEqual(report["warnings"][0]["action"], "preserved_existing")
        self.assertEqual(report["updated_catalog"]["items"][0]["upstream_state"], "open")
        self.assertFalse(report["updated_catalog"]["items"][0]["live_verified"])

    def test_live_verified_recovers_to_true_after_404_when_subsequent_200_succeeds(self) -> None:
        catalog = {
            "schema": "boylenet.labs.contributions_catalog.v1",
            "items": [
                {
                    "repo": "open-mpi/hwloc#887",
                    "scope": "external",
                    "upstream_state": "open",
                    "url": "https://github.com/open-mpi/hwloc/pull/887",
                },
                {
                    "repo": "openvinotoolkit/openvino#41354",
                    "scope": "external",
                    "upstream_state": "open",
                    "url": "https://github.com/openvinotoolkit/openvino/issues/41354",
                },
                {
                    "repo": "ggml-org/llama.cpp#30954",
                    "scope": "local_pending",
                    "upstream_state": "pending",
                    "url": "https://github.com/ggml-org/llama.cpp/issues/30954",
                },
                {
                    "repo": "qdrant/qdrant#11838",
                    "scope": "external",
                    "upstream_state": "open",
                    "url": "https://github.com/qdrant/qdrant/pull/11838#issuecomment-7895376457",
                },
            ],
        }

        def all_404(api_path: str) -> dict[str, object]:
            raise _http_error(api_path, 404, "Not Found")

        first = rc.compute_refresh_report(
            catalog,
            fetch_fn=all_404,
            now_utc="2026-12-25T13:00:00Z",
        )
        self.assertEqual(first["errors"], [])
        self.assertEqual(len(first["warnings"]), 4)
        for item in first["updated_catalog"]["items"]:
            self.assertFalse(item["live_verified"])

        responses = {
            "repos/open-mpi/hwloc/pulls/887": {
                "state": "closed",
                "merged_at": "2026-12-21T16:15:51Z",
            },
            "repos/openvinotoolkit/openvino/issues/41354": {
                "state": "open",
                "merged_at": None,
            },
            "repos/ggml-org/llama.cpp/issues/30954": {
                "state": "open",
                "merged_at": None,
            },
            "repos/qdrant/qdrant/issues/comments/7895376457": {
                "html_url": "https://github.com/qdrant/qdrant/pull/11838#issuecomment-7895376457",
            },
        }
        second = rc.compute_refresh_report(
            first["updated_catalog"],
            fetch_fn=lambda api_path: responses[api_path],
            now_utc="2026-12-26T13:00:00Z",
        )
        self.assertEqual(second["errors"], [])
        self.assertEqual(second["warnings"], [])
        recovered = second["updated_catalog"]["items"]
        self.assertTrue(recovered[0]["live_verified"])
        self.assertEqual(recovered[0]["upstream_state"], "merged")
        self.assertTrue(recovered[1]["live_verified"])
        self.assertEqual(recovered[1]["upstream_state"], "open")
        self.assertTrue(recovered[2]["live_verified"])
        self.assertEqual(recovered[2]["referenced_upstream_state"], "open")
        self.assertTrue(recovered[3]["live_verified"])

    def test_non_404_http_and_transport_errors_still_recorded_as_errors(self) -> None:
        catalog = {
            "schema": "boylenet.labs.contributions_catalog.v1",
            "items": [
                {
                    "repo": "example/rate-limited#1",
                    "scope": "external",
                    "upstream_state": "open",
                    "url": "https://github.com/example/rate-limited/pull/1",
                },
                {
                    "repo": "example/server-err#2",
                    "scope": "external",
                    "upstream_state": "open",
                    "url": "https://github.com/example/server-err/pull/2",
                },
                {
                    "repo": "example/network-err#3",
                    "scope": "external",
                    "upstream_state": "open",
                    "url": "https://github.com/example/network-err/pull/3",
                },
            ],
        }

        def fake_fetch(api_path: str) -> dict[str, object]:
            if api_path.endswith("/1"):
                raise _http_error(api_path, 403, "Forbidden")
            if api_path.endswith("/2"):
                raise _http_error(api_path, 502, "Bad Gateway")
            raise urllib.error.URLError("temporary failure in name resolution")

        report = rc.compute_refresh_report(
            catalog,
            fetch_fn=fake_fetch,
            now_utc="2026-12-25T13:00:00Z",
        )

        self.assertEqual(report["warnings"], [])
        self.assertEqual(len(report["errors"]), 3)
        self.assertIn("403", report["errors"][0]["error"])
        self.assertIn("502", report["errors"][1]["error"])
        self.assertIn("temporary failure", report["errors"][2]["error"])

    def test_api_get_gh_404_raises_without_unauthenticated_urllib_fallback(self) -> None:
        fake_proc = subprocess.CompletedProcess(
            args=["gh", "api", "repos/qdrant/qdrant/issues/comments/7895376457"],
            returncode=1,
            stdout='{"message":"Not Found","status":"404"}',
            stderr="gh: Not Found (HTTP 404)\n",
        )
        with (
            mock.patch.object(rc.subprocess, "run", return_value=fake_proc),
            mock.patch.object(
                rc.urllib.request,
                "urlopen",
                side_effect=AssertionError("urllib fallback must not run after authenticated 404"),
            ),
            self.assertRaises(urllib.error.HTTPError) as ctx,
        ):
            rc._api_get("repos/qdrant/qdrant/issues/comments/7895376457")
        try:
            self.assertEqual(ctx.exception.code, 404)
            self.assertEqual(str(ctx.exception), "HTTP Error 404: Not Found")
        finally:
            ctx.exception.close()

    def test_api_get_falls_back_to_urllib_when_gh_missing_or_unauthenticated(self) -> None:
        payload = json.dumps({"state": "open", "merged_at": None}).encode("utf-8")

        class FakeResp(io.BytesIO):
            def __enter__(self) -> Self:
                return self

            def __exit__(self, *_args: object) -> None:
                self.close()

        with (
            mock.patch.object(rc.subprocess, "run", side_effect=FileNotFoundError),
            mock.patch.object(rc.urllib.request, "urlopen", return_value=FakeResp(payload)),
        ):
            result = rc._api_get("repos/open-mpi/hwloc/pulls/887")
        self.assertEqual(result["state"], "open")

        unauth_proc = subprocess.CompletedProcess(
            args=["gh", "api", "repos/open-mpi/hwloc/pulls/887"],
            returncode=4,
            stdout="",
            stderr="To get started with GitHub CLI, please run: gh auth login\n",
        )
        with (
            mock.patch.object(rc.subprocess, "run", return_value=unauth_proc),
            mock.patch.object(rc.urllib.request, "urlopen", return_value=FakeResp(payload)),
        ):
            result = rc._api_get("repos/open-mpi/hwloc/pulls/887")
        self.assertEqual(result["state"], "open")

    def test_api_get_validates_item_and_paginated_paths(self) -> None:
        for good_path in (
            "search/issues?q=org%3ABoylenet-Labs+is%3Apr+is%3Amerged+is%3Apublic&per_page=100&page=2",
            "orgs/Boylenet-Labs/repos?type=public&per_page=100&page=1",
            "repos/Boylenet-Labs/triad/pulls?state=closed&per_page=100&page=2",
        ):
            self.assertTrue(rc._is_valid_api_path(good_path), good_path)

        for bad_path in (
            "--method=DELETE",
            "repos/a/../pulls/1",
            "repos/../b/pulls/1",
            "repos/./b/pulls/1",
            "repos/a/./issues/1",
            "repos/a/../b/pulls/1",
            "repos/a/b/pulls/\u0661",
            "search/issues?q=foo&per_page=500&page=1",
            "search/issues?q=foo&per_page=100&page=0",
            "search/issues?q=foo&per_page=100&page=1&page=2",
            "search/issues?q=&per_page=100&page=1",
            "search/issues?q=foo&per_page=100&page=1&extra=1",
            "orgs/Boylenet-Labs/repos?type=private&per_page=100&page=1",
            "repos/Boylenet-Labs/triad/pulls?state=all&per_page=100&page=1",
            "repos/Boylenet-Labs/triad/pulls?state=closed&per_page=100&page=1#frag",
            "repos/Boylenet-Labs/triad/pulls?state=closed\n&per_page=100&page=1",
            "repos/a\\b/c/pulls/1",
        ):
            with self.assertRaises(ValueError, msg=bad_path):
                rc._api_get(bad_path)

        with self.assertRaises(ValueError):
            rc.count_org_merged_prs_rest("../bad", fetch_fn=lambda _: [])

    def test_cli_exit_codes_for_200_404_and_500(self) -> None:
        catalog = {
            "schema": "boylenet.labs.contributions_catalog.v1",
            "items": [
                {
                    "repo": "qdrant/qdrant#11838",
                    "scope": "external",
                    "upstream_state": "open",
                    "url": "https://github.com/qdrant/qdrant/pull/11838#issuecomment-7895376457",
                },
                {
                    "repo": "open-mpi/hwloc#887",
                    "scope": "external",
                    "upstream_state": "open",
                    "url": "https://github.com/open-mpi/hwloc/pull/887",
                },
            ],
        }

        def fetch_200_and_404(api_path: str) -> dict[str, object]:
            if "7895376457" in api_path:
                raise _http_error(api_path, 404, "Not Found")
            return {"state": "closed", "merged_at": "2026-12-21T16:15:51Z"}

        def fetch_500(api_path: str) -> dict[str, object]:
            raise _http_error(api_path, 500, "Internal Server Error")

        with tempfile.TemporaryDirectory() as tmpdir:
            catalog_path = Path(tmpdir) / "catalog.json"
            original_text = json.dumps(catalog, indent=2) + "\n"
            catalog_path.write_text(original_text, encoding="utf-8")

            # Dry-run with 200 + 404 warning -> exit 0, valid JSON on stdout, warning on stderr, file unchanged
            out_buf, err_buf = io.StringIO(), io.StringIO()
            with (
                mock.patch.object(rc, "_api_get", side_effect=fetch_200_and_404),
                contextlib.redirect_stdout(out_buf),
                contextlib.redirect_stderr(err_buf),
            ):
                exit_code = rc.main(["--catalog", str(catalog_path), "--dry-run"])
            self.assertEqual(exit_code, 0)
            summary = json.loads(out_buf.getvalue())
            self.assertEqual(summary["errors"], [])
            self.assertEqual(len(summary["warnings"]), 1)
            self.assertEqual(summary["warnings"][0]["http_status"], 404)
            self.assertIn("WARNING [upstream_not_found] qdrant/qdrant#11838", err_buf.getvalue())
            self.assertEqual(catalog_path.read_text(encoding="utf-8"), original_text)

            # --fail-on-warnings escalates 404 warning to exit 1
            out_buf, err_buf = io.StringIO(), io.StringIO()
            with (
                mock.patch.object(rc, "_api_get", side_effect=fetch_200_and_404),
                contextlib.redirect_stdout(out_buf),
                contextlib.redirect_stderr(err_buf),
            ):
                exit_code = rc.main(
                    ["--catalog", str(catalog_path), "--dry-run", "--fail-on-warnings"]
                )
            self.assertEqual(exit_code, 1)

            # Write mode with 200 + 404 warning -> exit 0, preserves 404 item, updates 200 item
            out_buf, err_buf = io.StringIO(), io.StringIO()
            with (
                mock.patch.object(rc, "_api_get", side_effect=fetch_200_and_404),
                contextlib.redirect_stdout(out_buf),
                contextlib.redirect_stderr(err_buf),
            ):
                exit_code = rc.main(["--catalog", str(catalog_path)])
            self.assertEqual(exit_code, 0)
            written = json.loads(catalog_path.read_text(encoding="utf-8"))
            self.assertEqual(written["items"][0]["upstream_state"], "open")
            self.assertFalse(written["items"][0]["live_verified"])
            self.assertEqual(written["items"][1]["upstream_state"], "merged")

            # Non-404 error (500) -> exit 1 and does not overwrite catalog
            before_err_text = catalog_path.read_text(encoding="utf-8")
            out_buf, err_buf = io.StringIO(), io.StringIO()
            with (
                mock.patch.object(rc, "_api_get", side_effect=fetch_500),
                contextlib.redirect_stdout(out_buf),
                contextlib.redirect_stderr(err_buf),
            ):
                exit_code = rc.main(["--catalog", str(catalog_path)])
            self.assertEqual(exit_code, 1)
            self.assertEqual(catalog_path.read_text(encoding="utf-8"), before_err_text)

    def test_cli_discovery_and_org_pagination_dry_run(self) -> None:
        catalog = {
            "schema": "boylenet.labs.contributions_catalog.v1",
            "counts": {"org_merged_total": 25},
            "items": [
                {
                    "repo": "herumi/xbyak#282",
                    "ext_repo": "herumi/xbyak",
                    "item_class": "pr",
                    "scope": "external",
                    "state": "submitted",
                    "upstream_state": "open",
                    "url": "https://github.com/herumi/xbyak/pull/282",
                },
                {
                    "repo": "qdrant/qdrant#11838",
                    "ext_repo": "qdrant/qdrant",
                    "item_class": "comment",
                    "scope": "external",
                    "state": "submitted",
                    "upstream_state": "open",
                    "url": "https://github.com/qdrant/qdrant/pull/11838#issuecomment-7895376457",
                },
            ],
        }
        ext_q = urllib.parse.quote("is:pr author:mcboyle -org:Boylenet-Labs is:public", safe="")
        org_q = urllib.parse.quote("org:Boylenet-Labs is:pr is:merged is:public", safe="")
        responses: dict[str, object] = {
            "repos/herumi/xbyak/pulls/282": _rest_pr_item(
                "herumi", "xbyak", 282, title="cap CPUID", state="closed", merged=False, closed_at="2026-12-21T02:18:52Z"
            ),
            f"search/issues?q={ext_q}&per_page=100&page=1": {
                "total_count": 1,
                "incomplete_results": False,
                "items": [
                    _search_pr_item("numactl", "numactl", 293, title="weighted interleave", state="closed", merged_at="2026-12-21T20:24:27Z")
                ],
            },
            "repos/numactl/numactl/pulls/293": _rest_pr_item(
                "numactl", "numactl", 293, title="weighted interleave", state="closed", merged=True, merged_at="2026-12-21T20:24:27Z"
            ),
            "orgs/Boylenet-Labs/repos?type=public&per_page=100&page=1": [{"name": "triad", "private": False}],
            "repos/Boylenet-Labs/triad/pulls?state=closed&per_page=100&page=1": [
                _rest_pr_item("Boylenet-Labs", "triad", i, title=f"PR {i}", state="closed", merged=True, merged_at="2026-12-20T00:00:00Z")
                for i in range(1, 101)
            ],
            "repos/Boylenet-Labs/triad/pulls?state=closed&per_page=100&page=2": [
                _rest_pr_item("Boylenet-Labs", "triad", i, title=f"PR {i}", state="closed", merged=True, merged_at="2026-12-20T00:00:00Z")
                for i in range(101, 124)
            ],
            f"search/issues?q={org_q}&per_page=100&page=1": {
                "total_count": 122,
                "incomplete_results": False,
                "items": [
                    _search_pr_item("Boylenet-Labs", "triad", i, title=f"PR {i}", state="closed", merged_at="2026-12-20T00:00:00Z")
                    for i in range(1, 101)
                ],
            },
            f"search/issues?q={org_q}&per_page=100&page=2": {
                "total_count": 122,
                "incomplete_results": False,
                "items": [
                    _search_pr_item("Boylenet-Labs", "triad", i, title=f"PR {i}", state="closed", merged_at="2026-12-20T00:00:00Z")
                    for i in range(101, 123)
                ],
            },
        }

        def fake_fetch(api_path: str) -> object:
            if api_path == "repos/qdrant/qdrant/issues/comments/7895376457":
                raise _http_error(api_path, 404, "Not Found")
            return responses[api_path]

        with tempfile.TemporaryDirectory() as tmpdir:
            catalog_path = Path(tmpdir) / "catalog.json"
            original_text = json.dumps(catalog, indent=2) + "\n"
            catalog_path.write_text(original_text, encoding="utf-8")

            out_buf, err_buf = io.StringIO(), io.StringIO()
            with (
                mock.patch.object(rc, "_api_get", side_effect=fake_fetch),
                contextlib.redirect_stdout(out_buf),
                contextlib.redirect_stderr(err_buf),
            ):
                exit_code = rc.main(
                    [
                        "--catalog",
                        str(catalog_path),
                        "--dry-run",
                        "--discover-external",
                        "--discover-org-merged",
                        "--org-count-mode",
                        "both",
                    ]
                )
            self.assertEqual(exit_code, 0)
            summary = json.loads(out_buf.getvalue())
            self.assertEqual(summary["errors"], [])
            self.assertEqual(len(summary["warnings"]), 1)
            self.assertEqual(len(summary["closed_unmerged_prs"]), 1)
            self.assertEqual(summary["counts"]["external_prs_closed_unmerged"], 1)
            self.assertEqual(summary["counts"]["external_prs_merged"], 1)
            self.assertEqual(summary["counts"]["external_unverified"], 1)
            self.assertEqual(summary["counts"]["unique_external_repos_verified"], 2)
            self.assertEqual(summary["counts"]["org_merged_total"], 123)
            self.assertEqual(summary["org_merged_counts"]["rest_vs_search_delta"], 1)
            self.assertEqual(catalog_path.read_text(encoding="utf-8"), original_text)

    def test_real_catalog_offline_smoke(self) -> None:
        out_buf = io.StringIO()
        with contextlib.redirect_stdout(out_buf):
            exit_code = rc.main(
                [
                    "--catalog",
                    str(REPO_ROOT / "data" / "contributions_catalog.json"),
                    "--offline-smoke",
                ]
            )
        self.assertEqual(exit_code, 0)
        summary = json.loads(out_buf.getvalue())
        self.assertTrue(summary["ok"])
        self.assertGreaterEqual(summary["external_mapped"], 20)


if __name__ == "__main__":
    unittest.main()
