/* Franchise Tycoon — mini-games. One short arcade game per building type.
   Each game is a plain object: update(dt), draw(ctx), down(x, y), up(), key('L'|'R'), plus `done` and `score`.
   The rules of what a score is worth (medals, tries, boosts) live in engine.js; this file is only the play. */
(function (root) {
  'use strict';
  const FT = (root.FT = root.FT || {});
  const W = 360, H = 440;
  const FONT = '"Barlow Condensed", "Arial Narrow", sans-serif';
  const INK = '#0f1622', TEXT = '#efe8d8', MUTED = '#93a2b5', GOLD = '#ffd685', GOOD = '#63d391', BAD = '#ff8271';
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  function txt(c, s, x, y, size, col, align) {
    c.font = '700 ' + size + 'px ' + FONT; c.fillStyle = col || TEXT; c.textAlign = align || 'center'; c.textBaseline = 'middle'; c.fillText(s, x, y);
  }
  function rect(c, x, y, w, h, fill, r) {
    c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, r || 0); else c.rect(x, y, w, h); c.fillStyle = fill; c.fill();
  }
  function timerBar(c, frac, col) { rect(c, 20, 14, W - 40, 8, '#1e2a3b', 4); rect(c, 20, 14, (W - 40) * clamp(frac, 0, 1), 8, col || GOLD, 4); }

  const GAMES = {
    // ---- Fan Plaza: time the aim, then the power, against the wind -------------------------
    kick(env) {
      const hw = [0.34, 0.3, 0.26, 0.22, 0.18];
      const g = { done: false, score: 0, n: 0, phase: 'aim', a: 0, p: 0, t: 0, wind: 0, fly: 0, end: 0, msg: '', made: false };
      const next = () => { g.phase = 'aim'; g.t = env.rnd() * 6; g.wind = Math.round((env.rnd() * 2 - 1) * 10) / 10; };
      next();
      g.update = (dt) => {
        g.t += dt;
        if (g.phase === 'aim') g.a = Math.sin(g.t * (2.4 + g.n * 0.5));
        else if (g.phase === 'power') g.p = (Math.sin(g.t * (3.2 + g.n * 0.4)) + 1) / 2;
        else if (g.phase === 'fly') { g.fly += dt / 0.9; if (g.fly >= 1) { g.phase = 'show'; g.t = 0; } }
        else if (g.t > 0.8) { g.n++; if (g.n >= 5) { g.n = 4; g.done = true; } else next(); }
      };
      g.down = () => {
        if (g.phase === 'aim') { g.phase = 'power'; g.t = env.rnd() * 6; }
        else if (g.phase === 'power') {
          g.phase = 'fly'; g.fly = 0;
          g.end = g.a + g.wind * 0.3 + (g.p > 0.93 ? (env.rnd() - 0.5) * 0.9 : 0);
          g.made = Math.abs(g.end) < hw[g.n] && g.p >= 0.5;
          if (g.made) g.score++;
          g.msg = g.made ? "IT'S GOOD!" : g.p < 0.5 ? 'SHORT!' : 'NO GOOD';
        }
      };
      g.up = g.key = () => {};
      g.draw = (c) => {
        c.fillStyle = '#2f7a4a'; c.fillRect(0, 0, W, H);
        for (let i = 0; i < 7; i++) { c.fillStyle = i % 2 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.05)'; c.fillRect(0, 150 + i * 34, W, 34); }
        c.fillStyle = '#6fb1e0'; c.fillRect(0, 0, W, 150);
        const pw = hw[g.n] * 150, cx = W / 2;
        c.strokeStyle = '#f2d24a'; c.lineWidth = 5; c.lineCap = 'round';
        c.beginPath(); c.moveTo(cx - pw, 50); c.lineTo(cx - pw, 122); c.lineTo(cx + pw, 122); c.lineTo(cx + pw, 50); c.moveTo(cx, 122); c.lineTo(cx, 152); c.stroke();
        txt(c, 'KICK ' + (g.n + 1) + ' OF 5   ·   MADE ' + g.score, cx, 22, 17, INK);
        const wv = g.wind;
        txt(c, wv === 0 ? 'NO WIND' : 'WIND ' + (wv > 0 ? '→' : '←') + ' ' + Math.abs(wv * 10).toFixed(0), cx, 166, 15, TEXT);
        let bx = cx, by = 356, s = 11;
        if (g.phase === 'fly' || g.phase === 'show') { const f = g.phase === 'show' ? 1 : g.fly; bx = cx + g.end * 150 * f; by = 356 - 250 * f - Math.sin(Math.PI * f) * 46; s = 11 - 6 * f; }
        c.fillStyle = '#7a4a2a'; c.beginPath(); c.ellipse(bx, by, s * 0.7, s, 0, 0, 7); c.fill();
        c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(bx, by - s * 0.5); c.lineTo(bx, by + s * 0.5); c.stroke();
        // aim meter with the zone that will score once the wind is counted
        rect(c, 30, 396, 300, 16, '#1e2a3b', 8);
        const zc = cx - g.wind * 0.3 * 150, zw = hw[g.n] * 150;
        rect(c, clamp(zc - zw, 30, 330), 396, clamp(zc + zw, 30, 330) - clamp(zc - zw, 30, 330), 16, 'rgba(99,211,145,.55)', 8);
        rect(c, cx + g.a * 150 - 3, 390, 6, 28, g.phase === 'aim' ? '#fff' : GOLD, 3);
        rect(c, 334, 190, 14, 190, '#1e2a3b', 7); rect(c, 334, 190 + 190 * 0.07, 14, 190 * 0.43, 'rgba(99,211,145,.55)', 7);
        if (g.phase !== 'aim') rect(c, 330, 380 - g.p * 190 - 3, 22, 6, g.phase === 'power' ? '#fff' : GOLD, 3);
        txt(c, g.phase === 'aim' ? 'TAP TO SET AIM' : g.phase === 'power' ? 'TAP TO SET POWER' : '', cx, 428, 14, TEXT);
        if (g.phase === 'show') txt(c, g.msg, cx, 250, 44, g.made ? GOLD : '#fff');
      };
      return g;
    },

    // ---- Concessions: hold to pour, release on the line ----------------------------------------
    pour(env) {
      const g = { done: false, score: 0, time: 25, fill: 0, hold: false, rate: 1, target: 0.85, state: 'fill', st: 0, msg: '', mcol: TEXT };
      const cup = () => { g.fill = 0; g.rate = 0.75 + env.rnd() * 0.9; g.target = 0.78 + env.rnd() * 0.14; g.state = 'fill'; g.hold = false; };
      const out = (m, col) => { g.msg = m; g.mcol = col; g.state = 'out'; g.st = 0; g.hold = false; };
      cup();
      g.update = (dt) => {
        g.time -= dt; if (g.time <= 0) { g.time = 0; g.done = true; return; }
        if (g.state === 'fill') { if (g.hold) { g.fill += g.rate * dt * (1 + g.fill * 0.6); if (g.fill >= 1.03) out('SPILLED', BAD); } }
        else { g.st += dt; if (g.st > 0.45) cup(); }
      };
      g.down = () => { if (g.state === 'fill') g.hold = true; };
      g.up = () => {
        if (g.state !== 'fill' || !g.hold) return;
        g.hold = false; if (g.fill < 0.05) return;
        const d = Math.abs(g.fill - g.target);
        if (d < 0.025) { g.score += 2; out('PERFECT  +2', GOLD); } else if (d < 0.07) { g.score += 1; out('SERVED  +1', GOOD); } else out(g.fill < g.target ? 'SHORT POUR' : 'ALL FOAM', BAD);
      };
      g.key = () => {};
      g.draw = (c) => {
        c.fillStyle = '#2a211c'; c.fillRect(0, 0, W, H); c.fillStyle = '#4a362c'; c.fillRect(0, 330, W, 110); c.fillStyle = '#6f4e33'; c.fillRect(0, 322, W, 12);
        timerBar(c, g.time / 25); txt(c, 'SERVED ' + g.score, W / 2, 46, 26, GOLD);
        rect(c, 168, 70, 24, 60, '#aab3bf', 4); rect(c, 150, 62, 60, 14, '#d7dbe0', 5); rect(c, 174, 126, 12, 16, '#8a929c', 2);
        const sx = g.state === 'out' ? g.st * 520 : 0, cx = W / 2 + sx, top = 170, bot = 322, tw = 46, bw = 34, ch = bot - top;
        const lvl = clamp(g.fill, 0, 1), y = bot - ch * lvl, wAt = (yy) => bw + (tw - bw) * ((bot - yy) / ch);
        if (g.hold && g.state === 'fill') { c.fillStyle = '#e6a92e'; c.fillRect(W / 2 - 3, 142, 6, y - 142); }
        c.fillStyle = '#e6a92e'; c.beginPath(); c.moveTo(cx - wAt(y), y); c.lineTo(cx + wAt(y), y); c.lineTo(cx + bw, bot); c.lineTo(cx - bw, bot); c.closePath(); c.fill();
        if (lvl > 0.04) { const fh = Math.min(16, 6 + lvl * 12); c.fillStyle = '#fff6e0'; c.beginPath(); c.moveTo(cx - wAt(y - fh), y - fh); c.lineTo(cx + wAt(y - fh), y - fh); c.lineTo(cx + wAt(y), y); c.lineTo(cx - wAt(y), y); c.closePath(); c.fill(); }
        c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 3; c.beginPath(); c.moveTo(cx - tw, top); c.lineTo(cx - bw, bot); c.lineTo(cx + bw, bot); c.lineTo(cx + tw, top); c.stroke();
        const ty = bot - ch * g.target; c.strokeStyle = GOOD; c.lineWidth = 2; c.setLineDash([6, 4]); c.beginPath(); c.moveTo(cx - tw - 14, ty); c.lineTo(cx + tw + 14, ty); c.stroke(); c.setLineDash([]);
        if (g.state === 'out') txt(c, g.msg, W / 2, 380, 30, g.mcol); else txt(c, 'HOLD TO POUR · LET GO ON THE LINE', W / 2, 400, 15, MUTED);
      };
      return g;
    },

    // ---- Performance Center: read the coverage, throw on the break, beat the rush --------------
    reads(env) {
      const SP = 78, LOS = 300, QB = { x: 180, y: 340 }, YD = 8, REACT = 0.3, MAN_SP = 80, ZONE_SP = 70, DEEP_SP = 64, HIT = 9;
      // five eligible receivers, left to right, then the back
      const SKILL = [
        { x: 34, y: LOS, pos: 'WR', inn: 1 }, { x: 102, y: LOS, pos: 'WR', inn: 1 }, { x: 236, y: LOS, pos: 'TE', inn: -1 },
        { x: 326, y: LOS, pos: 'WR', inn: -1 }, { x: 150, y: 344, pos: 'RB', inn: 1 },
      ];
      // route steps [dx, dy]: dx > 0 runs toward the middle (for the back, to the right), dy < 0 runs upfield. The first step ends at the break.
      const ROUTES = {
        slant: { pts: [[0, -40], [110, -150]] }, flat: { pts: [[-50, -14], [-150, -20]] },
        hitch: { pts: [[0, -56], [6, -46]], stop: true }, out: { pts: [[0, -96], [-110, -96]] },
        dig: { pts: [[0, -112], [170, -112]] }, curl: { pts: [[0, -104], [10, -90]], stop: true },
        post: { pts: [[0, -120], [90, -250]] }, corner: { pts: [[0, -110], [-90, -210]] }, go: { pts: [[0, -120], [0, -320]] },
        swing: { pts: [[-50, -4], [-130, -34]] }, check: { pts: [[26, -14], [32, -68]], stop: true },
      };
      const PLAYS = [
        ['Slant-Flat', ['slant', 'flat', 'flat', 'slant', 'check']], ['Smash', ['hitch', 'corner', 'corner', 'hitch', 'swing']],
        ['Four Verticals', ['go', 'go', 'go', 'go', 'check']], ['Curl-Flat', ['curl', 'flat', 'flat', 'curl', 'check']],
        ['Post-Out', ['post', 'out', 'out', 'post', 'swing']], ['Dagger', ['go', 'dig', 'go', 'curl', 'check']],
      ];
      const COV = {
        c0: { name: 'Cover 0', shell: 'No deep safety, everyone pressed', note: 'Man to man, nobody deep, and six rush. Throw to the first man who breaks, and throw it now.' },
        c1: { name: 'Cover 1', shell: 'One deep safety, corners pressed', note: 'Man to man with one safety deep and a robber underneath. Routes that cut away from the defender win.' },
        c2: { name: 'Cover 2', shell: 'Two deep safeties, corners squatting', note: 'Two safeties split the deep field and the corners sit in the flats. The hole is behind the corner and between the safeties.' },
        c3: { name: 'Cover 3', shell: 'One deep safety, corners off', note: 'Three deep, four underneath. The deep thirds are crowded; the flats, outs and curls are not.' },
        c4: { name: 'Cover 4', shell: 'Two deep safeties, corners off', note: 'Four deep, three underneath. Everything short is soft.' },
      };
      // why a route beats a coverage, for the review card
      const WHY = {
        man: { go: 'With nobody deep, he wins the foot race.', back: 'A linebacker cannot stay with a back in space.', cut: 'His cut breaks away from the man covering him.' },
        c2: { deep: 'He sits in the hole behind the squatting corner and inside the half-field safety.', mid: 'He settles between the linebackers, under the safeties.', short: 'The flat defender bailed, so he had room underneath.', back: 'Nobody takes the back while the zone drops.' },
        c3: { short: 'Four underneath cannot cover the width of the field.', seam: 'He splits two deep thirds up the seam.', mid: 'He settles behind the hook defenders.', deep: 'He found the gap between the deep defenders.', back: 'Nobody takes the back while the zone drops.' },
        c4: { short: 'Four defenders deep leaves the short area open.', mid: 'He finds the window under the safeties.', deep: 'He beat a deep defender who had help to come.', back: 'Nobody takes the back while four drop deep.' },
      };
      const routeWord = (p, i) => (p.name === 'go' && (i === 1 || i === 2) ? 'seam' : p.name === 'go' ? 'go route' : p.name === 'check' ? 'checkdown' : p.name);
      function why(cov, p, i) {
        const n = p.name;
        if (cov === 'c0' || cov === 'c1') return i === 4 ? WHY.man.back : n === 'go' ? (cov === 'c0' ? WHY.man.go : 'The safety could not get over in time.') : WHY.man.cut;
        const w = WHY[cov]; if (i === 4) return w.back;
        if (n === 'go' && (i === 1 || i === 2) && w.seam) return w.seam;
        if (['flat', 'hitch', 'out', 'curl', 'slant'].indexOf(n) >= 0) return (n === 'curl' || n === 'slant') && cov === 'c2' ? w.mid : w.short;
        if (n === 'dig') return w.mid;
        return w.deep;
      }
      const clampX = (x) => clamp(x, 12, W - 12);
      function makePath(i, name) {
        const k = SKILL[i], r = ROUTES[name], pts = [{ x: k.x, y: k.y }];
        r.pts.forEach(([dx, dy]) => pts.push({ x: clampX(k.x + dx * k.inn), y: Math.max(24, k.y + dy) }));
        const segs = []; let tot = 0;
        for (let j = 1; j < pts.length; j++) { const len = Math.hypot(pts[j].x - pts[j - 1].x, pts[j].y - pts[j - 1].y); segs.push({ a: pts[j - 1], b: pts[j], len, at: tot }); tot += len; }
        return { name, pts, segs, tot, stop: !!r.stop, brk: segs[0].len };
      }
      function at(p, t) {
        const d = Math.max(0, t) * SP;
        for (const sg of p.segs) if (d <= sg.at + sg.len) { const f = (d - sg.at) / sg.len; return { x: sg.a.x + (sg.b.x - sg.a.x) * f, y: sg.a.y + (sg.b.y - sg.a.y) * f }; }
        const l = p.segs[p.segs.length - 1]; if (p.stop) return { x: l.b.x, y: l.b.y };
        const over = d - p.tot, ux = (l.b.x - l.a.x) / l.len, uy = (l.b.y - l.a.y) / l.len;
        return { x: clampX(l.b.x + ux * over), y: Math.max(20, l.b.y + uy * over) };
      }
      // coverage players; whoever is left of the eleven rushes
      function makeDefs(cov, blitz) {
        const MAN_POS = ['CB', 'NB', 'S', 'CB', 'LB'];
        const man = (i) => ({ man: i, pos: MAN_POS[i], x: i === 4 ? 180 : SKILL[i].x + SKILL[i].inn * 6, y: i === 4 ? 262 : i === 2 ? 270 : i === 1 ? 276 : 284 });
        const zone = (pos, sx, sy, lx, ly, r) => ({ pos, x: sx, y: sy, lm: { x: lx, y: ly }, r });
        const men = [0, 1, 2, 3, 4].map(man);
        if (cov === 'c0') return men;
        if (cov === 'c1') return men.concat([zone('S', 180, 150, 180, 90, 150)], blitz ? [] : [zone('LB', 196, 258, 180, 214, 60)]);
        if (cov === 'c2') return [zone('CB', 38, 282, 44, 236, 70), zone('CB', 322, 282, 316, 236, 70), zone('S', 110, 160, 96, 96, 110), zone('S', 250, 160, 264, 96, 110), zone('LB', 130, 262, 120, 224, 58), zone('LB', 180, 258, 180, 214, 58), zone('LB', 230, 262, 240, 224, 58)];
        if (cov === 'c3') return [zone('CB', 34, 232, 44, 110, 90), zone('CB', 326, 232, 316, 110, 90), zone('S', 180, 150, 180, 90, 100), zone('S', 96, 262, 80, 236, 70), zone('LB', 264, 262, 280, 236, 70), zone('LB', 150, 262, 140, 226, 56), zone('LB', 210, 262, 220, 226, 56)];
        return [zone('CB', 34, 232, 48, 130, 90), zone('CB', 326, 232, 312, 130, 90), zone('S', 140, 170, 136, 120, 80), zone('S', 220, 170, 224, 120, 80), zone('LB', 110, 262, 100, 236, 60), zone('LB', 180, 258, 180, 226, 60), zone('LB', 250, 262, 260, 236, 60)];
      }
      function makeRush(n) {
        const out = [];
        for (let k = 0; k < n; k++) out.push(k < 4 ? { pos: 'DL', x: 146 + k * 23, y: 289 } : { pos: k === 6 ? 'S' : 'LB', x: [104, 256, 180][k - 4], y: 262 });
        return out;
      }
      function stepDefs(paths, defs, t, dt) {
        defs.forEach((d) => {
          let tx, ty, sp;
          if (d.man != null) { // trail the receiver by a beat: they read his last move, so a cut opens a window
            const p = at(paths[d.man], t - REACT), q = at(paths[d.man], t - REACT - 0.05);
            tx = p.x + ((p.x - q.x) / 0.05) * REACT * 0.5; ty = p.y + ((p.y - q.y) / 0.05) * REACT * 0.5; sp = MAN_SP;
          } else { // zone: drop to the landmark, then shade the nearest receiver who enters it
            let best = null, bd = 1e9; const deep = d.lm.y < 150; // deep zones stay on top: they take only receivers getting past them
            paths.forEach((p) => { const r = at(p, t); if (r.y > LOS - 8 || (deep && r.y > d.lm.y + 70) || Math.hypot(r.x - d.lm.x, r.y - d.lm.y) > d.r * 1.15) return; const dd = Math.hypot(r.x - d.x, r.y - d.y); if (dd < bd) { bd = dd; best = r; } });
            tx = d.lm.x; ty = d.lm.y; sp = deep ? DEEP_SP : ZONE_SP;
            if (best) { const vx = best.x - d.lm.x, vy = best.y - d.lm.y, l = Math.hypot(vx, vy), k = l > d.r ? d.r / l : 1; tx = d.lm.x + vx * k; ty = d.lm.y + vy * k; }
          }
          const dx = tx - d.x, dy = ty - d.y, l = Math.hypot(dx, dy), m = sp * dt;
          if (l <= m) { d.x = tx; d.y = ty; } else { d.x += (dx / l) * m; d.y += (dy / l) * m; }
        });
      }
      /** Play the throw out at a fixed step: where it is caught, how open he is, and whether it is picked. */
      function flight(paths, defs0, i, ball, t0) {
        const sp = ball === 'lob' ? 200 : 310; let P = at(paths[i], t0), tf = 0;
        for (let k = 0; k < 6; k++) { tf = Math.max(0.15, Math.hypot(P.x - QB.x, P.y - QB.y) / sp); P = at(paths[i], t0 + tf); }
        const defs = defs0.map((d) => Object.assign({}, d)), frames = [], n = Math.max(1, Math.ceil(tf * 120));
        let int = false;
        for (let s = 1; s <= n; s++) {
          stepDefs(paths, defs, t0 + (s * tf) / n, tf / n); frames.push(defs.map((d) => [d.x, d.y]));
          const f = s / n, bx = QB.x + (P.x - QB.x) * f, by = QB.y + (P.y - QB.y) * f;
          const live = ball === 'lob' ? f > 0.86 && f < 0.97 : f > 0.12 && f < 0.92; // a bullet can be jumped on the way, a lob only as it comes down
          if (live && defs.some((d) => Math.hypot(d.x - bx, d.y - by) < HIT)) int = true;
        }
        const sep = Math.min(...defs.map((d) => Math.hypot(d.x - P.x, d.y - P.y)));
        return { P, tf, frames, int, sep, ball, i };
      }
      const value = (o) => (o.int ? -100 : o.sep < 10 ? 0 : o.sep);
      /** The right read: every receiver thrown to right on his break, with the better ball. */
      function rightRead(paths, cov, blitz, clock) {
        const breakT = paths.map((p) => p.brk / SP); let best = null;
        paths.forEach((p, i) => {
          const t = breakT[i]; if (t >= clock - 0.05) return;
          const defs = makeDefs(cov, blitz), h = 1 / 120;
          for (let s = h; s <= t + 1e-9; s += h) stepDefs(paths, defs, s, h);
          ['bullet', 'lob'].forEach((b) => { const o = flight(paths, defs, i, b, t), v = value(o) + (o.P.y <= g.fd ? 6 : 0) - (i === 4 ? 16 : 0); if (!best || v > best.v) best = { i, ball: b, v, sep: o.sep }; });
        });
        return best;
      }

      const plays = [], covs = ['c0', 'c1', 'c1', 'c2', 'c2', 'c3', 'c3', 'c4'];
      for (let n = 0; n < 5; n++) {
        const pl = PLAYS[Math.floor(env.rnd() * PLAYS.length)], cov = covs[Math.floor(env.rnd() * covs.length)];
        plays.push({ name: pl[0], routes: pl[1], cov, blitz: cov === 'c0' || (cov === 'c1' && env.rnd() < 0.35), togo: 2 + Math.floor(env.rnd() * 9), spot: 20 + Math.floor(env.rnd() * 26) });
      }
      const g = { done: false, score: 0, n: -1, phase: 'pre', t: 0, digits: 5, plays, res: null, air: null, pick: -1, hold: 0 };
      function setup() {
        g.n++; const pl = plays[g.n];
        g.play = pl; g.paths = pl.routes.map((r, i) => makePath(i, r)); g.breakT = g.paths.map((p) => p.brk / SP);
        g.defs = makeDefs(pl.cov, pl.blitz); g.rush = makeRush(11 - g.defs.length); g.clock = pl.blitz ? (pl.cov === 'c0' ? 1.8 : 2.1) : 2.9;
        g.fd = LOS - pl.togo * YD; g.phase = 'pre'; g.t = 0; g.pick = -1; g.air = null; g.res = null;
        g.best = rightRead(g.paths, pl.cov, pl.blitz, g.clock);
      }
      setup();
      g.rpos = (t, i) => at(g.paths[i], t);
      g.sim = (i, ball) => flight(g.paths, g.defs, i, ball, g.t);
      function result(msg, parts) {
        const total = parts ? parts.read + parts.timing + parts.ball + parts.gain : 0;
        g.score += total; g.res = { msg, parts, total }; g.phase = 'show'; g.hold = 0;
      }
      function release(ball) {
        const i = g.pick, mine = g.sim(i, ball), other = g.sim(i, ball === 'lob' ? 'bullet' : 'lob');
        const off = Math.abs(g.t - g.breakT[i]);
        const parts = {
          read: Math.round(clamp((mine.sep - 10) / 16, 0, 1) * (i === 4 ? 20 : 40)), // the checkdown is safe, but it leaves yards on the field
          timing: off <= 0.12 ? 25 : Math.round(25 * Math.max(0, 1 - (off - 0.12) / 0.5)),
          ball: value(mine) >= value(other) - 3 ? 15 : 0,
          gain: !mine.int && mine.sep >= 10 ? (mine.P.y <= g.fd ? 20 : 10) : 0,
        };
        g.air = Object.assign(mine, { t0: g.t, s: 0, parts }); g.phase = 'air';
      }
      g.update = (dt) => {
        if (g.done) return;
        if (g.phase === 'live') {
          g.t += dt; stepDefs(g.paths, g.defs, g.t, dt);
          if (g.t >= g.clock) result('SACKED', null);
        } else if (g.phase === 'air') {
          const a = g.air; a.s += dt; g.t = a.t0 + Math.min(a.s, a.tf);
          const fr = a.frames[Math.min(a.frames.length - 1, Math.floor((a.s / a.tf) * a.frames.length))]; fr.forEach((p, k) => { g.defs[k].x = p[0]; g.defs[k].y = p[1]; });
          if (a.s >= a.tf) {
            const p = a.parts;
            if (a.int) result('PICKED OFF', null);
            else if (a.sep < 10) result('BROKEN UP', Object.assign({}, p, { read: 0 }));
            else result(a.P.y <= g.fd ? 'FIRST DOWN' : 'COMPLETE', p);
          }
        } else if (g.phase === 'show') {
          g.hold += dt;
          if (g.hold > 6) { if (g.n >= 4) g.done = true; else setup(); }
        }
      };
      g.key = (k) => {
        if (g.done) return;
        if (g.phase === 'live' && k >= '1' && k <= '5') { g.pick = +k - 1; g.phase = 'ball'; }
        else if (g.phase === 'ball' && (k === 'L' || k === 'R')) release(k === 'L' ? 'bullet' : 'lob');
        else if (g.phase === 'show' && g.hold > 0.6) g.hold = 99;
      };
      g.down = (x, y) => {
        if (g.done) return;
        if (g.phase === 'pre') { g.phase = 'live'; return; }
        if (g.phase === 'show') { if (g.hold > 0.6) g.hold = 99; return; }
        if (g.phase === 'ball') return release(x < W / 2 ? 'bullet' : 'lob');
        if (g.phase !== 'live') return;
        let best = -1, bd = 28;
        g.paths.forEach((p, i) => { const r = at(p, g.t), d = Math.hypot(r.x - x, r.y - y); if (d < bd) { bd = d; best = i; } });
        if (best >= 0) { g.pick = best; g.phase = 'ball'; }
      };
      g.up = () => {};

      function wrap(c, s, x, y, maxW, lh, size, col) {
        c.font = '600 ' + size + 'px ' + FONT; const words = s.split(' '); let line = '', yy = y;
        words.forEach((w) => { const tst = line ? line + ' ' + w : w; if (c.measureText(tst).width > maxW && line) { txt(c, line, x, yy, size, col); line = w; yy += lh; } else line = tst; });
        if (line) txt(c, line, x, yy, size, col);
      }
      const DEEPC = 'rgba(79,157,255,', SHORTC = 'rgba(255,214,133,';
      function dot(c, x, y, fill, ring, label, lab) {
        c.fillStyle = fill; c.strokeStyle = ring; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, 8.5, 0, 7); c.fill(); c.stroke();
        txt(c, label, x, y + 0.5, 8.5, lab);
      }
      g.draw = (c) => {
        const pl = g.play, live = g.phase === 'live' || g.phase === 'ball' || g.phase === 'air', review = g.phase === 'show';
        c.fillStyle = '#2f7a4a'; c.fillRect(0, 0, W, H);
        for (let y = LOS; y > 0; y -= 5 * YD) { c.fillStyle = 'rgba(255,255,255,.22)'; c.fillRect(0, y - 1, W, 2); }
        for (let y = LOS; y > 0; y -= YD) { c.fillStyle = 'rgba(255,255,255,.3)'; c.fillRect(128, y, 6, 1); c.fillRect(226, y, 6, 1); }
        c.fillStyle = '#4f9dff'; c.fillRect(0, LOS - 1, W, 3); c.fillStyle = GOLD; c.fillRect(0, g.fd - 1, W, 3);
        // the review shows the coverage: zones as shaded areas, man coverage as lines to each defender's man
        if (review) {
          g.defs.forEach((d) => {
            if (d.lm) { const deep = d.lm.y < 150; c.fillStyle = (deep ? DEEPC : SHORTC) + '.13)'; c.strokeStyle = (deep ? DEEPC : SHORTC) + '.7)'; c.lineWidth = 1.5; c.beginPath(); c.ellipse(d.lm.x, d.lm.y, d.r * 0.8, d.r * 0.5, 0, 0, 7); c.fill(); c.stroke(); }
            else { const r = at(g.paths[d.man], g.t); c.strokeStyle = 'rgba(255,130,113,.9)'; c.lineWidth = 2; c.setLineDash([4, 3]); c.beginPath(); c.moveTo(d.x, d.y); c.lineTo(r.x, r.y); c.stroke(); c.setLineDash([]); }
          });
        }
        // routes, the right read in gold on review, and the break rings that light up on time
        g.paths.forEach((p, i) => {
          const right = review && g.best && g.best.i === i;
          c.strokeStyle = right ? GOLD : 'rgba(255,255,255,' + (g.phase === 'pre' ? 0.55 : 0.25) + ')'; c.lineWidth = right ? 3.5 : 2; c.setLineDash(right ? [] : [5, 5]);
          c.beginPath(); p.pts.forEach((q, k) => (k ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.stroke(); c.setLineDash([]);
          const b = p.pts[1], on = live && Math.abs(g.t - g.breakT[i]) <= 0.12;
          c.strokeStyle = on || right ? GOLD : 'rgba(255,255,255,.8)'; c.lineWidth = on ? 3 : 1.5; c.beginPath(); c.arc(b.x, b.y, on ? 11 : 8, 0, 7); c.stroke();
          if (on) { c.fillStyle = 'rgba(255,214,133,.3)'; c.fill(); }
        });
        // the line, the rush and the QB's pocket clock
        const prog = g.phase === 'pre' ? 0 : clamp(g.t / g.clock, 0, 1);
        for (let k = 0; k < 5; k++) rect(c, 140 + k * 17 - 6, 304 + prog * 6, 12, 10, '#c9d2dc', 3);
        g.rush.forEach((r) => { const f = prog * (r.pos === 'DL' ? 0.55 : 0.85), tx = QB.x + (r.x - 180) * 0.3; dot(c, r.x + (tx - r.x) * f, r.y + (QB.y - 20 - r.y) * f, '#1b2433', '#e8edf3', r.pos, '#e8edf3'); });
        c.fillStyle = env.color; c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath(); c.arc(QB.x, QB.y, 9, 0, 7); c.fill(); c.stroke(); txt(c, 'QB', QB.x, QB.y + 0.5, 8.5, '#fff');
        if (!review) {
          const left = 1 - prog; c.strokeStyle = left > 0.5 ? GOOD : left > 0.25 ? GOLD : BAD; c.lineWidth = 4;
          c.beginPath(); c.arc(QB.x, QB.y, 17, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left); c.stroke();
        }
        // coverage players
        g.defs.forEach((d) => dot(c, d.x, d.y, '#1b2433', '#e8edf3', d.pos, '#e8edf3'));
        // receivers: number inside, position tag underneath
        g.paths.forEach((p, i) => {
          const r = at(p, g.phase === 'pre' ? 0 : g.t), k = SKILL[i], hl = i === g.pick || (review && g.best && g.best.i === i);
          c.fillStyle = env.color; c.strokeStyle = hl ? GOLD : '#fff'; c.lineWidth = hl ? 3 : 2;
          c.beginPath(); if (k.pos === 'TE' && c.roundRect) c.roundRect(r.x - 10, r.y - 10, 20, 20, 5); else c.arc(r.x, r.y, 10, 0, 7); c.fill(); c.stroke();
          txt(c, String(i + 1), r.x, r.y + 1, 13, '#fff');
          rect(c, r.x - 10, r.y + 12, 20, 10, k.pos === 'WR' ? '#f4f1e8' : k.pos === 'TE' ? '#ffd685' : '#9fe0b8', 3); txt(c, k.pos, r.x, r.y + 17.5, 8.5, INK);
        });
        // the ball
        if (g.air) {
          const a = g.air, f = clamp(a.s / a.tf, 0, 1), bx = QB.x + (a.P.x - QB.x) * f, by = QB.y + (a.P.y - QB.y) * f, lift = Math.sin(Math.PI * f) * (a.ball === 'lob' ? 42 : 8);
          c.fillStyle = 'rgba(0,0,0,.25)'; c.beginPath(); c.ellipse(bx, by, 5, 3, 0, 0, 7); c.fill();
          c.fillStyle = '#8a5530'; c.beginPath(); c.ellipse(bx, by - lift, 4, 6.5, Math.atan2(a.P.x - QB.x, QB.y - a.P.y), 0, 7); c.fill();
        }
        // scoreboard
        rect(c, 0, 0, W, 30, 'rgba(15,22,34,.85)');
        const dn = ['1ST', '2ND', '3RD', '4TH'][g.n % 4];
        txt(c, 'PLAY ' + (g.n + 1) + '/5', 12, 15, 14, TEXT, 'left'); txt(c, dn + ' & ' + pl.togo + ' · THEIR ' + pl.spot, W / 2, 15, 14, GOLD); txt(c, 'SCORE ' + g.score, W - 12, 15, 14, TEXT, 'right');
        if (review && g.res) { // review card over the backfield, so the coverage stays in view
          const r = g.res, good = r.parts && r.msg !== 'BROKEN UP', b = g.best, cov = COV[pl.cov];
          rect(c, 8, 262, W - 16, 172, 'rgba(15,22,34,.94)', 10);
          txt(c, r.msg + (r.total ? '  +' + r.total : ''), 20, 280, 22, good ? GOOD : BAD, 'left');
          txt(c, 'IT WAS ' + cov.name.toUpperCase() + (pl.blitz ? ' · BLITZ' : ''), W - 20, 280, 14, '#7fb8ff', 'right');
          if (r.parts) txt(c, 'READ ' + r.parts.read + ' · TIMING ' + r.parts.timing + ' · BALL ' + r.parts.ball + ' · GAIN ' + r.parts.gain, 20, 302, 12, MUTED, 'left');
          if (b) {
            const saw = g.pick === b.i;
            txt(c, (saw ? '✓ ' : '') + 'RIGHT READ: ' + (b.i + 1) + ' ' + SKILL[b.i].pos + ', ' + routeWord(g.paths[b.i], b.i).toUpperCase() + ', ' + b.ball.toUpperCase() + ' ON HIS BREAK', 20, 324, 13, saw ? GOOD : GOLD, 'left');
            wrap(c, why(pl.cov, g.paths[b.i], b.i) + ' ' + cov.note, W / 2, 348, W - 40, 16, 12.5, TEXT);
          } else wrap(c, 'Nobody came open in time. ' + cov.note, W / 2, 330, W - 40, 16, 12.5, TEXT);
          txt(c, g.n >= 4 ? 'FINAL ' + g.score + ' OF 500 · TAP TO FINISH' : 'TAP FOR THE NEXT PLAY', W / 2, 420, 13, GOLD);
          return;
        }
        rect(c, 0, 386, W, 54, 'rgba(15,22,34,.85)');
        if (g.phase === 'pre') { txt(c, pl.name.toUpperCase() + ' · ' + COV[pl.cov].shell.toUpperCase(), W / 2, 402, 13, TEXT); txt(c, 'TAP OR SPACE TO SNAP', W / 2, 424, 15, GOLD); }
        else if (g.phase === 'live') txt(c, pl.blitz && g.t < 0.9 ? 'BLITZ! GET IT OUT' : 'TAP A RECEIVER (1–5) ON HIS BREAK', W / 2, 413, 15, pl.blitz && g.t < 0.9 ? BAD : MUTED);
        else if (g.phase === 'ball') { rect(c, 10, 392, 166, 42, '#2b6fd6', 8); rect(c, 184, 392, 166, 42, '#b8742a', 8); txt(c, '← BULLET', 93, 413, 18, '#fff'); txt(c, 'LOB →', 267, 413, 18, '#fff'); }
      };
      return g;
    },

    // ---- VIP Suites: drop floors, lose whatever overhangs ------------------------------------------
    stack(env) {
      const g = { done: false, score: 0, floors: [{ x: 90, w: 180 }], cur: { x: 0, w: 180, dir: 1 }, speed: 150, flash: 0 };
      g.update = (dt) => {
        const cu = g.cur; cu.x += cu.dir * g.speed * dt; g.flash = Math.max(0, g.flash - dt);
        if (cu.x < 0) { cu.x = 0; cu.dir = 1; } if (cu.x + cu.w > W) { cu.x = W - cu.w; cu.dir = -1; }
      };
      g.down = () => {
        if (g.done) return;
        const p = g.floors[g.floors.length - 1], cu = g.cur;
        let l = Math.max(cu.x, p.x), r = Math.min(cu.x + cu.w, p.x + p.w);
        if (r - l <= 3) { g.done = true; return; }
        if (Math.abs(cu.x - p.x) < 5) { l = p.x; r = p.x + p.w; g.flash = 0.35; }
        g.floors.push({ x: l, w: r - l }); g.score++; g.speed += 13;
        if (g.score >= 25) { g.done = true; return; }
        g.cur = { x: g.score % 2 ? 0 : W - (r - l), w: r - l, dir: g.score % 2 ? 1 : -1 };
      };
      g.up = g.key = () => {};
      g.draw = (c) => {
        const sky = c.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#111830'); sky.addColorStop(1, '#5e466c'); c.fillStyle = sky; c.fillRect(0, 0, W, H);
        const fh = 22, off = Math.max(0, g.floors.length - 11) * fh, base = 410;
        const floor = (f, i, col) => {
          const y = base - (i + 1) * fh + off; if (y > H || y < -fh) return;
          rect(c, f.x, y, f.w, fh - 2, col, 2);
          c.fillStyle = GOLD; for (let k = 0; k < Math.floor(f.w / 14); k++) if ((k + i) % 3) c.fillRect(f.x + 5 + k * 14, y + 6, 7, 8);
        };
        g.floors.forEach((f, i) => floor(f, i, i === 0 ? '#3b4656' : '#2f6f8a'));
        if (!g.done) floor(g.cur, g.floors.length, env.color);
        rect(c, 0, base + off, W, 40, '#1e2a3b');
        txt(c, g.score + ' FLOORS', W / 2, 36, 30, GOLD);
        if (g.flash > 0) txt(c, 'PERFECT', W / 2, 74, 22, GOOD);
        txt(c, 'TAP TO DROP', W / 2, 426, 14, MUTED);
      };
      return g;
    },

    // ---- Broadcast Center: keep the needle in the moving band -----------------------------------
    signal(env) {
      const g = { done: false, score: 0, time: 20, y: 0.5, v: 0, hold: false, by: 0.5, bh: 0.24, ph: env.rnd() * 6, inT: 0, tot: 0, locked: false };
      g.update = (dt) => {
        g.time -= dt; if (g.time <= 0) { g.time = 0; g.done = true; return; }
        g.v += ((g.hold ? 0.95 : -0.95) - g.v) * Math.min(1, 7 * dt); g.y += g.v * dt; // eases toward a steady climb or fall
        if (g.y < 0) { g.y = 0; g.v = 0; } if (g.y > 1) { g.y = 1; g.v = 0; }
        g.ph += dt; g.by = 0.5 + 0.3 * Math.sin(g.ph * 1.3) + 0.1 * Math.sin(g.ph * 3.7); g.bh = 0.2 + 0.08 * (g.time / 20);
        g.tot += dt; g.locked = Math.abs(g.y - g.by) < g.bh / 2; if (g.locked) g.inT += dt;
        g.score = Math.round((g.inT / g.tot) * 100);
      };
      g.down = () => { g.hold = true; }; g.up = () => { g.hold = false; }; g.key = () => {};
      g.draw = (c) => {
        c.fillStyle = '#0d1620'; c.fillRect(0, 0, W, H); timerBar(c, g.time / 20);
        txt(c, 'SIGNAL ' + g.score + '%', W / 2, 48, 30, g.locked ? GOOD : GOLD);
        // the picture: clean when locked, snow when not
        rect(c, 24, 80, 190, 300, '#17212e', 8);
        c.save(); c.beginPath(); c.rect(28, 84, 182, 292); c.clip();
        c.fillStyle = '#2f7a4a'; c.fillRect(28, 84, 182, 292); c.fillStyle = env.color; c.fillRect(28, 84, 26, 292); c.fillRect(184, 84, 26, 292);
        c.strokeStyle = 'rgba(255,255,255,.6)'; for (let i = 1; i < 8; i++) { c.beginPath(); c.moveTo(28, 84 + i * 36.5); c.lineTo(210, 84 + i * 36.5); c.stroke(); }
        if (!g.locked) { for (let i = 0; i < 520; i++) { c.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.75)' : 'rgba(0,0,0,.75)'; c.fillRect(28 + Math.random() * 182, 84 + Math.random() * 292, 3, 2); } }
        c.restore();
        txt(c, g.locked ? 'ON AIR' : 'NO SIGNAL', 119, 396, 16, g.locked ? GOOD : BAD);
        const gx = 262, top = 84, hh = 292, yOf = (u) => top + hh * (1 - u);
        rect(c, gx, top, 44, hh, '#1e2a3b', 8);
        rect(c, gx, yOf(g.by + g.bh / 2), 44, hh * g.bh, 'rgba(99,211,145,.55)', 6);
        rect(c, gx - 8, yOf(g.y) - 4, 60, 8, '#fff', 4);
        txt(c, 'HOLD TO RAISE · LET GO TO DROP', W / 2, 424, 14, MUTED);
      };
      return g;
    },

    // ---- Transit Hub: three lanes, pick up fans, miss the cones -------------------------------------
    shuttle(env) {
      const g = { done: false, score: 0, time: 25, lane: 1, objs: [], spawn: 0.3, speed: 190, hit: 0, scroll: 0 };
      const LX = [90, 180, 270], BY = 366;
      g.update = (dt) => {
        g.time -= dt; if (g.time <= 0) { g.time = 0; g.done = true; return; }
        g.speed = 190 + (25 - g.time) * 8; g.scroll = (g.scroll + g.speed * dt) % 40; g.hit = Math.max(0, g.hit - dt);
        g.spawn -= dt; if (g.spawn <= 0) { g.spawn = 0.4; g.objs.push({ lane: Math.floor(env.rnd() * 3), y: -20, fan: env.rnd() < 0.62, col: ['#f2b33d', '#4f8fd9', '#eef1f4', '#3aa88f'][Math.floor(env.rnd() * 4)] }); }
        g.objs.forEach((o) => {
          o.y += g.speed * dt;
          if (!o.gone && o.lane === g.lane && Math.abs(o.y - BY) < 22) { o.gone = true; if (o.fan) g.score++; else { g.score = Math.max(0, g.score - 2); g.hit = 0.35; } }
        });
        g.objs = g.objs.filter((o) => !o.gone && o.y < H + 30);
      };
      g.key = (k) => { g.lane = clamp(g.lane + (k === 'L' ? -1 : 1), 0, 2); };
      g.down = (x) => g.key(x < W / 2 ? 'L' : 'R'); g.up = () => {};
      g.draw = (c) => {
        c.fillStyle = '#3f7d5a'; c.fillRect(0, 0, W, H); c.fillStyle = '#2c3440'; c.fillRect(40, 0, 280, H);
        c.strokeStyle = '#c9b458'; c.lineWidth = 3; c.setLineDash([20, 20]); c.lineDashOffset = -g.scroll;
        [135, 225].forEach((x) => { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }); c.setLineDash([]);
        g.objs.forEach((o) => {
          const x = LX[o.lane];
          if (o.fan) { c.fillStyle = o.col; c.fillRect(x - 6, o.y - 4, 12, 16); c.fillStyle = '#f1c9a5'; c.beginPath(); c.arc(x, o.y - 10, 6, 0, 7); c.fill(); }
          else { c.fillStyle = '#f2792e'; c.beginPath(); c.moveTo(x, o.y - 14); c.lineTo(x + 11, o.y + 10); c.lineTo(x - 11, o.y + 10); c.closePath(); c.fill(); c.fillStyle = '#fff'; c.fillRect(x - 6, o.y - 1, 12, 4); }
        });
        const bx = LX[g.lane];
        rect(c, bx - 20, BY - 30, 40, 62, g.hit > 0 ? BAD : env.color, 8); rect(c, bx - 15, BY - 24, 30, 14, '#cfe9ff', 3); rect(c, bx - 15, BY - 4, 30, 22, 'rgba(255,255,255,.25)', 3);
        timerBar(c, g.time / 25); rect(c, 110, 28, 140, 34, 'rgba(15,22,34,.8)', 8); txt(c, 'FANS ' + g.score, W / 2, 46, 24, GOLD);
        txt(c, '← TAP A SIDE TO CHANGE LANES →', W / 2, 426, 14, TEXT);
      };
      return g;
    },

    // ---- Team Store: find the jersey on the order ----------------------------------------------
    order(env) {
      const COLS = [['RED', '#e5484d'], ['BLUE', '#4f8fd9'], ['GOLD', '#e0a82e'], ['GREEN', '#3aa88f']];
      const g = { done: false, score: 0, time: 25, grid: [], want: null, flash: 0, ok: 0 };
      const round = () => {
        const nums = []; while (nums.length < 3) { const n = 1 + Math.floor(env.rnd() * 98); if (nums.indexOf(n) < 0) nums.push(n); }
        const all = []; nums.forEach((n) => COLS.forEach((cl, ci) => all.push({ n, ci })));
        for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(env.rnd() * (i + 1)); const t = all[i]; all[i] = all[j]; all[j] = t; }
        g.grid = all.slice(0, 9); g.want = g.grid[Math.floor(env.rnd() * 9)];
      };
      round();
      g.update = (dt) => { g.time -= dt; g.flash = Math.max(0, g.flash - dt); g.ok = Math.max(0, g.ok - dt); if (g.time <= 0) { g.time = 0; g.done = true; } };
      g.down = (x, y) => {
        const cxi = Math.floor((x - 24) / 104), cyi = Math.floor((y - 122) / 100);
        if (cxi < 0 || cxi > 2 || cyi < 0 || cyi > 2) return;
        if (g.grid[cyi * 3 + cxi] === g.want) { g.score++; g.ok = 0.2; round(); } else { g.time -= 1.5; g.flash = 0.3; }
      };
      g.up = g.key = () => {};
      g.draw = (c) => {
        c.fillStyle = g.flash > 0 ? '#3a1f22' : '#161f2d'; c.fillRect(0, 0, W, H); timerBar(c, g.time / 25, g.flash > 0 ? BAD : GOLD);
        rect(c, 24, 34, 312, 74, '#efe8d8', 8);
        txt(c, 'ORDER', 40, 52, 13, '#5a6470', 'left'); txt(c, 'FILLED ' + g.score, 320, 52, 13, '#5a6470', 'right');
        rect(c, 40, 66, 30, 30, COLS[g.want.ci][1], 6); txt(c, '#' + g.want.n + '  ' + COLS[g.want.ci][0], 84, 82, 30, INK, 'left');
        g.grid.forEach((j, i) => {
          const x = 24 + (i % 3) * 104 + 52, y = 122 + Math.floor(i / 3) * 100 + 50, col = COLS[j.ci][1];
          rect(c, x - 48, y - 46, 96, 92, '#1e2a3b', 8);
          c.fillStyle = col; c.beginPath(); c.moveTo(x - 16, y - 34); c.lineTo(x - 38, y - 22); c.lineTo(x - 30, y - 4); c.lineTo(x - 22, y - 9); c.lineTo(x - 22, y + 36); c.lineTo(x + 22, y + 36); c.lineTo(x + 22, y - 9); c.lineTo(x + 30, y - 4); c.lineTo(x + 38, y - 22); c.lineTo(x + 16, y - 34); c.quadraticCurveTo(x, y - 24, x - 16, y - 34); c.fill();
          txt(c, String(j.n), x, y + 10, 30, '#fff');
        });
      };
      return g;
    },

    // ---- Front Office: spot the best prospect before the clock runs out ---------------------------
    scout(env) {
      const g = { done: false, score: 0, round: 0, cards: [], t: 0, limit: 3, phase: 'show', pick: -1, best: 0 };
      const sum = (cd) => cd[0] + cd[1] + cd[2];
      const deal = () => {
        for (let tries = 0; tries < 50; tries++) {
          g.cards = [0, 1, 2].map(() => [0, 1, 2].map(() => 20 + Math.floor(env.rnd() * 80)));
          const s = g.cards.map(sum), top = Math.max(s[0], s[1], s[2]), rest = s.slice().sort((a, b) => b - a)[1];
          g.best = s.indexOf(top); if (top - rest >= 6) break;
        }
        g.limit = 3 - g.round * 0.19; g.phase = 'show'; g.t = 0; g.pick = -1;
      };
      deal();
      g.update = (dt) => {
        g.t += dt;
        if (g.phase === 'show') { if (g.t > g.limit) { g.phase = 'reveal'; g.t = 0; } }
        else if (g.t > 0.75) { g.round++; if (g.round >= 10) { g.round = 9; g.done = true; } else deal(); }
      };
      g.down = (x, y) => {
        if (g.phase !== 'show' || y < 90 || y > 400) return;
        const i = clamp(Math.floor((x - 12) / 112), 0, 2);
        g.pick = i; if (i === g.best) g.score++; g.phase = 'reveal'; g.t = 0;
      };
      g.up = g.key = () => {};
      g.draw = (c) => {
        c.fillStyle = '#161f2d'; c.fillRect(0, 0, W, H);
        timerBar(c, g.phase === 'show' ? 1 - g.t / g.limit : 0);
        txt(c, 'ROUND ' + (g.round + 1) + ' OF 10   ·   RIGHT ' + g.score, W / 2, 50, 18, GOLD);
        g.cards.forEach((cd, i) => {
          const x = 12 + i * 112, rev = g.phase === 'reveal';
          rect(c, x + 4, 90, 104, 300, rev && i === g.best ? '#1f4a35' : rev && i === g.pick ? '#4a2226' : '#1e2a3b', 10);
          c.fillStyle = env.color; c.fillRect(x + 4, 90, 104, 6);
          c.fillStyle = '#f1c9a5'; c.beginPath(); c.arc(x + 56, 134, 17, 0, 7); c.fill(); rect(c, x + 34, 154, 44, 26, env.color, 8);
          txt(c, 'PROSPECT ' + 'ABC'[i], x + 56, 200, 14, MUTED);
          ['SPD', 'HND', 'PWR'].forEach((lab, k) => {
            const y = 232 + k * 44;
            txt(c, lab, x + 14, y, 12, MUTED, 'left'); txt(c, String(cd[k]), x + 98, y, 16, TEXT, 'right');
            rect(c, x + 14, y + 12, 84, 8, '#0f1622', 4); rect(c, x + 14, y + 12, 84 * (cd[k] / 99), 8, [GOLD, '#7fd4ff', GOOD][k], 4);
          });
          if (rev) txt(c, 'TOTAL ' + sum(cd), x + 56, 372, 15, i === g.best ? GOOD : TEXT);
        });
        txt(c, g.phase === 'show' ? 'TAP THE BEST ALL-ROUND PROSPECT' : g.pick === g.best ? 'GOOD EYE' : g.pick < 0 ? 'TOO SLOW' : 'MISSED HIM', W / 2, 420, 15, g.phase === 'show' ? MUTED : g.pick === g.best ? GOOD : BAD);
      };
      return g;
    },
  };

  /** Open a game in an overlay. opts: { game, title, building, how, color, status(), onFinish(score) -> result or Promise }.
      result: { score text, medal, line, triesLeft }. */
  function open(opts) {
    const doc = root.document;
    const wrap = doc.createElement('div');
    wrap.className = 'modal mini'; wrap.id = 'mini';
    wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', opts.title);
    wrap.innerHTML = '<div class="modal-body mini-body"><div class="kicker">' + opts.building + ' mini-game</div><h2 class="mini-title">' + opts.title + '</h2><p class="fine">' + opts.how + '</p><canvas id="mini-cv" aria-label="' + opts.title + ' play area"></canvas><div id="mini-foot" class="mini-foot"></div></div>';
    doc.querySelector('.app').appendChild(wrap);
    const cv = wrap.querySelector('#mini-cv'), foot = wrap.querySelector('#mini-foot'), ctx = cv.getContext('2d');
    const dpr = Math.min(2, root.devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr;
    let g = GAMES[opts.game]({ color: opts.color, rnd: Math.random }), playing = false, raf = 0, last = 0, closed = false;
    const paint = (dim) => { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); g.draw(ctx); if (dim) { ctx.fillStyle = 'rgba(15,22,34,.6)'; ctx.fillRect(0, 0, W, H); } };
    const loop = (now) => {
      if (closed) return;
      const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
      if (playing) { g.update(dt); paint(false); if (g.done) return finish(); }
      raf = root.requestAnimationFrame(loop);
    };
    const start = () => { g = GAMES[opts.game]({ color: opts.color, rnd: Math.random }); playing = true; foot.innerHTML = '<p class="fine">Press Esc to quit. Quitting does not use a try.</p>'; last = root.performance.now(); raf = root.requestAnimationFrame(loop); cv.focus(); };
    const idle = () => { paint(true); foot.innerHTML = '<p class="fine">' + opts.status() + '</p><div class="row end"><button class="btn ghost" data-mini="close" id="mini-close">Close</button><button class="btn primary" data-mini="start" id="mini-start">Start</button></div>'; };
    const finish = () => {
      playing = false; paint(true);
      foot.innerHTML = '<p class="fine">Scoring…</p>';
      Promise.resolve(opts.onFinish(g.score)).then((r) => {
        if (closed) return;
        foot.innerHTML = '<div class="mini-result"><b class="' + (r.medal ? 'medal m' + r.medal : '') + '">' + r.score + '</b><span>' + r.line + '</span></div><p class="fine">' + opts.status() + '</p><div class="row end"><button class="btn ghost" data-mini="close" id="mini-close">Done</button><button class="btn primary" data-mini="start" id="mini-start">' + (r.triesLeft > 0 ? 'Try again' : 'Play for fun') + '</button></div>';
      });
    };
    const pos = (e) => { const b = cv.getBoundingClientRect(); return [((e.clientX - b.left) / b.width) * W, ((e.clientY - b.top) / b.height) * H]; };
    cv.addEventListener('pointerdown', (e) => { if (!playing) return; e.preventDefault(); const p = pos(e); g.down(p[0], p[1]); });
    const up = () => { if (playing) g.up(); };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('pointerleave', up);
    const keys = {};
    const kd = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); return close(); }
      if (!playing || keys[e.code]) return;
      if (g.digits && /^Digit[1-9]$/.test(e.code) && +e.code.slice(5) <= g.digits) { e.preventDefault(); keys[e.code] = 1; return g.key(e.code.slice(5)); }
      if (g.digits && e.code === 'KeyB') { e.preventDefault(); return g.key('L'); }
      const k = e.code === 'ArrowLeft' || e.code === 'KeyA' ? 'L' : e.code === 'ArrowRight' || e.code === 'KeyL' || e.code === 'KeyD' ? 'R' : e.code === 'Space' ? 'S' : null;
      if (!k) return; e.preventDefault(); keys[e.code] = 1;
      if (k === 'S') g.down(W / 2, H / 2); else g.key(k);
    };
    const ku = (e) => { delete keys[e.code]; if (e.code === 'Space' && playing) g.up(); };
    root.addEventListener('keydown', kd, true); root.addEventListener('keyup', ku, true);
    function close() {
      if (closed) return; closed = true; playing = false; root.cancelAnimationFrame(raf);
      root.removeEventListener('keydown', kd, true); root.removeEventListener('keyup', ku, true);
      wrap.remove(); if (opts.onClose) opts.onClose();
    }
    wrap.addEventListener('click', (e) => { const b = e.target.closest('[data-mini]'); if (!b) return; e.stopPropagation(); if (b.dataset.mini === 'start') start(); else close(); });
    cv.tabIndex = 0;
    idle();
    wrap.querySelector('#mini-start').focus();
    return { close };
  }

  FT.Mini = { GAMES, W, H, open };
  if (typeof module !== 'undefined' && module.exports) module.exports = FT;
})(typeof window !== 'undefined' ? window : globalThis);
