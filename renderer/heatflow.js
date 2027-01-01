// HEAT FLOW (OPERATIONS > DEEP SCAN): an infrared view of the opened laptop (Acer Nitro AN515-58 layout, schematic) with
// its exhaust air made visible the way schlieren photography does it. Loaded by deepscan.js the first time it is needed.
//
// What is measured: CPU and GPU temperature, watts, both fan speeds. Everything between those points is SIMULATED:
//   heat pipes   1D conduction along three pipes (one shared by both chips), held at the chips, cooled at the fins
//   board        2D conduction with loss to the air, on the graphics chip
//   air          2D incompressible flow: each blower is a source plus swirl inside its housing, fins straighten the flow,
//                hot air leaves through the rear and side vents (slowed down so it can be seen)
// All textures live only while the panel is on screen; a few seconds after it goes out of view the whole context is freed.
(() => {
  if (window.HSHeatFlow) return;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const AMB = 25, TMAX = 100, RPM_MAX = 7900;

  // ---------------- the laptop, in millimetres (x from the middle, y from the rear edge) ----------------
  const FANS = [{ x: -121, y: 64, r: 39 }, { x: 121, y: 64, r: 39 }];
  const CHIP = [{ x: -37, y: 60, s: 19 }, { x: 40, y: 64, s: 22 }];
  const FIN = []; // x, y, w, h, direction of flow
  for (const s of [-1, 1]) { FIN.push({ x: s < 0 ? -166 : 84, y: 3, w: 82, h: 15, d: [0, -1], f: s < 0 ? 0 : 1 }); FIN.push({ x: s < 0 ? -178 : 164, y: 32, w: 14, h: 66, d: [s, 0], f: s < 0 ? 0 : 1 }); }
  const mir = (p) => p.map(([x, y]) => [-x, y]);
  const PIPE_PTS = [
    [[-18, 53], [-40, 53], [-64, 50], [-74, 34], [-84, 14], [-110, 8], [-150, 8], [-168, 12], [-172, 34], [-172, 66], [-172, 95]],
    mir([[-18, 57], [-42, 57], [-66, 54], [-75, 36], [-85, 14], [-110, 8], [-150, 8], [-168, 12], [-172, 34], [-172, 66], [-172, 95]]),
    [[-158, 15], [-112, 15], [-90, 18], [-80, 34], [-70, 58], [-52, 66], [-34, 66], [0, 68], [34, 71], [54, 70], [71, 60], [80, 36], [90, 18], [112, 15], [158, 15]],
  ];
  const PN = 96;
  // smooth each route (Catmull-Rom) and resample it evenly
  const PIPES = PIPE_PTS.map((pts) => {
    const raw = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(pts.length - 1, i + 2)];
      for (let k = 0; k < 16; k++) { const t = k / 16, q = (j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t); raw.push([q(0), q(1)]); }
    }
    raw.push(pts[pts.length - 1]);
    const L = [0]; for (let i = 1; i < raw.length; i++) L.push(L[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
    const out = []; let j = 0;
    for (let i = 0; i < PN; i++) { const s = L[L.length - 1] * i / (PN - 1); while (j < L.length - 2 && L[j + 1] < s) j++; const t = (s - L[j]) / Math.max(1e-6, L[j + 1] - L[j]); out.push([raw[j][0] + (raw[j + 1][0] - raw[j][0]) * t, raw[j][1] + (raw[j + 1][1] - raw[j][1]) * t]); }
    return out;
  });
  const PIPE_W = 7.2;
  const inFin = (x, y, m = 3) => FIN.find((f) => x > f.x - m && x < f.x + f.w + m && y > f.y - m && y < f.y + f.h + m);
  const PIPE_NODE = PIPES.map((p) => p.map(([x, y]) => ({
    chip: CHIP.findIndex((c) => Math.abs(x - c.x) < c.s * 0.75 && Math.abs(y - c.y) < c.s * 0.75), fan: inFin(x, y)?.f ?? -1 })));

  // ---------------- painting the static maps ----------------
  function paint(D, pxmm) {
    const W = Math.round(D.w * pxmm), H = Math.round(D.h * pxmm);
    const mk = (bg) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, W, H); x.setTransform(pxmm, 0, 0, pxmm, -D.x0 * pxmm, -D.y0 * pxmm); return [c, x]; };
    const [ca, a] = mk('#000'), [ch, h] = mk('#000'), [cm, m] = mk('#000'); // colour, height, material (R inside chassis, G metal, B fan housing)
    const g = (v) => { v = Math.round(v); return `rgb(${v},${v},${v})`; };
    const rr = (c, x, y, w, hh, r, fill) => { c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, w, hh, r); c.fill(); };
    const box = (x, y, w, hh, r, col, z, metal = 0) => { rr(a, x, y, w, hh, r, col); rr(h, x, y, w, hh, r, g(z * 0.82)); rr(h, x + 0.5, y + 0.5, w - 1, hh - 1, Math.max(0, r - 0.4), g(z)); rr(m, x, y, w, hh, r, `rgb(255,${metal},0)`); };
    const line = (c, pts, w, col) => { c.strokeStyle = col; c.lineWidth = w; c.lineJoin = 'round'; c.lineCap = 'round'; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); };
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

    // chassis tray with a raised rim
    box(-181, 0, 362, 271, 9, '#2b2f34', 120, 70);
    box(-177.5, 2.5, 355, 265, 7, '#121417', 22);
    // main board: an L-shaped plate between and below the fans
    a.beginPath();
    const board = (c, col) => { c.fillStyle = col; c.beginPath(); c.moveTo(-74, 6); c.lineTo(74, 6); c.lineTo(78, 106); c.lineTo(170, 108); c.lineTo(170, 168); c.lineTo(92, 168); c.lineTo(86, 176); c.lineTo(-86, 176); c.lineTo(-92, 168); c.lineTo(-170, 168); c.lineTo(-170, 108); c.lineTo(-78, 106); c.closePath(); c.fill(); };
    board(a, '#0b1d1e'); board(h, g(42)); board(m, 'rgb(255,0,0)');
    // traces and vias
    for (let i = 0; i < 150; i++) {
      let x = -84 + rnd() * 168, y = 12 + rnd() * 156; const p = [[x, y]];
      for (let k = 0; k < 3; k++) { const l = 5 + rnd() * 20, q = Math.floor(rnd() * 8) * Math.PI / 4; x = clamp(x + Math.cos(q) * l, -86, 86); y = clamp(y + Math.sin(q) * l, 110, 172); if (k === 0 && p[0][1] < 108) y = clamp(p[0][1] + Math.sin(q) * l, 10, 108); p.push([x, y]); }
      if (p[0][1] < 108) p.length = 2;
      line(a, p, 0.35, '#17383a'); line(h, p, 0.4, g(46));
    }
    // small parts: capacitors, resistors, chokes, around the chips
    const keep = (x, y) => !CHIP.some((c) => Math.abs(x - c.x) < c.s + 7 && Math.abs(y - c.y) < c.s + 7);
    for (let i = 0; i < 420; i++) { const x = -166 + rnd() * 332, y = 10 + rnd() * 156; if (!keep(x, y) || (Math.abs(x) > 70 && y < 110) || (Math.abs(x) < 80 && y > 116)) continue; const v = rnd() < 0.5; box(x, y, v ? 1.6 : 0.9, v ? 0.9 : 1.6, 0.1, rnd() < 0.6 ? '#4b4137' : '#1a1b1d', 62, 60); }
    for (let i = 0; i < 6; i++) { box(-67 + i * 8.4, 16, 6.8, 6.8, 0.8, '#26282b', 105, 40); box(16 + i * 8.4, 16, 6.8, 6.8, 0.8, '#26282b', 105, 40); box(-66 + i * 8.4, 26, 5, 4, 0.3, '#0e0f10', 64); box(17 + i * 8.4, 26, 5, 4, 0.3, '#0e0f10', 64); }
    // graphics memory around the GPU
    for (const [x, y] of [[8, 46], [8, 64], [64, 82], [30, 94], [46, 94]]) box(x, y, x === 30 || x === 46 ? 14 : 10, x === 30 || x === 46 ? 10 : 14, 0.5, '#111315', 70);
    // memory modules (two SO-DIMMs, one behind the other)
    for (const y of [117, 148]) {
      box(-38, y - 2, 76, 5, 0.6, '#1c1e20', 92); box(-35, y, 70, 27, 0.8, '#0f2a22', 74);
      for (let k = 0; k < 4; k++) { box(-31 + k * 16.4, y + 6, 12.6, 9, 0.4, '#0d0e10', 92); box(-31 + k * 16.4, y + 16.6, 12.6, 8, 0.4, '#0d0e10', 92); }
      box(-38.5, y + 4, 2.6, 22, 0.8, '#70757a', 100, 220); box(35.9, y + 4, 2.6, 22, 0.8, '#70757a', 100, 220);
    }
    // two M.2 drives, wireless card
    for (const x of [-152, 72]) { box(x, 124, 80, 22, 0.8, '#0e2022', 70); box(x + 8, 126.5, 15, 17, 0.5, '#101113', 92); box(x + 29, 126.5, 15, 17, 0.5, '#101113', 92); box(x + 50, 129, 11, 12, 0.5, '#131416', 88); box(x + 64, 128, 13, 14, 0.4, '#3a3f43', 86, 160); }
    box(112, 150, 30, 15, 0.6, '#50565b', 78, 200);
    // battery: three cells in a frame
    box(-134, 184, 268, 78, 3, '#191b1e', 84);
    for (let k = 0; k < 3; k++) { box(-130 + k * 88, 188, 84, 70, 2.5, '#202327', 108, 20); }
    a.fillStyle = '#4a5056'; a.font = '5px sans-serif'; a.fillText('Li-ion', -122, 250);
    // speakers
    for (const x of [-172, 141]) box(x, 188, 31, 62, 3, '#15171a', 92);
    // fan housings: scroll-shaped, open towards the fins
    FANS.forEach((f, i) => {
      const s = i ? 1 : -1;
      const shape = (c, col, e) => { c.fillStyle = col; c.beginPath(); c.arc(f.x, f.y, f.r + 5 + e, 0, 7); c.fill(); c.beginPath(); c.moveTo(s * (84 - e), 18); c.lineTo(s * 164, 18); c.lineTo(s * 164, 98 + e); c.lineTo(f.x, f.y + f.r + 5 + e); c.lineTo(s * (77 - e), f.y); c.closePath(); c.fill(); };
      shape(a, '#23262a', 2.6); shape(h, g(150), 2.6); shape(m, 'rgb(255,120,0)', 2.6);
      shape(a, '#0c0d0f', 0); shape(h, g(34), 0); shape(m, 'rgb(255,0,255)', 0);
    });
    // fin stacks
    for (const f of FIN) {
      box(f.x, f.y, f.w, f.h, 0.3, '#2c3135', 60, 255);
      const along = f.d[0] ? 'y' : 'x', n = Math.floor((along === 'x' ? f.w : f.h) / 1.5);
      for (let k = 0; k < n; k++) { const o = k * 1.5 + 0.4; const r = along === 'x' ? [f.x + o, f.y, 0.6, f.h] : [f.x, f.y + o, f.w, 0.6]; a.fillStyle = '#a4acb2'; a.fillRect(...r); h.fillStyle = g(140); h.fillRect(...r); }
    }
    // cold plates with spring brackets
    CHIP.forEach((c) => {
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const e = [[c.x, c.y], [c.x + dx * (c.s + 6), c.y + dy * (c.s + 6)]]; line(a, e, 4.6, '#5d646a'); line(h, e, 4.6, g(112)); line(m, e, 4.6, 'rgb(255,230,0)'); }
      box(c.x - c.s, c.y - c.s, c.s * 2, c.s * 2, 1.4, '#474b51', 136, 255);
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) screw(c.x + dx * (c.s + 6), c.y + dy * (c.s + 6), 2.9, 150);
    });
    // heat pipes: flattened tube, black-nickel so its own colour never reads as heat
    for (const p of PIPES) {
      line(a, p, PIPE_W + 1.1, '#08090a'); line(h, p, PIPE_W + 1.1, g(118)); line(m, p, PIPE_W, 'rgb(255,255,0)'); line(a, p, PIPE_W, '#4b4f55');
      for (let k = 0; k <= 18; k++) line(h, p, PIPE_W * Math.sqrt(1 - (k / 19) ** 2), g(160 + 70 * Math.sqrt(1 - (1 - k / 18) ** 2)));
    }
    function screw(x, y, r, z) { for (const [c, col] of [[a, '#8b9298'], [h, g(z)], [m, 'rgb(255,255,0)']]) { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); } for (const q of [0.5, 2.07]) { const d = [[x - Math.cos(q) * r * 0.55, y - Math.sin(q) * r * 0.55], [x + Math.cos(q) * r * 0.55, y + Math.sin(q) * r * 0.55]]; line(a, d, r * 0.28, '#24272a'); line(h, d, r * 0.28, g(z - 45)); } }
    for (const [x, y] of [[-174, 112], [174, 112], [-174, 178], [174, 178], [-100, 265], [0, 265], [100, 265], [0, 108], [-84, 113], [84, 113], [-60, 172], [60, 172]]) screw(x, y, 2.3, 96);
    return { ca, ch, cm, W, H };
  }
  // air map: R blocked, G fins (0 none, .5 rear, 1 side), B blower disc; plus the pipe and chip map for the board solver
  function simMaps(D, nx, ny) {
    const air = new Uint8Array(nx * ny * 4), sol = new Float32Array(nx * ny * 4);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = D.x0 + (i + 0.5) / nx * D.w, y = D.y0 + (j + 0.5) / ny * D.h, k = (j * nx + i) * 4;
      const ins = Math.abs(x) < 181 && y > 0 && y < 271;
      const s = x < 0 ? -1 : 1, f = FANS[x < 0 ? 0 : 1], ax = Math.abs(x), r = Math.hypot(x - f.x, y - f.y);
      const fin = FIN.find((q) => x > q.x && x < q.x + q.w && y > q.y - 4 && y < q.y + q.h + 1) || FIN.find((q) => q.d[0] && y > q.y && y < q.y + q.h && ax > 163);
      // same scroll shape as the drawing
      const edge = y < 64 ? 84 - (y - 18) * 7 / 46 : 121;
      const room = r < f.r + 5 || (y >= 18 && y <= 98 && ax <= 164 && ax > edge);
      const open = !ins || fin || room;
      air[k] = open ? 0 : 255; air[k + 1] = ins && fin ? (fin.d[0] ? 255 : 128) : 0; air[k + 2] = ins && r < f.r ? 255 : 0; air[k + 3] = s < 0 ? 0 : 255;
      // board solver: R what holds this cell (0 nothing, 1 to 3 pipe, 4 CPU, 5 GPU), G position along the pipe, B conductivity, A loss
      let hold = 0, u = 0, best = PIPE_W / 2;
      if (ins && y < 112) PIPES.forEach((p, pi) => { for (let q = 0; q < PN - 1; q++) { const [x1, y1] = p[q], [x2, y2] = p[q + 1]; if (Math.abs(x - x1) > 12 || Math.abs(y - y1) > 12) continue; const dx = x2 - x1, dy = y2 - y1, t = clamp(((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy), 0, 1), d = Math.hypot(x - x1 - dx * t, y - y1 - dy * t); if (d < best) { best = d; hold = pi + 1; u = (q + t) / (PN - 1); } } });
      if (!hold) CHIP.forEach((c, ci) => { if (Math.abs(x - c.x) < c.s * 0.5 && Math.abs(y - c.y) < c.s * 0.5) hold = 4 + ci; });
      const plate = CHIP.some((c) => Math.abs(x - c.x) < c.s && Math.abs(y - c.y) < c.s);
      sol[k] = hold; sol[k + 1] = u; sol[k + 2] = !ins ? 0 : plate ? 0.24 : fin ? 0.2 : room ? 0.03 : 0.2; sol[k + 3] = room && !plate ? 0.02 : fin ? 0.002 : y > 182 ? 0.0011 : 0.0005;
    }
    return { air, sol };
  }

  // ---------------- shaders ----------------
  const VS = `#version 300 es
  out vec2 uv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); uv=p; gl_Position=vec4(p*2.-1.,0.,1.); }`;
  const HEAD = `#version 300 es
  precision highp float; precision highp sampler2D; in vec2 uv; out vec4 o;
  uniform sampler2D A,B,C,E,F,H; uniform vec2 px,dom,org; uniform float dt,time; uniform vec4 rd; uniform vec4 fans[2]; uniform vec2 spin; uniform vec4 aux;
  float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
  float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y); }
  `;
  const FS = {
    // air velocity (mm/s): carry itself, then blower swirl, fin guidance, curl kept alive
    vel: `void main(){ vec4 m=texture(B,uv); if(m.r>.5){o=vec4(0);return;}
      vec2 v=texture(A,uv).xy; vec2 q=texture(A,uv-dt*v/dom).xy; vec2 w=org+uv*dom;
      float cl=texture(A,uv-vec2(px.x,0)).z,cr=texture(A,uv+vec2(px.x,0)).z,cb=texture(A,uv-vec2(0,px.y)).z,ct=texture(A,uv+vec2(0,px.y)).z,c0=texture(A,uv).z;
      vec2 g=vec2(abs(cr)-abs(cl),abs(ct)-abs(cb)); g/=length(g)+1e-3; q+=dt*aux.x*vec2(g.y,-g.x)*c0;
      int i=m.a<.5?0:1; vec2 d=w-fans[i].xy; float r=length(d)+1e-3; float sp=fans[i].w; float dir=i==0?1.:-1.;
      if(m.b>.5){ vec2 t=vec2(-d.y,d.x)/r*dir; q=mix(q,(t*.85+d/r*.9)*sp*smoothstep(4.,30.,r),1.-exp(-dt*9.)); }
      if(m.g>.2){ vec2 n=m.g>.75?vec2(i==0?-1.:1.,0.):vec2(0.,-1.); float a=dot(q,n); q=mix(q,n*max(a,0.),1.-exp(-dt*40.))*exp(-dt*9.); float al=m.g>.75?w.y:w.x; vec2 tn=vec2(n.y,n.x); float k1=ns(vec2(al*.11+float(i)*40.,time*1.7))-.5,k2=ns(vec2(al*.33-7.,time*3.1+float(i)*9.))-.5; q+=dt*sp*(n*(k1*9.+k2*7.)+tn*(k1*8.+k2*9.)); }
      bool ins=abs(w.x)<181.&&w.y>0.&&w.y<271.; q*=exp(-dt*(ins?.2:.28));
      vec2 e=min(uv,1.-uv); q*=smoothstep(0.,.012,min(e.x,e.y))*.15+.85;
      o=vec4(clamp(q,-900.,900.),0,1); }`,
    curl: `void main(){ vec2 v=texture(A,uv).xy; float c=texture(A,uv+vec2(px.x,0)).y-texture(A,uv-vec2(px.x,0)).y-texture(A,uv+vec2(0,px.y)).x+texture(A,uv-vec2(0,px.y)).x; o=vec4(v,c*.5/aux.y,1); }`,
    // divergence, minus the air each blower draws in through its eye
    div: `void main(){ vec4 m=texture(B,uv); if(m.r>.5){o=vec4(0);return;}
      vec2 r=texture(A,uv+vec2(px.x,0)).xy,l=texture(A,uv-vec2(px.x,0)).xy,t=texture(A,uv+vec2(0,px.y)).xy,b=texture(A,uv-vec2(0,px.y)).xy;
      float d=.5*(r.x-l.x+t.y-b.y)/aux.y; vec2 w=org+uv*dom; int i=m.a<.5?0:1; float q=length(w-fans[i].xy);
      if(q<22.) d-=fans[i].w*fans[i].z*(1.-smoothstep(16.,22.,q)); o=vec4(d*aux.y*aux.y,0,0,1); }`,
    prs: `float P(vec2 u,float c){ if(u.x<0.||u.y<0.||u.x>1.||u.y>1.) return 0.; return texture(C,u).r>.5?c:texture(A,u).r; }
      void main(){ float c=texture(A,uv).r; float s=P(uv+vec2(px.x,0),c)+P(uv-vec2(px.x,0),c)+P(uv+vec2(0,px.y),c)+P(uv-vec2(0,px.y),c); o=vec4((s-texture(B,uv).r)*.25,0,0,1); }`,
    sub: `float P(vec2 u,float c){ return texture(C,u).r>.5?c:texture(B,u).r; }
      void main(){ if(texture(C,uv).r>.5){o=vec4(0);return;} float c=texture(B,uv).r; vec2 g=.5*vec2(P(uv+vec2(px.x,0),c)-P(uv-vec2(px.x,0),c),P(uv+vec2(0,px.y),c)-P(uv-vec2(0,px.y),c))/aux.y; o=vec4(texture(A,uv).xy-g,0,1); }`,
    // air temperature above the room: carried (with a back-and-forth correction so it stays crisp), heated inside the fins
    tmp: `vec2 V(vec2 u){ return .25*(texture(B,u+px).xy+texture(B,u-px).xy+texture(B,u+vec2(px.x,-px.y)).xy+texture(B,u+vec2(-px.x,px.y)).xy); } // smoothed over the solver's odd/even cells
      void main(){ vec4 m=texture(C,uv); vec2 v=V(uv); vec2 b=uv-dt*v/dom; float f=texture(A,b).r; float bk=texture(A,b+dt*V(b)/dom).r; float c=f+.32*(texture(A,uv).r-bk);
      float n0=texture(A,b+px*vec2(.5,.5)).r,n1=texture(A,b+px*vec2(-.5,.5)).r,n2=texture(A,b+px*vec2(.5,-.5)).r,n3=texture(A,b-px*.5).r; c=clamp(c,min(min(n0,n1),min(n2,n3)),max(max(n0,n1),max(n2,n3)));
      vec2 w=org+uv*dom; if(m.r>.5){o=vec4(0);return;}
      if(m.g>.2){ float s=m.g>.75?w.y:w.x; float ts=texture(E,uv).r; float ch=.74+.40*ns(vec2(s*.45,time*.55))+.28*(ns(vec2(s*1.3,time*.9))-.5); float sp=length(v); c=mix(c,ts*ch,1.-exp(-dt*(40.+sp*.8))); }
      else c*=exp(-dt*(abs(w.x)<181.&&w.y>0.?1.2:.22+1.5*smoothstep(30.,62.,max(abs(w.x)-181.,-w.y))));
      if(b.x<0.||b.y<0.||b.x>1.||b.y>1.) c=0.; o=vec4(c,0,0,1); }`,
    // board temperature above the room
    sol: `void main(){ vec4 s=texelFetch(B,ivec2(gl_FragCoord.xy),0); float c=texture(A,uv).r; if(s.b<.001){o=vec4(0);return;}
      float l=texture(A,uv-vec2(px.x,0)).r,r=texture(A,uv+vec2(px.x,0)).r,b=texture(A,uv-vec2(0,px.y)).r,t=texture(A,uv+vec2(0,px.y)).r;
      float n=c+s.b*(l+r+b+t-4.*c)-s.a*c; if(s.r>3.5) n=s.r>4.5?rd.y:rd.x; else if(s.r>.5) n=mix(n,texture(C,vec2((s.g*95.+.5)/96.,(s.r-.5)/3.)).r,.6); o=vec4(n,0,0,1); }`,
    show: `vec3 iron(float t){ t=clamp(t,0.,1.); vec3 c=mix(vec3(0.),vec3(.035,.012,.12),smoothstep(0.,.14,t)); c=mix(c,vec3(.20,.03,.46),smoothstep(.12,.32,t)); c=mix(c,vec3(.72,.03,.42),smoothstep(.30,.54,t)); c=mix(c,vec3(1.,.22,.10),smoothstep(.52,.74,t)); c=mix(c,vec3(1.,.66,.16),smoothstep(.72,.90,t)); return mix(c,vec3(1.,.97,.84),smoothstep(.89,1.,t)); }
      void main(){ vec2 u=vec2(uv.x,1.-uv.y); vec2 w=org+u*dom; vec4 mt=texture(C,u); float ts=texture(E,u).r/75.; vec2 q=1.2/vec2(textureSize(B,0));
        float hx=texture(B,u+vec2(q.x,0)).r-texture(B,u-vec2(q.x,0)).r,hy=texture(B,u+vec2(0,q.y)).r-texture(B,u-vec2(0,q.y)).r; vec3 n=normalize(vec3(-hx*2.6,-hy*2.6,.5));
        vec3 al=texture(A,u).rgb; al*=al; vec3 col=vec3(0.);
        // air: knife-edge (schlieren) reading of the temperature gradient, tinted by how warm it is
        vec2 e=px*.9; float ta=texture(F,u).r/75.; float gx=texture(F,u+vec2(e.x,0)).r-texture(F,u-vec2(e.x,0)).r,gy=texture(F,u+vec2(0,e.y)).r-texture(F,u-vec2(0,e.y)).r; float kn=dot(vec2(gx,gy),vec2(.62,-.78))/75.;
        if(mt.r>.5){
          vec3 L=normalize(vec3(-.55,-.75,.62)); float df=max(dot(n,L),0.); vec3 hv=normalize(L+vec3(0,0,1)); float sp=pow(max(dot(n,hv),0.),mix(14.,46.,mt.g))*mix(.05,.55,mt.g);
          col=al*(df*1.15+.12)+sp*mix(vec3(.55),al*2.2+.12,mt.g)*vec3(.82,.92,1.)*.55;
          vec3 L2=normalize(vec3(.8,.35,.5)); col+=al*max(dot(n,L2),0.)*.22*vec3(.5,.7,1.);
          if(mt.b>.5){ int i=w.x<0.?0:1; vec2 d=w-fans[i].xy; float r=length(d),an=atan(d.y,d.x); float R=38.;
            if(r<R){ float s=i==0?1.:-1.; float bl=0.; float sw=aux.z*(i==0?spin.x:spin.y); const int K=7; float rot=i==0?aux.x:aux.y; float blur=min(.62,rot*.4);
              float smear=0.; for(int k=0;k<K;k++){ float a=an*s-sw-float(k)/float(K)*blur*.153+pow(max(r-13.,0.)/25.,1.4)*.75; float f=abs(fract(a*41./6.28318)-.5)*2.; smear+=smoothstep(.45,.75,f); } bl=smear/float(K);
              float ring=smoothstep(13.,13.6,r)*(1.-smoothstep(37.,37.8,r)); float lit=.45+.55*dot(d/r,vec2(-.6,-.8)*1.)*s; col=mix(col,vec3(.018,.02,.023)+bl*vec3(.13,.14,.155)*(.35+.9*max(dot(d/r,vec2(-.6,-.8)),0.)+.35*max(dot(d/r,vec2(.7,.7)),0.)),ring);
              float rim=smoothstep(36.2,36.8,r)*(1.-smoothstep(37.6,38.,r)); col+=rim*vec3(.10,.11,.12);
              if(r<13.6){ vec3 hn=normalize(vec3(d/13.6*smoothstep(7.,13.6,r),1.)); float hd=max(dot(hn,L),0.); col=vec3(.035,.038,.042)*(hd*1.6+.25)+pow(hd,24.)*.1; float lb=smoothstep(.35,0.,abs(r-9.)); col+=lb*.03; } } }
          float T=ts; vec3 ir=iron(T); float k=smoothstep(.10,.42,T); col=mix(col,col*.12+ir*(.48+.66*df+sp*.9),k*(mt.b>.5?.25:.93));
          float iso=T*7.5; float fw=fwidth(iso); float li=1.-smoothstep(0.,1.5,abs(fract(iso+.5)-.5)/max(fw,1e-4)); col+=li*step(.16,T)*(1.-smoothstep(.10,.5,fw))*(1.-mt.g)*(mt.b>.5?0.:1.)*(ir*.45+.035);
          if(mt.b>.5) col+=iron(ta*.9)*smoothstep(.04,.5,ta)*.35+kn*.6*vec3(.8,.85,1.);
        } else {
          float body=smoothstep(.01,.30,ta); col=iron(ta*1.25+.10*body)*body*1.75; col*=1.+clamp(kn*14.,-.8,1.8); col+=max(kn,0.)*body*vec3(1.,.80,.9)*1.8;
        }
        vec2 ed=min(uv,1.-uv); col*=mix(.0,1.,smoothstep(0.,w.y>0.&&abs(w.x)<182.?.02:.09,min(ed.x*dom.x/dom.y,ed.y)));
        col=1.-exp(-col*1.45); col=pow(col,vec3(1./2.2)); col+=(hash(gl_FragCoord.xy+fract(time))-.5)/170.; o=vec4(col,1); }`,
  };
  // the same colours for the scale beside the picture
  const IRON = [[0, '#000000'], [0.14, '#352061'], [0.32, '#7a30b4'], [0.54, '#db31ad'], [0.74, '#ff8159'], [0.9, '#ffd470'], [1, '#fffbeb']];

  function create(host, opt = {}) {
    host.classList.add('hf');
    host.innerHTML = `<div class="hf-view"></div><div class="hf-labels" aria-hidden="true">
      <div class="hf-l hf-chip" data-k="c0"><b></b><span></span></div><div class="hf-l hf-chip" data-k="c1"><b></b><span></span></div>
      <div class="hf-l hf-fan" data-k="f0"><b></b><span>CPU fan</span></div><div class="hf-l hf-fan" data-k="f1"><b></b><span>GPU fan</span></div></div>
      <div class="hf-scale" aria-hidden="true"><i style="background:linear-gradient(0deg,${IRON.map(([p, c]) => `${c} ${p * 100}%`).join(',')})"></i>${[25, 50, 75, 100].map((t) => `<span style="bottom:${(t - 25) / 75 * 100}%">${t}°C</span>`).join('')}</div>`;
    const view = host.querySelector('.hf-view'), lab = Object.fromEntries([...host.querySelectorAll('.hf-l')].map((e) => [e.dataset.k, e]));
    let mode = opt.mode || 'full', R = null, D = null, raf = 0, last = 0, seen = true, freeT = 0, flat = false, dirty = true, frames = 0, lag = 0, slow = 0; // slow: 1 = same picture with less work, 2 = light version
    const rd = { t: [null, null], w: [null, null], rpm: [null, null] };
    const cur = { t: [AMB + 10, AMB + 10], rpm: [0, 0], ang: [0, 0] };
    const pipeT = PIPES.map(() => new Float32Array(PN).fill(8));
    const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
    const eff = () => (mode === 'off' || reduced() ? 'off' : mode === 'low' || slow > 1 || document.body.classList.contains('lite') ? 'low' : 'full');

    function domain(w, h) { // what part of the world fits this panel, in mm
      const as = w / h; let dw = 500, dh = dw / as;
      if (dh < 226) { dh = 214; dw = dh * as; }
      const full = 62 + 271 + 12, y0 = dh > full ? -62 - (dh - full) / 2 : -62;
      return { x0: -dw / 2, y0, w: dw, h: dh, as };
    }
    function build() {
      const r = view.getBoundingClientRect(); if (r.width < 60 || r.height < 60) return false;
      D = domain(r.width, r.height);
      const q = eff(), dpr = Math.min(q === 'full' ? 2 : 1, window.devicePixelRatio || 1);
      const cv = document.createElement('canvas'); cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); view.replaceChildren(cv);
      const gl = flat ? null : cv.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true });
      if (!gl || !gl.getExtension('EXT_color_buffer_float')) return still(cv, dpr, gl);
      gl.getExtension('OES_texture_float_linear');
      const nx = Math.round(D.w / (q === 'low' ? 2 : 1)), ny = Math.round(nx * D.h / D.w), tx = nx * (q === 'low' ? 1 : 2), ty = ny * (q === 'low' ? 1 : 2);
      const prog = {}; const vs = gl.createShader(gl.VERTEX_SHADER); gl.shaderSource(vs, VS); gl.compileShader(vs);
      for (const [k, src] of Object.entries(FS)) {
        const f = gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(f, HEAD + src); gl.compileShader(f);
        const p = gl.createProgram(); gl.attachShader(p, vs); gl.attachShader(p, f); gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.error('heat flow', k, gl.getShaderInfoLog(f) || gl.getProgramInfoLog(p)); gl.getExtension('WEBGL_lose_context')?.loseContext(); flat = true; return build(); }
        const U = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); U[a.name.replace('[0]', '')] = gl.getUniformLocation(p, a.name); }
        prog[k] = { p, U };
      }
      let bytes = 0;
      const tex = (w, h, i, f, t, data, filter = gl.LINEAR) => { const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b); gl.texImage2D(gl.TEXTURE_2D, 0, i, w, h, 0, f, t, data); return { x, w, h }; };
      const tgt = (w, h, i = gl.RGBA16F, f = gl.RGBA, b = 8) => { const a = tex(w, h, i, f, gl.HALF_FLOAT, null); a.f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, a.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, a.x, 0); bytes += w * h * b; return a; };
      const pair = (...a) => { const p = { a: tgt(...a), b: tgt(...a), swap() { [p.a, p.b] = [p.b, p.a]; } }; return p; };
      const S = simMaps(D, nx, ny), P = paint(D, clamp(cv.width / D.w * 1.15, 1.5, q === 'low' ? 2 : 5));
      const img = (c) => { const x = tex(1, 1, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.bindTexture(gl.TEXTURE_2D, x.x); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D); bytes += c.width * c.height * 5.33; return x; };
      R = { gl, cv, prog, nx, ny, tx, ty, cell: D.w / nx, q,
        air: tex(nx, ny, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, S.air, gl.NEAREST), solm: tex(nx, ny, gl.RGBA32F, gl.RGBA, gl.FLOAT, S.sol, gl.NEAREST), pipe: tex(PN, 3, gl.R16F, gl.RED, gl.FLOAT, new Float32Array(PN * 3)),
        vel: pair(nx, ny), prs: pair(nx, ny, gl.R16F, gl.RED, 2), div: tgt(nx, ny, gl.R16F, gl.RED, 2), sol: pair(nx, ny, gl.R16F, gl.RED, 2), tmp: pair(tx, ty, gl.R16F, gl.RED, 2),
        alb: img(P.ca), hgt: img(P.ch), mat: img(P.cm), vao: gl.createVertexArray() };
      R.mb = Math.round((bytes + nx * ny * 20) / 1048576);
      cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (R && R.cv === cv) { R = null; dirty = true; } });
      gl.bindVertexArray(R.vao);
      // start from a settled picture instead of a cold laptop
      for (let i = 0; i < 2; i++) { cur.t[i] = rd.t[i] ?? AMB + 10; cur.rpm[i] = rd.rpm[i] || 0; }
      for (let i = 0; i < 400; i++) pipes(0.1);
      upPipe(); for (let i = 0; i < 1600; i++) solid();
      for (let i = 0; i < (q === 'low' ? 60 : 110); i++) fluid(0.033);
      place(); return true;
    }
    function still(cv, dpr, gl) { // no usable graphics: the drawing with the readings on it
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; view.replaceChildren(c);
      const P = paint(D, cv.width / D.w); c.getContext('2d').drawImage(P.ca, 0, 0, cv.width, cv.height);
      R = { flat: true, cv: c, mb: 0, q: eff() }; place(); return true;
    }
    function free() { if (!R) return; const g = R.gl; R = null; g?.getExtension('WEBGL_lose_context')?.loseContext(); view.replaceChildren(); dirty = true; }

    // ---- one pass ----
    let clock = 0;
    function pass(k, out, t, set) {
      const { gl, prog } = R, p = prog[k], U = p.U;
      gl.useProgram(p.p); gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.f : null);
      const w = out ? out.w : R.cv.width, h = out ? out.h : R.cv.height; gl.viewport(0, 0, w, h);
      'ABCEFH'.split('').forEach((n, i) => { if (t[n] && U[n]) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t[n].x); gl.uniform1i(U[n], i); } });
      const src = t.F || out || { w, h };
      if (U.px) gl.uniform2f(U.px, 1 / src.w, 1 / src.h); if (U.dom) gl.uniform2f(U.dom, D.w, D.h); if (U.org) gl.uniform2f(U.org, D.x0, D.y0); if (U.time) gl.uniform1f(U.time, clock % 1000);
      if (U.fans) gl.uniform4fv(U.fans, FANS.flatMap((f, i) => [f.x, f.y, 0.13, cur.rpm[i] / RPM_MAX * 230])); // x, y, intake strength, exit speed
      if (set) set(gl, U);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function fluid(dt) {
      clock += dt;
      pass('curl', R.vel.b, { A: R.vel.a }, (g, U) => g.uniform4f(U.aux, 0, R.cell, 0, 0)); R.vel.swap();
      pass('vel', R.vel.b, { A: R.vel.a, B: R.air }, (g, U) => { g.uniform1f(U.dt, dt); g.uniform4f(U.aux, 16, R.cell, 0, 0); }); R.vel.swap();
      pass('div', R.div, { A: R.vel.a, B: R.air }, (g, U) => g.uniform4f(U.aux, 0, R.cell, 0, 0));
      for (let i = 0; i < (R.q === 'low' || slow ? 20 : 44); i++) { pass('prs', R.prs.b, { A: R.prs.a, B: R.div, C: R.air }); R.prs.swap(); }
      pass('sub', R.vel.b, { A: R.vel.a, B: R.prs.a, C: R.air }, (g, U) => g.uniform4f(U.aux, 0, R.cell, 0, 0)); R.vel.swap();
      const sub = R.q === 'low' ? 1 : slow ? 2 : 3; for (let i = 0; i < sub; i++) { pass('tmp', R.tmp.b, { A: R.tmp.a, B: R.vel.a, C: R.air, E: R.sol.a }, (g, U) => g.uniform1f(U.dt, dt / sub)); R.tmp.swap(); }
    }
    function solid() { pass('sol', R.sol.b, { A: R.sol.a, B: R.solm, C: R.pipe }, (g, U) => g.uniform4f(U.rd, cur.t[0] - AMB, cur.t[1] - AMB, 0, 0)); R.sol.swap(); }
    function pipes(dt) { // conduction along each pipe; chips feed it, moving air at the fins takes heat away
      const n = 60, D1 = 0.49;
      PIPES.forEach((_, p) => { const T = pipeT[p], N = PIPE_NODE[p];
        for (let s = 0; s < n; s++) { let prev = T[0]; for (let i = 0; i < PN; i++) { const c = T[i], l = i ? prev : c, r = i < PN - 1 ? T[i + 1] : c; let v = c + D1 * (l + r - 2 * c); const q = N[i]; if (q.chip >= 0) v += (cur.t[q.chip] - AMB - 3 - v) * 0.12; if (q.fan >= 0) v -= v * (0.00004 + 0.00022 * cur.rpm[q.fan] / RPM_MAX); else v -= v * 0.00003; prev = c; T[i] = v; } } });
    }
    function upPipe() { const a = new Float32Array(PN * 3); pipeT.forEach((t, i) => a.set(t, i * PN)); const gl = R.gl; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, R.pipe.x); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PN, 3, gl.RED, gl.FLOAT, a); }
    function draw() {
      pass('show', null, { A: R.alb, B: R.hgt, C: R.mat, E: R.sol.a, F: R.tmp.a }, (g, U) => { g.uniform2f(U.spin, cur.ang[0], cur.ang[1]); g.uniform4f(U.aux, cur.rpm[0] / 3000, cur.rpm[1] / 3000, 1, 0); });
      frames++;
    }
    function step(dt) {
      const k = dt ? 1 - Math.exp(-dt * 1.6) : 1;
      for (let i = 0; i < 2; i++) { cur.t[i] += ((rd.t[i] ?? AMB + 10) - cur.t[i]) * k; cur.rpm[i] += ((rd.rpm[i] || 0) - cur.rpm[i]) * k; cur.ang[i] = (cur.ang[i] + dt * cur.rpm[i] / 60 * 0.09 * Math.PI * 2) % (Math.PI * 2); }
      pipes(dt || 0.1); upPipe();
      for (let i = 0; i < (dt ? 8 : 200); i++) solid();
      if (dt) fluid(Math.min(dt, 0.05)); else if (cur.rpm[0] + cur.rpm[1] > 0) for (let i = 0; i < 12; i++) fluid(0.033);
    }

    // ---- labels ----
    const fmt = (n) => Math.round(n).toLocaleString('en-US');
    function text() {
      ['CPU', 'GPU'].forEach((n, i) => {
        const c = lab[`c${i}`], f = lab[`f${i}`];
        c.firstChild.textContent = `${n} ${rd.t[i] == null ? '--' : `${Math.round(rd.t[i])}°C`}`; c.lastChild.textContent = rd.w[i] == null ? '' : `${Math.round(rd.w[i])} W`;
        f.firstChild.textContent = rd.rpm[i] == null ? '-- rpm' : `${fmt(rd.rpm[i])} rpm`;
      });
    }
    function place() {
      const at = (e, x, y) => { e.style.left = `${(x - D.x0) / D.w * 100}%`; e.style.top = `${(y - D.y0) / D.h * 100}%`; };
      at(lab.c0, -37, 98); at(lab.c1, 40, 98); at(lab.f0, -121, 122); at(lab.f1, 121, 122);
      const r = host.getBoundingClientRect(); host.classList.toggle('hf-sm', r.width < 430 || r.height < 230);
    }

    // ---- run only while it can be seen ----
    const can = () => !document.hidden && seen && host.isConnected && host.offsetParent !== null && (!opt.gate || opt.gate());
    function loop(now) {
      raf = 0; if (!can()) return;
      const q = eff(), fps = q === 'full' ? (slow ? 15 : 30) : q === 'low' ? 10 : 0;
      if (fps && R && now - last < 1000 / fps - 3) { raf = requestAnimationFrame(loop); return; }
      const gap = (now - (last || now)) / 1000, dt = clamp(gap, 0, 0.1); last = now;
      // the laptop is busy with something else: do less work per second until the panel is next opened
      if (q === 'full' && R && gap < 1) { lag += (gap - lag) * 0.04; if (lag > (slow ? 0.16 : 0.07)) { slow++; lag = 0; } }
      if (dirty || !R || R.q !== q) { free(); if (!build()) return; dirty = false; if (!R.flat) draw(); }
      else if (!R.flat) { step(fps ? dt || 0.033 : 0); draw(); }
      if (fps && !R.flat) raf = requestAnimationFrame(loop);
    }
    const kick = () => { if (!raf && can()) raf = requestAnimationFrame(loop); };
    const watch = setInterval(() => { if (can()) { freeT = 0; if (eff() !== 'off' && !R?.flat) kick(); else if (!R) kick(); } else if (R && ++freeT >= 3) { free(); freeT = 0; slow = 0; lag = 0; last = 0; } }, 1000);
    const io = new IntersectionObserver((es) => { seen = es[es.length - 1].isIntersecting; kick(); }); io.observe(host);
    let rz = 0; const ro = new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(() => { if (!R) return kick(); const r = view.getBoundingClientRect(); if (!D || Math.abs(R.cv.clientWidth - R.cv.width / Math.min(R.q === 'full' ? 2 : 1, devicePixelRatio || 1)) > 3 || Math.abs(r.width / r.height - D.as) > 0.01) { dirty = true; kick(); } }, 250); }); ro.observe(host);
    text(); kick();
    return {
      set(t) {
        const was = JSON.stringify([rd.t, rd.rpm]);
        rd.t = [t.cpuTemp ?? null, t.gpuTemp ?? null]; rd.w = [t.cpuW ?? null, t.gpuW ?? null]; rd.rpm = [t.cpuRpm ?? null, t.gpuRpm ?? null]; text();
        if (eff() !== 'off' || was !== JSON.stringify([rd.t, rd.rpm])) kick(); // OFF redraws only for a new reading
      },
      mode(m) { mode = m; slow = 0; lag = 0; kick(); },
      stats: () => ({ live: !!R, flat: !!R?.flat, quality: R?.q || null, slow, mb: R?.mb || 0, grid: R && !R.flat ? [R.nx, R.ny, R.tx, R.ty] : null, frames, pipeEnds: pipeT.map((t) => [t[0], t[PN >> 1], t[PN - 1]].map((v) => Math.round(v + AMB))) }),
      destroy() { clearInterval(watch); io.disconnect(); ro.disconnect(); cancelAnimationFrame(raf); free(); host.innerHTML = ''; },
    };
  }
  window.HSHeatFlow = { create };
})();
