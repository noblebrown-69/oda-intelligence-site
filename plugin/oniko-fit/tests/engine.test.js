/* node tests/engine.test.js  — progression engine + content data checks */
'use strict';
var E = require('../assets/engine.js');
var P = require('../data/program.json');
var pass = 0, fail = 0;
function ok(c, m) { if (c) pass++; else { fail++; console.log('FAIL', m); } }
function eq(a, b, m) { ok(JSON.stringify(a) === JSON.stringify(b), m + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')'); }
function S(ex, list, warm) { return list.map(function (x, i) { return { ex: ex, set_no: i + 1, reps: x[0], weight: x[1], warm: !!(warm && warm[i]) }; }); }
function sess(date, sets, effort, extra) { var h = { date: date, program: 'home', workout: 'A', done: true, sets: sets, effort: effort || {} }; for (var k in extra || {}) h[k] = extra[k]; return h; }
var home = { sets: 3, min: 8, max: 12, scheme: 'double' };
var hinge = { sets: 2, min: 10, max: 12, scheme: 'double' };
var gym = { sets: 5, min: 5, max: 5, scheme: '5x5' };
var G = P.exercises.goblet_squat, V = P.exercises.v_squat, PU = P.exercises.pushup, RDL = P.exercises.db_rdl;
var ctx = { phase: { deload: false, comeback: 1 }, levels: P.pushup_levels };

// --- helpers
eq(E.nextLoad('db', 10), 12, 'db ladder 10->12');
eq(E.nextLoad('db', 15), 17.5, 'db ladder 15->17.5');
eq(E.nextLoad(5, 20), 25, 'plate +5');
eq(E.dropLoad(5, 100, 0.10), 90, 'plate drop 10%');
eq(E.dropLoad(5, 20, 0.10), 15, 'plate drop always moves down');
eq(E.dropLoad('db', 15, 0.10), 12, 'db drop one step');
eq(E.volume(S('x', [[10, 10], [10, 10], [5, 5]], [0, 0, 1])), 200, 'volume excludes warm-ups');
eq(E.topSet(S('x', [[12, 5], [8, 15]], [1, 0])), { weight: 15, reps: 8 }, 'top set');
eq(E.topSet(S('x', [[12, 50], [8, 15]], [1, 0])).weight, 15, 'warm-up never top set');
eq(E.daysBetween('2026-11-01', '2026-11-08'), 7, 'daysBetween');

// --- suggest A/B
eq(E.suggestWorkout([], 'home'), 'A', 'first suggest A');
eq(E.suggestWorkout([sess('2026-11-02', [], {}, { workout: 'A' })], 'home'), 'B', 'after A -> B');
eq(E.suggestWorkout([sess('2026-11-02', [], {}, { workout: 'A' }), sess('2026-11-04', [], {}, { workout: 'B' })], 'home'), 'A', 'after B -> A');
eq(E.suggestWorkout([sess('2026-11-02', [], {}, { workout: 'A', program: 'gym' })], 'home'), 'A', 'per program');

// --- home double progression
var r = E.recommend(G, home, [], ctx);
ok(r.estimate && /Guess/.test(r.text), 'no history -> labelled guess');
r = E.recommend(G, home, E.exHistory([sess('2026-11-02', S('goblet_squat', [[12, 15], [12, 15], [12, 15]]))], 'goblet_squat'), ctx);
ok(r.ready && r.weight === 17.5 && r.reps === 8, 'all at ceiling -> next db, back to 8');
eq(r.micro.length, 4, 'micro-steps offered before next db');
ok(/3 seconds/.test(r.micro[1]) && /4 sets/.test(r.micro[0]), 'micro-step order');
r = E.recommend(G, home, E.exHistory([sess('2026-11-02', S('goblet_squat', [[10, 15], [9, 15], [9, 15]]))], 'goblet_squat'), ctx);
ok(!r.ready && r.weight === 15 && r.reps === 10, 'inside range -> same load +1 rep from lowest');
r = E.recommend(G, home, E.exHistory([sess('2026-11-02', S('goblet_squat', [[12, 15], [12, 15], [11, 15]]), { goblet_squat: 'Easy' })], 'goblet_squat'), ctx);
ok(r.ready && r.weight === 17.5, 'Easy + one short of ceiling -> bump faster');
r = E.recommend(G, home, E.exHistory([sess('2026-11-02', S('goblet_squat', [[9, 15], [8, 15], [8, 15]]), { goblet_squat: 'Easy' })], 'goblet_squat'), ctx);
ok(r.reps === 10, 'Easy -> +2 reps target');
r = E.recommend(G, home, E.exHistory([sess('2026-11-02', S('goblet_squat', [[12, 15], [12, 15], [12, 15]]), { goblet_squat: 'Grind' })], 'goblet_squat'), ctx);
ok(r.ready, 'Grind at ceiling still ready (all reps hit)');
r = E.recommend(G, home, E.exHistory([sess('2026-11-02', S('goblet_squat', [[10, 15], [9, 15], [9, 15]]), { goblet_squat: 'Grind' })], 'goblet_squat'), ctx);
ok(r.hold && r.weight === 15 && r.reps === 9, 'Grind -> hold');
var missH = [sess('2026-11-02', S('goblet_squat', [[9, 15], [7, 15], [6, 15]])), sess('2026-11-04', S('goblet_squat', [[8, 15], [7, 15], [7, 15]]))];
r = E.recommend(G, home, E.exHistory(missH, 'goblet_squat'), ctx);
ok(r.drop && r.weight === 12, 'miss rule 2 sessions -> drop one step');
r = E.recommend(G, home, E.exHistory(missH.slice(1), 'goblet_squat'), ctx);
ok(!r.drop, 'one miss session -> no drop');
r = E.recommend(G, home, E.exHistory([sess('2026-11-02', S('goblet_squat', [[12, 5], [12, 15], [12, 15], [12, 15]], [1, 0, 0, 0]))], 'goblet_squat'), ctx);
ok(r.ready && r.weight === 17.5, 'warm-up ignored for top set and progression');
r = E.recommend(RDL, hinge, E.exHistory([sess('2026-11-02', S('db_rdl', [[12, 15], [12, 15]]))], 'db_rdl'), ctx);
ok(r.ready && r.reps === 10, 'hinge restarts at 10');

// --- push-up levels
r = E.recommend(PU, home, E.exHistory([sess('2026-11-02', S('pushup', [[12, 1], [12, 1], [12, 1]]))], 'pushup'), ctx);
ok(r.ready && r.weight === 2 && r.reps === 8 && /Stairs/.test(r.text), 'push-up ceiling -> lower incline');
r = E.recommend(PU, home, E.exHistory([sess('2026-11-02', S('pushup', [[12, 4], [12, 4], [12, 4]]))], 'pushup'), ctx);
ok(r.ready && r.weight === 4 && r.sets === 4, 'floor at 12 -> add set');
r = E.recommend(PU, home, E.exHistory([sess('2026-11-02', S('pushup', [[9, 2], [10, 2], [9, 2]]))], 'pushup'), ctx);
ok(r.weight === 2 && r.reps === 10, 'push-up chase reps');

// --- gym 5x5
var five = function (w, reps) { return S('v_squat', (reps || [5, 5, 5, 5, 5]).map(function (x) { return [x, w]; })); };
r = E.recommend(V, gym, E.exHistory([sess('2026-11-02', five(20))], 'v_squat'), ctx);
ok(r.ready && r.weight === 25 && r.reps === 5, 'gym all 25 clean -> +5');
r = E.recommend(V, gym, E.exHistory([sess('2026-11-02', five(20, [5, 5, 5, 4, 3]))], 'v_squat'), ctx);
ok(r.hold && r.weight === 20, 'gym miss once -> hold');
r = E.recommend(V, gym, E.exHistory([sess('2026-11-02', five(100, [5, 5, 4, 4, 3])), sess('2026-11-04', five(100, [5, 5, 4, 3, 3])), sess('2026-11-06', five(100, [5, 4, 4, 3, 3]))], 'v_squat'), ctx);
ok(r.drop && r.weight === 90, 'gym fail 3 in a row -> -10%');
r = E.recommend(V, gym, E.exHistory([sess('2026-11-02', five(100, [5, 5, 4, 4, 3])), sess('2026-11-04', five(100)), sess('2026-11-06', five(100, [5, 4, 4, 3, 3]))], 'v_squat'), ctx);
ok(r.hold, 'gym fails not consecutive -> hold');
r = E.recommend(P.exercises.db_sldl, { sets: 1, min: 5, max: 5, scheme: '5x5' }, E.exHistory([sess('2026-11-02', S('db_sldl', [[5, 15]]))], 'db_sldl'), ctx);
ok(r.ready && r.weight === 17.5, 'gym DB hinge uses db ladder');

// --- phase: deload + comeback
var hist = [sess('2026-09-01', five(20)), sess('2026-10-06', five(20))];
var ph = E.phase(hist, '2026-10-08');
ok(ph.deload && ph.week === 6, 'week 6 deload');
r = E.recommend(V, gym, E.exHistory(hist, 'v_squat'), { phase: ph, levels: [] });
ok(r.weight === 15 && r.sets === 2 && !r.ready, 'deload cuts load and sets');
ph = E.phase([sess('2026-10-01', five(100))], '2026-10-12');
ok(ph.comeback === 0.9, 'missed week -> 90%');
r = E.recommend(V, gym, E.exHistory([sess('2026-10-01', five(100))], 'v_squat'), { phase: ph, levels: [] });
eq(r.weight, 90, 'comeback 90% load');
ph = E.phase([sess('2026-10-01', five(100))], '2026-10-20');
ok(ph.comeback === 0.8, '2 weeks off -> 80%');
ph = E.phase([sess('2026-11-02', five(100), {}, { flags: { joint_pain: true } })], '2026-11-04');
ok(ph.deload, 'joint pain -> deload');
ph = E.phase([1, 3, 5].map(function (d) { return sess('2026-11-0' + d, five(100), {}, { flags: { low_energy: true } }); }), '2026-11-09');
ok(ph.deload, 'low energy streak -> deload');
var gp = { v_squat: gym };
ok(E.twoFailsInRow([sess('2026-11-02', five(100, [5, 5, 4, 4, 4]), {}, { program: 'gym' }), sess('2026-11-04', five(100, [5, 4, 4, 4, 4]), {}, { program: 'gym' })], 'gym', '2026-11-06', gp), 'two failed lifts in a row');
ok(!E.twoFailsInRow([sess('2026-11-02', five(100), {}, { program: 'gym' }), sess('2026-11-04', five(100, [5, 4, 4, 4, 4]), {}, { program: 'gym' })], 'gym', '2026-11-06', gp), 'one fail is not two');

// --- compare
var c = E.compare(S('a', [[5, 25]]), S('a', [[5, 20]]));
ok(c.dir === 1 && /Heavier/.test(c.text), 'heavier callout');
c = E.compare(S('a', [[4, 20]]), S('a', [[5, 20]]));
ok(c.dir === -1 && /Fewer reps/.test(c.text) && /fine/.test(c.text), 'regression callout, gentle');
c = E.compare(S('a', [[5, 20], [5, 20]]), S('a', [[5, 20]]));
ok(c.dir === 1 && /more total work/i.test(c.text), 'volume up');
c = E.compare(S('a', [[5, 20], [10, 50]], [0, 1]), S('a', [[5, 20]]));
ok(c.dir === 0 && /Matched/.test(c.text), 'warm-ups excluded from compare');
ok(/first time/.test(E.lastTimeLine([], G)), 'last time empty');
ok(/12 @ 15/.test(E.lastTimeLine(E.exHistory([sess('2026-11-02', S('goblet_squat', [[12, 15]]))], 'goblet_squat'), G)), 'last time line');

// --- content data
Object.keys(P.programs).forEach(function (pk) {
  ['A', 'B'].forEach(function (w) {
    var list = P.programs[pk].workouts[w];
    ok(list && list.length >= 3, pk + w + ' has exercises');
    list.forEach(function (it) {
      var d = P.exercises[it.ex];
      ok(!!d, pk + w + ' ' + it.ex + ' defined');
      if (!d) return;
      ok(d.setup && d.steps.length >= 2 && d.feel && d.mistakes.length >= 2 && d.safety && d.start_guess, it.ex + ' card complete');
      ok('media_url' in d && 'video_url' in d, it.ex + ' media slots');
      ok(it.sets > 0 && it.min <= it.max, it.ex + ' plan sane');
    });
  });
});
eq(P.programs.gym.workouts.A.map(function (x) { return x.sets + 'x' + x.max; }), ['5x5', '5x5', '5x5'], 'gym A 5x5');
eq(P.programs.gym.workouts.B[2].sets + 'x' + P.programs.gym.workouts.B[2].max, '1x5', 'gym hinge 1x5');
eq(P.programs.gym.workouts.B[2].learn.max, 8, 'gym hinge learn 1x8');
eq(P.programs.home.workouts.B[2].sets + 'x' + P.programs.home.workouts.B[2].min + '-' + P.programs.home.workouts.B[2].max, '2x10-12', 'home hinge 2x10-12');
ok(P.programs.home.workouts.A.slice(0, 3).every(function (x) { return x.sets === 3 && x.min === 8 && x.max === 12; }), 'home 3x8-12');
eq(P.pushup_levels.length, 4, 'push-up ladder');

// --- Bill review (2026-11-04)
var IB = P.exercises.iso_bench, IS = P.exercises.iso_shoulder, IR = P.exercises.iso_row, SL = P.exercises.db_sldl;
eq([IB.step, IS.step, V.step, IR.step], [2.5, 2.5, 5, 5], 'press steps 2.5/side, squat+row 5/side');
var fiveX = function (ex, w, n) { return S(ex, (n || [5, 5, 5, 5, 5]).map(function (x) { return [x, w]; })); };
r = E.recommend(IB, gym, E.exHistory([sess('2026-11-02', fiveX('iso_bench', 10))], 'iso_bench'), ctx);
ok(r.ready && r.weight === 12.5 && /2\.5 lb plates/.test(r.text) && /5 lb per side/.test(r.text), 'bench +2.5 with plate note and 5 fallback');
r = E.recommend(IS, gym, E.exHistory([sess('2026-11-02', fiveX('iso_shoulder', 5))], 'iso_shoulder'), ctx);
ok(r.ready && r.weight === 7.5, 'shoulder press +2.5');
r = E.recommend(IR, gym, E.exHistory([sess('2026-11-02', fiveX('iso_row', 20))], 'iso_row'), ctx);
ok(r.ready && r.weight === 25 && !/plates/.test(r.text), 'row stays +5, no note');
var g1 = { sets: 1, min: 5, max: 5, scheme: '5x5' };
r = E.recommend(SL, g1, E.exHistory([sess('2026-11-02', S('db_sldl', [[5, 17.5]]))], 'db_sldl'), ctx);
ok(r.ready && r.weight === 20, 'sldl 17.5->20 ok (<=20%)');
r = E.recommend(SL, g1, E.exHistory([sess('2026-11-02', S('db_sldl', [[5, 20]]))], 'db_sldl'), ctx);
ok(r.hold && !r.ready && r.weight === 20 && /set of 2/.test(r.text), 'sldl 20->25 is >20%: hold, add a set of 2');
r = E.recommend(SL, g1, E.exHistory([sess('2026-11-02', S('db_sldl', [[5, 20], [2, 20]]))], 'db_sldl'), ctx);
ok(r.ready && r.weight === 25, 'after extra set of 2 -> jump earned, extra set not a miss');
r = E.recommend(SL, g1, E.exHistory([sess('2026-11-02', S('db_sldl', [[5, 25]]))], 'db_sldl'), ctx);
ok(r.ready && r.weight === 30, '25->30 is 20%: ok');
ok(/weaker side first/.test(P.exercises.db_row.setup) && /Log the reps from your weaker side/.test(P.exercises.db_row.setup), 'db_row weaker side');
ok(P.exercises.db_row.steps.some(function (x) { return /same reps and the same weight/.test(x); }), 'db_row other side same reps+weight');
ok(/against a wall/.test(G.alternatives[0].cue) && /plop/.test(G.alternatives[0].cue), 'chair box squat wall cue');
var BAND = /nicks or tears.*hinge side of a closed door.*snap path/;
ok(BAND.test(G.alternatives[1].cue), 'band squat safety');
ok(BAND.test(P.exercises.db_row.alternatives[0].cue) && /door anchor at about chest height/.test(P.exercises.db_row.alternatives[0].cue), 'band row safety + anchor height');
ok(BAND.test(P.exercises.db_ohp.alternatives[0].cue), 'band press safety');
ok(BAND.test(P.exercises.band_pull_apart.safety), 'pull-apart safety');
ok(P.exercises.glute_bridge.steps.join(' ').match(/ribs down/i), 'glute bridge ribs down');
r = E.recommend(PU, home, E.exHistory([sess('2026-11-02', S('pushup', [[12, 1], [12, 1], [11, 1]]), { pushup: 'Easy' })], 'pushup'), ctx);
ok(!r.ready && r.weight === 1 && r.reps === 12, 'push-up Easy + 11 does not change level; target capped at 12');
r = E.recommend(G, home, E.exHistory([sess('2026-11-02', S('goblet_squat', [[8, 15], [8, 15], [8, 15]]), { goblet_squat: 'Easy' })], 'goblet_squat'), ctx);
ok(!r.ready && r.weight === 15 && r.reps === 10, 'Easy at bottom (8) adds reps, not load');
r = E.recommend(G, home, E.exHistory([sess('2026-11-02', S('goblet_squat', [[11, 15], [11, 15], [10, 15]]), { goblet_squat: 'Easy' })], 'goblet_squat'), ctx);
ok(!r.ready && r.weight === 15 && r.reps === 12, 'Easy +2 reps capped at 12');

// --- Arizona day (America/Phoenix, UTC-7, no DST)
eq(E.azToday(new Date('2026-11-24T03:30:00Z')), '2026-11-23', '8:30 PM AZ session stays on the same day (not UTC 11/24)');
eq(E.azToday(new Date('2026-11-24T03:23:12Z')), '2026-11-23', 'oniko-5 completed 8:23 PM AZ is 11/23');
eq(E.azToday(new Date('2026-11-24T06:59:59Z')), '2026-11-23', '11:59:59 PM AZ still same day');
eq(E.azToday(new Date('2026-11-24T07:00:00Z')), '2026-11-24', 'midnight AZ rolls over');
eq(E.azToday(new Date('2026-11-24T21:40:15Z')), '2026-11-24', '2:40 PM AZ afternoon');
eq(E.azToday(new Date('2026-07-01T03:30:00Z')), '2026-06-30', 'no DST: 8:30 PM AZ in summer stays same day');
eq(E.azToday(Date.parse('2027-01-01T06:30:00Z')), '2026-12-31', 'year boundary, numeric input');


// --- extras: rotation, phase, chips, timed sets, outbox shape
var Pfull = P;
ok(Array.isArray(Pfull.extras) && Pfull.extras.length >= 10, 'program.json has an extras catalog');
ok(Pfull.extras.every(function (x) { return Pfull.exercises[x.ex || x]; }), 'every extras chip has an exercise definition');
eq(E.isMainProgram('gym') && E.isMainProgram('home') && !E.isMainProgram('extra') && !E.isMainProgram(''), true, 'isMainProgram only gym/home');
ok(E.isExtraEx(Pfull, 'plank') && E.isExtraEx(Pfull, 'calf_raise') && E.isExtraEx(Pfull, 'c_my_move'), 'catalog and typed ids count as extras');
ok(E.isExtraEx(Pfull, 'glute_bridge'), 'glute_bridge is on the extras chip list (also a home move)');
ok(!E.isExtraEx(Pfull, 'iso_bench') && !E.isExtraEx(Pfull, 'v_squat'), 'main lifts are not extras');
var histAB = [
  { date: '2026-11-17', program: 'gym', workout: 'A', done: true, sets: S('iso_bench', [[5, 40]]) },
  { date: '2026-11-20', program: 'extra', workout: 'X', done: true, sets: [{ ex: 'plank', set_no: 1, reps: 45, weight: 0, warm: false, secs: 45 }] },
  { date: '2026-11-24', program: 'gym', workout: 'B', done: true, sets: S('iso_shoulder', [[5, 42.5]]) }
];
eq(E.suggestWorkout(histAB, 'gym'), 'A', 'extras-only day does not change A/B rotation (last main was B)');
eq(E.suggestWorkout(histAB.slice(0, 2), 'gym'), 'B', 'after Gym A, an extras-only day, next is still B');
var ph = E.phase(histAB, '2026-12-01');
eq(ph.comeback, 1, 'phase gap uses last MAIN day (11/24), not an extras-only day');
var ph2 = E.phase([
  { date: '2026-11-10', program: 'gym', workout: 'A', done: true, sets: [] },
  { date: '2026-11-24', program: 'extra', workout: 'X', done: true, sets: [{ ex: 'plank', reps: 30, weight: 0, warm: false }] }
], '2026-11-25');
ok(ph2.comeback === 0.9 || ph2.comeback === 0.8, 'extras-only yesterday does not hide a real break (comeback=' + ph2.comeback + ')');
var plank = E.resolveExtra(Pfull, 'Planks', []);
eq(plank.ex, 'plank', 'typing "Planks" matches the catalog');
eq(plank.kind, 'time', 'plank is a timed move');
eq(plank.existing, true, 'catalog match is not a new custom');
var typed = E.resolveExtra(Pfull, '  Hanging  Knee  Raises ', []);
ok(typed.custom && !typed.existing && typed.ex.indexOf('c_') === 0, 'unknown name becomes a custom id ' + typed.ex);
eq(typed.name, 'Hanging Knee Raises', 'typed name is trimmed');
eq(E.resolveExtra(Pfull, 'hanging knee raises', [{ id: typed.ex, name: 'Hanging Knee Raises', kind: 'load' }]).ex, typed.ex, 'same typed name reuses the remembered chip');
eq(E.customId('Hanging Knee Raises'), 'c_hanging_knee_raises', 'custom id slug');
var tsets = [{ ex: 'plank', set_no: 1, reps: 45, secs: 45, weight: 0, warm: false }, { ex: 'plank', set_no: 2, reps: 30, secs: 30, weight: 0, warm: false }];
eq(E.volume(tsets, 'time'), 75, 'timed volume is total seconds');
eq(E.setLine(Pfull.exercises.plank, tsets[0]), '45 sec', 'timed set line');
eq(E.setLine(Pfull.exercises.calf_raise, { reps: 12, weight: 40, warm: false }), '12 @ 40 lb', 'loaded extra set line');
var pay = E.setPayload({ ex: 'plank', set_no: 1, reps: 45, secs: 45, weight: 0, warm: false, program: 'extra', workout: 'X' }, Pfull.exercises.plank);
eq(pay.secs, 45, 'outbox timed set includes secs');
eq(pay.kind, 'time', 'outbox timed set includes kind');
eq(pay.reps, 45, 'outbox timed set still has reps (= seconds) for older pullers');
eq(pay.logged_under, 'extra X', 'outbox logged_under from program + workout');
var cmpT = E.compare(tsets, [{ reps: 20, secs: 20, weight: 0, warm: false }], 'time');
ok(cmpT && cmpT.dir > 0 && /Longer hold/.test(cmpT.text), 'timed compare talks about longer holds');
eq(E.lastTimeLine([{ date: '2026-11-24', sets: tsets, effort: 'Good' }], Pfull.exercises.plank).indexOf('45 sec') !== -1, true, 'last time line for a plank uses seconds');

console.log('engine tests: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
