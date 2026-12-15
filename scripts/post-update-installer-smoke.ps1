# Only run on a disposable GitHub runner: NSIS replaces the registered copy.
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
  throw 'Run this installer smoke test only on a disposable GitHub-hosted runner.'
}
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:RUNNER_TEMP "navopath-update-$env:GITHUB_RUN_ID"
New-Item -ItemType Directory -Path $dir -Force | Out-Null
$install = Join-Path $dir 'app'
$marker = Join-Path $install 'resources/navopath-upgraded-from'
$previous = Join-Path $dir 'beta-42.exe'
Invoke-WebRequest -Uri 'https://github.com/shawn89890916/NavoPath-planner/releases/download/v2.0.0-beta.42/NavoPath-Setup.exe' -OutFile $previous
$actual = [Convert]::ToBase64String([Convert]::FromHexString((Get-FileHash -LiteralPath $previous -Algorithm SHA512).Hash))
if ($actual -ne 'aa4GPEtobiOHLGP3Bliw1BHeWlbkJ3bACk5tWlbV07LDpYF2O6lZCQD9UGMabr/F7g5vx4dvmgPR4N8K4Gw/uQ==') {
  throw 'Unexpected digest for the Beta 42 installer.'
}
function Install-NavoPath($exe) {
  $process = Start-Process -FilePath $exe -ArgumentList "/S /currentuser /D=$install" -WindowStyle Hidden -Wait -PassThru
  if ($process.ExitCode -ne 0 -or -not (Test-Path -LiteralPath (Join-Path $install 'NavoPath.exe'))) {
    throw "Installation did not complete: $exe ($($process.ExitCode))."
  }
}
Install-NavoPath $previous
if (Test-Path -LiteralPath $marker) { throw 'Beta 42 unexpectedly contains the installer marker.' }
$candidate = 'D:/navopath-build/NavoPath-Setup.exe'

# Exercise the actual NSIS bootstrap with a separate, real low-space temp
# volume. The existing install and the candidate remain on the normal drive.
$mount = Join-Path $dir 'low-temp'
$vhd = Join-Path $dir 'low-temp.vhd'
New-Item -ItemType Directory -Path $mount | Out-Null
$script = Join-Path $dir 'low-temp.diskpart.txt'
$detach = Join-Path $dir 'detach-low-temp.diskpart.txt'
@(
  "create vdisk file=`"$vhd`" maximum=128 type=expandable"
  "select vdisk file=`"$vhd`""
  'attach vdisk'
  'create partition primary'
  'format fs=ntfs quick label=NavoPathLowTemp'
  "assign mount=`"$mount`""
) | Set-Content -LiteralPath $script -Encoding Ascii
@("select vdisk file=`"$vhd`"", 'detach vdisk') | Set-Content -LiteralPath $detach -Encoding Ascii
$originalTemp = $env:TEMP
$originalTmp = $env:TMP
try {
  & diskpart.exe /s $script
  if ($LASTEXITCODE -ne 0) { throw 'Could not mount the disposable test volume.' }
  $vol = Get-Volume -FileSystemLabel 'NavoPathLowTemp'
  $part = Get-Partition | Where-Object { $_.AccessPaths -contains ($mount + '\') }
  if (@($vol).Count -ne 1 -or @($part).Count -ne 1 -or
      (Get-Volume -Partition $part).UniqueId -ne $vol.UniqueId -or
      $vol.SizeRemaining -ge 256MB) {
    throw 'The scratch mount is not the intended low-space volume.'
  }
  $installedFiles = @('NavoPath.exe', 'icudtl.dat', 'resources.pak', 'resources/app.asar')
  $before = @{}
  foreach ($name in $installedFiles) {
    $before[$name] = (Get-FileHash -LiteralPath (Join-Path $install $name)).Hash
  }
  $env:TEMP = $mount
  $env:TMP = $mount
  $process = Start-Process -FilePath $candidate -ArgumentList "/S /currentuser /D=$install" -WindowStyle Hidden -PassThru
  if (-not $process.WaitForExit(90000)) {
    Stop-Process -InputObject $process -ErrorAction SilentlyContinue
    throw 'The silent installer blocked instead of leaving with ERROR_DISK_FULL.'
  }
  if ($process.ExitCode -ne 112) { throw "Expected ERROR_DISK_FULL (112), got $($process.ExitCode)." }
  foreach ($name in $installedFiles) {
    if ((Get-FileHash -LiteralPath (Join-Path $install $name)).Hash -ne $before[$name]) {
      throw "Low space changed the installed file: $name."
    }
  }
  if (Test-Path -LiteralPath $marker) { throw 'The low-space run started installing the upgrade.' }
  Write-Output 'Verified low-space exit 112 without replacing existing program files.'
} finally {
  $env:TEMP = $originalTemp
  $env:TMP = $originalTmp
  if (Test-Path -LiteralPath $vhd) { & diskpart.exe /s $detach }
}

Install-NavoPath $candidate
$version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
$expected = "2.0.0-beta.42|$version"
if ((Get-Content -LiteralPath $marker -Raw) -cne $expected) { throw "Expected installer upgrade marker $expected ." }
Write-Output "Verified Windows in-place install marker: $expected"
