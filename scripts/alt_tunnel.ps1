$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8

$RootDir = Split-Path -Parent $PSScriptRoot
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

function Find-Tool($name, $extraGlobs) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $wgLink = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Links\$name.exe"
    if (Test-Path $wgLink) { return $wgLink }
    foreach ($g in $extraGlobs) {
        $found = Get-ChildItem -Path $g -Filter "$name.exe" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($found) { return $found.FullName }
    }
    return $null
}

function Install-WingetTool($pkgId, $binName, $extraGlobs) {
    $exe = Find-Tool $binName $extraGlobs
    if ($exe) { return [string]($exe | Select-Object -Last 1) }
    Write-Host "[TeleFree] Устанавливаю $binName ($pkgId) через winget..." -ForegroundColor Cyan
    & winget install --id $pkgId -e --accept-source-agreements --accept-package-agreements | Out-Host
    Start-Sleep -Seconds 1
    $exe = Find-Tool $binName $extraGlobs
    if (-not $exe) { return $null }
    return [string]($exe | Select-Object -Last 1)
}

Write-Host "[TeleFree] Проверка локального сервера на порту 8000..." -ForegroundColor Cyan
if (-not (Test-LocalServer)) {
    Write-Host "[TeleFree] Запускаю локальный сервер TeleFree в новом окне..." -ForegroundColor Yellow
    $env:TELEFREE_TUNNEL_MODE = "1"
    Start-Process "cmd.exe" -ArgumentList @("/c", "start_windows.bat") -WorkingDirectory $RootDir
    for ($i = 0; $i -lt 18; $i++) {
        Start-Sleep -Seconds 1
        if (Test-LocalServer) { break }
    }
}

if (-not (Test-LocalServer)) {
    Write-Host "[TeleFree] Предупреждение: сервер на 127.0.0.1:8000 не ответил. Проверьте второе окно Python." -ForegroundColor Red
} else {
    Write-Host "[TeleFree] Локальный сервер TeleFree готов (127.0.0.1:8000)." -ForegroundColor Green
}

Write-Host ""
Write-Host "====================================================================" -ForegroundColor Cyan
Write-Host "  TeleFree - Альтернативные HTTPS-туннели (БЕЗ Cloudflare)" -ForegroundColor White
Write-Host "====================================================================" -ForegroundColor Cyan
Write-Host "  [1] Tuna (tuna.am)         - серверы в РФ, без VPN (рекомендую)"
Write-Host "  [2] Microsoft Dev Tunnels  - через Azure (*.devtunnels.ms, без IP)"
Write-Host "  [3] Ngrok                  - классический туннель (без IP)"
Write-Host "  [4] Pinggy (SSH порт 443)  - без установки программ (токен опц.)"
Write-Host "====================================================================" -ForegroundColor Cyan

$choice = Read-Host "Выберите способ (1-4, Enter = 1)"
if ([string]::IsNullOrWhiteSpace($choice)) { $choice = "1" }
$choice = $choice.Trim()

function Run-Streaming($exePath, $exeArgs, $urlRegex) {
    $copied = $false
    & $exePath @exeArgs 2>&1 | ForEach-Object {
        $line = $_.ToString()
        Write-Host $line
        if (-not $copied -and $line -match $urlRegex) {
            $u = $Matches[0]
            try { Set-Clipboard -Value $u } catch {}
            $copied = $true
            Write-Host ""
            Write-Host "[TeleFree] ССЫЛКА СКОПИРОВАНА В БУФЕР: $u" -ForegroundColor Green
        }
    }
}

try {
    switch ($choice) {
        "1" {
            $tunaGlobs = @("$env:LOCALAPPDATA\Microsoft\WinGet\Packages\yuccastream.tuna*", "$env:ProgramFiles\tuna*")
            $exe = Install-WingetTool "yuccastream.tuna" "tuna" $tunaGlobs
            if (-not $exe) { throw "Не удалось найти или установить tuna.exe. Скачайте вручную с https://tuna.am" }

            & $exe whoami *> $null
            if ($LASTEXITCODE -ne 0) {
                Write-Host ""
                Write-Host "[Tuna] Нужна бесплатная авторизация на https://tuna.am (1 раз):" -ForegroundColor Yellow
                $tok = Read-Host "Нажмите Enter, чтобы войти через браузер (или вставьте API-ключ с tuna.am)"
                if (-not [string]::IsNullOrWhiteSpace($tok)) {
                    & $exe config save-api-key $tok.Trim() | Out-Host
                } else {
                    & $exe login | Out-Host
                }
            }
            Write-Host ""
            Write-Host "[Tuna] Запускаю HTTP-туннель на порт 8000 (ссылка https://... и QR-код для телефона появятся ниже)..." -ForegroundColor Cyan
            & $exe http 8000 --qr
        }
        "2" {
            $dtGlobs = @("$env:LOCALAPPDATA\Microsoft\WinGet\Packages\Microsoft.devtunnel*")
            $exe = Install-WingetTool "Microsoft.devtunnel" "devtunnel" $dtGlobs
            if (-not $exe) { throw "Не удалось найти или установить devtunnel.exe." }

            $uShow = (& $exe user show 2>&1 | Out-String)
            if ($LASTEXITCODE -ne 0 -or $uShow -match 'Not logged in|Login required') {
                Write-Host "[DevTunnel] Выполните разовый вход через GitHub (или Microsoft)..." -ForegroundColor Yellow
                & $exe user login -g | Out-Host
            }
            Write-Host ""
            Write-Host "[DevTunnel] Запускаю туннель... При первом открытии на телефоне нажмите Continue." -ForegroundColor Cyan
            Run-Streaming $exe @("host", "-p", "8000", "--allow-anonymous") 'https://[a-z0-9.-]+\.devtunnels\.ms[^\s]*'
        }
        "3" {
            $ngGlobs = @("$env:LOCALAPPDATA\Microsoft\WinGet\Packages\Ngrok.Ngrok*")
            $exe = Install-WingetTool "Ngrok.Ngrok" "ngrok" $ngGlobs
            if (-not $exe) { throw "Не удалось найти или установить ngrok.exe." }

            $tok = Read-Host "Вставьте authtoken с dashboard.ngrok.com (или Enter, если уже добавлен)"
            if (-not [string]::IsNullOrWhiteSpace($tok)) {
                & $exe config add-authtoken $tok.Trim()
            }
            Write-Host ""
            Write-Host "[Ngrok] Запускаю туннель на порт 8000..." -ForegroundColor Cyan
            & $exe http 8000
        }
        "4" {
            Write-Host ""
            Write-Host "[Pinggy] Подключение через встроенный Windows SSH по порту 443:" -ForegroundColor Cyan
            Write-Host "  - Без токена: сессия 60 мин, но поддомен содержит ваш IP."
            Write-Host "  - С бесплатным токеном (dashboard.pinggy.io): ссылка БЕЗ IP."
            $ptok = Read-Host "Токен Pinggy (или Enter для быстрого старта без токена)"
            $user = if ([string]::IsNullOrWhiteSpace($ptok)) { "qr" } else { $ptok.Trim() }
            $ssh = (Get-Command ssh -ErrorAction Stop).Source
            Write-Host "[Pinggy] Подключаюсь к ${user}@a.pinggy.io:443 ..." -ForegroundColor Cyan
            Run-Streaming $ssh @("-p", "443", "-o", "StrictHostKeyChecking=no", "-o", "UserKnownHostsFile=NUL", "-o", "ServerAliveInterval=30", "-T", "-R", "0:127.0.0.1:8000", "${user}@a.pinggy.io") 'https://[a-z0-9.-]+\.pinggy[^\s]*'
        }
        default {
            Write-Host "Неизвестный выбор '$choice'." -ForegroundColor Red
        }
    }
} catch {
    Write-Host ""
    Write-Host "[TeleFree ERROR] $($_.Exception.Message)" -ForegroundColor Red
}
