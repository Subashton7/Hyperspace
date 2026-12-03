'use strict';
// Shader effects (WebGL) + the Effects tab (effect chain per clip / per layer).
// Every effect shares ONE WebGL canvas: upload src -> draw a full-screen triangle -> return that canvas.
(() => {
  const glc = document.createElement('canvas');
  const gl = glc.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: false });
  if (!gl) { console.warn('fx: WebGL not available, effects disabled'); VJ.registerTab('fx', 'Effects', b => { b.appendChild(VJ.el('div', 'empty', 'WebGL is not available on this machine, so shader effects are off.')); }); return; }

  /* ------------------------------------------------------------ GL plumbing */
  const VERT = 'attribute vec2 a; varying vec2 v; void main(){ gl_Position = vec4(a, 0.0, 1.0); v = a * 0.5 + 0.5; }';
  const HEAD = `precision highp float;
varying vec2 v; uniform sampler2D u_tex;
uniform vec2 u_res; uniform float u_time, u_pulse, u_bass, u_seed, u_count, u_phase;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 rot(vec2 p, float a){ float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
vec3 rgb2hsv(vec3 c){ vec4 K = vec4(0.0, -1.0/3.0, 2.0/3.0, -1.0); vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g)); vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r)); float d = q.x - min(q.w, q.y); float e = 1.0e-10; return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x); }
vec3 hsv2rgb(vec3 c){ vec4 K = vec4(1.0, 2.0/3.0, 1.0/3.0, 3.0); vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www); return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y); }
vec3 unpm(vec4 c){ return c.a > 0.001 ? c.rgb / c.a : c.rgb; }
float aspect(){ return u_res.x / u_res.y; }
`;
  let buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const progs = new Map();
  function compile(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error('fx shader error', gl.getShaderInfoLog(s)); return null; } return s; }
  function program(id, frag) {
    let p = progs.get(id); if (p) return p;
    const vs = compile(gl.VERTEX_SHADER, VERT), fs = compile(gl.FRAGMENT_SHADER, HEAD + frag);
    if (!vs || !fs) { progs.set(id, { bad: true }); return progs.get(id); }
    const pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.bindAttribLocation(pr, 0, 'a'); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { console.error('fx link error', gl.getProgramInfoLog(pr)); p = { bad: true }; }
    else p = { pr, loc: new Map() };
    progs.set(id, p); return p;
  }
  function U(p, name) { let l = p.loc.get(name); if (l === undefined) { l = gl.getUniformLocation(p.pr, name); p.loc.set(name, l); } return l; }
  function newTex() { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; }
  let texIn = newTex();
  let W0 = 0, H0 = 0;
  function upload(src, W, H) {
    if (glc.width !== W || glc.height !== H) { glc.width = W; glc.height = H; }
    gl.viewport(0, 0, W, H);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texIn);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  }
  function setGlobals(p, W, H, now) {
    const u = (n, ...v) => { const l = U(p, n); if (l == null) return; if (v.length === 2) gl.uniform2f(l, v[0], v[1]); else gl.uniform1f(l, v[0]); };
    u('u_res', W, H); u('u_time', (now / 1000) % 3600); u('u_pulse', VJ.beat.pulse); u('u_bass', VJ.audio.bass || 0);
    u('u_seed', VJ.beat.count % 997); u('u_count', VJ.beat.count); u('u_phase', VJ.beat.phase);
    const t = U(p, 'u_tex'); if (t != null) gl.uniform1i(t, 0);
  }
  function setParams(p, fx, vals) { (fx.params || []).forEach(q => { const l = U(p, 'u_' + q.key); if (l != null) gl.uniform1f(l, +vals[q.key]); }); }
  function draw() { gl.enableVertexAttribArray(0); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 3); }

  /* ------------------------------------------------------------ effects */
  const BEAT = { key: 'beat', label: 'Beat kick', min: 0, max: 1, step: 0.01, def: 0 };
  const BASS = { key: 'bassk', label: 'Bass kick', min: 0, max: 1, step: 0.01, def: 0 };
  const K = 'float k = 1.0 + u_beat * u_pulse * 3.0 + u_bassk * u_bass * 3.0;\n';
  const FX = {
    rgbsplit: {
      label: 'RGB split', params: [{ key: 'amount', label: 'Amount', min: 0, max: 0.1, step: 0.001, def: 0.01 }, { key: 'angle', label: 'Angle', min: 0, max: 360, step: 1, def: 0 }, BEAT, BASS],
      frag: `uniform float u_amount, u_angle, u_beat, u_bassk; void main(){ ${K} float a = u_amount * k; float an = radians(u_angle);
        vec2 d = vec2(cos(an), sin(an)) * a * vec2(1.0 / aspect(), 1.0);
        vec4 r = texture2D(u_tex, v + d), g = texture2D(u_tex, v), b = texture2D(u_tex, v - d);
        gl_FragColor = vec4(r.r, g.g, b.b, max(max(r.a, g.a), b.a)); }`
    },
    glitch: {
      label: 'Glitch', params: [{ key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.01, def: 0.4 }, { key: 'blocks', label: 'Block rows', min: 4, max: 60, step: 1, def: 20 }, { key: 'rate', label: 'Flicker speed', min: 1, max: 30, step: 1, def: 12 }, BEAT, BASS],
      frag: `uniform float u_amount, u_blocks, u_rate, u_beat, u_bassk; void main(){ ${K}
        float seed = floor(u_time * u_rate) + u_seed * 7.0; float am = clamp(u_amount * k, 0.0, 1.5);
        vec2 uv = v; float row = floor(uv.y * u_blocks); float rnd = hash(vec2(row, seed));
        float on = step(1.0 - am * 0.6, rnd);
        uv.x += on * (hash(vec2(row, seed + 3.0)) - 0.5) * am * 0.5;
        float ty = hash(vec2(seed, 1.0)); float tear = smoothstep(0.0, 0.02, 0.04 - abs(uv.y - ty));
        uv.x += tear * am * 0.2 * (hash(vec2(seed, 2.0)) - 0.5);
        float sp = (on + tear) * am * 0.03;
        vec4 r = texture2D(u_tex, uv + vec2(sp, 0.0)), g = texture2D(u_tex, uv), b = texture2D(u_tex, uv - vec2(sp, 0.0));
        gl_FragColor = vec4(r.r, g.g, b.b, max(max(r.a, g.a), b.a)); }`
    },
    kaleido: {
      label: 'Kaleidoscope', params: [{ key: 'seg', label: 'Segments', min: 2, max: 16, step: 1, def: 6 }, { key: 'rot', label: 'Rotation', min: 0, max: 360, step: 1, def: 0 }, { key: 'zoom', label: 'Zoom', min: 0.3, max: 3, step: 0.01, def: 1 }, { key: 'spin', label: 'Auto-spin (deg/s)', min: -180, max: 180, step: 1, def: 10 }, BEAT, BASS],
      frag: `uniform float u_seg, u_rot, u_zoom, u_spin, u_beat, u_bassk; void main(){ ${K}
        float asp = aspect(); vec2 p = (v - 0.5) * vec2(asp, 1.0); p /= u_zoom * (1.0 + (k - 1.0) * 0.15);
        float an = radians(u_rot) + radians(u_spin) * u_time;
        p = rot(p, -an); float r = length(p); float a = atan(p.y, p.x); float seg = 6.2831853 / floor(u_seg + 0.5);
        a = mod(a, seg); a = abs(a - seg * 0.5); vec2 q = vec2(cos(a), sin(a)) * r; q = rot(q, an) / vec2(asp, 1.0) + 0.5;
        q = 1.0 - abs(mod(q, 2.0) - 1.0); gl_FragColor = texture2D(u_tex, q); }`
    },
    mirror: {
      label: 'Mirror', params: [{ key: 'mode', label: 'Mode (0 horiz, 1 vert, 2 quad)', min: 0, max: 2, step: 1, def: 0 }, { key: 'flip', label: 'Flip side', min: 0, max: 1, step: 1, def: 0 }],
      frag: `uniform float u_mode, u_flip; void main(){ vec2 uv = v; float m = floor(u_mode + 0.5); float f = u_flip;
        if (m < 0.5 || m > 1.5) uv.x = (f < 0.5) ? (uv.x < 0.5 ? uv.x : 1.0 - uv.x) : (uv.x > 0.5 ? uv.x : 1.0 - uv.x);
        if (m > 0.5) uv.y = (f < 0.5) ? (uv.y < 0.5 ? uv.y : 1.0 - uv.y) : (uv.y > 0.5 ? uv.y : 1.0 - uv.y);
        gl_FragColor = texture2D(u_tex, uv); }`
    },
    pixelate: {
      label: 'Pixelate', params: [{ key: 'size', label: 'Block size', min: 1, max: 100, step: 1, def: 16 }, BEAT, BASS],
      frag: `uniform float u_size, u_beat, u_bassk; void main(){ ${K} float s = max(1.0, u_size * (1.0 + (k - 1.0) * 0.7));
        vec2 cell = vec2(s) / u_res; vec2 uv = (floor(v / cell) + 0.5) * cell; gl_FragColor = texture2D(u_tex, uv); }`
    },
    zoomshake: {
      label: 'Zoom pulse / shake', params: [{ key: 'zoom', label: 'Zoom pulse', min: 0, max: 1, step: 0.01, def: 0.15 }, { key: 'shake', label: 'Shake', min: 0, max: 0.05, step: 0.001, def: 0.01 }, { key: 'beat', label: 'Follows beat', min: 0, max: 1, step: 0.01, def: 1 }, BASS],
      frag: `uniform float u_zoom, u_shake, u_beat, u_bassk; void main(){
        float e = clamp(u_pulse * u_beat + u_bass * u_bassk, 0.0, 1.5); float z = 1.0 + u_zoom * e;
        vec2 uv = (v - 0.5) / z + 0.5; float sd = floor(u_time * 30.0);
        uv += (vec2(hash(vec2(sd, 1.0)), hash(vec2(sd, 2.0))) - 0.5) * u_shake * 2.0 * e;
        gl_FragColor = texture2D(u_tex, uv); }`
    },
    colorize: {
      label: 'Hue cycle / colorize', params: [{ key: 'speed', label: 'Hue cycle (deg/s)', min: -360, max: 360, step: 1, def: 40 }, { key: 'shift', label: 'Hue shift', min: 0, max: 360, step: 1, def: 0 }, { key: 'sat', label: 'Saturation', min: 0, max: 3, step: 0.01, def: 1 }, { key: 'tint', label: 'Tint amount', min: 0, max: 1, step: 0.01, def: 0 }, { key: 'tinthue', label: 'Tint colour', min: 0, max: 360, step: 1, def: 180 }, BEAT, BASS],
      frag: `uniform float u_speed, u_shift, u_sat, u_tint, u_tinthue, u_beat, u_bassk; void main(){ ${K}
        vec4 c = texture2D(u_tex, v); vec3 h = rgb2hsv(unpm(c));
        h.x = fract(h.x + (u_shift + u_speed * u_time) / 360.0 + (k - 1.0) * 0.1); h.y = clamp(h.y * u_sat, 0.0, 1.0);
        vec3 o = hsv2rgb(h); float lum = dot(o, vec3(0.299, 0.587, 0.114)); vec3 t = hsv2rgb(vec3(u_tinthue / 360.0, 1.0, 1.0));
        o = mix(o, t * lum * 1.6, u_tint); gl_FragColor = vec4(o * c.a, c.a); }`
    },
    vignette: {
      label: 'Vignette', params: [{ key: 'amount', label: 'Darkness', min: 0, max: 1, step: 0.01, def: 0.7 }, { key: 'size', label: 'Size', min: 0.1, max: 1.2, step: 0.01, def: 0.55 }, { key: 'soft', label: 'Softness', min: 0.05, max: 1, step: 0.01, def: 0.5 }, BEAT],
      frag: `uniform float u_amount, u_size, u_soft, u_beat; void main(){ vec4 c = texture2D(u_tex, v);
        float d = length((v - 0.5) * vec2(aspect(), 1.0)); float a = u_amount * (1.0 - u_beat * u_pulse * 0.6);
        float m = 1.0 - a * smoothstep(u_size, u_size + u_soft, d); gl_FragColor = vec4(c.rgb * m, c.a); }`
    },
    strobe: {
      label: 'Strobe / flash', params: [{ key: 'rate', label: 'Every (beats)', min: 0.25, max: 8, step: 0.25, def: 1 }, { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.01, def: 0.7 }, { key: 'decay', label: 'Snap (fast decay)', min: 1, max: 30, step: 1, def: 8 }, { key: 'mode', label: 'Mode (0 white, 1 black)', min: 0, max: 1, step: 1, def: 0 }],
      frag: `uniform float u_rate, u_amount, u_decay, u_mode; void main(){ vec4 c = texture2D(u_tex, v);
        float t = (u_count + u_phase) / u_rate; float fl = exp(-fract(t) * u_decay) * u_amount;
        vec3 o = (u_mode < 0.5) ? c.rgb + vec3(fl) * c.a : c.rgb * (1.0 - fl);
        gl_FragColor = vec4(min(o, vec3(c.a > 0.0 ? 1.0 : 0.0)), c.a); }`
    },
    edgeglow: {
      label: 'Edge glow', params: [{ key: 'strength', label: 'Strength', min: 0, max: 6, step: 0.05, def: 2 }, { key: 'thick', label: 'Thickness', min: 0.5, max: 4, step: 0.1, def: 1.2 }, { key: 'mix', label: 'Dim original', min: 0, max: 1, step: 0.01, def: 0.4 }, { key: 'hue', label: 'Glow colour', min: 0, max: 360, step: 1, def: 170 }, { key: 'cycle', label: 'Colour cycle (deg/s)', min: 0, max: 180, step: 1, def: 30 }, BEAT],
      frag: `uniform float u_strength, u_thick, u_mix, u_hue, u_cycle, u_beat; float L(vec2 uv){ vec4 c = texture2D(u_tex, uv); return dot(c.rgb, vec3(0.299, 0.587, 0.114)) + c.a * 0.15; }
        void main(){ vec2 t = u_thick / u_res; vec4 c = texture2D(u_tex, v);
          float tl = L(v + vec2(-t.x, t.y)), tc = L(v + vec2(0.0, t.y)), tr = L(v + t), ml = L(v + vec2(-t.x, 0.0)), mr = L(v + vec2(t.x, 0.0)), bl = L(v - t), bc = L(v - vec2(0.0, t.y)), br = L(v + vec2(t.x, -t.y));
          float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br, gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
          float e = clamp(length(vec2(gx, gy)) * u_strength * (1.0 + u_beat * u_pulse * 2.0), 0.0, 1.0);
          vec3 col = hsv2rgb(vec3(fract((u_hue + u_cycle * u_time) / 360.0), 0.85, 1.0));
          gl_FragColor = vec4(c.rgb * (1.0 - u_mix * 0.7) + col * e, max(c.a, e)); }`
    },
    wave: {
      label: 'Wave distort', params: [{ key: 'amp', label: 'Amplitude', min: 0, max: 0.2, step: 0.001, def: 0.03 }, { key: 'freq', label: 'Frequency', min: 0.5, max: 20, step: 0.1, def: 4 }, { key: 'speed', label: 'Speed', min: -10, max: 10, step: 0.1, def: 2 }, { key: 'axis', label: 'Axis (0 x, 1 y, 2 both)', min: 0, max: 2, step: 1, def: 2 }, BEAT, BASS],
      frag: `uniform float u_amp, u_freq, u_speed, u_axis, u_beat, u_bassk; void main(){ ${K} vec2 uv = v; float a = u_amp * k; float ax = floor(u_axis + 0.5);
        if (ax != 1.0) uv.x += sin(v.y * u_freq * 6.2831853 + u_time * u_speed) * a;
        if (ax != 0.0) uv.y += sin(v.x * u_freq * 6.2831853 + u_time * u_speed * 1.3) * a;
        gl_FragColor = texture2D(u_tex, uv); }`
    },
    posterize: {
      label: 'Posterize / threshold', params: [{ key: 'levels', label: 'Levels', min: 2, max: 16, step: 1, def: 5 }, { key: 'mode', label: 'Mode (0 posterize, 1 threshold)', min: 0, max: 1, step: 1, def: 0 }, { key: 'thr', label: 'Threshold', min: 0, max: 1, step: 0.01, def: 0.5 }, BEAT],
      frag: `uniform float u_levels, u_mode, u_thr, u_beat; void main(){ vec4 c = texture2D(u_tex, v); vec3 rgb = unpm(c); vec3 o;
        if (u_mode < 0.5) { float n = floor(u_levels + 0.5); o = floor(rgb * n) / (n - 1.0); }
        else { float lum = dot(rgb, vec3(0.299, 0.587, 0.114)); o = vec3(step(u_thr - u_beat * u_pulse * 0.3, lum)); }
        gl_FragColor = vec4(min(o, 1.0) * c.a, c.a); }`
    }
  };

  /* ------------------------------------------------------------ camera / CapCut-style filters (added by CAMFX) */
  const P = (key, label, min, max, step, def) => ({ key, label, min, max, step, def });
  const LUM = 'float L(vec2 uv){ vec4 c = texture2D(u_tex, uv); return dot(unpm(c), vec3(0.299, 0.587, 0.114)); }\n';
  const SOBEL = 'float sobel(vec2 uv, vec2 t){ float tl = L(uv + vec2(-t.x, t.y)), tc = L(uv + vec2(0.0, t.y)), tr = L(uv + t), ml = L(uv + vec2(-t.x, 0.0)), mr = L(uv + vec2(t.x, 0.0)), bl = L(uv - t), bc = L(uv - vec2(0.0, t.y)), br = L(uv + vec2(t.x, -t.y));\n' +
    '  float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br, gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br; return length(vec2(gx, gy)); }\n';
  const PAL = 'vec3 pal(float i){ i = mod(i, 4.0); if (i < 1.0) return vec3(0.0, 0.9, 1.0); if (i < 2.0) return vec3(1.0, 0.2, 0.65); if (i < 3.0) return vec3(0.7, 0.3, 1.0); return vec3(0.2, 1.0, 0.4); }\n';
  const LV = 'vec3(0.299, 0.587, 0.114)';
  Object.assign(FX, {
    neonoutline: {
      label: 'Neon outline', params: [P('strength', 'Line strength', 0, 8, 0.05, 2.5), P('thick', 'Thickness', 0.5, 5, 0.1, 1.3), P('hue', 'Colour (hue)', 0, 360, 1, 180), P('glow', 'Glow', 0, 3, 0.05, 1), P('dark', 'Darken picture', 0, 1, 0.01, 0.75), P('strobe', 'Strobe on beat', 0, 1, 0.01, 0.4), BEAT],
      frag: `uniform float u_strength, u_thick, u_hue, u_glow, u_dark, u_strobe, u_beat; ${LUM}${SOBEL}
        void main(){ vec4 c = texture2D(u_tex, v); vec2 t = u_thick / u_res;
          float e1 = sobel(v, t), e2 = sobel(v, t * 3.0) * 0.6;
          float fl = 1.0 + u_strobe * 3.0 * exp(-u_phase * 5.0) + u_beat * u_pulse * 1.5;
          float e = clamp((e1 + e2 * u_glow) * u_strength * 0.5 * fl, 0.0, 1.6);
          vec3 col = hsv2rgb(vec3(fract(u_hue / 360.0), 0.9, 1.0));
          vec3 base = unpm(c) * (1.0 - u_dark);
          vec3 o = base + col * e + vec3(1.0) * max(e - 1.0, 0.0) * 0.4;
          gl_FragColor = vec4(min(o, vec3(1.0)) * max(c.a, 0.0) + col * e * (1.0 - c.a), max(c.a, clamp(e, 0.0, 1.0))); }`
    },
    neonstrobe: {
      label: 'Neon strobe (colour per beat)', params: [P('strength', 'Line strength', 0, 8, 0.05, 2.5), P('thick', 'Thickness', 0.5, 5, 0.1, 1.3), P('glow', 'Glow', 0, 3, 0.05, 1.2), P('dark', 'Darken picture', 0, 1, 0.01, 0.8), P('every', 'Change colour every (beats)', 1, 8, 1, 1), P('flash', 'Flash', 0, 1, 0.01, 0.6)],
      frag: `uniform float u_strength, u_thick, u_glow, u_dark, u_every, u_flash; ${LUM}${SOBEL}${PAL}
        void main(){ vec4 c = texture2D(u_tex, v); vec2 t = u_thick / u_res;
          float e = (sobel(v, t) + sobel(v, t * 3.0) * 0.6 * u_glow) * u_strength * 0.5;
          float idx = floor(u_count / max(1.0, u_every)); float fl = 1.0 + u_flash * 3.0 * exp(-u_phase * 5.0);
          vec3 col = pal(idx), col2 = pal(idx + 1.0); float m = clamp(e, 0.0, 1.0);
          vec3 o = unpm(c) * (1.0 - u_dark) + mix(col, col2, smoothstep(0.3, 1.2, e)) * e * fl;
          gl_FragColor = vec4(min(o, vec3(1.0)) * c.a, max(c.a, m)); }`
    },
    cartoon: {
      label: 'Cartoon / comic', params: [P('levels', 'Colour steps', 2, 12, 1, 5), P('ink', 'Ink lines', 0, 1, 0.01, 0.9), P('edge', 'Line threshold', 0, 1, 0.01, 0.25), P('sat', 'Saturation', 0.5, 2.5, 0.05, 1.4)],
      frag: `uniform float u_levels, u_ink, u_edge, u_sat; ${LUM}${SOBEL}
        void main(){ vec4 c = texture2D(u_tex, v); vec3 h = rgb2hsv(unpm(c)); float n = max(2.0, floor(u_levels + 0.5));
          h.z = floor(h.z * n + 0.5) / n; h.y = clamp(h.y * u_sat, 0.0, 1.0); vec3 o = hsv2rgb(h);
          float e = smoothstep(u_edge, u_edge + 0.25, sobel(v, 1.3 / u_res)); o = mix(o, vec3(0.0), e * u_ink);
          gl_FragColor = vec4(o * c.a, c.a); }`
    },
    sketch: {
      label: 'Sketch / pencil', params: [P('strength', 'Line strength', 0, 8, 0.05, 3), P('mode', 'Paper (0 white, 1 blackboard)', 0, 1, 1, 0), P('hue', 'Chalk colour', 0, 360, 1, 190), P('grain', 'Paper grain', 0, 1, 0.01, 0.4)],
      frag: `uniform float u_strength, u_mode, u_hue, u_grain; ${LUM}${SOBEL}
        void main(){ vec4 c = texture2D(u_tex, v); float line = clamp(sobel(v, 1.1 / u_res) * u_strength * 0.6, 0.0, 1.0);
          float gr = (hash(v * u_res) - 0.5) * u_grain * 0.25; vec3 o;
          if (u_mode < 0.5) o = vec3(1.0 - line) * (0.96 + gr); else o = hsv2rgb(vec3(fract(u_hue / 360.0), 0.35, 1.0)) * line + vec3(gr * 0.3);
          gl_FragColor = vec4(clamp(o, 0.0, 1.0) * c.a, c.a); }`
    },
    thermal: {
      label: 'Thermal camera', params: [P('contrast', 'Contrast', 0.3, 3, 0.05, 1.4), P('shift', 'Heat shift', -0.5, 0.5, 0.01, 0), P('blur', 'Soften', 0, 4, 0.1, 1.2), BEAT],
      frag: `uniform float u_contrast, u_shift, u_blur, u_beat;
        vec3 heat(float t){ t = clamp(t, 0.0, 1.0); vec3 a = vec3(0.0, 0.0, 0.15), b = vec3(0.4, 0.0, 0.7), c = vec3(0.95, 0.1, 0.1), d = vec3(1.0, 0.85, 0.1), e = vec3(1.0, 1.0, 0.9);
          if (t < 0.25) return mix(a, b, t / 0.25); if (t < 0.5) return mix(b, c, (t - 0.25) / 0.25); if (t < 0.75) return mix(c, d, (t - 0.5) / 0.25); return mix(d, e, (t - 0.75) / 0.25); }
        void main(){ vec2 t = u_blur / u_res; vec4 c = texture2D(u_tex, v);
          vec3 s = (unpm(c) * 2.0 + unpm(texture2D(u_tex, v + vec2(t.x, 0.0))) + unpm(texture2D(u_tex, v - vec2(t.x, 0.0))) + unpm(texture2D(u_tex, v + vec2(0.0, t.y))) + unpm(texture2D(u_tex, v - vec2(0.0, t.y)))) / 6.0;
          float l = dot(s, ${LV}); float tt = (l - 0.5) * u_contrast + 0.5 + u_shift + u_beat * u_pulse * 0.2;
          gl_FragColor = vec4(heat(tt) * c.a, c.a); }`
    },
    duotone: {
      label: 'Duotone', params: [P('hueA', 'Shadow colour', 0, 360, 1, 270), P('hueB', 'Highlight colour', 0, 360, 1, 175), P('sat', 'Saturation', 0, 1, 0.01, 0.9), P('contrast', 'Contrast', 0.3, 3, 0.05, 1.3), BEAT],
      frag: `uniform float u_hueA, u_hueB, u_sat, u_contrast, u_beat; void main(){ vec4 c = texture2D(u_tex, v); float l = dot(unpm(c), ${LV});
          l = clamp((l - 0.5) * u_contrast + 0.5 + u_beat * u_pulse * 0.15, 0.0, 1.0);
          vec3 a = hsv2rgb(vec3(fract(u_hueA / 360.0), u_sat, 0.22)), b = hsv2rgb(vec3(fract(u_hueB / 360.0), u_sat * 0.8, 1.0));
          gl_FragColor = vec4(mix(a, b, l) * c.a, c.a); }`
    },
    vhs: {
      label: 'VHS tape', params: [P('amount', 'Tracking wobble', 0, 2, 0.01, 1), P('bleed', 'Colour bleed', 0, 3, 0.05, 1.2), P('scan', 'Scanlines', 0, 1, 0.01, 0.5), P('noise', 'Noise', 0, 0.5, 0.01, 0.12), BEAT],
      frag: `uniform float u_amount, u_bleed, u_scan, u_noise, u_beat; void main(){ vec2 uv = v; float band = floor(uv.y * 14.0); float tr = hash(vec2(floor(u_time * 8.0), band));
          float k = 1.0 + u_beat * u_pulse * 2.5;
          uv.x += step(0.9, tr) * (hash(vec2(floor(u_time * 30.0), band)) - 0.5) * 0.06 * u_amount * k + sin(uv.y * 40.0 + u_time * 3.0) * 0.0015 * u_amount;
          float b = u_bleed * 0.006; vec4 r = texture2D(u_tex, uv + vec2(b, 0.0)), g = texture2D(u_tex, uv), bl = texture2D(u_tex, uv - vec2(b, 0.0));
          vec3 o = vec3(r.r, g.g, bl.b); float scan = 0.5 + 0.5 * sin(uv.y * u_res.y * 3.14159);
          o *= 1.0 - u_scan * (1.0 - scan) * 0.6; o += (hash(uv * u_res + u_time) - 0.5) * u_noise; o *= vec3(1.04, 0.98, 1.08);
          gl_FragColor = vec4(clamp(o, 0.0, 1.0) * g.a, g.a); }`
    },
    nightvision: {
      label: 'Night vision', params: [P('gain', 'Gain', 0.5, 4, 0.05, 1.8), P('noise', 'Grain', 0, 0.6, 0.01, 0.22), P('scan', 'Scanlines', 0, 1, 0.01, 0.4), P('hue', 'Tint (hue)', 60, 200, 1, 115)],
      frag: `uniform float u_gain, u_noise, u_scan, u_hue; void main(){ vec4 c = texture2D(u_tex, v); float l = dot(unpm(c), ${LV}) * u_gain;
          l += (hash(v * u_res + u_time) - 0.5) * u_noise; l *= 0.85 + 0.15 * sin(v.y * u_res.y * 3.14159) * u_scan + (1.0 - u_scan) * 0.15;
          float vg = 1.0 - 0.7 * smoothstep(0.45, 0.95, length((v - 0.5) * vec2(aspect(), 1.0)));
          vec3 col = hsv2rgb(vec3(fract(u_hue / 360.0), 0.85, 1.0)); gl_FragColor = vec4(clamp(col * l * vg, 0.0, 1.0) * c.a, c.a); }`
    },
    halftone: {
      label: 'Halftone / pop-art dots', params: [P('size', 'Dot size', 4, 40, 1, 12), P('angle', 'Angle', 0, 90, 1, 30), P('contrast', 'Dot contrast', 0.5, 3, 0.05, 1.4), P('paper', 'Paper brightness', 0, 1, 0.01, 0.08), BEAT],
      frag: `uniform float u_size, u_angle, u_contrast, u_paper, u_beat; void main(){ float sz = u_size * (1.0 + u_beat * u_pulse * 0.4); float an = radians(u_angle);
          vec2 q = rot(v * u_res, an) / sz; vec2 cell = floor(q) + 0.5; vec2 f = q - cell; vec2 cuv = rot(cell * sz, -an) / u_res;
          vec4 sc = texture2D(u_tex, clamp(cuv, 0.0, 1.0)); vec3 s = unpm(sc); float l = clamp(dot(s, ${LV}) * u_contrast, 0.0, 1.2);
          float r = sqrt(l) * 0.72; float m = smoothstep(r, r - 0.18, length(f));
          vec3 hsvc = rgb2hsv(s); hsvc.y = min(1.0, hsvc.y * 1.3 + 0.1); hsvc.z = 1.0; vec3 ink = hsv2rgb(hsvc);
          gl_FragColor = vec4(mix(vec3(u_paper), ink, m) * sc.a, sc.a); }`
    },
    bloom: {
      label: 'Glow / bloom', params: [P('thr', 'Threshold', 0, 1, 0.01, 0.55), P('radius', 'Radius (px)', 2, 60, 1, 18), P('intensity', 'Intensity', 0, 4, 0.05, 1.4), BEAT, BASS],
      frag: `uniform float u_thr, u_radius, u_intensity, u_beat, u_bassk; void main(){ ${K} vec4 c = texture2D(u_tex, v); vec3 acc = vec3(0.0);
          for (int i = 0; i < 12; i++) { float a = float(i) * 2.399963; float r = sqrt((float(i) + 0.5) / 12.0); vec2 o = vec2(cos(a), sin(a)) * r * u_radius / u_res;
            vec3 s = unpm(texture2D(u_tex, v + o)); acc += s * smoothstep(u_thr, u_thr + 0.25, dot(s, ${LV})); vec3 s2 = unpm(texture2D(u_tex, v + o * 2.6)); acc += s2 * smoothstep(u_thr, u_thr + 0.25, dot(s2, ${LV})) * 0.6; }
          acc /= 12.0; vec3 o = unpm(c) + acc * u_intensity * (0.6 + (k - 1.0) * 0.5); gl_FragColor = vec4(min(o, vec3(1.0)) * c.a, c.a); }`
    },
    solarize: {
      label: 'Solarize', params: [P('thr', 'Threshold', 0, 1, 0.01, 0.5), P('mix', 'Amount', 0, 1, 0.01, 1), P('cycle', 'Hue cycle (deg/s)', -180, 180, 1, 0), BEAT],
      frag: `uniform float u_thr, u_mix, u_cycle, u_beat; void main(){ vec4 c = texture2D(u_tex, v); vec3 s = unpm(c); float th = u_thr - u_beat * u_pulse * 0.25;
          vec3 o = mix(s, 1.0 - s, step(vec3(th), s) * u_mix); vec3 h = rgb2hsv(o); h.x = fract(h.x + u_cycle * u_time / 360.0); o = hsv2rgb(h);
          gl_FragColor = vec4(o * c.a, c.a); }`
    },
    colorstrobe: {
      label: 'Colour-shift strobe', params: [P('rate', 'Every (beats)', 0.25, 8, 0.25, 1), P('amount', 'Amount', 0, 1, 0.01, 0.8), P('decay', 'Decay', 1, 12, 0.5, 4), P('hue', 'Start hue', 0, 360, 1, 0)],
      frag: `uniform float u_rate, u_amount, u_decay, u_hue; void main(){ vec4 c = texture2D(u_tex, v); vec3 s = unpm(c); float t = (u_count + u_phase) / u_rate;
          float fl = exp(-fract(t) * u_decay) * u_amount; vec3 col = hsv2rgb(vec3(fract(floor(t) * 0.17 + u_hue / 360.0), 0.9, 1.0));
          float l = dot(s, ${LV}); vec3 o = mix(s, col * (0.35 + l * 1.1), fl); gl_FragColor = vec4(min(o, vec3(1.0)) * c.a, c.a); }`
    },
    silhouette: {
      label: 'Silhouette + glow', params: [P('thr', 'Cut-off', 0, 1, 0.01, 0.4), P('hue', 'Glow colour', 0, 360, 1, 300), P('glow', 'Glow size', 1, 40, 1, 14), P('fill', 'Show inside', 0, 1, 0.01, 0), P('invert', 'Invert (1 = bright subject)', 0, 1, 1, 0), BEAT],
      frag: `uniform float u_thr, u_hue, u_glow, u_fill, u_invert, u_beat; ${LUM}
        float mk(vec2 uv){ float s = smoothstep(u_thr - 0.05, u_thr + 0.05, L(uv)); return u_invert > 0.5 ? s : 1.0 - s; }
        void main(){ vec4 c = texture2D(u_tex, v); float m = mk(v); float bl = 0.0;
          for (int i = 0; i < 12; i++) { float a = float(i) * 2.399963; float r = sqrt((float(i) + 0.5) / 12.0); bl += mk(v + vec2(cos(a), sin(a)) * r * u_glow / u_res); }
          bl /= 12.0; float halo = clamp((bl - m * 0.5) * 2.0, 0.0, 1.0) * (1.0 + u_beat * u_pulse * 1.5);
          vec3 col = hsv2rgb(vec3(fract(u_hue / 360.0), 0.85, 1.0)); vec3 bg = col * 0.12 * (0.5 + v.y);
          vec3 o = bg + col * halo * (1.0 - m * 0.4); o = mix(o, unpm(c), m * u_fill); gl_FragColor = vec4(min(o, vec3(1.0)) * c.a, c.a); }`
    },
    pixelsort: {
      label: 'Pixel smear (sort-lite)', params: [P('len', 'Smear length', 1, 24, 1, 12), P('thr', 'Brightness cut-in', 0, 1, 0.01, 0.35), P('dir', 'Direction (0 right, 1 left)', 0, 1, 1, 0), P('axis', 'Axis (0 horiz, 1 vert)', 0, 1, 1, 0), BEAT],
      frag: `uniform float u_len, u_thr, u_dir, u_axis, u_beat; ${LUM}
        void main(){ vec4 c = texture2D(u_tex, v); float best = dot(unpm(c), ${LV}); vec3 bc = unpm(c); float len = u_len * (1.0 + u_beat * u_pulse * 2.0);
          float sg = mix(1.0, -1.0, step(0.5, u_dir)); vec2 ax = mix(vec2(1.0, 0.0), vec2(0.0, 1.0), step(0.5, u_axis)) * vec2(1.0, aspect());
          for (int i = 1; i < 24; i++) { if (float(i) > len) break; vec3 s = unpm(texture2D(u_tex, v - ax * sg * float(i) * 0.004 * vec2(1.0, 1.0)));
            float l = dot(s, ${LV}); if (l > best && l > u_thr) { best = l; bc = s; } }
          gl_FragColor = vec4(bc * c.a, c.a); }`
    }
  });

  // generic single-pass runner
  function runSimple(id, p, src, W, H, now) {
    if (gl.isContextLost()) return null; // GPU is restarting: show the clip without this effect for a moment
    const fx = FX[id]; const pg = program(id, fx.frag); if (pg.bad) return null;
    upload(src, W, H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(pg.pr);
    setGlobals(pg, W, H, now); setParams(pg, fx, p);
    gl.disable(gl.BLEND); draw();
    return glc;
  }
  Object.keys(FX).forEach(id => {
    VJ.registerEffect(id, { label: FX[id].label, params: FX[id].params, apply: (src, W, H, p, now) => runSimple(id, p, src, W, H, now) });
  });

  /* ------------------------------------------------------------ feedback / trails (ping-pong per chain slot) */
  const FB_FRAG = `uniform sampler2D u_prev; uniform float u_decay, u_zoom, u_rot, u_hue, u_beat;
    void main(){ float asp = aspect(); vec2 p = (v - 0.5) * vec2(asp, 1.0); p = rot(p, radians(u_rot)) / (u_zoom + u_beat * u_pulse * 0.02);
      vec2 puv = p / vec2(asp, 1.0) + 0.5; vec4 pr = texture2D(u_prev, puv);
      float inside = step(0.0, puv.x) * step(puv.x, 1.0) * step(0.0, puv.y) * step(puv.y, 1.0); pr *= inside;
      vec3 h = rgb2hsv(unpm(pr)); h.x = fract(h.x + u_hue / 360.0); pr = vec4(hsv2rgb(h) * pr.a, pr.a) * u_decay;
      vec4 c = texture2D(u_tex, v); gl_FragColor = min(c + pr * (1.0 - c.a), 1.0); }`;
  const COPY_FRAG = 'void main(){ gl_FragColor = texture2D(u_tex, v); }';
  const fbState = new Map();
  function makeTarget(W, H) {
    const tex = newTex(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return { tex, fb };
  }
  function freeState(st) { st.t.forEach(t => { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }); }
  function runFeedback(p, src, W, H, now, key, fid, ffrag, fspec) {
    if (gl.isContextLost()) return null;
    const fx = fspec || FB; const pg = program(fid || 'feedback', ffrag || FB_FRAG), cp = program('copy', COPY_FRAG); if (pg.bad || cp.bad) return null;
    upload(src, W, H);
    let st = fbState.get(key);
    if (!st || st.W !== W || st.H !== H) { if (st) freeState(st); st = { W, H, t: [makeTarget(W, H), makeTarget(W, H)], i: 0, last: now }; fbState.set(key, st); }
    st.last = now;
    const prev = st.t[st.i], next = st.t[1 - st.i];
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.fb); gl.viewport(0, 0, W, H); gl.useProgram(pg.pr);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texIn);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, prev.tex);
    setGlobals(pg, W, H, now); setParams(pg, fx, p); const lp = U(pg, 'u_prev'); if (lp != null) gl.uniform1i(lp, 1);
    gl.disable(gl.BLEND); draw();
    // copy result to the visible canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.useProgram(cp.pr);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, next.tex); gl.activeTexture(gl.TEXTURE0);
    setGlobals(cp, W, H, now); draw();
    st.i = 1 - st.i; return glc;
  }
  const FB = { label: 'Feedback / trails', params: [{ key: 'decay', label: 'Trail length', min: 0, max: 0.99, step: 0.01, def: 0.85 }, { key: 'zoom', label: 'Zoom per frame', min: 0.9, max: 1.1, step: 0.001, def: 1.01 }, { key: 'rot', label: 'Rotate per frame', min: -8, max: 8, step: 0.1, def: 0.5 }, { key: 'hue', label: 'Hue shift per frame', min: -20, max: 20, step: 0.1, def: 2 }, BEAT] };
  VJ.registerEffect('feedback', { label: FB.label, params: FB.params, apply: (src, W, H, p, now, key) => runFeedback(p, src, W, H, now, key) });
  // Ghost echo (CAMFX): every frame blends in the previous output, drifted and colour-shifted, so you leave glowing echoes behind you.
  const GHOST = { label: 'Ghost echo', params: [P('echo', 'Echo length', 0, 0.97, 0.01, 0.75), P('dx', 'Drift X', -0.03, 0.03, 0.0005, 0.004), P('dy', 'Drift Y', -0.03, 0.03, 0.0005, 0), P('hue', 'Colour shift per frame', 0, 30, 0.5, 6), BEAT] };
  const GHOST_FRAG = `uniform sampler2D u_prev; uniform float u_echo, u_dx, u_dy, u_hue, u_beat;
    void main(){ vec2 puv = v - vec2(u_dx, u_dy); vec4 pr = texture2D(u_prev, puv);
      float inside = step(0.0, puv.x) * step(puv.x, 1.0) * step(0.0, puv.y) * step(puv.y, 1.0); pr *= inside;
      vec3 h = rgb2hsv(pr.rgb); h.x = fract(h.x + u_hue / 360.0); vec3 pc = hsv2rgb(h);
      vec4 c = texture2D(u_tex, v); float e = clamp(u_echo + u_beat * u_pulse * 0.08, 0.0, 0.97);
      gl_FragColor = vec4(mix(c.rgb, pc, e * inside), max(c.a, pr.a * e)); }`;
  VJ.registerEffect('ghost', { label: GHOST.label, params: GHOST.params, apply: (src, W, H, p, now, key) => runFeedback(p, src, W, H, now, key, 'ghost', GHOST_FRAG, GHOST) });
  // free feedback buffers whose chain slot has gone quiet for ~2 s
  VJ.onFrame((now) => { fbState.forEach((st, k) => { if (now - st.last > 2000) { freeState(st); fbState.delete(k); } }); });
  // GPU crash: preventDefault asks the browser to give the context back; when it does, everything on the GPU is gone, so rebuild it.
  glc.addEventListener('webglcontextlost', e => { e.preventDefault(); if (VJ.gpuLost) VJ.gpuLost('effects WebGL'); });
  glc.addEventListener('webglcontextrestored', () => {
    progs.clear(); fbState.clear();
    buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    texIn = newTex(); console.warn('fx: WebGL restored, effects rebuilt');
  });

  /* ------------------------------------------------------------ Effects tab */
  const PRESETS = {
    'Trippy': [{ id: 'kaleido', on: true, p: { seg: 8, spin: 20 } }, { id: 'colorize', on: true, p: { speed: 40, tint: 0.15 } }, { id: 'feedback', on: true, p: { decay: 0.8, zoom: 1.02, rot: 1.5, hue: 3 } }],
    'Glitch hit': [{ id: 'rgbsplit', on: true, p: { amount: 0.02, beat: 1 } }, { id: 'glitch', on: true, p: { amount: 0.5, beat: 1 } }, { id: 'vignette', on: true, p: {} }],
    'Clean mirror': [{ id: 'mirror', on: true, p: { mode: 0 } }, { id: 'vignette', on: true, p: { amount: 0.5 } }],
    // Goop (goop.js): liquid that follows movement. Molten = fire liquid for a camera, Maze = crawling lines, Logo = a still picture melts and drips.
    'Goop molten': [{ id: 'goop', on: true, p: { look: 0, col: 1, flow: 0.55, gloss: 0.7, melt: 0.5, still: 0 } }],
    'Goop maze': [{ id: 'goop', on: true, p: { look: 1, col: 0, flow: 0.4, thick: 0.25, gloss: 0.8, sweep: 0.35, melt: 0.65, still: 0 } }],
    'Goop logo': [{ id: 'goop', on: true, p: { look: 0, col: 1, flow: 0.5, gloss: 0.8, still: 1 } }]
  };
  let tgt = 'clip'; const open = new Set();
  const fmt = v => String(+(+v).toFixed(3));
  // A tile of the Patterns tab can be the thing being edited (it is not in the video grid, so it cannot be "the selected clip").
  // Its effects live on the tile itself (tile.chain) and are drawn through the same path as a clip's own effects.
  let tile = null;
  const tileOk = () => { if (!tile) return false; const G = VJ.patterns && VJ.patterns.grid ? VJ.patterns.grid() : null; return VJ.S.sel.type === 'comp' && ((G && G.tiles.includes(tile)) || (VJ.free && VJ.free.isLive(tile))); };
  // editEffectsOf(tile): open the Effects tab on that tile. { quiet: true } = only follow along if a tile is already being edited (no tab switch).
  VJ.editEffectsOf = (clip, opts) => {
    if (opts && opts.quiet) { if (tile && clip) tile = clip; return; }
    if (!clip) return;
    if (opts && opts.grid) { tile = null; tgt = 'clip'; }   // a clip that sits in the video grid and is already selected there
    else { tile = clip; VJ.S.sel = { type: 'comp' }; if (VJ.refreshLive) VJ.refreshLive(); }   // refresh: a video tile picked before must not stay marked as picked
    const b = document.querySelector('#tabs button[data-tab="fx"]'); if (b) b.click();
  };
  VJ.effectsTile = () => (tileOk() ? tile : null);
  function target() {
    const S = VJ.S, sel = S.sel;
    if (tile && !tileOk()) tile = null;   // the tile was removed, a project was opened, or a clip / row was picked in the video grid
    if (tile) { tile.chain = tile.chain || []; const li0 = 0; return { clip: tile, tile: true, layer: S.layers[li0], li: li0, chain: tile.chain, tid: 'T' + tile.id, hasClip: true, noSel: false }; }
    const clip = sel.type === 'clip' ? (S.layers[sel.l] && S.layers[sel.l].clips[sel.c]) : null;
    const li = sel.l != null && S.layers[sel.l] ? sel.l : 0; const L = S.layers[li];
    const useClip = tgt === 'clip' && !!clip;
    if (useClip) { clip.chain = JSON.parse(JSON.stringify(clip.chain || [])); } // copy-on-write: clips may share chain arrays after copy
    else L.chain = L.chain || [];
    return { clip: useClip ? clip : null, layer: L, li, chain: useClip ? clip.chain : L.chain, tid: useClip ? 'C' + sel.l + '_' + sel.c : 'L' + li, hasClip: !!clip, noSel: sel.type === 'comp' };
  }
  function render(body) {
    const T = target(); const w = VJ.el('div', 'fx-wrap');
    if (!VJ.feature('fx')) {
      const ban = VJ.el('div', 'fx-banner', 'Effects are OFF. Click here to switch them on.'); ban.onclick = () => { const c = document.querySelector('.chip[data-k="fx"]'); if (c) c.click(); VJ.renderTab(); }; w.appendChild(ban);
    }
    const top = VJ.el('div', 'fx-top');
    const bc = VJ.el('button', T.clip && !T.tile ? 'on' : '', 'Selected clip'); bc.onclick = () => { tile = null; tgt = 'clip'; VJ.renderTab(); };
    const bl = VJ.el('button', !T.clip ? 'on' : '', 'Selected layer'); bl.onclick = () => { tile = null; tgt = 'layer'; VJ.renderTab(); };
    const who = VJ.el('span', 'fx-who', T.tile ? 'Effects on pattern tile "' + T.clip.name + '" (only this tile, before it is mixed with the videos)' : T.clip ? 'Effects on clip "' + T.clip.name + '" (applied before the layer effects)' : 'Effects on ' + T.layer.name);
    top.append(bc, bl);
    if (T.tile) { const bt = VJ.el('button', 'on', 'Pattern tile'); bt.title = 'You are editing the effects of a tile from the Patterns tab'; const back = VJ.el('button', null, '← Back to Patterns'); back.onclick = () => { const b = document.querySelector('#tabs button[data-tab="pat"]'); if (b) b.click(); }; top.append(bt, back); }
    top.append(who); w.appendChild(top);
    if (T.noSel) w.appendChild(VJ.el('div', 'hint', 'Click a clip or a layer name in the grid to choose where the effects go. Showing ' + T.layer.name + '.'));
    else if (tgt === 'clip' && !T.hasClip) w.appendChild(VJ.el('div', 'hint', 'No clip selected, showing the layer chain.'));

    const list = VJ.el('div', 'fx-list'); w.appendChild(list);
    const redo = () => { VJ.changed(); VJ.renderTab(); };
    if (!T.chain.length) list.appendChild(VJ.el('div', 'empty', 'No effects yet. Add one below, or pick a preset.'));
    T.chain.forEach((it, idx) => {
      const spec = VJ.EFFECTS[it.id]; if (!spec) return; it.p = it.p || {};
      const key = T.tid + ':' + idx; const row = VJ.el('div', 'fx-row' + (it.on === false ? ' off' : ''));
      const head = VJ.el('div', 'fx-head');
      const sw = VJ.el('span', 'fx-sw' + (it.on === false ? '' : ' on'), it.on === false ? 'OFF' : 'ON'); sw.title = 'Click to switch this effect on or off';
      sw.onclick = (e) => { e.stopPropagation(); it.on = it.on === false; redo(); };
      const nm = VJ.el('span', 'fx-name', (open.has(key) ? '▾ ' : '▸ ') + spec.label); nm.onclick = () => { open.has(key) ? open.delete(key) : open.add(key); VJ.renderTab(); };
      const up = VJ.el('button', 'fx-btn', '▲'); up.title = 'Move up'; up.onclick = () => { if (idx > 0) { [T.chain[idx - 1], T.chain[idx]] = [T.chain[idx], T.chain[idx - 1]]; redo(); } };
      const dn = VJ.el('button', 'fx-btn', '▼'); dn.title = 'Move down'; dn.onclick = () => { if (idx < T.chain.length - 1) { [T.chain[idx + 1], T.chain[idx]] = [T.chain[idx], T.chain[idx + 1]]; redo(); } };
      const rm = VJ.el('button', 'fx-btn', '✕'); rm.title = 'Remove'; rm.onclick = () => { T.chain.splice(idx, 1); redo(); };
      head.append(sw, nm, up, dn, rm); row.appendChild(head);
      if (open.has(key)) {
        const pb = VJ.el('div', 'fx-params');
        spec.params.forEach(q => VJ.slider(pb, q.label, q.min, q.max, q.step, () => (it.p[q.key] != null ? it.p[q.key] : q.def), v => { it.p[q.key] = v; }, fmt, 'fx|' + key + '|' + it.id + '|' + q.key));
        row.appendChild(pb);
      }
      list.appendChild(row);
    });
    const bar = VJ.el('div', 'fx-bar');
    const sel = VJ.el('select'); Object.keys(VJ.EFFECTS).forEach(id => { const o = VJ.el('option', null, VJ.EFFECTS[id].label); o.value = id; sel.appendChild(o); });
    const add = VJ.el('button', 'accent', '+ Add effect'); add.onclick = () => { T.chain.push({ id: sel.value, on: true, p: {} }); open.add(T.tid + ':' + (T.chain.length - 1)); redo(); };
    const clr = VJ.el('button', null, 'Clear chain'); clr.onclick = () => { T.chain.length = 0; redo(); };
    bar.append(sel, add, clr); w.appendChild(bar);
    const pre = VJ.el('div', 'fx-bar'); pre.appendChild(VJ.el('span', 'fx-who', 'Presets:'));
    Object.keys(PRESETS).forEach(n => { const b = VJ.el('button', null, n); b.onclick = () => { T.chain.length = 0; PRESETS[n].forEach(x => T.chain.push(JSON.parse(JSON.stringify(x)))); redo(); }; pre.appendChild(b); });
    w.appendChild(pre);
    body.appendChild(w);
  }
  VJ.registerTab('fx', 'Effects', render);
  VJ.on('feature', (e) => { if (e && e.k === 'fx') { const b = document.querySelector('#tabs button.on'); if (b && b.dataset.tab === 'fx') VJ.renderTab(); } });
})();
