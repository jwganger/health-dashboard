# install-autodeploy.ps1 — run ONCE. After this, changes reach the Pi on their own.
#
#   powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\OneDrive\health-dashboard\scripts\install-autodeploy.ps1"
#
# Registers a Scheduled Task for your user (no admin needed) that runs
# autodeploy.ps1 every 2 minutes while you're logged in, with no window popping
# up. Then does one deploy straight away so you can see it working.
#
# To remove it later:  add  -Remove  to the command above.
param([switch]$Remove)
$ErrorActionPreference = "Stop"

$TaskName = "Health Dashboard auto-deploy"
$Script   = Join-Path $PSScriptRoot "autodeploy.ps1"

if ($Remove) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Auto-deploy removed." -ForegroundColor Yellow
  exit 0
}

# conhost --headless runs PowerShell with no window at all (Windows 11), so there
# is no flash on screen every two minutes.
$action  = New-ScheduledTaskAction -Execute "conhost.exe" `
  -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$Script`""
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
  -RepetitionInterval (New-TimeSpan -Minutes 2)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger `
  -Settings $settings -Principal $principal -Force | Out-Null

Write-Host "Auto-deploy installed. It checks for changes every 2 minutes." -ForegroundColor Green
Write-Host "Doing one deploy now so you can see it work..." -ForegroundColor Cyan
$ErrorActionPreference = "Continue"
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $Script -Force
Write-Host ""
Write-Host "Log: $env:LOCALAPPDATA\health-dashboard\autodeploy.log" -ForegroundColor DarkGray
