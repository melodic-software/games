param([string]$Chrome)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$removeAttempts = 50
$profileName = 'Agents'

if (-not $Chrome) {
    $registered = 'SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe'
    $Chrome = Get-Item "HKCU:\$registered", "HKLM:\$registered" -ErrorAction SilentlyContinue |
        ForEach-Object { $_.GetValue('') } | Select-Object -First 1
}
if (-not $Chrome) {
    [Console]::Error.WriteLine('Google Chrome is not installed on Windows. Install it, or use another --browser.')
    exit
}

. (Join-Path $PSScriptRoot 'jump-lists.ps1')
Save-JumpList

$env:TEMP = $env:TMP = (New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot 'temporary')).FullName

$browser = Start-Process -FilePath $Chrome -PassThru -ArgumentList @(
    '--headless=new'
    '--remote-debugging-port=0'
    "--user-data-dir=`"$(Join-Path $PSScriptRoot 'profile')`""
    "--profile-directory=$profileName"
    '--no-first-run'
    '--disable-component-update'
    '--disable-background-networking'
    '--mute-audio'
    'about:blank'
)

$inputEnded = [Console]::OpenStandardInput().CopyToAsync([IO.Stream]::Null)
[void][Threading.Tasks.Task]::WaitAny(@($inputEnded, $browser.WaitForExitAsync()))

if (-not $browser.HasExited) {
    $browser.Kill($true)
    $browser.WaitForExit()
}
Restore-JumpList
Remove-Item "HKCU:\Software\Google\Chrome\PreferenceMACs\$profileName" -Recurse -ErrorAction SilentlyContinue
for ($attempt = 1; Test-Path $PSScriptRoot; $attempt++) {
    try {
        Remove-Item $PSScriptRoot -Recurse -Force
    } catch {
        if ($attempt -eq $removeAttempts) { throw }
        Start-Sleep -Milliseconds 100
    }
}
