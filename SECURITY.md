# Security

## Supported versions

| Version | Supported |
|---|---|
| 1.1.x | Yes |
| older | No, please update |

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**. You will get an answer there, and the fix and advisory are published once a release is ready.

Include what you found, how to reproduce it and the version you used. Never include a real OpenRouter key.

## How the gateway protects you

- It listens on `127.0.0.1` only, unless you start it with `--host`. Then it warns that anyone who can reach the machine and holds a key can spend your credit.
- Every request needs a local key (`vl-` and 40 random hex characters). Requests without a known key get HTTP 401.
- Your OpenRouter key is stored in `~/.vela/config.json`, written with mode `600` in a folder with mode `700`, and is only ever sent to OpenRouter.
- The usage log holds request metadata (model, tokens, cost, timing), never prompts or answers.
- It has no dependencies, so there is no third-party package code to trust.

## What it does not protect against

- Software running as your own user can read `~/.vela` and use your keys, like any other file you own.
- A local key works for anyone who has it. Give each tool its own key, set a budget, and remove keys you no longer use with `vela keys rm`.
