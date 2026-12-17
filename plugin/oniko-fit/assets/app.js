/* Oniko Fit page app. Vanilla JS, no network calls except same-site WordPress REST. */
(function () {
  'use strict';
  var CFG = window.ONIKO_CFG, E = window.OnikoEngine;
  var root = document.getElementById('oniko-app');
  if (!root) return;
  function recover(why) {
    if (typeof window.onikoRecover === 'function') { window.onikoRecover(why); return; }
    root.textContent = '';
    var p = document.createElement('p'); p.className = 'msg';
    p.textContent = 'Oniko Fit could not start (' + String(why && why.message || why) + '). Reload the page.';
    root.appendChild(p);
  }
  // Never start on a half-updated install: engine.js must be from this same release.
  // (1.0.3 hung on Loading when a stale cached 1.0.0 engine.js had no azToday.)
  if (!CFG || !CFG.program) { recover('settings did not load'); return; }
  if (!E) { recover('engine.js did not load'); return; }
  if (CFG.version && E.VERSION !== CFG.version) { recover('old app files (engine ' + (E.VERSION || 'pre-1.0.4') + ', page ' + CFG.version + ')'); return; }
  var P = CFG.program, EX = P.exercises || {};
  var EFFORTS = ['Easy', 'Good', 'Hard', 'Grind'];
  // Arizona "today" from this device's clock (not the UTC date);
  // falls back to the server's Arizona date if the device clock is off by more than a day.
  var TODAY = null;
  try { TODAY = E.azToday(); } catch (e) { TODAY = null; }
  if (!TODAY || !/^\d{4}-\d{2}-\d{2}$/.test(TODAY) || Math.abs(E.daysBetween(CFG.today, TODAY)) > 1) TODAY = CFG.today;
  var qd = (location.search.match(/[?&]d=(\d{4}-\d{2}-\d{2})/) || [])[1];
  var st = { date: (qd && qd <= TODAY) ? qd : TODAY, day: null, program: '', workout: '', busy: false, view: 'log', result: null, msg: '', custom: [], pick: '', newKind: 'load', draft: {}, draftDate: '', draftSkip: [], saved: null };

  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    for (var k in (attrs || {})) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    (kids || []).forEach(function (c) { if (c === null || c === undefined || c === false) return; el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return el;
  }
  function mask(big) {
    var t = document.createElement('template');
    t.innerHTML = '<svg class="oniko-mask' + (big ? ' big' : '') + '" viewBox="0 0 64 64" aria-hidden="true"><path d="M14 22 C8 14 8 6 12 2 C12 10 16 15 22 18 Z" fill="#e11d2e"/><path d="M50 22 C56 14 56 6 52 2 C52 10 48 15 42 18 Z" fill="#e11d2e"/><path d="M32 14 C18 14 12 24 12 34 C12 48 22 60 32 60 C42 60 52 48 52 34 C52 24 46 14 32 14 Z" fill="#c1121f" stroke="#ff3b4a" stroke-width="1.5"/><path d="M18 30 L28 34 L19 37 Z" fill="#0b0709"/><path d="M46 30 L36 34 L45 37 Z" fill="#0b0709"/><circle cx="22.5" cy="34" r="1.6" fill="#ffd2d6"/><circle cx="41.5" cy="34" r="1.6" fill="#ffd2d6"/><path d="M22 46 Q32 52 42 46 L40 50 Q32 55 24 50 Z" fill="#0b0709"/><path d="M25 47 L26.5 50.5 L28 47.8 Z M39 47 L37.5 50.5 L36 47.8 Z" fill="#f4eef0"/><path d="M24 24 Q32 20 40 24" stroke="#0b0709" stroke-width="2" fill="none"/></svg>';
    return t.content.firstChild;
  }

  function api(method, path, body) {
    var url = CFG.root + path;
    var opt = { method: method, credentials: 'same-origin', headers: { 'X-WP-Nonce': CFG.nonce }, cache: 'no-store' };
    if (body) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    return fetch(url, opt).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error((j && j.message) || ('Error ' + r.status)); e.status = r.status; throw e; }
        return j;
      });
    });
  }

  function addDays(d, n) {
    var t = new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000);
    return t.toISOString().slice(0, 10);
  }
  function niceDate(d) {
    var t = new Date(Date.parse(d + 'T12:00:00Z'));
    return t.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  }

  function load(date) {
    st.date = date; st.busy = true; st.msg = ''; st.saved = null;
    return api('GET', 'day?date=' + encodeURIComponent(date)).then(function (d) {
      st.day = d; st.busy = false;
      if (!d || typeof d !== 'object') throw new Error('The server sent an empty reply. Try again.');
      if (!Array.isArray(d.history)) d.history = [];
      var s = d.session;
      st.custom = (d.prefs && d.prefs.custom_ex) || st.custom || [];
      adoptCustom(st.custom);
      var prog = (s && E.isMainProgram(s.program) && s.program) || (d.prefs && d.prefs.program) || st.program || 'gym';
      if (!P.programs[prog]) prog = P.programs.gym ? 'gym' : Object.keys(P.programs)[0];
      st.program = prog;
      var w = (s && E.isMainProgram(s.program) && s.workout) || E.suggestWorkout(d.history, prog);
      if (!P.programs[prog].workouts[w]) w = Object.keys(P.programs[prog].workouts)[0];
      st.workout = w;
      st.view = (s && s.done && E.isMainProgram(s.program)) ? 'done' : 'log';
      st.result = null;
      render();
    }).catch(fail);
  }
  function fail(e) {
    st.busy = false;
    e = e || {};
    st.msg = e.status === 401 || e.status === 403 ? 'Your sign-in expired. Reload the page and sign in again.' : (e.message || 'Something went wrong. Try again.');
    try { render(); } catch (e2) { plainError(e2); }
  }
  /* Last resort when render itself throws: a readable message, never a blank or stuck screen. */
  function plainError(e) {
    try { if (window.console) console.error('Oniko Fit:', e); } catch (x) {}
    root.textContent = '';
    var p = document.createElement('p'); p.className = 'msg'; p.setAttribute('role', 'alert');
    p.textContent = 'Something went wrong showing this day (' + String(e && e.message || e).slice(0, 200) + '). Reload the page. If it keeps happening, tell Noble.';
    var b = document.createElement('button'); b.type = 'button'; b.className = 'btn primary'; b.textContent = 'Reload';
    b.addEventListener('click', function () { location.reload(); });
    root.appendChild(p); root.appendChild(b);
  }

  function todaySets() { return (st.day && st.day.session && st.day.session.sets) || []; }
  function effortMap() { return (st.day && st.day.session && st.day.session.effort) || {}; }
  function adoptCustom(list) {
    (list || []).forEach(function (c) {
      if (!c || !c.id || EX[c.id]) return;
      EX[c.id] = { name: c.name, kind: c.kind || 'load', unit: (c.kind === 'time') ? 'sec' : 'lb', extra: true, custom: true, step: 5 };
    });
  }
  function defOf(ex) { return EX[ex] || { name: ex, kind: 'load', unit: 'lb', extra: true }; }
  function plan(item) {
    var pr = P.programs[st.program];
    var p = { sets: item.sets, min: item.min, max: item.max, scheme: pr.scheme };
    if (item.learn && learnOn(item)) { p.sets = item.learn.sets; p.min = item.learn.min; p.max = item.learn.max; }
    return p;
  }
  function learnKey(item) { return 'oniko_learn_' + item.ex; }
  function learnOn(item) {
    if (!item.learn) return false;
    var v = localStorage.getItem(learnKey(item));
    if (v === null) return phaseNow().week <= item.learn.weeks;
    return v === '1';
  }
  function phaseNow() {
    var h = st.day ? st.day.history : [];
    var ph = E.phase(h, st.date);
    var plans = {};
    P.programs[st.program].workouts[st.workout].forEach(function (it) { plans[it.ex] = { sets: it.sets, min: it.min, max: it.max, scheme: P.programs[st.program].scheme }; });
    if (!ph.deload && E.twoFailsInRow(h, st.program, st.date, plans)) { ph.deload = true; ph.reason = 'Two tough sessions in a row.'; }
    return ph;
  }

  function newReqId() {
    var a = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    return a.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  }
  function curRevision() { return st.day && st.day.session ? (st.day.session.revision | 0) : 0; }
  /* Every write carries a req_id (retry-safe on the server) and the revision this screen last saw
     (the server answers 409 with the fresh day if the day changed elsewhere). */
  function post(path, body) {
    if (st.busy) return Promise.resolve();
    st.busy = true; st.saved = null; render();
    body = body || {};
    body.req_id = newReqId();
    if (body.date === st.date) body.base_revision = curRevision();
    return api('POST', path, body).then(function (r) {
      st.busy = false;
      if (!r || typeof r !== 'object' || r.ok !== true) { var e = new Error('The server sent an unexpected reply.'); e.unsure = true; throw e; }
      return r;
    }, function (e) {
      st.busy = false;
      if (e && e.status === 409) { e.conflict = true; }
      else if (!e || !e.status || e.status >= 500) { e = e || new Error('Network error'); e.unsure = true; }
      throw e;
    }).catch(function (e) { return recoverWrite(path, body, e); });
  }
  /* After a failed or unclear write, reload the day from the server so the screen shows what is
     really saved, and say plainly whether this set made it. */
  function recoverWrite(path, body, e) {
    if (e && (e.status === 401 || e.status === 403)) { fail(e); throw e; }
    var before = todaySets().map(function (s) { return s.id; });
    return api('GET', 'day?date=' + encodeURIComponent(st.date)).then(function (d) {
      if (d && typeof d === 'object') {
        if (!Array.isArray(d.history)) d.history = [];
        st.day = d;
        st.custom = (d.prefs && d.prefs.custom_ex) || st.custom;
        adoptCustom(st.custom);
      }
      var now = todaySets().map(function (s) { return s.id; });
      if (e && e.conflict) {
        st.msg = 'This day was changed somewhere else, so it was reloaded. Check the sets below and try again.';
      } else if (path === 'set' || path === 'extra') {
        var added = now.filter(function (id) { return before.indexOf(id) === -1; }).length;
        st.msg = added ? 'Saved. Your set is in the list below.' : 'That set was NOT saved (' + (e.message || 'error') + '). Please log it again.';
        st.saved = added ? 'ok' : 'bad';
      } else if (path === 'undo') {
        var gone = before.filter(function (id) { return now.indexOf(id) === -1; }).length;
        st.msg = gone ? 'Last set removed.' : 'Undo did not go through (' + (e.message || 'error') + '). Try again.';
      } else {
        st.msg = (e && e.message) || 'Something went wrong. Try again.';
      }
      render();
      throw e;
    }, function () {
      st.msg = 'Could not reach the site. Check your connection, then reload the page to see what is saved.';
      try { render(); } catch (x) { plainError(x); }
      throw e;
    });
  }
  function savedLine(ex, text) {
    var sets = todaySets().filter(function (s) { return s.ex === ex; });
    var last = sets[sets.length - 1];
    return 'Saved ✓ ' + defOf(ex).name + (last ? ', set ' + sets.length + ': ' + setText(defOf(ex), last) : '') + (text ? '. ' + text : '.');
  }
  /* Keep what she typed (reps, weight, notes) across re-renders, per day. */
  function keepDrafts() {
    if (st.draftDate !== st.date) { st.draft = {}; st.draftDate = st.date; }
    (function walk(n) {
      (n.children || []).forEach(function (c) {
        var id = c.id || (c.attrs && c.attrs.id);
        if (id && (c.tagName === 'input' || c.tagName === 'textarea') && st.draftSkip.indexOf(id) === -1) {
          var ty = c.type || (c.attrs && c.attrs.type) || '';
          if (c.tagName === 'input' && ty === 'date') return;
          if (c.tagName === 'input' && ty === 'checkbox') st.draft[id] = !!c.checked;
          else st.draft[id] = c.value;
        }
        walk(c);
      });
    })(root);
  }
  function applyDrafts() {
    if (st.draftDate !== st.date) return;
    Object.keys(st.draft).forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      if ((el.type || (el.attrs && el.attrs.type)) === 'checkbox') el.checked = !!st.draft[id];
      else if (st.draft[id] !== '' && st.draft[id] !== undefined) el.value = st.draft[id];
    });
  }
  /* Forget the fields of a set that was just saved, so the card goes back to its defaults.
     draftSkip stops the next keepDrafts() from picking the old values up again. */
  function clearDraft(ids) { ids.forEach(function (id) { delete st.draft[id]; }); st.draftSkip = ids.slice(); }

  function selectWorkout(prog, w) {
    st.program = prog; st.workout = w;
    var has = todaySets().length || (st.day && st.day.session);
    render();
    var p = has ? post('select', { date: st.date, program: prog, workout: w }) : post('prefs', { program: prog });
    p.then(function (r) {
      if (r && r.session && st.day.session) {
        st.day.session.program = prog; st.day.session.workout = w;
        if (r.session.revision !== undefined) st.day.session.revision = r.session.revision;
        if (r.session.done !== undefined) st.day.session.done = r.session.done;
      }
      render();
    }).catch(function () {});
  }

  function logSet(item, repsEl, wEl, warm) {
    var reps = parseInt(repsEl.value, 10);
    var w = parseFloat(wEl.value);
    if (!(reps >= 0 && reps <= 100)) { repsEl.focus(); st.msg = 'Type how many reps you did.'; render(); return; }
    if (isNaN(w)) w = 0;
    post('set', { date: st.date, program: st.program, workout: st.workout, ex: item.ex, reps: reps, weight: w, warm: !!warm }).then(function (r) {
      if (!r) return;
      if (!st.day.session) st.day.session = { program: st.program, workout: st.workout, effort: {}, flags: {}, sets: [] };
      st.day.session.sets = r.sets;
      if (r.session) { st.day.session.revision = r.session.revision; st.day.session.done = r.session.done; }
      else if (r.revision !== undefined) st.day.session.revision = r.revision;
      clearDraft(['reps-' + item.ex, 'w-' + item.ex]);
      st.saved = 'ok';
      st.msg = savedLine(item.ex, warm ? 'Warm-up: it will not count toward progress.' : 'Rest ' + restText() + '.');
      render();
    }).catch(function () {});
  }
  function restText() { return st.program === 'gym' ? '2 to 3 minutes' : '90 seconds to 2 minutes'; }
  function undo(item) {
    post('undo', { date: st.date, ex: item.ex }).then(function (r) {
      if (!r) return;
      st.day.session.sets = r.sets;
      if (r.session) st.day.session.revision = r.session.revision;
      st.msg = 'Last ' + defOf(item.ex).name + ' set removed.'; render();
    }).catch(function () {});
  }
  function setEffort(item, tap) {
    post('effort', { date: st.date, ex: item.ex, tap: tap }).then(function (r) { st.day.session.effort = r.effort; render(); }).catch(function () {});
  }

  function exPrev(exId) { return E.exHistory(st.day.history, exId, st.date); }

  function analyse(item) {
    var def = EX[item.ex], p = plan(item);
    var prev = exPrev(item.ex);
    var ph = phaseNow();
    var target = E.recommend(def, p, prev, { phase: ph, levels: P.pushup_levels });
    var mine = todaySets().filter(function (s) { return s.ex === item.ex; });
    var work = E.working(mine);
    var res = { def: def, plan: p, prev: prev, target: target, sets: mine, work: work };
    if (work.length) {
      var withToday = prev.concat([{ date: st.date, sets: mine, effort: effortMap()[item.ex] || '' }]);
      res.next = E.recommend(def, p, withToday, { phase: { deload: false, comeback: 1 }, levels: P.pushup_levels });
      res.cmp = prev.length ? E.compare(mine, prev[prev.length - 1].sets, def.kind) : { dir: 0, text: 'First time logged. Nice start.' };
    }
    return res;
  }

  function unitLabel(def) { return def.kind === 'level' ? 'Surface' : 'Weight (' + def.unit + ')'; }
  function setText(def, s) {
    def = def || { kind: 'load', unit: 'lb' };
    if (def.kind === 'level') return s.reps + ' reps · ' + (P.pushup_levels[(s.weight | 0) - 1] || 'level ' + s.weight);
    if (def.kind === 'time') return E.setLine(def, s);
    if (!(parseFloat(s.weight) > 0)) return s.reps + ' reps';
    return s.reps + ' reps @ ' + E.fmt(s.weight) + ' ' + (def.unit || 'lb');
  }

  function pic(url, ratio, cls, alt) {
    if (!url) return null;
    var img = h('img', { class: 'media ' + cls, src: url, alt: alt, loading: 'lazy', decoding: 'async' });
    if (ratio) img.style.aspectRatio = ratio;
    img.addEventListener('error', function () { img.style.display = 'none'; });
    return img;
  }
  function howTo(def) {
    var media = def.media_url
      ? pic(def.media_url, def.media_ratio, 'card-art', def.name + ': exercise card')
      : (def.diagram_url ? null : h('div', { class: 'media placeholder', text: 'Diagram coming soon' }));
    return h('details', { class: 'howto' }, [
      h('summary', { text: 'How to do it' }),
      media,
      def.video_url ? h('p', {}, [h('a', { href: def.video_url, rel: 'noopener noreferrer', target: '_blank', text: 'Watch a video' })]) : null,
      h('h4', { text: 'Setup' }), h('p', { text: def.setup }),
      h('h4', { text: 'Do it' }), h('ol', {}, def.steps.map(function (s) { return h('li', { text: s }); })),
      h('h4', { text: 'What you should feel' }), h('p', { class: 'feel', text: def.feel }),
      def.diagram_url ? h('h4', { text: 'Form diagram' }) : null,
      pic(def.diagram_url, def.diagram_ratio, 'diagram', def.name + ': form diagram, start and end positions'),
      h('h4', { text: 'Common mistakes' }), h('ul', {}, def.mistakes.map(function (s) { return h('li', { text: s }); })),
      def.alternatives && def.alternatives.length ? h('h4', { text: 'Options' }) : null,
      def.alternatives && def.alternatives.length ? h('ul', { class: 'alts' }, def.alternatives.map(function (a) { return h('li', {}, [h('b', { text: a.name + ': ' }), a.cue]); })) : null,
      h('p', { class: 'safety', text: def.safety })
    ]);
  }

  function exCard(item, idx) {
    var a = analyse(item), def = a.def, p = a.plan;
    var rng = p.min === p.max ? p.sets + ' x ' + p.max : p.sets + ' x ' + p.min + '–' + p.max;
    var card = h('article', { class: 'card ex' + (item.optional ? ' optional' : ''), id: 'ex-' + item.ex });
    card.appendChild(h('div', { class: 'ex-head' }, [
      h('h2', { text: def.name }),
      h('span', { class: 'plan', text: rng + (def.kind === 'level' ? ' reps' : ' reps') })
    ]));
    if (item.from) card.appendChild(h('p', { class: 'muted small', text: 'From Workout ' + item.from + ', logged on this day.' }));
    if (item.learn) {
      var on = learnOn(item);
      card.appendChild(h('div', { class: 'learn' }, [
        h('p', { text: item.learn.text }),
        h('button', { class: 'btn ghost small', type: 'button', onclick: function () { localStorage.setItem(learnKey(item), on ? '0' : '1'); render(); }, text: on ? 'Switch to 1 x 5' : 'Use learning set (1 x 8)' })
      ]));
    }
    card.appendChild(h('p', { class: 'last', text: E.lastTimeLine(a.prev, def) }));
    var t = a.target;
    card.appendChild(h('div', { class: 'rec' + (t.estimate ? ' est' : '') + (t.ready ? ' ready' : '') }, [
      h('span', { class: 'tag', text: t.estimate ? 'Guess' : (t.ready ? 'Ready for more weight' : 'Today') }),
      h('span', { text: ' ' + t.text })
    ]));
    if (t.micro && t.micro.length) {
      card.appendChild(h('details', { class: 'micro' }, [h('summary', { text: 'Not ready for a heavier dumbbell? Try these first, in order' }), h('ol', {}, t.micro.map(function (m) { return h('li', { text: m }); }))]));
    }
    card.appendChild(howTo(def));

    if (a.sets.length) {
      card.appendChild(h('ol', { class: 'logged' }, a.sets.map(function (s) {
        return h('li', { class: s.warm ? 'warm' : '' }, [h('span', { class: 'sn', text: s.warm ? 'W' : String(s.set_no) }), h('span', { text: setText(def, s) }), s.warm ? h('span', { class: 'wtag', text: 'warm-up' }) : null]);
      })));
    }
    var nextNo = a.work.length + 1;
    var last = a.sets[a.sets.length - 1];
    var defW = last ? last.weight : (t.weight !== null && t.weight !== undefined ? t.weight : '');
    var defR = t.reps || p.min;
    var repsIn = h('input', { type: 'number', inputmode: 'numeric', pattern: '[0-9]*', min: '0', max: '100', value: String(defR), 'aria-label': 'Reps', id: 'reps-' + item.ex });
    var wIn;
    if (def.kind === 'level') {
      wIn = h('select', { 'aria-label': 'Surface', id: 'w-' + item.ex }, P.pushup_levels.map(function (l, i) { return h('option', { value: String(i + 1), text: l, selected: String(defW || 1) === String(i + 1) }); }));
    } else {
      wIn = h('input', { type: 'number', inputmode: 'decimal', step: '0.5', min: '0', max: '2000', value: defW === '' ? '' : String(defW), placeholder: '0', 'aria-label': unitLabel(def), id: 'w-' + item.ex });
    }
    var doneAll = a.work.length >= p.sets;
    card.appendChild(h('div', { class: 'entry' }, [
      h('div', { class: 'setno', text: doneAll ? 'Extra set' : 'Set ' + nextNo + ' of ' + p.sets }),
      h('label', {}, [h('span', { text: 'Reps' }), repsIn]),
      h('label', {}, [h('span', { text: unitLabel(def) }), wIn]),
      h('button', { class: 'btn primary log', type: 'button', disabled: st.busy, onclick: function () { logSet(item, repsIn, wIn, false); }, text: 'Log set' }),
      h('div', { class: 'row2' }, [
        h('button', { class: 'btn ghost', type: 'button', disabled: st.busy, onclick: function () { logSet(item, repsIn, wIn, true); }, text: 'Warm-up' }),
        h('button', { class: 'btn ghost', type: 'button', disabled: st.busy || !a.sets.length, onclick: function () { undo(item); }, text: 'Undo last' })
      ])
    ]));
    if (a.work.length && (doneAll || a.work.length >= 1)) {
      var cur = effortMap()[item.ex] || '';
      card.appendChild(h('div', { class: 'effort' }, [
        h('p', { text: doneAll ? 'How hard did the last set feel?' : 'After your last set: how hard did it feel?' }),
        h('div', { class: 'taps' }, EFFORTS.map(function (e) {
          return h('button', { type: 'button', class: 'tap' + (cur === e ? ' on' : ''), 'aria-pressed': cur === e ? 'true' : 'false', disabled: st.busy, onclick: function () { setEffort(item, cur === e ? '' : e); }, text: e });
        }))
      ]));
    }
    if (a.cmp && a.cmp.text) card.appendChild(h('p', { class: 'cmp ' + (a.cmp.dir > 0 ? 'up' : a.cmp.dir < 0 ? 'down' : 'even'), text: a.cmp.text }));
    if (a.next && doneAll) {
      card.appendChild(h('div', { class: 'rec next' + (a.next.ready ? ' ready' : '') }, [h('span', { class: 'tag', text: a.next.ready ? 'Ready for more weight' : 'Next time' }), h('span', { text: ' ' + a.next.text })]));
    }
    return card;
  }

  function topBar() {
    return h('header', { class: 'top' }, [
      mask(false),
      h('div', {}, [h('h1', { class: 'neon', text: 'Oniko Fit' }), h('p', { class: 'hi', text: 'Hi ' + (CFG.name || 'there') + '. One set at a time.' })])
    ]);
  }

  function dateBar() {
    var input = h('input', { type: 'date', value: st.date, max: TODAY, 'aria-label': 'Workout date', onchange: function (e) { if (e.target.value) load(e.target.value); } });
    return h('div', { class: 'datebar' }, [
      h('button', { class: 'btn ghost sq', type: 'button', 'aria-label': 'Previous day', onclick: function () { load(addDays(st.date, -1)); }, text: '‹' }),
      h('div', { class: 'dwrap' }, [h('span', { class: 'dlabel', text: st.date === TODAY ? 'Today · ' + niceDate(st.date) : niceDate(st.date) }), input]),
      h('button', { class: 'btn ghost sq', type: 'button', 'aria-label': 'Next day', disabled: st.date >= TODAY, onclick: function () { load(addDays(st.date, 1)); }, text: '›' })
    ]);
  }

  function picker() {
    var sug = E.suggestWorkout(st.day.history, st.program);
    var seg = function (opts, cur, fn) {
      return h('div', { class: 'seg', role: 'group' }, opts.map(function (o) {
        return h('button', { type: 'button', class: cur === o[0] ? 'on' : '', 'aria-pressed': cur === o[0] ? 'true' : 'false', onclick: function () { fn(o[0]); } }, [o[1], o[2] ? h('small', { text: o[2] }) : null]);
      }));
    };
    return h('section', { class: 'card picker' }, [
      h('h3', { text: 'Where are you training?' }),
      seg([['gym', 'Gym'], ['home', 'Home']], st.program, function (v) { selectWorkout(v, E.suggestWorkout(st.day.history, v)); }),
      h('h3', { text: 'Which workout?' }),
      seg([['A', 'Workout A', sug === 'A' ? 'Up next' : ''], ['B', 'Workout B', sug === 'B' ? 'Up next' : '']], st.workout, function (v) { selectWorkout(st.program, v); }),
      h('p', { class: 'muted', text: P.programs[st.program].blurb }),
      h('p', { class: 'muted small', text: P.programs[st.program].rest + ' ' + P.programs[st.program].length })
    ]);
  }

  function infoCards() {
    var out = [];
    var ph = phaseNow();
    if (ph.comebackText) out.push(h('div', { class: 'banner', text: ph.comebackText }));
    else if (ph.deload) out.push(h('div', { class: 'banner', text: 'Easy week. ' + ph.reason + ' Use about 10 to 15% less weight (or just 2 sets) this week, then back to normal.' }));
    var firstTime = !st.day.history.some(function (x) { return x.done && E.isMainProgram(x.program); });
    var sg = P.start_guide;
    out.push(h('details', { class: 'card info', open: firstTime ? true : null }, [h('summary', { text: sg.title }), h('p', { text: sg.text }), h('ul', {}, sg.notes.map(function (n) { return h('li', { text: n }); }))]));
    out.push(h('details', { class: 'card info' }, [h('summary', { text: P.warmup.title }), h('ol', {}, P.warmup.steps.map(function (n) { return h('li', { text: n }); }))]));
    out.push(h('details', { class: 'card info' }, [h('summary', { text: 'Schedule and safety' }), h('p', { text: P.schedule }), h('p', { text: P.programs[st.program].rest }), h('p', { class: 'safety', text: P.safety })]));
    return out;
  }

  /* The day's exercise cards: the workout's own items, then any other exercise of this program that
     has sets logged on this day (e.g. she did the other workout's press), so every logged exercise
     shows as a normal card and in the summary instead of disappearing or sitting in a side list. */
  function dayItems() {
    var W = P.programs[st.program].workouts, items = W[st.workout].slice(), seen = {};
    items.forEach(function (i) { seen[i.ex] = true; });
    todaySets().forEach(function (s) {
      if (seen[s.ex]) return;
      for (var k in W) {
        var hit = null;
        W[k].forEach(function (i) { if (!hit && i.ex === s.ex) hit = i; });
        if (hit) { var c = {}; for (var f in hit) c[f] = hit[f]; c.from = k; items.push(c); seen[s.ex] = true; return; }
      }
    });
    return items;
  }

  function extraIds() {
    var items = dayItems().map(function (i) { return i.ex; });
    var ids = [];
    todaySets().forEach(function (s) { if (items.indexOf(s.ex) === -1 && ids.indexOf(s.ex) === -1) ids.push(s.ex); });
    if (st.pick && ids.indexOf(st.pick) === -1 && items.indexOf(st.pick) === -1) ids.push(st.pick);
    return ids;
  }

  function chipList() {
    var seen = {}, out = [];
    function add(ex, label) {
      if (!ex || seen[ex]) return;
      seen[ex] = true;
      var def = defOf(ex);
      out.push({ ex: ex, label: label || def.name || ex, kind: def.kind || 'load' });
    }
    (P.extras || []).forEach(function (x) { add(x.ex || x, x.label); });
    (st.custom || []).forEach(function (c) { add(c.id, c.name); });
    return out;
  }

  function openExtra(ex) {
    var items = dayItems().map(function (i) { return i.ex; });
    st.pick = ex; st.msg = '';
    if (items.indexOf(ex) !== -1) st.msg = 'That one is already in today\'s workout. Log it on the card above.';
    render();
    var el = document.getElementById('ex-' + ex);
    if (el && el.scrollIntoView) try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* jsdom */ }
  }

  function typeExtra() {
    var el = document.getElementById('oniko-new-ex');
    var name = ((el && el.value) || '').replace(/\s+/g, ' ').trim();
    if (!name) { if (el) el.focus(); st.msg = 'Type the name of the exercise.'; render(); return; }
    var r = E.resolveExtra(P, name, st.custom);
    if (!r) return;
    if (r.custom && !r.existing) {
      r.kind = st.newKind === 'time' ? 'time' : 'load';
      st.custom = st.custom.concat([{ id: r.ex, name: r.name, kind: r.kind }]);
      adoptCustom(st.custom);
      try { localStorage.setItem('oniko_custom_ex', JSON.stringify(st.custom)); } catch (e) { /* private mode */ }
    }
    st.newKind = 'load';
    openExtra(r.ex);
  }

  function logExtra(ex, repsEl, wEl, secsEl, warm) {
    var def = defOf(ex);
    var body = { date: st.date, ex: ex, name: def.name, kind: def.kind, weight: 0, warm: !!warm };
    if (def.kind === 'time') {
      var secs = parseInt(secsEl.value, 10);
      if (!(secs >= 1 && secs <= 3600)) { secsEl.focus(); st.msg = 'Type how many seconds you held it.'; render(); return; }
      body.secs = secs; body.reps = secs;
    } else {
      var reps = parseInt(repsEl.value, 10);
      if (!(reps >= 0 && reps <= 100)) { repsEl.focus(); st.msg = 'Type how many reps you did.'; render(); return; }
      body.reps = reps;
    }
    if (wEl && wEl.value !== '') {
      var w = parseFloat(wEl.value);
      if (isNaN(w) || w < 0) { wEl.focus(); st.msg = 'Weight must be 0 or more.'; render(); return; }
      body.weight = w;
    }
    post('extra', body).then(function (r) {
      if (!r) return;
      if (r.custom_ex) { st.custom = r.custom_ex; adoptCustom(st.custom); }
      if (r.session) {
        if (!st.day.session) st.day.session = r.session;
        else { st.day.session.program = r.session.program; st.day.session.workout = r.session.workout; st.day.session.done = r.session.done; st.day.session.revision = r.session.revision; }
      }
      if (!st.day.session) st.day.session = { program: 'extra', workout: 'X', effort: {}, flags: {}, sets: [] };
      st.day.session.sets = r.sets;
      st.pick = ex;
      clearDraft(['r-' + ex, 's-' + ex, 'w-' + ex]);
      st.saved = 'ok';
      st.msg = savedLine(ex, r.queued ? 'Your coach bots will pick it up shortly.' : 'It will go out when you log this workout.');
      render();
    }).catch(function () {});
  }

  function extraCard(ex) {
    var def = defOf(ex);
    var mine = todaySets().filter(function (s) { return s.ex === ex; });
    var prev = st.day ? E.exHistory(st.day.history, ex, st.date) : [];
    var card = h('article', { class: 'card ex extra', id: 'ex-' + ex });
    card.appendChild(h('div', { class: 'ex-head' }, [h('h2', { text: def.name }), h('span', { class: 'plan', text: def.kind === 'time' ? 'Hold' : 'Free sets' })]));
    card.appendChild(h('p', { class: 'last', text: E.lastTimeLine(prev, def) }));
    if (mine.length) {
      card.appendChild(h('ul', { class: 'logged' }, mine.map(function (s) {
        return h('li', { class: s.warm ? 'warm' : '' }, [h('span', { class: 'sn', text: String(s.set_no) }), setText(def, s), s.warm ? h('span', { class: 'wtag', text: 'warm-up' }) : null]);
      })));
    }
    var repsIn = h('input', { type: 'number', inputmode: 'numeric', min: '0', max: '100', step: '1', placeholder: '8', 'aria-label': 'Reps', id: 'r-' + ex });
    var secsIn = h('input', { type: 'number', inputmode: 'numeric', min: '1', max: '3600', step: '1', placeholder: '30', 'aria-label': 'Seconds', id: 's-' + ex });
    var wIn = h('input', { type: 'number', inputmode: 'decimal', step: '0.5', min: '0', max: '2000', value: '', placeholder: '0', 'aria-label': def.kind === 'time' ? 'Weight (lb, optional)' : 'Weight (lb)', id: 'w-' + ex });
    var fields = def.kind === 'time'
      ? [h('label', {}, [h('span', { text: 'Seconds' }), secsIn]), h('label', {}, [h('span', { text: 'Weight (lb, optional)' }), wIn])]
      : [h('label', {}, [h('span', { text: 'Reps' }), repsIn]), h('label', {}, [h('span', { text: 'Weight (lb)' }), wIn])];
    card.appendChild(h('div', { class: 'entry' }, [
      h('div', { class: 'setno', text: 'Set ' + (mine.length + 1) }),
      fields[0], fields[1],
      h('button', { class: 'btn primary log', type: 'button', disabled: st.busy, onclick: function () { logExtra(ex, repsIn, wIn, secsIn, false); }, text: 'Log set' }),
      h('div', { class: 'row2' }, [
        h('button', { class: 'btn ghost', type: 'button', disabled: st.busy, onclick: function () { logExtra(ex, repsIn, wIn, secsIn, true); }, text: 'Warm-up' }),
        h('button', { class: 'btn ghost', type: 'button', disabled: st.busy || !mine.length, onclick: function () { undo({ ex: ex }); }, text: 'Undo last' })
      ])
    ]));
    if (E.working(mine).length) {
      var cur = effortMap()[ex] || '';
      card.appendChild(h('div', { class: 'effort' }, [
        h('p', { text: 'How hard did that feel?' }),
        h('div', { class: 'taps' }, EFFORTS.map(function (e) {
          return h('button', { type: 'button', class: 'tap' + (cur === e ? ' on' : ''), 'aria-pressed': cur === e ? 'true' : 'false', disabled: st.busy, onclick: function () { setEffort({ ex: ex }, cur === e ? '' : e); }, text: e });
        }))
      ]));
    }
    return card;
  }

  function addExercise() {
    var chips = chipList();
    var nameIn = h('input', { type: 'text', maxlength: '40', id: 'oniko-new-ex', placeholder: 'Or type a new exercise', 'aria-label': 'New exercise name', autocomplete: 'off' });
    return h('section', { class: 'card extras', id: 'oniko-add-ex' }, [
      h('h3', { text: 'Add an exercise' }),
      h('p', { class: 'muted small', text: 'Abs, glutes, calves, or anything else, any day. These do not change your A/B rotation or your next weights.' }),
      h('div', { class: 'chips' }, chips.map(function (c) {
        return h('button', { type: 'button', class: 'chip' + (st.pick === c.ex ? ' on' : ''), onclick: function () { openExtra(c.ex); }, text: c.label });
      })),
      h('div', { class: 'kind', role: 'group', 'aria-label': 'New exercise type' }, [
        h('button', { type: 'button', class: 'btn ghost' + (st.newKind === 'load' ? ' primary' : ''), onclick: function () { st.newKind = 'load'; render(); }, text: 'Reps + weight' }),
        h('button', { type: 'button', class: 'btn ghost' + (st.newKind === 'time' ? ' primary' : ''), onclick: function () { st.newKind = 'time'; render(); }, text: 'Hold (seconds)' })
      ]),
      h('div', { class: 'addrow' }, [nameIn, h('button', { class: 'btn primary', type: 'button', onclick: typeExtra, text: 'Add' })])
    ]);
  }

  function extrasBlock() {
    return extraIds().map(function (ex) { return extraCard(ex); });
  }

  function extrasSummary() {
    var ids = extraIds().filter(function (ex) { return todaySets().some(function (s) { return s.ex === ex && !s.warm; }); });
    if (!ids.length) return [];
    return ids.map(function (ex) {
      var def = defOf(ex), sets = todaySets().filter(function (s) { return s.ex === ex; });
      var work = E.working(sets), top = E.topSet(sets);
      var vol = E.volume(sets, def.kind);
      var line = work.length + ' set' + (work.length === 1 ? '' : 's') + ': ' + sets.map(function (s) { return setText(def, s) + (s.warm ? ' warm-up' : ''); }).join('; ')
        + (work.length > 1 && top ? ' · best set ' + setText(def, top) : '')
        + (def.kind === 'time' ? ' · total ' + E.fmt(vol) + ' sec' : (def.kind === 'level' || !(top && top.weight > 0) ? '' : ' · total ' + E.fmt(vol) + ' lb'));
      if (effortMap()[ex]) line += ' · felt ' + effortMap()[ex];
      return h('div', { class: 'sum-ex extra' }, [h('h3', { text: def.name }), h('p', { text: line })]);
    });
  }

  function highlights() {
    var out = [];
    dayItems().forEach(function (item) {
      var a = analyse(item);
      if (!a.work.length) return;
      if (a.cmp && a.cmp.text) out.push(a.def.name + ': ' + a.cmp.text);
      if (a.next) out.push(a.def.name + ' next time: ' + a.next.text);
    });
    return out;
  }

  function finishBox() {
    var notes = h('textarea', { maxlength: '1000', rows: '3', placeholder: 'Anything to tell your coach? (optional)', id: 'oniko-notes' });
    if (st.day.session && st.day.session.notes) notes.value = st.day.session.notes;
    var fl = (st.day.session && st.day.session.flags) || {};
    var le = h('input', { type: 'checkbox', id: 'fl-le', checked: fl.low_energy ? true : null });
    var jp = h('input', { type: 'checkbox', id: 'fl-jp', checked: fl.joint_pain ? true : null });
    var n = E.working(todaySets().filter(function (s) { return dayItems().some(function (i) { return i.ex === s.ex; }); })).length;
    var nAll = E.working(todaySets()).length;
    return h('section', { class: 'card finish' }, [
      h('h3', { text: 'All done?' }),
      notes,
      h('label', { class: 'check' }, [le, h('span', { text: 'Low energy today' })]),
      h('label', { class: 'check' }, [jp, h('span', { text: 'Something hurt in a joint' })]),
      h('button', { class: 'btn primary big', type: 'button', disabled: st.busy || !todaySets().length, onclick: function () {
        post('complete', { date: st.date, notes: notes.value, flags: { low_energy: le.checked, joint_pain: jp.checked }, highlights: highlights() }).then(function (r) {
          st.result = r; return load(st.date);
        }).then(function () { st.view = 'done'; render(); window.scrollTo(0, 0); }).catch(function () {});
      }, text: 'Log workout' }),
      h('p', { class: 'muted small', text: n ? (n + ' working sets so far.' + (nAll > n ? ' Extras will be saved with this workout.' : '')) : (nAll ? 'Extras are saved on their own. Log a Gym or Home set to finish a workout.' : 'Log a set first.') })
    ]);
  }

  function summary() {
    var items = dayItems();
    var kids = [h('h2', { class: 'neon', text: 'Workout logged!' }),
      h('p', { class: 'lead', text: 'Great work. ' + P.programs[st.program].label + ' ' + st.workout + ' · ' + niceDate(st.date) })];
    if (st.result) kids.push(h('p', { class: 'muted small', text: st.result.mailed ? 'Sent to your coach bots.' : 'Saved. Your coach bots will pick it up shortly.' }));
    var anyReady = false;
    items.forEach(function (item) {
      var a = analyse(item);
      if (!a.work.length) return;
      var vol = E.volume(a.sets, a.def.kind), top = E.topSet(a.sets);
      if (a.next && a.next.ready) anyReady = true;
      kids.push(h('div', { class: 'sum-ex' }, [
        h('h3', { text: a.def.name }),
        h('p', { text: a.work.length + ' set' + (a.work.length === 1 ? '' : 's') + ': ' + a.sets.map(function (s) { return setText(a.def, s) + (s.warm ? ' warm-up' : ''); }).join('; ') + (a.work.length > 1 ? ' · best set ' + setText(a.def, top) : '') + ' · total ' + E.fmt(vol) + (a.def.kind === 'level' ? ' reps' : ' lb') + (effortMap()[item.ex] ? ' · felt ' + effortMap()[item.ex] : '') }),
        a.cmp ? h('p', { class: 'cmp ' + (a.cmp.dir > 0 ? 'up' : a.cmp.dir < 0 ? 'down' : 'even'), text: a.cmp.text }) : null,
        a.next ? h('p', { class: 'rec next' + (a.next.ready ? ' ready' : '') }, [h('span', { class: 'tag', text: a.next.ready ? 'Ready for more weight' : 'Next time' }), ' ' + a.next.text]) : null
      ]));
    });
    extrasSummary().forEach(function (el) { kids.push(el); });
    if (anyReady) kids.splice(2, 0, h('div', { class: 'banner ready', text: 'Ready for more weight on at least one lift next time!' }));
    var nextW = st.workout === 'A' ? 'B' : 'A';
    kids.push(h('p', { text: 'Next up: ' + P.programs[st.program].label + ' ' + nextW + '. Rest a day in between.' }));
    kids.push(h('button', { class: 'btn ghost', type: 'button', onclick: function () { st.view = 'log'; render(); }, text: 'Edit this day' }));
    kids.push(h('button', { class: 'btn ghost', type: 'button', onclick: function () { st.view = 'log'; st.pick = st.pick || ''; render(); var el = document.getElementById('oniko-add-ex'); if (el) el.scrollIntoView(); }, text: 'Add an exercise' }));
    return h('section', { class: 'card summary' }, kids);
  }

  function render() {
    var y = window.scrollY;
    keepDrafts();
    st.draftSkip = [];
    root.textContent = '';
    root.appendChild(topBar());
    if (!st.day) { root.appendChild(h('p', { class: 'msg', text: st.msg || 'Loading…' })); return; }
    root.appendChild(dateBar());
    if (st.msg) root.appendChild(h('p', { class: 'msg' + (st.saved === 'ok' ? ' ok' : st.saved === 'bad' ? ' bad' : ''), role: 'status', text: st.msg }));
    if (st.view === 'done') {
      root.appendChild(summary());
    } else {
      root.appendChild(picker());
      var ss = st.day.session;
      if (ss && !E.isMainProgram(ss.program) && todaySets().length) {
        root.appendChild(h('div', { class: 'banner extra-day', text: 'Extra day: everything you log today is saved together as one ' + niceDate(st.date) + ' log. The ' + P.programs[st.program].label + ' ' + st.workout + ' cards below are only there if you want them.' }));
      }
      infoCards().forEach(function (c) { root.appendChild(c); });
      dayItems().forEach(function (it, i) { root.appendChild(exCard(it, i)); });
      extrasBlock().forEach(function (c) { root.appendChild(c); });
      root.appendChild(addExercise());
      var mainSets = todaySets().some(function (s) { return dayItems().some(function (i) { return i.ex === s.ex; }); });
      var mainSess = st.day.session && E.isMainProgram(st.day.session.program);
      if (mainSess || mainSets || !st.day.session || !todaySets().length) root.appendChild(finishBox());
    }
    root.appendChild(h('footer', {}, [h('a', { href: CFG.logout, text: 'Sign out' })]));
    applyDrafts();
    window.scrollTo(0, y);
  }

  if ('serviceWorker' in navigator && CFG.sw && location.protocol === 'https:') {
    navigator.serviceWorker.register(CFG.sw, { scope: CFG.scope }).catch(function () {});
  }
  window.OnikoApp = { state: st, load: load, render: render, booted: false };
  try {
    render();
  } catch (e) { recover(e); return; }
  window.OnikoApp.booted = true;
  try { sessionStorage.removeItem('oniko_fit_recover'); } catch (e) { /* private mode */ }
  load(st.date);
})();
