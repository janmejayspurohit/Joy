// Publishes the committed version as a GitHub release, which every Joy then installs.
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { RELEASES } from '../core/releases.ts';
import { run } from './build.mjs';

const read = (command, ...args) => execFileSync(command, args, { encoding: 'utf8' }).trim();
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const tag = `v${version}`;
const notes = RELEASES.find((release) => release.version === version)?.notes.map(({ title, text }) => `- **${title}.** ${text}`).join('\n');

function need(ok, problem) {
  if (ok) return;
  console.error(problem);
  process.exit(1);
}

need(!read('git', 'status', '--porcelain'), 'Commit your changes first.');
await run('git', ['fetch', '-q', '--tags', 'origin']);
need(read('git', 'rev-parse', 'HEAD') === read('git', 'rev-parse', '@{upstream}'), 'Push your commits first.');
need(!read('git', 'tag', '--list', tag), `${tag} is already released. Set a new version in package.json.`);
need(notes, `Say what is new in ${version} in core/releases.ts first.`);
await run('gh', ['auth', 'status']);

process.env.JOY_SIGN_ID ??= 'Joy Signing';
await run('npm', ['test']);
await run('npm', ['run', 'package']);
// Every installed Joy refuses an update from another signer.
need(read('codesign', '-d', '-r-', 'dist/Joy.app').includes('certificate leaf'), 'Joy.app is not signed with a certificate.');
await run('gh', ['release', 'create', tag, 'dist/Joy.dmg', '--target', read('git', 'rev-parse', 'HEAD'), '--title', `Joy ${version}`, '--notes', notes]);
