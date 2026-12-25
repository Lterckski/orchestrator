import { useEffect, useRef } from 'react';
import type { Owner } from '@orchestrator/engine';
import { drawDesk, H, STILL, W } from './critters';
import type { Mood } from './desks';

/** An agent at its desk, animated at 8 frames a second, or one still frame when the person asks for less motion. */
export function Scene({ owner, mood }: { owner: Owner; mood: Mood }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    let t = 0;
    const draw = () => drawDesk(ctx, owner, mood, still.matches ? STILL : t++);
    draw();
    const timer = setInterval(draw, 125);
    return () => clearInterval(timer);
  }, [owner, mood]);
  return <canvas ref={canvas} width={W} height={H} aria-hidden />;
}
