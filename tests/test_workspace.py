"""Run the member suites and check the public boundaries between them."""

import ast
from importlib.util import resolve_name
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = ROOT / "packages/acquisition"
CONNECTOR = ROOT / "connectors/agent-reach"
CLI = ROOT / "apps/cli"
MEMBERS = (LIBRARY, CONNECTOR, CLI)


def load_tests(loader, tests, pattern):
    for member in MEMBERS:
        tests.addTests(unittest.TestLoader().discover(str(member / "tests"), pattern or "test*.py"))
    return tests


def imports(path, source):
    package = ".".join(path.relative_to(source).parent.parts)
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if isinstance(node, ast.Import):
            yield from (alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            module = resolve_name("." * node.level + (node.module or ""), package)
            if module == "quietowl":
                yield from (f"quietowl.{alias.name}" for alias in node.names)
            else:
                yield module


class WorkspaceTests(unittest.TestCase):
    def test_member_licenses_match(self):
        for member in MEMBERS:
            with self.subTest(member=member.name):
                self.assertEqual((member / "LICENSE").read_bytes(), (ROOT / "LICENSE").read_bytes())

    def test_dependencies_use_public_interfaces(self):
        for member, own, allowed in [
            (LIBRARY, "quietowl.acquisition", set()),
            (
                CONNECTOR,
                "quietowl.agent_reach",
                {"quietowl.acquisition", "quietowl.acquisition.readers"},
            ),
            (
                CLI,
                "quietowl.cli",
                {
                    "quietowl.acquisition",
                    "quietowl.agent_reach",
                    "quietowl.demo",
                    "quietowl.report",
                    "quietowl.__version__",
                },
            ),
        ]:
            source = member / "src"
            for path in source.rglob("*.py"):
                for name in imports(path, source):
                    if (
                        name.startswith("quietowl.")
                        and name != own
                        and not name.startswith(own + ".")
                    ):
                        self.assertIn(name, allowed, f"{path.relative_to(ROOT)} imports {name}")
