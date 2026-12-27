$removeAttempts = 50
$pauseMilliseconds = 100

function Wait-End {
    param([Diagnostics.Process]$Browser)
    $inputEnded = [Console]::OpenStandardInput().CopyToAsync([IO.Stream]::Null)
    [void][Threading.Tasks.Task]::WaitAny(@($inputEnded, $Browser.WaitForExitAsync()))
    if (-not $Browser.HasExited) {
        $Browser.Kill($true)
        $Browser.WaitForExit()
    }
}

function Remove-RunFolder {
    [CmdletBinding(SupportsShouldProcess)]
    param()
    if (-not $PSCmdlet.ShouldProcess($PSScriptRoot, 'Remove')) { return }
    for ($attempt = 1; Test-Path $PSScriptRoot; $attempt++) {
        try { Remove-Item $PSScriptRoot -Recurse -Force }
        catch {
            if ($attempt -eq $removeAttempts) { throw }
            Start-Sleep -Milliseconds $pauseMilliseconds
        }
    }
}
