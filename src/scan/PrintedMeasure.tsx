import { areaOf, type Line, type Scan } from './lines';

/** A measure as it is printed on the page. */
export function PrintedMeasure({ scan, lines, measure }: { scan: Scan; lines: Line[]; measure: number }) {
  const line = lines.find((l) => l.measures.includes(measure));
  if (!line || !scan.pages.length) return null;
  const { page, x, y, width, height } = areaOf(line, scan.places, measure);
  // A bar line is printed a little before the first note that follows it.
  const starts = (i: number) => {
    const box = line.measures.includes(i) ? scan.places[i].box : null;
    return box && box[0] - scan.pages[page].width * 0.015;
  };
  const from = line.measures[0] === measure ? x : starts(measure) ?? x;
  const to = starts(measure + 1) ?? x + width;
  const picture = scan.pages[page];
  return (
    <svg className="printed" viewBox={`${x} ${y} ${width} ${height}`} role="img"
      aria-label={`Measure ${scan.readings[measure].number} on page ${page + 1}`}>
      <image href={picture.url} width={picture.width} height={picture.height} />
      <rect width={Math.max(0, from)} height={picture.height} />
      <rect x={to} width={Math.max(0, picture.width - to)} height={picture.height} />
    </svg>
  );
}

/** Writes "F#4" with a real sharp sign. */
export const pretty = (pitch: string) => pitch.replace('##', '𝄪').replace('#', '♯').replace(/^(.)bb/, '$1𝄫').replace(/^(.)b/, '$1♭');
