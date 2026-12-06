"""Record two independent isolated CDP+ USB starts for offline research.
Never opens the VCI, sends commands, or controls the Autocom software.
Windows USBPcap only; captures remain private on the PC.
"""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

from autocom_capture_wizard import find_tshark, usb_interfaces
from record_autocom_usb import capture_args

DURATION=120

def windows_interfaces(listing):
    return [i for i in usb_interfaces(listing) if "usbpcap" in i.lower()]

def header_present(path):
    try:
        with path.open("rb") as f:
            return f.read(4)==b"\x0a\x0d\x0d\x0a"
    except FileNotFoundError:
        return False

def record(exe,interface,path):
    # A header is a readiness hint, not proof that no packets have been lost.
    # An additional TShark size cap avoids unbounded whole-bus recordings.
    cmd=capture_args(exe,interface,DURATION,path)
    cmd[1:1]=["-a","filesize:131072"]
    with tempfile.TemporaryFile(mode="w+b") as errors:
        proc=subprocess.Popen(cmd,stdout=subprocess.DEVNULL,stderr=errors)
        try:
            until=time.monotonic()+15
            while time.monotonic()<until:
                if proc.poll() is not None:
                    return False
                if header_present(path) and proc.poll() is None:
                    break
                time.sleep(.2)
            else:
                print("Capture readiness not observed. Do not start Autocom.")
                return False
            print("Capture file opened. Now connect the isolated adapter to USB,")
            print("start licensed Autocom and use its adapter-information/test function only.")
            print("No firmware update or connection to a vehicle. Let the recording finish.")
            status=proc.wait(timeout=DURATION+15)
            return status==0 and header_present(path) and 28<path.stat().st_size<128*1024*1024
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()

def review_recordings(exe,folder):
    # All data stays local; run the offline tool using the same Python.
    script=Path(__file__).with_name("autocom_usb_evidence_review.py")
    output=folder/"usb-evidence-summary.json"
    command=[sys.executable,str(script),str(folder/"startup-1.pcapng"),
             str(folder/"startup-2.pcapng"),"--auto","--tshark",exe]
    try:
        # Capture up to eight 90-second dissections, plus local file reads.
        # Errors intentionally not copied into a shareable report.
        result=subprocess.run(command,capture_output=True,timeout=780,check=True)
        if len(result.stdout)>1024*1024:
            raise ValueError("Review summary too large")
        report=json.loads(result.stdout)
        if (not isinstance(report,dict) or report.get("schema")!=1
                or report.get("replay_authorized") is not False
                or report.get("ecu_read_verified") is not False
                or report.get("result") not in ("CANDIDATE_FOR_MANUAL_REVIEW","NEEDS_MORE_EVIDENCE")):
            raise ValueError("Unexpected review result")
        with output.open("x",encoding="utf-8") as f:
            json.dump(report,f,indent=2)
            f.write("\n")
        return output
    except (OSError,ValueError,subprocess.SubprocessError):
        return None

def main():
    if os.name!="nt":
        print("This two-session wizard requires Windows USBPcap.")
        return 1
    exe=find_tshark()
    if not exe:
        print("Install Wireshark with USBPcap. TShark was not found.")
        return 1
    try:
        listing=subprocess.run([exe,"-D"],capture_output=True,check=True,
                               text=True,errors="replace",timeout=15).stdout
        interfaces=windows_interfaces(listing)
        if not interfaces:
            print("No USBPcap interfaces. Check installation and permissions.")
            return 1
        print("Use only your isolated CDP+ on appropriate independent bench power.")
        print("Disconnect the vehicle cable. Close Autocom and disconnect USB.")
        print("Whole USB bus captures may contain other devices' private data.")
        print("Remove unrelated devices or choose a separate USB controller.")
        for i,name in enumerate(interfaces,1):
            print(f"{i}. {name}")
        choice=input("USB bus (Enter to cancel): ").strip()
        if not choice.isdecimal() or not 1<=int(choice)<=len(interfaces):
            return 1
        interface=interfaces[int(choice)-1]
        folder=Path(tempfile.mkdtemp(prefix="traksos-autocom-start-",dir=str(Path.home())))
        notes={"schema":1,"scope":"operator-reported isolated adapter startup",
               "sessions":[],"cold_start_proven":False,"ecu_read_verified":False}
        for n in (1,2):
            print(f"Session {n}: close Autocom, disconnect USB and power down the isolated adapter.")
            print("Restore its normal independent bench power only as instructed by its manufacturer.")
            print("Leave USB disconnected and Autocom closed until the capture opens.")
            if input("Type ISOLATED to confirm or Enter to cancel: ").strip()!="ISOLATED":
                print(f"Stopped. Any existing capture stays private: {folder}")
                return 1
            name=f"startup-{n}.pcapng"
            if not record(exe,interface,folder/name):
                print(f"Capture failed or exceeded its limit. Private files: {folder}")
                return 1
            notes["sessions"].append({"file":name,"operator_confirmed_isolation":True})
        (folder/"session-notes.json").write_text(json.dumps(notes,indent=2)+"\n",encoding="utf-8")
        print(f"Two recordings saved locally: {folder}")
        print("Reviewing both recordings locally. No commands are sent to the adapter.")
        summary=review_recordings(exe,folder)
        if summary is None:
            print("Automatic review unavailable. Recordings were saved; inspect USB descriptors privately.")
            print("Run autocom_usb_evidence_review.py with explicit bus/device pairs if needed.")
            return 2
        print(f"Counts-only technical report: {summary}")
        print("Review the summary before sharing. Never publish raw captures.")
        print("The report does not establish vehicle communication.")
        return 0
    except (OSError,ValueError,subprocess.SubprocessError,EOFError,KeyboardInterrupt) as exc:
        print(f"Stopped: {type(exc).__name__}. Keep any partial files private.")
        return 1

if __name__=="__main__":
    sys.exit(main())
