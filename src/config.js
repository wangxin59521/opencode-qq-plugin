import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const DEFAULTS = {
  channel: "qqbot",
  opencode: {
    baseUrl: "",
    cliPath: "",
    username: "opencode",
    password: "",
  },
  onebot: {
    url: "ws://127.0.0.1:3001",
    accessToken: "",
  },
  qqbot: {
    appId: "",
    clientSecret: "",
    allowOpenids: [],
    apiBase: "",
    markdown: true,
    htmlFile: true,
    fileThreshold: 1200,
  },
  allowUsers: [],
  allowGroups: [],
  plainTextAsPrompt: true,
  notify: {
    maxChars: 1200,
    started: true,
    success: true,
    failed: true,
    permission: true,
    toolFailed: false,
    subagents: false,
    files: "request",
    fileExtensions: [".html", ".pdf", ".docx", ".ppt", ".pptx", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"],
    fileMaxBytes: 4 * 1024 * 1024,
    fileMaxCount: 6,
  },
}

function merge(base, patch) {
  if (Array.isArray(base) || typeof base !== "object" || base === null) {
    return patch === undefined ? base : patch
  }
  const out = { ...base }
  for (const [k, v] of Object.entries(patch || {})) {
    out[k] = k in base ? merge(base[k], v) : v
  }
  return out
}

function findCli(explicit) {
  if (explicit && fs.existsSync(explicit)) return explicit
  const roots = [
    path.join(process.env.APPDATA || "", "ai.opencode.desktop", "cli"),
    path.join(process.env.LOCALAPPDATA || "", "Programs", "ai.opencode.desktop", "resources", "cli"),
  ]
  const found = []
  for (const root of roots) {
    if (!root || !fs.existsSync(root)) continue
    for (const version of fs.readdirSync(root)) {
      const exe = path.join(root, version, "opencode-cli.exe")
      if (fs.existsSync(exe)) found.push({ exe, at: fs.statSync(exe).mtimeMs })
    }
  }
  found.sort((a, b) => a.at - b.at)
  return found.at(-1)?.exe || ""
}

function cli(cliPath, args) {
  return execFileSync(cliPath, args, {
    encoding: "utf8",
    timeout: 20000,
    windowsHide: true,
  }).trim()
}

/**
 * Fill in baseUrl and password by asking the OpenCode CLI, so the bridge keeps
 * working when the desktop app rotates its generated password.
 */
function resolveEndpoint(cfg, log) {
  const cliPath = findCli(cfg.opencode.cliPath)
  if (!cliPath) {
    log("warn", "找不到 opencode-cli.exe，请在 config.json 填写 opencode.cliPath")
    return
  }
  cfg.opencode.cliPath = cliPath

  if (!cfg.opencode.baseUrl) {
    try {
      const status = cli(cliPath, ["service", "status"])
      const match = status.match(/https?:\/\/[^\s]+/)
      if (match) cfg.opencode.baseUrl = match[0]
    } catch (error) {
      log("warn", "读取 opencode service status 失败: " + error.message)
    }
  }

  if (!cfg.opencode.password) {
    try {
      const password = cli(cliPath, ["service", "get", "password"])
      if (password) cfg.opencode.password = password.split(/\r?\n/)[0].trim()
    } catch (error) {
      log("warn", "读取 opencode 密码失败（可手动填写 opencode.password）: " + error.message)
    }
  }
}

export function loadConfig({ log = () => {} } = {}) {
  const file = path.join(ROOT, "config.json")
  let user = {}
  if (fs.existsSync(file)) {
    try {
      user = JSON.parse(fs.readFileSync(file, "utf8"))
    } catch (error) {
      throw new Error(`config.json 解析失败: ${error.message}`)
    }
  }

  const cfg = merge(DEFAULTS, user)
  resolveEndpoint(cfg, log)

  if (process.env.OCQ_OPENCODE_URL) cfg.opencode.baseUrl = process.env.OCQ_OPENCODE_URL
  if (process.env.OCQ_OPENCODE_PASSWORD) cfg.opencode.password = process.env.OCQ_OPENCODE_PASSWORD
  if (process.env.OCQ_ONEBOT_URL) cfg.onebot.url = process.env.OCQ_ONEBOT_URL
  if (process.env.OCQ_ONEBOT_TOKEN) cfg.onebot.accessToken = process.env.OCQ_ONEBOT_TOKEN
  if (process.env.OCQ_ALLOW_USERS) {
    cfg.allowUsers = process.env.OCQ_ALLOW_USERS.split(",").map((v) => Number(v.trim())).filter(Boolean)
  }
  if (process.env.OCQ_CHANNEL) cfg.channel = process.env.OCQ_CHANNEL
  if (process.env.QQBOT_APP_ID) cfg.qqbot.appId = process.env.QQBOT_APP_ID
  if (process.env.QQBOT_CLIENT_SECRET) cfg.qqbot.clientSecret = process.env.QQBOT_CLIENT_SECRET
  if (process.env.OCQ_ALLOW_OPENIDS) {
    cfg.qqbot.allowOpenids = process.env.OCQ_ALLOW_OPENIDS.split(",").map((v) => v.trim()).filter(Boolean)
  }
  if (process.env.OCQ_QQBOT_API_BASE) cfg.qqbot.apiBase = process.env.OCQ_QQBOT_API_BASE
  if (process.env.OCQ_QQBOT_MARKDOWN) cfg.qqbot.markdown = process.env.OCQ_QQBOT_MARKDOWN !== "0"
  if (process.env.OCQ_QQBOT_HTML) cfg.qqbot.htmlFile = process.env.OCQ_QQBOT_HTML !== "0"
  if (process.env.OCQ_QQBOT_FILE_THRESHOLD) cfg.qqbot.fileThreshold = Number(process.env.OCQ_QQBOT_FILE_THRESHOLD) || 1200

  cfg.allowUsers = (cfg.allowUsers || []).map(Number).filter((v) => Number.isFinite(v) && v > 0)
  cfg.allowGroups = (cfg.allowGroups || []).map(Number).filter((v) => Number.isFinite(v) && v > 0)
  cfg.qqbot.allowOpenids = (cfg.qqbot.allowOpenids || []).map(String).map((v) => v.trim()).filter(Boolean)

  // 统一成字符串白名单，QQ 号和 openid 都能用
  cfg.allowTargets =
    cfg.channel === "qqbot"
      ? cfg.qqbot.allowOpenids
      : cfg.allowUsers.map(String)

  cfg.opencode.baseUrl = String(cfg.opencode.baseUrl || "").replace(/\/+$/, "")
  if (!cfg.opencode.baseUrl) {
    throw new Error("无法确定 OpenCode 服务地址，请设置 opencode.baseUrl（如 http://127.0.0.1:28894）")
  }
  if (!cfg.opencode.password) {
    throw new Error("无法获取 OpenCode 密码，请设置 opencode.password 或确保 opencode-cli 可用")
  }

  return cfg
}
