@echo off
title Mobile Control Center Pro
set "ROOT_DIR=%~dp0"
set "APP_DIR=%~dp0control-center"
set "URL=http://127.0.0.1:4545"

:: Auto-update from GitHub if this folder is linked to a Git remote
where git >nul 2>&1
if not errorlevel 1 (
    if exist "%ROOT_DIR%.git" (
        pushd "%ROOT_DIR%"
        git remote get-url origin >nul 2>&1
        if not errorlevel 1 (
            echo Checking GitHub for latest updates...
            git fetch origin main --quiet >nul 2>&1
            for /f %%i in ('git rev-list --count HEAD..origin/main 2^>nul') do set "BEHIND=%%i"
            if defined BEHIND (
                if not "%BEHIND%"=="0" (
                    echo New update found (%BEHIND% change(s))! Updating automatically...
                    git pull --ff-only origin main
                    :: Restart running server so new code takes effect immediately
                    powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*server.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1
                    timeout /t 1 /nobreak >nul
                )
            )
        )
        popd
    )
)

:: Check if server is already running
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing '%URL%/api/health' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if errorlevel 1 (
    echo Starting Mobile Control Center Pro engine...
    start "Mobile Control Center Engine" /min cmd /c "cd /d "%APP_DIR%" && node server.js"
    timeout /t 2 /nobreak >nul
)

:: Open in Chrome Desktop App Mode (falls back to Edge or default browser)
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%LocalAppData%\Google\Chrome\Application\chrome.exe"

if exist "%CHROME%" (
    start "" "%CHROME%" --app="%URL%" --window-size=1360,860
    exit /b 0
)

set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"

if exist "%EDGE%" (
    start "" "%EDGE%" --app="%URL%" --window-size=1360,860
    exit /b 0
)

start "" "%URL%"
