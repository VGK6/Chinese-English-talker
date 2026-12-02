# dev.ps1 - S0 one-click start (backend :8000 + frontend :5173)
# launched by dev.bat: powershell -NoProfile -ExecutionPolicy Bypass -File dev.ps1
# Hidden background processes (rule 17) + PID files for stop.bat (rule 18, iron-rule sections 6)
# S6.5（D-01）：带 -Lan 时后端绑 0.0.0.0，手机 App/浏览器可直连 PC 后端（默认仍 127.0.0.1）

param(
    [switch]$Lan
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
Write-Host "[dev] workspace: $Root"

function Stop-Started {
    foreach ($name in @('backend', 'frontend')) {
        $pidFile = Join-Path $PSScriptRoot "pids\$name.pid"
        if (Test-Path $pidFile) {
            $proc = Get-Content $pidFile -ErrorAction SilentlyContinue
            if ($proc) { Stop-Process -Id ([int]$proc) -Force -ErrorAction SilentlyContinue }
            Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
        }
    }
}

function Test-PortFree {
    param([int]$Port)
    $listener = $null
    try {
        $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
        $listener.Start()
        return $true
    } catch {
        return $false
    } finally {
        if ($listener) { $listener.Stop() }
    }
}

# 1. check ports 8000 / 5173 (actual bind probe, more reliable than netstat views)
foreach ($port in @(8000, 5173)) {
    if (-not (Test-PortFree $port)) {
        Write-Host "[dev] ERROR: port $port is already in use. Run stop.bat first, or close the process holding it."
        exit 1
    }
}

$pidsDir = Join-Path $PSScriptRoot 'pids'
New-Item -ItemType Directory -Force -Path $pidsDir | Out-Null

# 2. start backend (hidden window, PID file)
$bindHost = if ($Lan) { '0.0.0.0' } else { '127.0.0.1' }
Write-Host "[dev] starting backend (uvicorn ${bindHost}:8000) ..."
$backendDir = Join-Path $Root 'backend'
$backendPython = Join-Path $backendDir '.venv\Scripts\python.exe'
$backendLogs = Join-Path $backendDir 'logs'
New-Item -ItemType Directory -Force -Path $backendLogs | Out-Null
$backend = Start-Process -FilePath $backendPython `
    -ArgumentList '-m', 'uvicorn', 'app.main:app', '--host', $bindHost, '--port', '8000' `
    -WorkingDirectory $backendDir -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $backendLogs 'uvicorn.out.log') `
    -RedirectStandardError (Join-Path $backendLogs 'uvicorn.err.log')
$backend.Id | Out-File -Encoding ascii (Join-Path $pidsDir 'backend.pid')

# 3. wait for backend health
Write-Host '[dev] waiting for http://127.0.0.1:8000/api/health ...'
$ready = $false
for ($i = 0; $i -lt 40; $i++) {
    try {
        $r = Invoke-WebRequest -Uri 'http://127.0.0.1:8000/api/health' -UseBasicParsing -TimeoutSec 2
        if ($r.StatusCode -eq 200) { $ready = $true; break }
    } catch { }
    Start-Sleep -Milliseconds 500
}
if (-not $ready) {
    Write-Host '[dev] ERROR: backend did not become ready. See backend\logs\app.log and uvicorn.err.log'
    Stop-Started
    exit 1
}
Write-Host '[dev] backend ready: http://127.0.0.1:8000/api/health'

# 4. start frontend (hidden window, PID file)
Write-Host '[dev] starting frontend (vite :5173) ...'
$frontendDir = Join-Path $Root 'frontend'
$frontend = Start-Process -FilePath 'npm.cmd' `
    -ArgumentList 'run', 'dev' `
    -WorkingDirectory $frontendDir -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $frontendDir 'dev.out.log') `
    -RedirectStandardError (Join-Path $frontendDir 'dev.err.log')
$frontend.Id | Out-File -Encoding ascii (Join-Path $pidsDir 'frontend.pid')

# 5. wait for frontend
Write-Host '[dev] waiting for http://127.0.0.1:5173 ...'
$ready = $false
for ($i = 0; $i -lt 60; $i++) {
    try {
        $r = Invoke-WebRequest -Uri 'http://127.0.0.1:5173' -UseBasicParsing -TimeoutSec 2
        if ($r.StatusCode -eq 200) { $ready = $true; break }
    } catch { }
    Start-Sleep -Milliseconds 500
}
if (-not $ready) {
    Write-Host '[dev] ERROR: frontend did not become ready. See frontend\dev.out.log / dev.err.log'
    Stop-Started
    exit 1
}

Write-Host '[dev] frontend ready: http://127.0.0.1:5173'

# FIX-05a：输出局域网地址供手机访问（列出所有非回环 IPv4 与网卡名，提示优先 WLAN/热点）
Write-Host '[dev] phone access (same Wi-Fi / hotspot as this PC):'
$lanAddresses = @()
try {
    $lanAddresses = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
        Where-Object { $_.IPAddress -ne '127.0.0.1' -and $_.IPAddress -notlike '169.254.*' } |
        Select-Object IPAddress, InterfaceAlias
} catch {
    $lanAddresses = @()
}
if ($lanAddresses.Count -gt 0) {
    foreach ($addr in $lanAddresses) {
        Write-Host ("[dev]   http://{0}:5173   (adapter: {1})" -f $addr.IPAddress, $addr.InterfaceAlias)
    }
    Write-Host '[dev]   pick the adapter of your Wi-Fi / hotspot (e.g. WLAN); virtual adapters (VMware/VPN) usually do not work.'
} else {
    Write-Host '[dev]   (no LAN IPv4 found; check network adapters)'
}
Write-Host '[dev]   hint: allow Node.js inbound on port 5173 in Windows Firewall; PWA install needs https (use Capacitor for phone app).'
if ($Lan) {
    Write-Host '[dev] backend bound to 0.0.0.0:8000 (S6.5 D-01): the phone app can use http://<PC-IP>:8000 directly.'
    Write-Host '[dev]   if the phone cannot connect, allow Python inbound on port 8000 in Windows Firewall.'
} else {
    Write-Host '[dev] backend bound to 127.0.0.1 only. For a phone that talks to the PC backend, run: scripts\dev.bat lan'
}

Start-Process 'http://127.0.0.1:5173'
Write-Host '[dev] browser opened. Stop both services with scripts\stop.bat'
exit 0
