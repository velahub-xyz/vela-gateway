# Use it with your tools

Anything that speaks the OpenAI or Anthropic API can use the gateway. Give each tool its own key so it gets its own budget and its own lines in the usage log:

```bash
vela keys add coding --budget 5
vela keys add my-app --route price
export VELA_API_KEY=vl-...     # the key that keys add printed
```

| Format | Base URL | Key goes in |
|---|---|---|
| OpenAI format | `http://127.0.0.1:8377/v1` | `Authorization: Bearer vl-...` |
| Anthropic format | `http://127.0.0.1:8377` | `x-api-key: vl-...` or `Authorization: Bearer vl-...` |

Model names are OpenRouter model IDs, such as `anthropic/claude-sonnet-5.5`, `openai/gpt-6.2-sol`, `deepseek/deepseek-v4.1-flash` or `z-ai/glm-5.3`. Find more with `vela models`.

Every example below is also a file in [`examples/`](../examples).

- [Claude Code](#claude-code)
- [OpenAI Codex CLI](#openai-codex-cli)
- [OpenCode](#opencode)
- [OpenAI SDK, Python and Node.js](#openai-sdk)
- [Anthropic SDK](#anthropic-sdk)
- [Vercel AI SDK](#vercel-ai-sdk)
- [LangChain](#langchain)
- [curl](#curl)

## Claude Code

```bash
vela claude --model anthropic/claude-sonnet-5.5
```

That starts the gateway if it is not running and launches Claude Code with its environment pointed at it. To do it yourself:

```bash
export ANTHROPIC_BASE_URL=http://127.0.0.1:8377
export ANTHROPIC_AUTH_TOKEN=vl-...
export ANTHROPIC_API_KEY=""
claude --model anthropic/claude-sonnet-5.5
```

Claude Code sends Anthropic Messages requests; the gateway forwards them to OpenRouter's Anthropic-compatible endpoint.

## OpenAI Codex CLI

```bash
vela codex -m openai/gpt-6.2-sol
```

Or add the gateway as a provider once, in `~/.codex/config.toml` ([codex-config.toml](../examples/codex-config.toml)):

```toml
model = "openai/gpt-6.2-sol"
model_provider = "vela"

[model_providers.vela]
name = "Vela"
base_url = "http://127.0.0.1:8377/v1"
env_key = "VELA_API_KEY"
wire_api = "responses"
```

Codex uses the Responses API; the gateway forwards `/v1/responses` as is.

## OpenCode

Add the gateway as an OpenAI-compatible provider in `opencode.json` ([opencode.json](../examples/opencode.json)), then pick a model with `/models`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "provider": {
    "vela": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "Vela Gateway",
      "options": {
        "baseURL": "http://127.0.0.1:8377/v1",
        "apiKey": "{env:VELA_API_KEY}"
      },
      "models": {
        "deepseek/deepseek-v4.1-flash": {},
        "z-ai/glm-5.3": {},
        "moonshotai/kimi-k3.1-pro": {}
      }
    }
  }
}
```

## OpenAI SDK

Python ([openai-python.py](../examples/openai-python.py)):

```python
import os
from openai import OpenAI

client = OpenAI(base_url="http://127.0.0.1:8377/v1", api_key=os.environ["VELA_API_KEY"])
reply = client.chat.completions.create(
    model="deepseek/deepseek-v4.1-flash",
    messages=[{"role": "user", "content": "Hello"}],
)
print(reply.choices[0].message.content)
```

Node.js ([openai-node.mjs](../examples/openai-node.mjs)):

```js
import OpenAI from 'openai';

const client = new OpenAI({ baseURL: 'http://127.0.0.1:8377/v1', apiKey: process.env.VELA_API_KEY });
const reply = await client.chat.completions.create({
  model: 'deepseek/deepseek-v4.1-flash',
  messages: [{ role: 'user', content: 'Hello' }],
});
console.log(reply.choices[0].message.content);
```

Streaming (`stream: True` / `stream: true`) passes straight through.

## Anthropic SDK

([anthropic-python.py](../examples/anthropic-python.py))

```python
import os
import anthropic

client = anthropic.Anthropic(base_url="http://127.0.0.1:8377", api_key=os.environ["VELA_API_KEY"])
message = client.messages.create(
    model="anthropic/claude-haiku-5.5",
    max_tokens=300,
    messages=[{"role": "user", "content": "Hello"}],
)
print(message.content[0].text)
```

## Vercel AI SDK

```bash
npm i ai @ai-sdk/openai-compatible
```

([vercel-ai-sdk.mjs](../examples/vercel-ai-sdk.mjs))

```js
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { generateText } from 'ai';

const vela = createOpenAICompatible({
  name: 'vela',
  baseURL: 'http://127.0.0.1:8377/v1',
  apiKey: process.env.VELA_API_KEY,
});
const { text } = await generateText({ model: vela('deepseek/deepseek-v4.1-flash'), prompt: 'Hello' });
console.log(text);
```

## LangChain

```bash
pip install langchain-openai
```

([langchain.py](../examples/langchain.py))

```python
import os
from langchain_openai import ChatOpenAI

llm = ChatOpenAI(base_url="http://127.0.0.1:8377/v1", api_key=os.environ["VELA_API_KEY"], model="z-ai/glm-5.3")
print(llm.invoke("Hello from LangChain").content)
```

Works in chains, LCEL and LangGraph agents.

## curl

([curl.sh](../examples/curl.sh))

```bash
curl http://127.0.0.1:8377/v1/chat/completions \
  -H "Authorization: Bearer $VELA_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"deepseek/deepseek-v4.1-flash","messages":[{"role":"user","content":"Hello"}]}'

curl http://127.0.0.1:8377/v1/messages \
  -H "x-api-key: $VELA_API_KEY" \
  -H "anthropic-version: 2023-06-01" \
  -H "Content-Type: application/json" \
  -d '{"model":"anthropic/claude-haiku-5.5","max_tokens":200,"messages":[{"role":"user","content":"Hello"}]}'
```
