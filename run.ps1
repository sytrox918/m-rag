$ErrorActionPreference = "Stop"
Push-Location $PSScriptRoot
try {
    $python = Join-Path $PSScriptRoot ".venv/Scripts/python.exe"
    if (-not (Test-Path -LiteralPath $python)) {
        throw "Create the virtual environment first. See README.md."
    }
    & $python -B -m streamlit run app.py --server.address 127.0.0.1
} finally {
    Pop-Location
}
