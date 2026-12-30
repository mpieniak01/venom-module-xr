param(
    [string]$Unity = 'C:\Program Files\Unity\Hub\Editor\6000.6.0f1\Editor\Unity.exe',
    [string]$VenomOrigin,
    [string]$VenomCa,
    [string]$Stage
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Unity -PathType Leaf)) { throw "Unity Editor missing: $Unity" }
if (!$Stage) { $Stage = Join-Path $env:TEMP ("venom-quest-scan-" + [guid]::NewGuid().ToString("N")) }
$stage = $Stage
if ((Test-Path -LiteralPath $stage) -and !(Test-Path -LiteralPath (Join-Path $stage 'Assets/ScannerScene.cs'))) {
    throw "Existing stage is not a Venom Quest scanner project: $stage"
}
New-Item -ItemType Directory -Path $stage -Force | Out-Null
foreach ($name in @("Assets", "Packages", "ProjectSettings")) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $stage -Recurse -Force
}
if ($VenomOrigin -or $VenomCa) {
    if (!$VenomOrigin -or !$VenomCa -or $VenomOrigin -cnotmatch '^https://(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2[0-9]|3[01]))\.\d{1,3}\.\d{1,3}:3443$') {
        throw 'Pass both the local HTTPS Venom origin (port 3443) and its public CA.'
    }
    $bridge = Join-Path $stage 'Assets/AndroidBridge'
    Set-Content -LiteralPath (Join-Path $bridge 'venom_environment_origin.txt') -Value $VenomOrigin -Encoding ascii
    Copy-Item -LiteralPath $VenomCa -Destination (Join-Path $bridge 'venom_environment_ca.crt') -Force
} else {
    # A cached build must never silently retain the previous installation's target.
    foreach ($file in @('venom_environment_origin.txt','venom_environment_ca.crt')) {
        $stagedFile = Join-Path (Join-Path $stage 'Assets/AndroidBridge') $file
        if (Test-Path -LiteralPath $stagedFile -PathType Leaf) { Remove-Item -LiteralPath $stagedFile }
    }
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
