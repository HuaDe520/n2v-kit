# Restart workbench 8898 so serve-workbench.mjs picks up the charset=utf-8 fix (gen19).
#
# Why: serve-workbench.mjs dshCall() sent 'content-type: application/json' WITHOUT charset,
# so fetch ASCII-encoded the body, Chinese project names became "?????", session/create did
# mkdir on a bogus path -> ENOENT -> /api/auto-handoff returned 502. The fix is on disk but
# the RUNNING process still has the old code (hard rule 58: judge by process start vs file mtime).
#
# Hard rule 38: DSH's shell lives in a Windows job object, so Start-Process would die with DSH.
#   Use WMI escape (Win32_Process.Create).
# Hard rule 39: this .ps1 must stay PURE ASCII (PS 5.1 reads BOM-less UTF-8 as GBK).
# Hard rule 39 self-match trap: the caller's own command line contains the keyword, so exclude
#   anything matching '-Command' or we kill ourselves.
param([string]$ProjectDir)
$ErrorActionPreference = 'Continue'

Write-Host '=== 1) locate the running workbench (exclude self-match) ==='
$procs = Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'serve-workbench\.mjs' -and $_.CommandLine -notmatch '\-Command' }
if (-not $procs) { Write-Host '  no workbench process found (will just start one)' }
foreach ($p in $procs) {
  Write-Host ("  stop PID {0} (started {1})" -f $p.ProcessId, $p.CreationDate)
  Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
}
Start-Sleep -Seconds 3

Write-Host '=== 2) WMI escape start (survives DSH restart) ==='
$script = 'C:\Users\Administrator\.agents\skills\novel-to-video\tools\serve-workbench.mjs'
if (-not $ProjectDir) { $ProjectDir = 'D:\dsh\n2v-projects' }
# NOTE: cmd needs the paths quoted. Build with single-quote concatenation so the quotes are
# real characters (NOT backslash-escaped -- backslash is not an escape char in PowerShell,
# and using it produced a literal \" that made node look for a file with quotes in its name).
$cmd = 'cmd /c "cd /d "' + $ProjectDir + '" && node "' + $script + '" "' + $ProjectDir + '" > D:\dsh\workbench.log 2>&1"'
Write-Host ("  cmd: " + $cmd)
$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd }
Write-Host ("  Win32_Process.Create ReturnValue={0} ProcessId={1}" -f $r.ReturnValue, $r.ProcessId)

Write-Host '=== 3) wait until 8898 answers ==='
$ok = $false
foreach ($i in 1..20) {
  Start-Sleep -Seconds 3
  try {
    $resp = Invoke-WebRequest 'http://127.0.0.1:8898/' -TimeoutSec 4 -UseBasicParsing
    if ($resp.StatusCode -eq 200) { Write-Host ("  [{0}] 8898 ready HTTP 200 (len={1})" -f $i, $resp.Content.Length); $ok = $true; break }
  } catch { Write-Host ("  [{0}] not up yet" -f $i) }
}
if (-not $ok) { Write-Host '  FAILED after 20 retries -- see D:\dsh\workbench.log' }

Write-Host '=== 4) hard rule 58: process must be newer than the file ==='
$f = Get-Item $script
$new = Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'serve-workbench\.mjs' -and $_.CommandLine -notmatch '\-Command' }
foreach ($p in $new) { Write-Host ("  PID {0} started {1}" -f $p.ProcessId, $p.CreationDate) }
Write-Host ("  file mtime {0}" -f $f.LastWriteTime)
$oldest = ($new | Sort-Object CreationDate | Select-Object -First 1).CreationDate
if ($oldest -and $oldest -gt $f.LastWriteTime) { Write-Host '  OK: process newer than file -- charset fix is live' }
else { Write-Host '  BAD: process still older than file' }
