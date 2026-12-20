#!/usr/bin/env python3
"""Read-only GitHub contribution catalog refresher for Boylenet Labs.

Queries GitHub REST API strictly read-only (via `gh api` when authenticated,
otherwise unauthenticated urllib) and compares live PR/issue/comment states
against `dist/data/contributions_catalog.json`.

Usage:
  python3 scripts/refresh_contributions.py --catalog dist/data/contributions_catalog.json --dry-run
"""

from __future__ import annotations

import argparse
import json
import subprocess
import urllib.error
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from typing import Any


def _api_get(api_path: str, *, use_gh: bool = True) -> dict[str, Any]:
    if use_gh:
        proc = subprocess.run(
            ["gh", "api", api_path],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            return json.loads(proc.stdout)
    url = f"https://api.github.com/{api_path.lstrip('/')}"
    req = urllib.request.Request(url, headers={"User-Agent": "boylenet-labs-refresh/1.0"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _github_url_to_api_path(url: str) -> str | None:
    if "#issuecomment-" in url:
        base, cid = url.split("#issuecomment-", 1)
        parts = base.removeprefix("https://github.com/").split("/")
        if len(parts) >= 2:
            return f"repos/{parts[0]}/{parts[1]}/issues/comments/{cid}"
        return None
    if "/pull/" in url:
        parts = url.removeprefix("https://github.com/").split("/")
        if len(parts) >= 4:
            return f"repos/{parts[0]}/{parts[1]}/pulls/{parts[3]}"
    if "/issues/" in url:
        parts = url.removeprefix("https://github.com/").split("/")
        if len(parts) >= 4:
            return f"repos/{parts[0]}/{parts[1]}/issues/{parts[3]}"
    return None


def compute_refresh_report(
    catalog: dict[str, Any],
    *,
    fetch_fn: Any = _api_get,
    now_utc: str | None = None,
) -> dict[str, Any]:
    ts = now_utc or datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    updates: list[dict[str, Any]] = []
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
            data = fetch_fn(api_path)
            if "#issuecomment-" in url:
                copy_item["live_verified"] = bool(data.get("html_url"))
            elif copy_item.get("scope") == "local_pending":
                # Local drafts may reference an existing upstream issue/PR owned by someone else;
                # verify reachability without overwriting our submission state.
                copy_item["referenced_upstream_state"] = (
                    "merged" if data.get("merged_at") else str(data.get("state") or "open")
                )
            else:
                new_state = "merged" if data.get("merged_at") else str(data.get("state") or "open")
                prev_state = copy_item.get("upstream_state", "open")
                if new_state != prev_state:
                    updates.append(
                        {"repo": item.get("repo"), "from": prev_state, "to": new_state, "url": url}
                    )
                copy_item["upstream_state"] = new_state
        except (OSError, urllib.error.URLError, json.JSONDecodeError, ValueError) as exc:
            errors.append({"repo": str(item.get("repo")), "url": url, "error": str(exc)})
        refreshed_items.append(copy_item)

    return {
        "schema": catalog.get("schema", "boylenet.labs.contributions_catalog.v1"),
        "checked_utc": ts,
        "updates": updates,
        "errors": errors,
        "items_checked": len(refreshed_items),
        "updated_catalog": {**catalog, "last_synced_utc": ts, "items": refreshed_items},
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--dry-run", action="store_true", help="Report changes without mutating files")
    parser.add_argument("--offline-smoke", action="store_true", help="Validate parsing & mapping without network calls")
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
    if not args.dry_run and not report["errors"]:
        args.catalog.write_text(json.dumps(report["updated_catalog"], indent=2) + "\n", encoding="utf-8")
    return 0 if not report["errors"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
