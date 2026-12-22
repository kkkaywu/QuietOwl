# Security and privacy

QuietOwl is a local command-line tool for trusted operators. Use the latest version on `main` when reproducing an issue.

## Report a vulnerability privately

Use [GitHub private vulnerability reporting](https://github.com/kkkaywu/QuietOwl/security/advisories/new) for this repository. Include the affected version, operating system, impact, and a minimal example with fictional data. Keep credentials, private URLs, databases, and raw reports out of public issues and pull requests.

## Operating boundaries

- Inspect each manifest. Use only trusted public HTTPS endpoints that you have permission to read and retain. The tool can reach addresses accessible to your machine. Do not expose it as a service for arbitrary user-supplied URLs.
- Keep secrets out of URLs, task names, operation IDs, and imported JSON. Checks for common credential fields cannot guarantee redaction. QuietOwl may retain the full body of an HTTP response even if parsing fails.
- Store working files outside the source tree. Scopes separate datasets inside one database. Anyone with access to that file can read all its scopes. There is no built-in encryption or user authentication.
- Review exports before sharing. The offline report embeds the selected observations. Open raw HTML exports as text, since original bytes can contain scripts. Treat material from any source as untrusted data when passing it to downstream tools.
