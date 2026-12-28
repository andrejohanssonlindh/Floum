import { useEffect, useState } from 'react';
import { scannerReady, type Step } from './scanner';
import type { ScanState } from './useScan';

function describe(step: Step): string {
  if (step.type === 'sending') return 'Sending the pages…';
  if (step.type === 'waiting') return 'Waiting for another scan to finish…';
  return `Reading page ${step.page} of ${step.of}. A page takes about half a minute.`;
}

/** Choosing the photos or PDF, and following the scan. */
export function ScanPages({ scan, onDone }: { scan: ScanState; onDone: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [ready, setReady] = useState<boolean>();
  useEffect(() => void scannerReady().then(setReady), []);

  const add = (chosen: FileList | null) => {
    const byName = [...(chosen ?? [])].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    setFiles((before) => [...before, ...byName]);
    scan.clearError();
  };

  if (ready === false) {
    return (
      <p className="hint">
        Scanning runs on your own computer, with a version of Floum that you start there.{' '}
        <a href="https://github.com/andrejohanssonlindh/floum#scan-on-your-own-computer" target="_blank" rel="noreferrer">How to start it</a>
      </p>
    );
  }
  if (scan.step) {
    return (
      <>
        <p role="status">{describe(scan.step)}</p>
        <progress aria-label="Scan" {...(scan.step.type === 'page' && { value: scan.step.page - 0.5, max: scan.step.of })} />
        <p className="hint">Keep the app open until it is done.</p>
        <button onClick={scan.cancel}>Cancel</button>
      </>
    );
  }
  return (
    <>
      <label className={files.length ? 'file more' : 'file'}>
        {files.length ? 'Add more pages' : 'Choose photos or a PDF'}
        <input id="scan-files" type="file" multiple accept="image/jpeg,image/png,application/pdf"
          onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      </label>
      {files.length > 0 && (
        <ol className="pages">
          {files.map((file, i) => (
            <li key={i}>
              <span>{file.name}</span>
              <button className="quiet" aria-label={`Remove ${file.name}`} onClick={() => setFiles(files.filter((_, k) => k !== i))}>Remove</button>
            </li>
          ))}
        </ol>
      )}
      {files.length > 0 && (
        <button className="main" disabled={!ready} onClick={async () => { if (await scan.read(files)) onDone(); }}>
          Read the music
        </button>
      )}
      {scan.error && <p className="error" role="alert">{scan.error}</p>}
      <p className="hint">
        Works best with printed music, one flat and sharp page per photo. The pages go to the Floum scanner, which deletes them
        when it has read them.
      </p>
      <p className="hint">
        Uses <a href="https://github.com/liebharc/homr" target="_blank" rel="noreferrer">homr (https://github.com/liebharc/homr)</a>, licensed under AGPL-3.0
      </p>
    </>
  );
}
