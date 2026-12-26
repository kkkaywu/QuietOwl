"""Expose the workspace packages in an uninstalled checkout."""

from pathlib import Path

_root = Path(__file__).resolve().parents[1]
_members = ("apps/cli", "packages/acquisition", "connectors/agent-reach")
__path__ += [str(_root / member / "src/quietowl") for member in _members]

from .acquisition import __version__ as __version__  # noqa: E402
