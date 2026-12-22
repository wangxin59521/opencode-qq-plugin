#!/usr/bin/env node
import net from "node:net"
import { loadConfig } from "./config.js"
import { OpenCode } from "./opencode.js"
import { OneBot } from "./onebot.js"
import { QQBot } from "./qqbot.js"
import { Bot } from "./bot.js"

const LOCK_PORT = Number(process.env.OCQ_LOCK_PORT || 39124)

/** Single-instance guard: second copy exits instead of fighting over the gateway. */
function acquireLock() {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once("error", (error) => resolve(error.code === "EADDRINUSE" ? null : server))
    server.listen(LOCK_PORT, "127.0.0.1", () => resolve(server))
  })
}

const log = (level, message) => {
  const stamp = new Date().toLocaleString("zh-CN", { hour12: false })
  console.log(`[${stamp}] [${level}] ${message}`)
}

async function selftest(cfg) {
  const oc = new OpenCode(cfg.opencode, log)
  const info = await oc.info()
  console.log("OpenCode:", info.version, info.urls?.join(" "))
  const bot = new Bot({ oc, qq: {}, cfg, log })
  console.log("\n--- /list ---\n" + (await bot.list()))
  const first = bot.lastList[0]
  if (first) {
    bot.current = first.id
    console.log("\n--- /status ---\n" + (await bot.status()))
    console.log("\n--- /log 2 ---\n" + (await bot.showLog("2")))
  }
  console.log("\n自检通过。")
}

async function main() {
  const cfg = loadConfig({ log })

  if (process.argv.includes("--selftest")) {
    await selftest(cfg)
    return
  }

  const lock = await acquireLock()
  if (!lock) {
    log("info", `已有实例在运行（锁端口 ${LOCK_PORT}），本次退出`)
    return
  }

  const oc = new OpenCode(cfg.opencode, log)

  let qq
  if (cfg.channel === "qqbot") {
    if (!cfg.qqbot.appId || !cfg.qqbot.clientSecret) {
      throw new Error("channel=qqbot 但缺少 qqbot.appId / qqbot.clientSecret（QQ 开放平台 q.qq.com 获取）")
    }
    qq = new QQBot(cfg.qqbot, log)
  } else if (cfg.channel === "onebot") {
    qq = new OneBot(cfg.onebot, log)
  } else {
    throw new Error(`未知 channel: ${cfg.channel}（可选 onebot / qqbot）`)
  }

  const bot = new Bot({ oc, qq, cfg, log })

  log("info", "OpenCode 服务: " + cfg.opencode.baseUrl)
  log("info", "消息通道: " + cfg.channel + (cfg.channel === "onebot" ? " " + cfg.onebot.url : " (官方 QQ Bot API)"))
  if (!cfg.allowTargets.length) {
    log("warn", "白名单为空：桥接已启动，但只会提示你用哪个 ID 加入白名单，不会执行指令")
  } else {
    log("info", "授权目标: " + cfg.allowTargets.join(", "))
  }

  oc.subscribe(
    (event) => bot.onEvent(event),
    (state, error) => {
      if (state === "error") log("warn", "事件流异常: " + (error?.message || error))
      if (state === "open") log("info", "事件流已建立")
      if (state === "closed") log("warn", "事件流已关闭，准备重连")
    },
  )

  qq.onMessage((event) => bot.onMessage(event))
  qq.connect()

  setTimeout(() => {
    bot.resync().catch((error) => log("warn", "补推待办失败: " + error.message))
  }, 3000)

  const shutdown = () => {
    log("info", "正在退出…")
    oc.close()
    qq.close()
    setTimeout(() => process.exit(0), 300)
  }
  process.on("SIGINT", shutdown)
  process.on("SIGTERM", shutdown)
}

main().catch((error) => {
  log("error", error.stack || error.message)
  process.exit(1)
})
