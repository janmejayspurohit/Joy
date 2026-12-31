// Publishes the committed version as a GitHub release, which every Joy then installs.
import { globSync, readFileSync } from 'node:fs';
import { RELEASES } from '../core/releases.ts';
import { joyVersion, run } from './build.mjs';
import { PACKAGE_STEPS, packageApp } from './package.mjs';
import { good, highlight, link, Problem, showSteps } from './steps.mjs';

const git = (...args) => run('git', args);
const version = await joyVersion();
const tag = `v${version}`;
const notes = RELEASES.find((release) => release.version === version)?.notes;
let released = false;

function need(ok, problem, type) {
  if (!ok) throw new Problem(problem, { type });
}

async function check() {
  need(!await git('status', '--porcelain'), 'Commit your changes first.');
  await git('fetch', '-q', '--tags', 'origin');
  need(await git('rev-parse', 'HEAD') === await git('rev-parse', '@{upstream}'), 'Push your commits first.', 'git push');
  if (await git('tag', '--list', tag)) {
    need(await git('rev-list', '-n1', tag) === await git('rev-parse', 'HEAD'), `${tag} is already released, without your newest commits. Set a new version in package.json.`);
    released = true;
    return '';
  }
  need(notes, `Say what is new in ${version} in core/releases.ts first.`);
  need(await run('gh', ['auth', 'status']).then(() => true, () => false), 'GitHub is not signed in.', 'gh auth login');
  return 'pushed';
}

async function test(show) {
  // Tests made in a loop count as one here, so the number can still grow.
  const expected = globSync('test/**/*.test.mjs').reduce((sum, file) => sum + readFileSync(file, 'utf8').match(/^test\(/gm).length, 0);
  function count(output) {
    const done = output.match(/^✔ /gm)?.length ?? 0;
    const total = Math.max(expected, done);
    show({ detail: `${done} of ${total}`, share: done / total });
  }
  try {
    const output = await run('npm', ['test'], count);
    return `${output.match(/^ℹ pass (\d+)/m)[1]} of ${output.match(/^ℹ tests (\d+)/m)[1]}`;
  } catch (error) {
    const failures = error.output?.indexOf('✖ failing tests:') ?? -1;
    if (failures >= 0) error.output = error.output.slice(failures);
    throw error;
  }
}

async function publish() {
  // Every installed Joy refuses an update from another signer.
  need((await run('codesign', ['-d', '-r-', 'dist/Joy.app'])).includes('certificate leaf'), 'Joy.app is not signed with a certificate.');
  const text = notes.map((note) => `- **${note.title}.** ${note.text}`).join('\n');
  await run('gh', ['release', 'create', tag, 'dist/Joy.dmg', '--target', await git('rev-parse', 'HEAD'), '--title', `Joy ${version}`, '--notes', text]);
  return tag;
}

process.env.JOY_SIGN_ID ??= 'Joy Signing';
await showSteps(`Joy ${version}`, ['Checks', 'Tests', ...PACKAGE_STEPS, 'Publish'], async (step) => {
  await step('Checks', check);
  if (released) return [good(`${tag} is already released!`)];
  await step('Tests', test);
  await packageApp(step);
  await step('Publish', publish);
  const page = `https://github.com/janmejayspurohit/Joy/releases/tag/${tag}`;
  return [`Joy ${version} is out`, link(page), ...notes.map(({ title }) => `${highlight('New')}  ${title}`)];
}, { ifFailed: (step) => (step === 'Publish' ? 'Look at the releases page on GitHub before you try again.' : 'Nothing was published.') });
