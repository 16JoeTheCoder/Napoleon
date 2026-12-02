# Windows PowerShell 5.1 SessionStop Hook — Syncs git head & timestamp into .agents/state.md
# Invoke: powershell -NoProfile -ExecutionPolicy Bypass -File .agents/hooks/session_stop.ps1
$ErrorActionPreference = "SilentlyContinue"
$ts = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
$head = if (Test-Path ".git") { (git log -n 1 --oneline) } else { "uninitialized" }
$dirty = if (Test-Path ".git") { (git status --porcelain | Measure-Object).Count } else { 0 }

$content = @"
# Agent Session State

- **Updated:** $ts
- **Last Commit:** $head
- **Uncommitted Files:** $dirty
- **Resume Source:** Read ``log.md`` (bottom entry), check ``git status --short``, and continue ``PLAN.md``.
"@

New-Item -ItemType Directory -Force -Path ".agents" | Out-Null
Set-Content -Path ".agents/state.md" -Value $content -Encoding UTF8
Write-Host "Synced .agents/state.md at $ts" -ForegroundColor Green
