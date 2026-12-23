param([Parameter(Mandatory)][int]$Port)

$connection = [Net.Sockets.TcpClient]::new('127.0.0.1', $Port)
$connection.NoDelay = $true
$chrome = $connection.GetStream()
$fromChrome = $chrome.CopyToAsync([Console]::OpenStandardOutput())
$toChrome = [Console]::OpenStandardInput().CopyToAsync($chrome)
[void][Threading.Tasks.Task]::WaitAny(@($fromChrome, $toChrome))
