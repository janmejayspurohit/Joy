import type { Box } from './PaneMotion.ts';

const VERTEX = `#version 300 es
layout(location=0) in vec2 corner;
void main() { gl_Position = vec4(corner, 0, 1); }`;

// Three layers of stars that drift and twinkle, over faint dark clouds.
const FRAGMENT = `#version 300 es
precision highp float;
uniform float seconds, scale, height;
out vec4 color;
float hash(vec2 p) {
  p = fract(p * vec2(.1031, .1030) + 7.13);
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x * p.y * 17.);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
float clouds(vec2 p) {
  float sum = 0., share = .5;
  for (int i = 0; i < 5; i++) {
    sum += share * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1;
    share *= .5;
  }
  return sum;
}
void main() {
  vec2 place = vec2(gl_FragCoord.x, height - gl_FragCoord.y) / scale;
  float light = .012 + .035 * clouds(place / 190. + seconds * .015);
  for (int layer = 0; layer < 3; layer++) {
    float near = float(layer), cell = 26. + 20. * near;
    vec2 p = (place + seconds * vec2(2.2 + 2.2 * near, .7 + .6 * near) + near * 71.) / cell;
    vec2 i = floor(p), home = vec2(hash(i + near * 17.), hash(i + near * 17. + 40.));
    vec2 away = (p - i - .5 - (home - .5) * .7 + .1 * sin(seconds * (.25 + .4 * home.yx) + 6.28 * home)) * cell;
    float star = hash(i + 90. + near), radius = .55 + .4 * near;
    float twinkle = .55 + .45 * sin(seconds * (.7 + 2.4 * home.x) + star * 40.);
    light += step(.24, star) * twinkle * (1. - smoothstep(radius - .4, radius + .7, length(away))) * (.42 + .24 * near);
    if (layer == 2 && star > .86) {
      float flash = pow(max(0., sin(seconds * (.5 + .5 * home.y) + star * 90.)), 6.);
      light += flash * .6 * (exp(-abs(away.x) * 1.6 - abs(away.y) * .28) + exp(-abs(away.y) * 1.6 - abs(away.x) * .28));
    }
  }
  light = clamp(light, 0., 1.) + (hash(gl_FragCoord.xy) - .5) / 255.;
  color = vec4(light * vec3(.94, .97, 1.), 1.);
}`;

export type NightSky = { draw: (seconds: number, spot: Box) => void; clear: () => void };

// The sky covers all panes, but only the part inside the spot is drawn. Without a graphics chip the spot stays black.
export function nightSky(canvas: HTMLCanvasElement): NightSky | undefined {
  const gl = canvas.getContext('webgl2', { antialias: false });
  if (!gl) return undefined;
  const program = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return undefined;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return undefined;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.SCISSOR_TEST);
  const uniform = (name: string): WebGLUniformLocation | null => gl.getUniformLocation(program, name);
  const at = { seconds: uniform('seconds'), scale: uniform('scale'), height: uniform('height') };

  return {
    draw(seconds, [x, y, width, height]) {
      const scale = devicePixelRatio;
      const across = Math.round(canvas.clientWidth * scale);
      const down = Math.round(canvas.clientHeight * scale);
      if (canvas.width !== across || canvas.height !== down) Object.assign(canvas, { width: across, height: down });
      gl.viewport(0, 0, across, down);
      gl.scissor(Math.floor(x * scale), Math.floor(down - (y + height) * scale), Math.ceil(width * scale) + 1, Math.ceil(height * scale) + 1);
      gl.uniform1f(at.seconds, seconds);
      gl.uniform1f(at.scale, scale);
      gl.uniform1f(at.height, down);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    // Gives the memory of the picture back until the next drag.
    clear() { Object.assign(canvas, { width: 0, height: 0 }); },
  };
}
