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
    pause
    exit /b 1
)

echo Checking changed files...
set "HAS_CHANGES="
for /f "delims=" %%i in ('git status -s') do set "HAS_CHANGES=1"

if defined HAS_CHANGES (
    git status -s
    echo.
    set /p MSG="Enter update note (or press Enter for auto message): "
    if "%MSG%"=="" set "MSG=Update Mobile Control Center (%DATE% %TIME:~0,5%)"
    git add -A
    git commit -m "%MSG%"
) else (
    echo All files are already committed. Ready to push to GitHub!
)

echo.
echo Pushing to GitHub (sahin7872/mobile-control-center)...
echo If a GitHub Sign-In window appears, click "Sign in with your browser" (1 time only).
echo.
git push -u origin main
if errorlevel 1 (
    echo.
    echo [ERROR] Push failed. Please sign in with your sahin7872 GitHub account and try again.
    pause
    exit /b 1
)

echo.
echo [OK] Successfully uploaded to https://github.com/sahin7872/mobile-control-center !
echo Other PCs will now receive updates automatically.
pause
