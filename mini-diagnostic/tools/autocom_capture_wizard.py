"""Interactive Windows/Linux helper: capture a single licensed Autocom read-only session.
Does not connect to a VCI, send commands, or inspect other application files.
"""
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from record_autocom_usb import capture_args

def find_tshark():
    exe = shutil.which("tshark")
    if exe:
        return exe
    if os.name == "nt":
        for key in ("ProgramFiles", "ProgramFiles(x86)"):
            root = os.environ.get(key)
            if root:
                candidate = Path(root) / "Wireshark" / "tshark.exe"
                if candidate.is_file():
                    return str(candidate)
    return None

def usb_interfaces(listing):
    result = []
    for line in listing.splitlines():
        # TShark -D: number, interface identifier, optional human-readable description.
        match = re.fullmatch(r"\s*\d+\.\s+(\S+)(?:\s+.*)?", line)
        if not match:
            continue
        name = match.group(1)
        if re.fullmatch(r"usbmon\d+", name) or re.fullmatch(r"\\\\\.\\USBPcap\d+", name, re.I):
            if name not in result:
                result.append(name)
    return result

def main():
    exe = find_tshark()
    if not exe:
        print("Install Wireshark with USBPcap (Windows) or usbmon (Linux). TShark was not found.")
        return 1
    try:
        listing = subprocess.run([exe, "-D"], check=True, capture_output=True,
                                 text=True, errors="replace", timeout=15).stdout
        interfaces = usb_interfaces(listing)
        if not interfaces:
            print("No supported USB capture interface. Check USBPcap/usbmon and permissions.")
            return 1
        print("Select the USB bus of your Autocom. Disconnect unrelated devices if possible.")
        for i, interface in enumerate(interfaces, 1):
            print(f"{i}. {interface}")
        answer = input("USB bus number (Enter to cancel): ").strip()
        if not answer.isdecimal() or not 1 <= int(answer) <= len(interfaces):
            return 1
        interface = interfaces[int(answer)-1]
        print("Prepare official Autocom software, stationary vehicle, and the known correct cable.")
        print("Only connect to ONE ECU and read faults; no clearing, coding or actuator tests.")
        print("USB captures can include private data. Keep the raw file local; do not upload publicly.")
        if input("Type READ to confirm, or Enter to cancel: ").strip() != "READ":
            return 1
        folder = Path(tempfile.mkdtemp(prefix="traksos-autocom-", dir=str(Path.home())))
        path = folder / "read-session.pcapng"
        print(f"Capture starts now (120 seconds). Complete read-only operation and close ECU session.")
        status = subprocess.call(capture_args(exe, interface, 120, path))
        if status or not path.is_file() or path.stat().st_size <= 28:
            print("Capture unavailable or incomplete. No compatibility claim.")
            return 1
        print(f"Local capture: {path}")
        print("Save the matching fault report and adapter firmware / ECU part details separately.")
        print("Inspect or redact the capture before sharing. Capture is not proof of compatibility.")
        return 0
    except (OSError, ValueError, subprocess.SubprocessError, EOFError, KeyboardInterrupt) as exc:
        print(f"Stopped: {type(exc).__name__}. Check USB capture configuration.")
        return 1

if __name__ == "__main__":
    sys.exit(main())
