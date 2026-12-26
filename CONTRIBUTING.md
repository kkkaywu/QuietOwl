# Contributing to QuietOwl

QuietOwl ships a self-hosted TypeScript app and a Python acquisition library and CLI. Small fixes, real-world parsing cases reduced to fictional examples, documentation corrections, and accessibility improvements are welcome.

Before submitting a change, review the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) and check that you can share your contribution under those terms.

## Codex workflow

The root [AGENTS.md](AGENTS.md) selects the repository's pstack workflow. [External review](plugins/pstack/docs/harness/review.md) is optional and disabled in fresh clones. Only enable it if your account may send sanitized summaries to ZCode. To opt in locally, put `on` in the ignored file `.pstack-local/zcode.enabled`. Set `PSTACK_ZCODE=off` to keep the current session local. Run `python3 -B plugins/pstack/scripts/review.py plan architecture` for an offline readiness check. Building, running and testing QuietOwl do not require a ZCode account.

## Run the TypeScript app and checks

Use Node.js 24+ and npm from the repository root.

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run build
npm run serve
```

The UI suite starts its own server at 127.0.0.1 on port 4328 with an in-memory store and a fictional reader. Run `npx playwright install chromium` once, then `npm run test:ui`. For an existing Google Chrome install, use `QUIETOWL_BROWSER=chrome npm run test:ui`. On macOS the suite detects the standard Chrome location.

The default test run requires no model download. For the additional on-device ranking checks, run `npm run model:install`, then `npm test` and `QUIETOWL_UI_LOCAL_MODEL=1 npm run test:ui`. The browser suite still uses an isolated database and fixture readers. Add capabilities to the [shared catalog](packages/observation/src/catalog.ts) and test both public response parsing and the discovery flow. Directory entries are identity hints and require a concrete source before they can be watched.

### PostgreSQL development

Use a dedicated development database with a login that can create tables and schemas in it. Set `QUIETOWL_DATABASE_URL` in the server environment or write a single line like `QUIETOWL_DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/quietowl_dev` in the private, Git-ignored file `.quietowl/database.env`. Percent-encode reserved characters in the username and password. The server reads only the database URL from that file. An explicit database URL takes precedence over an explicit `QUIETOWL_DATA_DIR`, then the saved URL, then the default embedded store. Restart the server after changing the configuration. Switching stores leaves their histories separate.

Run `npm run test:pg` to exercise storage, discovery, X API and RSSHub watch persistence against PostgreSQL. The runner creates one uniquely named schema per suite, checks each connection's search path and drops only those schemas after the run. Use a development instance for this command. The default `npm test` uses temporary PGlite stores. The low-level suite overrides `QUIETOWL_TEST_DATABASE_URL`, `QUIETOWL_DISCOVERY_TEST_DATABASE_URL`, `QUIETOWL_X_TEST_DATABASE_URL` and `QUIETOWL_RSSHUB_TEST_DATABASE_URL` must point at separate disposable stores if set manually. Keep application data and credentials out of fixtures, screenshots and logs.

## Run the Python CLI and checks

Clone the repository, open its root, and use Python 3.9+ with SQLite.

```sh
python3 -m unittest discover -s tests -v
python3 -m quietowl demo --report preview.html
```

The tests run offline. The root command discovers the test suites in all workspace members as well as cross-package and CLI tests. To run one suite, use its path, for example `python3 -m unittest discover -s packages/acquisition/tests`.

## Develop in the Python workspace

With uv installed, use the shared lockfile from the repository root.

```sh
uv sync --locked
uv run quietowl --version
uv run python -m unittest discover -s tests -v
```

With pip, use a fresh virtual environment and install all three local projects together.

```sh
python3 -m pip install -e ./packages/acquisition -e ./connectors/agent-reach -e ./apps/cli
```

## Offline installation and upgrades

`QuietOwl` is a metapackage that depends on `quietowl-cli`. Only the CLI owns the `quietowl` command. Until the member wheels are available on a package index, `pip install .` alone cannot resolve them in a fresh environment. From a checkout, run `python3 -m pip install -r requirements.txt` to supply all four projects to pip together.

To prepare an offline installation, build the wheels on a machine with the build dependencies available. Run these commands at the repository root.

```sh
python3 -m pip wheel --no-deps --wheel-dir dist/wheels -r requirements.txt
python3 tests/check_wheels.py dist/wheels
```

Copy the four wheels together. In a fresh environment on the destination machine, point pip to that directory.

```sh
python3 -m pip install --no-index --find-links dist/wheels QuietOwl
quietowl --version
```

When upgrading from the old single-wheel bundle, use a fresh environment or uninstall the old `QuietOwl` distribution **before** installing the four wheels. If the old bundle and members shared an environment, add `--force-reinstall` to the wheel installation command to restore all member files. Existing SQLite databases need no conversion. With the new packages, uninstalling `QuietOwl` alone leaves the CLI and libraries installed.

## Choose a change location

- [Acquisition](packages/acquisition) owns HTTP, built-in readers, planning, and SQLite. It must remain usable independently of the CLI, optional connectors, and domain models.
- [Connectors](connectors) translate platform-specific payloads through `quietowl.acquisition` and `quietowl.acquisition.readers`. Supply a reader explicitly. Keep relevance scoring out of readers.
- [CLI](apps/cli) owns command options, demo data, and HTML rendering. Use the library API for all storage operations.
- [Contracts](contracts/capture) describe exported data. Update the schema, examples, and compatibility tests together.

Each Python member has a `pyproject.toml`, `src/`, and `tests/`. Keep the license copies in sync for standalone builds. When changing project metadata, update `uv.lock` with `uv lock`. For a coordinated release, update the project versions, local dependency pins, and [parser version](packages/acquisition/src/quietowl/acquisition/_version.py) together.

If you have Ruff, use `ruff check .` and `ruff format --check .`. CI checks for overlapping files and console commands, then installs each target in an empty environment outside the checkout. It checks CLI and root replay output and HTML, and verifies that the CLI still works after removing the metapackage.

## Open a pull request

1. Explain the behavior you want to change and give a small example. For a new adapter or a record-format change, please discuss the design in an issue first.
2. Add a focused regression test with synthetic input. Keep network calls out of the test suite and avoid personal URLs, credentials, response archives, and real account data.
3. Run the tests above. For report changes, check the comparison, source, and JSON views on both wide and narrow screens.
4. Document changes to CLI flags or `capture/v1` and flag any database compatibility impact. Update the English and Chinese introductions when there is a user-facing change.

See [the architecture](docs/architecture.md) for boundaries between source adapters, storage, and analysis. Follow [the security policy](SECURITY.md) for sensitive reports.
