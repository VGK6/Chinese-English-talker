@echo off
setlocal enabledelayedexpansion
rem ============================================================
rem  stop.bat - stop backend(:8000)/frontend(:5173) started by dev.bat
rem  Strategy: PID files + taskkill /T (tree), then port fallback.
rem  Notes (ASCII only): Chinese docs -> app/docs/README.md
rem ============================================================
for %%i in ("%~dp0..") do set "ROOT=%%~fi"
cd /d "%ROOT%"

set "STOPPED="

rem --- 1. kill by PID files (with process tree) ---
for %%f in (backend frontend) do (
  if exist "scripts\pids\%%f.pid" (
    set /p PID=<"scripts\pids\%%f.pid"
    if defined PID (
      taskkill /PID !PID! /T /F >nul 2>&1 && echo [stop] killed %%f ^(PID !PID!^)
      del /q "scripts\pids\%%f.pid" >nul 2>&1
      set "STOPPED=1"
    )
  )
)

rem --- 2. port fallback: kill any listener still holding 8000/5173 ---
for %%p in (8000 5173) do (
  for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":%%p " ^| findstr LISTENING') do (
    taskkill /PID %%a /T /F >nul 2>&1 && echo [stop] killed leftover listener on port %%p ^(PID %%a^)
    set "STOPPED=1"
  )
)

if not defined STOPPED echo [stop] nothing to stop.
echo [stop] done.
exit /b 0
