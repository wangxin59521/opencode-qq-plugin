# 贡献指南 / Contributing

感谢愿意改进 OpenCode QQ 桥接！

## 开发流程

1. Fork 本仓库并新建分支：`git checkout -b feat/your-feature`
2. 修改代码后运行离线测试：

   ```powershell
   npm test
   ```

3. 如果改动了真实产出的消息格式或行为，请同步更新 `README.md` / `README.en.md` / `CHANGELOG.md`
4. 提交 PR 前确认：
   - 没有把 `config.json`、`logs/`、AppSecret、openid 或个人路径带入提交
   - 说明修改内容、验证方式和受影响平台
   - 不引入运行时 npm 依赖（本项目管理原则是零依赖）

## 本地联调建议

- 自检：`npm run selftest`（只测本机 OpenCode 连通，不连 QQ）
- 单元测试：`npm test`（全部 mock，不需要 QQ / OpenCode）
- 安全提示：调试 QQ 通道请使用自己的机器人，不要共享 AppSecret；同一套凭证不要同时在多处运行

## 提交 Issue

请使用仓库的 Issue 模板，并提供：

- 操作系统与 Node.js 版本
- OpenCode 版本（`opencode-cli service status` 或桌面端关于页）
- 使用的通道（`qqbot` / `onebot`）
- 脱敏后的 `logs\bridge.log` 相关片段（**不要贴 AppSecret、openid 或完整 config.json**）
- 复现步骤与期望行为

## English

1. Fork, create a branch, make changes, and run `npm test`
2. Keep runtime dependencies at zero
3. Never include `config.json`, logs, AppSecret, openid, or personal paths
4. Update docs/changelog when behavior or output changes
5. Open a PR describing changes, verification steps, and affected platforms
