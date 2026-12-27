# Floum

Learn piano from sheet music. Notes fall toward a keyboard, with their timing and length taken from the score.

Give it photos or a PDF of sheet music, or a MusicXML file, the format that most notation apps can write.

## What it does

- Scans printed sheet music from photos and PDFs. This part needs the server below.
- Can have Claude compare the scan with the page. Each correction is marked, with the printed measure next to
  it, and can be undone. Optional, and needs your own Anthropic API key.
- Opens `.musicxml`, `.xml` and `.mxl` files. These are read in the browser and never uploaded.
- Plays the score with a built-in sound, at 20% to 150% speed.
- Colours the hands separately, and lets you silence one to play it yourself.
- Follows repeats, first and second endings, D.C./D.S. jumps, ties, grace notes and tempo changes.
- Lists measures that don't add up, which is where a scan most likely went wrong.
- Connects to a MIDI keyboard, shows whether each key you press is right, and can wait until you play the
  right notes. Works in Chrome, Edge and Firefox on a computer and Chrome on Android, but not in Safari or on iPhone and iPad.
- Can listen to any piano through the microphone instead. The sound is analysed on the device.
- Light and dark mode, on phone, tablet and computer.

Keyboard shortcuts: Space plays and pauses, the left and right arrows move by one measure.

On an iPhone, the ring/silent switch can also silence the app.

## Run it

### Everything, with Docker

```sh
docker build -t floum .
docker run --rm -p 8080:8080 floum
```

Then open http://localhost:8080. Reading a page takes 10 to 30 seconds on four processor cores and 1.6 GB of memory.
No graphics card is needed. Browsers allow the microphone and MIDI only on `localhost` or over `https`, so another
device in the house can scan and play, but not listen.

### Without Docker

Needs Node.js 22 or newer, and [uv](https://docs.astral.sh/uv/) for the scanning server.

```sh
npm install
npm run dev            # the app on its own, with everything but scanning
npm test               # run the app's tests
npm run build          # website, in dist/
npm run build:single   # the whole app as one HTML file, in dist-single/, without scanning

cd server
uv run uvicorn floum_scan.app:app   # the scanning server; `npm run dev` finds it by itself
uv run pytest                       # run its tests
```

The first scan downloads homr's models, about 170 MB.

### Settings

| Where | Name | What it does |
| --- | --- | --- |
| Server | `FLOUM_WEB` | Folder of the built app, to serve both from one address. The Docker image sets it. |
| Server | `FLOUM_ORIGINS` | Addresses that may use the server from elsewhere, separated by commas |
| App, when building | `VITE_SCAN_URL` | Address of the server, ending in `/api`, when it isn't the one that serves the app |

## How it fits together

| Folder | Job |
| --- | --- |
| `src/score` | Turns a MusicXML file into a `Song`: notes in seconds, bars, and issues to check |
| `src/player` | Keeps time, makes the sound, and follows what you play on a MIDI keyboard |
| `src/ui` | Draws the notes and keyboard, and the controls |
| `src/scan` | Sends pages to the server, has Claude check the result, and applies corrections |
| `server` | Turns photos and PDFs into MusicXML with [homr](https://github.com/liebharc/homr) |
| `src/examples` | Example songs, written by `npm run examples` |

## How scanning works

1. The server turns the upload into page images, runs homr on them in a separate process, and answers with the
   score, the page images and the place of each measure on its page. It then deletes the files.
2. For each line of music, the app sends Claude the picture and homr's reading of it, and gets back the hands that
   were read wrong. `src/scan/check.ts` drops answers that don't fit the measure.
3. `src/scan/measures.ts` always builds the corrected score from homr's own, so undoing a correction leaves no trace.

homr was right in most measures but its mistakes usually still add up, so counting beats doesn't find them.
It can't read the tempo, which is why the app asks for it.

## Keys and privacy

The Anthropic key is typed in by the person who uses the app. It is kept in that browser only if they ask for it, and
goes straight to Anthropic, never to the Floum server. Never put a key in this repository, in a build setting or on the
server. The check uses Claude Opus 5.6, for which Anthropic keeps requests for 30 days.

## How the microphone listens

The score says which keys to expect, so `src/player/ear.ts` only checks whether those keys were struck. It looks
for each key's harmonics among the tones that are new in the last quarter of a second. This answers in about a
tenth of a second and needs no download. A general transcriber such as Spotify's Basic Pitch would also name
unexpected notes, but it works on two seconds of sound at a time.

It confirms right notes and doesn't mark wrong ones. A wrong note inside a chord can go unnoticed, most often
when it is an octave off.

## Music in this repository

Only add music that is in the public domain, in an edition that is free to share. The examples were typed
in from scratch in `scripts/make-examples.mjs`. Open your own copies of other music from your device instead.

## Credits

Uses homr (https://github.com/liebharc/homr), licensed under AGPL-3.0. Its models are licensed under CC BY-SA 4.0.
