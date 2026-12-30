import fs from "node:fs"
import path from "node:path"
import { createHash } from "node:crypto"
import { ROOT } from "./config.js"

const STARTED = "▶️ 开始执行"
const SUCCESS = "✅ 执行完成"
const FAILED = "❌ 执行失败"
const INTERRUPTED = "⏸️ 已中断"
const IDLE = "💤 已空闲"
const LOCK = "🔐 需要授权"

function ago(ms) {
  if (!ms) return "-"
  const diff = Date.now() - ms
  if (diff < 0) return "刚刚"
  const s = Math.floor(diff / 1000)
  if (s < 60) return `${s}s前`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m前`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h前`
  return `${Math.floor(h / 24)}d前`
}

function cut(text, size) {
  const value = String(text ?? "").trim()
  if (value.length <= size) return value
  return value.slice(0, size) + "\n…（已截断）"
}

const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"])

const FILE_REQUEST =
  /(发给|发送给|传给|发到|发我|发给我|给我发|发过来|发一下|(截图|图片|照片|文件|附件)[^。！？\n]{0,8}给我|send (me|it|them|the file|files))/i
const FILE_DENY = /(不要|不用|不必|别|无需|don't|do not)\s*[^。！？\n]{0,6}(发|传|send)/i

/** 用户在消息里明确要求把文件/截图发过去了吗。 */
function wantsFiles(text) {
  const value = String(text ?? "")
  if (FILE_DENY.test(value)) return false
  return FILE_REQUEST.test(value)
}

/**
 * 判断这是一条“纯粹要文件”的消息，而不是给 Agent 的任务指令：
 * - 「把 demo 文件发给我」「文件通过 QQ 发给我」→ true（本地直接发文件）
 * - 「帮我修复登录页，完成后把截图发给我」→ false（发给 OpenCode，完成后自动回传）
 */
function looksLikeFileRequest(text) {
  const value = String(text ?? "").trim()
  if (!value || !wantsFiles(value)) return false
  const withoutPastGenerated = value.replace(/刚才生成的?|刚刚生成的?|刚生成的?/g, "")
  if (
    /(帮我|请帮|麻烦|修复|修改|实现|编写|写一个|新建|创建|运行|启动|开发|设计|继续|完成|检查|分析|优化|重构|排查|调试|添加|增加|删除|安装|生成|做一|改一下|处理|重跑|执行)/.test(
      withoutPastGenerated,
    )
  ) {
    return false
  }
  return true
}

/** 从文件索要消息里提取扩展名过滤和文件名关键词。 */
function fileRequestFilters(text, extensions) {
  const lower = String(text ?? "").toLowerCase()
  const extFilter = new Set()
  for (const ext of extensions) {
    const bare = ext.replace(/^\./, "").toLowerCase()
    if (bare && new RegExp(`(^|[^a-z0-9])${bare}([^a-z0-9]|$)`).test(lower)) extFilter.add(ext.toLowerCase())
  }
  if (/截图|截屏|图片|照片|screenshot|image|photo/.test(lower)) {
    for (const ext of IMAGE_EXT) if (extensions.has(ext)) extFilter.add(ext)
  }
  const cleaned = lower
    .replace(/https?:\/\/\S+/g, " ")
    .replace(
      /(请帮我|麻烦|帮我|请|把|将|那个|这个|刚才|刚刚|生成的?|做好的?|完成的?|文件|附件|文档|截图|截屏|图片|照片|通过|发送给|发送|发给|发到|发我|发给我吧|发给我|发一下|发过来|传给我|传给|给我|一下|吧|吗|呢|了|的|用|从|到|可以|能不能|能否|我|你|qq|send|me|the|file|files|it|them|via|to|please|can|you|my|this|that|just|generated)/gi,
      " ",
    )
    .replace(/[\p{P}\p{S}]+/gu, " ")
  const bareExts = new Set([...extensions].map((ext) => ext.replace(/^\./, "").toLowerCase()))
  const tokens = [
    ...new Set(
      (cleaned.match(/[a-z0-9][a-z0-9._-]+|[\u4e00-\u9fff]{2,}/g) || [])
        .map((token) => token.replace(/^[._-]+|[._-]+$/g, ""))
        .filter((token) => token && !bareExts.has(token)),
    ),
  ]
  return { extFilter, tokens }
}

function sizeText(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function loadFileState(file) {
  try {
    return new Map(Object.entries(JSON.parse(fs.readFileSync(file, "utf8"))))
  } catch {
    return new Map()
  }
}

function saveFileState(file, state) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(Object.fromEntries(state), null, 2))
  } catch {}
}

function stamp() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, "0")
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

function mimeExt(mime) {
  const value = String(mime).toLowerCase()
  if (value.includes("jpeg") || value.includes("jpg")) return "jpg"
  if (value.includes("webp")) return "webp"
  if (value.includes("gif")) return "gif"
  if (value.includes("bmp")) return "bmp"
  return "png"
}

const IMAGE_PATH_RE = /(?:[A-Za-z]:[\\/]|\/)[^\s"'<>|?*\[\]\r\n]*?\.(?:png|jpe?g|gif|webp|bmp)\b/gi

/** 从一段文本里提取绝对图片路径（Windows / Unix），去重。 */
function imagePaths(text) {
  const found = new Set()
  for (const match of String(text ?? "").matchAll(IMAGE_PATH_RE)) {
    const candidate = path.normalize(match[0].replace(/[),.;:]+$/, ""))
    if (path.isAbsolute(candidate)) found.add(candidate)
  }
  return [...found]
}

/** 递归收集对象里的所有字符串（metadata 里有转义过的路径）。 */
function collectStrings(value, out = [], depth = 0) {
  if (value == null || depth > 6) return out
  if (typeof value === "string") out.push(value)
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, out, depth + 1)
  else if (typeof value === "object") for (const item of Object.values(value)) collectStrings(item, out, depth + 1)
  return out
}

function dirName(location) {
  const directory = location?.directory || ""
  const parts = directory.split(/[\\/]/).filter(Boolean)
  return parts.at(-1) || directory || "?"
}

function label(session) {
  const title = session.title || "(未命名)"
  return `${title} · ${dirName(session.location)}`
}

function permissionDetails(request) {
  const action = request.action || request.request?.action || "unknown"
  const resources = request.resources || request.request?.resources || []
  const message = request.message || request.request?.message || ""
  return { action, resources, message }
}

const TRUE_WORDS = /^(是|对|好|行|可以|要|yes|y|true|1|ok)$/i
const FALSE_WORDS = /^(否|不|不是|不要|不用|no|n|false|0)$/i

function resolveOption(field, text) {
  const options = field.options || []
  if (/^\d+$/.test(text)) {
    const option = options[Number(text) - 1]
    if (option) return option.value
  }
  const exact = options.find((option) => option.value === text || option.label === text)
  if (exact) return exact.value
  if (field.custom) return text
  throw new Error("请回复选项序号")
}

function parseFieldValue(field, text) {
  const value = String(text ?? "").trim()
  if (!value) throw new Error("回答不能为空")

  switch (field.type) {
    case "boolean":
      if (TRUE_WORDS.test(value)) return true
      if (FALSE_WORDS.test(value)) return false
      throw new Error("请回复 是 / 否")
    case "number": {
      const num = Number(value)
      if (!Number.isFinite(num)) throw new Error("请回复数字")
      return num
    }
    case "integer": {
      const num = Number(value)
      if (!Number.isFinite(num)) throw new Error("请回复整数")
      return Math.trunc(num)
    }
    case "multiselect":
      return value
        .split(/[,，、;；\s]+/)
        .filter(Boolean)
        .map((item) => resolveOption(field, item))
    case "string":
      if (field.options?.length) return resolveOption(field, value)
      return value
    default:
      return value
  }
}

export class Bot {
  constructor({ oc, qq, cfg, log }) {
    this.oc = oc
    this.qq = qq
    this.cfg = cfg
    this.log = log
    this.current = null
    this.lastList = []
    this.active = new Set()
    this.pending = new Map()
    this.form = null
    this.cache = new Map()
    this.terminal = new Map()
    this.fileStatePath = path.join(ROOT, "logs", "files-state.json")
    this.fileState = loadFileState(this.fileStatePath)
    this.fileRequests = new Map()
  }

  // ---------------------------------------------------------------- session

  async meta(sessionID) {
    const hit = this.cache.get(sessionID)
    if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.data
    try {
      const data = await this.oc.session(sessionID)
      this.cache.set(sessionID, { data, at: Date.now() })
      return data
    } catch {
      return null
    }
  }

  async notify(text) {
    if (!this.cfg.allowTargets?.length) return
    for (const userId of this.cfg.allowTargets) {
      try {
        await this.qq.sendPrivate(userId, text)
      } catch (error) {
        this.log("warn", "推送失败: " + error.message)
      }
    }
  }

  /** 通知来自别处时自动把绑定切过去，并返回提示尾注；已是当前会话则无尾注。 */
  follow(sessionID) {
    if (!sessionID || sessionID === this.current) return ""
    const previous = this.current
    this.current = sessionID
    this.log("info", `自动切换会话${previous ? "（原 " + previous + "）" : ""}: ${sessionID}`)
    return "\n\n📌 已自动切换到该会话，直接回复即可"
  }

  /** 未绑定时的默认会话：正在运行的，否则最近更新的（排除子会话）。 */
  async defaultSession() {
    const [all, active] = await Promise.all([
      this.oc.sessions().catch(() => []),
      this.oc.activeSessions().catch(() => ({})),
    ])
    const activeIds = new Set(Object.keys(active || {}))
    const sessions = (all || []).filter((session) => !session.parentID)
    const running = sessions.find((session) => activeIds.has(session.id))
    if (running) return running
    return sessions.slice().sort((a, b) => (b.time?.updated || 0) - (a.time?.updated || 0))[0] || null
  }

  async watched(sessionID) {
    if (sessionID === this.current) return true
    const meta = await this.meta(sessionID)
    if (!meta) return false
    if (meta.parentID && !this.cfg.notify.subagents) return false
    return true
  }

  // ----------------------------------------------------------------- files

  maxFileCount(options) {
    const raw = Number(options.fileMaxCount)
    return Number.isFinite(raw) && raw >= 0 ? raw : 6
  }

  /** 从 assistant 的工具调用里收集 write/edit 过的文件路径（diff 在非 git 目录里为空时很有用）。 */
  async toolFilePaths(sessionID, directory, { limit = 80, currentTurnOnly = false } = {}) {
    const messages = await this.oc.messages(sessionID, { limit: Math.min(limit, 200), order: "desc" }).catch((error) => {
      this.log("warn", "读取会话消息失败: " + error.message)
      return []
    })
    const files = []
    for (const message of messages) {
      if (currentTurnOnly && message.type === "user") break
      for (const part of message.content || []) {
        if (part.type !== "tool") continue
        const name = part.name || part.tool || ""
        if (!["write", "edit", "create", "write_file"].includes(name)) continue
        const input = part.state?.input || {}
        const rawList = Array.isArray(input.files) ? input.files : [input.path || input.filePath || input.file_path || input.file]
        for (const raw of rawList) {
          if (typeof raw !== "string" || !raw.trim()) continue
          const absolute = path.isAbsolute(raw) ? raw : path.resolve(directory, raw)
          files.push(path.normalize(absolute))
        }
      }
    }
    return files
  }

  /** 收集会话可发送的文件候选：会话 diff、最近 write/edit 产出的文件、工具截图。 */
  async collectFileCandidates(sessionID, meta, { explicit = false } = {}) {
    const options = this.cfg.notify
    const extensions = new Set((options.fileExtensions || []).map((ext) => String(ext).toLowerCase()))
    const directory = meta?.location?.directory || ""
    const maxBytes = Number(options.fileMaxBytes) || 4 * 1024 * 1024
    const candidates = []
    const tooBig = []
    const seenPaths = new Set()

    const addPath = (file, forceImage) => {
      try {
        const absolute = path.resolve(file)
        if (seenPaths.has(absolute)) return
        seenPaths.add(absolute)
        const stat = fs.statSync(absolute)
        if (!stat.isFile() || !stat.size) return
        const fingerprint = `${stat.mtimeMs}:${stat.size}`
        if (stat.size > maxBytes) {
          tooBig.push({ path: absolute, name: path.basename(absolute), size: stat.size, fingerprint })
          return
        }
        candidates.push({
          path: absolute,
          name: path.basename(absolute),
          size: stat.size,
          fingerprint,
          mtimeMs: stat.mtimeMs,
          image: forceImage ?? IMAGE_EXT.has(path.extname(absolute).toLowerCase()),
        })
      } catch {}
    }

    // 1) 会话改动：按扩展名白名单（非 git 目录可能为空）
    if (extensions.size) {
      const changes = await this.oc.diff(sessionID).catch((error) => {
        this.log("warn", "读取会话改动失败: " + error.message)
        return []
      })
      for (const change of changes) {
        if (change.status === "deleted") continue
        const relative = change.file || change.path
        if (!relative) continue
        const absolute = path.isAbsolute(relative) ? relative : path.resolve(directory, relative)
        if (!extensions.has(path.extname(absolute).toLowerCase())) continue
        addPath(absolute)
      }
    }

    // 2) write/edit 工具产出的文件
    const toolFiles = await this.toolFilePaths(sessionID, directory, {
      limit: explicit ? 200 : 80,
      currentTurnOnly: !explicit,
    })
    for (const file of toolFiles) {
      if (!extensions.has(path.extname(file).toLowerCase())) continue
      addPath(file)
    }

    // 3) 工具输出里的图片：截图、浏览器截图，data URI 和落盘路径都收
    for (const shot of await this.toolImages(sessionID)) {
      if (!shot.buffer) {
        addPath(shot.path, true)
        continue
      }
      if (shot.buffer.length > maxBytes) {
        tooBig.push({ name: shot.name, size: shot.buffer.length })
        continue
      }
      candidates.push({
        name: shot.name,
        size: shot.buffer.length,
        image: true,
        buffer: shot.buffer,
        mtimeMs: Date.now(),
      })
    }

    return { candidates, tooBig, maxBytes, extensions }
  }

  /** 发送文件消息和文件本体；返回成功发送的文件数。 */
  async deliverFiles(fresh, { overflow = [], tooBig = [], maxBytes, maxCount, header = "生成文件", overflowNote = "待下次发送" } = {}) {
    if (!fresh.length && !tooBig.length) return 0

    const lines = []
    if (fresh.length) {
      lines.push(
        `📎 ${header}（${fresh.length} 个）：` + fresh.map((file) => `${file.name}（${sizeText(file.size)}）`).join("、"),
      )
    }
    if (overflow.length) {
      lines.push(
        `ℹ️ 另有 ${overflow.length} 个${overflowNote}（单次上限 ${maxCount}）：` +
          overflow.map((file) => `${file.name}（${sizeText(file.size)}）`).join("、"),
      )
    }
    if (tooBig.length) {
      const names = [...new Set(tooBig.map((file) => file.name))]
      lines.push(`⚠️ 超过 ${sizeText(maxBytes)} 未发送：` + names.join("、"))
    }
    await this.notify(lines.join("\n"))

    let sentCount = 0
    for (const file of fresh) {
      let sent = false
      let lastError = null
      for (const userId of this.cfg.allowTargets || []) {
        try {
          await this.qq.sendFile(userId, file.name, file.buffer, file.image ? "image" : "file")
          sent = true
        } catch (error) {
          lastError = error
          this.log("warn", `发送文件失败 ${file.name}: ${error.message}`)
        }
      }
      if (sent) {
        sentCount += 1
        if (file.stateKey) {
          this.fileState.set(file.stateKey, file.stateValue)
          saveFileState(this.fileStatePath, this.fileState)
        }
      } else if (lastError) {
        await this.notify(`⚠️ 文件发送失败：${file.name}（${cut(lastError.message, 200)}）`)
      }
    }
    return sentCount
  }

  /** 执行成功后，把 diff / 工具产出的白名单文件、以及工具产出的截图发到 QQ（按指纹去重）。 */
  async sendSessionFiles(sessionID, meta) {
    const options = this.cfg.notify
    if (!options.files) return
    if (options.files === "request" && !this.fileRequests.get(sessionID)) return

    const { candidates, tooBig: rawTooBig, maxBytes } = await this.collectFileCandidates(sessionID, meta, { explicit: false })

    // 同一版本超限文件只提醒一次，避免每次执行成功都重复提示
    const tooBig = []
    for (const item of rawTooBig) {
      if (!item.path) {
        tooBig.push(item)
        continue
      }
      const fp = `big:${item.fingerprint}`
      if (this.fileState.get(item.path) !== fp) {
        this.fileState.set(item.path, fp)
        saveFileState(this.fileStatePath, this.fileState)
        tooBig.push(item)
      }
    }

    // 去重：图片按内容哈希，其他按路径 + mtime/size
    let fresh = []
    const pending = new Set()
    for (const candidate of candidates) {
      let buffer = candidate.buffer
      if (!buffer) {
        try {
          buffer = fs.readFileSync(candidate.path)
        } catch {
          continue
        }
      }
      if (candidate.image) {
        const key = "img:" + createHash("sha1").update(buffer).digest("hex")
        if (pending.has(key) || this.fileState.has(key)) continue
        if (candidate.path && this.fileState.get(candidate.path) === candidate.fingerprint) continue
        pending.add(key)
        fresh.push({ ...candidate, buffer, stateKey: key, stateValue: "sent" })
      } else {
        if (this.fileState.get(candidate.path) === candidate.fingerprint) continue
        fresh.push({ ...candidate, buffer, stateKey: candidate.path, stateValue: candidate.fingerprint })
      }
    }

    // 单次限量：一次任务可能产出上百个文件，全部直发会把 QQ 刷爆；
    // 超出的不发也不记状态，下次执行成功会接着补发。
    const maxCount = this.maxFileCount(options)
    let overflow = []
    if (maxCount > 0 && fresh.length > maxCount) {
      overflow = fresh.slice(maxCount)
      fresh = fresh.slice(0, maxCount)
    }

    await this.deliverFiles(fresh, {
      overflow,
      tooBig,
      maxBytes,
      maxCount,
      header: "生成文件",
      overflowNote: "待下次发送",
    })
  }

  /**
   * 用户直接索要文件（自然语言「把 demo 文件发给我」或 /send）：
   * 在本地匹配并立即发送，不经 OpenCode 模型；明确索要允许重发已发送过的文件。
   */
  async sendRequestedFiles(text = "") {
    const options = this.cfg.notify
    if (!options.files) return "文件回传已关闭（notify.files=false）"

    if (!this.current || !(await this.meta(this.current))) {
      const picked = await this.defaultSession()
      if (!picked) return "还没有会话，先 /new 新建会话或 /list 看看"
      this.current = picked.id
    }
    const sessionID = this.current
    const meta = await this.meta(sessionID)
    const { candidates: all, tooBig, maxBytes, extensions } = await this.collectFileCandidates(sessionID, meta, {
      explicit: true,
    })

    if (!all.length) {
      const names = [...new Set(tooBig.map((file) => file.name))]
      if (names.length) return `当前会话只有超过 ${sizeText(maxBytes)} 的文件未发送：${names.join("、")}`
      const supported = [...extensions].join(" ")
      return `当前会话没有找到可发送的文件${supported ? `（支持类型：${supported}）` : ""}`
    }

    const { extFilter, tokens } = fileRequestFilters(text, extensions)
    let pool = extFilter.size
      ? all.filter((candidate) => extFilter.has(path.extname(candidate.path || candidate.name).toLowerCase()))
      : all.slice()

    if (!pool.length) {
      const names = [...new Set(all.slice().sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0)).map((file) => file.name))].slice(0, 10)
      return `当前会话没有匹配该类型的文件。\n当前会话可发送的文件：\n` + names.map((name) => `- ${name}`).join("\n")
    }

    if (tokens.length) {
      const matched = pool.filter((candidate) => {
        const haystack = (candidate.path || candidate.name).toLowerCase()
        return tokens.some((token) => haystack.includes(token) || candidate.name.toLowerCase().includes(token))
      })
      if (!matched.length) {
        const names = [...new Set(all.slice().sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0)).map((file) => file.name))].slice(0, 10)
        return `没有找到匹配「${tokens.join(" ")}」的文件。\n当前会话可发送的文件：\n` + names.map((name) => `- ${name}`).join("\n")
      }
      pool = matched
    }

    pool.sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0))

    const fresh = []
    const seenImages = new Set()
    for (const candidate of pool) {
      let buffer = candidate.buffer
      if (!buffer) {
        try {
          buffer = fs.readFileSync(candidate.path)
        } catch {
          continue
        }
      }
      if (candidate.image) {
        const key = "img:" + createHash("sha1").update(buffer).digest("hex")
        if (seenImages.has(key)) continue
        seenImages.add(key)
        fresh.push({ ...candidate, buffer, stateKey: key, stateValue: "sent" })
      } else {
        fresh.push({ ...candidate, buffer, stateKey: candidate.path, stateValue: candidate.fingerprint })
      }
    }
    if (!fresh.length) return "没有找到可读取的文件"

    const maxCount = this.maxFileCount(options)
    let overflow = []
    if (maxCount > 0 && fresh.length > maxCount) {
      overflow = fresh.slice(maxCount)
      fresh = fresh.slice(0, maxCount)
    }

    await this.deliverFiles(fresh, {
      overflow,
      tooBig,
      maxBytes,
      maxCount,
      header: "发送文件",
      overflowNote: "可继续发消息获取",
    })
    return ""
  }

  /** 最近几条 assistant 消息里工具产出的图片（read 只读不产出，跳过）。 */
  async toolImages(sessionID) {
    const messages = await this.oc.messages(sessionID, { limit: 12, order: "desc", type: "assistant" }).catch((error) => {
      this.log("warn", "读取会话消息失败: " + error.message)
      return []
    })
    const shots = []
    let seq = 0
    // 只收刚落盘的图片：bash/grep 这类工具可能只是“列出”了一堆老图片路径，
    // 不加时间限制会把整个图片目录都当成新截图发出去。
    const isFreshImage = (file) => {
      try {
        return Date.now() - fs.statSync(file).mtimeMs <= 30 * 60 * 1000
      } catch {
        return false
      }
    }
    for (const message of messages) {
      for (const part of message.content || []) {
        if (part.type !== "tool") continue
        const name = part.name || part.tool || "tool"
        if (name === "read") continue
        for (const item of part.state?.content || []) {
          if (item.type === "file" && typeof item.uri === "string") {
            const match = item.uri.match(/^data:image\/([a-z0-9.+-]+);base64,(.+)$/i)
            if (match) {
              seq += 1
              shots.push({ name: `截图-${stamp()}-${seq}.${mimeExt(match[1])}`, buffer: Buffer.from(match[2], "base64") })
            }
          } else if (item.type === "text" && item.text) {
            for (const file of imagePaths(item.text)) {
              if (isFreshImage(file)) shots.push({ path: file })
            }
          }
        }
        for (const text of collectStrings(part.state?.metadata)) {
          for (const file of imagePaths(text)) {
            if (isFreshImage(file)) shots.push({ path: file })
          }
        }
      }
    }
    return shots
  }

  // ----------------------------------------------------------------- events

  async onEvent(event) {
    if (!event?.type) return
    if (event.type === "server.connected") {
      this.log("info", "OpenCode 事件流已连接")
      return
    }

    const data = event.data || {}
    const sessionID = data.sessionID || event.sessionID || data.form?.sessionID

    if (event.type === "form.created") {
      return this.onFormCreated(sessionID, data)
    }
    if (event.type === "form.replied" || event.type === "form.cancelled") {
      const formID = data.formID || data.id || data.form?.id
      if (this.form && (!formID || this.form.formID === formID)) {
        this.form = null
        this.log("info", `表单已关闭: ${event.type}`)
      }
      return
    }

    if (!sessionID) return

    if (event.type === "permission.asked") {
      return this.onPermissionAsked(sessionID, data)
    }
    if (event.type === "permission.replied") {
      const requestID = data.id || data.requestID || data.request?.id
      if (requestID) this.pending.delete(requestID)
      this.log("info", "权限已答复: " + (requestID || "-"))
      return
    }

    if (!(await this.watched(sessionID))) return
    const meta = await this.meta(sessionID)
    const title = meta ? label(meta) : sessionID

    switch (event.type) {
      case "session.execution.started": {
        if (!this.cfg.notify.started) return
        this.terminal.delete(sessionID)
        const follow = this.follow(sessionID)
        await this.notify(`${STARTED}\n📝 ${title}\n⏱ ${new Date().toLocaleTimeString("zh-CN", { hour12: false })}${follow}`)
        return
      }
      case "session.execution.succeeded": {
        if (!this.cfg.notify.success) return
        this.terminal.set(sessionID, Date.now())
        const follow = this.follow(sessionID)
        const text = await this.oc.lastAssistantText(sessionID).catch(() => "")
        // QQBot 开启 HTML 附件时传完整文本，由通道负责截断正文 + 附完整 HTML；
        // 其他通道（或关闭附件时）才在推送前截断，避免附件里也只剩截断内容。
        const fullTextForAttachment = this.cfg.channel === "qqbot" && this.cfg.qqbot?.htmlFile !== false
        const body = text
          ? fullTextForAttachment
            ? text
            : cut(text, this.cfg.notify.maxChars)
          : "（无文本输出，可用 /log 查看）"
        await this.notify(`${SUCCESS}\n📝 ${title}\n\n${body}${follow}`)
        await this.sendSessionFiles(sessionID, meta)
        return
      }
      case "session.execution.failed": {
        if (!this.cfg.notify.failed) return
        this.terminal.set(sessionID, Date.now())
        const follow = this.follow(sessionID)
        const reason =
          data.error?.message ||
          data.message ||
          data.error?.type ||
          JSON.stringify(data).slice(0, 500)
        await this.notify(`${FAILED}\n📝 ${title}\n\n原因：${cut(reason, 600)}${follow}`)
        return
      }
      case "session.execution.interrupted": {
        this.terminal.set(sessionID, Date.now())
        const follow = this.follow(sessionID)
        await this.notify(`${INTERRUPTED}\n📝 ${title}${follow}`)
        return
      }
      case "session.idle": {
        if (!this.cfg.notify.success) return
        const last = this.terminal.get(sessionID)
        if (last && Date.now() - last < 20000) return
        this.terminal.set(sessionID, Date.now())
        const follow = this.follow(sessionID)
        await this.notify(`${IDLE}\n📝 ${title}${follow}`)
        return
      }
      case "session.tool.failed": {
        if (!this.cfg.notify.toolFailed) return
        const name = data.name || data.tool || "tool"
        const reason = data.error?.message || data.message || ""
        const follow = this.follow(sessionID)
        await this.notify(`⚠️ 工具失败：${name}\n📝 ${title}${follow}\n${cut(reason, 400)}`)
        return
      }
      default:
        return
    }
  }

  async onPermissionAsked(sessionID, data) {
    if (!this.cfg.notify.permission) return
    const request = data.request || data
    const requestID = request.id || data.requestID || data.id
    const { action, resources, message } = permissionDetails(request)
    if (requestID) {
      this.pending.set(requestID, { sessionID, action, resources, message, at: Date.now() })
    }
    if (!(await this.watched(sessionID))) return
    const meta = await this.meta(sessionID)
    const title = meta ? label(meta) : sessionID
    const follow = this.follow(sessionID)
    const resource = resources
      .map((item) => (typeof item === "string" ? item : JSON.stringify(item)))
      .join("\n")
    await this.notify(
      `${LOCK}\n📝 ${title}\n动作：${action}\n${resource ? "资源：\n" + cut(resource, 500) + "\n" : ""}${
        message ? "说明：" + cut(message, 300) + "\n" : ""
      }\n回复 /ok 允许一次，/always 永久允许，/no 拒绝${follow}`,
    )
  }

  // ------------------------------------------------------------------- forms

  /** 启动/重连后补推待回答和待授权，避免桥接重启期间漏掉阻塞项。 */
  async resync() {
    try {
      const sessions = await this.oc.sessions()
      const active = await this.oc.activeSessions().catch(() => ({}))
      const interesting = sessions.filter((s) => active?.[s.id] || s.id === this.current).slice(0, 8)

      for (const session of interesting) {
        const forms = await this.oc.formList(session.id).catch(() => [])
        const pendingForms = forms.filter((f) => !f.state || f.state.status === "pending")
        if (pendingForms.length) {
          await this.onFormCreated(session.id, { formID: pendingForms.at(-1).id })
        }

        const perms = await this.oc.pendingPermissions(session.id).catch(() => [])
        if (perms.length) {
          for (const req of perms) {
            const { action, resources, message } = permissionDetails(req)
            if (req.id) this.pending.set(req.id, { sessionID: session.id, action, resources, message, at: Date.now() })
          }
          const meta = await this.meta(session.id)
          const title = meta ? label(meta) : session.id
          const { action, resources } = permissionDetails(perms[0])
          const follow = this.follow(session.id)
          await this.notify(
            `🔐 需要授权（补推）\n📝 ${title}\n动作：${action}\n${resources.length ? "资源：\n" + cut(resources.join("\n"), 400) + "\n" : ""}回复 /ok 允许一次，/always 永久允许，/no 拒绝${follow}`,
          )
        }
      }
    } catch (error) {
      this.log("warn", "补推待办失败: " + error.message)
    }
  }

  async onFormCreated(sessionID, data) {
    try {
      let formID = data.formID || data.id || data.form?.id
      const sid = data.sessionID || sessionID
      if (!formID) {
        const list = await this.oc.formList(sid)
        formID = list.at(-1)?.id
      }
      if (!formID) return

      const detail = await this.oc.formGet(sid, formID)
      if (!detail || detail.state?.status !== "pending") return
      if (this.form?.formID === formID) return

      const fields = (detail.fields || []).filter((field) => !field.hidden)
      if (!fields.length) return

      this.form = {
        sessionID: sid,
        formID,
        title: detail.title || "需要你回答",
        fields,
        index: 0,
        answers: {},
      }
      const meta = await this.meta(sid)
      const who = meta ? label(meta) : sid
      const follow = this.follow(sid)
      this.log("info", `表单待回答: ${formID} @ ${sid}`)
      await this.notify(`❓ ${this.form.title}\n📝 ${who}\n\n${this.promptFormField()}${follow}`)
    } catch (error) {
      this.log("warn", "处理表单失败: " + error.message)
    }
  }

  promptFormField() {
    const form = this.form
    if (!form) return ""
    const field = form.fields[form.index]
    if (!field) return ""
    const lines = [`【${form.index + 1}/${form.fields.length}】${field.title || field.key}`]
    if (field.description) lines.push(field.description)
    if (field.options?.length) {
      field.options.forEach((option, index) => {
        lines.push(`${index + 1}. ${option.label}${option.description ? ` — ${option.description}` : ""}`)
      })
      lines.push(field.custom ? "回复序号，或直接输入自定义内容" : "回复序号")
    } else if (field.type === "boolean") {
      lines.push("回复 是 / 否")
    } else {
      lines.push("直接回复内容")
    }
    return lines.join("\n")
  }

  async answerForm(text) {
    const form = this.form
    if (!form) return "当前没有待回答的问题"
    const field = form.fields[form.index]
    if (!field) {
      this.form = null
      return "当前没有待回答的问题"
    }

    let value
    try {
      value = parseFieldValue(field, text)
    } catch (error) {
      return `❗ ${error.message}\n\n${this.promptFormField()}`
    }

    form.answers[field.key] = value
    form.index += 1
    if (form.index < form.fields.length) return this.promptFormField()

    const answers = form.answers
    const { sessionID, formID } = form
    this.form = null
    try {
      await this.oc.formReply(sessionID, formID, answers)
      return `✅ 已提交回答，任务继续\n${Object.entries(answers).map(([k, v]) => `· ${k} = ${Array.isArray(v) ? v.join(", ") : v}`).join("\n")}`
    } catch (error) {
      this.log("warn", "提交表单失败: " + error.message)
      return "❌ 提交回答失败：" + error.message
    }
  }

  async cancelForm() {
    if (!this.form) return "当前没有待回答的问题"
    const { sessionID, formID } = this.form
    this.form = null
    await this.oc.formCancel(sessionID, formID, "已从 QQ 取消").catch(() => {})
    return "已取消该问题"
  }

  // ------------------------------------------------------------------- chat

  async onMessage(event) {
    if (!this.cfg.allowTargets?.length) {
      if (this.cfg.channel === "qqbot") {
        this.log(
          "info",
          `未配置白名单，收到消息: type=${event.messageType} openid=${event.userId} group=${event.groupId || "-"}`,
        )
      }
      if (this.cfg.channel === "qqbot" && event.messageType === "private" && event.reply) {
        await event.reply(
          `白名单还没配置。\n你的 openid：\n${event.userId}\n\n把它填到 config.json 的 qqbot.allowOpenids 后重启桥接。`,
        ).catch(() => {})
      }
      return
    }
    if (event.userId && event.userId === event.selfId) return

    const userOK = this.cfg.allowTargets.includes(String(event.userId))
    const groupOK = event.messageType === "group" && this.cfg.allowTargets.includes(String(event.groupId))
    if (!userOK && !groupOK) {
      this.log("info", `忽略未授权消息: user=${event.userId} group=${event.groupId ?? "-"}`)
      return
    }

    const text = event.text.trim()
    if (!text) return

    let reply
    try {
      if (text.startsWith("/")) {
        reply = await this.command(text, event)
      } else if (this.form) {
        reply = await this.answerForm(text)
      } else if (looksLikeFileRequest(text)) {
        reply = await this.sendRequestedFiles(text)
      } else if (this.cfg.plainTextAsPrompt) {
        reply = await this.say(text)
      } else {
        return
      }
    } catch (error) {
      this.log("error", "命令失败: " + error.message)
      reply = "❌ " + error.message
    }
    if (reply) {
      const send = event.reply || ((text) => this.qq.reply(event, text))
      await send(reply).catch((error) => this.log("warn", "回复失败: " + error.message))
    }
  }

  async command(text, event) {
    const [, rawName, ...rest] = text.match(/^\/(\S+)\s*([\s\S]*)$/) || []
    const name = (rawName || "").toLowerCase()
    const args = rest.join(" ").trim()

    switch (name) {
      case "help":
      case "h":
        return this.help()
      case "list":
      case "ls":
        return this.list()
      case "use":
        return this.use(args)
      case "cur":
        return this.cur()
      case "status":
      case "st":
        return this.status()
      case "say":
      case "s":
        return this.say(args)
      case "stop":
        return this.stop()
      case "ok":
        return this.answer("once")
      case "always":
        return this.answer("always")
      case "no":
      case "reject":
        return this.answer("reject")
      case "pending":
        return this.listPending()
      case "form":
        return this.form ? this.promptFormField() : "当前没有待回答的问题"
      case "formcancel":
      case "cancel":
        return this.cancelForm()
      case "diff":
        return this.diff()
      case "send":
        return this.sendRequestedFiles(args)
      case "log":
        return this.showLog(args)
      case "new":
        return this.create(args)
      case "usage":
        return this.usage()
      case "ping":
        return this.ping()
      default:
        return `未知指令 /${name}，发送 /help 查看用法`
    }
  }

  help() {
    return [
      "OpenCode QQ 桥接",
      "",
      "/list            列出最近会话",
      "/use [序号|标题]  绑定当前会话（不带参数自动选最近会话）",
      "/cur             查看当前绑定",
      "/status          当前会话状态",
      "/say <内容>       向当前会话发消息（也可直接发普通文本）",
      "/stop            中断当前执行",
      "/ok /always /no  允许一次 / 永久允许 / 拒绝权限请求",
      "/pending         查看待授权 / 待回答",
      "/form            重发当前问题",
      "/cancel          取消当前问题",
      "/diff            查看当前会话改动",
      "/send [关键词|后缀] 直接发送当前会话生成的文件（也可直接说「把文件发给我」）",
      "/log [n]         最近 n 条消息",
      "/new [目录]       新建会话",
      "/usage           额度用量",
      "/ping            检查服务连通",
    ].join("\n")
  }

  async refreshList() {
    const [all, active] = await Promise.all([this.oc.sessions(), this.oc.activeSessions()])
    this.lastList = all.slice(0, 12)
    this.active = new Set(Object.keys(active || {}))
    return this.lastList
  }

  async list() {
    const items = await this.refreshList()
    if (!items.length) return "没有会话"
    const lines = items.map((session, index) => {
      const flag = this.active.has(session.id) ? "●" : "○"
      const bound = session.id === this.current ? "*" : " "
      return `${bound}${index + 1}. ${flag} ${label(session)} · ${ago(session.time?.updated)}`
    })
    return ["会话（● 运行中，* 已绑定）", ...lines, "", "用 /use <序号> 绑定"].join("\n")
  }

  async use(args) {
    if (!args) {
      const picked = await this.defaultSession()
      if (!picked) return "没有会话，用 /list 看看"
      this.current = picked.id
      return `已绑定最近会话：${label(picked)}\nID：${picked.id}`
    }

    const all = await this.oc.sessions().catch(() => [])
    this.lastList = all.slice(0, 12)

    let target = null
    if (/^\d+$/.test(args)) {
      target = this.lastList[Number(args) - 1] || null
    } else {
      target =
        all.find((session) => session.id === args) ||
        all.find((session) => session.id.startsWith(args)) ||
        all.find((session) => (session.title || "").includes(args)) ||
        null
    }
    if (!target) return "没找到匹配的会话，先 /list 看看"

    this.current = target.id
    return `已绑定：${label(target)}\nID：${target.id}`
  }

  async cur() {
    if (!this.current) return "还没有绑定会话，先 /list 再 /use <序号>"
    const meta = await this.meta(this.current)
    return meta ? `当前：${label(meta)}\nID：${meta.id}` : `当前 ID：${this.current}（会话不存在？）`
  }

  async status() {
    if (!this.current) return "还没有绑定会话，先 /list 再 /use <序号>"
    const meta = await this.meta(this.current)
    if (!meta) return "会话不存在或已被删除"
    const active = await this.oc.activeSessions().catch(() => ({}))
    const running = Boolean(active?.[meta.id])
    const tokens = meta.tokens || {}
    return [
      `📝 ${meta.title || "(未命名)"}`,
      `📁 ${meta.location?.directory || "?"}`,
      `状态：${running ? "● 运行中" : "○ 空闲"}${meta.outcome ? ` / 上次 ${meta.outcome}` : ""}`,
      `模型：${meta.model?.providerID || "?"}/${meta.model?.id || "?"}`,
      `Agent：${meta.agent || "?"}`,
      `Token：in ${tokens.input ?? 0} / out ${tokens.output ?? 0} / 缓存 ${tokens.cache?.read ?? 0}`,
      `更新：${ago(meta.time?.updated)}`,
      `ID：${meta.id}`,
    ].join("\n")
  }

  async say(text) {
    if (!text) return "用法：/say <内容>"
    let autoNote = ""
    if (!this.current || !(await this.meta(this.current))) {
      const picked = await this.defaultSession()
      if (!picked) return "还没有会话，先 /new 新建会话或 /list 看看"
      this.current = picked.id
      autoNote = `\n\n📌 已自动绑定会话：${label(picked)}`
      this.log("info", `自动绑定会话: ${picked.id}`)
    }
    await this.oc.prompt(this.current, text)
    // 每条新指令重新判定：说了才发文件，没说就不发
    this.fileRequests.set(this.current, wantsFiles(text))
    return "已发送，执行开始后会把进度推到 QQ" + autoNote
  }

  async stop() {
    if (!this.current) return "还没有绑定会话"
    const result = await this.oc.interrupt(this.current)
    const interrupted = result?.interrupted ?? result?.data?.interrupted
    return interrupted ? "已请求中断" : "当前没有正在执行的任务"
  }

  async answer(decision) {
    if (!this.current) return "还没有绑定会话"
    let requestID = null
    for (const [id, item] of this.pending) {
      if (item.sessionID === this.current) requestID = id
    }
    if (!requestID) {
      const rows = await this.oc.pendingPermissions(this.current).catch(() => [])
      requestID = rows?.[0]?.id || null
    }
    if (!requestID) return "当前没有待授权请求"
    await this.oc.replyPermission(this.current, requestID, decision)
    this.pending.delete(requestID)
    const labelText = { once: "已允许一次", always: "已永久允许", reject: "已拒绝" }[decision]
    return `${labelText}（${requestID}）`
  }

  async listPending() {
    const lines = []
    if (this.form) {
      lines.push(`❓ 待回答：${this.form.title}（回复 /form 重发，/cancel 取消）`)
    }
    if (this.pending.size) {
      for (const [id, item] of this.pending) {
        const meta = await this.meta(item.sessionID)
        lines.push(
          `🔐 ${item.action} @ ${meta ? label(meta) : item.sessionID}\n  ${cut(item.resources.join(" "), 200)}\n  ID ${id}`,
        )
      }
      lines.push("", "先绑定会话再 /ok 或 /no")
    }
    return lines.length ? lines.join("\n") : "没有待授权或待回答的请求"
  }

  async diff() {
    if (!this.current) return "还没有绑定会话"
    const files = await this.oc.diff(this.current)
    if (!files.length) return "当前会话没有文件改动"
    const lines = files.slice(0, 20).map((file) => `${file.status === "added" ? "A" : file.status === "deleted" ? "D" : "M"} +${file.additions} -${file.deletions}  ${file.file}`)
    const more = files.length > 20 ? `\n…共 ${files.length} 个文件` : ""
    return ["改动文件：", ...lines].join("\n") + more
  }

  async showLog(args) {
    if (!this.current) return "还没有绑定会话"
    const limit = Math.min(Math.max(Number(args) || 6, 1), 20)
    const rows = await this.oc.messages(this.current, { limit, order: "desc" })
    if (!rows.length) return "没有消息"
    const lines = []
    for (const message of rows.slice().reverse()) {
      if (message.type === "user") {
        lines.push(`👤 ${cut(message.text, 200)}`)
      } else if (message.type === "assistant") {
        const text = (message.content || [])
          .filter((part) => part.type === "text")
          .map((part) => part.text)
          .join("\n")
        if (text) lines.push(`🤖 ${cut(text, 400)}`)
        const tools = (message.content || []).filter((part) => part.type === "tool")
        if (tools.length) lines.push(`   🔧 ${tools.map((tool) => tool.name || tool.tool || "tool").join(", ")}`)
      }
    }
    return lines.length ? lines.join("\n\n") : "这段时间只有工具调用，没有文本"
  }

  async create(args) {
    const directory = args || (this.current ? (await this.meta(this.current))?.location?.directory : "") || process.cwd()
    const session = await this.oc.createSession(directory)
    if (!session?.id) return "创建失败"
    this.cache.set(session.id, { data: session, at: Date.now() })
    this.current = session.id
    return `已新建并绑定：${label(session)}\nID：${session.id}`
  }

  async usage() {
    const data = await this.oc.usage()
    if (!data) return "没有额度信息"
    const lines = []
    if (data.go) lines.push(`Go：${data.go.percent ?? "-"}%${data.go.limited ? "（已限流）" : ""}`)
    for (const budget of data.budgets || []) {
      lines.push(`预算 ${budget.id}：$${Number(budget.spent ?? 0).toFixed(2)} / $${Number(budget.limit ?? 0).toFixed(2)}`)
    }
    return lines.length ? lines.join("\n") : "没有可显示的额度"
  }

  async ping() {
    const info = await this.oc.info()
    return `OpenCode ${info?.version} 在线 · ${info?.hostname || ""}\n${(info?.urls || []).join("\n")}`
  }
}
