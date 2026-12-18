# Contributing

Thanks for helping. Bug reports, fixes and small focused features are all welcome.

## Ground rules

- **One file, no dependencies.** The gateway is `vela.mjs` and runs on a plain Node.js 18 install. Please keep it that way: use what Node ships with.
- **Your machine, your data.** The gateway sends nothing anywhere except the request itself, to OpenRouter. Changes must keep it that way. No telemetry.
- **Small pull requests.** One change per pull request is easier to review and to release.

## Run it from the source

```bash
git clone https://github.com/velahub-xyz/vela-gateway
cd vela-gateway
node vela.mjs help
```

Use a separate config folder while you develop, so your real keys stay out of it:

```bash
export VELA_HOME=$PWD/.vela-dev
```

## Tests

```bash
npm test
```

The tests start the real gateway against a stand-in for OpenRouter on your machine. They need no network and no OpenRouter key, and they run with Node.js 18 or newer; CI runs them on Linux and Windows. Add a test for every behaviour you change.

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Make your change, with a test.
3. Run `npm test` and `node --check vela.mjs`.
4. Add a line under an `Unreleased` heading in `CHANGELOG.md` if users will notice the change.
5. Open the pull request and describe what changes for someone using the gateway.

## Reporting bugs

Open an issue with the bug report form. Include `vela --version`, your operating system, your Node.js version and the command you ran. Never paste your OpenRouter key or a local `vl-` key; remove them from any log you share.

Security problems go through a private report instead: see [SECURITY.md](SECURITY.md).
