'use strict';
// Generators (tunnel, plasma, starfield, grid, scope), webcam, text and logo sources + the Generator tab.
(() => {
  const VJ = window.VJ, el = VJ.el;
  const A = VJ.audio;
  const W = 1280, H = 720;

  /* ============================ palettes ============================ */
  const PAL = {
    'cyan-pink': ['#19d3e6', '#ff3d9a', '#7a3cff'],
    matrix: ['#006b24', '#00ff55', '#b8ffd0'],
    fire: ['#ff2a00', '#ffb000', '#fff2a0'],
    mono: ['#3a3a3a', '#bdbdbd', '#ffffff']
  };
  const MODES = [['Cyan / pink', 'cyan-pink'], ['Matrix green', 'matrix'], ['Fire', 'fire'], ['Mono', 'mono']];
  const hex2rgb = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
  function rgb2hsl([r, g, b]) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
    if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
    return [h, s, l];
  }
  function hsl2rgb([h, s, l]) {
    if (!s) return [l, l, l];
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
  }
  const palCache = new Map();
  function palette(mode, hue) {
    const k = mode + '|' + (hue || 0); if (palCache.has(k)) return palCache.get(k);
    const cols = (PAL[mode] || PAL['cyan-pink']).map(hex2rgb).map(c => { if (!hue) return c; const hs = rgb2hsl(c); hs[0] = (hs[0] + hue / 360) % 1; return hsl2rgb(hs); });
    const out = { rgb: cols, css: cols.map(c => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`) };
    palCache.set(k, out); return out;
  }
  const rgba = (c, a) => c.replace('rgb(', 'rgba(').replace(')', ',' + a + ')');

  /* ============================ shared WebGL renderer ============================ */
  let GL = null;
  const HEAD = 'precision highp float;uniform vec2 res;uniform float t,bass,pulse,high,inten;uniform vec3 c1,c2,c3;\n';
  const FRAG = {
    tunnel: `void main(){
      vec2 uv=(gl_FragCoord.xy-.5*res)/res.y; float r=length(uv)+1e-4; float a=atan(uv.y,uv.x);
      float v=.35/r+t; float ring=abs(fract(v)-.5); float spoke=abs(fract(a*1.2732395+t*.03)-.5);
      float line=min(smoothstep(.07,.0,ring)+smoothstep(.045,.0,spoke),1.);
      float fog=smoothstep(.0,.35,r);
      vec3 col=mix(c1,c2,.5+.5*sin(v*1.7+a*3.));
      col*=(line*1.25+.12)*fog;
      col+=c3*pulse*.4*smoothstep(.7,.0,r)*fog;
      col+=c1*.03/(r+.05)*(.4+bass);
      gl_FragColor=vec4(col*inten,1.);}`,
    plasma: `void main(){
      vec2 p=(gl_FragCoord.xy/res.y)*3.;
      float v=sin(p.x+t)+sin(p.y*1.3+t*.7)+sin((p.x+p.y)*.8+t*.5)+sin(length(p-vec2(2.5,1.5))*2.-t*1.3);
      v=v*.25+.5+bass*.12;
      vec3 col=v<.5?mix(c3,c1,v*2.):mix(c1,c2,(v-.5)*2.);
      col*=.55+.45*sin(v*12.566+pulse*3.);
      col+=pulse*.15*c2;
      col+=high*.12*fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233))+t)*43758.5453);
      gl_FragColor=vec4(col*inten,1.);}`,
    grid: `void main(){
      vec2 uv=(gl_FragCoord.xy-.5*res)/res.y; vec3 col;
      if(uv.y<0.){
        float d=.25/(-uv.y+.001); float gx=abs(fract(uv.x*d*2.)-.5); float gz=abs(fract(d+t)-.5);
        float w=.02+.03*bass; float l=smoothstep(w+.035,w,min(gx,gz));
        float fade=smoothstep(.0,.3,-uv.y);
        col=mix(c3*.12,c1*l*(.5+pulse*.9),min(1.,l+.0))*fade+c3*.05*(1.-fade);
        col+=c2*.5*smoothstep(.06,.0,-uv.y)*(.4+pulse);
      } else {
        col=mix(c2*.8,c3*.2,smoothstep(.0,.55,uv.y));
        vec2 sp=uv-vec2(0.,.24); float sd=length(sp); float sun=smoothstep(.21,.2,sd);
        float band=step(.0,sin(sp.y*70.-t*3.)+sp.y*18.+.6);
        float mask=sp.y>0.?1.:band;
        col=mix(col,mix(c2,c1*.6+c2*.6,.5-sp.y*2.),sun*mask);
        col+=c2*.12*pulse*smoothstep(.5,.0,sd);
        col+=high*.15*step(.995,fract(sin(dot(floor(gl_FragCoord.xy/3.),vec2(12.9898,78.233)))*43758.5453));
      }
      gl_FragColor=vec4(col*inten,1.);}`
  };
  function initGL() {
    if (GL !== null) return GL;
    try {
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const gl = cv.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: false });
      if (!gl) throw new Error('no webgl');
      // GPU crash: keep the last frame, and when the context comes back build everything again from scratch
      cv.addEventListener('webglcontextlost', e => { e.preventDefault(); if (VJ.gpuLost) VJ.gpuLost('generators WebGL'); });
      cv.addEventListener('webglcontextrestored', () => { GL = null; });
      const vs = gl.createShader(gl.VERTEX_SHADER); gl.shaderSource(vs, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'); gl.compileShader(vs);
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      GL = { cv, gl, vs, buf, progs: {} };
    } catch (e) { console.warn('generators: WebGL unavailable', e); GL = false; }
    return GL;
  }
  function prog(kind) {
    const G = GL; if (G.progs[kind]) return G.progs[kind];
    const gl = G.gl, fs = gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(fs, HEAD + FRAG[kind]); gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) { console.warn('generators: shader', kind, gl.getShaderInfoLog(fs)); G.progs[kind] = null; return null; }
    const pr = gl.createProgram(); gl.attachShader(pr, G.vs); gl.attachShader(pr, fs); gl.bindAttribLocation(pr, 0, 'p'); gl.linkProgram(pr);
    const u = {}; ['res', 't', 'bass', 'pulse', 'high', 'inten', 'c1', 'c2', 'c3'].forEach(n => { u[n] = gl.getUniformLocation(pr, n); });
    return (G.progs[kind] = { pr, u });
  }
  function glDraw(kind, target, st, p) {
    const G = initGL(); if (!G) return false; if (G.gl.isContextLost()) return true; // GPU restarting: keep the last frame
    const pg = prog(kind); if (!pg) return false;
    const gl = G.gl; if (gl.isContextLost()) return true; gl.viewport(0, 0, W, H); gl.useProgram(pg.pr);
    gl.enableVertexAttribArray(0); gl.bindBuffer(gl.ARRAY_BUFFER, G.buf);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const u = pg.u; gl.uniform2f(u.res, W, H); gl.uniform1f(u.t, st.t); gl.uniform1f(u.bass, p.bass); gl.uniform1f(u.pulse, p.pulse); gl.uniform1f(u.high, p.high); gl.uniform1f(u.inten, p.inten);
    gl.uniform3fv(u.c1, p.pal.rgb[0]); gl.uniform3fv(u.c2, p.pal.rgb[1]); gl.uniform3fv(u.c3, p.pal.rgb[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    target.getContext('2d').drawImage(G.cv, 0, 0);
    return true;
  }

  /* ============================ generator plumbing ============================ */
  const states = new WeakMap();
  const stateOf = (cv) => { let s = states.get(cv); if (!s) { s = { t: 0, last: 0 }; states.set(cv, s); } return s; };
  const mkCanvas = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); return c; };
  function frameParams(clip, st, now) {
    const dt = Math.min(0.1, st.last ? (now - st.last) / 1000 : 0.016); st.last = now;
    const react = clip.reactivity == null ? 1 : clip.reactivity;
    const bass = Math.min(1, (A.bass || 0) * react), high = Math.min(1, (A.high || 0) * react);
    const pulse = Math.min(1, (VJ.beat.pulse || 0) * react);
    st.t += dt * (clip.speed == null ? 1 : clip.speed) * (0.8 + bass * 1.6);
    return { dt, bass, high, pulse, inten: clip.intensity == null ? 1 : clip.intensity, pal: palette(clip.colorMode || 'cyan-pink', clip.hue || 0) };
  }
  const defaults = (kind, name) => ({ kind, name, hue: 0, speed: 1, intensity: 1, reactivity: 1, colorMode: 'cyan-pink', loop: true, fit: 'stretch' });

  function glGenerator(kind, label) {
    VJ.registerSource('gen-' + kind, {
      label,
      create: () => mkCanvas(),
      tick: (clip, m, now) => {
        const st = stateOf(m), p = frameParams(clip, st, now);
        if (!glDraw(kind, m, st, p)) { const g = m.getContext('2d'); g.fillStyle = '#10161c'; g.fillRect(0, 0, W, H); g.fillStyle = '#ff3d9a'; g.font = 'bold 32px Segoe UI'; g.textAlign = 'center'; g.fillText('WebGL not available', W / 2, H / 2); }
      }
    });
    VJ.registerSourceType({ label, create: () => defaults('gen-' + kind, label) });
  }
  glGenerator('tunnel', 'Tunnel');
  glGenerator('plasma', 'Plasma');
  glGenerator('grid', 'Grid');

  // ---- starfield (2D)
  VJ.registerSource('gen-starfield', {
    label: 'Starfield',
    create: () => mkCanvas(),
    tick: (clip, m, now) => {
      const st = stateOf(m), p = frameParams(clip, st, now), g = m.getContext('2d');
      if (!st.stars) st.stars = Array.from({ length: 650 }, () => ({ x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: Math.random() * 0.95 + 0.05, c: (Math.random() * 3) | 0 }));
      g.globalCompositeOperation = 'source-over'; g.fillStyle = 'rgba(0,0,0,' + (0.28 - p.bass * 0.12) + ')'; g.fillRect(0, 0, W, H);
      const speed = (0.35 + p.bass * 1.4 + p.pulse * 0.5) * (clip.speed == null ? 1 : clip.speed) * p.dt, f = H * 0.9;
      g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
      for (const s of st.stars) {
        const pz = s.z; s.z -= speed; if (s.z <= 0.02) { s.x = (Math.random() - 0.5) * 2; s.y = (Math.random() - 0.5) * 2; s.z = 1; s.c = (Math.random() * 3) | 0; continue; }
        const x0 = W / 2 + s.x / pz * f * 0.5, y0 = H / 2 + s.y / pz * f * 0.5, x1 = W / 2 + s.x / s.z * f * 0.5, y1 = H / 2 + s.y / s.z * f * 0.5;
        if (x1 < -50 || x1 > W + 50 || y1 < -50 || y1 > H + 50) { s.z = 1; s.x = (Math.random() - 0.5) * 2; s.y = (Math.random() - 0.5) * 2; continue; }
        g.strokeStyle = rgba(p.pal.css[s.c], Math.min(1, (1.1 - s.z) * p.inten)); g.lineWidth = (1.2 - s.z) * 3.2 * (1 + p.pulse * 0.6);
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
        if (p.high > 0.15 && Math.random() < p.high * 0.05) { g.fillStyle = '#fff'; g.fillRect(x1 - 1, y1 - 1, 3, 3); }
      }
      g.globalCompositeOperation = 'source-over';
    }
  });
  VJ.registerSourceType({ label: 'Starfield', create: () => defaults('gen-starfield', 'Starfield') });

  // ---- scope / lissajous (2D)
  let wave = null;
  VJ.registerSource('gen-scope', {
    label: 'Scope',
    create: () => mkCanvas(),
    tick: (clip, m, now) => {
      const st = stateOf(m), p = frameParams(clip, st, now), g = m.getContext('2d');
      g.globalCompositeOperation = 'source-over'; g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'lighter'; g.lineJoin = 'round';
      const an = A.analyser; let n = 512, data = null;
      if (an && A.running) { if (!wave || wave.length !== an.fftSize) wave = new Uint8Array(an.fftSize); an.getByteTimeDomainData(wave); data = wave; n = 512; }
      // waveform
      g.lineWidth = 3 + p.pulse * 3; g.strokeStyle = p.pal.css[0]; g.beginPath();
      for (let i = 0; i < n; i++) {
        const x = i / (n - 1) * W; let v;
        if (data) v = (data[Math.floor(i / n * data.length)] - 128) / 128;
        else v = Math.sin(i * 0.05 + st.t * 4) * 0.35 + Math.sin(i * 0.13 - st.t * 2.3) * 0.2;
        const y = H * 0.5 + v * H * 0.32 * p.inten * (1 + p.bass);
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.save(); g.globalAlpha = 0.25; g.lineWidth = 11 + p.pulse * 6; g.stroke(); g.restore(); g.stroke();
      // lissajous
      const a = 3 + Math.round(p.bass * 2), b = 2 + Math.round(p.high * 2); g.lineWidth = 2.4; g.strokeStyle = p.pal.css[1]; g.beginPath();
      const R = H * 0.38 * (0.8 + p.pulse * 0.3) * p.inten;
      for (let i = 0; i <= 360; i++) { const q = i / 360 * Math.PI * 2; const x = W / 2 + Math.sin(a * q + st.t) * R * 1.3, y = H / 2 + Math.sin(b * q) * R; i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.save(); g.globalAlpha = 0.25; g.lineWidth = 9; g.stroke(); g.restore(); g.stroke(); g.globalCompositeOperation = 'source-over';
    }
  });
  VJ.registerSourceType({ label: 'Lissajous / scope', create: () => defaults('gen-scope', 'Scope') });

  /* ============================ webcam ============================ */
  const cams = new Map(); // canvas -> { video, stream, starting, error }
  VJ.registerSource('webcam', {
    label: 'Webcam',
    create: (clip) => {
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const v = document.createElement('video'); v.muted = true; v.playsInline = true;
      cams.set(cv, { video: v, stream: null, starting: false, error: '' });
      msg(cv, 'Webcam', 'starting when the clip is triggered');
      return cv;
    },
    start: async (clip, cv) => {
      const c = cams.get(cv); if (!c || c.stream || c.starting) return; c.starting = true; c.error = '';
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('No camera support');
        c.stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: clip.deviceId ? { exact: clip.deviceId } : undefined, width: 1280, height: 720, frameRate: 60 } });
        c.video.srcObject = c.stream; await c.video.play();
      } catch (e) { c.stream = null; c.error = (e && e.name === 'NotFoundError') ? 'No camera found' : ('Camera error: ' + (e && e.message ? e.message : e)); }
      c.starting = false;
    },
    stop: (clip, cv) => { const c = cams.get(cv); if (!c) return; if (c.stream) c.stream.getTracks().forEach(t => t.stop()); c.stream = null; c.video.srcObject = null; },
    tick: (clip, cv) => {
      const c = cams.get(cv); if (!c) return; const g = cv.getContext('2d');
      if (c.error) { if (c.shown !== c.error) { c.shown = c.error; msg(cv, 'Webcam', c.error); } return; }
      if (!c.stream || c.video.readyState < 2) { if (!c.stream && !c.starting) VJ.S && 0; return; }
      c.shown = '';
      const vw = c.video.videoWidth, vh = c.video.videoHeight; if (!vw) return;
      const s = Math.min(W / vw, H / vh), dw = vw * s, dh = vh * s;
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.save();
      if (clip.mirror) { g.translate(W, 0); g.scale(-1, 1); }
      g.drawImage(c.video, (W - dw) / 2, (H - dh) / 2, dw, dh); g.restore();
    }
  });
  function msg(cv, a, b) {
    const g = cv.getContext('2d'); g.fillStyle = '#10161c'; g.fillRect(0, 0, W, H); g.textAlign = 'center';
    g.fillStyle = '#19d3e6'; g.font = 'bold 44px Segoe UI'; g.fillText(a, W / 2, H / 2 - 10);
    g.fillStyle = '#ff6b8a'; g.font = '26px Segoe UI'; g.fillText(b || '', W / 2, H / 2 + 36);
  }
  function modal(title, build) {
    const bg = el('div', 'gen-modal'); const box = el('div', 'gen-box'); const h = el('div', 'gen-title', title);
    const close = el('button', null, 'Close'); close.onclick = () => bg.remove();
    bg.onclick = (e) => { if (e.target === bg) bg.remove(); };
    box.append(h); build(box, () => bg.remove()); box.appendChild(close); bg.appendChild(box); document.body.appendChild(bg); return bg;
  }
  VJ.registerSourceType({
    label: 'Webcam',
    create: () => new Promise((resolve) => {
      modal('Choose a camera', (box, done) => {
        const list = el('div', 'gen-list'); box.appendChild(list);
        const add = (label, id) => { const b = el('button', 'gen-item', label); b.onclick = () => { done(); resolve({ kind: 'webcam', name: label, deviceId: id, mirror: false, loop: true, speed: 1, fit: 'contain' }); }; list.appendChild(b); };
        list.appendChild(el('div', 'hint', 'Looking for cameras…'));
        (async () => {
          try { const t = await navigator.mediaDevices.getUserMedia({ video: true }); t.getTracks().forEach(x => x.stop()); } catch (e) { list.innerHTML = ''; list.appendChild(el('div', 'hint', 'No camera could be opened (' + (e && e.name ? e.name : 'error') + '). You can still add a webcam clip and pick a camera later.')); add('Webcam (default)', ''); return; }
          const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'); list.innerHTML = '';
          if (!devs.length) { list.appendChild(el('div', 'hint', 'No cameras found.')); add('Webcam (default)', ''); return; }
          devs.forEach((d, i) => add(d.label || ('Camera ' + (i + 1)), d.deviceId));
        })();
      });
    })
  });

  /* ============================ text ============================ */
  const FONTS = [['Orbitron', 'Orbitron'], ['Segoe UI', 'Segoe UI'], ['Consolas', 'Consolas'], ['Impact', 'Impact'], ['Arial Black', 'Arial Black']];
  let orbitronState = 0; // 0 loading, 1 ready, 2 failed
  (function loadFont() {
    try {
      const url = new URL('fonts/orbitron-latin-700-normal.woff2', location.href).href;
      const ff = new FontFace('Orbitron', 'url(' + url + ')', { weight: '700' });
      ff.load().then(f => { document.fonts.add(f); orbitronState = 1; }).catch(() => { orbitronState = 2; });
    } catch (e) { orbitronState = 2; }
  })();
  const fontCss = (clip) => `700 ${clip.size || 140}px "${clip.font || 'Orbitron'}", "Segoe UI", sans-serif`;
  const textDefaults = (over) => Object.assign({ kind: 'text', name: 'Text', text: 'TEXT', font: 'Segoe UI', size: 160, color: '#ffffff', outline: 0, outlineColor: '#ff3d9a', glow: 0, align: 'center', anim: 'none', speed: 1, loop: true, fit: 'stretch' }, over);

  VJ.registerSource('text', {
    label: 'Text',
    create: () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; },
    tick: (clip, cv, now) => {
      const st = stateOf(cv); const anim = clip.anim || 'none';
      const sig = [clip.text, clip.font, clip.size, clip.color, clip.outline, clip.outlineColor, clip.glow, clip.align, orbitronState].join('|');
      if (anim === 'none' && st.sig === sig) return; st.sig = sig;
      const g = cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
      const lines = String(clip.text == null ? '' : clip.text).split('\n'); const size = clip.size || 140, lh = size * 1.15;
      g.font = fontCss(clip); g.textBaseline = 'middle';
      let maxW = 0; lines.forEach(l => { maxW = Math.max(maxW, g.measureText(l).width); });
      const pulse = VJ.beat.pulse || 0;
      let cx = W / 2, scale = 1;
      if (clip.align === 'left') cx = 60 + maxW / 2; else if (clip.align === 'right') cx = W - 60 - maxW / 2;
      if (anim === 'beat-pop') scale = 1 + pulse * 0.25;
      if (anim === 'scroll') { const span = W + maxW + 120; cx = W + maxW / 2 + 60 - ((now * 0.18 * (clip.speed || 1)) % span); }
      const cy = H / 2, y0 = cy - (lines.length - 1) * lh / 2;
      const pass = (dx, color, comp, glow) => {
        g.save(); g.globalCompositeOperation = comp || 'source-over'; g.translate(cx + dx, cy); g.scale(scale, scale);
        g.font = fontCss(clip); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
        if (glow) { g.shadowColor = color; g.shadowBlur = glow; }
        lines.forEach((ln, i) => {
          const y = y0 + i * lh - cy;
          if (clip.outline > 0 && !comp) { g.lineWidth = clip.outline * 2; g.strokeStyle = clip.outlineColor || '#ff3d9a'; g.strokeText(ln, 0, y); }
          g.fillStyle = color; g.fillText(ln, 0, y);
        });
        g.restore();
      };
      if (anim === 'glitch') {
        const d = 2 + pulse * 14 + (Math.random() < 0.06 ? 20 : 0);
        pass(-d, '#19d3e6', 'lighter'); pass(d, '#ff3d9a', 'lighter'); pass(0, clip.color || '#fff', 'lighter', 0);
        if (pulse > 0.45 || Math.random() < 0.08) {
          const tmp = st.tmp || (st.tmp = document.createElement('canvas')); tmp.width = W; tmp.height = H; tmp.getContext('2d').drawImage(cv, 0, 0);
          for (let k = 0; k < 3; k++) { const sy = Math.floor(Math.random() * H), sh = 8 + Math.floor(Math.random() * 50), off = (Math.random() - 0.5) * 120; g.clearRect(0, sy, W, sh); g.drawImage(tmp, 0, sy, W, sh, off, sy, W, sh); }
        }
      } else {
        g.save(); g.translate(0, 0);
        const gl = clip.glow || 0;
        g.globalCompositeOperation = 'source-over'; pass(0, clip.color || '#fff', null, gl);
        g.restore();
      }
    }
  });
  VJ.registerSourceType({ label: 'Text', create: () => textDefaults({ name: 'Text' }) });
  VJ.registerSourceType({ label: 'SUBASHTON text', create: () => textDefaults({ name: 'SUBASHTON', text: 'SUBASHTON', font: 'Orbitron', size: 170, color: '#19d3e6', outline: 3, outlineColor: '#ff3d9a', glow: 30, anim: 'beat-pop' }) });

  /* ============================ logo ============================ */
  const imgs = new Map();
  VJ.registerSource('logo', {
    label: 'Logo',
    create: (clip) => {
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const im = new Image(); im.onload = () => { const s = stateOf(c); s.sig = ''; }; im.src = clip.url || ''; imgs.set(c, im); return c;
    },
    tick: (clip, cv, now) => {
      const st = stateOf(cv), im = imgs.get(cv); const anim = clip.anim || 'none';
      if (!im || !im.complete || !im.naturalWidth) return;
      const sig = [clip.scale, anim, clip.url].join('|'); if (anim === 'none' && st.sig === sig) return; st.sig = sig;
      const g = cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
      const base = Math.min(W * 0.9 / im.naturalWidth, H * 0.9 / im.naturalHeight) * (clip.scale == null ? 0.7 : clip.scale);
      const pulse = VJ.beat.pulse || 0, s = base * (anim === 'beat-pop' ? 1 + pulse * 0.2 : 1);
      g.save(); g.translate(W / 2, H / 2); if (anim === 'rotate') g.rotate((now / 1000) * (clip.rotSpeed == null ? 20 : clip.rotSpeed) * Math.PI / 180);
      g.imageSmoothingQuality = 'high'; g.drawImage(im, -im.naturalWidth * s / 2, -im.naturalHeight * s / 2, im.naturalWidth * s, im.naturalHeight * s); g.restore();
    }
  });
  VJ.registerSourceType({
    label: 'Logo',
    create: () => new Promise((resolve) => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/svg+xml,image/webp'; inp.style.display = 'none';
      inp.onchange = () => { const f = inp.files[0]; if (f) resolve({ kind: 'logo', name: f.name.replace(/\.[^.]+$/, ''), url: VJ.fileUrl(f), scale: 0.7, anim: 'none', rotSpeed: 20, loop: true, speed: 1, fit: 'stretch' }); inp.remove(); };
      document.body.appendChild(inp); inp.click();
    })
  });

  /* ============================ Generator tab ============================ */
  const GEN_KINDS = ['gen-tunnel', 'gen-plasma', 'gen-grid', 'gen-starfield', 'gen-scope'];
  const OURS = GEN_KINDS.concat(['webcam', 'text', 'logo']);
  function render(body) {
    const S = VJ.S, sel = S.sel;
    const clip = sel && sel.type === 'clip' ? S.layers[sel.l] && S.layers[sel.l].clips[sel.c] : null;
    if (!clip || OURS.indexOf(clip.kind) < 0) { body.appendChild(el('div', 'empty', 'Click a generator, webcam, text or logo clip in the grid to edit it here. Add them from the Library tab (+ Tunnel, + Plasma, + Text …).')); return; }
    const w = el('div', 'gen-tab');
    const nameRow = el('div', 'ctlrow sel'); const ni = el('input'); ni.type = 'text'; ni.value = clip.name || '';
    ni.oninput = () => { clip.name = ni.value; VJ.changed(); const n = document.querySelector(`.slot[data-l="${sel.l}"][data-c="${sel.c}"] .nm`); if (n) n.textContent = clip.name; };
    nameRow.append(el('label', null, 'Name'), ni); w.appendChild(nameRow);
    const upd = () => VJ.changed();
    if (GEN_KINDS.indexOf(clip.kind) >= 0) {
      VJ.selectRow(w, 'Colours', MODES, () => clip.colorMode || 'cyan-pink', v => { clip.colorMode = v; });
      VJ.slider(w, 'Hue shift', 0, 360, 1, () => clip.hue || 0, v => { clip.hue = v; }, v => v + '°');
      VJ.slider(w, 'Speed', 0, 4, 0.05, () => clip.speed == null ? 1 : clip.speed, v => { clip.speed = v; }, v => v.toFixed(2) + '×');
      VJ.slider(w, 'Intensity', 0, 2, 0.05, () => clip.intensity == null ? 1 : clip.intensity, v => { clip.intensity = v; }, v => Math.round(v * 100) + '%');
      VJ.slider(w, 'Audio reaction', 0, 2, 0.05, () => clip.reactivity == null ? 1 : clip.reactivity, v => { clip.reactivity = v; }, v => Math.round(v * 100) + '%');
      w.appendChild(el('div', 'hint', 'Tip: set the layer blend mode to Add to layer a generator over other clips.'));
    } else if (clip.kind === 'webcam') {
      VJ.check(w, 'Mirror image', () => !!clip.mirror, v => { clip.mirror = v; });
      w.appendChild(el('div', 'hint', 'Camera: ' + (clip.name || 'default') + '. It switches on when you trigger the clip and off when you stop the layer.'));
    } else if (clip.kind === 'text') {
      const tr = el('div', 'ctlrow sel'); const ta = el('textarea'); ta.value = clip.text || ''; ta.rows = 3; ta.className = 'gen-text';
      ta.oninput = () => { clip.text = ta.value; upd(); }; tr.append(el('label', null, 'Text'), ta); w.appendChild(tr);
      VJ.selectRow(w, 'Font', FONTS, () => clip.font || 'Segoe UI', v => { clip.font = v; });
      VJ.slider(w, 'Size', 20, 400, 1, () => clip.size || 140, v => { clip.size = v; }, v => v + ' px');
      colorRow(w, 'Colour', () => clip.color || '#ffffff', v => { clip.color = v; upd(); });
      VJ.slider(w, 'Outline', 0, 20, 0.5, () => clip.outline || 0, v => { clip.outline = v; }, v => v + ' px');
      colorRow(w, 'Outline colour', () => clip.outlineColor || '#ff3d9a', v => { clip.outlineColor = v; upd(); });
      VJ.slider(w, 'Glow', 0, 60, 1, () => clip.glow || 0, v => { clip.glow = v; }, v => v);
      VJ.selectRow(w, 'Align', [['Centre', 'center'], ['Left', 'left'], ['Right', 'right']], () => clip.align || 'center', v => { clip.align = v; });
      VJ.selectRow(w, 'Animation', [['None', 'none'], ['Beat pop', 'beat-pop'], ['Scroll', 'scroll'], ['Glitch', 'glitch']], () => clip.anim || 'none', v => { clip.anim = v; });
      if (clip.anim === 'scroll' || true) VJ.slider(w, 'Scroll speed', 0.1, 4, 0.05, () => clip.speed || 1, v => { clip.speed = v; }, v => v.toFixed(2) + '×');
      if (clip.font === 'Orbitron' && orbitronState === 2) w.appendChild(el('div', 'hint', 'The Orbitron font file was not found, so Segoe UI bold is used instead.'));
    } else if (clip.kind === 'logo') {
      VJ.slider(w, 'Size', 0.1, 1.5, 0.01, () => clip.scale == null ? 0.7 : clip.scale, v => { clip.scale = v; }, v => Math.round(v * 100) + '%');
      VJ.selectRow(w, 'Animation', [['None', 'none'], ['Beat pop', 'beat-pop'], ['Slow rotate', 'rotate']], () => clip.anim || 'none', v => { clip.anim = v; });
      VJ.slider(w, 'Rotate speed', -180, 180, 1, () => clip.rotSpeed == null ? 20 : clip.rotSpeed, v => { clip.rotSpeed = v; }, v => v + '°/s');
    }
    body.appendChild(w);
  }
  function colorRow(parent, label, get, set) {
    const r = el('div', 'ctlrow sel'); const i = el('input'); i.type = 'color'; i.value = get(); i.className = 'gen-color';
    i.oninput = () => set(i.value); r.append(el('label', null, label), i); parent.appendChild(r);
  }
  VJ.registerTab('gen', 'Generator', render);
  VJ.on('trigger', () => { /* keep the tab in step when a generator clip is selected */ });
  VJ.generators = { render, OURS };
})();
