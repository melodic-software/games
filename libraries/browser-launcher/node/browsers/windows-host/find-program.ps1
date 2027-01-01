function Find-Program {
    param([string]$File, [string]$Title)

    $registered = "SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$File"
    $found = Get-Item "HKCU:\$registered", "HKLM:\$registered" -ErrorAction SilentlyContinue |
        ForEach-Object { "$($_.GetValue(''))".Trim('"') } | Where-Object { $_ } | Select-Object -First 1
    if (-not $found) {
        [Console]::Error.WriteLine("$Title is not installed on Windows. Install it, or choose another browser.")
        exit
    }
    $found
}
