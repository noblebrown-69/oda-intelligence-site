/* node tests/boot.test.js — the page app must never hang on the "Loading…" splash.
   Runs the real engine.js + app.js + the page's inline recovery script (from front.php) in a
   tiny fake DOM (no dependencies), with member history shaped like the live data, and checks
   the 1.0.3 failure: a stale cached engine.js (no azToday) under a new app.js. Also checks the
   service worker only caches exact versioned 200 script responses. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const ENGINE = read('assets/engine.js'), APP = read('assets/app.js'), SW = read('assets/sw.js'), FRONT = read('includes/front.php');
const PROGRAM = JSON.parse(read('data/program.json'));
const VERSION = (read('oniko-fit.php').match(/define\('ONIKO_FIT_VERSION', '([^']+)'\)/) || [])[1];
const HIST_REV2 = JSON.parse(read('tests/fixtures/member-history-2026-11-25.json')).sessions;
const HIST_FIXED = JSON.parse(read('tests/fixtures/member-history-2026-11-25-fixed.json')).sessions;
let HIST = HIST_REV2;
const RECOVER = (FRONT.match(/<<<'JS'\n([\s\S]*?)\nJS;/) || [])[1];
const AFTER = (FRONT.match(/wp_add_inline_script\('oniko-fit', '([^']+)', 'after'\)/) || [])[1];
let pass = 0, fail = 0;
function ok(c, m) { if (c) pass++; else { fail++; console.log('FAIL', m); } }

/* ---- minimal DOM ---- */
class Node {
  constructor(tag) { this.tagName = tag; this.children = []; this.attrs = {}; this.className = ''; this._text = ''; this.listeners = {}; this.value = ''; this.checked = false; }
  appendChild(c) { this.children.push(c); return c; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  focus() {}
  get textContent() { return this.tagName === '#text' ? this._text : this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.children = []; if (this.tagName === '#text') this._text = String(v); else if (v !== '') this.children.push(text(String(v))); }
  set innerHTML(v) { this._html = v; this.content = { firstChild: new Node('svg') }; }
  querySelector(sel) { const cls = sel.replace(/^\./, ''); const walk = (n) => { for (const c of n.children) { if ((' ' + c.className + ' ').indexOf(' ' + cls + ' ') !== -1) return c; const r = walk(c); if (r) return r; } return null; }; return walk(this); }
  find(pred) { const walk = (n) => { for (const c of n.children) { if (pred(c)) return c; const r = walk(c); if (r) return r; } return null; }; return walk(this); }
}
function text(s) { const n = new Node('#text'); n._text = s; return n; }

function page(opts) {
  opts = opts || {};
  const app = new Node('div'); app.className = 'oniko';
  const boot = new Node('div'); boot.className = 'oniko-boot';
  const p = new Node('p'); p.textContent = 'Loading…'; boot.appendChild(p); app.appendChild(boot);
  const ss = Object.assign({}, opts.session || {});
  const calls = { reload: 0, unregister: 0, cacheDelete: [], fetch: [] };
  const regs = [{ active: { scriptURL: 'https://odaintelligence.com/?oniko_fit=sw' }, unregister() { calls.unregister++; return Promise.resolve(true); } }];
  const win = {
    ONIKO_CFG: { root: 'https://odaintelligence.com/wp-json/oniko-fit/v1/', nonce: 'n', today: opts.today || '2026-11-25', name: 'Member', sw: '', scope: '/oniko/', logout: '#', program: PROGRAM, version: VERSION },
    scrollY: 0, scrollTo() {}, console: { error() {}, log() {} },
    document: { getElementById: (id) => id === 'oniko-app' ? app : app.find((n) => n.attrs && n.attrs.id === id), createElement: (t) => new Node(t), createTextNode: text },
    location: { search: opts.search || '', protocol: 'https:', reload() { calls.reload++; } },
    navigator: { serviceWorker: { register: () => Promise.resolve(), getRegistrations: () => Promise.resolve(regs) } },
    caches: { keys: () => Promise.resolve(['oniko-fit-shell-1.0.3', 'other']), delete: (k) => { calls.cacheDelete.push(k); return Promise.resolve(true); } },
    localStorage: { _m: {}, getItem(k) { return k in this._m ? this._m[k] : null; }, setItem(k, v) { this._m[k] = String(v); } },
    sessionStorage: { getItem: (k) => (k in ss ? ss[k] : null), setItem: (k, v) => { ss[k] = String(v); }, removeItem: (k) => { delete ss[k]; } },
    fetch: (url, opt) => { calls.fetch.push(url); return opts.fetch ? opts.fetch(url, opt) : serve(url, opt); },
    setTimeout: (f, ms) => { if (ms < 1000) setTimeout(f, ms); return 0; },
    Promise, Date, Math, JSON, Intl, URL, Error, Object, Array, String, Number, isFinite, encodeURIComponent,
  };
  win.window = win; win.self = win;
  vm.createContext(win);
  return { win, app, calls, ss };
}
function serve(url) {
  const date = new URL(url).searchParams.get('date');
  const body = { date, today: '2026-11-25', session: HIST.find((s) => s.date === date) || null, history: HIST.filter((s) => s.date < date), prefs: { program: 'gym' } };
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
}
function run(pg, opts) {
  opts = opts || {};
  vm.runInContext(RECOVER, pg.win);
  if (opts.engine !== false) vm.runInContext(opts.engineSrc || ENGINE, pg.win);
  if (opts.engineMutate) opts.engineMutate(pg.win.OnikoEngine);
  if (opts.app !== false) { try { vm.runInContext(APP, pg.win); } catch (e) { pg.threw = e; } }
  vm.runInContext(AFTER, pg.win);
}
const settle = () => new Promise((r) => setTimeout(r, 30));
const stuck = (app) => app.textContent.trim() === 'Loading…';

(async function () {
  ok(!!RECOVER && !!AFTER, 'front.php inline recovery + after-guard found');
  ok(VERSION && /var VERSION = '([^']+)'/.exec(ENGINE)[1] === VERSION, 'engine.js VERSION equals ONIKO_FIT_VERSION (' + VERSION + ')');

  // 1. Live data shape: every day boots and renders (no hang, no exception).
  for (const d of ['2026-11-25', '2026-11-24', '2026-11-23', '2026-11-17', '2026-11-16', '2026-11-13']) {
    const pg = page({ search: d === '2026-11-25' ? '' : '?d=' + d });
    run(pg); await settle();
    ok(!pg.threw, d + ' app.js did not throw ' + (pg.threw && pg.threw.message));
    ok(pg.win.OnikoApp && pg.win.OnikoApp.booted, d + ' booted');
    ok(!stuck(pg.app), d + ' not stuck on Loading');
    ok(pg.app.textContent.indexOf('Hi Member') !== -1, d + ' shows the app');
    ok(pg.calls.reload === 0, d + ' no recovery reload');
    if (d === '2026-11-25') ok(pg.win.OnikoApp.state.workout === 'B', 'after 11/24 Gym A, today suggests Gym B (got ' + pg.win.OnikoApp.state.workout + ')');
    if (d === '2026-11-24') ok(pg.app.textContent.indexOf('Workout logged!') !== -1 && pg.app.textContent.indexOf('Gym A') !== -1, '11/24 shows logged Gym A');
    if (d === '2026-11-23') ok(pg.app.textContent.indexOf('Gym B') !== -1, '11/23 shows Gym B');
  }

  // 1b. Every exercise logged on a day shows as a card / in the summary, even when it belongs to the
  //     other workout letter (11/23 had bench + SLDL, 11/24 shoulder press + row). No side list.
  const NAMES = { v_squat: 'Hammer V-Squat', iso_bench: 'Hammer Iso-Lateral Bench Press', iso_shoulder: 'Hammer Iso-Lateral Shoulder Press', iso_row: 'Hammer Iso-Lateral Row', db_sldl: 'Dumbbell Straight-Leg Deadlift' };
  for (const [label, hist] of [['rev2', HIST_REV2], ['fixed', HIST_FIXED]]) {
    HIST = hist;
    for (const sess of hist) {
      const pg = page({ search: '?d=' + sess.date }); run(pg); await settle();
      const txt = pg.app.textContent;
      const exs = [...new Set(sess.sets.map((x) => x.ex))];
      ok(exs.every((ex) => txt.indexOf(NAMES[ex]) !== -1), label + ' ' + sess.date + ' summary shows every logged exercise (' + exs.join(', ') + ')');
      ok(txt.indexOf('Also logged today') === -1, label + ' ' + sess.date + ' no "Also logged today" list');
      // Edit view (log) too.
      pg.win.OnikoApp.state.view = 'log'; pg.win.OnikoApp.render();
      const t2 = pg.app.textContent;
      ok(exs.every((ex) => t2.indexOf(NAMES[ex]) !== -1) && t2.indexOf('Also logged today') === -1, label + ' ' + sess.date + ' edit view shows every exercise as a card');
    }
  }
  HIST = HIST_FIXED;
  {
    const pg = page(); run(pg); await settle();
    ok(pg.win.OnikoApp.state.workout === 'A', 'fixed: after Tue 11/24 Gym B, today suggests Gym A (got ' + pg.win.OnikoApp.state.workout + ')');
    let p2 = page({ search: '?d=2026-11-23' }); run(p2); await settle();
    ok(/Gym A/.test(p2.app.textContent) && /From Workout B/.test((p2.win.OnikoApp.state.view = 'log', p2.win.OnikoApp.render(), p2.app.textContent)), 'fixed: 11/23 is Gym A, SLDL card marked From Workout B');
  }
  HIST = HIST_REV2;

  // 1c. Extra exercises (ab/glute/calf chips, typed names, timed planks) never change A/B rotation.
  {
    ok(!!PROGRAM.extras && PROGRAM.extras.length >= 10 && PROGRAM.exercises.plank && PROGRAM.exercises.plank.kind === 'time', 'program ships a timed plank and a chip catalog');
    const withExtras = HIST_FIXED.concat([{
      id: 9, date: '2026-11-20', program: 'extra', workout: 'X', done: true, effort: {}, flags: {}, notes: '', revision: 1,
      sets: [{ id: 1, session_id: 9, date: '2026-11-20', program: 'extra', workout: 'X', ex: 'plank', set_no: 1, reps: 45, weight: 0, warm: false }]
    }]);
    HIST = withExtras;
    const pg = page(); run(pg); await settle();
    ok(pg.win.OnikoApp.state.workout === 'A', 'extras-only day in history does not change next workout (still A after 11/24 Gym B, got ' + pg.win.OnikoApp.state.workout + ')');
    ok(/Add an exercise/.test(pg.app.textContent) && /Hanging leg lifts/.test(pg.app.textContent) && /Planks/.test(pg.app.textContent) && /Hip thrusts/.test(pg.app.textContent), 'log view shows extras chips including her requested moves');
ok(/Hold \(seconds\)/.test(pg.app.textContent) && /Reps \+ weight/.test(pg.app.textContent) && !!pg.app.find((n) => n.tagName === 'input' && n.attrs && n.attrs['aria-label'] === 'New exercise name'), 'typed exercise field and reps vs time choice are present');

    // Open plank chip and log a timed set through POST /extra.
    const days = {};
    withExtras.forEach((sess) => { days[sess.date] = sess; });
    const customs = [];
    const posted = [];
    const pg2 = page({
      fetch: (url, opt) => {
        const u = String(url);
        const method = (opt && opt.method) || 'GET';
        if (method === 'GET') {
          const date = new URL(u, 'https://odaintelligence.com/').searchParams.get('date') || '2026-11-25';
          const body = { date, today: '2026-11-25', session: days[date] || null, history: withExtras.filter((s) => s.date < date), prefs: { program: 'gym', custom_ex: customs.slice() } };
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
        }
        const body = JSON.parse((opt && opt.body) || '{}');
        posted.push({ url: u, body });
        if (u.indexOf('extra') !== -1) {
          if (body.name && body.ex && String(body.ex).indexOf('c_') === 0 && !customs.some((c) => c.id === body.ex)) {
            customs.push({ id: body.ex, name: body.name, kind: body.kind || 'load' });
          }
          const date = body.date;
          if (!days[date]) days[date] = { id: 90, date, program: 'extra', workout: 'X', done: true, effort: {}, flags: {}, notes: '', revision: 1, sets: [] };
          const sess = days[date];
          const no = sess.sets.filter((x) => x.ex === body.ex).length + 1;
          sess.sets = sess.sets.concat([{ ex: body.ex, set_no: no, reps: body.secs || body.reps, weight: body.weight || 0, warm: !!body.warm, secs: body.secs, program: sess.program, workout: sess.workout, date }]);
          sess.revision = (sess.revision || 0) + 1;
          sess.done = sess.program === 'extra' || sess.done;
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, ex: body.ex, set_no: no, sets: sess.sets, session: { program: sess.program, workout: sess.workout, done: sess.done, revision: sess.revision }, custom_ex: customs.slice(), queued: true, revision: sess.revision }) });
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }) });
      }
    });
    function clickLogInExtra(exId) {
      const card = pg2.app.find((n) => n.tagName === 'article' && /\bextra\b/.test(n.className) && (n.id === 'ex-' + exId || (n.attrs && n.attrs.id === 'ex-' + exId)));
      const btns = [];
      const walk = (n) => { (n.children || []).forEach((c) => { if (c.tagName === 'button' && c.textContent === 'Log set') btns.push(c); walk(c); }); };
      if (card) walk(card);
      if (!btns.length) throw new Error('no Log set in extra card ' + exId + ', text=' + pg2.app.textContent.slice(-400));
      (btns[0].listeners.click || []).forEach((f) => f());
    }
    run(pg2); await settle();
    const plankBtn = pg2.app.find((n) => n.tagName === 'button' && n.textContent === 'Planks');
    ok(!!plankBtn, 'Planks chip is clickable');
    (plankBtn.listeners.click || []).forEach((f) => f());
    ok(/Seconds/.test(pg2.app.textContent) && /Hold/.test(pg2.app.textContent), 'plank card asks for seconds, not reps');
    const secs = pg2.win.document.getElementById('s-plank') || pg2.app.find((n) => n.tagName === 'input' && n.attrs && n.attrs['aria-label'] === 'Seconds');
    const w = pg2.app.find((n) => n.tagName === 'input' && n.attrs && (n.attrs['aria-label'] || '').indexOf('Weight') === 0);
    ok(!!secs && !!w, 'plank card has seconds and optional weight fields');
    secs.value = '40'; if (w) w.value = '';
    pg2.win.OnikoApp.state.busy = false;
    clickLogInExtra('plank');
    await settle();
    ok(posted.some((x) => String(x.url).indexOf('extra') !== -1 && x.body.ex === 'plank' && x.body.secs === 40 && x.body.kind === 'time'), 'POST extra sends plank as a timed set of 40 sec');
    ok(/40 sec/.test(pg2.app.textContent) && /Saved ✓ Planks, set 1: 40 sec/.test(pg2.app.textContent), 'logged plank shows 40 sec and a clear saved message');
    ok(pg2.win.OnikoApp.state.workout === 'A', 'logging an extra today does not change the suggested Gym letter');

    // Typed custom: "Hanging Knee Raises", reps + weight.
    pg2.win.OnikoApp.state.newKind = 'load';
    pg2.win.OnikoApp.render();
    const nameIn = pg2.win.document.getElementById('oniko-new-ex') || pg2.app.find((n) => n.tagName === 'input' && (n.id === 'oniko-new-ex' || (n.attrs && n.attrs['aria-label'] === 'New exercise name')));
    ok(!!nameIn, 'new-exercise field is in the document');
    nameIn.value = 'Hanging Knee Raises';
    const addBtn = pg2.app.find((n) => n.tagName === 'button' && n.textContent === 'Add');
    (addBtn.listeners.click || []).forEach((f) => f());
    ok(/Hanging Knee Raises/.test(pg2.app.textContent) && /Free sets/.test(pg2.app.textContent), 'typed exercise opens a reps + weight card');
    const rIn = pg2.win.document.getElementById('r-c_hanging_knee_raises');
    const w2 = pg2.win.document.getElementById('w-c_hanging_knee_raises');
    ok(!!rIn && !!w2, 'typed card has reps and weight fields');
    rIn.value = '12'; w2.value = '0';
    pg2.win.OnikoApp.state.busy = false;
    clickLogInExtra('c_hanging_knee_raises');
    await settle();
    const typed = posted.filter((x) => x.url.indexOf('extra') !== -1 && x.body.name === 'Hanging Knee Raises').pop();
    ok(typed && typed.body.ex.indexOf('c_') === 0 && typed.body.reps === 12 && typed.body.kind === 'load', 'typed exercise POSTs a c_ id with reps, not secs');
    ok(customs.some((c) => c.id === typed.body.ex && c.name === 'Hanging Knee Raises'), 'typed exercise is remembered on the server list');
    ok(/Hanging Knee Raises/.test(pg2.app.textContent), 'typed name becomes a chip');

    // History: opening the extras-only day shows the plank, not a Gym workout summary.
    const pg3 = page({ search: '?d=2026-11-20', fetch: pg2.win.fetch });
    // Reuse HIST
    run(pg3); await settle();
    ok(pg3.win.OnikoApp.state.view === 'log', 'extras-only day does not open as a finished Gym workout');
    ok(/Planks/.test(pg3.app.textContent) && /45 sec/.test(pg3.app.textContent), 'extras-only day shows the logged plank');
    ok(pg3.app.textContent.indexOf('Workout logged!') === -1, 'extras-only day is not titled "Workout logged!"');
    HIST = HIST_REV2;
  }

  // 2. The 1.0.3 bug: stale cached engine (1.0.0 had no azToday and no VERSION) under new app.js.
  const stale = (E) => { delete E.azToday; delete E.VERSION; };
  let pg = page(); run(pg, { engineMutate: stale }); await settle();
  ok(!pg.threw, 'stale engine: app.js does not throw (' + (pg.threw && pg.threw.message) + ')');
  ok(pg.calls.reload >= 1, 'stale engine: first time reloads after cleanup');
  ok(pg.calls.unregister === 1, 'stale engine: Oniko Fit service worker unregistered');
  ok(pg.calls.cacheDelete.join() === 'oniko-fit-shell-1.0.3', 'stale engine: only Oniko Fit caches deleted (' + pg.calls.cacheDelete.join() + ')');
  pg = page({ session: { oniko_fit_recover: '1' } }); run(pg, { engineMutate: stale }); await settle();
  ok(pg.calls.reload === 0, 'stale engine, already retried: no reload loop');
  ok(!stuck(pg.app) && /could not start/.test(pg.app.textContent), 'stale engine, already retried: shows a message, not Loading (' + pg.app.textContent.slice(0, 80) + ')');
  ok(!!pg.app.find((n) => n.tagName === 'button' && n.textContent === 'Reload'), 'stale engine: Reload button');
  // Older engine that has azToday but is another release (silently wrong progression rules before).
  pg = page(); run(pg, { engineMutate: (E) => { E.VERSION = '1.0.3'; } }); await settle();
  ok(pg.calls.reload === 1 && !pg.win.OnikoApp, 'engine from another release is refused and recovered');

  // 3. Scripts never arrived (blocked, offline, bot-check page served instead of JS).
  pg = page(); run(pg, { engine: false, app: false }); await settle();
  ok(pg.calls.reload === 1, 'no scripts: after-guard triggers recovery');
  pg = page({ session: { oniko_fit_recover: '1' } }); run(pg, { engine: false }); await settle();
  ok(/engine\.js did not load|could not start/.test(pg.app.textContent) && !stuck(pg.app), 'no engine: message shown');

  // 4. Successful boot clears the one-shot recovery flag.
  pg = page({ session: { oniko_fit_recover: '1' } }); run(pg); await settle();
  ok(pg.win.OnikoApp.booted && !('oniko_fit_recover' in pg.ss), 'good boot clears recovery flag');

  // 5. REST failures show a message, not Loading.
  pg = page({ fetch: () => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ message: 'Server error' }) }) });
  run(pg); await settle();
  ok(/Server error/.test(pg.app.textContent) && !/Loading/.test(pg.app.textContent), 'REST 500: message shown');
  pg = page({ fetch: () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(null) }) });
  run(pg); await settle();
  ok(/empty reply/.test(pg.app.textContent), 'REST null body: message shown');
  // Session naming a workout the program does not have: falls back instead of crashing render.
  pg = page({ fetch: () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ date: '2026-11-25', session: { id: 9, date: '2026-11-25', program: 'gym', workout: 'Z', done: false, effort: [], sets: [] }, history: HIST, prefs: {} }) }) });
  run(pg); await settle();
  ok(pg.win.OnikoApp.state.workout === 'A' && /Hi Member/.test(pg.app.textContent), 'unknown workout letter falls back to A');

  // 6. Service worker: versioned, exact-match, HTTP-cache-bypassing, 200-only shell.
  const put = [], matchOpts = [], fetched = [];
  let handlers = {};
  const swEnv = {
    location: { href: 'https://odaintelligence.com/?oniko_fit=sw', origin: 'https://odaintelligence.com' },
    addEventListener: (t, f) => { handlers[t] = f; }, skipWaiting() {}, clients: { claim: () => Promise.resolve() },
    caches: {
      open: () => Promise.resolve({ put: (k, r) => { put.push(typeof k === 'string' ? k : k.url); return Promise.resolve(); } }),
      keys: () => Promise.resolve([]), delete: () => Promise.resolve(true),
      match: (req, o) => { matchOpts.push(o); return Promise.resolve(undefined); },
    },
    Request: function (u, o) { this.url = new URL(u, 'https://odaintelligence.com/').href; this.cache = o && o.cache; },
    fetch: (req) => {
      fetched.push(req);
      const u = req.url || req;
      const isJs = /\.js(\?|$)/.test(u);
      const status = /engine\.js/.test(u) ? 202 : 200; // bot-check page for engine.js
      const ct = status === 202 ? 'text/html' : (isJs ? 'application/javascript' : /\.css/.test(u) ? 'text/css' : 'image/png');
      return Promise.resolve({ status, type: 'basic', ok: true, headers: { get: () => ct }, clone() { return this; } });
    },
    URL, Promise,
  };
  swEnv.self = swEnv;
  vm.createContext(swEnv);
  vm.runInContext(SW.replace(/__ONIKO_VERSION__/g, VERSION).replace(/__ONIKO_ASSETS__/g, '/wp-content/plugins/oniko-fit/assets/'), swEnv);
  let waited; handlers.install({ waitUntil: (p) => { waited = p; } }); await waited;
  ok(fetched.length === 6 && fetched.every((r) => r.cache === 'reload'), 'install fetches shell past the HTTP cache (cache: reload)');
  ok(put.indexOf('/wp-content/plugins/oniko-fit/assets/app.js?ver=' + VERSION) !== -1, 'app.js cached under its versioned URL');
  ok(!put.some((u) => /engine\.js/.test(u)), '202 bot-check page for engine.js is not cached');
  ok(!put.some((u) => /\/(app|engine)\.js$/.test(u)), 'no unversioned script keys');
  let resp; handlers.fetch({ request: { method: 'GET', url: 'https://odaintelligence.com/wp-content/plugins/oniko-fit/assets/app.js?ver=' + VERSION }, respondWith: (p) => { resp = p; } });
  await resp;
  ok(matchOpts.length === 1 && !(matchOpts[0] && matchOpts[0].ignoreSearch), 'asset lookups match the exact URL (no ignoreSearch)');

  console.log(pass + '/' + (pass + fail) + ' boot checks passed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL crashed', e && e.stack); process.exit(1); });
