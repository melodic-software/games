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
$whole = [Threading.CancellationToken]::None
$asText = [Net.WebSockets.WebSocketMessageType]::Text
$allWords = "--user-data-dir=`"$Folder`" --remote-debugging-port=0 $Words"
$portFile = Join-Path $Folder 'DevToolsActivePort'

. (Join-Path $PSScriptRoot 'find-program.ps1')
. (Join-Path $PSScriptRoot 'end-of-run.ps1')
if ($Desktop) { Add-Type -Path (Join-Path $PSScriptRoot 'hidden-desktop.cs') }

function Open-Browser {
    if ($Desktop) { [HiddenDesktop]::Start($Desktop, $program, $allWords) }
    else { Start-Process -FilePath $program -ArgumentList $allWords -PassThru }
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

function Send-Line([string]$Line) {
    $bytes = [ArraySegment[byte]][Text.Encoding]::UTF8.GetBytes($Line)
    [void]$socket.SendAsync($bytes, $asText, $true, $whole).GetAwaiter().GetResult()
}

try {
    try { $program = Find-Program $File $Title }
    catch { [Console]::Error.WriteLine($_.Exception.Message); exit 0 }
    $lines = [IO.StreamReader]::new([Console]::OpenStandardInput())
    $nextLine = $lines.ReadLineAsync()
    $waiting = [Collections.Generic.Queue[string]]::new()
    $started = Open-Browser
    while (-not ($socket = Connect-Browser)) {
        while ($nextLine.IsCompleted) {
            $line = $nextLine.GetAwaiter().GetResult()
            if ($null -eq $line) { $started.Kill(); exit 0 }
            $waiting.Enqueue($line)
            $nextLine = $lines.ReadLineAsync()
        }
        if ($started.HasExited) { $started = Open-Browser }
        Start-Sleep -Milliseconds $askedEveryMilliseconds
    }

    $output = [Console]::OpenStandardOutput()
    $buffer = [ArraySegment[byte]][byte[]]::new(1MB)
    foreach ($line in $waiting) { Send-Line $line }
    $nextPiece = $socket.ReceiveAsync($buffer, $whole)
    while ($true) {
        $which = [Threading.Tasks.Task]::WaitAny(@($nextLine, $nextPiece))
        if ($which -eq 0) {
            $line = $nextLine.GetAwaiter().GetResult()
            if ($null -eq $line) { break }
            Send-Line $line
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
