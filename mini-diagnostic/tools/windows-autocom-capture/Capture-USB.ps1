# Local USB capture only. No VCI writes, replay, network upload or installation.
$ErrorActionPreference = 'Stop'
try {
    $cmd = Get-Command tshark.exe -ErrorAction SilentlyContinue
    $tshark = if ($cmd) { $cmd.Source } else { Join-Path $env:ProgramFiles 'Wireshark\tshark.exe' }
    if (-not (Test-Path -LiteralPath $tshark -PathType Leaf)) {
        throw 'Install Wireshark with TShark and USBPcap, then restart if requested.'
    }
    $listing = @(& $tshark -D)
    if ($LASTEXITCODE -ne 0) { throw 'Cannot list capture interfaces.' }
    $interfaces = @()
    foreach ($line in $listing) {
        if ($line -match '^\s*\d+\.\s+(\\\\\.\\USBPcap\d+)(?:\s|$)') {
            $interfaces += $Matches[1]
        }
    }
    if ($interfaces.Count -eq 0) { throw 'No USBPcap interfaces. Check installation and permissions.' }
    Write-Host 'Connect CDP+ by USB. Close the Autocom diagnostic session.'
    Write-Host 'Select only the USB bus containing CDP+. Disconnect unrelated USB devices where possible.'
    for ($i=0; $i -lt $interfaces.Count; $i++) {
        Write-Host ('{0}. {1}' -f ($i+1),$interfaces[$i])
    }
    $choice = Read-Host 'USB bus number (Enter to cancel)'
    $index = 0
    if (-not [int]::TryParse($choice,[ref]$index) -or $index -lt 1 -or $index -gt $interfaces.Count) { exit 1 }
    Write-Host 'Stationary vehicle, parking brake, ignition per OEM. Read faults in ONE ECU only.'
    Write-Host 'No clearing, coding or actuator tests. Capture may contain private data.'
    # Documents can be redirected into a cloud synchronization folder.
    $local = [Environment]::GetFolderPath('LocalApplicationData')
    if ([string]::IsNullOrWhiteSpace($local) -or -not (Test-Path -LiteralPath $local -PathType Container)) {
        throw 'Local application data folder is unavailable. Capture cancelled.'
    }
    $root = Join-Path $local 'TrakSOS\Captures'
    Write-Host "Capture storage: $root"
    Write-Host 'Cancel if this location is backed up or synchronized without permission.'
    if ((Read-Host 'Type READ to start a 180-second capture') -cne 'READ') { exit 1 }
    $folder = Join-Path $root ((Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,8))
    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    $partial = Join-Path $folder 'session.partial.pcapng'
    $final = Join-Path $folder 'session.pcapng'
    Write-Host 'Wait for TShark to report Capture started/file opened, THEN begin the original Autocom read.'
    Write-Host 'Read MR or FR, end the ECU session before capture ends. The capture stops automatically.'
    & $tshark -i $interfaces[$index-1] -s 0 -a 'duration:180' -F pcapng -w $partial
    $status = $LASTEXITCODE
    if ($status -ne 0 -or -not (Test-Path -LiteralPath $partial) -or (Get-Item -LiteralPath $partial).Length -le 28) {
        throw "Capture failed/incomplete. Partial file, if any, remains private at $folder"
    }
    # PCAPNG metadata alone can exceed the minimum header size.
    # Verify an actual frame is readable before publishing the local capture.
    $firstFrame = @(& $tshark -n -r $partial -c 1 -T fields -e frame.number)
    if ($LASTEXITCODE -ne 0 -or $firstFrame.Count -ne 1 -or ([string]$firstFrame[0]).Trim() -ne '1') {
        throw "No readable captured frame. Partial file remains private at $folder"
    }
    Move-Item -LiteralPath $partial -Destination $final
    $context = @(
        ('Time: ' + (Get-Date -Format o)),
        ('USB interface: ' + $interfaces[$index-1]),
        ('Vehicle generation/year (no VIN): ' + (Read-Host 'Vehicle generation/year, e.g. Actros MP3 2012')),
        ('ECU selected: ' + (Read-Host 'ECU name (MR, FR, etc.)')),
        ('Original Autocom read result: ' + (Read-Host 'Read succeeded? yes/no/unknown')),
        ('Adapter firmware if known: ' + (Read-Host 'Firmware (optional)')),
        'Capture alone does not prove a complete ECU session. Raw bytes may contain private data.'
    )
    $context | Set-Content -LiteralPath (Join-Path $folder 'session-info.txt') -Encoding UTF8
    Write-Host "Saved: $final"
    Write-Host 'Keep private. Review/filter capture before sharing. Do not post raw traffic publicly.'
    Invoke-Item -LiteralPath $folder
    exit 0
} catch {
    Write-Host ('Error: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
