const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// GROUP_AND_C2C_EVENT: C2C_MESSAGE_CREATE / GROUP_AT_MESSAGE_CREATE / FRIEND_ADD ...
const INTENTS_C2C_AND_GROUP = 1 << 25
const API_BASE = "https://api.bot.qq.com"

// Markdown 内容/权限相关错误码：退回纯文本
const MARKDOWN_UNSUPPORTED = [22006, 40034008, 40034009, 40034010, 40034011, 40034124, 40034127]
// 被动回复过期、次数超限、重复 msg_seq：退回主动消息
const PASSIVE_EXPIRED = [304103, 40034005, 40034128, 40054005]

/**
 * Official QQ Bot channel (same protocol OpenClaw's qqbot plugin uses).
 * - auth: appId + clientSecret -> access_token (2h, auto refresh)
 * - inbound: WebSocket gateway (Hello/Identify/Heartbeat/Resume)
 * - outbound: REST /v2/users/{openid}/messages and /v2/groups/{group_openid}/messages
 *
 * Replies within 60 minutes use msg_id (被动消息). Anything later goes out as
 * 主动消息, which QQ limits to 20/min and 1000/day per user.
 */
export class QQBot {
  constructor({ appId, clientSecret, apiBase, markdown, htmlFile, fileThreshold }, log = () => {}) {
    this.appId = appId
    this.clientSecret = clientSecret
    this.apiBase = apiBase || API_BASE
    this.markdown = markdown !== false
    this.markdownOK = this.markdown
    this.htmlFile = htmlFile !== false
    this.fileThreshold = Number(fileThreshold) || 1200
    this.log = log
    this.token = ""
    this.tokenExpiresAt = 0
    this.ws = null
    this.connected = false
    this.closed = false
    this.seq = null
    this.sessionId = ""
    this.heartbeatTimer = null
    this.heartbeatInterval = 45000
    this.handlers = new Set()
    this.msgSeq = new Map()
  }

  onMessage(handler) {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  // ------------------------------------------------------------- REST layer

  async ensureToken() {
    if (this.token && Date.now() < this.tokenExpiresAt) return this.token
    const res = await fetch(this.apiBase + "/app/getAppAccessToken", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ appId: this.appId, clientSecret: this.clientSecret }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok || !body.access_token) {
      throw new Error(`获取 access_token 失败: HTTP ${res.status} ${JSON.stringify(body).slice(0, 300)}`)
    }
    this.token = body.access_token
    const ttl = Number(body.expires_in || 7200) * 1000
    this.tokenExpiresAt = Date.now() + ttl - 60_000
    this.log("info", `QQ Bot access_token 已刷新，有效期 ${Math.round(ttl / 1000)}s`)
    return this.token
  }

  async api(method, path, body) {
    const token = await this.ensureToken()
    const res = await fetch(this.apiBase + path, {
      method,
      headers: {
        authorization: `QQBot ${token}`,
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    let parsed = null
    if (text) {
      try {
        parsed = JSON.parse(text)
      } catch {
        parsed = text
      }
    }
    if (!res.ok) {
      const error = new Error(`QQBot ${method} ${path} -> ${res.status} ${text.slice(0, 300)}`)
      error.status = res.status
      error.body = parsed
      throw error
    }
    return parsed
  }

  async gatewayUrl() {
    const data = await this.api("GET", "/gateway")
    return data?.url
  }

  /** Send text to a C2C user. Pass msgId to make it a passive reply. */
  async sendC2C(openid, text, msgId) {
    return this.sendTo(`/v2/users/${openid}/messages`, text, msgId, openid)
  }

  /** Send text to a group. Pass msgId to make it a passive reply. */
  async sendGroup(groupOpenid, text, msgId) {
    return this.sendTo(`/v2/groups/${groupOpenid}/messages`, text, msgId, groupOpenid)
  }

  async sendTo(path, text, msgId, key) {
    const content = String(text ?? "").trim()
    if (!content) return null

    // 太长：正文截断 + 完整内容走 HTML 附件
    if (this.htmlFile && content.length > this.fileThreshold) {
      return this.sendLong(path, content, msgId, key)
    }

    return this.sendText(path, content, msgId)
  }

  async sendText(path, content, msgId) {
    const build = (withMsgId, useMarkdown) => {
      const body = useMarkdown
        ? { msg_type: 2, markdown: { content: chunk(content) } }
        : { msg_type: 0, content: chunk(content) }
      if (withMsgId) {
        const seq = (this.msgSeq.get(msgId) || 0) + 1
        this.msgSeq.set(msgId, seq)
        body.msg_id = msgId
        body.msg_seq = seq
      }
      return body
    }

    const send = (withMsgId, useMarkdown) => this.api("POST", path, build(withMsgId, useMarkdown))

    try {
      return await send(Boolean(msgId), this.markdownOK)
    } catch (error) {
      const code = Number(error.body?.code ?? error.body?.err_code ?? 0)

      // Markdown 没权限 / 内容不被接受 -> 本进程内退回纯文本
      if (this.markdownOK && MARKDOWN_UNSUPPORTED.includes(code)) {
        this.markdownOK = false
        this.log("warn", `Markdown 发送失败(${code})，改用纯文本`)
        return send(Boolean(msgId), false)
      }

      // 被动回复已过期 / 次数超限 -> 退回主动消息
      if (msgId && PASSIVE_EXPIRED.includes(code)) {
        this.log("warn", `被动回复不可用(${code})，改为主动消息`)
        return send(false, this.markdownOK)
      }

      throw error
    }
  }

  /** 超长消息：正文截断 + 完整内容作为 HTML 附件发送。 */
  async sendLong(path, content, msgId, key) {
    const head = content.slice(0, this.fileThreshold)
    const notice = `${head}\n\n…（共 ${content.length} 字，完整内容见附件）`
    const first = await this.sendText(path, notice, msgId)

    try {
      const name = `opencode-${stamp()}.html`
      const buffer = Buffer.from(renderHtml(content, name), "utf8")
      const fileInfo = await this.uploadFile(path, key, name, buffer)
      await this.sendMedia(path, fileInfo, msgId)
    } catch (error) {
      this.log("warn", "发送 HTML 附件失败: " + error.message)
      await this.sendText(path, "⚠️ 完整内容附件发送失败：" + error.message, msgId).catch(() => {})
    }

    return first
  }

  /** 上传文件（默认 file_type=4，图片用 1），返回 file_info。 */
  async uploadFile(messagePath, key, name, buffer, fileType = 4) {
    if (buffer.length > 4 * 1024 * 1024) throw new Error("文件超过 4MB，无法直传")
    const uploadPath = messagePath.replace(/\/messages$/, "/files")
    const result = await this.api("POST", uploadPath, {
      file_type: fileType,
      file_name: name,
      file_data: buffer.toString("base64"),
      srv_send_msg: false,
    })
    if (!result?.file_info) throw new Error("上传未返回 file_info: " + JSON.stringify(result).slice(0, 200))
    return result.file_info
  }

  /** 给 C2C 用户发文件或图片（kind: file | image）。 */
  async sendFile(openid, name, buffer, kind = "file") {
    const messagePath = `/v2/users/${openid}/messages`
    let fileInfo
    try {
      fileInfo = await this.uploadFile(messagePath, openid, name, buffer, kind === "image" ? 1 : 4)
    } catch (error) {
      if (kind !== "image") throw error
      this.log("warn", `图片上传失败，改为文件发送: ${error.message}`)
      fileInfo = await this.uploadFile(messagePath, openid, name, buffer, 4)
    }
    return this.sendMedia(messagePath, fileInfo)
  }

  async sendMedia(path, fileInfo, msgId) {
    const body = { msg_type: 7, media: { file_info: fileInfo } }
    if (msgId) {
      const seq = (this.msgSeq.get(msgId) || 0) + 1
      this.msgSeq.set(msgId, seq)
      body.msg_id = msgId
      body.msg_seq = seq
    }
    return this.api("POST", path, body)
  }

  // -------------------------------------------------------------- WS layer

  connect() {
    this.loop()
  }

  async loop() {
    let backoff = 3000
    while (!this.closed) {
      try {
        await this.open()
        backoff = 3000
        await new Promise((resolve) => {
          const done = () => resolve()
          this.ws.addEventListener("close", done, { once: true })
          this.ws.addEventListener("error", done, { once: true })
        })
      } catch (error) {
        this.log("warn", "QQBot 网关连接失败: " + error.message)
      }
      this.stopHeartbeat()
      this.connected = false
      if (this.closed) return
      this.log("warn", `${Math.round(backoff / 1000)}s 后重连 QQBot 网关`)
      await sleep(backoff)
      backoff = Math.min(backoff * 2, 30000)
    }
  }

  async open() {
    const url = await this.gatewayUrl()
    if (!url) throw new Error("网关地址为空")

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url)
      this.ws = ws
      let settled = false
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true
          try {
            ws.close()
          } catch {}
          reject(new Error("网关连接超时"))
        }
      }, 15000)

      ws.addEventListener("open", () => {
        this.connected = true
        this.log("info", "QQBot 网关已连接: " + url)
      })

      ws.addEventListener("error", (event) => {
        if (!settled) {
          settled = true
          clearTimeout(timer)
          reject(new Error(event.message || "socket error"))
        }
      })

      ws.addEventListener("message", (event) => {
        this.handlePayload(event.data)
        if (!settled) {
          settled = true
          clearTimeout(timer)
          resolve()
        }
      })
    })
  }

  async handlePayload(raw) {
    let payload
    try {
      payload = JSON.parse(typeof raw === "string" ? raw : raw.toString())
    } catch {
      return
    }

    if (typeof payload.s === "number") this.seq = payload.s

    switch (payload.op) {
      case 10: {
        this.heartbeatInterval = payload.d?.heartbeat_interval || 45000
        await this.identify()
        this.startHeartbeat()
        return
      }
      case 11:
        return
      case 7: {
        this.log("warn", "服务端要求重连")
        try {
          this.ws?.close()
        } catch {}
        return
      }
      case 9: {
        this.log("warn", "鉴权失效，重新 Identify")
        this.sessionId = ""
        this.seq = null
        await this.identify()
        return
      }
      case 0: {
        await this.dispatch(payload)
        return
      }
      default:
        return
    }
  }

  async identify() {
    await this.ensureToken()
    if (this.sessionId && this.seq !== null) {
      this.log("info", "恢复 QQBot 会话")
      this.ws.send(
        JSON.stringify({
          op: 6,
          d: { token: `QQBot ${this.token}`, session_id: this.sessionId, seq: this.seq },
        }),
      )
      return
    }
    this.log("info", "QQBot 鉴权中…")
    this.ws.send(
      JSON.stringify({
        op: 2,
        d: {
          token: `QQBot ${this.token}`,
          intents: INTENTS_C2C_AND_GROUP,
          shard: [0, 1],
          properties: { $os: "windows", $browser: "opencode-qq-bridge", $device: "pc" },
        },
      }),
    )
  }

  startHeartbeat() {
    this.stopHeartbeat()
    this.heartbeatTimer = setInterval(() => {
      try {
        this.ws?.send(JSON.stringify({ op: 1, d: this.seq }))
      } catch (error) {
        this.log("warn", "心跳发送失败: " + error.message)
      }
    }, this.heartbeatInterval)
  }

  stopHeartbeat() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer)
    this.heartbeatTimer = null
  }

  async dispatch(payload) {
    const type = payload.t
    const data = payload.d || {}

    if (type === "READY") {
      this.sessionId = data.session_id || ""
      this.log("info", `QQBot 已就绪: ${data.user?.username || data.user?.id || ""}`)
      return
    }
    if (type === "RESUMED") {
      this.log("info", "QQBot 会话已恢复")
      return
    }

    if (type === "C2C_MSG_REJECT") {
      this.log("warn", "用户在资料卡关闭了「主动消息」，后续主动推送会失败")
      return
    }
    if (type === "C2C_MSG_RECEIVE") {
      this.log("info", "用户重新开启了「主动消息」")
      return
    }

    if (type === "C2C_MESSAGE_CREATE") {
      this.emit({
        messageType: "private",
        userId: data.author?.user_openid || "",
        groupId: null,
        text: String(data.content || "").trim(),
        messageId: data.id,
        raw: data,
      })
      return
    }

    if (type === "GROUP_AT_MESSAGE_CREATE") {
      this.emit({
        messageType: "group",
        userId: data.author?.member_openid || "",
        groupId: data.group_openid || "",
        text: String(data.content || "").trim(),
        messageId: data.id,
        raw: data,
      })
      return
    }
  }

  emit(event) {
    event.reply = (text) =>
      event.messageType === "group"
        ? this.sendGroup(event.groupId, text, event.messageId)
        : this.sendC2C(event.userId, text, event.messageId)
    for (const handler of this.handlers) {
      Promise.resolve()
        .then(() => handler(event))
        .catch((error) => this.log("error", "消息处理失败: " + error.message))
    }
  }

  async sendPrivate(openid, text) {
    // 通知类消息没有 msg_id，属于主动消息
    return this.sendC2C(openid, text)
  }

  close() {
    this.closed = true
    this.stopHeartbeat()
    try {
      this.ws?.close()
    } catch {}
  }
}

/**
 * QQ 主动消息单条 40054007 会报长度超限，保守截到 1500 字符。
 */
function chunk(text, size = 1500) {
  const value = String(text ?? "")
  if (value.length <= size) return value
  return value.slice(0, size - 20) + "\n…（已截断）"
}

function stamp() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, "0")
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

function escapeHtml(text) {
  const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }
  return String(text).replace(/[&<>"']/g, (char) => map[char])
}

/* ---------------- 极简 Markdown 渲染（零依赖，先转义再套标签） ---------------- */

function inline(text) {
  return String(text)
    .split(/(`+[^`]*`+)/)
    .map((part) => {
      const code = part.match(/^(`+)([\s\S]*?)\1$/)
      if (code) return `<code>${escapeHtml(code[2].trim())}</code>`
      let html = escapeHtml(part)
      html = html.replace(
        /\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g,
        (_m, label, url) => `<a href="${url}" target="_blank" rel="noreferrer">${label}</a>`,
      )
      html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      html = html.replace(/__([^_]+)__/g, "<strong>$1</strong>")
      html = html.replace(/~~([^~]+)~~/g, "<del>$1</del>")
      html = html.replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, "$1<em>$2</em>")
      html = html.replace(/(^|[^_\w])_([^_\s][^_]*?)_/g, "$1<em>$2</em>")
      return html
    })
    .join("")
}

const TABLE_SEP = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)+\|?\s*$/

function startsBlock(line) {
  return (
    /^\s*(```|~~~)/.test(line) ||
    /^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line) ||
    /^#{1,6}\s+/.test(line) ||
    /^\s*>/.test(line) ||
    /^\s*([-*+]|\d+[.)])\s+/.test(line)
  )
}

function splitTableRow(row) {
  return row
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim())
}

/** 把 Markdown 文本渲染成 HTML 片段；不认识的语法原样输出。 */
function renderMarkdown(text) {
  const lines = String(text).replace(/\r\n?/g, "\n").split("\n")
  const out = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]

    // ``` 代码块（内部不再解析）
    const fence = line.match(/^\s*(```|~~~)\s*([\w+#.-]*)\s*$/)
    if (fence) {
      const marker = fence[1]
      const lang = fence[2]
      const code = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith(marker)) {
        code.push(lines[i])
        i++
      }
      i++ // 跳过结束围栏；没有结束围栏就到文件尾
      out.push(
        `<pre class="code${lang ? " lang-" + escapeHtml(lang) : ""}"><code>${escapeHtml(code.join("\n"))}</code></pre>`,
      )
      continue
    }

    if (!line.trim()) {
      i++
      continue
    }

    // 分隔线
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push("<hr>")
      i++
      continue
    }

    // 标题
    const heading = line.match(/^(#{1,6})\s+(.*)$/)
    if (heading) {
      const level = heading[1].length
      out.push(`<h${level}>${inline(heading[2].trim())}</h${level}>`)
      i++
      continue
    }

    // 引用（递归解析内部）
    if (/^\s*>/.test(line)) {
      const quote = []
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*>\s?/, ""))
        i++
      }
      out.push(`<blockquote>${renderMarkdown(quote.join("\n"))}</blockquote>`)
      continue
    }

    // 表格：表头 + 分隔行
    if (line.includes("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      const header = splitTableRow(line)
      i += 2
      const rows = []
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        rows.push(splitTableRow(lines[i]))
        i++
      }
      out.push(
        `<table><thead><tr>${header.map((cell) => `<th>${inline(cell)}</th>`).join("")}</tr></thead>` +
          `<tbody>${rows
            .map(
              (row) =>
                `<tr>${header.map((_h, index) => `<td>${inline(row[index] || "")}</td>`).join("")}</tr>`,
            )
            .join("")}</tbody></table>`,
      )
      continue
    }

    // 列表
    const item = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/)
    if (item) {
      const ordered = /\d/.test(item[2])
      const tag = ordered ? "ol" : "ul"
      const items = []
      while (i < lines.length) {
        const match = lines[i].match(ordered ? /^\s*\d+[.)]\s+(.*)$/ : /^\s*[-*+]\s+(.*)$/)
        if (!match) break
        let value = match[1]
        i++
        // 缩进的续行并入当前项
        while (
          i < lines.length &&
          /^\s{2,}\S/.test(lines[i]) &&
          !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])
        ) {
          value += "\n" + lines[i].trim()
          i++
        }
        items.push(`<li>${inline(value).replace(/\n/g, "<br>")}</li>`)
      }
      out.push(`<${tag}>${items.join("")}</${tag}>`)
      continue
    }

    // 段落
    const paragraph = []
    while (i < lines.length && lines[i].trim() && !startsBlock(lines[i])) {
      paragraph.push(lines[i])
      i++
    }
    if (!paragraph.length) {
      paragraph.push(lines[i])
      i++
    }
    out.push(`<p>${paragraph.map(inline).join("<br>")}</p>`)
  }

  return out.join("\n")
}

function renderHtml(content, title) {
  const lines = content.split("\n")
  const heading = (lines.find((line) => line.trim()) || title)
    .trim()
    .replace(/^#{1,6}\s+/, "")
    .replace(/^[-*+]\s+/, "")
    .slice(0, 80)
  const created = new Date().toLocaleString("zh-CN", { hour12: false })
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(heading)}</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 24px;
    font: 15px/1.7 -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
    background: #f6f7f9; color: #1f2328;
  }
  .wrap { max-width: 920px; margin: 0 auto; }
  header { margin-bottom: 16px; }
  h1 { font-size: 18px; margin: 0 0 6px; line-height: 1.4; word-break: break-word; }
  .meta { font-size: 12px; color: #6b7280; display: flex; gap: 16px; flex-wrap: wrap; }
  .toolbar { margin-top: 10px; }
  button {
    font: inherit; font-size: 13px; padding: 6px 14px; border-radius: 6px;
    border: 1px solid #d0d7de; background: #fff; color: #1f2328; cursor: pointer;
  }
  button:hover { background: #f3f4f6; }
  article {
    padding: 20px 24px; border-radius: 10px; background: #fff; border: 1px solid #e5e7eb;
    word-break: break-word;
  }
  article > :first-child { margin-top: 0; }
  article > :last-child { margin-bottom: 0; }
  article h1, article h2, article h3, article h4, article h5, article h6 { line-height: 1.35; margin: 1.2em 0 0.5em; }
  article h1 { font-size: 22px; }
  article h2 { font-size: 19px; }
  article h3 { font-size: 17px; }
  article h4, article h5, article h6 { font-size: 15px; }
  article p { margin: 0.6em 0; }
  article ul, article ol { margin: 0.6em 0; padding-left: 1.6em; }
  article li { margin: 0.2em 0; }
  article code {
    font: 13px/1.5 ui-monospace, SFMono-Regular, Consolas, "Microsoft YaHei", monospace;
    background: #f3f4f6; padding: 1px 5px; border-radius: 4px;
  }
  article pre.code {
    margin: 0.8em 0; padding: 14px 16px; border-radius: 8px;
    background: #f6f8fa; border: 1px solid #e5e7eb; overflow-x: auto;
  }
  article pre.code code { background: none; padding: 0; font-size: 13px; }
  article blockquote { margin: 0.8em 0; padding: 2px 14px; border-left: 3px solid #d0d7de; color: #57606a; }
  article table { border-collapse: collapse; margin: 0.8em 0; display: block; overflow-x: auto; }
  article th, article td { border: 1px solid #d0d7de; padding: 6px 10px; text-align: left; }
  article th { background: #f6f8fa; }
  article hr { border: 0; border-top: 1px solid #d0d7de; margin: 1.2em 0; }
  article a { color: #0969da; }
  article del { color: #6b7280; }
  details.raw { margin-top: 14px; }
  details.raw summary { cursor: pointer; font-size: 13px; color: #6b7280; }
  details.raw pre {
    margin: 8px 0 0; padding: 14px 16px; border-radius: 8px;
    background: #fff; border: 1px solid #e5e7eb;
    white-space: pre-wrap; word-break: break-word;
    font: 13px/1.6 ui-monospace, SFMono-Regular, Consolas, "Microsoft YaHei", monospace;
  }
  footer { margin-top: 14px; font-size: 12px; color: #9ca3af; }
  @media (prefers-color-scheme: dark) {
    body { background: #0d1117; color: #e6edf3; }
    article, details.raw pre { background: #161b22; border-color: #30363d; }
    article code { background: #21262d; }
    article pre.code { background: #0d1117; border-color: #30363d; }
    article th { background: #21262d; }
    article th, article td { border-color: #30363d; }
    article blockquote { border-color: #30363d; color: #8b949e; }
    article hr { border-color: #30363d; }
    article a { color: #58a6ff; }
    button { background: #21262d; border-color: #30363d; color: #e6edf3; }
    button:hover { background: #30363d; }
    .meta, footer, details.raw summary { color: #8b949e; }
  }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>${escapeHtml(heading)}</h1>
    <div class="meta"><span>${escapeHtml(created)}</span><span>${content.length} 字</span></div>
    <div class="toolbar"><button id="copy">复制全文</button></div>
  </header>
  <article id="md">${renderMarkdown(content)}</article>
  <details class="raw"><summary>查看原文（Markdown 源码）</summary><pre id="raw">${escapeHtml(content)}</pre></details>
  <footer>OpenCode QQ 桥接 · 完整内容</footer>
</div>
<script>
  document.getElementById("copy").addEventListener("click", async (event) => {
    try {
      await navigator.clipboard.writeText(document.getElementById("raw").textContent)
      event.target.textContent = "已复制"
    } catch {
      event.target.textContent = "复制失败，请手动选择"
    }
    setTimeout(() => (event.target.textContent = "复制全文"), 1500)
  })
</script>
</body>
</html>
`
}

