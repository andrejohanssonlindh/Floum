import io
import json
import sys
import textwrap

import pypdfium2 as pdfium
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from floum_scan import app as service
from floum_scan.pages import MAX_PAGES, MAX_SIDE, UploadError, read_pages


def picture(size=(60, 40), kind="PNG", **options):
    out = io.BytesIO()
    Image.new("RGB", size, "white").save(out, kind, **options)
    return out.getvalue()


def pdf(pages=1, side=600):
    document = pdfium.PdfDocument.new()
    for _ in range(pages):
        document.new_page(side, side)
    out = io.BytesIO()
    document.save(out)
    return out.getvalue()


def test_turns_phone_photos_upright():
    exif = Image.Exif()
    exif[0x0112] = 6
    (page,) = read_pages([("a.jpg", picture((60, 40), "JPEG", exif=exif))])
    assert page.size == (40, 60)


def test_transparent_paper_becomes_white():
    out = io.BytesIO()
    Image.new("RGBA", (4, 4), (0, 0, 0, 0)).save(out, "PNG")
    (page,) = read_pages([("a.png", out.getvalue())])
    assert page.getpixel((0, 0)) == (255, 255, 255)


def test_reads_every_pdf_page_and_limits_its_size():
    pages = list(read_pages([("a.pdf", pdf(2, side=9000)), ("b.png", picture())]))
    assert len(pages) == 3
    assert max(pages[0].size) <= MAX_SIDE + 1


def test_refuses_what_it_cannot_read():
    with pytest.raises(UploadError, match="notes.txt"):
        list(read_pages([("notes.txt", b"hello")]))
    with pytest.raises(UploadError, match="could not be opened"):
        list(read_pages([("a.pdf", b"%PDF-broken")]))
    with pytest.raises(UploadError, match="more than"):
        list(read_pages([("a.pdf", pdf(MAX_PAGES + 1))]))


def scan(client, data, name="a.png"):
    answer = client.post("/api/scan", files=[("files", (name, data))])
    return answer.status_code, [json.loads(row) for row in answer.text.splitlines()]


@pytest.fixture
def worker(monkeypatch, tmp_path):
    """Puts a short script in the place of homr."""
    real = service.asyncio.create_subprocess_exec

    def use(script):
        path = tmp_path / "worker.py"
        path.write_text("import json, pathlib, sys, time\nfolder = pathlib.Path(sys.argv[1])\n" + textwrap.dedent(script))
        monkeypatch.setattr(
            service.asyncio, "create_subprocess_exec",
            lambda *args, **options: real(sys.executable, str(path), args[-1], **options),
        )

    return use


def test_sends_steps_then_the_score_with_its_pages(worker):
    worker("""
        print(json.dumps({"type": "page", "page": 1, "of": 1}), flush=True)
        (folder / "score.musicxml").write_text("<score-partwise/>")
        print(json.dumps({"type": "read", "measures": [{"page": 0, "box": [1, 2, 3, 4]}], "unreadPages": []}), flush=True)
    """)
    status, steps = scan(TestClient(service.app), picture())
    assert status == 200
    assert [s["type"] for s in steps] == ["page", "done"]
    assert steps[1]["musicxml"] == "<score-partwise/>"
    assert steps[1]["measures"] == [{"page": 0, "box": [1, 2, 3, 4]}]
    assert (steps[1]["pages"][0]["width"], steps[1]["pages"][0]["height"]) == (60, 40)


def test_reports_a_crash_and_can_scan_again(worker):
    worker("sys.exit(1)")
    client = TestClient(service.app)
    for _ in range(2):
        assert scan(client, picture())[1][-1]["type"] == "error"


def test_stops_a_scan_that_hangs(worker, monkeypatch):
    monkeypatch.setattr(service, "HEARTBEAT_SECONDS", 0.05)
    monkeypatch.setattr(service, "SECONDS_PER_PAGE", 0.3)
    worker("time.sleep(60)")
    steps = scan(TestClient(service.app), picture())[1]
    assert steps[0]["type"] == "busy"
    assert "too long" in steps[-1]["message"]


def test_explains_a_bad_file():
    steps = scan(TestClient(service.app), b"hello", "notes.txt")[1]
    assert steps == [{"type": "error", "message": "notes.txt is not a photo or PDF that can be read. Use JPEG, PNG or PDF."}]


def test_refuses_too_much_at_once(monkeypatch):
    monkeypatch.setattr(service, "MAX_UPLOAD_BYTES", 1000)
    status, steps = scan(TestClient(service.app), b"x" * 5000)
    assert status == 413
    assert "Scan fewer pages" in steps[0]["detail"]
