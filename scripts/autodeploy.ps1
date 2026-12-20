# autodeploy.ps1 — ship changes to the Pi without anyone pasting a command.
#
# Runs every 2 minutes from a Windows Scheduled Task (install-autodeploy.ps1).
# When the project files have changed since the last successful deploy, and have
# been quiet for a minute (so OneDrive has finished syncing), it runs update.ps1.
#
# Why the laptop and not the Pi: the Pi can't see OneDrive (there's no usable
# OneDrive client for it — see docs/DECISIONS.md 2026-06-18), and only this
# laptop can reach the Pi. So the laptop watches and pushes.
#
# If the Pi is unreachable (you're away from home), nothing is recorded as
# deployed, so it simply tries again on the next run.
param([switch]$Force)
$ErrorActionPreference = "Stop"

$Root    = Split-Path -Parent $PSScriptRoot
$Update  = Join-Path $Root "update.ps1"
$State   = Join-Path $env:LOCALAPPDATA "health-dashboard"
$Stamp   = Join-Path $State "last-deploy.txt"
$Log     = Join-Path $State "autodeploy.log"
$Lock    = Join-Path $State "autodeploy.lock"
New-Item -ItemType Directory -Force -Path $State | Out-Null

function Log($msg) {
  $line = "{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $msg
  Add-Content -Path $Log -Value $line
  Write-Host $line
}

# One run at a time. A lock older than 15 minutes is from a crashed run.
if (Test-Path $Lock) {
  if ((Get-Item $Lock).LastWriteTime -gt (Get-Date).AddMinutes(-15)) { exit 0 }
  Remove-Item $Lock -Force
}
New-Item -ItemType File -Path $Lock -Force | Out-Null

try {
  # Fingerprint exactly what update.ps1 copies.
  $files = @()
  foreach ($d in "app", "scripts", "tests") {
    $p = Join-Path $Root $d
    if (Test-Path $p) { $files += Get-ChildItem -Path $p -Recurse -File | Where-Object { $_.FullName -notmatch "__pycache__" } }
  }
  foreach ($f in "package.json", "tsconfig.json") {
    $p = Join-Path $Root $f
    if (Test-Path $p) { $files += Get-Item $p }
  }
  $files = $files | Sort-Object FullName
  $text  = ($files | ForEach-Object { "{0}|{1}|{2}" -f $_.FullName.Substring($Root.Length), $_.Length, $_.LastWriteTimeUtc.Ticks }) -join "`n"
  $sha   = [System.Security.Cryptography.SHA256]::Create()
  $hash  = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($text))).Replace("-", "")

  $last = if (Test-Path $Stamp) { (Get-Content $Stamp -Raw).Trim() } else { "" }
  if (-not $Force -and $hash -eq $last) { exit 0 }                 # nothing new

  # Wait for things to settle: no file touched in the last 60 seconds.
  $newest = ($files | Measure-Object -Property LastWriteTimeUtc -Maximum).Maximum
  if (-not $Force -and $newest -gt (Get-Date).ToUniversalTime().AddSeconds(-60)) { exit 0 }

  Log "Changes found - deploying to the Pi..."
  # Start-Process with output to files, NOT "& powershell ... 2>&1": in Windows
  # PowerShell 5.1, redirecting a native program's stderr while
  # ErrorActionPreference is Stop turns scp's progress output into a
  # terminating error and the deploy result is lost.
  $outFile = Join-Path $State "last-deploy-out.txt"
  $errFile = Join-Path $State "last-deploy-err.txt"
  $p = Start-Process -FilePath "powershell.exe" -NoNewWindow -Wait -PassThru `
    -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$Update`"") `
    -RedirectStandardOutput $outFile -RedirectStandardError $errFile
  $code = $p.ExitCode
  Get-Content $outFile -ErrorAction SilentlyContinue | Where-Object { $_ -match "RESTARTED|Done|failed|!!" } |
    ForEach-Object { Log "  $_" }
  if ($code -eq 0) {
    Set-Content -Path $Stamp -Value $hash
    Log "Deployed OK."
  } else {
    Log "Deploy failed (exit $code) - will retry next run. Is the laptop on the home network?"
  }
}
catch {
  Log "Error: $($_.Exception.Message)"
}
finally {
  Remove-Item $Lock -Force -ErrorAction SilentlyContinue
}
