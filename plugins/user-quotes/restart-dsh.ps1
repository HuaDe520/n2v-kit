# restart-dsh.ps1 -- truly restart DSH Web, and PRINT the authenticated URL.
#
# Why: a bare http://127.0.0.1:3080/ shows "dsh web authentication required";
# the working address carries ?token=... which dsh prints on stdout. When the
# process is launched hidden, that line is lost -- so this script captures it.
#
# Pure ASCII on purpose (experience #39: .ps1 needs BOM or pure ASCII).
param(
  [int]$Port = 3080,
  [string]$DshBin = "C:\Users\Administrator\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\lib\bin.js",
  [string]$Log = "D:\dsh\dsh-web.log",
  [switch]$Open
)

$ErrorActionPreference = 'Stop'

function Get-PortOwner([int]$p) {
  (Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess
}

$owner = Get-PortOwner $Port
if ($owner) {
  Write-Host ("Killing PID {0} holding port {1}" -f $owner, $Port)
  Stop-Process -Id $owner -Force
}
$deadline = (Get-Date).AddSeconds(15)
while ((Get-PortOwner $Port) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 300 }
if (Get-PortOwner $Port) { throw "Port $Port still in use after 15s" }

if (-not (Test-Path $DshBin)) { throw "DSH bin.js not found: $DshBin" }
if (Test-Path $Log) { Remove-Item $Log -Force -ErrorAction SilentlyContinue }

Write-Host "Starting DSH (web --no-open) ..."
$proc = Start-Process -FilePath node -ArgumentList @(('"' + $DshBin + '"'), 'web', '--no-open') `
  -RedirectStandardOutput $Log -RedirectStandardError ($Log + '.err') -PassThru -WindowStyle Hidden

$up = $false
for ($i = 0; $i -lt 120; $i++) {
  Start-Sleep -Milliseconds 500
  if (Get-PortOwner $Port) { $up = $true; break }
}
if (-not $up) { throw "Port $Port did not come up within 60s; see $Log.err" }
Write-Host ("Port {0} listening, PID={1}" -f $Port, (Get-PortOwner $Port))

$url = $null
for ($i = 0; $i -lt 40; $i++) {
  $line = Select-String -Path $Log -Pattern 'dsh web: (http\S+)' -ErrorAction SilentlyContinue | Select-Object -Last 1
  if ($line) { $url = $line.Matches[0].Groups[1].Value; break }
  Start-Sleep -Milliseconds 500
}
if ($url) {
  Write-Host ""
  Write-Host "AUTHENTICATED URL (open this; plain 127.0.0.1 shows 'authentication required'):"
  Write-Host $url
  Set-Content -Path "D:\dsh\dsh-web-url.txt" -Value $url -Encoding ASCII
  if ($Open) { Start-Process $url }
} else {
  Write-Host "Could not find the URL line; check $Log"
}

Write-Host ""
try {
  $r = Invoke-WebRequest -Uri ("http://127.0.0.1:$Port/user-quotes?op=state") -UseBasicParsing -TimeoutSec 5
  Write-Host ("/user-quotes -> HTTP " + $r.StatusCode)
} catch {
  Write-Host ("/user-quotes -> FAILED: " + $_.Exception.Message)
}
