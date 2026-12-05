# Local CI: everything must pass before a commit.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$failed = @()

function Invoke-Step([string]$name, [scriptblock]$block) {
    Write-Host "==> $name" -ForegroundColor Cyan
    & $block
    if ($LASTEXITCODE -ne 0) { $script:failed += $name }
}

Push-Location $root
try {
    Invoke-Step 'ruff check' { uv run ruff check . }
    Invoke-Step 'ruff format' { uv run ruff format --check . }
    Invoke-Step 'mypy (strict)' { uv run mypy }
    Invoke-Step 'pytest' { uv run pytest -q }
    Push-Location 'app/frontend'
    try {
        Invoke-Step 'oxlint' { npm run --silent lint }
        Invoke-Step 'tsc (strict)' { npm run --silent typecheck }
        Invoke-Step 'vitest' { npm run --silent test }
        Invoke-Step 'vite build' { npm run --silent build }
    }
    finally { Pop-Location }
}
finally { Pop-Location }

if ($failed.Count -gt 0) {
    Write-Host "FAILED: $($failed -join ', ')" -ForegroundColor Red
    exit 1
}
Write-Host 'All checks passed.' -ForegroundColor Green
