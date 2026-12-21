# Windows fallback for a dormant LAN portproxy entry. Run as the signed-in user.
# Install the current copy and start it, or use -Remove to undo this fallback only.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, ParameterSetName = 'Install')][string]$WifiAddress,
    [Parameter(Mandatory = $true, ParameterSetName = 'Install')][string]$QuestAddress,
    [Parameter(Mandatory = $true, ParameterSetName = 'Remove')][switch]$Remove
)
$ErrorActionPreference = 'Stop'
$directory = Join-Path $env:LOCALAPPDATA 'VenomXR'
$entry = Join-Path $directory 'quest_wifi.mjs'
$startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'Venom XR Wi-Fi.lnk'
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($startup)
if ((Test-Path -LiteralPath $startup) -and !$link.Arguments.StartsWith('"' + $entry + '" ')) {
    throw "Another startup link already uses $startup"
}
if (!$Remove) {
    foreach ($address in @($WifiAddress, $QuestAddress)) {
        if ($address -notmatch '^(192\.168|10\.\d{1,3}|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}$' -or
            ([ipaddress]$address).ToString() -ne $address) {
            throw 'Both addresses must be private IPv4 addresses.'
        }
    }
    if ($WifiAddress -eq $QuestAddress) { throw 'Two distinct IP addresses required.' }
    $runtime = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
    $source = Join-Path $PSScriptRoot 'quest_wifi.mjs'
    & $runtime --check $source
    if ($LASTEXITCODE -ne 0) { throw 'Node.js cannot run quest_wifi.mjs' }
    New-Item -ItemType Directory -Force -Path $directory | Out-Null
    Copy-Item -LiteralPath $source -Destination $entry
}
# Only replace the running copy installed by this script for the current user.
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object {
    $_.CommandLine -and $_.CommandLine.Contains('"' + $entry + '" ')
} | ForEach-Object { Stop-Process -Id $_.ProcessId }
if ($Remove) {
    foreach ($path in @($startup, $entry)) {
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
    }
    return
}
$link.TargetPath = $runtime
$link.Arguments = '"' + $entry + '" ' + $WifiAddress + ' ' + $QuestAddress
$link.WorkingDirectory = $directory
$link.WindowStyle = 7
$link.Description = "Venom XR Wi-Fi. Quest $QuestAddress to $WifiAddress on port 3443."
$link.Save()
Start-Process -FilePath $runtime -WorkingDirectory $directory -WindowStyle Hidden -ArgumentList $link.Arguments -PassThru
