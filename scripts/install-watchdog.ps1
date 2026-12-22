param(
  [string]$TaskName = "opencode-qq-watchdog",
  [switch]$NoStart
)

$ErrorActionPreference = "Stop"

$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$watchdog = Join-Path $root "watchdog.ps1"
if (!(Test-Path -LiteralPath $watchdog)) {
  throw "找不到 watchdog.ps1：$watchdog"
}
if (!(Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Warning "未在 PATH 中找到 node，请先安装 Node.js 22+ 再启动计划任务。"
}

$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f $watchdog)
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Principal $principal `
  -Description "OpenCode 启动时自动拉起 QQ 桥接，并在桥接退出后重启" `
  -Force | Out-Null

if (-not $NoStart) {
  Start-ScheduledTask -TaskName $TaskName
}

Write-Host "已注册计划任务：$TaskName"
Write-Host "  watchdog: $watchdog"
Write-Host "  登录时自动启动；OpenCode 运行时如桥接未运行会自动拉起。"
if ($NoStart) {
  Write-Host "  已指定 -NoStart，未立即启动。"
} else {
  Write-Host "  已尝试启动。可用以下命令查看："
  Write-Host "    Get-ScheduledTask -TaskName $TaskName | Select TaskName,State"
  Write-Host "    Get-Content `"$root\logs\watchdog.log`" -Tail 10"
}
