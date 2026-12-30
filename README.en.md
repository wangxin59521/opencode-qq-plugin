<div align="center">

# OpenCode QQ Bridge

**Monitor and control your local OpenCode from mobile QQ**

[![GitHub stars](https://img.shields.io/github/stars/wangxin59521/opencode-qq-plugin?style=flat-square&logo=github&label=stars)](https://github.com/wangxin59521/opencode-qq-plugin/stargazers)
[![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Platform](https://img.shields.io/badge/Windows-10%2F11-0078D6?style=flat-square&logo=windows&logoColor=white)](#requirements)
[![OpenCode](https://img.shields.io/badge/OpenCode-2.2.5%2B-111827?style=flat-square)](https://opencode.ai/)

[中文](README.md) | **English**

<img src="assets/social-preview.png" alt="OpenCode QQ Bridge" width="100%" />

</div>

Bridge your local **OpenCode** to **QQ**: task progress, failures, permission prompts, and agent forms are pushed to QQ in real time. Reply from your phone to approve actions, answer questions, switch sessions, inspect diffs/logs, and receive generated files or screenshots.

> **Standalone bridge, not an OpenCode plugin-API plugin.** It talks to OpenCode's local HTTP API and SSE event stream on loopback, and connects outbound to the official QQ Bot gateway. No public tunnel or exposed local port is needed.

```
Mobile QQ  ⇄  Tencent QQ Bot gateway  ⇄  opencode-qq-plugin  ⇄  local OpenCode (127.0.0.1:28894)
```

> [!TIP]
> Quick start: `git clone` → `npm run setup` → `npm start` (see below).

## Preview

<p align="center">
  <img src="assets/demo-preview.png" alt="Illustrative workflow: receiving OpenCode notifications and approving permissions in QQ" width="88%" />
</p>

> The image above is an illustrative mockup. Real-world screenshots are welcome via issues/PRs.

## Features

- **Live notifications**: execution started / succeeded / failed / interrupted / idle / tool failed
- **Blocking prompts in QQ**: permission requests and agent forms, reply directly with `/ok`, `/no`, answers, etc.
- **Auto-follow active session**: every notification switches the bound session and tells you "reply directly here", so replies do not land in the wrong session. Unbound plain text auto-binds to the running (or most recently updated) session.
- **Remote commands**: `/list`, `/use`, `/status`, `/say`, `/stop`, `/diff`, `/send`, `/log`, `/new`, `/usage`, `/ping`, `/pending`, `/form`, `/cancel`
- **File & screenshot return**: only when you explicitly ask ("send it to me"); supports generated documents/images and tool screenshots, with content-hash deduplication and persistent state across restarts
- **Long messages**: replies over `qqbot.fileThreshold` are truncated in chat plus a complete styled HTML attachment (Markdown rendered, expandable raw source, copy-all button)
- **Private by default**: loopback-only access to OpenCode, allowlists for openids/QQ users, secrets never in git
- **Windows auto-start**: watchdog scheduled task starts the bridge when OpenCode is running and restarts it if it dies

## Channels

| Channel | Description | Recommendation |
|---|---|---|
| `qqbot` | Official Tencent QQ Bot API (create a bot at <https://q.qq.com/>) | Recommended |
| `onebot` | OneBot 11 / NapCat compatible WebSocket (legacy) | For legacy setups |

## Requirements

- **Node.js 22+** (zero npm dependencies)
- **OpenCode Desktop or CLI** running locally (the bridge auto-detects its URL/password when possible)
- Windows 10/11 for the provided scripts and scheduled task; Linux/macOS can run `node src/index.js` manually with configured OpenCode URL/password

## Quick start (official QQ Bot, recommended)

### 1. Clone and configure

```powershell
git clone https://github.com/wangxin59521/opencode-qq-plugin.git
cd opencode-qq-plugin
npm run setup
```

The wizard asks for `channel` (`qqbot`), **AppID**, **AppSecret**, optional allowed openids, and whether to enable Markdown / HTML attachments. You can leave the openid allowlist empty at first: message the bot once and it replies with your openid, then fill it in (or rerun `npm run setup`).

Manual alternative: copy `config.example.json` to `config.json` and edit it. `config.json` is ignored by git — **never commit it**, it contains your AppSecret and openid.

### 2. Create a QQ bot

1. Open <https://q.qq.com/>, scan with mobile QQ to log in
2. Create a bot (name/avatar)
3. Copy **AppID** and **AppSecret** (the secret is shown once)

### 3. Self-test and start

```powershell
npm run selftest   # check connectivity to local OpenCode only, does not connect to QQ
npm start          # run in foreground (Ctrl+C to stop)
```

Or double-click `start.cmd` on Windows (logs go to `logs\bridge.log`).

### 4. Verify in QQ

1. Search for your bot in QQ and send "你好" in a private chat
2. If `allowOpenids` is empty, copy the returned openid into `config.json`
3. Restart the bridge and send `/list` or `/ping` to the bot

### 5. Auto-start on login (Windows, optional)

```powershell
npm run install-watchdog
```

Registers scheduled task `opencode-qq-watchdog` (starts at logon, restarts on failure up to 3 times). While OpenCode is running, if the bridge is not running it is started automatically; a single-instance lock on `127.0.0.1:39124` prevents duplicates.

```powershell
Get-ScheduledTask -TaskName opencode-qq-watchdog | Select TaskName,State
Get-Content .\logs\watchdog.log -Tail 10
npm run uninstall-watchdog   # remove the task
```

## Commands in QQ

| Command | Description |
|---|---|
| `/help` | Show command help |
| `/list` | 12 most recent sessions (● running, `*` bound) |
| `/use [index\|ID\|title keyword]` | Bind a session; without arguments binds the running / most recently updated session; keyword search does not require `/list` |
| `/cur` | Show bound session |
| `/status` | Session state, model, tokens, directory |
| `/say <text>` | Send a prompt to the bound session (plain text also works when `plainTextAsPrompt` is true) |
| `/stop` | Interrupt the current execution |
| `/ok` `/always` `/no` | Approve once / always / reject permission requests |
| `/pending` | List pending permissions / forms |
| `/form` | Re-send the current pending form question |
| `/cancel` | Cancel the current form |
| `/diff` | Show changed files of the bound session |
| `/send [keyword\|extension]` | Immediately send generated files from the bound session, e.g. `/send demo`, `/send html`, `/send` |
| `/log [n]` | Show the last n messages |
| `/new [directory]` | Create and bind a new session |
| `/usage` | Show usage limits |
| `/ping` | Check OpenCode connectivity |

### Auto session switching

- Any notification from OpenCode (started / succeeded / failed / interrupted / idle / tool failed / form / permission / startup resync) switches the bound session to its source session.
- When a switch happens, the message ends with `📌 已自动切换到该会话，直接回复即可`. No repeated notice for the same session.
- Replying to that message with text, `/ok`, `/form`, etc. targets the new session.
- When unbound or the bound session no longer exists, plain text auto-binds to the running session or the most recently updated top-level session and tells you which one.

## Automatic notifications

| Event | QQ message |
|---|---|
| `session.execution.started` | ▶️ Execution started |
| `session.execution.succeeded` | ✅ Completed + last assistant answer (full text in HTML attachment when enabled; otherwise truncated to `notify.maxChars`) |
| `session.execution.failed` | ❌ Failed + reason |
| `session.execution.interrupted` | ⏸️ Interrupted |
| `session.idle` | 💤 Idle |
| `permission.asked` | 🔐 Permission request (action/resources), reply `/ok` |
| `form.created` | ❓ Agent question (form), reply option number or text |
| `session.tool.failed` | ⚠️ Tool failed (disabled by default; enable `notify.toolFailed`) |

Subagent notifications are suppressed by default (`notify.subagents: true` to enable). Pending forms/permissions are re-pushed on startup/reconnect (`resync`).

## File return

Default `notify.files: "request"`: files are sent **only when you explicitly ask** in QQ ("发给我", "send me the file", etc.) after execution. Each new prompt re-evaluates this; negative sentences do not trigger it.

- **Ask after a task has finished**: sending "把 demo 文件发给我" / "文件通过 QQ 发给我" is handled locally and **never forwarded to the OpenCode model**; it matches by filename keyword and/or extension, lists available files when nothing matches, and allows resending files already sent before
- **Manual command**: `/send demo`, `/send html`, or `/send` at any time
- **Scope**: changed files in session `diff` matching `notify.fileExtensions`, files written by recent `write` / `edit` tools (**works in non-git directories too**), plus tool-generated screenshots (image data URIs or absolute image paths in tool output/metadata; `read` tool images are ignored; old images merely listed in tool output and modified more than 30 minutes ago are also ignored)
  - Default extensions: `.html .pdf .docx .ppt .pptx .png .jpg .jpeg .gif .webp .bmp`
- **Transport**: images use image messages (QQBot `file_type=1`, OneBot `image` segment); other files use file upload (QQBot `file_type=4`, OneBot `upload_private_file`), with image fallback to file
- **Deduplication**: mtime+size for files, content hash for images, persisted in `logs/files-state.json` so restarts don't resend
- **Size limit**: single files over `notify.fileMaxBytes` (default 4MB, QQ upload limit) are reported once per version and not sent
- **Per-run count limit**: at most `notify.fileMaxCount` files per execution (default 6, `0` = unlimited); overflow files are listed by name and sent on the next successful run
- Set `notify.files: true` to always send, or `false` to disable

## Long messages

When a message exceeds `qqbot.fileThreshold` (default 1200 chars):

- QQ gets the first 1200 chars plus "…（共 N 字，完整内容见附件）"
- The complete text is sent as `opencode-<timestamp>.html` with Markdown rendering (headings, lists, tables, code blocks, quotes, links), light/dark styling, raw Markdown view, and copy-all button
- Set `qqbot.htmlFile: false` to disable and fall back to truncation

## Configuration

See [`config.example.json`](config.example.json) for all defaults.

### Top-level

| Key | Default | Description |
|---|---|---|
| `channel` | `"qqbot"` | `qqbot` or `onebot` |
| `plainTextAsPrompt` | `true` | Treat plain text as `/say` |
| `allowUsers` | `[]` | Allowed QQ user IDs (OneBot) |
| `allowGroups` | `[]` | Allowed QQ group IDs (OneBot) |

### `opencode`

| Key | Default | Description |
|---|---|---|
| `baseUrl` | auto-detect | OpenCode server URL, e.g. `http://127.0.0.1:28894` |
| `cliPath` | auto-detect | Path to `opencode-cli` executable if not found |
| `username` | `"opencode"` | Basic auth username |
| `password` | auto-detect | OpenCode password (desktop rotates it; bridge re-reads on startup) |

### `qqbot`

| Key | Default | Description |
|---|---|---|
| `appId` | `""` | QQ Open Platform AppID |
| `clientSecret` | `""` | QQ Open Platform AppSecret (**secret**) |
| `allowOpenids` | `[]` | Allowed openids (per-bot user identifiers, not QQ numbers) |
| `apiBase` | official endpoint | Override API base (e.g. local mock) |
| `markdown` | `true` | Use Markdown messages; falls back to plain text |
| `htmlFile` | `true` | Send long messages as HTML attachment |
| `fileThreshold` | `1200` | Character threshold for attachment mode |

### `onebot`

| Key | Default | Description |
|---|---|---|
| `url` | `ws://127.0.0.1:3001` | OneBot 11 forward WebSocket URL |
| `accessToken` | `""` | OneBot access token |

### `notify`

| Key | Default | Description |
|---|---|---|
| `maxChars` | `1200` | Max answer length in completed notification when HTML attachment is off / non-QQBot |
| `started` / `success` / `failed` / `permission` | `true` | Notification toggles |
| `toolFailed` | `false` | Notify on tool failures |
| `subagents` | `false` | Forward subagent notifications |
| `files` | `"request"` | `"request"` / `true` / `false` |
| `fileExtensions` | see example | Allowed extensions for file return |
| `fileMaxBytes` | `4194304` | Max size per returned file |
| `fileMaxCount` | `6` | Max files sent per run (`0` = unlimited; overflow is retried on the next run) |

### Environment overrides

`OCQ_CHANNEL`, `OCQ_OPENCODE_URL`, `OCQ_OPENCODE_PASSWORD`, `QQBOT_APP_ID`, `QQBOT_CLIENT_SECRET`, `OCQ_ALLOW_OPENIDS`, `OCQ_QQBOT_API_BASE`, `OCQ_QQBOT_MARKDOWN`, `OCQ_QQBOT_HTML`, `OCQ_QQBOT_FILE_THRESHOLD`, `OCQ_ONEBOT_URL`, `OCQ_ONEBOT_TOKEN`, `OCQ_ALLOW_USERS`, `OCQ_LOCK_PORT` (see Chinese README for details).

## Development

```powershell
npm start            # start bridge
npm run selftest     # check local OpenCode connectivity only
npm run setup        # interactive config wizard
npm test             # offline unit tests (no QQ or OpenCode needed)
```

## Compatibility & known limitations

| Environment | Version | Status |
|---|---|---|
| Windows 11 | 10.0.x | ✅ Primary supported/tested platform |
| Node.js | 22+ / 24 | ✅ Verified, zero dependencies |
| OpenCode Desktop | 2.2.5 | ✅ Verified (endpoint auto-detected) |
| QQ Official Bot API | `qqbot` channel | ✅ Recommended |
| OneBot 11 / NapCat | `onebot` channel | ⚠️ Legacy upstream unmaintained |
| Linux / macOS | Node.js 22+ | ⚠️ Manual `opencode.baseUrl/password` config; watchdog scripts are Windows-only |

- Active message quota for QQ bots: 20/min and 1000/day per user; failures may mean quota exceeded or "allow proactive messages" disabled in the bot profile.
- QQ file upload limit is 4MB; larger files are reported in chat and skipped.
- Standalone bridge, not an official OpenCode plugin; OpenCode API changes may require updates.
- Do not run multiple bridges with the same AppID/AppSecret at the same time.

## Troubleshooting

| Symptom | What to check |
|---|---|
| `获取 access_token 失败` | Wrong AppID/AppSecret, or bot not enabled on q.qq.com |
| Push not received / `40034100` | Proactive message quota or disabled in bot profile |
| Task stuck, no QQ activity | Send `/pending`; pending form or permission blocks execution (`/form`, `/ok`) |
| Reply went to wrong session | Notifications auto-switch sessions; verify with `/cur` or `/use <keyword>` |
| Long message truncated | Check for `⚠️ 完整内容附件发送失败`; attachment limit is 4MB |
| Allowlist prompt loops | Fill the returned openid into `qqbot.allowOpenids` |
| Bridge disappears | Run `npm run install-watchdog`; check `logs\watchdog.log` and task state |

## Security

- OpenCode access uses loopback only; no public tunnel.
- `allowOpenids` / `allowUsers` are access-control allowlists — keep only your own IDs.
- `config.json` contains the AppSecret and your openid; it is git-ignored. Never commit it.
- If the AppSecret leaks, reset it at <https://q.qq.com/>.
- High-risk actions (delete session, arbitrary shell) are not exposed; permission approvals still require manual confirmation in QQ.

## Contributing

Issues and PRs are welcome. Fork, create a branch, run `npm test`, and make sure no local config/logs/secrets are included before opening a PR. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Support the author

If this project helps you, feel free to buy the author a coffee ☕

<img src="assets/donation.jpg" alt="WeChat donation QR code" width="240" />

## License

[MIT](LICENSE)
