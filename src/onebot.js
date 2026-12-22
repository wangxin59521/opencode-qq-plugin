const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function textOf(message) {
  if (typeof message === "string") return message
  if (!Array.isArray(message)) return ""
  return message
    .filter((segment) => segment?.type === "text")
    .map((segment) => segment.data?.text ?? "")
    .join("")
}

function chunk(text, size = 1500) {
  const out = []
  let rest = String(text ?? "")
  while (rest.length > size) {
    let cut = rest.lastIndexOf("\n", size)
    if (cut < size * 0.5) cut = size
    out.push(rest.slice(0, cut))
    rest = rest.slice(cut).replace(/^\n/, "")
  }
  if (rest) out.push(rest)
  return out
}

/**
 * Minimal OneBot 11 client talking to NapCat's forward WebSocket server.
 * The same socket is used for both receiving events and calling actions.
 */
export class OneBot {
  constructor({ url, accessToken }, log = () => {}) {
    this.url = url
    this.accessToken = accessToken
    this.log = log
    this.ws = null
    this.connected = false
    this.closed = false
    this.seq = 0
    this.pending = new Map()
    this.handlers = new Set()
    this.selfId = null
  }

  get targetUrl() {
    if (!this.accessToken) return this.url
    const separator = this.url.includes("?") ? "&" : "?"
    return `${this.url}${separator}access_token=${encodeURIComponent(this.accessToken)}`
  }

  onMessage(handler) {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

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
        this.log("warn", "连接 OneBot 失败: " + error.message)
      }
      if (this.closed) return
      this.connected = false
      this.failPending("OneBot 连接已断开")
      this.log("warn", `OneBot 未连接，${Math.round(backoff / 1000)}s 后重试 (${this.url})`)
      await sleep(backoff)
      backoff = Math.min(backoff * 2, 30000)
    }
  }

  open() {
    return new Promise((resolve, reject) => {
      let ws
      try {
        ws = new WebSocket(this.targetUrl)
      } catch (error) {
        reject(error)
        return
      }
      this.ws = ws
      const timer = setTimeout(() => {
        try {
          ws.close()
        } catch {}
        reject(new Error("连接超时"))
      }, 10000)

      ws.addEventListener("open", () => {
        clearTimeout(timer)
        this.connected = true
        this.log("info", "OneBot 已连接: " + this.url)
        resolve()
      })
      ws.addEventListener("error", (event) => {
        clearTimeout(timer)
        if (!this.connected) reject(new Error(event.message || "socket error"))
      })
      ws.addEventListener("message", (event) => {
        this.handleRaw(event.data)
      })
    })
  }

  handleRaw(raw) {
    let payload
    try {
      payload = JSON.parse(typeof raw === "string" ? raw : raw.toString())
    } catch {
      return
    }

    if (payload.echo !== undefined && payload.echo !== null) {
      const entry = this.pending.get(String(payload.echo))
      if (!entry) return
      this.pending.delete(String(payload.echo))
      clearTimeout(entry.timer)
      if (payload.status === "ok" || payload.retcode === 0) {
        entry.resolve(payload.data)
      } else {
        entry.reject(new Error(`OneBot ${payload.action || ""} 失败: retcode=${payload.retcode} ${payload.wording || payload.message || ""}`))
      }
      return
    }

    if (payload.post_type === "meta_event") {
      if (payload.meta_event_type === "lifecycle" && payload.self_id) {
        this.selfId = Number(payload.self_id)
        this.log("info", "QQ 已登录: " + this.selfId)
      } else if (payload.meta_event_type === "heartbeat") {
        if (payload.self_id) this.selfId = Number(payload.self_id)
      }
      return
    }

    if (payload.post_type !== "message") return

    const userId = Number(payload.user_id ?? payload.sender?.user_id)
    const groupId = payload.group_id ? Number(payload.group_id) : null
    const text = textOf(payload.message) || String(payload.raw_message ?? payload.msg ?? "")
    if (!text.trim()) return

    const event = {
      messageType: payload.message_type,
      userId,
      groupId,
      selfId: Number(payload.self_id ?? this.selfId ?? 0),
      text,
      raw: payload,
    }
    event.reply = (text) => this.reply(event, text)
    for (const handler of this.handlers) {
      Promise.resolve()
        .then(() => handler(event))
        .catch((error) => this.log("error", "消息处理失败: " + error.message))
    }
  }

  async call(action, params = {}, timeout = 15000) {
    if (!this.connected || !this.ws) throw new Error("OneBot 未连接")
    const echo = String(++this.seq)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(echo)
        reject(new Error(`OneBot ${action} 超时`))
      }, timeout)
      this.pending.set(echo, { resolve, reject, timer })
      this.ws.send(JSON.stringify({ action, params, echo }))
    })
  }

  failPending(reason) {
    for (const [echo, entry] of this.pending) {
      clearTimeout(entry.timer)
      entry.reject(new Error(reason))
      this.pending.delete(echo)
    }
  }

  async sendPrivate(userId, text) {
    const parts = chunk(text)
    for (const part of parts) {
      await this.call("send_private_msg", { user_id: Number(userId), message: part })
    }
  }

  /** 给私聊用户发文件或图片（kind: file | image）。 */
  async sendFile(userId, name, buffer, kind = "file") {
    if (kind === "image") {
      await this.call("send_private_msg", {
        user_id: Number(userId),
        message: [{ type: "image", data: { file: "base64://" + buffer.toString("base64") } }],
      })
      return
    }
    await this.call(
      "upload_private_file",
      { user_id: Number(userId), file: "base64://" + buffer.toString("base64"), name },
      60000,
    )
  }

  async sendGroup(groupId, text) {
    const parts = chunk(text)
    for (const part of parts) {
      await this.call("send_group_msg", { group_id: groupId, message: part })
    }
  }

  async reply(event, text) {
    if (event.messageType === "group" && event.groupId) return this.sendGroup(event.groupId, text)
    return this.sendPrivate(event.userId, text)
  }

  close() {
    this.closed = true
    try {
      this.ws?.close()
    } catch {}
  }
}
