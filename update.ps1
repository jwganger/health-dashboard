# update.ps1 — push the latest code to the Pi and restart the dashboard.
# One command, no passwords (uses your SSH key). Run it after any code change.
#   From PowerShell:  .\update.ps1      (or just double-click update.cmd)
$ErrorActionPreference = "Stop"
### EDIT FOR YOUR INSTALL — these two lines are owner-specific. For a different
### person/Pi (e.g. the wife), set $Pi to her  user@pi-tailscale-name-or-IP  and
### $Local to where her copy of the repo lives.
$Pi    = "piuser@<pi-lan-ip>"
$Local = "$env:USERPROFILE\OneDrive\health-dashboard"

Write-Host ">> Copying code to the Pi..." -ForegroundColor Cyan
scp -r "$Local\app" "$Local\tests" "$Local\scripts" "$Local\package.json" "$Local\tsconfig.json" "${Pi}:~/health-dashboard/"
if ($LASTEXITCODE -ne 0) { Write-Host "!! Copy failed." -ForegroundColor Red; exit 1 }

Write-Host ">> Installing any new deps and restarting the app..." -ForegroundColor Cyan
ssh $Pi "chmod -R u+rwX ~/health-dashboard/app ~/health-dashboard/scripts ~/health-dashboard/tests; chmod +x ~/health-dashboard/scripts/*.sh; cd ~/health-dashboard && npm install --silent && sudo systemctl restart health-dashboard && echo RESTARTED"
if ($LASTEXITCODE -ne 0) { Write-Host "!! Update failed on the Pi." -ForegroundColor Red; exit 1 }

Write-Host ">> Done. Live at http://<pi-lan-ip>:8080" -ForegroundColor Green
