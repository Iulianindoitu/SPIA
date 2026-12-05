# Development mode: local SPIA service + Vite dev server with hot reload.
# Open http://127.0.0.1:5173 in a browser. Ctrl+C stops both.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

# Fresh UI token for this session; the Vite proxy attaches it, the page never sees it.
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$env:SPIA_UI_TOKEN = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
if (-not $env:SPIA_PORT) { $env:SPIA_PORT = '8765' }
$env:SPIA_BACKEND_URL = "http://127.0.0.1:$($env:SPIA_PORT)"

$backend = Start-Process -FilePath 'uv' -ArgumentList 'run', 'spia-server' -WorkingDirectory $root -NoNewWindow -PassThru
try {
    Push-Location (Join-Path $root 'app/frontend')
    npm run dev
}
finally {
    Pop-Location
    if (-not $backend.HasExited) { Stop-Process -Id $backend.Id -Force }
}
