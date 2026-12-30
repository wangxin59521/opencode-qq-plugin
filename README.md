<div align="center">

# OpenCode QQ 桥接

**用手机 QQ 远程监控和控制本机 OpenCode**

[![GitHub stars](https://img.shields.io/github/stars/wangxin59521/opencode-qq-plugin?style=flat-square&logo=github&label=stars)](https://github.com/wangxin59521/opencode-qq-plugin/stargazers)
[![GitHub issues](https://img.shields.io/github/issues/wangxin59521/opencode-qq-plugin?style=flat-square&logo=github)](https://github.com/wangxin59521/opencode-qq-plugin/issues)
[![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Platform](https://img.shields.io/badge/Windows-10%2F11-0078D6?style=flat-square&logo=windows&logoColor=white)](#环境要求)
[![OpenCode](https://img.shields.io/badge/OpenCode-2.2.5%2B-111827?style=flat-square)](https://opencode.ai/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?style=flat-square)](CONTRIBUTING.md)

**中文** | [English](README.en.md)

<img src="assets/social-preview.png" alt="OpenCode QQ Bridge: 把本机 OpenCode 接到 QQ，手机远程监控与控制" width="100%" />

</div>

把本机 **OpenCode** 接到 **QQ**：任务开始 / 完成 / 失败 / 授权请求 / Agent 提问都会实时推到 QQ，也可以直接在手机 QQ 里发送指令、切换会话、回复问题、查看改动和接收文件。

> **这是一个独立的 QQ 桥接程序**（不是 OpenCode 内部插件 API 插件），通过本机 OpenCode HTTP API 和事件流工作，只连回环地址和 QQ 官方机器人网关，**不经过公网隧道，也不暴露你的电脑端口**。

```
手机 QQ  ⇄  腾讯网关  ⇄  opencode-qq-plugin  ⇄  本机 OpenCode (127.0.0.1:28894)
```

> [!TIP]
> 想快速跑通：跳转到 [快速开始](#快速开始官方-qq-bot推荐)，`git clone` → `npm run setup` → `npm start` 三步即可。

## 界面预览

<p align="center">
  <img src="assets/demo-preview.png" alt="手机 QQ 里收到 OpenCode 推送并审批权限的示意流程" width="88%" />
</p>

> 上图为功能示意图（Mockup）。欢迎通过 Issue 提交你的真实使用截图，被采纳后会展示在 README 中。

## 为什么做这个项目

- **不错过阻塞项**：写代码时离开电脑，OpenCode 卡在权限确认或 Agent 提问上，QQ 第一时间提醒你
- **手机上继续推进**：远程发指令、中断任务、查看回答和改动，不用守在电脑前
- **文件直接拿**：需要时把生成的文档、图片、工具截图一键发到 QQ
- **安全可控**：只连本机回环地址 + 腾讯官方 QQ Bot API，不自建公网转发
- **零依赖易部署**：Node.js 22+ 直接运行；Windows 登录自动启动，桥接退出自动拉起

## 目录

- [功能](#功能) · [通道](#通道) · [环境要求](#环境要求)
- [快速开始（官方 QQ Bot，推荐）](#快速开始官方-qq-bot推荐)
- [QQ 指令](#qq-指令) · [自动推送](#自动推送) · [文件回传](#文件回传) · [超长消息](#超长消息)
- [配置说明](#配置说明) · [运行与开发](#运行与开发) · [排障](#排障)
- [兼容性与已知限制](#兼容性与已知限制) · [安全说明](#安全说明) · [目录结构](#目录结构) · [贡献](#贡献) · [支持作者](#支持作者)

---

## 功能

- **实时推送**：任务开始 / 完成 / 失败 / 中断 / 空闲 / 工具失败
- **阻塞提醒**：需要授权、Agent 提问（表单）直接推到 QQ，可在 QQ 里回复处理
- **自动跟随会话**：任何通知自动把当前会话切到来源会话，并提示「直接回复即可」，不必每次 `/list` + `/use`
- **远程操作**：列会话、绑定会话、发指令、中断、批权限、看 diff、看日志、额度用量
- **文件回传**：你在 QQ 里说「把文件/截图发给我」时，自动把生成的文档、图片、工具截图发回 QQ（默认只在索要时发送）
- **超长消息处理**：超过阈值的内容自动截断正文 + 生成带样式的 HTML 附件（Markdown 渲染排版，可展开看原文、一键复制）
- **免公网**：只连接本机回环地址；QQ 通道由机器人主动外连腾讯网关
- **常驻守护**：Windows 计划任务在登录时启动 watchdog，OpenCode 运行时自动拉起/重启桥接

## 通道

| 通道 | 说明 | 推荐度 |
|---|---|---|
| `qqbot` | 腾讯官方 QQ Bot API（q.qq.com 创建机器人，扫码登录即可；开放平台个人可创建多个） | 推荐 |
| `onebot` | OneBot 11 / NapCat 兼容通道（遗留，需自备 OneBot 实现） | 兼容旧环境 |

## 环境要求

- **Node.js 22+**（无第三方 npm 依赖）
- **OpenCode 桌面版或 CLI**（本机已运行，桥接自动探测服务地址和访问密码）
- Windows 10/11（脚本和计划任务按 Windows 编写；Linux/macOS 可手动配置并运行 `node src/index.js`，需要已有可用 OpenCode 服务和密码）

---

## 快速开始（官方 QQ Bot，推荐）

> **30 秒版**：
>
> ```powershell
> git clone https://github.com/wangxin59521/opencode-qq-plugin.git
> cd opencode-qq-plugin
> npm run setup   # 填 AppID / AppSecret
> npm start       # 或 npm run install-watchdog 常驻
> ```
>
> 详细步骤见下方。

### 1. 克隆并配置

```powershell
git clone https://github.com/wangxin59521/opencode-qq-plugin.git
cd opencode-qq-plugin
npm run setup
```

按向导填写：

1. `channel` 选 `qqbot`
2. 填 QQ 开放平台的 **AppID / AppSecret**
3. `allowOpenids` 可先留空：第一次私聊机器人后，它会回复你的 openid，再填进 `config.json`（或重新运行 `npm run setup`）

也可以直接复制示例配置手动编辑：

```powershell
Copy-Item config.example.json config.json
notepad config.json
```

配置向导生成的 `config.json` 已加入 `.gitignore`，**不要提交到 GitHub**。

### 2. 创建机器人

1. 打开 <https://q.qq.com/>，用手机 QQ 扫码登录（个人 QQ 也能创建，最多 5 个）
2. 创建机器人，填写名称 / 头像
3. 在机器人详情里获取 **AppID** 和 **AppSecret**（Secret 只显示一次，注意保存）

### 3. 自检并启动

```powershell
# 检查能否连上本机 OpenCode（不连接 QQ）
npm run selftest

# 启动桥接（前台运行，Ctrl+C 退出）
npm start
```

或者双击 `start.cmd`（日志写到 `logs\bridge.log`）。

### 4. 绑定自己并验证

1. 在 QQ 里搜索你的机器人并私聊发一句「你好」
2. 若 `allowOpenids` 为空，桥接会回复你的 openid；把它填入 `config.json`
3. 重启桥接，再给机器人发 `/list` 或 `/ping` 验证

### 5. 登录自动启动（可选，Windows）

```powershell
npm run install-watchdog
```

安装后会注册计划任务 `opencode-qq-watchdog`（登录时启动；失败自动重启 3 次）。OpenCode 运行时，如果桥接不在会自动拉起；桥接进程通过 `127.0.0.1:39124` 单实例锁防止重复启动。

```powershell
Get-ScheduledTask -TaskName opencode-qq-watchdog | Select TaskName,State
Get-Content .\logs\watchdog.log -Tail 10

# 卸载
npm run uninstall-watchdog
```

> 只想手动运行：`npm start` 即可；已有一份在跑时第二个实例会直接退出。

---

## QQ 指令

| 指令 | 作用 |
|---|---|
| `/help` | 查看指令列表 |
| `/list` | 最近 12 个会话，● 表示运行中，`*` 表示已绑定 |
| `/use [序号\|ID\|标题关键词]` | 绑定会话；不带参数自动绑定最近的活跃/最近更新会话；关键词匹配无需先 `/list` |
| `/cur` | 当前绑定的会话 |
| `/status` | 状态、模型、Token、目录 |
| `/say <内容>` | 向当前会话发消息（也可直接发普通文本） |
| 直接发文本 | 等同 `/say`（`plainTextAsPrompt: false` 可关） |
| `/stop` | 中断当前执行 |
| `/ok` / `/always` / `/no` | 允许一次 / 永久允许 / 拒绝权限请求 |
| `/pending` | 待授权 / 待回答列表 |
| `/form` | 重发当前待回答的问题 |
| `/cancel` | 取消当前待回答的问题 |
| `/diff` | 当前会话改动文件 |
| `/send [关键词\|扩展名]` | 立即发送当前会话生成的文件；例如 `/send demo`、`/send html`、`/send` |
| `/log [n]` | 最近 n 条消息 |
| `/new [目录]` | 新建并绑定会话 |
| `/usage` | 额度用量 |
| `/ping` | 检查 OpenCode 连通性 |

### 自动切换会话

- 任何来自 OpenCode 的推送（开始 / 完成 / 失败 / 中断 / 空闲 / 工具失败 / 表单 / 授权 / 启动补推）都会把当前绑定切到对应会话。
- 发生切换时消息末尾会带：`📌 已自动切换到该会话，直接回复即可`。同一会话重复通知不会重复提示。
- 因此推送后直接回复文本、`/ok`、`/form` 等都会落到刚推送的会话。
- 未绑定或绑定的会话失效时，直接发普通文本会自动选「正在运行的会话，否则最近更新的会话」（排除子代理会话），并在回复里告诉你绑定了哪个。

## 自动推送

| 事件 | QQ 消息 |
|---|---|
| `session.execution.started` | ▶️ 开始执行 |
| `session.execution.succeeded` | ✅ 执行完成 + 最后一段回答（QQ 且开启 HTML 附件时全文进附件；其他情况截断 `notify.maxChars`） |
| `session.execution.failed` | ❌ 执行失败 + 原因 |
| `session.execution.interrupted` | ⏸️ 已中断 |
| `session.idle` | 💤 已空闲 |
| `permission.asked` | 🔐 需要授权 + 动作/资源，直接回 `/ok` |
| `form.created` | ❓ Agent 提问（表单），回数字选项或直接回文字 |
| `session.tool.failed` | ⚠️ 工具失败（默认关，`notify.toolFailed: true` 打开） |

> 表单和授权是阻塞项：Agent 在等你回答，不处理任务会停住。桥接启动 / 重连时会自动补推当前未处理的表单和授权（`resync`）。
>
> 子代理（subagent）通知默认不推送，避免刷屏：`notify.subagents: true` 可打开。

## 文件回传

默认 `notify.files: "request"`：**只有你在 QQ 里明确说「发给 / 发给我 / 发过来 / 截图发给我」这类话时**，执行完成后才会把文件发回 QQ。每条新指令重新判定；否定句（「不要发给我」）不触发。

- **任务完成后单独索要**：直接发「把 demo 文件发给我」「文件通过 QQ 发给我」时，桥接会在本地直接匹配并发送文件，**不会转发给 OpenCode 模型**（支持按文件名关键词和扩展名过滤；匹配不到会列出当前可发送文件；明确索要允许重发已发送过的文件）
- **手动指令**：随时可用 `/send demo`、`/send html` 或 `/send`
- **发送范围**：会话 `diff` 中命中 `notify.fileExtensions` 白名单的文件、最近 `write` / `edit` 工具产出的文件（**非 git 目录也能找到**），以及工具产出的截图
  - 默认白名单：`.html .pdf .docx .ppt .pptx .png .jpg .jpeg .gif .webp .bmp`
  - 截图来源：工具输出里的图片 data URI，或文本 / metadata 里的图片绝对路径（临时目录也可以）；`read` 工具只读不产出，不算；工具输出里只是被「列出」的、落盘超过 30 分钟的旧图片也不算
- **发送方式**：图片走图片消息（QQBot `file_type=1`，OneBot `image` 段），其他走文件上传（QQBot `file_type=4`，OneBot `upload_private_file`）；图片上传失败会自动退回文件方式
- **去重**：文档按 `mtime+size`、图片按内容哈希去重，状态保存在 `logs/files-state.json`，桥接重启不会重发
- **大小限制**：单文件超过 `notify.fileMaxBytes`（默认 4MB，QQ 上传上限）只提示不发送（同一版本只提示一次）
- **单次数量限制**：单次执行最多发 `notify.fileMaxCount`（默认 6，设 0 不限）个，超出的只列文件名，下次执行成功会接着补发
- `notify.files: true` 每次执行后都发；`false` 彻底关闭

> 文件消息占用 QQ 主动消息配额（每用户 20 条/分钟、1000 条/天）。

## 超长消息

正文超过 `qqbot.fileThreshold`（默认 1200 字）时：

- QQ 里发送前 1200 字 + 「完整内容见附件」
- 完整全文打包成 `opencode-时间戳.html` 一起发送，支持 Markdown 渲染（标题、列表、表格、代码块、引用、链接）、亮暗色、展开原文、一键复制全文
- 设 `qqbot.htmlFile: false` 可关闭，退回纯文本截断

---

## 配置说明

完整示例见 [`config.example.json`](config.example.json)。

### 顶层

| 键 | 默认值 | 说明 |
|---|---|---|
| `channel` | `"qqbot"` | 消息通道：`qqbot` 或 `onebot` |
| `plainTextAsPrompt` | `true` | 直接发普通文本时当作 `/say` 处理 |
| `allowUsers` | `[]` | OneBot 通道允许的 QQ 号列表 |
| `allowGroups` | `[]` | OneBot 通道允许的群号列表 |

### `opencode`

| 键 | 默认值 | 说明 |
|---|---|---|
| `baseUrl` | 自动探测 | OpenCode 服务地址，如 `http://127.0.0.1:28894` |
| `cliPath` | 自动探测 | `opencode-cli.exe` 路径，找不到时手动填写 |
| `username` | `"opencode"` | Basic Auth 用户名 |
| `password` | 自动探测 | OpenCode 访问密码；桌面端会轮换，桥接启动时自动重新读取 |

### `qqbot`

| 键 | 默认值 | 说明 |
|---|---|---|
| `appId` | `""` | QQ 开放平台 AppID |
| `clientSecret` | `""` | QQ 开放平台 AppSecret（**机密**） |
| `allowOpenids` | `[]` | 允许的 openid 白名单（每个机器人一套，不是 QQ 号） |
| `apiBase` | 官方地址 | 调试用，可指向本地 mock 服务 |
| `markdown` | `true` | 单聊/群聊自定义 Markdown，失败自动退回纯文本 |
| `htmlFile` | `true` | 超长消息转 HTML 附件 |
| `fileThreshold` | `1200` | 超过多少字触发附件 |

### `onebot`

| 键 | 默认值 | 说明 |
|---|---|---|
| `url` | `ws://127.0.0.1:3001` | OneBot 11 正向 WebSocket 地址 |
| `accessToken` | `""` | OneBot access token |

### `notify`

| 键 | 默认值 | 说明 |
|---|---|---|
| `maxChars` | `1200` | 完成推送里最后一段回答的截断长度 |
| `started` | `true` | 推送开始执行 |
| `success` | `true` | 推送执行完成 / 空闲 |
| `failed` | `true` | 推送执行失败 |
| `permission` | `true` | 推送授权请求 |
| `toolFailed` | `false` | 推送工具失败 |
| `subagents` | `false` | 是否推送子代理通知 |
| `files` | `"request"` | 文件回传：`"request"` 索要才发 / `true` 每次都发 / `false` 关闭 |
| `fileExtensions` | 见示例 | 允许回传的文件扩展名（小写，含点） |
| `fileMaxBytes` | `4194304` | 单文件大小上限（默认 4MB） |
| `fileMaxCount` | `6` | 单次执行最多回传几个文件（`0` 表示不限，超出的下次执行补发） |

### 环境变量

所有常用项都可用环境变量覆盖，适合 CI 或无配置文件场景：

| 环境变量 | 覆盖项 |
|---|---|
| `OCQ_CHANNEL` | `channel` |
| `OCQ_OPENCODE_URL` / `OCQ_OPENCODE_PASSWORD` | `opencode.baseUrl` / `opencode.password` |
| `QQBOT_APP_ID` / `QQBOT_CLIENT_SECRET` | `qqbot.appId` / `qqbot.clientSecret` |
| `OCQ_ALLOW_OPENIDS` | `qqbot.allowOpenids`（逗号分隔） |
| `OCQ_QQBOT_API_BASE` | `qqbot.apiBase` |
| `OCQ_QQBOT_MARKDOWN` / `OCQ_QQBOT_HTML` | 设为 `0` 关闭 Markdown / HTML 附件 |
| `OCQ_QQBOT_FILE_THRESHOLD` | `qqbot.fileThreshold` |
| `OCQ_ONEBOT_URL` / `OCQ_ONEBOT_TOKEN` | `onebot.url` / `onebot.accessToken` |
| `OCQ_ALLOW_USERS` | `allowUsers`（逗号分隔 QQ 号） |
| `OCQ_LOCK_PORT` | 单实例锁端口（默认 `39124`） |

---

## 运行与开发

```powershell
npm start            # 启动桥接
npm run selftest     # 只测 OpenCode 连通性，不连 QQ
npm run setup        # 交互式生成 config.json
npm test             # 运行离线单元测试（不需要 QQ / OpenCode）
```

### Windows 计划任务

见上文「登录自动启动」。

### 行为说明

- **单实例**：桥接启动时占用 `127.0.0.1:39124`，第二个实例会直接退出，重复启动不会互相抢网关。
- **事件流**：通过 OpenCode SSE `/api/event` 订阅事件，断线自动指数退避重连。
- **QQBot 鉴权**：AppSecret 换 access_token（有效期 2 小时，自动刷新）；WebSocket 网关自动心跳、断线重连、`RESUME` 恢复会话。
- **主动消息限制**：QQ 官方机器人对每个用户有主动消息频控（20 条/分钟、1000 条/天）；推送失败（如 `40034100`）请检查配额或机器人资料卡是否关闭了「允许主动发送」。
- **桥接不会跟 OpenCode 一起退出**：OpenCode 关了它继续待命，下次打开 OpenCode 就能立刻用。

## 排障

| 现象 | 处理 |
|---|---|
| `获取 access_token 失败` | AppID / AppSecret 错，或机器人在开放平台未启用 |
| `鉴权失效，重新 Identify` 频繁出现 | token 过期（2 小时）会自动刷新；频繁出现说明 Secret 被重置或别处用了同一套凭证 |
| 收不到推送 / `40034100` | 主动消息超出频控，或被用户在资料卡关掉「允许主动发送」 |
| 任务卡住、QQ 没动静 | 发 `/pending`：多半是待回答问题或待授权；`/form` 重发问题，`/ok` 批权限 |
| 回复跑到别的会话 | 推送会自动切换当前会话；可发 `/cur` 确认，`/use <关键词>` 手动切换 |
| 长消息只收到半截 | 看有没有 `⚠️ 完整内容附件发送失败`；附件上限 4MB |
| 白名单提示刷屏 | 把回显的 openid 填进 `qqbot.allowOpenids` 后重启 |
| `无法获取 OpenCode 密码` | 手动填 `opencode.password`，或检查 `opencode-cli service get password` |
| 桌面端重启后失效 | 密码轮换，重启桥接或依赖 watchdog 自动重启即可重新读取 |
| 桥接悄悄没了 | 运行 `npm run install-watchdog`；查看 `logs\watchdog.log` 和计划任务状态 |

## 兼容性与已知限制

### 已验证环境

| 环境 | 版本 | 状态 |
|---|---|---|
| Windows 11 | 10.0.x | ✅ 主要支持与测试平台 |
| Node.js | 22+ / 24 | ✅ 已验证（零第三方依赖） |
| OpenCode Desktop | 2.2.5 | ✅ 已验证（服务端口自动探测） |
| QQ 官方 Bot API | `qqbot` 通道 | ✅ 推荐 |
| OneBot 11 / NapCat | `onebot` 通道 | ⚠️ 兼容旧环境，上游已停止维护 |
| Linux / macOS | Node.js 22+ | ⚠️ 可手动配置 `opencode.baseUrl/password` 运行，计划任务脚本仅 Windows |

### 已知限制

- **主动消息配额**：QQ 官方机器人每用户 20 条/分钟、1000 条/天；推送失败请检查是否被频控或在资料卡关闭「允许主动发送」。
- **附件上限**：QQ 文件上传单文件最大 4MB，超过会在 QQ 里提示而不发送。
- **不是 OpenCode 官方插件**：本项目是独立进程，依赖本机 OpenCode 的 HTTP API 与事件流；OpenCode 大版本升级后如接口变化需要同步适配。
- **同一机器人单实例**：同一套 AppID / AppSecret 同时只能跑一个桥接客户端，否则网关连接会互相挤下线。
- **子代理默认不推送**：避免刷屏，需要时设 `notify.subagents: true`。

## 安全说明

- 桥接访问 OpenCode 只走本机回环地址，不经过公网隧道。
- `qqbot.allowOpenids` / `allowUsers` 是访问控制白名单，请只填自己的 ID。
- **`config.json` 包含机器人 AppSecret 和你的 openid，不要提交到公开仓库**；`.gitignore` 已忽略。
- 如果 AppSecret 泄露，请到 <https://q.qq.com/> 重置。
- 高风险动作（删会话、任意 shell）没有暴露；批权限仍需在 QQ 手动确认。
- 同一套 AppID / AppSecret 不要同时跑在多个桥接实例上，否则会互相踢下线。

## 目录结构

```
src/
  index.js      启动入口 / 单实例锁 / 事件订阅
  config.js     配置读取、自动发现 opencode-cli / 端口 / 密码
  opencode.js   OpenCode HTTP API 客户端 + SSE 事件流（自动重连）
  qqbot.js      官方 QQ Bot API + 网关（token 刷新 / 心跳 / 重连 / 文件图片 / Markdown HTML）
  onebot.js     OneBot 11 客户端（遗留）
  bot.js        指令路由 + 事件推送 + 自动切换会话 + 文件回传
scripts/
  setup.mjs                 配置向导
  install-watchdog.ps1      注册 Windows 计划任务
  uninstall-watchdog.ps1    移除 Windows 计划任务
test/run.mjs    离线单元测试
config.example.json  配置示例
watchdog.ps1    自动拉起 / 重启桥接
start.cmd       Windows 双击启动
```

## 贡献

欢迎提交 Issue 和 PR：

1. Fork 仓库并新建分支
2. 修改后运行 `npm test`
3. 确认删除或脱敏所有本地配置 / 日志，再提交 PR

## 支持作者

如果这个项目对你有帮助，欢迎请作者喝杯咖啡 ☕

<img src="assets/donation.jpg" alt="微信赞赏码" width="260" />

## 许可证

[MIT](LICENSE)
