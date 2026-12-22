const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export class OpenCode {
  constructor({ baseUrl, username, password }, log = () => {}) {
    this.baseUrl = baseUrl
    this.auth = "Basic " + Buffer.from(`${username}:${password}`).toString("base64")
    this.log = log
    this.closed = false
  }

  headers(extra = {}) {
    return { authorization: this.auth, ...extra }
  }

  async request(method, path, body) {
    const res = await fetch(this.baseUrl + path, {
      method,
      headers: this.headers({
        "content-type": "application/json",
        accept: "application/json",
      }),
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
      const detail = typeof parsed === "string" ? parsed : JSON.stringify(parsed)
      throw new Error(`${method} ${path} -> ${res.status} ${detail}`)
    }
    return parsed
  }

  get(path) {
    return this.request("GET", path)
  }

  post(path, body) {
    return this.request("POST", path, body)
  }

  // --- core reads ---------------------------------------------------------

  async info() {
    return this.get("/api/info")
  }

  async sessions() {
    const r = await this.get("/api/session")
    return r?.data || []
  }

  async activeSessions() {
    const r = await this.get("/api/session/active")
    return r?.data || {}
  }

  async session(sessionID) {
    const r = await this.get(`/api/session/${sessionID}`)
    return r?.data
  }

  async messages(sessionID, { limit = 5, order = "desc", type } = {}) {
    const qs = new URLSearchParams({ limit: String(limit), order })
    if (type) qs.set("type", type)
    const r = await this.get(`/api/session/${sessionID}/message?${qs}`)
    return r?.data || []
  }

  async diff(sessionID) {
    const r = await this.get(`/api/session/${sessionID}/diff`)
    return r?.data || []
  }

  async usage() {
    const r = await this.get("/api/experimental/usage/limits")
    return r?.data
  }

  async pendingPermissions(sessionID) {
    const r = await this.get(`/api/session/${sessionID}/permission`)
    if (Array.isArray(r)) return r
    return r?.data || []
  }

  async formList(sessionID) {
    const r = await this.get(`/api/session/${sessionID}/form`)
    if (Array.isArray(r)) return r
    return r?.data || []
  }

  async formGet(sessionID, formID) {
    const r = await this.get(`/api/session/${sessionID}/form/${formID}`)
    return r?.data || r
  }

  async formReply(sessionID, formID, answer) {
    return this.post(`/api/session/${sessionID}/form/${formID}/reply`, { answer })
  }

  async formCancel(sessionID, formID, message) {
    return this.request("DELETE", `/api/session/${sessionID}/form/${formID}`, message ? { message } : undefined)
  }

  // --- actions ------------------------------------------------------------

  async createSession(directory) {
    const r = await this.post("/api/session", { location: { directory } })
    return r?.data
  }

  async prompt(sessionID, text) {
    return this.post(`/api/session/${sessionID}/prompt`, { text })
  }

  async interrupt(sessionID) {
    return this.post(`/api/session/${sessionID}/interrupt`)
  }

  async replyPermission(sessionID, requestID, decision) {
    return this.post(`/api/session/${sessionID}/permission/${requestID}/reply`, { decision })
  }

  // --- helpers ------------------------------------------------------------

  /** Last assistant text of a session, newest message first. */
  async lastAssistantText(sessionID) {
    const rows = await this.messages(sessionID, { limit: 8, order: "desc", type: "assistant" })
    for (const message of rows) {
      const text = (message.content || [])
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("\n")
        .trim()
      if (text) return text
    }
    return ""
  }

  /**
   * Subscribe to the live event stream. Reconnects forever with backoff.
   * `onEvent` is awaited to apply backpressure; slow handlers are buffered.
   */
  async subscribe(onEvent, onState = () => {}) {
    let backoff = 1000
    while (!this.closed) {
      try {
        const res = await fetch(this.baseUrl + "/api/event", {
          headers: this.headers({ accept: "text/event-stream" }),
        })
        if (!res.ok) throw new Error(`event stream HTTP ${res.status}`)
        onState("open")
        backoff = 1000
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ""
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          buffer = buffer.replace(/\r\n/g, "\n")
          let index
          while ((index = buffer.indexOf("\n\n")) !== -1) {
            const block = buffer.slice(0, index)
            buffer = buffer.slice(index + 2)
            const data = block
              .split("\n")
              .filter((line) => line.startsWith("data:"))
              .map((line) => line.slice(5).trim())
              .join("\n")
            if (!data) continue
            let event
            try {
              event = JSON.parse(data)
            } catch {
              continue
            }
            try {
              await onEvent(event)
            } catch (error) {
              this.log("error", "事件处理失败: " + error.message)
            }
          }
        }
        onState("closed")
      } catch (error) {
        if (this.closed) return
        onState("error", error)
      }
      if (this.closed) return
      this.log("warn", `事件流断开，${Math.round(backoff / 1000)}s 后重连`)
      await sleep(backoff)
      backoff = Math.min(backoff * 2, 15000)
    }
  }

  close() {
    this.closed = true
  }
}
