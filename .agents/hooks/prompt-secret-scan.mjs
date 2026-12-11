#!/usr/bin/env node
// Shared prompt check (Claude Code and OpenCode): blocks prompts that carry credentials or personal data.
import { readFileSync } from 'node:fs';
import process from 'node:process';

const SENSITIVE_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/i,
  /AKIA[0-9A-Z]{16}/i,
  /gh[pousr]_[A-Za-z0-9]{36,}/i,
  /github_pat_[A-Za-z0-9_]{50,}/i,
  // "sk-" must not continue a word (task-, disk-), unless what precedes it is an escape, %XX or a color code.
  /(?:(?<![a-z0-9])|(?<=\\(?:[bfnrt]|u[0-9a-f]{4}|x[0-9a-f]{2})|%(?:25)*[0-9a-f]{2}|\[[0-9;]*m))sk-[A-Za-z0-9_-]{20,}/i,
  /xox[baprs]-[A-Za-z0-9-]{10,}/i,
  /AIza[0-9A-Za-z_-]{35}/i,
  /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/i,
  /[a-z]+:\/\/[^/\s:@]+:[^/\s@]{3,}@[^\s]+/i,
  /(password|passwd|pwd|secret|api[_-]?key|token|access[_-]?key)["'\s]*[:=]["'\s]*[A-Za-z0-9/+_.!@#$%^&*-]{8,}/i,
  /\b[0-9]{3}\.[0-9]{3}\.[0-9]{3}-[0-9]{2}\b/,
];

// The lookahead yields overlapping candidates, so a failed one cannot hide a card that starts inside it.
const CARD_CANDIDATE = /(?=(\b[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{4}\b))/g;
// Only a whole RFC 9562 UUID (version 1-8, variant 8-b) is set aside, and only for the card check.
const UUID = /(?<![0-9a-z])[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(?![0-9a-z])/gi;

const passesLuhn = (candidate) => {
  const digits = [...candidate.replace(/[^0-9]/g, '')].reverse().map(Number);
  const sum = digits.reduce((total, digit, i) => total + (i % 2 ? ((digit * 2) % 10) + Number(digit > 4) : digit), 0);
  return sum % 10 === 0;
};

const hasCardNumber = (text) => [...text.replace(UUID, '#').matchAll(CARD_CANDIDATE)].some(([, found]) => passesLuhn(found));

const { prompt = '' } = JSON.parse(readFileSync(0, 'utf8') || '{}');
const text = String(prompt);
if (SENSITIVE_PATTERNS.some((pattern) => pattern.test(text)) || hasCardNumber(text)) {
  process.stdout.write(
    JSON.stringify({
      decision: 'block',
      reason:
        'Prompt blocked by prompt-gate: it appears to contain a credential or sensitive data (key, token, password, connection string, private key, CPF or card number). Remove it, rotate it if it is real, and refer to it through an environment variable instead.',
    }),
  );
}
