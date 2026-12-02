# Windows PowerShell 5.1 SessionStart Hook — Prints concise resume context for Antigravity
# Invoke: powershell -NoProfile -ExecutionPolicy Bypass -File .agents/hooks/session_start.ps1
$ErrorActionPreference = "SilentlyContinue"
Write-Host "=== ANTIGRAVITY SESSION START ===" -ForegroundColor Cyan
if (Test-Path ".agents/state.md") {
    Get-Content ".agents/state.md"
}
if (Test-Path "log.md") {
    Write-Host "`n--- LATEST LOG.MD ENTRIES ---" -ForegroundColor Yellow
    Get-Content "log.md" -Tail 20
}
if (Test-Path ".git") {
    Write-Host "`n--- GIT STATUS ---" -ForegroundColor Green
    git status --short
    git diff --stat
    git log -n 3 --oneline
}
