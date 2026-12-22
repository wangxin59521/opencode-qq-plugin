# OpenCode QQ Bridge

Bridge your local [OpenCode](https://opencode.ai/) to **QQ**, so you can monitor and control it from your phone.

> This is a standalone bridge (not an OpenCode plugin-API plugin). It talks to OpenCode's local HTTP API on loopback.

Features: task start/finish/failure notifications, permission and form prompts forwarded to QQ with direct replies, auto-switch current session on every notification, generated files/images/screenshots sent back on request, Markdown-rendered HTML attachments for long messages, and a Windows watchdog scheduled task.

See the full documentation (Chinese): [README.md](README.md).

## Quick start

```powershell
git clone https://github.com/wangxin59521/opencode-qq-plugin.git
cd opencode-qq-plugin
npm run setup     # interactive: QQ Bot AppID / AppSecret / allowlist
npm run selftest  # check OpenCode connectivity
npm start         # run the bridge
```

Optional (Windows) auto-start/watchdog:

```powershell
npm run install-watchdog
npm run uninstall-watchdog
```

Requirements: Node.js 22+, OpenCode desktop/CLI running locally. Uses the official QQ Bot API (`qqbot`) by default; the legacy `onebot` channel is also supported.

Configuration: copy `config.example.json` to `config.json` (ignored by git) or use `npm run setup`. Environment variable overrides are documented in `README.md`.

If this project helps you, feel free to buy the author a coffee:

<img src="assets/donation.jpg" alt="WeChat donation QR code" width="240" />

License: MIT
