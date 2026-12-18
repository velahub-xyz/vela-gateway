<p align="center">
  <img src="docs/images/vela-wordmark.svg" alt="Vela Gateway: one endpoint, every model" width="420">
</p>

<p align="center">
  <a href="https://github.com/velahub-xyz/vela-gateway/actions/workflows/ci.yml"><img src="https://github.com/velahub-xyz/vela-gateway/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-b8912f" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A518-b8912f" alt="Node.js 18 or newer">
  <img src="https://img.shields.io/badge/dependencies-0-b8912f" alt="No dependencies">
</p>

# Vela Gateway

Your own AI router. One endpoint on your computer, OpenAI- and Anthropic-compatible, for every model on the market.

Requests go to [OpenRouter](https://openrouter.ai) with **your own OpenRouter key**, routed by the rule you pick. Each agent or tool gets its own local key with its own daily budget, and every request is logged on your machine. It is one file with no dependencies.

- **Every model behind one URL.** Claude, GPT, Gemini, DeepSeek, GLM, Kimi, Qwen and everything else on OpenRouter, in OpenAI or Anthropic format.
- **A key per agent.** Give Claude Code, a cron job and your app their own keys, each with a daily budget, a route and a model list.
- **Your rules for routing.** Cheapest provider, highest throughput, lowest latency, or providers that keep no data.
- **Your data stays with you.** Config and usage log live in `~/.vela`. Nothing is sent anywhere except the request itself, to OpenRouter.
- **Works with the tools you have.** Claude Code and Codex in one command; OpenCode, the OpenAI and Anthropic SDKs, Vercel AI SDK, LangChain and curl with a base URL.

<p align="center">
  <img src="docs/images/gateway-flow.png" alt="Your tools send requests with their own local keys to the gateway on 127.0.0.1:8377, which checks the key and budget, adds the route and privacy rules, sends the request to OpenRouter with your key, streams the answer back and logs usage." width="100%">
</p>

## Contents

- [Install](#install)
- [Quick start](#quick-start)
- [Use it with your tools](#use-it-with-your-tools)
- [Keys, budgets and routing](#keys-budgets-and-routing)
- [Run it in the background](#run-it-in-the-background)
- [See the market](#see-the-market)
- [Usage and logs](#usage-and-logs)
- [Robinhood Chain](#robinhood-chain)
- [Endpoints](#endpoints)
- [Configuration](#configuration)
- [Security and privacy](#security-and-privacy)
- [Troubleshooting](#troubleshooting)
- [FAQ](#faq)
- [Development](#development)

## Install

You need [Node.js](https://nodejs.org) 18 or newer and an [OpenRouter API key](https://openrouter.ai/settings/keys). It runs on macOS, Linux and Windows.

```bash
git clone https://github.com/velahub-xyz/vela-gateway
npm install -g ./vela-gateway
```

That gives you the `vela` command. npm links to the folder instead of copying it, so keep the folder somewhere permanent, such as your home folder.

No npm? Download the repository as a ZIP from the green **Code** button and run the file directly: `node vela-gateway/vela.mjs help`. Wherever this page says `vela`, write `node vela.mjs` instead.

## Quick start

```bash
vela login            # paste your OpenRouter key (checked, then saved privately)
vela keys add my-agent --budget 2 --route price
vela start            # http://127.0.0.1:8377, Ctrl+C to stop
```

<p align="center"><img src="docs/images/term-keys-start.png" alt="Creating three keys and starting the gateway" width="100%"></p>

Then point any client at it:

| Format | Base URL | API key |
|---|---|---|
| OpenAI format | `http://127.0.0.1:8377/v1` | the `vl-...` key from `keys add` |
| Anthropic format | `http://127.0.0.1:8377` | the same key |

```bash
curl http://127.0.0.1:8377/v1/chat/completions \
  -H "Authorization: Bearer vl-..." \
  -H "Content-Type: application/json" \
  -d '{"model":"deepseek/deepseek-v4.1-flash","messages":[{"role":"user","content":"Hello"}]}'
```

Model names are OpenRouter model IDs. Find them with `vela models`.

## Use it with your tools

| Tool | How |
|---|---|
| Claude Code | `vela claude --model anthropic/claude-sonnet-5.5` |
| OpenAI Codex CLI | `vela codex -m openai/gpt-6.2-sol` |
| OpenCode | Add the gateway as a provider in [`opencode.json`](examples/opencode.json) |
| OpenAI SDK | `base_url="http://127.0.0.1:8377/v1"` in [Python](examples/openai-python.py) or [Node.js](examples/openai-node.mjs) |
| Anthropic SDK | `base_url="http://127.0.0.1:8377"` ([Python](examples/anthropic-python.py)) |
| Vercel AI SDK | `createOpenAICompatible` ([example](examples/vercel-ai-sdk.mjs)) |
| LangChain | `ChatOpenAI(base_url=...)` ([example](examples/langchain.py)) |
| curl | [OpenAI and Anthropic format](examples/curl.sh) |

`vela claude` and `vela codex` start the gateway for the session if it is not already running. Step-by-step setup for each tool: [docs/integrations.md](docs/integrations.md).

## Keys, budgets and routing

Each tool gets its own local key, so it has its own budget, route and lines in the log:

```bash
vela keys add my-agent --budget 2 --route price
vela keys add private-bot --private
vela keys add reviewer --models anthropic/claude-sonnet-5.5,openai/gpt-6.2-sol
vela keys add eu-only --providers nebius,mistral
vela keys                 # what each key spent today
vela keys rm reviewer
```

| Option | Effect |
|---|---|
| `--budget 2` | At most $2 per UTC day. After that the key gets HTTP 402 until midnight UTC. |
| `--route price` | `price` cheapest provider, `speed` highest throughput, `latency` fastest first token, `balanced` OpenRouter's default. |
| `--private` | Only providers that collect no data and keep zero retention. |
| `--models a,b` | The key may use only these models (others get HTTP 403). |
| `--providers x,y` | Only these providers may serve it, by OpenRouter provider slug. |

Keys work the moment you add them, even while the gateway is running. The default route for keys without one is set with `vela start --route` and `--private`. How each rule is sent to OpenRouter and how budgets are counted: [docs/configuration.md](docs/configuration.md).

## Run it in the background

```bash
vela start --detach   # keeps running after you close the terminal
vela status           # running? is the OpenRouter key accepted? how much credit is used?
vela stop
```

The background gateway writes to `~/.vela/gateway.log`.

## See the market

```bash
vela models                      # the 20 cheapest models by output price
vela models claude --sort price  # search by name
vela models --sort new --limit 10
vela models --sort context --all # include :free, :tee and :batch variants
```

<p align="center"><img src="docs/images/term-models.png" alt="vela models --sort new --limit 10" width="88%"></p>

Prices are OpenRouter's list prices per million tokens, read live each time.

## Usage and logs

Every request becomes one line in `~/.vela/usage.jsonl`: time, key, model, provider, status, tokens, cost and duration. Prompts and answers are never written down.

```bash
vela usage            # last 7 days, by key, by model and by provider
vela usage --days 30
vela usage --json     # the raw rows
```

While `vela start` runs in a terminal it also prints one line per request, with status, model, provider, tokens, cost, time and key.

## Robinhood Chain

The gateway can read Robinhood Chain directly from its public RPC:

```bash
vela chain            # latest block, block time, gas and transaction rate
vela usdg 0x...       # USDG balance of an address, and the total supply
```

<p align="center"><img src="docs/images/term-chain.png" alt="vela chain" width="88%"></p>

## Endpoints

| Method and path | Format |
|---|---|
| `POST /v1/chat/completions` | OpenAI Chat Completions |
| `POST /v1/responses` | OpenAI Responses (used by Codex) |
| `POST /v1/completions` | OpenAI Completions |
| `POST /v1/embeddings` | OpenAI Embeddings |
| `POST /v1/messages` | Anthropic Messages (used by Claude Code) |
| `GET /v1/models` | Model list, filtered to the key's allowlist |
| `GET /health` | Status, no key needed |

The key goes in `Authorization: Bearer vl-...` or `x-api-key: vl-...`. Streaming passes straight through.

| Status | Meaning |
|---|---|
| 401 | Missing or unknown local key |
| 402 | The key reached its daily budget |
| 403 | The key may not use that model |
| 404 | The gateway does not serve that path |
| 500 | No OpenRouter key on the gateway: run `vela login` |
| 502 | OpenRouter could not be reached |

Anything else comes straight from OpenRouter.

## Configuration

| Variable | What it does |
|---|---|
| `OPENROUTER_API_KEY` | Use this key instead of the saved one |
| `VELA_HOME` | Config folder, default `~/.vela` |
| `VELA_KEY` | Local key used by `vela claude` and `vela codex`, default `default` |
| `VELA_UPSTREAM` | Where requests go, default `https://openrouter.ai/api` |
| `VELA_RPC` | Robinhood Chain RPC, default `https://rpc.mainnet.chain.robinhood.com` |

Files, `config.json` fields, routing details and the usage log format: [docs/configuration.md](docs/configuration.md). Every command and flag: [docs/commands.md](docs/commands.md).

## Security and privacy

- Listens on `127.0.0.1` only, unless you pass `--host`, and then it warns you.
- Every request needs a local key; your OpenRouter key never leaves your machine except to OpenRouter.
- `config.json` is written readable only by you.
- The log holds metadata, never prompts or answers.
- No dependencies, no telemetry.

Found a vulnerability? Please report it privately: [SECURITY.md](SECURITY.md).

## Troubleshooting

**`Port 8377 is already in use`**: a gateway is probably running already. Check with `vela status`, stop a background one with `vela stop`, or pick another port with `--port`.

**HTTP 401 `Missing or unknown Vela key`**: the client is not sending a key the gateway knows. Use a key from `vela keys`, not your OpenRouter key.

**HTTP 402 `reached its daily budget`**: the key spent its budget for today (UTC). Raise it with a new key, or wait for midnight UTC.

**`OpenRouter did not accept that key`**: check the key at [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys) and that your account has credit.

**`claude is not installed or not on your PATH`** (or `codex`): install the tool first, then run `vela claude` again.

**`vela: command not found` after `npm install -g`**: npm's global folder is not on your PATH. `npm prefix -g` shows where it is; or run `node vela.mjs` from the folder.

## FAQ

**Does it cost anything?** The gateway is free. Your OpenRouter credit pays for each request at OpenRouter's prices.

**Is this a hosted service?** No. It runs on your computer and talks to OpenRouter directly. There is no Vela server in between.

**Can several computers share one gateway?** Yes, with `--host 0.0.0.0` on a trusted network. Give each person their own key and budget.

**Why OpenRouter?** One account reaches hundreds of models across dozens of providers, with provider routing the gateway can steer.

**Where is the Vela network?** The gateway is the part of Vela you run yourself. Agents, the network, model prices and the quantum wallet scanner live in the Vela hub.

## Development

```bash
git clone https://github.com/velahub-xyz/vela-gateway
cd vela-gateway
npm test
```

The tests start the real gateway against a stand-in for OpenRouter, with no network and no key. CI runs them on Linux and Windows with Node.js 18, 22 and 24. See [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE) © 2026 Vela. Based on [Sporelink Gateway](https://github.com/usesporelink/gateway) 1.1.0, © 2026 Sporelink, under the MIT license.

Vela is independent and is not affiliated with or endorsed by OpenRouter, Anthropic, OpenAI, Google, Robinhood or any model provider. Their names and logos belong to their owners and are used only to say what the gateway works with.
