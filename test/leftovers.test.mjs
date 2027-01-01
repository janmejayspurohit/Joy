import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { APP_DIR, buildApp } from '../scripts/build.mjs';

const runs = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (done) => { for (let i = 0; i < 200 && !done(); i += 1) await new Promise((resolve) => { setTimeout(resolve, 50); }); };

// Leaves behind a program that lost its terminal, one in a session of its own, and one that ignores every polite request.
const APP = `#!/bin/bash
cd "$(dirname "$0")"
nohup sleep 300 > /dev/null 2>&1 & echo $! >> pids
perl -e 'use POSIX; fork and exit; POSIX::setsid(); open F, ">>pids"; print F "$$\\n"; close F; exec "sleep", "300"'
perl -e '$SIG{TERM} = $SIG{HUP} = "IGNORE"; exec "sleep", "300"' & echo $! >> pids
sleep 0.3
"$HELPER" $$ &
touch started
sleep 0.5
`;

test('everything started inside an app ends with it, and nothing of an app Joy was started from', async (t) => {
  await buildApp({ web: false });
  const helper = join(APP_DIR, 'bin', 'joy-end');
  const folder = mkdtempSync(join(tmpdir(), 'joy-leftovers-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const contents = join(folder, 'Left.app', 'Contents');
  const inside = join(contents, 'MacOS');
  mkdirSync(inside, { recursive: true });
  writeFileSync(join(contents, 'Info.plist'), '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>left</string><key>CFBundleIdentifier</key><string>test.joy.left</string><key>CFBundlePackageType</key><string>APPL</string><key>LSBackgroundOnly</key><true/></dict></plist>');
  writeFileSync(join(inside, 'left'), APP);
  chmodSync(join(inside, 'left'), 0o755);

  const own = spawn('sleep', ['300'], { stdio: 'ignore' });
  t.after(() => own.kill());
  execFileSync(helper, [String(own.pid)]);
  assert.ok(runs(own.pid));

  execFileSync('/usr/bin/open', ['-n', '-g', '-j', '--env', `HELPER=${helper}`, '-a', join(folder, 'Left.app')]);
  await until(() => existsSync(join(inside, 'started')));
  const pids = readFileSync(join(inside, 'pids'), 'utf8').trim().split('\n').map(Number);
  t.after(() => pids.filter(runs).forEach((pid) => process.kill(pid, 'SIGKILL')));
  assert.deepEqual(pids.map(runs), [true, true, true]);
  await until(() => !pids.some(runs));
  assert.deepEqual(pids.map(runs), [false, false, false]);
  assert.ok(runs(own.pid));
});
