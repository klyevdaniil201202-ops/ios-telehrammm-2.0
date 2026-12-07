param(
    [switch]$DryRun
)

$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8

$RootDir = Split-Path -Parent $PSScriptRoot
$DataDir = Join-Path $RootDir "data"
if (-not (Test-Path $DataDir)) { New-Item -ItemType Directory -Path $DataDir | Out-Null }
Set-Location $RootDir

function Test-LocalServer {
    try {
        $req = [Net.WebRequest]::Create("http://127.0.0.1:8000/api/health")
        $req.Proxy = $null
        $req.Timeout = 1500
        $resp = $req.GetResponse()
        $code = [int]$resp.StatusCode
        $resp.Close()
        return ($code -eq 200)
    } catch {
        return $false
    }
}

function Find-Bin($name, $globs) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if ($cmd) { return [string]$cmd.Source }
    $wgLink = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Links\$name.exe"
    if (Test-Path $wgLink) { return [string]$wgLink }
    foreach ($g in $globs) {
        $found = Get-ChildItem -Path $g -Filter "$name.exe" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($found) { return [string]$found.FullName }
    }
    return $null
}

function Ensure-Bin($pkgId, $name, $globs) {
    $exe = Find-Bin $name $globs
    if ($exe) { return $exe }
    Write-Host "[TeleFree] Устанавливаю $name ($pkgId) через winget..." -ForegroundColor Cyan
    & winget install --id $pkgId -e --accept-source-agreements --accept-package-agreements | Out-Host
    Start-Sleep -Seconds 1
    return (Find-Bin $name $globs)
}

if (-not (Test-LocalServer)) {
    Write-Host "[TeleFree] Запускаю локальный сервер на порту 8000..." -ForegroundColor Yellow
    $env:TELEFREE_TUNNEL_MODE = "1"
    Start-Process "cmd.exe" -ArgumentList @("/c", "start_windows.bat") -WorkingDirectory $RootDir
    for ($i = 0; $i -lt 18; $i++) {
        Start-Sleep -Seconds 1
        if (Test-LocalServer) { break }
    }
}

Write-Host ""
Write-Host "====================================================================" -ForegroundColor Cyan
Write-Host "  TeleFree - ЕДИНАЯ ПОСТОЯННАЯ ССЫЛКА (не меняется после перезапуска)" -ForegroundColor White
Write-Host "====================================================================" -ForegroundColor Cyan
Write-Host "  [1] Microsoft Dev Tunnels - БЕСПЛАТНО, 1 постоянный URL навсегда"
Write-Host "  [2] Tuna (--subdomain)    - серверы в РФ, постоянный поддомен"
Write-Host "====================================================================" -ForegroundColor Cyan

if ($DryRun) {
    Write-Host "[PermanentLink DRY-RUN] OK"
    exit 0
}

$modeFile = Join-Path $DataDir "permanent_mode.txt"
$savedMode = if (Test-Path $modeFile) { (Get-Content $modeFile -Raw).Trim() } else { "" }
$choice = Read-Host "Выберите режим (1 или 2, Enter = $(if ($savedMode) { $savedMode } else { '1' }))"
if ([string]::IsNullOrWhiteSpace($choice)) { $choice = if ($savedMode) { $savedMode } else { "1" } }
$choice = $choice.Trim()
Set-Content -Path $modeFile -Value $choice -Encoding UTF8

if ($choice -eq "2") {
    $tuna = Ensure-Bin "yuccastream.tuna" "tuna" @("$env:LOCALAPPDATA\Microsoft\WinGet\Packages\yuccastream.tuna*", "$env:ProgramFiles\tuna*")
    if (-not $tuna) { Write-Host "[ERROR] tuna.exe не найден." -ForegroundColor Red; exit 1 }

    & $tuna whoami *> $null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[Tuna] Выполните бесплатный вход на https://tuna.am ..." -ForegroundColor Yellow
        $tok = Read-Host "Enter для входа в браузере (или вставьте API-ключ tak_...)"
        if (-not [string]::IsNullOrWhiteSpace($tok)) { & $tuna config save-api-key $tok.Trim() | Out-Host }
        else { & $tuna login | Out-Host }
    }

    $subFile = Join-Path $DataDir "tuna_subdomain.txt"
    $savedSub = if (Test-Path $subFile) { (Get-Content $subFile -Raw).Trim() } else { "" }
    $sub = Read-Host "Введите имя вашего постоянного поддомена в Tuna (Enter = '$savedSub', оставьте пустым для авто)"
    if ([string]::IsNullOrWhiteSpace($sub)) { $sub = $savedSub }
    $sub = $sub.Trim()
    if ($sub) {
        Set-Content -Path $subFile -Value $sub -Encoding UTF8
        Write-Host "[Tuna] Запускаю постоянный адрес --subdomain=$sub ..." -ForegroundColor Green
        & $tuna http 8000 "--subdomain=$sub" --qr
    } else {
        Write-Host "[Tuna] Запускаю стандартный туннель (для постоянного имени зарезервируйте домен на tuna.am)..." -ForegroundColor Yellow
        & $tuna http 8000 --qr
    }
    exit $LASTEXITCODE
}

# Mode 1: Microsoft Dev Tunnels Persistent Named Tunnel (100% Free Fixed URL)
$dt = Ensure-Bin "Microsoft.devtunnel" "devtunnel" @("$env:LOCALAPPDATA\Microsoft\WinGet\Packages\Microsoft.devtunnel*")
if (-not $dt) { Write-Host "[ERROR] Не удалось установить Microsoft.devtunnel." -ForegroundColor Red; exit 1 }

$uShow = (& $dt user show 2>&1 | Out-String)
if ($LASTEXITCODE -ne 0 -or $uShow -match 'Not logged in|Login required') {
    Write-Host ""
    Write-Host "[DevTunnel] Нужен разовый бесплатный вход (потом ссылка будет постоянной):" -ForegroundColor Yellow
    $lm = Read-Host "Войти через [1] GitHub (Enter) или [2] аккаунт Microsoft?"
    if ($lm.Trim() -eq "2") {
        & $dt user login -e | Out-Host
    } else {
        & $dt user login -g | Out-Host
    }
    $uShow2 = (& $dt user show 2>&1 | Out-String)
    if ($uShow2 -match 'Not logged in|Login required') {
        Write-Host "[DevTunnel ERROR] Вход не завершён. Запустите скрипт снова и подтвердите вход в браузере." -ForegroundColor Red
        exit 1
    }
}

$idFile = Join-Path $DataDir "permanent_devtunnel_id.txt"
$linkFile = Join-Path $RootDir "PERMANENT_LINK.txt"
$tunnelId = if (Test-Path $idFile) { (Get-Content $idFile -Raw).Trim() } else { "" }

if ($tunnelId -and ($tunnelId -match '\.exe$' -or $tunnelId -notmatch '^[a-z0-9-]+(\.[a-z0-9]+)?$')) {
    $tunnelId = ""
    Remove-Item $idFile -ErrorAction SilentlyContinue
}

if ($tunnelId) {
    $showOut = (& $dt show $tunnelId 2>&1 | Out-String)
    if ($LASTEXITCODE -ne 0 -or $showOut -match 'Invalid|not found|Login required') { $tunnelId = "" }
}

if (-not $tunnelId) {
    try {
        $listRaw = (& $dt list --labels telefree --json 2>&1 | Out-String)
        if ($LASTEXITCODE -eq 0 -and $listRaw.Trim().StartsWith("{")) {
            $lObj = $listRaw | ConvertFrom-Json
            if ($lObj.tunnels -and $lObj.tunnels.Count -gt 0) {
                $tunnelId = [string]$lObj.tunnels[0].tunnelId
                Set-Content -Path $idFile -Value $tunnelId -Encoding UTF8
            }
        }
    } catch {}
}

if (-not $tunnelId) {
    Write-Host "[DevTunnel] Создаю ваш ЕДИНЫЙ постоянный туннель (1 раз)..." -ForegroundColor Cyan
    $createdRaw = (& $dt create --labels telefree --allow-anonymous --json 2>&1 | Out-String)
    if ($LASTEXITCODE -eq 0) {
        try {
            $jsonStart = $createdRaw.IndexOf("{")
            if ($jsonStart -ge 0) {
                $obj = $createdRaw.Substring($jsonStart) | ConvertFrom-Json
                if ($obj.tunnel -and $obj.tunnel.tunnelId) {
                    $tunnelId = [string]$obj.tunnel.tunnelId
                }
            }
        } catch {}
    }
    if (-not $tunnelId) {
        Write-Host "[DevTunnel ERROR] Не удалось создать постоянный туннель:" -ForegroundColor Red
        Write-Host $createdRaw
        exit 1
    }
    Set-Content -Path $idFile -Value $tunnelId -Encoding UTF8
    & $dt port create $tunnelId -p 8000 --protocol http | Out-Host
}

Write-Host ""
Write-Host "[TeleFree] Поднимаю ваш ПОСТОЯННЫЙ туннель ID: $tunnelId" -ForegroundColor Green
$copied = $false
& $dt host $tunnelId 2>&1 | ForEach-Object {
    $line = $_.ToString()
    Write-Host $line
    if (-not $copied -and $line -match 'https://[a-z0-9.-]+-8000\.[a-z0-9.-]+\.devtunnels\.ms') {
        $u = $Matches[0]
        $copied = $true
        Set-Content -Path $linkFile -Value $u -Encoding UTF8
        try { Set-Clipboard -Value $u } catch {}
        Write-Host ""
        Write-Host "====================================================================" -ForegroundColor Green
        Write-Host "  ВАША ЕДИНАЯ ПОСТОЯННАЯ ССЫЛКА (сохранена в PERMANENT_LINK.txt):" -ForegroundColor White
        Write-Host "  $u" -ForegroundColor Green
        Write-Host "  (Скопирована в буфер! На телефоне при первом входе нажмите Continue)" -ForegroundColor Cyan
        Write-Host "====================================================================" -ForegroundColor Green
    }
}
