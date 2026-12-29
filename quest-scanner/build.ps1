param(
    [string]$Unity = 'C:\Program Files\Unity\Hub\Editor\6000.6.0f1\Editor\Unity.exe'
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Unity -PathType Leaf)) { throw "Unity Editor missing: $Unity" }
$stage = Join-Path $env:TEMP ("venom-quest-scan-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $stage | Out-Null
foreach ($name in @("Assets", "Packages", "ProjectSettings")) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $stage -Recurse
}
$log = Join-Path $stage "unity-build.log"
Write-Host "Staged project: $stage"
$arguments = '-batchmode -nographics -quit -projectPath "{0}" -buildTarget Android -executeMethod ScannerBuild.Build -logFile "{1}"' -f $stage, $log
$process = Start-Process -FilePath $Unity -ArgumentList $arguments -WindowStyle Hidden -Wait -PassThru
if ($process.ExitCode -ne 0) { throw "Unity exited $($process.ExitCode). See $log" }
$apk = Join-Path $stage "build/VenomQuestScan.apk"
if (-not (Test-Path -LiteralPath $apk -PathType Leaf)) { throw "APK missing. See $log" }
Get-FileHash -LiteralPath $apk -Algorithm SHA256
Write-Host "Build log: $log"
