import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..');

const run = (script: string, prompt: string): string =>
  execFileSync(join(root, script), { input: JSON.stringify({ prompt }), encoding: 'utf8' });

const blocked = (prompt: string): boolean => {
  const output = run('.agents/hooks/prompt-secret-scan.sh', prompt);
  return output !== '' && (JSON.parse(output) as { decision?: string }).decision === 'block';
};

// Public test numbers published by payment processors.
const VISA = ['4111', '1111', '1111', '1111'];
const MASTERCARD = ['5555', '5555', '5555', '4444'];
const DISCOVER = ['6011', '1111', '1111', '1117'];

// Made-up UUIDs holding 16 digits that pass Luhn: in the first groups, and in the last two.
const UUID_HEAD = '12345678-1234-4566-8abc-def012345678';
const UUID_TAIL = 'abcdef01-abcd-4abc-8006-123456789012';

describe('prompt secret scan: card numbers', () => {
  it.each([VISA, MASTERCARD, DISCOVER].flatMap((card) => ['', ' ', '-'].map((sep) => card.join(sep))))(
    'blocks the test card %s',
    (card) => {
      expect(blocked(`charge ${card} today`)).toBe(true);
    },
  );

  it('allows 16 digits that fail Luhn', () => {
    expect(blocked('order 1234 5678 9012 3456 shipped')).toBe(false);
  });

  it('finds a card that follows other 4-digit groups', () => {
    expect(blocked(`ref 1234 ${VISA.join(' ')}`)).toBe(true);
  });
});

describe('prompt secret scan: UUIDs', () => {
  it.each([UUID_HEAD, UUID_TAIL, UUID_HEAD.toUpperCase()])('allows the UUID %s', (uuid) => {
    expect(blocked(`session ${uuid} finished`)).toBe(false);
  });

  it('allows a background task notification with the UUID in the output path', () => {
    expect(blocked(`Output file: /tmp/agent-1000/project/${UUID_HEAD}/tasks/b1.output`)).toBe(false);
    expect(blocked(`Output file: /tmp/tasks/task_${UUID_TAIL}.output`)).toBe(false);
  });

  it.each([
    ['the digits of the first groups', '12345678-1234-4566'],
    ['the digits of the last groups', '8006-123456789012'],
  ])('blocks %s once they are outside a UUID', (_, digits) => {
    expect(blocked(`value ${digits}`)).toBe(true);
  });

  it.each([
    `${UUID_HEAD} ${VISA.join('')}`,
    `${VISA.join(' ')} ${UUID_HEAD}`,
    `${UUID_TAIL}/${VISA.join('-')}`,
    `${VISA.join('-')}-${UUID_HEAD}`,
    `${UUID_HEAD}-${VISA.join('-')}`,
  ])('blocks a card next to a UUID: %s', (prompt) => {
    expect(blocked(prompt)).toBe(true);
  });

  it.each([
    ['a truncated UUID', '41111111-1111-1111'],
    ['an invalid version digit', '41111111-1111-0113-8111-111111111111'],
    ['an invalid variant digit', '41111111-1111-1111-1111-111111111111'],
    ['a longer last group', '41111111-1111-1111-8111-1111111111112'],
  ])('does not exempt a card shaped like %s', (_, text) => {
    expect(blocked(`id ${text}`)).toBe(true);
  });
});

// Samples are assembled at run time so the repository's own secret review does not flag them.
describe('prompt secret scan: other patterns', () => {
  const fill = 'a1B2'.repeat(15);

  it.each([
    ['private key', ['-----BEGIN RSA', 'PRIVATE KEY-----'].join(' ')],
    ['AWS key', `AKIA${'A1'.repeat(8)}`],
    ['GitHub token', `ghp_${fill}`],
    ['GitHub fine-grained token', `github_pat_${fill}`],
    ['API key', `sk-${fill}`],
    ['Slack token', `xoxb-${fill}`],
    ['Google key', `AIza${fill}`],
    ['JWT', [`eyJ${fill}`, `eyJ${fill}`, fill].join('.')],
    ['connection string', ['postgres://app', `${fill}@db.invalid/app`].join(':')],
    ['password assignment', ['password', fill].join('=')],
    ['token assigned a UUID', ['token', UUID_HEAD].join(': ')],
    ['CPF', ['123.456.789', '09'].join('-')],
  ])('blocks a %s', (_, sample) => {
    expect(blocked(`${UUID_HEAD} ${sample}`)).toBe(true);
  });
});

describe('prompt secret scan: sk- keys', () => {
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

  it.each(before.flatMap((prefix) => keys.map((key) => [prefix, key])))('blocks a key after %j: %s', (prefix, key) => {
    expect(blocked(`${prefix}${key}`)).toBe(true);
  });

  const slug = '-notification-delivery-retry-handler';

  it.each(['task', 'Task', 'TASK', 'disk', 'risk', 'desk', '2sk'])('allows a long name that starts with %s-', (word) => {
    expect(blocked(`see ${word}${slug} today`)).toBe(false);
    expect(blocked(`/tmp/${word}${slug}.output`)).toBe(false);
  });

  it('allows such a name after an escaped newline', () => {
    expect(blocked(`line\\ntask${slug}`)).toBe(false);
  });
});

describe('prompt secret scan: agent adapters', () => {
  it.each(['.claude/hooks/user-prompt-gate.sh', '.opencode/hooks/prompt-secret-scan.sh'])(
    '%s blocks a card and not a UUID',
    (script) => {
      expect(run(script, VISA.join(' '))).toContain('"block"');
      expect(run(script, UUID_HEAD)).not.toContain('"block"');
    },
  );
});
