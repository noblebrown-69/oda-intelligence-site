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
/* 1.0.7 UI checks: drafts survive re-renders, saved fields reset, 409 reloads the day,
   and a failed save reloads the day and says whether the set was saved. Uses the Dec 16 history. */
const ALL = JSON.parse(read('tests/fixtures/member-history-2026-12-16.json')).sessions;
const D = '2026-12-16';
const clone = (x) => JSON.parse(JSON.stringify(x));
function server(opts) {
  opts = opts || {};
  const days = {}; ALL.forEach((s) => { days[s.date] = clone(s); });
  const log = [];
  const reply = (status, body) => Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(clone(body)) });
  const fetch = (url, opt) => {
    const u = String(url); const method = (opt && opt.method) || 'GET';
    if (method === 'GET') {
      const date = new URL(u, 'https://odaintelligence.com/').searchParams.get('date') || D;
      return reply(200, { date, today: D, session: days[date] || null, history: Object.values(days).filter((s) => s.date < date), prefs: { program: 'gym', custom_ex: [] } });
    }
    const body = JSON.parse((opt && opt.body) || '{}');
    const route = u.split('/v1/')[1];
    log.push({ route, body });
    const sess = days[body.date];
    if (opts.conflict && (route === 'extra' || route === 'set')) {
      opts.conflict = false;
      sess.sets.push({ id: 999, session_id: sess.id, date: body.date, program: 'extra', workout: 'X', ex: 'plank', set_no: 1, reps: 60, weight: 0, warm: false });
      sess.revision += 1;
      return reply(409, { code: 'oniko_conflict', message: 'This day was changed somewhere else.', data: { status: 409 } });
    }
    if (opts.fail500 && route === 'extra') {
      opts.fail500 = false;
      if (opts.savedAnyway) sess.sets.push({ id: 998, session_id: sess.id, date: body.date, program: 'extra', workout: 'X', ex: body.ex, set_no: 9, reps: body.reps, weight: body.weight || 0, warm: false });
      return reply(500, { code: 'internal_server_error', message: 'There has been a critical error on this website.' });
    }
    if (route === 'extra') {
      const no = sess.sets.filter((x) => x.ex === body.ex).length + 1;
      sess.sets.push({ id: 500 + sess.sets.length, session_id: sess.id, date: body.date, program: sess.program, workout: sess.workout, ex: body.ex, set_no: no, reps: body.reps, weight: body.weight || 0, warm: !!body.warm });
      sess.revision += 1;
      return reply(200, { ok: true, id: 1, set_no: no, ex: body.ex, sets: sess.sets, session: sess, custom_ex: [], queued: true, revision: sess.revision });
    }
    if (route === 'effort') { sess.effort = sess.effort || {}; sess.effort[body.ex] = body.tap; return reply(200, { ok: true, effort: sess.effort }); }
    return reply(200, { ok: true, sets: sess ? sess.sets : [], session: sess });
  };
  return { fetch, log, days };
}
const byId = (pg, id) => pg.win.document.getElementById(id);
function clickLog(pg, exId) {
  const card = pg.app.find((n) => n.tagName === 'article' && (n.id === 'ex-' + exId || (n.attrs && n.attrs.id === 'ex-' + exId)));
  const btns = [];
  const walk = (n) => { (n.children || []).forEach((c) => { if (c.tagName === 'button' && c.textContent === 'Log set') btns.push(c); walk(c); }); };
  if (card) walk(card);
  if (!btns.length) throw new Error('no Log set for ' + exId);
  (btns[0].listeners.click || []).forEach((f) => f());
}
function clickText(pg, text) {
  const b = pg.app.find((n) => n.tagName === 'button' && n.textContent === text);
  if (!b) throw new Error('no button ' + text);
  (b.listeners.click || []).forEach((f) => f());
}
(async function () {
  // Drafts: typed reps/weight survive a re-render caused by something else (effort tap).
  {
    const sv = server();
    const pg = page({ today: D, search: '?d=' + D, fetch: sv.fetch }); run(pg); await settle();
    ok(/Extra day/.test(pg.app.textContent), 'extras-only Dec 16 shows the Extra day banner');
    byId(pg, 'r-hip_thrust').value = '9'; byId(pg, 'w-hip_thrust').value = '85';
    byId(pg, 'reps-v_squat').value = '7';
    const notes = byId(pg, 'oniko-notes'); if (notes) notes.value = 'draft note';
    const tap = pg.app.find((n) => n.tagName === 'button' && n.textContent === 'Good');
    (tap.listeners.click || []).forEach((f) => f());
    await settle();
    ok(byId(pg, 'r-hip_thrust').value === '9' && byId(pg, 'w-hip_thrust').value === '85', 'typed extra reps/weight survive a re-render');
    ok(byId(pg, 'reps-v_squat').value === '7', 'typed main-card reps survive a re-render');
    if (notes) ok(byId(pg, 'oniko-notes') && byId(pg, 'oniko-notes').value === 'draft note', 'typed notes survive a re-render');
    // Saving the extra clears its own fields, keeps the others.
    clickLog(pg, 'hip_thrust'); await settle();
    const p = sv.log.filter((x) => x.route === 'extra').pop();
    ok(p && p.body.reps === 9 && p.body.weight === 85, 'extra posts the typed values');
    ok(p && /^[A-Za-z0-9_-]{8,64}$/.test(p.body.req_id || ''), 'write carries a req_id');
    ok(p && p.body.base_revision === 11, 'write carries the revision the screen saw (got ' + (p && p.body.base_revision) + ')');
    ok(byId(pg, 'r-hip_thrust').value === '', 'saved extra fields reset for the next set');
    ok(byId(pg, 'reps-v_squat').value === '7', 'other typed fields still kept after a save');
    ok(/Saved ✓ Hip thrusts, set 6: 9 reps @ 85 lb/.test(pg.app.textContent), 'clear saved message after logging: ' + (pg.app.textContent.match(/Saved[^.]*/) || [''])[0]);
    byId(pg, 'r-hip_thrust').value = '8'; byId(pg, 'w-hip_thrust').value = '85';
    clickLog(pg, 'hip_thrust'); await settle();
    const p2 = sv.log.filter((x) => x.route === 'extra').pop();
    ok(p2.body.base_revision === 12, 'next write uses the new revision (got ' + p2.body.base_revision + ')');
  }
  // 409: the day changed elsewhere; app reloads it and says so.
  {
    const sv = server({ conflict: true });
    const pg = page({ today: D, search: '?d=' + D, fetch: sv.fetch }); run(pg); await settle();
    byId(pg, 'r-calf_raise').value = '20'; byId(pg, 'w-calf_raise').value = '100';
    clickLog(pg, 'calf_raise'); await settle(); await settle();
    const t = pg.app.textContent;
    ok(/changed somewhere else/.test(t), '409 shows the conflict message');
    ok(/60 sec|Planks/.test(t), '409 reloads the day from the server (the other change shows)');
    ok(pg.win.OnikoApp.state.busy === false, '409 clears busy');
  }
  // 500 after the server saved the set (the 1.0.6 extras bug): reload shows it and says Saved.
  {
    const sv = server({ fail500: true, savedAnyway: true });
    const pg = page({ today: D, search: '?d=' + D, fetch: sv.fetch }); run(pg); await settle();
    byId(pg, 'r-calf_raise').value = '20'; byId(pg, 'w-calf_raise').value = '100';
    clickLog(pg, 'calf_raise'); await settle(); await settle();
    const t = pg.app.textContent;
    ok(/Saved\. Your set is in the list below/.test(t), '500 but saved: message says saved');
    ok(/20 reps @ 100 lb/.test(t), '500 but saved: the reloaded day shows the set');
  }
  // 500 and not saved: says NOT saved.
  {
    const sv = server({ fail500: true, savedAnyway: false });
    const pg = page({ today: D, search: '?d=' + D, fetch: sv.fetch }); run(pg); await settle();
    byId(pg, 'r-calf_raise').value = '20'; byId(pg, 'w-calf_raise').value = '100';
    clickLog(pg, 'calf_raise'); await settle(); await settle();
    ok(/NOT saved/.test(pg.app.textContent), '500 and not saved: message says NOT saved');
    ok(byId(pg, 'r-calf_raise').value === '20', 'failed save keeps what she typed so she can retry');
  }
  // Summary wording on the done view.
  {
    const sv = server();
    const pg = page({ today: D, search: '?d=' + D, fetch: sv.fetch }); run(pg); await settle();
    pg.win.OnikoApp.state.view = 'done'; pg.win.OnikoApp.render();
    const t = pg.app.textContent;
    ok(/5 sets: 10 reps @ 65 lb; 7 reps @ 75 lb; 6 reps @ 75 lb; 8 reps @ 65 lb; 15 reps @ 65 lb · best set 7 reps @ 75 lb/.test(t), 'done summary lists hip thrust sets and best set');
    ok(/2 sets: 15 reps; 10 reps/.test(t), 'bodyweight sets show reps without @ 0 lb');
  }
  console.log(pass + '/' + (pass + fail) + ' ui107 checks passed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL crashed', e && e.stack); process.exit(1); });
