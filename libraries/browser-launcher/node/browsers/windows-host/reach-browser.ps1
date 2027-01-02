param(
    [Parameter(Mandatory)][string]$File,
    [Parameter(Mandatory)][string]$Title,
    [Parameter(Mandatory)][string]$Folder,
    [Parameter(Mandatory)][string]$Words,
    [string]$Desktop
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$askedEveryMilliseconds = 20
$closingLimit = [TimeSpan]::FromSeconds(3)
$profileInUse = 21
$whole = [Threading.CancellationToken]::None
$asText = [Net.WebSockets.WebSocketMessageType]::Text
$allWords = "--user-data-dir=`"$Folder`" --remote-debugging-port=0 $Words"
$portFile = Join-Path $Folder 'DevToolsActivePort'
$lockFile = Join-Path $Folder 'lockfile'

. (Join-Path $PSScriptRoot 'find-program.ps1')
. (Join-Path $PSScriptRoot 'end-of-run.ps1')
if ($Desktop) { Add-Type -Path (Join-Path $PSScriptRoot 'hidden-desktop.cs') }

function Clear-LastRun {
    Remove-Item -LiteralPath $lockFile -Force -ErrorAction Ignore
    if (Test-Path -LiteralPath $lockFile) { return }
    Remove-Item -LiteralPath $portFile -Force -ErrorAction Ignore
    Get-ChildItem -LiteralPath $Folder -Directory -Depth 1 -Filter 'Sessions*' -ErrorAction Ignore |
        Remove-Item -Recurse -Force -ErrorAction Ignore
}

function Open-Browser {
    Clear-LastRun
    if ($Desktop) { [HiddenDesktop]::Start($Desktop, $program, $allWords) }
    else { Start-Process -FilePath $program -ArgumentList $allWords -PassThru }
}

function Find-BrowserBefore {
    param([datetime]$Moment)
    Get-CimInstance Win32_Process -Filter "Name = '$File'" |
        Where-Object { "$($_.CommandLine)".Contains($Folder) -and $_.CommandLine -notlike '*--type=*' } |
        ForEach-Object { Get-Process -Id $_.ProcessId -ErrorAction Ignore } |
        Where-Object { $_.StartTime -lt $Moment } |
        Select-Object -First 1
}

function Connect-Browser {
    try { $port, $path = [IO.File]::ReadAllLines($portFile) }
    catch [IO.IOException] { return }
    $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    if ($port -notin $listeners.Port) { return }
    $socket = [Net.WebSockets.ClientWebSocket]::new()
    try { [void]$socket.ConnectAsync("ws://127.0.0.1:$port$path", $whole).GetAwaiter().GetResult() }
    catch [Net.WebSockets.WebSocketException] { return }
    $socket
}

try {
    try { $program = Find-Program $File $Title }
    catch { [Console]::Error.WriteLine($_.Exception.Message); exit 0 }
    $started = $null
    while ($true) {
        if (-not $started) {
            $started = Open-Browser
            $startedAt = $started.StartTime
            $takenBy = $null
        }
        $hasHandedOver = $started.HasExited
        $isOwnPort = (Get-Item $portFile -ErrorAction Ignore).LastWriteTime -gt $startedAt
        if (($hasHandedOver -or $isOwnPort) -and ($socket = Connect-Browser)) { break }
        if ($hasHandedOver) {
            if ($started.ExitCode) {
                [Console]::Error.WriteLine("$Title ended with the code $($started.ExitCode) before its window opened.")
                exit [int]($started.ExitCode -eq $profileInUse)
            }
            if (-not $takenBy) { $takenBy = Find-BrowserBefore $startedAt }
            if (-not $takenBy -or $takenBy.HasExited) { $started = $null }
        }
        Start-Sleep -Milliseconds $askedEveryMilliseconds
    }

    $lines = [IO.StreamReader]::new([Console]::OpenStandardInput())
    $output = [Console]::OpenStandardOutput()
    $buffer = [ArraySegment[byte]][byte[]]::new(1MB)
    $nextLine = $lines.ReadLineAsync()
    $nextPiece = $socket.ReceiveAsync($buffer, $whole)
    while ($true) {
        $which = [Threading.Tasks.Task]::WaitAny(@($nextLine, $nextPiece))
        if ($which -eq 0) {
            $line = $nextLine.GetAwaiter().GetResult()
            if ($null -eq $line) { break }
            $bytes = [ArraySegment[byte]][Text.Encoding]::UTF8.GetBytes($line)
            [void]$socket.SendAsync($bytes, $asText, $true, $whole).GetAwaiter().GetResult()
            $nextLine = $lines.ReadLineAsync()
            continue
        }
        $piece = $nextPiece.GetAwaiter().GetResult()
        if ($piece.MessageType -ne $asText) { exit 1 }
        $output.Write($buffer.Array, 0, $piece.Count)
        if ($piece.EndOfMessage) { $output.WriteByte(10); $output.Flush() }
        $nextPiece = $socket.ReceiveAsync($buffer, $whole)
    }
    [void]$socket.CloseOutputAsync('NormalClosure', '', $whole).Wait($closingLimit)
} finally {
    Remove-RunFolder
}
