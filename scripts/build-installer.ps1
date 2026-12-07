# Build the SPIA installer: UI -> PyInstaller folder (dist\SPIA) -> Inno Setup (dist\installer).
# Needs: uv, Node.js; Inno Setup 6 for the last step (winget install JRSoftware.InnoSetup).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    & (Join-Path $PSScriptRoot 'build-ui.ps1')
    # PyInstaller logs to stderr; Windows PowerShell would turn every line into an error,
    # so only the exit code decides.
    $ErrorActionPreference = 'Continue'
    uv run pyinstaller packaging/spia.spec --noconfirm --clean --distpath dist --workpath build/pyinstaller 2>&1 |
        ForEach-Object { "$_" } | Select-String -Pattern 'ERROR|Building COLLECT|completed successfully' |
        ForEach-Object { Write-Host $_ }
    $code = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($code -ne 0) { throw 'PyInstaller failed' }
    $iscc = @(
        "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
        "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
        "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
    ) | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $iscc) {
        Write-Host 'dist\SPIA is ready. Install Inno Setup 6 to build the setup file.'
        exit 0
    }
    & $iscc packaging/spia.iss
    if ($LASTEXITCODE -ne 0) { throw 'Inno Setup failed' }
    Write-Host "Installer: $(Get-ChildItem dist\installer\*.exe | Select-Object -Last 1)"
}
finally { Pop-Location }
