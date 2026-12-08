import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendLedger, readLedger } from '../src/ledger.js';

describe('ledger', () => {
  it('appends one JSON line per entry and reads them back in order', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ledger-'));
    expect(readLedger(dir)).toEqual([]);
    const a = { id: 't1', agent: 'agy' as const, kind: 'task' as const, start: 's', end: 'e', outcome: 'done' as const, cap_hit: false };
    appendLedger(dir, a);
    appendLedger(dir, { ...a, id: 't2', outcome: 'cap', cap_hit: true });
    expect(readLedger(dir).map((e) => e.id)).toEqual(['t1', 't2']);
    expect(readLedger(dir)[1].cap_hit).toBe(true);
  });
});
