# _stop-watchers.ps1 -- DEPRECATED SHIM. Forwards to kit.ps1 (do not add matching logic here).
#
# WHY THIS BECAME A SHIM (2026-10-07):
#   The first version of this file carried its OWN process-matching logic, and it had two real defects:
#     (a) it took the FIRST script-looking token -- but node's command line is `"node.exe" "script.mjs"`,
#         and cmd.exe wrappers come first too, so a real watchdog could be MISSED;
#     (b) a DSH shell runs as `powershell.exe -Command "<the whole script text>"`. When that text merely
#         MENTIONS a watchdog filename, the shell ITSELF matched as a watchdog -- so `stop` could kill
#         the caller (the classic self-kill signature: exit code 4294967295).
#   The reverse test that "passed" had only exercised the HAPPY path (a clean `powershell -File ...`
#   invocation), never the ADVERSARY (the caller's own shell in -Command form). See RUNTIME.md.
#
#   => Two matchers WILL drift. So this file no longer matches anything: it forwards to kit.ps1,
#      which owns the single matcher (entry-script token scan + harness-process exclusion).
#
# USAGE (unchanged for existing callers):
#   powershell -File _stop-watchers.ps1          # dry run (lists what would be stopped)
#   powershell -File _stop-watchers.ps1 -Go      # actually stop
#
# NOTE: pure ASCII on purpose -- a .ps1 containing non-ASCII written as UTF-8 without BOM is a
# guaranteed crash under Windows PowerShell 5.1.

[CmdletBinding()]
param([switch]$Go)

$ErrorActionPreference = 'Stop'

# Locate kit.ps1: beside this file (repo layout: chain/_stop-watchers.ps1 -> ../kit.ps1),
# or at the canonical repo path.
$candidates = @(
    (Join-Path $PSScriptRoot 'kit.ps1'),
    (Join-Path $PSScriptRoot '..\kit.ps1'),
    'D:\dsh\n2v-kit\kit.ps1'
)
$kit = $null
foreach ($c in $candidates) {
    if (Test-Path $c) { $kit = (Resolve-Path $c).Path; break }
}

if (-not $kit) {
    Write-Host "ERROR: kit.ps1 not found. Looked in:" -ForegroundColor Red
    foreach ($c in $candidates) { Write-Host "  $c" }
    Write-Host "This shim has no matching logic of its own by design -- see the header." -ForegroundColor Yellow
    exit 2
}

Write-Host "[_stop-watchers.ps1] deprecated shim -> forwarding to kit.ps1 stop watchdog" -ForegroundColor DarkGray

if ($Go) { & powershell -ExecutionPolicy Bypass -File $kit stop watchdog }
else { & powershell -ExecutionPolicy Bypass -File $kit stop watchdog -DryRun }

exit $LASTEXITCODE
