# Contributing to QuietOwl

The project currently focuses on reliable collection and offline replay. Small fixes, real-world parsing cases reduced to fictional examples, documentation corrections, and accessibility improvements are welcome.

Before submitting a change, review the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) and check that you can share your contribution under those terms.

## Run locally

Clone the repository, open its root, and use Python 3.9+ with SQLite.

```sh
python3 -m unittest discover -s tests -v
python3 -m quietowl demo --report preview.html
```

The tests run offline. For an installed CLI, activate a virtual environment and run `python3 -m pip install -e .`. If you have Ruff, use `ruff check .` and `ruff format --check .`.

## Open a pull request

1. Explain the behavior you want to change and give a small example. For a new adapter or a record-format change, please discuss the design in an issue first.
2. Add a focused regression test with synthetic input. Keep network calls out of the test suite and avoid personal URLs, credentials, response archives, and real account data.
3. Run the tests above. For report changes, check the comparison, source, and JSON views on both wide and narrow screens.
4. Document changes to CLI flags or `capture/v1` and flag any database compatibility impact. Update the English and Chinese introductions when there is a user-facing change.

See [the architecture](docs/architecture.md) for boundaries between source adapters, storage, and analysis. Follow [the security policy](SECURITY.md) for sensitive reports.
