"""
Starts Floum on this computer, with the scanner, and opens it in the browser.
Run by start.bat on Windows and start.command on Mac and Linux.
"""

import hashlib
import os
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

import nodejs_wheel
import uvicorn

ROOT = Path(__file__).resolve().parent
NODE = Path(nodejs_wheel.__file__).parent


def npm(*args: str) -> None:
    windows = os.name == "nt"
    node = NODE / "node.exe" if windows else NODE / "bin" / "node"
    cli = next(NODE.glob("**/node_modules/npm/bin/npm-cli.js"))
    path = f"{node.parent}{os.pathsep}{os.environ['PATH']}"
    subprocess.run([node, cli, *args], cwd=ROOT, env={**os.environ, "PATH": path}, check=True)


def build_app() -> None:
    lock = hashlib.sha256((ROOT / "package-lock.json").read_bytes()).hexdigest()
    installed = ROOT / "node_modules" / ".floum-lock"
    if not installed.exists() or installed.read_text() != lock:
        print("Preparing the app. This is only needed the first time.", flush=True)
        npm("ci", "--no-audit", "--no-fund", "--loglevel=error")
        installed.write_text(lock)
    npm("run", "build", "--silent", "--", "--logLevel", "error")


def free_port() -> int:
    for port in range(8080, 8100):
        with socket.socket() as probe:
            # Something that answers here is another program, or another Floum.
            if probe.connect_ex(("127.0.0.1", port)):
                return port
    sys.exit("No free port was found between 8080 and 8099.")


def open_when_ready(address: str, browser: bool) -> None:
    for _ in range(240):
        try:
            urllib.request.urlopen(f"{address}/api/health", timeout=2).close()
            break
        except OSError:
            time.sleep(0.5)
    print(f"\nFloum is ready at {address}\nKeep this window open while you use it. Close it to stop Floum.\n", flush=True)
    if browser:
        webbrowser.open(address)


def main() -> None:
    print("Checking the scanner. The first time, this downloads about 170 MB.", flush=True)
    os.environ["ORT_DISABLE_TELEMETRY"] = "1"
    subprocess.run([sys.executable, "-m", "homr.main", "--init"], check=True)
    build_app()
    port = free_port()
    threading.Thread(target=open_when_ready, args=(f"http://localhost:{port}", "--no-browser" not in sys.argv), daemon=True).start()
    os.environ["FLOUM_WEB"] = str(ROOT / "dist")
    uvicorn.run("floum_scan.app:app", app_dir=str(ROOT / "server"), host="127.0.0.1", port=port, log_level="warning")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except subprocess.CalledProcessError:
        sys.exit("\nFloum could not start. The message above says why.")
