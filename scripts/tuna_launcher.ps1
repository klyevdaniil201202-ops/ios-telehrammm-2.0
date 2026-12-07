param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$ExtraArgs
)

$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8

$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

$DryRun = $false
$ApiKey = $null
$ForwardArgs = @()
for ($i = 0; $i -lt $ExtraArgs.Count; $i++) {
    $a = $ExtraArgs[$i]
    if ($a -eq "--dry-run") { $DryRun = $true; continue }
    if ($a -like "tak_*") { $ApiKey = $a; continue }
    $ForwardArgs += $a
}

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

function Find-Tuna {
    $cmd = Get-Command "tuna" -ErrorAction SilentlyContinue
    if ($cmd) { return [string]$cmd.Source }
    $wgLink = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Links\tuna.exe"
    if (Test-Path $wgLink) { return [string]$wgLink }
    $globs = @("$env:LOCALAPPDATA\Microsoft\WinGet\Packages\yuccastream.tuna*", "$env:ProgramFiles\tuna*")
    foreach ($g in $globs) {
        $found = Get-ChildItem -Path $g -Filter "tuna.exe" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($found) { return [string]$found.FullName }
    }
    return $null
}

$tuna = Find-Tuna
if (-not $tuna) {
    Write-Host "[TeleFree] Устанавливаю Tuna через winget..." -ForegroundColor Cyan
    & winget install --id yuccastream.tuna -e --accept-source-agreements --accept-package-agreements | Out-Host
    Start-Sleep -Seconds 1
    $tuna = Find-Tuna
}
if (-not $tuna) {
    Write-Host "[TeleFree ERROR] Не найден tuna.exe. Скачайте с https://tuna.am" -ForegroundColor Red
    exit 1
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

if (Test-LocalServer) {
    Write-Host "[TeleFree] Сервер готов: http://127.0.0.1:8000" -ForegroundColor Green
} else {
    Write-Host "[TeleFree] Внимание: порт 8000 ещё не ответил, проверьте окно Python." -ForegroundColor Yellow
}

if ($ApiKey) {
    Write-Host "[Tuna] Сохраняю переданный API-ключ..." -ForegroundColor Cyan
    & $tuna config save-api-key $ApiKey | Out-Host
}

if ($DryRun) {
    Write-Host "[Tuna DRY-RUN] EXE=$tuna"
    exit 0
}

& $tuna whoami *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "[Tuna] Аккаунт ещё не подключён. Сейчас откроется бесплатный вход на tuna.am..." -ForegroundColor Yellow
    $tok = Read-Host "Нажмите Enter для входа через браузер (или вставьте API-ключ tak_...)"
    if (-not [string]::IsNullOrWhiteSpace($tok)) {
        & $tuna config save-api-key $tok.Trim() | Out-Host
    } else {
        & $tuna login | Out-Host
    }
}

Write-Host ""
Write-Host "[TeleFree] Запускаю туннель Tuna -> порт 8000 (ссылка https://... и QR-код ниже):" -ForegroundColor Cyan
$cmdArgs = @("http", "8000", "--qr") + $ForwardArgs
& $tuna @cmdArgs
