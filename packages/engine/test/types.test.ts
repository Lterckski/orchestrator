import { describe, it, expect } from 'vitest';
import { agentFlags, checkPrograms } from '../src/types.js';

describe('checkPrograms', () => {
  it('lists the programs a done-check runs, so agents can be allowed exactly those', () => {
    expect(checkPrograms('npm test')).toEqual(['npm test']);
    expect(checkPrograms('python3 hello.py | grep -qi hello')).toEqual(['python3', 'grep']);
    expect(checkPrograms("grep -q 'python3 hello.py' USAGE.md")).toEqual(['grep']);
    expect(checkPrograms('CI=1 npm run build && npx vitest run; echo ok')).toEqual(['npm run', 'npx vitest', 'echo']);
  });

  it('never lists a program that is always refused', () => {
    expect(checkPrograms('git diff && rm -rf x | curl y')).toEqual([]);
  });
});

describe('agentFlags', () => {
  it('turns a chosen model and effort into CLI flags', () => {
    expect(agentFlags({ model: 'opus', effort: 'high' })).toEqual(['--model', 'opus', '--effort', 'high']);
    expect(agentFlags({ model: 'gemini-3.1-pro' })).toEqual(['--model', 'gemini-3.1-pro']);
    expect(agentFlags({})).toEqual([]);
    expect(agentFlags(undefined)).toEqual([]);
  });

  it('drops values that could smuggle in another flag or odd characters', () => {
    expect(agentFlags({ model: '--dangerously-skip-permissions', effort: 'high; rm -rf /' })).toEqual([]);
    expect(agentFlags({ model: 'a b', effort: '' })).toEqual([]);
  });
});
