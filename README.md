# Floum

Learn piano from sheet music. Notes fall toward a keyboard, with their timing and length taken from the score.

Give it photos or a PDF of sheet music, or a MusicXML file, the format that most notation apps can write.

## What it does

- Scans printed sheet music from photos and PDFs, on [your own computer](#scan-on-your-own-computer).
- Lets you correct notes by hand, next to a picture of the printed measure, and save the song as a file.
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

## Scan on your own computer

You scan and correct a song on your computer, and save it as a song file. That file then plays in the app on any
device, without the scanner.

1. On this repository's GitHub page, choose **Code**, then **Download ZIP**, and unpack it.
2. Start it:
   - **Windows:** double-click `start.bat`. If Windows warns about an unknown publisher, choose **More info**, then
     **Run anyway**.
   - **Mac** with an Apple chip and macOS 15 or newer: open Terminal, type `sh ` with a space after it, drag
     `start.command` into the window and press Enter. (macOS blocks double-clicking it, because it isn't signed.)
   - **Linux:** run `./start.command`.
3. The first start asks to install [uv](https://docs.astral.sh/uv/), a free tool that fetches everything else, and
   then downloads several hundred megabytes. After that, it starts in a few seconds and opens in your browser.
4. Choose **Songs**, **Scan sheet music**, and pick your photos or PDF. A page takes 10 to 30 seconds on four
   processor cores and 1.6 GB of memory. No graphics card is needed.
5. Choose **Correct notes by hand**, go through the measures, and then **Save the song**.

Correcting by hand covers pitch, timing, length, and adding and removing notes and measures. It can't add ties, or a
measure that the scan missed. For those, open the saved file in [MuseScore](https://musescore.org), which is free, and
export it as MusicXML.

On an Intel Mac, or if you prefer Docker:

```sh
docker build -t floum .
docker run --rm -p 8080:8080 floum   # then open http://localhost:8080
```

## Play your songs anywhere

- **Songs that are free to share:** name the file after the song and upload it to the [`songs`](songs) folder on
  GitHub. The app lists it under **Songs**. This repository is public, so anyone can download what is in it.
- **All other songs:** keep the file on your device, or in your own cloud storage, and open it with **Open a MusicXML
  file**. It isn't uploaded anywhere.

### Publish the app with GitHub Pages

`.github/workflows/publish.yml` publishes the app after every change to `main`, but only once Pages is turned on.
To turn it on, open **Settings**, **Pages**, and choose **GitHub Actions** as the source. Then open **Actions**,
**Publish**, **Run workflow**. The address will be `https://<owner>.github.io/<repository>/`. The published app has
everything but the scanner.

## Develop it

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
| `songs` | Songs that are served with the app |
| `src/examples` | Example songs, written by `npm run examples` |

## How scanning works

1. The server turns the upload into page images, runs homr on them in a separate process, and answers with the
   score, the page images and the place of each measure on its page. It then deletes the files.
2. For each line of music, the app sends Claude the picture and homr's reading of it, and gets back the hands that
   were read wrong. `src/scan/check.ts` drops answers that don't fit the measure.
3. `src/scan/measures.ts` always builds the corrected score from homr's own, so undoing a correction leaves no trace.
   Corrections made by hand go the same way.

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
