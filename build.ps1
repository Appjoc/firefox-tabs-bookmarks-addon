param(
    [switch]$SkipTests
)

$ErrorActionPreference = "Stop"
$scriptPath = Join-Path $PSScriptRoot "scripts\build.py"

if ($SkipTests) {
    python $scriptPath --skip-tests
} else {
    python $scriptPath
}

if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}
