param([ValidateSet('2.0.0-beta.42', '1.6.3', '2.0.0')][string]$PreviousVersion = '2.0.0-beta.42')

# Only run on a disposable GitHub runner: NSIS replaces the registered copy.
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
  throw 'Run this installer smoke test only on a disposable GitHub-hosted runner.'
}
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:RUNNER_TEMP "navopath-update-$env:GITHUB_RUN_ID"
New-Item -ItemType Directory -Path $dir -Force | Out-Null
$install = Join-Path $dir 'app'
$marker = Join-Path $install 'resources/navopath-upgraded-from'
$previous = Join-Path $dir "previous-$PreviousVersion.exe"
$sha512 = @{
  '2.0.0' = '/IC6DAeLT2qjwhJFdY9VJLN5m7iHD3JuHY//jYQ8bCIgPM74vYLYKMjHjF14/B9BxHzrolrHChpQhADBTvpbEw=='
  '2.0.0-beta.42' = 'aa4GPEtobiOHLGP3Bliw1BHeWlbkJ3bACk5tWlbV07LDpYF2O6lZCQD9UGMabr/F7g5vx4dvmgPR4N8K4Gw/uQ=='
  '1.6.3' = '9GVOzlo0wKfxkAyKXkyucCjcZP+tdUb15aUqU1mTBfwb1oX73F7yEgwJeYvqFvwwcxZtWSNHz1Qn0t0NR4zOPw=='
}
Invoke-WebRequest -Uri "https://github.com/shawn89890916/NavoPath-planner/releases/download/v$PreviousVersion/NavoPath-Setup.exe" -OutFile $previous
$actual = [Convert]::ToBase64String([Convert]::FromHexString((Get-FileHash -LiteralPath $previous -Algorithm SHA512).Hash))
if ($actual -cne $sha512[$PreviousVersion]) {
  throw "Unexpected digest for the $PreviousVersion installer."
}
function Install-NavoPath($exe) {
  $process = Start-Process -FilePath $exe -ArgumentList "/S /currentuser /D=$install" -WindowStyle Hidden -Wait -PassThru
  if ($process.ExitCode -ne 0 -or -not (Test-Path -LiteralPath (Join-Path $install 'NavoPath.exe'))) {
    throw "Installation did not complete: $exe ($($process.ExitCode))."
  }
}
Install-NavoPath $previous
if (Test-Path -LiteralPath $marker) { throw "$PreviousVersion unexpectedly contains the installer marker." }
Install-NavoPath 'D:/navopath-build/NavoPath-Setup.exe'
$version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
$expected = "$PreviousVersion|$version"
if ((Get-Content -LiteralPath $marker -Raw) -cne $expected) { throw "Expected installer upgrade marker $expected ." }
Write-Output "Verified Windows in-place install marker: $expected"
