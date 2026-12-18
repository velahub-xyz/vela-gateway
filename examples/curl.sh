#!/usr/bin/env sh
# Plain HTTP against the gateway, in OpenAI and in Anthropic format.
# export VELA_API_KEY=vl-...   (from: vela keys add my-script)
set -e

curl -s http://127.0.0.1:8377/v1/chat/completions \
  -H "Authorization: Bearer $VELA_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"deepseek/deepseek-v4.1-flash","messages":[{"role":"user","content":"Hello"}]}'
echo

curl -s http://127.0.0.1:8377/v1/messages \
  -H "x-api-key: $VELA_API_KEY" \
  -H "anthropic-version: 2023-06-01" \
  -H "Content-Type: application/json" \
  -d '{"model":"anthropic/claude-haiku-5.5","max_tokens":200,"messages":[{"role":"user","content":"Hello"}]}'
echo
