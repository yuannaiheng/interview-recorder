$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$venvPath = Join-Path $projectRoot ".venv"

$pythonCommand = $null
try {
    $candidate = & py -3.11 -c "import sys; print(sys.executable)" 2>$null
    if ($LASTEXITCODE -eq 0) { $pythonCommand = $candidate.Trim() }
} catch {}

if (-not $pythonCommand -and (Get-Command uv -ErrorAction SilentlyContinue)) {
    & uv python install 3.11
    $pythonCommand = (& uv python find 3.11).Trim()
}

if (-not $pythonCommand) {
    Write-Host ""
    Write-Host "需要 Python 3.11 才能稳定运行 FunASR。" -ForegroundColor Yellow
    Write-Host "请安装 Python 3.11 或 uv，然后重新运行本脚本。"
    exit 1
}

Write-Host "正在创建 FunASR 独立环境..."
& $pythonCommand -m venv $venvPath
$venvPython = Join-Path $venvPath "Scripts\python.exe"

Write-Host "正在安装依赖，这一步可能需要几分钟..."
& $venvPython -m pip install --upgrade pip
& $venvPython -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cpu
& $venvPython -m pip install -r (Join-Path $projectRoot "backend\requirements.txt")

Write-Host ""
Write-Host "FunASR 环境安装完成。" -ForegroundColor Green
Write-Host "首次转写时会自动下载中文模型。"
