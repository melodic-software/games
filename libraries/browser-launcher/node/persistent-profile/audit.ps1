param([Parameter(Mandatory)][ValidateSet('start', 'read')][string]$Mode, [string]$Folder, [string]$Key, [string]$From)
$ErrorActionPreference = 'Stop'
if ($Mode -eq 'start') {
    foreach ($guid in '0CCE921D', '0CCE921E', '0CCE922B') {
        & auditpol.exe /set "/subcategory:{$guid-69AE-11D9-BED3-505054503030}" /success:enable | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "auditpol refused $guid" }
    }
    & wevtutil.exe sl Security /ms:1073741824
    $policy = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Policies\System\Audit'
    New-Item -Path $policy -Force | Out-Null
    Set-ItemProperty -Path $policy -Name ProcessCreationIncludeCmdLine_Enabled -Value 1 -Type DWord
    $everyone = [Security.Principal.SecurityIdentifier]'S-1-1-0'
    $files = [Security.AccessControl.FileSystemAuditRule]::new($everyone, 'WriteData, AppendData, WriteExtendedAttributes, WriteAttributes, Delete, DeleteSubdirectoriesAndFiles', 'ContainerInherit, ObjectInherit', 'None', 'Success')
    $acl = Get-Acl -LiteralPath $Folder -Audit
    $acl.AddAuditRule($files)
    Set-Acl -LiteralPath $Folder -AclObject $acl
    $values = [Security.AccessControl.RegistryAuditRule]::new($everyone, 'SetValue, CreateSubKey, Delete', 'ContainerInherit', 'None', 'Success')
    foreach ($one in @(Get-Item -LiteralPath $Key) + @(Get-ChildItem -LiteralPath $Key -Recurse)) {
        $acl = Get-Acl -LiteralPath $one.PSPath -Audit
        $acl.AddAuditRule($values)
        Set-Acl -LiteralPath $one.PSPath -AclObject $acl
    }
    'started'
    return
}
$filter = @{ LogName = 'Security'; Id = 4657, 4663, 4688; StartTime = [DateTime]::Parse($From).ToLocalTime() }
$events = Get-WinEvent -FilterHashtable $filter -Oldest -ErrorAction SilentlyContinue | ForEach-Object {
    $data = @{}
    foreach ($one in ([xml]$_.ToXml()).Event.EventData.Data) { $data[$one.Name] = $one.'#text' }
    $isStart = $_.Id -eq 4688
    [pscustomobject]@{
        id = $_.Id
        record = $_.RecordId
        at = $_.TimeCreated.ToUniversalTime().ToString('o')
        process = [Convert]::ToInt64($(if ($isStart) { $data.NewProcessId } else { $data.ProcessId }), 16)
        program = $(if ($isStart) { $data.NewProcessName } else { $data.ProcessName })
        parent = $(if ($isStart) { [Convert]::ToInt64($data.ProcessId, 16) } else { 0 })
        words = $data.CommandLine
        place = $data.ObjectName
        value = $data.ObjectValueName
        access = $data.AccessMask
    }
}
ConvertTo-Json -InputObject @($events) -Compress -Depth 3
