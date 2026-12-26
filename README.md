# <img src="docs/quietowl.svg" width="40" height="40" alt=""> QuietOwl

**Watches quietly. Speaks up when it matters.**

[![CI](https://github.com/kkkaywu/QuietOwl/actions/workflows/ci.yml/badge.svg)](https://github.com/kkkaywu/QuietOwl/actions/workflows/ci.yml)
[![Node 24+](https://img.shields.io/badge/Node-24%2B-16483f)](package.json)
[![Python CLI 3.9+](https://img.shields.io/badge/Python_CLI-3.9%2B-16483f)](pyproject.toml)
[![MIT + NO CLAUDE](https://img.shields.io/badge/license-MITNC--1.0-16483f)](LICENSE)

[简体中文](README.zh-CN.md) · [CLI guide](docs/cli.md) · [Architecture](docs/architecture.md) · [Contributing](CONTRIBUTING.md)

QuietOwl is a self-hosted personal intelligence workspace. Follow a person, organization, product, project or topic. Review what changed, which of your goals it affects and whether waiting for your next briefing would cost you time to act.

## Run the local app

From the repository root with Node.js 24 or later and npm, run

```sh
npm ci --ignore-scripts
npm start
```

Open [QuietOwl on this computer](http://127.0.0.1:4317). On macOS, after installation you can double-click [打开 QuietOwl.command](打开%20QuietOwl.command). Keep the server running for scheduled checks. Press Control+C to stop it.

### Ask about your briefing

In the personal workspace, open **AI 对话** in the toolbar. Open a message first to limit the chat to that event, or use **@ 添加范围** to select subjects, goals and events. Goals include the briefings of their bound subjects. An empty selection permits all personal briefs, entities and goals. Chat is unavailable in the offline sample.

New chats default to **Pi · 内置**. Open **模型设置**, choose a provider and model, then click **保存并使用**. Saving does not contact the provider.

- OpenAI, Anthropic, Google Gemini and DeepSeek use separate API keys. Check your account for access to the models in Pi's catalog.
- Ollama and LM Studio use `127.0.0.1:11434/v1` and `127.0.0.1:1234/v1` on the server host, respectively. Start the service and enter a model ID that supports tool calls.
- The server stores provider settings and plaintext keys in `.quietowl/chat-models.json` with mode `0600`. Switching databases keeps this configuration. The API never returns saved keys. Leave the key field empty to keep that provider's key, or remove the provider configuration to delete it. Protect the file and its backups.

Confirm the model and scope before sending. Click numbered citations to inspect the saved revision. Use the title menu to reopen a conversation. Start a new chat to change the agent, model or scope. Restore the original model to continue an older thread. Closing the panel interrupts generation.

The agent menu also offers Codex and Claude through separately configured ACP adapters.

- For Codex, run the commands below from the repository root to sign in with a dedicated profile. Alternatively, set `CODEX_API_KEY` or `OPENAI_API_KEY` in the server environment.
- For Claude, set `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` in the server environment. Keep secrets out of chats and version control.

```sh
mkdir -p "$HOME/.quietowl-agents/codex"
CODEX_HOME="$HOME/.quietowl-agents/codex" ./node_modules/.bin/codex login
```

The provider may receive your question, up to eight recent exchanges and material retrieved through read-only MCP tools. Charges may apply. QuietOwl stores messages and references in the current database in `qo_chat_turn`. The agent may retain its own history. Replies stay separate from evidence. QuietOwl exposes no terminal or file operations to the agent. A temporary working directory does not provide OS-level isolation.

### Follow someone or track a topic

Open [添加关注](http://127.0.0.1:4317/?add=1). Enter a name, topic or short sentence. Check the proposed subject, type, public search term and selected services before searching. Pick current items, future watches or both. Confirm directly or expand **自定义关注目标** to edit the proposed goal or choose an existing one.

In your [personal workspace](http://127.0.0.1:4317/?space=personal), select a name under **我的关注** to read that subject's updates across goals. Select a person's name or a message in the timeline to open it in a separate tab on the right. Drag the divider to resize the panel. Press Esc to hide it. Open **管理关注** to add, pause or resume a source. Saving a profile alone schedules no checks.

[Person profiles](docs/portrait.png) link recorded views and relationships to their sources. Optional local reading notes can supplement the history. Opening a profile makes no external research or model requests.

To research a directly followed person, opt in during confirmation or choose **开启自动调研** on the profile. Review the public name and organization or product terms first. The worker searches Bing and Apple Podcasts, reads publisher pages or episode notes and keeps dated excerpts. Same-name matches await review. Use **画像变化** to compare editions and **看当时的上下文** to inspect the saved passage. Research has its own schedule and budget, independent of feed watches. [See the data flow and optional configuration](docs/architecture.md#person-research).

![QuietOwl identifying a subject and showing the search term and platform choices](docs/add-interest.png)

Name searches cover Google News, Wikidata, GitHub accounts and repositories, Hacker News and arXiv. Account activity, releases, web pages and RSS or Atom feeds need a specific address or identifier. Check the links behind suggested channels and verify namesakes. Standard RSS and Atom feeds include up to 64 entries from one response. Search results and RSSHub timelines include at most 12. The server holds discovery results in memory for up to 30 minutes within a shared 32 MiB limit. Only confirmed selections enter your workspace.

Optionally run `npm run model:install` and restart the service. QuietOwl uses a local [multilingual-e5-small model](https://huggingface.co/Xenova/multilingual-e5-small) for type suggestions and ranking. Rules extract the subject and draft the goal, and work independently when the model is unavailable. Typing stays local. Searching sends the displayed terms to selected providers or visits the chosen URL.

### Follow a public X account

Open [添加 X 账号](http://127.0.0.1:4317/?add=x). Enter a handle, profile link or post link. If you only know the name, choose 按姓名找 X 账号 to look for candidate accounts on Wikidata. Check the profile and its source first. Saving the profile stores a local link without scheduling reads or changing your follows on X.

Entering `XDevelopers` or `https://x.com/XDevelopers` builds the RSSHub feed URL locally. Choose **查找订阅源** to send the handle to the displayed instance. Verify the posts, select **持续跟踪** and confirm the schedule. Select any current posts to keep separately. No X API token is required for this flow.

The default instance is `https://rsshub.app`. To use your own, set `QUIETOWL_RSSHUB_URL` in the server environment or in the Git-ignored file `.quietowl/rsshub.env` and restart. The same instance serves all RSSHub watches. Availability and coverage vary. Recheck the handle if an account changes names.

A successful check can return only old posts. The watch shows the number read, the number added or revised and the last time it recorded a change. The default feed can miss replies and reposts. Choose **在 X 查看回复** to check replies directly on X. [How RSSHub access, caching and deduplication work](docs/x-rsshub.md).

You can also use an authorized RSS or Atom feed or set `QUIETOWL_X_BEARER_TOKEN` in the server environment and restart. Keep the token out of searches, URLs and repository files. [X API reads are metered](https://docs.x.com/x-api/getting-started/pricing). Previewing and enabling a recurring API watch each require a separate choice. See the [Chinese setup guide](docs/workspace.zh-CN.md#在-quietowl-关注-x-账号).

### Choose a reading language

Open **阅读与提醒设置** in the sidebar. Follow the browser language, keep the original, select one of 22 common language tags, or enter a tag such as `pt-BR` or `sr-Latn`. The interface is currently in Chinese. The preference applies to reading in the current data space. It never changes searches, stored evidence, goal assessments or reminders.

Use **译为…** to translate one excerpt or passage on your device. Source language detection runs locally and you can override it. Browser support and available language pairs vary. If a translation pack is needed, QuietOwl asks before starting setup. You can cancel the wait and retry. The original remains visible. No background translation or cloud fallback runs. See the [content processing design](docs/content-processing.md).

### Read a briefing

[Try the sample timeline](http://127.0.0.1:4317/?space=sample). Open several goals from the sidebar and switch between them in the top bar. Each keeps its own search, filters, layout and reading position until you close its tab, reload the page or switch data spaces. Closing a tab keeps your goal and its scheduled checks.

![A dated timeline of sample changes, their sources, related subjects and personal priorities](docs/timeline.png)

The Chinese interface opens with seven fictional items. Select the Flow API notice and switch between the launch, experiment and research goals. Open the object history to compare revisions. Feedback applies to one goal and can be undone in the archive.

Use **来源与修订** to inspect captured text and compare changes across source versions. **新发现** groups literal mentions of other followed names for manual review. A name match alone never assigns a source or triggers a notification.

Switch to **我的空间** for your own data. For a known source, the separate **查询与监控** screen saves the full result of a manual query. Select items to include in your briefing or save a watch. The example workspace stays offline.

The app runs as one TypeScript service with an embedded worker. By default it stores data in `.quietowl/pg` using PGlite. To use a dedicated PostgreSQL database, set `QUIETOWL_DATABASE_URL` in the server environment or in the Git-ignored file `.quietowl/database.env`. See [development database setup and isolated tests](CONTRIBUTING.md#postgresql-development). The web interface binds to localhost. The current rules use explicit links, scope, evidence and working hours. Priority notices appear in the app and are off by default in personal mode. No account, LLM, external notification channel or Python runtime is required. See the [Chinese walkthrough](docs/workspace.zh-CN.md) and [architecture](docs/architecture.md).

## Try the independent Python CLI offline

Python 3.9+ with SQLite is enough. The demo uses fictional data and needs no account, API key, or third-party Python packages.

```sh
git clone https://github.com/kkkaywu/QuietOwl.git
cd QuietOwl
python3 -m quietowl demo --report preview.html
```

Open `preview.html` in your browser. At **04 · Correction**, the vendor changes “all requests will stop” to “only new signups will stop.” At **05**, a newsletter quotes the old text. At **06**, the vendor times out. You can still verify both versions of the announcement.

![QuietOwl's offline report compares the original Flow v1 notice with the correction at observation 04](docs/preview.png)

The demo writes `demo.db`. Use a fresh filename for each new report. To install the `quietowl` command from this checkout, run `python3 -m pip install -r requirements.txt` in a fresh virtual environment.

## Follow a source

Start with a dry run. The [sample manifest](examples/public.json) names three reasons to check two public GitHub Atom feeds. QuietOwl groups equivalent reads and retains all three request IDs.

```sh
python3 -m quietowl plan examples/public.json
```

Review the URLs first. In the CLI, only `run --online` contacts sources. Each run performs one round.

```sh
python3 -m quietowl run examples/public.json --online --db public.db
python3 -m quietowl report --db public.db --scope public live.html
```

| Input | What you get |
| --- | --- |
| RSS 2.0 and Atom | Listings from the current feed window, including the original link when available |
| Static HTML and plain text | Versioned documents with source timestamps when supplied |
| JSON lists | Structured items, with partial coverage flagged for recognized pagination markers |
| Agent Reach v1 | Offline import of existing results, keeping metadata, subtitles, and transcripts separate |

## Reuse a capture

The same JSON Lines stream can answer different questions. Both examples below operate offline and read no database tables.

```sh
python3 -m quietowl replay --db demo.db --scope demo > observations.jsonl
python3 examples/coverage.py < observations.jsonl
python3 examples/changes.py < observations.jsonl
```

The first example reports seven requests, six attempts, and one timeout. The second finds one change to the vendor's text. See the [CLI guide](docs/cli.md) for targeted follow-up reads, original bytes, and time-bounded replay.

## Build your own application

Install just the library from the repository root. This example records a fictional notice in memory without a network request.

```sh
python3 -m pip install ./packages/acquisition
```

```python
from contextlib import closing
from quietowl.acquisition import Response, Task, connect, record, replay

with closing(connect(":memory:")) as db:
    page = Task("page", "https://vendor.example/news")
    record(db, page, Response(b"<p>Version 2</p>", 200), ["vendor", "product"])
    print(next(replay(db, "public"))["items"][0]["text"])
```

The [library examples](packages/acquisition/README.md) show how to add an external source and parse retained bytes with another reader. The Python side of the monorepo has three independently buildable members in one uv workspace. Its SQLite history and `capture/v1` exports are separate from the app's PostgreSQL data.

| Directory | Purpose |
| --- | --- |
| [apps/cli](apps/cli) | Command line application, demo, and offline HTML reports |
| [packages/acquisition](packages/acquisition) | Planning, RSS, Atom, pages, JSON, evidence storage, and replay |
| [connectors/agent-reach](connectors/agent-reach) | Offline import of existing Agent Reach v1 results |
| [contracts/capture](contracts/capture) | Shared `capture/v1` record schema and example |

For workspace development, run `uv sync --locked` and `uv run quietowl --help`. The root package depends on the CLI. Each member owns its own files. See [offline installation and upgrades](CONTRIBUTING.md#offline-installation-and-upgrades) and the [architecture guide](docs/architecture.md).

## Scope and privacy

QuietOwl is a single-writer tool for trusted local use. Read only public sources you have permission to retain. Databases, exports, and generated reports can contain complete source material. Keep them private and review the [security notes](SECURITY.md) before sharing.

## Project

- [Architecture and record format](docs/architecture.md) explains identity, history, failure handling, and the design influences of [AIHOT](https://github.com/KKKKhazix/AIHOT) and [Agent Reach](https://github.com/Panniantong/Agent-Reach).
- [Contributing](CONTRIBUTING.md) covers local tests, fixtures, and pull requests.
- [Codex workflow](AGENTS.md) uses pstack by default. External ZCode reviews require a local opt-in.
- [Changelog](CHANGELOG.md) tracks changes.

## License

QuietOwl is source-available under the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE). It grants MIT-style permissions subject to an exclusion for Anthropic and the other parties defined in Section 2. Redistributions and derivative works must preserve the exclusion.

Independent users may choose their own tools for their own non-Anthropic purposes. This gives Anthropic no rights to retain or train on the work. See [Section 2(c)](LICENSE) for the conditions.
