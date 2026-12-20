# backup-pull.ps1 — copy the Pi's database backups into your OneDrive folder,
# which Windows then syncs to the OneDrive cloud (off-device safety).
# Runs with no password (uses your SSH key). Scheduled daily, or run anytime.
$ErrorActionPreference = "Stop"
### EDIT FOR YOUR INSTALL — owner-specific. For a different person/Pi (e.g. the
### wife), set $Pi to her  user@pi-tailscale-name-or-IP  and $Dest to her own
### OneDrive backup folder (use a distinct name, e.g. health-backups-wife).
$Pi   = "piuser@<pi-lan-ip>"
$Dest = "$env:USERPROFILE\OneDrive\health-backups"

New-Item -ItemType Directory -Force -Path $Dest | Out-Null
Write-Host ">> Pulling backups from the Pi into OneDrive..." -ForegroundColor Cyan
scp -r "${Pi}:~/health-dashboard/backups/*" "$Dest\"
if ($LASTEXITCODE -ne 0) { Write-Host "!! Pull failed (is the Pi on and reachable?)." -ForegroundColor Red; exit 1 }

$count = (Get-ChildItem "$Dest\*.db" -ErrorAction SilentlyContinue).Count
Write-Host ">> Done. $count backup file(s) now in $Dest" -ForegroundColor Green
Write-Host ">> OneDrive will sync them to the cloud automatically." -ForegroundColor Green
