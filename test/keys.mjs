// Prints exactly what the terminal sends. Run it inside a Joy pane; Control+C ends it.
const MODES = {
  alternate: ['\x1b[?1049h', '\x1b[?1049l'],
  mouse: ['\x1b[?1000h\x1b[?1006h', '\x1b[?1006l\x1b[?1000l'],
};
const [on, off] = MODES[process.argv[2]] ?? ['', ''];
const show = (byte) => (byte > 31 && byte < 127 ? String.fromCharCode(byte) : `\\x${byte.toString(16).padStart(2, '0')}`);
process.stdout.write(on);
process.stdin.setRawMode(true);
process.stdin.on('data', (bytes) => {
  if (bytes[0] === 3) { process.stdout.write(off); process.exit(); }
  process.stdout.write(`${[...bytes].map(show).join('')}\n`);
});
