@echo off
title BRESERKER
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js is not installed yet.
  echo.
  echo   1. Go to https://nodejs.org and install the LTS version.
  echo   2. Then double-click this file again.
  echo.
  pause
  exit /b 1
)
echo Starting BRESERKER. Leave this window open while you play.
echo.
node server.js
echo.
echo The server stopped. Press any key to close this window.
pause >nul
