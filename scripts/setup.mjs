#!/usr/bin/env node
import fs from "node:fs"
import path from "node:path"
import readline from "node:readline/promises"
import { stdin as input, stdout as output } from "node:process"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const CONFIG = path.join(ROOT, "config.json")
const EXAMPLE = path.join(ROOT, "config.example.json")

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function loadBase() {
  const example = JSON.parse(fs.readFileSync(EXAMPLE, "utf8"))
  if (!fs.existsSync(CONFIG)) return example
  try {
    const current = JSON.parse(fs.readFileSync(CONFIG, "utf8"))
    return merge(example, current)
  } catch (error) {
    console.warn(`现有 config.json 解析失败（${error.message}），将基于示例重建。`)
    return example
  }
}

function merge(base, patch) {
  if (Array.isArray(base) || typeof base !== "object" || base === null) {
    return patch === undefined ? base : patch
  }
  const out = { ...base }
  for (const [key, value] of Object.entries(patch || {})) {
    out[key] = key in base ? merge(base[key], value) : value
  }
  return out
}

const rl = readline.createInterface({ input, output })
const lines = rl[Symbol.asyncIterator]()
const ask = async (prompt, fallback = "") => {
  const suffix = fallback ? ` [${fallback}]` : ""
  output.write(`${prompt}${suffix}: `)
  const { value, done } = await lines.next()
  if (done) return fallback
  const answer = String(value).trim()
  return answer || fallback
}

try {
  const cfg = loadBase()
  console.log("OpenCode QQ 桥接配置向导")
  console.log("配置只保存在本机 config.json（已加入 .gitignore），不会提交到 GitHub。\n")

  const channel = (await ask("消息通道 qqbot / onebot", cfg.channel || "qqbot")).toLowerCase()
  if (!["qqbot", "onebot"].includes(channel)) {
    throw new Error("channel 只能是 qqbot 或 onebot")
  }
  cfg.channel = channel

  if (channel === "qqbot") {
    console.log("\n官方 QQ Bot 凭证：在 https://q.qq.com/ 创建机器人后获取")
    cfg.qqbot.appId = await ask("AppID", cfg.qqbot.appId || "")
    cfg.qqbot.clientSecret = await ask("AppSecret", cfg.qqbot.clientSecret || "")
    if (!cfg.qqbot.appId || !cfg.qqbot.clientSecret) {
      throw new Error("qqbot 通道必须填写 AppID 和 AppSecret")
    }
    const openids = await ask(
      "允许的 openid（逗号分隔，可留空；首次私聊机器人会返回你的 openid）",
      (cfg.qqbot.allowOpenids || []).join(","),
    )
    cfg.qqbot.allowOpenids = openids
      .split(/[,，\s]+/)
      .map((value) => value.trim())
      .filter(Boolean)
    const markdown = await ask("使用 Markdown 消息？(y/n)", cfg.qqbot.markdown === false ? "n" : "y")
    cfg.qqbot.markdown = !/^n/i.test(markdown)
    const htmlFile = await ask("超长消息转 HTML 附件？(y/n)", cfg.qqbot.htmlFile === false ? "n" : "y")
    cfg.qqbot.htmlFile = !/^n/i.test(htmlFile)
  } else {
    console.log("\nOneBot 11 为遗留通道，需要本机已有 NapCat / OneBot 实现。")
    cfg.onebot.url = await ask("OneBot WebSocket 地址", cfg.onebot.url || "ws://127.0.0.1:3001")
    cfg.onebot.accessToken = await ask("OneBot accessToken（可留空）", cfg.onebot.accessToken || "")
    const users = await ask(
      "允许的 QQ 号（逗号分隔，可留空；填了才允许控制）",
      (cfg.allowUsers || []).join(","),
    )
    cfg.allowUsers = users
      .split(/[,，\s]+/)
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isFinite(value) && value > 0)
  }

  console.log("\nOpenCode 地址和密码默认自动探测（opencode-cli service status / get password），一般无需手填。")
  const manual = await ask("是否手动填写 OpenCode baseUrl 和 password？(y/N)", "n")
  if (/^y/i.test(manual)) {
    cfg.opencode.baseUrl = await ask("OpenCode baseUrl（如 http://127.0.0.1:28894）", cfg.opencode.baseUrl || "")
    cfg.opencode.password = await ask("OpenCode password", cfg.opencode.password || "")
  }

  fs.writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + "\n", "utf8")
  console.log(`\n已写入 ${CONFIG}`)
  console.log("下一步：")
  console.log("  1. npm run selftest 检查能否连上本机 OpenCode")
  console.log("  2. npm start 启动桥接")
  console.log("  3. 需要常驻自启动时运行 npm run install-watchdog（Windows）")
  if (channel === "qqbot" && !cfg.qqbot.allowOpenids.length) {
    console.log("  4. 在 QQ 里私聊机器人发一句「你好」，把回复里的 openid 填进 qqbot.allowOpenids 后重启")
  }
} catch (error) {
  console.error(`\n配置失败：${error.message}`)
  process.exitCode = 1
} finally {
  rl.close()
}
