/* Franchise Tycoon — Hot Mic: the podcast, league analysis and the league's history books, shown as sub-tabs of the
   app's Ledger / Hot Mic tab (FT.Studio.mount). The Broadcast Center on the map opens it. The analysis, the script writer
   and the history tables are pure functions over the normalized league (they run in Node for test/studio.js);
   nothing here changes money, hype or fans. Voices are Claude's own when the page runs as a Claude artifact
   (the `tts` capability), otherwise the browser's speech synthesis, best voices first. An owner can paste their own
   ElevenLabs API key (kept in this browser only) to give each host an ElevenLabs voice; that wins over both.
   A browser without voices plays the episode with captions only. */
(function (root) {
  'use strict';
  const FT = (root.FT = root.FT || {});

  // ---- small helpers -------------------------------------------------------------------
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
  const hashOf = (...keys) => keys.reduce((a, k) => Math.imul(a ^ (typeof k === 'number' ? k : String(k).split('').reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261)), 0x9e3779b1) >>> 0, 7);
  const pick = (list, ...keys) => list[hashOf(...keys) % list.length];
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const gauss = (r) => (r() + r() + r() + r() + r() + r() - 3) / 0.7071;
  const cash = (n) => (n < 0 ? 'minus ' : '') + '$' + (Math.abs(n) >= 1e6 ? (Math.abs(n) / 1e6).toFixed(1) + ' million' : Math.round(Math.abs(n) / 1e3) + 'k');
  const cashShort = (n) => (n < 0 ? '-' : '') + '$' + (Math.abs(n) >= 1e6 ? (Math.abs(n) / 1e6).toFixed(2) + 'M' : Math.round(Math.abs(n) / 1e3) + 'k');
  const pct = (p) => Math.round(p) + '%';
  const words = (s) => (String(s).match(/\S+/g) || []).length;
  const WPS = 2.6; // spoken words a second, for read times and caption-only playback
  const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

  // ---- the analysis ---------------------------------------------------------------------
  const SWING = 18; // points a team's score typically swings around its average
  function completeWeeks(league, through) {
    return Object.keys(league.weeks || {}).map(Number).filter((w) => league.weeks[w].complete && (through == null || w <= through)).sort((a, b) => a - b);
  }
  /** Every head-to-head game of one week: [{a, b, pa, pb, playoff}] with a the winner (or the higher id on a tie). */
  function games(league, week) {
    const wk = league.weeks[week], out = [], seen = {};
    if (!wk) return out;
    for (const id in wk.teams) {
      const a = +id, b = FT.opponentOf(wk, a);
      if (b == null || seen[a]) continue;
      seen[a] = seen[b] = 1;
      const pa = wk.teams[a].pts, pb = wk.teams[b].pts, aw = pa >= pb;
      out.push({ a: aw ? a : b, b: aw ? b : a, pa: Math.max(pa, pb), pb: Math.min(pa, pb), m: Math.abs(pa - pb), playoff: !!wk.teams[a].playoff });
    }
    return out;
  }
  /** Scoring form through a week: {rid: {avg, sd, n, hi, lo, pa}}. Early in a season the average leans on the league's. */
  function scoring(league, through) {
    const out = {}, all = [];
    league.teams.forEach((t) => (out[t.rosterId] = { list: [], pa: 0 }));
    completeWeeks(league, through).forEach((w) => {
      const wk = league.weeks[w];
      for (const id in wk.teams) {
        const o = out[id], opp = FT.opponentOf(wk, +id);
        if (!o || (opp == null && !(wk.teams[id].pts > 0))) continue;
        o.list.push(wk.teams[id].pts); all.push(wk.teams[id].pts);
        if (opp != null) o.pa += wk.teams[opp].pts;
      }
    });
    const lgAvg = all.length ? all.reduce((a, b) => a + b, 0) / all.length : 110;
    for (const id in out) {
      const l = out[id].list, n = l.length, sum = l.reduce((a, b) => a + b, 0);
      const avg = (sum + lgAvg * 2) / (n + 2);
      const sd = n > 2 ? Math.sqrt(l.reduce((a, x) => a + (x - sum / n) * (x - sum / n), 0) / (n - 1)) : SWING;
      out[id] = { avg, sd: clamp((sd * n + SWING * 3) / (n + 3), 10, 30), n, hi: n ? Math.max(...l) : 0, lo: n ? Math.min(...l) : 0, pa: out[id].pa, pf: sum };
    }
    return out;
  }
  /** Chance that a beats b in one game, from both teams' form. */
  function winProb(sa, sb) {
    const z = (sa.avg - sb.avg) / Math.sqrt(sa.sd * sa.sd + sb.sd * sb.sd);
    return 1 / (1 + Math.exp(-1.702 * z)); // logistic stand-in for the normal curve
  }
  /** Fixtures for a week with each side's chance: [{a, b, p (a wins), live, sa, sb}]. */
  function fixtures(league, week, form) {
    const wk = league.weeks[week], out = [], seen = {};
    if (!wk) return out;
    for (const id in wk.teams) {
      const a = +id, b = FT.opponentOf(wk, a);
      if (b == null || seen[a] || !form[a] || !form[b]) continue;
      seen[a] = seen[b] = 1;
      out.push({ a, b, p: winProb(form[a], form[b]), playoff: !!wk.teams[a].playoff, live: !wk.complete && (wk.teams[a].pts > 0 || wk.teams[b].pts > 0), sa: wk.teams[a].pts, sb: wk.teams[b].pts });
    }
    return out;
  }
  const spotsOf = (league) => clamp(league.playoffSpots || (league.teams.length >= 10 ? 6 : 4), 2, league.teams.length);
  /** Simulate the rest of the regular season `sims` times. Known fixtures are used where Sleeper has posted them;
      later weeks are paired at random. Returns {spots, weeksLeft, odds: {rid: {playoff, top, last, wins}}} in percent. */
  function race(league, through, opts) {
    opts = opts || {};
    const ids = league.teams.map((t) => t.rosterId), n = ids.length, spots = spotsOf(league), ps = league.playoffStart || 15;
    const base = FT.standings(league, through), form = scoring(league, through), r = rng(opts.seed || 1), sims = opts.sims || 2500;
    const left = [];
    for (let w = through + 1; w < ps; w++) left.push(w);
    const cnt = {};
    ids.forEach((id) => (cnt[id] = { playoff: 0, top: 0, last: 0, wins: 0 }));
    const known = (w) => { const wk = league.weeks[w]; return !!wk && ids.every((id) => wk.teams[id] && wk.teams[id].mid != null); };
    const pairsFor = (w) => {
      const wk = league.weeks[w];
      if (known(w)) {
        const seen = {}, out = [];
        ids.forEach((a) => { const b = FT.opponentOf(wk, a); if (b != null && !seen[a]) { seen[a] = seen[b] = 1; out.push([a, b]); } });
        return out;
      }
      const s = ids.slice();
      for (let i = s.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = s[i]; s[i] = s[j]; s[j] = t; }
      const out = [];
      for (let i = 0; i + 1 < s.length; i += 2) out.push([s[i], s[i + 1]]);
      return out;
    };
    const fixed = left.map((w) => (known(w) ? pairsFor(w) : null));
    for (let k = 0; k < sims; k++) {
      const tab = {};
      ids.forEach((id) => (tab[id] = { w: base[id].w + base[id].t / 2, pf: base[id].pf }));
      left.forEach((w, i) => {
        const pairs = fixed[i] || pairsFor(w);
        pairs.forEach(([a, b]) => {
          const sa = form[a].avg + form[a].sd * gauss(r), sb = form[b].avg + form[b].sd * gauss(r);
          tab[a].pf += sa; tab[b].pf += sb;
          if (sa >= sb) tab[a].w++; else tab[b].w++;
        });
      });
      const order = ids.slice().sort((x, y) => tab[y].w - tab[x].w || tab[y].pf - tab[x].pf);
      order.forEach((id, i) => { if (i < spots) cnt[id].playoff++; cnt[id].wins += tab[id].w; });
      cnt[order[0]].top++; cnt[order[n - 1]].last++;
    }
    const odds = {};
    ids.forEach((id) => (odds[id] = { playoff: (cnt[id].playoff / sims) * 100, top: (cnt[id].top / sims) * 100, last: (cnt[id].last / sims) * 100, wins: cnt[id].wins / sims, rank: base[id].rank, record: base[id].w + '-' + base[id].l + (base[id].t ? '-' + base[id].t : '') }));
    return { spots, weeksLeft: left.length, odds };
  }

  // ---- the hosts ---------------------------------------------------------------------------
  const HOSTS = {
    rex: { name: 'Rex Dalton', short: 'Rex', role: 'Play-by-play', color: '#ff9f43', pitch: 1, rate: 1.06, claude: 'glassy', eleven: 'TX3LPaxmHKxFdv7VOQHJ', prefer: /(guy|andrew|christopher|eric|david|alex|mark|fred|\bmale)/i },
    penny: { name: 'Penny Okafor', short: 'Penny', role: 'The money desk', color: '#63d391', pitch: 1.12, rate: 1.03, claude: 'airy', eleven: 'Xb7hH8MSUJpSbSDYk0k2', prefer: /(aria|jenny|ava|emma|michelle|samantha|zira|karen|victoria|susan|hazel|serena|female)/i },
    dusty: { name: 'Dusty Brannigan', short: 'Dusty', role: 'Old-school coach', color: '#7fb2ff', pitch: 0.78, rate: 0.95, claude: 'rounded', eleven: 'nPczCjzI2devNBz1zQrb', prefer: /(ryan|brian|roger|thomas|george|daniel|ralph|oliver|\bmale)/i },
  };
  const STYLES = { clean: ['Clean', 'family friendly'], spicy: ['Spicy', 'trash talk'], savage: ['Savage', 'no mercy'] };
  const LENGTHS = { '30s': [75, '30 sec'], '1m': [150, '60 sec'], '90s': [225, '90 sec'], '2m': [300, '2 min'] };
  const KINDS = {
    recap: ['Final Whistle', 'How last week ended: every score, the upsets and the paydays'],
    preview: ['Kickoff Preview', 'This week\'s matchups, the game of the week and who is favoured'],
    race: ['The Race', 'Playoff odds, the bubble and the basement'],
    money: ['The Money Desk', 'Franchise values, crowds, stadiums and deals'],
    season: ['Season So Far', 'The whole season: highs, lows, streaks and trades'],
  };
  const ORDER = ['recap', 'preview', 'race', 'money', 'season'];
  const SEG_HOST = { recap: 'rex', preview: 'dusty', race: 'dusty', money: 'penny', season: 'rex' };
  const INTRO = {
    rex: { clean: ['Welcome to Hot Mic. I\'m Rex Dalton, and this is {ep}.', 'Hello and welcome to Hot Mic, I\'m Rex Dalton. It\'s {ep}.'], spicy: ['It\'s Hot Mic! Rex Dalton here, and {league} has some explaining to do.', 'Rex Dalton on Hot Mic, and boy, {league} gave us plenty to talk about.'], savage: ['Hot Mic is live. I\'m Rex Dalton, and nobody in {league} is safe today.', 'Rex Dalton here. I\'ve watched the tape from {league}, and I want an apology.'] },
    penny: { clean: ['Hello and welcome to Hot Mic. I\'m Penny Okafor, and this is {ep}.', 'Penny Okafor here on Hot Mic with {ep}.'], spicy: ['Penny Okafor on the money desk, and somebody in {league} is bleeding cash.', 'It\'s Penny Okafor. I\'ve got the numbers, and {league} won\'t like all of them.'], savage: ['Penny Okafor here. I have seen the books, {league}, and it is not pretty.', 'Penny Okafor. Some of you in {league} run your franchise like a lemonade stand in the rain.'] },
    dusty: { clean: ['Dusty Brannigan here on Hot Mic. Pull up a chair, it\'s {ep}.', 'Good to have you. Dusty Brannigan, and this is {ep}.'], spicy: ['Dusty Brannigan. Thirty years in football, and {league} still finds new ways to surprise me.', 'It\'s Dusty Brannigan, and I\'ve got my red pen out for {league}.'], savage: ['Dusty Brannigan. I\'ve coached bad teams, and some of {league} would still make me blush.', 'Dusty Brannigan here. Sit down, {league}. This is going to sting.'] },
  };
  const HELLO = {
    rex: ['And I\'m Rex Dalton on the call.', 'Rex Dalton alongside.'],
    penny: ['And I\'m Penny Okafor, watching the money.', 'Penny Okafor here too, with the bottom line.'],
    dusty: ['And Dusty Brannigan, here to keep everyone honest.', 'Dusty Brannigan, back from the film room.'],
  };
  const SEG_INTRO = {
    recap: ['Let\'s start with how Week {w} finished.', 'First up, the Week {w} final scores.'],
    preview: ['Now, Week {w} is coming up.', 'Looking ahead to Week {w}.'],
    race: ['Time to check on the playoff race.', 'Let\'s talk about the race for the playoffs.'],
    money: ['Over to the money desk.', 'Let\'s follow the money.'],
    season: ['Let\'s zoom out to the whole season.', 'The season so far, in a nutshell.'],
  };
  // what a co-host says back: by host, then mood, then style
  const REACT = {
    rex: {
      up: { clean: ['What a performance!', 'That is how you do it.'], spicy: ['Put that one on the highlight reel!', 'They came to play, folks.'], savage: ['Somebody frame that box score.', 'That was a statement, and the rest of the league heard it.'] },
      down: { clean: ['A tough one to swallow.', 'They\'ll want that week back.'], spicy: ['Oof. Somebody check on that group chat.', 'That one is going to leave a mark.'], savage: ['That was ugly. Burn the tape.', 'I\'ve seen better effort at a team picnic.'] },
      money: { clean: ['Cha-ching!', 'The register is ringing.'], spicy: ['Money talks, and it\'s shouting.', 'Somebody\'s buying the next round.'], savage: ['Rich and smug. My favourite combination.', 'Must be nice. Really. Must be nice.'] },
      pre: { clean: ['Circle that one on the calendar.', 'Can\'t wait for that one.'], spicy: ['Grab the popcorn.', 'That one could get nasty.'], savage: ['Somebody\'s getting embarrassed. Can\'t wait.', 'Loser buys the drinks. And the therapy.'] },
      wow: { clean: ['Can you believe it?', 'You couldn\'t script it.'], spicy: ['Are you kidding me?', 'Nobody saw that coming. Nobody!'], savage: ['Absolute chaos, and I love it.', 'Somebody owes the bookmakers an apology.'] },
    },
    penny: {
      up: { clean: ['And the jersey sales will follow.', 'Good news for the gate, too.'], spicy: ['The merch stand thanks you.', 'That\'s a win the accountants can smile about.'], savage: ['Enjoy it. The upkeep bill arrives Tuesday.', 'Winning is cheaper than therapy, I suppose.'] },
      down: { clean: ['That will cost them at the gate.', 'Hype takes a hit after that.'], spicy: ['Expect a few empty seats next week.', 'The season-ticket office just got quiet.'], savage: ['Somebody cancel their luxury suite order.', 'Losses like that are a line item, not a mood.'] },
      money: { clean: ['A healthy balance sheet.', 'Smart money, that.'], spicy: ['I love it when a plan comes together.', 'That\'s what reinvestment looks like.'], savage: ['Meanwhile, some of you are still pricing hot dogs at a loss.', 'The rest of you, take notes.'] },
      pre: { clean: ['Expect a big gate for that one.', 'The broadcast numbers will be strong.'], spicy: ['Ticket prices just went up.', 'The bookmakers are busy this week.'], savage: ['I\'d sell tickets to the loser\'s press conference.', 'Somebody is about to lose hype and money.'] },
      wow: { clean: ['Remarkable numbers.', 'That one surprised the market.'], spicy: ['The odds makers did not price that in.', 'Volatility, darling. Pure volatility.'], savage: ['If that was a stock, I\'d have shorted it.', 'Nobody had that on their spreadsheet.'] },
    },
    dusty: {
      up: { clean: ['Good, honest football.', 'That\'s a team that did its homework.'], spicy: ['Now that\'s how my old teams played.', 'Somebody finally set a proper lineup.'], savage: ['Even a broken clock wins one, I suppose.', 'About time. I was starting to worry.'] },
      down: { clean: ['Back to the drawing board.', 'You learn more from the losses.'], spicy: ['Back in my day, we\'d run laps for that.', 'I\'d have benched half that lineup at halftime.'], savage: ['I\'ve seen better lineups at a bus stop.', 'Bench the whole roster, then bench the owner.'] },
      money: { clean: ['Money doesn\'t win games, mind you.', 'Nice to have, I suppose.'], spicy: ['You can\'t buy a touchdown. Well, you can try.', 'All that cash and still no kicker.'], savage: ['Plenty of money, no clue. Classic.', 'Rich franchise, poor football. Seen it before.'] },
      pre: { clean: ['Preparation wins that one.', 'Whoever wants it more.'], spicy: ['I\'d be studying film all week.', 'That\'s a trap game if I ever saw one.'], savage: ['One of them will find a way to blow it.', 'I\'ve seen both lineups. Pray for both.'] },
      wow: { clean: ['That\'s why we play the games.', 'Never seen anything like it.'], spicy: ['I\'d have bet my whistle against that.', 'Forty years, and that\'s a new one.'], savage: ['Somebody needs to check the replay booth.', 'Pure chaos. I need a lie down.'] },
    },
  };
  const OUTRO = {
    rex: { clean: ['That\'s Hot Mic. Keep those lineups tight, and we\'ll see you next week.'], spicy: ['That\'s the show. Set your lineups and stop making excuses.'], savage: ['That\'s it from Hot Mic. If you got roasted today, try being better.'] },
    penny: { clean: ['That\'s the bottom line. Spend wisely, and see you next week.'], spicy: ['That\'s the bottom line. Balance your books, people.'], savage: ['That\'s the show. If you\'re in the red, stop listening and start building.'] },
    dusty: { clean: ['That\'s all from Hot Mic. Go get \'em.'], spicy: ['That\'s the show. Now go set a lineup like you mean it.'], savage: ['We\'re done here. Some of you have a lot of film to watch.'] },
  };
  const by = (style, clean, spicy, savage) => (style === 'savage' ? savage : style === 'spicy' ? spicy : clean);

  // ---- storylines ---------------------------------------------------------------------------
  /** Every storyline the hosts could talk about. ctx = {league, me, nameOf, colorOf, board, news, history,
      recapWeek, previewWeek}. Each angle: {id, seg, weight, mood, head, say(style) -> sentence, slide, rids}. */
  function angles(ctx) {
    const L = ctx.league, name = ctx.nameOf || ((rid) => FT.teamName(L, rid)), out = [];
    const add = (a) => out.push(a);
    const R = ctx.recapWeek, P = ctx.previewWeek, through = R || 0;
    const col = (rid) => (ctx.colorOf ? ctx.colorOf(rid) : null);
    const side = (rid, pts) => ({ name: name(rid), pts, color: col(rid), me: rid === ctx.me });
    const news = (ctx.news || []).filter((n) => n && n.head);

    // Final Whistle: every game of the finished week, then the week's stories
    if (R && L.weeks[R] && L.weeks[R].complete) {
      games(L, R).forEach((g) => {
        const verb = g.m < 3 ? 'edged' : g.m < 12 ? 'beat' : g.m < 30 ? 'handled' : 'flattened';
        const mine = g.a === ctx.me || g.b === ctx.me;
        add({
          id: 'g' + R + ':' + g.a + '-' + g.b, seg: 'recap', weight: 2 + (g.playoff ? 3 : 0) + (mine ? 4 : 0) + (g.m < 4 ? 1 : 0), mood: g.m >= 30 ? 'wow' : mine ? (g.a === ctx.me ? 'up' : 'down') : 'up', rids: [g.a, g.b],
          head: name(g.a) + ' ' + r1(g.pa) + ', ' + name(g.b) + ' ' + r1(g.pb),
          say: (st) => by(st,
            name(g.a) + ' ' + verb + ' ' + name(g.b) + ', ' + r1(g.pa) + ' to ' + r1(g.pb) + '.',
            name(g.a) + ' ' + pick([verb, 'took care of', 'got past'], g.a, R) + ' ' + name(g.b) + ', ' + r1(g.pa) + ' to ' + r1(g.pb) + (g.m < 3 ? '. Somebody is replaying their start and sit decisions.' : '.'),
            g.m >= 25 ? name(g.a) + ' put ' + name(g.b) + ' out of their misery, ' + r1(g.pa) + ' to ' + r1(g.pb) + '.' : name(g.a) + ' ' + verb + ' ' + name(g.b) + ', ' + r1(g.pa) + ' to ' + r1(g.pb) + (g.m < 3 ? '. So close, and still a loss.' : '.')),
          slide: { t: 'score', kicker: 'Week ' + R + (g.playoff ? ' · Playoffs' : '') + ' · Final', a: side(g.a, g.pa), b: side(g.b, g.pb) },
        });
      });
      const lead = { upset: ['Stop the presses.', 'Somebody check on the favourites.', 'Absolute meltdown.'], game: ['What a game.', 'Get a load of this one.', 'This one was brutal.'], player: ['Player of the week time.', 'Let\'s hand out an award.', 'One player carried a whole franchise.'], streak: ['Streak watch.', 'Somebody is on a run.', 'Momentum is a real thing.'], money: ['Money news.', 'Follow the money.', 'The ledger does not lie.'], crowd: ['From the turnstiles.', 'Check the gate.', 'The fans have spoken.'], milestone: ['A milestone to mark.', 'Hang a banner.', 'Achievement unlocked.'], trade: ['Trade news.', 'The phones were busy.', 'Somebody made a deal.'], wager: ['A bet got settled.', 'Pay up time.', 'Somebody lost a bet.'], rail: ['Transit news.', 'All aboard.', 'The trains are running.'], high: ['The top score.', 'Big number alert.', 'Someone showed up.'] };
      news.filter((n) => n.week === R).forEach((n, i) => {
        const l = lead[n.kind] || ['Also this week.', 'Also this week.', 'Also this week.'];
        const rids = L.teams.filter((t) => (n.head + ' ' + (n.body || '')).indexOf(name(t.rosterId)) >= 0).map((t) => t.rosterId);
        add({
          id: 'n' + R + ':' + i + ':' + n.kind, seg: n.kind === 'money' || n.kind === 'crowd' || n.kind === 'rail' || n.kind === 'wager' ? 'money' : 'recap', weight: (n.weight || 4) + 1, rids,
          mood: n.kind === 'upset' || n.kind === 'game' ? 'wow' : n.kind === 'money' && /red|lose/i.test(n.head) ? 'down' : n.kind === 'money' || n.kind === 'wager' ? 'money' : n.kind === 'streak' && /Skid/.test(n.head) ? 'down' : 'up',
          head: n.head,
          say: (st) => by(st, l[0], l[1], l[2]) + ' ' + n.head.replace(/:\s*/, ': ') + '. ' + (n.body || ''),
          slide: { t: 'big', kicker: 'Week ' + R + ' · ' + (n.kind === 'upset' ? 'Upset' : n.kind.charAt(0).toUpperCase() + n.kind.slice(1)), head: n.head, sub: n.body || '', color: col(rids[0]) },
        });
      });
      // the scoreboard as one slide, for the segment opener
      add({ id: 'board' + R, seg: 'recap', weight: 0, opener: true, rids: [], head: 'Week ' + R + ' scoreboard', say: () => '', slide: { t: 'scores', kicker: 'Week ' + R + ' · Final scores', rows: games(L, R).map((g) => [side(g.a, g.pa), side(g.b, g.pb)]) } });
      const mine = (ctx.history || []).find((rep) => rep.r && rep.r.week === R && String(rep.r.season) === String(L.season));
      if (mine && ctx.me != null) {
        const att = mine.home ? mine.attendance.toLocaleString() + ' through the gates' + (mine.sellout ? ', a sellout' : '') : mine.r.bye ? 'a bye week' : 'a road game';
        add({
          id: 'me' + R, seg: 'money', weight: 7, mood: mine.net >= 0 ? 'money' : 'down', rids: [ctx.me], head: name(ctx.me) + ' banked ' + cashShort(mine.net),
          say: (st) => by(st, name(ctx.me) + ' cleared ' + cash(mine.net) + ' for the week, with ' + att + '.', name(ctx.me) + ' booked ' + cash(mine.net) + ' this week, with ' + att + '. Hype now sits at ' + Math.round(mine.hype[1]) + '.', mine.net < 0 ? name(ctx.me) + ' lost ' + cash(-mine.net) + ' this week. ' + att.charAt(0).toUpperCase() + att.slice(1) + ', and hype at ' + Math.round(mine.hype[1]) + '.' : name(ctx.me) + ' pocketed ' + cash(mine.net) + ' with ' + att + '. Hype at ' + Math.round(mine.hype[1]) + '.'),
          slide: { t: 'list', kicker: name(ctx.me) + ' · Week ' + R + ' ledger', rows: mine.lines.slice().sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, 6).map((l) => [l.label, cashShort(l.amount), null, l.amount < 0]), foot: 'Net ' + cashShort(mine.net) },
        });
      }
    }

    // Kickoff Preview: next week's fixtures, the game of the week, the mismatch
    if (P && L.weeks[P]) {
      const form = scoring(L, P - 1), fx = fixtures(L, P, form), st = FT.standings(L, P - 1);
      if (fx.length) {
        add({ id: 'fx' + P, seg: 'preview', weight: 0, opener: true, rids: [], head: 'Week ' + P + ' fixtures', say: () => '', slide: { t: 'odds2', kicker: 'Week ' + P + ' · Who\'s favoured', rows: fx.map((f) => [side(f.a), side(f.b), f.p * 100]) } });
        const rankSum = (f) => (st[f.a] ? st[f.a].rank : 9) + (st[f.b] ? st[f.b].rank : 9);
        const gotw = fx.slice().sort((x, y) => (Math.abs(x.p - 0.5) * 60 + rankSum(x)) - (Math.abs(y.p - 0.5) * 60 + rankSum(y)))[0];
        const fav = (f) => (f.p >= 0.5 ? [f.a, f.b, f.p] : [f.b, f.a, 1 - f.p]);
        const rec = (rid) => (st[rid] ? st[rid].w + '-' + st[rid].l + (st[rid].t ? '-' + st[rid].t : '') : '');
        const [ga, gb, gp] = fav(gotw);
        add({
          id: 'gotw' + P, seg: 'preview', weight: 8, mood: 'pre', rids: [ga, gb], head: 'Game of the week: ' + name(ga) + ' v ' + name(gb),
          say: (st2) => 'Game of the week: ' + name(ga) + ', at ' + rec(ga) + ', against ' + name(gb) + ', at ' + rec(gb) + '. ' + by(st2, gp < 0.58 ? 'It\'s a coin flip.' : name(ga) + ' are slight favourites.', gp < 0.58 ? 'Flip a coin, because the numbers can\'t split them.' : name(ga) + ' are favoured, but don\'t bet the stadium on it.', gp < 0.58 ? 'Dead even. One of these owners is about to be very annoying in the group chat.' : name(gb) + ' are the underdogs, and frankly they look like it.'),
          slide: { t: 'versus', kicker: 'Week ' + P + ' · Game of the week', a: side(ga), b: side(gb), p: gp * 100, ra: rec(ga), rb: rec(gb) },
        });
        const mis = fx.slice().sort((x, y) => Math.abs(y.p - 0.5) - Math.abs(x.p - 0.5))[0];
        const [ma, mb, mp] = fav(mis);
        if (mis !== gotw && mp >= 0.68) add({
          id: 'mis' + P, seg: 'preview', weight: 5, mood: 'pre', rids: [ma, mb], head: 'Mismatch: ' + name(ma) + ' over ' + name(mb),
          say: (s2) => by(s2, name(ma) + ' are big favourites against ' + name(mb) + '.', name(mb) + ' draw ' + name(ma) + ' this week, and the numbers say good luck.', name(mb) + ' play ' + name(ma) + ' this week. Somebody start warming up the excuses.'),
          slide: { t: 'versus', kicker: 'Week ' + P + ' · Mismatch', a: side(ma), b: side(mb), p: mp * 100, ra: rec(ma), rb: rec(mb) },
        });
        const my = fx.find((f) => f.a === ctx.me || f.b === ctx.me);
        if (my && my !== gotw && my !== mis) {
          const opp = my.a === ctx.me ? my.b : my.a, pm = my.a === ctx.me ? my.p : 1 - my.p, m = FT.matchup(L, P, ctx.me);
          add({
            id: 'my' + P, seg: 'preview', weight: 6, mood: 'pre', rids: [ctx.me, opp], head: name(ctx.me) + ' v ' + name(opp),
            say: (s2) => name(ctx.me) + (m && m.home ? ' host ' : ' visit ') + name(opp) + (m && m.night ? ' in prime time' : '') + '. ' + by(s2, pm >= 0.5 ? 'They go in as favourites.' : 'They go in as underdogs.', pm >= 0.5 ? 'Favourites, on paper. Paper doesn\'t score points.' : 'Underdogs, and they know it.', pm >= 0.5 ? 'Favourites. Don\'t blow it.' : 'Underdogs. Prove me wrong.'),
            slide: { t: 'versus', kicker: 'Week ' + P + ' · ' + (m && m.home ? 'Home' : 'Away') + (m && m.night ? ' · Night game' : ''), a: side(ctx.me), b: side(opp), p: pm * 100, ra: rec(ctx.me), rb: rec(opp) },
          });
        }
        (FT.tradeNews ? FT.tradeNews(L, P) : []).forEach((n, i) => add({ id: 'tr' + P + ':' + i, seg: 'preview', weight: 6, mood: 'wow', rids: [], head: n.head, say: () => 'Trade news. ' + n.head + '. ' + (n.body || ''), slide: { t: 'big', kicker: 'Week ' + P + ' · Trade', head: n.head, sub: n.body || '' } }));
      }
    }

    // The Race
    if (through >= 1) {
      const rc = race(L, Math.min(through, (L.playoffStart || 15) - 1), { seed: hashOf(L.leagueId || 'x', through), sims: ctx.sims || 2500 });
      const ids = Object.keys(rc.odds).map(Number), od = rc.odds;
      const byPo = ids.slice().sort((a, b) => od[b].playoff - od[a].playoff || od[a].rank - od[b].rank);
      add({ id: 'race' + through, seg: 'race', weight: 0, opener: true, rids: [], head: 'Playoff odds', say: () => '', slide: { t: 'odds', kicker: rc.weeksLeft ? 'Playoff odds · ' + rc.weeksLeft + ' week' + (rc.weeksLeft === 1 ? '' : 's') + ' left · top ' + rc.spots + ' get in' : 'Final standings · top ' + rc.spots + ' made it', rows: byPo.map((id) => [side(id), od[id].playoff, od[id].record]) } });
      if (rc.weeksLeft) {
        const top = ids.slice().sort((a, b) => od[b].top - od[a].top)[0];
        add({ id: 'top' + through, seg: 'race', weight: 6, mood: 'up', rids: [top], head: name(top) + ': ' + pct(od[top].top) + ' for the top seed', say: (s2) => by(s2, name(top) + ', at ' + od[top].record + ', have a ' + pct(od[top].top) + ' chance at the top seed.', name(top) + ' sit at ' + od[top].record + ' and own a ' + pct(od[top].top) + ' shot at the top seed. Everybody else is chasing.', name(top) + ', ' + od[top].record + ', ' + pct(od[top].top) + ' for the top seed. The rest of you are fighting for scraps.'), slide: { t: 'big', kicker: 'The race · Top seed', head: name(top), sub: od[top].record + ' · ' + pct(od[top].top) + ' chance of the top seed', color: col(top) } });
        const bubble = byPo.filter((id) => od[id].playoff >= 15 && od[id].playoff <= 85).slice(0, 3);
        if (bubble.length) add({ id: 'bub' + through, seg: 'race', weight: 7, mood: 'pre', rids: bubble, head: 'On the bubble: ' + bubble.map(name).join(', '), say: (s2) => 'On the bubble: ' + bubble.map((id) => name(id) + ' at ' + pct(od[id].playoff)).join(', ') + '. ' + by(s2, 'Every week counts from here.', 'Somebody in that group is going home disappointed.', 'At least one of them will choke. History says so.'), slide: { t: 'odds', kicker: 'The race · On the bubble', rows: bubble.map((id) => [side(id), od[id].playoff, od[id].record]) } });
        const locks = byPo.filter((id) => od[id].playoff >= 99);
        if (locks.length) add({ id: 'lock' + through, seg: 'race', weight: 4, mood: 'up', rids: locks, head: 'Basically in: ' + locks.map(name).join(', '), say: (s2) => by(s2, locks.map(name).join(' and ') + (locks.length > 1 ? ' are' : ' is') + ' all but certain to make the playoffs.', locks.map(name).join(' and ') + ' can start printing playoff tickets.', locks.map(name).join(' and ') + ' are in. The rest of you, look at what winning looks like.'), slide: { t: 'odds', kicker: 'The race · Locks', rows: locks.map((id) => [side(id), od[id].playoff, od[id].record]) } });
        const out2 = byPo.filter((id) => od[id].playoff < 1);
        if (out2.length) add({ id: 'out' + through, seg: 'race', weight: 4, mood: 'down', rids: out2, head: 'Next year: ' + out2.map(name).join(', '), say: (s2) => by(s2, out2.map(name).join(' and ') + ' are now playing for pride.', out2.map(name).join(' and ') + ' can start planning for next season.', out2.map(name).join(' and ') + ': mathematically alive, spiritually finished.'), slide: { t: 'odds', kicker: 'The race · Playing for pride', rows: out2.map((id) => [side(id), od[id].playoff, od[id].record]) } });
        const low = ids.slice().sort((a, b) => od[b].last - od[a].last)[0];
        if (od[low].last >= 20) add({ id: 'last' + through, seg: 'race', weight: 6, mood: 'down', rids: [low], head: 'Basement watch: ' + name(low), say: (s2) => by(s2, name(low) + ' have a ' + pct(od[low].last) + ' chance of finishing last.', 'Basement watch: ' + name(low) + ' finish dead last ' + pct(od[low].last) + ' of the time.', name(low) + ' finish dead last in ' + pct(od[low].last) + ' of our simulations. The other ' + pct(100 - od[low].last) + ' were probably a mistake.'), slide: { t: 'big', kicker: 'The race · Basement watch', head: name(low), sub: od[low].record + ' · ' + pct(od[low].last) + ' chance of last place', color: col(low) } });
      } else {
        const ord = ids.slice().sort((a, b) => od[a].rank - od[b].rank);
        add({ id: 'seed' + through, seg: 'race', weight: 6, mood: 'up', rids: [ord[0]], head: name(ord[0]) + ' took the top seed', say: (s2) => by(s2, 'The regular season is over. ' + name(ord[0]) + ' finished first at ' + od[ord[0]].record + '.', 'Regular season\'s done, and ' + name(ord[0]) + ' finished on top at ' + od[ord[0]].record + '.', 'Regular season\'s done. ' + name(ord[0]) + ' on top, ' + name(ord[ord.length - 1]) + ' at the bottom, where they belong.'), slide: { t: 'big', kicker: 'Regular season · Top seed', head: name(ord[0]), sub: od[ord[0]].record, color: col(ord[0]) } });
      }
    }

    // The Money Desk: the franchises themselves
    const board = (ctx.board || []).slice();
    if (board.length) {
      const val = board.slice().sort((a, b) => b.value - a.value), fans = board.slice().sort((a, b) => b.fans - a.fans);
      add({ id: 'vals', seg: 'money', weight: 0, opener: true, rids: [], head: 'Franchise values', say: () => '', slide: { t: 'list', kicker: 'The money desk · Franchise values', rows: val.slice(0, 6).map((x) => [x.name, cashShort(x.value), x.value / val[0].value * 100, false, x.rid === ctx.me]) } });
      add({ id: 'val1', seg: 'money', weight: 6, mood: 'money', rids: [val[0].rid], head: val[0].name + ' lead at ' + cashShort(val[0].value), say: (s2) => by(s2, val[0].name + ' are the league\'s most valuable franchise, worth ' + cash(val[0].value) + '.', val[0].name + ' top the money table at ' + cash(val[0].value) + '. ' + (val[1] ? val[1].name + ' are next, ' + cash(val[0].value - val[1].value) + ' behind.' : ''), val[0].name + ' are worth ' + cash(val[0].value) + '. ' + val[val.length - 1].name + ', at the bottom, are worth ' + cash(val[val.length - 1].value) + '. Ouch.'), slide: { t: 'big', kicker: 'The money desk · Most valuable', head: val[0].name, sub: cashShort(val[0].value) + ' · ' + val[0].fans.toLocaleString() + ' fans · ' + FT.STADIUM.name[val[0].stadium - 1], color: col(val[0].rid) } });
      if (fans[0].rid !== val[0].rid) add({ id: 'fans1', seg: 'money', weight: 4, mood: 'up', rids: [fans[0].rid], head: 'Biggest fanbase: ' + fans[0].name, say: (s2) => by(s2, 'The biggest fanbase belongs to ' + fans[0].name + ', with ' + fans[0].fans.toLocaleString() + ' fans.', fans[0].name + ' have the loudest crowd in the league: ' + fans[0].fans.toLocaleString() + ' fans.', fans[0].name + ' have ' + fans[0].fans.toLocaleString() + ' fans. Somebody tell them that\'s more than they deserve.'), slide: { t: 'list', kicker: 'The money desk · Fanbase', rows: fans.slice(0, 6).map((x) => [x.name, x.fans.toLocaleString(), x.fans / fans[0].fans * 100, false, x.rid === ctx.me]) } });
      const big = board.slice().sort((a, b) => b.stadium - a.stadium || b.lots - a.lots)[0];
      if (big.stadium > 1) add({ id: 'stad', seg: 'money', weight: 3, mood: 'money', rids: [big.rid], head: big.name + ': ' + FT.STADIUM.name[big.stadium - 1], say: () => big.name + ' have the biggest ground in the league, a ' + FT.STADIUM.name[big.stadium - 1] + ', with ' + big.lots + ' lots built around it.', slide: { t: 'big', kicker: 'The money desk · Biggest stadium', head: big.name, sub: FT.STADIUM.name[big.stadium - 1] + ' · ' + big.lots + ' lots built', color: col(big.rid) } });
      if (board[0].net != null && board.some((x) => x.net)) {
        const prof = board.slice().sort((a, b) => b.net - a.net);
        add({ id: 'prof', seg: 'money', weight: 5, mood: 'money', rids: [prof[0].rid], head: 'Season profit leader: ' + prof[0].name, say: (s2) => by(s2, prof[0].name + ' lead the season in profit, at ' + cash(prof[0].net) + '.', prof[0].name + ' have made ' + cash(prof[0].net) + ' this season. ' + prof[prof.length - 1].name + ' have made ' + cash(prof[prof.length - 1].net) + '.', prof[0].name + ': ' + cash(prof[0].net) + ' in profit. ' + prof[prof.length - 1].name + ': ' + cash(prof[prof.length - 1].net) + '. One of them knows what they\'re doing.'), slide: { t: 'list', kicker: 'The money desk · Season profit', rows: prof.slice(0, 6).map((x) => [x.name, cashShort(x.net), null, x.net < 0, x.rid === ctx.me]) } });
      }
    }

    // Season So Far
    const done = completeWeeks(L, through).filter((w) => w < (L.playoffStart || 99));
    if (done.length >= 2) {
      const st = FT.standings(L, through), form = scoring(L, through), ids = L.teams.map((t) => t.rosterId);
      const best = ids.slice().sort((a, b) => st[a].rank - st[b].rank)[0], pf = ids.slice().sort((a, b) => form[b].pf - form[a].pf)[0];
      add({ id: 'ss1', seg: 'season', weight: 6, mood: 'up', rids: [best, pf], head: name(best) + ' lead at ' + st[best].w + '-' + st[best].l, say: (s2) => name(best) + ' lead the league at ' + st[best].w + '-' + st[best].l + (pf !== best ? ', but ' + name(pf) + ' have scored the most points, ' + Math.round(form[pf].pf) + '.' : ', and nobody has scored more points.') + ' ' + by(s2, '', 'The rest of the league is on notice.', 'Everybody else is just making up the numbers.'), slide: { t: 'list', kicker: 'Season so far · Standings', rows: ids.slice().sort((a, b) => st[a].rank - st[b].rank).slice(0, 8).map((id) => [name(id), st[id].w + '-' + st[id].l + (st[id].t ? '-' + st[id].t : ''), null, false, id === ctx.me]) } });
      let hi = null, lo = null;
      done.forEach((w) => { const wk = L.weeks[w]; for (const id in wk.teams) { const p = wk.teams[id].pts; if (!hi || p > hi.p) hi = { p, rid: +id, w }; if (p > 0 && (!lo || p < lo.p)) lo = { p, rid: +id, w }; } });
      if (hi) add({ id: 'ss2', seg: 'season', weight: 5, mood: 'wow', rids: [hi.rid], head: 'Season high: ' + name(hi.rid) + ', ' + r1(hi.p), say: (s2) => 'The season high belongs to ' + name(hi.rid) + ', ' + r1(hi.p) + ' points in Week ' + hi.w + '. ' + by(s2, '', 'Nobody has come close since.', 'They\'ve been coasting on it ever since.'), slide: { t: 'big', kicker: 'Season so far · Highest score', head: r1(hi.p), sub: name(hi.rid) + ' · Week ' + hi.w, color: col(hi.rid) } });
      if (lo) add({ id: 'ss3', seg: 'season', weight: 4, mood: 'down', rids: [lo.rid], head: 'Season low: ' + name(lo.rid) + ', ' + r1(lo.p), say: (s2) => by(s2, 'The lowest score so far is ' + r1(lo.p) + ', by ' + name(lo.rid) + ' in Week ' + lo.w + '.', 'And the season low: ' + name(lo.rid) + ', ' + r1(lo.p) + ' in Week ' + lo.w + '. We don\'t talk about Week ' + lo.w + '.', 'Season low: ' + name(lo.rid) + ', ' + r1(lo.p) + ' in Week ' + lo.w + '. Did anyone even set a lineup?'), slide: { t: 'big', kicker: 'Season so far · Lowest score', head: r1(lo.p), sub: name(lo.rid) + ' · Week ' + lo.w, color: col(lo.rid) } });
      const streaks = ids.map((id) => [id, FT.streakAt(L, id, done[done.length - 1])]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
      if (streaks && Math.abs(streaks[1]) >= 3) add({ id: 'ss4', seg: 'season', weight: 5, mood: streaks[1] > 0 ? 'up' : 'down', rids: [streaks[0]], head: name(streaks[0]) + ': ' + Math.abs(streaks[1]) + (streaks[1] > 0 ? ' straight wins' : ' straight losses'), say: (s2) => streaks[1] > 0 ? name(streaks[0]) + ' have won ' + streaks[1] + ' in a row. ' + by(s2, 'Impressive.', 'Somebody stop them.', 'The rest of you are letting it happen.') : name(streaks[0]) + ' have lost ' + -streaks[1] + ' straight. ' + by(s2, 'They\'ll turn it around.', 'The front office insists the plan is working.', 'At this point it\'s a lifestyle.'), slide: { t: 'big', kicker: 'Season so far · Streak', head: (streaks[1] > 0 ? 'W' : 'L') + Math.abs(streaks[1]), sub: name(streaks[0]), color: col(streaks[0]) } });
      const unlucky = ids.filter((id) => st[id].l > st[id].w).sort((a, b) => form[b].pa - form[a].pa)[0];
      if (unlucky != null) add({ id: 'ss5', seg: 'season', weight: 4, mood: 'down', rids: [unlucky], head: 'Unluckiest: ' + name(unlucky), say: (s2) => by(s2, name(unlucky) + ' have had ' + Math.round(form[unlucky].pa) + ' points scored against them, the most of any losing team.', name(unlucky) + ' have faced ' + Math.round(form[unlucky].pa) + ' points against. Some teams just draw the short straw.', name(unlucky) + ' blame the schedule: ' + Math.round(form[unlucky].pa) + ' points against. We blame the lineups.'), slide: { t: 'big', kicker: 'Season so far · Unluckiest', head: name(unlucky), sub: Math.round(form[unlucky].pa) + ' points against · ' + st[unlucky].w + '-' + st[unlucky].l, color: col(unlucky) } });
      const trades = Object.keys(L.trades || {}).filter((w) => +w <= through).reduce((a, w) => a + L.trades[w].length, 0);
      if (trades) add({ id: 'ss6', seg: 'season', weight: 3, mood: 'wow', rids: [], head: trades + ' trade' + (trades === 1 ? '' : 's') + ' so far', say: () => 'There ' + (trades === 1 ? 'has been one trade' : 'have been ' + trades + ' trades') + ' this season.', slide: { t: 'big', kicker: 'Season so far · Trades', head: String(trades), sub: 'completed trade' + (trades === 1 ? '' : 's') } });
      news.filter((n) => n.week < R && (n.weight || 0) >= 8).slice(-3).forEach((n, i) => add({ id: 'sh' + n.week + ':' + i, seg: 'season', weight: 3, mood: 'wow', rids: [], head: 'Week ' + n.week + ': ' + n.head, say: () => 'Remember Week ' + n.week + '? ' + n.head + '.', slide: { t: 'big', kicker: 'Week ' + n.week + ' · Throwback', head: n.head, sub: n.body || '' } }));
    }
    return out;
  }

  /** Write an episode. opts = {kinds, hosts, length, style, notes, picked: [angle ids], seed}.
      Returns {title, week, kinds, hosts, style, length, lines: [{h, t, s}], slides, words, secs}. */
  function writeEpisode(ctx, opts) {
    const L = ctx.league, hosts = (opts.hosts || ['rex']).filter((h) => HOSTS[h]).slice(0, 3), style = STYLES[opts.style] ? opts.style : 'spicy';
    if (!hosts.length) hosts.push('rex');
    const kinds = ORDER.filter((k) => (opts.kinds || ORDER).indexOf(k) >= 0), seed = opts.seed || 1;
    const budget = (LENGTHS[opts.length] || LENGTHS['1m'])[0];
    const all = opts.angles || angles(ctx), picked = opts.picked || [];
    const week = ctx.previewWeek && kinds.indexOf('preview') >= 0 && kinds.length === 1 ? ctx.previewWeek : ctx.recapWeek || ctx.previewWeek || 0;
    const title = 'Week ' + week + ' · ' + (kinds.length === ORDER.length ? 'Full Show' : kinds.map((k) => KINDS[k][0]).join(' + '));
    const slides = [{ t: 'title', kicker: L.name + ' · ' + L.season, head: 'Hot Mic', sub: title, hosts }], lines = [];
    let used = 0;
    const say = (h, t, s) => { t = String(t).replace(/\s+/g, ' ').trim(); if (!t) return; lines.push({ h, t, s }); used += words(t); };
    const hostFor = (i) => hosts[i % hosts.length];
    const spoken = kinds.length === ORDER.length ? 'the Week ' + week + ' full show' : 'Week ' + week + ': ' + kinds.map((k) => KINDS[k][0]).join(kinds.length > 2 ? ', ' : ' and ').replace(/, ([^,]*)$/, ', and $1');
    const fill = (s) => s.replace('{ep}', spoken).replace('{league}', L.name).replace('{w}', week);
    const heard = {}; // no co-host says the same thing twice in one episode
    const react = (h, mood, id) => { const list = REACT[h][mood][style], k0 = hashOf(seed, id) % list.length; for (let j = 0; j < list.length; j++) { const t = list[(k0 + j) % list.length]; if (!heard[t]) { heard[t] = 1; return t; } } return ''; };
    say(hosts[0], fill(pick(INTRO[hosts[0]][style], seed, 'in')), 0);
    hosts.slice(1).forEach((h) => say(h, pick(HELLO[h], seed, h), 0));
    if (opts.notes && String(opts.notes).trim()) {
      const note = String(opts.notes).replace(/\s+/g, ' ').trim().slice(0, 240).replace(/[^.!?]*$/, (m) => (m.length > 40 ? m.slice(0, m.lastIndexOf(' ', 40)) + '…' : m));
      const rids = L.teams.filter((t) => note.toLowerCase().indexOf(String(ctx.nameOf ? ctx.nameOf(t.rosterId) : t.name).toLowerCase()) >= 0).map((t) => t.rosterId);
      slides.push({ t: 'big', kicker: 'From the producer', head: rids.length ? rids.map((r) => (ctx.nameOf ? ctx.nameOf(r) : FT.teamName(L, r))).join(' · ') : 'Producer\'s note', sub: note });
      say(hosts[hosts.length > 1 ? 1 : 0], by(style, 'A note from our producer: ', 'The producer slipped me a note: ', 'The producer insists I read this: ') + note, slides.length - 1);
    }
    const segs = kinds.map((k) => ({ k, list: all.filter((a) => a.seg === k) })).filter((s) => s.list.some((a) => !a.opener));
    const reserve = 22, per = Math.max(30, (budget - used - reserve) / Math.max(1, segs.length));
    segs.forEach((sg, si) => {
      const opener = sg.list.find((a) => a.opener);
      const segHost = hosts.indexOf(SEG_HOST[sg.k]) >= 0 ? SEG_HOST[sg.k] : hostFor(si);
      const s0 = slides.length;
      slides.push(opener ? opener.slide : { t: 'big', kicker: KINDS[sg.k][0], head: KINDS[sg.k][0], sub: KINDS[sg.k][1] });
      const start = used, cap = start + per;
      say(segHost, pick(SEG_INTRO[sg.k], seed, sg.k).replace('{w}', sg.k === 'preview' ? ctx.previewWeek : ctx.recapWeek), s0);
      const list = sg.list.filter((a) => !a.opener).sort((a, b) => (picked.indexOf(b.id) >= 0) - (picked.indexOf(a.id) >= 0) || b.weight - a.weight || hashOf(seed, a.id) - hashOf(seed, b.id));
      let n = 0;
      list.forEach((a) => {
        const isPicked = picked.indexOf(a.id) >= 0, text = a.say(style);
        if (!text) return;
        if (used + words(text) > (isPicked ? cap + per * 0.6 : cap) || used + words(text) > budget * (isPicked ? 1.35 : 1.04) - reserve) return;
        slides.push(a.slide); const si2 = slides.length - 1;
        const lead = n % 2 === 0 || hosts.length === 1 ? segHost : hosts.filter((h) => h !== segHost)[(n >> 1) % (hosts.length - 1)];
        say(lead, text, si2);
        const co = hosts.length > 1 ? hosts.filter((h) => h !== lead)[hashOf(seed, a.id) % (hosts.length - 1)] : lead;
        if (a.mood && (hashOf(seed, a.id, 'r') % 3 !== 0 || isPicked) && used + 8 < cap + 6) say(co, react(co, a.mood, a.id), si2);
        n++;
      });
    });
    const last = hosts.length > 1 ? hosts[0] : hosts[0];
    if (hosts.length > 1) say(hosts[hosts.length - 1], pick(['Great show.', 'Always a pleasure.', 'That\'s my time.'], seed, 'bye'), 0);
    say(last, pick(OUTRO[last][style], seed), 0);
    const total = lines.reduce((a, l) => a + words(l.t), 0);
    return { title, week, kinds, hosts, style, length: opts.length || '1m', lines, slides, words: total, secs: Math.round(total / WPS), league: L.name, season: L.season };
  }

  /** Turn an edited script ("REX: line" per line) back into episode lines, keeping slides where a line matches one. */
  function parseScript(text, ep, nameList) {
    const keyOf = (s) => { const k = String(s).toLowerCase(); return Object.keys(HOSTS).find((h) => h === k || HOSTS[h].short.toLowerCase() === k || HOSTS[h].name.toLowerCase() === k) || null; };
    const out = [];
    let prev = 0;
    String(text).split(/\n+/).forEach((raw, i) => {
      const m = raw.match(/^\s*([A-Za-z][A-Za-z .]{0,20}?)\s*:\s*(.+)$/), line = raw.trim();
      if (!line) return;
      const h = (m && keyOf(m[1])) || (out.length ? out[out.length - 1].h : ep.hosts[0]), t = m && keyOf(m[1]) ? m[2].trim() : line;
      let s = ep.lines[i] && ep.lines[i].t === t ? ep.lines[i].s : null;
      if (s == null) {
        const hit = (nameList || []).find((n) => n && t.indexOf(n) >= 0);
        if (hit) { const j = ep.slides.findIndex((sl, k) => k > 0 && JSON.stringify(sl).indexOf(hit) >= 0); if (j > 0) s = j; }
      }
      if (s == null) s = prev;
      prev = s;
      out.push({ h, t, s });
    });
    return out;
  }
  const scriptText = (ep) => ep.lines.map((l) => HOSTS[l.h].short.toUpperCase() + ': ' + l.t).join('\n');

  /** Everything Claude needs to write the episode by hand: the cast, the tone, the length and the facts. */
  function promptFor(ctx, opts, all) {
    const hosts = (opts.hosts || ['rex']).filter((h) => HOSTS[h]), style = STYLES[opts.style] ? opts.style : 'spicy', len = LENGTHS[opts.length] || LENGTHS['1m'];
    const kinds = ORDER.filter((k) => (opts.kinds || ORDER).indexOf(k) >= 0), picked = opts.picked || [];
    const facts = (all || angles(ctx)).filter((a) => !a.opener && kinds.indexOf(a.seg) >= 0).sort((a, b) => (picked.indexOf(b.id) >= 0) - (picked.indexOf(a.id) >= 0) || b.weight - a.weight);
    return 'Write a script for "Hot Mic", a short podcast about our fantasy football league, ' + ctx.league.name + ' (' + ctx.league.season + '). ' +
      'The league also plays Franchise Tycoon, a sim where every team runs a stadium district: fans, hype, ticket sales and franchise value come from each week\'s real fantasy result.\n\n' +
      'Hosts:\n' + hosts.map((h) => '- ' + HOSTS[h].short.toUpperCase() + ' (' + HOSTS[h].name + ', ' + HOSTS[h].role.toLowerCase() + ')' + (h === 'rex' ? ': energetic play-by-play voice.' : h === 'penny' ? ': sharp, dry, everything is a balance sheet.' : ': grumpy former coach, everything was better in his day.')).join('\n') + '\n\n' +
      'Episode: ' + kinds.map((k) => KINDS[k][0] + ' (' + KINDS[k][1].toLowerCase() + ')').join('; ') + '.\n' +
      'Length: about ' + len[0] + ' words (' + len[1] + ' read aloud).\n' +
      'Tone: ' + STYLES[style][0] + ' (' + STYLES[style][1] + '). ' + by(style, 'Friendly ribbing only.', 'Trash talk the teams, keep it fun.', 'Roast the teams hard. No slurs, nothing about real people\'s lives outside the league.') + ' No profanity.\n\n' +
      'Facts, most important first. ' + (picked.length ? 'The first ' + Math.min(picked.length, facts.length) + ' are the angles the producer picked: build the episode around them. ' : '') + 'Use only these numbers; never invent scores, odds or money:\n' +
      facts.map((a) => '- ' + a.say('clean')).join('\n') + '\n\n' +
      (opts.notes && String(opts.notes).trim() ? 'Producer notes: ' + String(opts.notes).trim() + '\n\n' : '') +
      'Format: one line per speaker turn, starting with the host\'s name in capitals and a colon, e.g. "' + HOSTS[hosts[0]].short.toUpperCase() + ': ...". One or two sentences per turn. No stage directions, sound effects or headings.';
  }

  // ---- the history books ---------------------------------------------------------------------
  const ownerName = (t) => (t.owner && !/^demo\d+$/.test(t.owner) ? t.owner : t.name);
  const ownerKey = (t) => t.ownerId || (t.owner && !/^demo\d+$/.test(t.owner) ? 'o:' + t.owner.toLowerCase() : 'n:' + t.name.toLowerCase());
  /** Past seasons (newest first) and this season -> champions, trophy case, records book, all-time standings, hall of shame. */
  function legacy(seasons, current) {
    const people = {}, champions = [], rec = { high: [], low: [], blow: [], close: [], seasonPf: [] };
    seasons.forEach((lg) => {
      const st = FT.standings(lg, 99), n = lg.teams.length, spots = spotsOf(lg), places = lg.places || {};
      const tOf = (rid) => lg.teams.find((t) => t.rosterId === rid);
      const recOf = (rid) => st[rid].w + '-' + st[rid].l + (st[rid].t ? '-' + st[rid].t : '');
      champions.push({ season: lg.season, podium: [1, 2, 3, 4].map((p) => { const rid = Object.keys(places).map(Number).find((r) => places[r] === p); const t = rid != null && tOf(rid); return t ? { place: p, name: ownerName(t), team: t.name, record: recOf(rid) } : null; }).filter(Boolean) });
      lg.teams.forEach((t) => {
        const k = ownerKey(t), s = st[t.rosterId], place = places[t.rosterId] || 0;
        const p = (people[k] = people[k] || { key: k, name: ownerName(t), team: t.name, seasons: 0, w: 0, l: 0, t: 0, pf: 0, titles: [], top2: 0, top4: 0, po: 0, last: 0, years: [] });
        const inPo = lg.inPlayoffs && lg.inPlayoffs.length ? lg.inPlayoffs.indexOf(t.rosterId) >= 0 : s.rank <= spots;
        p.seasons++; p.w += s.w; p.l += s.l; p.t += s.t; p.pf += s.pf;
        if (place === 1) p.titles.push(lg.season);
        if (place && place <= 2) p.top2++;
        if (place && place <= 4) p.top4++;
        if (inPo) p.po++;
        if (s.rank === n) p.last++;
        p.years.push({ season: lg.season, place, rank: s.rank, record: recOf(t.rosterId), po: inPo, team: t.name });
        rec.seasonPf.push({ name: ownerName(t), team: t.name, pts: s.pf, season: lg.season });
      });
    });
    seasons.concat(current ? [current] : []).forEach((lg) => {
      const nm = (rid) => { const t = lg.teams.find((x) => x.rosterId === rid); return t ? ownerName(t) : '?'; };
      completeWeeks(lg).forEach((w) => {
        games(lg, w).forEach((g) => {
          rec.high.push({ name: nm(g.a), pts: g.pa, season: lg.season, week: w });
          if (g.pb > 0) rec.low.push({ name: nm(g.b), pts: g.pb, season: lg.season, week: w });
          rec.blow.push({ winner: nm(g.a), loser: nm(g.b), hi: g.pa, lo: g.pb, margin: g.m, season: lg.season, week: w });
          if (g.m > 0) rec.close.push({ winner: nm(g.a), loser: nm(g.b), hi: g.pa, lo: g.pb, margin: g.m, season: lg.season, week: w });
        });
      });
    });
    rec.high.sort((a, b) => b.pts - a.pts); rec.low.sort((a, b) => a.pts - b.pts); rec.blow.sort((a, b) => b.margin - a.margin); rec.close.sort((a, b) => a.margin - b.margin); rec.seasonPf.sort((a, b) => b.pts - a.pts);
    Object.keys(rec).forEach((k) => (rec[k] = rec[k].slice(0, 5)));
    const list = Object.values(people).map((p) => Object.assign(p, { pct: p.w + p.l + p.t ? Math.round(((p.w + p.t / 2) / (p.w + p.l + p.t)) * 1000) / 10 : 0 }))
      .sort((a, b) => b.titles.length - a.titles.length || b.top2 - a.top2 || b.top4 - a.top4 || b.pct - a.pct);
    const shame = [];
    const worst = list.filter((p) => p.seasons >= 2).sort((a, b) => a.pct - b.pct)[0];
    if (worst) shame.push(['💩', worst.name, 'Worst all-time win rate: ' + worst.pct + '%. Consistent, at least.']);
    const noPo = list.filter((p) => p.seasons >= 3).sort((a, b) => (b.seasons - b.po) - (a.seasons - a.po))[0];
    if (noPo && noPo.seasons - noPo.po >= 2) shame.push(['🪑', noPo.name, 'Missed the playoffs ' + (noPo.seasons - noPo.po) + ' of ' + noPo.seasons + ' seasons. A loyal spectator.']);
    const nofinal = list.filter((p) => p.seasons >= 4 && !p.top2).sort((a, b) => b.seasons - a.seasons)[0];
    if (nofinal) shame.push(['🫥', nofinal.name, nofinal.seasons + ' seasons, never in the final.']);
    const lasts = list.filter((p) => p.last >= 2).sort((a, b) => b.last - a.last)[0];
    if (lasts) shame.push(['🚽', lasts.name, 'Finished dead last ' + lasts.last + ' times.']);
    return { seasons: seasons.map((s) => s.season), champions, people: list, records: rec, shame };
  }

  // =============================================================================================
  // ---- the overlay ------------------------------------------------------------------------------
  // =============================================================================================
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hasDOM = typeof document !== 'undefined';
  let C = null, el = null, ui = null, player = null;

  // Voices. Inside a Claude artifact the page can speak with Claude's own voices (the `tts` capability), one per
  // host. Everywhere else it uses the browser's speech synthesis, best voices first: Edge's "Natural" voices and
  // macOS "Premium"/"Enhanced" voices sound human; the basic system voices sound robotic.
  let claudeVoice = null;
  if (hasDOM && window.claude && typeof window.claude.use === 'function') {
    try { Promise.resolve(window.claude.use('tts')).then((t) => { claudeVoice = t || null; if (el && !(player && player.on)) paint(); }, () => {}); } catch (e) { /* not offered here */ }
  }
  // ElevenLabs: the owner's own API key, kept in this browser's localStorage and sent only to api.elevenlabs.io.
  // Each line is fetched as an MP3 once and cached for the session (replays cost no credits); the next line is
  // fetched while the current one plays. Any error (bad key, quota spent) falls back to the other voices.
  const EL_STORE = 'franchise-tycoon-elevenlabs', EL_API = 'https://api.elevenlabs.io/v1/';
  const EL_MODELS = { eleven_flash_v2_5: 'Flash (fast, fewer credits)', eleven_multilingual_v2: 'Multilingual v2 (richest)' };
  const EL_STOCK = [ // ElevenLabs' default voices (as the API listed them in December 2026), offered until the owner's own list is loaded
    ['TX3LPaxmHKxFdv7VOQHJ', 'Liam · energetic'], ['iP95p4xoKVk53GoZ742B', 'Chris · charming, down-to-earth'], ['CwhRBWXzGAHq8TQ4Fs17', 'Roger · laid-back, resonant'],
    ['cjVigY5qzO86Huf0OWal', 'Eric · smooth'], ['bIHbv24MWmeRgasZH58o', 'Will · relaxed optimist'], ['N2lVS1w4EtoT3dr4eOWO', 'Callum · husky trickster'],
    ['SOYHLrjzK2X1ezoPC6cr', 'Harry · fierce'], ['pNInz6obpgDQGcFmaJgB', 'Adam · dominant, firm'], ['nPczCjzI2devNBz1zQrb', 'Brian · deep, resonant'],
    ['pqHfZKP75CvOlQylNhV4', 'Bill · wise, mature'], ['SAz9YHcvj6GT2YYXdXww', 'River · relaxed, neutral'], ['IKne3meq5aSn9XLyUdCD', 'Charlie · Australian'],
    ['JBFqnCBsd6RMkjVDRZzb', 'George · British storyteller'], ['onwK4e9ZLuTAKqWW03F9', 'Daniel · British broadcaster'],
    ['Xb7hH8MSUJpSbSDYk0k2', 'Alice · British, clear'], ['pFZP5JQG7iQjIQuC4Bku', 'Lily · British, velvety'], ['EXAVITQu4vr4xnSDxMaL', 'Sarah · mature, confident'],
    ['XrExE9yKIg1WjnnlVkGX', 'Matilda · professional'], ['cgSgspJ2msm6clMCkdW9', 'Jessica · playful, bright'], ['hpp4J3VqNfWAUOO0d1Us', 'Bella · professional, bright'],
    ['FGY2WhTYpPnrIDTdsKH5', 'Laura · quirky'],
  ];
  const Eleven = {
    cfg: null, list: null, audio: null, cache: new Map(), bad: '',
    load() {
      if (this.cfg) return this.cfg;
      let c = {};
      try { c = JSON.parse(localStorage.getItem(EL_STORE) || '{}') || {}; } catch (e) { /* no storage */ }
      this.cfg = { key: String(c.key || ''), model: EL_MODELS[c.model] ? c.model : 'eleven_flash_v2_5', voices: Object.assign({}, c.voices) };
      return this.cfg;
    },
    save(c) {
      this.cfg = c; this.bad = '';
      this.cache.forEach((pr) => pr.then((u) => URL.revokeObjectURL(u), () => {})); this.cache.clear();
      try { if (c.key) localStorage.setItem(EL_STORE, JSON.stringify(c)); else localStorage.removeItem(EL_STORE); } catch (e) { /* no storage */ }
    },
    on() { return hasDOM && typeof fetch === 'function' && !(C && C.shared) && !!this.load().key && !this.bad; }, // league mode uses the server's voices
    voiceOf(h) { return this.load().voices[h] || HOSTS[h].eleven; },
    req(path, opts) {
      return fetch(EL_API + path, Object.assign({}, opts, { headers: Object.assign({ 'xi-api-key': this.load().key }, opts && opts.headers) })).then((r) => {
        if (r.ok) return r;
        return r.json().catch(() => ({})).then((j) => {
          const d = j && j.detail, err = new Error((d && (d.message || d.status)) || (typeof d === 'string' ? d : '') || 'ElevenLabs answered ' + r.status);
          err.status = r.status; throw err;
        });
      });
    },
    voices() {
      return this.req('voices').then((r) => r.json()).then((j) => {
        this.list = (j.voices || []).map((v) => [v.voice_id, v.name + (v.labels && (v.labels.description || v.labels.accent) ? ' · ' + (v.labels.description || v.labels.accent) : '') + (v.category && v.category !== 'premade' ? ' (yours)' : '')]);
        return this.list;
      });
    },
    clip(h, text) {
      const id = this.voiceOf(h), k = this.load().model + '|' + id + '|' + text;
      if (!this.cache.has(k)) {
        if (this.cache.size > 160) { const [old, pr] = this.cache.entries().next().value; this.cache.delete(old); pr.then((u) => URL.revokeObjectURL(u), () => {}); }
        const pr = this.req('text-to-speech/' + encodeURIComponent(id) + '?output_format=mp3_44100_64', {
          method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
          body: JSON.stringify({ text, model_id: this.load().model, voice_settings: { stability: 0.4, similarity_boost: 0.75, speed: clamp(HOSTS[h].rate, 0.8, 1.15) } }),
        }).then((r) => r.blob()).then((b) => URL.createObjectURL(b));
        pr.catch(() => this.cache.delete(k));
        this.cache.set(k, pr);
      }
      return this.cache.get(k);
    },
    play(url) {
      this.stop();
      return new Promise((res, rej) => {
        const a = new Audio(url);
        this.audio = a; a.onended = () => res(); a.onerror = () => rej(new Error('This browser could not play the audio.'));
        Promise.resolve(a.play()).catch(rej);
      });
    },
    stop() { if (this.audio) { try { this.audio.pause(); } catch (e) { /* already gone */ } this.audio = null; } },
    why(e) {
      const m = (e && e.message) || 'ElevenLabs did not answer.';
      return /quota|credit/i.test(m) ? 'Your ElevenLabs credits are used up for this month, so the hosts are back on the other voices.' : e && e.status === 401 ? 'ElevenLabs refused the key (' + m + '). Check it, and that it may use Text to Speech.' : m;
    },
  };
  const num = (n) => Math.round(+n || 0).toLocaleString('en-US');
  const epChars = (ep) => ep.lines.reduce((a, l) => a + l.t.length, 0);
  const voiceSel = (h, cur, id, act) => {
    const opts = Eleven.list || EL_STOCK, list = opts.some((o) => o[0] === cur) ? opts : [EL_STOCK.find((o) => o[0] === cur) || [cur, 'Voice ' + cur]].concat(opts);
    return '<label class="st-el-host"><b style="color:' + HOSTS[h].color + '">' + esc(HOSTS[h].short) + '</b><select id="' + id + h + '" aria-label="' + esc(HOSTS[h].short) + '\'s voice">' + list.map((o) => '<option value="' + esc(o[0]) + '"' + (o[0] === cur ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select><button class="btn ghost small" data-sa="' + act + '" data-v="' + h + '">▶ Test</button></label>';
  };
  /** League mode: the commissioner's card for the server's ElevenLabs voices. The key lives on the server. */
  function leagueVoiceHTML() {
    const V = C.voice && C.voice();
    if (!V) return '';
    const head = '<details class="card st-el"' + (ui.elOpen ? ' open' : '') + '><summary><b>🎧 League voices (ElevenLabs)</b> <span class="fine">' + (V.ready ? num(V.left) + ' characters left this month' : 'not set up') + '</span></summary>';
    if (!V.ready) return head + '<p class="fine">The league server has no ElevenLabs key, so episodes play with each owner\'s browser voices. Whoever runs the server sets ELEVENLABS_API_KEY and restarts it (the README shows how). The key stays on the server.</p></details>';
    return head + '<p class="fine">Pick a voice for each host. An episode is voiced once on the server and every owner plays the same audio, so listening costs nothing. ' + num(V.used) + ' of ' + num(V.budget) + ' characters used this month (resets on the 1st).</p>' +
      '<div class="st-el-hosts">' + Object.keys(HOSTS).map((h) => voiceSel(h, V.voices[h] || HOSTS[h].eleven, 'st-lv-', 'lvTest')).join('') + '</div>' +
      '<div class="row"><select id="st-lv-model" aria-label="Model">' + Object.keys(EL_MODELS).map((m) => '<option value="' + m + '"' + (m === V.model ? ' selected' : '') + '>' + EL_MODELS[m] + '</option>').join('') + '</select>' +
      '<label class="st-el-budget">Monthly budget <input id="st-lv-budget" type="number" min="0" max="1000000" step="500" value="' + (+V.budget || 0) + '"> characters</label></div>' +
      '<div class="row"><button class="btn primary small" data-sa="lvSave">Save</button><button class="btn ghost small" data-sa="lvLoad">Load my voices</button></div>' +
      '<p class="fine st-el-msg" role="status">' + esc(ui.elMsg || '') + '</p></details>';
  }
  /** League mode, commissioner only: publish this week's draft, or voice a published episode. */
  function producerHTML(ep) {
    if (!C.shared || !C.producer) return '';
    const V = C.voice && C.voice(), can = !!(V && V.ready), need = epChars(ep);
    const cost = can ? '<p class="fine">Voicing reads ' + num(need) + ' characters; ' + num(V.left) + ' are left this month.</p>' : '';
    const box = (body) => '<div class="card st-prod"><h3>🎙 For the league</h3>' + body + '<p class="fine st-prod-msg" role="status">' + esc(ui.prodMsg || '') + '</p></div>';
    if (ep.draft) return box('<p class="fine">This week\'s draft. Only you can hear it until you publish it; then every owner finds it on Hot Mic.</p>' + cost +
      '<div class="row">' + (can ? '<button class="btn primary" data-sa="pubAuto" data-v="voice">🎧 Publish and voice it</button>' : '') + '<button class="btn ' + (can ? 'ghost' : 'primary') + '" data-sa="pubAuto">⬆ Publish' + (can ? ' without voices' : ' for the league') + '</button></div>');
    if (!ep.pub) return '';
    const st = ep.voice && ep.voice.status;
    if (st === 'working') return box('<p>Voicing with ElevenLabs… ' + (ep.voice.done || 0) + ' of ' + ep.voice.n + ' lines. Owners hear it as soon as it is done.</p>');
    if (st === 'ready') return box('<p class="fine">Voiced with ElevenLabs. Every owner hears these voices.</p>' + (can ? '<div class="row"><button class="btn ghost small" data-sa="voiceEp">Voice it again (' + num(need) + ' characters)</button></div>' : ''));
    return box((st === 'failed' ? '<p class="fine">Voicing failed: ' + esc(ep.voice.error || '') + '</p>' : '<p class="fine">Not voiced yet: owners hear their own browser\'s voices.</p>') + cost +
      (can ? '<div class="row"><button class="btn primary" data-sa="voiceEp">🎧 ' + (st === 'failed' ? 'Try again' : 'Voice it with ElevenLabs') + '</button></div>' : ''));
  }
  function schedulePoll() { // while the server is voicing, check back every few seconds
    clearTimeout(ui.poll);
    if (!C.shared || !C.refresh || !(C.published() || []).some((e) => e.voice && e.voice.status === 'working')) return;
    ui.poll = setTimeout(() => Promise.resolve(C.refresh()).then(() => {
      if (!el || !el.isConnected) return;
      if (ui.tab === 'episodes' && !(player && player.on)) { ui.keepScroll = true; render(); } else schedulePoll();
    }, schedulePoll), 3000);
  }
  function elevenHTML() {
    if (C && C.shared) return C.producer ? leagueVoiceHTML() : '';
    const c = Eleven.load(), opts = Eleven.list || EL_STOCK;
    const sel = (h) => { const cur = Eleven.voiceOf(h), list = opts.some((o) => o[0] === cur) ? opts : [EL_STOCK.find((o) => o[0] === cur) || [cur, 'Voice ' + cur]].concat(opts); return '<label class="st-el-host"><b style="color:' + HOSTS[h].color + '">' + esc(HOSTS[h].short) + '</b><select id="st-el-' + h + '" aria-label="' + esc(HOSTS[h].short) + '\'s voice">' + list.map((o) => '<option value="' + esc(o[0]) + '"' + (o[0] === cur ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select><button class="btn ghost small" data-sa="elTest" data-v="' + h + '">▶ Test</button></label>'; };
    return '<details class="card st-el"' + (ui.elOpen ? ' open' : '') + '><summary><b>🎧 ElevenLabs voices</b> <span class="fine">' + (c.key ? (Eleven.bad ? 'off: ' + esc(Eleven.bad) : 'on') : 'optional') + '</span></summary>' +
      '<p class="fine">Paste an API key from elevenlabs.io (Developers › API Keys; give it Text to Speech and Voices read access). The key stays in this browser and is sent only to ElevenLabs, never to the league server. Every line read costs credits: a free account\'s 10,000 a month cover roughly ten one-minute episodes on Multilingual, about twice that on Flash. Replays are free until you reload.</p>' +
      '<div class="row"><input id="st-el-key" type="password" autocomplete="off" spellcheck="false" placeholder="ElevenLabs API key" aria-label="ElevenLabs API key" value="' + esc(c.key) + '"><select id="st-el-model" aria-label="Model">' + Object.keys(EL_MODELS).map((m) => '<option value="' + m + '"' + (m === c.model ? ' selected' : '') + '>' + EL_MODELS[m] + '</option>').join('') + '</select></div>' +
      '<div class="st-el-hosts">' + Object.keys(HOSTS).map(sel).join('') + '</div>' +
      '<div class="row"><button class="btn primary small" data-sa="elSave">Save</button><button class="btn ghost small" data-sa="elLoad">Load my voices</button>' + (c.key ? '<button class="btn ghost small" data-sa="elForget">Forget key</button>' : '') + '</div>' +
      '<p class="fine st-el-msg" role="status">' + esc(ui.elMsg || '') + '</p></details>';
  }
  const quality = (v) => (/natural|neural/i.test(v.name) ? 3 : /premium|enhanced|online|wavenet/i.test(v.name) ? 2 : /google/i.test(v.name) ? 1 : 0);
  const Voice = {
    ok: () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined',
    list() { try { return (window.speechSynthesis.getVoices() || []).filter((v) => /^en(-|_|$)/i.test(v.lang)).sort((a, b) => quality(b) - quality(a)); } catch (e) { return []; } },
    best() { const vs = this.list(); return vs.length ? quality(vs[0]) : -1; },
    forHost(h) {
      const vs = this.list();
      if (!vs.length) return null;
      const keys = Object.keys(HOSTS), taken = {};
      let chosen = null;
      keys.forEach((k) => {
        const free = vs.filter((v) => !taken[v.name]);
        const top = free.length ? quality(free[0]) : 0;
        const v = free.find((x) => quality(x) === top && HOSTS[k].prefer.test(x.name)) || free[0] || vs[keys.indexOf(k) % vs.length];
        taken[v.name] = 1;
        if (k === h) chosen = v;
      });
      return chosen;
    },
  };

  const colr = (c, d) => (/^#[0-9a-f]{3,8}$/i.test(String(c)) ? c : d);
  const pc = (x) => clamp(+x || 0, 0, 100);
  function slideHTML(sl) {
    if (!sl || typeof sl !== 'object') return '<div class="sl sl-big"></div>';
    const dot = (s) => '<i class="sw" style="background:' + colr(s && s.color, '#93a2b5') + '"></i>';
    const nm = (s) => '<span class="' + (s.me ? 'me' : '') + '">' + dot(s) + esc(s.name) + '</span>';
    const k = '<div class="sl-k">' + esc(sl.kicker || '') + '</div>';
    if (sl.t === 'title') return '<div class="sl sl-title">' + k + badge('sl-badge') + '<h2>' + esc(sl.head) + '</h2><p>' + esc(sl.sub) + '</p><div class="sl-hosts">' + (Array.isArray(sl.hosts) ? sl.hosts : []).filter((h) => HOSTS[h]).map((h) => '<span style="--hc:' + HOSTS[h].color + '"><b>' + esc(HOSTS[h].short) + '</b>' + esc(HOSTS[h].role) + '</span>').join('') + '</div></div>';
    if (sl.t === 'score') return '<div class="sl sl-score">' + k + '<div class="sc"><div class="side win" style="--tc:' + colr(sl.a.color, '#ffd685') + '"><b>' + esc(sl.a.name) + '</b><em>' + r1(sl.a.pts) + '</em></div><div class="vs">FINAL</div><div class="side" style="--tc:' + colr(sl.b.color, '#93a2b5') + '"><b>' + esc(sl.b.name) + '</b><em>' + r1(sl.b.pts) + '</em></div></div></div>';
    if (sl.t === 'versus') return '<div class="sl sl-score">' + k + '<div class="sc"><div class="side win" style="--tc:' + colr(sl.a.color, '#ffd685') + '"><b>' + esc(sl.a.name) + '</b><em>' + Math.round(pc(sl.p)) + '%</em><small>' + esc(sl.ra || '') + '</small></div><div class="vs">VS</div><div class="side" style="--tc:' + colr(sl.b.color, '#93a2b5') + '"><b>' + esc(sl.b.name) + '</b><em>' + Math.round(100 - pc(sl.p)) + '%</em><small>' + esc(sl.rb || '') + '</small></div></div><div class="pbar"><i style="width:' + pc(sl.p) + '%;background:' + colr(sl.a.color, '#ffd685') + '"></i></div></div>';
    if (sl.t === 'scores') return '<div class="sl sl-list">' + k + '<div class="rows two">' + (Array.isArray(sl.rows) ? sl.rows : []).map(([a, b]) => '<div class="r g"><div>' + nm(a) + '<b>' + r1(a.pts) + '</b></div><div class="lo">' + nm(b) + '<b>' + r1(b.pts) + '</b></div></div>').join('') + '</div></div>';
    if (sl.t === 'odds2') return '<div class="sl sl-list">' + k + '<div class="rows two">' + (Array.isArray(sl.rows) ? sl.rows : []).map(([a, b, p]) => '<div class="r g"><div>' + nm(a) + '<b>' + Math.round(p) + '%</b></div><div class="lo">' + nm(b) + '<b>' + Math.round(100 - p) + '%</b></div></div>').join('') + '</div></div>';
    if (sl.t === 'odds') return '<div class="sl sl-list">' + k + '<div class="rows' + ((Array.isArray(sl.rows) ? sl.rows : []).length > 8 ? ' many' : '') + '">' + (Array.isArray(sl.rows) ? sl.rows : []).slice(0, 12).map(([s, p, rec2]) => '<div class="r">' + nm(s) + '<small>' + esc(rec2 || '') + '</small><i class="bar"><i style="width:' + clamp(pc(p), 1, 100) + '%;background:' + colr(s.color, '#ffd685') + '"></i></i><b>' + (p >= 99.5 ? '✓' : p < 0.5 ? '✗' : Math.round(p) + '%') + '</b></div>').join('') + '</div></div>';
    if (sl.t === 'list') return '<div class="sl sl-list">' + k + '<div class="rows">' + (Array.isArray(sl.rows) ? sl.rows : []).map(([a, v, bar, neg, me]) => '<div class="r"><span class="' + (me ? 'me' : '') + '">' + esc(a) + '</span>' + (bar != null ? '<i class="bar"><i style="width:' + clamp(pc(bar), 2, 100) + '%"></i></i>' : '<i class="fillr"></i>') + '<b class="' + (neg ? 'neg' : '') + '">' + esc(v) + '</b></div>').join('') + '</div>' + (sl.foot ? '<div class="sl-foot">' + esc(sl.foot) + '</div>' : '') + '</div>';
    return '<div class="sl sl-big" style="--tc:' + colr(sl.color, '#ffd685') + '">' + k + '<h2>' + esc(sl.head) + '</h2>' + (sl.sub ? '<p>' + esc(sl.sub) + '</p>' : '') + '</div>';
  }

  // ---- data from the game, through the context the app hands over ----
  function baseCtx(recapWeek, previewWeek) {
    return { league: C.league, me: C.me, nameOf: C.nameOf, colorOf: C.colorOf, board: C.board(), news: C.news(), history: C.history(), recapWeek, previewWeek };
  }
  const nowCtx = () => baseCtx(C.recapWeek(), C.previewWeek());
  function autoEpisodes() {
    const key = C.recapWeeks().join(',') + ':' + C.news().length + ':' + C.history().length + ':' + C.board().length;
    if (ui.auto && ui.auto.k === key) return ui.auto.v;
    const v = C.recapWeeks().slice().reverse().map((w) => {
      const ctx = Object.assign(baseCtx(w, w + 1 <= (C.league.lastWeek || 17) ? w + 1 : null), { sims: 1500 });
      const ep = writeEpisode(ctx, { kinds: ['recap', 'race', 'preview'], hosts: ['rex', 'penny', 'dusty'], length: '90s', style: 'spicy', seed: hashOf(C.league.leagueId || '', w) });
      return Object.assign(ep, { id: 'auto-' + w, auto: true, by: 'Hot Mic' });
    });
    ui.auto = { k: key, v };
    return v;
  }
  function episodes() {
    const pub = (C.published() || []).map((e) => Object.assign({ pub: true }, e));
    let auto = C.shared && !C.producer ? [] : autoEpisodes(); // in a league, owners hear only what the commissioner publishes
    if (C.shared) auto = auto.filter((a) => !pub.some((e) => e.week === a.week)).map((a) => Object.assign({}, a, { draft: true }));
    return pub.concat(auto).sort((a, b) => b.week - a.week || (b.at || 0) - (a.at || 0));
  }

  // ---- view: league board ----
  function viewBoard() {
    const L = C.league, R = C.recapWeek(), P = C.previewWeek(), mode = ui.board;
    const eps = episodes(), feat = eps[0];
    let h = feat ? '<button class="st-feat" data-sa="play" data-v="' + esc(feat.id) + '"><span class="st-feat-k">Latest episode</span><b>' + esc(feat.title) + '</b><em>' + feat.hosts.map((x) => HOSTS[x].short).join(', ') + ' · ' + Math.max(1, Math.round(feat.secs / 6) / 10) + ' min</em><i>▶</i></button>' : '';
    h += '<div class="st-chips" role="tablist">' + [['week', P ? 'Week ' + P : 'This week'], ['race', 'The race'], ['money', 'Franchises'], ['you', 'You']].map(([k, t]) => '<button role="tab" aria-selected="' + (mode === k) + '" class="' + (mode === k ? 'on' : '') + '" data-sa="board" data-v="' + k + '">' + esc(t) + '</button>').join('') + '<button data-sa="tab" data-v="legacy">Legacy ›</button></div>';
    const nm = (rid) => esc(C.nameOf(rid)), sw = (rid) => '<i class="sw" style="background:' + esc(C.colorOf(rid) || '#93a2b5') + '"></i>';
    if (mode === 'week') {
      const wk = P && L.weeks[P];
      if (!wk || !Object.keys(wk.teams).length) h += '<div class="card"><p class="fine">No fixtures posted for the coming week yet.</p></div>';
      else {
        const fx = fixtures(L, P, scoring(L, P - 1)), live = !wk.complete && fx.some((f) => f.live);
        h += '<div class="card"><h3>Week ' + P + (live ? ' · live' : '') + ' · who\'s favoured</h3><div class="st-games">' + fx.map((f) => {
          const m = FT.matchup(L, P, f.a);
          return '<div class="st-game' + (f.a === C.me || f.b === C.me ? ' mine' : '') + '"><div class="t">' + sw(f.a) + '<span>' + nm(f.a) + '</span>' + (live ? '<b>' + r1(f.sa) + '</b>' : '') + '<em>' + Math.round(f.p * 100) + '%</em></div><div class="pbar"><i style="width:' + f.p * 100 + '%;background:' + esc(C.colorOf(f.a) || '#ffd685') + '"></i></div><div class="t">' + sw(f.b) + '<span>' + nm(f.b) + '</span>' + (live ? '<b>' + r1(f.sb) + '</b>' : '') + '<em>' + Math.round((1 - f.p) * 100) + '%</em></div><small>' + (m ? (m.home ? nm(f.a) + ' host' : nm(f.b) + ' host') + (m.night ? ' · night game' : '') + (m.playoff ? ' · playoffs' : '') : '') + '</small></div>';
        }).join('') + '</div></div>';
      }
      if (R && L.weeks[R]) h += '<div class="card"><h3>Week ' + R + ' final</h3><div class="st-games">' + games(L, R).map((g) => '<div class="st-game done' + (g.a === C.me || g.b === C.me ? ' mine' : '') + '"><div class="t win">' + sw(g.a) + '<span>' + nm(g.a) + '</span><b>' + r1(g.pa) + '</b></div><div class="t">' + sw(g.b) + '<span>' + nm(g.b) + '</span><b>' + r1(g.pb) + '</b></div></div>').join('') + '</div></div>';
    } else if (mode === 'race') {
      const through = Math.min(R || 0, (L.playoffStart || 15) - 1);
      if (!through) h += '<div class="card"><p class="fine">The race starts once a week has been played.</p></div>';
      else {
        const rc = ui.raceCache && ui.raceCache.k === through ? ui.raceCache.v : (ui.raceCache = { k: through, v: race(L, through, { seed: hashOf(L.leagueId || 'x', through), sims: 5000 }) }).v;
        const ids = Object.keys(rc.odds).map(Number).sort((a, b) => rc.odds[b].playoff - rc.odds[a].playoff || rc.odds[a].rank - rc.odds[b].rank);
        h += '<div class="card"><h3>Playoff v basement · ' + (rc.weeksLeft ? rc.weeksLeft + ' week' + (rc.weeksLeft === 1 ? '' : 's') + ' left' : 'regular season over') + '</h3><p class="fine">Top ' + rc.spots + ' make the playoffs. 5,000 simulated finishes.</p><div class="scroll"><table class="st-t"><thead><tr><th>Team</th><th>Rec</th><th>Playoffs</th><th>Top seed</th><th>Last</th></tr></thead><tbody>' +
          ids.map((id, i) => { const o = rc.odds[id]; return '<tr class="' + (id === C.me ? 'me' : '') + (i === rc.spots - 1 ? ' cut' : '') + '"><td>' + sw(id) + nm(id) + '</td><td>' + o.record + '</td><td><b>' + (o.playoff >= 99.5 ? 'IN' : o.playoff < 0.5 ? 'OUT' : Math.round(o.playoff) + '%') + '</b></td><td>' + Math.round(o.top) + '%</td><td class="' + (o.last >= 25 ? 'bad' : '') + '">' + Math.round(o.last) + '%</td></tr>'; }).join('') + '</tbody></table></div></div>';
      }
    } else if (mode === 'money') {
      const rows = C.board().slice().sort((a, b) => b.value - a.value);
      h += '<div class="card"><h3>Franchises</h3><div class="scroll"><table class="st-t"><thead><tr><th>Franchise</th><th>Stadium</th><th>Fans</th>' + (rows[0] && rows[0].net != null ? '<th>Profit</th>' : '') + '<th>Value</th></tr></thead><tbody>' +
        rows.map((x) => '<tr class="' + (x.me ? 'me' : '') + '"><td>' + sw(x.rid) + esc(x.name) + '</td><td>' + esc(FT.STADIUM.name[x.stadium - 1]) + '</td><td>' + x.fans.toLocaleString() + '</td>' + (x.net != null ? '<td class="' + (x.net < 0 ? 'bad' : '') + '">' + cashShort(x.net) + '</td>' : '') + '<td><b>' + cashShort(x.value) + '</b></td></tr>').join('') + '</tbody></table></div></div>';
    } else {
      const hist = C.history().filter((x) => String(x.r.season) === String(L.season)), st = R ? FT.standings(L, R)[C.me] : null;
      const net = hist.reduce((a, x) => a + x.net, 0), best = hist.slice().sort((a, b) => b.net - a.net)[0], homes = hist.filter((x) => x.home);
      h += '<div class="card"><div class="kicker">' + esc(C.nameOf(C.me)) + '</div><div class="st-stats">' +
        [['Record', st ? st.w + '-' + st.l + (st.t ? '-' + st.t : '') : '0-0'], ['Rank', st ? ordinal(st.rank) : '-'], ['Season net', cashShort(net)], ['Best week', best ? cashShort(best.net) + ' · Wk ' + best.r.week : '-'], ['Sellouts', homes.filter((x) => x.sellout).length + ' of ' + homes.length], ['Avg crowd', homes.length ? Math.round(homes.reduce((a, x) => a + x.attendance, 0) / homes.length).toLocaleString() : '-']].map(([a, b]) => '<div><span>' + a + '</span><b>' + esc(b) + '</b></div>').join('') + '</div>' +
        (hist.length ? '<div class="st-spark" aria-label="Weekly net">' + (() => { const mx = Math.max(1, ...hist.map((x) => Math.abs(x.net))); return hist.map((x) => '<i class="' + (x.net < 0 ? 'neg' : '') + '" style="height:' + Math.max(4, Math.abs(x.net) / mx * 100) + '%" title="Week ' + x.r.week + ': ' + cashShort(x.net) + '"></i>').join(''); })() + '</div><p class="fine">Weekly net, Week ' + hist[0].r.week + ' to ' + hist[hist.length - 1].r.week + '.</p>' : '<p class="fine">Play a game day to start your record.</p>') + '</div>';
    }
    h += '<details class="card st-how"><summary><b>How the numbers work</b></summary>' +
      '<p><b>Where the data comes from.</b> Scores, matchups and trades come from ' + (L.source === 'sleeper' ? 'Sleeper' : 'the demo league') + '. Money, fans and franchise values come from Franchise Tycoon itself.</p>' +
      '<p><b>Who\'s favoured.</b> Each team\'s scoring average and spread so far (pulled toward the league average early on). The chance is how often one side\'s score beats the other\'s.</p>' +
      '<p><b>Playoff odds.</b> The rest of the regular season is played 5,000 times. Posted fixtures are used; weeks Sleeper has not posted yet are paired at random. Ties in wins go to points scored.</p>' +
      '<p><b>Hot Mic.</b> Every finished week gets an automatic episode. Scripts are written in the app from these numbers; the hosts never invent scores. With your own ElevenLabs key (under any episode\'s player) each host gets an ElevenLabs voice. In the Claude preview the hosts use Claude\'s voices; elsewhere they use the best voices your browser has (Edge\'s Natural voices sound the most human). Without any, episodes play with captions.</p></details>';
    return h;
  }

  // ---- view: create ----
  function viewCreate() {
    const d = ui.draft, step = ui.step;
    const head = (n, t) => '<div class="st-step' + (step === n ? ' on' : step > n ? ' done' : '') + '"><b>' + n + '</b>' + t + '</div>';
    let h = '<div class="st-stepper">' + head(1, 'Kind') + head(2, 'Script') + head(3, 'Slides') + head(4, 'Voice') + head(5, 'Publish') + '</div>';
    h += '<div class="card"><h3>Who\'s hosting?</h3><p class="fine">Tap up to three. One is a solo show; two or three trade lines.</p><div class="st-hosts">' + Object.keys(HOSTS).map((k) => '<button class="' + (d.hosts.indexOf(k) >= 0 ? 'on' : '') + '" aria-pressed="' + (d.hosts.indexOf(k) >= 0) + '" data-sa="host" data-v="' + k + '" style="--hc:' + HOSTS[k].color + '"><b>' + esc(HOSTS[k].name) + '</b><span>' + esc(HOSTS[k].role) + '</span></button>').join('') + '</div></div>';
    h += '<div class="card"><h3>What kind of episode?</h3><p class="fine">Tick as many as you like for one mixed episode.</p><div class="st-kinds">' + ORDER.map((k) => '<button class="' + (d.kinds.indexOf(k) >= 0 ? 'on' : '') + '" aria-pressed="' + (d.kinds.indexOf(k) >= 0) + '" data-sa="kind" data-v="' + k + '"><b>' + KINDS[k][0] + '</b><span>' + KINDS[k][1] + '</span></button>').join('') + '</div></div>';
    h += '<div class="st-two"><div class="card"><h3>Length</h3><div class="st-seg">' + Object.keys(LENGTHS).map((k) => '<button class="' + (d.length === k ? 'on' : '') + '" aria-pressed="' + (d.length === k) + '" data-sa="len" data-v="' + k + '">' + LENGTHS[k][1] + '</button>').join('') + '</div></div>' +
      '<div class="card"><h3>Style</h3><div class="st-seg">' + Object.keys(STYLES).map((k) => '<button class="' + (d.style === k ? 'on' : '') + '" aria-pressed="' + (d.style === k) + '" data-sa="style" data-v="' + k + '">' + (k === 'clean' ? '😇 ' : k === 'spicy' ? '🌶️ ' : '🔥 ') + STYLES[k][0] + '<small>' + STYLES[k][1] + '</small></button>').join('') + '</div></div></div>';
    h += '<div class="card"><label for="st-notes">Producer notes <span class="fine">(optional)</span></label><textarea id="st-notes" rows="2" maxlength="600" placeholder="Shout-outs, grudges, controversies. The built-in writer reads a short version; Claude\'s prompt includes all of it.">' + esc(d.notes) + '</textarea></div>';
    // angles
    const all = ui.angles || (ui.angles = angles(nowCtx())), shown = all.filter((a) => !a.opener && d.kinds.indexOf(a.seg) >= 0).sort((a, b) => ORDER.indexOf(a.seg) - ORDER.indexOf(b.seg) || b.weight - a.weight);
    h += '<div class="card"><h3>Angles this week</h3><p class="fine">The storylines in your league right now, from the live data. Tick the ones you want: they go first, and the hosts make room for them.</p><div class="st-angles">' +
      (shown.length ? shown.map((a) => '<label class="st-angle"><input type="checkbox" data-sa="angle" data-v="' + esc(a.id) + '"' + (d.picked.indexOf(a.id) >= 0 ? ' checked' : '') + '><span><em>' + KINDS[a.seg][0] + '</em>' + esc(a.head) + '</span></label>').join('') : '<p class="fine">No storylines for these kinds yet. Play a game day first.</p>') + '</div></div>';
    h += '<div class="row"><button class="btn primary" data-sa="write">' + (ui.ep ? 'Write it again' : 'Write the script') + '</button><button class="btn ghost" data-sa="prompt">📋 Copy Claude\'s prompt</button></div><p class="fine st-msg" role="status">' + esc(ui.msg || '') + '</p>';
    if (ui.ep) {
      const ep = ui.ep;
      h += '<div class="card"><div class="kicker">' + esc(ep.title) + '</div><h3>2 · Review and edit the script</h3><div class="st-stats"><div><span>Words</span><b>' + ep.words + '</b></div><div><span>Read time</span><b>' + ep.secs + 's</b></div><div><span>Lines</span><b>' + ep.lines.length + '</b></div></div>' +
        '<textarea id="st-script" rows="12" spellcheck="true" aria-label="Script">' + esc(scriptText(ep)) + '</textarea><p class="fine">One line per turn, starting with REX:, PENNY: or DUSTY:. Paste Claude\'s script here to replace the draft.</p><div class="row"><button class="btn ghost small" data-sa="apply">Apply my edits</button><button class="btn ghost small" data-sa="copyscript">Copy script</button><button class="btn ghost small" data-sa="dl">Download .txt</button></div></div>';
      h += '<div class="card"><h3>3 · Slides</h3><p class="fine">' + ep.slides.length + ' slides, timed to the lines that mention them.</p><div class="st-thumbs">' + ep.slides.map((s, i) => '<button class="st-thumb" data-sa="jump" data-v="' + i + '" aria-label="Slide ' + (i + 1) + '">' + slideHTML(s) + '</button>').join('') + '</div></div>';
      h += '<div class="card"><h3>4 · The voice</h3>' + playerHTML(ep, true) + '</div>' + elevenHTML();
      h += '<div class="card"><h3>5 · Publish</h3><p class="fine">' + (C.shared ? 'Publishing puts it on Hot Mic for every owner in the league.' : 'Publishing keeps it on Hot Mic on this device.') + '</p><div class="row"><input id="st-title" maxlength="80" value="' + esc(ep.title) + '" aria-label="Episode title"><button class="btn primary" data-sa="publish">⬆ Publish to Hot Mic</button></div>' +
        (() => { const V = C.shared && C.voice && C.voice(); return V && V.ready ? '<label class="st-mute"><input type="checkbox" id="st-voice" checked> Voice it with ElevenLabs (' + num(epChars(ep)) + ' characters; ' + num(V.left) + ' left this month)</label>' : ''; })() + '</div>';
    }
    return h;
  }

  // ---- the player ----
  function playerHTML(ep, inline) {
    const p = player && (player.ep === ep || (ep.id && player.ep.id === ep.id)) ? player : null, i = p ? p.i : 0, line = ep.lines[i], sl = ep.slides[line ? line.s : 0];
    const served = !!(C && C.audio && C.audio(ep, 0)), eleven = served || Eleven.on(), voices = eleven || !!claudeVoice || (Voice.ok() && Voice.list().length > 0);
    const tip = eleven ? '<p class="fine">Voiced by ElevenLabs.</p>' : claudeVoice ? '<p class="fine">Voiced by Claude.</p>' : voices && Voice.best() < 2 ? '<p class="fine">Your browser only has basic voices. For natural-sounding hosts, open the game in Microsoft Edge, or on a Mac add Premium voices in System Settings › Accessibility › Spoken Content › System voice › Manage Voices.</p>' : '';
    return '<div class="st-player' + (inline ? ' inline' : '') + '"><div class="st-stage">' + slideHTML(sl) + '</div>' +
      '<div class="st-cap" aria-live="polite">' + (line ? '<b style="color:' + HOSTS[line.h].color + '">' + esc(HOSTS[line.h].short) + '</b> ' + esc(line.t) : '') + '</div>' +
      '<div class="st-ctl"><button class="btn ghost small" data-sa="prev" aria-label="Previous line">⏮</button><button class="btn primary" data-sa="toggle">' + (p && p.on ? '⏸ Pause' : '▶ Play') + '</button><button class="btn ghost small" data-sa="next" aria-label="Next line">⏭</button>' +
      '<span class="st-prog"><i style="width:' + (ep.lines.length ? ((i + (p && p.on ? 0.5 : 0)) / ep.lines.length) * 100 : 0) + '%"></i></span>' +
      '<label class="st-mute"><input type="checkbox" data-sa="mute"' + (ui.mute || !voices ? ' checked' : '') + (voices ? '' : ' disabled') + '> Captions only</label></div>' +
      (voices ? tip : '<p class="fine">This browser has no speech voices, so the episode plays with captions.</p>') +
      (inline ? '' : '<ol class="st-trans">' + ep.lines.map((l, k) => '<li class="' + (k === i ? 'on' : '') + '"><button data-sa="line" data-v="' + k + '"><b style="color:' + HOSTS[l.h].color + '">' + esc(HOSTS[l.h].short) + '</b> ' + esc(l.t) + '</button></li>').join('') + '</ol>') + '</div>';
  }
  function stop() {
    if (player) { player.on = false; clearTimeout(player.timer); player.gen++; }
    try { if (Voice.ok()) window.speechSynthesis.cancel(); } catch (e) { /* nothing to stop */ }
    try { if (claudeVoice) claudeVoice.stop(); } catch (e) { /* nothing to stop */ }
    Eleven.stop();
  }
  function speak() {
    const p = player;
    if (!p || !p.on) return;
    const line = p.ep.lines[p.i];
    if (!line) { p.on = false; p.i = 0; paint(); return; }
    paint();
    const gen = ++p.gen, next = () => { if (p.gen !== gen || !p.on) return; p.i++; speak(); };
    const captions = () => { p.timer = setTimeout(next, Math.max(1600, (words(line.t) / WPS) * 1000 + 350)); };
    const url = !ui.mute && p.skip !== p.i && C.audio && C.audio(p.ep, p.i);
    if (url) { // the league server's ElevenLabs audio, the same for every owner
      const nx = C.audio(p.ep, p.i + 1);
      if (nx) { try { const pre = new Audio(); pre.preload = 'auto'; pre.src = nx; } catch (e) { /* no preloading here */ } }
      Eleven.play(url).then(next, () => { if (p.gen !== gen || !p.on) return; p.skip = p.i; speak(); }); // this line falls back to the other voices
      return;
    }
    if (!ui.mute && Eleven.on()) {
      Eleven.clip(line.h, line.t).then((url) => {
        if (p.gen !== gen || !p.on) return;
        const nx = p.ep.lines[p.i + 1];
        if (nx) Eleven.clip(nx.h, nx.t).catch(() => {}); // ready before this line ends
        return Eleven.play(url).then(next);
      }).catch((e) => {
        if (p.gen !== gen || !p.on) return;
        Eleven.bad = Eleven.why(e); ui.elMsg = Eleven.bad; elMsg(); // fall back to the other voices for the rest of the session
        speak();
      });
      return;
    }
    if (!ui.mute && claudeVoice) {
      const H = HOSTS[line.h];
      Promise.resolve().then(() => claudeVoice.speak(line.t, { voice: H.claude, rate: H.rate, language: 'en' })).then(next, (e) => {
        if (p.gen !== gen || !p.on) return; // stopped or skipped: the replaced line rejects, nothing to do
        if (e && /stop/i.test(e.code || '')) { p.on = false; paint(); return; } // the viewer stopped it from Claude's own control
        if (e && e.code === 'not_granted') { claudeVoice = null; paint(); }
        captions();
      });
      return;
    }
    const voice = !ui.mute && Voice.ok() && Voice.forHost(line.h);
    if (voice) {
      const u = new SpeechSynthesisUtterance(line.t), H = HOSTS[line.h];
      // pitch changes make good voices sound processed, so only the basic voices get them
      u.voice = voice; u.lang = voice.lang; u.pitch = quality(voice) >= 2 ? 1 : H.pitch; u.rate = H.rate;
      u.onend = next; u.onerror = next;
      p.timer = setTimeout(next, (words(line.t) / WPS) * 1000 * 2.2 + 4000); // a voice that never reports its end
      window.speechSynthesis.speak(u);
    } else captions();
  }
  function play(ep, from) {
    stop();
    player = { ep, i: from || 0, on: true, gen: 0 };
    speak();
  }
  /** Repaint just the player, so playback doesn't rebuild the page around it. */
  function paint() {
    if (!el || !player) return;
    const box = el.querySelector('.st-player');
    if (!box) return;
    const inline = box.classList.contains('inline');
    box.outerHTML = playerHTML(player.ep, inline);
    const on = el.querySelector('.st-trans li.on');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
  }

  // ---- view: episodes ----

  // The Hot Mic badge: a gold-rimmed crest with a studio mic, chalk X's and O's, an ON AIR tag and turf. Drawn in SVG, no image files.
  let badgeN = 0;
  function badge(cls) {
    const n = 'hb' + (++badgeN);
    const shield = 'M100 8 L178 30 L172 120 Q164 152 100 184 Q36 152 28 120 L22 30 Z';
    const chalk = 'fill="none" stroke="#f4f1e6" stroke-width="3" stroke-linecap="round" opacity=".75"';
    return '<svg class="' + (cls || 'hm-badge') + '" viewBox="0 0 200 196" role="img" aria-label="Hot Mic">' +
      '<defs><radialGradient id="' + n + 'g" cx="50%" cy="45%" r="55%"><stop offset="0" stop-color="#ffcf3a" stop-opacity=".55"/><stop offset="1" stop-color="#ffcf3a" stop-opacity="0"/></radialGradient>' +
      '<linearGradient id="' + n + 's" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d4a31"/><stop offset="1" stop-color="#0a1a11"/></linearGradient>' +
      '<linearGradient id="' + n + 'm" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8f99a0"/><stop offset=".45" stop-color="#f4f6f7"/><stop offset="1" stop-color="#6d767c"/></linearGradient>' +
      '<clipPath id="' + n + 'c"><path d="' + shield + '"/></clipPath></defs>' +
      '<circle cx="100" cy="98" r="96" fill="url(#' + n + 'g)"/>' +
      '<path d="' + shield + '" fill="url(#' + n + 's)"/>' +
      '<g clip-path="url(#' + n + 'c)"><path d="M0 132 H200 V200 H0 Z" fill="#23803f"/><path d="M0 132 H200" stroke="#f4f1e6" stroke-width="3"/>' +
      '<path d="M100 132 V196 M60 132 L40 196 M140 132 L160 196" stroke="#f4f1e6" stroke-width="2.5" opacity=".8"/>' +
      '<path d="M70 150 h8 M122 150 h8 M66 166 h10 M124 166 h10" stroke="#f4f1e6" stroke-width="2.5"/></g>' +
      '<g ' + chalk + '><path d="M38 44 l10 10 m0 -10 l-10 10 M152 44 l10 10 m0 -10 l-10 10 M40 92 l9 9 m0 -9 l-9 9"/><circle cx="158" cy="96" r="5.5"/><circle cx="44" cy="72" r="5"/>' +
      '<path d="M156 66 q-12 14 -2 22" stroke-dasharray="4 4"/><path d="M151 86 l3 3 l3 -4"/></g>' +
      '<g fill="none" stroke-linecap="round"><path d="M64 38 q-12 18 0 36 M54 30 q-18 26 0 52" stroke="#6fdc9a" stroke-width="4"/><path d="M136 38 q12 18 0 36 M146 30 q18 26 0 52" stroke="#6fdc9a" stroke-width="4"/></g>' +
      '<path d="M72 60 Q72 98 100 98 Q128 98 128 60" fill="none" stroke="#0b0b0b" stroke-width="10" stroke-linecap="round"/>' +
      '<path d="M72 60 Q72 98 100 98 Q128 98 128 60" fill="none" stroke="#c9d0d4" stroke-width="5" stroke-linecap="round"/>' +
      '<rect x="80" y="18" width="40" height="64" rx="20" fill="url(#' + n + 'm)" stroke="#0b0b0b" stroke-width="4"/>' +
      '<path d="M84 32 H116 M82 40 H118 M82 48 H118 M82 56 H118 M84 66 H116" stroke="#3d454a" stroke-width="2.2" opacity=".7"/>' +
      '<rect x="79" y="58" width="42" height="7" fill="#ffcf3a" stroke="#0b0b0b" stroke-width="2.5"/>' +
      '<rect x="95" y="98" width="10" height="8" fill="#c9d0d4" stroke="#0b0b0b" stroke-width="2.5"/>' +
      '<rect x="74" y="104" width="52" height="15" rx="2" fill="#ff4b3a" stroke="#0b0b0b" stroke-width="2.5"/>' +
      '<text x="100" y="115.5" text-anchor="middle" font-family="IBM Plex Mono, ui-monospace, monospace" font-weight="700" font-size="10.5" letter-spacing="2" fill="#fff">ON AIR</text>' +
      '<path d="' + shield + '" fill="none" stroke="#0b0b0b" stroke-width="10"/><path d="' + shield + '" fill="none" stroke="#ffcf3a" stroke-width="5"/>' +
      '<g font-family="Barlow Condensed, Arial Narrow, sans-serif" font-weight="900" font-style="italic" font-size="54" text-anchor="middle" letter-spacing="1">' +
      '<text x="100" y="164" fill="#e0a400" stroke="#0b0b0b" stroke-width="9" stroke-linejoin="round" paint-order="stroke">HOT MIC</text>' +
      '<text x="100" y="160" fill="#fbfaf4" stroke="#0b0b0b" stroke-width="6" stroke-linejoin="round" paint-order="stroke">HOT MIC</text></g>' +
      '</svg>';
  }

  function viewEpisodes() {
    if (ui.open) {
      const ep = episodes().find((e) => e.id === ui.open);
      if (ep) return '<button class="btn ghost small" data-sa="back">‹ All episodes</button><div class="card st-ep"><div class="kicker">' + esc(ep.league || C.league.name) + ' · ' + epLabel(ep) + '</div><h2>' + esc(ep.title) + '</h2>' + playerHTML(ep) +
        '<div class="row"><button class="btn ghost small" data-sa="copyep" data-v="' + esc(ep.id) + '">Copy script</button>' + (ep.pub && ep.mine ? '<button class="btn ghost small" data-sa="unpublish" data-v="' + esc(ep.id) + '">Remove</button>' : '') + '</div></div>' + producerHTML(ep) + elevenHTML();
    }
    const eps = episodes();
    const intro = !C.shared ? 'A weekly episode lands after every finished week. Episodes made on Create show up here too.'
      : C.producer ? 'You run Hot Mic for the league. A draft is written after every finished week; only you see it until you publish it. Episodes you make on Create can be published too.'
      : 'Your commissioner\'s podcast for the league.';
    return '<div class="hm-hero">' + badge() + '<div class="hm-word">HOT MIC <span>STUDIO</span></div><div class="hm-league">' + esc(C.league.name) + '</div><p class="fine">' + intro + '</p></div>' +
      (eps.length ? eps.map((e) => '<button class="st-eprow" data-sa="play" data-v="' + esc(e.id) + '"><i>▶</i><span><b>' + esc(e.title) + '</b><em>' + epLabel(e) + ' · ' + e.hosts.map((x) => HOSTS[x].short).join(', ') + ' · ' + STYLES[e.style][0] + ' · ' + (e.secs >= 60 ? Math.round(e.secs / 6) / 10 + ' min' : e.secs + 's') + '</em></span></button>').join('')
        : '<div class="card"><p class="fine">' + (C.shared && !C.producer ? 'No episodes yet. Your commissioner publishes them after finished weeks.' : 'No episodes yet. The first one arrives after your first game day.') + '</p></div>');
  }
  function epLabel(e) {
    const base = e.draft ? 'Draft · only you see this' : e.auto ? 'Weekly episode' : C.shared ? 'Hot Mic' : 'By ' + esc(e.by || 'an owner');
    const st = e.voice && e.voice.status;
    return base + (st === 'ready' ? ' · 🎧 voiced' : st === 'working' ? ' · voicing…' : '');
  }

  // ---- view: legacy ----
  function viewLegacy() {
    if (!ui.legacy) {
      if (!ui.legacyLoading) {
        ui.legacyLoading = true;
        Promise.resolve(C.loadHistory()).then((seasons) => { ui.legacy = { seasons: seasons || [] }; }, (e) => { ui.legacy = { seasons: [], error: e && e.message }; }).then(() => { ui.legacyLoading = false; if (ui.tab === 'legacy') render(); });
      }
      return '<div class="card"><p class="fine">Digging through the old seasons…</p></div>';
    }
    const cur = C.league, seasons = ui.legacy.seasons, lg = legacy(seasons, cur), R = lg.records;
    const k = (t) => '<div class="st-k">' + t + '</div>';
    let h = '<div class="card st-leg"><div class="kicker">' + esc(cur.name) + '</div><h2>Legacy</h2><p class="fine">' + (seasons.length ? seasons.length + ' past season' + (seasons.length === 1 ? '' : 's') + ' (' + esc(lg.seasons[lg.seasons.length - 1]) + '–' + esc(lg.seasons[0]) + '), straight from ' + (cur.source === 'sleeper' ? 'Sleeper' : 'the demo league') + ', plus this season\'s records.' : 'No past seasons on ' + (cur.source === 'sleeper' ? 'Sleeper' : 'record') + ' for this league yet. Year one: everyone is undefeated in the Hall of Fame because nobody is in it.') + (ui.legacy.error ? ' (' + esc(ui.legacy.error) + ')' : '') + '</p></div>';
    if (seasons.length) {
      h += k('Champions &amp; top four, year by year') + lg.champions.map((c) => { const w = c.podium[0]; return '<div class="st-year"><div class="yr">' + esc(c.season) + '</div>' + (w ? '<div class="win"><em>🏆 Champion</em><b>' + esc(w.name) + '</b><small>' + (w.team !== w.name ? esc(w.team) + ' · ' : '') + esc(w.record) + '</small></div>' : '<div class="win"><small>No bracket on record</small></div>') + '<div class="pod">' + c.podium.slice(1).map((x) => '<span><em>' + ['', '', '2nd', '3rd', '4th'][x.place] + '</em>' + esc(x.name) + '</span>').join('') + '</div></div>'; }).join('');
      h += k('Trophy case') + lg.people.map((p, i) => '<div class="st-man"><div class="hd"><b class="rk">#' + (i + 1) + '</b><span><b>' + esc(p.name) + '</b><small>' + p.seasons + ' season' + (p.seasons === 1 ? '' : 's') + ' · ' + p.w + '-' + p.l + (p.t ? '-' + p.t : '') + ' · ' + p.pct + '%</small></span><i>' + (p.titles.length ? '🏆'.repeat(Math.min(4, p.titles.length)) + (p.titles.length > 4 ? '×' + p.titles.length : '') : '') + '</i></div><div class="grid">' + [[p.titles.length, 'titles'], [p.top2, 'top 2'], [p.top4, 'top 4'], [p.po, 'playoffs'], [p.last, 'dead last']].map(([n, t]) => '<div><b>' + n + '</b>' + t + '</div>').join('') + '</div></div>').join('');
    }
    const row = (ic, t, x, cap) => (x ? '<div class="st-row"><b>' + ic + '</b><span>' + t + '<small>' + cap(x) + '</small></span></div>' : '');
    const wk = (x) => esc(x.season) + ' wk ' + x.week;
    h += k('Records book') + row('🚀', 'Highest score ever', R.high[0], (x) => esc(x.name) + ' · ' + r1(x.pts) + ' · ' + wk(x)) + row('🧊', 'Lowest score ever', R.low[0], (x) => esc(x.name) + ' · ' + r1(x.pts) + ' · ' + wk(x)) +
      row('💥', 'Biggest blowout', R.blow[0], (x) => esc(x.winner) + ' over ' + esc(x.loser) + ' · ' + r1(x.hi) + '–' + r1(x.lo) + ' · ' + wk(x)) + row('😬', 'Closest game', R.close[0], (x) => esc(x.winner) + ' over ' + esc(x.loser) + ' by ' + r1(x.margin) + ' · ' + wk(x)) +
      row('📈', 'Best season of points', R.seasonPf[0], (x) => esc(x.name) + ' · ' + Math.round(x.pts) + ' pts in ' + esc(x.season));
    if (seasons.length) h += k('All-time standings') + lg.people.slice().sort((a, b) => b.pct - a.pct || b.pf - a.pf).map((p, i) => '<div class="st-row"><b>' + (i + 1) + '</b><span>' + esc(p.name) + '<small>' + p.w + '-' + p.l + (p.t ? '-' + p.t : '') + ' · ' + p.pct + '% · ' + Math.round(p.pf) + ' pts</small></span></div>').join('');
    if (lg.shame.length) h += k('Hall of shame') + lg.shame.map((x) => '<div class="st-row"><b>' + x[0] + '</b><span>' + esc(x[1]) + '<small>' + esc(x[2]) + '</small></span></div>').join('');
    // the franchise's own vault: the sim's records for this device's franchise
    const hist = C.history();
    if (hist.length) {
      const best = hist.slice().sort((a, b) => b.net - a.net)[0], worst = hist.slice().sort((a, b) => a.net - b.net)[0], crowd = hist.filter((x) => x.home).sort((a, b) => b.attendance - a.attendance)[0];
      const badges = hist.reduce((a, x) => a.concat(x.badges || []), []);
      h += k('Franchise vault · ' + esc(C.nameOf(C.me))) + row('💰', 'Best week', best, (x) => cashShort(x.net) + ' · ' + esc(x.r.season) + ' wk ' + x.r.week) + row('🩸', 'Worst week', worst, (x) => cashShort(x.net) + ' · ' + esc(x.r.season) + ' wk ' + x.r.week) +
        row('🏟', 'Biggest crowd', crowd, (x) => x.attendance.toLocaleString() + ' · ' + esc(x.r.season) + ' wk ' + x.r.week) + row('🎟', 'Sellouts', hist.filter((x) => x.sellout).length || null, (n) => n + ' sold-out game' + (n === 1 ? '' : 's')) +
        (badges.length ? row('🏅', 'Milestones', badges, (b) => b.map((x) => esc(x.name)).join(' · ')) : '');
    }
    return h;
  }

  // ---- frame: sub-tabs inside the app's Ledger / Hot Mic tab ----
  const TABS = [['home', 'Ledger'], ['episodes', 'Hot Mic'], ['create', 'Create'], ['board', 'Analysis'], ['legacy', 'Legacy']];
  function render() {
    if (!el) return;
    if (ui.tab === 'create' && C.shared && !C.producer) ui.tab = 'episodes';
    const body = ui.tab === 'home' ? C.home() : ui.tab === 'create' ? viewCreate() : ui.tab === 'episodes' ? viewEpisodes() : ui.tab === 'legacy' ? viewLegacy() : viewBoard();
    const moved = ui.shown !== ui.tab + ':' + (ui.open || '');
    ui.shown = ui.tab + ':' + (ui.open || '');
    el.innerHTML = '<div class="st-inline"><nav class="st-tabs" role="tablist" aria-label="Ledger and Hot Mic">' + TABS.filter(([k2]) => k2 !== 'create' || !C.shared || C.producer).map(([k2, t]) => '<button role="tab" aria-selected="' + (ui.tab === k2) + '" class="' + (ui.tab === k2 ? 'on' : '') + '" data-sa="tab" data-v="' + k2 + '">' + t + '</button>').join('') + '</nav>' + body + '</div>';
    const sc = el.closest('.panel');
    if (sc && moved && !ui.keepScroll) sc.scrollTop = 0;
    ui.keepScroll = false;
    schedulePoll();
  }
  function readDraft() {
    const n = el.querySelector('#st-notes'); if (n) ui.draft.notes = n.value;
  }
  function toast(msg) { ui.msg = msg; const m = el.querySelector('.st-msg'); if (m) m.textContent = msg; }
  function copy(text, btn) {
    const done = () => { if (btn) { const t = btn.textContent; btn.textContent = 'Copied'; setTimeout(() => (btn.textContent = t), 1400); } };
    try { navigator.clipboard.writeText(text).then(done, () => toast('Copy did not work here. Select the text and copy it by hand.')); } catch (e) { toast('Copy did not work here.'); }
  }
  const ACT = {
    tab(v) { stop(); readDraft(); ui.tab = v; ui.open = null; render(); },
    board(v) { ui.board = v; ui.keepScroll = true; render(); },
    play(v) { ui.tab = 'episodes'; ui.open = v; ui.prodMsg = ''; const ep = episodes().find((e) => e.id === v); render(); if (ep) play(ep, 0); },
    back() { stop(); ui.open = null; render(); },
    host(v) { readDraft(); const d = ui.draft.hosts, i = d.indexOf(v); if (i >= 0) { if (d.length > 1) d.splice(i, 1); } else if (d.length < 3) d.push(v); ui.keepScroll = true; render(); },
    kind(v) { readDraft(); const d = ui.draft.kinds, i = d.indexOf(v); if (i >= 0) { if (d.length > 1) d.splice(i, 1); } else d.push(v); ui.keepScroll = true; render(); },
    len(v) { readDraft(); ui.draft.length = v; ui.keepScroll = true; render(); },
    style(v) { readDraft(); ui.draft.style = v; ui.keepScroll = true; render(); },
    angle(v, b) { const d = ui.draft.picked, i = d.indexOf(v); if (b.checked && i < 0) d.push(v); if (!b.checked && i >= 0) d.splice(i, 1); },
    write() {
      readDraft(); stop();
      const ctx = nowCtx(), d = ui.draft;
      ui.angles = angles(ctx);
      ui.seed = (ui.seed || hashOf(C.league.leagueId || '', Date.now())) + 1;
      ui.ep = writeEpisode(ctx, Object.assign({}, d, { angles: ui.angles, seed: ui.seed }));
      ui.step = 4; ui.msg = 'Script written. Edit it, press play, then publish.'; render();
      const s = el.querySelector('#st-script'); if (s && s.scrollIntoView) s.scrollIntoView({ block: 'center' });
    },
    prompt(v, b) { readDraft(); const ctx = nowCtx(); copy(promptFor(ctx, ui.draft, angles(ctx)), b); toast('Prompt copied. Paste it into Claude, then paste the script it writes into the script box.'); },
    apply() {
      const t = el.querySelector('#st-script'); if (!t || !ui.ep) return;
      stop();
      const lines = parseScript(t.value, ui.ep, C.league.teams.map((x) => C.nameOf(x.rosterId)));
      if (!lines.length) return toast('The script is empty.');
      const total = lines.reduce((a, l) => a + words(l.t), 0);
      ui.ep = Object.assign({}, ui.ep, { lines, words: total, secs: Math.round(total / WPS) }); ui.msg = 'Edits applied.'; ui.keepScroll = true; render();
    },
    copyscript(v, b) { if (ui.ep) copy(scriptText(ui.ep), b); },
    copyep(v, b) { const ep = episodes().find((e) => e.id === v); if (ep) copy(scriptText(ep), b); },
    dl() {
      if (!ui.ep) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([ui.ep.title + '\n\n' + scriptText(ui.ep) + '\n'], { type: 'text/plain' }));
      a.download = ui.ep.title.replace(/[^\w]+/g, '-').toLowerCase() + '.txt'; document.body.appendChild(a); a.click(); a.remove();
    },
    jump(v) { if (!ui.ep) return; const i = ui.ep.lines.findIndex((l) => l.s === +v); stop(); player = { ep: ui.ep, i: Math.max(0, i), on: false, gen: 0 }; paint(); },
    toggle() {
      const ep = ui.tab === 'create' ? ui.ep : episodes().find((e) => e.id === ui.open);
      if (!ep) return;
      const same = player && (player.ep === ep || (ep.id && player.ep.id === ep.id));
      if (same && player.on) { stop(); paint(); return; }
      play(ep, same ? player.i : 0);
    },
    prev() { if (!player) return; const on = player.on; stop(); player.i = Math.max(0, player.i - 1); if (on) { player.on = true; speak(); } else paint(); },
    next() { if (!player) return; const on = player.on; stop(); player.i = Math.min(player.ep.lines.length - 1, player.i + 1); if (on) { player.on = true; speak(); } else paint(); },
    line(v) { if (!player) return; play(player.ep, +v); },
    mute(v, b) { ui.mute = b.checked; if (player && player.on) { stop(); player.on = true; speak(); } },
    publish(v, b) {
      if (!ui.ep) return;
      const t = el.querySelector('#st-title'), ep = Object.assign({}, ui.ep, { title: (t && t.value.trim()) || ui.ep.title });
      b.disabled = true;
      const vc = el.querySelector('#st-voice');
      Promise.resolve(C.publish(ep, !!(vc && vc.checked))).then(() => { ui.msg = ''; ui.ep = null; ui.step = 1; ui.tab = 'episodes'; ui.open = null; render(); }, (e) => { b.disabled = false; toast((e && e.message) || 'Publishing failed.'); });
    },
    elSave() { elRead(); ui.elMsg = Eleven.load().key ? 'Saved. Press play to hear the hosts.' : 'No key saved.'; elPaint(); },
    elLoad(v, b) {
      elRead();
      if (!Eleven.load().key) { ui.elMsg = 'Paste your API key first.'; return elPaint(); }
      b.disabled = true; ui.elMsg = 'Loading your voices…'; elMsg();
      Eleven.voices().then((l) => { ui.elMsg = l.length + ' voices loaded. Pick one for each host, then Save.'; elPaint(); },
        (e) => { ui.elMsg = 'Could not list your voices (' + Eleven.why(e) + '). The default voices still work.'; elPaint(); });
    },
    elTest(v, b) {
      elRead();
      if (!Eleven.load().key) { ui.elMsg = 'Paste your API key first.'; return elMsg(); }
      if (player && player.on) { stop(); paint(); }
      b.disabled = true; ui.elMsg = 'Asking ElevenLabs…'; elMsg();
      const H = HOSTS[v], t = v === 'rex' ? 'Rex Dalton here, and this is Hot Mic!' : v === 'penny' ? 'Penny Okafor on the money desk. Let\'s check the books.' : 'Dusty Brannigan. Back in my day, we tested microphones by yelling.';
      Eleven.clip(v, t).then((u) => { b.disabled = false; ui.elMsg = H.short + ' sounds like this.'; elMsg(); return Eleven.play(u); })
        .catch((e) => { b.disabled = false; ui.elMsg = Eleven.why(e); elMsg(); });
    },
    elForget() { Eleven.save({ key: '', model: 'eleven_flash_v2_5', voices: {} }); Eleven.list = null; ui.elMsg = 'Key removed from this browser.'; elPaint(); },
    pubAuto(v, b) {
      const ep = episodes().find((e) => e.id === ui.open);
      if (!ep) return;
      b.disabled = true; ui.prodMsg = '';
      Promise.resolve(C.publish(ep, v === 'voice')).then(() => {
        const mine = (C.published() || []).filter((e) => e.week === ep.week).sort((a, c) => (c.at || 0) - (a.at || 0))[0];
        stop(); ui.open = mine ? mine.id : null; render();
      }, (e) => { b.disabled = false; ui.prodMsg = (e && e.message) || 'Publishing failed.'; prodMsg(); });
    },
    voiceEp(v, b) {
      b.disabled = true; ui.prodMsg = '';
      Promise.resolve(C.act({ a: 'voice', id: ui.open })).then(() => { ui.keepScroll = true; render(); }, (e) => { b.disabled = false; ui.prodMsg = (e && e.message) || 'Voicing did not start.'; prodMsg(); });
    },
    lvSave(v, b) {
      const g = (id) => el.querySelector('#' + id), voices = {};
      Object.keys(HOSTS).forEach((h) => { const s2 = g('st-lv-' + h); if (s2) voices[h] = s2.value; });
      const budget = Math.round(+((g('st-lv-budget') || {}).value) || 0), m = g('st-lv-model');
      b.disabled = true;
      Promise.resolve(C.act({ a: 'settings', v: { voices, voiceModel: m ? m.value : undefined, voiceBudget: Math.max(0, Math.min(1000000, budget)) } }))
        .then(() => { ui.elMsg = 'Saved. New voices apply to the next episode you voice.'; elPaint(); }, (e) => { b.disabled = false; ui.elMsg = (e && e.message) || 'Could not save.'; elMsg(); });
    },
    lvLoad(v, b) {
      b.disabled = true; ui.elMsg = 'Loading the account\'s voices…'; elMsg();
      Promise.resolve(C.voiceList()).then((j) => { Eleven.list = (j.voices || []).map((x) => [x.id, x.name]); ui.elMsg = Eleven.list.length + ' voices loaded. Pick one for each host, then Save.'; elPaint(); },
        (e) => { b.disabled = false; ui.elMsg = (e && e.message) || 'Could not list the voices.'; elMsg(); });
    },
    lvTest(v, b) {
      const s2 = el.querySelector('#st-lv-' + v);
      if (player && player.on) { stop(); paint(); }
      b.disabled = true; ui.elMsg = 'Asking ElevenLabs…'; elMsg();
      Promise.resolve(C.voiceTest(v, s2 ? s2.value : '')).then((j) => {
        b.disabled = false; ui.elMsg = HOSTS[v].short + ' sounds like this.'; elMsg();
        Promise.resolve(C.refresh && C.refresh()).catch(() => {});
        return Eleven.play('data:audio/mpeg;base64,' + j.audio);
      }).catch((e) => { b.disabled = false; ui.elMsg = (e && e.message) || 'The test did not play.'; elMsg(); });
    },
    unpublish(v) { Promise.resolve(C.unpublish(v)).then(() => { stop(); ui.open = null; render(); }, (e) => toast((e && e.message) || 'Could not remove it.')); },
  };
  function elRead() {
    const g = (id) => el.querySelector('#' + id), c = Eleven.load(), key = g('st-el-key'), model = g('st-el-model'), voices = Object.assign({}, c.voices);
    Object.keys(HOSTS).forEach((h) => { const s = g('st-el-' + h); if (s && s.value) voices[h] = s.value; });
    Eleven.save({ key: key ? key.value.trim() : c.key, model: model && EL_MODELS[model.value] ? model.value : c.model, voices });
  }
  function prodMsg() { const m = el.querySelector('.st-prod-msg'); if (m) m.textContent = ui.prodMsg || ''; }
  function elMsg() { const m = el.querySelector('.st-el-msg'); if (m) m.textContent = ui.elMsg || ''; }
  function elPaint() { const d = el.querySelector('.st-el'); if (d) { ui.elOpen = true; d.outerHTML = elevenHTML(); } if (player) paint(); }
  function onClick(e) {
    const b = e.target.closest('[data-sa]');
    if (!b || b.disabled) return;
    if (b.dataset.sa === 'angle' || b.dataset.sa === 'mute') return; // checkboxes act on change
    ACT[b.dataset.sa](b.dataset.v, b);
  }
  function onChange(e) { const b = e.target.closest('[data-sa]'); if (b && (b.dataset.sa === 'angle' || b.dataset.sa === 'mute')) ACT[b.dataset.sa](b.dataset.v, b); }
  /** Show the studio inside the app's panel. The app calls this every time it draws the Ledger / Hot Mic tab.
      ctx: {mount (element), home() (the Ledger view's HTML), tab (go to this sub-tab), league, me, nameOf, colorOf,
      board(), news(), history(), recapWeek(), recapWeeks(), previewWeek(), published(), publish(ep), unpublish(id),
      loadHistory(), shared}. A remount onto the same element keeps whatever the owner is typing. */
  function mount(ctx) {
    if (!hasDOM || !ctx.mount) return;
    const same = C && C.league && ctx.league && C.league.leagueId === ctx.league.leagueId;
    C = ctx;
    if (!ui || !same) ui = { tab: 'home', board: 'week', step: 1, draft: { hosts: ['rex', 'penny'], kinds: ['recap', 'preview'], length: '1m', style: 'spicy', notes: '', picked: [] } };
    if (!same) ui.legacy = null;
    const data = C.recapWeeks().join(',') + ':' + C.news().length;
    if (ui.data !== data) { ui.data = data; ui.angles = null; ui.raceCache = null; }
    const go = ctx.tab && ctx.tab !== ui.tab;
    if (go) { readDraftSafe(); if (ctx.tab !== 'episodes') stop(); ui.tab = ctx.tab; ui.open = null; }
    if (el === ctx.mount) { if (go || ui.tab === 'home') render(); return; }
    el = ctx.mount;
    el.addEventListener('click', onClick); el.addEventListener('change', onChange);
    if (!mount.voices && Voice.ok()) { mount.voices = true; try { window.speechSynthesis.getVoices(); window.speechSynthesis.onvoiceschanged = () => { if (el && !(player && player.on)) paint(); }; } catch (e) { /* voices are optional */ } }
    render();
  }
  function readDraftSafe() { if (el && el.isConnected) readDraft(); }

  FT.Studio = { HOSTS, STYLES, LENGTHS, KINDS, mount, tab: () => (ui ? ui.tab : 'home'), stop,
    scoring, winProb, fixtures, race, games, angles, writeEpisode, parseScript, scriptText, promptFor, legacy, slideHTML };
  if (typeof module !== 'undefined' && module.exports) module.exports = FT;
})(typeof window !== 'undefined' ? window : globalThis);
