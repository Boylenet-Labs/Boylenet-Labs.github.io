"""Unit tests for scripts/validate_site.py (positive & negative controls).

All test fixtures and trigger strings are 100% synthetic and constructed
dynamically so this file contains zero private literals or real credentials.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import struct
import subprocess
import tempfile
import time
import unittest
import zlib
from pathlib import Path
from unittest import mock

from scripts import validate_site as vs

REPO_ROOT = Path(__file__).resolve().parents[1]


def _make_clean_site(root: Path) -> None:
    fx_dir = root / "case-studies" / "demo" / "fixtures"
    fx_dir.mkdir(parents=True, exist_ok=True)
    (root / "styles.css").write_text(
        "body { color: #111; }\n@media print { body { color: #000; } }\n",
        encoding="utf-8",
    )
    (root / "clean.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">'
        '<circle cx="8" cy="8" r="6" fill="#0f0"/></svg>\n',
        encoding="utf-8",
    )
    (root / "clean.png").write_bytes(vs.build_minimal_png())
    (root / "clean.jpg").write_bytes(vs.build_minimal_jpeg())
    (root / "clean.webp").write_bytes(vs.build_minimal_webp())
    (fx_dir / "replay.json").write_text(
        json.dumps(
            {
                "synthetic": True,
                "data_origin": "SYNTHETIC_FIXTURE_ONLY",
                "no_live_telemetry": True,
                "endpoints": ["192.0.2.10", "198.51.100.20", "203.0.113.30", "2001:db8::1"],
                "host": "worker-alpha.example.com",
            }
        ),
        encoding="utf-8",
    )
    (root / "detail.html").write_text(
        vs._clean_html('<main id="main"><h1>Detail</h1><p id="notes">OK</p></main>'),
        encoding="utf-8",
    )
    (root / "index.html").write_text(
        vs._clean_html(
            '<main id="main">'
            "<h1>Home</h1>"
            "<p>Contact: boylenetlabs@pm.me</p>"
            "<p>Author: Matthew Boyle &lt;132790785+mcboyle@users.noreply.github.com&gt;</p>"
            '<a href="./detail.html#notes">Details</a>'
            '<a href="https://boylenet-labs.github.io" target="_blank" rel="noopener noreferrer">Site</a>'
            '<img src="./clean.png" alt="PNG sample">'
            '<img src="./clean.jpg" alt="JPEG sample">'
            '<img src="./clean.webp" alt="WebP sample">'
            '<img src="./clean.svg" alt="SVG sample">'
            "</main>"
        ),
        encoding="utf-8",
    )


def _init_git_repo(
    repo: Path, author_email: str = "132790785+mcboyle@users.noreply.github.com"
) -> str:
    subprocess.run(["git", "init", "-q", str(repo)], check=True)
    subprocess.run(["git", "-C", str(repo), "config", "user.name", "Test Author"], check=True)
    subprocess.run(["git", "-C", str(repo), "config", "user.email", author_email], check=True)
    _make_clean_site(repo)
    subprocess.run(["git", "-C", str(repo), "add", "."], check=True)
    subprocess.run(["git", "-C", str(repo), "commit", "-q", "-m", "initial clean site"], check=True)
    return subprocess.check_output(
        ["git", "-C", str(repo), "rev-parse", "HEAD"], text=True
    ).strip()


class SelfTestAndNegativeControlTests(unittest.TestCase):
    def test_builtin_self_test_passes(self) -> None:
        ok, errors = vs.run_self_test()
        self.assertTrue(ok, errors)
        self.assertEqual(vs.main(["--self-test"]), vs.EXIT_PASS)

    def test_negative_controls_nc01_through_nc07_zero_blocking(self) -> None:
        v = vs.SiteValidator(strict=True)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _make_clean_site(root)
            (root / "repos.json").write_text(
                json.dumps(
                    {
                        "public_org": [
                            "Boylenet-Labs/Boylenet-Labs.github.io",
                            "Boylenet-Labs/fabric",
                            "Boylenet-Labs/grid",
                            "Boylenet-Labs/triad",
                            "Boylenet-Labs/turing",
                            "Boylenet-Labs/usbc-net",
                        ],
                        "forks": ["mcboyle/numactl", "mcboyle/LMCache", "mcboyle/nixl"],
                        "upstream_refs": [
                            "numactl/numactl#293",
                            "LMCache/LMCache#7693",
                            "ai-dynamo/nixl#3013",
                            "Bugzilla #222348",
                        ],
                        "commits": [
                            "07c25043b233",
                            "982cd4720764c3ff23cb414850c22c8fea86182c",
                            "b8dcb052be5420afc2501133786bf502964d7fb8",
                        ],
                        "stats": "580 passed, 123 merged PRs, p < .05, delta = 0.042",
                        "idioms": "Python 3.12.8 v1.0.1 .skip-link 1920x1080 1200x630 threading.local() window.localStorage sm_75 x86_64",
                        "thermal": "84°C thermal admission ceiling, 10 Gbps USB-C transport, PCIe Gen3 x16, 70W TDP",
                        "disclosure": "synthetic replay fixture only — no live hardware telemetry",
                    }
                ),
                encoding="utf-8",
            )
            findings = [f for f in v.scan_directory(root) if f.severity == "BLOCK"]
            self.assertEqual(findings, [])


class PublicRegexPositiveControlTests(unittest.TestCase):
    def setUp(self) -> None:
        self.v = vs.SiteValidator(strict=True)

    def _hit_ids(self, text: str) -> set[str]:
        found: list[vs.Finding] = []
        self.v._scan_text_rules(text, "probe.txt", found)
        return {f.rule_id for f in found if f.severity == "BLOCK"}

    def test_pc_pub_01_private_ips(self) -> None:
        samples = {
            "PUB-REG-01": "192." + "168.250.17 10." + "240.88.77 172." + "29.1.5",
            "PUB-REG-02": "100." + "64.12.34 169." + "254.1.2",
            "PUB-REG-03": "fd12:" + "3456:789a::1 " + "fe80" + "::1",
        }
        for rule_id, text in samples.items():
            with self.subTest(rule_id=rule_id):
                self.assertIn(rule_id, self._hit_ids(text))

    def test_pc_pub_02_masked_lan_and_generic_vlan(self) -> None:
        self.assertIn("PUB-REG-04", self._hit_ids("node ." + "42 10.0." + "x.9 `." + "249`"))
        self.assertIn("PUB-REG-05", self._hit_ids("VL" + "AN-999 " + "vm" + "k15"))

    def test_pc_pub_03_internal_tlds(self) -> None:
        for host in (
            "buildbox." + "ho" + "me." + "arpa",
            "svc.cluster." + "loc" + "al",
            "app." + "co" + "rp." + "inter" + "nal",
        ):
            with self.subTest(host=host):
                self.assertIn("PUB-REG-06", self._hit_ids(host))

    def test_pc_pub_04_mac_addresses(self) -> None:
        colon = ":".join(("aa", "bb", "cc", "dd", "ee", "ff"))
        hyphen = "-".join(("AA", "BB", "CC", "DD", "EE", "FF"))
        cisco = ".".join(("aabb", "ccdd", "eeff"))
        for sample in (colon, hyphen, cisco):
            with self.subTest(sample=sample):
                self.assertIn("PUB-REG-07", self._hit_ids(sample))

    def test_pc_pub_05_hardware_ids_and_uuids(self) -> None:
        self.assertIn(
            "PUB-REG-08",
            self._hit_ids("GP" + "U-12345678-1234-1234-1234-123456789abc"),
        )
        self.assertIn("PUB-REG-09", self._hit_ids("service_" + "tag: AB12CD3"))
        self.assertIn(
            "PUB-REG-22",
            self._hit_ids("vm_" + "uuid: 11111111-2222-3333-4444-555555555555"),
        )

    def test_pc_pub_06_paths_and_service_users(self) -> None:
        self.assertIn("PUB-REG-10", self._hit_ids("/ho" + "me/sampleacct/work"))
        self.assertIn("PUB-REG-10", self._hit_ids("C:\\Us" + "ers\\sample\\repo"))
        self.assertIn(
            "PUB-REG-11",
            self._hit_ids("s" + "sh " + "lab" + "user" + "@" + "target.example"),
        )
        self.assertIn("PUB-REG-11", self._hit_ids("sv" + "c_runner"))

    def test_pub_reg_11_no_catastrophic_backtracking(self) -> None:
        rule11 = next(r for r in self.v.public_rules if r.rule_id == "PUB-REG-11")
        payload = "s" + "sh " + ("-a " * 60) + "not_a_target"
        t0 = time.monotonic()
        match = rule11.pattern.search(payload)
        elapsed = time.monotonic() - t0
        self.assertIsNone(match)
        self.assertLess(elapsed, 0.05, f"PUB-REG-11 took {elapsed:.3f}s on 60 flags")

    def test_pc_pub_07_tokens_keys_jwt_and_assignments(self) -> None:
        self.assertIn("PUB-REG-13", self._hit_ids("gh" + "p_" + ("A1b2" * 6)))
        self.assertIn("PUB-REG-14", self._hit_ids("-----BEG" + "IN PRIVATE KE" + "Y-----"))
        self.assertIn(
            "PUB-REG-15",
            self._hit_ids("eyJ" + "hbGciOiJub25lIn0.eyJ" + "zdWIiOiJ0ZXN0In0.abcdefghijk"),
        )
        self.assertIn(
            "PUB-REG-16",
            self._hit_ids("api_" + "key=" + '"' + "SYNTH_" + "TOK_" + "123456789" + '"'),
        )

    def test_pc_pub_08_misc_text_rules(self) -> None:
        self.assertIn("PUB-REG-12", self._hit_ids("dev" + "@" + "example.org"))
        self.assertIn("PUB-REG-17", self._hit_ids("[  12.345678] xhci_" + "hcd probe"))
        self.assertIn(
            "PUB-REG-18",
            self._hit_ids("commit " + ("a" * 40) + "\nAuthor: Example"),
        )
        self.assertIn("PUB-REG-19", self._hit_ids("TO" + "DO fill"))
        self.assertIn("PUB-REG-20", self._hit_ids("ph" + "one: 555-019-9999"))
        self.assertIn("PUB-REG-21", self._hit_ids("Proprietary and Conf" + "idential"))

    def test_control_and_bidi_chars_blocked(self) -> None:
        self.assertIn("SITE-CTRL-BIDI", self._hit_ids("clean\u202etext"))
        self.assertIn("SITE-CTRL-BIDI", self._hit_ids("zero\u200bwidth"))

    def test_log_redaction_omits_raw_secret(self) -> None:
        synthetic_probe = "gh" + "p_" + ("Z9y8" * 6)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _make_clean_site(root)
            (root / "leak.txt").write_text(f"value={synthetic_probe}\n", encoding="utf-8")
            proc = subprocess.run(
                [
                    "python3",
                    str(REPO_ROOT / "scripts" / "validate_site.py"),
                    "--root",
                    str(root),
                    "--skip-self-test",
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(proc.returncode, vs.EXIT_FINDINGS)
            self.assertNotIn(synthetic_probe, proc.stdout)
            self.assertNotIn(synthetic_probe, proc.stderr)
            self.assertIn("hash8=", proc.stdout)


class StructuralAndSiteQualityTests(unittest.TestCase):
    def setUp(self) -> None:
        self.v = vs.SiteValidator(strict=True)

    def test_pc_pub_09_svg_hardening_and_inline_svg(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _make_clean_site(root)
            (root / "bad.svg").write_text(
                '<?xml-stylesheet type="text/xsl" href="https://evil.example/x.xsl"?>'
                '<svg xmlns="http://www.w3.org/2000/svg" '
                'xmlns:inkscape="http://example.invalid/ink">'
                "<!-- comment -->"
                "<metadata>x</metadata>"
                "<foreignobject><div>x</div></foreignobject>"
                "<style>@import url(https://evil.example/a.css);</style>"
                "<script>x()</script>"
                '<desc><![CDATA[https://evil.example/cdata]]></desc>'
                '<image href="' + "data:image/png;base64,AA==" + '"/>'
                "</svg>",
                encoding="utf-8",
            )
            (root / "ns_hijack.svg").write_text(
                '<foo xmlns="http://example.invalid/ns"/>',
                encoding="utf-8",
            )
            (root / "xxe.svg").write_text(
                '<!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg"/>',
                encoding="utf-8",
            )
            (root / "inline_bad.html").write_text(
                vs._clean_html(
                    '<main id="main"><svg xmlns="http://www.w3.org/2000/svg">'
                    "<foreignobject/>"
                    '<image href="' + "data:image/png;base64,AA==" + '"/>'
                    "</svg></main>"
                ),
                encoding="utf-8",
            )
            findings = self.v.scan_directory(root)
            by_file: dict[str, set[str]] = {}
            for f in findings:
                by_file.setdefault(f.path, set()).add(f.rule_id)
            self.assertTrue({"PUB-STR-01", "PUB-STR-02"}.issubset(by_file["bad.svg"]))
            self.assertIn("PUB-STR-02", by_file["ns_hijack.svg"])
            self.assertIn("PUB-STR-01", by_file["xxe.svg"])
            self.assertTrue({"PUB-STR-01", "PUB-STR-02"}.issubset(by_file["inline_bad.html"]))

    def test_pc_pub_10_image_metadata_iccp_app2_webp_allowlist_and_exts(self) -> None:
        leak_ip = "192." + "168.250.17"
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _make_clean_site(root)
            (root / "exif.png").write_bytes(
                vs.build_minimal_png([(b"eXIf", b"Exif\x00\x00"), (b"tEXt", b"Note\x00hello")])
            )
            (root / "ztxt.png").write_bytes(
                vs.build_minimal_png([(b"zTXt", b"k\x00\x00" + zlib.compress(leak_ip.encode()))])
            )
            (root / "itxt.png").write_bytes(
                vs.build_minimal_png([(b"iTXt", b"k\x00\x00\x00\x00\x00" + leak_ip.encode())])
            )
            (root / "iccp.png").write_bytes(
                vs.build_minimal_png([(b"iCCP", b"prof\x00\x00" + zlib.compress(leak_ip.encode()))])
            )
            (root / "trail.png").write_bytes(vs.build_minimal_png(trailer=b"extra"))
            (root / "exif.jpg").write_bytes(
                vs.build_minimal_jpeg([(0xFFE1, b"Exif\x00\x00"), (0xFFFE, b"cmt")], trailer=b"x")
            )
            (root / "app2.jpg").write_bytes(
                vs.build_minimal_jpeg([(0xFFE2, f"ICC {leak_ip}".encode())])
            )
            (root / "meta_lower.webp").write_bytes(
                vs.build_minimal_webp([(b"exif", leak_ip.encode())])
            )
            (root / "junk.webp").write_bytes(
                vs.build_minimal_webp([(b"JUNK", leak_ip.encode())], vp8x_flags=0x04, trailer=b"z")
            )
            (root / "bad.ico").write_bytes(b"NOPE")
            (root / "bad.woff2").write_bytes(b"NOPE")
            (root / ".env").write_text("KEY=1\n", encoding="utf-8")
            (root / "archive.zip").write_bytes(b"PK\x03\x04")
            (root / "PRIVATE_notes.txt").write_text("draft\n", encoding="utf-8")
            ids = {f.rule_id for f in self.v.scan_directory(root)}
            self.assertTrue(
                {"PUB-STR-03", "PUB-STR-04", "PUB-STR-05", "PUB-STR-06", "PUB-REG-01"}.issubset(ids)
            )
            # Confirm iCCP and APP2 leaked IP payloads specifically fired PUB-REG-01
            ip_paths = {f.path for f in self.v.scan_directory(root) if f.rule_id == "PUB-REG-01"}
            self.assertIn("iccp.png:iCCP", ip_paths)
            self.assertIn("app2.jpg:APP2", ip_paths)
            self.assertIn("ztxt.png:zTXt", ip_paths)
            self.assertIn("itxt.png:iTXt", ip_paths)

    def test_pc_pub_11_fixture_provenance_and_json_island(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _make_clean_site(root)
            (root / "case-studies" / "demo" / "fixtures" / "missing.json").write_text(
                '{"rows": []}\n', encoding="utf-8"
            )
            (root / "island.html").write_text(
                vs._clean_html(
                    '<main id="main"><script type="application/json">'
                    '{"host": "' + "\\u003192." + "168.250.17" + '"}</script></main>'
                ),
                encoding="utf-8",
            )
            ids = {f.rule_id for f in self.v.scan_directory(root)}
            self.assertTrue({"PUB-STR-08", "PUB-REG-01"}.issubset(ids))

    def test_pc_pub_12_hmac_canary_and_missing_key_fail_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _make_clean_site(root)
            (root / "hit.txt").write_text(f"token={vs.HMAC_CANARY_TOKEN}\n", encoding="utf-8")
            denylist = root / "deny.json"
            denylist.write_text(
                json.dumps(
                    {"entries": {vs.HMAC_CANARY_CATEGORY: [vs.HMAC_CANARY_EXPECTED]}}
                ),
                encoding="utf-8",
            )
            env_no_key = dict(os.environ)
            env_no_key.pop(vs.HMAC_DEFAULT_KEY_ENV, None)
            rc_missing = subprocess.run(
                [
                    "python3",
                    str(REPO_ROOT / "scripts" / "validate_site.py"),
                    "--root",
                    str(root),
                    "--skip-self-test",
                    "--hmac-denylist",
                    str(denylist),
                ],
                env=env_no_key,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(rc_missing.returncode, vs.EXIT_INPUT_OR_PARSE_ERROR)

            env_with_key = dict(env_no_key)
            env_with_key[vs.HMAC_DEFAULT_KEY_ENV] = vs.HMAC_CANARY_TEST_KEY
            rc_hit = subprocess.run(
                [
                    "python3",
                    str(REPO_ROOT / "scripts" / "validate_site.py"),
                    "--root",
                    str(root),
                    "--skip-self-test",
                    "--hmac-denylist",
                    str(denylist),
                ],
                env=env_with_key,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(rc_hit.returncode, vs.EXIT_FINDINGS)
            self.assertIn("PUB-HASH-01", rc_hit.stdout)
            self.assertNotIn(vs.HMAC_CANARY_TOKEN, rc_hit.stdout)

    def test_pc_pub_13_protected_path_untracked_subdir_and_gated_link(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            base_sha = _init_git_repo(repo)
            sub = repo / "newdir"
            sub.mkdir()
            (sub / "locked.html").write_text(vs._clean_html(), encoding="utf-8")
            (repo / "index.html").write_text(
                vs._clean_html('<main id="main"><a href="./newdir/locked.html">L</a></main>'),
                encoding="utf-8",
            )
            proc = subprocess.run(
                [
                    "python3",
                    str(REPO_ROOT / "scripts" / "validate_site.py"),
                    "--root",
                    str(repo),
                    "--skip-self-test",
                    "--check-diff",
                    f"{base_sha}..HEAD",
                    "--protected-path",
                    "newdir/Locked.html",
                    "--forbid-link-regex",
                    r"locked\.html",
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(proc.returncode, vs.EXIT_PROTECTED_PATH)
            self.assertIn("PUB-STR-11", proc.stdout)
            self.assertIn("PUB-STR-12", proc.stdout)

    def test_pr_merge_ref_checkout_uses_pr_head_range(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            base_sha = _init_git_repo(repo)
            # Create PR branch off base_sha
            subprocess.run(["git", "-C", str(repo), "checkout", "-q", "-b", "feat/pr"], check=True)
            (repo / "feature.html").write_text(vs._clean_html(), encoding="utf-8")
            subprocess.run(["git", "-C", str(repo), "add", "feature.html"], check=True)
            subprocess.run(["git", "-C", str(repo), "commit", "-q", "-m", "add feature"], check=True)
            pr_head = subprocess.check_output(
                ["git", "-C", str(repo), "rev-parse", "HEAD"], text=True
            ).strip()
            # Advance main independently
            subprocess.run(["git", "-C", str(repo), "checkout", "-q", "-"], check=True)
            (repo / "main_note.txt").write_text("updated\n", encoding="utf-8")
            subprocess.run(["git", "-C", str(repo), "add", "main_note.txt"], check=True)
            subprocess.run(["git", "-C", str(repo), "commit", "-q", "-m", "advance main"], check=True)
            adv_main = subprocess.check_output(
                ["git", "-C", str(repo), "rev-parse", "HEAD"], text=True
            ).strip()
            # Simulate GitHub's detached synthetic merge ref checkout
            subprocess.run(["git", "-C", str(repo), "checkout", "-q", "--detach", adv_main], check=True)
            subprocess.run(
                ["git", "-C", str(repo), "merge", "-q", "--no-ff", "-m", "Merge PR", pr_head],
                check=True,
            )
            v = vs.SiteValidator(strict=True)
            diff_findings, protected_hit = v.check_git_diff(repo, f"{adv_main}...{pr_head}")
            self.assertFalse(protected_hit)
            self.assertEqual(diff_findings, [])

            # Also verify push mode with --allow-merges accepts merge commit
            vp = vs.SiteValidator(strict=True, allow_merges=True)
            push_findings, _ = vp.check_git_diff(repo, f"{base_sha}..HEAD")
            self.assertEqual([f for f in push_findings if f.rule_id == "PUB-STR-10"], [])

    def test_transient_secret_in_earlier_commit_and_author_name_caught(self) -> None:
        synthetic_fixture = "gh" + "p_" + ("K7m2" * 6)
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            base_sha = _init_git_repo(repo)
            subprocess.run(
                ["git", "-C", str(repo), "config", "user.name", "ops-192." + "168.250.9"],
                check=True,
            )
            (repo / "temp.txt").write_text(f"sample={synthetic_fixture}\n", encoding="utf-8")
            subprocess.run(["git", "-C", str(repo), "add", "temp.txt"], check=True)
            subprocess.run(["git", "-C", str(repo), "commit", "-q", "-m", "add temp"], check=True)
            (repo / "temp.txt").write_text("scrubbed\n", encoding="utf-8")
            subprocess.run(["git", "-C", str(repo), "add", "temp.txt"], check=True)
            subprocess.run(["git", "-C", str(repo), "commit", "-q", "-m", "scrub temp"], check=True)

            v = vs.SiteValidator(strict=True)
            findings, _ = v.check_git_diff(repo, f"{base_sha}..HEAD")
            ids = {f.rule_id for f in findings}
            self.assertIn("PUB-REG-13", ids)
            self.assertIn("PUB-REG-01", ids)

    def test_external_tool_gate_normalizes_triple_dot_to_two_dot(self) -> None:
        captured: list[list[str]] = []

        def _fake_run(cmd: list[str], **_kwargs: object) -> subprocess.CompletedProcess[str]:
            if cmd[0] == "/bin/sh":
                captured.append(cmd)
                return subprocess.CompletedProcess(cmd, 0, "", "")
            return real_run(cmd, **_kwargs)  # type: ignore[arg-type]

        real_run = subprocess.run
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            base_sha = _init_git_repo(repo)
            (repo / "x.txt").write_text("ok\n", encoding="utf-8")
            subprocess.run(["git", "-C", str(repo), "add", "x.txt"], check=True)
            subprocess.run(["git", "-C", str(repo), "commit", "-q", "-m", "ok"], check=True)
            head_sha = subprocess.check_output(
                ["git", "-C", str(repo), "rev-parse", "HEAD"], text=True
            ).strip()
            cfg = vs.LocalRulesConfig(
                external_tool_gates=[
                    {
                        "id": "LOC-TOOL-TEST",
                        "binary": "/bin/sh",
                        "git_history_cmd": ["/bin/sh", "-c", "true", "<BASE>..HEAD"],
                    }
                ]
            )
            v = vs.SiteValidator(strict=True, local_rules=cfg, run_external_tools=True)
            with mock.patch("scripts.validate_site.subprocess.run", side_effect=_fake_run):
                v.check_git_diff(repo, f"{base_sha}...{head_sha}")
            self.assertEqual(len(captured), 1)
            self.assertEqual(captured[0][-1], f"{base_sha}..{head_sha}")

    def test_pc_pub_14_links_csp_html_css_hardening_and_symlinks(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            base_sha = _init_git_repo(repo)
            os.symlink("/etc/hosts", repo / "escape.html")
            (repo / "new_no_print.css").write_text(
                '\\40 import url("other.css");\n'
                'body { background: url("data:image/png;base64,AA=="); }\n'
                'p { background: url("https://cdn.example/bg.png"); }\n'
                'div { background: url("../../../../etc/passwd"); }\n'
                'span { background: url("file:///etc/passwd"); }\n'
                'a { background: url("./missing.png"); }\n',
                encoding="utf-8",
            )
            (repo / "bad.html").write_text(
                "<html><head>"
                '<meta http-equiv="Content-Security-Policy" content="default-src *">'
                '<meta http-equiv="refresh" content="0; url=./detail.html">'
                "<style>body{color:red}</style>"
                '<link rel="stylesheet" href="./new_no_print.css">'
                '<script src="https://cdn.example/evil.js"></script>'
                "</head><body>"
                '<div id="dup" style="color:red" onclick="alert(1)">x</div>'
                '<div id="dup"><img src="./clean.png"></div>'
                "<p>&#49;92." + "168.250.17</p>"
                '<script>console.log(1)</script>'
                '<iframe srcdoc="<p>x</p>"></iframe>'
                '<form action="java\nscript:alert(1)"></form>'
                '<a href="data:text/html,<script>1</script>">d</a>'
                '<a href="http://127.0.0.2:8080/">loop</a>'
                '<a href="../../etc/passwd">esc</a>'
                '<a href="./nope.html" target="_blank">broken</a>'
                '<a href="./detail.html#missing">badfrag</a>'
                "<span>unclosed"
                "</body></html>",
                encoding="utf-8",
            )
            subprocess.run(
                ["git", "-C", str(repo), "config", "user.email", "dev" + "@" + "example.org"],
                check=True,
            )
            subprocess.run(["git", "-C", str(repo), "add", "bad.html", "new_no_print.css"], check=True)
            subprocess.run(["git", "-C", str(repo), "commit", "-q", "-m", "bad email"], check=True)

            # Test non-strict invocation also fails closed on new debt (zero baseline waivers)
            v_base = vs.SiteValidator(strict=False)
            findings = v_base.scan_directory(repo)
            diff_findings, _ = v_base.check_git_diff(repo, f"{base_sha}..HEAD")
            block_ids = {f.rule_id for f in findings + diff_findings if f.severity == "BLOCK"}
            expected = {
                "PUB-STR-07",
                "PUB-STR-10",
                "PUB-REG-01",
                "SITE-CSS-IMPORT",
                "SITE-CSS-DATA-URL",
                "SITE-CSS-EXTERNAL-URL",
                "SITE-CSS-BROKEN-URL",
                "SITE-CSS-PRINT",
                "SITE-CSP-DRIFT",
                "SITE-CSP-EXT-SCRIPT",
                "SITE-CSP-STYLE-TAG",
                "SITE-CSP-INLINE-STYLE",
                "SITE-CSP-INLINE-EVENT",
                "SITE-CSP-INLINE-SCRIPT",
                "SITE-HTML-META-REFRESH",
                "SITE-HTML-IFRAME-SRCDOC",
                "SITE-HTML-JS-URI",
                "SITE-HTML-LOCALHOST",
                "SITE-HTML-LANG",
                "SITE-HTML-VIEWPORT",
                "SITE-HTML-SKIP-LINK",
                "SITE-HTML-IMG-ALT",
                "SITE-HTML-NOOPENER",
                "SITE-HTML-DUP-ID",
                "SITE-HTML-UNBALANCED",
                "SITE-PAGE-PRINT-CSS",
                "SITE-LINK-ESCAPE",
                "SITE-LINK-BROKEN",
                "SITE-FRAGMENT-BROKEN",
            }
            self.assertTrue(expected.issubset(block_ids), f"Missing: {sorted(expected - block_ids)}")

    def test_local_rules_flag_catches_external_rules_without_repo_literals(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _make_clean_site(root)
            token = "SYNTH_CUSTOM_LOCAL_MARKER_91"
            (root / "note.txt").write_text(f"ref {token}\n", encoding="utf-8")
            rules_path = root / "local_rules.json"
            rules_path.write_text(
                json.dumps(
                    {
                        "local_private_plane": {
                            "regex_rules": [
                                {
                                    "id": "LOC-TEST-01",
                                    "forbidden_class": "FC-03",
                                    "category": "CAT_SYNTH",
                                    "name": "synth_local_rule",
                                    "flags": [],
                                    "pattern": re.escape(token),
                                }
                            ]
                        }
                    }
                ),
                encoding="utf-8",
            )
            proc = subprocess.run(
                [
                    "python3",
                    str(REPO_ROOT / "scripts" / "validate_site.py"),
                    "--root",
                    str(root),
                    "--skip-self-test",
                    "--local-rules",
                    str(rules_path),
                    "--no-external-tools",
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(proc.returncode, vs.EXIT_FINDINGS)
            self.assertIn("LOC-TEST-01", proc.stdout)
            self.assertNotIn(token, proc.stdout)


class CurrentRepositorySmokeTests(unittest.TestCase):
    def test_repository_passes_strict_validation(self) -> None:
        v = vs.SiteValidator(strict=True)
        findings = v.scan_directory(REPO_ROOT)
        self.assertEqual(
            findings,
            [],
            [(f.severity, f.rule_id, f.path, f.message) for f in findings[:10]],
        )

    def test_repository_passes_default_mode_without_waivers(self) -> None:
        v = vs.SiteValidator(strict=False)
        findings = v.scan_directory(REPO_ROOT)
        self.assertEqual(
            findings,
            [],
            [(f.severity, f.rule_id, f.path, f.message) for f in findings[:10]],
        )

    def test_agent_admission_fixture_seals_18_of_19(self) -> None:
        fixture = REPO_ROOT / "case-studies" / "agent-admission" / "fixtures" / "agent-cases.json"
        data = json.loads(fixture.read_text(encoding="utf-8"))
        matched = 0
        mismatched: list[str] = []
        for rc in data["review_cases"]:
            for verdict in rc["verdicts"]:
                raw = json.dumps(
                    verdict["opened"],
                    sort_keys=True,
                    separators=(",", ":"),
                    ensure_ascii=True,
                ).encode("utf-8")
                digest = hashlib.sha256(raw).hexdigest()
                if digest == verdict["seal_sha256"]:
                    matched += 1
                else:
                    mismatched.append(rc["id"])
        self.assertEqual(matched, 18)
        self.assertEqual(mismatched, ["review-09-changed-after-sealing"])


if __name__ == "__main__":
    unittest.main()
