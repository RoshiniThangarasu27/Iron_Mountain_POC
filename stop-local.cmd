@echo off
REM Stop the services started by start-local.cmd
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop-local.ps1" %*
