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
# S6.6：lan 模式向子进程注入 CET_LAN=1（后端据此开启令牌/docs 关闭；vite 据此放开 0.0.0.0）
$bindHost = if ($Lan) { '0.0.0.0' } else { '127.0.0.1' }
$prevCETLAN = $env:CET_LAN
if ($Lan) { $env:CET_LAN = '1' } else { Remove-Item Env:\CET_LAN -ErrorAction SilentlyContinue }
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

# 3b. S6.6：lan 模式下确保存在访问令牌（缺失则由后端生成并打印）
$apiToken = ''
if ($Lan) {
    try {
        $sec = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/settings/security' -TimeoutSec 5
        if ($sec.token_set) {
            $apiToken = '(已设置，见 backend\config.json 的 server.api_token)'
        } else {
            $gen = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/settings/token' -Method Post -TimeoutSec 5
            $apiToken = [string]$gen.token
        }
    } catch {
        $apiToken = '(读取令牌失败：请到 设置→连接 点[生成令牌])'
    }
    Write-Host ''
    Write-Host '[dev] ==== 局域网(lan) 模式：手机/其他设备访问需要访问令牌 ===='
    Write-Host "[dev] 访问令牌: $apiToken"
    Write-Host '[dev]  手机 App：设置→连接 填 PC 地址 http://<PC-IP>:8000 + 上面的令牌'
    Write-Host '[dev]  手机浏览器：http://<PC-IP>:5173（页面内请求同样需要令牌，可在设置→连接 填一次）'
    Write-Host '[dev]  重新生成令牌：设置→连接→[生成令牌]（或 POST /api/settings/token）'
    Write-Host ''
}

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

if ($Lan) {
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
    Write-Host '[dev]   hint: allow Node.js inbound on port 5173 / Python inbound on port 8000 in Windows Firewall.'
    Write-Host '[dev]   S6.6: LAN access requires the access token printed above (phone: 设置→连接 填地址+令牌).'
} else {
    Write-Host '[dev] S6.6 默认零暴露：前端/后端都只绑定 127.0.0.1（局域网设备不可访问）。'
    Write-Host '[dev]   手机访问/手机 App 连接 PC：运行 dev.bat lan（会打印访问令牌与局域网地址）。'
}

# 还原 CET_LAN，避免影响当前 shell 的后续命令
if ($null -eq $prevCETLAN) { Remove-Item Env:\CET_LAN -ErrorAction SilentlyContinue } else { $env:CET_LAN = $prevCETLAN }

Start-Process 'http://127.0.0.1:5173'
Write-Host '[dev] browser opened. Stop both services with scripts\stop.bat'
exit 0
