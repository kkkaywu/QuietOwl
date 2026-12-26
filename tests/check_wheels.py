"""Install each release target by itself, away from checkout imports and prior installs."""

from importlib.metadata import distributions
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import venv

ROOT = Path(__file__).resolve().parents[1]
MEMBERS = {
    "quietowl-acquisition": "packages/acquisition",
    "quietowl-agent-reach": "connectors/agent-reach",
    "quietowl-cli": "apps/cli",
}


def check_ownership(wheels):
    owners = {}
    for dist in distributions(path=[str(p) for p in wheels.glob("*.whl")]):
        name = dist.metadata["Name"]
        paths = [str(path) for path in dist.files]
        paths.extend(
            "bin/" + entry.name for entry in dist.entry_points if entry.group == "console_scripts"
        )
        for path in paths:
            owner = owners.setdefault(path, name)
            if owner != name:
                raise AssertionError(f"{path} is owned by both {owner} and {name}")


def test_install(wheels, name, folder):
    print(f"Installing {name} in an empty environment", flush=True)
    venv.create(folder, with_pip=True)
    scripts = folder / ("Scripts" if os.name == "nt" else "bin")
    python = scripts / ("python.exe" if os.name == "nt" else "python")
    cli = scripts / ("quietowl.exe" if os.name == "nt" else "quietowl")

    def run(*args):
        return subprocess.check_output(args, cwd=folder)

    def pip(*args):
        run(
            python,
            "-I",
            "-m",
            "pip",
            "--isolated",
            "--no-cache-dir",
            "--disable-pip-version-check",
            *args,
        )

    pip("install", "--no-index", "--only-binary=:all:", "--find-links", wheels, name)
    pip("check")
    if name in MEMBERS:
        suite = ROOT / MEMBERS[name] / "tests"
        run(python, "-I", "-m", "unittest", "discover", "-s", suite)
    if name == "quietowl-acquisition":
        run(
            python,
            "-I",
            "-c",
            'from importlib.util import find_spec; assert find_spec("quietowl.agent_reach") is None',
        )
    if name not in ("QuietOwl", "quietowl-cli"):
        run(
            python,
            "-I",
            "-c",
            'from importlib.util import find_spec; assert find_spec("quietowl.cli") is None',
        )
        return None

    version = run(python, "-I", "-m", "quietowl", "--version")
    if run(cli, "--version") != version:
        raise AssertionError("The console and module versions differ")
    run(cli, "demo", "--db", "demo.db", "--report", "preview.html")
    lines = run(cli, "replay", "--db", "demo.db", "--scope", "demo")
    rows = [json.loads(line) for line in lines.splitlines()]
    report = (folder / "preview.html").read_bytes()
    if len(rows) != 6 or rows[3]["items"][0]["delta"] != "changed" or not report:
        raise AssertionError("The installed CLI did not produce the expected offline demo")
    if name == "QuietOwl":
        pip("uninstall", "--yes", name)
        pip("check")
        if run(cli, "replay", "--db", "demo.db", "--scope", "demo") != lines:
            raise AssertionError("Removing the root package damaged the CLI")
    return lines, report


def main(wheels):
    check_ownership(wheels)
    with tempfile.TemporaryDirectory(prefix="quietowl-wheels-") as folder:
        results = {
            name: test_install(wheels, name, Path(folder) / name) for name in (*MEMBERS, "QuietOwl")
        }
        if results["QuietOwl"] != results["quietowl-cli"]:
            raise AssertionError("Root and CLI installs produced different evidence or reports")
    print("OK — four isolated installs, identical reports and replay, root uninstall")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(strict=True))
