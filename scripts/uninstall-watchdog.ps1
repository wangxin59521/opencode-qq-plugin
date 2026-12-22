param(
  [string]$TaskName = "opencode-qq-watchdog"
)

$ErrorActionPreference = "Stop"

$task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if (-not $task) {
  Write-Host "未找到计划任务：$TaskName"
  return
}

try {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
} catch {}

Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
Write-Host "已移除计划任务：$TaskName"
Write-Host "正在运行的桥接进程不受影响；可手动结束占用 39124 端口的 node 进程。"
