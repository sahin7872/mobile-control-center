@echo off
title Mobile Control Center Pro - First-Time PC Setup
echo ====================================================
echo   Mobile Control Center Pro - New PC Installer
echo ====================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
    echo [1/3] Installing Node.js LTS via winget...
    winget install --id OpenJS.NodeJS.LTS -e --accept-package-agreements --accept-source-agreements
) else (
    echo [1/3] Node.js is already installed.
)

where scrcpy >nul 2>&1
if errorlevel 1 (
    echo [2/3] Installing scrcpy + ADB via winget...
    winget install --id Genymobile.scrcpy -e --accept-package-agreements --accept-source-agreements
) else (
    echo [2/3] scrcpy + ADB is already installed.
)

where git >nul 2>&1
if errorlevel 1 (
    echo [3/3] Installing Git via winget...
    winget install --id Git.Git -e --accept-package-agreements --accept-source-agreements
) else (
    echo [3/3] Git is already installed.
)

echo.
echo Setup complete! Launching Mobile Control Center Pro...
echo (If Node.js or scrcpy was just installed, close and double-click Start_Control_Center.bat once.)
echo.
pause
call "%~dp0Start_Control_Center.bat"
