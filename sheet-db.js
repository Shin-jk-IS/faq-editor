/* 구글 시트(앱스스크립트) 저장소 연결
 * 편집기 코드가 쓰는 db.collection(...).doc(...).set/update/delete, onSnapshot 을
 * 구글 시트 웹앱 주소로 바꿔 연결합니다. 다른 화면에서 고친 내용은 10초마다 확인합니다. */
(function () {
  var KEY = 'faq-editor-api';
  function apiUrl() {
    var u = (window.FAQ_API_URL || '').trim();
    if (!u) { try { u = localStorage.getItem(KEY) || ''; } catch (e) {} }
    return u;
  }
  var URL_ = apiUrl();
  var store = { faqs: {}, proposals: {}, checks: {} }, subs = {}, rev = -1, loaded = false, queue = Promise.resolve(), inflight = 0;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function snap(c, fromCache) {
    var m = store[c] || {};
    return { metadata: { fromCache: !!fromCache, hasPendingWrites: inflight > 0 },
      docs: Object.keys(m).map(function (k) { return { id: k, data: function () { return clone(m[k]); } }; }) };
  }
  function fire(c, fromCache) { (subs[c] || []).forEach(function (s) { try { s.ok(snap(c, fromCache)); } catch (e) { console.error(e); } }); }
  function fail(err) { Object.keys(subs).forEach(function (c) { subs[c].forEach(function (s) { if (s.err) try { s.err(err); } catch (e) {} }); }); }

  function get(action) {
    return fetch(URL_ + (URL_.indexOf('?') < 0 ? '?' : '&') + 'action=' + action + '&t=' + Date.now(), { redirect: 'follow' })
      .then(function (r) { return r.json(); });
  }
  function post(body) {
    inflight++;
    var p = queue.then(function () {
      return fetch(URL_, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json(); })
        .then(function (j) { if (!j.ok) throw Object.assign(new Error(j.error || 'save failed'), { code: 'save-failed' }); if (j.rev === rev + 1) rev = j.rev; return j; });
    });
    queue = p.catch(function () {});
    return p.then(function (j) { inflight--; return j; }, function (e) { inflight--; throw e; });
  }
  function pull(force) {
    return get(force ? 'all' : 'rev').then(function (j) {
      if (!j.ok) throw new Error(j.error || 'load failed');
      if (!force && j.rev === rev) return;
      if (!force) return pull(true);
      if (inflight > 0) return; // 내 저장이 끝난 뒤 다시 확인
      rev = j.rev;
      Object.keys(store).forEach(function (c) {
        var next = j.data[c] || {};
        if (JSON.stringify(next) !== JSON.stringify(store[c]) || !loaded) { store[c] = next; fire(c, false); }
      });
      loaded = true;
    });
  }
  var polling = false;
  function startPolling() {
    if (polling) return; polling = true;
    pull(true).catch(function (e) { fail(e); });
    setInterval(function () { if (document.hidden) return; pull(false).catch(function () {}); }, 10000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) pull(false).catch(function () {}); });
  }

  function collection(c) {
    if (!store[c]) store[c] = {};
    return {
      onSnapshot: function (ok, err) {
        (subs[c] = subs[c] || []).push({ ok: ok, err: err });
        if (loaded) setTimeout(function () { ok(snap(c, false)); }, 0);
        startPolling();
        return function () {};
      },
      doc: function (id) {
        return {
          set: function (data) { store[c][id] = clone(data); fire(c, true); return post({ ops: [{ op: 'set', col: c, id: id, data: data }] }); },
          update: function (data) { store[c][id] = Object.assign(store[c][id] || {}, clone(data)); fire(c, true); return post({ ops: [{ op: 'update', col: c, id: id, data: data }] }); },
          delete: function () { delete store[c][id]; fire(c, true); return post({ ops: [{ op: 'delete', col: c, id: id }] }); },
          get: function () { var d = store[c][id]; return Promise.resolve({ exists: !!d, data: function () { return d ? clone(d) : undefined; } }); }
        };
      }
    };
  }

  var downloads = {
    save: function (o) {
      var a = document.createElement('a'), u = URL.createObjectURL(o.data);
      a.href = u; a.download = o.filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 5000);
      return Promise.resolve();
    }
  };

  window.FAQ_SHEET = {
    url: URL_,
    setUrl: function (u) { try { localStorage.setItem(KEY, u.trim()); } catch (e) {} location.reload(); },
    clearUrl: function () { try { localStorage.removeItem(KEY); } catch (e) {} location.reload(); },
    importSeed: function () {
      return fetch('seed.json?t=' + Date.now()).then(function (r) { return r.json(); }).then(function (seed) {
        return post({ importAll: seed }).then(function () { return pull(true); });
      });
    }
  };
  window.claude = {
    use: function (name) {
      if (name === 'db') return Promise.resolve(URL_ ? { collection: collection } : null);
      if (name === 'downloads') return Promise.resolve(downloads);
      return Promise.resolve(null);
    }
  };
})();
