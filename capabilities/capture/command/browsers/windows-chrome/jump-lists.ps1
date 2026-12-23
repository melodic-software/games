$runName = Split-Path $PSScriptRoot -Leaf
$anyRun = '\\capture-\d+-\w+\\'
$jumpLists = "$env:APPDATA\Microsoft\Windows\Recent\CustomDestinations\*"

function Test-Mention {
    param([byte[]]$Bytes, [string]$Pattern)

    $start = [Math]::Min(1, $Bytes.Length)
    $shifted = [Text.Encoding]::Unicode.GetString($Bytes, $start, $Bytes.Length - $start)
    [Text.Encoding]::Unicode.GetString($Bytes) -match $Pattern -or
    $shifted -match $Pattern -or
    [Text.Encoding]::Latin1.GetString($Bytes) -match $Pattern
}

function Save-JumpList {
    $script:saved = @{}
    foreach ($file in Get-Item $jumpLists -ErrorAction SilentlyContinue) {
        $bytes = [IO.File]::ReadAllBytes($file.FullName)
        if (-not (Test-Mention $bytes $anyRun)) { $script:saved[$file.FullName] = $bytes }
    }
}

function Restore-JumpList {
    foreach ($file in Get-Item $jumpLists -ErrorAction SilentlyContinue) {
        $bytes = [IO.File]::ReadAllBytes($file.FullName)
        if (-not (Test-Mention $bytes ([regex]::Escape($runName)))) { continue }
        if ($script:saved.ContainsKey($file.FullName)) {
            [IO.File]::WriteAllBytes($file.FullName, $script:saved[$file.FullName])
        } else {
            Remove-Item -LiteralPath $file.FullName
        }
    }
}
