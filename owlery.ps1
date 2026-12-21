$ErrorActionPreference = "Stop"
Push-Location $PSScriptRoot
try {
    if (-not (Test-Path frontend/node_modules)) {
        npm.cmd --prefix frontend ci --no-audit --no-fund
        if ($LASTEXITCODE) { throw "Could not install the Owlery frontend." }
    }
    if (-not (Test-Path frontend/out/index.html) -or $args -contains "-Build") {
        npm.cmd --prefix frontend run build
        if ($LASTEXITCODE) { throw "Owlery build failed." }
    }
    & .\.venv\Scripts\python.exe -B -m uvicorn api.main:app --host 127.0.0.1 --port 8000
} finally {
    Pop-Location
}
