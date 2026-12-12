import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..');

// The pre-write gate feeds this check the text about to be written.
const refuses = (content: string): boolean => {
  const payload = JSON.stringify({ tool_input: { file_path: 'src/sample.ts', content } });
  const result = spawnSync('node', ['scripts/review-best-practices.mjs', '--stdin', 'src/sample.ts'], {
    cwd: root,
    input: payload,
    encoding: 'utf8',
  });
  return result.status === 1;
};

describe('write gate: sk- keys', () => {
  const body = 'Fake0'.repeat(8);
  const keys = ['', 'proj-', 'ant-api03-'].map((kind) => ['sk', `${kind}${body}`].join('-'));
  // What may come right before a key, including escapes and encodings that end in a letter or digit.
  const before = [
    '',
    'use ',
    '"',
    "'",
    'x=',
    'x:',
    'my_',
    'first line\n',
    'line\\n',
    'line\\r\\n',
    'col\\t',
    'q\\u0022',
    'q\\x3d',
    'v%3D',
    'v%3d',
    'v%20',
    'v%253D',
    '\u001b[32m',
    '\\u001b[0;32m',
  ];

  it.each(before.flatMap((prefix) => keys.map((key) => [prefix, key])))('refuses a key after %j: %s', (prefix, key) => {
    expect(refuses(`const value = '${prefix}${key}';`)).toBe(true);
  });

  const slug = '-notification-delivery-retry-handler';

  it.each(['task', 'Task', 'TASK', 'disk', 'risk', 'desk', '2sk'])('allows a long name that starts with %s-', (word) => {
    expect(refuses(`const name = '${word}${slug}';`)).toBe(false);
    expect(refuses(`// see /tmp/${word}${slug}.output`)).toBe(false);
  });

  it('allows such a name after an escaped newline', () => {
    expect(refuses(`const text = 'line\\ntask${slug}';`)).toBe(false);
  });

  it('still refuses another credential next to such a name', () => {
    const aws = ['AKIA', 'A1'.repeat(8)].join('');
    expect(refuses(`const note = 'task${slug}'; const id = '${aws}';`)).toBe(true);
  });
});
