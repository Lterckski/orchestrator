import { useEffect, useState } from 'react';

const WORDS = {
  planning: ['Plotting', 'Sketching', 'Scheming', 'Mapping', 'Untangling', 'Divvying', 'Brewing', 'Noodling'],
  running: ['Hustling', 'Tinkering', 'Crafting', 'Wrangling', 'Cross-checking', 'Polishing', 'Hammering'],
};

/** Live "still working" line: three dots, a playful word that changes, and seconds elapsed. */
export function Working({ kind }: { kind: keyof typeof WORDS }) {
  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(start);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const secs = Math.floor((now - start) / 1000);
  const words = WORDS[kind];
  const word = words[Math.floor(secs / 3) % words.length];
  const time = secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${secs % 60}s`;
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
