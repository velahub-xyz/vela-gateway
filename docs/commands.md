# Commands

Every command of `vela`, version 1.1.0. Run `vela help` to see the same list in your terminal.

<p align="center"><img src="images/term-help.png" alt="vela help" width="100%"></p>

If you did not install with npm, write `node vela.mjs` wherever this page says `vela`.

## Setup

| Command | What it does |
|---|---|
| `vela login` | Asks for your OpenRouter API key (hidden while you type), checks it with OpenRouter and saves it to `~/.vela/config.json`. Creates a first local key named `default`. |
| `vela login --key sk-or-...` | The same, with the key on the command line. Prefer the prompt or `--stdin`, so the key does not land in your shell history. |
| `vela login --stdin` | Reads the key from standard input: `pass show openrouter \| vela login --stdin`. |
| `vela start` | Runs the gateway in this terminal and prints one line per request. Ctrl+C stops it. |
| `vela start --port 9000` | Another port (default `8377`). |
| `vela start --host 0.0.0.0` | Listen beyond this computer. The gateway warns you: anyone who can reach the machine and holds a key can spend your credit. |
| `vela start --route price` | The default route for keys that have none of their own. |
| `vela start --private` | Every key without its own setting asks for providers that collect no data and keep zero retention. |
| `vela start --detach` | Runs it in the background. Output goes to `~/.vela/gateway.log`. |
| `vela stop` | Stops a gateway started with `--detach`. |
| `vela status` | Is it running, is your OpenRouter key accepted, how much credit it has used and its limit. |

## Keys

One local key per agent or tool, so each has its own budget, route and log lines. Keys look like `vl-` followed by 40 hex characters and only work on your gateway.

| Command | What it does |
|---|---|
| `vela keys` | Lists keys with their route, budget and what each spent today (UTC). |
| `vela keys add <name>` | Creates a key. Names use letters, numbers, dot, dash or underscore, up to 40 characters. |
| `--budget 5` | Daily limit in US dollars. When the key has spent it, requests get HTTP 402 until midnight UTC. `0` or no flag means no limit. |
| `--route price` | `price` (cheapest provider first), `speed` (highest throughput), `latency` (fastest first token) or `balanced` (OpenRouter's default mix of price, speed and uptime). |
| `--private` | Only providers that do not collect data and keep zero retention. |
| `--models a,b` | The key may only use these model IDs. Other models get HTTP 403, and `GET /v1/models` lists only these. |
| `--providers x,y` | Only these providers may serve the key's requests (OpenRouter provider slugs, for example `deepinfra,together`). |
| `vela keys rm <name>` | Deletes a key. A running gateway stops accepting it at once. |

A running gateway reads the config again for every request, so keys you add or remove work without a restart.

## Market

| Command | What it does |
|---|---|
| `vela models` | The 20 cheapest models on OpenRouter right now, by output price, with input price, output price and context. |
| `vela models claude` | Only models whose ID or name contains the search word. |
| `--sort price\|context\|new` | Cheapest output first, longest context first, or newest first. |
| `--limit 50` | How many to show. |
| `--all` | Also the `:free`, `:tee` and `:batch` variants. |
| `vela usage` | Requests, tokens and dollars of the last 7 days, by key, by model and by provider, read from your local log. |
| `vela usage --days 30` | Another window. |

## Tools

| Command | What it does |
|---|---|
| `vela claude [args]` | Starts the gateway for this session if it is not running, then runs Claude Code pointed at it. Arguments go to `claude`, for example `--model anthropic/claude-sonnet-5.5`. |
| `vela codex [args]` | The same for the OpenAI Codex CLI, through the Responses API. For example `-m openai/gpt-6.2-sol`. |

Both use the local key named `default`, or the one named in `VELA_KEY`, and create it if it does not exist.

## Robinhood Chain

| Command | What it does |
|---|---|
| `vela chain` | Latest block, average block time over 200 blocks, gas price and transactions per second over the last 20 blocks, read live from the public RPC. |
| `vela usdg 0x...` | The USDG balance of an address and the total supply, read from the USDG contract `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168`. |

## Machine-readable output

`status`, `keys` and `usage` take `--json`:

```bash
vela status --json
vela keys --json
vela usage --json --days 7
```
