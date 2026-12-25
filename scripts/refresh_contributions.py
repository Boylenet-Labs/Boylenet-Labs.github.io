#!/usr/bin/env python3
"""Read-only GitHub contribution catalog refresher for Boylenet Labs.

Queries GitHub REST API strictly read-only (via `gh api` when authenticated,
otherwise unauthenticated urllib) and compares live PR/issue/comment states
against `data/contributions_catalog.json`.

Usage:
  python3 scripts/refresh_contributions.py --catalog data/contributions_catalog.json --dry-run
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import UTC, datetime
from email.message import Message
from pathlib import Path
from typing import Any

NOT_FOUND_HTTP_CODES = frozenset({404, 410})
_GH_HTTP_FALLBACK_CODES = frozenset({401})
_VALID_API_PATH_RE = re.compile(
    r"^repos/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/(?:pulls/[0-9]+|issues/[0-9]+|issues/comments/[0-9]+)$",
    re.ASCII,
)
_GH_STDERR_HTTP_RE = re.compile(r"\(HTTP ([0-9]{3})\)", re.ASCII)


def _is_valid_api_path(api_path: str) -> bool:
    if not _VALID_API_PATH_RE.fullmatch(api_path):
        return False
    return all(segment not in {".", ".."} for segment in api_path.split("/"))


def _parse_gh_http_error(stdout: str, stderr: str) -> tuple[int, str] | None:
    raw = stdout.strip()
    if raw:
        try:
            payload = json.loads(raw)
        except json.JSONDecodeError:
            payload = None
        if isinstance(payload, dict) and payload.get("status") is not None:
            try:
                status_code = int(str(payload["status"]))
            except ValueError:
                status_code = 0
            if 100 <= status_code <= 599:
                message = str(payload.get("message") or "HTTP Error")
                return status_code, message

    match = _GH_STDERR_HTTP_RE.search(stderr)
    if match:
        status_code = int(match.group(1))
        message = _GH_STDERR_HTTP_RE.sub("", stderr).strip()
        message = message.removeprefix("gh:").strip() or "HTTP Error"
        return status_code, message
    return None


def _api_get(api_path: str, *, use_gh: bool = True) -> dict[str, Any]:
    normalized = api_path.lstrip("/")
    if not _is_valid_api_path(normalized):
        raise ValueError(f"Unsupported GitHub API path: {api_path!r}")
    url = f"https://api.github.com/{normalized}"

    if use_gh:
        try:
            proc = subprocess.run(
                ["gh", "api", normalized],
                capture_output=True,
                text=True,
                check=False,
            )
        except FileNotFoundError:
            proc = None
        if proc is not None:
            if proc.returncode == 0 and proc.stdout.strip():
                return json.loads(proc.stdout)
            parsed_err = _parse_gh_http_error(proc.stdout, proc.stderr)
            if parsed_err is not None:
                status_code, message = parsed_err
                if status_code not in _GH_HTTP_FALLBACK_CODES:
                    raise urllib.error.HTTPError(
                        url, status_code, message, hdrs=Message(), fp=None
                    )

    req = urllib.request.Request(
        url,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": "boylenet-labs-refresh/1.0",
        },
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _github_url_to_api_path(url: str) -> str | None:
    parsed = urllib.parse.urlsplit(url.strip())
    if parsed.scheme != "https" or parsed.netloc != "github.com":
        return None
    parts = [part for part in parsed.path.split("/") if part]
    if len(parts) < 4:
        return None
    owner, repo, kind, number = parts[0], parts[1], parts[2], parts[3]
    if owner in {".", ".."} or repo in {".", ".."}:
        return None

    if parsed.fragment.startswith("issuecomment-"):
        if kind not in {"pull", "issues"}:
            return None
        cid = parsed.fragment.removeprefix("issuecomment-")
        api_path = f"repos/{owner}/{repo}/issues/comments/{cid}"
    elif kind == "pull":
        api_path = f"repos/{owner}/{repo}/pulls/{number}"
    elif kind == "issues":
        api_path = f"repos/{owner}/{repo}/issues/{number}"
    else:
        return None

    return api_path if _is_valid_api_path(api_path) else None


def compute_refresh_report(
    catalog: dict[str, Any],
    *,
    fetch_fn: Any = None,
    now_utc: str | None = None,
) -> dict[str, Any]:
    fetch = _api_get if fetch_fn is None else fetch_fn
    ts = now_utc or datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    updates: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []
    refreshed_items: list[dict[str, Any]] = []

    for item in catalog.get("items", []):
        copy_item = dict(item)
        url = str(item.get("url") or "")
        api_path = _github_url_to_api_path(url)
        if not api_path:
            refreshed_items.append(copy_item)
            continue
        try:
            data = fetch(api_path)
            if "#issuecomment-" in url:
                copy_item["live_verified"] = bool(data.get("html_url"))
            elif copy_item.get("scope") == "local_pending":
                # Local drafts may reference an existing upstream issue/PR owned by someone else;
                # verify reachability without overwriting our submission state.
                copy_item["live_verified"] = True
                copy_item["referenced_upstream_state"] = (
                    "merged" if data.get("merged_at") else str(data.get("state") or "open")
                )
            else:
                copy_item["live_verified"] = True
                new_state = "merged" if data.get("merged_at") else str(data.get("state") or "open")
                prev_state = copy_item.get("upstream_state", "open")
                if new_state != prev_state:
                    updates.append(
                        {"repo": item.get("repo"), "from": prev_state, "to": new_state, "url": url}
                    )
                copy_item["upstream_state"] = new_state
        except urllib.error.HTTPError as exc:
            exc.close()
            if exc.code in NOT_FOUND_HTTP_CODES:
                # Preserve existing catalog metadata intact when an upstream thread or
                # comment becomes unavailable (404/410) instead of failing the run or
                # fabricating a replacement state.
                copy_item["live_verified"] = False
                warnings.append(
                    {
                        "repo": str(item.get("repo")),
                        "url": url,
                        "api_path": api_path,
                        "http_status": exc.code,
                        "reason": "upstream_gone" if exc.code == 410 else "upstream_not_found",
                        "action": "preserved_existing",
                        "error": str(exc),
                    }
                )
            else:
                errors.append({"repo": str(item.get("repo")), "url": url, "error": str(exc)})
        except (OSError, urllib.error.URLError, json.JSONDecodeError, ValueError) as exc:
            errors.append({"repo": str(item.get("repo")), "url": url, "error": str(exc)})
        refreshed_items.append(copy_item)

    return {
        "schema": catalog.get("schema", "boylenet.labs.contributions_catalog.v1"),
        "checked_utc": ts,
        "updates": updates,
        "warnings": warnings,
        "errors": errors,
        "items_checked": len(refreshed_items),
        "updated_catalog": {**catalog, "last_synced_utc": ts, "items": refreshed_items},
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--dry-run", action="store_true", help="Report changes without mutating files")
    parser.add_argument("--offline-smoke", action="store_true", help="Validate parsing & mapping without network calls")
    parser.add_argument(
        "--fail-on-warnings",
        action="store_true",
        help="Exit non-zero if any upstream items return HTTP 404/410 warnings",
    )
    args = parser.parse_args(argv)

    catalog = json.loads(args.catalog.read_text(encoding="utf-8"))
    if args.offline_smoke:
        mapped = {
            item["repo"]: _github_url_to_api_path(item["url"])
            for item in catalog.get("items", [])
            if item.get("scope") == "external"
        }
        print(json.dumps({"mode": "offline_smoke", "external_mapped": len(mapped), "ok": all(mapped.values())}, indent=2))
        return 0 if all(mapped.values()) else 1

    report = compute_refresh_report(catalog)
    summary = {k: v for k, v in report.items() if k != "updated_catalog"}
    print(json.dumps(summary, indent=2))
    for warn in report["warnings"]:
        print(
            f"WARNING [{warn['reason']}] {warn['repo']} ({warn['url']}): "
            f"HTTP {warn['http_status']} — {warn['action']}",
            file=sys.stderr,
        )
    if not args.dry_run and not report["errors"]:
        args.catalog.write_text(json.dumps(report["updated_catalog"], indent=2) + "\n", encoding="utf-8")
    if report["errors"]:
        return 1
    if args.fail_on_warnings and report["warnings"]:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
