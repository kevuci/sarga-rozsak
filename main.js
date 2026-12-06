/*
 * Sárga rózsák — interaktív ASCII rózsacsokor
 *
 * A virág a klasszikus parametrikus 3D „MATLAB rose” felület. Minden képkockán
 * (forgási fázisonként gyorsítótárazva) z-pufferrel és fényezéssel vetítjük egy
 * karakterrácsra, ahogy a donut.c teszi. A rács minden cellája rugóra kötött
 * részecske: a kurzor szétlöki és „felhevíti” (glitch karakterek), lehűlve pedig
 * visszaugrik a helyére. A glifákat egy előre kirajzolt atlaszból másoljuk.
 */
(() => {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Beállítások
   * ------------------------------------------------------------------ */
  const TAU = Math.PI * 2;
  const RAMP = '.,-~:;=!*#$@';            // sötéttől a világosig
  const NL = RAMP.length;
  const NT = 4;                             // tónusok: külső szirom → belső bimbó
  const Q = 240;                            // forgási fázisok (gyorsítótár)
  const GREEN_CH = "|/\\-_()<>~'.,:;";
  const G_PIPE = 0, G_SLASH = 1, G_BACK = 2, G_DASH = 3, G_LT = 7, G_GT = 8;
  const NGS = 4;                            // zöld árnyalatok
  const GB = 64;                            // zöld kódok eltolása a rácsban
  const HOT_CH = '*+x%#&@$?!/\\|<>^~=:';
  const TUMBLE = ["'", '`', ',', '~'];       // hulló szirom „pörgése”
  const FONT = '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace';

  const ROSE_TONES = [
    [[0, '#3a2600'], [0.38, '#b58200'], [0.72, '#ffc81a'], [1, '#ffeb70']],
    [[0, '#382100'], [0.38, '#b97a00'], [0.72, '#ffbb12'], [1, '#ffe25e']],
    [[0, '#331900'], [0.38, '#b06400'], [0.72, '#ffa40c'], [1, '#ffd44a']],
    [[0, '#2b1000'], [0.38, '#9c4800'], [0.72, '#f58a08'], [1, '#ffc23a']],
  ];
  const GREENS = ['#15270b', '#26451a', '#3b6826', '#5f943a'];
  const HOTS = ['#ffcf40', '#ffeaa8', '#ffffff'];
  const PETAL_COLS = ['#ffd23a', '#ffe68a', '#f2a400'];

  const mq = (q) => !!(window.matchMedia && window.matchMedia(q).matches);
  const REDUCED = mq('(prefers-reduced-motion: reduce)');
  const TRAIL = REDUCED ? 1 : 0.55;         // <1 → foszforos utánvilágítás

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
  const norm3 = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
  // fény a képernyő terében (x→, y↓, z a néző felé): balra fentről, elölről
  const LIGHT = norm3(-0.5, -0.65, 0.58);
  const HALF = norm3(LIGHT[0], LIGHT[1], LIGHT[2] + 1);

  const stage = document.getElementById('stage');
  const glow = document.getElementById('glow');
  const ctx = stage.getContext('2d', { alpha: false });
  const gctx = glow.getContext('2d');
  const hint = document.getElementById('hint');
  const cursorEl = document.getElementById('cursor');

  /* ------------------------------------------------------------------ *
   * Állapot
   * ------------------------------------------------------------------ */
  let W = 0, H = 0, DPR = 1, FS = 12, CW = 7, CH = 13;
  let COLS = 0, ROWS = 0, N = 0, U = 1, CX = 0, CY = 0, BR = 100;
  let offX, offY, velX, velY, heat, gCode, gOwner, gWeight;
  let atlas, spX, spY, SW = 1, SH = 1;
  let roseId, greenId, hotId, petalId, dustId;
  let roses = [];
  let stemI, stemC, stemO, stemW, stemN = 0;
  let windX = new Float32Array(0), windY = new Float32Array(0);
  let petals = [], dust = [], rings = [], petalBase = 0;
  let time = 0, last = 0, lastInput = -1e9;

  const pointer = { x: -1e4, y: -1e4, vx: 0, vy: 0, t: 0, on: false };
  const ghost = { x: 0, y: 0, on: false };

  /* ------------------------------------------------------------------ *
   * Színek, atlasz
   * ------------------------------------------------------------------ */
  function hexRgb(h) {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function gradient(stops, t) {
    for (let i = 1; i < stops.length; i++) {
      if (t <= stops[i][0] || i === stops.length - 1) {
        const [t0, h0] = stops[i - 1];
        const [t1, h1] = stops[i];
        const k = clamp((t - t0) / (t1 - t0), 0, 1);
        const a = hexRgb(h0), b = hexRgb(h1);
        const m = (j) => Math.round(a[j] + (b[j] - a[j]) * k);
        return `rgb(${m(0)},${m(1)},${m(2)})`;
      }
    }
    return stops[0][1];
  }

  function buildAtlas() {
    const list = [];
    const add = (c, color, bold) => { list.push([c, color, bold]); return list.length - 1; };

    roseId = new Uint16Array(NT * NL);
    for (let t = 0; t < NT; t++) {
      for (let l = 0; l < NL; l++) {
        roseId[t * NL + l] = add(RAMP[l], gradient(ROSE_TONES[t], l / (NL - 1)), l >= NL - 2);
      }
    }
    greenId = new Uint16Array(GREEN_CH.length * NGS);
    for (let c = 0; c < GREEN_CH.length; c++) {
      for (let s = 0; s < NGS; s++) greenId[c * NGS + s] = add(GREEN_CH[c], GREENS[s], s === 3);
    }
    hotId = HOTS.map((col, s) => Uint16Array.from(HOT_CH, (c) => add(c, col, s > 0)));
    petalId = [];
    for (let k = 0; k < TUMBLE.length; k++) {
      for (let s = 0; s < PETAL_COLS.length; s++) petalId.push(add(TUMBLE[k], PETAL_COLS[s], true));
    }
    dustId = [add('.', '#574000', false), add('+', '#463300', false), add('*', '#6a4d00', false)];

    SW = Math.ceil(CW * DPR);
    SH = Math.ceil(CH * DPR);
    const per = 24;
    atlas = document.createElement('canvas');
    atlas.width = per * SW;
    atlas.height = Math.ceil(list.length / per) * SH;
    const a = atlas.getContext('2d');
    a.textAlign = 'center';
    a.textBaseline = 'middle';
    spX = new Uint16Array(list.length);
    spY = new Uint16Array(list.length);
    for (let k = 0; k < list.length; k++) {
      const [c, color, bold] = list[k];
      const x = (k % per) * SW, y = ((k / per) | 0) * SH;
      spX[k] = x;
      spY[k] = y;
      a.save();
      a.beginPath();
      a.rect(x, y, SW, SH);
      a.clip();
      a.font = `${bold ? 700 : 400} ${FS * DPR}px ${FONT}`;
      a.fillStyle = color;
      a.fillText(c, x + SW / 2, y + SH / 2 + FS * DPR * 0.05);
      a.restore();
    }
  }

  /* ------------------------------------------------------------------ *
   * A rózsa: szirmokból épített 3D modell
   * Minden szirom egy ívelt felületdarab egy kúp mentén: a tőtől a csúcsig
   * egyre jobban kinyílik, a belső gyűrűk kehelyszerűen összehajlanak, a
   * külsők széle visszahajlik. Középen spirálisan feltekeredő bimbó.
   * ------------------------------------------------------------------ */
  const RINGS = [
    // n: szirmok, rb: tő-sugár, L: hossz, f0/f1: nyílásszög tőnél/csúcsnál,
    // W: fél szélesség (radián), cup: <0 kehely, >0 visszahajló szél
    { n: 3, rb: 0.035, L: 0.46, f0: 0.04, f1: 0.16, W: 2.3, off: 0.0, cup: -0.3, spiral: true, tone: 3 },
    { n: 4, rb: 0.1, L: 0.56, f0: 0.16, f1: 0.48, W: 1.0, off: 0.5, cup: -0.5, tone: 3 },
    { n: 5, rb: 0.15, L: 0.64, f0: 0.34, f1: 0.98, W: 0.78, off: 1.1, cup: -0.3, tone: 2 },
    { n: 5, rb: 0.19, L: 0.7, f0: 0.6, f1: 1.5, W: 0.74, off: 0.4, cup: 0.5, tone: 1 },
    { n: 6, rb: 0.21, L: 0.7, f0: 0.95, f1: 1.95, W: 0.64, off: 0.9, cup: 0.9, tone: 0 },
  ];

  function makeMesh(S) {
    const P = [], NR = [], AO = [], TN = [], PID = [];
    const step = 0.45 * Math.min(CW, CH);
    let pid = 0;
    RINGS.forEach((R, ri) => {
      const ringShade = 1 - (0.24 * (RINGS.length - 1 - ri)) / RINGS.length;
      for (let p = 0; p < R.n; p++, pid++) {
        const rb = R.rb * (R.spiral ? 1 + 0.22 * p : 1);
        const L = R.L * (R.spiral ? 0.9 + 0.08 * p : rand(0.94, 1.06));
        const th0 = R.off + p * (R.spiral ? 2.25 : TAU / R.n) + rand(-0.12, 0.12);
        const ns = Math.ceil((L * S) / step) + 4;
        const nw = Math.ceil(clamp(((rb + L) * R.W * S) / (0.45 * CW), 10, 140));
        // a szirom „gerince”: (sugár, magasság) profil integrálva
        const rho = new Float32Array(ns), zz = new Float32Array(ns);
        let r = rb, z = 0;
        for (let i = 0; i < ns; i++) {
          const f = R.f0 + (R.f1 - R.f0) * Math.pow(i / (ns - 1), 1.6);
          rho[i] = r;
          zz[i] = z;
          r += (Math.sin(f) * L) / (ns - 1);
          z += (Math.cos(f) * L) / (ns - 1);
        }
        const g = new Float32Array(ns * nw * 3);
        for (let i = 0; i < ns; i++) {
          const s = i / (ns - 1);
          const hw = R.W * Math.pow(Math.sin(Math.PI * (0.1 + 0.8 * s)), 0.55) * (1 - 0.15 * s);
          for (let j = 0; j < nw; j++) {
            const w = (j / (nw - 1)) * 2 - 1;
            const th = th0 + w * hw;
            const curl = R.cup * w * w * L * 0.16 * (R.cup > 0 ? s * s : Math.sin(Math.PI * s));
            const rr = rho[i] + curl;
            const k = (i * nw + j) * 3;
            g[k] = rr * Math.cos(th);
            g[k + 1] = rr * Math.sin(th);
            g[k + 2] = zz[i] - (R.cup > 0 ? Math.abs(curl) * 0.6 : 0);
          }
        }
        for (let i = 0; i < ns; i++) {
          const i0 = i > 0 ? i - 1 : i, i1 = i < ns - 1 ? i + 1 : i;
          const ao = (0.35 + 0.65 * Math.pow(i / (ns - 1), 0.7)) * ringShade;
          for (let j = 0; j < nw; j++) {
            const j0 = j > 0 ? j - 1 : j, j1 = j < nw - 1 ? j + 1 : j;
            const a = (i0 * nw + j) * 3, b = (i1 * nw + j) * 3;
            const c = (i * nw + j0) * 3, d = (i * nw + j1) * 3;
            const ux = g[b] - g[a], uy = g[b + 1] - g[a + 1], uz = g[b + 2] - g[a + 2];
            const vx = g[d] - g[c], vy = g[d + 1] - g[c + 1], vz = g[d + 2] - g[c + 2];
            const nn = norm3(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
            const k = (i * nw + j) * 3;
            P.push(g[k], g[k + 1], g[k + 2]);
            NR.push(nn[0], nn[1], nn[2]);
            AO.push(ao);
            TN.push(R.tone);
            PID.push(pid + 1);
          }
        }
      }
    });
    const n = AO.length;
    const Pf = Float32Array.from(P);
    let rmax = 0, zmin = Infinity, zmax = -Infinity;
    for (let k = 0; k < n; k++) {
      const r = Math.hypot(Pf[k * 3], Pf[k * 3 + 1]), z = Pf[k * 3 + 2];
      if (r > rmax) rmax = r;
      if (z < zmin) zmin = z;
      if (z > zmax) zmax = z;
    }
    return {
      P: Pf, NR: Float32Array.from(NR), AO: Float32Array.from(AO),
      TN: Uint8Array.from(TN), PID: Uint8Array.from(PID), n, rmax, zmin, zmax,
    };
  }

  function makeRose(d, k) {
    const S = d.s * U;
    const mesh = makeMesh(S);
    const ce = Math.cos(d.e), se = Math.sin(d.e);
    const cr = Math.cos(d.roll), sr = Math.sin(d.roll);
    const upMin = mesh.zmin * ce - mesh.rmax * se;
    const upMax = mesh.zmax * ce + mesh.rmax * se;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [ux, uu] of [[-mesh.rmax, upMin], [mesh.rmax, upMin], [-mesh.rmax, upMax], [mesh.rmax, upMax]]) {
      const a = ux * S, b = -uu * S;
      const sx = a * cr - b * sr, sy = a * sr + b * cr;
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx);
      y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    }
    const px = CX + d.x * U, py = CY + d.y * U;
    const fx = px / CW, fy = py / CH;
    const mc = Math.ceil(-x0 / CW) + 2, mr = Math.ceil(-y0 / CH) + 2;
    const bw = mc + Math.ceil(Math.max(0, x1) / CW) + 3;
    const bh = mr + Math.ceil(Math.max(0, y1) / CH) + 3;
    return {
      k, S, mesh, ce, se, cr, sr, px, py, bw, bh,
      ax: fx - Math.floor(fx) + mc,
      ay: fy - Math.floor(fy) + mr,
      col0: Math.floor(fx) - mc,
      row0: Math.floor(fy) - mr,
      zb: new Float32Array(bw * bh),
      lb: new Float32Array(bw * bh),
      tb: new Uint8Array(bw * bh),
      pb: new Uint8Array(bw * bh),
      cb: new Uint8Array(bw * bh),
      frames: new Array(Q),
      angle: rand(0, TAU),
      spin: (TAU / rand(32, 48)) * (k % 2 ? -1 : 1) * (REDUCED ? 0.3 : 1),
      wph: rand(0, TAU),
      wamp: REDUCED ? 0 : S * 0.035,
    };
  }

  // egy forgási fázis kirajzolása a rózsa saját kis rácsába
  function buildFrame(r, q) {
    const { P, NR, AO, TN, PID, n } = r.mesh;
    const ang = (q / Q) * TAU;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const { ce, se, cr, sr, S, bw, bh, ax, ay, zb, lb, tb, pb, cb } = r;
    const icw = 1 / CW, ich = 1 / CH;
    const Lx = LIGHT[0], Ly = LIGHT[1], Lz = LIGHT[2];
    const Hx = HALF[0], Hy = HALF[1], Hz = HALF[2];
    const top = NL - 1;
    zb.fill(1e9);
    pb.fill(0);
    cb.fill(0);

    // 1) z-puffer: a legközelebbi szirompont fénye, tónusa és azonosítója cellánként
    for (let k = 0, k3 = 0; k < n; k++, k3 += 3) {
      const X = P[k3], Y = P[k3 + 1], Z = P[k3 + 2];
      const X1 = X * ca - Y * sa, Y1 = X * sa + Y * ca;
      const depth = Y1 * ce - Z * se;
      const up = Y1 * se + Z * ce;
      const sx0 = X1 * S, sy0 = -up * S;
      const sx = sx0 * cr - sy0 * sr, sy = sx0 * sr + sy0 * cr;
      const col = (sx * icw + ax) | 0, row = (sy * ich + ay) | 0;
      if (col < 0 || row < 0 || col >= bw || row >= bh) continue;
      const idx = row * bw + col;
      if (depth >= zb[idx]) continue;

      const nx = NR[k3], ny = NR[k3 + 1], nz = NR[k3 + 2];
      const n1x = nx * ca - ny * sa, n1y = nx * sa + ny * ca;
      let tx = n1x, ty = -(n1y * se + nz * ce), tz = -(n1y * ce - nz * se);
      if (tz < 0) { tx = -tx; ty = -ty; tz = -tz; } // kétoldalú szirom
      const rx = tx * cr - ty * sr, ry = tx * sr + ty * cr;
      let dif = rx * Lx + ry * Ly + tz * Lz;
      if (dif < 0) dif = 0;
      let sp = rx * Hx + ry * Hy + tz * Hz;
      sp = sp > 0 ? sp * sp : 0;
      sp *= sp; sp *= sp; sp *= sp;                // ^16
      zb[idx] = depth;
      lb[idx] = (0.08 + 0.84 * dif) * AO[k] + 0.22 * sp;
      tb[idx] = TN[k];
      pb[idx] = PID[k];
    }

    // 2) kontúr: a szirmok határán a hátsó cella elsötétül, az elülső perem felvillan
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const i = y * bw + x;
        const id = pb[i];
        if (!id) continue;
        const d = zb[i];
        let behind = false, rim = false;
        for (let s = 0; s < 4; s++) {
          const xx = s === 0 ? x + 1 : s === 1 ? x - 1 : x;
          const yy = s === 2 ? y + 1 : s === 3 ? y - 1 : y;
          if (xx < 0 || yy < 0 || xx >= bw || yy >= bh) { rim = true; continue; }
          const j = yy * bw + xx, o = pb[j];
          if (!o) { rim = true; continue; }
          if (o !== id) { if (zb[j] < d) behind = true; else rim = true; }
        }
        let lv;
        if (behind) lv = 0;
        else {
          lv = (Math.pow(lb[i] > 1 ? 1 : lb[i], 1.25) * top + 0.5) | 0;
          if (rim) lv += 1;
          if (lv > top) lv = top;
        }
        cb[i] = 1 + tb[i] * NL + lv;
      }
    }
    return cb.slice();
  }

  /* ------------------------------------------------------------------ *
   * Elrendezés: csokor, ami a képernyő arányához igazodik
   * ------------------------------------------------------------------ */
  function buildLayout() {
    const a = W / H;
    let defs;
    if (a >= 1.15) {
      U = Math.min(H * 0.98, W / 1.7);
      CX = W / 2;
      CY = H * 0.47;
      defs = [
        { x: -0.68, y: 0.26, s: 0.15, roll: -0.5, e: 0.95 },
        { x: 0.69, y: 0.22, s: 0.155, roll: 0.48, e: 0.92 },
        { x: -0.38, y: 0.13, s: 0.215, roll: -0.25, e: 0.88 },
        { x: 0.39, y: 0.1, s: 0.22, roll: 0.24, e: 0.86 },
        { x: 0.0, y: -0.02, s: 0.3, roll: 0.02, e: 0.82 },
      ];
    } else if (a >= 0.78) {
      U = Math.min(W / 1.25, H) * 0.98;
      CX = W / 2;
      CY = H * 0.48;
      defs = [
        { x: -0.48, y: 0.28, s: 0.13, roll: -0.52, e: 0.95 },
        { x: 0.49, y: 0.25, s: 0.135, roll: 0.5, e: 0.92 },
        { x: -0.3, y: 0.14, s: 0.2, roll: -0.28, e: 0.88 },
        { x: 0.31, y: 0.1, s: 0.205, roll: 0.26, e: 0.86 },
        { x: 0.0, y: -0.04, s: 0.29, roll: 0.0, e: 0.82 },
      ];
    } else {
      U = Math.min(W * 1.02, H * 0.68);
      CX = W / 2;
      CY = H * 0.5;
      defs = [
        { x: 0.17, y: -0.5, s: 0.165, roll: 0.2, e: 0.92 },
        { x: -0.25, y: 0.2, s: 0.19, roll: -0.34, e: 0.88 },
        { x: 0.25, y: 0.12, s: 0.2, roll: 0.32, e: 0.86 },
        { x: -0.02, y: -0.08, s: 0.3, roll: 0.03, e: 0.82 },
      ];
    }
    roses = defs.map((d, k) => makeRose(d, k));
    windX = new Float32Array(roses.length);
    windY = new Float32Array(roses.length);
  }

  // szárak, levelek, tüskék, csészelevelek — statikus cellalista
  function buildGreens() {
    const I = [], C = [], O = [], WT = [];
    const put = (col, row, ch, shade, owner, w) => {
      if (col < 0 || row < 0 || col >= COLS || row >= ROWS) return;
      I.push(row * COLS + col);
      C.push(GB + ch * NGS + shade);
      O.push(owner);
      WT.push(w);
    };
    const slope = (dx, dy) => {
      let a = Math.atan2(dy / CH, dx / CW);
      if (a < 0) a += Math.PI;
      const deg = a * 57.29578;
      if (deg < 22.5 || deg >= 157.5) return G_DASH;
      if (deg < 67.5) return G_BACK;
      if (deg < 112.5) return G_PIPE;
      return G_SLASH;
    };
    // levél: kontúr a szél érintőjének megfelelő karakterekkel, középen ér, belül halvány pöttyözés
    const leaf = (bx, by, phi, len, wk, owner, w) => {
      const cp = Math.cos(phi), sp = Math.sin(phi), wd = len * wk;
      const ex = bx + cp * len, ey = by + sp * len;
      const c0 = Math.floor((Math.min(bx, ex) - wd) / CW), c1 = Math.ceil((Math.max(bx, ex) + wd) / CW);
      const r0 = Math.floor((Math.min(by, ey) - wd) / CH), r1 = Math.ceil((Math.max(by, ey) + wd) / CH);
      const mid = 0.5 * (Math.abs(cp) * CH + Math.abs(sp) * CW);
      const midCh = slope(cp, sp);
      const hwAt = (s) => (s <= 0 || s >= 1 ? 0 : wd * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.8)), 0.85));
      for (let row = r0; row <= r1; row++) {
        for (let col = c0; col <= c1; col++) {
          const dx = (col + 0.5) * CW - bx, dy = (row + 0.5) * CH - by;
          const u = dx * cp + dy * sp, v = -dx * sp + dy * cp;
          if (u < 0 || u > len) continue;
          const s = u / len;
          const half = hwAt(s);
          const av = Math.abs(v);
          if (av < mid * 0.9 && s < 0.95) { put(col, row, midCh, 3, owner, w); continue; }
          if (av > half + mid * 0.35) continue;
          if (av > half - mid * 1.05) {
            const sg = v > 0 ? 1 : -1;
            const dh = (hwAt(s + 0.02) - hwAt(s - 0.02)) / (0.04 * len);
            put(col, row, slope(cp - sp * sg * dh, sp + cp * sg * dh), 2, owner, w);
            continue;
          }
          // belső erezet: ritka, a csúcs felé dőlő vonalkák
          const vein = ((u - av * 0.9) / (mid * 3.2)) % 1;
          if (vein > 0 && vein < 0.32) {
            const va = phi + (v > 0 ? 0.85 : -0.85);
            put(col, row, slope(Math.cos(va), Math.sin(va)), 1, owner, w);
          } else if ((col + row) % 2 === 0) {
            put(col, row, 11, 1, owner, w);
          }
        }
      }
    };

    const G = { x: W / 2, y: H + U * 0.1 };
    for (const r of roses) {
      const k = r.k;
      const B = { x: r.px, y: r.py };
      const dn = { x: -r.sr, y: r.cr };
      const dist = Math.hypot(G.x - B.x, G.y - B.y);
      const P1 = { x: B.x + dn.x * dist * 0.4, y: B.y + dn.y * dist * 0.4 };
      const P2 = { x: G.x + (B.x - G.x) * 0.22, y: G.y - dist * 0.4 };
      const bez = (t) => {
        const m = 1 - t, a = m * m * m, b = 3 * m * m * t, c = 3 * m * t * t, d = t * t * t;
        return { x: a * B.x + b * P1.x + c * P2.x + d * G.x, y: a * B.y + b * P1.y + c * P2.y + d * G.y };
      };
      const tan = (t) => {
        const m = 1 - t;
        return {
          x: 3 * m * m * (P1.x - B.x) + 6 * m * t * (P2.x - P1.x) + 3 * t * t * (G.x - P2.x),
          y: 3 * m * m * (P1.y - B.y) + 6 * m * t * (P2.y - P1.y) + 3 * t * t * (G.y - P2.y),
        };
      };
      const wAt = (t) => Math.pow(1 - t, 1.6);

      // levelek
      const side0 = k % 2 ? 1 : -1;
      [0.3 + rand(0, 0.08), 0.55 + rand(0, 0.08)].forEach((lt, j) => {
        const p = bez(lt), d = tan(lt);
        const back = Math.atan2(-d.y, -d.x);
        const side = j % 2 ? -side0 : side0;
        leaf(p.x, p.y, back + side * rand(0.8, 1.1), r.S * (0.58 - j * 0.08), 0.34, k, wAt(lt));
      });

      // szár
      const thick = r.S / CW > 20;
      const steps = Math.ceil((dist / Math.min(CW, CH)) * 3);
      let lc = -1e9, lr = -1e9;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps, p = bez(t);
        const col = Math.floor(p.x / CW), row = Math.floor(p.y / CH);
        if (col === lc && row === lr) continue;
        lc = col;
        lr = row;
        const d = tan(t), ch = slope(d.x, d.y), w = wAt(t);
        const shade = t < 0.1 ? 3 : (col * 7 + row * 3) % 5 === 0 ? 1 : 2;
        put(col, row, ch, shade, k, w);
        if (thick) {
          if (ch === G_DASH) put(col, row + 1, ch, 1, k, w);
          else put(col + 1, row, ch, 1, k, w);
        }
      }

      // tüskék
      [0.2, 0.38, 0.6, 0.78].forEach((tt, j) => {
        const p = bez(tt + rand(-0.03, 0.03));
        const col = Math.floor(p.x / CW), row = Math.floor(p.y / CH);
        if (j % 2) put(col + (thick ? 2 : 1), row, G_GT, 2, k, wAt(tt));
        else put(col - 1, row, G_LT, 2, k, wAt(tt));
      });

      // csészelevelek a virág tövénél
      const down = Math.atan2(dn.y, dn.x);
      const sb = { x: B.x + dn.x * r.S * 0.5, y: B.y + dn.y * r.S * 0.5 };
      for (const o of [-1.0, -0.45, 0.45, 1.0]) {
        leaf(sb.x, sb.y, down + o, r.S * rand(0.22, 0.3), 0.24, k, 1);
      }
    }
    stemN = I.length;
    stemI = Int32Array.from(I);
    stemC = Uint8Array.from(C);
    stemO = Uint8Array.from(O);
    stemW = Float32Array.from(WT);
  }

  /* ------------------------------------------------------------------ *
   * Szálló szirmok, por
   * ------------------------------------------------------------------ */
  function spawnPetal(p, scatter) {
    if (!scatter && roses.length && Math.random() < 0.4) {
      const r = roses[(Math.random() * roses.length) | 0];
      p.x = r.px + rand(-0.6, 0.6) * r.S;
      p.y = r.py - r.S * rand(0.4, 1.1);
      p.vy = rand(0.05, 0.3);
    } else {
      p.x = rand(-0.05, 1.05) * W;
      p.y = scatter ? rand(0, H) : rand(-60, -12);
      p.vy = rand(0.2, 0.7);
    }
    p.vx = rand(-0.3, 0.3);
    p.term = rand(0.3, 0.85);
    p.ph = rand(0, TAU);
    p.sp = rand(0.5, 1.6);
    p.col = (Math.random() * PETAL_COLS.length) | 0;
    p.a = rand(0.3, 0.85);
    return p;
  }

  function initParticles() {
    petalBase = REDUCED ? 10 : clamp(Math.round((W * H) / 24000), 16, 80);
    petals = [];
    for (let i = 0; i < petalBase; i++) petals.push(spawnPetal({}, true));
    dust = [];
    const dc = clamp(Math.round((W * H) / 9000), 30, 260);
    for (let i = 0; i < dc; i++) {
      const r = Math.random();
      dust.push({
        x: rand(0, W), y: rand(0, H), ph: rand(0, TAU), sp: rand(0.4, 1.6),
        id: dustId[r < 0.78 ? 0 : r < 0.93 ? 1 : 2],
      });
    }
    rings = [];
  }

  /* ------------------------------------------------------------------ *
   * Fizika
   * ------------------------------------------------------------------ */
  // ecset: a kurzor körüli cellákat kilöki, sodorja, örvényt kavar
  function brush(mx, my, vx, vy, strength, dt) {
    const R = BR, R2 = R * R, iR = 1 / R;
    const sp = Math.min(Math.hypot(vx, vy), 32);
    const push = (0.22 + sp * 0.2) * strength;
    const heatGain = Math.max(0, sp - 2.5) * 0.028 * strength;
    const c0 = Math.max(0, Math.floor((mx - R) / CW)), c1 = Math.min(COLS - 1, Math.ceil((mx + R) / CW));
    const r0 = Math.max(0, Math.floor((my - R) / CH)), r1 = Math.min(ROWS - 1, Math.ceil((my + R) / CH));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = r * COLS + c;
        const dx = c * CW + CW * 0.5 + offX[i] - mx;
        const dy = r * CH + CH * 0.5 + offY[i] - my;
        const d2 = dx * dx + dy * dy;
        if (d2 >= R2) continue;
        const d = Math.sqrt(d2) + 1e-3;
        let f = 1 - d * iR;
        f *= f;
        const nx = dx / d, ny = dy / d;
        velX[i] += (nx * push + vx * 0.1 - ny * sp * 0.04) * f * dt;
        velY[i] += (ny * push + vy * 0.1 + nx * sp * 0.04) * f * dt;
        if (heatGain > 0) {
          const h = heat[i] + heatGain * f * dt;
          heat[i] = h > 1 ? 1 : h;
        }
      }
    }
  }

  // kattintás: lökéshullám
  function burst(x, y, power) {
    const R = clamp(Math.min(W, H) * 0.45, 160, 520), R2 = R * R;
    const c0 = Math.max(0, Math.floor((x - R) / CW)), c1 = Math.min(COLS - 1, Math.ceil((x + R) / CW));
    const r0 = Math.max(0, Math.floor((y - R) / CH)), r1 = Math.min(ROWS - 1, Math.ceil((y + R) / CH));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = r * COLS + c;
        const dx = c * CW + CW * 0.5 + offX[i] - x;
        const dy = r * CH + CH * 0.5 + offY[i] - y;
        const d2 = dx * dx + dy * dy;
        if (d2 > R2) continue;
        const d = Math.sqrt(d2) + 0.5, f = 1 - d / R;
        const imp = power * 24 * f * f * rand(0.7, 1.3);
        velX[i] += (dx / d) * imp;
        velY[i] += (dy / d) * imp;
        const h = heat[i] + f * 1.3;
        heat[i] = h > 1 ? 1 : h;
      }
    }
    rings.push({ x, y, t: 0, R: R * 0.9, rot: rand(0, TAU) });
    if (!REDUCED) {
      for (let j = 0; j < 14; j++) {
        const p = spawnPetal({}, true);
        const a = rand(0, TAU), s = rand(2, 7);
        p.x = x; p.y = y; p.vx = Math.cos(a) * s; p.vy = Math.sin(a) * s;
        petals.push(p);
      }
      if (petals.length > petalBase * 3) petals.splice(0, petals.length - petalBase * 3);
    }
  }

  // minden cella rugón: forró cella lazán lebeg, lehűlve visszaugrik
  function physics(dt) {
    const hd = Math.pow(0.966, dt);
    for (let i = 0; i < N; i++) {
      let h = heat[i], ox = offX[i], oy = offY[i], vx = velX[i], vy = velY[i];
      if (h === 0 && ox === 0 && oy === 0 && vx === 0 && vy === 0) continue;
      const cold = 1 - h;
      const k = 0.055 * (0.05 + 0.95 * cold * cold) * dt;
      vx -= ox * k;
      vy -= oy * k;
      const damp = 1 - (0.16 - 0.12 * h) * dt;
      vx *= damp;
      vy *= damp;
      ox += vx * dt;
      oy += vy * dt;
      h *= hd;
      if (h < 0.004) h = 0;
      if (h === 0 && ox * ox + oy * oy < 0.01 && vx * vx + vy * vy < 0.01) { ox = 0; oy = 0; vx = 0; vy = 0; }
      heat[i] = h; offX[i] = ox; offY[i] = oy; velX[i] = vx; velY[i] = vy;
    }
  }

  function scatterAll(strength) {
    const M = Math.max(W, H) * 0.75 * strength;
    for (let i = 0; i < N; i++) {
      const a = rand(0, TAU), d = (0.2 + 0.8 * Math.sqrt(Math.random())) * M;
      offX[i] = Math.cos(a) * d;
      offY[i] = Math.sin(a) * d;
      velX[i] = 0;
      velY[i] = 0;
      heat[i] = rand(0.75, 1);
    }
  }

  function update(dt) {
    const now = performance.now();
    for (const r of roses) {
      r.angle += (r.spin * dt) / 60;
      windX[r.k] = r.wamp * (Math.sin(time * 0.55 + r.wph) + 0.4 * Math.sin(time * 1.37 + r.wph * 1.7));
      windY[r.k] = r.wamp * 0.22 * Math.sin(time * 0.83 + r.wph);
    }

    if (pointer.on) {
      brush(pointer.x, pointer.y, pointer.vx, pointer.vy, 1, dt);
      const dec = Math.pow(0.8, dt);
      pointer.vx *= dec;
      pointer.vy *= dec;
    }

    // tétlenség: láthatatlan szellő sodródik át a csokron
    if (!REDUCED && now - lastInput > 6500) {
      const gx = CX + U * 0.7 * Math.sin(time * 0.19);
      const gy = CY - U * 0.12 + U * 0.2 * Math.sin(time * 0.31 + 1.3);
      if (!ghost.on) { ghost.on = true; ghost.x = gx; ghost.y = gy; }
      brush(gx, gy, (gx - ghost.x) / dt, (gy - ghost.y) / dt, 0.7, dt);
      ghost.x = gx;
      ghost.y = gy;
    } else {
      ghost.on = false;
    }

    physics(dt);

    const wind = 0.15 * Math.sin(time * 0.4);
    const PR = BR * 1.3;
    for (let j = petals.length - 1; j >= 0; j--) {
      const p = petals[j];
      p.vy += (p.term - p.vy) * 0.02 * dt;
      p.vx += (wind - p.vx) * 0.02 * dt;
      if (pointer.on) {
        const dx = p.x - pointer.x, dy = p.y - pointer.y, d = Math.hypot(dx, dy) + 1e-3;
        if (d < PR) {
          const f = (1 - d / PR) ** 2;
          const sp = Math.min(Math.hypot(pointer.vx, pointer.vy), 30);
          p.vx += ((dx / d) * (1.2 + sp * 0.15) + pointer.vx * 0.15) * f * dt;
          p.vy += ((dy / d) * (1.2 + sp * 0.15) + pointer.vy * 0.15) * f * dt;
        }
      }
      p.x += (p.vx + Math.sin(time * p.sp + p.ph) * 0.45) * dt;
      p.y += p.vy * dt;
      if (p.y > H + 30 || p.y < -200 || p.x < -80 || p.x > W + 80) {
        if (petals.length > petalBase) petals.splice(j, 1);
        else spawnPetal(p, false);
      }
    }
  }

  /* ------------------------------------------------------------------ *
   * Kompozíció és rajzolás
   * ------------------------------------------------------------------ */
  function compose() {
    gCode.fill(0);
    for (let k = 0; k < stemN; k++) {
      const i = stemI[k];
      gCode[i] = stemC[k];
      gOwner[i] = stemO[k];
      gWeight[i] = stemW[k];
    }
    for (const r of roses) {
      let q = Math.floor((r.angle / TAU) * Q) % Q;
      if (q < 0) q += Q;
      const f = r.frames[q] || (r.frames[q] = buildFrame(r, q));
      const { bw, bh, col0, row0, k } = r;
      for (let y = 0; y < bh; y++) {
        const gr = row0 + y;
        if (gr < 0 || gr >= ROWS) continue;
        const base = gr * COLS, fb = y * bw;
        for (let x = 0; x < bw; x++) {
          const v = f[fb + x];
          if (!v) continue;
          const gc = col0 + x;
          if (gc < 0 || gc >= COLS) continue;
          const i = base + gc;
          gCode[i] = v;
          gOwner[i] = k;
          gWeight[i] = 1;
        }
      }
    }
  }

  function draw(dt) {
    ctx.globalAlpha = 1;
    ctx.fillStyle = TRAIL >= 1 ? '#000' : `rgba(0,0,0,${TRAIL})`;
    ctx.fillRect(0, 0, stage.width, stage.height);

    // pislákoló por
    for (const d of dust) {
      const tw = Math.sin(time * d.sp + d.ph);
      if (tw < 0.25) continue;
      ctx.globalAlpha = (tw - 0.25) * 0.75;
      ctx.drawImage(atlas, spX[d.id], spY[d.id], SW, SH, Math.round(d.x * DPR), Math.round(d.y * DPR), SW, SH);
    }
    ctx.globalAlpha = 1;

    // karakterrács
    const spot = pointer.on;
    const SR = BR * 2, SR2 = SR * SR;
    const pmx = pointer.x, pmy = pointer.y;
    const tbase = time * 14;
    const maxX = W + CW, maxY = H + CH;
    for (let r = 0; r < ROWS; r++) {
      const rowY = r * CH;
      for (let c = 0; c < COLS; c++) {
        const i = r * COLS + c;
        const code = gCode[i];
        if (!code) continue;
        const o = gOwner[i], w = gWeight[i];
        const x = c * CW + offX[i] + windX[o] * w;
        const y = rowY + offY[i] + windY[o] * w;
        if (x < -CW || y < -CH || x > maxX || y > maxY) continue;
        const h = heat[i];
        let id;
        if (code < GB) {
          if (h > 0.3) {
            const hs = hotId[h > 0.72 ? 2 : h > 0.48 ? 1 : 0];
            let hh = Math.imul(i, 0x9e3779b1) ^ Math.imul((tbase + (i & 7) * 0.125) | 0, 0x85ebca77);
            hh ^= hh >>> 15;
            id = hs[(hh >>> 0) % hs.length];
          } else {
            const tn = ((code - 1) / NL) | 0;
            let lv = (code - 1) % NL;
            if (spot) {
              const dx = c * CW - pmx, dy = rowY - pmy, d2 = dx * dx + dy * dy;
              if (d2 < SR2) {
                const f = 1 - Math.sqrt(d2) / SR;
                lv += (3.4 * f * f) | 0;
                if (lv > NL - 1) lv = NL - 1;
              }
            }
            id = roseId[tn * NL + lv];
          }
        } else {
          let g = code - GB;
          if (h > 0.4 && (g % NGS) < NGS - 1) g += 1; // felkavart levél kicsit világosabb
          id = greenId[g];
        }
        ctx.drawImage(atlas, spX[id], spY[id], SW, SH, Math.round(x * DPR), Math.round(y * DPR), SW, SH);
      }
    }

    // szirmok
    const np = PETAL_COLS.length;
    for (const p of petals) {
      const k = ((time * p.sp * 2.2 + p.ph) | 0) & 3;
      const id = petalId[k * np + p.col];
      ctx.globalAlpha = p.a;
      ctx.drawImage(atlas, spX[id], spY[id], SW, SH, Math.round(p.x * DPR), Math.round(p.y * DPR), SW, SH);
    }

    // lökéshullám-gyűrűk karakterekből
    for (let j = rings.length - 1; j >= 0; j--) {
      const g = rings[j];
      g.t += dt / 60;
      const T = 0.9;
      if (g.t >= T) { rings.splice(j, 1); continue; }
      const e = 1 - Math.pow(1 - g.t / T, 3);
      const rad = g.R * e;
      const n = clamp(Math.round((TAU * rad) / (CW * 1.9)), 8, 260);
      ctx.globalAlpha = (1 - g.t / T) * 0.85;
      for (let s = 0; s < n; s++) {
        const a = (s / n) * TAU + g.rot;
        const id = hotId[s % 3 === 0 ? 2 : 1][s % 2];
        ctx.drawImage(atlas, spX[id], spY[id], SW, SH,
          Math.round((g.x + Math.cos(a) * rad - CW / 2) * DPR),
          Math.round((g.y + Math.sin(a) * rad - CH / 2) * DPR), SW, SH);
      }
    }
    ctx.globalAlpha = 1;

    // bloom
    gctx.clearRect(0, 0, glow.width, glow.height);
    gctx.drawImage(stage, 0, 0, glow.width, glow.height);
  }

  /* ------------------------------------------------------------------ *
   * Indítás, méretezés
   * ------------------------------------------------------------------ */
  function init(introStrength) {
    W = Math.max(1, window.innerWidth);
    H = Math.max(1, window.innerHeight);
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    FS = clamp(Math.round(Math.min(W, H) / 64), 7, 15);
    ctx.font = `400 ${FS}px ${FONT}`;
    CW = ctx.measureText('M').width || FS * 0.6;
    CH = FS * 1.1;
    COLS = Math.ceil(W / CW) + 1;
    ROWS = Math.ceil(H / CH) + 1;
    N = COLS * ROWS;
    BR = clamp(Math.min(W, H) * 0.13, 60, 160);

    stage.width = Math.round(W * DPR);
    stage.height = Math.round(H * DPR);
    stage.style.width = `${W}px`;
    stage.style.height = `${H}px`;
    glow.width = Math.ceil(W / 3);
    glow.height = Math.ceil(H / 3);
    glow.style.width = `${W}px`;
    glow.style.height = `${H}px`;

    offX = new Float32Array(N);
    offY = new Float32Array(N);
    velX = new Float32Array(N);
    velY = new Float32Array(N);
    heat = new Float32Array(N);
    gCode = new Uint8Array(N);
    gOwner = new Uint8Array(N);
    gWeight = new Float32Array(N);

    buildAtlas();
    buildLayout();
    buildGreens();
    initParticles();

    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, stage.width, stage.height);
    if (!REDUCED && introStrength > 0) scatterAll(introStrength);
  }

  function loop(ts) {
    requestAnimationFrame(loop);
    if (!last) { last = ts; return; }
    let dt = (ts - last) / 16.6667;
    last = ts;
    if (dt <= 0) return;
    if (dt > 3) dt = 3;
    time += dt / 60;
    update(dt);
    compose();
    draw(dt);
  }

  /* ------------------------------------------------------------------ *
   * Bemenet
   * ------------------------------------------------------------------ */
  let hintState = 0, firstMove = false;
  function dismissHint() {
    if (hintState === 2) return;
    hintState = 2;
    hint.classList.add('gone');
  }
  function noteInteraction() {
    if (firstMove) return;
    firstMove = true;
    setTimeout(dismissHint, 3500);
  }

  function onMove(e) {
    const now = performance.now();
    const x = e.clientX, y = e.clientY;
    if (pointer.on) {
      const dt = clamp((now - pointer.t) / 16.6667, 0.25, 4);
      pointer.vx = pointer.vx * 0.4 + ((x - pointer.x) / dt) * 0.6;
      pointer.vy = pointer.vy * 0.4 + ((y - pointer.y) / dt) * 0.6;
    } else {
      pointer.vx = 0;
      pointer.vy = 0;
    }
    pointer.x = x;
    pointer.y = y;
    pointer.t = now;
    pointer.on = true;
    lastInput = now;
    if (cursorEl && e.pointerType === 'mouse') {
      cursorEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      cursorEl.classList.add('on');
    }
    noteInteraction();
  }

  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', (e) => {
    onMove(e);
    burst(e.clientX, e.clientY, 1);
    if (cursorEl) cursorEl.classList.add('down');
    dismissHint();
  });
  const release = (e) => {
    if (cursorEl) cursorEl.classList.remove('down');
    if (e.pointerType !== 'mouse') pointer.on = false;
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  window.addEventListener('mouseout', (e) => {
    if (!e.relatedTarget) {
      pointer.on = false;
      if (cursorEl) cursorEl.classList.remove('on');
    }
  });
  window.addEventListener('blur', () => { pointer.on = false; });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.key === 'Enter') {
      e.preventDefault();
      burst(CX, CY - U * 0.15, 1.1);
      lastInput = performance.now();
    }
  });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const big = Math.abs(window.innerWidth - W) > 40 || Math.abs(window.innerHeight - H) > 140;
      init(big ? 0.3 : 0);
    }, 160);
  });

  async function start() {
    try {
      if (document.fonts && document.fonts.load) {
        await Promise.race([
          Promise.all([
            document.fonts.load('400 16px "JetBrains Mono"'),
            document.fonts.load('700 16px "JetBrains Mono"'),
          ]),
          new Promise((r) => setTimeout(r, 1800)),
        ]);
      }
    } catch (_) { /* rendszer-monospace marad */ }
    init(1);
    requestAnimationFrame(loop);
    setTimeout(() => { if (hintState === 0) { hintState = 1; hint.classList.add('show'); } }, 1700);
    setTimeout(dismissHint, 16000);
  }

  start();
})();
