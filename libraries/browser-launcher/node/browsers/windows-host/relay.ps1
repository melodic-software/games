# Why: On WSL, Windows kills a process writing to a closed stdout pipe before cleanup runs,
# so debugger relay stays separate from browser lifecycle scripts.
param([Parameter(Mandatory)][int]$Port)

$connection = [Net.Sockets.TcpClient]::new('127.0.0.1', $Port)
$connection.NoDelay = $true
$browser = $connection.GetStream()
$fromBrowser = $browser.CopyToAsync([Console]::OpenStandardOutput())
$toBrowser = [Console]::OpenStandardInput().CopyToAsync($browser)
[void][Threading.Tasks.Task]::WaitAny(@($fromBrowser, $toBrowser))
