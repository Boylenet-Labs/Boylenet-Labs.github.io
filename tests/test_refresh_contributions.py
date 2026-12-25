"""Unit tests for scripts/refresh_contributions.py."""

from __future__ import annotations

import contextlib
import io
import json
import subprocess
import tempfile
import unittest
import urllib.error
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
        self.assertTrue(items[0]["live_verified"])
        self.assertTrue(items[1]["live_verified"])
        self.assertEqual(items[2]["upstream_state"], "pending")
        self.assertEqual(items[2]["referenced_upstream_state"], "open")
        self.assertTrue(items[2]["live_verified"])

    def test_http_404_handled_gracefully_with_structured_warning_and_preserved_state(self) -> None:
        catalog = {
            "schema": "boylenet.labs.contributions_catalog.v1",
            "items": [
                {
                    "repo": "qdrant/qdrant#11838",
                    "scope": "external",
                    "state": "submitted",
                    "state_label": "Technical Comment Posted",
                    "title": "Review catch: missing memoryBarrierBuffer() at run_insert_vector.comp:117",
                    "upstream_state": "open",
                    "url": "https://github.com/qdrant/qdrant/pull/11838#issuecomment-7895376457",
                },
                {
                    "repo": "open-mpi/hwloc#888",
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

    def test_api_get_rejects_invalid_api_path(self) -> None:
        for bad_path in (
            "--method=DELETE",
            "repos/a/../pulls/1",
            "repos/../b/pulls/1",
            "repos/./b/pulls/1",
            "repos/a/./issues/1",
            "repos/a/../b/pulls/1",
            "repos/a/b/pulls/\u0661",
        ):
            with self.assertRaises(ValueError, msg=bad_path):
                rc._api_get(bad_path)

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
