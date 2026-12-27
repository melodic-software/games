param([Parameter(Mandatory)][string]$File, [Parameter(Mandatory)][string]$Title, [string]$Program)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$profileName = 'Agents'

. (Join-Path $PSScriptRoot 'find-program.ps1')
if (-not $Program) { $Program = Find-Program $File $Title }

. (Join-Path $PSScriptRoot 'restore-shortcuts.ps1')
. (Join-Path $PSScriptRoot 'end-of-run.ps1')
Save-ShellFile
$edgeMarks = 'HKCU:\Software\Microsoft\Edge\PrefsEnclave'
$marksBefore = (Get-Item $edgeMarks -ErrorAction SilentlyContinue)?.GetValueNames()

$env:TEMP = $env:TMP = (New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot 'temporary')).FullName

$browser = Start-Process -FilePath $Program -PassThru -ArgumentList @(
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

Wait-End $browser
Restore-ShellFile
foreach ($maker in 'Google\Chrome', 'Microsoft\Edge') {
    Remove-Item "HKCU:\Software\$maker\PreferenceMACs\$profileName" -Recurse -ErrorAction SilentlyContinue
}
if ($File -eq 'msedge.exe') {
    (Get-Item $edgeMarks -ErrorAction SilentlyContinue)?.GetValueNames() |
        Where-Object { $_ -notin $marksBefore } |
        ForEach-Object { Remove-ItemProperty -LiteralPath $edgeMarks -Name $_ }
}
Remove-RunFolder
