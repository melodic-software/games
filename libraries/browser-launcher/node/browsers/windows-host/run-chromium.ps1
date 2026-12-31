param([string]$File, [string]$Title, [string]$Program, [switch]$Visible)

$profilePrefix = 'Agents'
$edgeMarks = 'HKCU:\Software\Microsoft\Edge\PrefsEnclave'

function Get-ProfileName {
    param([string]$RunFolder)
    $leaf = Split-Path $RunFolder -Leaf
    # Why: Windows registry keys are case-insensitive; hex-escaping keeps case and punctuation distinct.
    $safe = $leaf -creplace '[^a-z0-9-]', { '_{0:x4}' -f [int][char]$_.Value }
    "$profilePrefix-$safe"
}

function Get-BrowserWord {
    param([string]$RunFolder, [switch]$Visible)
    '--remote-debugging-port=0'
    "--user-data-dir=`"$(Join-Path $RunFolder 'profile')`""
    "--profile-directory=$(Get-ProfileName $RunFolder)"
    '--no-first-run'
    '--disable-component-update'
    '--disable-background-networking'
    if ($Visible) { '--no-default-browser-check' } else { '--headless=new', '--mute-audio' }
    'about:blank'
}

function Get-EdgeMark {
    if (Test-Path -LiteralPath $edgeMarks) {
        (Get-Item -LiteralPath $edgeMarks).GetValueNames()
    }
}

function Save-EdgeMark {
    Invoke-RunState "$script:shellStatePath.edge" {
        param($state)
        if ($state.Runs.Count -eq 0) { $state.Marks = @(Get-EdgeMark) }
    }
}

function Restore-EdgeMark {
    Invoke-RunState "$script:shellStatePath.edge" -Leaving -Change {
        param($state)
        if ($state.Runs.Count -eq 0) {
            Get-EdgeMark | Where-Object { $_ -notin $state.Marks } |
                ForEach-Object { Remove-ItemProperty -LiteralPath $edgeMarks -Name $_ }
        }
    }
}

if ($MyInvocation.InvocationName -eq '.') { return }
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if (-not $File -or -not $Title) { throw 'File and Title are required.' }
$profileName = Get-ProfileName $PSScriptRoot
$isEdge = $File -eq 'msedge.exe'

. (Join-Path $PSScriptRoot 'find-program.ps1')
if (-not $Program) { $Program = Find-Program $File $Title }

. (Join-Path $PSScriptRoot 'restore-shortcuts.ps1')
. (Join-Path $PSScriptRoot 'end-of-run.ps1')
Save-ShellFile
try {
    if ($isEdge) { Save-EdgeMark }
    $env:TEMP = $env:TMP = (New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot 'temporary')).FullName

    $words = Get-BrowserWord $PSScriptRoot -Visible:$Visible
    $browser = Start-Process -FilePath $Program -PassThru -ArgumentList $words
    Wait-End $browser
} finally {
    try {
        if ($isEdge) { Restore-EdgeMark }
        foreach ($maker in 'Google\Chrome', 'Microsoft\Edge') {
            $macKey = "HKCU:\Software\$maker\PreferenceMACs\$profileName"
            Remove-Item -LiteralPath $macKey -Recurse -ErrorAction SilentlyContinue
        }
    } finally {
        Restore-ShellFile
    }
}
Remove-RunFolder
