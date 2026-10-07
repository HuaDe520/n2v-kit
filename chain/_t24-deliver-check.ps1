# _t24-deliver-check.ps1 -- EP02 delivery battery, one command (gen24). ASCII ONLY (hard rule 39/132).
# WHY: the pre-delivery steps used to live as a sentence in the handoff ("deliver-time: run A, B, C...") --
#      i.e. they depended on someone remembering. Per the repo's own rule, a checklist that only
#      exists in prose degrades into luck. This runner makes it one command.
# RULE: this file must stay pure ASCII. PS 5.1 reads BOM-less UTF-8 as GBK, so any CJK here
#       (even inside a comment) makes the whole script fail with a misleading error.
# NOTE: run ONLY when the v3 products exist. Some steps legitimately fail before that:
#       the music gate exits 2 on purpose when it finds no products -- "not measured" is NOT "passed".
$ErrorActionPreference = 'Continue'
$Proj = $PSScriptRoot
Push-Location $Proj

$results = @()
function Step($name, $block) {
  Write-Host ""
  Write-Host ("=== " + $name + " ===")
  & $block
  $code = $LASTEXITCODE
  $script:results += [pscustomobject]@{ Step = $name; Exit = $code }
  if ($code -ne 0) { Write-Host ("  [FAIL] " + $name + " (exit " + $code + ")") }
  else { Write-Host ("  [ok]   " + $name) }
}

Step 'project-gates (15)'        { powershell -NoProfile -File (Join-Path $Proj '_run-gates.ps1') }
Step 'batch<->assemble preflight' { node (Join-Path $Proj '_t24-preflight-pairs.mjs') }
Step 'attribution quad-check'     { node (Join-Path $Proj '_chk-attribution.mjs') 'ep02' }
Step 'hallucinated-BGM (raw)'     { node (Join-Path $Proj '_t24-music-gate.mjs') }
# gen25: audit the DELIVERED film too, not only the workshop products. The assembly layer drops the
# native audio track on the system-readout shots, so a raw-product verdict cannot describe the film.
# NOTE: this path is a SCREEN, not a hard gate -- its ruler is not yet calibrated for "long silence +
#       short speech" (see experience 138), so it exits 0 and prints shots needing a human listen.
Step 'hallucinated-BGM (film)'    { node (Join-Path $Proj '_t24-music-gate.mjs') ('--film=' + (Join-Path $Proj 'videos\ep02\EP02-full.mp4')) }
Step 'audio/video sync'           { python -X utf8 (Join-Path $Proj '_chk-sync.py') }
Step 'subtitle timing'            { python -X utf8 (Join-Path $Proj '_chk-subtiming.py') }

Write-Host ""
Write-Host "==================== DELIVERY CHECK SUMMARY ===================="
$results | ForEach-Object { "{0,-34} exit={1}" -f $_.Step, $_.Exit }
$bad = @($results | Where-Object { $_.Exit -ne 0 })
if ($bad.Count -eq 0) {
  Write-Host "ALL DELIVERY CHECKS PASS"
} else {
  Write-Host ("$($bad.Count) STEP(S) FAILED -- do NOT deliver yet.")
}
Pop-Location
