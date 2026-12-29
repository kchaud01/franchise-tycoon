/* Franchise Tycoon — league server. One shared, authoritative game per fantasy league.
   No dependencies. Run: node server.js   (PORT, DATA_FILE, CREATE_KEY, ELEVENLABS_API_KEY and DEMO=1 are optional
   environment variables)

   - Serves the game page (dist/franchise-tycoon.html) and a small JSON API under /api.
   - Reads fantasy results from Sleeper itself, so nobody can edit them.
   - Every owner has a private link (a token). Builds, prices and promotions are accepted only while the week is open.
   - When Sleeper finalizes a week, every franchise is settled with the same engine the solo game uses, alongside an
     auto-pilot twin per team, and the bonus table for the following week is posted.
   - Hot Mic is the commissioner's: only they publish episodes. With ELEVENLABS_API_KEY set, the server voices an
     episode once (each line an MP3 next to the data file) and every owner plays the same audio. The key never leaves
     the server; a monthly character budget in the league settings caps what it spends. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const FT = require('./src/engine.js');
require('./src/league.js');

const COLORS = ['#e4572e', '#f2b33d', '#3aa88f', '#4f8fd9', '#b06ab3', '#d9436b', '#5aa845', '#d8d2c2'];
const SYNC_MS = 4 * 60 * 1000;
const PAYOUTS = ['all', 'half', 'top3'];
// ---- ElevenLabs (Hot Mic voices) ----
const VOICE_ID = /^[A-Za-z0-9]{8,40}$/;
const VOICE_MODELS = ['eleven_flash_v2_5', 'eleven_multilingual_v2'];
const VOICE_DEFAULTS = { rex: 'TX3LPaxmHKxFdv7VOQHJ', penny: 'Xb7hH8MSUJpSbSDYk0k2', dusty: 'nPczCjzI2devNBz1zQrb' }; // Liam, Alice, Brian
const HOST_SPEED = { rex: 1.06, penny: 1.03, dusty: 0.95 };
/** The ElevenLabs API with the server's own key: list the account's voices, and read one line to an MP3 buffer. */
function elevenLabs(key) {
  const req = async (pathname, init) => {
    const r = await fetch('https://api.elevenlabs.io/v1/' + pathname, Object.assign({}, init, { headers: Object.assign({ 'xi-api-key': key }, init && init.headers) }));
    if (r.ok) return r;
    const j = await r.json().catch(() => ({})), d = j && j.detail;
    const msg = (d && (d.message || d.status)) || (typeof d === 'string' ? d : '') || 'ElevenLabs answered ' + r.status;
    throw new Error(/quota|credit/i.test(msg) ? 'Your ElevenLabs credits are used up for this month.' : r.status === 401 ? 'ElevenLabs refused the server\'s key: ' + msg : msg);
  };
  return {
    async voices() {
      const j = await (await req('voices')).json();
      return (j.voices || []).filter((v) => VOICE_ID.test(v.voice_id || '')).map((v) => ({ id: v.voice_id, name: String(v.name || v.voice_id).slice(0, 40) + (v.labels && (v.labels.description || v.labels.accent) ? ' · ' + String(v.labels.description || v.labels.accent).slice(0, 30) : '') }));
    },
    async speak(voice, text, model, speed) {
      const r = await req('text-to-speech/' + voice + '?output_format=mp3_44100_64', {
        method: 'POST', headers: { 'content-type': 'application/json', accept: 'audio/mpeg' },
        body: JSON.stringify({ text, model_id: model, voice_settings: { stability: 0.4, similarity_boost: 0.75, speed } }),
      });
      return Buffer.from(await r.arrayBuffer());
    },
  };
}
/** League settings the commissioner can change. Defaults come from Sleeper where Sleeper knows the answer. */
function defaultSettings(data) {
  return { mode: 'bonus', simMetric: 'net', prize: '', cap: 5, travelCut: 0.5, payout: 'all', playoffStart: data.playoffStart || 15, lastWeek: data.lastWeek || 17, playoffBonus: false, miniBoost: true, lockDay: 4, lockHour: 20, voices: Object.assign({}, VOICE_DEFAULTS), voiceModel: VOICE_MODELS[0], voiceBudget: 10000 };
}
function cleanSettings(base, inp) {
  const s = Object.assign({}, base), int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (typeof inp.cap === 'number' && inp.cap >= 0 && inp.cap <= 25) s.cap = Math.round(inp.cap * 2) / 2;
  if (typeof inp.travelCut === 'number' && inp.travelCut >= 0 && inp.travelCut <= 0.75) s.travelCut = Math.round(inp.travelCut * 20) / 20;
  if (inp.mode === 'bonus' || inp.mode === 'sim') s.mode = inp.mode;
  if (inp.simMetric === 'net' || inp.simMetric === 'value') s.simMetric = inp.simMetric;
  if (typeof inp.prize === 'string') s.prize = inp.prize.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 140);
  if (PAYOUTS.indexOf(inp.payout) >= 0) s.payout = inp.payout;
  if (int(inp.lastWeek, 1, 18)) s.lastWeek = inp.lastWeek;
  if (int(inp.playoffStart, 2, 19)) s.playoffStart = inp.playoffStart;
  if (typeof inp.playoffBonus === 'boolean') s.playoffBonus = inp.playoffBonus;
  if (typeof inp.miniBoost === 'boolean') s.miniBoost = inp.miniBoost;
  if (int(inp.lockDay, 0, 6)) s.lockDay = inp.lockDay;
  if (int(inp.lockHour, 0, 23)) s.lockHour = inp.lockHour;
  if (inp.voices && typeof inp.voices === 'object') {
    s.voices = Object.assign({}, VOICE_DEFAULTS, base.voices);
    for (const h in VOICE_DEFAULTS) if (VOICE_ID.test(String(inp.voices[h] || ''))) s.voices[h] = String(inp.voices[h]);
  }
  if (VOICE_MODELS.indexOf(inp.voiceModel) >= 0) s.voiceModel = inp.voiceModel;
  if (int(inp.voiceBudget, 0, 1000000)) s.voiceBudget = inp.voiceBudget;
  return s;
}

/** UTC instant of a wall-clock hour in New York on a given date (handles daylight saving). */
function easternToUtc(y, m, d, hour) {
  const guess = Date.UTC(y, m - 1, d, hour + 5);
  const shown = +new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date(guess));
  return guess + (hour - shown) * 3600e3;
}
/** When decisions for `week` lock. Null when the season start is unknown (demo leagues lock by hand). */
function lockAt(leagueData, week, settings) {
  if (!leagueData.seasonStart) return null;
  const lockDay = settings ? settings.lockDay : 4, lockHour = settings ? settings.lockHour : 20;
  const [y, m, d] = leagueData.seasonStart.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, d));
  // the NFL week runs Tuesday to Monday, and the season start date is the day before the first Thursday game
  const offset = (lockDay - start.getUTCDay() + 7) % 7;
  const day = new Date(start.getTime() + (offset + 7 * (week - 1)) * 86400e3);
  return easternToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), lockHour);
}

function createApp(opts) {
  opts = opts || {};
  const now = opts.now || (() => Date.now());
  const dataFile = opts.dataFile || null;
  const demoAllowed = !!opts.demo;
  const provider = opts.provider || {
    load: (leagueId, userId) => FT.Sleeper.loadLeague(leagueId, userId),
    names: (league) => FT.Sleeper.loadNames(league),
  };
  const tts = opts.tts || null; // the ElevenLabs client, or null when the server has no key
  let db = { leagues: {} };
  if (dataFile && fs.existsSync(dataFile)) db = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  // a restart stops any voicing that was under way
  Object.values(db.leagues).forEach((lg) => (lg.episodes || []).forEach((e) => { if (e.voice && e.voice.status === 'working') e.voice = { status: 'failed', error: 'The server restarted while voicing. Try again.' }; }));
  const save = () => {
    if (!dataFile) return;
    fs.mkdirSync(path.dirname(dataFile), { recursive: true });
    fs.writeFileSync(dataFile + '.tmp', JSON.stringify(db));
    fs.renameSync(dataFile + '.tmp', dataFile);
  };
  const token = () => crypto.randomBytes(18).toString('base64url');
  const fail = (status, message) => Object.assign(new Error(message), { status });

  // ---- Hot Mic audio: files beside the data file (memory when there is none), one MP3 per line ----
  const audioDir = dataFile ? path.join(path.dirname(dataFile), 'audio') : null, mem = new Map(), jobs = {};
  const safe = (x) => /^[\w-]{1,40}$/.test(String(x));
  const audio = {
    file: (lid, eid, i) => path.join(audioDir, lid, eid, i + '.mp3'),
    put(lid, eid, i, buf) {
      if (!audioDir) return void mem.set(lid + '/' + eid + '/' + i, buf);
      fs.mkdirSync(path.join(audioDir, lid, eid), { recursive: true }); fs.writeFileSync(this.file(lid, eid, i), buf);
    },
    get(lid, eid, i) {
      if (!safe(lid) || !safe(eid)) return null;
      if (!audioDir) return mem.get(lid + '/' + eid + '/' + i) || null;
      const f = this.file(lid, eid, i); return fs.existsSync(f) ? fs.readFileSync(f) : null;
    },
    drop(lid, eid) {
      if (!safe(lid) || !safe(eid)) return;
      if (!audioDir) { for (const k of [...mem.keys()]) if (k.startsWith(lid + '/' + eid + '/')) mem.delete(k); return; }
      fs.rmSync(path.join(audioDir, lid, eid), { recursive: true, force: true });
    },
  };
  const month = () => new Date(now()).toISOString().slice(0, 7);
  const voiceSet = (lg) => ({ voices: Object.assign({}, VOICE_DEFAULTS, lg.settings.voices), model: VOICE_MODELS.indexOf(lg.settings.voiceModel) >= 0 ? lg.settings.voiceModel : VOICE_MODELS[0], budget: lg.settings.voiceBudget != null ? lg.settings.voiceBudget : 10000 });
  const voiceUsed = (lg) => ((lg.voiceUse || {})[month()] || 0);
  const voiceLeft = (lg) => Math.max(0, voiceSet(lg).budget - voiceUsed(lg));
  function charge(lg, n) { const m = month(); lg.voiceUse = { [m]: ((lg.voiceUse || {})[m] || 0) + n }; }
  const epChars = (ep) => ep.lines.reduce((a, l) => a + l.t.length, 0);
  /** Can this episode be voiced now? Throws the reason when not. */
  function voiceCheck(lg, ep) {
    if (!tts) throw fail(400, 'The league server has no ElevenLabs key. Set ELEVENLABS_API_KEY where the server runs, then restart it.');
    if ((lg.episodes || []).some((e) => e.voice && e.voice.status === 'working')) throw fail(400, 'An episode is being voiced already. Try again when it is done.');
    const n = epChars(ep), left = voiceLeft(lg);
    if (n > left) throw fail(400, 'That episode needs ' + n.toLocaleString('en-US') + ' characters, and this month\'s ElevenLabs budget has ' + left.toLocaleString('en-US') + ' left.');
  }
  /** Voice an episode in the background, two lines at a time; owners play the files once it is ready. */
  function startVoice(lg, ep) {
    voiceCheck(lg, ep);
    audio.drop(lg.id, ep.id);
    const { voices, model } = voiceSet(lg), n = ep.lines.length;
    ep.voice = { status: 'working', done: 0, n, chars: epChars(ep) };
    let next = 0;
    const worker = async () => {
      while (next < n) {
        const k = next++, l = ep.lines[k];
        const buf = await tts.speak(voices[l.h], l.t, model, HOST_SPEED[l.h] || 1);
        audio.put(lg.id, ep.id, k, buf); charge(lg, l.t.length); ep.voice.done++;
      }
    };
    jobs[ep.id] = Promise.all([worker(), worker()])
      .then(() => { ep.voice = { status: 'ready', n, chars: ep.voice.chars, at: now(), model }; },
        (e) => { audio.drop(lg.id, ep.id); ep.voice = { status: 'failed', error: String((e && e.message) || 'ElevenLabs did not answer.').slice(0, 200) }; })
      .then(() => { delete jobs[ep.id]; save(); });
  }

  /** The commissioner's playoff and season-length choices override what Sleeper reported. */
  function applySettings(lg) { lg.data.playoffStart = lg.settings.playoffStart; lg.data.lastWeek = lg.settings.lastWeek; }

  function newLeague(data, adminRid, cap) {
    const start = Object.keys(data.weeks).map(Number).sort((a, b) => a - b).find((w) => !data.weeks[w].complete);
    if (start == null) throw fail(400, 'This league has no unfinished week to start from. League mode begins with the next week that has not been played.');
    const lg = { id: token().slice(0, 10), data, settings: cleanSettings(defaultSettings(data), { cap }), week: start, startWeek: start, createdAt: now(), syncedAt: now(), tokens: {}, teams: {}, bonus: {}, demoLocked: false };
    data.teams.forEach((t, i) => {
      const f = FT.newFranchise(t.rosterId);
      f.badges = {}; f.history = []; f.color = COLORS[i % COLORS.length];
      lg.teams[t.rosterId] = { f, twin: FT.newFranchise(t.rosterId) };
      lg.tokens[token()] = { rid: t.rosterId, admin: t.rosterId === adminRid };
    });
    applySettings(lg);
    db.leagues[lg.id] = lg;
    return lg;
  }

  function phase(lg) {
    if (lg.week > lg.data.lastWeek || !lg.data.weeks[lg.week]) return lg.week > lg.data.lastWeek ? 'done' : 'open';
    const at = lockAt(lg.data, lg.week, lg.settings);
    return (at == null ? lg.demoLocked : now() >= at) ? 'locked' : 'open';
  }

  /** Settle every week Sleeper has finalized since the last look. */
  function settleReady(lg) {
    let changed = false;
    while (lg.week <= lg.data.lastWeek && lg.data.weeks[lg.week] && lg.data.weeks[lg.week].complete) {
      const rows = [], results = {}, pre = {}, cut = {};
      for (const id in lg.teams) { results[id] = FT.weekResult(lg.data, lg.week, +id); pre[id] = lg.teams[id].f; }
      FT.attachTravel(results, pre, (rid) => FT.teamName(lg.data, rid));
      const wagers = (lg.wagers || {})[lg.week] || [], name = (rid) => FT.teamName(lg.data, rid), news = (lg.news = lg.news || []);
      wagers.forEach((w) => {
        if (w.status === 'offered') w.status = 'expired';
        if (w.status !== 'accepted') return;
        if (!FT.attachWager(results, w)) { w.status = 'void'; return; }
        const won = results[w.from].wager.won;
        w.status = 'settled'; w.winner = won === null ? null : won ? w.from : w.to;
        news.push({ week: lg.week, kind: 'wager', weight: 5, head: w.winner == null ? 'Wager push: ' + name(w.from) + ' and ' + name(w.to) + ' tie' : 'Pay up: ' + name(w.winner) + ' collect ' + '$' + w.amount / 1e3 + 'k', text: w.winner == null ? name(w.from) + ' and ' + name(w.to) + ' tied, so their $' + w.amount / 1e3 + 'k wager is a push.' : name(w.winner) + ' won a $' + w.amount / 1e3 + 'k wager from ' + name(w.winner === w.from ? w.to : w.from) + '.' });
      });
      FT.tradeNews(lg.data, lg.week).forEach((n) => news.push(n));
      const reps = {};
      for (const id in lg.teams) {
        const r = results[id];
        if (!r) continue;
        const t = lg.teams[id];
        const rep = FT.settle(t.f, r);
        // visiting fans in the building cut the bonus the home owner brings into this matchup
        if (rep.visitors) cut[id] = { pct: Math.min(lg.settings.travelCut, Math.round(rep.visitorShare * 200) / 100), visitors: rep.visitors, from: r.oppId };
        t.f.history.push(rep); reps[id] = rep;
        const twinRep = FT.settle(t.twin, r);
        FT.aiTurn(t.twin);
        rows.push({ rid: +id, net: rep.net, twinNet: twinRep.net, twinGross: twinRep.gross });
      }
      // bonuses from this week are added to next week's fantasy score, so the playoff rule looks one week ahead
      const paid = lg.settings.mode !== 'sim' && (lg.settings.playoffBonus || lg.week + 1 < lg.settings.playoffStart);
      lg.bonus[lg.week] = { cap: paid ? lg.settings.cap : 0, payout: lg.settings.payout, paid, rows: FT.bonusTable(rows, paid ? lg.settings.cap : 0, lg.settings.payout) };
      FT.weekStories(lg.data, lg.week, reps, name).forEach((n) => news.push(n));
      lg.cut = lg.cut || {}; lg.cut[lg.week] = cut;
      lg.week++; lg.demoLocked = false; changed = true;
    }
    return changed;
  }

  const syncing = {};
  async function sync(lg, force) {
    if (lg.data.source !== 'sleeper') { if (settleReady(lg)) save(); return; }
    if (!force && now() - lg.syncedAt < SYNC_MS) return;
    if (!syncing[lg.id]) {
      syncing[lg.id] = (async () => {
        try {
          const fresh = await provider.load(lg.data.leagueId, null);
          fresh.myRosterId = null; fresh.players = lg.data.players || {};
          lg.data = fresh; lg.syncedAt = now(); applySettings(lg);
          settleReady(lg); save();
          provider.names(lg.data).then((c) => c && save()).catch(() => {});
        } finally { delete syncing[lg.id]; }
      })();
    }
    await syncing[lg.id];
  }

  function find(tok) {
    for (const id in db.leagues) { const who = db.leagues[id].tokens[tok]; if (who) return { lg: db.leagues[id], who }; }
    throw fail(401, 'This league link is not valid. Ask your commissioner for a new one.');
  }

  /** The commissioner's score sheet: for every week that carries bonuses, each team's raw Sleeper score, the bonus
      it brings (after any visiting-fan cut, or the commissioner's own edit) and the resulting score. */
  function sheets(lg) {
    const out = {};
    for (const w in lg.bonus) {
      const W = +w + 1, wk = lg.data.weeks[W], tb = lg.bonus[w];
      if (!wk || !tb.paid) continue;
      const cuts = (lg.cut || {})[W], ov = (lg.override || {})[W] || {}, by = {};
      tb.rows.forEach((r) => {
        const c = cuts && cuts[r.rid], calc = c ? Math.round(r.bonus * (1 - c.pct) * 10) / 10 : r.bonus;
        by[r.rid] = { earned: r.bonus, cut: c ? c.pct : 0, calc, bonus: ov[r.rid] != null ? ov[r.rid] : calc, edited: ov[r.rid] != null };
      });
      out[W] = {
        final: !!wk.complete && !!cuts,
        rows: Object.keys(wk.teams).map((id) => {
          const b = by[id] || { earned: 0, cut: 0, calc: 0, bonus: 0, edited: false }, raw = wk.teams[id].pts;
          return Object.assign({ rid: +id, opp: FT.opponentOf(wk, +id), raw, adj: Math.round((raw + b.bonus) * 100) / 100 }, b);
        }),
      };
    }
    return out;
  }

  /** An episode from the browser: plain text and numbers only, within size limits. The page escapes all of it again. */
  function cleanEpisode(ep) {
    if (!ep || typeof ep !== 'object' || !Array.isArray(ep.lines) || !Array.isArray(ep.slides)) return null;
    const HOSTS = ['rex', 'penny', 'dusty'], str = (x, n) => String(x == null ? '' : x).slice(0, n);
    const hosts = (Array.isArray(ep.hosts) ? ep.hosts : []).filter((h) => HOSTS.indexOf(h) >= 0).slice(0, 3);
    const slides = ep.slides.slice(0, 60);
    const lines = ep.lines.slice(0, 120).filter((l) => l && HOSTS.indexOf(l.h) >= 0 && typeof l.t === 'string' && l.t.trim())
      .map((l) => ({ h: l.h, t: str(l.t, 500), s: Math.max(0, Math.min(slides.length - 1, Math.floor(+l.s) || 0)) }));
    if (!hosts.length || !lines.length || JSON.stringify(slides).length > 40000) return null;
    const words = lines.reduce((a, l) => a + (l.t.match(/\S+/g) || []).length, 0);
    return {
      title: str(ep.title, 80) || 'Untitled episode', week: Math.max(0, Math.min(30, Math.floor(+ep.week) || 0)),
      kinds: (Array.isArray(ep.kinds) ? ep.kinds : []).filter((k) => ['recap', 'preview', 'race', 'money', 'season'].indexOf(k) >= 0),
      hosts, style: ['clean', 'spicy', 'savage'].indexOf(ep.style) >= 0 ? ep.style : 'spicy', length: str(ep.length, 4),
      lines, slides: JSON.parse(JSON.stringify(slides)), words, secs: Math.round(words / 2.6),
    };
  }

  function view(lg, who, origin) {
    const through = lg.week - 1;
    const st = FT.standings(lg.data, through);
    const me = lg.teams[who.rid];
    const S = Object.assign({}, me.f, { name: FT.teamName(lg.data, who.rid), v: 1 });
    const board = Object.keys(lg.teams).map((id) => {
      const f = lg.teams[id].f, s = st[id] || { w: 0, l: 0, t: 0 };
      return { rid: +id, me: +id === who.rid, name: FT.teamName(lg.data, +id), value: FT.value(f), fans: f.fans, stadium: f.stadium, lots: Object.keys(f.grid).length, rail: FT.railReady(f), links: f.links || [], gross: f.history.reduce((a, r) => a + r.gross, 0), net: f.history.reduce((a, r) => a + r.net, 0), district: { grid: f.grid, stadium: f.stadium, color: f.color, color2: f.color2, setting: f.setting, fill: Math.min(1, FT.forecast(f).attendance / FT.forecast(f).capacity) }, record: s.w + '-' + s.l + (s.t ? '-' + s.t : '') };
    }).sort((a, b) => b.value - a.value);
    const v = {
      leagueMode: true, league: Object.assign({}, lg.data, { myRosterId: who.rid }), S, admin: !!who.admin, cap: lg.settings.cap, settings: lg.settings,
      week: lg.week, startWeek: lg.startWeek, phase: phase(lg), lockAt: lockAt(lg.data, lg.week, lg.settings), now: now(), board, sheet: sheets(lg), bonus: lg.bonus, cut: lg.cut || {},
      syncedAt: lg.syncedAt, demo: lg.data.source !== 'sleeper',
    };
    const mu = FT.matchup(lg.data, lg.week, who.rid);
    if (mu && !mu.bye && lg.teams[mu.oppId]) v.travel = mu.home ? { in: FT.travelers(lg.teams[mu.oppId].f, me.f) } : { out: FT.travelers(me.f, lg.teams[mu.oppId].f) };
    v.news = (lg.news || []).slice(-400);
    v.episodes = (lg.episodes || []).map((e) => Object.assign({}, e, { by: FT.teamName(lg.data, e.rid) }));
    if (who.admin) { const vs = voiceSet(lg); v.voice = { ready: !!tts, used: voiceUsed(lg), left: voiceLeft(lg), budget: vs.budget, voices: vs.voices, model: vs.model }; }
    v.wagers = ((lg.wagers || {})[lg.week] || []).filter((w) => w.from === who.rid || w.to === who.rid);
    v.wagerOpen = v.phase === 'open' && FT.wagerOpen(lg.data, lg.week, who.rid);
    v.railOffers = (lg.railOffers || []).filter((o) => o.status === 'offered' && (o.from === who.rid || o.to === who.rid));
    if (who.admin) {
      v.invites = Object.keys(lg.tokens).map((t) => ({ rid: lg.tokens[t].rid, name: FT.teamName(lg.data, lg.tokens[t].rid), admin: !!lg.tokens[t].admin, token: t }));
    }
    return v;
  }

  function act(lg, who, b) {
    const f = lg.teams[who.rid].f, open = phase(lg) === 'open';
    const needOpen = () => { if (!open) throw fail(409, 'This week is locked. Changes open again once the week settles.'); };
    const must = (ok, msg) => { if (!ok) throw fail(400, msg); };
    switch (b.a) {
      case 'build': needOpen(); must(FT.build(f, String(b.k), String(b.type)), 'That cannot be built there, or you cannot afford it.'); break;
      case 'upgrade': needOpen(); must(FT.upgrade(f, String(b.k)), 'That cannot be upgraded right now.'); break;
      case 'demolish': needOpen(); must(FT.demolish(f, String(b.k)), 'There is nothing to demolish there.'); break;
      case 'stadium': needOpen(); must(FT.upgradeStadium(f), 'The stadium cannot be expanded right now.'); break;
      case 'price': needOpen(); must([0, 1, 2].indexOf(b.v) >= 0, 'Unknown ticket price.'); f.price = b.v; break;
      case 'promo': needOpen(); must(FT.PROMOS[b.v] && FT.PROMOS[b.v].cost <= f.cash, 'That promotion is not available.'); f.promo = b.v; break;
      case 'mini': { // the score is reported by the owner's browser, so the boost is small and the commissioner can turn it off
        needOpen(); must(FT.MINI[b.type] && typeof b.score === 'number' && isFinite(b.score), 'Unknown mini-game.');
        must(FT.miniUnlocked(f.grid, b.type), 'Upgrade that building once to unlock its mini-game.');
        FT.recordMini(f, b.type, b.score);
        if (lg.settings.miniBoost === false && f.mini[b.type]) f.mini[b.type].boost = 0;
        break;
      }
      case 'wager': { // offer this week's real opponent a cash bet on the fantasy result
        needOpen();
        const amt = Math.round(+b.amount), m = FT.matchup(lg.data, lg.week, who.rid);
        must(FT.wagerOpen(lg.data, lg.week, who.rid), 'Wagers close once the first points are scored, and need an opponent.');
        must(amt >= FT.WAGER_MIN && amt <= FT.WAGER_MAX, 'A wager is between $' + FT.WAGER_MIN / 1e3 + 'k and $' + FT.WAGER_MAX / 1e3 + 'k.');
        must(f.cash >= amt, 'You do not have that much cash.');
        const list = ((lg.wagers = lg.wagers || {})[lg.week] = lg.wagers[lg.week] || []);
        must(!list.some((w) => (w.status === 'offered' || w.status === 'accepted') && [w.from, w.to].indexOf(who.rid) >= 0), 'You already have a wager on this matchup.');
        list.push({ from: who.rid, to: m.oppId, amount: amt, status: 'offered' });
        break;
      }
      case 'wagerReply': case 'wagerCancel': {
        needOpen();
        const w = ((lg.wagers || {})[lg.week] || []).find((x) => x.status === 'offered' && (b.a === 'wagerCancel' ? x.from : x.to) === who.rid);
        must(w, 'There is no open wager offer.');
        if (b.a === 'wagerCancel') { w.status = 'cancelled'; break; }
        if (!b.accept) { w.status = 'declined'; break; }
        must(FT.wagerOpen(lg.data, lg.week, who.rid), 'Wagers close once the first points are scored.');
        must(f.cash >= w.amount && lg.teams[w.from].f.cash >= w.amount, 'Both owners need $' + w.amount / 1e3 + 'k in cash to lock this in.');
        w.status = 'accepted';
        (lg.news = lg.news || []).push({ week: lg.week, kind: 'wager', weight: 4, head: 'Money on the line: ' + FT.teamName(lg.data, w.from) + ' and ' + FT.teamName(lg.data, w.to) + ' bet $' + w.amount / 1e3 + 'k', text: FT.teamName(lg.data, w.from) + ' and ' + FT.teamName(lg.data, w.to) + ' put $' + w.amount / 1e3 + 'k on their Week ' + lg.week + ' matchup.' });
        break;
      }
      case 'rail': { // propose a rail link to another owner
        const to = +b.to, other = lg.teams[to] && lg.teams[to].f;
        must(other && to !== who.rid, 'Pick another owner.');
        must(!FT.linked(f, other), 'Those cities are already linked.');
        const offers = (lg.railOffers = lg.railOffers || []);
        must(!offers.some((o) => o.status === 'offered' && ((o.from === who.rid && o.to === to) || (o.from === to && o.to === who.rid))), 'There is already an offer between you.');
        must(FT.railReady(f), 'You need a level ' + FT.RAIL_LEVEL + ' Transit Hub and a free rail slot.');
        offers.push({ from: who.rid, to, status: 'offered' });
        break;
      }
      case 'railReply': case 'railCancel': {
        const o = (lg.railOffers || []).find((x) => x.status === 'offered' && (b.a === 'railCancel' ? x.from === who.rid && x.to === +b.with : x.to === who.rid && x.from === +b.with));
        must(o, 'There is no open rail offer.');
        if (b.a === 'railCancel') { o.status = 'cancelled'; break; }
        if (!b.accept) { o.status = 'declined'; break; }
        const err = FT.buildRail(lg.teams[o.from].f, f);
        must(!err, err);
        o.status = 'built';
        (lg.news = lg.news || []).push({ week: lg.week, kind: 'rail', weight: 5, head: 'All aboard: rail line opens between ' + FT.teamName(lg.data, o.from) + ' and ' + FT.teamName(lg.data, o.to), text: 'A rail line now links ' + FT.teamName(lg.data, o.from) + ' and ' + FT.teamName(lg.data, o.to) + '.' });
        break;
      }
      case 'style': { // cosmetic only, so it is allowed even while the week is locked
        if (b.color != null) { must(/^#[0-9a-f]{6}$/i.test(b.color), 'Unknown colour.'); f.color = b.color; }
        if (b.color2 != null) { must(/^#[0-9a-f]{6}$/i.test(b.color2), 'Unknown colour.'); f.color2 = b.color2; }
        if (b.setting != null) { must(['metro', 'mountain', 'river', 'beach'].indexOf(b.setting) >= 0, 'Unknown city setting.'); f.setting = b.setting; }
        break;
      }
      case 'color': must(/^#[0-9a-f]{6}$/i.test(b.v), 'Unknown colour.'); f.color = b.v; break;
      case 'episode': { // the commissioner's Hot Mic episode, published for the whole league (and voiced, when asked)
        must(who.admin, 'Only the commissioner publishes Hot Mic episodes for the league.');
        const ep = cleanEpisode(b.ep);
        must(ep, 'That episode could not be read.');
        const list = (lg.episodes = lg.episodes || []);
        must(list.filter((e) => e.rid === who.rid && e.at > now() - 864e5).length < 8, 'That is plenty of episodes for one day.');
        Object.assign(ep, { id: 'ep' + now().toString(36) + who.rid, rid: who.rid, at: now() });
        if (b.voice) voiceCheck(lg, ep);
        list.push(ep);
        while (list.length > 60) { const old = list.shift(); audio.drop(lg.id, old.id); }
        if (b.voice) startVoice(lg, ep);
        break;
      }
      case 'voice': { // voice (or re-voice) a published episode with the league's ElevenLabs voices
        must(who.admin, 'Only the commissioner can voice episodes.');
        const ep = (lg.episodes || []).find((e) => e.id === String(b.id));
        must(ep, 'That episode is gone.');
        startVoice(lg, ep);
        break;
      }
      case 'episodeDel': {
        const list = lg.episodes || [], i = list.findIndex((e) => e.id === String(b.id) && (e.rid === who.rid || who.admin));
        must(i >= 0, 'That episode is not yours to remove.');
        must(!(list[i].voice && list[i].voice.status === 'working'), 'That episode is being voiced. Remove it when it is done.');
        audio.drop(lg.id, list[i].id);
        list.splice(i, 1);
        break;
      }
      case 'override': { // the commissioner's own number for one team's bonus in one week; null goes back to the calculated value
        must(who.admin, 'Only the commissioner can edit score adjustments.');
        const W = +b.week; must(Number.isInteger(W) && lg.bonus[W - 1], 'There is no bonus table for that week.');
        must(b.v && typeof b.v === 'object', 'Missing adjustments.');
        lg.override = lg.override || {}; const o = (lg.override[W] = lg.override[W] || {});
        for (const id in b.v) {
          must(lg.teams[id], 'Unknown team.');
          if (b.v[id] === null) delete o[id];
          else { must(typeof b.v[id] === 'number' && b.v[id] >= 0 && b.v[id] <= 50, 'An adjustment must be between 0 and 50 points.'); o[id] = Math.round(b.v[id] * 10) / 10; }
        }
        break;
      }
      case 'settings': must(who.admin, 'Only the commissioner can change league settings.'); must(b.v && typeof b.v === 'object', 'Missing settings.'); lg.settings = cleanSettings(lg.settings, b.v); applySettings(lg); break;
      case 'demoLock': must(who.admin && lg.data.source !== 'sleeper', 'Demo leagues only.'); lg.demoLocked = true; break;
      case 'demoFinish': must(who.admin && lg.data.source !== 'sleeper', 'Demo leagues only.'); FT.setDemoWeek(lg.data, lg.data.demoThrough + 1); settleReady(lg); break;
      default: throw fail(400, 'Unknown action.');
    }
    save();
  }

  async function api(method, url, body, origin) {
    const tok = url.searchParams.get('t') || '';
    const route = method + ' ' + url.pathname;
    if (route === 'GET /api/ping') return { ok: true, demo: demoAllowed, needsKey: !!opts.createKey };
    if (route === 'POST /api/leagues') {
      if (opts.createKey && body.key !== opts.createKey) throw fail(403, 'A server key is needed to create a league here.');
      const cap = typeof body.cap === 'number' ? body.cap : 5;
      let data, adminRid;
      if (body.demo) {
        if (!demoAllowed) throw fail(403, 'Demo leagues are turned off on this server.');
        data = FT.demoLeague(2026, 9); adminRid = 1;
      } else {
        if (!/^\d{6,24}$/.test(String(body.leagueId || ''))) throw fail(400, 'Missing Sleeper league.');
        if (Object.values(db.leagues).some((l) => l.data.leagueId === String(body.leagueId))) throw fail(409, 'This Sleeper league already has a league-mode season here. Open this site in the browser you created it from to get back in, or use your commissioner link. Lost it? The README explains how to recover it from the league data.');
        data = await provider.load(String(body.leagueId), String(body.userId || ''));
        adminRid = data.myRosterId != null ? data.myRosterId : data.teams[0].rosterId;
      }
      const lg = newLeague(data, adminRid, cap);
      save();
      if (!body.demo) provider.names(lg.data).then((c) => c && save()).catch(() => {});
      return { token: Object.keys(lg.tokens).find((t) => lg.tokens[t].admin) };
    }
    if (route === 'GET /api/state') { const { lg, who } = find(tok); await sync(lg, url.searchParams.get('sync') === '1' && who.admin).catch(() => {}); return view(lg, who, origin); }
    if (route === 'GET /api/audio') { // one voiced line, for any owner of the league
      const { lg } = find(tok), ep = (lg.episodes || []).find((e) => e.id === url.searchParams.get('ep')), i = +url.searchParams.get('i');
      if (!ep || !ep.voice || ep.voice.status !== 'ready' || !Number.isInteger(i) || i < 0 || i >= ep.voice.n) throw fail(404, 'No audio for that line.');
      const buf = audio.get(lg.id, ep.id, i);
      if (!buf) throw fail(404, 'No audio for that line.');
      return { binary: buf, type: 'audio/mpeg' };
    }
    if (route === 'GET /api/voices' || route === 'POST /api/voiceTest') {
      const { lg, who } = find(tok);
      if (!who.admin) throw fail(403, 'Only the commissioner sets up Hot Mic voices.');
      if (!tts) throw fail(400, 'The league server has no ElevenLabs key. Set ELEVENLABS_API_KEY where the server runs, then restart it.');
      try {
        if (route === 'GET /api/voices') return { voices: await tts.voices() };
        const h = String(body.h), voice = String(body.voice || voiceSet(lg).voices[h] || '');
        if (!HOST_SPEED[h] || !VOICE_ID.test(voice)) throw fail(400, 'Unknown host or voice.');
        const text = { rex: 'Rex Dalton here, and this is Hot Mic!', penny: 'Penny Okafor on the money desk. Let\'s check the books.', dusty: 'Dusty Brannigan. Back in my day, we tested microphones by yelling.' }[h];
        if (text.length > voiceLeft(lg)) throw fail(400, 'This month\'s ElevenLabs budget is spent.');
        const buf = await tts.speak(voice, text, voiceSet(lg).model, HOST_SPEED[h]);
        charge(lg, text.length); save();
        return { audio: buf.toString('base64') };
      } catch (e) { throw e.status ? e : fail(502, String(e.message || 'ElevenLabs did not answer.')); }
    }
    if (route === 'POST /api/act') { const { lg, who } = find(tok); await sync(lg, false).catch(() => {}); act(lg, who, body || {}); return view(lg, who, origin); }
    throw fail(404, 'Not found.');
  }

  function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const send = (status, obj) => { const s = JSON.stringify(obj); res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(s); };
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' || (url.pathname !== '/' && url.pathname !== '/index.html')) { res.writeHead(404); return res.end('Not found'); }
      const page = path.join(__dirname, 'dist', 'franchise-tycoon.html');
      if (!fs.existsSync(page)) { res.writeHead(500); return res.end('Run "node build.js" first.'); }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      return fs.createReadStream(page).pipe(res);
    }
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 64000) req.destroy(); }); // room for an episode's slides (cleanEpisode allows 40,000)
    req.on('end', () => {
      let body = {};
      try { if (raw) body = JSON.parse(raw); } catch (e) { return send(400, { error: 'Bad request.' }); }
      api(req.method, url, body, req.headers.host).then((out) => {
        if (out && out.binary) { res.writeHead(200, { 'content-type': out.type, 'content-length': out.binary.length, 'cache-control': 'private, max-age=86400' }); return res.end(out.binary); }
        send(200, out);
      }, (e) => send(e.status || 500, { error: e.status ? e.message : 'The server hit an error. Try again in a minute.' }));
    });
  }
  return { handle, api, db: () => db, lockAt, phase, voicing: () => Promise.all(Object.values(jobs)) };
}

if (require.main === module) {
  const port = +process.env.PORT || 8787;
  const key = process.env.ELEVENLABS_API_KEY || '';
  const app = createApp({ dataFile: process.env.DATA_FILE || path.join(__dirname, 'data', 'leagues.json'), demo: process.env.DEMO === '1', createKey: process.env.CREATE_KEY || '', tts: key ? elevenLabs(key) : null });
  http.createServer(app.handle).listen(port, () => console.log('Franchise Tycoon league server on http://localhost:' + port + (key ? ' (Hot Mic voices: ElevenLabs)' : '')));
}
module.exports = { createApp, lockAt, easternToUtc, defaultSettings, cleanSettings, elevenLabs };
