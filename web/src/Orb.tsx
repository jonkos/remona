import React from 'react';

type OrbState = 'idle' | 'speaking' | 'thinking' | 'listening' | 'paused';

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

// Warm, liquid orb in the spirit of Cedric's voice orb: a sphere lit from top-left,
// fbm fluid currents, a rim and an audio-reactive pulse. Original shader for Remona.
const FRAG = `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uLevel;
uniform float uState;
uniform vec2 uRes;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = m * p;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float aspect = uRes.x / max(uRes.y, 1.0);
  p.x *= mix(1.0, aspect, 0.0);
  float r = length(p);
  float t = uTime;

  float speaking = step(0.5, uState) * step(uState, 1.5);
  float thinking = step(1.5, uState) * step(uState, 2.5);
  float listening = step(2.5, uState) * step(uState, 3.5);
  float paused = step(3.5, uState);

  float radius = 0.84 + uLevel * 0.055 + 0.012 * sin(t * 2.6);
  float sphere = smoothstep(radius + 0.045, radius - 0.045, r);
  vec2 q = p / max(radius, 0.001);
  float z = sqrt(max(0.0, 1.0 - dot(q, q)));

  float speed = mix(0.25, 0.9, thinking) + speaking * uLevel * 0.9 - paused * 0.2;
  vec2 flow = q * 1.65 + vec2(t * 0.12 * speed, -t * 0.085 * speed);
  float swirl = fbm(flow + fbm(flow * 1.35 + vec2(1.7, 9.2)) * 0.85 + uLevel * 0.25);
  float swirl2 = fbm(flow * 2.15 - vec2(3.1, 4.7) + t * 0.11 * speed + uLevel * 0.4);

  vec3 deep = vec3(0.09, 0.07, 0.30);
  vec3 ember = vec3(0.31, 0.27, 0.90);
  vec3 amber = vec3(0.55, 0.48, 0.98);
  vec3 cream = vec3(0.88, 0.91, 1.0);

  vec3 col = mix(deep, ember, smoothstep(0.12, 0.72, swirl));
  col = mix(col, amber, smoothstep(0.52, 0.95, swirl * swirl + uLevel * 0.26 + z * 0.18));
  col = mix(col, cream, smoothstep(0.86, 1.0, swirl2 * 0.78 + z * 0.48 + uLevel * 0.08));

  // soft light from the top-left
  float light = clamp(0.52 + 0.55 * dot(q, normalize(vec2(-0.55, 0.78))) + z * 0.28, 0.0, 1.6);
  col *= light;

  // bright rim + listening ring
  float rim = smoothstep(radius - 0.07, radius, r) * (1.0 - smoothstep(radius, radius + 0.025, r));
  col += vec3(0.55, 0.65, 1.0) * rim * (0.6 + 0.55 * uLevel + 0.25 * listening);
  float ringR = radius + 0.085 + 0.02 * sin(t * 4.0);
  float ring = smoothstep(0.032, 0.0, abs(r - ringR)) * listening;
  col += vec3(0.62, 0.70, 1.0) * ring * 0.65;

  // paused: desaturated and dim
  float gray = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, vec3(gray) * 0.8, paused * 0.8);
  col *= mix(1.0, 0.62, paused);

  // soft outer aura
  float aura = smoothstep(radius + 0.4, radius, r) * (1.0 - sphere) * (0.22 + 0.42 * uLevel + 0.12 * thinking);
  vec3 glowCol = vec3(0.35, 0.32, 0.95) * 0.55;

  float alpha = clamp(sphere + aura * 0.62 + ring * 0.6, 0.0, 1.0);
  vec3 finalCol = mix(glowCol, col, sphere);
  gl_FragColor = vec4(finalCol * alpha, alpha);
}
`;

const STATE_CODE: Record<OrbState, number> = {
  idle: 0,
  speaking: 1,
  thinking: 2,
  listening: 3,
  paused: 4,
};

export function Orb({
  state,
  size = 'lg',
  levelRef,
}: {
  state: OrbState;
  size?: 'lg' | 'sm';
  levelRef?: React.MutableRefObject<number>;
}) {
  const wrapRef = React.useRef<HTMLDivElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const stateRef = React.useRef(state);
  const levelStateRef = React.useRef(0);
  const [fallback, setFallback] = React.useState(false);

  React.useEffect(() => {
    stateRef.current = state;
  }, [state]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
    }) as WebGLRenderingContext | null;
    if (!gl) {
      setFallback(true);
      return;
    }

    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };
    const vs = compile(gl.VERTEX_SHADER, VERT);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) {
      setFallback(true);
      return;
    }
    const program = gl.createProgram();
    if (!program) {
      setFallback(true);
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      setFallback(true);
      return;
    }
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const pos = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);

    const uTime = gl.getUniformLocation(program, 'uTime');
    const uLevel = gl.getUniformLocation(program, 'uLevel');
    const uState = gl.getUniformLocation(program, 'uState');
    const uRes = gl.getUniformLocation(program, 'uRes');

    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const resize = () => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (ro && wrapRef.current) ro.observe(wrapRef.current);

    let raf = 0;
    let last = 0;
    let time = 0;
    let level = 0;
    const tick = (ts: number) => {
      const dt = last ? Math.min(0.05, (ts - last) / 1000) : 0;
      last = ts;
      const st = stateRef.current;
      const code = STATE_CODE[st] ?? 0;
      time += dt * (st === 'thinking' ? 1.55 : st === 'paused' ? 0.18 : 1.0);

      const t = ts / 1000;
      let target = levelRef?.current ?? 0;
      if (st === 'speaking' && target < 0.02) {
        // Browser speech synthesis has no analyser; keep the voice moving anyway.
        target = Math.max(
          0,
          Math.min(
            1,
            0.45 + 0.35 * Math.sin(t * 7.3) + 0.25 * Math.sin(t * 3.1 + 1) + 0.15 * Math.sin(t * 13.7)
          )
        );
      } else if (st === 'listening') {
        target = 0.2 + 0.14 * Math.sin(t * 4.2);
      } else if (st === 'thinking') {
        target = 0.12 + 0.08 * Math.sin(t * 2.8);
      } else if (st === 'paused') {
        target = 0;
      }
      level += (target - level) * Math.min(1, dt * (target > level ? 14 : 4));
      levelStateRef.current = level;

      resize();
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(uTime, time);
      gl.uniform1f(uLevel, level);
      gl.uniform1f(uState, code);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
      try {
        gl.deleteProgram(program);
        gl.deleteBuffer(buffer);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
      } catch {
        /* ignore */
      }
    };
    // The canvas is created once; state and level are read through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sizeClass = size === 'lg' ? 'od-orb-lg' : 'od-orb-sm';
  if (fallback) {
    return (
      <div className={`od-orb ${sizeClass} ${state}`}>
        <span />
      </div>
    );
  }
  return (
    <div ref={wrapRef} className={`od-orb od-orb-canvas ${sizeClass} ${state}`}>
      <canvas ref={canvasRef} aria-hidden="true" />
    </div>
  );
}
