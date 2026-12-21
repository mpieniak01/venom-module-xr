# Windows, current user only. Install does not start ADB until login or -Start.
[CmdletBinding(DefaultParameterSetName='Install')]
param(
    [Parameter(Mandatory, ParameterSetName='Install')]
    [ValidatePattern('^[a-zA-Z0-9]{6,64}$')]
    [string] $Serial,
    [Parameter(ParameterSetName='Install')]
    [switch] $Start,
    [Parameter(Mandatory, ParameterSetName='Remove')]
    [switch] $Uninstall
)

$ErrorActionPreference = 'Stop'
$directory = Join-Path $env:LOCALAPPDATA 'VenomXR\USB'
$scriptFile = Join-Path $directory 'quest_usb_restore.py'
$shortcutPath = Join-Path ([Environment]::GetFolderPath('Startup')) 'Venom XR USB.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$installed = Test-Path -LiteralPath $shortcutPath
if ($installed -and -not $shortcut.Arguments.StartsWith(('-I "{0}" --serial ' -f $scriptFile))) {
    throw "Existing unrelated shortcut preserved: $shortcutPath"
}
if ($Uninstall) {
    if ($installed) { Remove-Item -LiteralPath $shortcutPath }
    Write-Output 'Startup disabled. The watcher exits after its next poll. Existing tunnels are unchanged.'
    return
}

$pythonw = (Get-Command pythonw.exe -CommandType Application | Select-Object -First 1).Source
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
if (-not (Test-Path -LiteralPath $adb)) { throw "Android SDK missing: $adb" }
$arguments = '-I "{0}" --serial {1} --shortcut "{2}"' -f $scriptFile, $Serial, $shortcutPath
if ($installed -and $shortcut.Arguments -cne $arguments) {
    throw 'Another Quest serial is configured. Use -Uninstall first and let the watcher exit.'
}
New-Item -ItemType Directory -Force -Path $directory | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'quest_usb_restore.py') -Destination $scriptFile
$shortcut.TargetPath = $pythonw
$shortcut.Arguments = $arguments
$shortcut.WorkingDirectory = $directory
$shortcut.Description = 'Venom XR USB - restore localhost:3300 on Quest 3 reconnect'
$shortcut.Save()
Write-Output "Startup: $shortcutPath"
Write-Output "Last event: $directory\usb-status.txt"
if ($Start) {
    Start-Process -FilePath $pythonw -ArgumentList $arguments -WorkingDirectory $directory -WindowStyle Hidden
}
