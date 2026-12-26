"""Run the installed CLI with python -m quietowl."""

from .cli import arguments as arguments, main

if __name__ == "__main__":
    raise SystemExit(main())
