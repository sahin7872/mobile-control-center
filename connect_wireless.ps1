param(
    [switch]$TurnScreenOff
)

$ErrorActionPreference = "SilentlyContinue"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$LastIpFile = Join-Path $ScriptDir "last_ip.txt"
$TargetDeviceId = "HUX4ZDEYEU8DT8HA"

function Find-Tool($name) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $wingetMatch = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\Genymobile.scrcpy*" -Recurse -Filter "$name.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($wingetMatch) { return $wingetMatch.FullName }
    return $null
}

$adb = Find-Tool "adb"
$scrcpy = Find-Tool "scrcpy"

if (-not $adb -or -not $scrcpy) {
    Write-Host "[ERROR] adb or scrcpy not found. Please install scrcpy." -ForegroundColor Red
    Read-Host "Press Enter to exit"
    exit 1
}

function Get-ConnectedWirelessDevice {
    $lines = & $adb devices -l 2>$null
    foreach ($line in $lines) {
        if ($line -match '^(\d+\.\d+\.\d+\.\d+:\d+)\s+device\b') {
            return $Matches[1]
        }
        if ($line -match '^(adb-[^\s]+)\s+device\b') {
            return $Matches[1]
        }
    }
    return $null
}

function Get-MdnsWirelessTarget {
    $lines = & $adb mdns services 2>$null
    $fallback = $null
    foreach ($line in $lines) {
        if ($line -match '(\S+)\s+_adb-tls-connect\._tcp\s+(\d+\.\d+\.\d+\.\d+:\d+)') {
            $serviceName = $Matches[1]
            $endpoint = $Matches[2]
            if ($serviceName -like "*$TargetDeviceId*") {
                return $endpoint
            }
            if (-not $fallback) {
                $fallback = $endpoint
            }
        }
    }
    return $fallback
}

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "   OPPO CPH2665 Wireless Controller" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Ensure ADB server is running
& $adb start-server | Out-Null

# 1. Check if already connected wirelessly
$serial = Get-ConnectedWirelessDevice

# 2. Try auto-discovering via Android Wireless Debugging (mDNS)
if (-not $serial) {
    Write-Host "Searching for phone over Wi-Fi (Wireless Debugging)..." -ForegroundColor Yellow
    for ($i = 1; $i -le 5; $i++) {
        $endpoint = Get-MdnsWirelessTarget
        if ($endpoint) {
            Write-Host "Found phone at $endpoint - connecting..." -ForegroundColor Green
            $res = & $adb connect $endpoint 2>&1
            Write-Host $res
            Start-Sleep -Milliseconds 600
            $serial = Get-ConnectedWirelessDevice
            if ($serial) { break }
        }
        Start-Sleep -Seconds 1
    }
}

# 3. Fallback: try saved IP on port 5555
if (-not $serial -and (Test-Path $LastIpFile)) {
    $lastIp = (Get-Content $LastIpFile -Raw).Trim()
    if ($lastIp) {
        Write-Host "Trying saved IP $lastIp`:5555..." -ForegroundColor Yellow
        & $adb connect "$lastIp`:5555" 2>&1 | Out-Null
        Start-Sleep -Milliseconds 600
        $serial = Get-ConnectedWirelessDevice
    }
}

# 4. Fallback: check if USB is connected and auto-enable Wi-Fi
if (-not $serial) {
    $usbLines = & $adb devices -l 2>$null
    $usbSerial = $null
    foreach ($line in $usbLines) {
        if ($line -match '^([A-Za-z0-9]+)\s+device\b') {
            $usbSerial = $Matches[1]
            break
        }
    }
    if ($usbSerial) {
        Write-Host "USB device ($usbSerial) detected. Switching to Wi-Fi mode..." -ForegroundColor Yellow
        $route = & $adb -s $usbSerial shell ip route 2>$null
        if ($route -match 'src\s+(\d+\.\d+\.\d+\.\d+)') {
            $phoneIp = $Matches[1]
            & $adb -s $usbSerial tcpip 5555 | Out-Null
            Start-Sleep -Seconds 2
            & $adb connect "$phoneIp`:5555" | Out-Null
            Start-Sleep -Milliseconds 600
            $serial = Get-ConnectedWirelessDevice
        }
    }
}

if (-not $serial) {
    Write-Host ""
    Write-Host "[!] Phone Wi-Fi-te khuje paoa jayni." -ForegroundColor Red
    Write-Host "Check korun:" -ForegroundColor Yellow
    Write-Host "  1. Phone ar PC eki Wi-Fi / Router-e connected ache kina."
    Write-Host "  2. Phone-e Settings > Developer options > Wireless debugging ON ache kina."
    Write-Host ""
    $choice = Read-Host "Manually IP:Port diye connect korte chan? (e.g. 192.168.0.135:35451) ba Enter chapun"
    if ($choice -and $choice.Trim() -match '^\d+\.\d+\.\d+\.\d+:\d+$') {
        $target = $choice.Trim()
        & $adb connect $target
        Start-Sleep -Milliseconds 600
        $serial = Get-ConnectedWirelessDevice
    }
    if (-not $serial) {
        Write-Host "Connect hoyni. Wireless debugging ON kore abar run korun." -ForegroundColor Red
        Read-Host "Press Enter to exit"
        exit 1
    }
}

# Save IP for future fallback
if ($serial -match '^(\d+\.\d+\.\d+\.\d+):') {
    Set-Content -Path $LastIpFile -Value $Matches[1] -NoNewline
}

Write-Host ""
Write-Host "[OK] Connected wirelessly to $serial" -ForegroundColor Green
Write-Host "Starting scrcpy..." -ForegroundColor Cyan

$scrcpyArgs = @(
    "-s", $serial,
    "--window-title", "CPH2665 Wireless Controller",
    "--stay-awake"
)
if ($TurnScreenOff) {
    $scrcpyArgs += "--turn-screen-off"
}

& $scrcpy @scrcpyArgs
