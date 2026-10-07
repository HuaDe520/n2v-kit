# Restart workshop 8899 so stv-server.mjs takes the "image API 4h timeout" change (gen13).
#
# Hard rule 58: judge by PROCESS START TIME vs FILE MTIME. Measured: PID 23192 started 09-11 18:32
# while stv-server.mjs was modified 09-12 00:25 => process older than file => change NOT live,
# the old 300s cap was still running, so the first 4 jobs of _batch-kf-wave1 all reported
# "ComfyUI generate timeout" (the images actually landed on disk anyway).
# Hard rule 58 also says: restart only when the queue is empty (restart cuts in-flight waits).
# Hard rule 38: use WMI escape (Win32_Process.Create) -- DSH's shell lives in a Windows job object,
# so anything started with Start-Process dies together with DSH.
#
# IMPORTANT (hard rule 39): this .ps1 must stay PURE ASCII -- Windows PowerShell 5.1 reads
# BOM-less UTF-8 as GBK and tears the script apart.
$ErrorActionPreference = 'Continue'

Write-Host '=== 1) stop the old workshop (avoid self-match kill: hard rule 39) ==='
$procs = Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'stv-server\.mjs' -and $_.CommandLine -notmatch '\-Command' }
foreach ($p in $procs) {
  Write-Host ("  stop PID {0} (started {1})" -f $p.ProcessId, $p.CreationDate)
  Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
}
Start-Sleep -Seconds 3

Write-Host '=== 2) WMI escape start ==='
$cmd = 'cmd /c "set STV_OUTPUT_ROOT=D:\dsh\output&& cd /d D:\dsh\script-to-video-ui&& node stv-server.mjs > D:\dsh\stv-server.log 2>&1"'
$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd }
Write-Host ("  Win32_Process.Create ReturnValue={0} ProcessId={1}" -f $r.ReturnValue, $r.ProcessId)

Write-Host '=== 3) wait until ready ==='
$ok = $false
foreach ($i in 1..15) {
  Start-Sleep -Seconds 3
  try {
    $resp = Invoke-WebRequest 'http://127.0.0.1:8899/' -TimeoutSec 4 -UseBasicParsing
    if ($resp.StatusCode -eq 200) { Write-Host ("  [{0}] 8899 ready HTTP 200" -f $i); $ok = $true; break }
  } catch { Write-Host ("  [{0}] not up yet" -f $i) }
}
if (-not $ok) { Write-Host '  FAILED after 15 retries -- see D:\dsh\stv-server.log' }

Write-Host '=== 4) re-check process vs file (hard rule 58) ==='
$f = Get-Item 'D:\dsh\script-to-video-ui\stv-server.mjs'
$new = Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'stv-server\.mjs' -and $_.CommandLine -notmatch '\-Command' }
foreach ($p in $new) { Write-Host ("  PID {0} started {1}" -f $p.ProcessId, $p.CreationDate) }
Write-Host ("  file mtime {0}" -f $f.LastWriteTime)
$oldest = ($new | Sort-Object CreationDate | Select-Object -First 1).CreationDate
if ($oldest -and $oldest -gt $f.LastWriteTime) { Write-Host '  OK: process newer than file -- 4h cap is live' }
else { Write-Host '  BAD: still older than file' }
