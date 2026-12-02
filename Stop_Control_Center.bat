@echo off
title Stop Mobile Control Center Pro
echo Stopping Mobile Control Center server and active mirrors...
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*control-center*server.js*' -or $_.CommandLine -like '*server.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
taskkill /IM scrcpy.exe /F >nul 2>&1
echo Stopped.
timeout /t 2 /nobreak >nul
