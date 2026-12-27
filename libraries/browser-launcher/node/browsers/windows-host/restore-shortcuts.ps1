$runName = Split-Path $PSScriptRoot -Leaf
$anyRun = '\\capture-\d+-\w+\\'
$places = "$env:APPDATA\Microsoft\Windows"
$shellFiles = "$places\Recent\CustomDestinations\*", "$places\Start Menu\Programs\*Firefox*.lnk"

function Test-Mention {
    param([byte[]]$Bytes, [string]$Pattern)
    $utf16 = [Text.Encoding]::Unicode
    $shifted = $utf16.GetString($Bytes, [Math]::Min(1, $Bytes.Length), [Math]::Max(0, $Bytes.Length - 1))
    $readings = $utf16.GetString($Bytes), $shifted, [Text.Encoding]::Latin1.GetString($Bytes)
    @($readings -match $Pattern).Count -gt 0
}

function Read-ShellFile {
    param([string]$Path)
    try { , [IO.File]::ReadAllBytes($Path) }
    catch [IO.FileNotFoundException] { $null }
}

function Save-ShellFile {
    $script:savedFiles = @{}
    foreach ($file in Get-Item $shellFiles -ErrorAction SilentlyContinue) {
        $bytes = Read-ShellFile $file.FullName
        if ($null -eq $bytes) { continue }
        if (-not (Test-Mention $bytes $anyRun)) { $script:savedFiles[$file.FullName] = $bytes }
    }
}

function Restore-ShellFile {
    foreach ($file in Get-Item $shellFiles -ErrorAction SilentlyContinue) {
        $bytes = Read-ShellFile $file.FullName
        if ($null -eq $bytes) { continue }
        if (-not (Test-Mention $bytes ([regex]::Escape($runName)))) { continue }
        $saved = $script:savedFiles[$file.FullName]
        if ($null -eq $saved) { [IO.File]::Delete($file.FullName) }
        else { [IO.File]::WriteAllBytes($file.FullName, $saved) }
    }
}
