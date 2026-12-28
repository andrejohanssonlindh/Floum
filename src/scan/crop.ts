import type { Area, PagePicture } from './lines';

/** The largest side Claude looks at without shrinking the picture. */
const MAX_SIDE = 2576;
const GOOD_WIDTH = 2000;

/** Cuts an area out of a page, enlarged when it is small, as base64 JPEG. */
export async function cropPage(page: PagePicture, area: Area): Promise<string> {
  const image = new Image();
  image.src = page.url;
  await image.decode();
  const scale = Math.min(Math.max(1, Math.min(2, GOOD_WIDTH / area.width)), MAX_SIDE / area.width, MAX_SIDE / area.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(area.width * scale));
  canvas.height = Math.max(1, Math.round(area.height * scale));
  const g = canvas.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, area.x, area.y, area.width, area.height, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
}
