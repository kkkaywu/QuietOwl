"""QuietOwl's command line application and the shared quietowl namespace."""

from pkgutil import extend_path

__path__ = extend_path(__path__, __name__)

from .acquisition import __version__ as __version__  # noqa: E402
