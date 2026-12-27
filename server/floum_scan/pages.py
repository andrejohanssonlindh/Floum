"""Turns uploaded photos and PDFs into page images that are safe to work on."""

import io
from collections.abc import Iterator

import pypdfium2 as pdfium
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_PAGES = 20
#: Long side in pixels. homr reads at 1920 across, so more detail than this only costs memory.
MAX_SIDE = 4000
#: A small file can unpack into an enormous picture, so this is checked before unpacking.
MAX_PIXELS = 120_000_000
PDF_DPI = 300


class UploadError(Exception):
    """Something the person can fix. The message is shown to them."""


def _read_pdf(data: bytes, name: str) -> Iterator[Image.Image]:
    try:
        pdf = pdfium.PdfDocument(data)
    except pdfium.PdfiumError as error:
        raise UploadError(f"{name} could not be opened. If it needs a password, save a copy without one.") from error
    try:
        for page in pdf:
            longest = max(page.get_size())
            yield page.render(scale=min(PDF_DPI / 72, MAX_SIDE / longest)).to_pil().convert("RGB")
    finally:
        pdf.close()


def _read_image(data: bytes, name: str) -> Image.Image:
    try:
        image = Image.open(io.BytesIO(data), formats=("JPEG", "PNG", "WEBP"))
        if image.width * image.height > MAX_PIXELS:
            raise UploadError(f"{name} is too large. Use a picture under {MAX_PIXELS // 1_000_000} megapixels.")
        # Phones store photos sideways with a note about which way is up.
        image = ImageOps.exif_transpose(image)
        if image.has_transparency_data:
            image = Image.alpha_composite(Image.new("RGBA", image.size, "white"), image.convert("RGBA"))
        image = image.convert("RGB")
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, SyntaxError) as error:
        raise UploadError(f"{name} is not a photo or PDF that can be read. Use JPEG, PNG or PDF.") from error
    image.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
    return image


def read_pages(files: list[tuple[str, bytes]]) -> Iterator[Image.Image]:
    """Yields one upright RGB image per page, in the order the files were given."""
    count = 0
    for name, data in files:
        is_pdf = b"%PDF-" in data[:1024]
        for image in _read_pdf(data, name) if is_pdf else [_read_image(data, name)]:
            count += 1
            if count > MAX_PAGES:
                raise UploadError(f"That is more than {MAX_PAGES} pages. Scan a part of it at a time.")
            yield image
