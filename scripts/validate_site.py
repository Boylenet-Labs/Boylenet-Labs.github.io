#!/usr/bin/env python3
"""Static site quality, hygiene, and public sanitization validator.

Pure Python standard library implementation designed for pull-request and push
CI checks on static sites. Contains only generic standards-based rules (zero
private literals). An optional ``--local-rules`` JSON file can supply
additional local-only rules without committing private data to a public repo.

Exit codes:
  0  PASS (self-tests passed and zero blocking findings)
  1  BLOCK_FINDINGS (one or more blocking violations detected)
  2  BLOCK_PROTECTED_PATH (protected path mutated in git diff/working tree)
  3  BLOCK_SELF_TEST_FAILED (positive or negative self-test control failed)
  4  BLOCK_INPUT_OR_PARSE_ERROR (missing input, parse failure, or missing tool)

All regex/HMAC match logs are redacted to SHA-256 prefix (8 hex chars) only.
"""

from __future__ import annotations

import argparse
import binascii
import dataclasses
import fnmatch
import hashlib
import hmac
import html
import json
import os
import re
import stat
import struct
import subprocess
import sys
import tempfile
import unicodedata
import xml.etree.ElementTree as ET
import zlib
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlsplit

EXIT_PASS = 0
EXIT_FINDINGS = 1
EXIT_PROTECTED_PATH = 2
EXIT_SELF_TEST_FAILED = 3
EXIT_INPUT_OR_PARSE_ERROR = 4

CANONICAL_CSP = (
    "default-src 'self'; img-src 'self' data:; style-src 'self'; "
    "script-src 'self'; connect-src 'self'; object-src 'none'; "
    "base-uri 'self'; form-action 'none'"
)

# Pre-existing repository hygiene debt tracked explicitly so default CI is
# green on the baseline commit while any regression or new file fails closed.
# Passing --strict promotes every baseline warning to a blocking error.
BASELINE_CSP_TRAILING_SEMICOLON = frozenset({"explorer/index.html"})
BASELINE_MISSING_VIEWPORT = frozenset({"provenance.html"})
BASELINE_META_REFRESH = frozenset({"provenance.html"})
BASELINE_MISSING_SKIP_LINK = frozenset(
    {
        "advisor/index.html",
        "compare/index.html",
        "dispatch/index.html",
        "economics/index.html",
        "provenance.html",
        "sim/index.html",
    }
)
BASELINE_NO_PRINT_CSS_FILES = frozenset(
    {
        "advisor/advisor.css",
        "architecture.css",
        "assets/evidence-drawer.css",
        "compare/compare.css",
        "dispatch/dispatch.css",
        "economics/econ.css",
        "impact/impact.css",
        "orchestra_v25.css",
        "sim/sim.css",
    }
)
BASELINE_NO_PRINT_CSS_PAGES = frozenset(
    {
        "advisor/index.html",
        "compare/index.html",
        "dispatch/index.html",
        "economics/index.html",
        "impact/index.html",
        "provenance.html",
        "sim/index.html",
    }
)
BASELINE_PNG_SOFTWARE_TEXT = frozenset(
    {
        "assets/charts/exl3_hgemm_m_crossover.png",
        "assets/charts/fa75_vs_sdpa_turing.png",
        "assets/charts/fa_turing_3way_attribution.png",
        "assets/charts/humming_sm75_precision_ladder.png",
        "assets/charts/m1_qsa_tc_vs_triton36.png",
        "assets/charts/rocev2_kv_transfer_latency.png",
        "assets/charts/rocev2_kv_vs_recompute_crossover.png",
        "assets/charts/sage_attention_amdahl_roofline.png",
        "assets/charts/tok_per_watt_crown.png",
    }
)
BASELINE_JPEG_WITH_PNG_EXT = frozenset(
    {
        "advisor/assets/boylenet_labs_avatar.png",
        "compare/assets/boylenet_labs_avatar.png",
        "dispatch/assets/boylenet_labs_avatar.png",
        "economics/assets/boylenet_labs_avatar.png",
        "impact/assets/boylenet_labs_avatar.png",
        "sim/assets/boylenet_labs_avatar.png",
    }
)
BASELINE_SVG_EMBEDDED_RASTER = frozenset({"assets/boylenet-labs-architecture.svg"})
BASELINE_HTML_SVG_EMBEDDED_RASTER = frozenset({"architecture.html"})

TEXT_EXTENSIONS = frozenset(
    {
        ".html",
        ".css",
        ".js",
        ".json",
        ".xml",
        ".svg",
        ".md",
        ".txt",
        ".yml",
        ".yaml",
        ".toml",
        ".cff",
        ".py",
        ".sh",
        ".csv",
    }
)
ALLOWED_PUBLIC_EXTENSIONS = frozenset(
    TEXT_EXTENSIONS
    | {
        ".png",
        ".jpg",
        ".jpeg",
        ".webp",
        ".ico",
        ".woff2",
        ".gitignore",
        ".gitattributes",
        ".nojekyll",
    }
)
ALLOWED_EXACT_FILENAMES = frozenset(
    {".gitignore", ".gitattributes", ".nojekyll", "LICENSE", "Makefile"}
)
TEXT_EXACT_FILENAMES = frozenset({"LICENSE", "Makefile"})
FORBIDDEN_EXTENSIONS = frozenset(
    {
        ".env",
        ".pem",
        ".key",
        ".p12",
        ".pfx",
        ".jks",
        ".pcap",
        ".pcapng",
        ".evtx",
        ".log",
        ".sqlite",
        ".sqlite3",
        ".db",
        ".zip",
        ".tar",
        ".gz",
        ".bz2",
        ".xz",
        ".7z",
        ".bak",
        ".orig",
        ".swp",
        ".pdf",
    }
)
FORBIDDEN_FILENAMES = frozenset({".DS_Store", "Thumbs.db", "vau" + "lt.env", ".env"})
FORBIDDEN_FILENAME_PREFIXES = ("PRIVATE_",)
FORBIDDEN_PATH_SEGMENTS = frozenset({".review"})

VOID_HTML_TAGS = frozenset(
    {
        "area",
        "base",
        "br",
        "col",
        "embed",
        "hr",
        "img",
        "input",
        "link",
        "meta",
        "param",
        "source",
        "track",
        "wbr",
    }
)
ALLOWED_GIT_AUTHOR_EMAILS = frozenset(
    {
        "132790785+mcboyle@users.noreply.github.com",
        "49699333+dependabot[bot]@users.noreply.github.com",
        "dependabot[bot]@users.noreply.github.com",
        "41898282+github-actions[bot]@users.noreply.github.com",
        "github-actions[bot]@users.noreply.github.com",
    }
)
ALLOWED_GIT_COMMITTER_EMAILS = ALLOWED_GIT_AUTHOR_EMAILS | {"noreply" + "@" + "github.com"}

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
PNG_ALLOWED_CHUNKS = frozenset(
    {
        "IHDR",
        "PLTE",
        "IDAT",
        "IEND",
        "tRNS",
        "gAMA",
        "cHRM",
        "sRGB",
        "iCCP",
        "sBIT",
        "bKGD",
        "pHYs",
        "sPLT",
        "acTL",
        "fcTL",
        "fdAT",
    }
)
PNG_FORBIDDEN_CHUNKS = frozenset({"tEXt", "zTXt", "iTXt", "eXIf", "tIME", "hIST"})
JPEG_ALLOWED_APP_MARKERS = frozenset({0xFFE0, 0xFFE2})
JPEG_FORBIDDEN_MARKERS = frozenset({0xFFE1, 0xFFEC, 0xFFED, 0xFFEE, 0xFFFE})
WEBP_ALLOWED_CHUNKS = frozenset(
    {b"VP8 ", b"VP8L", b"VP8X", b"ALPH", b"ANIM", b"ANMF", b"ICCP"}
)
WEBP_FORBIDDEN_CHUNKS = frozenset({b"EXIF", b"XMP "})
WEBP_VP8X_FORBIDDEN_MASK = 0x0C

SVG_FORBIDDEN_TAGS_LOWER = frozenset(
    {"metadata", "script", "foreignobject", "iframe", "object", "embed", "style"}
)
SVG_FORBIDDEN_NS_PREFIXES = frozenset(
    {"inkscape", "sodipodi", "rdf", "dc", "cc", "xmp", "ns"}
)
SVG_ALLOWED_XMLNS_URIS = frozenset(
    {
        "http://www.w3.org/2000/svg",
        "http://www.w3.org/1999/xlink",
    }
)
SVG_FORBIDDEN_ATTR_RE = re.compile(
    r"^(?:on[a-z]+|(?:inkscape|sodipodi|xmp):.*)$", re.IGNORECASE
)
SVG_FORBIDDEN_VALUE_RE = re.compile(
    r"file://|/(?:home|Users|usr/share/fonts|Library/Fonts)/"
    r"|[A-Za-z]:\\(?:Users|Windows\\Fonts)|data:image/|javascript:|vbscript:|https?://",
    re.IGNORECASE,
)

# Control chars (excluding \t, \n, \r) and bidi/zero-width/BOM characters.
CONTROL_BIDI_RE = re.compile(
    r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]"
)
LOCALHOST_URL_RE = re.compile(
    r"https?://(?:localhost|127\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)"
    r"\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)"
    r"\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)|0\.0\.0\.0|\[::1\])(?::\d+)?",
    re.IGNORECASE,
)
CSS_COMMENT_RE = re.compile(r"/\*.*?\*/", re.DOTALL)
CSS_HEX_ESCAPE_RE = re.compile(r"\\([0-9a-fA-F]{1,6})\s?")
CSS_IMPORT_RE = re.compile(r"@import\b", re.IGNORECASE)
CSS_URL_RE = re.compile(r"url\(\s*(?:'([^']*)'|\"([^\"]*)\"|([^)]*))\s*\)", re.IGNORECASE)
CSS_PRINT_RE = re.compile(r"@media\s+[^{]*\bprint\b", re.IGNORECASE)
SCHEME_WS_RE = re.compile(r"[\s\x00-\x1f]+")
ZERO_SHA_RE = re.compile(r"^0+$")

HMAC_TOKEN_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/-]{2,127}")
HMAC_DEFAULT_KEY_ENV = "PORTFOLIO_SANITIZE_HMAC_KEY"
HMAC_CANARY_CATEGORY = "CAT_SYNTHETIC_CANARY"
HMAC_CANARY_TEST_KEY = "TEST_KEY_ONLY_NOT_SECRET"
HMAC_CANARY_TOKEN = "synthetic-hmac-canary"
HMAC_CANARY_EXPECTED = hmac.new(
    HMAC_CANARY_TEST_KEY.encode("utf-8"),
    HMAC_CANARY_TOKEN.encode("utf-8"),
    hashlib.sha256,
).hexdigest()

_PEM_HDR = "-----" + "BEGIN (?:[A-Z0-9 ]+ )?" + "PRIVATE " + "KEY-----"
_UNFINISHED_TOKENS = "|".join(
    [
        "TO" + "DO",
        "TB" + "D",
        "FIX" + "ME",
        "XX" + "X",
    ]
)


@dataclasses.dataclass(frozen=True)
class RegexRule:
    rule_id: str
    forbidden_class: str
    name: str
    pattern: re.Pattern[str]
    plane: str = "public_ci"
    category: str = ""


@dataclasses.dataclass(frozen=True)
class Finding:
    rule_id: str
    forbidden_class: str
    plane: str
    severity: str  # "BLOCK" or "WARN"
    path: str
    line_or_offset: str
    category: str
    match_sha256_8: str
    message: str = ""

    def to_dict(self) -> dict[str, str]:
        return {
            "rule_id": self.rule_id,
            "forbidden_class": self.forbidden_class,
            "plane": self.plane,
            "severity": self.severity,
            "path": self.path,
            "line_or_offset": self.line_or_offset,
            "category": self.category,
            "match_sha256_8": self.match_sha256_8,
            "message": self.message,
        }


def _sha256_8(raw: str | bytes) -> str:
    data = raw.encode("utf-8", errors="replace") if isinstance(raw, str) else raw
    return hashlib.sha256(data).hexdigest()[:8]


def _canonical_token(token: str) -> str:
    return unicodedata.normalize("NFKC", token).lower().strip()


def _hmac_hex(key: bytes, token: str) -> str:
    return hmac.new(key, _canonical_token(token).encode("utf-8"), hashlib.sha256).hexdigest()


def _line_number(text: str, offset: int) -> int:
    return text.count("\n", 0, offset) + 1


def _normalize_rel_path(raw: str) -> str:
    norm = unicodedata.normalize("NFC", raw.replace("\\", "/"))
    while norm.startswith("./"):
        norm = norm[2:]
    return norm.lstrip("/").lower()


def _collapse_scheme(raw: str) -> str:
    return SCHEME_WS_RE.sub("", raw).lower()


def _decode_css_escapes(text: str) -> str:
    def _repl(match: re.Match[str]) -> str:
        code = int(match.group(1), 16)
        if 0 < code <= 0x10FFFF:
            return chr(code)
        return match.group(0)

    return CSS_HEX_ESCAPE_RE.sub(_repl, text)


def _compile_flags(flag_names: list[str]) -> int:
    flags = 0
    for name in flag_names:
        if name == "IGNORECASE":
            flags |= re.IGNORECASE
        elif name == "MULTILINE":
            flags |= re.MULTILINE
        elif name == "DOTALL":
            flags |= re.DOTALL
        elif name == "ASCII":
            flags |= re.ASCII
        else:
            raise ValueError(f"Unsupported regex flag: {name!r}")
    return flags


def build_public_regex_rules() -> list[RegexRule]:
    """Return the 22 generic standards-based public sanitization regex rules."""
    specs: list[tuple[str, str, str, list[str], str]] = [
        (
            "PUB-REG-01",
            "FC-04",
            "rfc1918_ipv4",
            [],
            r"(?<![\d.])(?:10\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)|172\.(?:1[6-9]|2\d|3[01])\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)|192\.168\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d))(?![\d.])",
        ),
        (
            "PUB-REG-02",
            "FC-04",
            "rfc6598_and_ipv4_link_local",
            [],
            r"(?<![\d.])(?:100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)|169\.254\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d))(?![\d.])",
        ),
        (
            "PUB-REG-03",
            "FC-04",
            "ipv6_link_local_and_ula",
            ["IGNORECASE"],
            r"(?<![0-9a-f:])(?:fe[89ab][0-9a-f]|f[cd][0-9a-f]{2}):(?:[0-9a-f]{0,4}:){1,6}[0-9a-f]{0,4}(?![0-9a-f:])",
        ),
        (
            "PUB-REG-04",
            "FC-04",
            "partial_or_masked_lan_octet",
            ["IGNORECASE"],
            r"(?<![\w.])(?:(?:10|172|192)\.(?:(?:\d{1,3}\.)?[x*]{1,3}\.(?:(?:\d{1,3}|[x*]{1,3})\.)?(?:\d{1,3}|[x*]{1,3})|\d{1,3}\.\d{1,3}\.[x*]{1,3})|(?:[x*]{1,3}\.){2,3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d))(?![\w.])|\b(?:host|node|box|server|vm|machine|endpoint|worker|rack|cluster|lan|subnet|gateway|router|nas|switch|on|at|to|from|via|ssh)\s+`?\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b(?![\w.])|`\.(?:25[0-4]|2[0-4]\d|1\d\d|[1-9]\d?)`",
        ),
        (
            "PUB-REG-05",
            "FC-05",
            "vlan_vmkernel_and_private_cidr",
            ["IGNORECASE"],
            r"\bvlan[\s_-]*(?:[1-9]\d{0,3})\b|\bvmk(?:[0-9]|1[0-5])\b|(?<![\d.])(?:10|172\.(?:1[6-9]|2\d|3[01])|192\.168|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.(?:\d{1,3}\.){1,2}\d{1,3}/(?:[89]|[12]\d|3[0-2])(?![\d.])",
        ),
        (
            "PUB-REG-06",
            "FC-10",
            "internal_tld_hostname",
            ["IGNORECASE"],
            r"(?<![A-Za-z0-9_@/-])(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+(?:lan|home\.arpa|internal|corp|localdomain|intranet|ts\.net)\b|(?<![A-Za-z0-9_@/-])(?!(?:threading|self|cls|window|document|navigator)\.)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+local\b(?!\s*\()",
        ),
        (
            "PUB-REG-07",
            "FC-07",
            "mac_address",
            [],
            r"(?<![0-9A-Fa-f:-])(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}(?![0-9A-Fa-f:-])|(?<![0-9A-Fa-f:-])(?:[0-9A-Fa-f]{2}-){5}[0-9A-Fa-f]{2}(?![0-9A-Fa-f:-])|(?<![0-9A-Fa-f.])(?:[0-9A-Fa-f]{4}\.){2}[0-9A-Fa-f]{4}(?![0-9A-Fa-f.])",
        ),
        (
            "PUB-REG-08",
            "FC-09",
            "gpu_mig_hardware_uuid",
            [],
            r"\b(?:GPU|MIG)-[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b",
        ),
        (
            "PUB-REG-09",
            "FC-08",
            "labeled_hardware_serial_or_service_tag",
            ["IGNORECASE"],
            r"\b(?:service[_\s-]?tag|serial[_\s-]?(?:number|num|no)|asset[_\s-]?tag|chassis[_\s-]?serial|board[_\s-]?serial|ups[_\s-]?serial|pdu[_\s-]?serial)\s*[:=]\s*[\"']?(?!(?:REDACTED|<[A-Z_]+>|NONE|N/A|SYNTHETIC|EXAMPLE)\b)[A-Za-z0-9][A-Za-z0-9_-]{4,31}[\"']?",
        ),
        (
            "PUB-REG-10",
            "FC-12",
            "local_absolute_filesystem_path",
            [],
            r"(?<![A-Za-z0-9_./])/(?:home|Users|root)/[A-Za-z0-9._-]+(?:/|\b)|(?<![A-Za-z0-9_])[A-Za-z]:\\Users\\[A-Za-z0-9._-]+|(?<![A-Za-z0-9_./])/mnt/[A-Za-z]/Users/[A-Za-z0-9._-]+",
        ),
        (
            # Linear-time flag/argument group (no overlapping quantifiers) to avoid ReDoS.
            "PUB-REG-11",
            "FC-12",
            "internal_ssh_or_service_username",
            ["IGNORECASE"],
            r"\b(?:ssh|scp|rsync|sftp)\s+(?:-[A-Za-z0-9]+\s+(?:[^-\s@][^\s@]*\s+)?)*[a-z_][a-z0-9_.-]*@[A-Za-z0-9._-]+|\b(?:root|ubuntu|ec2-user|debian|centos|admin|administrator|vagrant|pi|labuser)@[A-Za-z0-9._-]+|\bsvc_[a-z0-9_]{2,}\b|\b(?:ssh_user|host_user|login_user)\s*[:=]\s*[\"'](?!(?:example|your_user|user|none)[\"'])[a-z_][a-z0-9_.-]{2,}[\"']",
        ),
        (
            "PUB-REG-12",
            "FC-12",
            "non_allowlisted_email",
            ["IGNORECASE"],
            r"(?<![A-Za-z0-9._%+-])(?!boylenetlabs@pm\.me\b)[A-Za-z0-9._%+-]+@(?!(?:users\.noreply\.github\.com|users\.noreply\.gitlab\.com)\b)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b",
        ),
        (
            "PUB-REG-13",
            "FC-14",
            "secret_api_token_prefixes",
            [],
            r"\bgh[pousr]_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{22,}|\bsk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{20,}|\brk_live_[A-Za-z0-9]{20,}|\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|\bxox[baprs]-[A-Za-z0-9-]{10,}|\bAIza[0-9A-Za-z_-]{30,}|\bhf_[A-Za-z0-9]{20,}|\bglpat-[A-Za-z0-9_-]{20,}|\bnpm_[A-Za-z0-9]{30,}|\bpypi-[A-Za-z0-9_-]{30,}",
        ),
        (
            "PUB-REG-14",
            "FC-14",
            "private_key_pem_block",
            [],
            _PEM_HDR,
        ),
        (
            "PUB-REG-15",
            "FC-14",
            "jwt_auth_header_and_vault_env",
            [],
            r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b|(?i:\bAuthorization\s*:\s*(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,})|(?i:\b(?:vault\.env|\.env\.local|\.env\.prod|\.env\.secret)\b)",
        ),
        (
            "PUB-REG-16",
            "FC-14",
            "generic_credential_assignment",
            ["IGNORECASE"],
            r"\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|auth[_-]?token|refresh[_-]?token|client[_-]?secret|private[_-]?key|db[_-]?password|passwd|session[_-]?cookie)\s*[:=]\s*[\"'](?!(?:REDACTED|EXAMPLE|CHANGEME|DUMMY|PLACEHOLDER|NONE|<[^>]+>)[\"'])[^\"'\s]{8,}[\"']",
        ),
        (
            "PUB-REG-17",
            "FC-02",
            "raw_kernel_and_system_logs",
            ["MULTILINE"],
            r"^\[\s*\d+\.\d{6}\]\s+(?:kernel:|xhci_hcd|usb|PCI|ACPI|NETDEV|NVRM|iTCO_wdt|systemd|BUG:|WARNING:|Call Trace:)|\bsystemd\[\d+\]:|\bjournalctl\b.*--since|\b0000:[0-9a-fA-F]{2}:[0-9a-fA-F]{2}\.[0-7]\s+(?:xhci|nvme|igc|e1000e|r8169|mlx)",
        ),
        (
            "PUB-REG-18",
            "FC-01",
            "raw_git_history_or_patch_dump",
            ["MULTILINE"],
            r"^commit\s+[0-9a-f]{40}\s*\r?\nAuthor:|^From\s+[0-9a-f]{40}\s+Mon\s+Sep\s+17\s+00:00:00\s+2001|^diff\s+--git\s+a/|^index\s+[0-9a-f]{7,40}\.\.[0-9a-f]{7,40}\s+100[67]55",
        ),
        (
            # Generic draft placeholders only; private hold/scrub banners belong in --local-rules.
            "PUB-REG-19",
            "FC-16",
            "unfinished_draft_markers",
            [],
            rf"\b(?:{_UNFINISHED_TOKENS})\b(?=[\s:(\[\]-])",
        ),
        (
            "PUB-REG-20",
            "FC-12",
            "personal_ssn_and_labeled_phone",
            ["IGNORECASE"],
            r"\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b|\b(?:phone|telephone|tel|cell|mobile|home_phone)\s*[:=]\s*[\"']?(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}[\"']?",
        ),
        (
            "PUB-REG-21",
            "FC-13",
            "non_redistributable_proprietary_notice",
            ["IGNORECASE"],
            r"\b(?:proprietary\s+and\s+confidential|do\s+not\s+redistribute|nda\s+required|confidential\s+—\s+internal\s+use\s+only|under\s+non-disclosure\s+agreement)\b",
        ),
        (
            "PUB-REG-22",
            "FC-09",
            "labeled_hardware_vm_or_session_uuid",
            ["IGNORECASE"],
            r"\b(?:vm_uuid|bios_uuid|instance_uuid|disk_uuid|vsan_uuid|host_uuid|session_uuid|account_uuid|tenant_uuid|machine_id)\s*[:=]\s*[\"']?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[\"']?",
        ),
    ]
    return [
        RegexRule(
            rule_id=rid,
            forbidden_class=fcls,
            name=name,
            pattern=re.compile(pat, _compile_flags(flags)),
            plane="public_ci",
        )
        for rid, fcls, name, flags, pat in specs
    ]


@dataclasses.dataclass
class LocalRulesConfig:
    regex_rules: list[RegexRule] = dataclasses.field(default_factory=list)
    protected_paths: set[str] = dataclasses.field(default_factory=set)
    gated_link_regex: re.Pattern[str] | None = None
    gate_receipt_field: str = "both_live_http_200_on_origin_main"
    external_tool_gates: list[dict[str, Any]] = dataclasses.field(default_factory=list)


def load_local_rules(path: Path) -> LocalRulesConfig:
    """Load optional external rules JSON without embedding private data in repo."""
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError("local rules file must contain a JSON object")
    cfg = LocalRulesConfig()

    local_plane = raw.get("local_private_plane")
    if isinstance(local_plane, dict):
        for entry in local_plane.get("regex_rules", []):
            flags = _compile_flags(list(entry.get("flags", [])))
            cfg.regex_rules.append(
                RegexRule(
                    rule_id=str(entry["id"]),
                    forbidden_class=str(entry.get("forbidden_class", "FC-11")),
                    name=str(entry.get("name", "local_rule")),
                    pattern=re.compile(str(entry["pattern"]), flags),
                    plane="local_private",
                    category=str(entry.get("category", "")),
                )
            )
        ext_gates = local_plane.get("external_tool_gates", [])
        if isinstance(ext_gates, list):
            cfg.external_tool_gates = [g for g in ext_gates if isinstance(g, dict)]

    for entry in raw.get("regex_rules", []):
        flags = _compile_flags(list(entry.get("flags", [])))
        cfg.regex_rules.append(
            RegexRule(
                rule_id=str(entry["id"]),
                forbidden_class=str(entry.get("forbidden_class", "FC-11")),
                name=str(entry.get("name", "local_rule")),
                pattern=re.compile(str(entry["pattern"]), flags),
                plane="local_private",
                category=str(entry.get("category", "")),
            )
        )

    pub_plane = raw.get("public_ci_plane")
    if isinstance(pub_plane, dict):
        for st in pub_plane.get("structural_rules", []):
            if st.get("id") == "PUB-STR-11":
                for p in st.get("reserved_paths_normalized_lower", []):
                    cfg.protected_paths.add(_normalize_rel_path(str(p)))
            elif st.get("id") == "PUB-STR-12":
                pat = st.get("gated_targets_regex")
                if isinstance(pat, str) and pat:
                    cfg.gated_link_regex = re.compile(pat)
                field = st.get("require_verified_gate_receipt_field")
                if isinstance(field, str) and field:
                    cfg.gate_receipt_field = field

    for p in raw.get("protected_paths", []):
        cfg.protected_paths.add(_normalize_rel_path(str(p)))
    return cfg


def load_hmac_denylist(path: Path) -> dict[str, set[str]]:
    """Load HMAC-SHA256 hex digests grouped by opaque category."""
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError("HMAC denylist must be a JSON object")
    entries = raw.get("entries", raw)
    if not isinstance(entries, dict):
        raise ValueError("HMAC denylist entries must be a JSON object")
    result: dict[str, set[str]] = {}
    for category, digests in entries.items():
        if not isinstance(digests, list):
            continue
        cleaned = {str(d).lower().strip() for d in digests if str(d).strip()}
        if cleaned:
            result[str(category)] = cleaned
    return result


class _HTMLInspector(HTMLParser):
    def __init__(self, rel_path: str) -> None:
        super().__init__(convert_charrefs=True)
        self.rel_path = rel_path
        self.lang: str | None = None
        self.has_viewport = False
        self.csp_values: list[str] = []
        self.meta_refreshes: list[tuple[int, str]] = []
        self.has_skip_link = False
        self.ids: dict[str, int] = {}
        self.refs: list[tuple[str, str, str, int]] = []
        self.stylesheets: list[str] = []
        self.external_scripts: list[tuple[int, str]] = []
        self.iframe_srcdocs: list[int] = []
        self.inline_style_attrs: list[tuple[int, str]] = []
        self.inline_on_attrs: list[tuple[int, str, str]] = []
        self.style_tags: list[int] = []
        self.inline_scripts: list[tuple[int, str]] = []
        self.json_islands: list[tuple[int, str]] = []
        self.imgs_missing_alt: list[tuple[int, str]] = []
        self.blank_missing_noopener: list[tuple[int, str]] = []
        self.unbalanced_tags: list[tuple[int, str]] = []
        self.inline_svg_findings: list[tuple[str, str, int, str, str]] = []
        self._stack: list[tuple[str, int]] = []
        self._svg_depth = 0
        self._in_script = False
        self._script_start_line = 1
        self._script_type = ""
        self._script_src = ""
        self._script_buf: list[str] = []

    def _inspect_inline_svg_start(
        self, tag: str, raw_attrs: list[tuple[str, str | None]], line: int
    ) -> None:
        if tag in SVG_FORBIDDEN_TAGS_LOWER:
            self.inline_svg_findings.append(
                ("PUB-STR-01", "FC-02", line, tag, f"forbidden inline SVG element <{tag}>")
            )
        for k, v in raw_attrs:
            kl = k.lower()
            val = v if v is not None else ""
            if kl == "xmlns" and val not in SVG_ALLOWED_XMLNS_URIS:
                self.inline_svg_findings.append(
                    ("PUB-STR-02", "FC-12", line, val, "inline SVG non-allowlisted xmlns URI")
                )
            elif kl.startswith("xmlns:"):
                prefix = kl.split(":", 1)[1]
                if prefix in SVG_FORBIDDEN_NS_PREFIXES or val not in SVG_ALLOWED_XMLNS_URIS:
                    self.inline_svg_findings.append(
                        (
                            "PUB-STR-02",
                            "FC-12",
                            line,
                            prefix,
                            "inline SVG forbidden namespace declaration",
                        )
                    )
            elif ":" in kl:
                prefix = kl.split(":", 1)[0]
                if prefix in SVG_FORBIDDEN_NS_PREFIXES:
                    self.inline_svg_findings.append(
                        (
                            "PUB-STR-02",
                            "FC-12",
                            line,
                            kl,
                            f"forbidden inline SVG attribute {kl}",
                        )
                    )
            if SVG_FORBIDDEN_ATTR_RE.search(kl):
                self.inline_svg_findings.append(
                    ("PUB-STR-02", "FC-12", line, kl, f"forbidden inline SVG attribute {kl}")
                )
            if kl in ("href", "xlink:href", "src") and SVG_FORBIDDEN_VALUE_RE.search(val):
                # Allow ordinary <a href="https://..."> hyperlinks inside inline SVG.
                if tag == "a" and re.match(r"^https?://", val, re.IGNORECASE):
                    continue
                self.inline_svg_findings.append(
                    (
                        "PUB-STR-02",
                        "FC-12",
                        line,
                        val[:120],
                        "inline SVG attribute contains forbidden URI or local path",
                    )
                )

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        line, _ = self.getpos()
        t = tag.lower()
        ad: dict[str, str] = {}
        for k, v in attrs:
            ad[k.lower()] = v if v is not None else ""

        if t == "svg":
            self._svg_depth += 1
        if self._svg_depth > 0:
            self._inspect_inline_svg_start(t, attrs, line)

        if t == "html" and ad.get("lang", "").strip():
            self.lang = ad["lang"].strip()
        if t == "meta":
            name = ad.get("name", "").lower()
            http_equiv = ad.get("http-equiv", "").lower()
            if name == "viewport" and ad.get("content", "").strip():
                self.has_viewport = True
            if http_equiv == "content-security-policy":
                self.csp_values.append(ad.get("content", ""))
            if http_equiv == "refresh":
                self.meta_refreshes.append((line, ad.get("content", "")))

        classes = set(ad.get("class", "").split())
        if "skip-link" in classes:
            self.has_skip_link = True

        elem_id = ad.get("id", "")
        if elem_id:
            self.ids[elem_id] = self.ids.get(elem_id, 0) + 1
        if t == "a" and ad.get("name", ""):
            self.ids[ad["name"]] = self.ids.get(ad["name"], 0) + 1

        if "style" in ad:
            self.inline_style_attrs.append((line, t))
        for k in ad:
            if k.startswith("on") and len(k) > 2:
                self.inline_on_attrs.append((line, t, k))

        if t == "img" and "alt" not in ad:
            self.imgs_missing_alt.append((line, ad.get("src", "")))
        if t == "a" and ad.get("target", "").lower() == "_blank":
            rels = set(ad.get("rel", "").lower().split())
            if "noopener" not in rels:
                self.blank_missing_noopener.append((line, ad.get("href", "")))
        if t == "iframe" and "srcdoc" in ad:
            self.iframe_srcdocs.append(line)

        if t == "link":
            rels = set(ad.get("rel", "").lower().split())
            if "stylesheet" in rels and ad.get("href"):
                self.stylesheets.append(ad["href"])

        if t == "script" and ad.get("src", "").strip():
            src_val = ad["src"].strip()
            src_low = _collapse_scheme(src_val)
            if src_low.startswith(("http://", "https://", "//")):
                self.external_scripts.append((line, src_val))

        for attr_name in ("href", "xlink:href", "src", "poster", "data", "action", "formaction"):
            val = ad.get(attr_name, "").strip()
            if val:
                self.refs.append((t, attr_name, val, line))
        if "srcset" in ad and ad["srcset"].strip():
            for candidate in ad["srcset"].split(","):
                parts = candidate.strip().split()
                if parts:
                    self.refs.append((t, "srcset", parts[0], line))

        if t == "style" and self._svg_depth == 0:
            self.style_tags.append(line)
        if t == "script":
            self._in_script = True
            self._script_start_line = line
            self._script_type = ad.get("type", "").strip().lower()
            self._script_src = ad.get("src", "").strip()
            self._script_buf = []

        if t not in VOID_HTML_TAGS:
            self._stack.append((t, line))

    def handle_data(self, data: str) -> None:
        if self._in_script:
            self._script_buf.append(data)

    def handle_endtag(self, tag: str) -> None:
        line, _ = self.getpos()
        t = tag.lower()
        if t == "script" and self._in_script:
            body = "".join(self._script_buf)
            if not self._script_src and body.strip():
                if self._script_type in ("application/json", "application/ld+json"):
                    self.json_islands.append((self._script_start_line, body))
                else:
                    self.inline_scripts.append((self._script_start_line, self._script_type or "js"))
            self._in_script = False

        if t not in VOID_HTML_TAGS:
            if self._stack and self._stack[-1][0] == t:
                self._stack.pop()
            else:
                top = self._stack[-1][0] if self._stack else "<empty>"
                self.unbalanced_tags.append((line, f"unexpected </{t}> (expected </{top}>)"))
        if t == "svg" and self._svg_depth > 0:
            self._svg_depth -= 1


class SiteValidator:
    def __init__(
        self,
        *,
        strict: bool = False,
        local_rules: LocalRulesConfig | None = None,
        hmac_denylist: dict[str, set[str]] | None = None,
        hmac_key: bytes | None = None,
        protected_paths: set[str] | None = None,
        gate_receipt: dict[str, Any] | None = None,
        forbid_link_regex: re.Pattern[str] | None = None,
        allow_baseline_exceptions: bool = True,
        allow_merges: bool = False,
        run_external_tools: bool = True,
    ) -> None:
        self.strict = strict
        self.public_rules = build_public_regex_rules()
        self.local_rules = local_rules or LocalRulesConfig()
        self.hmac_denylist = hmac_denylist or {}
        self.hmac_key = hmac_key
        self.protected_paths = set(self.local_rules.protected_paths)
        if protected_paths:
            for p in protected_paths:
                self.protected_paths.add(_normalize_rel_path(p))
        self.gate_receipt = gate_receipt or {}
        self.forbid_link_regex = forbid_link_regex or self.local_rules.gated_link_regex
        self.allow_baseline_exceptions = allow_baseline_exceptions and not strict
        self.allow_merges = allow_merges
        self.run_external_tools = run_external_tools

    def _baseline_severity(self, rel_path: str, allowed_set: frozenset[str]) -> str:
        if self.allow_baseline_exceptions and rel_path in allowed_set:
            return "WARN"
        return "BLOCK"

    def _scan_text_rules(
        self, text: str, rel_path: str, findings: list[Finding]
    ) -> None:
        all_rules = self.public_rules + self.local_rules.regex_rules
        for rule in all_rules:
            for match in rule.pattern.finditer(text):
                line = _line_number(text, match.start())
                findings.append(
                    Finding(
                        rule_id=rule.rule_id,
                        forbidden_class=rule.forbidden_class,
                        plane=rule.plane,
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{line}",
                        category=rule.category,
                        match_sha256_8=_sha256_8(match.group(0)),
                        message=rule.name,
                    )
                )

        for match in CONTROL_BIDI_RE.finditer(text):
            ch = match.group(0)
            line = _line_number(text, match.start())
            findings.append(
                Finding(
                    rule_id="SITE-CTRL-BIDI",
                    forbidden_class="FC-16",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset=f"L{line}",
                    category="",
                    match_sha256_8=_sha256_8(ch),
                    message=f"forbidden control/bidi char U+{ord(ch):04X}",
                )
            )

        if self.hmac_denylist and self.hmac_key:
            for match in HMAC_TOKEN_RE.finditer(text):
                tok = match.group(0)
                digest = _hmac_hex(self.hmac_key, tok)
                for category, blocked_digests in self.hmac_denylist.items():
                    if digest in blocked_digests:
                        line = _line_number(text, match.start())
                        findings.append(
                            Finding(
                                rule_id="PUB-HASH-01",
                                forbidden_class="FC-03",
                                plane="public_ci",
                                severity="BLOCK",
                                path=rel_path,
                                line_or_offset=f"L{line}",
                                category=category,
                                match_sha256_8=digest[:8],
                                message="keyed HMAC denylist match",
                            )
                        )

        if self.forbid_link_regex and not self._gate_is_live_verified():
            for match in self.forbid_link_regex.finditer(text):
                line = _line_number(text, match.start())
                findings.append(
                    Finding(
                        rule_id="PUB-STR-12",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{line}",
                        category="",
                        match_sha256_8=_sha256_8(match.group(0)),
                        message="reference to gated target before live verification",
                    )
                )

    def _gate_is_live_verified(self) -> bool:
        field = self.local_rules.gate_receipt_field
        return bool(self.gate_receipt.get(field) is True)

    def _scan_svg(self, raw_bytes: bytes, rel_path: str, findings: list[Finding]) -> None:
        raw_text = raw_bytes.decode("utf-8")
        if re.search(r"<!\s*(?:DOCTYPE|ENTITY)\b", raw_text, re.IGNORECASE):
            findings.append(
                Finding(
                    rule_id="PUB-STR-01",
                    forbidden_class="FC-02",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset="L1",
                    category="",
                    match_sha256_8=_sha256_8("doctype_or_entity"),
                    message="SVG DOCTYPE/ENTITY declaration forbidden",
                )
            )
            return
        for match in re.finditer(r"<\?xml-stylesheet\b", raw_text, re.IGNORECASE):
            findings.append(
                Finding(
                    rule_id="PUB-STR-01",
                    forbidden_class="FC-02",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset=f"L{_line_number(raw_text, match.start())}",
                    category="",
                    match_sha256_8=_sha256_8("xml-stylesheet"),
                    message="SVG xml-stylesheet processing instruction forbidden",
                )
            )
        for match in re.finditer(r"<!--", raw_text):
            findings.append(
                Finding(
                    rule_id="PUB-STR-01",
                    forbidden_class="FC-02",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset=f"L{_line_number(raw_text, match.start())}",
                    category="",
                    match_sha256_8=_sha256_8("xml_comment"),
                    message="SVG XML comment forbidden",
                )
            )
        for match in re.finditer(
            r"\bxmlns(?::([A-Za-z0-9_-]+))?\s*=\s*[\"']([^\"']*)[\"']", raw_text
        ):
            prefix, uri = match.group(1), match.group(2)
            if prefix is not None and prefix.lower() in SVG_FORBIDDEN_NS_PREFIXES:
                findings.append(
                    Finding(
                        rule_id="PUB-STR-02",
                        forbidden_class="FC-12",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{_line_number(raw_text, match.start())}",
                        category="",
                        match_sha256_8=_sha256_8(prefix),
                        message="SVG forbidden namespace prefix",
                    )
                )
            elif uri not in SVG_ALLOWED_XMLNS_URIS:
                findings.append(
                    Finding(
                        rule_id="PUB-STR-02",
                        forbidden_class="FC-12",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{_line_number(raw_text, match.start())}",
                        category="",
                        match_sha256_8=_sha256_8(uri),
                        message="SVG non-allowlisted namespace URI",
                    )
                )

        try:
            root = ET.fromstring(raw_text)
        except ET.ParseError as exc:
            findings.append(
                Finding(
                    rule_id="PUB-STR-01",
                    forbidden_class="FC-02",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset="L1",
                    category="",
                    match_sha256_8=_sha256_8(str(exc)),
                    message=f"malformed SVG XML: {exc}",
                )
            )
            return

        for elem in root.iter():
            if elem.tag.startswith("{"):
                elem_ns, local_tag = elem.tag[1:].split("}", 1)
                if elem_ns not in SVG_ALLOWED_XMLNS_URIS:
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-02",
                            forbidden_class="FC-12",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset="xml",
                            category="",
                            match_sha256_8=_sha256_8(elem_ns),
                            message="SVG element uses non-allowlisted namespace",
                        )
                    )
            else:
                local_tag = elem.tag
            if local_tag.lower() in SVG_FORBIDDEN_TAGS_LOWER:
                findings.append(
                    Finding(
                        rule_id="PUB-STR-01",
                        forbidden_class="FC-02",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset="xml",
                        category="",
                        match_sha256_8=_sha256_8(local_tag),
                        message=f"forbidden SVG element <{local_tag}>",
                    )
                )
            for node_text in (elem.text, elem.tail):
                if node_text and SVG_FORBIDDEN_VALUE_RE.search(node_text):
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-02",
                            forbidden_class="FC-12",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset="xml-text",
                            category="",
                            match_sha256_8=_sha256_8(node_text[:120]),
                            message="SVG text/CDATA contains forbidden URI or local path",
                        )
                    )
            for attr_key, attr_val in elem.attrib.items():
                if attr_key.startswith("{"):
                    ns_uri, local_attr = attr_key[1:].split("}", 1)
                    if ns_uri not in SVG_ALLOWED_XMLNS_URIS:
                        findings.append(
                            Finding(
                                rule_id="PUB-STR-02",
                                forbidden_class="FC-12",
                                plane="public_ci",
                                severity="BLOCK",
                                path=rel_path,
                                line_or_offset="xml",
                                category="",
                                match_sha256_8=_sha256_8(ns_uri),
                                message="SVG attribute uses forbidden namespace",
                            )
                        )
                else:
                    local_attr = attr_key
                if SVG_FORBIDDEN_ATTR_RE.search(local_attr):
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-02",
                            forbidden_class="FC-12",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset="xml",
                            category="",
                            match_sha256_8=_sha256_8(local_attr),
                            message=f"forbidden SVG attribute {local_attr}",
                        )
                    )
                if SVG_FORBIDDEN_VALUE_RE.search(attr_val):
                    sev = "BLOCK"
                    if (
                        self.allow_baseline_exceptions
                        and rel_path in BASELINE_SVG_EMBEDDED_RASTER
                        and re.fullmatch(
                            r"data:image/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+",
                            attr_val,
                            re.IGNORECASE,
                        )
                    ):
                        sev = "WARN"
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-02",
                            forbidden_class="FC-12",
                            plane="public_ci",
                            severity=sev,
                            path=rel_path,
                            line_or_offset="xml",
                            category="",
                            match_sha256_8=_sha256_8(attr_val[:120]),
                            message="SVG attribute contains forbidden URI or local path",
                        )
                    )

    def _scan_png(self, data: bytes, rel_path: str, findings: list[Finding]) -> None:
        if not data.startswith(PNG_SIGNATURE):
            findings.append(
                Finding(
                    rule_id="PUB-STR-03",
                    forbidden_class="FC-02",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset="0x0",
                    category="",
                    match_sha256_8=_sha256_8(data[:8]),
                    message="invalid PNG signature",
                )
            )
            return
        pos = 8
        saw_ihdr = False
        saw_iend = False
        while pos < len(data):
            if pos + 12 > len(data):
                findings.append(
                    Finding(
                        rule_id="PUB-STR-03",
                        forbidden_class="FC-02",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"0x{pos:x}",
                        category="",
                        match_sha256_8=_sha256_8(f"trunc:{pos}"),
                        message="truncated PNG chunk header",
                    )
                )
                return
            length, chunk_type_bytes = struct.unpack(">I4s", data[pos : pos + 8])
            chunk_end = pos + 12 + length
            if chunk_end > len(data):
                findings.append(
                    Finding(
                        rule_id="PUB-STR-03",
                        forbidden_class="FC-02",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"0x{pos:x}",
                        category="",
                        match_sha256_8=_sha256_8(chunk_type_bytes),
                        message="truncated PNG chunk payload",
                    )
                )
                return
            chunk_data = data[pos + 8 : pos + 8 + length]
            expected_crc = struct.unpack(">I", data[pos + 8 + length : chunk_end])[0]
            actual_crc = binascii.crc32(chunk_type_bytes + chunk_data) & 0xFFFFFFFF
            chunk_type = chunk_type_bytes.decode("ascii", errors="replace")
            if expected_crc != actual_crc:
                findings.append(
                    Finding(
                        rule_id="PUB-STR-03",
                        forbidden_class="FC-02",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"0x{pos:x}",
                        category="",
                        match_sha256_8=_sha256_8(chunk_type),
                        message=f"PNG CRC mismatch in chunk {chunk_type}",
                    )
                )
            if not saw_ihdr:
                if chunk_type != "IHDR":
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-03",
                            forbidden_class="FC-02",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset=f"0x{pos:x}",
                            category="",
                            match_sha256_8=_sha256_8(chunk_type),
                            message="PNG must begin with IHDR chunk",
                        )
                    )
                saw_ihdr = True

            if chunk_type in ("tEXt", "zTXt", "iTXt", "iCCP"):
                text_payload = self._decode_png_text_chunk(chunk_type, chunk_data)
                if text_payload is not None:
                    self._scan_text_rules(text_payload, f"{rel_path}:{chunk_type}", findings)
                elif chunk_type == "iCCP":
                    self._scan_text_rules(
                        chunk_data.decode("latin1", errors="replace"),
                        f"{rel_path}:iCCP",
                        findings,
                    )

            if chunk_type in PNG_FORBIDDEN_CHUNKS:
                sev = "BLOCK"
                if (
                    self.allow_baseline_exceptions
                    and rel_path in BASELINE_PNG_SOFTWARE_TEXT
                    and chunk_type == "tEXt"
                    and chunk_data.split(b"\x00", 1)[0] == b"Software"
                ):
                    sev = "WARN"
                findings.append(
                    Finding(
                        rule_id="PUB-STR-03",
                        forbidden_class="FC-02",
                        plane="public_ci",
                        severity=sev,
                        path=rel_path,
                        line_or_offset=f"0x{pos:x}",
                        category="",
                        match_sha256_8=_sha256_8(chunk_type),
                        message=f"forbidden PNG metadata chunk {chunk_type}",
                    )
                )
            elif chunk_type not in PNG_ALLOWED_CHUNKS:
                findings.append(
                    Finding(
                        rule_id="PUB-STR-03",
                        forbidden_class="FC-02",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"0x{pos:x}",
                        category="",
                        match_sha256_8=_sha256_8(chunk_type),
                        message=f"unlisted/private PNG chunk {chunk_type}",
                    )
                )

            pos = chunk_end
            if chunk_type == "IEND":
                saw_iend = True
                break

        if not saw_iend:
            findings.append(
                Finding(
                    rule_id="PUB-STR-03",
                    forbidden_class="FC-02",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset=f"0x{pos:x}",
                    category="",
                    match_sha256_8=_sha256_8("missing_iend"),
                    message="PNG missing IEND chunk",
                )
            )
        elif pos < len(data):
            findings.append(
                Finding(
                    rule_id="PUB-STR-03",
                    forbidden_class="FC-02",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset=f"0x{pos:x}",
                    category="",
                    match_sha256_8=_sha256_8(data[pos:]),
                    message=f"PNG has {len(data) - pos} trailing bytes after IEND",
                )
            )

    @staticmethod
    def _decode_png_text_chunk(chunk_type: str, payload: bytes) -> str | None:
        if chunk_type == "tEXt":
            return payload.replace(b"\x00", b": ").decode("latin1", errors="replace")
        if chunk_type in ("zTXt", "iCCP"):
            parts = payload.split(b"\x00", 1)
            if len(parts) == 2 and len(parts[1]) >= 1:
                try:
                    raw = zlib.decompress(parts[1][1:])
                except zlib.error:
                    return None
                return parts[0].decode("latin1", errors="replace") + ": " + raw.decode(
                    "latin1", errors="replace"
                )
            return None
        if chunk_type == "iTXt":
            parts = payload.split(b"\x00", 1)
            if len(parts) == 2 and len(parts[1]) >= 2:
                comp_flag = parts[1][0]
                rest = parts[1][2:].split(b"\x00", 2)
                if len(rest) == 3:
                    body = rest[2]
                    if comp_flag == 1:
                        try:
                            body = zlib.decompress(body)
                        except zlib.error:
                            return None
                    return (
                        parts[0].decode("utf-8", errors="replace")
                        + ": "
                        + body.decode("utf-8", errors="replace")
                    )
            return None
        return None

    def _scan_jpeg(self, data: bytes, rel_path: str, findings: list[Finding]) -> None:
        if len(data) < 4 or data[:2] != b"\xff\xd8":
            findings.append(
                Finding(
                    rule_id="PUB-STR-04",
                    forbidden_class="FC-02",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset="0x0",
                    category="",
                    match_sha256_8=_sha256_8(data[:4]),
                    message="invalid JPEG SOI header",
                )
            )
            return
        pos = 2
        in_entropy = False
        saw_eoi = False
        n = len(data)
        while pos < n:
            if not in_entropy:
                if data[pos] != 0xFF:
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-04",
                            forbidden_class="FC-02",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset=f"0x{pos:x}",
                            category="",
                            match_sha256_8=_sha256_8(f"desync:{pos}"),
                            message="invalid JPEG marker framing",
                        )
                    )
                    return
                while pos < n and data[pos] == 0xFF:
                    pos += 1
                if pos >= n:
                    break
                marker = 0xFF00 | data[pos]
                pos += 1
                if marker == 0xFFD9:
                    saw_eoi = True
                    break
                if marker == 0xFF01 or 0xFFD0 <= marker <= 0xFFD7:
                    continue
                if pos + 2 > n:
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-04",
                            forbidden_class="FC-02",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset=f"0x{pos:x}",
                            category="",
                            match_sha256_8=_sha256_8(f"{marker:04X}"),
                            message="truncated JPEG segment length",
                        )
                    )
                    return
                seg_len = struct.unpack(">H", data[pos : pos + 2])[0]
                if seg_len < 2 or pos + seg_len > n:
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-04",
                            forbidden_class="FC-02",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset=f"0x{pos:x}",
                            category="",
                            match_sha256_8=_sha256_8(f"{marker:04X}"),
                            message="invalid JPEG segment length",
                        )
                    )
                    return
                seg_payload = data[pos + 2 : pos + seg_len]
                if marker == 0xFFE2:
                    self._scan_text_rules(
                        seg_payload.decode("latin1", errors="replace"),
                        f"{rel_path}:APP2",
                        findings,
                    )
                if marker in JPEG_FORBIDDEN_MARKERS or (
                    0xFFE0 <= marker <= 0xFFEF and marker not in JPEG_ALLOWED_APP_MARKERS
                ):
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-04",
                            forbidden_class="FC-02",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset=f"0x{pos - 2:x}",
                            category="",
                            match_sha256_8=_sha256_8(f"{marker:04X}"),
                            message=f"forbidden JPEG metadata marker 0x{marker:04X}",
                        )
                    )
                pos += seg_len
                if marker == 0xFFDA:
                    in_entropy = True
            else:
                idx = data.find(b"\xff", pos)
                if idx == -1 or idx + 1 >= n:
                    break
                nxt = data[idx + 1]
                if nxt == 0x00 or 0xD0 <= nxt <= 0xD7:
                    pos = idx + 2
                    continue
                if nxt == 0xFF:
                    pos = idx + 1
                    continue
                marker = 0xFF00 | nxt
                if marker == 0xFFD9:
                    pos = idx + 2
                    saw_eoi = True
                    break
                pos = idx
                in_entropy = False

        if not saw_eoi:
            findings.append(
                Finding(
                    rule_id="PUB-STR-04",
                    forbidden_class="FC-02",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset=f"0x{pos:x}",
                    category="",
                    match_sha256_8=_sha256_8("missing_eoi"),
                    message="JPEG missing EOI marker",
                )
            )
        elif pos < n:
            findings.append(
                Finding(
                    rule_id="PUB-STR-04",
                    forbidden_class="FC-02",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset=f"0x{pos:x}",
                    category="",
                    match_sha256_8=_sha256_8(data[pos:]),
                    message=f"JPEG has {n - pos} trailing bytes after EOI",
                )
            )

    def _scan_webp(self, data: bytes, rel_path: str, findings: list[Finding]) -> None:
        if len(data) < 12 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
            findings.append(
                Finding(
                    rule_id="PUB-STR-05",
                    forbidden_class="FC-02",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset="0x0",
                    category="",
                    match_sha256_8=_sha256_8(data[:12]),
                    message="invalid WebP RIFF header",
                )
            )
            return
        riff_size = struct.unpack("<I", data[4:8])[0]
        declared_end = 8 + riff_size
        if declared_end > len(data):
            findings.append(
                Finding(
                    rule_id="PUB-STR-05",
                    forbidden_class="FC-02",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset="0x4",
                    category="",
                    match_sha256_8=_sha256_8(f"riff:{riff_size}"),
                    message="truncated WebP RIFF payload",
                )
            )
            return
        if declared_end < len(data):
            findings.append(
                Finding(
                    rule_id="PUB-STR-05",
                    forbidden_class="FC-02",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset=f"0x{declared_end:x}",
                    category="",
                    match_sha256_8=_sha256_8(data[declared_end:]),
                    message=f"WebP has {len(data) - declared_end} trailing bytes",
                )
            )
        pos = 12
        while pos < declared_end:
            if pos + 8 > declared_end:
                findings.append(
                    Finding(
                        rule_id="PUB-STR-05",
                        forbidden_class="FC-02",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"0x{pos:x}",
                        category="",
                        match_sha256_8=_sha256_8(f"chunk:{pos}"),
                        message="truncated WebP chunk header",
                    )
                )
                return
            fourcc = data[pos : pos + 4]
            csize = struct.unpack("<I", data[pos + 4 : pos + 8])[0]
            payload_start = pos + 8
            payload_end = payload_start + csize
            if payload_end > declared_end:
                findings.append(
                    Finding(
                        rule_id="PUB-STR-05",
                        forbidden_class="FC-02",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"0x{pos:x}",
                        category="",
                        match_sha256_8=_sha256_8(fourcc),
                        message="truncated WebP chunk payload",
                    )
                )
                return
            fourcc_upper = fourcc.upper()
            payload = data[payload_start:payload_end]
            if fourcc == b"ICCP":
                self._scan_text_rules(
                    payload.decode("latin1", errors="replace"),
                    f"{rel_path}:ICCP",
                    findings,
                )
            if fourcc in WEBP_FORBIDDEN_CHUNKS or fourcc_upper in WEBP_FORBIDDEN_CHUNKS:
                self._scan_text_rules(
                    payload.decode("latin1", errors="replace"),
                    f"{rel_path}:{fourcc.decode('ascii', 'replace')}",
                    findings,
                )
                findings.append(
                    Finding(
                        rule_id="PUB-STR-05",
                        forbidden_class="FC-02",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"0x{pos:x}",
                        category="",
                        match_sha256_8=_sha256_8(fourcc),
                        message=f"forbidden WebP metadata chunk {fourcc.decode('ascii', 'replace')}",
                    )
                )
            elif fourcc not in WEBP_ALLOWED_CHUNKS:
                self._scan_text_rules(
                    payload.decode("latin1", errors="replace"),
                    f"{rel_path}:{fourcc.decode('ascii', 'replace')}",
                    findings,
                )
                findings.append(
                    Finding(
                        rule_id="PUB-STR-05",
                        forbidden_class="FC-02",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"0x{pos:x}",
                        category="",
                        match_sha256_8=_sha256_8(fourcc),
                        message=f"unlisted WebP chunk {fourcc.decode('ascii', 'replace')}",
                    )
                )
            elif fourcc == b"VP8X" and csize >= 1:
                flags = payload[0]
                if flags & WEBP_VP8X_FORBIDDEN_MASK:
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-05",
                            forbidden_class="FC-02",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset=f"0x{payload_start:x}",
                            category="",
                            match_sha256_8=_sha256_8(f"vp8x:{flags:02x}"),
                            message="WebP VP8X header advertises EXIF/XMP metadata",
                        )
                    )
            pos = payload_end + (csize & 1)

    def _scan_image(self, path: Path, rel_path: str, findings: list[Finding]) -> None:
        data = path.read_bytes()
        ext = path.suffix.lower()
        if ext == ".png":
            if data[:2] == b"\xff\xd8":
                sev = self._baseline_severity(rel_path, BASELINE_JPEG_WITH_PNG_EXT)
                findings.append(
                    Finding(
                        rule_id="SITE-IMG-MAGIC-MISMATCH",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity=sev,
                        path=rel_path,
                        line_or_offset="0x0",
                        category="",
                        match_sha256_8=_sha256_8(data[:4]),
                        message="JPEG payload stored with .png extension",
                    )
                )
                self._scan_jpeg(data, rel_path, findings)
            else:
                self._scan_png(data, rel_path, findings)
        elif ext in (".jpg", ".jpeg"):
            self._scan_jpeg(data, rel_path, findings)
        elif ext == ".webp":
            self._scan_webp(data, rel_path, findings)
        elif ext == ".ico" and (len(data) < 4 or data[:4] != b"\x00\x00\x01\x00"):
            findings.append(
                Finding(
                    rule_id="PUB-STR-06",
                    forbidden_class="FC-14",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset="0x0",
                    category="",
                    match_sha256_8=_sha256_8(data[:4]),
                    message="invalid ICO file header",
                )
            )
        elif ext == ".woff2" and (len(data) < 4 or data[:4] != b"wOF2"):
            findings.append(
                Finding(
                    rule_id="PUB-STR-06",
                    forbidden_class="FC-14",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset="0x0",
                    category="",
                    match_sha256_8=_sha256_8(data[:4]),
                    message="invalid WOFF2 file header",
                )
            )

    def _scan_css(
        self, text: str, rel_path: str, root: Path, findings: list[Finding]
    ) -> bool:
        resolved_root = root.resolve()
        stripped = _decode_css_escapes(CSS_COMMENT_RE.sub("", text))
        for match in CSS_IMPORT_RE.finditer(stripped):
            findings.append(
                Finding(
                    rule_id="SITE-CSS-IMPORT",
                    forbidden_class="FC-16",
                    plane="public_ci",
                    severity="BLOCK",
                    path=rel_path,
                    line_or_offset=f"L{_line_number(stripped, match.start())}",
                    category="",
                    match_sha256_8=_sha256_8(match.group(0)),
                    message="CSS @import is forbidden",
                )
            )
        css_dir = (resolved_root / rel_path).parent
        for match in CSS_URL_RE.finditer(stripped):
            raw_url = (match.group(1) or match.group(2) or match.group(3) or "").strip()
            if not raw_url:
                continue
            collapsed = _collapse_scheme(raw_url)
            line = _line_number(stripped, match.start())
            if collapsed.startswith("data:"):
                findings.append(
                    Finding(
                        rule_id="SITE-CSS-DATA-URL",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{line}",
                        category="",
                        match_sha256_8=_sha256_8(raw_url[:64]),
                        message="CSS data: url() is forbidden",
                    )
                )
            elif collapsed.startswith(("javascript:", "vbscript:", "file:")):
                findings.append(
                    Finding(
                        rule_id="SITE-CSS-EXTERNAL-URL",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{line}",
                        category="",
                        match_sha256_8=_sha256_8(raw_url[:64]),
                        message="CSS unsafe URI scheme in url() is forbidden",
                    )
                )
            elif collapsed.startswith(("http://", "https://", "//")):
                findings.append(
                    Finding(
                        rule_id="SITE-CSS-EXTERNAL-URL",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{line}",
                        category="",
                        match_sha256_8=_sha256_8(raw_url[:120]),
                        message="CSS external url() is forbidden",
                    )
                )
            elif not raw_url.startswith("#"):
                sp = urlsplit(raw_url)
                p_part = unquote(sp.path)
                if p_part:
                    target = (
                        (resolved_root / p_part.lstrip("/")).resolve()
                        if p_part.startswith("/")
                        else (css_dir / p_part).resolve()
                    )
                    try:
                        target.relative_to(resolved_root)
                    except ValueError:
                        findings.append(
                            Finding(
                                rule_id="SITE-LINK-ESCAPE",
                                forbidden_class="FC-16",
                                plane="public_ci",
                                severity="BLOCK",
                                path=rel_path,
                                line_or_offset=f"L{line}",
                                category="",
                                match_sha256_8=_sha256_8(raw_url),
                                message="CSS url() escapes repository root",
                            )
                        )
                        continue
                    if not target.exists():
                        findings.append(
                            Finding(
                                rule_id="SITE-CSS-BROKEN-URL",
                                forbidden_class="FC-16",
                                plane="public_ci",
                                severity="BLOCK",
                                path=rel_path,
                                line_or_offset=f"L{line}",
                                category="",
                                match_sha256_8=_sha256_8(raw_url),
                                message="CSS url() references missing local asset",
                            )
                        )
        has_print = bool(CSS_PRINT_RE.search(stripped))
        if not has_print:
            findings.append(
                Finding(
                    rule_id="SITE-CSS-PRINT",
                    forbidden_class="FC-16",
                    plane="public_ci",
                    severity=self._baseline_severity(rel_path, BASELINE_NO_PRINT_CSS_FILES),
                    path=rel_path,
                    line_or_offset="L1",
                    category="",
                    match_sha256_8=_sha256_8(rel_path),
                    message="stylesheet lacks @media print rules",
                )
            )
        return has_print

    def _scan_fixture_provenance(
        self, data: Any, rel_path: str, findings: list[Finding]
    ) -> None:
        if (
            fnmatch.fnmatch(rel_path, "case-studies/*/fixtures/*.json")
            or fnmatch.fnmatch(rel_path, "case-studies/*/*/fixtures/*.json")
            or fnmatch.fnmatch(rel_path, "examples/*/fixtures/*.json")
        ):
            required = {
                "synthetic": True,
                "data_origin": "SYNTHETIC_FIXTURE_ONLY",
                "no_live_telemetry": True,
            }
            if not isinstance(data, dict):
                findings.append(
                    Finding(
                        rule_id="PUB-STR-08",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset="L1",
                        category="",
                        match_sha256_8=_sha256_8("not_object"),
                        message="synthetic fixture must be a JSON object with provenance fields",
                    )
                )
                return
            for key, expected in required.items():
                if data.get(key) is not expected and data.get(key) != expected:
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-08",
                            forbidden_class="FC-16",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset="L1",
                            category="",
                            match_sha256_8=_sha256_8(key),
                            message=f"synthetic fixture missing required {key}={expected!r}",
                        )
                    )

    def _check_html_site_quality(
        self,
        root: Path,
        inspectors: dict[str, _HTMLInspector],
        css_print_map: dict[str, bool],
        findings: list[Finding],
    ) -> None:
        resolved_root = root.resolve()
        for rel_path, ins in sorted(inspectors.items()):
            # Inline SVG hygiene findings
            for rule_id, fcls, line, val, msg in ins.inline_svg_findings:
                sev = "BLOCK"
                if (
                    self.allow_baseline_exceptions
                    and rel_path in BASELINE_HTML_SVG_EMBEDDED_RASTER
                    and rule_id == "PUB-STR-02"
                    and re.fullmatch(
                        r"data:image/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+",
                        val,
                        re.IGNORECASE,
                    )
                ):
                    sev = "WARN"
                findings.append(
                    Finding(
                        rule_id=rule_id,
                        forbidden_class=fcls,
                        plane="public_ci",
                        severity=sev,
                        path=rel_path,
                        line_or_offset=f"L{line}",
                        category="",
                        match_sha256_8=_sha256_8(val),
                        message=msg,
                    )
                )

            # CSP checks
            if not ins.csp_values:
                findings.append(
                    Finding(
                        rule_id="SITE-CSP-MISSING",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset="L1",
                        category="",
                        match_sha256_8=_sha256_8(rel_path),
                        message="missing Content-Security-Policy meta tag",
                    )
                )
            elif len(ins.csp_values) > 1:
                findings.append(
                    Finding(
                        rule_id="SITE-CSP-DUPLICATE",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset="L1",
                        category="",
                        match_sha256_8=_sha256_8(str(len(ins.csp_values))),
                        message="duplicate Content-Security-Policy meta tags",
                    )
                )
            else:
                csp = ins.csp_values[0].strip()
                if csp != CANONICAL_CSP:
                    if (
                        csp.rstrip(";").strip() == CANONICAL_CSP
                        and csp.endswith(";")
                        and self.allow_baseline_exceptions
                        and rel_path in BASELINE_CSP_TRAILING_SEMICOLON
                    ):
                        sev = "WARN"
                        msg = "CSP has trailing semicolon (baseline debt)"
                    else:
                        sev = "BLOCK"
                        msg = "CSP deviates from canonical site policy"
                    findings.append(
                        Finding(
                            rule_id="SITE-CSP-DRIFT",
                            forbidden_class="FC-16",
                            plane="public_ci",
                            severity=sev,
                            path=rel_path,
                            line_or_offset="L1",
                            category="",
                            match_sha256_8=_sha256_8(csp),
                            message=msg,
                        )
                    )

            for line, content in ins.meta_refreshes:
                findings.append(
                    Finding(
                        rule_id="SITE-HTML-META-REFRESH",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity=self._baseline_severity(rel_path, BASELINE_META_REFRESH),
                        path=rel_path,
                        line_or_offset=f"L{line}",
                        category="",
                        match_sha256_8=_sha256_8(content),
                        message="meta http-equiv='refresh' redirect detected",
                    )
                )
            for line, src in ins.external_scripts:
                findings.append(
                    Finding(
                        rule_id="SITE-CSP-EXT-SCRIPT",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{line}",
                        category="",
                        match_sha256_8=_sha256_8(src),
                        message="external <script src> is forbidden",
                    )
                )
            for line in ins.iframe_srcdocs:
                findings.append(
                    Finding(
                        rule_id="SITE-HTML-IFRAME-SRCDOC",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{line}",
                        category="",
                        match_sha256_8=_sha256_8(f"srcdoc:{line}"),
                        message="<iframe srcdoc> is forbidden",
                    )
                )
            for line, tag in ins.inline_style_attrs:
                findings.append(
                    Finding(
                        rule_id="SITE-CSP-INLINE-STYLE",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{line}",
                        category="",
                        match_sha256_8=_sha256_8(tag),
                        message=f"inline style attribute forbidden on <{tag}>",
                    )
                )
            for line, tag, attr in ins.inline_on_attrs:
                findings.append(
                    Finding(
                        rule_id="SITE-CSP-INLINE-EVENT",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{line}",
                        category="",
                        match_sha256_8=_sha256_8(f"{tag}:{attr}"),
                        message=f"inline event handler {attr} forbidden on <{tag}>",
                    )
                )
            for line in ins.style_tags:
                findings.append(
                    Finding(
                        rule_id="SITE-CSP-STYLE-TAG",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{line}",
                        category="",
                        match_sha256_8=_sha256_8(f"style:{line}"),
                        message="<style> element is forbidden",
                    )
                )
            for line, stype in ins.inline_scripts:
                findings.append(
                    Finding(
                        rule_id="SITE-CSP-INLINE-SCRIPT",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{line}",
                        category="",
                        match_sha256_8=_sha256_8(stype),
                        message="inline executable <script> is forbidden",
                    )
                )

            # JSON data islands (PUB-STR-09)
            for line, body in ins.json_islands:
                try:
                    parsed_island = json.loads(body)
                except json.JSONDecodeError as exc:
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-09",
                            forbidden_class="FC-02",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset=f"L{line}",
                            category="",
                            match_sha256_8=_sha256_8(str(exc)),
                            message=f"invalid inline JSON data island: {exc}",
                        )
                    )
                    self._scan_text_rules(body, f"{rel_path}:json-island@{line}", findings)
                else:
                    self._scan_text_rules(
                        json.dumps(parsed_island, ensure_ascii=False),
                        f"{rel_path}:json-island@{line}",
                        findings,
                    )

            # HTML hygiene & WCAG basics
            if not ins.lang:
                findings.append(
                    Finding(
                        rule_id="SITE-HTML-LANG",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset="L1",
                        category="",
                        match_sha256_8=_sha256_8(rel_path),
                        message="<html> element missing lang attribute",
                    )
                )
            if not ins.has_viewport:
                findings.append(
                    Finding(
                        rule_id="SITE-HTML-VIEWPORT",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity=self._baseline_severity(rel_path, BASELINE_MISSING_VIEWPORT),
                        path=rel_path,
                        line_or_offset="L1",
                        category="",
                        match_sha256_8=_sha256_8(rel_path),
                        message="missing <meta name='viewport'>",
                    )
                )
            if not ins.has_skip_link:
                findings.append(
                    Finding(
                        rule_id="SITE-HTML-SKIP-LINK",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity=self._baseline_severity(rel_path, BASELINE_MISSING_SKIP_LINK),
                        path=rel_path,
                        line_or_offset="L1",
                        category="",
                        match_sha256_8=_sha256_8(rel_path),
                        message="missing .skip-link accessibility anchor",
                    )
                )
            for line, src in ins.imgs_missing_alt:
                findings.append(
                    Finding(
                        rule_id="SITE-HTML-IMG-ALT",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{line}",
                        category="",
                        match_sha256_8=_sha256_8(src),
                        message="<img> missing alt attribute",
                    )
                )
            for line, href in ins.blank_missing_noopener:
                findings.append(
                    Finding(
                        rule_id="SITE-HTML-NOOPENER",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{line}",
                        category="",
                        match_sha256_8=_sha256_8(href),
                        message="target='_blank' link missing rel='noopener'",
                    )
                )
            for elem_id, count in sorted(ins.ids.items()):
                if count > 1:
                    findings.append(
                        Finding(
                            rule_id="SITE-HTML-DUP-ID",
                            forbidden_class="FC-16",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset="dom",
                            category="",
                            match_sha256_8=_sha256_8(elem_id),
                            message=f"duplicate HTML id attribute ({count} occurrences)",
                        )
                    )
            for line, msg in ins.unbalanced_tags:
                findings.append(
                    Finding(
                        rule_id="SITE-HTML-UNBALANCED",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{line}",
                        category="",
                        match_sha256_8=_sha256_8(msg),
                        message=msg,
                    )
                )
            for open_tag, open_line in ins._stack:
                findings.append(
                    Finding(
                        rule_id="SITE-HTML-UNBALANCED",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=rel_path,
                        line_or_offset=f"L{open_line}",
                        category="",
                        match_sha256_8=_sha256_8(open_tag),
                        message=f"unclosed <{open_tag}> element",
                    )
                )

            # Page-level @media print coverage across linked stylesheets
            src_dir = (root / rel_path).parent
            has_page_print_css = False
            for href in ins.stylesheets:
                sp = urlsplit(href)
                p_part = unquote(sp.path)
                if not p_part or href.startswith(("http://", "https://")):
                    continue
                target = (
                    (resolved_root / p_part.lstrip("/")).resolve()
                    if p_part.startswith("/")
                    else (src_dir / p_part).resolve()
                )
                try:
                    css_rel = target.relative_to(resolved_root).as_posix()
                except ValueError:
                    continue
                if css_print_map.get(css_rel):
                    has_page_print_css = True
                    break
            if not has_page_print_css:
                findings.append(
                    Finding(
                        rule_id="SITE-PAGE-PRINT-CSS",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity=self._baseline_severity(rel_path, BASELINE_NO_PRINT_CSS_PAGES),
                        path=rel_path,
                        line_or_offset="L1",
                        category="",
                        match_sha256_8=_sha256_8(rel_path),
                        message="page does not link any stylesheet containing @media print",
                    )
                )

            # Internal links, fragment anchors, local assets, and unsafe URI schemes
            for tag, attr, raw_ref, line in ins.refs:
                collapsed = _collapse_scheme(raw_ref)
                if collapsed.startswith(("javascript:", "vbscript:", "file:")):
                    findings.append(
                        Finding(
                            rule_id="SITE-HTML-JS-URI",
                            forbidden_class="FC-16",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset=f"L{line}",
                            category="",
                            match_sha256_8=_sha256_8(raw_ref[:64]),
                            message="unsafe URI scheme is forbidden",
                        )
                    )
                    continue
                if collapsed.startswith(("data:text/html", "data:application/xhtml+xml")):
                    findings.append(
                        Finding(
                            rule_id="SITE-HTML-JS-URI",
                            forbidden_class="FC-16",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset=f"L{line}",
                            category="",
                            match_sha256_8=_sha256_8(raw_ref[:64]),
                            message="active data: URI is forbidden",
                        )
                    )
                    continue
                if LOCALHOST_URL_RE.search(raw_ref):
                    findings.append(
                        Finding(
                            rule_id="SITE-HTML-LOCALHOST",
                            forbidden_class="FC-16",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset=f"L{line}",
                            category="",
                            match_sha256_8=_sha256_8(raw_ref[:120]),
                            message="production page links to localhost/loopback URL",
                        )
                    )
                    continue
                if collapsed.startswith(("http://", "https://", "mailto:", "tel:", "data:", "blob:")):
                    continue

                sp = urlsplit(raw_ref)
                path_part = unquote(sp.path)
                frag = unquote(sp.fragment)
                if not path_part:
                    target = resolved_root / rel_path
                elif path_part.startswith("/"):
                    target = (resolved_root / path_part.lstrip("/")).resolve()
                else:
                    target = (src_dir / path_part).resolve()

                try:
                    trel = target.relative_to(resolved_root).as_posix()
                except ValueError:
                    findings.append(
                        Finding(
                            rule_id="SITE-LINK-ESCAPE",
                            forbidden_class="FC-16",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset=f"L{line}",
                            category="",
                            match_sha256_8=_sha256_8(raw_ref),
                            message="relative link escapes repository root",
                        )
                    )
                    continue

                if target.is_dir():
                    target = target / "index.html"
                    trel = target.relative_to(resolved_root).as_posix()
                if not target.exists():
                    findings.append(
                        Finding(
                            rule_id="SITE-LINK-BROKEN",
                            forbidden_class="FC-16",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_path,
                            line_or_offset=f"L{line}",
                            category="",
                            match_sha256_8=_sha256_8(raw_ref),
                            message=f"broken local {tag}[{attr}] target",
                        )
                    )
                    continue
                if frag and target.suffix.lower() == ".html":
                    target_ins = inspectors.get(trel)
                    if target_ins is None or frag not in target_ins.ids:
                        findings.append(
                            Finding(
                                rule_id="SITE-FRAGMENT-BROKEN",
                                forbidden_class="FC-16",
                                plane="public_ci",
                                severity="BLOCK",
                                path=rel_path,
                                line_or_offset=f"L{line}",
                                category="",
                                match_sha256_8=_sha256_8(raw_ref),
                                message=f"missing #fragment anchor in {trel}",
                            )
                        )

    def scan_directory(self, root: Path) -> list[Finding]:
        if not root.exists() or not root.is_dir():
            raise FileNotFoundError(f"Scan root does not exist or is not a directory: {root}")
        findings: list[Finding] = []
        resolved_root = root.resolve()
        inspectors: dict[str, _HTMLInspector] = {}
        css_print_map: dict[str, bool] = {}

        for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
            dirnames[:] = sorted(d for d in dirnames if d not in (".git", "__pycache__"))
            cur_dir = Path(dirpath)
            for dname in list(dirnames):
                dp = cur_dir / dname
                rel_d = dp.relative_to(root).as_posix()
                if dp.is_symlink():
                    target = os.readlink(dp)
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-07",
                            forbidden_class="FC-16",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_d,
                            line_or_offset="symlink",
                            category="",
                            match_sha256_8=_sha256_8(target),
                            message="directory symlink forbidden in public site tree",
                        )
                    )
                if dname in FORBIDDEN_PATH_SEGMENTS or dname.lower().startswith("private:"):
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-07",
                            forbidden_class="FC-16",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel_d,
                            line_or_offset="path",
                            category="",
                            match_sha256_8=_sha256_8(rel_d),
                            message="forbidden hidden/review directory segment",
                        )
                    )

            for fname in sorted(filenames):
                fpath = cur_dir / fname
                rel = fpath.relative_to(root).as_posix()
                # Linked git worktrees store .git as a regular file at repo root.
                if rel == ".git":
                    continue
                st = os.lstat(fpath)
                if stat.S_ISLNK(st.st_mode):
                    target = os.readlink(fpath)
                    is_abs = os.path.isabs(target)
                    escapes = False
                    try:
                        fpath.resolve().relative_to(resolved_root)
                    except ValueError:
                        escapes = True
                    msg = (
                        "absolute symlink forbidden"
                        if is_abs
                        else ("escaping symlink forbidden" if escapes else "symlink forbidden")
                    )
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-07",
                            forbidden_class="FC-16",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel,
                            line_or_offset="symlink",
                            category="",
                            match_sha256_8=_sha256_8(target),
                            message=msg,
                        )
                    )
                    continue
                if not stat.S_ISREG(st.st_mode):
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-07",
                            forbidden_class="FC-16",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel,
                            line_or_offset="special",
                            category="",
                            match_sha256_8=_sha256_8(f"mode:{st.st_mode}"),
                            message="non-regular file forbidden in public site tree",
                        )
                    )
                    continue

                if any(
                    seg in FORBIDDEN_PATH_SEGMENTS or seg.lower().startswith("private:")
                    for seg in fpath.relative_to(root).parts
                ):
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-07",
                            forbidden_class="FC-16",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel,
                            line_or_offset="path",
                            category="",
                            match_sha256_8=_sha256_8(rel),
                            message="forbidden hidden/review path segment",
                        )
                    )

                ext = fpath.suffix.lower()
                if fname in FORBIDDEN_FILENAMES or fname.startswith(FORBIDDEN_FILENAME_PREFIXES):
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-06",
                            forbidden_class="FC-14",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel,
                            line_or_offset="filename",
                            category="",
                            match_sha256_8=_sha256_8(fname),
                            message="forbidden filename in public site tree",
                        )
                    )
                    continue
                if ext in FORBIDDEN_EXTENSIONS:
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-06",
                            forbidden_class="FC-14",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel,
                            line_or_offset="filename",
                            category="",
                            match_sha256_8=_sha256_8(ext),
                            message=f"forbidden file extension {ext}",
                        )
                    )
                    continue
                if fname not in ALLOWED_EXACT_FILENAMES and ext not in ALLOWED_PUBLIC_EXTENSIONS:
                    findings.append(
                        Finding(
                            rule_id="PUB-STR-06",
                            forbidden_class="FC-14",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel,
                            line_or_offset="filename",
                            category="",
                            match_sha256_8=_sha256_8(ext or fname),
                            message=f"unlisted file extension {ext or fname}",
                        )
                    )
                    continue

                if ext in (".png", ".jpg", ".jpeg", ".webp", ".ico", ".woff2"):
                    self._scan_image(fpath, rel, findings)
                    continue
                if ext not in TEXT_EXTENSIONS and fname not in TEXT_EXACT_FILENAMES:
                    continue

                raw_bytes = fpath.read_bytes()
                try:
                    text = raw_bytes.decode("utf-8")
                except UnicodeDecodeError as exc:
                    findings.append(
                        Finding(
                            rule_id="SITE-UTF8-INVALID",
                            forbidden_class="FC-16",
                            plane="public_ci",
                            severity="BLOCK",
                            path=rel,
                            line_or_offset=f"0x{exc.start:x}",
                            category="",
                            match_sha256_8=_sha256_8(raw_bytes[:32]),
                            message="invalid UTF-8 encoding",
                        )
                    )
                    continue

                self._scan_text_rules(text, rel, findings)

                if ext == ".svg":
                    self._scan_svg(raw_bytes, rel, findings)
                elif ext == ".json":
                    try:
                        parsed = json.loads(text)
                    except json.JSONDecodeError as exc:
                        findings.append(
                            Finding(
                                rule_id="PUB-STR-09",
                                forbidden_class="FC-02",
                                plane="public_ci",
                                severity="BLOCK",
                                path=rel,
                                line_or_offset=f"L{exc.lineno}",
                                category="",
                                match_sha256_8=_sha256_8(str(exc)),
                                message=f"malformed JSON: {exc.msg}",
                            )
                        )
                    else:
                        self._scan_fixture_provenance(parsed, rel, findings)
                elif ext == ".xml":
                    if re.search(r"<!\s*(?:DOCTYPE|ENTITY)\b", text, re.IGNORECASE):
                        findings.append(
                            Finding(
                                rule_id="PUB-STR-09",
                                forbidden_class="FC-02",
                                plane="public_ci",
                                severity="BLOCK",
                                path=rel,
                                line_or_offset="L1",
                                category="",
                                match_sha256_8=_sha256_8("xml_doctype"),
                                message="XML DOCTYPE/ENTITY declaration forbidden",
                            )
                        )
                    else:
                        try:
                            ET.fromstring(text)
                        except ET.ParseError as exc:
                            findings.append(
                                Finding(
                                    rule_id="PUB-STR-09",
                                    forbidden_class="FC-02",
                                    plane="public_ci",
                                    severity="BLOCK",
                                    path=rel,
                                    line_or_offset="L1",
                                    category="",
                                    match_sha256_8=_sha256_8(str(exc)),
                                    message=f"malformed XML: {exc}",
                                )
                            )
                elif ext == ".css":
                    css_print_map[rel] = self._scan_css(text, rel, resolved_root, findings)
                elif ext == ".html":
                    if "&" in text:
                        unescaped = html.unescape(text)
                        if unescaped != text:
                            self._scan_text_rules(unescaped, f"{rel}:html-unescaped", findings)
                    ins = _HTMLInspector(rel)
                    ins.feed(text)
                    ins.close()
                    inspectors[rel] = ins

        self._check_html_site_quality(resolved_root, inspectors, css_print_map, findings)

        if self.run_external_tools and self.local_rules.external_tool_gates:
            self._run_external_tool_gates(resolved_root, None, findings)

        return findings

    def _run_external_tool_gates(
        self, repo_root: Path, log_range: str | None, findings: list[Finding]
    ) -> None:
        for gate in self.local_rules.external_tool_gates:
            binary = str(gate.get("binary", ""))
            gate_id = str(gate.get("id", "LOC-TOOL-01"))
            fcls = str(gate.get("forbidden_class", "FC-14"))
            if not binary or not Path(binary).exists():
                if gate.get("fail_if_binary_missing", True):
                    raise FileNotFoundError(f"Required local tool missing: {binary}")
                continue
            cmd_key = "git_history_cmd" if log_range else "working_tree_cmd"
            template = gate.get(cmd_key)
            if not isinstance(template, list) or not template:
                continue
            cmd: list[str] = []
            for part in template:
                token = str(part)
                token = token.replace("<TARGET_DIR>", str(repo_root))
                token = token.replace("<REPO_DIR>", str(repo_root))
                if log_range:
                    token = token.replace("<BASE>..HEAD", log_range)
                cmd.append(token)
            proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
            if proc.returncode != 0:
                findings.append(
                    Finding(
                        rule_id=gate_id,
                        forbidden_class=fcls,
                        plane="local_private",
                        severity="BLOCK",
                        path="repo" if not log_range else log_range,
                        line_or_offset=f"rc={proc.returncode}",
                        category="",
                        match_sha256_8=_sha256_8(f"{gate_id}:{proc.returncode}"),
                        message=f"external tool gate {gate.get('name', gate_id)} failed (output redacted)",
                    )
                )

    @staticmethod
    def _split_diff_range(diff_range: str) -> tuple[str, str, bool]:
        if "..." in diff_range:
            left, right = diff_range.split("...", 1)
            is_triple = True
        elif ".." in diff_range:
            left, right = diff_range.split("..", 1)
            is_triple = False
        else:
            raise ValueError(f"Invalid git diff range (expected A..B or A...B): {diff_range!r}")
        left = left.strip()
        right = (right.strip() or "HEAD")
        if not left or left.startswith("-") or right.startswith("-"):
            raise ValueError(f"Unsafe git ref in diff range: {diff_range!r}")
        return left, right, is_triple

    def check_git_diff(
        self, repo_root: Path, diff_range: str
    ) -> tuple[list[Finding], bool]:
        """Inspect git diff, commit history/patches, emails/names, branch, and protected paths."""
        findings: list[Finding] = []
        protected_hit = False

        left_ref, right_ref, is_triple = self._split_diff_range(diff_range)

        for label, ref in (("base", left_ref), ("head", right_ref)):
            verify = subprocess.run(
                ["git", "-C", str(repo_root), "rev-parse", "--verify", "--quiet", f"{ref}^{{commit}}"],
                capture_output=True,
                text=True,
                check=False,
            )
            if verify.returncode != 0:
                raise ValueError(f"Invalid git {label} ref in diff range: {diff_range}")

        if is_triple:
            mb_proc = subprocess.run(
                ["git", "-C", str(repo_root), "merge-base", left_ref, right_ref],
                capture_output=True,
                text=True,
                check=False,
            )
            if mb_proc.returncode != 0 or not mb_proc.stdout.strip():
                raise ValueError(f"git merge-base failed for {diff_range}")
            log_base = mb_proc.stdout.strip()
            net_diff_spec = f"{left_ref}...{right_ref}"
        else:
            log_base = left_ref
            net_diff_spec = f"{left_ref}..{right_ref}"
        log_range = f"{log_base}..{right_ref}"

        def _check_path(raw_path: str, source: str) -> None:
            nonlocal protected_hit
            norm = _normalize_rel_path(raw_path)
            if norm in self.protected_paths:
                protected_hit = True
                findings.append(
                    Finding(
                        rule_id="PUB-STR-11",
                        forbidden_class="FC-16",
                        plane="public_ci",
                        severity="BLOCK",
                        path=raw_path,
                        line_or_offset=source,
                        category="",
                        match_sha256_8=_sha256_8(norm),
                        message="protected path must not be created, modified, renamed, or deleted",
                    )
                )

        for label, args in (
            ("diff", ["diff", "--name-status", "-M", "-C", "-z", net_diff_spec]),
            ("cached", ["diff", "--cached", "--name-status", "-M", "-C", "-z"]),
        ):
            proc = subprocess.run(
                ["git", "-C", str(repo_root), *args],
                capture_output=True,
                check=False,
            )
            if proc.returncode != 0:
                raise ValueError(f"git {label} failed for {net_diff_spec}")
            tokens = proc.stdout.decode("utf-8", errors="replace").split("\x00")
            idx = 0
            while idx < len(tokens) and tokens[idx]:
                status = tokens[idx]
                idx += 1
                if status.startswith(("R", "C")) and idx + 1 < len(tokens):
                    _check_path(tokens[idx], label)
                    _check_path(tokens[idx + 1], label)
                    idx += 2
                elif idx < len(tokens):
                    _check_path(tokens[idx], label)
                    idx += 1

        porcelain = subprocess.run(
            ["git", "-C", str(repo_root), "status", "--porcelain", "--untracked-files=all", "-z"],
            capture_output=True,
            check=False,
        )
        if porcelain.returncode != 0:
            raise ValueError("git status --porcelain failed")
        entries = porcelain.stdout.decode("utf-8", errors="replace").split("\x00")
        idx = 0
        while idx < len(entries) and entries[idx]:
            entry = entries[idx]
            status = entry[:2]
            path1 = entry[3:]
            _check_path(path1, "worktree")
            idx += 1
            if ("R" in status or "C" in status) and idx < len(entries) and entries[idx]:
                _check_path(entries[idx], "worktree")
                idx += 1

        branch = subprocess.run(
            ["git", "-C", str(repo_root), "rev-parse", "--abbrev-ref", "HEAD"],
            capture_output=True,
            text=True,
            check=False,
        )
        if branch.returncode != 0:
            raise ValueError("git rev-parse --abbrev-ref HEAD failed")
        branch_name = branch.stdout.strip()
        if branch_name and branch_name != "HEAD":
            self._scan_text_rules(branch_name, "git:branch", findings)

        log_proc = subprocess.run(
            [
                "git",
                "-C",
                str(repo_root),
                "log",
                "--format=%H%x00%P%x00%an%x00%ae%x00%cn%x00%ce%x00%B%x1e",
                log_range,
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if log_proc.returncode != 0:
            raise ValueError(f"git log failed for {log_range}")
        for record in log_proc.stdout.split("\x1e"):
            record = record.strip("\n")
            if not record:
                continue
            parts = record.split("\x00", 6)
            if len(parts) < 7:
                continue
            sha, parents, an, ae, cn, ce, body = parts
            short_sha = sha[:12]
            if ae.strip() not in ALLOWED_GIT_AUTHOR_EMAILS:
                findings.append(
                    Finding(
                        rule_id="PUB-STR-10",
                        forbidden_class="FC-01",
                        plane="public_ci",
                        severity="BLOCK",
                        path=f"git:commit:{short_sha}",
                        line_or_offset="author",
                        category="",
                        match_sha256_8=_sha256_8(ae.strip()),
                        message="commit author email is not in allowlist",
                    )
                )
            if ce.strip() not in ALLOWED_GIT_COMMITTER_EMAILS:
                findings.append(
                    Finding(
                        rule_id="PUB-STR-10",
                        forbidden_class="FC-01",
                        plane="public_ci",
                        severity="BLOCK",
                        path=f"git:commit:{short_sha}",
                        line_or_offset="committer",
                        category="",
                        match_sha256_8=_sha256_8(ce.strip()),
                        message="commit committer email is not in allowlist",
                    )
                )
            if len(parents.split()) > 1 and not self.allow_merges:
                findings.append(
                    Finding(
                        rule_id="PUB-STR-10",
                        forbidden_class="FC-01",
                        plane="public_ci",
                        severity="BLOCK",
                        path=f"git:commit:{short_sha}",
                        line_or_offset="parents",
                        category="",
                        match_sha256_8=_sha256_8(parents),
                        message="merge commit detected in PR range",
                    )
                )
            self._scan_text_rules(an, f"git:commit:{short_sha}:author-name", findings)
            self._scan_text_rules(cn, f"git:commit:{short_sha}:committer-name", findings)
            self._scan_text_rules(body, f"git:commit:{short_sha}:msg", findings)

        # Scan EVERY non-merge commit patch so transient secrets added in an
        # earlier commit and deleted in a later commit cannot slip into history.
        history_patch = subprocess.run(
            [
                "git",
                "-C",
                str(repo_root),
                "log",
                "-p",
                "--no-merges",
                "--no-color",
                "-U0",
                "--format=__COMMIT__%H",
                log_range,
            ],
            capture_output=True,
            text=True,
            errors="replace",
            check=False,
        )
        if history_patch.returncode != 0:
            raise ValueError(f"git log -p failed for {log_range}")
        cur_commit = "unknown"
        cur_file = "unknown"
        added_lines: list[str] = []

        def _flush_added() -> None:
            if added_lines:
                self._scan_text_rules(
                    "\n".join(added_lines),
                    f"git:patch:{cur_commit}:{cur_file}",
                    findings,
                )
                added_lines.clear()

        for line in history_patch.stdout.splitlines():
            if line.startswith("__COMMIT__"):
                _flush_added()
                cur_commit = line[10:22]
                cur_file = "unknown"
            elif line.startswith("+++ b/"):
                _flush_added()
                cur_file = line[6:]
            elif line.startswith("+") and not line.startswith("+++"):
                added_lines.append(line[1:])
        _flush_added()

        # Also scan net diff added lines.
        patch_proc = subprocess.run(
            ["git", "-C", str(repo_root), "diff", "-U0", "--no-color", net_diff_spec],
            capture_output=True,
            text=True,
            errors="replace",
            check=False,
        )
        if patch_proc.returncode != 0:
            raise ValueError(f"git diff failed for {net_diff_spec}")
        net_added: list[str] = []
        net_file = "git:diff"
        for line in patch_proc.stdout.splitlines():
            if line.startswith("+++ b/"):
                if net_added:
                    self._scan_text_rules("\n".join(net_added), f"diff:{net_file}", findings)
                    net_added = []
                net_file = line[6:]
            elif line.startswith("+") and not line.startswith("+++"):
                net_added.append(line[1:])
        if net_added:
            self._scan_text_rules("\n".join(net_added), f"diff:{net_file}", findings)

        if self.run_external_tools and self.local_rules.external_tool_gates:
            self._run_external_tool_gates(repo_root, log_range, findings)

        return findings, protected_hit


# ---------------------------------------------------------------------------
# Pure-stdlib synthetic binary builders (used by built-in self-test)
# ---------------------------------------------------------------------------


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = binascii.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def build_minimal_png(
    extra_chunks: list[tuple[bytes, bytes]] | None = None, trailer: bytes = b""
) -> bytes:
    ihdr = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
    idat = zlib.compress(b"\x00\x00\x00\x00")
    parts = [PNG_SIGNATURE, _png_chunk(b"IHDR", ihdr)]
    for ctype, cdata in extra_chunks or []:
        parts.append(_png_chunk(ctype, cdata))
    parts.append(_png_chunk(b"IDAT", idat))
    parts.append(_png_chunk(b"IEND", b""))
    return b"".join(parts) + trailer


def build_minimal_jpeg(
    extra_segments: list[tuple[int, bytes]] | None = None, trailer: bytes = b""
) -> bytes:
    app0_payload = b"JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
    sof0_payload = struct.pack(">BHHB", 8, 1, 1, 1) + b"\x01\x11\x00"
    sos_payload = b"\x01\x01\x00\x00\x3f\x00"
    parts = [
        b"\xff\xd8",
        b"\xff\xe0" + struct.pack(">H", len(app0_payload) + 2) + app0_payload,
    ]
    for marker, payload in extra_segments or []:
        parts.append(struct.pack(">HH", marker, len(payload) + 2) + payload)
    parts.extend(
        [
            b"\xff\xc0" + struct.pack(">H", len(sof0_payload) + 2) + sof0_payload,
            b"\xff\xda" + struct.pack(">H", len(sos_payload) + 2) + sos_payload,
            b"\x00\xff\xd9",
            trailer,
        ]
    )
    return b"".join(parts)


def build_minimal_webp(
    extra_chunks: list[tuple[bytes, bytes]] | None = None,
    vp8x_flags: int | None = None,
    trailer: bytes = b"",
) -> bytes:
    chunks: list[bytes] = []
    if vp8x_flags is not None:
        payload = struct.pack("<B3x3s3s", vp8x_flags, b"\x00\x00\x00", b"\x00\x00\x00")
        chunks.append(b"VP8X" + struct.pack("<I", len(payload)) + payload)
    vp8l_payload = b"\x2f\x00\x00\x00\x00\x00\x00\x00"
    chunks.append(b"VP8L" + struct.pack("<I", len(vp8l_payload)) + vp8l_payload)
    for fourcc, payload in extra_chunks or []:
        pad = b"\x00" if (len(payload) & 1) else b""
        chunks.append(fourcc + struct.pack("<I", len(payload)) + payload + pad)
    body = b"WEBP" + b"".join(chunks)
    return b"RIFF" + struct.pack("<I", len(body)) + body + trailer


def _clean_html(body: str = '<main id="main"><h1>Hello</h1></main>') -> str:
    return (
        "<!doctype html>\n"
        '<html lang="en">\n'
        "<head>\n"
        '  <meta charset="utf-8">\n'
        '  <meta name="viewport" content="width=device-width, initial-scale=1">\n'
        f'  <meta http-equiv="Content-Security-Policy" content="{CANONICAL_CSP}">\n'
        "  <title>Clean Fixture</title>\n"
        '  <link rel="stylesheet" href="./styles.css">\n'
        "</head>\n"
        "<body>\n"
        '  <a class="skip-link" href="#main">Skip</a>\n'
        f"  {body}\n"
        "</body>\n"
        "</html>\n"
    )


def _clean_css() -> str:
    return "body { color: #111; }\n@media print { body { color: #000; } }\n"


def _clean_svg() -> str:
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">'
        '<rect width="10" height="10" fill="#000"/>'
        "</svg>\n"
    )


def run_self_test() -> tuple[bool, list[str]]:
    """Run built-in positive (14) and negative (7) synthetic controls."""
    errors: list[str] = []
    v = SiteValidator(strict=True)

    def _rule_ids(text: str) -> set[str]:
        found: list[Finding] = []
        v._scan_text_rules(text, "selftest.txt", found)
        return {f.rule_id for f in found if f.severity == "BLOCK"}

    # PC-PUB-01: RFC1918, RFC6598, link-local, IPv6 ULA
    ids = _rule_ids(
        " ".join(
            [
                "192." + "168.250.17",
                "10." + "240.88.77",
                "172." + "29.1.5",
                "100." + "64.12.34",
                "169." + "254.1.2",
                "fd12:" + "3456:789a::1",
            ]
        )
    )
    if not {"PUB-REG-01", "PUB-REG-02", "PUB-REG-03"}.issubset(ids):
        errors.append(f"PC-PUB-01 failed: got {sorted(ids)}")

    # PC-PUB-02: partial masked LAN + generic invented VLAN/vmk values
    ids = _rule_ids(
        " ".join(["node ." + "42", "10.0." + "x.9", "`." + "249`", "VL" + "AN-999", "vm" + "k15"])
    )
    if not {"PUB-REG-04", "PUB-REG-05"}.issubset(ids):
        errors.append(f"PC-PUB-02 failed: got {sorted(ids)}")

    # PC-PUB-03: internal TLDs
    ids = _rule_ids(
        "buildbox." + "ho" + "me." + "arpa "
        + "svc.cluster." + "loc" + "al "
        + "app." + "co" + "rp." + "inter" + "nal"
    )
    if "PUB-REG-06" not in ids:
        errors.append(f"PC-PUB-03 failed: got {sorted(ids)}")

    # PC-PUB-04: MAC addresses
    ids = _rule_ids(
        ":".join(("aa", "bb", "cc", "dd", "ee", "ff"))
        + " "
        + "-".join(("AA", "BB", "CC", "DD", "EE", "FF"))
    )
    if "PUB-REG-07" not in ids:
        errors.append(f"PC-PUB-04 failed: got {sorted(ids)}")

    # PC-PUB-05: GPU UUID, service tag, vm_uuid
    ids = _rule_ids(
        "GP"
        + "U-12345678-1234-1234-1234-123456789abc "
        + "service_"
        + "tag: AB12CD3 "
        + "vm_"
        + "uuid: 11111111-2222-3333-4444-555555555555"
    )
    if not {"PUB-REG-08", "PUB-REG-09", "PUB-REG-22"}.issubset(ids):
        errors.append(f"PC-PUB-05 failed: got {sorted(ids)}")

    # PC-PUB-06: local absolute paths, remote login command, service account
    ids = _rule_ids(
        "/ho" + "me/sampleacct/work "
        + "C:\\Us" + "ers\\sample\\repo "
        + "s" + "sh " + "lab" + "user" + "@" + "target.example "
        + "sv" + "c_runner"
    )
    if not {"PUB-REG-10", "PUB-REG-11"}.issubset(ids):
        errors.append(f"PC-PUB-06 failed: got {sorted(ids)}")

    # PC-PUB-07: API token prefix, PEM header, JWT, credential assignment
    ids = _rule_ids(
        " ".join(
            [
                "gh" + "p_" + ("A1b2" * 6),
                "-----BEG" + "IN PRIVATE KE" + "Y-----",
                "eyJ" + "hbGciOiJub25lIn0.eyJ" + "zdWIiOiJ0ZXN0In0.abcdefghijk",
                "api_" + "key=" + '"' + "SYNTH_" + "TOK_" + "123456789" + '"',
            ]
        )
    )
    if not {"PUB-REG-13", "PUB-REG-14", "PUB-REG-15", "PUB-REG-16"}.issubset(ids):
        errors.append(f"PC-PUB-07 failed: got {sorted(ids)}")

    # PC-PUB-08: email, dmesg, raw git commit, draft marker, phone, proprietary
    ids = _rule_ids(
        "\n".join(
            [
                "dev" + "@" + "example.org",
                "[  12.345678] xhci_" + "hcd reset",
                "commit " + ("a" * 40),
                "Author: Synthetic <dev" + "@" + "example.org>",
                "TO" + "DO fill",
                "ph" + "one: 555-019-9999",
                "Proprietary and Conf" + "idential",
            ]
        )
    )
    if not {
        "PUB-REG-12",
        "PUB-REG-17",
        "PUB-REG-18",
        "PUB-REG-19",
        "PUB-REG-20",
        "PUB-REG-21",
    }.issubset(ids):
        errors.append(f"PC-PUB-08 failed: got {sorted(ids)}")

    # PC-PUB-09..14 in ephemeral temp dir
    with tempfile.TemporaryDirectory() as tmp:
        td = Path(tmp)

        # PC-PUB-09: bad SVG
        bad_svg = (
            '<svg xmlns="http://www.w3.org/2000/svg" '
            'xmlns:inkscape="http://example.invalid/ink">'
            "<!-- comment -->"
            "<metadata>x</metadata>"
            "<script>alert(1)</script>"
            '<image href="' + "data:image/png;base64,AA==" + '"/>'
            "</svg>"
        )
        f_list: list[Finding] = []
        v._scan_svg(bad_svg.encode("utf-8"), "bad.svg", f_list)
        if not {"PUB-STR-01", "PUB-STR-02"}.issubset({f.rule_id for f in f_list}):
            errors.append(f"PC-PUB-09 failed: got {sorted({f.rule_id for f in f_list})}")

        # PC-PUB-10: PNG/JPEG/WebP metadata + forbidden extensions
        d10 = td / "p10"
        d10.mkdir()
        (d10 / "bad.png").write_bytes(
            build_minimal_png([(b"tEXt", b"Comment\x00synth"), (b"eXIf", b"Exif\x00\x00")])
        )
        (d10 / "bad.jpg").write_bytes(
            build_minimal_jpeg([(0xFFE1, b"Exif\x00\x00"), (0xFFFE, b"note")])
        )
        (d10 / "bad.webp").write_bytes(build_minimal_webp([(b"EXIF", b"abcd")], vp8x_flags=0x0C))
        (d10 / ".env").write_text("X=1\n", encoding="utf-8")
        (d10 / "bundle.zip").write_bytes(b"PK\x03\x04")
        f10 = v.scan_directory(d10)
        ids10 = {f.rule_id for f in f10}
        if not {"PUB-STR-03", "PUB-STR-04", "PUB-STR-05", "PUB-STR-06"}.issubset(ids10):
            errors.append(f"PC-PUB-10 failed: got {sorted(ids10)}")

        # PC-PUB-11: fixture provenance + HTML JSON island IP
        d11 = td / "p11"
        fx = d11 / "case-studies/demo/fixtures"
        fx.mkdir(parents=True)
        (fx / "bad.json").write_text('{"value": 1}\n', encoding="utf-8")
        (d11 / "styles.css").write_text(_clean_css(), encoding="utf-8")
        (d11 / "index.html").write_text(
            _clean_html(
                '<main id="main"><script type="application/json">'
                '{"addr": "' + "192." + "168.250.17" + '"}</script></main>'
            ),
            encoding="utf-8",
        )
        f11 = v.scan_directory(d11)
        ids11 = {f.rule_id for f in f11}
        if not {"PUB-STR-08", "PUB-REG-01"}.issubset(ids11):
            errors.append(f"PC-PUB-11 failed: got {sorted(ids11)}")

        # PC-PUB-12: keyed HMAC synthetic canary
        if _hmac_hex(HMAC_CANARY_TEST_KEY.encode("utf-8"), HMAC_CANARY_TOKEN) != HMAC_CANARY_EXPECTED:
            errors.append("PC-PUB-12 failed: canary HMAC digest mismatch")
        vh = SiteValidator(
            strict=True,
            hmac_denylist={HMAC_CANARY_CATEGORY: {HMAC_CANARY_EXPECTED}},
            hmac_key=HMAC_CANARY_TEST_KEY.encode("utf-8"),
        )
        fh: list[Finding] = []
        vh._scan_text_rules(f"payload {HMAC_CANARY_TOKEN} end", "canary.txt", fh)
        if not any(f.rule_id == "PUB-HASH-01" and f.category == HMAC_CANARY_CATEGORY for f in fh):
            errors.append("PC-PUB-12 failed: canary did not fire PUB-HASH-01")

        # PC-PUB-13: protected path guard + pre-live gated link guard
        repo13 = td / "p13"
        repo13.mkdir()
        subprocess.run(["git", "init", "-q", str(repo13)], check=True)
        subprocess.run(
            ["git", "-C", str(repo13), "config", "user.name", "Matthew Boyle"], check=True
        )
        subprocess.run(
            [
                "git",
                "-C",
                str(repo13),
                "config",
                "user.email",
                "132790785+mcboyle@users.noreply.github.com",
            ],
            check=True,
        )
        (repo13 / "index.html").write_text(_clean_html(), encoding="utf-8")
        (repo13 / "styles.css").write_text(_clean_css(), encoding="utf-8")
        subprocess.run(["git", "-C", str(repo13), "add", "."], check=True)
        subprocess.run(["git", "-C", str(repo13), "commit", "-q", "-m", "base"], check=True)
        base_sha = subprocess.check_output(
            ["git", "-C", str(repo13), "rev-parse", "HEAD"], text=True
        ).strip()
        (repo13 / "reserved.html").write_text(_clean_html(), encoding="utf-8")
        (repo13 / "index.html").write_text(
            _clean_html('<main id="main"><a href="./reserved.html">Go</a></main>'),
            encoding="utf-8",
        )
        subprocess.run(["git", "-C", str(repo13), "add", "."], check=True)
        subprocess.run(["git", "-C", str(repo13), "commit", "-q", "-m", "change"], check=True)
        vp13 = SiteValidator(
            strict=True,
            protected_paths={"reserved.html"},
            forbid_link_regex=re.compile(r"reserved\.html"),
        )
        fd13, hit13 = vp13.check_git_diff(repo13, f"{base_sha}..HEAD")
        ft13 = vp13.scan_directory(repo13)
        if not hit13 or not any(f.rule_id == "PUB-STR-11" for f in fd13):
            errors.append("PC-PUB-13 failed: protected path guard did not fire")
        if not any(f.rule_id == "PUB-STR-12" for f in ft13):
            errors.append("PC-PUB-13 failed: gated link guard did not fire")

        # PC-PUB-14: symlink + broken link/CSP/viewport/skip/noopener
        d14 = td / "p14"
        d14.mkdir()
        os.symlink("/etc/hosts", d14 / "abs_link.html")
        (d14 / "index.html").write_text(
            '<html><head><title>Bad</title></head><body><a href="./missing.html" target="_blank">x</a></body></html>',
            encoding="utf-8",
        )
        f14 = v.scan_directory(d14)
        ids14 = {f.rule_id for f in f14}
        required14 = {
            "PUB-STR-07",
            "SITE-CSP-MISSING",
            "SITE-HTML-LANG",
            "SITE-HTML-VIEWPORT",
            "SITE-HTML-SKIP-LINK",
            "SITE-HTML-NOOPENER",
            "SITE-LINK-BROKEN",
        }
        if not required14.issubset(ids14):
            errors.append(f"PC-PUB-14 failed: missing {sorted(required14 - ids14)}")

        # Negative controls NC-01 .. NC-07 (must emit ZERO blocking findings)
        nc = td / "clean"
        nc_fx = nc / "case-studies/demo/fixtures"
        nc_fx.mkdir(parents=True)
        (nc / "styles.css").write_text(_clean_css(), encoding="utf-8")
        (nc / "clean.svg").write_text(_clean_svg(), encoding="utf-8")
        (nc / "clean.png").write_bytes(build_minimal_png())
        (nc / "clean.jpg").write_bytes(build_minimal_jpeg())
        (nc / "clean.webp").write_bytes(build_minimal_webp())
        (nc_fx / "ok.json").write_text(
            json.dumps(
                {
                    "synthetic": True,
                    "data_origin": "SYNTHETIC_FIXTURE_ONLY",
                    "no_live_telemetry": True,
                    "sample_ips": ["192.0.2.10", "198.51.100.20", "203.0.113.30", "2001:db8::1"],
                    "sample_host": "worker-alpha.example.com",
                    "repos": ["Boylenet-Labs/Boylenet-Labs.github.io", "mcboyle/numactl"],
                    "upstream": ["numactl/numactl#293", "LMCache/LMCache#7693", "ai-dynamo/nixl#3013"],
                    "notes": "Python 3.12.8 v1.0.1 1920x1080 threading.local() window.localStorage sm_75 x86_64 84C 10 Gbps USB-C 70W TDP",
                }
            ),
            encoding="utf-8",
        )
        (nc / "index.html").write_text(
            _clean_html(
                '<main id="main">'
                '<p>Contact: boylenetlabs@pm.me · 132790785+mcboyle@users.noreply.github.com</p>'
                '<p>Synthetic replay fixture only — no live hardware telemetry. 84°C, PCIe Gen3 x16.</p>'
                '<img src="./clean.png" alt="Synthetic fixture icon">'
                '<img src="./clean.jpg" alt="Synthetic jpeg">'
                '<img src="./clean.webp" alt="Synthetic webp">'
                '<img src="./clean.svg" alt="Synthetic svg">'
                '<a href="https://boylenet-labs.github.io" target="_blank" rel="noopener noreferrer">Site</a>'
                "</main>"
            ),
            encoding="utf-8",
        )
        nc_findings = [f for f in v.scan_directory(nc) if f.severity == "BLOCK"]
        if nc_findings:
            summary = [(f.rule_id, f.path, f.message) for f in nc_findings[:10]]
            errors.append(f"NC-01..07 failed: unexpected findings {summary}")

    return (len(errors) == 0), errors


def _format_finding(f: Finding) -> str:
    cat = f" cat={f.category}" if f.category else ""
    msg = f" msg={f.message}" if f.message else ""
    return (
        f"[{f.severity}] {f.rule_id} ({f.forbidden_class}/{f.plane}) "
        f"{f.path}:{f.line_or_offset}{cat} hash8={f.match_sha256_8}{msg}"
    )


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Validate static site quality, CSP, links, metadata, and public sanitization rules."
    )
    parser.add_argument("--root", default=".", help="Site root directory to scan (default: .)")
    parser.add_argument(
        "--strict",
        action="store_true",
        help="Promote pre-existing baseline hygiene warnings to blocking errors.",
    )
    parser.add_argument(
        "--self-test",
        action="store_true",
        help="Run built-in positive/negative self-tests and exit.",
    )
    parser.add_argument(
        "--skip-self-test",
        action="store_true",
        help="Skip automatic self-test before scanning (not recommended).",
    )
    parser.add_argument(
        "--check-diff",
        metavar="RANGE",
        help="Inspect git diff, commit history patches, emails/names, branch name, and protected paths.",
    )
    parser.add_argument(
        "--allow-merges",
        action="store_true",
        help="Allow merge commits inside --check-diff range (e.g. push to main after PR merge).",
    )
    parser.add_argument(
        "--local-rules",
        metavar="PATH",
        help="Optional local-only JSON rules file (never committed to public repos).",
    )
    parser.add_argument(
        "--no-external-tools",
        action="store_true",
        help="Skip external tool gates defined in --local-rules.",
    )
    parser.add_argument(
        "--hmac-denylist",
        metavar="PATH",
        help="Optional JSON file mapping opaque category names to HMAC-SHA256 hex digests.",
    )
    parser.add_argument(
        "--hmac-key-env",
        default=HMAC_DEFAULT_KEY_ENV,
        help=f"Environment variable holding the HMAC key (default: {HMAC_DEFAULT_KEY_ENV}).",
    )
    parser.add_argument(
        "--protected-path",
        action="append",
        default=[],
        help="Relative path forbidden from mutation during --check-diff (repeatable).",
    )
    parser.add_argument(
        "--gate-receipt",
        metavar="PATH",
        help="Optional JSON receipt verifying gated links are live before allowing references.",
    )
    parser.add_argument(
        "--forbid-link-regex",
        help="Optional regex blocking references to gated paths until --gate-receipt verifies live.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Emit redacted JSON report on stdout.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)

    if not args.skip_self_test or args.self_test:
        ok, st_errors = run_self_test()
        if not ok:
            if args.json:
                print(json.dumps({"status": "SELF_TEST_FAILED", "errors": st_errors}, indent=2))
            else:
                for err in st_errors:
                    print(f"[SELF-TEST FAIL] {err}", file=sys.stderr)
            return EXIT_SELF_TEST_FAILED
        if args.self_test:
            if args.json:
                print(json.dumps({"status": "SELF_TEST_PASS", "controls": "14 positive + 7 negative"}))
            else:
                print("SELF-TEST PASS: 14 public positive controls + 7 negative controls verified.")
            return EXIT_PASS

    try:
        local_rules = load_local_rules(Path(args.local_rules)) if args.local_rules else None
        hmac_denylist = load_hmac_denylist(Path(args.hmac_denylist)) if args.hmac_denylist else None
        hmac_key: bytes | None = None
        if hmac_denylist:
            raw_key = os.environ.get(args.hmac_key_env, "")
            if not raw_key:
                raise ValueError(
                    f"Missing HMAC key env var {args.hmac_key_env} required for --hmac-denylist"
                )
            hmac_key = raw_key.encode("utf-8")
        gate_receipt = (
            json.loads(Path(args.gate_receipt).read_text(encoding="utf-8"))
            if args.gate_receipt
            else None
        )
        forbid_link_re = re.compile(args.forbid_link_regex) if args.forbid_link_regex else None

        validator = SiteValidator(
            strict=args.strict,
            local_rules=local_rules,
            hmac_denylist=hmac_denylist,
            hmac_key=hmac_key,
            protected_paths=set(args.protected_path),
            gate_receipt=gate_receipt,
            forbid_link_regex=forbid_link_re,
            allow_merges=args.allow_merges,
            run_external_tools=not args.no_external_tools,
        )
        root = Path(args.root)
        findings = validator.scan_directory(root)
        protected_hit = False
        if args.check_diff:
            diff_findings, protected_hit = validator.check_git_diff(root, args.check_diff)
            findings.extend(diff_findings)
    except (FileNotFoundError, ValueError, json.JSONDecodeError, OSError) as exc:
        if args.json:
            print(json.dumps({"status": "INPUT_OR_PARSE_ERROR", "error": str(exc)}))
        else:
            print(f"[ERROR] {exc}", file=sys.stderr)
        return EXIT_INPUT_OR_PARSE_ERROR

    blocks = [f for f in findings if f.severity == "BLOCK"]
    warns = [f for f in findings if f.severity == "WARN"]

    if args.json:
        status = (
            "BLOCK_PROTECTED_PATH"
            if protected_hit
            else ("BLOCK_FINDINGS" if blocks else "PASS")
        )
        print(
            json.dumps(
                {
                    "status": status,
                    "strict": args.strict,
                    "block_count": len(blocks),
                    "warn_count": len(warns),
                    "findings": [f.to_dict() for f in findings],
                },
                indent=2,
            )
        )
    else:
        for f in findings:
            print(_format_finding(f))
        print(
            f"SUMMARY: blocks={len(blocks)} warns={len(warns)} "
            f"mode={'strict' if args.strict else 'baseline-aware'}"
        )

    if protected_hit:
        return EXIT_PROTECTED_PATH
    if blocks:
        return EXIT_FINDINGS
    return EXIT_PASS


if __name__ == "__main__":
    raise SystemExit(main())
