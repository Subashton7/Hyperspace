// JACK IN: the one list of messages a guest's phone may send, and how each is checked. Plain Node, no DOM, no
// Electron, no HYPERSPACE. Anything that does not match EXACTLY (type, keys, ranges) is dropped before it reaches
// the room; numbers are clamped, never trusted. Guest text (the name) is cut down to letters, digits and a few
// marks here, and is only ever drawn as text (textContent / canvas), never as html.
'use strict';

const MAX_MSG = 160;            // bytes in one message from a phone (the biggest real one is about 60)
const MAX_NAME = 12;            // characters in a guest name
const SCENES = ['MATRIX RAIN', 'FLOWER OF LIFE', 'HYPER TUNNEL', 'MANDALA', 'MERKABA', 'CYMATICS', 'CODE MOUNTAINS', 'GOLDEN SPIRAL', 'LIQUID LIGHT', 'FRACTAL GATE'];
const GLYPHS = ['▲', '●', '■', '◆', '★', '✚', '✦', '☽', '♥', '☀', '✿', '♣'];
const GAMES = ['tug', 'beat', 'last', 'draw', 'wall', 'zap'];
const GAME_NAMES = { tug: 'TUG OF WAR', beat: 'BEAT TAP', last: 'LAST ONE STANDING', draw: 'DRAW IT', wall: 'FIREWALL', zap: 'REFLEX' };
const TOKEN_RE = /^[0-9a-f]{32}$/;

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const int = (v, lo, hi) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const r3 = (v) => Math.round(v * 1000) / 1000;

// Letters, digits (any language), space and . _ - ! ? only. No marks, no control or direction characters, no emoji.
function cleanName(raw) {
  let s = typeof raw === 'string' ? raw.slice(0, 80) : '';
  try { s = s.normalize('NFKC'); } catch { s = ''; }
  s = s.replace(/[ᅟᅠㅤﾠ឴឵⠀]/g, '').replace(/[^\p{L}\p{N} ._!?-]/gu, '').replace(/\s+/g, ' ').trim();
  s = Array.from(s).slice(0, MAX_NAME).join('').trim();
  return s;
}

// JSON text -> a clean message { t, ... } or null. Exactly the listed keys, nothing else.
function parse(text) {
  if (typeof text !== 'string' || text.length > MAX_MSG) return null;
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const keys = Object.keys(o);
  const only = (...allowed) => keys.length <= allowed.length + 1 && keys.every((k) => k === 't' || allowed.includes(k));
  const t = o.t;
  switch (t) {
    case 'hi': // join: a name, and the rejoin token if this phone had one
      if (!only('n', 'k')) return null;
      if (o.n !== undefined && typeof o.n !== 'string') return null;
      if (o.k !== undefined && !(typeof o.k === 'string' && TOKEN_RE.test(o.k))) return null;
      return { t, n: cleanName(o.n), k: o.k || '' };
    case 'p': // a finger on the paint pad: s 1 = down, 0 = move, 2 = up
      if (!only('x', 'y', 's') || !num(o.x) || !num(o.y) || !int(o.s, 0, 2)) return null;
      return { t, x: r3(clamp(o.x, 0, 1)), y: r3(clamp(o.y, 0, 1)), s: o.s };
    case 'f': // a flick: where it ended and which way (dx, dy, power v)
      if (!only('x', 'y', 'dx', 'dy', 'v') || !num(o.x) || !num(o.y) || !num(o.dx) || !num(o.dy) || !num(o.v)) return null;
      return { t, x: r3(clamp(o.x, 0, 1)), y: r3(clamp(o.y, 0, 1)), dx: r3(clamp(o.dx, -1, 1)), dy: r3(clamp(o.dy, -1, 1)), v: r3(clamp(o.v, 0, 1)) };
    case 'c': // DROP button: 1 = pressed, 0 = released (the room times the hold itself)
      if (!only('on') || !int(o.on, 0, 1)) return null;
      return { t, on: o.on };
    case 'v': // vote for scene number i
      if (!only('i') || !int(o.i, 0, SCENES.length - 1)) return null;
      return { t, i: o.i };
    case 'tap': // a tap in a game; i = which shape pad (0-3) in LAST ONE STANDING, 0 elsewhere
      if (!only('i') || (o.i !== undefined && !int(o.i, 0, 3))) return null;
      return { t, i: o.i || 0 };
    case 'pg': // answer to the room's ping (n = the number it sent)
      if (!only('n') || !int(o.n, 0, 0x7fffffff)) return null;
      return { t, n: o.n };
    default: return null;
  }
}

module.exports = { MAX_MSG, MAX_NAME, SCENES, GLYPHS, GAMES, GAME_NAMES, TOKEN_RE, parse, cleanName, clamp };
