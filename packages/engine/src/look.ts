import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Where a job that makes a web page writes down how a person would use it. Never part of the change. */
export const TRY_FILE = 'TRY_IT.json';
/** Where the pictures go in the folder of the final check. */
const LOOK_DIR = '.cadre-look';

export type TryStep = { click: string } | { press: string } | { type: string; into: string };
export interface TryIt {
  page: string;
  steps: TryStep[];
}

/** What one page looked like while the steps were done. */
export interface Look {
  page: string;
  /** One picture as it opens, one after each step. `text` is what the page said then, or why the step didn't work. */
  shots: { name: string; png: Buffer; text: string }[];
  /** Errors the page itself reported. */
  errors: string[];
}

/** Opens pages of a folder in a browser and does the steps. Cadre's app has one; the engine alone doesn't. */
export type LookAt = (dir: string, tries: TryIt[], signal?: AbortSignal) => Promise<Look[]>;

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 300;

/** The steps a job wrote, at most 12. An agent wrote this, so anything unexpected is dropped. */
export function parseTryIt(json: string): TryIt | undefined {
  let raw: { page?: unknown; steps?: unknown } | null;
  try {
    raw = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (!isText(raw?.page)) return undefined;
  const steps = (Array.isArray(raw.steps) ? raw.steps : []).flatMap((s): TryStep[] => {
    if (isText(s?.click)) return [{ click: s.click }];
    if (isText(s?.press)) return [{ press: s.press }];
    return isText(s?.type) && isText(s?.into) ? [{ type: s.type, into: s.into }] : [];
  });
  return { page: raw.page, steps: steps.slice(0, 12) };
}

/** Save the pictures where the checker can open them, and say what is on each. */
export function describeLooks(dir: string, looks: Look[]): string {
  mkdirSync(join(dir, LOOK_DIR), { recursive: true });
  let n = 0;
  return looks
    .map((l) => {
      const shots = l.shots.map((s) => {
        const file = `${LOOK_DIR}/${++n}.png`;
        writeFileSync(join(dir, file), s.png);
        return `- ${file}: ${s.name}. The page said: ${JSON.stringify(s.text.slice(0, 600))}`;
      });
      return [`${l.page}:`, ...shots, ...l.errors.slice(0, 10).map((e) => `- The page reported an error: ${e.slice(0, 300)}`)].join('\n');
    })
    .join('\n\n');
}
