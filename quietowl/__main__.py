"""Run the workspace CLI directly from a checkout."""

from .cli import arguments as arguments, main

if __name__ == "__main__":
    raise SystemExit(main())
