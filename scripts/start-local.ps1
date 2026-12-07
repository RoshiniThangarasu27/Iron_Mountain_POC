<#
.SYNOPSIS
    Start the whole Doc Ingestion stack locally on Windows, without Docker.

.DESCRIPTION
    Runs the same services as docker-compose.yml, but as native Windows processes:
      - backend   FastAPI (uvicorn)            -> http://localhost:8000
      - worker    Celery worker (threads pool) -> background extraction / matching
      - frontend  Next.js                      -> http://localhost:3000

    PostgreSQL and Redis are NOT started by this script. Install and run them
    as Windows services first (see "Prerequisites" below). The script checks
    they are reachable before starting anything.

    Settings come from the repo-root .env (same file docker compose uses).
    Variables already set in your shell take precedence over .env.

    Each service opens in its own console window so you can watch its logs.
    Run stop-local.cmd (or scripts\stop-local.ps1) to stop them all.

.NOTES
    Prerequisites:
    - uv          https://docs.astral.sh/uv/   (installs Python 3.12 for you)
                  powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
    - Node.js 22+ https://nodejs.org/
    - PostgreSQL 16 running on localhost:5432 with a user/database matching
                  POSTGRES_USER / POSTGRES_PASSWORD / POSTGRES_DB (default docs/docs/docs).
                  Run with -InitDb once to create them (needs psql on PATH).
    - Redis 7 running on localhost:6379. On Windows use Memurai
                  (https://www.memurai.com/), Redis inside WSL, or any reachable Redis.

.PARAMETER Prod
    Build the frontend and run the production (standalone) server instead of `next dev`.

.PARAMETER Reload
    Run uvicorn with --reload (auto-restart backend on code changes).

.PARAMETER SkipInstall
    Skip `uv sync` and `npm ci`.

.PARAMETER InitDb
    Create the Postgres role and database from .env using psql as -PgSuperUser.

.PARAMETER PgSuperUser
    Superuser used by -InitDb (default: postgres).

.EXAMPLE
    .\start-local.cmd
    .\start-local.cmd -InitDb
    powershell -ExecutionPolicy Bypass -File scripts\start-local.ps1 -Prod
#>
[CmdletBinding()]
param(
    [switch]$Prod,
    [switch]$Reload,
    [switch]$SkipInstall,
    [switch]$InitDb,
    [string]$PgSuperUser = "postgres"
)

$ErrorActionPreference = "Stop"

$RepoRoot    = Split-Path -Parent $PSScriptRoot
$BackendDir  = Join-Path $RepoRoot "backend"
$FrontendDir = Join-Path $RepoRoot "frontend"
$RunDir      = Join-Path $RepoRoot ".local-run"
$PidFile     = Join-Path $RunDir "pids.json"

function Write-Step($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }
function Write-Ok($msg)   { Write-Host "    $msg" -ForegroundColor Green }
function Fail($msg) {
    Write-Host ""
    Write-Host "ERROR: $msg" -ForegroundColor Red
    exit 1
}

function Test-Command($name) { return [bool](Get-Command $name -ErrorAction SilentlyContinue) }

function Test-TcpPort([string]$HostName, [int]$Port, [int]$TimeoutMs = 1500) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $task = $client.ConnectAsync($HostName, $Port)
        return ($task.Wait($TimeoutMs) -and $client.Connected)
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

function Import-DotEnv([string]$Path) {
    if (-not (Test-Path $Path)) { return }
    foreach ($line in Get-Content $Path) {
        $trimmed = $line.Trim()
        if ($trimmed -eq "" -or $trimmed.StartsWith("#")) { continue }
        $idx = $trimmed.IndexOf("=")
        if ($idx -lt 1) { continue }
        $key = $trimmed.Substring(0, $idx).Trim()
        if ($key.StartsWith("export ")) { $key = $key.Substring(7).Trim() }
        $value = $trimmed.Substring($idx + 1).Trim()
        if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) {
            $value = $value.Substring(1, $value.Length - 2)
        }
        # Shell environment wins over .env, like docker compose.
        if (-not (Test-Path "Env:$key")) {
            Set-Item -Path "Env:$key" -Value $value
        }
    }
}

function Set-Default([string]$Key, [string]$Value) {
    if (-not (Test-Path "Env:$Key") -or [string]::IsNullOrEmpty((Get-Item "Env:$Key").Value)) {
        Set-Item -Path "Env:$Key" -Value $Value
    }
}

function Start-ServiceWindow([string]$Name, [string]$WorkDir, [string]$Command) {
    $shell = "powershell.exe"
    if (Test-Command "pwsh") { $shell = "pwsh.exe" }
    $script = "`$Host.UI.RawUI.WindowTitle = 'doc-ingestion: $Name'; Set-Location -LiteralPath '$($WorkDir.Replace("'", "''"))'; Write-Host '> $($Command.Replace("'", "''"))' -ForegroundColor DarkGray; $Command"
    # -EncodedCommand avoids Start-Process quoting problems with spaces/quotes in paths.
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($script))
    $proc = Start-Process -FilePath $shell `
        -ArgumentList @("-NoLogo", "-NoExit", "-ExecutionPolicy", "Bypass", "-EncodedCommand", $encoded) `
        -WorkingDirectory $WorkDir -PassThru
    Write-Ok "$Name started (PID $($proc.Id))"
    return $proc
}

# ---------------------------------------------------------------------------
Write-Step "Checking prerequisites"

if (-not (Test-Command "uv"))   { Fail "uv not found. Install it with:`n  powershell -ExecutionPolicy ByPass -c `"irm https://astral.sh/uv/install.ps1 | iex`"`nthen open a new terminal." }
if (-not (Test-Command "node")) { Fail "Node.js not found. Install Node.js 22+ from https://nodejs.org/" }
if (-not (Test-Command "npm"))  { Fail "npm not found. Reinstall Node.js from https://nodejs.org/" }
Write-Ok "uv $((uv --version) -replace '^uv\s+','')"
Write-Ok "node $(node --version)"

if (Test-Path $PidFile) {
    Fail "Services seem to be running already ($PidFile exists). Run stop-local.cmd first."
}

# ---------------------------------------------------------------------------
Write-Step "Loading configuration"

Import-DotEnv (Join-Path $RepoRoot ".env")

Set-Default "POSTGRES_USER"     "docs"
Set-Default "POSTGRES_PASSWORD" "docs"
Set-Default "POSTGRES_DB"       "docs"
Set-Default "POSTGRES_HOST"     "localhost"
Set-Default "POSTGRES_PORT"     "5432"
Set-Default "REDIS_HOST"        "localhost"
Set-Default "REDIS_PORT"        "6379"
Set-Default "BACKEND_PORT"      "8000"
Set-Default "FRONTEND_PORT"     "3000"
Set-Default "CELERY_CONCURRENCY" "2"
Set-Default "MAX_UPLOAD_SIZE_MB" "25"

# Values the containers get from docker-compose.yml, pointed at localhost instead.
Set-Default "DATABASE_URL"      "postgresql+psycopg2://$($env:POSTGRES_USER):$($env:POSTGRES_PASSWORD)@$($env:POSTGRES_HOST):$($env:POSTGRES_PORT)/$($env:POSTGRES_DB)"
Set-Default "CELERY_BROKER_URL" "redis://$($env:REDIS_HOST):$($env:REDIS_PORT)/0"
Set-Default "UPLOAD_DIR"        (Join-Path $BackendDir "storage\uploads")
Set-Default "CORS_ORIGINS"      "http://localhost:$($env:FRONTEND_PORT)"
Set-Default "NEXT_PUBLIC_API_BASE_URL"  "http://localhost:$($env:BACKEND_PORT)"
Set-Default "NEXT_PUBLIC_MAX_UPLOAD_MB" $env:MAX_UPLOAD_SIZE_MB
$env:NEXT_TELEMETRY_DISABLED = "1"
$env:PYTHONUNBUFFERED = "1"

New-Item -ItemType Directory -Force -Path (Join-Path $env:UPLOAD_DIR "edi_837"), (Join-Path $env:UPLOAD_DIR "eob_835") | Out-Null

Write-Ok "Postgres : $($env:POSTGRES_HOST):$($env:POSTGRES_PORT)/$($env:POSTGRES_DB) (user $($env:POSTGRES_USER))"
Write-Ok "Redis    : $($env:CELERY_BROKER_URL)"
Write-Ok "Uploads  : $($env:UPLOAD_DIR)"
if (-not $env:AZURE_OPENAI_ENDPOINT) { Write-Host "    (Azure OpenAI not configured - EOB extraction will fail until it is set in .env)" -ForegroundColor Yellow }

# ---------------------------------------------------------------------------
Write-Step "Checking PostgreSQL and Redis"

if (-not (Test-TcpPort $env:POSTGRES_HOST ([int]$env:POSTGRES_PORT))) {
    Fail "PostgreSQL is not reachable on $($env:POSTGRES_HOST):$($env:POSTGRES_PORT).`nInstall PostgreSQL 16 (https://www.postgresql.org/download/windows/) and make sure its Windows service is running."
}
Write-Ok "PostgreSQL is reachable"

if (-not (Test-TcpPort $env:REDIS_HOST ([int]$env:REDIS_PORT))) {
    Fail "Redis is not reachable on $($env:REDIS_HOST):$($env:REDIS_PORT).`nInstall Memurai (https://www.memurai.com/) or run Redis in WSL (sudo service redis-server start)."
}
Write-Ok "Redis is reachable"

foreach ($p in @([int]$env:BACKEND_PORT, [int]$env:FRONTEND_PORT)) {
    if (Test-TcpPort "localhost" $p 500) {
        Fail "Port $p is already in use. Stop whatever is using it (docker compose down?) or change BACKEND_PORT / FRONTEND_PORT in .env."
    }
}

if ($InitDb) {
    Write-Step "Creating Postgres role/database (as $PgSuperUser)"
    if (-not (Test-Command "psql")) { Fail "psql not found on PATH. Add PostgreSQL's bin folder (e.g. C:\Program Files\PostgreSQL\16\bin) to PATH." }
    $u = $env:POSTGRES_USER; $pw = $env:POSTGRES_PASSWORD.Replace("'", "''"); $db = $env:POSTGRES_DB
    $sql = @"
DO `$`$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$u') THEN
    CREATE ROLE "$u" LOGIN PASSWORD '$pw';
  END IF;
END `$`$;
"@
    & psql -h $env:POSTGRES_HOST -p $env:POSTGRES_PORT -U $PgSuperUser -d postgres -v ON_ERROR_STOP=1 -c $sql
    if ($LASTEXITCODE -ne 0) { Fail "Could not create role $u." }
    $exists = & psql -h $env:POSTGRES_HOST -p $env:POSTGRES_PORT -U $PgSuperUser -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$db'"
    if ("$exists".Trim() -ne "1") {
        & psql -h $env:POSTGRES_HOST -p $env:POSTGRES_PORT -U $PgSuperUser -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE `"$db`" OWNER `"$u`""
        if ($LASTEXITCODE -ne 0) { Fail "Could not create database $db." }
    }
    Write-Ok "Role '$u' and database '$db' are ready"
}

# ---------------------------------------------------------------------------
if (-not $SkipInstall) {
    Write-Step "Installing backend dependencies (uv sync)"
    Push-Location $BackendDir
    try {
        & uv sync --locked --no-dev
        if ($LASTEXITCODE -ne 0) { Fail "uv sync failed." }
    } finally { Pop-Location }

    Write-Step "Installing frontend dependencies (npm ci)"
    Push-Location $FrontendDir
    try {
        & npm ci --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { Fail "npm ci failed." }
    } finally { Pop-Location }
}

# ---------------------------------------------------------------------------
Write-Step "Applying database migrations"
Push-Location $BackendDir
try {
    & uv run --no-sync alembic upgrade head
    if ($LASTEXITCODE -ne 0) { Fail "alembic upgrade failed. Check DATABASE_URL / Postgres credentials (try -InitDb)." }
} finally { Pop-Location }

if ($Prod) {
    Write-Step "Building frontend (next build)"
    Push-Location $FrontendDir
    try {
        & npm run build
        if ($LASTEXITCODE -ne 0) { Fail "next build failed." }
        # Standalone output needs static assets copied next to server.js (same as the Dockerfile).
        $standalone = Join-Path $FrontendDir ".next\standalone"
        Copy-Item -Recurse -Force (Join-Path $FrontendDir "public") (Join-Path $standalone "public")
        New-Item -ItemType Directory -Force -Path (Join-Path $standalone ".next") | Out-Null
        Copy-Item -Recurse -Force (Join-Path $FrontendDir ".next\static") (Join-Path $standalone ".next\static")
    } finally { Pop-Location }
}

# ---------------------------------------------------------------------------
Write-Step "Starting services"
New-Item -ItemType Directory -Force -Path $RunDir | Out-Null

$backendCmd = "uv run --no-sync uvicorn app.main:app --host 0.0.0.0 --port $($env:BACKEND_PORT)"
if ($Reload) { $backendCmd += " --reload" }

# Celery's default prefork pool does not work on Windows; use threads instead.
$workerCmd = "uv run --no-sync celery -A app.worker.celery_app worker --loglevel=INFO --pool=threads --concurrency=$($env:CELERY_CONCURRENCY)"

if ($Prod) {
    $env:PORT = $env:FRONTEND_PORT
    $env:HOSTNAME = "0.0.0.0"
    $frontendCmd = "node .next\standalone\server.js"
} else {
    $frontendCmd = "npm run dev -- --port $($env:FRONTEND_PORT)"
}

$procs = [ordered]@{}
$procs.backend  = (Start-ServiceWindow "backend"  $BackendDir  $backendCmd).Id
$procs.worker   = (Start-ServiceWindow "worker"   $BackendDir  $workerCmd).Id
$procs.frontend = (Start-ServiceWindow "frontend" $FrontendDir $frontendCmd).Id
$procs | ConvertTo-Json | Set-Content -Path $PidFile -Encoding UTF8

# ---------------------------------------------------------------------------
Write-Step "Waiting for the backend to come up"
$deadline = (Get-Date).AddSeconds(60)
$up = $false
while ((Get-Date) -lt $deadline) {
    try {
        Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "http://localhost:$($env:BACKEND_PORT)/" | Out-Null
        $up = $true; break
    } catch { Start-Sleep -Seconds 1 }
}
if ($up) { Write-Ok "Backend is up" } else { Write-Host "    Backend did not answer within 60s - check its window for errors." -ForegroundColor Yellow }

Write-Host ""
Write-Host "Doc Ingestion is running locally:" -ForegroundColor Green
Write-Host "  Frontend : http://localhost:$($env:FRONTEND_PORT)"
Write-Host "  API      : http://localhost:$($env:BACKEND_PORT)  (docs at /docs)"
Write-Host ""
Write-Host "Stop everything with: stop-local.cmd"
