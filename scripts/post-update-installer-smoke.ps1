param([ValidateSet('2.0.0-beta.42', '2.1.0', '2.2.0', '2.2.1')][string]$PreviousVersion = '2.0.0-beta.42')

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
  '2.0.0-beta.42' = 'aa4GPEtobiOHLGP3Bliw1BHeWlbkJ3bACk5tWlbV07LDpYF2O6lZCQD9UGMabr/F7g5vx4dvmgPR4N8K4Gw/uQ=='
  '2.1.0' = 'P8fOKEf9RjtdpC55H7MLbrqdCEGB3OZSgicYUlMBAlrIksn+SyxdEWisx81Gi/n5VgoO6SedDKtev53wdCHHfQ=='
  '2.2.1' = 'TMJrJBdvSEmcxWR+thFZqF2JWegR69BWnftd2wJwvHMhDUGWTIG5pmTeKe1/McK1XpcrrMBcnAKKPLF2ZzLBPQ=='
  '2.2.0' = 'qVzywY2WIzZSY/bmsXJSyep2hRWpS3zmmJHRZwT1UjoM4c+YMLhj5Uv6QoIkKcb0oBwj08lMGDS8EZNTfX/fJQ=='
}
Invoke-WebRequest -Uri "https://github.com/shawn89890916/NavoPath-planner/releases/download/v$PreviousVersion/NavoPath-Setup.exe" -OutFile $previous
$actual = [Convert]::ToBase64String([Convert]::FromHexString((Get-FileHash -LiteralPath $previous -Algorithm SHA512).Hash))
if ($actual -cne $sha512[$PreviousVersion]) { throw "Unexpected installer digest for $PreviousVersion." }
function Install-NavoPath($exe) {
  $process = Start-Process -FilePath $exe -ArgumentList "/S /currentuser /D=$install" -WindowStyle Hidden -Wait -PassThru
  if ($process.ExitCode -ne 0 -or -not (Test-Path -LiteralPath (Join-Path $install 'NavoPath.exe'))) {
    throw "Installation did not complete: $exe ($($process.ExitCode))."
  }
}
Install-NavoPath $previous
if (Test-Path -LiteralPath $marker) { throw "$PreviousVersion unexpectedly contains the installer marker." }
$profile = Join-Path $env:APPDATA 'NavoPath'
New-Item -ItemType Directory -Path $profile -Force | Out-Null
$fixture = Join-Path $profile 'update-preferences.json'
if (Test-Path -LiteralPath $fixture) { throw 'The disposable profile must start clean.' }
Set-Content -LiteralPath $fixture -NoNewline -Value '{"acceptBetaUpdates":false}'
$before = (Get-FileHash -LiteralPath $fixture -Algorithm SHA256).Hash
Install-NavoPath 'D:/navopath-build/NavoPath-Setup.exe'
if ((Get-FileHash -LiteralPath $fixture -Algorithm SHA256).Hash -cne $before) {
  throw 'The installer changed the existing local profile fixture.'
}
$version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
$expected = "$PreviousVersion|$version"
if ((Get-Content -LiteralPath $marker -Raw) -cne $expected) { throw "Expected installer upgrade marker $expected ." }
Write-Output "Verified Windows in-place install marker: $expected"
