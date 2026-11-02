@echo off
rem dev.bat - thin wrapper; real start logic lives in dev.ps1
rem Chinese docs: app\docs\README.md
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0dev.ps1"
if errorlevel 1 pause

