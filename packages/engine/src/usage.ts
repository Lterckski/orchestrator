import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runProcess } from './proc.js';
import { agyBin } from './agy.js';

export interface QuotaBucket {
  window: '5h' | 'weekly' | string;
  label: string;
  /** Fraction left, 0 to 1. */
  left: number;
  /** ISO time it refills, or null if it hasn't been used yet. */
  resetsAt: string | null;
}

const LABELS: Record<string, string> = { '5h': '5-hour', weekly: 'Weekly' };

/** Parse `agy usage --json`. Only the Gemini group: that's what agy jobs use. */
export function parseAgyUsage(json: string): QuotaBucket[] {
  try {
    const groups = JSON.parse(json)?.command?.data?.groups as { name?: string; buckets?: Record<string, unknown>[] }[] | undefined;
    const gemini = groups?.find((g) => /gemini/i.test(g.name ?? ''));
    return (gemini?.buckets ?? []).map((b) => {
      const reset = String(b.reset_time ?? '');
      return {
        window: String(b.window),
        label: LABELS[String(b.window)] ?? String(b.name ?? b.window),
        left: Number(b.remaining_fraction),
        resetsAt: !reset || reset.startsWith('1970') ? null : reset,
      };
    });
  } catch {
    return [];
  }
}

/** How much agy quota is left. `agy usage` costs no quota. */
export async function agyUsage(bin = agyBin()): Promise<QuotaBucket[]> {
  const r = await runProcess(bin, ['usage', '--json'], { cwd: process.cwd(), timeoutMs: 20_000 });
  return r.code === 0 ? parseAgyUsage(r.stdout) : [];
}

export interface ClaudeUsage {
  runs: number;
  /** List-price equivalent reported by claude. On a Pro plan this is not a bill. */
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
}

/**
 * What this repo's claude runs used, from their saved JSON. Claude Code reports no
 * "quota left" number, so this is the most honest meter there is. Reads only usage fields.
 */
export function claudeRunUsage(stateDir: string): ClaudeUsage {
  const total: ClaudeUsage = { runs: 0, costUsd: 0, inputTokens: 0, outputTokens: 0 };
  const runs = join(stateDir, 'runs');
  if (!existsSync(runs)) return total;
  for (const f of readdirSync(runs).filter((f) => f.endsWith('.claude.json'))) {
    try {
      const { total_cost_usd, usage } = JSON.parse(readFileSync(join(runs, f), 'utf8'));
      total.runs++;
      total.costUsd += Number(total_cost_usd) || 0;
      total.inputTokens += (usage?.input_tokens ?? 0) + (usage?.cache_read_input_tokens ?? 0) + (usage?.cache_creation_input_tokens ?? 0);
      total.outputTokens += usage?.output_tokens ?? 0;
    } catch {
      /* skip unreadable runs */
    }
  }
  total.costUsd = Math.round(total.costUsd * 1e6) / 1e6;
  return total;
}
