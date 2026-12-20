# Windows PowerShell 5.1. Ordinary Microsoft SQL CE 3.5 API only.
# No password attempts, no Autocom execution, no hardware or network access.
[CmdletBinding()]
param([string]$Root, [string]$Manifest = (Join-Path $PSScriptRoot 'Manifest.json'))
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSVersion.Major -lt 5 -or $env:OS -ne 'Windows_NT') {
    throw 'Windows PowerShell 5.1 required.'
}
$expectedSources = @('BrandSpecificData01.sdf','BrandSpecificData02.sdf','diagnostic.sdf',
    'RUS.sdf','x.sdf','vr_support.sdf','xGLocate.sdf')
$readFields = @('r_cmds','readfaultcodecmd','readfaultcodecmds','readdtccmd','readdtccmds')
$eraseFields = @('e_cmds','erasefaultcodecmd','erasefaultcodecmds','erasedtccmd','erasedtccmds',
    'clearfaultcodecmd','clearfaultcodecmds')
$nameFields = @('prot','protocol','protocolname','obdprotocol','obdprotocolname','name')
$manifestItem = Get-Item -LiteralPath $Manifest
if ($manifestItem.PSIsContainer -or $manifestItem.Length -gt 2097152) { throw 'Invalid manifest.' }
$m = Get-Content -LiteralPath $manifestItem.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
if ($m.schema -ne 1 -or @($m.sources).Count -ne 7 -or @($m.protocols).Count -gt 1500) {
    throw 'Invalid manifest schema.'
}
$protocols = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
foreach ($p in $m.protocols) {
    if ($p.name -cnotmatch '^[89]hd[A-Za-z0-9_-]{1,120}$' -or
        $p.name -match '^[89]hd(?:volvo|mb|sca|man|ren)bus' -or
        -not $protocols.Add([string]$p.name)) { throw 'Invalid or duplicate HD name.' }
}
if ($protocols.Count -eq 0) { throw 'Empty protocol list.' }
$selected = @($protocols | Sort-Object)
$seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
foreach ($s in $m.sources) {
    if ($s.name -cnotin $expectedSources -or -not $seen.Add([string]$s.name) -or
        $s.sha256 -cnotmatch '^[a-f0-9]{64}$' -or $s.bytes -lt 1 -or $s.bytes -gt 1073741824) {
        throw 'Invalid source identity.'
    }
}
if (-not $Root) {
    $default = if (${env:ProgramFiles(x86)}) { Join-Path ${env:ProgramFiles(x86)} 'Autocom' } else { '' }
    if ($default -and (Test-Path -LiteralPath $default -PathType Container)) { $Root = $default }
    elseif ($env:ProgramFiles -and (Test-Path -LiteralPath (Join-Path $env:ProgramFiles 'Autocom') -PathType Container)) {
        $Root = Join-Path $env:ProgramFiles 'Autocom'
    } else { $Root = Read-Host 'Enter Autocom folder or folder with your SDF copies' }
}
$rootItem = Get-Item -LiteralPath $Root -ErrorAction Stop
if (-not $rootItem.PSIsContainer -or ($rootItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'A local, non-reparse directory is required.'
}
if ($rootItem.FullName.StartsWith('\\')) { throw 'Network folders are not supported.' }
Write-Host 'Close Autocom. The script will only inspect matching local database copies.'
Write-Host ('Source directory: {0}' -f $rootItem.FullName)
if ((Read-Host 'Type READ to continue') -cne 'READ') { throw 'Cancelled.' }

function Get-Hash([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() }
function Get-Canonical([string]$Name) {
    $short = $Name -replace '\s*\(\d+\)(?=\.sdf$)', ''
    foreach ($n in $expectedSources) { if ($short -ieq $n) { return $n } }
    return $null
}
# Bounded directory walk; never follow reparse points. Data normally sits
# below the installation root. No registry or unrelated disk scan.
$dirs = New-Object 'System.Collections.Generic.Queue[object]'
$dirs.Enqueue(@{Path=$rootItem.FullName;Depth=0})
$files = New-Object 'System.Collections.Generic.List[object]'
$count = 0
while ($dirs.Count -gt 0) {
    $d = $dirs.Dequeue()
    $count++
    if ($count -gt 250) { Write-Warning 'Directory limit reached.'; break }
    foreach ($item in (Get-ChildItem -LiteralPath $d.Path -Force -ErrorAction SilentlyContinue)) {
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
        if ($item.PSIsContainer) {
            if ($d.Depth -lt 3) { $dirs.Enqueue(@{Path=$item.FullName;Depth=($d.Depth+1)}) }
        } elseif (Get-Canonical $item.Name) { $files.Add($item) }
    }
}
# Prefer a locally installed official 3.5 provider, not an arbitrary DLL.
$provider = $false
try {
    Add-Type -AssemblyName 'System.Data.SqlServerCe, Version=3.5.1.0, Culture=neutral, PublicKeyToken=89845dcd8080cc91'
    $provider = $true
} catch {
    # Fallback only to the owner's known installed application directory,
    # never load a DLL from the selected SDF-copy folder or archive.
    $installRoot = if (${env:ProgramFiles(x86)}) { Join-Path ${env:ProgramFiles(x86)} 'Autocom' } else { '' }
    if (-not $installRoot -and $env:ProgramFiles) { $installRoot = Join-Path $env:ProgramFiles 'Autocom' }
    $providerPath = if ($installRoot) { Join-Path $installRoot 'System.Data.SqlServerCe.dll' } else { '' }
    if ($providerPath -and (Test-Path -LiteralPath $providerPath -PathType Leaf)) {
        try {
            $info = [Reflection.AssemblyName]::GetAssemblyName($providerPath)
            $token = ([BitConverter]::ToString($info.GetPublicKeyToken())).Replace('-','').ToLowerInvariant()
            if ($info.Name -ceq 'System.Data.SqlServerCe' -and $info.Version.Major -eq 3 -and
                $info.Version.Minor -eq 5 -and $token -ceq '89845dcd8080cc91') {
                Add-Type -Path $providerPath
                $provider = $true
            }
        } catch { $provider = $false }
    }
}
if (-not $provider) { Write-Warning 'SQL CE 3.5 provider not available. No passwords or fallback access attempted.' }

function New-FileResult($source) {
    return @{name=[string]$source.name;sha256='';bytes=0;state='NOT_FOUND';columns=@();probes=@();cells=@()}
}
function Quote-Ident([string]$value) {
    if ($value -cnotmatch '^[A-Za-z0-9_]{1,128}$') { throw 'Unapproved identifier shape.' }
    return '[' + $value + ']'
}
function Get-CellRows($reader, [int]$index, [string]$kind) {
    if ($reader.IsDBNull($index)) { return }
    $buffer = New-Object char[] 8193
    $n = $reader.GetChars($index, 0, $buffer, 0, $buffer.Length)
    if ($n -lt 1 -or $n -gt 8192) { return }
    $text = -join $buffer[0..([int]$n-1)]
    $lines = @($text -split '\r?\n' | Where-Object { $_ -ne '' })
    if ($lines.Count -lt 1 -or $lines.Count -gt 128) { return }
    $prefix = if ($kind -eq 'read') { 'R' } else { 'E' }
    foreach ($line in $lines) {
        if ($line -notmatch ('^' + $prefix + ' +[!-~][ -~]*$')) { return }
    }
    # This is unbound text evidence only. Never construct or send packets.
    return $lines
}
function Read-Database($connection, $result) {
    $columns = New-Object 'System.Collections.Generic.List[object]'
    $probes = New-Object 'System.Collections.Generic.List[object]'
    $cells = New-Object 'System.Collections.Generic.List[object]'
    $partial = $false
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $cmd = $connection.CreateCommand()
    try {
        $cmd.CommandText = 'SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS'
        $rr = $cmd.ExecuteReader()
        try {
            while ($rr.Read()) {
                if ($columns.Count -ge 5000) { $partial = $true; break }
                $table = $rr.GetString(0); $column = $rr.GetString(1); $type = $rr.GetString(2)
                if ($table -cnotmatch '^[A-Za-z0-9_]{1,128}$' -or
                    $column -cnotmatch '^[A-Za-z0-9_]{1,128}$' -or $type -cnotmatch '^[A-Za-z0-9_]{1,128}$') {
                    $partial = $true; continue
                }
                $columns.Add(@{table=$table;column=$column;type=$type})
            }
        } finally { $rr.Dispose() }
    } finally { $cmd.Dispose() }
    foreach ($group in ($columns | Group-Object -Property { $_.table })) {
        # No secret/configuration table data access, even if a generic name field exists.
        $table = [string]$group.Name
        if ($table -match 'password|credential|license|licence|secret|account|user|security|login|config') { continue }
        foreach ($key in @($group.Group | Where-Object {
            $_.column -in $nameFields -and $_.type -in @('nvarchar','nchar') -and
            ($_.column -ine 'name' -or $table -in @('protocol','protocols','obdprotocol','obdprotocols','protocoldata'))
        })) {
            if ($probes.Count -ge 64 -or $watch.Elapsed.TotalSeconds -ge 180) { $partial = $true; break }
            $hits = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
            $state = 'COMPLETE'
            $allOps = @($group.Group | Where-Object {
                ($_.column -in $readFields -or $_.column -in $eraseFields) -and $_.type -in @('nvarchar','nchar','ntext')
            } | Sort-Object -Property { $_.column })
            if ($allOps.Count -gt 4) { $partial = $true }
            $ops = @($allOps | Select-Object -First 4)
            $select = @((Quote-Ident $key.column)) + @($ops | ForEach-Object { Quote-Ident $_.column })
            for ($offset=0; $offset -lt $selected.Count; $offset+=40) {
                if ($watch.Elapsed.TotalSeconds -ge 180 -or $cells.Count -ge 128) { $state = 'PARTIAL'; break }
                $cmd = $connection.CreateCommand()
                try {
                    $params = @()
                    $end = [Math]::Min($offset+40,$selected.Count)
                    for ($i=$offset; $i -lt $end; $i++) {
                        $pn = '@p' + ($i-$offset)
                        $param = $cmd.Parameters.Add($pn, [System.Data.SqlDbType]::NVarChar, 128)
                        $param.Value = $selected[$i]
                        $params += $pn
                    }
                    $cmd.CommandText = 'SELECT TOP 257 ' + ($select -join ',') + ' FROM ' +
                        (Quote-Ident $table) + ' WHERE ' + (Quote-Ident $key.column) + ' IN (' + ($params -join ',') + ')'
                    $rr = $cmd.ExecuteReader()
                    $rows = 0
                    try {
                        while ($rr.Read()) {
                            $rows++
                            if ($rows -ge 257 -or $cells.Count -ge 128) { $state = 'PARTIAL'; break }
                            if ($rr.IsDBNull(0)) { continue }
                            $n = $rr.GetString(0)
                            # SQL collation can match case-insensitively. Require literal equality again.
                            if (-not $protocols.Contains($n)) { continue }
                            [void]$hits.Add($n)
                            for ($j=0; $j -lt $ops.Count; $j++) {
                                $kind = if ($ops[$j].column -in $readFields) { 'read' } else { 'erase' }
                                $own = @(Get-CellRows $rr ($j+1) $kind)
                                if ($own.Count -gt 0 -and $cells.Count -lt 128) {
                                    $cells.Add(@{table=$table;name_column=$key.column;protocol=$n;
                                        field=$ops[$j].column;kind=$kind;rows=$own})
                                }
                            }
                        }
                    } finally { $rr.Dispose() }
                } catch { $state = 'FAILED'; break }
                finally { $cmd.Dispose() }
            }
            if ($state -ne 'COMPLETE') { $partial = $true }
            $probes.Add(@{table=$table;name_column=$key.column;state=$state;matched_names=@($hits | Sort-Object)})
        }
    }
    $result.columns = $columns.ToArray()
    $result.probes = $probes.ToArray()
    $result.cells = $cells.ToArray()
    $result.state = if ($partial) { 'PARTIAL' } else { 'OPENED' }
}
$results = New-Object 'System.Collections.Generic.List[object]'
foreach ($source in $m.sources) {
    $result = New-FileResult $source
    Write-Host ('Checking {0}' -f $source.name)
    $found = $null
    foreach ($candidate in @($files | Where-Object { (Get-Canonical $_.Name) -ceq $source.name })) {
        if ($candidate.Length -ne $source.bytes) { $result.state = 'HASH_MISMATCH'; continue }
        try {
            $hash = Get-Hash $candidate.FullName
            if ($hash -ne $source.sha256) { $result.state = 'HASH_MISMATCH'; continue }
            $found = $candidate; break
        } catch { $result.state = 'COPY_FAILED' }
    }
    if (-not $found) { $results.Add($result); continue }
    $result.sha256 = $source.sha256
    $result.bytes = $source.bytes
    if (-not $provider) { $result.state = 'PROVIDER_UNAVAILABLE'; $results.Add($result); continue }
    $temp = Join-Path ([IO.Path]::GetTempPath()) ('Mini-SDF-' + [Guid]::NewGuid().ToString('N'))
    $connection = $null
    try {
        [void][IO.Directory]::CreateDirectory($temp)
        $copy = Join-Path $temp $source.name
        Copy-Item -LiteralPath $found.FullName -Destination $copy
        if ((Get-Hash $copy) -cne $source.sha256) { $result.state = 'SOURCE_CHANGED'; continue }
        $b = New-Object System.Data.SqlServerCe.SqlCeConnectionStringBuilder
        $b['Data Source'] = $copy
        $b['Mode'] = 'Read Only'
        $b['Max Database Size'] = 1024
        $b['Persist Security Info'] = $false
        $connection = New-Object System.Data.SqlServerCe.SqlCeConnection
        $connection.ConnectionString = $b.ConnectionString
        $result.state = 'OPEN_FAILED'
        $connection.Open()
        $result.state = 'SCHEMA_FAILED'
        Read-Database $connection $result
        $connection.Dispose(); $connection = $null
        if ((Get-Hash $copy) -cne $source.sha256 -or (Get-Hash $found.FullName) -cne $source.sha256) {
            $result.state = 'SOURCE_CHANGED'; $result.columns=@(); $result.probes=@(); $result.cells=@()
        }
    } catch {
        if ($result.state -eq 'NOT_FOUND') { $result.state = 'COPY_FAILED' }
        if ($result.state -in @('OPENED','PARTIAL')) {
            $result.state='SOURCE_CHANGED'; $result.columns=@(); $result.probes=@(); $result.cells=@()
        }
        # Never output exception messages, connection strings or passwords.
        Write-Host ('Stopped for this file: {0}' -f $result.state)
    } finally {
        if ($connection) { $connection.Dispose() }
        if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue }
        $results.Add($result)
    }
}
$out = @{schema=1;manifest_sha256=(Get-Hash $manifestItem.FullName);files=$results.ToArray()}
$path = Join-Path $PSScriptRoot ('Mini-SDF-Evidence-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' +
    [Guid]::NewGuid().ToString('N').Substring(0,8) + '.json')
$json = $out | ConvertTo-Json -Depth 10
# Bound output, do not overwrite existing reports.
$utf8 = New-Object Text.UTF8Encoding -ArgumentList $false
$bytes = $utf8.GetBytes($json)
if ($bytes.Length -gt 16777216) { throw 'Report too large. No report saved.' }
$stream = [IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
try { $stream.Write($bytes,0,$bytes.Length) } finally { $stream.Dispose() }
Write-Host ('Report: {0}' -f $path)
Write-Host 'Review locally, share only this report if authorized. No diagnostic command was sent.'
