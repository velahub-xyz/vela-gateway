#!/usr/bin/env sh
# Claude Code through the gateway. The short way:
#   vela claude --model anthropic/claude-sonnet-5.5
# The long way, with a key of your own (vela keys add coding):
export ANTHROPIC_BASE_URL=http://127.0.0.1:8377
export ANTHROPIC_AUTH_TOKEN="$VELA_API_KEY"
export ANTHROPIC_API_KEY=""
exec claude --model anthropic/claude-sonnet-5.5 "$@"
