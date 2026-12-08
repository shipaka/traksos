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
import time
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

DURATION = 120
MAX_CAPTURE = 128 * 1024 * 1024

def header_present(path):
    try:
        with path.open("rb") as stream:
            return stream.read(4) == b"\x0a\x0d\x0d\x0a"
    except FileNotFoundError:
        return False

def record_read_session(exe, interface, path):
    # The pcapng header is a readiness hint, not proof of complete packets.
    # Limit the entire USB-bus capture before it reaches the offline export cap.
    command = capture_args(exe, interface, DURATION, path)
    command[1:1] = ["-a", "filesize:131072"]
    print("Preparing capture. Do not start the ECU session yet.")
    with tempfile.TemporaryFile(mode="w+b") as errors:
        proc = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=errors)
        try:
            deadline = time.monotonic() + 15
            while time.monotonic() < deadline:
                if proc.poll() is not None:
                    return False
                if header_present(path) and proc.poll() is None:
                    break
                time.sleep(0.2)
            else:
                print("Capture readiness not observed. Do not start diagnosis.")
                return False
            print("Capture file opened. Now connect to ONE ECU and read faults; close the ECU session before recording ends.")
            print("Do not clear faults, code, or actuate. Recording duration is 120 seconds from launch.")
            status = proc.wait(timeout=DURATION + 15)
            return status == 0 and header_present(path) and 28 < path.stat().st_size < MAX_CAPTURE
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()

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
        if not record_read_session(exe, interface, path):
            print(f"Capture unavailable, incomplete, or over limit. Keep any partial file private: {folder}")
            print("No compatibility claim.")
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
