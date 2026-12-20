@echo off
REM Double-click this (or run it) to push the latest code to the Pi and restart the app.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update.ps1"
echo.
pause
