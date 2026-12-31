param(
    [Parameter(Mandatory=$true)][string]$SdkAssemblies,
    [string]$UnityData = 'C:\Program Files\Unity\Hub\Editor\6000.6.0f1\Editor\Data'
)
$ErrorActionPreference = 'Stop'
# Offline compiler validation against an existing independently licensed project's
# compiled SDK packages. This is supplementary; it does not produce an APK.
$stage = Join-Path $env:TEMP ("venom-quest-check-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $stage | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot "Assets") -Destination $stage -Recurse
$refs = @(Get-ChildItem "$UnityData/Managed/UnityEngine" -Filter '*.dll' |
    ForEach-Object { "/reference:$($_.FullName)" })
$refs += @(Get-ChildItem $SdkAssemblies -Filter '*.dll' |
    Where-Object Name -Match '^(Oculus\.VR|Unity\.XR\.|Unity\.Collections\.dll|Meta\.XR\.EnvironmentDepth\.dll|Meta\.XR\.BuildingBlocks\.AIBlocks\.dll)' |
    ForEach-Object { "/reference:$($_.FullName)" })
$refs += "/reference:$UnityData/PlaybackEngines/AndroidPlayer/UnityEditor.Android.Extensions.dll"
$refs += "/reference:$UnityData/MonoBleedingEdge/lib/mono/4.5/Facades/netstandard.dll"
$refs += @(Get-ChildItem "$UnityData/MonoBleedingEdge/lib/mono/4.5" -Filter '*.dll' |
    Where-Object Name -Match '^(mscorlib|System|System.Core|System.Xml)\.dll$' |
    ForEach-Object { "/reference:$($_.FullName)" })
$dotnet = Join-Path $UnityData "DotNetSdk/dotnet.exe"
$csc = Join-Path $UnityData "DotNetSdk/sdk/8.0.318/Roslyn/bincore/csc.dll"
$editorFiles = @(Get-ChildItem "$stage/Assets" -Recurse -Filter '*.cs' | ForEach-Object FullName)
$runtimeFiles = @(Get-ChildItem "$stage/Assets" -Filter '*.cs' | ForEach-Object FullName)
& $dotnet $csc /nologo /target:library /langversion:9 /nostdlib /define:UNITY_EDITOR,UNITY_ANDROID "/out:$stage/ScannerCompile.dll" @refs @editorFiles
if ($LASTEXITCODE -ne 0) { throw "Editor compile failed." }
& $dotnet $csc /nologo /target:library /langversion:9 /nostdlib /define:UNITY_ANDROID "/out:$stage/ScannerAndroidCompile.dll" @refs @runtimeFiles
if ($LASTEXITCODE -ne 0) { throw "Android source compile failed." }
@"
public static class FixtureEntry
{
    public static void Main(string[] args)
    {
        Venom.QuestScanner.ScannerFixture.Write(args[0]);
        System.Console.WriteLine("VENOM_FIXTURE_PASS");
    }
}
"@ | Set-Content -Encoding utf8 (Join-Path $stage "FixtureEntry.cs")
& $dotnet $csc /nologo /target:exe /langversion:9 /nostdlib "/out:$stage/Fixture.exe" @refs "$stage/FixtureEntry.cs" "$stage/Assets/ScannerGeometry.cs" "$stage/Assets/ScannerFixture.cs" "$stage/Assets/ScannerCameraInput.cs" "$stage/Assets/ScannerTracking.cs"
if ($LASTEXITCODE -ne 0) { throw "Fixture compile failed." }
$previousMonoPath = $env:MONO_PATH
try {
    $env:MONO_PATH = "$UnityData/Managed/UnityEngine"
    & "$UnityData/MonoBleedingEdge/bin/mono.exe" "$stage/Fixture.exe" "$stage/build/fixture.json"
    if ($LASTEXITCODE -ne 0) { throw "Fixture execution failed." }
} finally {
    $env:MONO_PATH = $previousMonoPath
}
Write-Host "Fixture: $stage/build/fixture.json"
