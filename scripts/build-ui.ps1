# Build the React UI into app/frontend/dist (served by the desktop application).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location (Join-Path $root 'app/frontend')
try {
    if (-not (Test-Path node_modules)) { npm ci }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'UI build failed' }
}
finally { Pop-Location }
