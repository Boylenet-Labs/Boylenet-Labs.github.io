#!/usr/bin/env python3
"""Read-only GitHub contribution catalog refresher for Boylenet Labs.

Queries GitHub REST API strictly read-only (via `gh api` when authenticated,
otherwise unauthenticated urllib) and compares live PR/issue/comment states
against `data/contributions_catalog.json`.

Supports:
- Distinct PR state tracking for `MERGED`, `OPEN`, and `CLOSED_UNMERGED`
  (preserving any `upstream_fix_ref` / `side_effect_upstream_fix_commit` data).
- Optional paginated external PR discovery (`--discover-external`) via GitHub
  Search API with optional per-PR REST enrichment.
- Optional org merged PR enumeration (`--discover-org-merged`) supporting
  exact REST per-repo pagination and paginated GitHub Search API (`>100`).
- Graceful `HTTP 404`/`410` handling without crashing or inventing claims.

Usage:
  python3 scripts/refresh_contributions.py --catalog data/contributions_catalog.json --dry-run
  python3 scripts/refresh_contributions.py --catalog data/contributions_catalog.json --dry-run --discover-external --discover-org-merged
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

DEFAULT_AUTHOR = "mcboyle"
DEFAULT_ORG = "Boylenet-Labs"
DEFAULT_PER_PAGE = 100
DEFAULT_SEARCH_MAX_PAGES = 10
DEFAULT_REST_MAX_PAGES = 50
GITHUB_SEARCH_CAP = 1000

NOT_FOUND_HTTP_CODES = frozenset({404, 410})
_GH_HTTP_FALLBACK_CODES = frozenset({401})
_VALID_GH_NAME_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$", re.ASCII)
_VALID_REPO_SEGMENT_RE = re.compile(r"^[A-Za-z0-9_.-]+$", re.ASCII)
_VALID_API_PATH_RE = re.compile(
    r"^repos/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/(?:pulls/[0-9]+|issues/[0-9]+|issues/comments/[0-9]+)$",
    re.ASCII,
)
_VALID_ORG_REPOS_PATH_RE = re.compile(r"^orgs/[A-Za-z0-9_.-]+/repos$", re.ASCII)
_VALID_REPO_PULLS_PATH_RE = re.compile(
    r"^repos/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/pulls$",
    re.ASCII,
)
_SHORT_UTC_RE = re.compile(
    r"^([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2})(?::[0-9]{2})?Z$",
    re.ASCII,
)
_GH_STDERR_HTTP_RE = re.compile(r"\(HTTP ([0-9]{3})\)", re.ASCII)


def _is_valid_segment(value: str, *, allow_dot: bool = True) -> bool:
    if not value or value in {".", ".."}:
        return False
    if allow_dot:
        return bool(_VALID_REPO_SEGMENT_RE.fullmatch(value))
    return bool(_VALID_GH_NAME_RE.fullmatch(value))


def _is_valid_positive_int_str(raw: str, *, maximum: int) -> bool:
    if not raw or not raw.isascii() or not raw.isdigit():
        return False
    val = int(raw)
    return 1 <= val <= maximum


def _is_valid_api_path(api_path: str) -> bool:
    if not api_path or "\\" in api_path or "#" in api_path:
        return False
    if any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in api_path):
        return False
    path_part, sep, query_part = api_path.partition("?")
    if "?" in query_part:
        return False
    if any(segment in {"", ".", ".."} for segment in path_part.split("/")):
        return False

    if not sep:
        return bool(_VALID_API_PATH_RE.fullmatch(path_part))

    if not query_part:
        return False
    try:
        params = urllib.parse.parse_qs(query_part, keep_blank_values=False, strict_parsing=True)
    except ValueError:
        return False
    if any(len(vals) != 1 for vals in params.values()):
        return False
    flat = {key: vals[0] for key, vals in params.items()}

    if not _is_valid_positive_int_str(flat.get("per_page", ""), maximum=100):
        return False
    if not _is_valid_positive_int_str(flat.get("page", ""), maximum=1000):
        return False

    if path_part == "search/issues":
        if set(flat) != {"q", "per_page", "page"}:
            return False
        query = flat["q"].strip()
        return bool(query) and not any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in query)

    if _VALID_ORG_REPOS_PATH_RE.fullmatch(path_part):
        return set(flat) == {"type", "per_page", "page"} and flat["type"] == "public"

    if _VALID_REPO_PULLS_PATH_RE.fullmatch(path_part):
        return set(flat) == {"state", "per_page", "page"} and flat["state"] == "closed"

    return False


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


def _api_get(api_path: str, *, use_gh: bool = True) -> Any:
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


def _parse_pr_url(url: str) -> tuple[str, str, int] | None:
    parsed = urllib.parse.urlsplit(url.strip())
    if parsed.scheme != "https" or parsed.netloc != "github.com" or parsed.fragment:
        return None
    parts = [part for part in parsed.path.split("/") if part]
    if len(parts) != 4 or parts[2] != "pull":
        return None
    owner, repo, _, number = parts
    if not (_is_valid_segment(owner) and _is_valid_segment(repo)):
        return None
    if not number.isascii() or not number.isdigit():
        return None
    return owner, repo, int(number)


def _canonical_pr_key(url: str) -> str | None:
    parsed = _parse_pr_url(url)
    if parsed is None:
        return None
    owner, repo, number = parsed
    return f"{owner.lower()}/{repo.lower()}#{number}"


def _is_pr_item(item: dict[str, Any]) -> bool:
    if item.get("item_class") == "pr":
        return True
    if item.get("item_class") in {"issue", "comment", "local", "org_pr"}:
        return False
    return _parse_pr_url(str(item.get("url") or "")) is not None


def _is_merged_payload(data: dict[str, Any]) -> bool:
    if data.get("merged") is True or bool(data.get("merged_at")):
        return True
    pr_meta = data.get("pull_request")
    return isinstance(pr_meta, dict) and bool(pr_meta.get("merged_at"))


def _extract_merged_at(data: dict[str, Any]) -> str | None:
    if data.get("merged_at"):
        return str(data["merged_at"])
    pr_meta = data.get("pull_request")
    if isinstance(pr_meta, dict) and pr_meta.get("merged_at"):
        return str(pr_meta["merged_at"])
    return None


def _classify_upstream_state(data: dict[str, Any]) -> str:
    if _is_merged_payload(data):
        return "merged"
    raw = str(data.get("state") or "open").strip().lower()
    if raw in {"open", "closed"}:
        return raw
    return raw


def _pr_state_token(upstream_state: str) -> str:
    if upstream_state == "merged":
        return "MERGED"
    if upstream_state in {"closed", "closed_unmerged"}:
        return "CLOSED_UNMERGED"
    if upstream_state == "open":
        return "OPEN"
    return upstream_state.upper()


def _format_short_utc(timestamp: str | None) -> str | None:
    if not timestamp:
        return None
    match = _SHORT_UTC_RE.fullmatch(timestamp.strip())
    if not match:
        return None
    return f"{match.group(1)}Z"


def _extract_upstream_fix_ref(item: dict[str, Any]) -> Any:
    if item.get("upstream_fix_ref") is not None:
        return item["upstream_fix_ref"]
    if item.get("side_effect_upstream_fix_commit") is not None:
        return item["side_effect_upstream_fix_commit"]
    fix_commit = item.get("upstream_fix_commit")
    fix_url = item.get("upstream_fix_url")
    if fix_commit is not None or fix_url is not None:
        ref: dict[str, Any] = {}
        if fix_commit is not None:
            ref["sha"] = fix_commit
        if fix_url is not None:
            ref["url"] = fix_url
        return ref
    return None


def _make_warning(
    *,
    repo: str,
    url: str,
    api_path: str,
    http_status: int | None,
    reason: str,
    action: str,
    error: str,
) -> dict[str, Any]:
    warning: dict[str, Any] = {
        "repo": repo,
        "url": url,
        "api_path": api_path,
        "reason": reason,
        "action": action,
        "error": error,
    }
    if http_status is not None:
        warning["http_status"] = http_status
    return warning


def _apply_pr_metadata(
    target: dict[str, Any],
    data: dict[str, Any],
    *,
    new_state: str,
    prev_state: str | None,
    is_external: bool,
) -> None:
    target["upstream_state"] = new_state
    target["pr_state"] = _pr_state_token(new_state)
    target["merged"] = new_state == "merged"

    merged_at = _extract_merged_at(data)
    if new_state == "merged":
        if merged_at:
            target["merged_at"] = merged_at
        if data.get("merge_commit_sha"):
            target["merge_commit"] = str(data["merge_commit_sha"])
        if data.get("closed_at"):
            target["closed_at"] = str(data["closed_at"])
        if is_external:
            target["state"] = "merged"
            target["kind"] = "Merged PR"
            if prev_state != "merged" or not target.get("state_label"):
                short_ts = _format_short_utc(merged_at)
                target["state_label"] = (
                    f"Merged Upstream ({short_ts})" if short_ts else "Merged Upstream"
                )
    elif new_state == "closed":
        target.pop("merged_at", None)
        target.pop("merge_commit", None)
        if data.get("closed_at"):
            target["closed_at"] = str(data["closed_at"])
        if is_external:
            if target.get("state") not in {"closed", "closed_unmerged"}:
                target["state"] = "closed_unmerged"
            if prev_state not in {"closed", "closed_unmerged"} or not target.get("kind"):
                target["kind"] = "Closed PR (Unmerged)"
            if prev_state not in {"closed", "closed_unmerged"} or not target.get("state_label"):
                short_ts = _format_short_utc(
                    str(data["closed_at"]) if data.get("closed_at") else None
                )
                target["state_label"] = (
                    f"Closed Unmerged ({short_ts})" if short_ts else "Closed Unmerged"
                )
    elif new_state == "open":
        target.pop("merged_at", None)
        target.pop("merge_commit", None)
        target.pop("closed_at", None)
        if isinstance(data.get("draft"), bool):
            target["draft"] = data["draft"]
        if is_external:
            target["state"] = str(target.get("state") or "submitted")
            if prev_state in {None, "merged", "closed", "closed_unmerged"}:
                target["state"] = "submitted"
            if prev_state != "open" or not target.get("kind"):
                target["kind"] = "Open PR (Draft)" if data.get("draft") is True else "Open PR"
            if prev_state != "open" or not target.get("state_label"):
                target["state_label"] = (
                    "PR Open (Draft)"
                    if data.get("draft") is True
                    else "PR Open (Awaiting Maintainer Review)"
                )


def _search_item_dedup_key(item: dict[str, Any]) -> str | None:
    html_url = str(item.get("html_url") or "")
    pr_key = _canonical_pr_key(html_url)
    if pr_key:
        return pr_key
    if html_url:
        return html_url.strip().lower()
    repo_url = str(item.get("repository_url") or "").strip().lower()
    number = item.get("number")
    if repo_url and number is not None:
        return f"{repo_url}#{number}"
    item_id = item.get("id")
    if item_id is not None:
        return f"id:{item_id}"
    return None


def search_issues_paginated(
    query: str,
    *,
    fetch_fn: Any = None,
    per_page: int = DEFAULT_PER_PAGE,
    max_pages: int = DEFAULT_SEARCH_MAX_PAGES,
) -> dict[str, Any]:
    """Paginate GitHub Search API `/search/issues` beyond 100 items safely."""
    clean_query = query.strip()
    if not clean_query:
        raise ValueError("Search query must not be empty")
    if not (1 <= per_page <= 100):
        raise ValueError(f"per_page must be in 1..100, got {per_page}")
    if max_pages < 1:
        raise ValueError(f"max_pages must be >= 1, got {max_pages}")

    fetch = _api_get if fetch_fn is None else fetch_fn
    encoded_q = urllib.parse.quote(clean_query, safe="")
    collected: list[dict[str, Any]] = []
    seen_keys: set[str] = set()
    total_count = 0
    incomplete_results = False
    pages_fetched = 0
    truncated = False

    for page in range(1, max_pages + 1):
        api_path = f"search/issues?q={encoded_q}&per_page={per_page}&page={page}"
        payload = fetch(api_path)
        if not isinstance(payload, dict):
            raise TypeError(f"Unexpected search payload type for {api_path!r}")
        raw_items = payload.get("items")
        if not isinstance(raw_items, list):
            raise TypeError(f"Missing items list in search payload for {api_path!r}")

        pages_fetched += 1
        reported_total = payload.get("total_count")
        if isinstance(reported_total, int) and reported_total >= 0:
            total_count = max(total_count, reported_total)
        if payload.get("incomplete_results") is True:
            incomplete_results = True

        if not raw_items:
            if total_count > len(collected):
                truncated = True
            break

        for entry in raw_items:
            if not isinstance(entry, dict):
                continue
            dedup_key = _search_item_dedup_key(entry)
            if dedup_key is not None:
                if dedup_key in seen_keys:
                    continue
                seen_keys.add(dedup_key)
            collected.append(entry)

        if len(raw_items) < per_page:
            break
        if total_count > 0 and len(collected) >= total_count:
            break
        if page * per_page >= GITHUB_SEARCH_CAP or page == max_pages:
            if total_count == 0 or len(collected) < total_count:
                truncated = True
            break

    if total_count > 0 and len(collected) < total_count:
        truncated = True

    return {
        "query": clean_query,
        "total_count": total_count,
        "returned_count": len(collected),
        "pages_fetched": pages_fetched,
        "incomplete_results": incomplete_results,
        "truncated": truncated,
        "items": collected,
    }


def count_org_merged_prs_rest(
    org: str = DEFAULT_ORG,
    *,
    fetch_fn: Any = None,
    per_page: int = DEFAULT_PER_PAGE,
    max_pages: int = DEFAULT_REST_MAX_PAGES,
) -> dict[str, Any]:
    """Enumerate exact merged PR counts across all public repos in `org` via REST."""
    if not _is_valid_segment(org, allow_dot=False):
        raise ValueError(f"Unsupported GitHub org name: {org!r}")
    if not (1 <= per_page <= 100):
        raise ValueError(f"per_page must be in 1..100, got {per_page}")
    if max_pages < 1:
        raise ValueError(f"max_pages must be >= 1, got {max_pages}")

    fetch = _api_get if fetch_fn is None else fetch_fn
    warnings: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []
    partial = False

    repos: list[str] = []
    seen_repos: set[str] = set()
    repo_list_truncated = False
    for page in range(1, max_pages + 1):
        api_path = f"orgs/{org}/repos?type=public&per_page={per_page}&page={page}"
        payload = fetch(api_path)
        if not isinstance(payload, list):
            raise TypeError(f"Unexpected org repos payload type for {api_path!r}")
        if not payload:
            break
        for repo_obj in payload:
            if not isinstance(repo_obj, dict) or repo_obj.get("private") is True:
                continue
            repo_name = str(repo_obj.get("name") or "").strip()
            if not _is_valid_segment(repo_name):
                continue
            key = repo_name.lower()
            if key in seen_repos:
                continue
            seen_repos.add(key)
            repos.append(repo_name)
        if len(payload) < per_page:
            break
        if page == max_pages:
            repo_list_truncated = True
            partial = True

    per_repo: dict[str, int] = {}
    for repo_name in repos:
        merged_numbers: set[int] = set()
        repo_failed = False
        for page in range(1, max_pages + 1):
            api_path = f"repos/{org}/{repo_name}/pulls?state=closed&per_page={per_page}&page={page}"
            try:
                pulls = fetch(api_path)
            except urllib.error.HTTPError as exc:
                exc.close()
                if exc.code in NOT_FOUND_HTTP_CODES:
                    partial = True
                    repo_failed = True
                    warnings.append(
                        _make_warning(
                            repo=f"{org}/{repo_name}",
                            url=f"https://github.com/{org}/{repo_name}/pulls",
                            api_path=api_path,
                            http_status=exc.code,
                            reason="upstream_gone" if exc.code == 410 else "upstream_not_found",
                            action="skipped_unverified_repo",
                            error=str(exc),
                        )
                    )
                    break
                partial = True
                repo_failed = True
                errors.append(
                    {
                        "repo": f"{org}/{repo_name}",
                        "url": f"https://github.com/{org}/{repo_name}/pulls",
                        "error": str(exc),
                    }
                )
                break
            except (OSError, urllib.error.URLError, json.JSONDecodeError, ValueError, TypeError) as exc:
                partial = True
                repo_failed = True
                errors.append(
                    {
                        "repo": f"{org}/{repo_name}",
                        "url": f"https://github.com/{org}/{repo_name}/pulls",
                        "error": str(exc),
                    }
                )
                break

            if not isinstance(pulls, list):
                partial = True
                repo_failed = True
                errors.append(
                    {
                        "repo": f"{org}/{repo_name}",
                        "url": f"https://github.com/{org}/{repo_name}/pulls",
                        "error": f"Unexpected pulls payload type for {api_path!r}",
                    }
                )
                break
            if not pulls:
                break
            for pr in pulls:
                if not isinstance(pr, dict) or not _is_merged_payload(pr):
                    continue
                number = pr.get("number")
                if isinstance(number, int):
                    merged_numbers.add(number)
            if len(pulls) < per_page:
                break
            if page == max_pages:
                partial = True
        if not repo_failed:
            per_repo[repo_name] = len(merged_numbers)

    total_merged = sum(per_repo.values())
    return {
        "org": org,
        "source": "rest_per_repo",
        "public_repos_count": len(repos),
        "total_merged": total_merged,
        "per_repo": per_repo,
        "repo_list_truncated": repo_list_truncated,
        "partial": partial,
        "warnings": warnings,
        "errors": errors,
    }


def _discover_external_prs(
    existing_items: list[dict[str, Any]],
    *,
    author: str,
    org: str,
    fetch_fn: Any,
    enrich_discovered: bool,
    per_page: int,
    max_pages: int,
) -> tuple[list[dict[str, Any]], dict[str, Any], list[dict[str, Any]], list[dict[str, str]]]:
    if not _is_valid_segment(author, allow_dot=False):
        raise ValueError(f"Unsupported GitHub author name: {author!r}")
    if not _is_valid_segment(org, allow_dot=False):
        raise ValueError(f"Unsupported GitHub org name: {org!r}")

    query = f"is:pr author:{author} -org:{org} is:public"
    warnings: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []
    discovered: list[dict[str, Any]] = []

    try:
        search_res = search_issues_paginated(
            query,
            fetch_fn=fetch_fn,
            per_page=per_page,
            max_pages=max_pages,
        )
    except urllib.error.HTTPError as exc:
        exc.close()
        errors.append({"repo": f"author:{author}", "url": f"search:{query}", "error": str(exc)})
        return (
            [],
            {
                "query": query,
                "total_count": None,
                "pages_fetched": 0,
                "incomplete_results": True,
                "truncated": True,
                "discovered_count": 0,
            },
            warnings,
            errors,
        )
    except (OSError, urllib.error.URLError, json.JSONDecodeError, ValueError, TypeError) as exc:
        errors.append({"repo": f"author:{author}", "url": f"search:{query}", "error": str(exc)})
        return (
            [],
            {
                "query": query,
                "total_count": None,
                "pages_fetched": 0,
                "incomplete_results": True,
                "truncated": True,
                "discovered_count": 0,
            },
            warnings,
            errors,
        )

    existing_keys: set[str] = set()
    for item in existing_items:
        key = _canonical_pr_key(str(item.get("url") or ""))
        if key:
            existing_keys.add(key)

    for entry in search_res["items"]:
        if not isinstance(entry, dict) or entry.get("private") is True:
            continue
        html_url = str(entry.get("html_url") or "").strip()
        parsed_pr = _parse_pr_url(html_url)
        if parsed_pr is None:
            continue
        owner, repo, number = parsed_pr
        if owner.lower() == org.lower():
            continue
        key = f"{owner.lower()}/{repo.lower()}#{number}"
        if key in existing_keys:
            continue

        repo_slug = f"{owner}/{repo}"
        repo_key = f"{repo_slug}#{number}"
        pr_data: dict[str, Any] = entry
        if enrich_discovered:
            api_path = f"repos/{owner}/{repo}/pulls/{number}"
            try:
                fetched = fetch_fn(api_path)
            except urllib.error.HTTPError as exc:
                exc.close()
                if exc.code in NOT_FOUND_HTTP_CODES:
                    warnings.append(
                        _make_warning(
                            repo=repo_key,
                            url=html_url,
                            api_path=api_path,
                            http_status=exc.code,
                            reason="upstream_gone" if exc.code == 410 else "upstream_not_found",
                            action="skipped_unverified_discovery",
                            error=str(exc),
                        )
                    )
                    continue
                errors.append({"repo": repo_key, "url": html_url, "error": str(exc)})
                continue
            except (OSError, urllib.error.URLError, json.JSONDecodeError, ValueError, TypeError) as exc:
                errors.append({"repo": repo_key, "url": html_url, "error": str(exc)})
                continue
            if not isinstance(fetched, dict):
                errors.append(
                    {
                        "repo": repo_key,
                        "url": html_url,
                        "error": f"Unexpected PR payload type for {api_path!r}",
                    }
                )
                continue
            pr_data = fetched

        new_state = _classify_upstream_state(pr_data)
        discovered_item: dict[str, Any] = {
            "evidence": (
                "Discovered via GitHub Search API (read-only); closed without merge."
                if new_state == "closed"
                else "Discovered via GitHub Search API (read-only)."
            ),
            "ext_repo": repo_slug,
            "item_class": "pr",
            "live_verified": True,
            "repo": repo_key,
            "scope": "external",
            "title": str(pr_data.get("title") or entry.get("title") or repo_key),
            "url": str(pr_data.get("html_url") or html_url),
        }
        _apply_pr_metadata(
            discovered_item,
            pr_data,
            new_state=new_state,
            prev_state=None,
            is_external=True,
        )
        discovered.append(discovered_item)
        existing_keys.add(key)

    meta = {
        "query": search_res["query"],
        "total_count": search_res["total_count"],
        "pages_fetched": search_res["pages_fetched"],
        "incomplete_results": search_res["incomplete_results"],
        "truncated": search_res["truncated"],
        "discovered_count": len(discovered),
    }
    return discovered, meta, warnings, errors


def _discover_org_merged_counts(
    *,
    org: str,
    mode: str,
    previous_org_merged_total: int | None,
    fetch_fn: Any,
    per_page: int,
    search_max_pages: int,
    rest_max_pages: int,
) -> tuple[dict[str, Any], int | None, list[dict[str, Any]], list[dict[str, str]]]:
    warnings: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []
    result: dict[str, Any] = {
        "org": org,
        "mode": mode,
        "previous_org_merged_total": previous_org_merged_total,
    }
    authoritative_total: int | None = None

    if mode in {"rest", "both"}:
        try:
            rest_res = count_org_merged_prs_rest(
                org,
                fetch_fn=fetch_fn,
                per_page=per_page,
                max_pages=rest_max_pages,
            )
            warnings.extend(rest_res["warnings"])
            errors.extend(rest_res["errors"])
            result["rest_per_repo"] = {
                "public_repos_count": rest_res["public_repos_count"],
                "total_merged": rest_res["total_merged"],
                "per_repo": rest_res["per_repo"],
                "repo_list_truncated": rest_res["repo_list_truncated"],
                "partial": rest_res["partial"],
            }
            if not rest_res["partial"] and not rest_res["errors"]:
                authoritative_total = rest_res["total_merged"]
            else:
                warnings.append(
                    _make_warning(
                        repo=org,
                        url=f"https://github.com/orgs/{org}/repositories",
                        api_path=f"orgs/{org}/repos?type=public&per_page={per_page}&page=1",
                        http_status=None,
                        reason="org_rest_enumeration_partial",
                        action="preserved_existing_org_count",
                        error="REST per-repo enumeration was partial; existing org count preserved.",
                    )
                )
        except urllib.error.HTTPError as exc:
            exc.close()
            errors.append({"repo": org, "url": f"orgs/{org}/repos", "error": str(exc)})
        except (OSError, urllib.error.URLError, json.JSONDecodeError, ValueError, TypeError) as exc:
            errors.append({"repo": org, "url": f"orgs/{org}/repos", "error": str(exc)})

    if mode in {"search", "both"}:
        query = f"org:{org} is:pr is:merged is:public"
        try:
            search_res = search_issues_paginated(
                query,
                fetch_fn=fetch_fn,
                per_page=per_page,
                max_pages=search_max_pages,
            )
            result["search_api"] = {
                "query": search_res["query"],
                "total_count": search_res["total_count"],
                "returned_count": search_res["returned_count"],
                "pages_fetched": search_res["pages_fetched"],
                "incomplete_results": search_res["incomplete_results"],
                "truncated": search_res["truncated"],
            }
            if search_res["truncated"] or search_res["incomplete_results"]:
                warnings.append(
                    _make_warning(
                        repo=org,
                        url=f"https://github.com/search?q={urllib.parse.quote(query, safe='')}",
                        api_path=f"search/issues?q={urllib.parse.quote(query, safe='')}&per_page={per_page}&page=1",
                        http_status=None,
                        reason=(
                            "org_search_truncated"
                            if search_res["truncated"]
                            else "org_search_incomplete"
                        ),
                        action="preserved_existing_org_count",
                        error=(
                            f"Search returned {search_res['returned_count']} of "
                            f"{search_res['total_count']} (incomplete={search_res['incomplete_results']})."
                        ),
                    )
                )
            elif mode == "search":
                authoritative_total = search_res["returned_count"]
        except urllib.error.HTTPError as exc:
            exc.close()
            errors.append({"repo": org, "url": f"search:{query}", "error": str(exc)})
        except (OSError, urllib.error.URLError, json.JSONDecodeError, ValueError, TypeError) as exc:
            errors.append({"repo": org, "url": f"search:{query}", "error": str(exc)})

    result["authoritative_total"] = authoritative_total
    if authoritative_total is not None and previous_org_merged_total is not None:
        result["delta"] = authoritative_total - previous_org_merged_total
    if "rest_per_repo" in result and "search_api" in result:
        result["rest_vs_search_delta"] = (
            result["rest_per_repo"]["total_merged"] - result["search_api"]["returned_count"]
        )
    return result, authoritative_total, warnings, errors


def _compute_counts(
    items: list[dict[str, Any]],
    *,
    existing_counts: dict[str, Any] | None = None,
    org_merged_total_override: int | None = None,
    org_public_repos_override: int | None = None,
) -> dict[str, int]:
    external_comments = 0
    external_comments_verified = 0
    external_github_total = 0
    external_issues = 0
    external_kernel_fixes_merged = 0
    external_prs_closed_unmerged = 0
    external_prs_merged = 0
    external_prs_open = 0
    external_unverified = 0
    local_pending_total = 0
    org_merged_catalog_rows = 0
    unique_github_repos: set[str] = set()
    unique_repos: set[str] = set()
    unique_repos_verified: set[str] = set()

    for item in items:
        scope = item.get("scope")
        if scope == "external":
            external_github_total += 1
            verified = item.get("live_verified") is not False
            if not verified:
                external_unverified += 1
            ext_repo = item.get("ext_repo")
            if ext_repo:
                repo_str = str(ext_repo)
                unique_github_repos.add(repo_str)
                unique_repos.add(repo_str)
                if verified:
                    unique_repos_verified.add(repo_str)
            item_class = item.get("item_class")
            if item_class == "pr" or (item_class is None and _is_pr_item(item)):
                st = str(item.get("upstream_state") or "open").strip().lower()
                if st == "merged":
                    external_prs_merged += 1
                elif st in {"closed", "closed_unmerged"}:
                    external_prs_closed_unmerged += 1
                else:
                    external_prs_open += 1
            elif item_class == "issue":
                external_issues += 1
            elif item_class == "comment":
                external_comments += 1
                if verified:
                    external_comments_verified += 1
        elif scope == "external_kernel":
            ext_repo = item.get("ext_repo")
            if ext_repo:
                unique_repos.add(str(ext_repo))
                if item.get("live_verified") is not False:
                    unique_repos_verified.add(str(ext_repo))
            st = str(item.get("upstream_state") or item.get("state") or "").strip().lower()
            if st == "merged":
                external_kernel_fixes_merged += 1
        elif scope == "local_pending":
            local_pending_total += 1
        elif scope == "org_merged":
            org_merged_catalog_rows += 1

    existing_org_total = (
        existing_counts.get("org_merged_total") if isinstance(existing_counts, dict) else None
    )
    if org_merged_total_override is not None:
        org_merged_total = org_merged_total_override
    elif isinstance(existing_org_total, int):
        org_merged_total = existing_org_total
    else:
        org_merged_total = org_merged_catalog_rows

    counts: dict[str, int] = {
        "external_comments": external_comments,
        "external_comments_verified": external_comments_verified,
        "external_github_total": external_github_total,
        "external_issues": external_issues,
        "external_kernel_fixes_merged": external_kernel_fixes_merged,
        "external_prs_closed_unmerged": external_prs_closed_unmerged,
        "external_prs_merged": external_prs_merged,
        "external_prs_open": external_prs_open,
        "external_prs_submitted": external_prs_open,
        "external_total": external_github_total + external_kernel_fixes_merged,
        "external_unverified": external_unverified,
        "local_pending_total": local_pending_total,
        "org_merged_listed": org_merged_catalog_rows,
        "org_merged_total": org_merged_total,
        "unique_external_github_repos": len(unique_github_repos),
        "unique_external_repos": len(unique_repos),
        "unique_external_repos_verified": len(unique_repos_verified),
    }
    if org_public_repos_override is not None:
        counts["org_public_repos"] = org_public_repos_override
    elif isinstance(existing_counts, dict) and isinstance(existing_counts.get("org_public_repos"), int):
        counts["org_public_repos"] = existing_counts["org_public_repos"]
    return counts


def _collect_closed_unmerged_prs(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for item in items:
        if item.get("scope") != "external" or not _is_pr_item(item):
            continue
        st = str(item.get("upstream_state") or "").strip().lower()
        if st not in {"closed", "closed_unmerged"}:
            continue
        entry: dict[str, Any] = {
            "repo": item.get("repo"),
            "url": item.get("url"),
            "pr_state": "CLOSED_UNMERGED",
            "merged": False,
        }
        if item.get("closed_at"):
            entry["closed_at"] = item["closed_at"]
        fix_ref = _extract_upstream_fix_ref(item)
        if fix_ref is not None:
            entry["upstream_fix_ref"] = fix_ref
        result.append(entry)
    return result


def compute_refresh_report(
    catalog: dict[str, Any],
    *,
    fetch_fn: Any = None,
    now_utc: str | None = None,
    discover_external: bool = False,
    discover_org_merged: bool = False,
    org_count_mode: str = "rest",
    author: str = DEFAULT_AUTHOR,
    org: str = DEFAULT_ORG,
    enrich_discovered: bool = True,
    per_page: int = DEFAULT_PER_PAGE,
    search_max_pages: int = DEFAULT_SEARCH_MAX_PAGES,
    rest_max_pages: int = DEFAULT_REST_MAX_PAGES,
) -> dict[str, Any]:
    if org_count_mode not in {"rest", "search", "both"}:
        raise ValueError(f"Unsupported org_count_mode: {org_count_mode!r}")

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
            if not isinstance(data, dict):
                raise TypeError(f"Unexpected payload type for {api_path!r}")
            if "#issuecomment-" in url:
                copy_item["live_verified"] = bool(data.get("html_url"))
            elif copy_item.get("scope") == "local_pending":
                # Local drafts may reference an existing upstream issue/PR owned by someone else;
                # verify reachability without overwriting our submission state.
                copy_item["live_verified"] = True
                copy_item["referenced_upstream_state"] = _classify_upstream_state(data)
            else:
                copy_item["live_verified"] = True
                new_state = _classify_upstream_state(data)
                raw_prev = str(copy_item.get("upstream_state", "open")).strip().lower()
                canonical_prev = "closed" if raw_prev == "closed_unmerged" else raw_prev
                if new_state != canonical_prev:
                    updates.append(
                        {"repo": item.get("repo"), "from": raw_prev, "to": new_state, "url": url}
                    )
                if _is_pr_item(copy_item):
                    _apply_pr_metadata(
                        copy_item,
                        data,
                        new_state=new_state,
                        prev_state=raw_prev,
                        is_external=(copy_item.get("scope") == "external"),
                    )
                else:
                    copy_item["upstream_state"] = new_state
        except urllib.error.HTTPError as exc:
            exc.close()
            if exc.code in NOT_FOUND_HTTP_CODES:
                # Preserve existing catalog metadata intact when an upstream thread or
                # comment becomes unavailable (404/410) instead of failing the run or
                # fabricating a replacement state.
                copy_item["live_verified"] = False
                warnings.append(
                    _make_warning(
                        repo=str(item.get("repo")),
                        url=url,
                        api_path=api_path,
                        http_status=exc.code,
                        reason="upstream_gone" if exc.code == 410 else "upstream_not_found",
                        action="preserved_existing",
                        error=str(exc),
                    )
                )
            else:
                errors.append({"repo": str(item.get("repo")), "url": url, "error": str(exc)})
        except (OSError, urllib.error.URLError, json.JSONDecodeError, ValueError, TypeError) as exc:
            errors.append({"repo": str(item.get("repo")), "url": url, "error": str(exc)})
        refreshed_items.append(copy_item)

    discovered_external_prs: list[dict[str, Any]] = []
    external_discovery: dict[str, Any] | None = None
    if discover_external:
        discovered_external_prs, external_discovery, disc_warnings, disc_errors = (
            _discover_external_prs(
                refreshed_items,
                author=author,
                org=org,
                fetch_fn=fetch,
                enrich_discovered=enrich_discovered,
                per_page=per_page,
                max_pages=search_max_pages,
            )
        )
        warnings.extend(disc_warnings)
        errors.extend(disc_errors)
        refreshed_items.extend(discovered_external_prs)

    existing_counts = catalog.get("counts") if isinstance(catalog.get("counts"), dict) else None
    previous_org_total = (
        existing_counts.get("org_merged_total")
        if existing_counts and isinstance(existing_counts.get("org_merged_total"), int)
        else None
    )
    org_merged_counts: dict[str, Any] | None = None
    org_override: int | None = None
    if discover_org_merged:
        org_merged_counts, org_override, org_warnings, org_errors = _discover_org_merged_counts(
            org=org,
            mode=org_count_mode,
            previous_org_merged_total=previous_org_total,
            fetch_fn=fetch,
            per_page=per_page,
            search_max_pages=search_max_pages,
            rest_max_pages=rest_max_pages,
        )
        warnings.extend(org_warnings)
        errors.extend(org_errors)

    org_public_repos_override: int | None = None
    if org_merged_counts and "rest_per_repo" in org_merged_counts:
        rest_info = org_merged_counts["rest_per_repo"]
        if not rest_info.get("repo_list_truncated") and isinstance(
            rest_info.get("public_repos_count"), int
        ):
            org_public_repos_override = rest_info["public_repos_count"]

    updated_counts = _compute_counts(
        refreshed_items,
        existing_counts=existing_counts,
        org_merged_total_override=org_override,
        org_public_repos_override=org_public_repos_override,
    )
    closed_unmerged_prs = _collect_closed_unmerged_prs(refreshed_items)

    return {
        "schema": catalog.get("schema", "boylenet.labs.contributions_catalog.v1"),
        "checked_utc": ts,
        "updates": updates,
        "closed_unmerged_prs": closed_unmerged_prs,
        "discovered_external_prs": discovered_external_prs,
        "external_discovery": external_discovery,
        "org_merged_counts": org_merged_counts,
        "counts": updated_counts,
        "warnings": warnings,
        "errors": errors,
        "items_checked": len(refreshed_items),
        "updated_catalog": {
            **catalog,
            "last_synced_utc": ts,
            "counts": updated_counts,
            "items": refreshed_items,
        },
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--dry-run", action="store_true", help="Report changes without mutating files")
    parser.add_argument("--offline-smoke", action="store_true", help="Validate parsing & mapping without network calls")
    parser.add_argument(
        "--discover-external",
        action="store_true",
        help="Discover newly merged, open, or closed external PRs via GitHub Search API",
    )
    parser.add_argument(
        "--discover-org-merged",
        action="store_true",
        help="Enumerate merged PR counts across public org repos (supports >100 pagination)",
    )
    parser.add_argument(
        "--org-count-mode",
        choices=("rest", "search", "both"),
        default="rest",
        help="Org merged PR enumeration backend (default: rest)",
    )
    parser.add_argument("--author", default=DEFAULT_AUTHOR, help="GitHub username for external PR discovery")
    parser.add_argument("--org", default=DEFAULT_ORG, help="GitHub org excluded from external PR discovery")
    parser.add_argument(
        "--no-enrich-discovered",
        action="store_true",
        help="Skip per-PR REST enrichment for newly discovered search items",
    )
    parser.add_argument(
        "--fail-on-warnings",
        action="store_true",
        help="Exit non-zero if any upstream items return HTTP 404/410 or partial-count warnings",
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

    report = compute_refresh_report(
        catalog,
        discover_external=args.discover_external,
        discover_org_merged=args.discover_org_merged,
        org_count_mode=args.org_count_mode,
        author=args.author,
        org=args.org,
        enrich_discovered=not args.no_enrich_discovered,
    )
    summary = {k: v for k, v in report.items() if k != "updated_catalog"}
    print(json.dumps(summary, indent=2))
    for warn in report["warnings"]:
        status = warn.get("http_status")
        detail = f"HTTP {status}" if status is not None else warn["error"]
        print(
            f"WARNING [{warn['reason']}] {warn['repo']} ({warn['url']}): "
            f"{detail} — {warn['action']}",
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
