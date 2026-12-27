# Floum

Learn piano from sheet music. Notes fall toward a keyboard, with their timing and length taken from the score.

This is the playing half of the project. It reads MusicXML, the format that sheet music scanners and
most notation apps can write. The scanning half will feed it later.

## What it does

- Opens `.musicxml`, `.xml` and `.mxl` files. Files are read in the browser and never uploaded.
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

Needs Node.js 22 or newer.

```sh
npm install
npm run dev            # start it locally
npm test               # run the tests
npm run build          # website, in dist/
npm run build:single   # the whole app as one HTML file, in dist-single/
```

## How it fits together

| Folder | Job |
| --- | --- |
| `src/score` | Turns a MusicXML file into a `Song`: notes in seconds, bars, and issues to check |
| `src/player` | Keeps time, makes the sound, and follows what you play on a MIDI keyboard |
| `src/ui` | Draws the notes and keyboard, and the controls |
| `src/examples` | Example songs, written by `npm run examples` |

Each note remembers the printed measure it came from (`Note.source`), so a later step can correct a
weak reading in the score and show the result.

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
