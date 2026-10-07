# _stop-watchers.ps1 -- stop every detached watchdog/poller process of this project.
#
# WHY THIS EXISTS (user, 2026-10-07):
#   "the watchdog ... after I close the agent I have no way to stop it manually"
#   Confirmed as a design defect: of 18 watch-style scripts in this project, 4 are
#   "detached start (WMI escape, so it survives a DSH restart -- experience #38, correct in itself)
#    AND the script has no stop path of its own":
#       _watchdog.mjs / _t23-night-watch.mjs / _t27-watch-p014.ps1 / _t27-watch-verify.ps1
#   Detaching severs the parent/child link, so closing the session does not take them down,
#   and the project never had any "stop the watchdog" entry point.
#
# USAGE:
#   powershell -File _stop-watchers.ps1          # dry run: just list what would be stopped
#   powershell -File _stop-watchers.ps1 -Go      # actually stop them
#
# SAFEGUARDS (all learned the hard way):
#  1) EXCLUDE SELF. Scanning processes by a command-line keyword also matches the caller's own
#     command line, so you kill yourself (experience #39 / #132: exit code 4294967295, no hint).
#     Rule #132 ③ explicitly warns that "-notmatch '-Command'" is NOT sufficient on its own.
#     => the authoritative fix is to anchor on the ENTRY SCRIPT, which is what this file does.
#  2) ONLY THE ENTRY SCRIPT COUNTS, not merely the keyword appearing. Otherwise any process that
#     merely MENTIONS these filenames (grep, an editor LSP) would be killed.
#     Same family as experience #133 ("identify drivers by entry script only").
#
# NOTE: pure ASCII on purpose -- a .ps1 containing non-ASCII written as UTF-8 without BOM is a
# guaranteed crash under Windows PowerShell 5.1 (experience #39 / #104 / #132 ①).

[CmdletBinding()]
param([switch]$Go)

$ErrorActionPreference = 'Stop'

$EntryPatterns = @(
    '_watchdog\.mjs',
    '_t\d+-night-watch\.mjs',
    '_t\d+-render-watch\.mjs',
    '_t\d+-watch[a-z0-9-]*\.ps1',
    '_t\d+-handoff-when-ready\.ps1'
)
$entryRe = ($EntryPatterns -join '|')

function Get-Watchers {
    Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
        Where-Object {
            $cl = $_.CommandLine
            if (-not $cl) { return $false }
            if ($_.ProcessId -eq $PID) { return $false }
            foreach ($tok in ($cl -split '\s+')) {
                $t = $tok.Trim('"')
                if ($t -match '\.(mjs|ps1|js)$') { return ($t -match $entryRe) }
            }
            return $false
        }
}

$found = @(Get-Watchers)

Write-Host ""
Write-Host "=== watchdog processes of this project ===" -ForegroundColor Cyan
if ($found.Count -eq 0) {
    Write-Host "  (none running -- clean)" -ForegroundColor Green
} else {
    foreach ($p in $found) {
        $cmd = $p.CommandLine
        if ($cmd.Length -gt 130) { $cmd = $cmd.Substring(0, 130) + '...' }
        Write-Host ("  pid={0,-7} {1}" -f $p.ProcessId, $cmd)
    }
}

if (-not $Go) {
    Write-Host ""
    Write-Host "(dry run) to really stop them:  powershell -File _stop-watchers.ps1 -Go" -ForegroundColor Yellow
    Write-Host ""
    exit 0
}

Write-Host ""
$stopped = 0; $failed = @()
foreach ($p in $found) {
    try {
        Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop
        Write-Host ("  OK  stopped pid={0}" -f $p.ProcessId) -ForegroundColor Green
        $stopped++
    } catch {
        $failed += $p.ProcessId
        Write-Host ("  ERR cannot stop pid={0}: {1}" -f $p.ProcessId, $_.Exception.Message) -ForegroundColor Red
    }
}

Start-Sleep -Milliseconds 700
$left = @(Get-Watchers)
Write-Host ""
Write-Host ("=== done: stopped {0}; still alive {1} ===" -f $stopped, $left.Count) -ForegroundColor Cyan
foreach ($p in $left) { Write-Host ("  WARN still alive pid={0}" -f $p.ProcessId) -ForegroundColor Yellow }
if ($failed.Count) { Write-Host ("  WARN could not stop: {0}" -f ($failed -join ',')) -ForegroundColor Yellow }
Write-Host ""
exit 0
