"""
Runs homr on the pages in one folder. Started as its own process for every scan, so that a scan
can be stopped at any moment and gives all its memory back.

Reads page-0.png, page-1.png and so on. Writes one JSON object per line to standard output, and the
finished score to score.musicxml.
"""

import json
import os
import re
import sys
import traceback
import xml.etree.ElementTree as ET
from pathlib import Path

# The library that runs homr's models reports usage to Microsoft unless this is set before it loads.
os.environ["ORT_DISABLE_TELEMETRY"] = "1"

from homr.main import NoStaffDetectedError, ProcessingConfig, download_weights, process_image
from homr.music_xml_generator import XmlGeneratorArguments, last_time_signatures
from homr.relieur import process_concat
from homr.title_detection import download_ocr_weights


#: Kept apart, so that nothing a library prints can end up between the messages.
answers = sys.stdout
sys.stdout = sys.stderr


def say(**message: object) -> None:
    print(json.dumps(message), file=answers, flush=True)


def config(find_title: bool) -> ProcessingConfig:
    return ProcessingConfig(
        enable_debug=False,
        enable_cache=False,
        write_staff_positions=False,
        read_staff_positions=False,
        selected_staff=-1,
        transformer_use_gpu=False,
        segnet_use_gpu=False,
        coreml_encoder=False,
        title_detection=find_title,
    )


def measure_boxes(path: str) -> list[list[int] | None]:
    """
    Where each measure's notes and rests are on the page, as left, top, right and bottom. homr writes
    positions as comments. In a score with more than a piano, only the piano's are used: the part with
    two staves, or the lowest two parts when homr read the piano as two.
    """
    root = ET.parse(path, ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))).getroot()
    parts = root.findall("part")
    piano = next((part for part in parts if part.findtext(".//staves") == "2"), None)
    boxes: list[list[int] | None] = []
    for measures in zip(*(part.findall("measure") for part in ([piano] if piano is not None else parts[-2:]))):
        found = [
            (int(match[1]), int(match[2]))
            for measure in measures
            for comment in measure.iter(ET.Comment)
            if (match := re.search(r"imgpos: (-?\d+), (-?\d+)", comment.text or ""))
        ]
        xs, ys = [x for x, _ in found], [y for _, y in found]
        boxes.append([min(xs), min(ys), max(xs), max(ys)] if found else None)
    return boxes


def main(folder: Path) -> None:
    count = len(list(folder.glob("page-*.png")))
    read: list[str] = []
    # Where each measure of the finished score is printed.
    places: list[dict[str, object]] = []
    unread: list[int] = []
    failed = False
    times = None
    # Only downloads what is missing, which is everything on the very first scan.
    download_weights(segnet_use_gpu=False, transformer_use_gpu=False, coreml_encoder=False)
    download_ocr_weights()
    for page in range(count):
        say(type="page", page=page + 1, of=count)
        try:
            path = process_image(
                str(folder / f"page-{page}.png"), config(find_title=not read), XmlGeneratorArguments(), times
            )
        except NoStaffDetectedError:
            unread.append(page + 1)
            continue
        except Exception:
            traceback.print_exc()
            failed = True
            unread.append(page + 1)
            continue
        root = ET.parse(path).getroot()
        # A page continues in the time signature that the page before it ended in.
        times = last_time_signatures(root)
        places += [{"page": page, "box": box} for box in measure_boxes(path)]
        read.append(path)

    if not places:
        if failed:
            sys.exit("No page could be read.")
        say(type="error", message="No music was found. Try a sharper, straighter photo with the whole page in view.")
        return
    root = ET.parse(read[0]).getroot() if len(read) == 1 else process_concat(read)[0]
    ET.ElementTree(root).write(folder / "score.musicxml", encoding="UTF-8", xml_declaration=True)
    say(type="read", measures=places, unreadPages=unread)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
