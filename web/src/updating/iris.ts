import { circle, radialLight } from './emblem.ts';

const SIZE = 800;
const VERTEX = 'attribute vec2 corner; varying vec2 at; void main() { at = corner; gl_Position = vec4(corner, 0, 1); }';
// `look` holds the seconds, the download's part, the flash and the turn of the eye.
const FRAGMENT = `precision highp float;
varying vec2 at;
uniform vec4 look;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float cloud(vec2 p) {
  float sum = 0., weight = .5;
  for (int i = 0; i < 5; i++) { sum += weight * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; weight *= .5; }
  return sum;
}
void main() {
  float seconds = look.x, part = look.y, flash = look.z, s = sin(look.w), k = cos(look.w), r = length(at);
  vec2 way = mat2(k, s, -s, k) * at / max(r, .001);
  float fine = cloud(way * 15. + r * vec2(1.1, 1.7)), broad = cloud(way * 5. + r * vec2(.7, .9) + 7.);
  float moving = cloud(way * 2.2 + vec2(r * 3. - seconds * .55, seconds * .22));
  float fibres = smoothstep(.22, .78, fine * .62 + broad * .38);
  vec3 c = mix(vec3(1.05, .13, .08), vec3(.95, .035, .06), smoothstep(.12, .46, r));
  c = mix(c, vec3(.5, 0., .03), smoothstep(.5, .98, r)) * (.52 + .82 * fibres);
  c += vec3(1., .1, .06) * pow(moving, 3.) * (.9 + 1.3 * part) * smoothstep(1., .45, r);
  c += vec3(1., .24, .1) * exp(-pow((r - .31) * 9., 2.)) * (.28 + .35 * part) * (.5 + fibres);
  c += vec3(1., .16, .12) * smoothstep(.25, .95, -at.y * .8 + r * .25) * smoothstep(1., .75, r) * .42;
  c *= (1. - .62 * smoothstep(.55, 1.05, at.y + .12 * r)) * (.62 + .45 * part);
  c += vec3(1., .22, .14) * flash * exp(-r * 1.5) * 1.5;
  float inside = smoothstep(1., .985, r);
  gl_FragColor = vec4((1. - exp(-c * 1.35)) * inside, inside);
}`;

type Look = { seconds: number; part: number; flash: number; turn: number };
export type DrawIris = (c: CanvasRenderingContext2D, x: number, y: number, radius: number, look: Look) => void;

function drawPlainIris(c: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  c.fillStyle = radialLight(c, x, y, 0, radius, [[0, '#ff5a4d'], [0.45, '#e8121f'], [0.82, '#b3040f'], [1, '#5e0007']]);
  circle(c, x, y, radius);
  c.fill();
}

/** The graphics chip paints the fibres. Without one, the iris has the plain colors of the app icon. */
export function prepareIris(): DrawIris {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const gl = canvas.getContext('webgl');
  const program = gl?.createProgram();
  if (!gl || !program) return drawPlainIris;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return drawPlainIris;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return drawPlainIris;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'corner');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const uniform = gl.getUniformLocation(program, 'look');

  return function drawIris(c, x, y, radius, { seconds, part, flash, turn }) {
    if (gl.isContextLost()) { drawPlainIris(c, x, y, radius); return; }
    gl.uniform4f(uniform, seconds, part, flash, -turn);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    c.drawImage(canvas, x - radius, y - radius, radius * 2, radius * 2);
  };
}
