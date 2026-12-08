"""Tests for tools/lint_spine.py, the mechanical architecture-spine linter.

The linter and these tests come from the BMAD 6.12.4 `bmad-architecture` skill (source commit
bab9082c3e884e0d72c759bcd1a6d90bcc01be84), which BMAD 7 no longer ships. The tests are converted
from pytest to unittest so that the documentation workflow's discovery runs them.
"""
import contextlib
import io
import json
import re
import tempfile
import unittest
from pathlib import Path

import lint_spine

CLEAN = """---
name: 'Demo'
---

## Invariants & Rules

### AD-1 — single write path

- **Binds:** all
- **Prevents:** divergent mutation
- **Rule:** state changes only through the command bus

### AD-2 — layered deps `[ADOPTED]`

- **Binds:** all
- **Prevents:** import cycles
- **Rule:** ui -> app -> domain, never backward

```mermaid
flowchart LR
  A --> B{decision}
```

## Stack

| Name | Version |
| --- | --- |
| fastapi | 0.115 |
| pydantic | 2.9 |
"""


def cats(result):
    return sorted(f["category"] for f in result["findings"])


def pins(result):
    return [f for f in result["findings"] if f["category"] == "version_pin"]


class LintSpineTests(unittest.TestCase):
    def test_clean_spine_passes(self):
        result = lint_spine.lint(CLEAN)
        self.assertIs(result["ok"], True)
        self.assertEqual(result["total_findings"], 0)

    def test_mermaid_braces_not_flagged(self):
        # the {decision} node lives in a fenced block and must not read as a template token
        self.assertNotIn("placeholder", cats(lint_spine.lint(CLEAN)))

    def test_placeholder_markers_caught(self):
        result = lint_spine.lint(CLEAN.replace("the command bus", "TBD"))
        self.assertIn("placeholder", cats(result))

    def test_similar_to_caught(self):
        result = lint_spine.lint(CLEAN.replace("import cycles", "similar to AD-1"))
        self.assertTrue(any("cross-reference" in f["detail"] for f in result["findings"]))

    def test_unfilled_template_token_caught(self):
        result = lint_spine.lint(CLEAN.replace("single write path", "{decision}"))
        self.assertTrue(any(f["category"] == "placeholder" for f in result["findings"]))

    def test_duplicate_ad_id_caught(self):
        text = CLEAN.replace("### AD-2 — layered deps `[ADOPTED]`", "### AD-1 — layered deps")
        self.assertIn("ad_id", cats(lint_spine.lint(text)))

    def test_non_monotonic_ad_id_caught(self):
        text = CLEAN.replace("### AD-2 — layered deps `[ADOPTED]`", "### AD-5 — layered deps").replace(
            "### AD-1 — single write path", "### AD-9 — single write path"
        )
        result = lint_spine.lint(text)
        self.assertTrue(any("non-monotonic" in f["detail"] for f in result["findings"]))

    def test_missing_field_caught(self):
        text = CLEAN.replace("- **Rule:** state changes only through the command bus\n", "")
        result = lint_spine.lint(text)
        self.assertTrue(any(f["category"] == "ad_fields" and "rule" in f["detail"] for f in result["findings"]))

    def test_unpinned_dep_caught(self):
        self.assertIn("version_pin", cats(lint_spine.lint(CLEAN.replace("| fastapi | 0.115 |", "| fastapi |  |"))))

    def test_placeholder_version_caught(self):
        result = lint_spine.lint(CLEAN.replace("| fastapi | 0.115 |", "| fastapi | {pin} |"))
        self.assertTrue(any(f["category"] == "version_pin" and "fastapi" in f["detail"] for f in result["findings"]))

    def test_no_stack_section_ok(self):
        self.assertNotIn("version_pin", cats(lint_spine.lint(CLEAN.split("## Stack")[0])))

    def test_stack_skeleton_row_not_version_pinned(self):
        # a leftover {token} name is the placeholder pass's job, not a double-reported version_pin
        text = CLEAN.replace("| fastapi | 0.115 |", "| {language / framework} | {pinned version} |")
        self.assertNotIn("version_pin", cats(lint_spine.lint(text)))

    def test_stack_html_comment_not_parsed_as_row(self):
        text = CLEAN.replace("## Stack\n", "## Stack\n\n<!-- SEED — verified current 2026-06 -->\n")
        self.assertNotIn("version_pin", cats(lint_spine.lint(text)))

    def test_template_token_is_low_severity(self):
        # a bare {token} can be legitimate brace prose; it is flagged, but low (not high) so the
        # mechanical pass stays near-zero false-positive
        result = lint_spine.lint(CLEAN.replace("single write path", "{decision}"))
        tokens = [f for f in result["findings"] if f["category"] == "placeholder" and "template token" in f["detail"]]
        self.assertTrue(tokens)
        self.assertTrue(all(f["severity"] == "low" for f in tokens))

    def test_no_frontmatter_body_still_scanned(self):
        text = "## Invariants\n\n### AD-1 — x\n\n- **Binds:** all\n- **Prevents:** drift\n- **Rule:** TBD\n"
        self.assertIn("placeholder", cats(lint_spine.lint(text)))  # TBD caught even with no frontmatter

    def test_frontmatter_value_with_dashes_not_truncated(self):
        # a value containing '---' must not be read as the closing fence (line-exact close)
        text = ("---\nname: 'x'\nscope: 'phase 1 --- phase 2'\n---\n\n"
                "## Stack\n\n| Name | Version |\n| --- | --- |\n| fastapi |  |\n")
        self.assertTrue(any(f["category"] == "version_pin" for f in lint_spine.lint(text)["findings"]))

    def test_ad_heading_in_fence_not_counted(self):
        text = (
            "---\nname: 'x'\n---\n\n"
            "### AD-1 — real\n\n- **Binds:** all\n- **Prevents:** drift\n- **Rule:** do x\n\n"
            "## Docs\n\n```text\n### AD-2 — illustrative only, no fields\n```\n"
        )
        self.assertIs(lint_spine.lint(text)["ok"], True)  # the fenced AD-2 is not a live AD

    def test_stack_table_flags_only_the_unpinned_row(self):
        text = ("---\nname: 'x'\n---\n\n## Stack\n\n| Name | Version |\n| --- | --- |\n"
                "| fastapi | 0.115 |\n| redis |  |\n")
        found = pins(lint_spine.lint(text))
        self.assertEqual(len(found), 1)
        self.assertIn("redis", found[0]["detail"])

    def test_stack_table_all_pinned_ok(self):
        text = "---\nname: 'x'\n---\n\n## Stack\n\n| Name | Version |\n| --- | --- |\n| fastapi | 0.115 |\n"
        self.assertNotIn("version_pin", cats(lint_spine.lint(text)))

    def test_fenced_stack_rows_not_parsed(self):
        # an illustrative fenced table under ## Stack must not be read as live rows
        text = ("---\nname: 'x'\n---\n\n## Stack\n\n| Name | Version |\n| --- | --- |\n"
                "| fastapi | 0.115 |\n\n```text\n| example |  |\n```\n")
        self.assertNotIn("version_pin", cats(lint_spine.lint(text)))

    def test_fenced_stack_heading_not_live(self):
        # a `## Stack` heading shown inside a code fence is not the live Stack section
        text = "---\nname: 'x'\n---\n\n## Docs\n\n```md\n## Stack\n\n| foo |  |\n```\n"
        self.assertNotIn("version_pin", cats(lint_spine.lint(text)))

    def test_renamed_stack_heading_still_scanned(self):
        # the heading match is word-boundary, so a varied `## Stack` heading still counts
        text = ("---\nname: 'x'\n---\n\n## Stack & Versions\n\n| Name | Version |\n| --- | --- |\n"
                "| redis |  |\n")
        found = pins(lint_spine.lint(text))
        self.assertEqual(len(found), 1)
        self.assertIn("redis", found[0]["detail"])

    def test_reordered_columns_pair_name_to_version(self):
        # Version-then-Name header: the unpinned row must still be flagged by its real name
        text = ("---\nname: 'x'\n---\n\n## Stack\n\n| Version | Name |\n| --- | --- |\n"
                "| 0.115 | fastapi |\n|  | redis |\n")
        found = pins(lint_spine.lint(text))
        self.assertEqual(len(found), 1)
        self.assertIn("redis", found[0]["detail"])

    def test_placeholder_line_number_is_absolute(self):
        # a TBD after a multi-line fence reports its real file line (fence blanked, not collapsed)
        text = "---\nname: 'x'\n---\n\n## A\n\n```text\nf1\nf2\nf3\n```\n\nTBD here\n"
        found = next(f for f in lint_spine.lint(text)["findings"] if "TBD" in f["detail"])
        self.assertEqual(int(re.search(r"line (\d+)", found["location"]).group(1)), 13)

    def run_main(self, workspace):
        buffer = io.StringIO()
        with contextlib.redirect_stdout(buffer):
            rc = lint_spine.main(["--workspace", str(workspace)])
        return rc, json.loads(buffer.getvalue())

    def test_missing_spine_file_reports_error(self):
        with tempfile.TemporaryDirectory() as directory:
            rc, out = self.run_main(directory)
        self.assertEqual(rc, 0)
        self.assertIs(out["ok"], False)
        self.assertIn("not found", out["error"])

    def test_frontmatter_unfilled_token_caught(self):
        # an unfilled {scope}/{paradigm}/{date} in frontmatter is part of the contract and must lint
        text = "---\nname: 'x'\nscope: '{what this spine governs}'\n---\n\n## Invariants\n"
        found = [f for f in lint_spine.lint(text)["findings"] if f["category"] == "placeholder" and "frontmatter" in f["detail"]]
        self.assertTrue(found)
        self.assertTrue(any("template token" in f["detail"] for f in found))

    def test_frontmatter_tbd_caught(self):
        result = lint_spine.lint("---\nname: 'x'\nstatus: TBD\n---\n\n## Invariants\n")
        self.assertTrue(any(f["category"] == "placeholder" and "frontmatter" in f["detail"] and "TBD" in f["detail"]
                            for f in result["findings"]))

    def test_unreadable_spine_returns_error_not_crash(self):
        # a spine that exists but can't be UTF-8 decoded must yield error JSON + exit 0, not a traceback
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory) / lint_spine.SPINE).write_bytes(b"\xff\xfe bad bytes not utf-8")
            rc, out = self.run_main(directory)
        self.assertEqual(rc, 0)
        self.assertIs(out["ok"], False)
        self.assertIn("could not read", out["error"])

    def run_with_arguments(self, *arguments):
        buffer = io.StringIO()
        with contextlib.redirect_stdout(buffer):
            rc = lint_spine.main(list(arguments))
        return rc, json.loads(buffer.getvalue())

    def test_output_is_written_to_the_requested_file(self):
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory) / lint_spine.SPINE).write_text(CLEAN, encoding="utf-8")
            target = Path(directory) / "report.json"
            buffer = io.StringIO()
            with contextlib.redirect_stdout(buffer):
                rc = lint_spine.main(["--workspace", directory, "--output", str(target)])
            written = json.loads(target.read_text(encoding="utf-8"))
        self.assertEqual(rc, 0)
        self.assertEqual(buffer.getvalue(), "")
        self.assertIs(written["ok"], True)

    def test_workspace_with_parent_segments_is_rejected(self):
        rc, out = self.run_with_arguments("--workspace", "docs/../elsewhere")
        self.assertEqual(rc, 0)
        self.assertIs(out["ok"], False)
        self.assertIn("workspace path must not contain", out["error"])

    def test_output_with_parent_segments_is_rejected_and_not_written(self):
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory) / lint_spine.SPINE).write_text(CLEAN, encoding="utf-8")
            escaped = Path(directory) / "inner" / ".." / "report.json"
            rc, out = self.run_with_arguments("--workspace", directory, "--output", str(escaped))
            self.assertFalse((Path(directory) / "report.json").exists())
        self.assertEqual(rc, 0)
        self.assertIs(out["ok"], False)
        self.assertIn("output path must not contain", out["error"])

    def test_output_symlink_is_rejected_and_its_target_untouched(self):
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory) / lint_spine.SPINE).write_text(CLEAN, encoding="utf-8")
            target = Path(directory) / "target.json"
            target.write_text("original", encoding="utf-8")
            link = Path(directory) / "link.json"
            try:
                link.symlink_to(target)
            except OSError:
                self.skipTest("symbolic links are not available here")
            rc, out = self.run_with_arguments("--workspace", directory, "--output", str(link))
            untouched = target.read_text(encoding="utf-8")
        self.assertEqual(rc, 0)
        self.assertIs(out["ok"], False)
        self.assertIn("must not be a symlink", out["error"])
        self.assertEqual(untouched, "original")


if __name__ == "__main__":
    unittest.main()
