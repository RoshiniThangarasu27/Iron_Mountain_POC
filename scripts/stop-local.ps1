<#
.SYNOPSIS
    Stop the services started by scripts\start-local.ps1.
#>
$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$RunDir   = Join-Path $RepoRoot ".local-run"
$PidFile  = Join-Path $RunDir "pids.json"

if (-not (Test-Path $PidFile)) {
    Write-Host "Nothing to stop (no $PidFile)." -ForegroundColor Yellow
    exit 0
}

$pids = Get-Content $PidFile -Raw | ConvertFrom-Json
foreach ($prop in $pids.PSObject.Properties) {
    $name = $prop.Name; $id = [int]$prop.Value
    if (Get-Process -Id $id -ErrorAction SilentlyContinue) {
        # /T kills the whole tree: the console window plus uvicorn / celery / node children.
        & taskkill.exe /PID $id /T /F | Out-Null
        Write-Host "Stopped $name (PID $id)" -ForegroundColor Green
    } else {
        Write-Host "$name (PID $id) was not running" -ForegroundColor DarkGray
    }
}

Remove-Item -Force $PidFile
