# OpenCode 启动时自动拉起 QQ 桥接，桥接挂了也会重启。
# 通常由 scripts/install-watchdog.ps1 注册的计划任务在登录时启动。
$ErrorActionPreference = "SilentlyContinue"

$dir = $PSScriptRoot
$logs = Join-Path $dir "logs"
$log = Join-Path $logs "watchdog.log"
$lockPort = 39124

if (!(Test-Path $logs)) { New-Item -ItemType Directory -Path $logs -Force | Out-Null }

function Write-Log($message) {
  $line = "{0} {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $message
  Add-Content -Path $log -Value $line -Encoding utf8
}

function Test-Bridge {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $task = $client.ConnectAsync("127.0.0.1", $lockPort)
    return $task.Wait(800) -and $client.Connected
  } catch {
    return $false
  } finally {
    $client.Dispose()
  }
}

function Test-OpenCode {
  # 桌面端和 CLI 两种进程名都认
  $procs = Get-Process -Name "OpenCode", "opencode-cli" -ErrorAction SilentlyContinue
  return [bool]$procs
}

Write-Log "watchdog 启动 (pid=$PID)"

while ($true) {
  if (Test-OpenCode) {
    if (-not (Test-Bridge)) {
      Write-Log "OpenCode 在运行，桥接不在，启动桥接"
      Start-Process -FilePath "node" `
        -ArgumentList "src\index.js" `
        -WorkingDirectory $dir `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $logs "bridge.log") `
        -RedirectStandardError (Join-Path $logs "bridge.err") | Out-Null
      # 等它起来再继续检查，避免连开多个
      Start-Sleep -Seconds 10
      if (Test-Bridge) { Write-Log "桥接已就绪" } else { Write-Log "桥接启动后仍未就绪，稍后重试" }
    }
  }
  Start-Sleep -Seconds 15
}
