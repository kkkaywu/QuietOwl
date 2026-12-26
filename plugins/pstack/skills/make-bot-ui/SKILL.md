---
name: make-bot-ui
description: "Build and test a local bot control page with a mock receiver or an existing user-approved webhook."
---

# Bot UI in Codex

Read the [QuietOwl Codex adapter](../../docs/harness/codex.md) once per task before applying this skill.

1. Agree on a small JSON event schema, allowed actions and the expected visible response. Use synthetic inputs. Start with an in-process mock receiver and local controls. Do not provision a routine, host, tunnel or scheduled job.
2. Serve the UI on a loopback address. Submit same-origin POST requests to a local handler. Validate the request origin, input fields, sizes and allowed actions. Treat the body as untrusted data. Keep media and QuietOwl captures out of event payloads.
3. Only when the user requests delivery to an existing endpoint, check its documented HTTPS, authentication and event contract. Read credentials from a protected runtime secret available to the server. Keep them out of browser code, URLs, chat, logs and the repository. Require an explicitly selected destination. Do not forward credentials on redirects.
4. Send the documented JSON content type with a short timeout. Report failure visibly without silently retrying side effects. Show success only after acknowledgement. If the destination or credentials are unavailable, keep the mock and state what remains unverified.
5. Test success, malformed input, server rejection and timeout locally. Show the resulting UI and distinguish local evidence from a verified remote acknowledgement. Stop any temporary server after the requested session.
