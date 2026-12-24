import { useEffect, useState } from 'react';

const WORDS = {
  planning: ['Plotting', 'Sketching', 'Scheming', 'Mapping', 'Untangling', 'Divvying', 'Brewing', 'Noodling'],
  running: ['Hustling', 'Tinkering', 'Crafting', 'Wrangling', 'Cross-checking', 'Polishing', 'Hammering'],
};

/** Time since `start`, counting up every second. */
export function useElapsed(start: number): { secs: number; time: string } {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const secs = Math.max(0, Math.floor((now - start) / 1000));
  return { secs, time: secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${secs % 60}s` };
}

/** Live "still working" line: three dots, a playful word that changes, and seconds elapsed. */
export function Working({ kind }: { kind: keyof typeof WORDS }) {
  const [start] = useState(() => Date.now());
  const { secs, time } = useElapsed(start);
  const words = WORDS[kind];
  const word = words[Math.floor(secs / 3) % words.length];
  return (
    <p className={`working ${kind}`} role="status" aria-live="off" data-testid="working">
      <span className="dots" aria-hidden>
        <i />
        <i />
        <i />
      </span>
      <span key={word} className="word">
        {word}…
      </span>
      <span className="secs">{time}</span>
    </p>
  );
}
