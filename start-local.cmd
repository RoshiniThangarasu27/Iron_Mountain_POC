@echo off
REM Start the Doc Ingestion stack locally on Windows (no Docker). Options: -Prod -Reload -SkipInstall -InitDb
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-local.ps1" %*
