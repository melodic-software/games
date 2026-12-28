param(
    [string]$BasePath = "$env:APPDATA\Microsoft\Windows",
    [string]$StatePath = "$env:LOCALAPPDATA\AgentBrowserShell.json",
    [string]$RunName = (Split-Path $PSScriptRoot -Leaf)
)

$script:shellBasePath = $BasePath
$script:shellStatePath = $StatePath
$script:shellRunName = $RunName
$anyRun = 'capture-\d+-\w+'
$shellMutexName = 'Local\AgentBrowserShellFiles'
$shellMutexMilliseconds = 30000

function Invoke-ShellTurn {
    param([scriptblock]$Work)
    $mutex = [Threading.Mutex]::new($false, $shellMutexName)
    try {
        try { $isHeld = $mutex.WaitOne($shellMutexMilliseconds) }
        catch [Threading.AbandonedMutexException] { $isHeld = $true }
        if (-not $isHeld) { throw "No turn at the shell files within $shellMutexMilliseconds ms." }
        try { & $Work }
        finally { $mutex.ReleaseMutex() }
    } finally { $mutex.Dispose() }
}

# Why: owners can finish in either order, so the baseline must outlive the first owner's run folder.
function Invoke-RunState {
    param([string]$Path, [scriptblock]$Change, [switch]$Leaving)
    $stateFile = $Path
    $applyChange = $Change
    $isLeaving = $Leaving.IsPresent
    Invoke-ShellTurn {
        $state = if ([IO.File]::Exists($stateFile)) {
            ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($stateFile)) -AsHashtable
        } else { @{ Runs = @{} } }

        if ($isLeaving) {
            if (-not $state.Runs.Contains($script:shellRunName)) { return }
            $state.Runs.Remove($script:shellRunName)
        }
        foreach ($name in @($state.Runs.Keys)) {
            $run = $state.Runs[$name]
            $started = if ($run.Pid) { (Get-Process -Id $run.Pid -ErrorAction SilentlyContinue).StartTime }
            if (-not $started -or $started.ToUniversalTime().Ticks -ne $run.Started) {
                $state.Runs.Remove($name)
            }
        }
        & $applyChange $state
        if (-not $isLeaving) {
            $state.Runs[$script:shellRunName] = @{
                Pid = $PID
                Started = (Get-Process -Id $PID).StartTime.ToUniversalTime().Ticks
            }
        }
        if ($state.Runs.Count -eq 0) {
            [IO.File]::Delete($stateFile)
        } else {
            # Why: atomic write-and-move ensures an abandoned mutex leaves the next owner a complete snapshot.
            $pending = "$stateFile.new"
            [IO.File]::WriteAllText($pending, (ConvertTo-Json $state -Compress))
            [IO.File]::Move($pending, $stateFile, $true)
        }
    }
}

function Get-ShellFile {
    $folders = @{
        'Recent\CustomDestinations' = '*'
        'Start Menu\Programs' = '*Firefox*.lnk'
    }
    foreach ($folder in $folders.Keys) {
        try { [IO.Directory]::GetFiles((Join-Path $script:shellBasePath $folder), $folders[$folder]) }
        catch [IO.DirectoryNotFoundException] { continue }
    }
}

function Test-Mention {
    param([byte[]]$Bytes, [string]$Pattern)
    $utf16 = [Text.Encoding]::Unicode
    $shifted = $utf16.GetString($Bytes, [Math]::Min(1, $Bytes.Length), [Math]::Max(0, $Bytes.Length - 1))
    $readings = $utf16.GetString($Bytes), $shifted, [Text.Encoding]::Latin1.GetString($Bytes)
    @($readings -match "(?<![\w-])$Pattern(?![\w-])").Count -gt 0
}

function Read-ShellFile {
    param([string]$Path)
    try { , [IO.File]::ReadAllBytes($Path) }
    catch [IO.FileNotFoundException] { $null }
}

function Save-ShellFile {
    Invoke-RunState $script:shellStatePath {
        param($state)
        $first = $state.Runs.Count -eq 0
        if ($first) {
            $previous = $state.Files ?? @{}
            $state.Files = @{}
        }
        foreach ($file in Get-ShellFile) {
            $bytes = Read-ShellFile $file
            if ($null -eq $bytes) { continue }
            if (-not (Test-Mention $bytes $anyRun)) {
                $state.Files[$file] = [Convert]::ToBase64String($bytes)
            } elseif ($first) {
                # Why: a crashed owner may hold the only clean copy. Null protects an unknown file from deletion.
                $state.Files[$file] = $previous[$file]
            }
        }
    }
}

function Restore-ShellFile {
    Invoke-RunState $script:shellStatePath -Leaving -Change {
        param($state)
        $own = [regex]::Escape($script:shellRunName)
        foreach ($file in Get-ShellFile) {
            $bytes = Read-ShellFile $file
            if ($null -eq $bytes -or -not (Test-Mention $bytes $own)) { continue }
            if (-not $state.Files.Contains($file)) {
                [IO.File]::Delete($file)
            } elseif ($null -ne $state.Files[$file]) {
                [IO.File]::WriteAllBytes($file, [Convert]::FromBase64String($state.Files[$file]))
            }
        }
    }
}
