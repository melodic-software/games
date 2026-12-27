param([Parameter(Mandatory)][string]$File, [Parameter(Mandatory)][string]$Title)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$leftOut = @(
    'updater.exe'
    'maintenanceservice.exe'
    'maintenanceservice_installer.exe'
    'default-browser-agent.exe'
    'crashreporter.exe'
    'pingsender.exe'
)
$copy = Join-Path $PSScriptRoot 'program'
. (Join-Path $PSScriptRoot 'find-program.ps1')
. (Join-Path $PSScriptRoot 'restore-shortcuts.ps1')
. (Join-Path $PSScriptRoot 'end-of-run.ps1')
$installed = Split-Path (Find-Program $File $Title)

$turn = [Threading.Mutex]::new($false, 'capture-firefox')
try { $isFree = $turn.WaitOne(0) } catch [Threading.AbandonedMutexException] { $isFree = $true }
if (-not $isFree) { throw 'Another run is using Firefox. Try again when it has ended.' }
Save-ShellFile

$noted = 'Default Browser Agent', 'DllPrefetchExperiment', 'Launcher', 'PreXULSkeletonUISettings', 'TaskBarIDs'
$notesByFolder = $noted | ForEach-Object { "HKCU:\Software\Mozilla\Firefox\$_" }
$updates = "$env:ProgramData\Mozilla-1de4eec8-1241-4177-a864-e594e8d1fb38"
$notesByNumber = "$updates\UpdateLock-*", "$updates\updates\*", 'HKCU:\Software\Mozilla\Firefox\Installer\*'
$notesBefore = @(Get-Item $notesByNumber -ErrorAction SilentlyContinue).PSPath

robocopy $installed $copy /E /MT:16 /XF $leftOut /XD uninstall tobedeleted | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Firefox could not be copied from $installed." }
[void](New-Item -ItemType Directory -Force (Join-Path $copy 'distribution'))
Copy-Item (Join-Path $PSScriptRoot 'policies.json') (Join-Path $copy 'distribution\policies.json')

Add-Type -Path (Join-Path $PSScriptRoot 'hidden-desktop.cs')
$env:TEMP = $env:TMP = (New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot 'temporary')).FullName
$env:MOZ_CRASHREPORTER_DISABLE = '1'
$program = Join-Path $copy $File
$profileFolder = Join-Path $PSScriptRoot 'profile'
$words = @(
    '--wait-for-browser'
    '--no-remote'
    '--new-instance'
    '--remote-debugging-port=0'
    "--profile `"$profileFolder`""
    'about:blank'
) -join ' '
$running = [HiddenDesktop]::Start((Split-Path $PSScriptRoot -Leaf), $program, $words)

Wait-End $running
foreach ($key in Get-Item $notesByFolder -ErrorAction SilentlyContinue) {
    $key.GetValueNames() |
        Where-Object { $_.StartsWith($copy, 'OrdinalIgnoreCase') } |
        ForEach-Object { Remove-ItemProperty -LiteralPath $key.PSPath -Name $_ }
}
$startWithWindows = Get-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$startWithWindows.GetValueNames() |
    Where-Object { "$($startWithWindows.GetValue($_))".Contains($copy, 'OrdinalIgnoreCase') } |
    ForEach-Object { Remove-ItemProperty -LiteralPath $startWithWindows.PSPath -Name $_ }
Get-Item $notesByNumber -ErrorAction SilentlyContinue |
    Where-Object PSPath -NotIn $notesBefore |
    Remove-Item -Recurse -Force
Restore-ShellFile
Remove-RunFolder
