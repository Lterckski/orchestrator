import { useEffect, useRef, useState, type ReactNode } from 'react';

/** One choice out of a few, side by side. */
export function Segments<T extends string>({ label, options, value, onPick, disabled }: { label: string; options: { value: T; label: string }[]; value: T; onPick: (v: T) => void; disabled?: boolean }) {
  return (
    <span className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} aria-pressed={o.value === value} disabled={disabled} onClick={() => onPick(o.value)}>
          {o.label}
        </button>
      ))}
    </span>
  );
}

/** A yes-or-no question over the whole window. Esc means no. */
export function Ask({ title, text, yes, no, onYes, onNo }: { title: string; text: string; yes: string; no: string; onYes: () => void; onNo: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="ask" aria-label={title} onCancel={(e) => (e.preventDefault(), onNo())}>
      <h2>{title}</h2>
      <p>{text}</p>
      <div className="actions">
        <button onClick={onNo}>{no}</button>
        <button className="primary" onClick={onYes}>
          {yes}
        </button>
      </div>
    </dialog>
  );
}

/** A quiet text button that opens a small panel. Closes on Escape or a click outside. */
export function Popover({
  label,
  ariaLabel,
  align = 'start',
  menu = true,
  disabled,
  onOpen,
  className,
  children,
}: {
  className?: string;
  label: ReactNode;
  ariaLabel?: string;
  align?: 'start' | 'end';
  /** False for a panel of settings instead of a list of actions. */
  menu?: boolean;
  disabled?: boolean;
  onOpen?: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    // On click, not on mouse down: closing can move the page, and then the button under the mouse would miss its click.
    document.addEventListener('click', away, true);
    document.addEventListener('keydown', esc);
    return () => (document.removeEventListener('click', away, true), document.removeEventListener('keydown', esc));
  }, [open]);
  return (
    <div className={`popover${className ? ' ' + className : ''}`} ref={ref}>
      <button className="quiet" aria-haspopup={menu ? 'menu' : 'dialog'} aria-expanded={open} aria-label={ariaLabel} disabled={disabled} onClick={() => (!open && onOpen?.(), setOpen(!open))}>
        {label}
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div className={`${menu ? 'menu' : 'panel'} ${align}`} role={menu ? 'menu' : 'dialog'} aria-label={menu ? undefined : ariaLabel}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

const inline = (text: string) => text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).map((t, i) => (i % 2 === 0 ? t : t[0] === '`' ? <code key={i}>{t.slice(1, -1)}</code> : <b key={i}>{t.slice(2, -2)}</b>));

/** An agent's markdown as text: headings, list items, code and bold. Never HTML, so nothing in it can run. */
export function Prose({ text }: { text: string }) {
  return (
    <div className="prose">
      {text.split(/(```[\s\S]*?(?:```|$))/).map((part, i) =>
        i % 2 ? (
          <pre key={i}>{part.replace(/^```.*\n?/, '').replace(/\n?```$/, '')}</pre>
        ) : (
          part
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
            .map((l, j) => {
              const head = l.match(/^#{1,6}\s+(.*)/);
              if (head) return <h4 key={`${i}.${j}`}>{inline(head[1])}</h4>;
              const item = l.match(/^(?:[-*]|(\d+)[.)])\s+(.*)/);
              return (
                <p key={`${i}.${j}`} className={item ? 'item' : undefined}>
                  {item && <span aria-hidden>{item[1] ? `${item[1]}.` : '•'}</span>}
                  <span>{inline(item ? item[2] : l)}</span>
                </p>
              );
            })
        ),
      )}
    </div>
  );
}
