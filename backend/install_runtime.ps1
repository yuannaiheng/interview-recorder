param(
    [Parameter(Mandatory = $true)][string]$RuntimeRoot,
    [Parameter(Mandatory = $true)][string]$BackendRoot,
    [Parameter(Mandatory = $true)][string]$StatePath,
    [Parameter(Mandatory = $true)][string]$ModelsPath
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Write-State {
    param(
        [int]$Progress,
        [string]$Message,
        [string]$Status = "running",
        [string]$ErrorMessage = ""
    )
    $value = @{
        status = $Status
        progress = $Progress
        message = $Message
        pid = $PID
        updatedAt = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    }
    if ($ErrorMessage) { $value.error = $ErrorMessage }
    $json = $value | ConvertTo-Json
    $temporary = "$StatePath.tmp"
    [IO.File]::WriteAllText($temporary, $json, $utf8)
    Move-Item -LiteralPath $temporary -Destination $StatePath -Force
    Write-Output "[$Progress%] $Message"
}

function Find-Python311 {
    param([string]$PreferredPath)
    $candidates = New-Object System.Collections.Generic.List[string]
    $candidates.Add($PreferredPath)
    $candidates.Add((Join-Path $env:LOCALAPPDATA "Programs\Python\Python311\python.exe"))
    if ($env:ProgramFiles) {
        $candidates.Add((Join-Path $env:ProgramFiles "Python311\python.exe"))
    }
    try {
        $registryPath = (Get-Item "HKCU:\Software\Python\PythonCore\3.11\InstallPath").GetValue("")
        if ($registryPath) { $candidates.Add((Join-Path $registryPath "python.exe")) }
    } catch {}
    foreach ($candidate in $candidates) {
        if ($candidate -and $candidate -match "\.fresh-install-test") { continue }
        if ($candidate -and (Test-Path $candidate)) {
            try {
                $version = & $candidate -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"
                if ($LASTEXITCODE -eq 0 -and $version.Trim() -eq "3.11") { return $candidate }
            } catch {}
        }
    }
    return $null
}

function Remove-BrokenPython311Registry {
    try {
        $installPathKey = Get-Item "HKCU:\Software\Python\PythonCore\3.11\InstallPath" -ErrorAction Stop
        $registryPath = $installPathKey.GetValue("")
        if (-not $registryPath) { return }
        $registryPython = Join-Path $registryPath "python.exe"
        if ($registryPath -match "\.fresh-install-test" -or -not (Test-Path $registryPython)) {
            Remove-Item "HKCU:\Software\Python\PythonCore\3.11" -Recurse -Force -ErrorAction SilentlyContinue
        }
    } catch {}
}

function Install-PortablePython311 {
    param(
        [string]$Destination,
        [string]$PythonPath
    )
    $package = Join-Path $RuntimeRoot "python.3.11.9.zip"
    $extractRoot = Join-Path $RuntimeRoot "python-nuget"
    Remove-Item -LiteralPath $Destination -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $extractRoot -Recurse -Force -ErrorAction SilentlyContinue
    Invoke-WebRequest `
        -Uri "https://www.nuget.org/api/v2/package/python/3.11.9" `
        -OutFile $package `
        -UseBasicParsing
    Expand-Archive -LiteralPath $package -DestinationPath $extractRoot -Force
    $toolsRoot = Join-Path $extractRoot "tools"
    if (-not (Test-Path (Join-Path $toolsRoot "python.exe"))) {
        throw "Portable Python package did not contain python.exe"
    }
    Move-Item -LiteralPath $toolsRoot -Destination $Destination -Force
    Remove-Item -LiteralPath $package -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $extractRoot -Recurse -Force -ErrorAction SilentlyContinue
    if (-not (Test-Path $PythonPath)) {
        throw "Portable Python installation did not create python.exe"
    }
}

function Invoke-PipInstall {
    param(
        [string]$PythonPath,
        [string[]]$Arguments,
        [string]$FailureMessage
    )
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        & $PythonPath -m pip install --disable-pip-version-check --retries 10 --timeout 60 @Arguments
        if ($LASTEXITCODE -eq 0) { return }
        Write-Output "pip attempt $attempt failed; retrying..."
        Start-Sleep -Seconds 3
    }
    # A connection can fail after pip has already installed every requested
    # package. Re-check against the local environment before reporting failure.
    & $PythonPath -m pip install --disable-pip-version-check --no-index @Arguments
    if ($LASTEXITCODE -eq 0) { return }
    throw $FailureMessage
}

function Invoke-ModelDownload {
    param(
        [string]$PythonPath,
        [string]$ScriptPath,
        [string]$Destination,
        [string]$ProgressState
    )
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        $stdout = Join-Path $RuntimeRoot "model-download.stdout.log"
        $stderr = Join-Path $RuntimeRoot "model-download.stderr.log"
        $process = Start-Process `
            -FilePath $PythonPath `
            -ArgumentList @($ScriptPath, "--models-path", $Destination, "--state", $ProgressState) `
            -PassThru `
            -WindowStyle Hidden `
            -RedirectStandardOutput $stdout `
            -RedirectStandardError $stderr
        $lastSize = -1
        $lastProgress = [DateTime]::UtcNow
        while (-not $process.HasExited) {
            Start-Sleep -Seconds 10
            $currentSize = (Get-ChildItem -LiteralPath $Destination -Recurse -File -ErrorAction SilentlyContinue |
                Measure-Object -Property Length -Sum).Sum
            if ($null -eq $currentSize) { $currentSize = 0 }
            if ($currentSize -ne $lastSize) {
                $lastSize = $currentSize
                $lastProgress = [DateTime]::UtcNow
            } elseif (([DateTime]::UtcNow - $lastProgress).TotalSeconds -ge 300) {
                Write-State 70 "MODEL_DOWNLOAD_STALLED"
                & taskkill.exe /PID $process.Id /T /F | Out-Null
                $process.WaitForExit()
                break
            }
            $process.Refresh()
        }
        $readyMarker = Join-Path $Destination "models-ready.json"
        if (Test-Path $readyMarker) { return }
        if ($process.HasExited -and $process.ExitCode -eq 0) { return }
        Write-State 70 "RETRYING_MODEL_DOWNLOAD"
        Write-Output "model download attempt $attempt failed; retrying..."
        Start-Sleep -Seconds 5
    }
    throw "Failed to download or validate speech models"
}

function Test-BrokenVirtualEnv {
    param([string]$VenvRoot)
    $configuration = Join-Path $VenvRoot "pyvenv.cfg"
    if (-not (Test-Path $configuration)) { return $false }
    $content = Get-Content -LiteralPath $configuration -Raw -ErrorAction SilentlyContinue
    if ($content -match "\.fresh-install-test") { return $true }
    $executable = [regex]::Match($content, "(?m)^executable\s*=\s*(.+)$").Groups[1].Value.Trim()
    if ($executable -and -not (Test-Path $executable)) { return $true }
    return $false
}

try {
    New-Item -ItemType Directory -Path $RuntimeRoot -Force | Out-Null
    New-Item -ItemType Directory -Path $ModelsPath -Force | Out-Null
    Write-State 2 "PREPARING_DIRECTORIES"

    $pythonRoot = Join-Path $RuntimeRoot "python"
    $preferredPython = Join-Path $pythonRoot "python.exe"
    $dependenciesMarker = Join-Path $RuntimeRoot "dependencies-ready.json"
    $pythonExe = Find-Python311 $preferredPython
    if (-not $pythonExe) {
        Remove-BrokenPython311Registry
        Write-State 5 "DOWNLOADING_PYTHON"
        $installer = Join-Path $RuntimeRoot "python-installer.exe"
        Invoke-WebRequest `
            -Uri "https://www.python.org/ftp/python/3.11.9/python-3.11.9-amd64.exe" `
            -OutFile $installer `
            -UseBasicParsing
        Write-State 12 "INSTALLING_PYTHON"
        $arguments = @(
            "/quiet",
            "InstallAllUsers=0",
            "Include_launcher=0",
            "Include_test=0",
            "Include_doc=0",
            "Include_tcltk=0",
            "PrependPath=0",
            "Shortcuts=0",
            "Include_pip=1",
            "TargetDir=`"$pythonRoot`""
        )
        $process = Start-Process -FilePath $installer -ArgumentList $arguments -Wait -PassThru -WindowStyle Hidden
        $pythonExe = Find-Python311 $preferredPython
        if ($process.ExitCode -ne 0 -or -not (Test-Path $preferredPython)) {
            Write-Output "Python installer did not create the target runtime; falling back to portable Python package."
            Install-PortablePython311 $pythonRoot $preferredPython
            $pythonExe = Find-Python311 $preferredPython
        }
        if (-not $pythonExe) {
            throw "Python installation failed with exit code $($process.ExitCode)"
        }
        Remove-Item -LiteralPath $installer -Force -ErrorAction SilentlyContinue
    }

    $venvRoot = Join-Path $RuntimeRoot ".venv"
    $venvPython = Join-Path $venvRoot "Scripts\python.exe"
    if ((Test-Path $venvRoot) -and (Test-BrokenVirtualEnv $venvRoot)) {
        Write-State 16 "REPAIRING_VIRTUAL_ENV"
        Remove-Item -LiteralPath $dependenciesMarker -Force -ErrorAction SilentlyContinue
        Remove-Item -LiteralPath $venvRoot -Recurse -Force
    }
    if (-not (Test-Path $venvPython)) {
        Write-State 18 "CREATING_VIRTUAL_ENV"
        Remove-Item -LiteralPath $dependenciesMarker -Force -ErrorAction SilentlyContinue
        & $pythonExe -m venv $venvRoot
        if ($LASTEXITCODE -ne 0) { throw "Failed to create Python virtual environment" }
    }

    Remove-Item -LiteralPath $dependenciesMarker -Force -ErrorAction SilentlyContinue

    Write-State 24 "INSTALLING_CPU_ENGINE"
    Invoke-PipInstall $venvPython @("--upgrade", "pip") "Failed to upgrade pip"
    Invoke-PipInstall `
        $venvPython `
        @("torch", "torchaudio", "--index-url", "https://download.pytorch.org/whl/cpu") `
        "Failed to install PyTorch CPU runtime"

    Write-State 48 "INSTALLING_FUNASR"
    Invoke-PipInstall `
        $venvPython `
        @("-r", (Join-Path $BackendRoot "requirements.txt")) `
        "Failed to install FunASR dependencies"

    Write-State 62 "VALIDATING_DEPENDENCIES"
    & $venvPython -c "import funasr; import modelscope; import torch; import torchaudio; import imageio_ffmpeg; print('dependencies ok')"
    if ($LASTEXITCODE -ne 0) { throw "FunASR dependencies validation failed" }
    $dependencyState = @{
        createdAt = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        python = $venvPython
    } | ConvertTo-Json
    [IO.File]::WriteAllText($dependenciesMarker, $dependencyState, $utf8)

    Write-State 68 "DOWNLOADING_MODELS"
    $env:MODELSCOPE_CACHE = $ModelsPath
    $modelsMarker = Join-Path $ModelsPath "models-ready.json"
    if (-not (Test-Path $modelsMarker)) {
        Invoke-ModelDownload `
            $venvPython `
            (Join-Path $BackendRoot "download_models.py") `
            $ModelsPath `
            $StatePath
    }

    Write-State 100 "RUNTIME_READY" "completed"
} catch {
    Write-State 0 "INSTALL_FAILED" "failed" $_.Exception.Message
    Write-Error $_
    exit 1
}
