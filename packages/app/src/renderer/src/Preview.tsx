import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { plural } from './jobs';

type Props = { repo: string; run: string; /** Reviewed jobs to show on top of `base`. None shows the project itself. */ ids: string[]; base: string; isTask: boolean };

/** Opens what the jobs made in a browser over the whole window. */
export function PreviewButton({ disabled, ...p }: Props & { disabled?: boolean }) {
  const [shown, setShown] = useState<Props | null>(null); // as it was at the click
  return (
    <>
      <button onClick={() => setShown(p)} disabled={disabled}>Preview</button>
      {shown && <Preview {...shown} onClose={() => setShown(null)} />}
    </>
  );
}

function Preview({ repo, run, ids, base, isTask, onClose }: Props & { onClose: () => void }) {
  const api = window.orchestrator;
  const dialog = useRef<HTMLDialogElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ pages?: string[]; error?: string }>({});
  const [page, setPage] = useState('');

  useEffect(() => {
    dialog.current?.showModal();
    let live = true;
    const off = api.onPreviewPage(setPage);
    api.openPreview(repo, run, ids).then((r) => {
      if (!live) return;
      if (!r.ok) return setState({ error: r.error });
      if (!r.value) return onClose(); // the user didn't want it started
      setState(r.value);
    });
    return () => {
      live = false;
      off();
      api.closePreview();
    };
  }, []);

  // The page is drawn by a view of its own on top of the window, so main has to know where.
  useLayoutEffect(() => {
    if (!state.pages) return;
    const place = () => {
      const { x, y, width, height } = host.current!.getBoundingClientRect();
      api.placePreview({ x, y, width, height });
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(host.current!);
    return () => watch.disconnect();
  }, [state.pages]);

  const pages = state.pages ?? [];
  return (
    <dialog ref={dialog} className="preview" aria-label="Preview" onCancel={(e) => (e.preventDefault(), onClose())}>
      <header>
        <button className="quiet" disabled={!state.pages} onClick={() => api.previewBack()}>
          Back
        </button>
        <button className="quiet" disabled={!state.pages} onClick={() => api.reloadPreview()}>
          Reload
        </button>
        {pages.length > 1 && (
          <select aria-label="Page" value={page} onChange={(e) => (setPage(e.target.value), api.previewPage(e.target.value))}>
            {pages.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        )}
        <p className="faint grow">{ids.length ? `${plural(ids.length, 'job')}${ids.length > 1 ? ' together' : ''}, not ${isTask ? 'saved' : 'merged'} yet` : `${isTask ? 'Your task folder' : base} as it is now`}</p>
        <button onClick={onClose}>Close preview</button>
      </header>
      <div ref={host} className="preview-page" data-testid="preview-page">
        {state.error ? (
          <p className="alert" role="alert">
            {state.error}
          </p>
        ) : (
          !state.pages && <p className="soft">Getting it ready. A project that has to be installed first can take a few minutes.</p>
        )}
      </div>
    </dialog>
  );
}
