param([Parameter(Mandatory = $true)][string]$PackageDirectory)
$ErrorActionPreference = 'Stop'
$installer = Join-Path $PackageDirectory 'NavoPath-Setup.exe'
$metadata = Get-Content -LiteralPath (Join-Path $PackageDirectory 'beta.yml') -Raw
if ($metadata -notmatch "(?m)^version: $([regex]::Escape($env:XIA_INSTALL_VERSION))\r?$") {
    throw "Unexpected installer version in beta.yml"
}
if ($metadata -notmatch '(?m)^sha512: (.+)$') { throw 'Missing installer checksum' }
$expectedHash = $Matches[1].Trim()
$actualHash = [Convert]::ToBase64String([Convert]::FromHexString((Get-FileHash -Algorithm SHA512 -LiteralPath $installer).Hash))
if ($actualHash -cne $expectedHash) { throw 'Installer SHA-512 mismatch' }
$installation = Join-Path $env:RUNNER_TEMP 'xia111-installed'
$process = Start-Process -FilePath $installer -ArgumentList @('/S', '/currentuser', "/D=$installation") -WindowStyle Hidden -Wait -PassThru
$env:XIA_EXECUTABLE = Join-Path $installation 'NavoPath.exe'
if ($process.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $env:XIA_EXECUTABLE)) { throw 'Installation failed' }
$env:XIA_TOOLS = Join-Path $env:RUNNER_TEMP 'xia111-tools'
npm install --prefix $env:XIA_TOOLS playwright@1.66.0-alpha-2026-11-18 --no-save --no-audit --no-fund
if ($LASTEXITCODE) { exit $LASTEXITCODE }

