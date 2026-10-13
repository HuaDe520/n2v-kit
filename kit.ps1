# kit.ps1 -- ONE control entry point for every resident process of this kit.
#
# WHY THIS EXISTS (user complaint, verbatim):
#   "the watchdog also gets started by the agent on its own, and after I close the agent
#    I have no way to stop the watchdog by hand"  /  "the confirm panel, the gate and the
#    watchdog have no unified management".
#   Root cause: 4 resident things live in 3 different places, each started by a different
#   ad-hoc command, and the detached watchdogs had no stop path at all.
#
# USAGE:
#   powershell -ExecutionPolicy Bypass -File kit.ps1 status
#   powershell -ExecutionPolicy Bypass -File kit.ps1 start  [name|all]
#   powershell -ExecutionPolicy Bypass -File kit.ps1 stop   [name|all]
#   powershell -ExecutionPolicy Bypass -File kit.ps1 restart [name|all]
#   powershell -ExecutionPolicy Bypass -File kit.ps1 stop all -DryRun     # plan only, no action
#
# NAMES: workbench | workshop | comfy | watchdog | all
#
# DESIGN RULES (each learned the hard way -- do not "simplify" them away):
#  1) LIVENESS IS A TCP CONNECT, NOT A PROCESS. Experience #132 (4): "curl --retry cannot cure
#     a process that is alive but hung", and a watchdog-era note that Get-NetTCPConnection can
#     silently return nothing. So: process table AND a real TCP connect, reported separately.
#  2) STOP ANCHORS ON THE ENTRY SCRIPT, NEVER ON A BARE KEYWORD. Experience #39 / #132 (3):
#     matching a command line by substring also matches the CALLER's own command line, so you
#     kill yourself (exit code 4294967295, and every later statement silently never runs).
#     A token only counts if it ENDS in .mjs/.ps1/.js and the whole token matches the anchored
#     entry pattern -- the same rule as the existing _stop-watchers.ps1, reused, not reinvented.
#  3) self is excluded explicitly, by PID, in addition to rule 2.
#  4) START ESCAPES THE CALLER'S JOB OBJECT via Win32_Process.Create (WmiPrvSE.exe is a service),
#     so the service survives a DSH restart. Same mechanism as start-workbench-escaped.ps1.
#  5) EVERY ACTION PRINTS STATE BEFORE AND AFTER, so the user can SEE that it really stopped.
#  6) -DryRun performs zero mutations: it prints the exact command lines it would run.
#
# NOTE: pure ASCII on purpose. A .ps1 holding non-ASCII and saved as BOM-less UTF-8 is a
# guaranteed crash on Windows PowerShell 5.1 (experience #39 / #104 / #132 (1) / encoding-paths.md).
# This machine has NO pwsh 7 -- only powershell.exe 5.1.

[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet('status', 'start', 'stop', 'restart', 'help')]
    [string]$Action = 'status',

    [Parameter(Position = 1)]
    [string]$Target = 'all',

    [switch]$DryRun
)

$ErrorActionPreference = 'Continue'

# ---------------------------------------------------------------------------
# Fixed locations of this machine (absolute; never rely on cwd -- experience #115)
# ---------------------------------------------------------------------------
$ProjectDir   = 'D:\dsh\n2v-projects\' + [char]0x9AD8 + [char]0x6B66 + [char]0x4E07 + [char]0x65CF + [char]0x6211 + [char]0x5728 + [char]0x6A21 + [char]0x62DF + [char]0x4E2D + [char]0x98DE + [char]0x5347 + [char]0x672A + [char]0x6765
$SkillWorkbench = 'C:\Users\Administrator\.agents\skills\novel-to-video\tools\serve-workbench.mjs'
$NvmNode        = 'C:\nvm4w\nodejs\node.exe'
$StvServer      = 'D:\dsh\script-to-video-ui\stv-server.mjs'
$ComfyRestart   = 'D:\dsh\comfy-restart-accel.ps1'
$PSexe          = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$WorkbenchLog   = 'D:\dsh\script-to-video-ui\n2v-workbench.log'
$WorkshopLog    = 'D:\dsh\script-to-video-ui\stv-server.log'

function Resolve-NodeExe {
    if (Test-Path $NvmNode) { return $NvmNode }
    return 'node'
}

# ---------------------------------------------------------------------------
# Entry-script anchored process matching (see DESIGN RULE 2)
# ---------------------------------------------------------------------------
$WatchEntryPatterns = @(
    '_watchdog\.mjs',
    '_t\d+-night-watch\.mjs',
    '_t\d+-render-watch\.mjs',
    '_t\d+-watch[a-z0-9-]*\.ps1',
    '_t\d+-handoff-when-ready\.ps1'
)
$WatchEntryRe = ($WatchEntryPatterns -join '|')

# Returns the entry script token of a command line, or $null.
#
# Two defects were found here by the reverse test (2026-10-07, fake watchdog _t99):
#  a) "first script-looking token" is WRONG. The real node process command line is
#       "C:\nvm4w\nodejs\node.exe"  "D:\...\_t99-night-watch.mjs"
#     and a cmd.exe wrapper (cmd /c ""node.exe" "script" >> log) can also appear first, so the
#     first token is node.exe / cmd.exe, never the entry script.
#  b) a token split on whitespace keeps embedded quotes (node.exe" / script.mjs"); Trim('"')
#     only strips the ends, so the trailing quote broke the '.mjs$' anchor.
# Fix for both: strip every quote character, then scan ALL tokens and pick the ones that look
# like THIS kit's entry scripts, i.e. an underscore-prefixed script file (_watchdog.mjs,
# _t99-night-watch.mjs, _t27-watch-p014.ps1). Service scripts (serve-workbench.mjs,
# stv-server.mjs) carry no leading underscore, so they are never candidates here.
function Get-EntryTokens {
    param([string]$CommandLine)
    $out = @()
    if (-not $CommandLine) { return $out }
    foreach ($tok in ($CommandLine -split '\s+')) {
        $t = $tok.Replace('"', '').Replace("'", '')
        # Two kinds of entry scripts:
        #   1) private/temporary scripts -- file name STARTS WITH '_' (_watchdog.mjs, _t99-night-watch.mjs, ...)
        #   2) long-running SERVICE scripts -- no underscore, but a FIXED name (serve-workbench.mjs / serve-workshop.mjs)
        # FIX 2026-10-12 (found while acting on the user's request that "the watchdog must be stoppable"):
        #   the original regex only accepted kind 1, but the workbench service is named
        #   'serve-workbench.mjs' (no underscore) => it NEVER matched => status showed
        #   'workbench 8898 ... UP  33764 (port owner is NOT the expected entry script)'
        #   and 'kit stop workbench' could NOT stop it (the port kept serving; verified).
        # WARNING: do NOT drop the underscore requirement entirely -- that would make any agent
        #   shell whose command line merely MENTIONS a .mjs count as a service (the self-kill
        #   trap documented at Test-HarnessProcess below). Only the fixed service names are added.
        if ($t -match '(^|[\\/])_[^\\/]+\.(mjs|ps1|js|cmd)$' -or
            $t -match '(^|[\\/])(serve-workbench|serve-workshop|serve-launcher|stv-server)\.mjs$') { $out += $t }
    }
    return $out
}

# True when this process is a HARNESS/AGENT shell rather than a detached watchdog.
#
# Why this is not optional (learned by reverse test, 2026-10-07, and it produced the classic
# self-kill signature exit code 4294967295):
#   A DSH shell is powershell.exe ... -Command "<entire script text>". When that text mentions an
#   entry script name (e.g. this kit's own verification commands), the shell's command line LOOKS
#   like a watchdog command line, so a plain entry-script match counts the caller's own shell --
#   and also its cmd.exe wrapper. Stopping those kills the agent itself.
#   A REAL detached watchdog is node.exe "D:\...\_tNN-...-watch.mjs" with no -Command switch, so
#   excluding -Command processes costs nothing (the same conclusion the repo's existing
#   _stop-watchers.ps1 reached for '-notmatch -Command').
function Test-HarnessProcess {
    param([string]$CommandLine)
    if (-not $CommandLine) { return $true }
    if ($CommandLine.Contains('-Command')) { return $true }
    if ($CommandLine.Contains('-EncodedCommand')) { return $true }
    if ($CommandLine.Contains('dsh-subprocess-local')) { return $true }
    if ($CommandLine.Contains('runner.js')) { return $true }
    return $false
}

function Get-ProcsByEntryRe {
    param([string]$Pattern)
    $out = @()
    foreach ($p in (Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)) {
        if ($p.ProcessId -eq $PID) { continue }                 # DESIGN RULE 3
        $cl = $p.CommandLine
        if (Test-HarnessProcess -CommandLine $cl) { continue }   # never kill the agent
        foreach ($entry in (Get-EntryTokens $cl)) {
            if ($entry -match $Pattern) {
                $out += [pscustomobject]@{ pid = $p.ProcessId; entry = $entry; cmd = $cl }
                break
            }
        }
    }
    return $out
}

# ComfyUI is a python program: match the entry *script argument* main.py of the ComfyUI tree.
function Get-ComfyProcs {
    $out = @()
    foreach ($p in (Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)) {
        if ($p.ProcessId -eq $PID) { continue }
        $cl = $p.CommandLine
        if (-not $cl) { continue }
        if (Test-HarnessProcess -CommandLine $cl) { continue }
        if ($cl -match 'ComfyUI[\\/]+main\.py' -or ($cl -match 'main\.py' -and $cl -match '--port\s+8188')) {
            $out += [pscustomobject]@{ pid = $p.ProcessId; entry = 'ComfyUI\main.py'; cmd = $cl }
        }
    }
    return $out
}

# ---------------------------------------------------------------------------
# Liveness: real TCP connect (see DESIGN RULE 1)
# ---------------------------------------------------------------------------
function Test-PortOpen {
    param([int]$Port, [int]$TimeoutMs = 700)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne($TimeoutMs, $false)) { return $false }
        $client.EndConnect($iar)
        return $true
    } catch {
        return $false
    } finally {
        try { $client.Close() } catch {}
    }
}

function Get-PortOwner {
    param([int]$Port)
    $c = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
    if ($c.Count -eq 0) { return $null }
    return ($c | Select-Object -First 1).OwningProcess
}

# ---------------------------------------------------------------------------
# Service model
# ---------------------------------------------------------------------------
function Get-Services {
    $node = Resolve-NodeExe
    # Launch form: each service gets its OWN cmd.exe, detached, with a title, launched via
    # 'start "" /b' so the WMI-created process exits immediately instead of lingering as a
    # parent chain. This is the form proven by D:\dsh\script-to-video-ui\run-workbench.cmd /
    # run-stv-server.cmd / start-comfy-escaped.ps1 (plain relative-path cmd lines), and it avoids
    # the cmd-only-listing double-quote rule that 'cmd /c ""exe" "arg"' can trip over.
    # stv-server.mjs REQUIRES STV_OUTPUT_ROOT -- without it the workshop writes to the wrong root.
    $wbCmd = 'cmd /c start "n2v-workbench" /b "' + $node + '" "' + $SkillWorkbench + '" "D:\dsh\n2v-projects" 8898 >> "' + $WorkbenchLog + '" 2>&1'
    $wsCmd = 'cmd /c start "n2v-workshop" /b cmd /c "set STV_OUTPUT_ROOT=D:\dsh\output&&"' + '"' + $node + '" "' + $StvServer + '" >> "' + $WorkshopLog + '" 2>&1'
    $cfCmd = 'cmd /c start "comfy-accel" /b "' + $PSexe + '" -NoProfile -ExecutionPolicy Bypass -File ' + $ComfyRestart

    return @(
        [pscustomobject]@{
            name = 'workbench'; port = 8898; kind = 'svc'
            desc = 'novel-to-video workbench (serve-workbench.mjs)'
            entryRe = 'serve-workbench\.mjs'; startCmd = $wbCmd; agentStarted = $true
        }
        [pscustomobject]@{
            name = 'workshop'; port = 8899; kind = 'svc'
            desc = 'script-to-video workshop UI (stv-server.mjs, needs STV_OUTPUT_ROOT)'
            entryRe = 'stv-server\.mjs'; startCmd = $wsCmd; agentStarted = $true
        }
        [pscustomobject]@{
            name = 'comfy'; port = 8188; kind = 'svc'
            desc = 'ComfyUI (python main.py --use-sage-attention)'
            entryRe = 'ComfyUI[\\/]+main\.py'; startCmd = $cfCmd; agentStarted = $false
        }
        [pscustomobject]@{
            name = 'watchdog'; port = 0; kind = 'guard'
            desc = 'detached watchdogs (_watchdog.mjs / _tNN-*-watch*) -- no stop path of their own'
            entryRe = $WatchEntryRe; startCmd = $null; agentStarted = $true
        }
    )
}

function Select-Services {
    param($All, [string]$Which)
    if (-not $Which -or $Which -eq 'all') { return $All }
    $hit = @($All | Where-Object { $_.name -eq $Which })
    if ($hit.Count -eq 0) {
        Write-Host ("unknown name '{0}' -- valid: {1}, all" -f $Which, (($All | ForEach-Object { $_.name }) -join ' | ')) -ForegroundColor Red
        exit 2
    }
    return $hit
}

# Current observed state of one service.
function Get-SvcState {
    param($svc)
    $st = [pscustomobject]@{
        svc = $svc; portOpen = $false; portPid = $null
        procs = @(); entryCount = 0
    }
    if ($svc.port -gt 0) {
        $st.portOpen = Test-PortOpen -Port $svc.port
        $st.portPid = Get-PortOwner -Port $svc.port
    }
    if ($svc.name -eq 'comfy') {
        $st.procs = @(Get-ComfyProcs)
    } else {
        $st.procs = @(Get-ProcsByEntryRe -Pattern $svc.entryRe)
    }
    $st.entryCount = $st.procs.Count
    return $st
}

function Format-Pid {
    param($v)
    if ($null -eq $v -or $v -eq '') { return '-' }
    return [string]$v
}

# Show only the leaf file name of an entry script. Two reasons: the table stays narrow, and
# PS 5.1 renders CJK paths read back from Win32_Process as mojibake in a GBK console
# (experience #104 (3): the console code page is GBK, so non-ASCII output is unreliable).
function Format-Entry {
    param([string]$p)
    if (-not $p) { return '-' }
    $i = $p.LastIndexOf('\')
    if ($i -ge 0 -and $i -lt ($p.Length - 1)) { return $p.Substring($i + 1) }
    return $p
}

# ---------------------------------------------------------------------------
# status: one table, real liveness
# ---------------------------------------------------------------------------
function Show-Status {
    param($Svcs, [string]$Title = 'SERVICE STATUS')
    $svcs = @($Svcs)
    $states = @()
    foreach ($s in $svcs) { $states += (Get-SvcState -svc $s) }

    Write-Host ''
    Write-Host ('=== ' + $Title + '  (' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ') ===') -ForegroundColor Cyan
    Write-Host ('{0,-10} {1,-6} {2,-8} {3,-8} {4,-9} {5}' -f 'NAME', 'PORT', 'PROC', 'LISTEN', 'VERDICT', 'PID / ENTRY')
    Write-Host ('-' * 96)
    foreach ($st in $states) {
        $svc = $st.svc
        $pidTxt = Format-Pid $st.portPid
        $alive = ($st.entryCount -gt 0) -or ($null -ne $st.portPid)

        if ($svc.kind -eq 'guard') {
            $verdict = if ($st.entryCount -eq 0) { 'clean' } else { 'RUNNING' }
            $state = if ($st.entryCount -eq 0) { 'no' } else { 'yes' }
            $detail = if ($st.entryCount -eq 0) { '-' } else { (($st.procs | ForEach-Object { [string]$_.pid }) -join ',') + '  ' + (($st.procs | ForEach-Object { Format-Entry $_.entry } | Select-Object -Unique) -join ' + ') }
            Write-Host ('{0,-10} {1,-6} {2,-8} {3,-8} {4,-9} {5}' -f $svc.name, '-', $state, '-', $verdict, $detail) -ForegroundColor $(if ($st.entryCount -eq 0) { 'Green' } else { 'Yellow' })
        } else {
            $procTxt = if ($st.entryCount -gt 0) { 'yes' } else { 'no' }
            $listenTxt = if ($st.portOpen) { 'yes' } else { 'no' }
            if ($st.portOpen) {
                $verdict = 'UP'
                $color = 'Green'
            } elseif ($alive) {
                $verdict = 'HUNG'
                $color = 'Red'
            } else {
                $verdict = 'DOWN'
                $color = 'DarkGray'
            }
            $detail = $pidTxt
            if ($st.entryCount -gt 0 -and $null -ne $st.portPid -and ($st.procs | Where-Object { $_.pid -eq $st.portPid })) {
                $detail = 'entry ' + (($st.procs | ForEach-Object { [string]$_.pid }) -join ',')
            } elseif ($st.entryCount -gt 0 -and $null -eq $st.portPid) {
                $detail = 'entry ' + (($st.procs | ForEach-Object { [string]$_.pid }) -join ',') + ' (not listening)'
            } elseif ($st.entryCount -eq 0 -and $null -ne $st.portPid) {
                $detail = $pidTxt + ' (port owner is NOT the expected entry script)'
            }
            Write-Host ('{0,-10} {1,-6} {2,-8} {3,-8} {4,-9} {5}' -f $svc.name, $svc.port, $procTxt, $listenTxt, $verdict, $detail) -ForegroundColor $color
        }
    }
    Write-Host ('-' * 96)
    Write-Host 'PROC=process/entry-script seen   LISTEN=real TCP connect to 127.0.0.1:port   UP=serving   HUNG=alive but not accepting   DOWN=not running'
    Write-Host 'watch-* processes are matched by ENTRY SCRIPT only (never by bare keyword), so this script can not kill itself.'
}

# ---------------------------------------------------------------------------
# start: escape the caller's job object (DESIGN RULE 4)
# ---------------------------------------------------------------------------
# Bounded wait so the AFTER snapshot reflects reality. ComfyUI needs ~8s before 8188 serves
# (comfy-restart-accel.ps1 waits for /system_stats), so "start then immediately print status"
# would otherwise report DOWN and look like a failure. CPU-heavy startup is ComfyUI's business,
# so it gets a longer budget; we only ever print what we actually observe.
function Wait-Ready {
    param([int]$Port, [int]$TimeoutSec)
    if ($Port -le 0) { return $true }
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        if (Test-PortOpen -Port $Port) { return $true }
        Start-Sleep -Milliseconds 1000
    }
    return (Test-PortOpen -Port $Port)
}

function Start-OneService {
    param($svc, [switch]$Dry)
    Write-Host ('  start ' + $svc.name + ' : ' + $svc.desc) -ForegroundColor Cyan
    if ($svc.kind -eq 'guard') {
        Write-Host '    (watchdog is not startable by hand on purpose -- see RUNTIME.md)' -ForegroundColor DarkGray
        return
    }
    if (-not $svc.startCmd) { Write-Host '    no start command defined' -ForegroundColor Red; return }
    Write-Host ('    escaped command line: ' + $svc.startCmd) -ForegroundColor DarkGray
    if ($Dry) { Write-Host '    [DryRun] not executed' -ForegroundColor Yellow; return }
    if ($svc.name -eq 'comfy' -and -not (Test-Path $ComfyRestart)) {
        Write-Host ('    no start command defined (' + $ComfyRestart + ' does not exist)') -ForegroundColor Red; return
    }
    try {
        $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $svc.startCmd }
        if ($r.ReturnValue -eq 0) {
            Write-Host ('    OK  started outside the DSH job object (launcher PID ' + $r.ProcessId + ')') -ForegroundColor Green
        } else {
            Write-Host ('    ERR WMI create failed, ReturnValue=' + $r.ReturnValue) -ForegroundColor Red
            return
        }
    } catch {
        Write-Host ('    ERR WMI create threw: ' + $_.Exception.Message) -ForegroundColor Red
        return
    }
    $budget = if ($svc.name -eq 'comfy') { 300 } else { 20 }
    Write-Host ('    waiting up to ' + $budget + 's for port ' + $svc.port + ' to accept a connection ...') -ForegroundColor DarkGray
    if (Wait-Ready -Port $svc.port -TimeoutSec $budget) {
        Write-Host ('    READY: port ' + $svc.port + ' is accepting connections') -ForegroundColor Green
    } else {
        Write-Host ('    NOT READY after ' + $budget + 's -- check the log referenced above') -ForegroundColor Red
    }
}

# ---------------------------------------------------------------------------
# stop: port owner first, then entry-script anchored sweep (DESIGN RULE 2)
# ---------------------------------------------------------------------------
function Stop-OneService {
    param($svc, [switch]$Dry)
    Write-Host ('  stop ' + $svc.name + ' : ' + $svc.desc) -ForegroundColor Cyan

    $victims = @()
    if ($svc.port -gt 0) {
        $opid = Get-PortOwner -Port $svc.port
        if ($null -ne $opid) {
            $victims += [pscustomobject]@{ pid = [int]$opid; why = ('listening on ' + $svc.port) }
        }
    }
    $procs = @()
    if ($svc.name -eq 'comfy') { $procs = @(Get-ComfyProcs) } else { $procs = @(Get-ProcsByEntryRe -Pattern $svc.entryRe) }
    foreach ($p in $procs) {
        if ($null -eq ($victims | Where-Object { $_.pid -eq $p.pid })) {
            $victims += [pscustomobject]@{ pid = $p.pid; why = ('entry ' + (Format-Entry $p.entry)) }
        }
    }

    if ($victims.Count -eq 0) {
        Write-Host '    nothing to stop (not running)' -ForegroundColor DarkGray
        return
    }
    foreach ($v in $victims) {
        Write-Host ('    would Stop-Process -Id ' + $v.pid + ' -Force   [' + $v.why + ']') -ForegroundColor Yellow
    }
    if ($Dry) { Write-Host '    [DryRun] not executed' -ForegroundColor Yellow; return }

    foreach ($v in $victims) {
        if ($v.pid -eq $PID) { Write-Host '    SKIP self' -ForegroundColor Red; continue }
        try {
            Stop-Process -Id $v.pid -Force -ErrorAction Stop
            Write-Host ('    OK  stopped pid=' + $v.pid) -ForegroundColor Green
        } catch {
            Write-Host ('    ERR cannot stop pid=' + $v.pid + ': ' + $_.Exception.Message) -ForegroundColor Red
        }
    }
}

# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------
if ($Action -eq 'help') {
    Write-Host ''
    Write-Host 'kit.ps1 -- one control entry for workbench(8898) / workshop(8899) / comfy(8188) / watchdog'
    Write-Host ''
    Write-Host '  kit.ps1 status'
    Write-Host '  kit.ps1 start   [workbench|workshop|comfy|watchdog|all]'
    Write-Host '  kit.ps1 stop    [workbench|workshop|comfy|watchdog|all]'
    Write-Host '  kit.ps1 restart [workbench|workshop|comfy|watchdog|all]'
    Write-Host '  add -DryRun to print the plan without doing anything'
    Write-Host ''
    exit 0
}

$all = @(Get-Services)
$sel = @(Select-Services -All $all -Which $Target)

if ($Action -eq 'status') {
    Show-Status -Svcs $sel -Title 'SERVICE STATUS'
    Write-Host ''
    exit 0
}

# Every mutating action prints state BEFORE and AFTER (DESIGN RULE 5).
if ($DryRun) { Write-Host ''; Write-Host '[DryRun] no process will be started or stopped' -ForegroundColor Yellow }
Show-Status -Svcs $sel -Title ('BEFORE ' + $Action)

Write-Host ''
switch ($Action) {
    'start' { foreach ($s in $sel) { Start-OneService -svc $s -Dry:$DryRun } }
    'stop' { foreach ($s in $sel) { Stop-OneService -svc $s -Dry:$DryRun } }
    'restart' {
        foreach ($s in $sel) {
            if ($s.kind -eq 'guard') {
                Write-Host ('  restart ' + $s.name + ' : stop only (watchdogs are start-on-demand)') -ForegroundColor Cyan
                Stop-OneService -svc $s -Dry:$DryRun
            } else {
                Stop-OneService -svc $s -Dry:$DryRun
                if (-not $DryRun) { Start-Sleep -Seconds 3 }
                Start-OneService -svc $s -Dry:$DryRun
            }
        }
    }
}

if (-not $DryRun) { Start-Sleep -Seconds 2 }
Show-Status -Svcs $sel -Title ('AFTER ' + $Action)
Write-Host ''
if ($DryRun) { Write-Host '[DryRun] nothing was changed' -ForegroundColor Yellow; Write-Host '' }
exit 0
