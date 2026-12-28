"""
The scanning service. It keeps nothing: a scan's files are deleted as soon as its answer is sent.

Set FLOUM_WEB to the folder of the built app to serve both from one address, or FLOUM_ORIGINS to a
comma-separated list of the addresses the app is served from.
"""

import asyncio
import base64
import io
import json
import logging
import os
import sys
import tempfile
import time
from collections.abc import AsyncIterator
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from floum_scan.pages import MAX_PAGES, UploadError, read_pages

#: Google Cloud Run takes at most 32 MB in one request.
MAX_UPLOAD_BYTES = 30_000_000
#: One scan already keeps every processor core busy, so others wait their turn.
SCANS_AT_ONCE = 1
MAX_WAITING = 5
SECONDS_PER_PAGE = 180
#: Something is sent at least this often, because proxies close connections that go quiet.
HEARTBEAT_SECONDS = 10

WORKER = Path(__file__).with_name("worker.py")

log = logging.getLogger("floum_scan")


class TooLarge(Exception):
    pass


class LimitUpload:
    """Refuses a large upload while it arrives, before it fills the disk."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        received = 0
        started = False

        async def limited_receive() -> Message:
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > MAX_UPLOAD_BYTES:
                raise TooLarge
            return message

        async def watched_send(message: Message) -> None:
            nonlocal started
            # The framework answers a failed upload in its own words; the answer below says why.
            if received > MAX_UPLOAD_BYTES and not started:
                return
            started = True
            await send(message)

        try:
            await self.app(scope, limited_receive, watched_send)
        except TooLarge:
            pass
        if received > MAX_UPLOAD_BYTES and not started:
            body = json.dumps({"detail": f"That is more than {MAX_UPLOAD_BYTES // 1_000_000} MB. Scan fewer pages at a time."})
            await send({"type": "http.response.start", "status": 413, "headers": [(b"content-type", b"application/json")]})
            await send({"type": "http.response.body", "body": body.encode()})


app = FastAPI(title="Floum scanner", docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(LimitUpload)
if origins := [o.strip() for o in os.environ.get("FLOUM_ORIGINS", "").split(",") if o.strip()]:
    app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST"])

turn = asyncio.Semaphore(SCANS_AT_ONCE)
in_line = 0


def line(**message: object) -> str:
    return json.dumps(message) + "\n"


def save_pages(files: list[tuple[str, bytes]], folder: Path) -> int:
    count = 0
    for image in read_pages(files):
        image.save(folder / f"page-{count}.png", compress_level=1)
        count += 1
    if not count:
        raise UploadError("There are no pages in that file.")
    return count


def page_picture(path: Path) -> dict[str, object]:
    """The page as homr saw it, so that the positions in the score point at the right places."""
    with Image.open(path) as image:
        out = io.BytesIO()
        image.save(out, "JPEG", quality=85)
        data = base64.b64encode(out.getvalue()).decode()
        return {"width": image.width, "height": image.height, "jpeg": data}


async def read_music(folder: Path, pages: int) -> AsyncIterator[str]:
    """Runs the worker and passes on what it says."""
    with (folder / "log.txt").open("wb") as errors:
        worker = await asyncio.create_subprocess_exec(
            sys.executable, str(WORKER), str(folder),
            stdout=asyncio.subprocess.PIPE, stderr=errors,
        )
    deadline = time.monotonic() + SECONDS_PER_PAGE * pages
    reading: asyncio.Future[bytes] = asyncio.ensure_future(worker.stdout.readline())
    try:
        while True:
            done, _ = await asyncio.wait({reading}, timeout=HEARTBEAT_SECONDS)
            if time.monotonic() > deadline:
                yield line(type="error", message="This took too long and was stopped. Try fewer pages at a time.")
                return
            if not done:
                yield line(type="busy")
                continue
            said = reading.result()
            if not said:
                log.error("The worker stopped early:\n%s", (folder / "log.txt").read_text(errors="replace")[-4000:])
                yield line(type="error", message="The scanner stopped unexpectedly. Try again.")
                return
            message = json.loads(said)
            if message["type"] == "read":
                pictures = [await asyncio.to_thread(page_picture, folder / f"page-{i}.png") for i in range(pages)]
                message |= {
                    "type": "done", "pages": pictures,
                    "musicxml": (folder / "score.musicxml").read_text("utf-8"),
                }
            yield line(**message)
            if message["type"] in ("done", "error"):
                return
            reading = asyncio.ensure_future(worker.stdout.readline())
    finally:
        # Also reached when the person closes the app halfway.
        reading.cancel()
        if worker.returncode is None:
            worker.kill()
        await worker.wait()


async def scan_steps(files: list[tuple[str, bytes]]) -> AsyncIterator[str]:
    global in_line
    in_line += 1
    try:
        while True:
            try:
                await asyncio.wait_for(turn.acquire(), HEARTBEAT_SECONDS)
                break
            except TimeoutError:
                yield line(type="waiting")
        try:
            with tempfile.TemporaryDirectory(prefix="floum-") as name:
                folder = Path(name)
                try:
                    pages = await asyncio.to_thread(save_pages, files, folder)
                except UploadError as error:
                    yield line(type="error", message=str(error))
                    return
                async for step in read_music(folder, pages):
                    yield step
        finally:
            turn.release()
    finally:
        in_line -= 1


@app.get("/api/health")
async def health() -> dict[str, object]:
    return {"scanner": "homr", "maxPages": MAX_PAGES}


@app.post("/api/scan")
async def scan(files: list[UploadFile] = File()) -> StreamingResponse:
    """Answers with one JSON object per line: waiting, page and busy while it works, then done or error."""
    if in_line >= SCANS_AT_ONCE + MAX_WAITING:
        raise HTTPException(503, "The scanner is busy. Try again in a few minutes.")
    uploads = [(file.filename or "The file", await file.read()) for file in files]
    return StreamingResponse(
        scan_steps(uploads), media_type="application/x-ndjson",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


if web := os.environ.get("FLOUM_WEB"):
    app.mount("/", StaticFiles(directory=web, html=True))
