/* Academic Advisor — Google Drive sync panel
 * Loads after the app's own scripts. Talks to the app only through the
 * globals it already exposes: projectSnapshot(), restoreProjectSnapshot(),
 * queueSaveProject().
 */
(function () {
  'use strict';

  var CFG = Object.assign(
    {
      googleClientId: '',
      driveFileName: 'academic-advisor-data.json',
      autoSaveDelayMs: 4000
    },
    window.AA_CONFIG || {}
  );

  var SCOPE =
    'https://www.googleapis.com/auth/drive.file ' +
    'https://www.googleapis.com/auth/userinfo.email';

  var state = {
    token: null,
    expiresAt: 0,
    email: '',
    fileId: '',
    fileModified: '',
    dirty: false,
    busy: false,
    meta: null,
    saveTimer: null,
    gisLoaded: false,
    tokenClient: null
  };

  function $(id) { return document.getElementById(id); }

  function text(node, value) { if (node) node.textContent = value; }

  function setStatus(html, kind) {
    var box = $('dsStatus');
    if (!box) return;
    box.className = 'ds-status' + (kind ? ' ' + kind : '');
    box.innerHTML = html;
  }

  function fmtTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, {
      day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------------- panel ---------------- */

  function buildPanel() {
    var main = document.querySelector('main.app-shell');
    if (!main || $('dsPanel')) return;
    var panel = document.createElement('section');
    panel.className = 'ds-panel';
    panel.id = 'dsPanel';
    panel.innerHTML = [
      '<div class="ds-top">',
      '  <div class="ds-copy">',
      '    <div class="ds-eyebrow">STUDENT DATA</div>',
      '    <h2 class="ds-title">تحديث بيانات الطلاب · Student data</h2>',
      '    <p class="ds-line" id="dsWhere">Student records are kept in one file in Dr. Salah’s Google Drive.</p>',
      '  </div>',
      '  <div class="ds-actions">',
      '    <button type="button" class="ds-btn ds-primary" id="dsSync">تحديث بيانات الطلاب · Update student data</button>',
      '    <button type="button" class="ds-btn" id="dsDownload">Save a copy to this device</button>',
      '    <button type="button" class="ds-btn" id="dsOpen">Open a file from this device</button>',
      '    <input type="file" id="dsFile" accept=".json,application/json" hidden>',
      '  </div>',
      '</div>',
      '<div class="ds-status" id="dsStatus">Not signed in. Anything you change is saved in this browser only.</div>',
      '<details class="ds-advisors" id="dsAdvisors">',
      '  <summary>Advisors allowed to open the data</summary>',
      '  <div class="ds-advisors-body">',
      '    <ul class="ds-email-list" id="dsEmailList"></ul>',
      '    <div class="ds-add-row">',
      '      <input type="email" id="dsAddEmail" placeholder="name@gmail.com" autocomplete="off">',
      '      <button type="button" class="ds-btn" id="dsAddBtn">Add advisor</button>',
      '    </div>',
      '    <p class="ds-hint">The list is stored inside the data file in Drive, so adding an advisor needs no rebuild. Google itself only lets accounts you allow open the file.</p>',
      '  </div>',
      '</details>'
    ].join('\n');
    main.insertBefore(panel, main.firstElementChild);

    $('dsSync').addEventListener('click', onSync);
    $('dsDownload').addEventListener('click', onDownload);
    $('dsOpen').addEventListener('click', function () { $('dsFile').click(); });
    $('dsFile').addEventListener('change', onFilePicked);
    $('dsAddBtn').addEventListener('click', onAddAdvisor);
    $('dsEmailList').addEventListener('click', onRemoveAdvisor);
  }

  function setBusy(busy) {
    state.busy = busy;
    var btn = $('dsSync');
    if (btn) {
      btn.disabled = busy;
      btn.textContent = busy
        ? 'Working…'
        : 'تحديث بيانات الطلاب · Update student data';
    }
  }

  function signedIn() { return !!state.token && Date.now() < state.expiresAt; }

  function renderIdentity() {
    var where = $('dsWhere');
    if (!where) return;
    if (signedIn()) {
      text(where, 'Signed in as ' + state.email + '. The data file lives in Dr. Salah’s Google Drive.');
    } else if (!CFG.googleClientId) {
      text(where, 'Google sign-in is not set up yet. Until the client ID is added, the app works with this browser only.');
    } else {
      text(where, 'Student records are kept in one file in Dr. Salah’s Google Drive.');
    }
    renderAdvisors();
  }

  /* ---------------- google auth ---------------- */

  function loadGis() {
    if (state.gisLoaded) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = function () { state.gisLoaded = true; resolve(); };
      s.onerror = function () { reject(new Error('Could not load Google sign-in. Check the connection and try again.')); };
      document.head.appendChild(s);
    });
  }

  function api(url, opts) {
    opts = opts || {};
    opts.headers = Object.assign(
      { Authorization: 'Bearer ' + state.token },
      opts.headers || {}
    );
    return fetch(url, opts).then(function (r) {
      if (r.status === 401) {
        state.token = null;
        state.expiresAt = 0;
        renderIdentity();
        throw new Error('Google session expired. Press Update student data to sign in again.');
      }
      if (!r.ok) {
        return r.text().then(function (body) {
          var msg = 'Google Drive said ' + r.status + '.';
          try {
            var j = JSON.parse(body);
            if (j.error && j.error.message) msg += ' ' + j.error.message;
          } catch (e) {}
          throw new Error(msg);
        });
      }
      return r;
    });
  }

  function fetchProfile() {
    return api('https://www.googleapis.com/oauth2/v3/userinfo')
      .then(function (r) { return r.json(); })
      .then(function (j) {
        state.email = (j && j.email) || '';
        if (!state.email) throw new Error('Google did not return an email address for this account.');
      });
  }

  function signIn() {
    if (!CFG.googleClientId) {
      return Promise.reject(
        new Error('Google sign-in is not set up yet: the client ID is missing. It is one value from the Google Cloud setup.')
      );
    }
    return loadGis().then(function () {
      return new Promise(function (resolve, reject) {
        try {
          state.tokenClient = google.accounts.oauth2.initTokenClient({
            client_id: CFG.googleClientId,
            scope: SCOPE,
            callback: function (resp) {
              if (resp.error) { reject(new Error('Google sign-in failed: ' + resp.error)); return; }
              state.token = resp.access_token;
              var ttl = Number(resp.expires_in || 3600);
              state.expiresAt = Date.now() + Math.max(60, ttl - 90) * 1000;
              fetchProfile().then(function () { renderIdentity(); resolve(); }, reject);
            }
          });
          state.tokenClient.requestAccessToken({ prompt: '' });
        } catch (e) { reject(e); }
      });
    });
  }

  function ensureAuth() {
    if (signedIn()) return Promise.resolve();
    return signIn();
  }

  /* ---------------- drive ---------------- */

  function findFile() {
    var q = encodeURIComponent("name='" + CFG.driveFileName.replace(/'/g, "\\'") + "' and trashed=false");
    var url = 'https://www.googleapis.com/drive/v3/files?q=' + q +
      '&spaces=drive&pageSize=5&orderBy=modifiedTime desc&fields=files(id,name,modifiedTime,size)';
    return api(url).then(function (r) { return r.json(); }).then(function (j) {
      return (j.files && j.files[0]) || null;
    });
  }

  function readFile(id) {
    return api('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media')
      .then(function (r) { return r.text(); })
      .then(function (body) {
        try { return JSON.parse(body); }
        catch (e) { throw new Error('The data file in Drive is not valid JSON. Nothing was loaded.'); }
      });
  }

  function createFile(payload) {
    var boundary = 'aa' + Date.now().toString(36);
    var meta = JSON.stringify({ name: CFG.driveFileName, mimeType: 'application/json' });
    var body =
      '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n' +
      '--' + boundary + '\r\nContent-Type: application/json\r\n\r\n' + JSON.stringify(payload) + '\r\n' +
      '--' + boundary + '--';
    return api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime', {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
      body: body
    }).then(function (r) { return r.json(); });
  }

  function updateFile(id, payload) {
    return api('https://www.googleapis.com/upload/drive/v3/files/' + encodeURIComponent(id) +
      '?uploadType=media&fields=id,name,modifiedTime', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) { return r.json(); });
  }

  /* ---------------- snapshot ---------------- */

  function buildPayload() {
    var snap = (typeof window.projectSnapshot === 'function')
      ? window.projectSnapshot()
      : { app: {} };
    var meta = Object.assign({ schema: 'academic-advisor/1' }, state.meta || {});
    if (!meta.ownerEmail) meta.ownerEmail = state.email || '';
    if (!Array.isArray(meta.allowedEmails) || !meta.allowedEmails.length) {
      meta.allowedEmails = [meta.ownerEmail].filter(Boolean);
    }
    meta.updatedAt = new Date().toISOString();
    meta.updatedBy = state.email || '';
    snap.meta = meta;
    state.meta = meta;
    return snap;
  }

  function allowedToUse(meta, email) {
    if (!email) return false;
    if (!meta) return true;
    var list = Array.isArray(meta.allowedEmails) ? meta.allowedEmails : [];
    if (!list.length && !meta.ownerEmail) return true;
    if (meta.ownerEmail && email.toLowerCase() === String(meta.ownerEmail).toLowerCase()) return true;
    return list.some(function (e) { return String(e).toLowerCase() === email.toLowerCase(); });
  }

  function applySnapshot(snap, file) {
    if (!snap || !snap.app) throw new Error('That file does not look like an Academic Advisor data file.');
    var meta = snap.meta || null;
    if (!allowedToUse(meta, state.email)) {
      blocked(meta);
      return;
    }
    state.meta = meta;
    return Promise.resolve(window.restoreProjectSnapshot(snap, false)).then(function () {
      state.fileId = (file && file.id) || state.fileId;
      state.fileModified = (file && file.modifiedTime) || '';
      state.dirty = false;
      renderIdentity();
      setStatus(
        'Signed in as ' + escapeHtml(state.email) +
        '. Data updated from Drive' + (state.fileModified ? ' · file changed ' + escapeHtml(fmtTime(state.fileModified)) : '') + '.',
        'ok'
      );
    });
  }

  function blocked(meta) {
    var main = document.querySelector('main.app-shell');
    if (main) main.classList.add('ds-blocked');
    var box = document.createElement('section');
    box.className = 'ds-blocked-card';
    box.id = 'dsBlocked';
    box.innerHTML =
      '<h2>This account is not on the advisors list</h2>' +
      '<p>' + escapeHtml(state.email || 'This Google account') + ' signed in, but the data file is limited to the advisors Dr. Salah has added.</p>' +
      '<p class="ds-hint">Ask Dr. Salah to add this address to the list of advisors in the data file.</p>' +
      '<button type="button" class="ds-btn" id="dsSwitch">Sign in with another account</button>';
    document.body.appendChild(box);
    var b = $('dsSwitch');
    if (b) b.addEventListener('click', function () {
      state.token = null; state.expiresAt = 0; state.email = '';
      box.remove();
      if (main) main.classList.remove('ds-blocked');
      renderIdentity();
      signIn().then(function () { onSync(); }).catch(function (e) { setStatus(escapeHtml(e.message), 'bad'); });
    });
  }

  function unblock() {
    var box = $('dsBlocked');
    if (box) box.remove();
    var main = document.querySelector('main.app-shell');
    if (main) main.classList.remove('ds-blocked');
  }

  /* ---------------- actions ---------------- */

  function onSync() {
    if (state.busy) return;
    unblock();
    setBusy(true);
    ensureAuth()
      .then(function () { return findFile(); })
      .then(function (file) {
        if (!file) {
          var payload = buildPayload();
          return createFile(payload).then(function (created) {
            state.fileId = created.id;
            state.fileModified = created.modifiedTime;
            state.dirty = false;
            state.meta = payload.meta;
            renderIdentity();
            setStatus('Created the data file in Drive. Every advisor you add can now open it.', 'ok');
          });
        }
        state.fileId = file.id;
        var first = Promise.resolve();
        if (state.dirty) {
          first = updateFile(file.id, buildPayload()).then(function (u) {
            state.fileModified = u.modifiedTime;
            state.dirty = false;
          });
        }
        return first
          .then(function () { return readFile(file.id); })
          .then(function (snap) { return applySnapshot(snap, file); });
      })
      .catch(function (e) { setStatus(escapeHtml(e.message), 'bad'); })
      .then(function () { setBusy(false); });
  }

  function pushQuietly() {
    if (!signedIn()) return Promise.resolve();
    var payload = buildPayload();
    if (!state.fileId) {
      return createFile(payload).then(function (c) {
        state.fileId = c.id; state.fileModified = c.modifiedTime; state.dirty = false;
      });
    }
    return updateFile(state.fileId, payload).then(function (u) {
      state.fileModified = u.modifiedTime; state.dirty = false;
    });
  }

  function schedulePush() {
    if (!signedIn()) {
      setStatus(
        CFG.googleClientId
          ? 'Saved in this browser. Press Update student data to sign in and save to Drive.'
          : 'Saved in this browser. Google Drive sync starts once the client ID is added.',
        'warn'
      );
      return;
    }
    setStatus('Saving to Drive…');
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(function () {
      pushQuietly().then(function () {
        setStatus('Saved to Drive · ' + escapeHtml(fmtTime(new Date().toISOString())) + '.', 'ok');
      }).catch(function (e) {
        setStatus('Could not save to Drive: ' + escapeHtml(e.message), 'bad');
      });
    }, CFG.autoSaveDelayMs);
  }

  function downloadBlob(name, text, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function onDownload() {
    var snap = buildPayload();
    var stamp = new Date().toISOString().slice(0, 10);
    downloadBlob('academic-advisor-data-' + stamp + '.json', JSON.stringify(snap), 'application/json;charset=utf-8');
    setStatus('Saved a copy of the data file to this device.', 'ok');
  }

  function onFilePicked(e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    file.text().then(function (t) {
      var snap;
      try { snap = JSON.parse(t); }
      catch (err) { throw new Error('That file is not a data file. Pick the .json file saved from this page.'); }
      return applySnapshot(snap, null);
    }).then(function () {
      if (window.queueSaveProject) window.queueSaveProject();
    }).catch(function (err) {
      setStatus(escapeHtml(err.message), 'bad');
    }).then(function () { e.target.value = ''; });
  }

  function renderAdvisors() {
    var box = $('dsAdvisors');
    var list = $('dsEmailList');
    if (!box || !list) return;
    var meta = state.meta || {};
    var emails = Array.isArray(meta.allowedEmails) ? meta.allowedEmails : [];
    var owner = meta.ownerEmail || '';
    if (!emails.length && owner) emails = [owner];
    list.innerHTML = emails.length
      ? emails.map(function (mail) {
          return '<li><span>' + escapeHtml(mail) + (mail.toLowerCase() === String(owner).toLowerCase() ? ' · owner' : '') + '</span>' +
            (String(mail).toLowerCase() === String(owner).toLowerCase() ? '' : '<button type="button" data-remove="' + escapeHtml(mail) + '">Remove</button>') +
            '</li>';
        }).join('')
      : '<li class="ds-empty">Only the account that created the data file can open it until you add an advisor.</li>';
    box.style.display = signedIn() ? '' : 'none';
  }

  function onAddAdvisor() {
    var input = $('dsAddEmail');
    var value = (input.value || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) {
      setStatus('That does not look like an email address.', 'bad');
      return;
    }
    var meta = state.meta || {};
    var emails = Array.isArray(meta.allowedEmails) ? meta.allowedEmails.slice() : [];
    if (emails.map(function (e) { return e.toLowerCase(); }).indexOf(value) === -1) emails.push(value);
    meta.allowedEmails = emails;
    if (!meta.ownerEmail) meta.ownerEmail = state.email;
    state.meta = meta;
    input.value = '';
    renderAdvisors();
    pushQuietly().then(function () {
      setStatus('Advisor added. It is saved in the data file.', 'ok');
    }).catch(function (e) { setStatus(escapeHtml(e.message), 'bad'); });
  }

  function onRemoveAdvisor(e) {
    var btn = e.target.closest('[data-remove]');
    if (!btn) return;
    var mail = btn.getAttribute('data-remove').toLowerCase();
    var meta = state.meta || {};
    meta.allowedEmails = (meta.allowedEmails || []).filter(function (x) { return x.toLowerCase() !== mail; });
    state.meta = meta;
    renderAdvisors();
    pushQuietly().then(function () {
      setStatus('Advisor removed.', 'ok');
    }).catch(function (err) { setStatus(escapeHtml(err.message), 'bad'); });
  }

  /* ---------------- autosave hook ---------------- */

  function hookSaves() {
    if (typeof window.queueSaveProject !== 'function') return;
    if (window.queueSaveProject.__dsHooked) return;
    var orig = window.queueSaveProject;
    var wrapped = function () {
      var out = orig.apply(this, arguments);
      state.dirty = true;
      schedulePush();
      return out;
    };
    wrapped.__dsHooked = true;
    window.queueSaveProject = wrapped;
  }

  function boot() {
    buildPanel();
    hookSaves();
    renderIdentity();
    var who = $('dsWhere');
    if (who && !CFG.googleClientId) {
      setStatus(
        'This browser keeps your work. Google Drive sync starts working once the client ID is added — one value from the one-time Google setup.',
        'warn'
      );
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  window.AA = { state: state, sync: onSync, signIn: signIn, buildPayload: buildPayload };
})();
