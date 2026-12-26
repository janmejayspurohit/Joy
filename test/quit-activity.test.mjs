import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readProcesses, terminalJobs } from '../shell/quitActivity.ts';

const daemon = '100 1 ?? S node';
const shell = '200 100 ttys001 Ss+ zsh';
const activity = (...rows) => terminalJobs(readProcesses(rows.join('\n')), 100, 'zsh');

test('idle login shells let Joy quit without a question', () => {
  assert.equal(activity(daemon, shell, '300 100 ?? S lsof'), 'idle');
});

test('a program in a terminal, or a shell replaced by one, counts as running work', () => {
  assert.equal(activity(daemon, shell, '300 200 ttys001 S+ vim'), 'active');
  assert.equal(activity(daemon, '200 100 ttys001 Ss+ claude'), 'active');
});

test('a missing daemon or an unexpected child is reported as unknown', () => {
  assert.equal(activity(shell), 'unknown');
  assert.equal(activity(daemon, shell, '300 100 ?? S helper'), 'unknown');
  assert.equal(readProcesses('not a process row'), undefined);
});
