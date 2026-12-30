import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Bot } from "../src/bot.js"
import { QQBot } from "../src/qqbot.js"

const checks = []
const check = (name, ok) => checks.push([name, Boolean(ok)])

function makeBot({ oc, qq, cfg, fileStatePath }) {
  const bot = new Bot({ oc, qq, cfg, log: () => {} })
  bot.fileStatePath = fileStatePath
  bot.fileState = new Map()
  return bot
}

function baseCfg(overrides = {}) {
  return {
    channel: "qqbot",
    allowTargets: ["OPENID"],
    notify: {
      maxChars: 1200,
      started: true,
      success: true,
      failed: true,
      permission: true,
      toolFailed: false,
      subagents: false,
      files: "request",
      fileExtensions: [".html", ".pdf", ".docx", ".ppt", ".pptx", ".png", ".jpg"],
      fileMaxBytes: 1000,
      ...overrides,
    },
  }
}

// ---------------------------------------------------------------- auto-switch

{
  const sessions = [
    { id: "ses_active", title: "活跃会话", location: { directory: "C:/proj/a" }, time: { updated: 100 } },
    { id: "ses_recent", title: "最近会话", location: { directory: "C:/proj/b" }, time: { updated: 300 } },
    { id: "ses_old", title: "旧会话", location: { directory: "C:/proj/c" }, time: { updated: 50 } },
    { id: "ses_sub", title: "子会话", parentID: "ses_old", location: { directory: "C:/proj/c" }, time: { updated: 999 } },
  ]
  const active = { ses_active: {} }
  const prompts = []
  const messages = []
  const oc = {
    async sessions() {
      return sessions
    },
    async activeSessions() {
      return active
    },
    async session(id) {
      return sessions.find((s) => s.id === id) || null
    },
    async messages() {
      return []
    },
    async lastAssistantText() {
      return "done"
    },
    async diff() {
      return []
    },
    async prompt(id, text) {
      prompts.push({ id, text })
    },
  }
  const qq = {
    async sendPrivate(userId, text) {
      messages.push({ userId, text })
    },
    async reply(event, text) {
      messages.push({ text })
    },
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ocq-switch-"))
  const bot = makeBot({ oc, qq, cfg: baseCfg(), fileStatePath: path.join(tmp, "state.json") })

  await bot.onEvent({ type: "session.execution.started", data: { sessionID: "ses_recent" } })
  check("通知自动切换 current", bot.current === "ses_recent")
  check("切换提示出现在消息里", messages.at(-1)?.text.includes("已自动切换到该会话，直接回复即可"))

  await bot.onEvent({ type: "session.execution.started", data: { sessionID: "ses_recent" } })
  check("同会话不重复提示切换", !messages.at(-1)?.text.includes("已自动切换"))

  await bot.onEvent({ type: "session.execution.succeeded", data: { sessionID: "ses_old" } })
  check("完成通知切换", bot.current === "ses_old" && messages.at(-1)?.text.includes("已自动切换到该会话"))

  await bot.onEvent({
    type: "permission.asked",
    data: { sessionID: "ses_recent", request: { id: "r1", action: "bash", resources: ["ls"] } },
  })
  check("授权通知切换并带提示", bot.current === "ses_recent" && messages.at(-1)?.text.includes("已自动切换到该会话"))

  bot.current = null
  prompts.length = 0
  const sent = await bot.say("你好")
  check("未绑定时自动选活跃会话", prompts[0]?.id === "ses_active")
  check("自动绑定有提示", sent.includes("已自动绑定会话") && sent.includes("活跃会话"))

  delete active.ses_active
  bot.current = null
  prompts.length = 0
  await bot.say("你好")
  check("无活跃时选最近更新且排除子会话", prompts[0]?.id === "ses_recent")

  bot.current = null
  const used = await bot.use("")
  check("/use 无参自动绑定最近更新", bot.current === "ses_recent" && used.includes("最近会话"))

  bot.current = null
  const usedKeyword = await bot.use("旧会话")
  check("/use 关键词直接生效", bot.current === "ses_old" && usedKeyword.includes("旧会话"))

  fs.rmSync(tmp, { recursive: true, force: true })
}

// ---------------------------------------------------------------- files

{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ocq-files-"))
  const statePath = path.join(dir, "files-state.json")
  for (const [name, bytes] of [
    ["a.docx", 100],
    ["b.pdf", 100],
    ["c.html", 100],
    ["img.jpg", 100],
    ["d.txt", 100],
    ["big.png", 2000],
  ]) {
    fs.writeFileSync(path.join(dir, name), Buffer.alloc(bytes, 120))
  }
  const diff = [
    { file: "a.docx", status: "added" },
    { file: "b.pdf", status: "modified" },
    { file: "c.html", status: "modified" },
    { file: "img.jpg", status: "added" },
    { file: "d.txt", status: "added" },
    { file: "big.png", status: "added" },
    { file: "gone.docx", status: "added" },
    { file: "deleted.pdf", status: "deleted" },
  ]
  const pngBase64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
  const readOnlyBase64 = Buffer.from("read-only-image").toString("base64")
  let toolMessages = []
  const sent = []
  const messages = []
  const qq = {
    async sendFile(userId, name, buffer, kind) {
      sent.push({ userId, name, size: buffer.length, kind, content: buffer.toString("utf8") })
    },
    async sendPrivate(userId, text) {
      messages.push({ userId, text })
    },
  }
  const oc = {
    async sessions() {
      return [{ id: "ses_test", title: "test", location: { directory: dir }, time: { updated: 1 } }]
    },
    async activeSessions() {
      return {}
    },
    async session(id) {
      return { id, title: "test", location: { directory: dir } }
    },
    async diff() {
      return diff
    },
    async messages() {
      return toolMessages
    },
    async prompt() {
      return {}
    },
  }
  const bot = makeBot({ oc, qq, cfg: baseCfg(), fileStatePath: statePath })
  bot.current = "ses_test"
  const reset = () => {
    sent.length = 0
    messages.length = 0
  }

  reset()
  await bot.sendSessionFiles("ses_test", { location: { directory: dir } })
  check("没请求文件时不发送", sent.length === 0)

  await bot.say("截图发给我")
  reset()
  await bot.sendSessionFiles("ses_test", { location: { directory: dir } })
  check("请求后发送 4 个文件", sent.length === 4)
  check("图片按 image 发", sent.find((s) => s.name === "img.jpg")?.kind === "image")
  check("docx 按 file 发", sent.find((s) => s.name === "a.docx")?.kind === "file")
  check("txt 被忽略", !sent.find((s) => s.name === "d.txt"))
  check("超大文件未发送且有提示", !sent.find((s) => s.name === "big.png") && messages.some((m) => m.text.includes("big.png")))
  check("生成文件清单消息", messages.some((m) => m.text.includes("生成文件（4 个）")))

  reset()
  await bot.sendSessionFiles("ses_test", { location: { directory: dir } })
  check("无变化不重发", sent.length === 0)

  await new Promise((resolve) => setTimeout(resolve, 20))
  fs.appendFileSync(path.join(dir, "a.docx"), "x")
  await bot.say("继续")
  reset()
  await bot.sendSessionFiles("ses_test", { location: { directory: dir } })
  check("新指令没要求则不发送", sent.length === 0)

  await bot.say("把改过的文件发给我")
  reset()
  await bot.sendSessionFiles("ses_test", { location: { directory: dir } })
  check("再次请求只发改过的文件", sent.length === 1 && sent[0].name === "a.docx")

  await new Promise((resolve) => setTimeout(resolve, 20))
  fs.appendFileSync(path.join(dir, "b.pdf"), "y")
  await bot.say("不要发给我")
  reset()
  await bot.sendSessionFiles("ses_test", { location: { directory: dir } })
  check("否定句不触发发送", sent.length === 0)

  toolMessages = [
    {
      content: [
        {
          type: "tool",
          name: "execute",
          state: { content: [{ type: "file", uri: "data:image/png;base64," + pngBase64 }], metadata: {} },
        },
        {
          type: "tool",
          name: "read",
          state: { content: [{ type: "file", uri: "data:image/png;base64," + readOnlyBase64 }], metadata: {} },
        },
        {
          type: "tool",
          name: "shell",
          state: {
            content: [{ type: "text", text: `saved screenshot to ${path.join(dir, "img.jpg")}` }],
            metadata: {},
          },
        },
      ],
    },
  ]
  await bot.say("截图发给我")
  reset()
  await bot.sendSessionFiles("ses_test", { location: { directory: dir } })
  check("工具截图 data URI 发送", sent.some((s) => s.kind === "image" && s.name.startsWith("截图-")))
  check("read 工具图片被忽略", !sent.find((s) => s.content === "read-only-image"))
  check("同一图片不因路径重复发送", !sent.find((s) => s.name === "img.jpg"))

  reset()
  await bot.sendSessionFiles("ses_test", { location: { directory: dir } })
  check("重复执行不重发截图", sent.length === 0)

  const restored = new Map(Object.entries(JSON.parse(fs.readFileSync(statePath, "utf8"))))
  const bot2 = makeBot({ oc, qq, cfg: baseCfg(), fileStatePath: statePath })
  bot2.fileState = restored
  bot2.current = "ses_test"
  bot2.fileRequests.set("ses_test", true)
  reset()
  await bot2.sendSessionFiles("ses_test", { location: { directory: dir } })
  check("重启后从持久化状态恢复不重发", sent.length === 0)

  fs.rmSync(dir, { recursive: true, force: true })
}

// ---------------------------------------------------------------- long messages

{
  const sent = []
  const qq = {
    async sendPrivate(userId, text) {
      sent.push(text)
    },
  }
  const longText = "开头\n\n" + "内容".repeat(700) + "\n\nTAIL-MARKER-完整结尾"
  const oc = {
    async session(id) {
      return { id, title: "测试会话", location: { directory: "C:/proj" } }
    },
    async messages() {
      return []
    },
    async lastAssistantText() {
      return longText
    },
    async diff() {
      return []
    },
  }
  const bot = makeBot({
    oc,
    qq,
    cfg: baseCfg({
      started: false,
      failed: false,
      permission: false,
      files: false,
    }),
    fileStatePath: path.join(os.tmpdir(), "ocq-long-unused.json"),
  })
  bot.cfg.qqbot = { htmlFile: true, fileThreshold: 1200 }
  bot.cfg.channel = "qqbot"
  await bot.onEvent({ type: "session.execution.succeeded", data: { sessionID: "ses_1" } })
  check("Bot 传给通道的是完整回答（不提前截断）", sent.length === 1 && sent[0].includes("TAIL-MARKER-完整结尾") && sent[0].length > 1200)

  const calls = []
  const apiQQ = new QQBot({ appId: "x", clientSecret: "y", htmlFile: true, fileThreshold: 100, markdown: false }, () => {})
  apiQQ.api = async (method, path, body) => {
    calls.push({ method, path, body })
    if (path.endsWith("/files")) return { file_info: "FILE_INFO" }
    return { id: "MSG1" }
  }
  const full = "第一行\n\n" + "很长的正文".repeat(300) + "\n\nHTML-TAIL-完整结尾"
  await apiQQ.sendTo("/v2/users/OPENID/messages", full, undefined, "OPENID")
  const textCall = calls.find((c) => c.path.endsWith("/messages") && c.body?.msg_type !== 7)
  const uploadCall = calls.find((c) => c.path.endsWith("/files"))
  const mediaCall = calls.find((c) => c.body?.msg_type === 7)
  const html = uploadCall ? Buffer.from(uploadCall.body.file_data, "base64").toString("utf8") : ""
  const notice = textCall ? textCall.body.markdown?.content || textCall.body.content : ""
  check("长消息正文提示按 fileThreshold 截断", notice.length < 200 && notice.includes("完整内容见附件"))
  check("HTML 附件包含完整全文", html.includes("HTML-TAIL-完整结尾") && html.length > full.length)
  check("HTML 附件走文件上传和媒体消息", uploadCall?.body.file_type === 4 && mediaCall?.body.media?.file_info === "FILE_INFO")
}

// ---------------------------------------------------------------- file limits

{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ocq-limits-"))
  const statePath = path.join(dir, "state.json")
  for (const name of ["f1.pdf", "f2.pdf", "f3.pdf"]) fs.writeFileSync(path.join(dir, name), Buffer.alloc(50, 120))
  const oldShot = path.join(dir, "old-screenshot.png")
  fs.writeFileSync(oldShot, Buffer.alloc(50, 121))
  const oldTime = new Date(Date.now() - 2 * 60 * 60 * 1000)
  fs.utimesSync(oldShot, oldTime, oldTime)

  const sent = []
  const messages = []
  const qq = {
    async sendFile(userId, name, buffer, kind) {
      sent.push({ name, kind })
    },
    async sendPrivate(userId, text) {
      messages.push({ userId, text })
    },
  }
  const oc = {
    async sessions() {
      return [{ id: "ses_limit", title: "limit", location: { directory: dir }, time: { updated: 1 } }]
    },
    async activeSessions() {
      return {}
    },
    async session(id) {
      return { id, title: "limit", location: { directory: dir } }
    },
    async diff() {
      return ["f1.pdf", "f2.pdf", "f3.pdf"].map((file) => ({ file, status: "added" }))
    },
    async messages() {
      return [
        {
          content: [
            {
              type: "tool",
              name: "shell",
              state: { content: [{ type: "text", text: `found image ${oldShot}` }], metadata: { listing: [oldShot] } },
            },
          ],
        },
      ]
    },
    async prompt() {
      return {}
    },
  }
  const bot = makeBot({
    oc,
    qq,
    cfg: baseCfg({ fileMaxCount: 2 }),
    fileStatePath: statePath,
  })
  bot.current = "ses_limit"
  bot.fileRequests.set("ses_limit", true)

  await bot.sendSessionFiles("ses_limit", { location: { directory: dir } })
  check("单次回传数量上限生效", sent.length === 2 && sent.every((s) => s.name.endsWith(".pdf")))
  check("超限文件给出下次发送提示", messages.some((m) => m.text.includes("另有 1 个待下次发送")))
  check("超过 30 分钟的旧截图不发送", !sent.find((s) => s.name === "old-screenshot.png"))

  sent.length = 0
  messages.length = 0
  await bot.sendSessionFiles("ses_limit", { location: { directory: dir } })
  check("下次执行继续补发剩余文件", sent.length === 1 && sent[0].name === "f3.pdf")
  check("旧截图在后续执行也不发送", !sent.find((s) => s.name === "old-screenshot.png"))

  fs.rmSync(dir, { recursive: true, force: true })
}

// ---------------------------------------------------------------- local file requests

{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ocq-file-req-"))
  fs.mkdirSync(path.join(dir, "DEMO设计"), { recursive: true })
  const demo = path.join(dir, "DEMO设计", "HRDemo.html")
  const pdf = path.join(dir, "notes.pdf")
  fs.writeFileSync(demo, "<html>demo</html>")
  fs.writeFileSync(pdf, "%PDF-1.4")

  const prompts = []
  const sentFiles = []
  const messages = []
  const session = { id: "ses_req", title: "测试会话", location: { directory: dir }, time: { updated: 1 } }
  let toolMessages = [
    {
      type: "assistant",
      content: [
        { type: "tool", name: "write", state: { input: { path: "DEMO设计/HRDemo.html", content: "..." }, content: [] } },
        { type: "tool", name: "write", state: { input: { path: "notes.pdf", content: "..." }, content: [] } },
      ],
    },
  ]
  const oc = {
    async sessions() {
      return [session]
    },
    async activeSessions() {
      return {}
    },
    async session(id) {
      return id === session.id ? session : null
    },
    async messages() {
      return toolMessages
    },
    async lastAssistantText() {
      return "done"
    },
    async diff() {
      return []
    },
    async prompt(sessionID, text) {
      prompts.push({ sessionID, text })
      return {}
    },
    async formList() {
      return []
    },
    async formGet() {
      return {}
    },
  }
  const qq = {
    async sendFile(userId, name, buffer, kind) {
      sentFiles.push({ userId, name, kind, size: buffer.length })
    },
    async sendPrivate(userId, text) {
      messages.push(text)
    },
    async reply() {},
  }
  const cfg = baseCfg()
  cfg.plainTextAsPrompt = true
  cfg.qqbot = { htmlFile: true, fileThreshold: 1200 }
  const bot = makeBot({ oc, qq, cfg, fileStatePath: path.join(dir, "state.json") })
  bot.current = session.id

  const sendEvent = async (text) => {
    let reply = ""
    await bot.onMessage({
      messageType: "private",
      userId: "OPENID",
      text,
      reply: async (value) => {
        reply = value
      },
    })
    return reply
  }
  const reset = () => {
    prompts.length = 0
    sentFiles.length = 0
    messages.length = 0
  }

  reset()
  let reply = await sendEvent("把 demo 文件发给我吧")
  check("索要文件不转发给 OpenCode", prompts.length === 0)
  check("按关键词匹配并发送 demo 文件", sentFiles.length === 1 && sentFiles[0].name === "HRDemo.html")
  check("发送清单消息", messages.some((text) => text.includes("发送文件") && text.includes("HRDemo.html")))
  check("索要成功无需额外回复", reply === "")

  reset()
  await sendEvent("把 demo 文件发给我吧")
  check("明确索要可重发已发送文件", sentFiles.length === 1 && sentFiles[0].name === "HRDemo.html")

  reset()
  await sendEvent("文件通过 QQ 发给我")
  check("文件通过QQ发给我 本地直接发送", prompts.length === 0 && sentFiles.some((f) => f.name === "HRDemo.html"))

  reset()
  await sendEvent("把 pdf 发给我")
  check("按扩展名过滤只发 pdf", prompts.length === 0 && sentFiles.length === 1 && sentFiles[0].name === "notes.pdf")

  reset()
  reply = await sendEvent("把不存在的文件发给我")
  check("匹配不到不调用 OpenCode", prompts.length === 0 && sentFiles.length === 0)
  check("匹配不到列出可发送文件", reply.includes("没有找到匹配") && reply.includes("HRDemo.html"))

  reset()
  await sendEvent("帮我修复登录页，完成后把截图发给我")
  check("任务指令中的发给我仍发给 OpenCode", prompts.length === 1 && prompts[0].text.includes("修复登录页"))
  check("任务指令不立即发文件", sentFiles.length === 0)
  check("任务指令标记待回传文件", bot.fileRequests.get(session.id) === true)

  reset()
  toolMessages = [
    {
      type: "assistant",
      content: [
        {
          type: "tool",
          name: "write",
          state: { input: { path: path.join(dir, "DEMO设计", "HRDemo.html"), content: "..." }, content: [] },
        },
      ],
    },
  ]
  bot.fileState = new Map()
  await bot.onEvent({ type: "session.execution.succeeded", data: { sessionID: session.id } })
  check("非 git 目录从 write 工具发现文件", sentFiles.some((f) => f.name === "HRDemo.html"))
  check("自动回传后记录文件状态", bot.fileState.has(demo))

  reset()
  reply = await bot.command("/send demo", {})
  check("/send 指令直接发送匹配文件", prompts.length === 0 && sentFiles.length === 1 && sentFiles[0].name === "HRDemo.html" && reply === "")

  fs.rmSync(dir, { recursive: true, force: true })
}

// ---------------------------------------------------------------- report

let failed = 0
for (const [name, ok] of checks) {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`)
  if (!ok) failed++
}
console.log(`\n${checks.length - failed}/${checks.length} passed`)
process.exit(failed ? 1 : 0)
