@echo off
title Push Update to GitHub - Mobile Control Center Pro
cd /d "%~dp0"

where git >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Git is not installed on this PC.
    pause
    exit /b 1
)

git remote get-url origin >nul 2>&1
if errorlevel 1 (
    echo [ERROR] GitHub remote "origin" is not connected yet.
    echo Run: git remote add origin https://github.com/USERNAME/REPO.git
    pause
    exit /b 1
)

echo Checking changed files...
git status -s
echo.

set /p MSG="Enter update note (or press Enter for auto message): "
if "%MSG%"=="" set "MSG=Update Mobile Control Center (%DATE% %TIME:~0,5%)"

git add -A
git commit -m "%MSG%"
if errorlevel 1 (
    echo.
    echo No new changes to commit, checking push status...
)

echo Pushing update to GitHub...
git push -u origin main
if errorlevel 1 (
    echo.
    echo [ERROR] Push failed. Check internet connection or GitHub login.
    pause
    exit /b 1
)

echo.
echo [OK] Update published to GitHub! Other PCs will get it automatically.
pause
