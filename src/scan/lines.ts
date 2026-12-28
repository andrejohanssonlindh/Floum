import type { MeasureReading } from './measures';

export interface PagePicture {
  /** An address the browser can show. */
  url: string;
  width: number;
  height: number;
}

/** Where a measure's notes are on its page: left, top, right and bottom, in the picture's pixels. */
export interface Place {
  page: number;
  box: [number, number, number, number] | null;
}

export interface Area {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Scan {
  /** What to call the song when the score doesn't say. */
  title: string;
  xml: string;
  pages: PagePicture[];
  places: Place[];
  readings: MeasureReading[];
  /** Pages, counted from 1, on which no music could be read. */
  unreadPages: number[];
}

/** A line of music: the measures printed next to each other. */
export interface Line {
  measures: number[];
  area: Area;
}

export function findLines(places: Place[], pages: PagePicture[]): Line[] {
  if (!pages.length) return [];
  const groups: number[][] = [];
  let last: Place | undefined;
  places.forEach((place, i) => {
    const sameLine = last && place.page === last.page && (!place.box || !last.box || place.box[0] > last.box[0]);
    if (sameLine) groups.at(-1)!.push(i);
    else groups.push([i]);
    if (place.box || !sameLine) last = place;
  });

  const spans = groups.map((group) => {
    const boxes = group.flatMap((i) => places[i].box ?? []);
    const ys = boxes.filter((_, i) => i % 2 === 1);
    return { page: places[group[0]].page, top: Math.min(...ys), bottom: Math.max(...ys) };
  });
  return groups.map((measures, i) => {
    const { page, top, bottom } = spans[i];
    const { width, height } = pages[page];
    if (!Number.isFinite(top)) return { measures, area: { page, x: 0, y: 0, width, height } };
    // The boxes hold only the note heads. Stems, ledger lines and marks reach further out,
    // but not past the notes of the next line.
    const room = Math.max((bottom - top) * 0.45, height * 0.03);
    const above = spans[i - 1]?.page === page ? spans[i - 1].bottom : 0;
    const below = spans[i + 1]?.page === page ? spans[i + 1].top : height;
    const y = Math.max(0, Math.min(Math.max(top - room, above), top));
    const end = Math.min(height, Math.max(Math.min(bottom + room, below), bottom));
    return { measures, area: { page, x: 0, y, width, height: end - y } };
  });
}

/** The part of a line that shows some of its measures, with a little of what is on either side. */
export function areaOf(line: Line, places: Place[], from: number, to = from): Area {
  const box = (i: number) => (line.measures.includes(i) ? places[i].box : null);
  const [first, last] = [box(from), box(to)];
  if (!first || !last) return line.area;
  const margin = line.area.width * 0.025;
  const x = Math.max(0, Math.min(first[0] - margin, box(from - 1)?.[2] ?? Infinity));
  const end = Math.min(line.area.width, Math.max(last[2] + margin, box(to + 1)?.[0] ?? 0));
  return { ...line.area, x, width: end - x };
}
