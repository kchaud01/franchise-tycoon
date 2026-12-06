// The Comms Center: analysis, the Hot Mic writer, Legacy from Sleeper history, and shared episodes. Run: node test/studio.js
const assert = require('assert');
const FT = require('../src/engine.js');
require('../src/league.js');
require('../src/studio.js');
const { createApp } = require('../server.js');
const St = FT.Studio;
const U = (p) => new URL('http://x' + p);

(async () => {
  // --- a demo season, nine weeks played ---
  const L = FT.demoLeague(2026, 9), S = FT.newGame(L, {});
  for (let i = 0; i < 9; i++) FT.playWeek(S, L);
  const nameOf = (r) => (r === S.rid ? S.name : FT.teamName(L, r));
  const ctx = { league: L, me: S.rid, nameOf, colorOf: () => '#e4572e', board: FT.leaderboard(S, L), news: S.news, history: S.history, recapWeek: 9, previewWeek: 10 };

  // win chances are symmetric and favour the better scorer
  const form = St.scoring(L, 9), ids = L.teams.map((t) => t.rosterId);
  ids.forEach((a) => ids.forEach((b) => assert(Math.abs(St.winProb(form[a], form[b]) + St.winProb(form[b], form[a]) - 1) < 1e-9)));
  const best = ids.slice().sort((a, b) => form[b].avg - form[a].avg)[0], worst = ids.slice().sort((a, b) => form[a].avg - form[b].avg)[0];
  assert(St.winProb(form[best], form[worst]) > 0.6, 'the top scorer is favoured over the bottom one');

  // playoff odds: exactly `spots` teams get in each simulated season, same seed gives the same answer
  const rc = St.race(L, 9, { seed: 7, sims: 3000 });
  const total = Object.values(rc.odds).reduce((a, o) => a + o.playoff, 0);
  assert(Math.abs(total - rc.spots * 100) < 1e-6, 'playoff odds add up to the number of spots');
  assert(Math.abs(Object.values(rc.odds).reduce((a, o) => a + o.top, 0) - 100) < 1e-6 && Math.abs(Object.values(rc.odds).reduce((a, o) => a + o.last, 0) - 100) < 1e-6);
  assert.deepStrictEqual(St.race(L, 9, { seed: 7, sims: 3000 }), rc, 'the race is reproducible');
  assert.strictEqual(rc.weeksLeft, 5);
  const done = St.race(L, 14, { seed: 1, sims: 200 });
  assert.strictEqual(done.weeksLeft, 0);
  Object.values(done.odds).forEach((o) => assert(o.playoff === 0 || o.playoff === 100, 'a finished regular season has no maybes'));

  // storylines: every segment has something, no id repeats
  const A = St.angles(ctx);
  ['recap', 'preview', 'race', 'money', 'season'].forEach((k) => assert(A.some((a) => a.seg === k && !a.opener), 'angles for ' + k));
  assert.strictEqual(new Set(A.map((a) => a.id)).size, A.length);
  assert(A.some((a) => a.id === 'gotw10'), 'a game of the week for the coming week');

  // the writer: stays near its length, uses only the chosen hosts, every line points at a real slide
  for (const length of ['30s', '1m', '90s', '2m']) {
    for (const style of ['clean', 'spicy', 'savage']) {
      const ep = St.writeEpisode(ctx, { kinds: ['recap', 'preview', 'race', 'money', 'season'], hosts: ['rex', 'penny'], length, style, seed: 3 });
      assert(ep.words <= St.LENGTHS[length][0] * 1.25, length + ' ' + style + ' runs ' + ep.words + ' words');
      assert(ep.lines.every((l) => (l.h === 'rex' || l.h === 'penny') && l.s >= 0 && l.s < ep.slides.length && l.t.length));
      assert(!/undefined|NaN|\{\w+\}/.test(St.scriptText(ep)), 'no template leftovers: ' + St.scriptText(ep));
      const said = ep.lines.map((l) => l.t);
      assert.strictEqual(new Set(said).size, said.length, 'nobody repeats a line');
    }
  }
  const clean = St.writeEpisode(ctx, { kinds: ['recap'], hosts: ['rex', 'dusty'], length: '2m', style: 'clean', seed: 4 });
  const savage = St.writeEpisode(ctx, { kinds: ['recap'], hosts: ['rex', 'dusty'], length: '2m', style: 'savage', seed: 4 });
  assert.notStrictEqual(St.scriptText(clean), St.scriptText(savage), 'style changes the words');
  // a picked angle always makes the cut, even a low-weight one
  const low = A.filter((a) => a.seg === 'recap' && !a.opener).sort((a, b) => a.weight - b.weight)[0];
  const withPick = St.writeEpisode(ctx, { kinds: ['recap'], hosts: ['rex'], length: '30s', style: 'spicy', seed: 2, picked: [low.id] });
  assert(withPick.lines.some((l) => l.t === low.say('spicy').replace(/\s+/g, ' ').trim()), 'the picked angle is read');
  // producer notes are read out
  assert(St.writeEpisode(ctx, { kinds: ['recap'], hosts: ['penny'], notes: 'Shout out the Goblins.', seed: 1 }).lines.some((l) => /Shout out the Goblins/.test(l.t)));

  // editing the script: host names parse, unknown prefixes stay with the speaker, slides follow team names
  const ep = St.writeEpisode(ctx, { kinds: ['recap', 'preview'], hosts: ['rex', 'penny'], length: '1m', seed: 1 });
  const same = St.parseScript(St.scriptText(ep), ep, ids.map(nameOf));
  assert.deepStrictEqual(same, ep.lines, 'an untouched script round-trips');
  const edited = St.parseScript('Penny: Hello there.\nDUSTY: ' + nameOf(10) + ' look rough.\nno prefix here', ep, ids.map(nameOf));
  assert.deepStrictEqual(edited.map((l) => l.h), ['penny', 'dusty', 'dusty']);
  assert(JSON.stringify(ep.slides[edited[1].s]).indexOf(nameOf(10)) >= 0 || edited[1].s === edited[0].s);
  const prompt = St.promptFor(ctx, { kinds: ['race'], hosts: ['rex', 'dusty'], length: '90s', style: 'savage', notes: 'be mean' }, A);
  assert(/REX/.test(prompt) && /DUSTY/.test(prompt) && /be mean/.test(prompt) && /On the bubble/.test(prompt));

  // slides escape whatever a published episode carries
  const evil = St.slideHTML({ t: 'big', head: '<img src=x onerror=alert(1)>', color: 'red;background:url(//evil)', kicker: 'k' });
  assert(evil.indexOf('<img') < 0 && evil.indexOf('evil') < 0);
  assert(St.slideHTML({ t: 'odds', rows: 'nope' }) && St.slideHTML(null) && St.slideHTML({ t: 'versus', a: { name: 'A' }, b: { name: 'B' }, p: 'x' }).indexOf('NaN') < 0);

  // --- Legacy: demo seasons ---
  const hist = FT.demoHistory(L, 4);
  assert.strictEqual(hist.length, 4);
  hist.forEach((h) => assert.deepStrictEqual(Object.values(h.places).sort(), [1, 2, 3, 4], 'four places each season'));
  const lg = St.legacy(hist, L);
  assert.strictEqual(lg.champions.length, 4);
  assert.strictEqual(lg.people.length, 10);
  assert.strictEqual(lg.people.reduce((a, p) => a + p.titles.length, 0), 4, 'one title a season');
  assert.strictEqual(lg.people.reduce((a, p) => a + p.seasons, 0), 40);
  assert(lg.records.high[0].pts >= lg.records.high[1].pts && lg.records.close[0].margin <= lg.records.close[1].margin);
  assert.deepStrictEqual(St.legacy([], L).champions, [], 'year one still has a records book');
  assert(St.legacy([], L).records.high.length);

  // --- Legacy: Sleeper history, following previous_league_id ---
  const routes = { '/state/nfl': { season: '2026', league_season: '2026', season_type: 'regular', week: 5 }, '/league/NOW': { league_id: 'NOW', season: '2026', previous_league_id: 'P25', settings: {} } };
  const season = (id, yr, prev, champ) => {
    routes['/league/' + id] = { league_id: id, name: 'Old ' + yr, season: yr, status: 'complete', previous_league_id: prev, settings: { playoff_week_start: 3, playoff_teams: 2 } };
    routes['/league/' + id + '/rosters'] = [1, 2, 3, 4].map((i) => ({ roster_id: i, owner_id: 'u' + i }));
    routes['/league/' + id + '/users'] = [1, 2, 3, 4].map((i) => ({ user_id: 'u' + i, display_name: 'Owner' + i }));
    for (let w = 1; w <= 3; w++) routes['/league/' + id + '/matchups/' + w] = [1, 2, 3, 4].map((i) => ({ roster_id: i, matchup_id: w === 3 ? (i <= 2 ? 1 : 2) : i % 2 ? 1 : 2, points: i === champ ? 130 : 90 + i * w, starters: [], players_points: {} }));
    routes['/league/' + id + '/winners_bracket'] = [{ r: 1, m: 1, t1: champ, t2: champ === 1 ? 2 : 1, w: champ, l: champ === 1 ? 2 : 1, p: 1 }, { r: 1, m: 2, t1: 3, t2: 4, w: 4, l: 3, p: 3 }];
  };
  season('P25', '2025', 'P24', 2); season('P24', '2024', '0', 1);
  const seen = [];
  global.fetch = async (url) => { const p = url.replace('https://api.sleeper.app/v1', ''); seen.push(p); return { ok: p in routes, status: p in routes ? 200 : 404, json: async () => routes[p] }; };
  const past = await FT.Sleeper.loadHistory('NOW');
  assert.deepStrictEqual(past.map((x) => x.season), ['2025', '2024'], 'newest first, stops at the first season');
  assert(!seen.some((p) => /transactions/.test(p)), 'history skips trades');
  assert.deepStrictEqual(past[0].places, { 2: 1, 1: 2, 4: 3, 3: 4 });
  assert.strictEqual(past[0].playoffSpots, 2);
  const sl = St.legacy(past, null);
  assert.deepStrictEqual(sl.champions.map((c) => c.podium[0].name), ['Owner2', 'Owner1']);
  const o1 = sl.people.find((p) => p.name === 'Owner1');
  assert.strictEqual(o1.seasons, 2); assert.deepStrictEqual(o1.titles, ['2024']); assert.strictEqual(o1.top2, 2);

  // --- league mode: the commissioner publishes episodes for everyone, and the server voices them ---
  const spoken = [];
  let ttsFail = null;
  const tts = {
    voices: async () => [{ id: 'abcdefgh12', name: 'Custom' }],
    speak: async (voice, text, model, speed) => { if (ttsFail) throw new Error(ttsFail); spoken.push({ voice, text, model, speed }); return Buffer.from('mp3:' + voice + ':' + text); },
  };
  const app = createApp({ demo: true, tts });
  const { token: admin } = await app.api('POST', U('/api/leagues'), { demo: true, cap: 5 });
  let v = await app.api('GET', U('/api/state?t=' + admin), {});
  const owner = v.invites.find((i) => !i.admin).token;
  const lctx = { league: v.league, me: v.S.rid, nameOf: (r) => FT.teamName(v.league, r), board: v.board, news: v.news, history: [], recapWeek: 9, previewWeek: 10 };
  const lep = St.writeEpisode(lctx, { kinds: ['recap', 'preview'], hosts: ['rex', 'penny'], length: '1m', seed: 1 });
  lep.lines.push({ h: 'villain', t: 'drop me' }, { h: 'rex', t: 'x'.repeat(900), s: 999 });
  v = await app.api('POST', U('/api/act?t=' + admin), { a: 'episode', ep: Object.assign({}, lep, { title: 'Mine', extra: 'ignored' }) });
  assert.strictEqual(v.episodes.length, 1);
  const pub = v.episodes[0];
  assert.strictEqual(pub.title, 'Mine'); assert(!('extra' in pub)); assert.strictEqual(pub.by, FT.teamName(v.league, v.S.rid));
  assert(pub.lines.every((l) => l.h !== 'villain' && l.t.length <= 500 && l.s < pub.slides.length), 'lines are cleaned');
  const o = await app.api('GET', U('/api/state?t=' + owner), {});
  assert.strictEqual(o.episodes.length, 1, 'every owner sees it');
  assert(!o.voice && v.voice && v.voice.ready && v.voice.left === 10000, 'only the commissioner sees the voice budget');
  let refusedOwner = false;
  try { await app.api('POST', U('/api/act?t=' + owner), { a: 'episode', ep: lep }); } catch (e) { refusedOwner = /commissioner/.test(e.message); }
  assert(refusedOwner, 'owners cannot publish');
  refusedOwner = false;
  try { await app.api('GET', U('/api/voices?t=' + owner), {}); } catch (e) { refusedOwner = e.status === 403; }
  assert(refusedOwner, 'owners cannot list voices');
  assert.strictEqual((await app.api('GET', U('/api/voices?t=' + admin), {})).voices[0].id, 'abcdefgh12');
  // voice choices are validated; a bad id keeps the old one
  v = await app.api('POST', U('/api/act?t=' + admin), { a: 'settings', v: { voices: { rex: 'abcdefgh12', penny: '../../etc' }, voiceModel: 'eleven_multilingual_v2', voiceBudget: 5000 } });
  assert.deepStrictEqual([v.voice.voices.rex, v.voice.voices.penny, v.voice.model, v.voice.budget], ['abcdefgh12', 'Xb7hH8MSUJpSbSDYk0k2', 'eleven_multilingual_v2', 5000]);
  // voicing: once on the server, every line, with each host's voice; owners fetch the same audio
  const chars = pub.lines.reduce((a, l) => a + l.t.length, 0);
  v = await app.api('POST', U('/api/act?t=' + admin), { a: 'voice', id: pub.id });
  assert.strictEqual(v.episodes[0].voice.status, 'working');
  await app.voicing();
  v = await app.api('GET', U('/api/state?t=' + admin), {});
  const ve = v.episodes[0];
  assert.strictEqual(ve.voice.status, 'ready'); assert.strictEqual(ve.voice.n, pub.lines.length);
  assert.strictEqual(spoken.length, pub.lines.length); assert(spoken.every((x) => x.model === 'eleven_multilingual_v2'));
  assert(spoken.filter((x) => x.voice === 'abcdefgh12').length === pub.lines.filter((l) => l.h === 'rex').length, 'Rex speaks with his voice');
  assert.strictEqual(v.voice.used, chars); assert.strictEqual(v.voice.left, 5000 - chars);
  const clip = await app.api('GET', U('/api/audio?t=' + owner + '&ep=' + ve.id + '&i=0'), {});
  assert.strictEqual(String(clip.binary), 'mp3:' + spoken.find((x) => x.text === pub.lines[0].t).voice + ':' + pub.lines[0].t); assert.strictEqual(clip.type, 'audio/mpeg');
  refusedOwner = false;
  try { await app.api('GET', U('/api/audio?t=' + owner + '&ep=' + ve.id + '&i=' + ve.voice.n), {}); } catch (e) { refusedOwner = e.status === 404; }
  assert(refusedOwner, 'no audio past the last line');
  // the monthly budget is enforced, and a failure is reported on the episode
  await app.api('POST', U('/api/act?t=' + admin), { a: 'settings', v: { voiceBudget: chars + 10 } });
  refusedOwner = false;
  try { await app.api('POST', U('/api/act?t=' + admin), { a: 'voice', id: pub.id }); } catch (e) { refusedOwner = /budget/.test(e.message); }
  assert(refusedOwner, 'over budget is refused');
  await app.api('POST', U('/api/act?t=' + admin), { a: 'settings', v: { voiceBudget: 100000 } });
  ttsFail = 'Your ElevenLabs credits are used up for this month.';
  await app.api('POST', U('/api/act?t=' + admin), { a: 'voice', id: pub.id }); await app.voicing();
  v = await app.api('GET', U('/api/state?t=' + admin), {});
  assert.strictEqual(v.episodes[0].voice.status, 'failed'); assert(/credits/.test(v.episodes[0].voice.error));
  ttsFail = null;
  const t = await app.api('POST', U('/api/voiceTest?t=' + admin), { h: 'dusty', voice: 'abcdefgh12' });
  assert(Buffer.from(t.audio, 'base64').toString().startsWith('mp3:abcdefgh12:Dusty'));
  // publishing with voice: true voices it straight away
  v = await app.api('POST', U('/api/act?t=' + admin), { a: 'episode', ep: Object.assign({}, lep, { title: 'Voiced' }), voice: true });
  await app.voicing();
  v = await app.api('GET', U('/api/state?t=' + admin), {});
  assert.strictEqual(v.episodes.find((e) => e.title === 'Voiced').voice.status, 'ready');
  v = await app.api('POST', U('/api/act?t=' + admin), { a: 'episodeDel', id: v.episodes.find((e) => e.title === 'Voiced').id });
  // a server without a key says so
  const bare = createApp({ demo: true });
  const { token: ba } = await bare.api('POST', U('/api/leagues'), { demo: true, cap: 5 });
  const bv = await bare.api('GET', U('/api/state?t=' + ba), {});
  assert.strictEqual(bv.voice.ready, false);
  refusedOwner = false;
  try { await bare.api('POST', U('/api/act?t=' + ba), { a: 'episode', ep: lep, voice: true }); } catch (e) { refusedOwner = /ELEVENLABS_API_KEY/.test(e.message); }
  assert(refusedOwner, 'voicing without a key is refused with the fix');
  let refused = false;
  try { await app.api('POST', U('/api/act?t=' + owner), { a: 'episodeDel', id: pub.id }); } catch (e) { refused = e.status === 400; }
  assert(refused, 'only the author or the commissioner can remove an episode');
  refused = false;
  try { await app.api('POST', U('/api/act?t=' + admin), { a: 'episode', ep: { lines: [], slides: [] } }); } catch (e) { refused = e.status === 400; }
  assert(refused, 'an empty episode is refused');
  v = await app.api('POST', U('/api/act?t=' + admin), { a: 'episodeDel', id: pub.id });
  assert.strictEqual(v.episodes.length, 0);

  console.log('studio: analysis, writer, legacy, shared and voiced episodes ok');
})().catch((e) => { console.error(e); process.exit(1); });
