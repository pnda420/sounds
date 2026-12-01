@echo off
title TomWrks Sound - PC-Simulator
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js fehlt: https://nodejs.org & pause & exit /b 1)
node sim\server.js
if errorlevel 1 pause
