// Shows a script's work as a short list that changes in place. A failed step prints its full message.
import { stripVTControlCharacters } from 'node:util';

const WIDTH = 46;
const LIST = 38;
const NAME = 12;
const TIME = 7;
const NARROWEST = 2 + NAME + TIME + 1;
const SPINNER = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
const live = process.stdout.isTTY && process.stdout.columns >= NARROWEST;
// A full line would wrap, so the last column stays free. A pane can change its width while a step runs.
const room = (most) => (live ? Math.max(0, Math.min(most, process.stdout.columns - 1)) : most);

const paint = (code) => (text) => (live ? `\x1b[${code}m${text}\x1b[0m` : text);
const orange = paint('38;2;255;122;26');
const green = paint('38;2;93;220;124');
const red = paint('38;2;255;90;77');
const blue = paint('38;2;95;184;255');
const dim = paint('38;2;111;119;126');
const faint = paint('38;2;34;39;43');
const thin = paint('38;2;58;65;71');
const bold = paint('1');

const seconds = (from, to = performance.now()) => `${((to - from) / 1000).toFixed(1)}s`;
export const highlight = orange;
export const good = green;
export const link = (url) => (live ? `\x1b]8;;${url}\x1b\\${blue(url.replace('https://', ''))}\x1b]8;;\x1b\\` : url);

/** A failure we know the way out of: what happened, and what to type. */
export class Problem extends Error {
  constructor(message, { type, output } = {}) {
    super(message);
    this.type = type;
    this.output = output;
  }
}

function mark({ state }) {
  if (state === 'running') return orange(SPINNER[Math.floor(performance.now() / 80) % SPINNER.length]);
  return { waiting: dim('·'), done: green('✓'), failed: red('✗') }[state];
}

function row(step) {
  if (step.state === 'waiting') return `${mark(step)} ${dim(step.name)}`;
  const detail = Math.max(0, room(LIST) - 2 - NAME - TIME);
  return `${mark(step)} ${step.name.padEnd(NAME)}${dim(step.detail.slice(0, detail).padEnd(detail) + seconds(step.from, step.to).padStart(TIME))}`;
}

function header(title) {
  const sides = Math.max(0, room(WIDTH) - title.length - 2);
  const left = Math.floor(sides / 2);
  return `${thin('─'.repeat(left))} ${bold(orange(title))} ${thin('─'.repeat(sides - left))}`;
}

function bar(steps) {
  const width = room(WIDTH);
  const filled = Math.round(width * steps.reduce((sum, { share }) => sum + share, 0) / steps.length);
  const color = steps.some(({ state }) => state === 'failed') ? red : orange;
  return color('━'.repeat(filled)) + faint('━'.repeat(width - filled));
}

function explain(error, step, consequence) {
  const lines = [bold(red(error instanceof Problem ? error.message : `${step?.name ?? 'The script'} failed.`))];
  if (consequence) lines.push(consequence);
  if (error.type) lines.push('', dim('Type this, then run it again:'), `  ${bold(error.type)}`);
  // A build error lists its places in the message, and its stack only points into the build tool.
  const output = error.output ?? (error instanceof Problem ? '' : error.errors ? error.message : error.stack);
  if (output) lines.push('', output.trim());
  return lines.join('\n');
}

/** Runs `work(step)`, which calls `step(name, task)` for each name and returns the last lines to print. When it returns early, the steps it did not need leave the list. */
export async function showSteps(title, names, work, { ifFailed = () => '' } = {}) {
  let steps = names.map((name) => ({ name, state: 'waiting', detail: '', share: 0 }));
  const started = performance.now();
  const warnings = [];
  const warn = console.warn;
  let drawn = [];

  function draw() {
    const lines = [header(title), ...steps.map(row), bar(steps)];
    // In a pane that became narrower, a line drawn before can take several rows.
    const rows = drawn.reduce((sum, length) => sum + Math.max(1, Math.ceil(length / process.stdout.columns)), 0);
    process.stdout.write(`${rows ? `\x1b[${rows}A\x1b[J` : ''}${lines.map((line) => `${line}\n`).join('')}`);
    drawn = lines.map((line) => stripVTControlCharacters(line).length);
  }

  async function run(name, task) {
    const current = steps.find((entry) => entry.name === name);
    Object.assign(current, { state: 'running', from: performance.now() });
    try {
      const detail = await task((progress) => Object.assign(current, progress));
      Object.assign(current, { state: 'done', share: 1, detail: detail ?? '' });
    } catch (error) {
      current.state = 'failed';
      throw error;
    } finally {
      current.to = performance.now();
      if (!live) console.log(row(current));
    }
  }

  const running = [];
  function step(name, task) {
    const result = run(name, task);
    running.push(result);
    return result;
  }

  function leave() {
    process.stdout.write('\x1b[?7h\x1b[?25h');
    process.exit(130);
  }

  if (live) {
    // The pane can be narrower than it says for a moment. Lines that are cut instead of wrapped keep the list in its place.
    // npm repeats the command in four lines first.
    const underNpm = process.env.npm_lifecycle_event && process.env.npm_config_loglevel !== 'silent';
    process.stdout.write(`${underNpm ? '\x1b[4A\x1b[J' : ''}\x1b[?25l\x1b[?7l`);
    process.once('SIGINT', leave);
  }
  const timer = live ? setInterval(draw, 80) : undefined;
  // A warning in the middle would break the list, so it waits for the end.
  console.warn = (text) => warnings.push(text);
  let ending;
  try {
    const last = await work(step);
    const needed = steps.filter(({ state }) => state === 'done');
    ending = [needed.length < steps.length ? bold(last[0]) : `${bold(last[0])}  ${dim(seconds(started))}`, ...last.slice(1)].join('\n');
    steps = needed;
  } catch (error) {
    process.exitCode = 1;
    // Steps that run side by side finish before the list is drawn for the last time.
    await Promise.allSettled(running);
    const failed = steps.find(({ state }) => state === 'failed');
    ending = explain(error, failed, ifFailed(failed?.name));
  } finally {
    console.warn = warn;
    clearInterval(timer);
    process.off('SIGINT', leave);
  }
  if (live) {
    draw();
    process.stdout.write('\x1b[?7h');
  }
  console.log([...warnings, ending, live ? `\x1b[?7l${thin('─'.repeat(room(WIDTH)))}\x1b[?7h` : ''].join('\n') + (live ? '\x1b[?25h' : ''));
}
