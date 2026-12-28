/** The songs that are served with the app: the files in the `songs` folder when it was built. */
export async function listSongs(): Promise<string[]> {
  // The app as a single file has nothing next to it.
  if (!location.protocol.startsWith('http')) return [];
  try {
    const answer = await fetch('songs/songs.json');
    return answer.ok ? await answer.json() : [];
  } catch {
    return [];
  }
}

export async function readSong(name: string): Promise<ArrayBuffer> {
  const answer = await fetch(`songs/${encodeURIComponent(name)}`);
  if (!answer.ok) throw new Error(`The server answered ${answer.status} for ${name}`);
  return answer.arrayBuffer();
}

export const titleOf = (fileName: string) => fileName.replace(/\.[^.]+$/, '');
