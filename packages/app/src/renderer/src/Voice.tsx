import { useEffect, useRef } from 'react';

const BARS = 56;

/**
 * Live input level from the microphone, drawn as a row of dots that grow into bars while you speak.
 * Only the loudness is used, on this Mac: no audio is kept or sent anywhere.
 * If the microphone can't be opened, the dots just stay still.
 */
export function Waveform() {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let frame = 0;
    let stopped = false;
    const levels = new Array<number>(BARS).fill(0);
    navigator.mediaDevices
      ?.getUserMedia({ audio: true })
      .then((s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx.createMediaStreamSource(s).connect(analyser);
        const buf = new Float32Array(analyser.fftSize);
        let last = 0;
        const tick = (t: number) => {
          frame = requestAnimationFrame(tick);
          if (t - last < 45) return; // ~22 steps a second reads as a scrolling trace, not flicker
          last = t;
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (const v of buf) sum += v * v;
          const rms = Math.sqrt(sum / buf.length);
          levels.shift();
          levels.push(Math.min(1, rms * 6));
          const bars = row.current?.children;
          if (bars) for (let i = 0; i < BARS; i++) (bars[i] as HTMLElement).style.transform = `scaleY(${1 + levels[i] * 7})`;
        };
        frame = requestAnimationFrame(tick);
      })
      .catch(() => {
        /* no microphone access: the dots stay still */
      });
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((t) => t.stop());
      ctx?.close();
    };
  }, []);
  return (
    <div className="waveform" ref={row} data-testid="waveform" aria-hidden>
      {Array.from({ length: BARS }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}
