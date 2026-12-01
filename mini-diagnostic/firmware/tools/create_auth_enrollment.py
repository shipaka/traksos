"""Create local bench credentials; never use in CI or on vehicle hardware."""
import argparse
import csv
import os
from pathlib import Path
import secrets

MAGIC = b"TSMAUTH1"

def random_nonzero(size):
    while True:
        value = secrets.token_bytes(size)
        if any(value):
            return value

def new_file(path, binary=False):
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    if binary:
        return os.fdopen(fd, "wb")
    return os.fdopen(fd, "w", encoding="ascii", newline="")

def create(destination):
    destination = Path(destination)
    # New directory only, no overwrite and no automatic flash.
    destination.mkdir(mode=0o700, parents=False, exist_ok=False)
    ident, key = random_nonzero(16), random_nonzero(32)
    try:
        with new_file(destination / "phone-enrollment.bin", True) as output:
            output.write(MAGIC + ident + key)
        with new_file(destination / "adapter-nvs.csv") as output:
            writer = csv.writer(output, lineterminator="\n")
            writer.writerow(["key", "type", "encoding", "value"])
            writer.writerow(["mini-auth", "namespace", "", ""])
            writer.writerow(["id", "data", "hex2bin", ident.hex()])
            writer.writerow(["key", "data", "hex2bin", key.hex()])
    except Exception:
        for name in ("phone-enrollment.bin", "adapter-nvs.csv"):
            (destination / name).unlink(missing_ok=True)
        destination.rmdir()
        raise
    return ident.hex()

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path, help="new private directory outside the repository")
    args = parser.parse_args()
    destination = args.destination.resolve()
    repo = Path(__file__).resolve().parents[3]
    if destination == repo or repo in destination.parents:
        parser.error("Use a private directory outside the repository")
    ident = create(destination)
    print("Device ID:", ident)
    print("Created two SECRET files. Keep offline. No hardware was flashed.")

if __name__ == "__main__":
    main()
