# Read-only locator for existing Autocom logs. No program launch, setting change,
# diagnostics, copying, archive creation or network transfer.
[CmdletBinding()]
param(
    [string[]]$Root,
    [ValidateRange(1,10)][int]$MaxDepth = 7,
    [ValidateRange(10,30000)][int]$MaxDirectories = 15000
)
$ErrorActionPreference = 'Stop'
if (-not $Root) {
    $Root = @(
        [Environment]::GetFolderPath('ApplicationData'),
        [Environment]::GetFolderPath('LocalApplicationData')
    )
    if ($env:ProgramData) {
        $Root += Join-Path $env:ProgramData 'Autocom'
        $Root += Join-Path $env:ProgramData 'Delphi'
        # Shared data may live in a differently named product directory.
        $Root += $env:ProgramData
    }
    if ($env:LOCALAPPDATA) { $Root += Join-Path $env:LOCALAPPDATA 'VirtualStore' }
    if (${env:ProgramFiles(x86)}) { $Root += Join-Path ${env:ProgramFiles(x86)} 'Autocom' }
    if ($env:ProgramFiles) { $Root += Join-Path $env:ProgramFiles 'Autocom' }
}

$pattern = '^(?:(?:Obd|AppLog|CommunicationHub|EOL_HW_dll)\.log|VCILinkNET_[^\/]{1,80}\.log)(?:\.[0-9]{1,3})?$'
# Native candidate only; the suffix is not proof of a real session.
$queue = New-Object 'System.Collections.Generic.Queue[object]'
$visited = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
$results = New-Object 'System.Collections.Generic.List[object]'
foreach ($r in $Root) {
    if ([string]::IsNullOrWhiteSpace($r) -or -not (Test-Path -LiteralPath $r -PathType Container)) { continue }
    $item = Get-Item -LiteralPath $r -Force -ErrorAction SilentlyContinue
    if ($item -and -not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        $queue.Enqueue(@{Path=$item.FullName;Depth=0})
    }
}
$stoppedAtLimit = $false
$depthLimited = $false
while ($queue.Count -gt 0) {
    $entry = $queue.Dequeue()
    if (-not $visited.Add([string]$entry.Path)) { continue }
    if ($visited.Count -gt $MaxDirectories) { $stoppedAtLimit = $true; break }
    # Keep errors local; never follow reparse points or change permissions.
    foreach ($item in @(Get-ChildItem -LiteralPath $entry.Path -Force -ErrorAction SilentlyContinue)) {
        if (-not $item -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { continue }
        if ($item.PSIsContainer) {
            if ($entry.Depth -lt $MaxDepth) {
                $queue.Enqueue(@{Path=$item.FullName;Depth=($entry.Depth+1)})
            } else { $depthLimited = $true }
        } elseif ($item.Name -match $pattern -or $item.Extension -ieq '.aclog') {
            $kind = if ($item.Extension -ieq '.aclog') { 'NativeAclogCandidate' } else { 'ConfiguredLogCandidate' }
            $results.Add([pscustomobject]@{
                Kind=$kind
                Path=$item.FullName
                Bytes=$item.Length
                Modified=$item.LastWriteTime
            })
        }
    }
}
Write-Host ('Found {0} matching log files; inspected {1} directories.' -f $results.Count,$visited.Count)
if ($stoppedAtLimit -or $depthLimited) {
    Write-Warning 'Search was bounded. Missing results do not prove that no logs exist; try a specific -Root.'
}
if ($results.Count -gt 0) {
    $results | Sort-Object Modified -Descending | Format-List Kind,Path,Bytes,Modified
    Write-Host 'Review locally before sharing. Logs can contain vehicle identifiers or personal data.'
    Write-Host 'No files have been copied, changed or sent.'
}
