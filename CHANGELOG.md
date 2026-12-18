# Changelog

All notable changes to Vela Gateway. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [1.2.0] - 2026-12-17

Vela Gateway, forked from Sporelink Gateway 1.1.0.

### Changed
- Renamed to Vela Gateway: the command is `vela`, the package `vela-gateway`
- Config and logs live in `~/.vela` (override with `VELA_HOME`); environment variables use the `VELA_` prefix
- Local keys start with `vl-`
- Terminal accents in white

## [1.1.0] - 2026-12-14

First release on GitHub.

### Gateway
- One local endpoint, OpenAI- and Anthropic-compatible: `/v1/chat/completions`, `/v1/responses`, `/v1/completions`, `/v1/embeddings`, `/v1/messages`, `/v1/models`, `/health`
- Requests go to OpenRouter with your own key; answers stream straight back
- Local keys per agent or tool, with a daily budget, a route, privacy mode, a model allowlist and a provider allowlist
- Routes: `balanced`, `price`, `speed`, `latency`
- Private keys ask for providers that collect no data and keep zero retention
- Every request logged to `~/.vela/usage.jsonl`; config written readable only by you
- Keys added or removed while the gateway runs apply at once

### Commands
- `login` (prompt, `--key` or `--stdin`), `start` (`--port`, `--host`, `--route`, `--private`, `--detach`), `stop`, `status`
- `keys`, `keys add`, `keys rm`, `models`, `usage`
- `claude` and `codex` launch Claude Code and the Codex CLI through the gateway
- `chain` and `usdg` read Robinhood Chain live
- `--json` on `status`, `keys` and `usage`

[1.2.0]: https://github.com/velahub-xyz/vela-gateway/releases/tag/v1.2.0
[1.1.0]: https://github.com/usesporelink/gateway/releases/tag/v1.1.0
