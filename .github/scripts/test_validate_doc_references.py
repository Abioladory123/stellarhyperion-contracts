"""Regression tests for contributor doc reference validation."""

import json
from pathlib import Path
import tempfile
import unittest

import validate_doc_references as validator


def _seed_repo(root: Path) -> None:
    (root / "testdata" / "capabilities").mkdir(parents=True)
    (root / "testdata" / "capabilities" / "evm-router.cap").write_text("ok\n", encoding="utf-8")

    (root / "packages" / "protocol").mkdir(parents=True)
    (root / "packages" / "protocol" / "package.json").write_text(
        json.dumps({"name": "@hyperion/protocol", "scripts": {"check": "vitest run", "gen": "node gen.mjs"}}),
        encoding="utf-8",
    )

    (root / "evm" / "test" / "unit").mkdir(parents=True)
    (root / "evm" / "package.json").write_text(
        json.dumps({"name": "@hyperion/evm", "scripts": {"lint": "solhint"}}),
        encoding="utf-8",
    )
    (root / "evm" / "test" / "unit" / "Router.t.sol").write_text(
        "contract RouterTest {\n  function test_routeFee() public {}\n  function test_other() public {}\n}\n",
        encoding="utf-8",
    )


class DocReferenceValidatorTests(unittest.TestCase):
    def test_valid_references_pass(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _seed_repo(root)
            (root / "README.md").write_text(
                "\n".join(
                    [
                        "# Guide",
                        "",
                        "## Fixtures and scripts",
                        "See `testdata/capabilities/evm-router.cap`.",
                        "```bash",
                        "# comment inside code block should not change heading",
                        "cd packages/protocol && npm run check && npm run gen",
                        "cd evm && npm run lint",
                        "forge test --match-path test/unit/Router.t.sol \\",
                        "  --match-contract RouterTest --match-test 'test_routeFee|test_other'",
                        "```",
                    ]
                ),
                encoding="utf-8",
            )
            self.assertEqual(validator.validate_repo_docs(root), [])

    def test_stale_references_report_document_and_heading(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _seed_repo(root)
            (root / "docs").mkdir(parents=True)
            (root / "docs" / "GUIDE.md").write_text(
                "\n".join(
                    [
                        "# Guide",
                        "",
                        "## Broken Fixture",
                        "Missing `testdata/capabilities/missing.cap`.",
                        "",
                        "### Broken Script",
                        "Run `cd packages/protocol && npm run nonexistent`.",
                        "",
                        "## Broken Foundry Selectors",
                        "```bash",
                        "# ignored heading",
                        "cd evm && forge test --match-path test/Missing.t.sol --match-contract MissingTest --match-test test_missing",
                        "```",
                    ]
                ),
                encoding="utf-8",
            )
            findings = validator.validate_repo_docs(root)
            by_cat = {f.category: f for f in findings}
            self.assertEqual(set(by_cat), {"fixture-path", "package-script", "foundry-path", "foundry-contract", "foundry-test"})
            self.assertEqual(by_cat["fixture-path"].doc_path, "docs/GUIDE.md")
            self.assertEqual(by_cat["fixture-path"].heading, "## Broken Fixture")
            self.assertEqual(by_cat["package-script"].heading, "### Broken Script")
            self.assertEqual(by_cat["foundry-test"].heading, "## Broken Foundry Selectors")


if __name__ == "__main__":
    unittest.main()
