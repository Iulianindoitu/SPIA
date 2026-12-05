# Start the SPIA desktop application (builds the UI first if needed).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $root 'app/frontend/dist/index.html'))) {
    & (Join-Path $PSScriptRoot 'build-ui.ps1')
}
Push-Location $root
try { uv run spia }
finally { Pop-Location }
