<#
  n2v-kit installer (Windows PowerShell 5.1 compatible, ASCII only)
  Installs the n2v toolchain into a DSH profile without assuming any absolute path.

  What it does
    1. resolves KIT root (this script's folder, or -KitPath)
    2. writes user-level env vars N2V_KIT / N2V_PROJECTS / N2V_OUTPUT / N2V_UI
    3. links every plugin package into <profile>\node_modules\@dsh-local\<pkg>  (junction)
    4. links the skill folders into %USERPROFILE%\.agents\skills\<name>         (junction)
    5. prints the exact next steps (cordis line + restart + verify)

  It never edits cordis.patch.yml unless you pass -Patch.

  Examples
    powershell -ExecutionPolicy Bypass -File install.ps1
    powershell -ExecutionPolicy Bypass -File install.ps1 -KitPath D:\src\n2v-kit -Patch
#>
[CmdletBinding()]
param(
  [string]$KitPath = '',
  [string]$Profile = '',
  [string]$ProjectsRoot = '',
  [string]$OutputRoot = '',
  [string]$UiRoot = '',
  [switch]$Patch,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'

function Say($m) { Write-Host $m }
function Fail($m) { Write-Host "FAILED: $m" -ForegroundColor Red; exit 1 }
function MkLink($target, $link) {
  if (Test-Path -LiteralPath $link) {
    if (-not $Force) { Say ("  skip (exists): " + $link); return }
    cmd /c rmdir "$link" 2>$null | Out-Null
  }
  $parent = Split-Path -Parent $link
  if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
  cmd /c mklink /J "$link" "$target" | Out-Null
  if ($LASTEXITCODE -ne 0) { Fail ("mklink /J " + $link + " -> " + $target) }
  Say ("  linked: " + $link)
}

# ---------- 1. roots ----------
if (-not $KitPath) { $KitPath = Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not (Test-Path (Join-Path $KitPath 'kit.mjs'))) { Fail ("not a kit root (no kit.mjs): " + $KitPath) }
$KitPath = (Resolve-Path $KitPath).Path.TrimEnd('\')

if (-not $ProjectsRoot) { $ProjectsRoot = Join-Path (Split-Path -Parent $KitPath) 'n2v-projects' }
if (-not $OutputRoot)   { $OutputRoot   = Join-Path (Split-Path -Parent $KitPath) 'output' }
if (-not $UiRoot)       { $UiRoot       = Join-Path (Split-Path -Parent $KitPath) 'script-to-video-ui' }

Say ("KIT      = " + $KitPath)
Say ("PROJECTS = " + $ProjectsRoot)
Say ("OUTPUT   = " + $OutputRoot)
Say ("UI       = " + $UiRoot)

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Fail 'node.exe not found in PATH (need Node 20+)' }
Say ("node     = " + $node.Source)

# ---------- 2. env vars (user level, so future shells inherit) ----------
foreach ($kv in @(@('N2V_KIT', $KitPath), @('N2V_PROJECTS', $ProjectsRoot), @('N2V_OUTPUT', $OutputRoot), @('N2V_UI', $UiRoot))) {
  [Environment]::SetEnvironmentVariable($kv[0], $kv[1], 'User')
  Set-Item -Path ("env:" + $kv[0]) -Value $kv[1]
  Say ("env " + $kv[0] + " = " + $kv[1])
}
if (-not (Test-Path $ProjectsRoot)) { New-Item -ItemType Directory -Path $ProjectsRoot -Force | Out-Null; Say 'created projects root' }
if (-not (Test-Path $OutputRoot)) { New-Item -ItemType Directory -Path $OutputRoot -Force | Out-Null; Say 'created output root' }

# ---------- 3. profile plugins ----------
if (-not $Profile) {
  $dshHome = $env:DSH_HOME
  if (-not $dshHome) { $dshHome = Join-Path $env:USERPROFILE '.dsh' }
  $Profile = Join-Path $dshHome 'profiles\web'
  if (-not (Test-Path $Profile)) { $Profile = Join-Path $dshHome 'profiles' }
}
Say ''
Say ("profile  = " + $Profile)
if (-not (Test-Path $Profile)) { Say '  (profile folder does not exist yet - run DSH once, then re-run this installer)' }

$scope = Join-Path $Profile 'node_modules\@dsh-local'
if (-not (Test-Path $scope)) { New-Item -ItemType Directory -Path $scope -Force | Out-Null }

$pluginRoot = Join-Path $KitPath 'packages\n2v-kit\plugins'
Get-ChildItem $pluginRoot -Directory | ForEach-Object {
  MkLink $_.FullName (Join-Path $scope $_.Name)
}

# ---------- 4. skills ----------
$skillsScope = Join-Path $env:USERPROFILE '.agents\skills'
if (-not (Test-Path $skillsScope)) { New-Item -ItemType Directory -Path $skillsScope -Force | Out-Null }
foreach ($name in @('novel-to-video', 'script-to-video', 'aigc-publish', '_common')) {
  $src = Join-Path $KitPath ('skills\' + $name)
  if (Test-Path $src) { MkLink $src (Join-Path $skillsScope $name) }
}

# ---------- 5. optional cordis patch ----------
$cordis = Join-Path $Profile 'cordis.patch.yml'
if ($Patch) {
  if (-not (Test-Path $cordis)) { Say ("WARN: no cordis.patch.yml at " + $cordis + " - skipping -Patch") }
  else {
    $txt = [IO.File]::ReadAllText($cordis)
    if ($txt -match 'n2v-tools/index-v1[0-9]\.js') {
      $txt = [regex]::Replace($txt, 'n2v-tools/index-v1[0-9]\.js', 'n2v-tools/index-v18.js')
      [IO.File]::WriteAllText($cordis, $txt, (New-Object System.Text.UTF8Encoding($false)))
      Say ("patched cordis: " + $cordis + " -> n2v-tools/index-v18.js")
    } elseif ($txt -match 'n2v-tools/index-v18\.js') {
      Say 'cordis already points at index-v18.js'
    } else {
      Say 'cordis has no n2v-tools line - add it manually (see packages/n2v-kit/SWITCH.md)'
    }
  }
}

# ---------- 6. verify ----------
Say ''
Say 'next steps:'
Say '  1) restart DSH (plugins are imported once per process)'
Say ('  2) node "' + (Join-Path $KitPath 'kit.mjs') + '" status')
Say ('  3) node "' + (Join-Path $KitPath 'kit.mjs') + '" start workbench')
Say '  4) in DSH: n2v_service action=status   and   n2v_ctx target=<project>'
Say ''
Say 'DONE.'
