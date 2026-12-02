@echo off
rem dev.bat - thin wrapper; real start logic lives in dev.ps1
rem Chinese docs: app\docs\README.md
rem usage: dev.bat       (backend binds 127.0.0.1, PC only)
rem        dev.bat lan   (backend binds 0.0.0.0, phone app can reach http://<PC-IP>:8000 - S6.5 D-01)
set "DEVARG="
if /i "%~1"=="lan" set "DEVARG=-Lan"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0dev.ps1" %DEVARG%
if errorlevel 1 pause
