param(
    [Parameter(Mandatory)][string]$File,
    [Parameter(Mandatory)][string]$Title,
    [Parameter(Mandatory)][string]$Folder,
    [Parameter(Mandatory)][string]$Words,
    [Parameter(Mandatory)][string]$Url,
    [string]$Desktop
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$askedEveryMilliseconds = 20
$openingLimit = [TimeSpan]::FromSeconds(20)
$closingLimit = [TimeSpan]::FromSeconds(3)
$whole = [Threading.CancellationToken]::None
$asText = [Net.WebSockets.WebSocketMessageType]::Text

. (Join-Path $PSScriptRoot 'find-program.ps1')
. (Join-Path $PSScriptRoot 'end-of-run.ps1')
if ($Desktop) { Add-Type -Path (Join-Path $PSScriptRoot 'hidden-desktop.cs') }

function Start-Browser {
    $all = "--user-data-dir=`"$Folder`" --remote-debugging-port=0 $Words $Url"
    if ($Desktop) { [HiddenDesktop]::Start($Desktop, $program, $all) }
    else { Start-Process -FilePath $program -ArgumentList $all -PassThru }
}

function Connect-Browser {
    try { $port, $path = [IO.File]::ReadAllLines((Join-Path $Folder 'DevToolsActivePort')) }
    catch [IO.IOException] { return }
    $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    if ($port -notin $listeners.Port) { return }
    $socket = [Net.WebSockets.ClientWebSocket]::new()
    try { [void]$socket.ConnectAsync("ws://127.0.0.1:$port$path", $limit.Token).GetAwaiter().GetResult() }
    catch [Net.WebSockets.WebSocketException] { return }
    $socket
}

function Send-Line {
    param([string]$Line)
    $bytes = [ArraySegment[byte]][Text.Encoding]::UTF8.GetBytes($Line)
    [void]$socket.SendAsync($bytes, $asText, $true, $whole).GetAwaiter().GetResult()
}

$limit = [Threading.CancellationTokenSource]::new($openingLimit)
$own = [Collections.Generic.HashSet[string]]::new()
try {
    $program = Find-Program $File $Title
    $started = Start-Browser
    while (-not ($socket = Connect-Browser)) {
        if ($started.HasExited) { $started = Start-Browser }
        Start-Sleep -Milliseconds $askedEveryMilliseconds
        $limit.Token.ThrowIfCancellationRequested()
    }

    $lines = [IO.StreamReader]::new([Console]::OpenStandardInput())
    $output = [Console]::OpenStandardOutput()
    $buffer = [ArraySegment[byte]][byte[]]::new(1MB)
    $message = [IO.MemoryStream]::new()
    $nextLine = $lines.ReadLineAsync()
    $nextPiece = $socket.ReceiveAsync($buffer, $limit.Token)
    $hasInput = $true
    while ($hasInput -or $own.Count -eq 0) {
        [Threading.Tasks.Task[]]$waiting = if ($hasInput) { $nextLine, $nextPiece } else { $nextPiece }
        $which = [Threading.Tasks.Task]::WaitAny($waiting)
        if ($waiting[$which] -eq $nextLine) {
            $line = $nextLine.GetAwaiter().GetResult()
            if ($null -eq $line) { $hasInput = $false; continue }
            if ($line.StartsWith('+')) { [void]$own.Add($line.Substring(1)) } else { Send-Line $line }
            $nextLine = $lines.ReadLineAsync()
            continue
        }
        $piece = $nextPiece.GetAwaiter().GetResult()
        if ($piece.MessageType -ne $asText) { break }
        if ($own.Count -eq 0) { $message.Write($buffer.Array, 0, $piece.Count) }
        if ($hasInput) { $output.Write($buffer.Array, 0, $piece.Count) }
        if ($piece.EndOfMessage) {
            if ($hasInput) { $output.WriteByte(10); $output.Flush() }
            $text = [Text.Encoding]::UTF8.GetString($message.ToArray())
            $message.SetLength(0)
            if ($text.Contains($Url)) {
                $window = (ConvertFrom-Json $text).params.targetInfo
                if ($window) { [void]$own.Add($window.targetId); $limit.CancelAfter(-1) }
            }
        }
        $nextPiece = $socket.ReceiveAsync($buffer, $limit.Token)
    }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    if ($limit.IsCancellationRequested) { exit 0 }
    exit 1
} finally {
    foreach ($target in $own) {
        if ($socket.State -ne 'Open') { break }
        Send-Line (ConvertTo-Json @{ id = 0; method = 'Target.closeTarget'; params = @{ targetId = $target } } -Compress)
    }
    if ($socket.State -eq 'Open') { [void]$socket.CloseAsync('NormalClosure', '', $whole).Wait($closingLimit) }
    Remove-RunFolder
}
