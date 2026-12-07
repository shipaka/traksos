"""Record existing licensed Autocom USB traffic using TShark; never send VCI commands."""
import argparse
from pathlib import Path
import shutil
import re
import subprocess
import sys

def capture_args(executable, interface, seconds, output):
    if not (re.fullmatch(r"usbmon\d+", interface) or re.fullmatch(r"\\\\\.\\USBPcap\d+", interface, re.I)):
        raise ValueError("Choose a USB capture interface from --list.")
    if not 10 <= seconds <= 180:
        raise ValueError("Duration must be 10–180 seconds.")
    path = Path(output)
    if path.suffix.lower() != ".pcapng" or path.exists():
        raise ValueError("Use a new .pcapng file (no overwriting).")
    # Interface selection is explicit; never guess a device or transmit frames.
    return [executable, "-i", interface, "-s", "0", "-a", f"duration:{seconds}",
            "-F", "pcapng", "-w", str(path)]

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--list", action="store_true", help="List capture interfaces")
    parser.add_argument("--interface", help="USBPcap interface on Windows or usbmon on Linux")
    parser.add_argument("--seconds", type=int, default=90)
    parser.add_argument("--output", default="autocom-read.pcapng")
    args = parser.parse_args()
    exe = shutil.which("tshark")
    if not exe:
        parser.error("TShark not found in PATH. Install Wireshark with USB capture support.")
    if args.list:
        return subprocess.call([exe, "-D"])
    try:
        cmd = capture_args(exe, args.interface or "", args.seconds, args.output)
    except ValueError as exc:
        parser.error(str(exc))
    print("Capture ONLY. Use official Autocom to read faults on stationary vehicle. No clear/write/test.")
    print("USB interface may capture other devices. Disconnect unrelated devices; keep capture private.")
    result = subprocess.call(cmd)
    if result:
        print("Capture failed or incomplete; do not treat as verified diagnostic evidence.", file=sys.stderr)
    return result

if __name__ == "__main__":
    sys.exit(main())
