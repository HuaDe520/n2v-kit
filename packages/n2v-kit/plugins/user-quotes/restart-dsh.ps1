# restart-dsh.ps1 -- truly restart DSH Web (kill the port owner, relaunch with the same command line).
#
# Why: closing the window / reopening the app leaves the old process holding port 3080.
# The new process cannot bind, exits silently, and the running config never changes.
# Observed 2026-11-11: PID 16096 stayed alive from 01:19 while a second instance started at 01:26
# and never listened on 3078-3090.
#
# Usage:
#   pwsh -File D:\dsh\n2v-kit\plugins\user-quotes\restart-dsh.ps1
#
# NOTE: pure ASCII on purpose (experience #39: .ps1 needs BOM or pure ASCII; PS 5.1 reads
# BOM-less UTF-8 as GBK and mangles non-ASCII).
param(
  [int]$Port = 3080,
  [string]$DshBin = "C:\Users\Administrator\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\lib\bin.js"
)

$ErrorActionPreference = 'Stop'

function Get-PortOwner([int]$p) {
  (Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess
}

$owner = Get-PortOwner $Port
if ($owner) {
  $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$owner" -ErrorAction SilentlyContinue
  Write-Host ("Killing PID {0} holding port {1}" -f $owner, $Port)
  if ($proc -and $proc.CommandLine) {
    Write-Host ("  cmdline: " + $proc.CommandLine.Substring(0, [Math]::Min(160, $proc.CommandLine.Length)))
  }
  Stop-Process -Id $owner -Force
} else {
  Write-Host "Port $Port is free, nothing to kill"
}

$deadline = (Get-Date).AddSeconds(15)
while ((Get-PortOwner $Port) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 300 }
if (Get-PortOwner $Port) { throw "Port $Port still in use after 15s" }

Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*dsh*bin.js*web*' } |
  ForEach-Object {
    Write-Host ("Cleaning stale instance PID=" + $_.ProcessId)
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  }

if (-not (Test-Path $DshBin)) { throw "DSH bin.js not found: $DshBin" }
Write-Host "Starting DSH (web --no-open) ..."
Start-Process -FilePath "node" -ArgumentList @(('"' + $DshBin + '"'), 'web', '--no-open') -WindowStyle Hidden

$up = $false
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Milliseconds 500
  if (Get-PortOwner $Port) { $up = $true; break }
}
if (-not $up) { throw "Port $Port did not come up within 60s" }
Write-Host ("Port {0} listening, PID={1}" -f $Port, (Get-PortOwner $Port))

$probe = "http://127.0.0.1:$Port/user-quotes?op=state"
try {
  $r = Invoke-WebRequest -Uri $probe -UseBasicParsing -TimeoutSec 5
  Write-Host ("/user-quotes -> HTTP " + $r.StatusCode)
  Write-Host $r.Content.Substring(0, [Math]::Min(240, $r.Content.Length))
} catch {
  Write-Host ("/user-quotes -> FAILED: " + $_.Exception.Message)
  Write-Host "If 404: the patch row was not composed (next step is the '- insert:' form), not a restart problem."
}
