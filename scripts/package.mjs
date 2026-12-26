// Packages dist/app as dist/Joy.app and dist/Joy.dmg. Set JOY_SIGN_ID to a certificate name to sign with it.
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rename, rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_DIR, buildApp, run } from './build.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(REPO, 'dist');
const image = join(DIST, 'dmg');
const JOY = join(image, 'Joy.app');
const CURRENT = join(DIST, 'Joy.app');
const contents = join(JOY, 'Contents');
const { version } = JSON.parse(await readFile(join(REPO, 'package.json'), 'utf8'));

const PLIST = {
  CFBundleName: 'Joy',
  CFBundleDisplayName: 'Joy',
  CFBundleExecutable: 'Joy',
  CFBundleIdentifier: 'io.github.janmejayspurohit.joy',
  CFBundleIconFile: 'joy.icns',
  CFBundleShortVersionString: version,
  CFBundleVersion: version,
  LSMinimumSystemVersion: '26.0',
  NSMicrophoneUsageDescription: 'Joy uses the microphone for on-device dictation.',
  NSSpeechRecognitionUsageDescription: 'Joy transcribes your dictation on this Mac.',
  NSAppleEventsUsageDescription: 'Joy asks System Events for the key press that keeps you from showing as away. Programs in your terminals may ask too.',
  NSLocationUsageDescription: 'Joy uses your approximate location to show local weather and daylight in the sidebar.',
  NSLocationWhenInUseUsageDescription: 'Joy uses your approximate location to show local weather and daylight in the sidebar.',
};

await buildApp();
await rm(image, { recursive: true, force: true });
await mkdir(image);
await run('/bin/cp', ['-Rc', join(REPO, 'node_modules', 'electron', 'dist', 'Electron.app'), JOY]);
await rename(join(contents, 'MacOS', 'Electron'), join(contents, 'MacOS', 'Joy'));
await rm(join(contents, 'Resources', 'default_app.asar'), { force: true });
await cp(APP_DIR, join(contents, 'Resources', 'app'), { recursive: true });
await cp(join(REPO, 'shell', 'assets', 'joy.icns'), join(contents, 'Resources', 'joy.icns'));
for (const [key, value] of Object.entries(PLIST)) {
  await run('/usr/bin/plutil', ['-replace', key, '-string', value, join(contents, 'Info.plist')]);
}
// --deep skips Resources, and macOS ties the location permission to the helper's own signature.
const sign = (...args) => run('/usr/bin/codesign', ['--force', '--sign', process.env.JOY_SIGN_ID ?? '-', ...args]);
await sign(...['joy-ear', 'joy-locate'].map((name) => join(contents, 'Resources', 'app', 'bin', name)));
await sign('--deep', JOY);
await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', JOY]);

await symlink('/Applications', join(image, 'Applications'));
await run('/usr/bin/hdiutil', ['create', '-quiet', '-ov', '-volname', 'Joy', '-srcfolder', image, '-format', 'UDZO', join(DIST, 'Joy.dmg')]);
// Swapped in only once complete, so a Joy that is running from here keeps working until it restarts.
if (existsSync(CURRENT)) await rename(CURRENT, join(image, 'previous.app'));
await rename(JOY, CURRENT);
await rm(image, { recursive: true, force: true });
