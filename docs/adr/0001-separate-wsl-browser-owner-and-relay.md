# Keep Windows browser lifecycle and debugger relay in separate processes

On WSL, Windows ends a program at once when it writes to a closed output pipe, so a single PowerShell script that both owned the browser and relayed debugger traffic died before cleaning up and left Chrome running. Splitting lifecycle (`run-chromium.ps1` and `run-firefox.ps1`, quiet on standard output) from `relay.ps1` adds a process per connection, but guarantees cleanup of the browser, profile folder, shortcuts, and registry entries even after `kill -9`.
