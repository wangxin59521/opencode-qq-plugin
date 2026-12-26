# Changelog

本项目遵循语义化版本。重大功能与行为变化记录在此处。

## [1.0.1] - 2026-12-26

### 修复

- 单次执行最多回传 `notify.fileMaxCount`（默认 6，0 不限）个文件，超出的只列名字，下次执行成功接着补发
- 工具输出中仅被列出、落盘超过 30 分钟的旧图片不再当作截图发送
- 超过 `notify.fileMaxBytes` 的文件同一版本只提示一次

## [1.0.0] - 2026-12-23

首个公开版本。

### 功能

- 官方 QQ Bot API（`qqbot`）通道与遗留 OneBot 11（`onebot`）通道
- 执行进度、失败、中断、空闲、工具失败通知
- 权限请求与 Agent 表单推送到 QQ，可直接回复 `/ok`、`/always`、`/no` 或表单答案
- 任意通知自动切换当前会话，并在消息中提示「直接回复即可」
- 未绑定或绑定失效时直接发文本，自动选择正在运行或最近更新的会话并提示
- 指令：`/help` `/list` `/use` `/cur` `/status` `/say` `/stop` `/ok` `/always` `/no` `/pending` `/form` `/cancel` `/diff` `/log` `/new` `/usage` `/ping`
- 执行完成且用户明确索要时，回传白名单文件、图片与工具截图（内容哈希去重，重启不重发）
- 超长消息自动截断正文并生成完整 Markdown 排版 HTML 附件（可展开原文、一键复制）
- `config.json` 交互式配置向导（`npm run setup`）
- Windows 计划任务安装/卸载脚本与 watchdog 自动拉起/重启
- 离线单元测试（`npm test`）

### 安全

- 仅访问本机 OpenCode 回环地址，不暴露公网端口
- openid / QQ 号白名单访问控制
- `config.json` 与 `logs/` 默认忽略，不提交到仓库
