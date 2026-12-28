"""
Starts Floum the way a person would, scans a page and compares the notes with the score it was printed
from. Run by GitHub on Windows and Mac: python server/tests/try_start.py
"""

import json
import os
import re
import subprocess
import sys
import time
import urllib.request
import uuid
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ADDRESS = "http://127.0.0.1:8080"


def pitches(xml: str) -> Counter[tuple[int, str]]:
    """How often each pitch is written in each measure."""
    found: Counter[tuple[int, str]] = Counter()
    for part in ET.fromstring(xml).findall("part"):
        for number, measure in enumerate(part.findall("measure")):
            for pitch in measure.iter("pitch"):
                found[number, "".join(pitch.findtext(name, "") for name in ("step", "alter", "octave"))] += 1
    return found


def start() -> subprocess.Popen[bytes]:
    script = ["cmd", "/c", str(ROOT / "start.bat")] if os.name == "nt" else [str(ROOT / "start.command")]
    started = subprocess.Popen([*script, "--no-browser"], stdin=subprocess.PIPE)
    # The answer to "Install it now?", on a computer without uv.
    started.stdin.write(b"y\r\n" if os.name == "nt" else b"y\n")
    started.stdin.close()
    return started


def wait_until_ready(started: subprocess.Popen[bytes]) -> None:
    for _ in range(600):
        if started.poll() is not None:
            sys.exit("Floum stopped while starting.")
        try:
            urllib.request.urlopen(f"{ADDRESS}/api/health", timeout=2).close()
            return
        except OSError:
            time.sleep(1)
    sys.exit("Floum did not start in ten minutes.")


def scan(page: Path) -> str:
    edge = uuid.uuid4().hex
    head = f'--{edge}\r\nContent-Disposition: form-data; name="files"; filename="page.png"\r\n\r\n'
    body = head.encode() + page.read_bytes() + f"\r\n--{edge}--\r\n".encode()
    request = urllib.request.Request(f"{ADDRESS}/api/scan", body, {"Content-Type": f"multipart/form-data; boundary={edge}"})
    with urllib.request.urlopen(request, timeout=300) as answer:
        *_, last = (json.loads(row) for row in answer)
    if last["type"] != "done":
        sys.exit(f"The scan failed: {last}")
    return last["musicxml"]


def main() -> None:
    started = start()
    try:
        wait_until_ready(started)
        with urllib.request.urlopen(ADDRESS) as page:
            assert re.search(rb"<title>[^<]*Floum", page.read()), "The app itself is not served."
        begun = time.monotonic()
        read = pitches(scan(Path(__file__).with_name("ode-to-joy.png")))
        written = pitches((ROOT / "src/examples/ode-to-joy.musicxml").read_text("utf-8"))
        wrong = (read - written) + (written - read)
        print(f"Read {written.total() - (written - read).total()} of {written.total()} notes in {time.monotonic() - begun:.0f} s")
        if wrong.total() > 2:
            sys.exit(f"Too many differences: {wrong}")
    finally:
        if os.name == "nt":
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(started.pid)], check=False)
        else:
            started.terminate()


if __name__ == "__main__":
    main()
