param([string]$File, [string]$Title, [string]$Program, [string]$Option)

$profilePrefix = 'Agents'

function Get-ProfileName {
    param([string]$RunFolder)
    $leaf = Split-Path $RunFolder -Leaf
    $safe = $leaf -creplace '[^a-z0-9-]', { '_{0:x4}' -f [int][char]$_.Value }
    "$profilePrefix-$safe"
}

if ($MyInvocation.InvocationName -eq '.') { return }
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if (-not $File -or -not $Title) { throw 'File and Title are required.' }
$profileName = Get-ProfileName $PSScriptRoot

. (Join-Path $PSScriptRoot 'find-program.ps1')
if (-not $Program) { $Program = Find-Program $File $Title }

. (Join-Path $PSScriptRoot 'restore-shortcuts.ps1')
. (Join-Path $PSScriptRoot 'end-of-run.ps1')
Save-ShellFile
try {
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
        if ($Option) { $Option }
        'about:blank'
    )
    Wait-End $browser
} finally {
    try {
        $macKey = "HKCU:\Software\Google\Chrome\PreferenceMACs\$profileName"
        Remove-Item -LiteralPath $macKey -Recurse -ErrorAction SilentlyContinue
    } finally {
        Restore-ShellFile
    }
}
Remove-RunFolder
