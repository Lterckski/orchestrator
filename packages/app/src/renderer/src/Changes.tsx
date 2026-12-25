import { useEffect, useMemo, useRef, useState } from 'react';
import type { FileDiff } from '@orchestrator/engine';
import type { JobWork } from '../../preload/index';

type Props = { work: JobWork; /** What to say when no file changed. */ none: string; readFile: (path: string) => Promise<string | null> };

/** What a job changed, beside all files of the project. A changed file in the list goes to its changes, any other one opens. */
export function Changes({ work, none, readFile }: Props) {
  // A new object for every click, so the same file can be asked for twice.
  const [look, setLook] = useState<{ path: string } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const changed = work.files.some((f) => f.path === look?.path);
  useEffect(() => {
    const card = look && box.current?.querySelector<HTMLDetailsElement>(`[data-path="${CSS.escape(look.path)}"]`);
    if (!card) return;
    card.open = true;
    card.scrollIntoView({ block: 'start' });
  }, [look]);
  return (
    <div className="changes" ref={box}>
      {(work.tree.length > 0 || work.files.length > 0) && <FileTree work={work} at={look?.path ?? null} onPick={(path) => setLook({ path })} />}
      <div className="changes-main">
        {look && !changed ? (
          <PlainFile key={look.path} path={look.path} readFile={readFile} onBack={() => setLook(null)} />
        ) : work.files.length ? (
          work.files.map((f) => <DiffCard key={f.path} f={f} />)
        ) : (
          <p className="soft">{none}</p>
        )}
      </div>
    </div>
  );
}

type Dir = { dirs: Map<string, Dir>; files: { name: string; path: string; diff?: FileDiff }[]; /** Holds a changed file, at any depth. */ changed: boolean };
const newDir = (): Dir => ({ dirs: new Map(), files: [], changed: false });

function treeOf({ tree, files }: JobWork): Dir {
  const root = newDir();
  const diffs = new Map(files.map((f) => [f.path, f]));
  // A deleted file is no longer in the project, but it is one of the changes.
  for (const path of [...new Set([...tree, ...diffs.keys()])].sort((a, b) => a.localeCompare(b))) {
    const diff = diffs.get(path);
    const parts = path.split('/');
    const name = parts.pop()!;
    let dir = root;
    if (diff) root.changed = true;
    for (const p of parts) {
      if (!dir.dirs.has(p)) dir.dirs.set(p, newDir());
      dir = dir.dirs.get(p)!;
      if (diff) dir.changed = true;
    }
    dir.files.push({ name, path, diff });
  }
  return root;
}

function FileTree({ work, at, onPick }: { work: JobWork; at: string | null; onPick: (path: string) => void }) {
  const root = useMemo(() => treeOf(work), [work]);
  return (
    <nav className="tree" aria-label="Files">
      <DirItems dir={root} at={at} onPick={onPick} />
    </nav>
  );
}

function DirItems({ dir, at, onPick }: { dir: Dir; at: string | null; onPick: (path: string) => void }) {
  return (
    <ul>
      {[...dir.dirs].map(([name, d]) => (
        <Folder key={name} name={name} dir={d} at={at} onPick={onPick} />
      ))}
      {dir.files.map(({ name, path, diff }) => (
        <li key={path}>
          <button className={diff?.state} title={path} aria-current={path === at} aria-label={diff ? `${name}, ${diff.state}` : name} onClick={() => onPick(path)}>
            <span className="grow">{name}</span>
            {diff && <span aria-hidden>{{ added: '+', changed: '●', deleted: '−' }[diff.state]}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Open from the start when something in it changed. What is in a closed one isn't drawn, so big projects stay quick. */
function Folder({ name, dir, at, onPick }: { name: string; dir: Dir; at: string | null; onPick: (path: string) => void }) {
  const [set, setSet] = useState<boolean | null>(null);
  const open = set ?? dir.changed;
  return (
    <li>
      <button className="folder" aria-expanded={open} title={name} onClick={() => setSet(!open)}>
        <span className="grow">{name}</span>
        {!open && dir.changed && <span aria-label="has changes">●</span>}
      </button>
      {open && <DirItems dir={dir} at={at} onPick={onPick} />}
    </li>
  );
}

/** A file the job left alone. */
function PlainFile({ path, readFile, onBack }: { path: string; readFile: Props['readFile']; onBack: () => void }) {
  const [text, setText] = useState<string | null | undefined>();
  useEffect(() => {
    let open = true;
    readFile(path).then(
      (t) => open && setText(t),
      () => open && setText(null),
    );
    return () => {
      open = false;
    };
  }, [path]);
  const lines = text?.replace(/\n$/, '').split('\n') ?? [];
  return (
    <>
      <div className="plain-head">
        <p className="faint grow">This job didn't change this file.</p>
        <button className="small" onClick={onBack}>
          Back to the changes
        </button>
      </div>
      <section className="diff plain" aria-label={path}>
        <header>
          <code className="grow">{path}</code>
        </header>
        {text === null && <p className="faint extra-note">There is no text to show: it isn't a text file, or it is too big.</p>}
        {text === '' && <p className="faint extra-note">This file is empty.</p>}
        {text && (
          <div className="lines">
            {lines.slice(0, MOST).map((l, i) => (
              <div key={i} className="line">
                <span />
                <span>{l}</span>
              </div>
            ))}
            {lines.length > MOST && <p className="faint extra-note">{lines.length - MOST} more lines are not shown here.</p>}
          </div>
        )}
      </section>
    </>
  );
}

const FOLD = 400;
const MOST = 3000;

/** One file's changes. Long ones start folded. shortcut: shows the first 3,000 lines of a file, add paging if people hit it. */
function DiffCard({ f }: { f: FileDiff }) {
  const lines = f.lines.filter((l) => l[0] !== '\\');
  return (
    <details className="diff" data-path={f.path} open={lines.length <= FOLD}>
      <summary>
        <code className="grow">{f.path}</code>
        {!f.binary && (
          <>
            <code className="pass">+{f.add}</code>
            <code className="bad">−{f.del}</code>
          </>
        )}
      </summary>
      {f.extra && <p className="extra">⚠ This file wasn't in the plan you approved.</p>}
      {f.binary && <p className="faint extra-note">Not a text file, so there are no lines to show.</p>}
      {lines.length > 0 && (
        <div className="lines">
          {lines.slice(0, MOST).map((l, i) =>
            l.startsWith('@@') ? (
              i > 0 && <div key={i} className="gap" aria-hidden />
            ) : (
              <div key={i} className={`line ${l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : ''}`}>
                <span>{l[0] === '-' ? '−' : l[0] === '+' ? '+' : ''}</span>
                <span>{l.slice(1)}</span>
              </div>
            ),
          )}
          {lines.length > MOST && <p className="faint extra-note">{lines.length - MOST} more lines are not shown here.</p>}
        </div>
      )}
    </details>
  );
}
