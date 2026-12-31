/* Office app: everything that changes lives in content.json. This file only draws it. */
(function () {
  'use strict';

  var HANDOFF = {
    channel: 'سيجنال',
    chat: '',
    shareTitle: 'أمر من مكتب المشاريع'
  };
  var LS_GATE = 'office-gate-v1';
  var LS_UNLOCK = 'office-unlock-v1';
  var LS_VISIT = 'office-visit-v1';
  var LS_NEW = 'office-new-rooms-v1';
  var UNLOCK_DAYS = 30;
  var DATA = null;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  /* content may carry <bdi> for latin product names; everything else is escaped */
  function rich(s) {
    return esc(s).replace(/&lt;bdi&gt;/g, '<bdi>').replace(/&lt;\/bdi&gt;/g, '</bdi>');
  }

  /* ---------------- tiny markdown renderer (no network, no eval) ----------------
     escape first, then render; links always open in a new tab with rel noopener.
     supports headings, bold, italic, inline code, fenced code, bullet and numbered
     lists, quotes, [text](url) and bare http(s) links, and line breaks. */
  function mdInline(s) {
    var codes = [];
    s = s.replace(/`([^`\n]+)`/g, function (_, c) { codes.push(c); return '\u0001' + (codes.length - 1) + '\u0001'; });
    s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, function (_, t, u) {
      return '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + t + '</a>';
    });
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, function (_, p, u) {
      return p + '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + u + '</a>';
    });
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
    s = s.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');
    s = s.replace(/\u0001(\d+)\u0001/g, function (_, n) { return '<code class="md-code">' + codes[+n] + '</code>'; });
    return s;
  }
  function md(src) {
    var text = String(src == null ? '' : src)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      .replace(/&lt;bdi&gt;/g, '<bdi>').replace(/&lt;\/bdi&gt;/g, '</bdi>');
    var lines = text.split(/\r?\n/);
    var out = [], i = 0;
    function isSpecial(l) {
      return /^\s*```/.test(l) || /^\s*#{1,3}\s+/.test(l) || /^\s*&gt;/.test(l) ||
        /^\s*[-*+]\s+/.test(l) || /^\s*\d+[.)]\s+/.test(l);
    }
    while (i < lines.length) {
      var ln = lines[i];
      if (/^\s*```/.test(ln)) {
        var buf = []; i++;
        while (i < lines.length && !/^\s*```/.test(lines[i])) { buf.push(lines[i]); i++; }
        i++;
        out.push('<pre class="md-pre" dir="ltr"><code>' + buf.join('\n') + '</code></pre>');
        continue;
      }
      var h = /^\s*(#{1,3})\s+(.*)$/.exec(ln);
      if (h) { var lv = h[1].length; out.push('<h' + lv + ' class="md-h" dir="auto">' + mdInline(h[2]) + '</h' + lv + '>'); i++; continue; }
      if (/^\s*&gt;/.test(ln)) {
        var qb = [];
        while (i < lines.length && /^\s*&gt;/.test(lines[i])) { qb.push(lines[i].replace(/^\s*&gt;\s?/, '')); i++; }
        out.push('<blockquote class="md-q" dir="auto">' + mdInline(qb.join('<br>')) + '</blockquote>');
        continue;
      }
      if (/^\s*[-*+]\s+/.test(ln) || /^\s*\d+[.)]\s+/.test(ln)) {
        var ordered = /^\s*\d+[.)]\s+/.test(ln);
        var items = [];
        while (i < lines.length && (ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*+]\s+/).test(lines[i])) {
          items.push('<li>' + mdInline(lines[i].replace(ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*+]\s+/, '')) + '</li>');
          i++;
        }
        out.push('<' + (ordered ? 'ol' : 'ul') + ' class="md-list" dir="auto">' + items.join('') + '</' + (ordered ? 'ol' : 'ul') + '>');
        continue;
      }
      if (/^\s*$/.test(ln)) { i++; continue; }
      var pb = [];
      while (i < lines.length && !/^\s*$/.test(lines[i]) && !isSpecial(lines[i])) { pb.push(lines[i]); i++; }
      out.push('<p class="md-p" dir="auto">' + mdInline(pb.join('<br>')) + '</p>');
    }
    return out.join('');
  }

  function store(key, value) { try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value); } catch (e) { return null; } }

  /* ---------------- order handoff (one channel object to swap) ---------------- */
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var area = document.createElement('textarea');
      area.value = text; area.setAttribute('readonly', '');
      area.style.position = 'fixed'; area.style.top = '-1000px';
      document.body.appendChild(area); area.select();
      try { document.execCommand('copy') ? resolve() : reject(new Error('copy')); }
      catch (e) { reject(e); }
      document.body.removeChild(area);
    });
  }

  function handoff(text, statusEl, doneMessage) {
    var fallback = function () {
      copyText(text).then(function () {
        if (statusEl) statusEl.textContent = 'اتنسخ. الصقه في محادثة ' + HANDOFF.channel + ' وابعته.';
      }).catch(function () {
        if (statusEl) statusEl.textContent = 'انسخ النص وابعته على ' + HANDOFF.channel + '.';
      });
      if (HANDOFF.chat) {
        var win = window.open(HANDOFF.chat, '_blank');
        if (!win) window.location.href = HANDOFF.chat;
      }
    };
    if (navigator.share) {
      navigator.share({ title: HANDOFF.shareTitle, text: text }).then(function () {
        if (statusEl) statusEl.textContent = doneMessage;
      }).catch(function (error) {
        if (error && error.name === 'AbortError') return;
        fallback();
      });
      return;
    }
    fallback();
  }

  /* ---------------- gate ---------------- */
  function hash(text) {
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) {
          return ('0' + b.toString(16)).slice(-2);
        }).join('');
      });
    }
    var h = 0;
    for (var i = 0; i < text.length; i++) { h = ((h << 5) - h + text.charCodeAt(i)) | 0; }
    return Promise.resolve('f' + h);
  }

  function locked() {
    var saved = store(LS_GATE);
    if (!saved) return 'setup';
    var until = parseInt(store(LS_UNLOCK) || '0', 10);
    if (!until || (Date.now() - until) > UNLOCK_DAYS * 864e5) return 'ask';
    return null;
  }

  function buildGate(mode) {
    var gate = document.createElement('div');
    gate.className = 'gate';
    gate.id = 'gate';
    gate.innerHTML = mode === 'setup'
      ? '<div class="gate-card"><h2>اعمل قفل بسيط للمكتب</h2>' +
        '<p>اختار رقم من ٤ أرقام هيفتح بيه المكتب على الموبايل ده. الرقم بيتحفظ على جهازك بس.</p>' +
        '<form class="gate-form" data-gate-setup><input class="gate-input" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="٤ أرقام" aria-label="الرقم السري" required>' +
        '<input class="gate-input" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="كرر الرقم" aria-label="تأكيد الرقم" required>' +
        '<p class="gate-error" role="alert"></p><button type="submit" class="gate-go">احفظ الرقم وادخل</button></form>' +
        '<p class="gate-note">القفل ده بيمنع أي حد يلاقي الموبايل مفتوح يدخل المكتب. مش تشفير ولا حماية للملفات، ومش بديل عن قفل شاشة الموبايل.</p></div>'
      : '<div class="gate-card"><h2>المكتب مقفول</h2>' +
        '<p>ادخل الرقم اللي عملته.</p>' +
        '<form class="gate-form" data-gate-ask><input class="gate-input" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="٤ أرقام" aria-label="الرقم السري" required>' +
        '<p class="gate-error" role="alert"></p><button type="submit" class="gate-go">افتح المكتب</button></form>' +
        '<p class="gate-note">القفل ده بيمنع أي حد يلاقي الموبايل مفتوح يدخل المكتب. مش تشفير ولا حماية للملفات.</p></div>';
    document.body.appendChild(gate);
    document.body.classList.add('gated');

    var form = gate.querySelector('form');
    var error = gate.querySelector('.gate-error');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var inputs = form.querySelectorAll('input');
      var first = (inputs[0].value || '').trim();
      if (!/^\d{4}$/.test(first)) { error.textContent = 'الرقم لازم يكون ٤ أرقام.'; return; }
      if (mode === 'setup') {
        var second = (inputs[1].value || '').trim();
        if (first !== second) { error.textContent = 'الرقمين مش زي بعض.'; return; }
        hash('office:' + first).then(function (digest) {
          store(LS_GATE, digest);
          store(LS_UNLOCK, String(Date.now()));
          unlock(gate);
        });
        return;
      }
      hash('office:' + first).then(function (digest) {
        if (digest === store(LS_GATE)) { store(LS_UNLOCK, String(Date.now())); unlock(gate); }
        else { error.textContent = 'الرقم مش صح.'; inputs[0].value = ''; inputs[0].focus(); }
      });
    });
    setTimeout(function () { var f = gate.querySelector('input'); if (f) f.focus(); }, 60);
  }

  function unlock(gate) {
    gate.classList.add('gone');
    document.body.classList.remove('gated');
    setTimeout(function () { if (gate.parentNode) gate.parentNode.removeChild(gate); }, 260);
  }

  function wireLockButton() {
    var btn = document.getElementById('lock-btn');
    if (!btn) return;
    btn.addEventListener('click', function () {
      store(LS_UNLOCK, '0');
      if (!document.getElementById('gate')) buildGate('ask');
    });
  }

  /* ---------------- brief: first open of the day ---------------- */
  function renderBrief(data) {
    var host = document.getElementById('brief');
    if (!host) return;
    var today = new Date().toISOString().slice(0, 10);
    var last = store(LS_VISIT);
    store(LS_VISIT, today);
    if (last === today) { host.hidden = true; return; }
    var moves = (data.brief && data.brief.moves) || [];
    var fresh = moves.filter(function (m) { return !last || (m.at || '') >= last; });
    if (!fresh.length) fresh = moves.slice(0, 2);
    if (!fresh.length) { host.hidden = true; return; }
    var waiting = (data.waiting || []).length;
    host.innerHTML = '<p class="brief-head">موجز اليوم</p><ul class="brief-list">' +
      fresh.map(function (m) { return '<li>' + md(m.text) + '</li>'; }).join('') +
      '</ul>' + (waiting ? '<p class="brief-foot">ومستني قرار منك في ' + waiting + ' حاجة.</p>' : '');
    host.hidden = false;
  }

  /* ---------------- waiting strip ---------------- */
  function renderWaiting(data) {
    var host = document.getElementById('waiting');
    if (!host) return;
    var items = data.waiting || [];
    if (!items.length) { host.hidden = true; return; }
    host.innerHTML = '<p class="waiting-head">محتاج قرار منك</p><div class="waiting-items">' +
      items.map(function (item) {
        return '<button type="button" class="waiting-item" data-report="' + esc(item.room) + '">' +
          '<span class="waiting-dot" aria-hidden="true"></span>' + md(item.text) + '</button>';
      }).join('') + '</div>';
    host.hidden = false;
  }

  /* ---------------- progress ---------------- */
  var AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
  function ar(n) {
    return String(n).replace(/[0-9]/g, function (d) { return AR_DIGITS[+d]; });
  }
  function progressLabel(p) {
    if (!p || !p.total) return '';
    var unit = (p.total !== 1 && p.total !== 2 && p.unitPlural) ? p.unitPlural : (p.unit || '');
    return ar(p.done) + ' من ' + ar(p.total) + (unit ? ' ' + unit : '');
  }
  var AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  function fillDate() {
    var el = document.getElementById('close-date');
    if (!el) return;
    var d = new Date();
    el.textContent = ar(d.getDate()) + ' ' + AR_MONTHS[d.getMonth()] + ' ' + ar(d.getFullYear());
  }
  function progressBar(p, cls) {
    if (!p || !p.total) return '';
    var pct = Math.max(0, Math.min(100, Math.round((p.done / p.total) * 100)));
    return '<span class="' + (cls || 'prog') + '" role="img" aria-label="' + esc(progressLabel(p)) + '">' +
      '<span class="prog-track"><span class="prog-fill" style="width:' + pct + '%"></span></span>' +
      '<span class="prog-num">' + esc(progressLabel(p)) + '</span></span>';
  }

  /* ---------------- zones over the video ---------------- */
  function renderZones(data) {
    var host = document.getElementById('zones');
    if (!host) return;
    var html = '';
    (data.rooms || []).forEach(function (room) {
      if (!room.zone) return;
      var z = room.zone, h = room.hotspot || [50, 55];
      html += '<div class="floor" data-report="' + esc(room.id) + '" style="left:' + z[0] + '%;top:' + z[1] + '%;width:' + z[2] + '%;height:' + z[3] + '%">' +
        '<span class="door" aria-hidden="true"></span>' +
        '<span class="floor-label">' + esc(room.name) + '</span>' +
        (room.progress ? '<span class="floor-prog">' + progressBar(room.progress, 'prog prog-mini') + '</span>' : '') +
        '<span class="hotspot" aria-hidden="true" style="left:' + h[0] + '%;top:' + h[1] + '%"></span>' +
        '</div>';
    });
    if (data.ceo && data.ceo.zone) {
      var c = data.ceo.zone;
      html += '<div class="floor ceo-floor" style="left:' + c[0] + '%;top:' + c[1] + '%;width:' + c[2] + '%;height:' + c[3] + '%">' +
        '<span class="floor-label ceo-label">' +
        (data.ceo.name ? '<b class="ceo-name">' + esc(data.ceo.name) + '</b>' : '') +
        '<span class="ceo-role">' + esc(data.ceo.label) + '</span></span></div>';
    }
    host.innerHTML = html;
  }

  function renderVacant(data) {
    var host = document.getElementById('vacant');
    if (!host) return;
    var made = {};
    try { made = JSON.parse(store(LS_NEW) || '{}'); } catch (e) { made = {}; }
    host.innerHTML = (data.vacant || []).map(function (v) {
      var state = made[v.id] ? 'قيد التأسيس' : 'فاضية';
      return '<button type="button" class="vacant-room" data-new-room="' + esc(v.id) + '" data-new-label="' + esc(v.name) + '">' +
        '<span class="vno">' + esc(v.name) + '</span><span class="vstate">' + esc(state) + '</span></button>';
    }).join('');
  }

  /* ---------------- reports ---------------- */

  function arDate(iso) {
    var D = '\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669';
    var M = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
    var str = String(iso || '');
    var m = str.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return '';
    var day = String(parseInt(m[3], 10)).replace(/[0-9]/g, function (c) { return D[+c]; });
    var mon = M[parseInt(m[2], 10) - 1] || '';
    return day + ' ' + mon;
  }


  var QC_LS = 'office-qc-errors-v1';
  function qcLoad() {
    try { return JSON.parse(window.localStorage.getItem(QC_LS) || '[]') || []; } catch (e) { return []; }
  }
  function qcSave(list) {
    try { window.localStorage.setItem(QC_LS, JSON.stringify((list || []).slice(-60))); } catch (e) {}
  }
  function qcSplit(text) {
    var t = String(text || '');
    var i = t.indexOf(':');
    if (i > 0 && i < 60) return { project: t.slice(0, i).trim(), body: t.slice(i + 1).trim() };
    return { project: '', body: t };
  }
  function errorsBlock(room) {
    if (room.id !== 'qc') return '';
    var list = qcLoad();
    var items = list.map(function (e) {
      var parts = qcSplit(e.text);
      var st = e.status || 'مفتوح'; if (st === 'مفتوح' && e.at && String(e.at) <= '2026-12-22') st = 'بيتصلح — لوكا استلمته';
      var cls = st === 'اتصلح' ? 'is-done' : (st.indexOf('بيتصلح') === 0 ? 'is-work' : 'is-open');
      return '<li class="err-item">' +
        (parts.project ? '<span class="err-proj">' + esc(parts.project) + '</span>' : '') +
        '<p class="err-text">' + esc(parts.body) + '</p>' +
        '<span class="err-meta">' + (e.at ? 'سُجّل ' + arDate(e.at) + ' · ' : '') +
        '<b class="err-state ' + cls + '">' + esc(st) + '</b></span></li>';
    }).join('');
    var done = list.filter(function (e) { return e.status === 'اتصلح'; }).length;
    var head = list.length
      ? '<div class="report-prog"><p class="report-prog-head">التقدم</p>' + progressBar({ done: done, total: list.length, unit: 'خطأ', unitPlural: 'أخطاء' }, 'prog prog-wide') + '</div>'
      : '';
    var body = list.length
      ? '<div class="err-list"><p class="shelf-head">الأخطاء المسجّلة</p><ul class="err-items">' + items + '</ul></div>'
      : '<div class="err-list"><p class="shelf-head">الأخطاء المسجّلة</p><p class="err-empty">مفيش أخطاء متاحة دلوقتي. افتح الصفحة وأنت متصل عشان تجيب القائمة.</p></div>';
    return head + body;
  }
  function refreshQcErrors() {
    var cfg = DATA && DATA.team_orders;
    if (!cfg || !cfg.endpoint) return;
    var url = cfg.endpoint + '?api=status&token=' + encodeURIComponent(cfg.read_key || '') + '&id_token=' + encodeURIComponent(idToken() || '') + '&room=qc&n=' + Date.now();
    fetch(url, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (res) {
      if (!res || !res.ok || !res.orders) return;
      var list = res.orders.filter(function (o) { return o.room === 'qc'; })
        .sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); });
      var before = {};
      qcLoad().forEach(function (e) { before[e.id] = e.status; });
      var fresh = list.filter(function (e) { return !before[e.id]; }).length;
      var moved = list.filter(function (e) { return before[e.id] && before[e.id] !== e.status; }).length;
      if (before && Object.keys(before).length && (fresh || moved)) {
        notify('تصحيح الأخطاء', (fresh ? fresh + ' خطأ جديد' : '') + (fresh && moved ? ' · ' : '') + (moved ? moved + ' اتغيّر حالته' : ''), 'qc');
      }
      qcSave(list);
      var host = document.getElementById('report-qc');
      if (host) {
        var tmp = document.createElement('div');
        tmp.innerHTML = errorsBlock({ id: 'qc' });
        var old = host.querySelector('.err-list');
        var oldProg = host.querySelector('.report-prog');
        if (oldProg && oldProg.parentNode) oldProg.parentNode.removeChild(oldProg);
        if (old && old.parentNode) old.parentNode.replaceChild(tmp.querySelector('.err-list'), old);
        else {
          var order = host.querySelector('.team-order');
          if (order && order.parentNode) order.parentNode.insertBefore(tmp.firstChild, order);
        }
      }
    }).catch(function () {});
  }
  function reportHtml(room) {
    var rows = (room.report || []).map(function (pair) {
      return '<div><dt>' + esc(pair[0]) + '</dt><dd>' + md(pair[1]) + '</dd></div>';
    }).join('');
    var shelf = '';
    if (room.deliverables && room.deliverables.length) {
      shelf = '<div class="shelf"><p class="shelf-head">شلفة التسليمات</p><ul class="shelf-list">' +
        room.deliverables.map(function (d) {
          if (d.href) {
            return '<li><a class="shelf-link" href="' + esc(d.href) + '" target="_blank" rel="noopener noreferrer">' +
              esc(d.title) + '<span class="shelf-arrow" aria-hidden="true">↗</span></a>' +
              (d.note ? '<span class="shelf-note">' + esc(d.note) + '</span>' : '') +
              (d.date ? '<span class="shelf-date">' + esc(d.date) + '</span>' : '') + '</li>';
          }
          return '<li><span class="shelf-link is-pending">' + esc(d.title) + '</span>' +
            (d.note ? '<span class="shelf-note">' + esc(d.note) + '</span>' : '') +
            (d.date ? '<span class="shelf-date">' + esc(d.date) + '</span>' : '') + '</li>';
        }).join('') + '</ul></div>';
    }
    var chapters = '';
    if (room.chapters && room.chapters.length) {
      chapters = '<div class="film-chapters"><p class="shelf-head">الفصول</p><ul class="chap-list">' +
        room.chapters.map(function (c) {
          var cls = c.status === 'معتمد' ? 'is-done' : (c.status === 'قيد الاعتماد' ? 'is-work' : 'is-open');
          var inner = '<span class="chap-no">' + esc(c.no) + '</span>' +
            '<span class="chap-title">' + esc(c.title || '') + '</span>' +
            (c.version ? '<span class="chap-ver">' + esc(c.version) + '</span>' : '') +
            '<span class="chap-st ' + cls + '">' + esc(c.status || '') + '</span>' +
            ([c.date, c.dur].filter(Boolean).length ? '<span class="chap-date">' + esc([c.date, c.dur].filter(Boolean).join(' · ')) + '</span>' : '') +
            (c.up ? '<span class="chap-date">اترفع ' + esc(c.up) + '</span>' : '');
          return '<li>' + (c.href ? '<a href="' + esc(c.href) + '" target="_blank" rel="noopener noreferrer">' + inner + '</a>' : '<span class="chap-flat">' + inner + '</span>') + '</li>';
        }).join('') + '</ul></div>';
    }
    var prog = room.progress && room.progress.total
      ? '<div class="report-prog"><p class="report-prog-head">التقدم</p>' + progressBar(room.progress, 'prog prog-wide') + '</div>'
      : '';
    return '<div class="report" id="report-' + esc(room.id) + '" role="dialog" aria-modal="true" aria-labelledby="report-title-' + esc(room.id) + '" hidden>' +
      '<div class="report-card">' +
        '<div class="report-head">' +
          '<span class="report-avatar" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.4"/><path d="M5 20c0-3.6 3.1-5.6 7-5.6s7 2 7 5.6"/></svg></span>' +
          '<div><strong id="report-title-' + esc(room.id) + '">تقرير ' + esc(room.worker.who) + '</strong><span>' + esc(room.worker.role) + ' · ' + esc(room.name) + '</span></div>' +
          '<button type="button" class="report-close" data-close aria-label="اقفل التقرير">×</button>' +
        '</div>' +
        '<dl class="report-fields">' + rows + '</dl>' +
        chapters + prog + shelf +
        errorsBlock(room) +
        '<div class="team-order" data-team-order="' + esc(room.id) + '">' +
          '<label class="cmd-label" for="to-' + esc(room.id) + '">أمر للفريق</label>' +
          '<textarea class="to-input" id="to-' + esc(room.id) + '" maxlength="500" rows="2" placeholder="اكتب الأمر للفريق في الغرفة دي"></textarea>' +
          '<div class="to-attach-row">' +
          '<button type="button" class="to-attach" data-photo="' + esc(room.id) + '" aria-label="صورة"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l1.6-2h6.8L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.2"/></svg><span>صورة</span></button>' +
          '<button type="button" class="to-attach" data-file="' + esc(room.id) + '" aria-label="ملف"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5 12.6 19a4.2 4.2 0 0 1-6-6l7.4-7.4a2.9 2.9 0 0 1 4.1 4.1L10.7 16a1.6 1.6 0 0 1-2.3-2.3l6.6-6.6"/></svg><span>ملف</span></button>' +
          '<input type="file" accept="image/*" capture="environment" hidden data-photo-input="' + esc(room.id) + '">' +
          '<input type="file" hidden data-file-input="' + esc(room.id) + '">' +
          '<span class="to-chip" data-file-chip="' + esc(room.id) + '" hidden></span>' +
        '</div>' +
        '<div class="to-row"><button type="button" class="to-send" data-send-order="' + esc(room.id) + '">ابعت الأمر</button>' +
          '<span class="to-state" data-order-state="' + esc(room.id) + '"></span></div>' +
          '<div class="to-signin" data-signin="' + esc(room.id) + '" hidden></div>' +
          '<div class="to-file-show" data-file-show="' + esc(room.id) + '"></div>' +
          '<p class="to-note">أول مرة بس: سجّل دخولك بجوجل عشان الأمر يتبعت. القراءة وكل حاجة تانية من غير تسجيل دخول.</p>' +
        '</div>' +
        '<button type="button" class="report-order" data-order-for="' + esc(room.id) + '">أعطي ' + esc(room.worker.who) + ' أمر</button>' +
        '<p class="report-sign">— ' + esc(room.worker.who) + '</p>' +
        '<p class="report-foot">الكلام ده نفس حالة الغرفة، بس بصوت اللي شغّال جواها.</p>' +
      '</div></div>';
  }

  function vacantReport(data, id, label) {
    var rows = (data.vacant_report || []).map(function (pair) {
      return '<div><dt>' + esc(pair[0]) + '</dt><dd>' + esc(pair[1]) + '</dd></div>';
    }).join('');
    return '<div class="report" id="report-' + esc(id) + '" role="dialog" aria-modal="true" aria-labelledby="report-title-' + esc(id) + '" hidden>' +
      '<div class="report-card">' +
        '<div class="report-head">' +
          '<span class="report-avatar" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="2 3"/></svg></span>' +
          '<div><strong id="report-title-' + esc(id) + '">' + esc(label) + '</strong><span>غرفة من غير مشروع</span></div>' +
          '<button type="button" class="report-close" data-close aria-label="اقفل التقرير">×</button>' +
        '</div>' +
        '<dl class="report-fields">' + rows + '</dl>' +
      '</div></div>';
  }

  function renderReports(data) {
    var host = document.getElementById('reports');
    if (!host) return;
    var html = (data.rooms || []).map(reportHtml).join('');
    html += (data.vacant || []).map(function (v) { return vacantReport(data, v.id, v.name); }).join('');
    host.innerHTML = html;
  }

  /* ---------------- rooms guide below the scene ---------------- */
  function renderGuide(data) {
    var host = document.getElementById('rooms-list');
    if (!host) return;
    host.innerHTML = (data.rooms || []).map(function (room) {
      var fields = (room.fields || []).map(function (pair) {
        return '<div><dt>' + esc(pair[0]) + '</dt><dd>' + md(pair[1]) + '</dd></div>';
      }).join('');
      var prog = room.progress && room.progress.total
        ? '<div class="guide-prog">' + progressBar(room.progress, 'prog prog-wide') + '</div>' : '';
      var rIcon = '<span class="room-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="7" width="18" height="13" rx="2"></rect><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"></path></svg></span>';
      return '<details class="room ' + esc(room.tone || '') + '" id="room-' + esc(room.id) + '">' +
        '<summary>' + rIcon + '<span class="room-label"><span class="room-number">غرفة ' + esc(room.no) + '</span><strong>' + esc(room.name) + '</strong></span>' +
        '<span class="status">' + esc(room.status) + '</span><span class="chevron" aria-hidden="true"></span></summary>' +
        '<div class="room-body">' + prog +
        '<button type="button" class="scene-btn" data-report="' + esc(room.id) + '" aria-haspopup="dialog">' +
        '<span class="scene-hint">افتح التقرير</span></button>' +
        '<dl class="fields">' + fields + '</dl>' +
        orderBox(room) + '</div></details>';
    }).join('');
  }

  function orderBox(room) {
    var k = room.id + '-cmd';
    return '<div class="cmd" data-room-name="' + esc(room.name) + '" data-worker="' + esc(room.worker.who) + '">' +
      '<label class="cmd-label" for="to-' + esc(k) + '">أمر ل' + esc(room.worker.who) + '</label>' +
      '<textarea id="to-' + esc(k) + '" class="cmd-input" rows="2" maxlength="500" placeholder="اكتب الأمر هنا، وأنا أوصّلهولك."></textarea>' +
      '<div class="to-attach-row">' +
      '<button type="button" class="to-attach" data-photo="' + esc(k) + '" aria-label="صورة"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l1.6-2h6.8L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.2"/></svg><span>صورة</span></button>' +
      '<button type="button" class="to-attach" data-file="' + esc(k) + '" aria-label="ملف"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5 12.6 19a4.2 4.2 0 0 1-6-6l7.4-7.4a2.9 2.9 0 0 1 4.1 4.1L10.7 16a1.6 1.6 0 0 1-2.3-2.3l6.6-6.6"/></svg><span>ملف</span></button>' +
      '<input type="file" accept="image/*" capture="environment" hidden data-photo-input="' + esc(k) + '">' +
      '<input type="file" hidden data-file-input="' + esc(k) + '">' +
      '<span class="to-chip" data-file-chip="' + esc(k) + '" hidden></span>' +
      '</div>' +
      '<div class="cmd-row"><button type="button" class="cmd-send" data-cmd-send="' + esc(k) + '">ابعت الأمر</button>' +
      '<button type="button" class="cmd-copy" data-cmd-copy>انسخ</button></div>' +
      '<p class="cmd-status" data-order-state="' + esc(k) + '" role="status"></p>' +
      '<div class="to-signin" data-signin="' + esc(k) + '" hidden></div>' +
      '<div class="to-file-show" data-file-show="' + esc(k) + '"></div>' +
      '<p class="cmd-note">الأمر بيتبعت من هنا على طول ومعاه الصورة أو الملف في مرة واحدة، وبيوصلني في التطبيق، وبعد ما أشتغل عليه بيتحدّث تقرير العامل في الغرفة دي.</p></div>';
  }

  /* ---------------- new project form ---------------- */
  function openNewRoom(id, label) {
    var existing = document.getElementById('newproj');
    if (existing) existing.parentNode.removeChild(existing);
    var box = document.createElement('div');
    box.className = 'report';
    box.id = 'newproj';
    box.innerHTML = '<div class="report-card">' +
      '<div class="report-head"><span class="report-avatar" aria-hidden="true">＋</span>' +
      '<div><strong>مشروع جديد في ' + esc(label) + '</strong><span>اسم المشروع وسطر واحد عنه</span></div>' +
      '<button type="button" class="report-close" data-close aria-label="اقفل">×</button></div>' +
      '<form class="newproj-form"><label class="cmd-label" for="np-name">اسم المشروع</label>' +
      '<input id="np-name" class="np-input" maxlength="60" required placeholder="مثال: متجر القهوة">' +
      '<label class="cmd-label" for="np-line">سطر عنه</label>' +
      '<textarea id="np-line" class="np-input" rows="2" maxlength="160" required placeholder="فكرة المشروع في سطر"></textarea>' +
      '<p class="cmd-status" role="status"></p>' +
      '<button type="submit" class="cmd-send">ابعت للمكتب</button>' +
      '<p class="cmd-note">الفورم مش بيسجّل حاجة لوحده. بيبعت الطلب على ' + HANDOFF.channel + '، والغرفة تفضل «قيد التأسيس» لحد ما أرد عليك.</p></form></div>';
    document.body.appendChild(box);
    document.body.classList.add('locked');
    box.hidden = false;
    var form = box.querySelector('form');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var name = (box.querySelector('#np-name').value || '').trim();
      var line = (box.querySelector('#np-line').value || '').trim();
      var status = box.querySelector('.cmd-status');
      if (!name || !line) { status.textContent = 'اكتب الاسم والسطر.'; return; }
      var text = 'مشروع جديد - ' + label + ': ' + name + ' — ' + line;
      var made = {};
      try { made = JSON.parse(store(LS_NEW) || '{}'); } catch (e) { made = {}; }
      made[id] = name;
      store(LS_NEW, JSON.stringify(made));
      handoff(text, status, 'اتبعت. الغرفة هتفضل قيد التأسيس لحد ما أرد عليك.');
      renderVacant(DATA);
    });
    var first = box.querySelector('input');
    if (first) first.focus();
  }

  /* ---------------- report open/close + order + new room wiring ---------------- */
  function wireUi() {
    var openReport = null, lastFocus = null;
    function closeReport() {
      if (!openReport) return;
      openReport.hidden = true; openReport = null;
      document.body.classList.remove('locked');
      if (lastFocus && lastFocus.focus) lastFocus.focus();
      lastFocus = null;
    }
    document.addEventListener('click', function (event) {
      var trigger = event.target.closest ? event.target.closest('[data-report]') : null;
      if (trigger) {
        event.preventDefault();
        var floorEl = trigger.closest ? trigger.closest('.floor') : null;
        if (floorEl) { floorEl.classList.add('is-open'); setTimeout(function () { floorEl.classList.remove('is-open'); }, 1200); }
        var target = document.getElementById('report-' + trigger.getAttribute('data-report'));
        if (!target) return;
        closeReport();
        lastFocus = trigger; openReport = target;
        target.hidden = false; document.body.classList.add('locked');
        var closer = target.querySelector('[data-close]');
        if (closer) closer.focus();
        return;
      }
      var newRoom = event.target.closest ? event.target.closest('[data-new-room]') : null;
      if (newRoom) {
        event.preventDefault();
        openNewRoom(newRoom.getAttribute('data-new-room'), newRoom.getAttribute('data-new-label'));
        return;
      }
      if (event.target.closest && event.target.closest('[data-close]')) {
        event.preventDefault();
        var card = event.target.closest('.report');
        if (card && card.id === 'newproj') { card.parentNode.removeChild(card); document.body.classList.remove('locked'); return; }
        closeReport(); return;
      }
      if (openReport && event.target === openReport) closeReport();
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        var np = document.getElementById('newproj');
        if (np) { np.parentNode.removeChild(np); document.body.classList.remove('locked'); return; }
        closeReport();
      }
    });
    document.addEventListener('click', function (event) {
      var send = event.target.closest ? event.target.closest('[data-cmd-send]') : null;
      var copy = event.target.closest ? event.target.closest('[data-cmd-copy]') : null;
      if (!send && !copy) return;
      var box = (send || copy).closest('.cmd');
      if (!box) return;
      var field = box.querySelector('.cmd-input');
      var order = (field && field.value ? field.value : '').trim();
      var status = box.querySelector('.cmd-status');
      if (!order) { if (field) field.focus(); if (status) status.textContent = 'اكتب الأمر الأول.'; return; }
      var text = 'أمر لمكتب المشاريع - غرفة ' + (box.getAttribute('data-room-name') || '') + ' (' + (box.getAttribute('data-worker') || '') + '): ' + order;
      if (copy) {
        copyText(text).then(function () { if (status) status.textContent = 'اتنسخ. الصقه في محادثة ' + HANDOFF.channel + '.'; })
          .catch(function () { if (status) status.textContent = 'انسخ الأمر من الخانة.'; });
        return;
      }
      var key = send ? send.getAttribute('data-cmd-send') : '';
      if (!key) { if (status) status.textContent = 'جرّب تاني.'; return; }
      sendOrder(key, order, send);
    });
    var orderFromReport = document.querySelectorAll('.report');
    document.addEventListener('click', function (event) {
      var btn = event.target.closest ? event.target.closest('[data-order-for]') : null;
      if (!btn) return;
      var id = btn.getAttribute('data-order-for');
      var guide = document.getElementById('room-' + id);
      var box = guide ? guide.querySelector('.cmd') : null;
      var card = btn.closest('.report');
      if (card) { card.hidden = true; document.body.classList.remove('locked'); }
      if (guide) guide.open = true;
      if (box) {
        box.scrollIntoView({ block: 'center', behavior: 'smooth' });
        var f = box.querySelector('.cmd-input');
        if (f) f.focus();
      }
    });
  }

  function b64Blob(b64, type) {
    var bin = atob(b64), n = bin.length, arr = new Uint8Array(n);
    for (var i = 0; i < n; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: type });
  }
  function wireMedia() {
    try {
      var still = document.querySelector('.scene-still');
      if (still && window.OFFICE_STILL) still.src = URL.createObjectURL(b64Blob(window.OFFICE_STILL, 'image/jpeg'));
      var vid = document.querySelector('.scene-video');
      if (vid && window.OFFICE_CLIP) {
        vid.src = URL.createObjectURL(b64Blob(window.OFFICE_CLIP, 'video/mp4'));
        vid.load();
      }
    } catch (e) {}
  }



  /* ---------------- in-app notifications ---------------- */
  var LS_NOTIFY = 'office-notify-v1';
  var notifyMuted = false;
  try { notifyMuted = window.localStorage.getItem(LS_NOTIFY) === 'off'; } catch (e) {}
  var audioCtx = null;
  function chime() {
    if (notifyMuted) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      var t0 = audioCtx.currentTime;
      [880, 1174].forEach(function (freq, i) {
        var o = audioCtx.createOscillator();
        var g = audioCtx.createGain();
        o.type = 'sine';
        o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, t0 + i * 0.16);
        g.gain.exponentialRampToValueAtTime(0.14, t0 + i * 0.16 + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.16 + 0.34);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(t0 + i * 0.16); o.stop(t0 + i * 0.16 + 0.36);
      });
    } catch (e) {}
  }
  function bannerHost() {
    var host = document.getElementById('toasts');
    if (!host) {
      host = document.createElement('div');
      host.id = 'toasts';
      host.className = 'toasts';
      host.setAttribute('role', 'status');
      host.setAttribute('aria-live', 'polite');
      document.body.appendChild(host);
    }
    return host;
  }
  function notify(title, body, room) {
    chime();
    var host = bannerHost();
    var el = document.createElement('button');
    el.type = 'button';
    el.className = 'toast';
    el.innerHTML = '<strong>' + esc(title) + '</strong>' + (body ? '<span>' + esc(body) + '</span>' : '');
    if (room) {
      el.addEventListener('click', function () {
        var target = document.querySelector('[data-report="' + room + '"]');
        if (target) target.click();
        el.remove();
      });
    }
    host.appendChild(el);
    setTimeout(function () { el.classList.add('is-out'); }, 6000);
    setTimeout(function () { if (el.parentNode) el.remove(); }, 6800);
  }
  function urlB64ToUint8Array(base64String) {
    var padding = '='.repeat((4 - base64String.length % 4) % 4);
    var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    var raw = window.atob(base64);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; ++i) out[i] = raw.charCodeAt(i);
    return out;
  }
  function subscribePush() {
    var cfg = DATA && DATA.team_orders;
    if (!cfg || !cfg.vapid || !cfg.endpoint) return;
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    navigator.serviceWorker.ready.then(function (reg) {
      return reg.pushManager.getSubscription().then(function (existing) {
        if (existing) return existing;
        return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(cfg.vapid) });
      });
    }).then(function (sub) {
      var j = sub.toJSON ? sub.toJSON() : { endpoint: sub.endpoint, keys: {} };
      return fetch(cfg.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ id_token: idToken(), type: 'subscribe', sub: { endpoint: j.endpoint, keys: j.keys } })
      });
    }).catch(function () {});
  }
  function wireNotifyToggle() {
    var btn = document.getElementById('notify-btn');
    if (!btn) return;
    function paint() {
      btn.setAttribute('aria-pressed', notifyMuted ? 'false' : 'true');
      btn.classList.toggle('is-off', notifyMuted);
      var t = btn.querySelector('.sound-txt');
      if (t) t.textContent = notifyMuted ? 'تنبيه مقفول' : 'تنبيه';
    }
    paint();
    btn.addEventListener('click', function () {
      var perm = window.Notification ? Notification.permission : 'unsupported';
      if (perm === 'default' && window.Notification && Notification.requestPermission) {
        Notification.requestPermission().then(function (res) {
          if (res === 'granted') { notifyMuted = false; try { window.localStorage.setItem(LS_NOTIFY, 'on'); } catch (e) {} subscribePush(); paint(); chime(); }
          else { paint(); }
        });
        return;
      }
      if (perm === 'granted') subscribePush();
      notifyMuted = !notifyMuted;
      try { window.localStorage.setItem(LS_NOTIFY, notifyMuted ? 'off' : 'on'); } catch (e) {}
      paint();
      if (!notifyMuted) chime();
    });
    if (window.Notification && Notification.permission === 'granted') subscribePush();
  }
  /* ---------------- Google sign-in (only for sending an order) ---------------- */
  var LS_IDT = 'office-id-token-v1';
  var gisLoading = null;
  function idToken() {
    try {
      var rec = JSON.parse(window.sessionStorage.getItem(LS_IDT) || 'null');
      if (rec && rec.t && rec.exp && rec.exp > Date.now() + 60000) return rec.t;
    } catch (e) {}
    return '';
  }
  function idTokenSet(t) {
    var exp = Date.now() + 50 * 60000;
    try {
      var parts = String(t).split('.');
      if (parts.length === 3) {
        var payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
        if (payload && payload.exp) exp = payload.exp * 1000;
      }
    } catch (e) {}
    try { window.sessionStorage.setItem(LS_IDT, JSON.stringify({ t: t, exp: exp })); } catch (e) {}
  }
  function idTokenClear() { try { window.sessionStorage.removeItem(LS_IDT); } catch (e) {} }
  function injectSigninStyle() {
    if (document.getElementById('office-signin-style')) return;
    var st = document.createElement('style');
    st.id = 'office-signin-style';
    st.textContent = '.to-signin{margin:10px 0;display:flex;justify-content:center}.to-signin[hidden]{display:none}.to-note{margin:6px 0 0;font-size:12px;line-height:1.8;color:#96A8A2}';
    document.head.appendChild(st);
  }

  function loadGis() {
    if (window.google && window.google.accounts && window.google.accounts.id) return Promise.resolve(true);
    if (gisLoading) return gisLoading;
    gisLoading = new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true; s.defer = true;
      s.onload = function () { resolve(!!(window.google && window.google.accounts && window.google.accounts.id)); };
      s.onerror = function () { resolve(false); };
      document.head.appendChild(s);
    });
    return gisLoading;
  }
  function signIn(container) {
    var cfg = DATA && DATA.team_orders;
    return loadGis().then(function (ok) {
      if (!ok || !cfg || !cfg.client_id) return '';
      return new Promise(function (resolve) {
        var done = false;
        try {
          google.accounts.id.initialize({
            client_id: cfg.client_id,
            auto_select: false,
            cancel_on_tap_outside: true,
            callback: function (res) {
              if (res && res.credential) { idTokenSet(res.credential); done = true; resolve(res.credential); }
            }
          });
          if (container) {
            container.innerHTML = '';
            container.hidden = false;
            google.accounts.id.renderButton(container, { theme: 'outline', size: 'large', text: 'signin_with', locale: 'ar', width: 240 });
          }
          google.accounts.id.prompt();
        } catch (e) { resolve(''); }
        setTimeout(function () { if (!done) resolve(''); }, 180000);
      });
    });
  }

  /* ---------------- orders to the team ---------------- */
  var ORDERS_LS = 'office-team-orders-v1';
  function ordersLoad() {
    try { return JSON.parse(window.localStorage.getItem(ORDERS_LS) || '[]') || []; } catch (e) { return []; }
  }
  function ordersSave(list) {
    try { window.localStorage.setItem(ORDERS_LS, JSON.stringify(list.slice(-40))); } catch (e) {}
  }
  function arTime(iso) {
    try {
      var d = new Date(iso);
      var h = d.getHours(), m = d.getMinutes();
      return ar((h % 12) || 12) + ':' + (m < 10 ? '٠' + ar(m) : ar(m)) + ' ' + (h < 12 ? 'ص' : 'م');
    } catch (e) { return ''; }
  }
  function roomLabel(id) {
    var r = (DATA && DATA.rooms || []).filter(function (x) { return x.id === id; })[0];
    return r ? r.name : id;
  }
  function orderKeyRoom(key) { return String(key).replace(/-cmd$/, ''); }
  function orderStateEl(room) { return document.querySelector('[data-order-state="' + room + '"]'); }
  function showOrder(room, rec) {
    var el = orderStateEl(room);
    if (!el) return;
    if (!rec) { el.textContent = ''; el.className = 'to-state'; return; }
    if (rec.state === 'pending') { el.textContent = 'لسه ما وصلش. جرّب تاني.'; el.className = 'to-state is-fail'; return; }
    var label = rec.status === 'تم' ? 'تم' : (rec.status === 'قيد التنفيذ' ? 'قيد التنفيذ' : (rec.status === 'خلص' ? 'خلص' : 'وصل'));
    el.textContent = label + (rec.at ? ' · ' + arTime(rec.at) : '');
    el.className = 'to-state is-' + (label === 'وصل' ? 'sent' : (label === 'خلص' || label === 'تم') ? 'done' : 'work');
    var holder = document.querySelector('[data-file-show="' + room + '"]');
    if (holder) {
      holder.innerHTML = '';
      if (rec.file_id) {
        var a = document.createElement('a');
        a.href = rec.file_url || ('https://drive.google.com/open?id=' + encodeURIComponent(rec.file_id));
        a.target = '_blank'; a.rel = 'noopener';
        var im = document.createElement('img');
        im.className = 'to-thumb'; im.loading = 'lazy'; im.alt = rec.file_name || 'مرفق الأمر';
        im.src = 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(rec.file_id) + '&sz=w400';
        a.appendChild(im); holder.appendChild(a);
      }
    }
  }
  function refreshOrderStates() {
    var cfg = DATA && DATA.team_orders;
    var list = ordersLoad();
    if (!cfg || !cfg.endpoint || !list.length) return;
    var ids = list.filter(function (r) { return r.id; }).map(function (r) { return r.id; });
    if (!ids.length) return;
    var url = cfg.endpoint + '?api=status&token=' + encodeURIComponent(cfg.read_key || '') + '&id_token=' + encodeURIComponent(idToken() || '') + '&ids=' + encodeURIComponent(ids.join(','));
    fetch(url, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (res) {
      if (!res || !res.ok || !res.orders) return;
      var byId = {};
      res.orders.forEach(function (o) { byId[o.id] = o; });
      var changed = false;
      list.forEach(function (rec) {
        var o = rec.id && byId[rec.id];
        if (o && o.file_id && o.file_id !== rec.file_id) { rec.file_id = o.file_id; rec.file_url = o.file_url || ''; rec.file_name = o.file_name || ''; changed = true; }
        if (o && o.status && o.status !== rec.status) {
          var prev = rec.status;
          rec.status = o.status; rec.at = o.at || rec.at; changed = true;
          if (prev) notify('تحديث على أمر', roomLabel(orderKeyRoom(rec.room)) + ': ' + o.status, rec.room);
        }
      });
      if (changed) ordersSave(list);
      list.forEach(function (rec) { if (rec.id) showOrder(rec.room, rec); });
    }).catch(function () {});
  }

  /* ---------------- attachments: a photo or a file travels with the order ---------------- */
  var MAX_FILE_BYTES = 8 * 1024 * 1024;
  var MAX_IMAGE_EDGE = 1600;
  var attachments = {};
  function paintChip(room) {
    var el = document.querySelector('[data-file-chip="' + room + '"]');
    if (!el) return;
    var a = attachments[room];
    if (!a) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = '<span>' + esc(a.name) + '</span><button type="button" data-file-clear="' + esc(room) + '" aria-label="اشيل المرفق">×</button>';
  }
  function clearAttachment(room) {
    delete attachments[room];
    var ph = document.querySelector('[data-photo-input="' + room + '"]');
    var fi = document.querySelector('[data-file-input="' + room + '"]');
    if (ph) ph.value = '';
    if (fi) fi.value = '';
    paintChip(room);
  }
  function attachState(room, msg, cls) {
    var el = orderStateEl(room);
    if (el) { el.innerHTML = md(msg); el.className = 'to-state ' + (cls || ''); }
  }
  function b64FromDataUrl(u) { var i = String(u || '').indexOf(','); return i >= 0 ? String(u).slice(i + 1) : ''; }
  function shrinkImage(file, cb) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      try {
        var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        var s = Math.min(1, MAX_IMAGE_EDGE / Math.max(w, h));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * s));
        c.height = Math.max(1, Math.round(h * s));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        cb(b64FromDataUrl(c.toDataURL('image/jpeg', 0.82)));
      } catch (e) { URL.revokeObjectURL(url); cb(''); }
    };
    img.onerror = function () { URL.revokeObjectURL(url); cb(''); };
    img.src = url;
  }
  function readAttachment(room, file, isImage) {
    if (!file) return;
    var name = String(file.name || (isImage ? 'صورة.jpg' : 'ملف')).slice(0, 120);
    var mime = String(file.type || (isImage ? 'image/jpeg' : 'application/octet-stream'));
    if (!isImage && file.size > MAX_FILE_BYTES) {
      clearAttachment(room);
      attachState(room, 'الملف أكبر من ٨ ميجا. صغّره شوية وجرّب تاني.', 'is-fail');
      return;
    }
    attachState(room, 'بنجهّز المرفق…', 'is-sending');
    var done = function (b64) {
      if (!b64) { attachState(room, 'مقدرتش أقرا الملف ده.', 'is-fail'); return; }
      attachments[room] = { name: name, mime: isImage ? 'image/jpeg' : mime, b64: b64 };
      paintChip(room);
      attachState(room, 'المرفق جاهز. اكتب الأمر وابعته في مرة واحدة.', '');
    };
    if (isImage) { shrinkImage(file, done); return; }
    var fr = new FileReader();
    fr.onload = function () { done(b64FromDataUrl(fr.result)); };
    fr.onerror = function () { done(''); };
    fr.readAsDataURL(file);
  }
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var ph = t.closest('[data-photo]');
    if (ph) { var i1 = document.querySelector('[data-photo-input="' + ph.getAttribute('data-photo') + '"]'); if (i1) i1.click(); return; }
    var fi = t.closest('[data-file]');
    if (fi) { var i2 = document.querySelector('[data-file-input="' + fi.getAttribute('data-file') + '"]'); if (i2) i2.click(); return; }
    var cl = t.closest('[data-file-clear]');
    if (cl) { clearAttachment(cl.getAttribute('data-file-clear')); }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    var ph = t.getAttribute('data-photo-input');
    var fi = t.getAttribute('data-file-input');
    if (ph && t.files && t.files[0]) readAttachment(ph, t.files[0], true);
    if (fi && t.files && t.files[0]) readAttachment(fi, t.files[0], false);
  });


  /* network helpers: never hide the real failure */
  function readJson_(r) {
    return r.text().then(function (t) {
      try { return JSON.parse(t); }
      catch (e) { return { ok: false, error: 'http', status: r.status, snippet: String(t || '').replace(/\s+/g, ' ').slice(0, 90) }; }
    });
  }
  function postJson_(url, body, ms) {
    var ctl = null, timer = null;
    var opts = { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) };
    try {
      ctl = new AbortController();
      opts.signal = ctl.signal;
      timer = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, ms || 60000);
    } catch (e) {}
    return fetch(url, opts).then(function (r) { if (timer) clearTimeout(timer); return readJson_(r); }, function (err) { if (timer) clearTimeout(timer); throw err; });
  }
  function failText_(res, err) {
    if (err && err.name === 'AbortError') return 'الطلب خد وقت طويل وما رجعش. جرّب تاني.';
    if (!res) return 'مفيش نت. جرّب تاني.';
    if (res.error === 'http') return 'رد غير متوقع من السيرفر (كود ' + res.status + ').';
    if (res.error === 'file') return 'الملف أكبر من ٨ ميجا. صغّره وجرّب تاني.';
    if (res.error === 'rate') return 'بعثت أوامر كتير في وقت قصير. استنى شوية.';
    if (res.error === 'noinv') return 'نسخة الشيت مش جاهزة.';
    if (res.error === 'auth') return 'الجلسة انتهت. دوس ابعت تاني وسجّل دخولك.';
    return 'مقدرتش أبعت (' + String(res.error || 'unknown') + '). جرّب تاني.';
  }

  var pendingOrder = null;
  function sendOrder(room, text, btn) {
    var cfg = DATA && DATA.team_orders;
    if (!cfg || !cfg.endpoint) return;
    var clean = String(text || '').trim().slice(0, 500);
    if (!clean) return;
    var tok = idToken();
    if (tok) { postOrder(room, clean, btn, tok); return; }
    pendingOrder = { room: room, text: clean, btn: btn };
    var el = orderStateEl(room);
    if (el) { el.textContent = 'الأول سجّل دخولك بجوجل، وبعدها الأمر يتبعت لوحده.'; el.className = 'to-state is-sending'; }
    var box = document.querySelector('[data-signin="' + room + '"]');
    signIn(box).then(function (t) {
      if (box) { box.hidden = true; box.innerHTML = ''; }
      if (!t) {
        var el2 = orderStateEl(room);
        if (el2) { el2.textContent = 'محتاج تسجيل الدخول بجوجل عشان الأمر يتبعت.'; el2.className = 'to-state is-fail'; }
        return;
      }
      var p = pendingOrder || {};
      pendingOrder = null;
      if (p.text && p.room === room) postOrder(room, p.text, p.btn, t);
      subscribePush();
    });
  }
  function postOrder(room, clean, btn, tok) {
    var cfg = DATA && DATA.team_orders;
    if (!cfg || !cfg.endpoint) return;
    var rec = { room: room, text: clean, at: new Date().toISOString(), status: '', state: 'sending', id: '' };
    var list = ordersLoad(); list.push(rec); ordersSave(list);
    var el = orderStateEl(room);
    if (el) { el.textContent = 'بنبعت…'; el.className = 'to-state is-sending'; }
    if (btn) btn.disabled = true;
    postJson_(cfg.endpoint, { id_token: tok, room: orderKeyRoom(room), text: clean, file: (attachments[room] ? { name: attachments[room].name, mime: attachments[room].mime, b64: attachments[room].b64 } : null) }, 90000).then(function (res) {
      if (btn) btn.disabled = false;
      var all = ordersLoad();
      var mine = all.filter(function (r) { return r.at === rec.at && r.room === room; })[0];
      if (res && res.ok && res.id) {
        if (mine) { mine.id = res.id; mine.status = res.status || 'وصل'; mine.state = 'sent'; mine.file_url = res.file_url || ''; mine.file_id = res.file_id || ''; mine.file_name = res.file_name || ''; }
        clearAttachment(room);
        ordersSave(all);
        var ta = document.getElementById('to-' + room); if (ta) ta.value = '';
        showOrder(room, mine || rec);
        return;
      }
      if (mine) { mine.state = 'pending'; }
      ordersSave(all);
      if (res && res.error === 'auth') {
        idTokenClear();
        showOrder(room, { state: 'pending' });
        if (el) { el.textContent = 'الجلسة انتهت. دوس ابعت تاني وسجّل دخولك.'; el.className = 'to-state is-fail'; }
        return;
      }
      showOrder(room, { state: 'pending' });
      attachState(room, failText_(res), 'is-fail');
    }).catch(function (err) {
      if (btn) btn.disabled = false;
      attachState(room, failText_(null, err), 'is-fail');
      var all = ordersLoad();
      var mine = all.filter(function (r) { return r.at === rec.at && r.room === room; })[0];
      if (mine) mine.state = 'pending';
      ordersSave(all);
      showOrder(room, { state: 'pending' });
    });
  }

  /* ---------------- boot ---------------- */
  function render(data) {
    renderBrief(data);
    renderWaiting(data);
    renderZones(data);
    renderVacant(data);
    renderReports(data);
    renderGuide(data);
    try { renderChat(); } catch (e1) { window.__rcErr = String((e1 && e1.stack) || e1); }
    try { renderSheetRoom(); } catch (e2) { window.__shErr = String((e2 && e2.stack) || e2); }
    /* غرفة الأرشيف مخفية عن الزوار بقرار رمضان ٢٢ ديسمبر ٢٠٢٦ — الملفات نفسها لم تُمس */
    try { mountFeatureRooms(); } catch (e4) { window.__mountErr = String((e4 && e4.stack) || e4); }
    var plate = document.getElementById('ceo-plate');
    if (plate && data.ceo) {
      plate.innerHTML = (data.ceo.name ? '<b class="ceo-name">' + esc(data.ceo.name) + '</b>' : '') +
        '<span class="ceo-role">' + esc(data.ceo.label) + '</span>';
    }
    var scene = document.getElementById('office-scene');
    if (scene) scene.setAttribute('data-ready', '1');
    ordersLoad().forEach(function (rec) { if (rec.id || rec.state === 'pending') showOrder(rec.room, rec); });
    refreshOrderStates();
    refreshQcErrors();
    wireNotifyToggle();
    if (window.__officeTimer) clearInterval(window.__officeTimer);
    window.__officeTimer = setInterval(function () {
      if (document.visibilityState === 'visible') { refreshOrderStates(); refreshQcErrors(); if (chatOnScreen) chatLoad(); }
    }, 90000);
  }


  /* ---------------- chat room: he writes here, my replies land from the sheet ---------------- */
  var LS_CHAT = 'office-chat-v1';
  var LS_CHAT_SEEN = 'office-chat-seen-v1';
  var chatMsgs = [];
  var chatOnScreen = false;
  function chatStore() { try { return JSON.parse(localStorage.getItem(LS_CHAT) || '[]') || []; } catch (e) { return []; } }
  function chatSave(list) { try { localStorage.setItem(LS_CHAT, JSON.stringify((list || []).slice(-200))); } catch (e) {} }
  function chatNode(sel) { return document.querySelector(sel); }
  function chatClock(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var hh = d.getHours(), mm = d.getMinutes();
    return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }
  function chatBubble(m) {
    var mine = String(m.sender || 'user') === 'user';
    var html = '<div class="chat-msg ' + (mine ? 'is-user' : 'is-bot') + '">' + md(m.text || '');
    if (m.file_id) {
      html += '<a class="chat-file" href="' + esc(m.file_url || ('https://drive.google.com/open?id=' + encodeURIComponent(m.file_id))) + '" target="_blank" rel="noopener">' +
        '<img loading="lazy" alt="' + esc(m.file_name || 'مرفق') + '" src="https://drive.google.com/thumbnail?id=' + encodeURIComponent(m.file_id) + '&sz=w400"></a>';
    }
    html += '<span class="chat-meta">' + esc(chatClock(m.ts)) + '</span></div>';
    return html;
  }
  function chatPaint() {
    var list = chatNode('[data-chat-list]');
    if (!list) return;
    if (!chatMsgs.length) { list.innerHTML = '<p class="chat-empty">لسه مفيش رسائل. اكتب أول رسالة وأنا هرد عليك هنا.</p>'; return; }
    list.innerHTML = chatMsgs.map(chatBubble).join('');
    list.scrollTop = list.scrollHeight;
  }
  function chatBadge(n) {
    var b = chatNode('[data-chat-badge]');
    if (b) { if (n > 0) { b.hidden = false; b.textContent = n > 9 ? '٩+' : String(n); } else { b.hidden = true; } }
    try {
      if (n > 0 && navigator.setAppBadge) navigator.setAppBadge(n);
      else if (navigator.clearAppBadge) navigator.clearAppBadge();
    } catch (e) {}
  }
  function chatSeenId() { try { return localStorage.getItem(LS_CHAT_SEEN) || ''; } catch (e) { return ''; } }
  function chatSeenSet(id) { try { localStorage.setItem(LS_CHAT_SEEN, id || ''); } catch (e) {} }
  function chatUnread() {
    var seen = chatSeenId();
    var idx = -1;
    for (var i = 0; i < chatMsgs.length; i++) { if (chatMsgs[i].message_id === seen) { idx = i; break; } }
    var n = 0;
    for (var j = idx + 1; j < chatMsgs.length; j++) { if (String(chatMsgs[j].sender) === 'assistant') n++; }
    return n;
  }
  function chatMarkSeen() {
    if (chatMsgs.length) chatSeenSet(chatMsgs[chatMsgs.length - 1].message_id);
    chatBadge(0);
  }
  /* the chat room is local to this device: nothing is read from or written to the server */
  function chatLoad(done) {
    chatMsgs = chatStore();
    if (!chatMsgs.length) {
      chatMsgs = [
        { ts: '2026-12-14T05:01:00.000Z', sender: 'assistant', text: 'أهلاً يا رمضان، أنا هنا في الغرفة. اكتب أي حاجة وأنا أرد عليك.', message_id: 'seed-1', file_url: '', file_id: '', file_name: '' },
        { ts: '2026-12-14T05:01:30.000Z', sender: 'assistant', text: 'الغرفة دي محفوظة على جهازك بس. اللي تكتبه هنا مبيتبعتش لأي سيرفر.', message_id: 'seed-2', file_url: '', file_id: '', file_name: '' }
      ];
      chatSave(chatMsgs);
    }
    chatPaint();
    if (chatOnScreen) chatMarkSeen(); else chatBadge(chatUnread());
    if (done) done();
  }
  function chatState(msg, cls) {
    var el = chatNode('[data-chat-state]');
    if (el) { el.textContent = msg || ''; el.className = 'chat-state ' + (cls || ''); }
  }
  function chatSend() {
    var ta = chatNode('[data-chat-input]');
    var text = ta ? String(ta.value || '').trim().slice(0, 2000) : '';
    var att = attachments['chat'];
    if (!text && !att) { chatState('اكتب رسالة الأول.', 'is-fail'); return; }
    if (att) { text = ('[ملف: ' + att.name + '] ' + text).slice(0, 2000); }
    var msg = { ts: new Date().toISOString(), sender: 'user', text: text, message_id: 'local-' + Date.now(), file_url: '', file_id: '', file_name: att ? att.name : '' };
    chatMsgs = (chatMsgs || []).concat([msg]).slice(-200);
    chatSave(chatMsgs);
    if (ta) ta.value = '';
    clearAttachment('chat');
    chatState('اتحفظت على جهازك.', 'is-sent');
    chatPaint();
    if (chatOnScreen) chatMarkSeen(); else chatBadge(chatUnread());
  }

  /* the three feature rooms live in the same list and numbering as the project rooms */
  var ICON_SHEET = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"></rect><path d="M3 10h18M9 4v16M15 4v16"></path></svg>';
  var ICON_CHAT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M21 12a8 8 0 0 1-8 8H8l-4 3v-5.2A8 8 0 1 1 21 12z"></path></svg>';
  var ICON_ARCHIVE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="4" width="18" height="4" rx="1"></rect><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"></path></svg>';
  var FEATURE_ROOMS = [
    { id: 'sheet-room', no: '٦', name: 'شيت الفواتير', sub: 'بيتحدّث مع كل فاتورة', icon: ICON_SHEET },
    { id: 'chat-room', no: '٧', name: 'غرفة الشات', sub: 'بيني وبينك', icon: ICON_CHAT },
    /* غرفة أرشيف الشغل مخفية عن الزوار بقرار رمضان ٢٢ ديسمبر ٢٠٢٦ */
  ];
  function mountFeatureRooms() {
    var list = document.getElementById('rooms-list');
    if (!list) return;
    FEATURE_ROOMS.forEach(function (cfg) {
      var sec = document.getElementById(cfg.id);
      if (!sec || sec.getAttribute('data-mounted') === '1') return;
      var wrap = document.createElement('details');
      wrap.className = 'room feature-room';
      wrap.id = 'wrap-' + cfg.id;
      wrap.innerHTML = '<summary><span class="room-icon">' + (cfg.icon || '') + '</span>' +
        '<span class="room-label"><span class="room-number">غرفة ' + cfg.no + '</span><strong>' + esc(cfg.name) + '</strong></span>' +
        '<span class="status">' + esc(cfg.sub) + '</span><span class="chevron" aria-hidden="true"></span></summary>';
      list.appendChild(wrap);
      wrap.appendChild(sec);
      sec.setAttribute('data-mounted', '1');
      sec.hidden = false;
      wrap.addEventListener('toggle', function () {
        if (!wrap.open) return;
        try { sec.scrollIntoView({ block: 'nearest' }); } catch (e) {}
        if (cfg.id === 'sheet-room') { try { SH.from = 1; SH.rows = []; shLoad(); } catch (e2) {} }
      });
    });
  }

  function renderChat() {
    var host = document.getElementById('chat-room');
    if (!host) return;
    host.hidden = false;
    host.innerHTML = '<div class="chat-head"><strong>غرفة الشات</strong>' +
      '<span class="chat-badge" data-chat-badge hidden>1</span></div>' +
      '<p class="chat-sub">اكتب هنا وأنا أرد عليك في نفس الغرفة.</p>' +
      '<div class="chat-list" data-chat-list></div>' +
      '<textarea class="chat-input" data-chat-input rows="2" maxlength="2000" placeholder="اكتب رسالتك…"></textarea>' +
      '<div class="to-attach-row">' +
      '<button type="button" class="to-attach" data-photo="chat" aria-label="صورة"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l1.6-2h6.8L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.2"/></svg><span>صورة</span></button>' +
      '<button type="button" class="to-attach" data-file="chat" aria-label="ملف"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5 12.6 19a4.2 4.2 0 0 1-6-6l7.4-7.4a2.9 2.9 0 0 1 4.1 4.1L10.7 16a1.6 1.6 0 0 1-2.3-2.3l6.6-6.6"/></svg><span>ملف</span></button>' +
      '<input type="file" accept="image/*" capture="environment" hidden data-photo-input="chat">' +
      '<input type="file" hidden data-file-input="chat">' +
      '<span class="to-chip" data-file-chip="chat" hidden></span>' +
      '</div>' +
      '<div class="chat-row"><button type="button" class="chat-send" data-chat-send>ابعت</button>' +
      '<span class="chat-state" data-chat-state></span></div>' +
      '<div class="to-signin" data-chat-signin hidden></div>';
    chatMsgs = chatStore();
    chatPaint();
    chatLoad();
    try {
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(function (entries) {
          chatOnScreen = !!(entries[0] && entries[0].isIntersecting);
          if (chatOnScreen) chatMarkSeen();
        }, { threshold: 0.25 }).observe(host);
      }
    } catch (e) {}
  }


  /* ---------------- invoice sheet room: read rows, edit a cell, add a row ---------------- */
  var SH = { tabs: [], tab: 'Sheet1', from: 1, count: 60, total: 0, cols: 0, rows: [], loading: false };
  function shNode(sel) { return document.querySelector(sel); }
  function shState(msg, cls) {
    var el = shNode('[data-sh-state]');
    if (el) { el.textContent = msg || ''; el.className = 'sh-state ' + (cls || ''); }
  }
  function shEndpoint() { return (DATA && DATA.team_orders && DATA.team_orders.endpoint) || ''; }
  function shKey() { return (DATA && DATA.team_orders && DATA.team_orders.read_key) || ''; }
  function shPaintTabs() {
    var host = shNode('[data-sh-tabs]');
    if (!host) return;
    host.innerHTML = (SH.tabs || []).map(function (t) {
      return '<button type="button" class="sh-tab' + (t.name === SH.tab ? ' is-on' : '') + '" data-sh-tab="' + esc(t.name) + '">' + esc(t.name) + '</button>';
    }).join('');
  }
  function colLetter(n) {
    var s = '';
    var x = n;
    while (x > 0) { var m = (x - 1) % 26; s = String.fromCharCode(65 + m) + s; x = Math.floor((x - 1) / 26); }
    return s;
  }
  function shPaintTable() {
    var host = shNode('[data-sh-table]');
    if (!host) return;
    if (!SH.rows.length) { host.innerHTML = '<p class="sh-empty">مفيش صفوف في التاب دي.</p>'; return; }
    var head = SH.rows[0] || [];
    var body = SH.rows.slice(1);
    var ncols = Math.max(head.length, SH.cols || 0, 1);
    var letters = '<tr class="sh-letters"><th class="sh-corner"></th>';
    for (var c = 1; c <= ncols; c++) letters += '<th>' + colLetter(c) + '</th>';
    letters += '</tr>';
    var headRow = '<tr class="sh-cols"><th class="sh-num">#</th>';
    for (var h = 0; h < ncols; h++) headRow += '<th>' + esc(head[h] || '') + '</th>';
    headRow += '</tr>';
    var rowsHtml = '';
    body.forEach(function (row, ri) {
      var sheetRow = 2 + ri;
      rowsHtml += '<tr><td class="sh-num">' + sheetRow + '</td>';
      for (var ci = 1; ci <= ncols; ci++) {
        var v = row[ci - 1] == null ? '' : String(row[ci - 1]);
        rowsHtml += '<td class="sh-cell" data-sh-row="' + sheetRow + '" data-sh-col="' + ci + '" data-sh-ref="' + colLetter(ci) + sheetRow + '" tabindex="0">' + esc(v) + '</td>';
      }
      rowsHtml += '</tr>';
    });
    host.innerHTML = '<table class="sh-grid"><thead>' + letters + headRow + '</thead><tbody>' + rowsHtml + '</tbody></table>';
  }
  function shSelect(cell) {
    if (!cell) return;
    var prev = document.querySelector('.sh-cell.is-sel');
    if (prev) prev.classList.remove('is-sel');
    cell.classList.add('is-sel');
    var bar = shNode('[data-sh-ref]');
    if (bar) bar.textContent = cell.getAttribute('data-sh-ref') || '';
    var val = shNode('[data-sh-val]');
    if (val) val.textContent = cell.textContent;
  }
  function shLoad(done) {
    var ep = shEndpoint();
    if (!ep || SH.loading) return;
    SH.loading = true;
    var url = ep + '?api=sheet&token=' + encodeURIComponent(shKey()) + '&id_token=' + encodeURIComponent(idToken() || '') + '&tab=' + encodeURIComponent(SH.tab) + '&from=' + SH.from + '&count=' + SH.count;
    fetch(url, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (res) {
      SH.loading = false;
      if (!res || !res.ok) {
        if (res && res.error === 'token') {
          shState('بيانات الفواتير محتاجة تسجيل دخول بحساب المكتب.', 'is-fail');
          var sb = shNode('[data-sh-signin]');
          if (sb && !sb.innerHTML) { signIn(sb).then(function (t) { if (t) shLoad(); }); }
          return;
        }
        shState(res && res.error === 'noinv' ? 'النسخة مش جاهزة لسه.' : 'مقدرتش أقرا الشيت.', 'is-fail'); return;
      }
      SH.total = res.real_rows || res.total_rows || 0;
      SH.cols = res.columns || 0;
      SH.rows = res.rows || [];
      shPaintTable();
      shState('من ' + res.from + ' لـ ' + Math.min(res.to, SH.total) + ' من ' + SH.total + ' صف', '');
      if (done) done();
    }).catch(function () { SH.loading = false; shState('مقدرتش أقرا الشيت.', 'is-fail'); });
  }
  function shLoadMore() {
    if (SH.loading) return;
    var keep = SH.rows.slice();
    SH.loading = true;
    var ep = shEndpoint();
    var nextFrom = SH.rows.length;
    var url = ep + '?api=sheet&token=' + encodeURIComponent(shKey()) + '&id_token=' + encodeURIComponent(idToken() || '') + '&tab=' + encodeURIComponent(SH.tab) + '&from=' + nextFrom + '&count=' + SH.count;
    fetch(url, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (res) {
      SH.loading = false;
      if (!res || !res.ok) return;
      var add = (res.rows || []).slice(1);
      SH.rows = keep.concat(add);
      SH.total = res.real_rows || res.total_rows || SH.total;
      shPaintTable();
      shState('من 1 لـ ' + Math.min(SH.rows.length - 1, SH.total) + ' من ' + SH.total + ' صف', '');
      var moreBtn = shNode('[data-sh-more]');
      if (moreBtn) {
        var atEnd = (SH.rows.length - 1) >= SH.total;
        moreBtn.disabled = !!atEnd;
        moreBtn.textContent = atEnd ? 'وصلت لآخر صف' : 'زوّد صفوف';
      }
    }).catch(function () { SH.loading = false; });
  }
  function shWriteCell(row, col, value, cell) {
    var ep = shEndpoint();
    var tok = idToken();
    var go = function (t) {
      if (!t) { shState('محتاج تسجيل الدخول بجوجل عشان التعديل يتحفظ.', 'is-fail'); return; }
      shState('بنحفظ…', 'is-sending');
      postJson_(ep, { id_token: t, type: 'cell', tab: SH.tab, row: row, col: col, value: value }, 45000).then(function (res) {
        if (res && res.ok) { if (cell) cell.textContent = value; shState('اتحفظ في الشيت.', 'is-sent'); return; }
        if (res && res.error === 'auth') { idTokenClear(); shState('الجلسة انتهت. جرّب تاني.', 'is-fail'); return; }
        shState(failText_(res), 'is-fail');
      }).catch(function (err) { shState(failText_(null, err), 'is-fail'); });
    };
    var tok0 = idToken();
    if (tok0) { go(tok0); return; }
    signIn(shNode('[data-sh-signin]')).then(function (t) {
      var box = shNode('[data-sh-signin]');
      if (box) { box.hidden = true; box.innerHTML = ''; }
      go(t);
    });
  }
  function shBeginEdit(cell) {
    if (!cell || cell.querySelector('input')) return;
    var row = parseInt(cell.getAttribute('data-sh-row'), 10);
    var col = parseInt(cell.getAttribute('data-sh-col'), 10);
    var old = cell.textContent;
    cell.innerHTML = '<input class="sh-edit" type="text" value="' + esc(old) + '">';
    var inp = cell.querySelector('input');
    if (!inp) return;
    inp.focus();
    inp.select();
    var done = false;
    var commit = function () {
      if (done) return;
      done = true;
      var v = String(inp.value || '');
      if (v === old) { cell.textContent = old; return; }
      cell.textContent = v;
      shWriteCell(row, col, v, cell);
    };
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      if (e.key === 'Escape') { done = true; cell.textContent = old; }
    });
    inp.addEventListener('blur', commit);
  }

  function shDownloadXlsx() {
    var ep = shEndpoint();
    if (!ep) return;
    shState('بنجهّز ملف الإكسل…', '');
    fetch(ep + '?api=xlsx&token=' + encodeURIComponent(shKey()) + '&id_token=' + encodeURIComponent(idToken() || '') + '&n=' + Date.now(), { cache: 'no-store' })
      .then(readJson_)
      .then(function (res) {
        if (!res || !res.ok || !res.b64) { shState(failText_(res), 'is-fail'); return; }
        var bin = atob(res.b64);
        var n = bin.length;
        var arr = new Uint8Array(n);
        for (var i = 0; i < n; i++) arr[i] = bin.charCodeAt(i);
        var blob = new Blob([arr], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = res.name || 'فواتير.xlsx';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 4000);
        shState('اتنزّل: ' + (res.name || '') + ' · ' + Math.round((res.size || n) / 1024) + ' كيلو', 'is-sent');
      })
      .catch(function (err) { shState(failText_(null, err), 'is-fail'); });
  }

  function shAddRow() {
    var head = SH.rows[0] || [];
    var host = shNode('[data-sh-add]');
    if (!host) return;
    if (!host.hidden) { host.hidden = true; host.innerHTML = ''; return; }
    host.hidden = false;
    host.innerHTML = '<div class="sh-add">' +
      head.map(function (h, i) { return '<label class="sh-add-f"><span>' + esc(h || ('عمود ' + (i + 1))) + '</span><input type="text" data-sh-new="' + i + '"></label>'; }).join('') +
      '<div class="sh-add-row"><button type="button" class="sh-save" data-sh-save>احفظ الصف</button>' +
      '<button type="button" class="sh-cancel" data-sh-cancel>إلغاء</button></div></div>';
  }
  function shSaveRow() {
    var ep = shEndpoint();
    var inputs = [].slice.call(document.querySelectorAll('[data-sh-new]'));
    var vals = inputs.map(function (i) { return String(i.value || '').trim(); });
    if (!vals.join('')) { shState('اكتب حاجة في الصف الأول.', 'is-fail'); return; }
    var go = function (t) {
      if (!t) { shState('محتاج تسجيل الدخول بجوجل عشان الصف يتحفظ.', 'is-fail'); return; }
      shState('بنحفظ الصف…', 'is-sending');
      postJson_(ep, { id_token: t, type: 'row', tab: SH.tab, values: vals }, 45000).then(function (res) {
        if (res && res.ok) {
          shState('الصف اتحفظ في الشيت.', 'is-sent');
          var add = shNode('[data-sh-add]');
          if (add) { add.hidden = true; add.innerHTML = ''; }
          SH.from = 1; shLoad();
          return;
        }
        if (res && res.error === 'auth') { idTokenClear(); shState('الجلسة انتهت. جرّب تاني.', 'is-fail'); return; }
        shState(failText_(res), 'is-fail');
      }).catch(function (err) { shState(failText_(null, err), 'is-fail'); });
    };
    var tok = idToken();
    if (tok) { go(tok); return; }
    signIn(shNode('[data-sh-signin]')).then(function (t) {
      var box = shNode('[data-sh-signin]');
      if (box) { box.hidden = true; box.innerHTML = ''; }
      go(t);
    });
  }
  function shLoadDups() {
    var ep = shEndpoint();
    var box = shNode('[data-sh-dups]');
    if (!ep || !box) return;
    var tab = SH.tab, from = 1, all = [], guard = 0, done = false;
    function finish() {
      if (done) return;
      done = true;
      var byId = {}, byInv = {}, blanks = 0, idCells = 0, invCells = 0;
      for (var i = 0; i < all.length; i++) {
        var r = all[i] || [];
        var inv = String(r[2] == null ? '' : r[2]).trim();
        var nm = String(r[3] == null ? '' : r[3]).trim();
        var idn = String(r[4] == null ? '' : r[4]).trim();
        if (inv === 'رقم الفاتورة' || (!inv && !nm)) continue;
        if (!idn) { blanks++; continue; }
        if (!byId[idn]) byId[idn] = { n: 0, names: {} };
        byId[idn].n++;
        byId[idn].names[nm] = 1;
        if (inv) byInv[inv] = (byInv[inv] || 0) + 1;
      }
      var idDups = 0, invDups = 0;
      Object.keys(byId).forEach(function (k) {
        var g = byId[k];
        if (g.n > 1 && Object.keys(g.names).length > 1) { idDups++; idCells += g.n; }
      });
      Object.keys(byInv).forEach(function (k) { if (byInv[k] > 1) { invDups++; invCells += byInv[k]; } });
      var bits = [];
      if (invDups) bits.push(invDups + ' رقم فاتورة مكرر في ' + invCells + ' صف');
      if (idDups) bits.push(idDups + ' رقم هوية على اسمين مختلفين في ' + idCells + ' صف');
      if (blanks) bits.push(blanks + ' صف من غير رقم هوية');
      if (!bits.length) { box.hidden = true; box.textContent = ''; return; }
      box.textContent = 'تحذير: ' + bits.join('، و ') + '. الأصفر لرقم الفاتورة المكرر، والأحمر لرقم هوية على اسمين مختلفين. ومحدش اتشال.';
      box.hidden = false;
    }
    function step() {
      guard++;
      if (guard > 12) { finish(); return; }
      var url = ep + '?api=sheet&token=' + encodeURIComponent(shKey()) + '&id_token=' + encodeURIComponent(idToken() || '') + '&tab=' + encodeURIComponent(tab) + '&from=' + from + '&count=500';
      fetch(url, { cache: 'no-store' }).then(readJson_).then(function (res) {
        if (!res || !res.ok || !res.rows) { finish(); return; }
        all = all.concat(res.rows);
        if (!res.total_rows || res.to >= res.total_rows) { finish(); return; }
        from = res.to + 1;
        step();
      }).catch(function () { finish(); });
    }
    step();
  }
  function renderSheetRoom() {
    var host = document.getElementById('sheet-room');
    if (!host) return;
    host.hidden = false;
    host.innerHTML = '<div class="sh-head"><strong>شيت الفواتير</strong><span class="sh-state" data-sh-state></span></div>' +
      '<div class="sh-tabs" data-sh-tabs></div>' +
      '<div class="sh-bar"><span class="sh-ref" data-sh-ref>—</span><span class="sh-val" data-sh-val>دوس على أي خانة تختارها، ودوس تاني تعدّلها</span></div>' +
      '<p class="sh-dups" data-sh-dups hidden></p>' +
      '<div class="sh-wrap" data-sh-table></div>' +
      '<div class="sh-actions"><button type="button" class="sh-more" data-sh-more>زوّد صفوف</button>' +
      '<button type="button" class="sh-xlsx" data-sh-xlsx>نزّل Excel</button></div>' +
      '<div class="to-signin" data-sh-signin hidden></div>' +
      '<p class="sh-note">التعديل بيمشي على نسخة الشيت المحفوظة على درايف. دوس على أي خانة وعدّلها، والتغيير بيتحفظ لوحده.</p>';
    var ep = shEndpoint();
    if (!ep) return;
    fetch(ep + '?api=invtabs&token=' + encodeURIComponent(shKey()) + '&id_token=' + encodeURIComponent(idToken() || ''), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (res) {
      if (res && res.ok && res.tabs) {
        SH.tabs = res.tabs;
        try { shLoadDups(); } catch (e) {}
        var has = SH.tabs.some(function (t) { return t.name === SH.tab; });
        if (!has) SH.tab = (SH.tabs[0] || {}).name || 'Sheet1';
        shPaintTabs();
        shLoad();
        return;
      }
      if (res && res.error === 'token') {
        shState('بيانات الفواتير محتاجة تسجيل دخول بحساب المكتب.', 'is-fail');
        var wr = document.getElementById('wrap-sheet-room');
        if (wr && wr.open) { signIn(shNode('[data-sh-signin]')).then(function (t) { if (t) renderSheetRoom(); }); }
        return;
      }
      shState('مقدرتش أجيب التابات.', 'is-fail');
    }).catch(function () { shState('مقدرتش أجيب التابات.', 'is-fail'); });
  }
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var tabBtn = t.closest('[data-sh-tab]');
    if (tabBtn) {
      var name = tabBtn.getAttribute('data-sh-tab');
      if (name && name !== SH.tab) {
        SH.tab = name; SH.from = 1; SH.rows = [];
        shPaintTabs();
        shState('بنقرا…', '');
        shLoad();
      }
      return;
    }
    var cell = t.closest('[data-sh-row]');
    if (cell) {
      if (cell.classList.contains('is-sel')) { shBeginEdit(cell); }
      else { shSelect(cell); }
      return;
    }
    if (t.closest('[data-sh-more]')) { shLoadMore(); return; }
    if (t.closest('[data-sh-xlsx]')) { shDownloadXlsx(); return; }
    if (t.closest('[data-sh-addbtn]')) { shAddRow(); return; }
    if (t.closest('[data-sh-save]')) { shSaveRow(); return; }
    if (t.closest('[data-sh-cancel]')) { var a = shNode('[data-sh-add]'); if (a) { a.hidden = true; a.innerHTML = ''; } return; }
  });


  /* ---------------- archive room: everything the work produced ---------------- */
  var AR = { items: [], total: 0, loading: false };
  function arNode(sel) { return document.querySelector(sel); }
  function arState(msg, cls) { var el = arNode('[data-ar-state]'); if (el) { el.textContent = msg || ''; el.className = 'ar-state ' + (cls || ''); } }
  function arIcon(kind) {
    if (kind === 'photo') return '🖼️';
    if (kind === 'video') return '🎬';
    if (kind === 'sheet') return '📊';
    if (kind === 'pdf') return '📄';
    if (kind === 'folder') return '📁';
    return '📎';
  }
  function arItem(it) {
    var thumb = '';
    if (it.drive_id && (it.kind === 'photo' || it.kind === 'video')) {
      thumb = '<img class="ar-thumb" loading="lazy" alt="" src="https://drive.google.com/thumbnail?id=' + encodeURIComponent(it.drive_id) + '&sz=w200">';
    } else {
      thumb = '<span class="ar-ico" aria-hidden="true">' + arIcon(it.kind) + '</span>';
    }
    return '<a class="ar-item" href="' + esc(it.url || '#') + '" target="_blank" rel="noopener">' + thumb +
      '<span class="ar-body"><span class="ar-name">' + esc(it.name || '') + '</span>' +
      '<span class="ar-meta">' + esc(it.grp || '') + ' · ' + esc(it.kind) + '</span></span></a>';
  }
  function arPaint() {
    var host = arNode('[data-ar-list]');
    if (!host) return;
    if (!AR.items.length) { host.innerHTML = '<p class="ar-empty">الأرشيف لسه فاضي. أول ما يتملي هتلاقي كل حاجة هنا.</p>'; return; }
    var groups = [], map = {};
    AR.items.forEach(function (it) {
      var g = it.grp || 'غير مصنّف';
      if (!map[g]) { map[g] = []; groups.push(g); }
      map[g].push(it);
    });
    host.innerHTML = groups.map(function (g) {
      return '<div class="ar-group"><p class="ar-ghead">' + esc(g) + ' <span>(' + map[g].length + ')</span></p>' +
        map[g].map(arItem).join('') + '</div>';
    }).join('');
  }
  function arLoad(refresh, more) {
    var ep = shEndpoint();
    if (!ep || AR.loading) return;
    AR.loading = true;
    var abtn = arNode('[data-ar-more]');
    if (abtn) { abtn.disabled = true; abtn.textContent = more ? 'بنجيب المزيد…' : 'بنحدّث الأرشيف…'; }
    var aoff = more ? AR.items.length : 0;
    if (!more) arState(refresh ? 'بنحدّث الأرشيف من درايف، ده بياخد دقيقة…' : 'بنجيب الأرشيف…', '');
    fetch(ep + '?api=archive&token=' + encodeURIComponent(shKey()) + '&id_token=' + encodeURIComponent(idToken() || '') + '&offset=' + aoff + '&limit=300' + (refresh ? '&refresh=1' : ''), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (res) {
      AR.loading = false;
      if (!res || !res.ok) { arState('مقدرتش أقرا الأرشيف.', 'is-fail'); if (abtn) { abtn.disabled = false; abtn.textContent = 'حدّث الأرشيف'; } return; }
      var got = res.items || [];
      AR.items = more ? AR.items.concat(got) : got;
      AR.total = res.total || 0;
      arPaint();
      arState('بيتعرض ' + AR.items.length + ' من ' + AR.total + ' حاجة في الأرشيف', '');
      if (abtn) {
        var hasMore = AR.items.length < AR.total;
        abtn.disabled = false;
        abtn.textContent = hasMore ? 'اعرض المزيد (' + (AR.total - AR.items.length) + ' فاضل)' : 'حدّث الأرشيف';
        abtn.setAttribute('data-ar-mode', hasMore ? 'more' : 'refresh');
      }
      var sw = arNode('[data-ar-sweep]');
      if (sw) {
        if (res.sweep_at) {
          var d = new Date(res.sweep_at);
          var dd = d.getDate() + '/' + (d.getMonth() + 1);
          sw.textContent = 'آخر تنقية للصور: ' + dd + ' · ' + arTime(d.toISOString()) + ' · اتشال ' + (res.sweep_count || 0) + ' ملف في التنقية';
        } else {
          sw.textContent = 'تنقية الصور لسه ما اشتغلتش. أول تنقية هتبان هنا.';
        }
      }
    }).catch(function () { AR.loading = false; arState('مقدرتش أقرا الأرشيف.', 'is-fail'); var b2 = arNode('[data-ar-more]'); if (b2) { b2.disabled = false; b2.textContent = 'حدّث الأرشيف'; } });
  }
  function renderArchive() {
    var host = document.getElementById('archive-room');
    if (!host) return;
    host.hidden = false;
    host.innerHTML = '<div class="ar-head"><strong>أرشيف الشغل</strong><span class="ar-state" data-ar-state></span></div>' +
      '<p class="ar-sub">كل اللي الشغل طلّعه: صور، فيديو، شيتات وملفات. دوس على أي حاجة تفتحها في درايف.</p>' +
      '<p class="ar-sweep" data-ar-sweep></p>' +
      '<div class="ar-list" data-ar-list></div>' +
      '<div class="ar-actions"><button type="button" class="ar-more" data-ar-more>حدّث الأرشيف</button></div>';
    arLoad();
  }
  document.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('[data-ar-more]')) {
      var arBtn = e.target.closest('[data-ar-more]');
      if (arBtn && arBtn.getAttribute('data-ar-mode') === 'more') { arLoad(false, true); }
      else { AR.items = []; arLoad(true, false); }
    }
  });

  /* the film room's live state lives in film.json, so it can be updated when a cut is produced
     without touching this app; content.json stays as the fallback if that file is missing */
  function mergeFilm(data, film) {
    try {
      if (!film || !film.chapters) return data;
      var room = (data.rooms || []).filter(function (r) { return r.id === 'film'; })[0];
      if (!room) return data;
      ['status', 'worker', 'progress', 'fields', 'report', 'deliverables'].forEach(function (k) {
        if (film[k]) room[k] = film[k];
      });
      room.chapters = film.chapters;
      room.filmUpdated = film.updated || '';
    } catch (e) {}
    return data;
  }
  function start() {
    fetch('./content.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (data) {
      return fetch('./film.json?t=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; })
        .then(function (film) { DATA = mergeFilm(data, film); render(DATA); });
    }).catch(function () {
      var host = document.getElementById('waiting');
      if (host) { host.hidden = false; host.innerHTML = '<p class="waiting-head">محتاج اتصال بالنت</p><p class="brief-foot">محتوى المكتب مش متاح دلوقتي. افتح الصفحة وأنت متصل مرة، وبعدها هتشتغل أوفلاين.</p>'; }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    injectSigninStyle();
    var mode = locked();
    if (mode) buildGate(mode);
    wireLockButton();
    wireUi();
    fillDate();
    wireMedia();
    document.addEventListener('click', function (ev) {
      var cs = ev.target && ev.target.closest ? ev.target.closest('[data-chat-send]') : null;
      if (cs) { chatSend(); return; }
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-send-order]') : null;
      if (!b) return;
      var room = b.getAttribute('data-send-order');
      var ta = document.getElementById('to-' + room);
      sendOrder(room, ta ? ta.value : '', b);
    });
    start();
  });
})();

try {
  if ('serviceWorker' in navigator) {
    var swReg = null;
    var askUpdate = function () { try { if (swReg) swReg.update(); } catch (e) {} };
    navigator.serviceWorker.ready.then(function (r) { swReg = r; askUpdate(); });
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      try {
        if (window.__officeReloaded) return;
        window.__officeReloaded = true;
        location.reload();
      } catch (e) {}
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { askUpdate(); chatLoad(); } });
    window.addEventListener('focus', askUpdate);
    window.addEventListener('online', askUpdate);
    setInterval(askUpdate, 30 * 60 * 1000);
  }
} catch (e) {}
