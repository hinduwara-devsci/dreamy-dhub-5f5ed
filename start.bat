@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Dependencies not found. install npm first.
  pause
  exit /b 1
)
node server.js
pause
