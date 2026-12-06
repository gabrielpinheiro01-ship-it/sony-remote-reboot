/*
 * Hub Real web app: the phone app (viewer/) for any browser, served by the camera itself.
 * Screens, sizes and behaviour follow the app's sources; comments name the matching file.
 * Plain script, no build step needed (the camera build minifies it).
 */
(function () {
  'use strict';

  var STATE_POLL_MS = 1000;
  var LATEST_POLL_MS = 4000;
  var PAGE = 60;
  var SCRUB_STEP_PX = 26;
  var AP_HOST = '192.168.122.1';
  // app/(tabs)/index.tsx
  var CAPTURE_COLUMN_W = 92;
  var SIDE_PANEL_W = 300;
  var MIN_OVERLAY_W = 520;
  // Wide screens: the settings row and the shutter row under the live view take about this much
  var STAGE_CONTROLS_H = 200;

  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function each(list, fn) { Array.prototype.forEach.call(list, fn); }

  // --- API (lib/camera.ts) -------------------------------------------------------------------------

  function request(path, options, timeoutMs) {
    var controller = window.AbortController ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, timeoutMs || 8000) : null;
    var init = options || {};
    if (controller) init.signal = controller.signal;
    return fetch(path, init).then(function (res) {
      if (timer) clearTimeout(timer);
      if (!res.ok) return res.text().then(function (t) { throw new Error(t || res.status); });
      return res.json();
    }, function (e) { if (timer) clearTimeout(timer); throw e; });
  }
  function post(path, body, timeoutMs) {
    return request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }, timeoutMs);
  }
  var api = {
    info: function () { return request('/api/info', null, 3000); },
    state: function () { return request('/api/camera'); },
    apply: function (changes) { return post('/api/camera', changes, 20000); },
    shoot: function () { return post('/api/camera/shutter', {}, 35000); },
    movie: function (action) { return post('/api/camera/movie', { action: action }, 15000); },
    focus: function (action) { return post('/api/camera/focus', { action: action }, 6000); },
    focusDrive: function (direction) { return post('/api/camera/focusdrive', { direction: direction, speed: 0 }); },
    zoom: function (direction) { return post('/api/camera/zoom', { direction: direction, speed: 0 }); },
    zoomTo: function (target) { return post('/api/camera/zoom', { target: target }); },
    magnify: function (action, dx, dy) { return post('/api/camera/magnify', { action: action, dx: dx || 0, dy: dy || 0 }); },
    photos: function (offset, limit) { return request('/api/photos?offset=' + offset + '&limit=' + limit, null, 25000); },
    photo: function (id) { return request('/api/photos/' + id); },
    movies: function (offset, limit) { return request('/api/movies?offset=' + offset + '&limit=' + limit); },
    event: function () { return request('/api/event'); },
    startEvent: function (name) { return post('/api/event', { name: name }); },
    wifi: function () { return request('/api/wifi'); },
    buttons: function () { return request('/api/buttons'); },
    setButton: function (key, action) { return post('/api/buttons', { key: key, action: action }, 8000); },
    remote: function () { return request('/api/remote', null, 5000); },
    // cameraId: the camera this ★ is for (it refuses if another body answers at the same address)
    highlight: function (key, cameraId) { return post('/api/remote', { action: 'highlight', key: key, cameraId: cameraId || '' }); },
    wifiAction: function (body) { return post('/api/wifi', body, 20000); },
  };
  // Images are cached by URL and photo ids can be reused, so the capture time versions them
  function photoUrl(item, kind) { return '/api/photos/' + item.id + '/' + kind + '?v=' + item.date; }

  // --- labels (lib/labels.ts) ----------------------------------------------------------------------

  var SCENE_MODES = {
    auto: 'Auto inteligente', 'program-auto': 'Programa automático', 'aperture-priority': 'Prioridade de abertura', 'shutter-speed': 'Prioridade de velocidade',
    'manual-exposure': 'Exposição manual', portrait: 'Retrato', sports: 'Esportes', macro: 'Macro', landscape: 'Paisagem', sunset: 'Pôr do sol',
    night: 'Cena noturna', 'night-portrait': 'Retrato noturno', 'hand-held-twilight': 'Crepúsculo sem tripé', 'anti-motion-blur': 'Anti-desfoque de movimento',
  };
  var MODE_BADGES = { auto: 'iA', 'program-auto': 'P', 'aperture-priority': 'A', 'shutter-speed': 'S', 'manual-exposure': 'M' };
  var WHITE_BALANCE = {
    auto: 'WB automático', daylight: 'Luz do dia', shade: 'Sombra', 'cloudy-daylight': 'Nublado', incandescent: 'Incandescente',
    'fluorescent-coolwhite': 'Fluorescente: branco quente', 'fluorescent-daywhite': 'Fluorescente: branco frio', 'fluorescent-daylight': 'Fluorescente: luz do dia',
    'warm-fluorescent': 'Fluorescente: branco morno', flash: 'Flash', custom: 'Personalizado', 'color-temp': 'Temperatura de cor', 'underwater-auto': 'Subaquático automático',
  };
  var DRIVE_MODES = { single: 'Foto única', burst: 'Contínuo', 'speed-prior-burst': 'Contínuo prioridade de velocidade', bracket: 'Bracketing' };
  var FOCUS_MODES = { auto: 'AF', manual: 'MF', dmf: 'DMF' };
  var SHUTTER_SPEEDS = ['30"', '25"', '20"', '15"', '13"', '10"', '8"', '6"', '5"', '4"', '3.2"', '2.5"', '2"', '1.6"', '1.3"', '1"',
    '0.8"', '0.6"', '0.5"', '0.4"', '1/3', '1/4', '1/5', '1/6', '1/8', '1/10', '1/13', '1/15', '1/20', '1/25', '1/30', '1/40', '1/50',
    '1/60', '1/80', '1/100', '1/125', '1/160', '1/200', '1/250', '1/320', '1/400', '1/500', '1/640', '1/800', '1/1000', '1/1250',
    '1/1600', '1/2000', '1/2500', '1/3200', '1/4000'];
  var APERTURES = [1.4, 1.6, 1.8, 2, 2.2, 2.5, 2.8, 3.2, 3.5, 4, 4.5, 5, 5.6, 6.3, 7.1, 8, 9, 10, 11, 13, 14, 16, 18, 20, 22];

  function sceneName(m) { return SCENE_MODES[m] || m; }
  function driveName(d, timer) { return timer > 0 ? 'Temporizador: ' + timer + ' s' : (DRIVE_MODES[d] || d); }
  function focusName(mode, af) { return mode === 'auto' && af ? af.toUpperCase() : (FOCUS_MODES[mode] || mode); }
  function formatEv(index, step) {
    var v = index * step;
    if (Math.abs(v) < 0.05) return '±0.0';
    return (v > 0 ? '+' : '-') + Math.abs(v).toFixed(1);
  }
  function formatExposure(seconds) {
    if (seconds <= 0) return '-';
    if (seconds >= 0.4) return Math.round(seconds * 10) / 10 + '"';
    return '1/' + Math.round(1 / seconds);
  }
  function range(from, to) {
    var out = [], step = from <= to ? 1 : -1;
    for (var i = from; step > 0 ? i <= to : i >= to; i += step) out.push(i);
    return out;
  }
  function withCurrent(values, current) { return values.indexOf(current) >= 0 ? values : [current].concat(values); }
  function aspectOf(text) {
    var p = String(text || '').split(':');
    var w = Number(p[0]), h = Number(p[1]);
    return w > 0 && h > 0 ? w / h : 16 / 9;
  }
  function exifRotation(o) { return o === 6 ? 90 : o === 3 ? 180 : o === 8 ? 270 : 0; }
  function mb(bytes) { return (bytes / 1048576).toFixed(1); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  // A wall-clock time kept as if it were UTC, with its offset in minutes: 2026-12-06T09:15:02-03:00
  function wallClockIso(ms, offsetMin) {
    var d = new Date(ms), o = Math.abs(offsetMin);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + 'T' + pad2(d.getUTCHours()) + ':' +
      pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds()) + (offsetMin < 0 ? '-' : '+') + pad2(Math.floor(o / 60)) + ':' + pad2(o % 60);
  }
  function fit(w, h, aspect) { return w / aspect > h ? { width: h * aspect, height: h } : { width: w, height: w / aspect }; }
  function haptic(ms) { if (navigator.vibrate) navigator.vibrate(ms || 8); }

  // --- thumbnail cache (lib/thumbCache.ts) ------------------------------------------------------------
  // The gallery's small thumbnails are kept in this browser (IndexedDB, which works over http) so
  // photos already seen show at once and don't cost the camera's Wi-Fi again. Thumbnails only;
  // past the user's size limit the least recently used go.

  var MB = 1024 * 1024;
  var CACHE_SIZES_MB = [50, 100, 200, 500, 1000];
  var thumbCache = (function () {
    var LIMIT_KEY = 'thumbCacheMaxMB';
    var maxBytes = 100 * MB;
    try { maxBytes = (Number(localStorage.getItem(LIMIT_KEY)) || 100) * MB; } catch (e) { /* default */ }
    var meta = {};          // key -> { size, used }
    var urls = {};          // key -> object URL
    var pending = {};
    var waiting = [], running = 0;
    var listeners = [];
    var db = new Promise(function (resolve) {
      try {
        var open = indexedDB.open('ilce-thumbs', 1);
        open.onupgradeneeded = function () { open.result.createObjectStore('thumbs', { keyPath: 'key' }); };
        open.onsuccess = function () {
          var d = open.result;
          // Sizes and last use of everything stored, for the limit
          var cursor = d.transaction('thumbs').objectStore('thumbs').openCursor();
          cursor.onsuccess = function () {
            var c = cursor.result;
            if (c) { meta[c.value.key] = { size: c.value.size, used: c.value.used }; c.continue(); }
            else { changed(); resolve(d); }
          };
          cursor.onerror = function () { resolve(d); };
        };
        open.onerror = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
    function changed() { listeners.forEach(function (l) { l(); }); }
    function store(d, mode) { return d.transaction('thumbs', mode).objectStore('thumbs'); }
    function keyFor(item) { return item.id + '-' + item.date; }
    function usage() { var t = 0; for (var k in meta) t += meta[k].size; return t; }
    function evict(d) {
      var total = usage();
      Object.keys(meta).sort(function (a, b) { return meta[a].used - meta[b].used; }).forEach(function (k) {
        if (total <= maxBytes) return;
        total -= meta[k].size;
        delete meta[k];
        if (urls[k]) { URL.revokeObjectURL(urls[k]); delete urls[k]; }
        if (d) store(d, 'readwrite').delete(k);
      });
    }
    function slot(work) {
      return new Promise(function (resolve) {
        var start = function () {
          running++;
          work().then(resolve, function () { resolve(null); }).then(function () { running--; var next = waiting.shift(); if (next) next(); });
        };
        if (running < 3) start(); else waiting.push(start);
      });
    }
    // Object URL of the thumbnail, from the cache or downloaded into it
    function get(item) {
      var key = keyFor(item);
      if (urls[key]) { if (meta[key]) meta[key].used = Date.now(); return Promise.resolve(urls[key]); }
      if (pending[key]) return pending[key];
      pending[key] = db.then(function (d) {
        var cached = !d || !meta[key] ? Promise.resolve(null) : new Promise(function (resolve) {
          var req = store(d, 'readonly').get(key);
          req.onsuccess = function () { resolve(req.result || null); };
          req.onerror = function () { resolve(null); };
        });
        return cached.then(function (record) {
          if (record) {
            record.used = Date.now();
            meta[key].used = record.used;
            store(d, 'readwrite').put(record);
            return record.blob;
          }
          return slot(function () {
            return fetch(photoUrl(item, 'small')).then(function (res) {
              if (!res.ok) throw new Error(res.status);
              return res.blob();
            }).then(function (blob) {
              var now = Date.now();
              meta[key] = { size: blob.size, used: now };
              if (d) store(d, 'readwrite').put({ key: key, blob: blob, size: blob.size, used: now });
              evict(d);
              changed();
              return blob;
            });
          });
        });
      }).then(function (blob) {
        delete pending[key];
        if (!blob) return null;
        urls[key] = URL.createObjectURL(blob);
        return urls[key];
      }, function () { delete pending[key]; return null; });
      return pending[key];
    }
    return {
      get: get,
      usage: usage,
      limitMB: function () { return Math.round(maxBytes / MB); },
      setLimitMB: function (mb) {
        maxBytes = mb * MB;
        try { localStorage.setItem(LIMIT_KEY, String(mb)); } catch (e) { /* session only */ }
        db.then(function (d) { evict(d); changed(); });
      },
      clear: function () {
        meta = {};
        db.then(function (d) { if (d) store(d, 'readwrite').clear(); changed(); });
      },
      onChange: function (l) { listeners.push(l); },
    };
  })();
  // A thumbnail into an <img> or a background, once it's cached
  function showThumb(target, item) {
    thumbCache.get(item).then(function (url) {
      if (!url) return;
      if (target.tagName === 'IMG') target.src = url;
      else target.style.backgroundImage = 'url("' + url + '")';
    });
  }

  // --- viewport -------------------------------------------------------------------------------------
  // Opened from the home screen, iOS reports a viewport short by the status bar (innerHeight 812
  // on an 874 pt screen) and pins "bottom: 0" there, leaving a gap; only 100lvh is right, so the
  // layout goes by it there (in Safari, with toolbars, lvh would be too tall instead)
  // (That happens with a translucent status bar, as home-screen icons added before 0.19 have; the
  // page now asks for an opaque one, which also keeps iOS from darkening the top of the screen.)
  var probe = el('div');
  probe.style.cssText = 'position:fixed;top:0;left:0;width:0;visibility:hidden;pointer-events:none;' +
    'height:100lvh;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.appendChild(probe);
  var standalone = window.navigator.standalone === true &&
    probe.getBoundingClientRect().height - window.innerHeight > 1 && parseFloat(getComputedStyle(probe).paddingTop) > 0;
  if (standalone) document.documentElement.classList.add('standalone');
  function viewport() {
    var cs = getComputedStyle(probe);
    return {
      width: window.innerWidth,
      height: standalone ? probe.getBoundingClientRect().height || window.innerHeight : window.innerHeight,
      top: parseFloat(cs.paddingTop) || 0, right: parseFloat(cs.paddingRight) || 0,
      bottom: parseFloat(cs.paddingBottom) || 0, left: parseFloat(cs.paddingLeft) || 0,
    };
  }

  // Tablets and computers (the short side 600 or more: no phone is that wide) get their own layout:
  // a sidebar instead of the tab bar, the controls beside the live view (under it when upright),
  // sheets as dialogs
  function isWide() {
    var vp = viewport();
    return Math.min(vp.width, vp.height) >= 600;
  }
  function applyWide() { document.body.classList.toggle('wide', isWide()); }
  applyWide();

  // --- state ---------------------------------------------------------------------------------------

  var state = null;
  var info = null;
  var connected = false;
  var busy = false;
  var af = 'idle';
  var manualRotation = 0;
  var latest = null;
  var latestId = null;
  var tab = 'shoot';

  function cameraKnowsOrientation() { return !!state && state.orientation >= 0; }
  // As index.tsx: the camera's orientation, else its display roll, else the latest shot / button
  function rollToDegrees(roll) { return roll === 1 ? 90 : roll === 2 ? 180 : roll === 3 ? 270 : 0; }
  function rotation() {
    if (cameraKnowsOrientation()) return state.orientation;
    if (state && state.roll >= 0) return rollToDegrees(state.roll);
    return manualRotation;
  }

  function pollState() {
    if (busy) return;
    api.state().then(function (s) {
      state = s;
      setConnected(true);
      if (checkCamera(s.cameraId) && !cam.ok) identify().catch(function () { /* next poll */ });
      render();
    }, function () { setConnected(false); });
  }

  function setConnected(on) {
    if (on === connected) return;
    connected = on;
    cam.ok = false;
    connGen++;
    if (on) {
      startLive();
      identify().catch(function () { /* retried by the No iPhone poll */ });
      refreshLatest();
    } else {
      live.removeAttribute('src');
    }
    render();
    renderConnect();
  }

  // --- which camera ---------------------------------------------------------------------------------
  // In access point mode every A7II is 192.168.122.1: an iPhone that joins another camera's Wi-Fi
  // keeps the same page and address. /api/info says which body answers (serial number, from app
  // 0.24.3); the No iPhone tab keeps each camera's photos, mark and ★ apart by it. Until the camera is
  // identified after each (re)connection, nothing is received from it or marked on it.
  var cam = { id: null, ok: false, tz: null };   // id '' = a camera app too old to say
  var connGen = 0, identifying = null;
  var CAMERAS_KEY = 'inboxCameras', LAST_CAMERA_KEY = 'inboxLastCamera';
  function knownCameras() {
    try { return JSON.parse(localStorage.getItem(CAMERAS_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function cameraInfo(id) { return knownCameras()[id] || {}; }
  function saveCamera(id, patch) {
    var all = knownCameras();
    all[id] = Object.assign(all[id] || {}, patch);
    try { localStorage.setItem(CAMERAS_KEY, JSON.stringify(all)); } catch (e) { /* session only */ }
    return all[id];
  }
  function cameraLabel(id) {
    var c = cameraInfo(id);
    if (id === '') return 'Câmera sem número (app antigo)';
    var name = c.model || 'Câmera';
    var serial = c.serial || id;
    return name + ' ·' + String(serial).slice(-4) + (c.prefix ? ' (' + c.prefix.replace(/[_-]$/, '') + ')' : '');
  }
  function cleanCameraId(id) { return String(id).replace(/[^A-Za-z0-9]/g, '').slice(0, 40); }
  // The camera said who it is in an answer (state, photo list, original): another body means the iPhone
  // moved to another camera's Wi-Fi without the connection ever dropping. Returns false then.
  // A missing id after a camera that had one is another body too (one with an older app).
  function checkCamera(id) {
    if (!cam.ok) return true;
    var same = id === undefined || id === null || id === '' ? cam.id === '' : cleanCameraId(id) === cam.id;
    if (same) return true;
    cam.ok = false;
    connGen++;
    identify().catch(function () { /* retried by the No iPhone poll */ });
    return false;
  }
  function identify() {
    if (identifying) return identifying;
    var g = connGen;
    identifying = api.info().then(function (i) {
      identifying = null;
      if (g !== connGen || !connected) return; // the answer of a camera we already left
      info = i;
      var id = i.cameraId ? cleanCameraId(i.cameraId) : '';
      var tz = typeof i.tzOffsetMin === 'number' && Math.abs(i.tzOffsetMin) <= 14 * 60 ? i.tzOffsetMin : null;
      saveCamera(id, { model: i.model || '', serial: i.serial || '', tz: tz, seen: Date.now() });
      try { localStorage.setItem(LAST_CAMERA_KEY, id); } catch (e) { /* session only */ }
      if (id !== cam.id) remoteBoot = null; // another camera's button presses are not new presses
      cam.id = id; cam.tz = tz; cam.ok = true;
      inbox.cameraIdentified(id);
      renderPrefix();
      render(); renderConnect();
    }, function (e) { identifying = null; throw e; });
    return identifying;
  }

  function apply(changes) {
    busy = true;
    render();
    return api.apply(changes).then(function (s) { state = s; }, function (e) { toast('Falha ao ajustar: ' + e.message); })
      .then(function () { busy = false; render(); });
  }

  var toastTimer;
  function toast(text) {
    // The shooting screen's toast is hidden with it: Ajustes has its own
    var t = tab === 'connect' ? $('connect-toast') : $('toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2500);
  }

  // --- live view (components/LiveView.tsx) --------------------------------------------------------

  var live = $('live');
  // Paused while a movie plays, which needs all of the camera's Wi-Fi
  var livePaused = false;
  // Only on the shooting screen: elsewhere the stream would take the Wi-Fi the photos need
  function startLive() { if (!document.hidden && !livePaused && tab === 'shoot') live.src = '/api/liveview?t=' + Date.now(); }
  live.onerror = function () {
    // The stream drops when Wi-Fi hiccups; reconnect
    setTimeout(function () { if (connected) startLive(); }, 1000);
  };
  // Safari doesn't always report a dropped MJPEG stream; a broken image means start over
  setInterval(function () {
    if (connected && !document.hidden && live.complete && live.naturalWidth === 0) startLive();
  }, 3000);

  // --- layout: portrait / landscape with the settings over the live view / beside it ----------------

  var liveBox = { width: 0, height: 0 };
  function layout() {
    var vp = viewport();
    var landscape = vp.width > vp.height;
    var deg = rotation();
    var frameAspect = aspectOf(state && state.imageAspect);
    var liveAspect = deg === 90 || deg === 270 ? 1 / frameAspect : frameAspect;
    var mode = 'portrait';
    var panelW = 0;
    if (isWide() && landscape) {
      // The controls beside the live view or under it: whichever leaves the larger picture (a 16:9
      // view in an ordinary window is far bigger with them under it)
      var availW = vp.width - $('tabs').offsetWidth - vp.right;
      var availH = vp.height - vp.top - vp.bottom;
      var beside = fit(availW - (vp.width >= 1200 ? 420 : 360) - 32, availH - 32, liveAspect);
      var under = fit(availW - 32, availH - STAGE_CONTROLS_H - 32, liveAspect);
      mode = under.width * under.height > beside.width * beside.height * 1.1 ? 'stage' : 'desk';
    } else if (landscape) {
      var landscapeW = vp.width - CAPTURE_COLUMN_W - vp.left - vp.right;
      var landscapeH = vp.height - vp.top - vp.bottom;
      mode = fit(landscapeW, landscapeH, liveAspect).width >= MIN_OVERLAY_W ? 'overlay' : 'side';
      liveBox = fit(mode === 'overlay' ? landscapeW : landscapeW - SIDE_PANEL_W, landscapeH, liveAspect);
      panelW = landscapeW - liveBox.width;
    }
    document.body.setAttribute('data-orientation', landscape ? 'landscape' : 'portrait');
    if (document.body.getAttribute('data-layout') !== mode) {
      document.body.setAttribute('data-layout', mode);
      placeControls(mode);
    }
    if (!landscape || mode === 'desk' || mode === 'stage') {
      // The live view gets what the dial, focus row and capture bar (or the side panel) leave
      var area = $('live-area');
      liveBox = fit(area.clientWidth, area.clientHeight, liveAspect);
    } else {
      $('live-area').style.width = mode === 'side' ? liveBox.width + 'px' : '';
      $('panel').style.width = panelW + 'px';
    }
    var box = $('live-box');
    box.style.width = liveBox.width + 'px';
    box.style.height = liveBox.height + 'px';
    var sideways = deg === 90 || deg === 270;
    live.style.width = (sideways ? liveBox.height : liveBox.width) + 'px';
    live.style.height = (sideways ? liveBox.width : liveBox.height) + 'px';
    live.style.transform = 'translate(-50%, -50%) rotate(' + deg + 'deg)';
    renderGuide();
  }

  // Where the dial, the focus row and the zoom control go in each layout
  var captureLeft = el('div', 'capture-group left');
  var captureRight = el('div', 'capture-group right');
  var captureExtra = el('div', 'capture-extra');
  function placeControls(mode) {
    var dial = $('dial'), mf = $('mf-row'), zoom = $('zoom');
    var capture = $('capture'), latestButton = $('latest'), afButtonEl = $('af');
    // The shutter row: latest and zoom left of the shutter, focus and AF right of it, under the view
    if (mode === 'stage') {
      captureLeft.appendChild(latestButton);
      captureLeft.appendChild(zoom);
      captureRight.appendChild(mf);
      captureRight.appendChild(afButtonEl);
      captureRight.appendChild($('rec'));
      capture.insertBefore(captureLeft, capture.firstChild);
      if (captureExtra.parentNode) capture.removeChild(captureExtra);
      capture.appendChild(captureRight);
      $('panel').appendChild(dial);
      $('shoot').appendChild($('key-hints'));
      dial.classList.remove('strip');
      mf.classList.remove('compact');
      return;
    }
    capture.insertBefore(latestButton, $('shutter'));
    // AF and record share the shutter's right side, so the shutter stays centred
    captureExtra.appendChild(afButtonEl);
    captureExtra.appendChild($('rec'));
    capture.appendChild(captureExtra);
    if (captureLeft.parentNode) capture.removeChild(captureLeft);
    if (captureRight.parentNode) capture.removeChild(captureRight);
    if (mode !== 'desk') $('shoot').appendChild($('key-hints'));
    dial.classList.toggle('strip', mode === 'overlay');
    mf.classList.toggle('compact', mode === 'overlay');
    if (mode === 'overlay') {
      $('bottom-overlay').appendChild(mf);
      $('bottom-overlay').appendChild(dial);
      $('live-box').appendChild(zoom);
    } else if (mode === 'side') {
      $('panel').appendChild(zoom);
      $('panel').appendChild(dial);
      $('panel').appendChild(mf);
    } else if (mode === 'desk') {
      $('panel').appendChild(dial);
      $('panel').appendChild(mf);
      $('panel').appendChild(zoom);
      $('panel').appendChild($('key-hints'));
    } else {
      $('controls').appendChild(dial);
      $('controls').appendChild(mf);
      $('live-box').appendChild(zoom);
    }
  }

  function rotateArea(a, deg) {
    if (deg === 90) return { x: 1 - (a.y + a.h), y: a.x, w: a.h, h: a.w };
    if (deg === 180) return { x: 1 - (a.x + a.w), y: 1 - (a.y + a.h), w: a.w, h: a.h };
    if (deg === 270) return { x: a.y, y: 1 - (a.x + a.w), w: a.h, h: a.w };
    return a;
  }
  function unrotatePoint(u, v, deg) {
    if (deg === 90) return { x: v, y: 1 - u };
    if (deg === 180) return { x: 1 - u, y: 1 - v };
    if (deg === 270) return { x: 1 - v, y: u };
    return { x: u, y: v };
  }

  // --- render the shooting screen ------------------------------------------------------------------

  function render() {
    layout();
    var s = state;
    $('offline').hidden = connected;
    $('dot').className = connected ? 'on' : '';
    $('model').textContent = connected ? (info ? info.model : '') : 'Desconectado';
    var battery = $('battery');
    var showBattery = connected && s && s.battery >= 0;
    battery.hidden = !showBattery;
    if (showBattery) {
      battery.firstChild.textContent = s.battery > 60 ? '' : s.battery > 15 ? '' : '';
      battery.lastChild.textContent = s.battery + '%';
      battery.classList.toggle('low', s.battery <= 15);
    }
    var shots = $('shots');
    // While a movie is on, recording time left takes the place of shots left
    var remain = movieActive() && s.movie ? s.movie.remainSeconds : -1;
    if (connected && s && movieActive()) {
      shots.hidden = !(remain >= 0);
      if (!shots.hidden) shots.textContent = 'Restam ' + formatRecTime(remain);
    } else {
      shots.hidden = !(connected && s && s.shotsLeft >= 0);
      if (!shots.hidden) shots.textContent = s.shotsLeft + ' fotos';
    }
    renderMovie();
    $('busy').hidden = !busy;
    var badge = $('focus-badge');
    badge.hidden = !s;
    if (s) {
      badge.textContent = focusName(s.focusMode, s.afMode);
      badge.className = af === 'focused' ? 'ok' : af === 'failed' ? 'fail' : '';
    }
    $('rotate').hidden = !(connected && !cameraKnowsOrientation());
    each([$('shutter'), $('af'), $('zoom'), $('rec')], function (b) { b.classList.toggle('disabled-control', !connected); });
    if (connected && movieActive()) {
      $('shutter').classList.add('disabled-control');
      $('af').classList.add('disabled-control');
    }
    if (!s) return;
    renderAfFrames();
    renderDial();
    renderZoom();
    renderManualFocus();
  }

  // Green frames where the camera found focus (orange when it couldn't confirm it)
  function renderAfFrames() {
    var holder = $('af-frames');
    holder.innerHTML = '';
    var a = state.af;
    if (!a || (state.magnifier && state.magnifier.on) || (a.status !== 'lock' && a.status !== 'warn')) return;
    a.areas.forEach(function (area) {
      var r = rotateArea(area, rotation());
      var f = el('i', a.status === 'warn' ? 'warn' : '');
      f.style.left = r.x * liveBox.width + 'px';
      f.style.top = r.y * liveBox.height + 'px';
      f.style.width = r.w * liveBox.width + 'px';
      f.style.height = r.h * liveBox.height + 'px';
      holder.appendChild(f);
    });
  }

  // --- settings (settingsFor in index.tsx) --------------------------------------------------------

  function settings(s) {
    var drive = (s.driveModeValues || []).filter(function (d) { return d !== 'bracket'; })
      .map(function (d) { return { value: d + '/0', label: driveName(d, 0) }; });
    (s.selfTimerValues || []).forEach(function (t) { if (t > 0) drive.push({ value: 'single/' + t, label: driveName('single', t) }); });
    var timer = s.selfTimer || 0;
    var modes = Object.keys(SCENE_MODES).filter(function (m) { return s.sceneModeValues.indexOf(m) >= 0; })
      .concat(s.sceneModeValues.filter(function (m) { return !SCENE_MODES[m]; }));
    return [
      { key: 'shutter', label: 'Velocidade', title: 'Velocidade do obturador', current: s.shutterText,
        options: withCurrent(SHUTTER_SPEEDS, s.shutterText).map(function (v) { return { value: v, label: v }; }),
        disabled: !(s.mode === 'manual' || s.mode === 'shutter'), changes: function (v) { return { shutter: v }; } },
      { key: 'aperture', label: 'Abertura', current: String(s.aperture), display: s.aperture > 0 ? 'F' + s.aperture : '--',
        options: withCurrent(APERTURES.map(String), String(s.aperture)).map(function (v) { return { value: v, label: 'F' + v }; }),
        disabled: !(s.mode === 'manual' || s.mode === 'aperture'), changes: function (v) { return { aperture: Number(v) }; } },
      { key: 'iso', label: 'ISO', current: String(s.iso),
        options: s.isoValues.map(function (v) { return { value: String(v), label: v === 0 ? 'AUTO' : String(v) }; }),
        changes: function (v) { return { iso: Number(v) }; } },
      { key: 'ev', label: 'Compensação', current: String(s.ev),
        options: range(s.evMin, s.evMax).map(function (i) { return { value: String(i), label: formatEv(i, s.evStep) }; }),
        changes: function (v) { return { ev: Number(v) }; } },
      { key: 'sceneMode', label: 'Modo', title: 'Modo de disparo', current: s.sceneMode, display: MODE_BADGES[s.sceneMode] || 'SCN',
        options: modes.map(function (m) { return { value: m, label: sceneName(m) }; }),
        changes: function (v) { return { sceneMode: v }; } },
      { key: 'whiteBalance', label: 'WB', current: s.whiteBalance,
        display: s.whiteBalance === 'color-temp' && s.colorTemperature ? s.colorTemperature + 'K' : undefined,
        options: s.whiteBalanceValues.map(function (v) { return { value: v, label: WHITE_BALANCE[v] || v }; }),
        changes: function (v) { return { whiteBalance: v }; }, sheet: whiteBalanceSheet },
      { key: 'drive', label: 'Disparo', title: 'Modo de disparo contínuo', current: timer > 0 ? 'single/' + timer : s.driveMode + '/0', options: drive,
        changes: function (v) { var p = v.split('/'); return { driveMode: p[0], selfTimer: Number(p[1]) }; } },
      { key: 'focusMode', label: 'Foco', title: 'Modo de foco', current: s.focusMode, display: focusName(s.focusMode, s.afMode),
        options: (s.focusModeValues || ['auto', 'manual']).map(function (m) { return { value: m, label: focusName(m) }; }),
        changes: function (v) { return { focusMode: v }; } },
    ];
  }

  // ScrubChip (components/Controls.tsx): swipe sideways to turn the value like a dial, with the
  // neighbouring values faint at the sides and ruler ticks sliding along; tap for the wheels
  var chips = {};
  var dragging = null;

  // Which four settings lead the dial: a race wants speed, ISO, focus and burst at hand; a wedding
  // aperture, speed, ISO and white balance
  var PROFILES = {
    corrida: { label: 'Corrida', keys: ['shutter', 'iso', 'focusMode', 'drive'] },
    casamento: { label: 'Casamento', keys: ['aperture', 'shutter', 'iso', 'whiteBalance'] },
  };
  var profile = PROFILES[localStorage.getItem('dialProfile')] ? localStorage.getItem('dialProfile') : 'corrida';
  function orderedSettings(s) {
    var all = settings(s), keys = PROFILES[profile].keys;
    var lead = keys.map(function (k) { return all.filter(function (x) { return x.key === k; })[0]; }).filter(Boolean);
    return lead.concat(all.filter(function (x) { return keys.indexOf(x.key) < 0; }));
  }
  function setProfile(name) {
    profile = name;
    localStorage.setItem('dialProfile', name);
    renderProfile();
    if (state) renderDial();
  }
  function renderProfile() {
    each($('profile').children, function (b) { b.classList.toggle('active', b.dataset.profile === profile); });
    var labels = { shutter: 'velocidade', aperture: 'abertura', iso: 'ISO', focusMode: 'foco', drive: 'disparo contínuo', whiteBalance: 'WB' };
    var names = PROFILES[profile].keys.map(function (k) { return labels[k]; });
    $('profile-help').textContent = 'Em destaque: ' + names.slice(0, -1).join(', ') + ' e ' + names[names.length - 1] + '. Os outros ajustes ficam menores, logo abaixo.';
  }
  each($('profile').children, function (b) { b.onclick = function () { setProfile(b.dataset.profile); }; });
  renderProfile();

  // The camera's buttons: C1 marks a highlight, C2 turns receiving on/off, Fn switches the profile.
  // The camera keeps a short list of events; act on the ones newer than the last seen
  var remoteBoot = null, remoteLast = 0;
  function notify(text) { if (tab === 'inbox' || tab === 'gallery') inbox.toast(text); else toast(text); }
  function pollRemote() {
    if (!connected || document.hidden || !cam.ok) return;
    var g = connGen;
    api.remote().then(function (r) {
      if (g !== connGen || !checkCamera(r.cameraId) || !cam.ok) return;
      var events = r.events || [];
      var maxId = events.reduce(function (m, e) { return Math.max(m, e.id); }, 0);
      if (r.boot !== remoteBoot) {
        // First look (old presses don't count), or the camera app restarted (all of its are new)
        var first = remoteBoot === null;
        remoteBoot = r.boot;
        remoteLast = first ? maxId : 0;
      }
      events.forEach(function (e) {
        if (e.id <= remoteLast) return;
        remoteLast = e.id;
        if (e.type === 'receive') notify(inbox.toggleAuto() ? 'C2: receber fotos ligado' : 'C2: receber fotos desligado');
        else if (e.type === 'profile') { setProfile(profile === 'corrida' ? 'casamento' : 'corrida'); notify('Fn: perfil ' + PROFILES[profile].label); }
        else if (e.type === 'highlight') notify('C1: foto marcada como destaque');
      });
      inbox.setHighlights(r.highlights);
    }, function () { /* an older app on the camera, or offline */ });
  }
  setInterval(pollRemote, 2000);

  function renderDial() {
    var dial = $('dial');
    var lead = PROFILES[profile].keys;
    orderedSettings(state).forEach(function (setting, i) {
      var chip = chips[setting.key];
      if (!chip) {
        chip = buildChip(setting.label);
        chips[setting.key] = chip;
        bindChip(chip);
      }
      if (dial.children[i] !== chip) dial.insertBefore(chip, dial.children[i] || null);
      chip.classList.toggle('minor', lead.indexOf(setting.key) < 0);
      chip.setting = setting;
      if (dragging && dragging.chip === chip) return; // shows the value being scrubbed to
      var current = setting.options.filter(function (o) { return o.value === setting.current; })[0];
      chip.valueEl.textContent = setting.display || (current ? current.label : '--');
      // Words like "Contínuo" don't fit a quarter of a phone at the numbers' size
      chip.valueEl.classList.toggle('long', chip.valueEl.textContent.length > 6);
      chip.valueEl.classList.toggle('longer', chip.valueEl.textContent.length > 10);
      chip.classList.toggle('disabled', !!setting.disabled);
    });
  }

  function buildChip(label) {
    var chip = el('div', 'chip');
    chip.setAttribute('role', 'adjustable');
    chip.appendChild(el('small', '', label));
    chip.valueEl = chip.appendChild(el('b'));
    chip.prevEl = chip.appendChild(el('span', 'neighbour left'));
    chip.nextEl = chip.appendChild(el('span', 'neighbour right'));
    var ticks = el('div', 'ticks');
    chip.tickRow = ticks.appendChild(el('div', 'tick-row'));
    for (var i = 0; i < 9; i++) chip.tickRow.appendChild(el('i'));
    chip.appendChild(ticks);
    paintTicks(chip, false);
    return chip;
  }

  // DialTicks: opacity falls off from the centre; lit and sliding while dragging
  function paintTicks(chip, active) {
    each(chip.tickRow.children, function (t, i) {
      t.style.opacity = String(active ? 1 - Math.abs(i - 4) * 0.2 : 0.55 - Math.abs(i - 4) * 0.12);
    });
  }

  function bindChip(chip) {
    chip.addEventListener('pointerdown', function (e) {
      var setting = chip.setting;
      if (!setting || setting.disabled) return;
      var index = Math.max(0, setting.options.map(function (o) { return o.value; }).indexOf(setting.current));
      dragging = { chip: chip, x: e.clientX, y: e.clientY, start: index, index: index, moved: false };
      chip.classList.add('pressed');
    });
    chip.addEventListener('pointermove', function (e) {
      if (!dragging || dragging.chip !== chip) return;
      var dx = e.clientX - dragging.x;
      if (!dragging.moved) {
        if (Math.abs(dx) <= 8 || Math.abs(dx) <= Math.abs(e.clientY - dragging.y) * 1.5) return;
        dragging.moved = true;
        chip.classList.remove('pressed');
        chip.classList.add('dragging');
        paintTicks(chip, true);
        try { chip.setPointerCapture(e.pointerId); } catch (err) { /* already gone */ }
      }
      // Dragging left brings in the next value from the right
      var options = chip.setting.options;
      var index = Math.max(0, Math.min(options.length - 1, dragging.start - Math.round(dx / SCRUB_STEP_PX)));
      if (index !== dragging.index) haptic();
      dragging.index = index;
      chip.valueEl.textContent = options[index].label;
      chip.prevEl.textContent = index > 0 ? options[index - 1].label : '';
      chip.nextEl.textContent = index < options.length - 1 ? options[index + 1].label : '';
      // Slide within one tick spacing so the ruler seems to scroll past endlessly
      var spacing = 6;
      var offset = ((((dx / SCRUB_STEP_PX) * spacing) % spacing) + spacing) % spacing;
      chip.tickRow.style.transform = 'translateX(' + (offset - spacing / 2) + 'px)';
    });
    var finish = function (commit) {
      if (!dragging || dragging.chip !== chip) return;
      var d = dragging;
      dragging = null;
      chip.classList.remove('dragging', 'pressed');
      chip.prevEl.textContent = chip.nextEl.textContent = '';
      chip.tickRow.style.transform = '';
      paintTicks(chip, false);
      var setting = chip.setting;
      if (commit && d.moved && d.index !== d.start && setting.options[d.index]) apply(setting.changes(setting.options[d.index].value));
      else if (commit && !d.moved) openSetting(setting);
      renderDial();
    };
    chip.addEventListener('pointerup', function () { finish(true); });
    chip.addEventListener('pointercancel', function () { finish(false); });
    chip.addEventListener('pointerleave', function () { if (dragging && dragging.chip === chip && !dragging.moved) finish(false); });

    // With a mouse or trackpad, scrolling over a setting steps it; it's applied once scrolling stops
    var wheel = null;
    chip.addEventListener('wheel', function (e) {
      var setting = chip.setting;
      if (!setting || setting.disabled || dragging) return;
      e.preventDefault();
      if (!wheel) {
        var start = Math.max(0, setting.options.map(function (o) { return o.value; }).indexOf(setting.current));
        wheel = { start: start, index: start, delta: 0, timer: null };
      }
      wheel.delta += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      var steps = Math.trunc(wheel.delta / WHEEL_STEP_DELTA);
      if (steps) {
        wheel.delta -= steps * WHEEL_STEP_DELTA;
        wheel.index = Math.max(0, Math.min(setting.options.length - 1, wheel.index + steps));
        chip.valueEl.textContent = setting.options[wheel.index].label;
        chip.classList.add('dragging');
        paintTicks(chip, true);
      }
      clearTimeout(wheel.timer);
      wheel.timer = setTimeout(function () {
        var w = wheel;
        wheel = null;
        chip.classList.remove('dragging');
        paintTicks(chip, false);
        if (w.index !== w.start) apply(setting.changes(setting.options[w.index].value));
        renderDial();
      }, 500);
    }, { passive: false });
  }

  // --- WheelSheet (components/WheelSheet.tsx) ------------------------------------------------------
  // A sheet slides up with spinning wheels like the iOS Timer; nothing reaches the camera while
  // they turn, "OK" applies what changed, once

  var WHEEL_ITEM_H = 40;
  /** Scroll distance per setting step (a mouse wheel notch is about 100) */
  var WHEEL_STEP_DELTA = 60;
  var WHEEL_RADIUS = 72, WHEEL_ANGLE = 35;
  var sheetDone = null;

  function openSheet(title, wheels, onDone) {
    $('sheet-title').textContent = title;
    var body = $('sheet-body');
    body.innerHTML = '';
    var values = {};
    // iOS wheels need room: more than two go in rows of two (sideways, one row: no height to spare)
    var vp = viewport();
    var perRow = vp.width <= vp.height && wheels.length > 2 && !isWide() ? 2 : wheels.length;
    for (var r = 0; r < wheels.length; r += perRow) {
      var row = el('div', 'wheel-row');
      wheels.slice(r, r + perRow).forEach(function (w) {
        values[w.key] = w.value;
        row.appendChild(buildWheel(w, function (v) { values[w.key] = v; }, wheels.length > 2));
      });
      body.appendChild(row);
    }
    sheetDone = function () {
      var changed = {}, any = false;
      wheels.forEach(function (w) { if (values[w.key] !== w.value) { changed[w.key] = values[w.key]; any = true; } });
      if (any) onDone(changed);
    };
    $('sheet').hidden = false;
    $('sheet-backdrop').hidden = false;
    requestAnimationFrame(function () {
      each(body.querySelectorAll('.wheel-list'), function (list) { list.scrollToSelected(); });
      requestAnimationFrame(function () { document.body.classList.add('sheet-open'); });
    });
    setTimeout(function () { each(body.querySelectorAll('.wheel-list'), function (list) { list.restoreSelected(); }); }, 400);
  }

  function closeSheet() {
    document.body.classList.remove('sheet-open');
    sheetDone = null;
    setTimeout(function () {
      if (!document.body.classList.contains('sheet-open')) { $('sheet').hidden = true; $('sheet-backdrop').hidden = true; }
    }, 300);
  }
  $('sheet-backdrop').onclick = closeSheet;
  $('sheet-cancel').onclick = closeSheet;
  $('sheet-done').onclick = function () {
    var done = sheetDone;
    closeSheet();
    if (done) done();
  };

  function buildWheel(w, onChange, compact) {
    var column = el('div', 'wheel' + (compact ? ' compact' : ''));
    column.style.flex = String(w.flex || 1);
    if (w.title) column.appendChild(el('div', 'wheel-title', w.title));
    var frame = el('div', 'wheel-frame');
    frame.appendChild(el('div', 'wheel-band'));
    var list = el('div', 'wheel-list');
    // The rows snap; their faces (inside) are what turn, so the snap points stay put
    var items = w.options.map(function (o) {
      var item = list.appendChild(el('div', 'wheel-item'));
      item.face = item.appendChild(el('span', 'wheel-face', o.label));
      return item;
    });
    frame.appendChild(list);
    column.appendChild(frame);
    var selected = Math.max(0, w.options.map(function (o) { return o.value; }).indexOf(w.value));

    // Items turn away and fade with their distance from the middle, like a drum
    function paint() {
      var center = list.scrollTop / WHEEL_ITEM_H;
      var from = Math.max(0, Math.floor(center) - 5), to = Math.min(items.length - 1, Math.ceil(center) + 5);
      for (var i = from; i <= to; i++) {
        var d = i - center;
        // A drum, as UIPickerView draws it: rows sit on a cylinder (measured from the app: the next
        // rows 41.5 pt from the middle, the ones after 68 pt), so they bunch up and turn away
        var ad = Math.abs(d), angle = Math.max(-89, Math.min(89, d * WHEEL_ANGLE));
        var y = WHEEL_RADIUS * Math.sin(angle * Math.PI / 180) - d * WHEEL_ITEM_H;
        items[i].face.style.transform = 'translateY(' + y.toFixed(1) + 'px) rotateX(' + (-angle * 0.75).toFixed(1) + 'deg)';
        items[i].face.style.opacity = ad * WHEEL_ANGLE >= 89 ? '0' : String(Math.max(0, 1 - Math.max(0, ad - 1) * 0.55));
        items[i].classList.toggle('selected', Math.abs(d) < 0.5);
      }
    }
    var settle = null, last = selected;
    list.addEventListener('scroll', function () {
      requestAnimationFrame(paint);
      var i = Math.max(0, Math.min(items.length - 1, Math.round(list.scrollTop / WHEEL_ITEM_H)));
      if (i !== last) { last = i; haptic(4); }
      clearTimeout(settle);
      settle = setTimeout(function () {
        if (i !== selected) { selected = i; onChange(w.options[i].value); }
      }, 80);
    });
    var dragged = false;
    items.forEach(function (item, i) {
      item.onclick = function () { if (!dragged) list.scrollTo({ top: i * WHEEL_ITEM_H, behavior: 'smooth' }); };
    });

    // A mouse doesn't scroll by dragging: turn the wheel by hand, then let it snap to a row
    list.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      touched = true;
      dragged = false;
      var startY = e.clientY, startTop = list.scrollTop;
      list.style.scrollSnapType = 'none';
      var move = function (ev) {
        if (Math.abs(ev.clientY - startY) > 3) dragged = true;
        list.scrollTop = startTop - (ev.clientY - startY);
      };
      var up = function () {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        var i = Math.max(0, Math.min(items.length - 1, Math.round(list.scrollTop / WHEEL_ITEM_H)));
        list.scrollTo({ top: i * WHEEL_ITEM_H, behavior: 'smooth' });
        setTimeout(function () { list.style.scrollSnapType = ''; dragged = false; }, 300);
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
      e.preventDefault();
    });

    // Some browsers drop the scroll position while the sheet animates open (desktop Safari lands on
    // the first row): put the wheel back on the current value unless it has been turned since
    var initial = selected, touched = false;
    list.addEventListener('wheel', function () { touched = true; }, { passive: true });
    list.addEventListener('touchstart', function () { touched = true; }, { passive: true });
    list.scrollToSelected = function () { list.scrollTop = selected * WHEEL_ITEM_H; paint(); };
    list.restoreSelected = function () {
      if (touched || list.scrollTop === initial * WHEEL_ITEM_H) return;
      clearTimeout(settle);
      selected = last = initial;
      onChange(w.options[initial].value);
      list.scrollToSelected();
    };
    return column;
  }

  function openSetting(setting) {
    if (setting.sheet) return setting.sheet(setting);
    openSheet(setting.title || setting.label, [{ key: setting.key, options: setting.options, value: setting.current }], function (c) {
      apply(setting.changes(c[setting.key]));
    });
  }

  // White balance: mode, plus colour temperature (in colour-temperature mode) and A-B / G-M
  function whiteBalanceSheet(setting) {
    var s = state;
    var wheels = [{ key: 'whiteBalance', title: 'Modo', flex: 2.4, options: setting.options, value: s.whiteBalance }];
    if (s.whiteBalance === 'color-temp' && s.colorTemperature !== undefined) {
      var temps = [];
      for (var k = s.colorTemperatureMin || 2500; k <= (s.colorTemperatureMax || 9900); k += 100) temps.push({ value: String(k), label: k + 'K' });
      wheels.push({ key: 'colorTemperature', title: 'Temp. de cor', flex: 1.5, options: temps, value: String(s.colorTemperature) });
    }
    if (s.wbAB !== undefined) {
      wheels.push({ key: 'wbAB', title: 'A-B', value: String(s.wbAB), options: range(s.wbABMin === undefined ? -7 : s.wbABMin, s.wbABMax === undefined ? 7 : s.wbABMax)
        .map(function (v) { return { value: String(v), label: v < 0 ? 'A' + -v : v > 0 ? 'B' + v : '0' }; }) });
    }
    if (s.wbGM !== undefined) {
      wheels.push({ key: 'wbGM', title: 'G-M', value: String(s.wbGM), options: range(s.wbGMMin === undefined ? -7 : s.wbGMMin, s.wbGMMax === undefined ? 7 : s.wbGMMax)
        .map(function (v) { return { value: String(v), label: v < 0 ? 'G' + -v : v > 0 ? 'M' + v : '0' }; }) });
    }
    openSheet('Balanço de branco', wheels, function (c) {
      var changes = {};
      if (c.whiteBalance) changes.whiteBalance = c.whiteBalance;
      if (c.colorTemperature) changes.colorTemperature = Number(c.colorTemperature);
      if (c.wbAB) changes.wbAB = Number(c.wbAB);
      if (c.wbGM) changes.wbGM = Number(c.wbGM);
      apply(changes);
    });
  }

  // --- shutter, half-press, latest photo -----------------------------------------------------------

  var shutter = $('shutter');
  shutter.onclick = function () {
    if (shutter.classList.contains('busy') || !connected) return;
    shutter.classList.add('busy');
    shutter.querySelector('.spinner').hidden = false;
    haptic(15);
    api.shoot().then(function (r) {
      if (r.status === 'ok') { haptic(10); setTimeout(refreshLatest, 800); }
      else toast('Falha ao fotografar (' + r.status + ')');
    }, function (e) { toast('Falha ao fotografar: ' + e.message); }).then(function () {
      shutter.classList.remove('busy');
      shutter.querySelector('.spinner').hidden = true;
    });
  };

  // Movie: the camera reopens in movie mode first, so starting and stopping take a second or two
  var recButton = $('rec');
  var recPending = false;
  function movieStatus() { return state && state.movie ? state.movie.status : 'idle'; }
  function movieActive() { return movieStatus() !== 'idle'; }
  function formatRecTime(seconds) {
    var h = Math.floor(seconds / 3600), m = Math.floor(seconds / 60) % 60, sec = seconds % 60;
    var ss = (sec < 10 ? '0' : '') + sec;
    return h > 0 ? h + ':' + (m < 10 ? '0' : '') + m + ':' + ss : m + ':' + ss;
  }
  function renderMovie() {
    var status = movieStatus();
    var recording = connected && status === 'recording';
    var switching = recPending || status === 'starting' || status === 'stopping';
    recButton.classList.toggle('recording', recording);
    recButton.classList.toggle('busy', switching);
    recButton.querySelector('.spinner').hidden = !switching;
    recButton.setAttribute('aria-label', recording ? 'Parar gravação' : 'Gravar vídeo');
    var time = $('rec-time');
    time.hidden = !recording;
    if (recording) time.textContent = 'REC ' + formatRecTime(state.movie.seconds || 0);
  }
  recButton.onclick = function () {
    if (recPending || !connected) return;
    var status = movieStatus();
    if (status === 'starting' || status === 'stopping') return;
    var action = status === 'recording' ? 'stop' : 'start';
    recPending = true;
    haptic(15);
    renderMovie();
    api.movie(action).then(function (m) {
      if (state) state.movie = m;
      if (m.error) toast('Falha na gravação: ' + m.error);
    }, function (e) { toast('Falha na gravação: ' + e.message); }).then(function () {
      recPending = false;
      render();
    });
  };

  // HoldButton: half-press while held, like the camera's shutter button
  var afButton = $('af');
  function setAf(value) {
    af = value;
    afButton.classList.toggle('focused', af === 'focused');
    afButton.classList.toggle('failed', af === 'failed');
    afButton.querySelector('.af-label').hidden = af === 'focusing';
    afButton.querySelector('.spinner').hidden = af !== 'focusing';
    render();
  }
  afButton.addEventListener('pointerdown', function (e) {
    try { afButton.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    afPress();
  });
  function afPress() {
    if (!connected || afButton.held) return;
    afButton.held = true;
    setAf('focusing');
    haptic(4);
    api.focus('start').then(function (r) {
      if (afButton.held) { setAf(r.focused ? 'focused' : 'failed'); if (r.focused) haptic(8); }
    }, function () { if (afButton.held) setAf('failed'); });
  }
  var afRelease = function () {
    if (!afButton.held) return;
    afButton.held = false;
    setAf('idle');
    api.focus('stop').catch(function () {});
  };
  afButton.addEventListener('pointerup', afRelease);
  afButton.addEventListener('pointercancel', afRelease);

  function refreshLatest() {
    api.photos(0, 1).then(function (list) {
      var item = list.items[0] || null;
      latest = item;
      var thumb = $('latest');
      thumb.classList.toggle('has-photo', !!item);
      if (item) showThumb(thumb, item); else thumb.style.backgroundImage = '';
      if (item && item.id !== latestId) {
        latestId = item.id;
        // No tilt sensor on this camera: the live view follows how the latest shot was held
        api.photo(item.id).then(function (d) { manualRotation = exifRotation(d.orientation); render(); }, function () {});
      }
    }, function () {});
  }
  $('latest').onclick = function () { showTab('gallery'); };
  $('rotate').onclick = function () { manualRotation = (manualRotation + 90) % 360; render(); };
  $('offline').onclick = function () { showTab('connect'); };

  // --- Moldura de enquadramento: where a vertical (or square) crop of the photo will fall, so it can
  // be framed while shooting; outside it can be darkened. Only on the screen: the photo is untouched.
  var GUIDE_FORMATS = [
    { id: '', label: 'Sem moldura' },
    { id: '4:5', label: '4:5 · Feed vertical', w: 4, h: 5 },
    { id: '9:16', label: '9:16 · Stories e Reels', w: 9, h: 16 },
    { id: '2:3', label: '2:3 · Retrato', w: 2, h: 3 },
    { id: '3:4', label: '3:4 · Vertical', w: 3, h: 4 },
    { id: '1:1', label: '1:1 · Quadrado', w: 1, h: 1 },
  ];
  var guide = { format: '', dim: true, grid: false };
  try { guide = Object.assign(guide, JSON.parse(localStorage.getItem('liveGuide') || '{}')); } catch (e) { /* defaults */ }
  function saveGuide() { localStorage.setItem('liveGuide', JSON.stringify(guide)); }
  function guideFormat() { return GUIDE_FORMATS.filter(function (f) { return f.id === guide.format; })[0] || GUIDE_FORMATS[0]; }
  function renderGuide() {
    if (!GUIDE_FORMATS) return; // layout() can run before this part of the script has
    var f = guideFormat(), box = $('guide');
    box.hidden = !f.w;
    $('guide-button').classList.toggle('on', !!f.w);
    if (!f.w) return;
    // A vertical format stays vertical on screen: with the camera upright (picture shown portrait)
    // it fits the width; held horizontally it is the tall strip in the middle
    var W = liveBox.width, H = liveBox.height;
    var r = fit(W, H, f.w / f.h);
    var rect = $('guide-rect');
    rect.style.width = Math.round(r.width) + 'px';
    rect.style.height = Math.round(r.height) + 'px';
    rect.style.left = Math.round((W - r.width) / 2) + 'px';
    rect.style.top = Math.round((H - r.height) / 2) + 'px';
    box.classList.toggle('dim', !!guide.dim);
    box.classList.toggle('grid', !!guide.grid);
    $('guide-label').textContent = f.id;
  }
  function renderGuideMenu() {
    var menu = $('guide-menu');
    menu.innerHTML = '';
    GUIDE_FORMATS.forEach(function (f) {
      var b = menu.appendChild(el('button', 'guide-option' + (f.id === guide.format ? ' selected' : ''), f.label));
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', f.id === guide.format ? 'true' : 'false');
      b.onclick = function () { guide.format = f.id; saveGuide(); renderGuide(); renderGuideMenu(); };
    });
    menu.appendChild(el('i', 'guide-sep'));
    [['dim', 'Escurecer fora da moldura'], ['grid', 'Grade (terços)']].forEach(function (t) {
      var b = menu.appendChild(el('button', 'guide-option toggle' + (guide[t[0]] ? ' selected' : ''), t[1]));
      b.setAttribute('role', 'menuitemcheckbox');
      b.setAttribute('aria-checked', guide[t[0]] ? 'true' : 'false');
      b.onclick = function () { guide[t[0]] = !guide[t[0]]; saveGuide(); renderGuide(); renderGuideMenu(); };
    });
  }
  function setGuideMenu(open) {
    var menu = $('guide-menu');
    // Over the whole page, not clipped by the live view's box
    if (menu.parentNode !== document.body) document.body.appendChild(menu);
    if (open) {
      renderGuideMenu();
      var r = $('guide-button').getBoundingClientRect();
      menu.style.top = Math.round(r.bottom + 6) + 'px';
      menu.style.right = Math.round(window.innerWidth - r.right) + 'px';
      menu.style.maxHeight = Math.round(window.innerHeight - r.bottom - 16) + 'px';
    }
    menu.hidden = !open;
    $('guide-button').setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  $('guide-button').onclick = function (e) { e.stopPropagation(); setGuideMenu($('guide-menu').hidden); };
  $('guide-menu').addEventListener('click', function (e) { e.stopPropagation(); });
  document.addEventListener('click', function () { if (!$('guide-menu').hidden) setGuideMenu(false); });

  // --- ZoomRocker ------------------------------------------------------------------------------------

  function zoomButton(direction) { return document.querySelector('[data-zoom=' + direction + ']'); }
  function zoomStart(direction) {
    var b = zoomButton(direction);
    if (b.classList.contains('pressed')) return;
    b.classList.add('pressed');
    api.zoom(direction).catch(function () {});
  }
  function zoomStop(direction) {
    var b = zoomButton(direction);
    if (!b.classList.contains('pressed')) return;
    b.classList.remove('pressed');
    api.zoom('stop').catch(function () {});
  }
  each(document.querySelectorAll('[data-zoom]'), function (b) {
    var direction = b.getAttribute('data-zoom');
    b.addEventListener('pointerdown', function (e) {
      try { b.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      zoomStart(direction);
    });
    b.addEventListener('pointerup', function () { zoomStop(direction); });
    b.addEventListener('pointercancel', function () { zoomStop(direction); });
  });

  // ZoomSlider: the camera drives the lens to the position itself, so latency doesn't overshoot
  var ZOOM_TRACK = 110;
  var track = $('zoom-track');
  var zoomDrag = null;
  // After letting go, the thumb stays where the finger left it until the camera reports the lens
  // got there (the state lags a poll or two); otherwise it jumps back and forth
  var zoomHold = null;
  // The thumb's centre runs from 7 px to ZOOM_TRACK - 7 px: the finger maps onto that same span
  function trackFraction(e) {
    var r = track.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left - 7) / (ZOOM_TRACK - 14)));
  }
  function showZoomThumb(f) { $('zoom-thumb').style.left = Math.max(0, Math.min(1, f)) * (ZOOM_TRACK - 14) + 'px'; }
  track.addEventListener('pointerdown', function (e) {
    try { track.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    zoomDrag = { sent: Date.now() };
    $('zoom-thumb').classList.add('active');
    var f = trackFraction(e);
    showZoomThumb(f);
    api.zoomTo(f).catch(function () {});
  });
  track.addEventListener('pointermove', function (e) {
    if (!zoomDrag) return;
    var f = trackFraction(e);
    showZoomThumb(f);
    if (Date.now() - zoomDrag.sent > 250) {
      zoomDrag.sent = Date.now();
      api.zoomTo(f).catch(function () {});
    }
  });
  var zoomEnd = function (e) {
    if (!zoomDrag) return;
    zoomDrag = null;
    $('zoom-thumb').classList.remove('active');
    if (e.type === 'pointerup') {
      var f = trackFraction(e);
      showZoomThumb(f);
      zoomHold = { f: f, until: Date.now() + 3000 };
      api.zoomTo(f).catch(function () {});
    }
  };
  track.addEventListener('pointerup', zoomEnd);
  track.addEventListener('pointercancel', zoomEnd);

  function renderZoom() {
    var z = state.zoom;
    var hasZoom = !!(z && z.max > 100);
    track.hidden = !hasZoom;
    $('zoom-track-divider').hidden = !hasZoom;
    if (!hasZoom || zoomDrag) return;
    var f = (z.magnification - 100) / (z.max - 100);
    if (zoomHold && Date.now() < zoomHold.until && Math.abs(f - zoomHold.f) > 0.04) return;
    zoomHold = null;
    showZoomThumb(f);
  }

  // --- manual focus and focus magnifier -----------------------------------------------------------

  function renderManualFocus() {
    var s = state;
    var manual = s.focusMode === 'manual';
    $('mf-row').hidden = !manual;
    if (!manual) return;
    $('focus-near').hidden = $('focus-far').hidden = !s.focusDriveSupported;
    var hasPosition = s.focusMaxPosition > 0;
    $('focus-bar').firstElementChild.hidden = !hasPosition;
    $('focus-hint').hidden = hasPosition;
    if (hasPosition) $('knob').style.left = Math.max(0, Math.min(1, (s.focusPosition || 0) / s.focusMaxPosition)) * 100 + '%';
    var m = s.magnifier;
    var mag = $('magnify');
    mag.classList.toggle('on', !!(m && m.on));
    mag.lastChild.textContent = m && m.on ? '×' + m.factor.toFixed(1) : '';
    $('magnifier-tap').hidden = !(m && m.on && connected);
  }
  function repeatWhileHeld(button, action) {
    var timer = null;
    button.addEventListener('pointerdown', function (e) {
      try { button.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      action();
      timer = setInterval(action, 120);
    });
    var stop = function () { clearInterval(timer); timer = null; };
    button.addEventListener('pointerup', stop);
    button.addEventListener('pointercancel', stop);
  }
  repeatWhileHeld($('focus-near'), function () { api.focusDrive('near').catch(function () {}); });
  repeatWhileHeld($('focus-far'), function () { api.focusDrive('far').catch(function () {}); });
  function setMagnifier(m) { state.magnifier = m; render(); }
  $('magnify').onclick = function () { api.magnify('cycle').then(setMagnifier, function () {}); };
  // While magnified, a tap moves the window toward that point
  $('magnifier-tap').addEventListener('click', function (e) {
    var r = $('live-box').getBoundingClientRect();
    var p = unrotatePoint((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, rotation());
    api.magnify('pan', p.x - 0.5, p.y - 0.5).then(setMagnifier, function () {});
  });

  // --- No iPhone: originals received automatically ----------------------------------------------------
  // With "Receber fotos novas" on, every new JPEG on the card is pulled in full quality into this
  // browser (IndexedDB), named by the event. iOS stops pages in the background, so photos taken while
  // the phone is in another app (recording video) arrive as soon as this page is open again.
  // A photo is "entregue" once saved or shared; "Limpar entregues" frees the phone's storage.

  // --- Plataforma (site): where chosen photos go. The page is HTTP on the camera; the site is HTTPS
  // and allows private-network origins (CORS), so the iPhone posts the original straight to it.
  var plat = {
    url: function () { return (localStorage.getItem('platUrl') || '').replace(/\/+$/, ''); },
    token: function () { return localStorage.getItem('platToken') || ''; },
    event: function () { try { return JSON.parse(localStorage.getItem('platEvent') || 'null'); } catch (e) { return null; } },
    ready: function () { return !!(plat.url() && plat.token() && plat.event()); },
    request: function (path, opts) {
      opts = opts || {};
      var headers = Object.assign({ Authorization: 'Bearer ' + plat.token() }, opts.headers || {});
      return fetch(plat.url() + path, Object.assign({}, opts, { headers: headers })).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (body) {
          if (r.status === 401) throw new Error('chave do aparelho recusada');
          if (!r.ok) throw new Error(body.error || ('HTTP ' + r.status));
          return body;
        });
      }, function () { throw new Error('site fora do ar ou sem internet'); });
    },
    // One original, with upload progress; resolves to the site's answer ({id, status}). `to` is the
    // {url, token, eventId} captured when the send started, so changing Ajustes mid-send can't split it
    upload: function (blob, fields, onProgress, to) {
      return new Promise(function (resolve, reject) {
        var form = new FormData();
        Object.keys(fields).forEach(function (k) { form.append(k, fields[k]); });
        form.append('file', blob, fields.name);
        var xhr = new XMLHttpRequest();
        xhr.open('POST', to.url + '/api/events/' + to.eventId + '/photos');
        xhr.setRequestHeader('Authorization', 'Bearer ' + to.token);
        // A weak 4G can stall without an error: give up after 60 s without progress
        var stall = null;
        function watch() { clearTimeout(stall); stall = setTimeout(function () { xhr.abort(); }, 60000); }
        xhr.upload.onprogress = function (e) { watch(); if (e.lengthComputable) onProgress(e.loaded, e.total); };
        xhr.onloadend = function () { clearTimeout(stall); };
        xhr.onabort = function () { reject(new Error('envio parado, sem resposta do site')); };
        watch();
        xhr.onload = function () {
          var body = {};
          try { body = JSON.parse(xhr.responseText); } catch (e) { /* not JSON */ }
          if (xhr.status === 200 || xhr.status === 201) resolve(body);
          else if (xhr.status === 401) reject(new Error('chave do aparelho recusada'));
          else reject(new Error(body.error || ('HTTP ' + xhr.status)));
        };
        xhr.onerror = function () { reject(new Error('sem internet ou site fora do ar')); };
        xhr.send(form);
      });
    },
  };

  var INBOX_POLL_MS = 3000;
  var inbox = (function () {
    var AUTO_KEY = 'inboxAuto', MARK_KEY = 'inboxMark';
    var items = [];            // newest first: { key, name, date, file, size, done, received }
    var urls = {};             // key -> object URL of the thumbnail
    var auto = false, mark = null, busy = false, current = null, progress = null, lastError = '';
    // Photos seen on the card and not yet in the iPhone, newest first: they show at once as a
    // skeleton, then the camera's small JPEG, while the original comes in
    var pending = [];
    var highlights = {};       // keys marked with C1 on the camera or ★ here (last list kept, for a send right after opening)
    var choosing = false, chosen = {};   // "Selecionar": photos picked to send to the site
    var sending = null;                  // { done, total, pct } while sending
    var sendNote = '';                   // the last send's failures, until the next send
    try { auto = localStorage.getItem(AUTO_KEY) === '1'; } catch (e) { /* default */ }

    // Each camera has its own store: its photos (IndexedDB), its mark and its ★ list. The photos kept
    // before cameras had ids (one shared store) go to the first camera identified after the update.
    var viewId = null;         // the camera whose photos are shown; null until one is known
    var follow = true;         // the view moves to the camera that connects (the user can pick another)
    var switchTo = null;       // a camera to show once the send in progress ends
    var db = Promise.reject(new Error('câmera ainda não identificada'));
    db.catch(function () {});
    var LEGACY_KEY = 'inboxLegacyOwner';
    function suffix(id) {
      var owner = null;
      try {
        owner = localStorage.getItem(LEGACY_KEY);
        if (owner === null) { localStorage.setItem(LEGACY_KEY, id); owner = id; }
      } catch (e) { /* no storage: the camera's own names */ }
      return owner === id ? '' : '-' + (id || 'semid');
    }
    function keyName(base) { return base + suffix(viewId); }
    function openDb(name) {
      return new Promise(function (resolve, reject) {
        var open = indexedDB.open(name, 1);
        open.onupgradeneeded = function () {
          open.result.createObjectStore('photos', { keyPath: 'key' });
          open.result.createObjectStore('blobs');
        };
        open.onsuccess = function () { resolve(open.result); };
        open.onerror = function () { reject(open.error); };
      });
    }
    // Shows (and receives into) the store of camera `id`
    function useCamera(id) {
      if (id === viewId) { switchTo = null; return; }
      if (sending) { switchTo = id; return; }
      gen++;                     // a queue running for the previous camera stops at its next photo
      if (choosing) setChoosing(false);
      if (open) closeInboxViewer();
      var old = db;
      old.then(function (d) { d.close(); }, function () {});
      Object.keys(urls).forEach(function (k) { URL.revokeObjectURL(urls[k]); });
      urls = {};
      items = [];
      setPending([]);
      current = null; progress = null; lastError = ''; sendNote = '';
      viewId = id;
      highlights = {};
      mark = null;
      try {
        (JSON.parse(localStorage.getItem(keyName('inboxHighlights')) || '[]')).forEach(function (k) { highlights[k] = true; });
        mark = JSON.parse(localStorage.getItem(keyName(MARK_KEY)) || 'null');
      } catch (e) { /* defaults */ }
      db = openDb('ilce-inbox' + suffix(id));
      db.catch(function () {});
      renderCameras();
      load().catch(function (e) { $('inbox-status').textContent = 'Armazenamento indisponível: ' + e.message; });
    }
    // The connected camera said who it is
    function cameraIdentified(id) {
      if (follow || viewId === null) { follow = true; useCamera(id); }
      renderCameras();
      render();
      poll();
    }
    // Receiving and marking only talk to the camera whose photos are shown
    function isLive() { return cam.ok && viewId !== null && viewId === cam.id; }
    function tx(stores, mode, fn) {
      return db.then(function (d) {
        return new Promise(function (resolve, reject) {
          var t = d.transaction(stores, mode);
          var result = fn(t);
          t.oncomplete = function () { resolve(result instanceof IDBRequest ? result.result : result); };
          t.onerror = t.onabort = function () { reject(t.error || new Error('IndexedDB')); };
        });
      });
    }
    function getBlob(id) { return tx(['blobs'], 'readonly', function (t) { return t.objectStore('blobs').get(id); }); }

    function load() {
      var id = viewId;
      return tx(['photos'], 'readonly', function (t) { return t.objectStore('photos').getAll(); }).then(function (all) {
        if (id !== viewId) return; // another camera was chosen meanwhile
        items = (all || []).sort(function (a, b) { return b.date - a.date || b.file - a.file; });
        renderCameras();
        render();
      });
    }

    // Photos after the mark, oldest first; the mark is (date, file) so a burst within one second counts
    // (9999 -> 0001 in the same second is a later photo too)
    function after(item) {
      return !mark || item.date > mark.date || (item.date === mark.date && (item.file > mark.file || mark.file - item.file > 5000));
    }
    function saveMark() { try { localStorage.setItem(keyName(MARK_KEY), JSON.stringify(mark)); } catch (e) { /* session only */ } }
    function setMark(item) { mark = { date: item.date, file: item.file }; saveMark(); }

    // Stays on until the user turns it off: a slow or failed camera reply never unticks it
    function setAuto(on) {
      auto = on;
      localStorage.setItem(AUTO_KEY, on ? '1' : '0');
      if (on && !connected) galleryToastIn('Câmera desconectada: começa a receber quando ela voltar');
      else if (on && cam.ok && viewId !== cam.id) galleryToastIn('Mostrando outra câmera: volte para ' + cameraLabel(cam.id) + ' para receber');
      render();
      if (on) poll();
    }
    // Starts with the next photo taken, not the whole card; retried by poll() until it works
    function ensureMark(g) {
      if (mark) return Promise.resolve();
      return api.photos(0, 1).then(function (page) {
        if (mark || g !== gen || !checkCamera(page.cameraId) || !isLive()) return;
        mark = page.items[0] ? { date: page.items[0].date, file: page.items[0].file } : { date: 0, file: -1 };
        saveMark();
      });
    }

    // "Receber as últimas N": moves the mark back so photos already on the card come too
    function receiveLast(n) {
      if (!isLive()) { galleryToastIn(connected ? 'Mostrando outra câmera: escolha a conectada acima' : 'Conecte a câmera'); return; }
      var g = gen;
      api.photos(n, 1).then(function (page) {
        if (g !== gen || !checkCamera(page.cameraId) || !isLive()) return; // the camera changed meanwhile
        gen++; // a queue already running must not move the mark forward again
        var before = page.items[0];
        mark = before ? { date: before.date, file: before.file } : { date: 0, file: -1 };
        saveMark();
        if (!auto) setAuto(true); else poll();
      }, function (e) { galleryToastIn('Falha: ' + e.message); });
    }

    // Every photo after the mark, a page of 40 at a time (a long burst while the page was asleep is more than one page)
    var gen = 0;
    function newPhotos() {
      var found = [];
      function page(offset) {
        return api.photos(offset, 40).then(function (p) {
          if (!checkCamera(p.cameraId) || !isLive()) throw switched();
          found = found.concat(p.items);
          var last = p.items[p.items.length - 1];
          return p.items.length < 40 || !last || !after(last) || offset >= 960 ? found : page(offset + 40);
        });
      }
      return page(0);
    }
    function poll() {
      if (!auto || busy || !connected || document.hidden) return;
      if (!cam.ok) { identify().catch(function () { /* next poll */ }); return; }
      if (!isLive()) return;
      busy = true;
      var g = gen;
      ensureMark(g).then(newPhotos).then(function (list) {
        if (g !== gen) return [];
        var have = {};
        items.forEach(function (i) { have[i.key] = true; });
        var queue = list.filter(function (i) { return i.jpeg && after(i) && !have[i.key + '@' + i.date]; }).reverse();
        setPending(queue);
        return next(queue, g);
      }).then(function () { busy = false; lastError = ''; render(); }, function (e) {
        busy = false;
        if (g !== gen) { render(); return; } // the other camera's state is already set up
        current = null; progress = null;
        if (e && e.switched) { setPending([]); render(); return; } // re-identifying: no error to show
        lastError = e instanceof TypeError ? 'sem resposta da câmera' : String(e && e.message || e);
        setPending([]);
        render();
      });
    }
    function keyOf(item) { return item.key + '@' + item.date; }
    function setPending(queue) {
      var old = {};
      pending.forEach(function (p) { old[p.key] = p; });
      pending = queue.slice().reverse().map(function (item) {
        var p = old[keyOf(item)] || { key: keyOf(item), item: item, got: 0, total: -1, preview: null, previewBlob: null };
        if (!p.preview && !p.loading) loadPreview(p);
        delete old[p.key];
        return p;
      });
      Object.keys(old).forEach(function (k) { if (old[k].preview) URL.revokeObjectURL(old[k].preview); });
      render();
    }
    // The camera's ready-made small JPEG (about 11 KB): only for the screen, never delivered
    function loadPreview(p) {
      p.loading = true;
      fetch(photoUrl(p.item, 'small')).then(function (res) {
        if (!res.ok) throw new Error(res.status);
        return res.blob();
      }).then(function (blob) {
        p.previewBlob = blob;
        p.preview = URL.createObjectURL(blob);
        render();
      }, function () { p.loading = false; });
    }
    function pendingOf(item) { return pending.filter(function (p) { return p.item === item || p.key === keyOf(item); })[0]; }
    // The original came from the camera shown: its X-Camera-Id says so even while a brief drop is being
    // re-identified; without the header (older app), only a confirmed connection counts
    function fromViewed(file) { return file.cameraId ? cleanCameraId(file.cameraId) === viewId : isLive(); }
    function switched() { var e = new Error('câmera trocada'); e.switched = true; return e; }
    function next(queue, g) {
      if (!queue.length || !auto || g !== gen) { current = null; progress = null; setPending([]); return Promise.resolve(); }
      var item = queue.shift();
      var p = pendingOf(item);
      current = item; progress = { got: 0, total: -1, left: queue.length };
      render();
      return fetchOriginal(item, function (got, total) {
        if (g !== gen) return;
        progress.got = got; progress.total = total;
        if (p) { p.got = got; p.total = total; }
        renderStatus(); renderProgress();
      }, false)
        .then(function (file) {
          // Another camera since this one started (or the connection dropped and came back to another):
          // never file it under the wrong camera
          if (!checkCamera(file.cameraId) || g !== gen || !fromViewed(file)) throw switched();
          // The grid shows the camera's small JPEG when there is one: decoding a 24 MP original
          // on the iPhone just for a 110 px square is the slow part
          return (p && p.previewBlob ? Promise.resolve(p.previewBlob) : thumbnail(file.blob)).then(function (thumb) {
            if (g !== gen || !fromViewed(file)) throw switched();
            return store(item, file, thumb, g);
          });
        })
        .then(function () {
          if (g === gen) setMark(item);
          if (p) {
            if (p.preview) { urls[p.key] = p.preview; p.preview = null; }
            pending = pending.filter(function (x) { return x !== p; });
          }
          render();
          return next(queue, g);
        });
    }
    function store(item, file, thumb, g) {
      // tz: the camera's UTC offset when it arrived, so takenAt goes to the site as the real instant
      var tz = cameraInfo(viewId).tz;
      var rec = { key: keyOf(item), name: file.name, date: item.date, file: item.file, size: file.blob.size, done: false, received: Date.now(),
        tz: typeof tz === 'number' ? tz : null };
      return tx(['photos', 'blobs'], 'readwrite', function (t) {
        t.objectStore('blobs').put(file.blob, rec.key);
        t.objectStore('blobs').put(thumb, rec.key + '#thumb');
        t.objectStore('photos').put(rec);
      }).then(function () {
        if (g !== gen) return; // saved in its own camera's store; the screen shows another now
        items.unshift(rec);
        haptic(8);
        if (items.length === 1) renderCameras();
        render();
      });
    }
    // A small JPEG for the grid, so it doesn't decode 24 MP originals to scroll
    function thumbnail(blob) {
      return new Promise(function (resolve) {
        var img = new Image(), url = URL.createObjectURL(blob);
        img.onload = function () {
          var s = 320 / Math.max(img.naturalWidth, img.naturalHeight);
          var c = document.createElement('canvas');
          c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(url);
          c.toBlob(function (b) { resolve(b || blob); }, 'image/jpeg', 0.8);
        };
        img.onerror = function () { URL.revokeObjectURL(url); resolve(blob); };
        img.src = url;
      });
    }

    function markDone(rec) {
      // A share sheet can stay open while the camera changes: never write a photo into another camera's store
      if (rec.done || items.indexOf(rec) < 0) return Promise.resolve();
      rec.done = true;
      return tx(['photos'], 'readwrite', function (t) { t.objectStore('photos').put(rec); }).then(render);
    }
    function remove(recs) {
      recs = recs.filter(function (r) { return items.indexOf(r) >= 0; });
      return tx(['photos', 'blobs'], 'readwrite', function (t) {
        recs.forEach(function (r) {
          t.objectStore('photos').delete(r.key);
          t.objectStore('blobs').delete(r.key);
          t.objectStore('blobs').delete(r.key + '#thumb');
        });
      }).then(function () {
        var gone = {};
        recs.forEach(function (r) { gone[r.key] = true; if (urls[r.key]) { URL.revokeObjectURL(urls[r.key]); delete urls[r.key]; } });
        items = items.filter(function (i) { return !gone[i.key]; });
        render();
      });
    }

    // --- screen ---
    function galleryToastIn(text) {
      var t = $('inbox-toast');
      t.textContent = text; t.hidden = false;
      clearTimeout(t.timer);
      t.timer = setTimeout(function () { t.hidden = true; }, 3000);
    }
    function renderStatus() {
      var s = $('inbox-status');
      var bytes = items.reduce(function (n, i) { return n + i.size; }, 0);
      var pending = items.filter(function (i) { return !i.done; }).length;
      var text = items.length + ' foto(s) · ' + mb(bytes) + ' MB no iPhone · ' + pending + ' para entregar';
      if (current && progress) {
        text = 'Recebendo ' + (current.file ? 'DSC0' + ('000' + current.file).slice(-4) : '') +
          (progress.total > 0 ? ' · ' + Math.round(progress.got / progress.total * 100) + '%' : '') +
          (progress.left ? ' · mais ' + progress.left + ' na fila' : '') + '\n' + text;
      }
      if (sending) {
        text = 'Enviando ao site ' + sending.done + ' de ' + sending.total +
          (sending.total > 0 && sending.pct >= 0 ? ' · ' + sending.pct + '%' : '') + '\n' + text;
      } else if (sendNote) text = sendNote + '\n' + text;
      else if (choosing) text = (plat.ready() ? 'Enviar para ' + plat.event().nome : 'Configure a plataforma em Ajustes para enviar') + '\n' + text;
      if (viewId === null) text = connected ? 'Identificando a câmera…' : 'Conecte a câmera';
      else if (cam.ok && viewId !== cam.id) text = 'Fotos de ' + cameraLabel(viewId) + ' guardadas no iPhone. Conectada: ' + cameraLabel(cam.id) + '\n' + text;
      if (auto && !connected) text = 'Câmera desconectada: as fotos chegam quando ela voltar\n' + text;
      else if (lastError && auto) text = 'Falha ao receber (' + lastError + '), tentando de novo\n' + text;
      s.textContent = text;
      var badge = $('inbox-badge');
      badge.hidden = pending === 0;
      badge.textContent = pending;
    }
    function renderProgress() {
      pending.forEach(function (p) {
        var cell = $('inbox-grid').querySelector('[data-key="' + p.key + '"]');
        var fill = cell && cell.querySelector('.cell-progress-fill');
        if (fill) fill.style.transform = 'scaleX(' + (p.total > 0 ? Math.min(1, p.got / p.total) : 0) + ')';
      });
    }
    function render() {
      $('inbox-auto').checked = auto;
      renderStatus();
      var grid = $('inbox-grid');
      var shown = {};
      each(grid.children, function (c) { shown[c.dataset.key] = c; });
      var keep = {}, i = 0;
      var stored = {};
      items.forEach(function (rec) { stored[rec.key] = true; });
      pending.forEach(function (p) {
        if (stored[p.key]) return;
        keep[p.key] = true;
        var cell = shown[p.key];
        if (!cell) {
          cell = el('div', 'cell pending');
          cell.dataset.key = p.key;
          cell.appendChild(el('span', 'inbox-name', ('000' + p.item.file).slice(-4)));
          var bar = el('i', 'cell-progress');
          bar.appendChild(el('i', 'cell-progress-fill'));
          cell.appendChild(bar);
          cell.onclick = function () { galleryToastIn('Ainda recebendo o original'); };
        }
        cell.classList.toggle('has-preview', !!p.preview);
        if (p.preview && cell.dataset.bg !== p.preview) { cell.dataset.bg = p.preview; cell.style.backgroundImage = 'url("' + p.preview + '")'; }
        cell.classList.toggle('waiting', !current || p.key !== keyOf(current));
        cell.classList.toggle('starred', !!highlights[p.key]);
        if (grid.children[i] !== cell) grid.insertBefore(cell, grid.children[i] || null);
        i++;
      });
      items.forEach(function (rec) {
        keep[rec.key] = true;
        var cell = shown[rec.key];
        if (!cell || cell.classList.contains('pending')) {
          if (cell) {
            // The same square goes from receiving to received, without a jump
            cell.classList.remove('pending', 'waiting', 'has-preview');
            var bar = cell.querySelector('.cell-progress');
            if (bar) bar.remove();
            cell.querySelector('.inbox-name').textContent = rec.name.replace(/\.jpg$/i, '').slice(-4);
          } else {
            cell = el('div', 'cell');
            cell.dataset.key = rec.key;
            cell.appendChild(el('span', 'inbox-name', rec.name.replace(/\.jpg$/i, '').slice(-4)));
          }
          cell.onclick = function () { if (choosing) toggleChosen(rec); else openInboxViewer(rec); };
          if (urls[rec.key]) cell.style.backgroundImage = 'url("' + urls[rec.key] + '")';
          else getBlob(rec.key + '#thumb').then(function (b) {
            if (!b) return;
            urls[rec.key] = URL.createObjectURL(b);
            cell.style.backgroundImage = 'url("' + urls[rec.key] + '")';
          });
        }
        cell.classList.toggle('done', !!rec.done);
        cell.classList.toggle('sent', sentHere(rec));
        cell.classList.toggle('sent-other', sentElsewhere(rec));
        cell.classList.toggle('chosen', !!chosen[rec.key]);
        cell.classList.toggle('starred', !!highlights[rec.key]);
        if (grid.children[i] !== cell) grid.insertBefore(cell, grid.children[i] || null);
        i++;
      });
      Object.keys(shown).forEach(function (k) { if (!keep[k]) shown[k].remove(); });
      renderProgress();
      $('inbox-empty').hidden = items.length + pending.length > 0;
      $('inbox-clean').disabled = !items.some(function (i) { return i.done; });
      // The event in Ajustes may have changed: the bar and the viewer name it
      if (choosing) renderBar();
      if (open) renderSent();
    }

    // --- one photo, full screen: long press on it gives iOS's own "Salvar em Fotos" / "Compartilhar"
    var open = null, openUrl = null;
    var canShareFiles = !!(navigator.share && navigator.canShare);
    function openInboxViewer(rec) {
      open = rec;
      $('inbox-viewer').hidden = false;
      $('inbox-title').textContent = rec.name;
      $('inbox-share').hidden = !canShareFiles;
      renderStar();
      renderSent();
      getBlob(rec.key).then(function (blob) {
        if (open !== rec || !blob) return;
        if (openUrl) URL.revokeObjectURL(openUrl);
        openUrl = URL.createObjectURL(blob);
        $('inbox-img').src = openUrl;
      });
    }
    function closeInboxViewer() {
      open = null;
      $('inbox-viewer').hidden = true;
      $('inbox-img').removeAttribute('src');
      if (openUrl) { URL.revokeObjectURL(openUrl); openUrl = null; }
    }
    $('inbox-back').onclick = closeInboxViewer;
    function renderStar() {
      var on = !!(open && highlights[open.key]);
      $('inbox-star').textContent = on ? '★ Destaque' : '☆ Destaque';
      $('inbox-star').classList.toggle('on', on);
    }
    $('inbox-star').onclick = function () {
      var rec = open;
      if (!rec) return;
      if (!isLive()) { galleryToastIn(connected ? 'Esta foto é de outra câmera: conecte-se a ela para marcar' : 'Conecte a câmera para marcar'); return; }
      api.highlight(rec.key, viewId).then(function (r) { if (checkCamera(r.cameraId)) setHighlights(r.highlights); },
        function (e) { galleryToastIn('Falha ao marcar: ' + e.message); });
    };
    // The list of the connected camera: only for its own store
    function setHighlights(list) {
      if (!isLive()) return;
      var next = {};
      (list || []).forEach(function (k) { next[k] = true; });
      var changed = Object.keys(next).length !== Object.keys(highlights).length ||
        Object.keys(next).some(function (k) { return !highlights[k]; });
      highlights = next;
      if (changed) {
        try { localStorage.setItem(keyName('inboxHighlights'), JSON.stringify(list || [])); } catch (e) { /* session only */ }
        render(); renderStar();
      }
    }
    $('inbox-img').addEventListener('contextmenu', function () { if (open) markDone(open); });
    $('inbox-img').addEventListener('touchstart', function () {
      var rec = open;
      // Holding the photo opens iOS's menu (Salvar em Fotos, Compartilhar): count it as delivered
      var t = setTimeout(function () { if (rec) markDone(rec); }, 600);
      $('inbox-img').addEventListener('touchend', function () { clearTimeout(t); }, { once: true });
    }, { passive: true });
    $('inbox-download').onclick = function () {
      var rec = open;
      if (!rec) return;
      getBlob(rec.key).then(function (blob) { saveBlob(blob, rec.name); markDone(rec); });
    };
    $('inbox-share').onclick = function () {
      var rec = open;
      if (!rec) return;
      getBlob(rec.key).then(function (blob) {
        var file = new File([blob], rec.name, { type: 'image/jpeg' });
        if (!navigator.canShare({ files: [file] })) { galleryToastIn('Este navegador não compartilha arquivos'); return; }
        return navigator.share({ files: [file] }).then(function () { markDone(rec); }, function () { /* cancelled */ });
      });
    };
    $('inbox-delete').onclick = function () {
      var rec = open;
      if (!rec) return;
      if (!rec.done && !window.confirm('Esta foto ainda não foi entregue. Apagar do iPhone?\n(Ela continua no cartão da câmera.)')) return;
      remove([rec]).then(closeInboxViewer);
    };
    $('inbox-auto').onchange = function () { setAuto($('inbox-auto').checked); };
    $('inbox-last').onclick = function () {
      var n = Number(window.prompt('Receber quantas das últimas fotos do cartão?', '10'));
      if (n > 0) receiveLast(Math.min(500, Math.floor(n)));
    };
    $('inbox-clean').onclick = function () {
      var done = items.filter(function (i) { return i.done; });
      if (!done.length) return;
      if (!window.confirm('Apagar do iPhone ' + done.length + ' foto(s) já entregue(s)?\n(Elas continuam no cartão da câmera.)')) return;
      remove(done).then(function () { galleryToastIn(done.length + ' apagada(s) do iPhone'); });
    };

    // --- choosing photos and sending them to the site ---
    function setChoosing(on) {
      choosing = on;
      chosen = {};
      $('inbox-bar').hidden = !on;
      $('inbox-select').textContent = on ? 'Cancelar' : 'Selecionar';
      document.body.classList.toggle('inbox-choosing', on);
      renderBar();
      render();
    }
    function toggleChosen(rec) {
      if (chosen[rec.key]) delete chosen[rec.key]; else chosen[rec.key] = true;
      renderBar();
      render();
    }
    // The bar says where the photos go: "3 selecionadas" over "para Corrida da Serra"
    function renderBar() {
      var n = Object.keys(chosen).length;
      var count = $('inbox-bar-count');
      count.textContent = '';
      count.appendChild(el('span', 'bar-count-main', n ? n + (n === 1 ? ' selecionada' : ' selecionadas') : 'Toque nas fotos'));
      var ev = plat.event();
      count.appendChild(el('span', 'bar-count-dest', plat.ready() ? 'para ' + ev.nome : 'escolha o evento em Ajustes'));
      count.title = plat.ready() ? 'Destino: ' + ev.nome : '';
      renderStatus();
      $('inbox-bar-send').disabled = n === 0 || !!sending;
      $('inbox-bar-stars').disabled = !items.some(starredToSend);
    }
    // ★ Destaques picks the marked photos the current event doesn't have yet
    function starredToSend(r) { return highlights[r.key] && !sentHere(r); }
    // Events this photo went to (older records kept only the last one in `sent`)
    function sentEvents(rec) { return rec.sentTo || (rec.sent ? [rec.sent] : []); }
    function sentHere(rec) {
      var ev = plat.event();
      return !!ev && sentEvents(rec).indexOf(ev.id) >= 0;
    }
    function sentElsewhere(rec) { return !sentHere(rec) && sentEvents(rec).length > 0; }
    // The name on the site: the photographer's prefix (Ajustes) + the camera's name for it
    function siteName(name, prefix) {
      return prefix && name.indexOf(prefix) !== 0 ? prefix + name : name;
    }
    // The camera stores its wall clock as if it were UTC: send it with the camera's offset (or the
    // iPhone's, for photos from an app that didn't say), e.g. 2026-12-06T09:15:02-03:00
    function takenAtIso(rec) {
      var off = typeof rec.tz === 'number' ? rec.tz : typeof cameraInfo(viewId).tz === 'number' ? cameraInfo(viewId).tz
        : -new Date(rec.date).getTimezoneOffset();
      return wallClockIso(rec.date, off);
    }
    function needPlatform() {
      if (plat.ready()) return false;
      galleryToastIn(plat.url() && plat.token() ? 'Escolha o evento em Ajustes › Plataforma' : 'Configure a plataforma em Ajustes');
      return true;
    }
    function send(recs) {
      if (needPlatform() || sending || !recs.length) return Promise.resolve();
      var ev = plat.event(), to = { url: plat.url(), token: plat.token(), eventId: ev.id };
      sending = { done: 0, total: recs.length, pct: 0 };
      var ok = 0, dup = 0, failed = [];
      sendNote = '';
      renderBar(); renderStatus();
      // The camera's latest ★ list first: the page may have just opened (the kept list is used if the camera is away)
      var fresh = isLive() ? api.remote().then(function (r) { if (checkCamera(r.cameraId)) setHighlights(r.highlights); }, function () {}) : Promise.resolve();
      var prefix = cameraInfo(viewId).prefix || '';
      return recs.reduce(function (chain, rec) {
        return chain.then(function () {
          sending.pct = 0; renderStatus();
          return getBlob(rec.key).then(function (blob) {
            if (!blob) throw new Error('arquivo não está mais no iPhone');
            return plat.upload(blob, {
              name: siteName(rec.name, prefix),
              cameraFile: 'DSC0' + ('000' + rec.file).slice(-4) + '.JPG',
              takenAt: takenAtIso(rec),
              highlight: highlights[rec.key] ? 'true' : 'false',
            }, function (got, total) { sending.pct = Math.round(got / total * 100); renderStatus(); }, to);
          }).then(function (answer) {
            if (answer && answer.status === 'duplicada') dup++; else ok++;
            rec.sentTo = (rec.sentTo || (rec.sent ? [rec.sent] : [])).filter(function (id) { return id !== ev.id; }).concat(ev.id);
            rec.sent = ev.id;
            rec.done = true;
            delete chosen[rec.key];
            // The photo is on the site even if this note can't be saved (iOS can drop IndexedDB in the background)
            return tx(['photos'], 'readwrite', function (t) { t.objectStore('photos').put(rec); }).catch(function () {});
          }, function (e) { failed.push(e.message); }).then(function () {
            sending.done++; render(); renderBar();
          });
        });
      }, fresh).catch(function (e) { failed.push(e && e.message || String(e)); }).then(function () {
        sending = null;
        renderStatus(); renderBar(); render();
        var msg = ok + ' enviada(s) para ' + ev.nome;
        if (dup) msg += ' · ' + dup + ' já estava(m) lá';
        if (failed.length) {
          msg = failed.length + ' falharam (' + failed[0] + ') · ' + msg;
          sendNote = failed.length + ' não foram ao site (' + failed[0] + ')' + (choosing ? ': continuam selecionadas, toque em Enviar de novo' : '');
          renderStatus();
        }
        galleryToastIn(msg);
        if (!failed.length && choosing) setChoosing(false);
        // A camera connected (or was picked) while sending: show it now
        if (switchTo !== null) { var id = switchTo; switchTo = null; useCamera(id); }
      });
    }
    $('inbox-select').onclick = function () { if (items.length || choosing) setChoosing(!choosing); };
    $('inbox-bar-stars').onclick = function () {
      items.forEach(function (r) { if (starredToSend(r)) chosen[r.key] = true; });
      renderBar(); render();
    };
    $('inbox-bar-send').onclick = function () {
      send(items.filter(function (r) { return chosen[r.key]; }).reverse());
    };
    $('inbox-send').onclick = function () {
      var rec = open;
      if (!rec) return;
      if (sentHere(rec) && !window.confirm('Esta foto já foi enviada a ' + plat.event().nome + '. Enviar de novo?')) return;
      send([rec]).then(function () { if (open === rec) renderSent(); });
    };
    function renderSent() {
      var b = $('inbox-send');
      var sent = !!open && sentHere(open);
      var ev = plat.event();
      var name = ev ? shortName(ev.nome) : '';
      b.textContent = sent ? 'Em ' + name + ' ✓' : ev ? 'Enviar para ' + name : 'Enviar ao site';
      b.title = ev ? 'Evento no site: ' + ev.nome : '';
      b.classList.toggle('secondary', sent);
    }
    function shortName(s) { s = String(s || ''); return s.length > 22 ? s.slice(0, 21) + '…' : s; }

    // Which camera's photos: shown only when this iPhone keeps photos of more than one
    function renderCameras() {
      var select = $('inbox-camera');
      var all = knownCameras();
      var ids = Object.keys(all).filter(function (id) { return id === viewId || id === cam.id || all[id].hasPhotos; });
      if (viewId !== null && items.length && !(all[viewId] || {}).hasPhotos) saveCamera(viewId, { hasPhotos: true });
      select.hidden = ids.length < 2;
      if (select.hidden) return;
      select.innerHTML = '';
      ids.sort(function (a, b) { return ((all[b] || {}).seen || 0) - ((all[a] || {}).seen || 0); }).forEach(function (id) {
        var o = select.appendChild(el('option', '', cameraLabel(id) + (cam.ok && id === cam.id ? ' · conectada' : '')));
        o.value = id;
        if (id === viewId) o.selected = true;
      });
    }
    $('inbox-camera').onchange = function () {
      var id = $('inbox-camera').value;
      follow = cam.ok && id === cam.id;
      useCamera(id);
      if (sending && switchTo !== null) galleryToastIn('Troca de câmera depois do envio em andamento');
    };

    // Start with the camera seen last, so its photos show at once; the connected one takes over when it says who it is
    var lastCamera = null;
    try { lastCamera = localStorage.getItem(LAST_CAMERA_KEY); } catch (e) { /* none */ }
    if (lastCamera !== null) useCamera(lastCamera);
    else render();
    setInterval(poll, INBOX_POLL_MS);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) poll(); });
    return { poll: poll, render: render, setHighlights: setHighlights, toast: galleryToastIn,
      cameraIdentified: cameraIdentified,
      toggleAuto: function () { setAuto(!auto); return auto; } };
  })();

  // --- tabs ----------------------------------------------------------------------------------------

  var galleryLoaded = false;
  function showTab(name) {
    tab = name;
    $('shoot').hidden = name !== 'shoot';
    $('gallery').hidden = name !== 'gallery';
    $('connect').hidden = name !== 'connect';
    $('inbox').hidden = name !== 'inbox';
    document.body.classList.toggle('on-shoot', name === 'shoot');
    each(document.querySelectorAll('#tabs button'), function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === name); });
    // iOS blends the theme colour under the status bar: match what each screen shows there
    $('theme-color').setAttribute('content', name === 'shoot' ? '#000000' : '#0f0f10');
    if (name === 'gallery' && connected && !galleryLoaded) { galleryLoaded = true; loadPhotos(true); }
    if (name === 'gallery' && galleryKind === 'movies' && connected) loadMovies();
    if (name === 'gallery') layoutGrid();
    if (name === 'shoot') render();
    if (name === 'inbox') inbox.poll();
    if (name === 'connect') loadPlatEvents(true);
    if (name === 'connect' && connected) { loadEvent(); loadWifi(); loadButtons(); }
    if (name !== 'shoot') { live.removeAttribute('src'); setGuideMenu(false); }
    else if (connected && !live.getAttribute('src')) startLive();
  }
  each(document.querySelectorAll('#tabs button'), function (b) {
    b.onclick = function () { showTab(b.getAttribute('data-tab')); };
  });

  // --- Conexão (settings.tsx) ---------------------------------------------------------------------------
  // The page comes from the camera, so "the address" is the camera this page talks to: changing it
  // opens the web app of the camera at that address

  $('host').value = location.hostname;
  function openHost(host) {
    host = host.trim();
    if (host && host !== location.hostname) location.href = 'http://' + host + ':8080/';
  }
  $('host-apply').onclick = function () { openHost($('host').value); };
  $('host').onkeydown = function (e) { if (e.key === 'Enter') openHost($('host').value); };
  $('host-ap').onclick = function () { $('host').value = AP_HOST; openHost(AP_HOST); };
  // Evento: downloads are named date_event_0001.jpg, counted from the event's first photo
  function renderEvent(ev) {
    $('event-name').value = ev.name || '';
    $('event-state').textContent = ev.name
      ? 'Evento ativo: ' + ev.name + '. Exemplo de nome: ' + (ev.example || ev.name + '_0001.jpg')
      : 'Sem evento: as fotos mantêm o nome da câmera (DSC0xxxx.JPG). Digite um nome e toque em Iniciar evento; a numeração começa na próxima foto.';
  }
  function loadEvent() { api.event().then(renderEvent, function () { /* offline */ }); }
  function startEvent(name) {
    if (name && !window.confirm('Iniciar o evento "' + name + '"? A próxima foto será a número 0001.')) return;
    api.startEvent(name).then(function (ev) { renderEvent(ev); toast(ev.name ? 'Evento iniciado: ' + ev.name : 'Evento encerrado'); },
      function (e) { toast('Falha ao salvar o evento: ' + e.message); });
  }
  $('event-start').onclick = function () { startEvent($('event-name').value.trim()); };
  $('event-clear').onclick = function () { startEvent(''); };
  loadEvent();
  // Wi-Fi da câmera: the networks it has saved, which one it prefers, and adding the hotspot
  function apiError(e) { return String(e && e.message || e).replace(/^[\w.$]+(Exception|Error): /, ''); }
  function renderWifi(w) {
    var list = $('wifi-list');
    list.innerHTML = '';
    if (!w.networks.length) list.appendChild(el('span', 'help', 'Nenhuma rede salva.'));
    w.networks.sort(function (a, b) { return b.priority - a.priority; }).forEach(function (n) {
      var row = list.appendChild(el('div', 'wifi-row'));
      var name = row.appendChild(el('div', 'wifi-name'));
      name.appendChild(el('b', '', n.ssid));
      var notes = [];
      if (n.ssid === w.preferred) notes.push('Preferida');
      if (n.connected) notes.push('Em uso' + (w.ip ? ' · ' + w.ip : ''));
      if (notes.length) name.appendChild(el('small', n.ssid === w.preferred ? 'preferred' : '', notes.join(' · ')));
      if (n.ssid !== w.preferred) {
        var prefer = row.appendChild(el('button', 'header-button', 'Preferir'));
        prefer.onclick = function () { wifiAction({ action: 'prefer', ssid: n.ssid }, n.ssid + ' agora é a preferida'); };
      }
      if (!n.connected) {
        var forget = row.appendChild(el('button', 'header-button forget', 'Esquecer'));
        forget.onclick = function () {
          if (window.confirm('Esquecer a rede "' + n.ssid + '" na câmera?')) wifiAction({ action: 'forget', ssid: n.ssid }, 'Rede esquecida');
        };
      }
    });
  }
  function loadWifi() { api.wifi().then(renderWifi, function () { /* offline or an older app on the camera */ }); }
  function wifiAction(body, done) {
    return api.wifiAction(body).then(function (w) { renderWifi(w); toast(done); return true; },
      function (e) { toast('Falha: ' + apiError(e)); return false; });
  }
  $('wifi-add').onclick = function () {
    var ssid = $('wifi-ssid').value.trim(), pass = $('wifi-pass').value;
    if (!ssid) { toast('Digite o nome da rede'); return; }
    if (pass.length < 8) { toast('A senha do Wi-Fi tem pelo menos 8 caracteres'); return; }
    wifiAction({ action: 'add', ssid: ssid, password: pass }, ssid + ' salva e preferida').then(function (ok) {
      if (ok) { $('wifi-ssid').value = ''; $('wifi-pass').value = ''; }
    });
  };
  loadWifi();
  // Botões da câmera: what C1, C2, Fn, AEL and Play do while the app runs on the camera
  function renderButtons(b) {
    var list = $('buttons-list');
    list.innerHTML = '';
    b.keys.forEach(function (k) {
      var row = list.appendChild(el('label', 'wifi-row button-row'));
      row.appendChild(el('b', 'button-key', k.label));
      var select = row.appendChild(el('select', 'button-action'));
      select.setAttribute('aria-label', 'Função do botão ' + k.label);
      b.actions.forEach(function (a) {
        var o = select.appendChild(el('option', '', a.label));
        o.value = a.id;
        if (a.id === k.action) o.selected = true;
      });
      select.onchange = function () {
        var label = select.options[select.selectedIndex].text;
        api.setButton(k.id, select.value).then(function (r) { renderButtons(r); toast(k.label + ': ' + label); },
          function (e) { toast('Falha: ' + apiError(e)); select.value = k.action; });
      };
    });
  }
  function loadButtons() { api.buttons().then(renderButtons, function () { /* offline or an older app on the camera */ }); }
  loadButtons();
  // Plataforma (site): address, this iPhone's key and the event that receives the photos
  function renderPlatEvents(list) {
    var select = $('plat-event'), current = plat.event();
    select.innerHTML = '';
    var none = select.appendChild(el('option', '', list.length ? 'Escolha o evento' : 'Nenhum evento ativo no site'));
    none.value = '';
    list.forEach(function (ev) {
      var o = select.appendChild(el('option', '', ev.nome + (ev.data ? ' · ' + String(ev.data).slice(0, 10).split('-').reverse().join('/') : '')));
      o.value = JSON.stringify({ id: ev.id, nome: ev.nome });
      if (current && current.id === ev.id) o.selected = true;
    });
    select.hidden = false;
  }
  function loadPlatEvents(quiet) {
    if (!plat.url() || !plat.token()) return;
    plat.request('/api/events').then(function (list) {
      renderPlatEvents(list);
      if (!quiet) toast('Plataforma conectada');
    }, function (e) { if (!quiet) toast('Falha: ' + e.message); });
  }
  // Prefixo do fotógrafo: ANA_ in front of the name each photo of this camera gets on the site, so two
  // photographers in one event aren't told apart only by the site's _1a2b3c4d suffix. Kept per camera.
  function cleanPrefix(text) {
    var s = String(text || '').trim();
    if (s.normalize) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    s = s.replace(/\s+/g, '_').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 12);
    return s && !/[_-]$/.test(s) ? s + '_' : s;
  }
  function renderPrefix() {
    var input = $('plat-prefix'), help = $('plat-prefix-help');
    var known = cam.id !== null;
    input.disabled = !known;
    var prefix = known ? cameraInfo(cam.id).prefix || '' : '';
    if (document.activeElement !== input) input.value = prefix;
    help.textContent = !known ? 'Conecte a câmera: o prefixo vale para cada câmera.'
      : 'Só para ' + cameraLabel(cam.id) + '. Nome no site: ' + prefix + '2026-12-05_corrida_0001.jpg';
  }
  function savePrefix() {
    if (cam.id === null) return;
    var prefix = cleanPrefix($('plat-prefix').value);
    var before = cameraInfo(cam.id).prefix || '';
    saveCamera(cam.id, { prefix: prefix });
    $('plat-prefix').value = prefix;
    renderPrefix();
    if (prefix !== before) toast(prefix ? 'Fotos desta câmera vão ao site como ' + prefix + '…' : 'Sem prefixo nos nomes');
  }
  $('plat-prefix').onchange = savePrefix;
  $('plat-prefix').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); $('plat-prefix').blur(); } };
  renderPrefix();
  $('plat-url').value = plat.url();
  $('plat-token').value = plat.token();
  $('plat-connect').onclick = function () {
    var url = $('plat-url').value.trim().replace(/\/+$/, '');
    if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
    if (!url) { toast('Digite o endereço do site'); return; }
    if (!$('plat-token').value.trim()) { toast('Cole a chave do aparelho'); return; }
    localStorage.setItem('platUrl', url);
    localStorage.setItem('platToken', $('plat-token').value.trim());
    $('plat-url').value = url;
    loadPlatEvents(false);
  };
  $('plat-event').onchange = function () {
    var v = $('plat-event').value;
    if (v) localStorage.setItem('platEvent', v); else localStorage.removeItem('platEvent');
    if (v) toast('As fotos vão para ' + JSON.parse(v).nome);
    inbox.render();
  };
  loadPlatEvents(true);
  // Cache de miniaturas: usage, limit choices and clearing, as in settings.tsx
  function sizeLabel(mb) { return mb >= 1000 ? mb / 1000 + 'GB' : mb + 'MB'; }
  function formatSize(bytes) { return bytes >= 1024 * MB ? (bytes / 1024 / MB).toFixed(1) + ' GB' : (bytes / MB).toFixed(1) + ' MB'; }
  CACHE_SIZES_MB.forEach(function (mb) {
    var b = $('cache-sizes').appendChild(el('button', '', sizeLabel(mb)));
    b.dataset.mb = mb;
    b.onclick = function () { thumbCache.setLimitMB(mb); };
  });
  $('cache-clear').onclick = function () { thumbCache.clear(); };
  function renderCache() {
    var used = thumbCache.usage(), limit = thumbCache.limitMB();
    $('cache-usage').textContent = formatSize(used) + ' / ' + sizeLabel(limit);
    $('cache-fill').style.width = Math.round(Math.min(1, used / (limit * MB)) * 100) + '%';
    each($('cache-sizes').children, function (b) { b.classList.toggle('selected', Number(b.dataset.mb) === limit); });
  }
  thumbCache.onChange(renderCache);
  renderCache();

  function renderConnect() {
    $('conn-state').textContent = connected ? 'Conectado' : 'Desconectado';
    $('conn-state').classList.toggle('on', connected);
    var detail = $('conn-detail');
    detail.hidden = !info;
    if (info) detail.textContent = info.model + ' · firmware ' + info.firmware + ' · app ' + info.appVersion;
  }

  // --- Galeria (gallery.tsx) ---------------------------------------------------------------------------

  var GAP = 2;
  var THUMB_TARGET = 125;
  var THUMB_TARGET_WIDE = 170;
  var photos = [];
  var total = null;
  var loading = false;
  var columnStep = 0;
  var selecting = false;
  var selected = {};
  var saving = null;

  function baseColumns() {
    // The sidebar takes some of a wide screen; thumbnails there can be larger
    var width = isWide() ? $('grid-scroll').clientWidth || viewport().width : viewport().width;
    return Math.max(3, Math.round(width / (isWide() ? THUMB_TARGET_WIDE : THUMB_TARGET)));
  }
  function columns() { return Math.max(1, Math.min(12, baseColumns() + columnStep)); }
  function layoutGrid() {
    var g = $('grid');
    g.style.gridTemplateColumns = 'repeat(' + columns() + ', minmax(0, 1fr))';
    // WebKit keeps painting the old columns after a rotation unless the grid is laid out afresh
    g.style.display = 'none'; void g.offsetHeight; g.style.display = '';
    maybeLoadMore();
  }

  function loadPhotos(reset) {
    if (loading) return;
    loading = true;
    renderFooter();
    api.photos(reset ? 0 : photos.length, PAGE).then(function (page) {
      if (reset) { photos = []; $('grid').innerHTML = ''; }
      total = page.total;
      page.items.forEach(function (item) { photos.push(item); addCell(item, photos.length - 1); });
      loading = false;
      $('grid-footer').classList.remove('error');
      renderFooter();
      updateSelectBar();
      maybeLoadMore();
    }, function (e) {
      loading = false;
      $('grid-footer').classList.add('error');
      $('grid-footer').textContent = String(e.message);
    });
  }
  function renderFooter() {
    var footer = $('grid-footer');
    footer.innerHTML = '';
    if (loading && photos.length > 0) footer.appendChild(el('span', 'spinner'));
    else if (total !== null) footer.textContent = total + ' fotos';
    footer.style.display = loading && photos.length > 0 ? 'flex' : '';
    footer.style.justifyContent = 'center';
  }

  function addCell(item, index) {
    var cell = el('div', 'cell');
    showThumb(cell, item);
    cell.dataset.index = index;
    if (item.raw) cell.appendChild(el('span', 'raw', 'RAW'));
    $('grid').appendChild(cell);
  }

  var gridScroll = $('grid-scroll');
  // onEndReachedThreshold 1.5: the next page when within one and a half screens of the end. Also
  // after each page and layout change: a page that doesn't fill a wide screen never scrolls
  function maybeLoadMore() {
    if (gridScroll && !loading && total !== null && photos.length < total && !$('gallery').hidden && !gridScroll.hidden &&
        gridScroll.scrollTop + gridScroll.clientHeight * 2.5 > gridScroll.scrollHeight) loadPhotos(false);
  }
  gridScroll.addEventListener('scroll', maybeLoadMore);

  // "Selecionar" / "Cancelar" in the title bar; the selection toolbar takes the tab bar's place
  function setSelecting(on, firstIndex) {
    selecting = on;
    selected = {};
    each(document.querySelectorAll('.cell.selected'), function (c) { c.classList.remove('selected'); });
    if (on && firstIndex !== undefined) setSelected(firstIndex, true);
    $('select-toggle').textContent = on ? 'Cancelar' : 'Selecionar';
    $('select-bar').hidden = !on;
    document.body.classList.toggle('selecting', on);
    updateSelectBar();
  }
  $('select-toggle').onclick = function () { if (!saving && photos.length) setSelecting(!selecting); };

  function selectedIds() { return photos.filter(function (p) { return selected[p.id]; }).map(function (p) { return p.id; }); }
  function updateSelectBar() {
    if (saving) return;
    var n = selectedIds().length;
    $('select-count').textContent = n > 0 ? n + (n === 1 ? ' foto selecionada' : ' fotos selecionadas') : 'Selecionar itens';
    $('select-save').disabled = n === 0;
    $('select-delete').disabled = n === 0;
    $('select-raw').disabled = !selectedIds().some(function (id) { return (photoById(id) || {}).raw; });
    $('select-all').textContent = n > 0 && n === photos.length ? 'Desmarcar tudo' : 'Selecionar tudo';
  }
  function setSelected(index, on) {
    var p = photos[index];
    if (!p) return;
    if (on) selected[p.id] = true; else delete selected[p.id];
    var cell = $('grid').children[index];
    if (cell) cell.classList.toggle('selected', on);
  }
  $('select-all').onclick = function () {
    var all = selectedIds().length !== photos.length;
    photos.forEach(function (p, i) { setSelected(i, all); });
    updateSelectBar();
  };

  // Tap opens (selecting: toggles), long press starts selecting with that photo, and while
  // selecting a sideways slide from a photo selects (or deselects) everything up to the finger
  var grid = $('grid');
  var touch = null;
  function cellIndexAt(x, y) {
    var target = document.elementFromPoint(x, y);
    var cell = target && target.closest ? target.closest('.cell') : null;
    return cell ? Number(cell.dataset.index) : -1;
  }
  grid.addEventListener('pointerdown', function (e) {
    var index = cellIndexAt(e.clientX, e.clientY);
    if (index < 0) return;
    touch = { index: index, x: e.clientX, y: e.clientY, drag: false, base: null, add: true, long: false };
    touch.timer = setTimeout(function () {
      if (!touch || touch.drag || selecting) return;
      touch.long = true;
      haptic(10);
      setSelecting(true, touch.index);
    }, 500);
  });
  grid.addEventListener('pointermove', function (e) {
    if (!touch) return;
    var dx = e.clientX - touch.x, dy = e.clientY - touch.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) clearTimeout(touch.timer);
    if (!selecting) return;
    if (!touch.drag) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      touch.drag = true;
      touch.add = !selected[photos[touch.index].id];
      touch.base = Object.assign({}, selected);
      try { grid.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    }
    touch.lastX = e.clientX;
    touch.lastY = e.clientY;
    applyDrag();
    autoScroll();
  });
  function applyDrag() {
    var end = cellIndexAt(touch.lastX, touch.lastY);
    if (end < 0) return;
    var lo = Math.min(touch.index, end), hi = Math.max(touch.index, end);
    photos.forEach(function (p, i) { setSelected(i, i >= lo && i <= hi ? touch.add : !!touch.base[p.id]); });
    updateSelectBar();
  }
  // Dragging near the top or bottom scrolls the grid
  var scroller = null;
  function autoScroll() {
    var r = gridScroll.getBoundingClientRect();
    var dir = !touch || !touch.drag ? 0 : touch.lastY < r.top + 70 ? -1 : touch.lastY > r.bottom - 70 ? 1 : 0;
    if (!dir) { clearInterval(scroller); scroller = null; return; }
    if (scroller) return;
    scroller = setInterval(function () {
      var rr = gridScroll.getBoundingClientRect();
      var d = !touch || !touch.drag ? 0 : touch.lastY < rr.top + 70 ? -1 : touch.lastY > rr.bottom - 70 ? 1 : 0;
      if (!d) { clearInterval(scroller); scroller = null; return; }
      gridScroll.scrollTop += d * 14;
      applyDrag();
    }, 16);
  }
  grid.addEventListener('pointerup', function () {
    var t = touch;
    touch = null;
    clearInterval(scroller); scroller = null;
    if (!t) return;
    clearTimeout(t.timer);
    if (t.drag || t.long) return;
    if (selecting) { setSelected(t.index, !selected[photos[t.index].id]); updateSelectBar(); }
    else openViewer(t.index);
  });
  grid.addEventListener('pointercancel', function () { if (touch) clearTimeout(touch.timer); touch = null; });
  grid.addEventListener('touchmove', function (e) { if (touch && touch.drag) e.preventDefault(); }, { passive: false });

  // Pinch the grid like Photos: spread for bigger thumbnails, pinch for more at once
  var pinch = null;
  function distance(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); }
  gridScroll.addEventListener('touchstart', function (e) {
    if (e.touches.length === 2) { pinch = { d: distance(e.touches), ratio: 1 }; if (touch) clearTimeout(touch.timer); touch = null; }
  }, { passive: true });
  gridScroll.addEventListener('touchmove', function (e) { if (pinch && e.touches.length === 2) pinch.ratio = distance(e.touches) / pinch.d; }, { passive: true });
  gridScroll.addEventListener('touchend', function () {
    if (!pinch) return;
    var steps = Math.round(Math.log(pinch.ratio) / Math.log(1.3));
    pinch = null;
    if (steps) { columnStep = Math.max(1, Math.min(12, baseColumns() + columnStep - steps)) - baseColumns(); layoutGrid(); }
  });

  // Downloads: browsers can't put files into Photos over http, so each original downloads (and
  // a long press on a photo in the viewer offers "Save to Photos")
  // raw: the ARW instead of the JPEG
  function download(item, onProgress, raw) {
    return fetchOriginal(item, onProgress, raw).then(function (file) { saveBlob(file.blob, file.name); });
  }
  // The original file as a blob, with the name the camera gives it (the event's name when one is set)
  function fetchOriginal(item, onProgress, raw) {
    // Wi-Fi that drops mid-transfer can leave the connection open with nothing coming: give up after
    // 20 s without a byte, so "Receber fotos novas" tries again instead of waiting for good
    var controller = window.AbortController ? new AbortController() : null, stall = null;
    function watch() { if (controller) { clearTimeout(stall); stall = setTimeout(function () { controller.abort(); }, 20000); } }
    watch();
    return fetch('/api/photos/' + item.id + (raw ? '/raw' : '/full'), controller ? { signal: controller.signal } : undefined).then(function (res) {
      watch();
      if (!res.ok) throw new Error(res.status);
      var totalBytes = Number(res.headers.get('Content-Length')) || -1;
      var name = ((res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/) || [])[1] || 'photo-' + item.id + (raw ? '.ARW' : '.jpg');
      var cameraId = res.headers.get('X-Camera-Id'); // the body that sent it (app 0.24.3 on)
      if (onProgress) onProgress(0, totalBytes);
      if (!res.body || !res.body.getReader) { clearTimeout(stall); return res.blob().then(function (b) { return { blob: b, name: name, cameraId: cameraId }; }); }
      var reader = res.body.getReader(), chunks = [], got = 0;
      function pump() {
        return reader.read().then(function (r) {
          watch();
          if (r.done && totalBytes > 0 && got !== totalBytes) throw new Error('original incompleto (' + got + ' de ' + totalBytes + ' bytes)');
          if (r.done) { clearTimeout(stall); return { blob: new Blob(chunks, { type: raw ? 'image/x-sony-arw' : 'image/jpeg' }), name: name, cameraId: cameraId }; }
          chunks.push(r.value);
          got += r.value.length;
          if (onProgress) onProgress(got, totalBytes);
          return pump();
        });
      }
      return pump();
    }).then(null, function (e) {
      clearTimeout(stall);
      throw controller && controller.signal.aborted ? new Error('a câmera parou de responder') : e;
    });
  }
  function saveBlob(blob, name) {
    var a = el('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }

  var galleryToastTimer;
  function galleryToast(text) {
    var t = $('gallery-toast');
    t.textContent = text;
    t.hidden = false;
    t.onclick = function () { t.hidden = true; };
    clearTimeout(galleryToastTimer);
    galleryToastTimer = setTimeout(function () { t.hidden = true; }, 3000);
  }

  function photoById(id) { return photos.filter(function (p) { return p.id === id; })[0]; }
  $('select-save').onclick = function () { saveSelected(false); };
  $('select-raw').onclick = function () { saveSelected(true); };
  // The JPEGs, or the RAW files of those shot with one
  function saveSelected(raw) {
    var ids = selectedIds().filter(function (id) { return !raw || (photoById(id) || {}).raw; });
    if (!ids.length || saving) return;
    saving = { done: 0, count: ids.length, written: 0, total: -1 };
    var bar = $('select-bar');
    var originals = Array.prototype.slice.call(bar.children);
    originals.forEach(function (c) { c.hidden = true; });
    var progress = el('div', 'save-progress');
    var trackEl = progress.appendChild(el('div', 'progress-track'));
    var fill = trackEl.appendChild(el('div', 'progress-fill'));
    var text = progress.appendChild(el('span', 'toolbar-text'));
    bar.appendChild(progress);
    function paint() {
      var frac = (saving.done + (saving.total > 0 ? saving.written / saving.total : 0)) / saving.count;
      fill.style.width = Math.round(frac * 100) + '%';
      text.textContent = (saving.done + 1) + ' / ' + saving.count + ' baixando' +
        (saving.total > 0 ? ' · ' + mb(saving.written) + ' / ' + mb(saving.total) + ' MB' : '');
    }
    paint();
    var failed = 0;
    var chain = Promise.resolve();
    ids.forEach(function (id, i) {
      chain = chain.then(function () {
        saving.done = i; saving.written = 0; saving.total = -1; paint();
        return download(photoById(id), function (got, totalBytes) { saving.written = got; saving.total = totalBytes; paint(); }, raw)
          .catch(function () { failed++; });
      });
    });
    chain.then(function () {
      saving = null;
      progress.remove();
      originals.forEach(function (c) { c.hidden = false; });
      var what = raw ? 'RAW ' : '';
      galleryToast(failed === 0 ? what + ids.length + ' baixada(s)' : what + (ids.length - failed) + ' salva(s), ' + failed + ' com falha');
      if (failed === 0) setSelecting(false); else updateSelectBar();
    });
  }

  // Deleting removes the photo (JPEG and RAW) from the card for good, so it asks first
  function deletePhotos(ids) {
    if (!ids.length || saving) return Promise.resolve(null);
    var what = ids.length === 1 ? 'esta foto' : ids.length + ' fotos';
    if (!window.confirm('Apagar ' + what + ' da câmera?\nO JPEG e o RAW serão apagados e isso não pode ser desfeito.')) return Promise.resolve(null);
    return post('/api/photos/delete', { ids: ids }, 60000).then(function (r) {
      removePhotos(r.deleted);
      galleryToast(r.failed.length ? r.deleted.length + ' apagada(s), ' + r.failed.length + ' com falha' : r.deleted.length + ' apagada(s)');
      return r;
    }, function (e) { galleryToast('Falha ao apagar: ' + e.message); return null; });
  }
  function removePhotos(ids) {
    var gone = {};
    ids.forEach(function (id) { gone[id] = true; delete selected[id]; });
    photos = photos.filter(function (p) { return !gone[p.id]; });
    if (total !== null) total = Math.max(0, total - ids.length);
    $('grid').innerHTML = '';
    photos.forEach(function (item, i) { addCell(item, i); if (selected[item.id]) $('grid').lastChild.classList.add('selected'); });
    renderFooter();
    updateSelectBar();
    maybeLoadMore();
    refreshLatest();
  }
  $('select-delete').onclick = function () {
    deletePhotos(selectedIds()).then(function (r) { if (r && !r.failed.length) setSelecting(false); });
  };

  // --- Ver foto (photo/[id].tsx) -------------------------------------------------------------------

  var viewerIndex = 0;
  var details = {};
  var pages = $('pages');
  var viewer = $('viewer');
  var showInfo = false;

  function openViewer(index) {
    viewer.hidden = false;
    viewer.classList.remove('bare');
    showInfo = false;
    $('viewer-info').hidden = true;
    viewer.classList.remove('info-open');
    pages.innerHTML = '';
    $('strip').innerHTML = '';
    $('strip').appendChild(el('span', 'lead'));
    photos.forEach(function (item, i) {
      var page = el('div', 'page');
      page.dataset.index = i;
      pages.appendChild(page);
      var thumb = el('img');
      showThumb(thumb, item);
      thumb.onclick = function () { pages.scrollLeft = i * pages.clientWidth; showPage(i); };
      $('strip').appendChild(thumb);
    });
    $('strip').appendChild(el('span', 'lead'));
    sizeStrip();
    requestAnimationFrame(function () {
      pages.scrollLeft = index * pages.clientWidth;
      showPage(index);
      viewer.classList.add('open');
    });
  }
  function closeViewer() {
    viewer.classList.remove('open');
    setTimeout(function () { viewer.hidden = true; pages.innerHTML = ''; }, 350);
  }
  $('viewer-delete').onclick = function () {
    var item = photos[viewerIndex];
    if (!item) return;
    deletePhotos([item.id]).then(function (r) {
      if (!r || !r.deleted.length) return;
      if (!photos.length) closeViewer();
      else openViewer(Math.min(viewerIndex, photos.length - 1));
    });
  };
  $('viewer-back').onclick = closeViewer;
  $('viewer-back2').onclick = closeViewer;

  // The strip keeps the current photo in the middle
  function sizeStrip() {
    each($('strip').querySelectorAll('.lead'), function (l) { l.style.width = (viewport().width / 2 - 23) + 'px'; });
  }

  function fillPage(i) {
    var page = pages.children[i];
    var item = photos[i];
    if (!page || !item || page.filled) return;
    page.filled = true;
    var layer = page.appendChild(el('div', 'zoom-layer'));
    // The app centres the photo on the whole screen, status bar included; a home-screen web app with
    // an opaque status bar starts below it, so move the photo up by half the bar
    var shift = centreShift();
    layer.style.top = shift + 'px';
    layer.style.bottom = -shift + 'px';
    // Already upright and cached by the gallery: shows at once
    showThumb(layer.appendChild(el('img', 'thumb')), item);
    withDetails(item, function (d) {
      var deg = exifRotation(d.orientation);
      var sideways = deg === 90 || deg === 270;
      var aspect = sideways ? d.height / d.width : d.width / d.height;
      var b = fit(page.clientWidth, page.clientHeight, aspect);
      var box = el('div', 'box');
      box.style.width = b.width + 'px';
      box.style.height = b.height + 'px';
      box.style.transform = 'translate(-50%, -50%)';
      // The preview has no EXIF orientation: laid out unrotated, then turned
      var preview = el('img');
      preview.style.width = (sideways ? b.height : b.width) + 'px';
      preview.style.height = (sideways ? b.width : b.height) + 'px';
      preview.style.transform = 'translate(-50%, -50%) rotate(' + deg + 'deg)';
      preview.style.opacity = '0';
      preview.onload = function () { preview.style.transition = 'opacity .12s'; preview.style.opacity = '1'; };
      preview.src = photoUrl(item, 'preview');
      box.appendChild(preview);
      layer.appendChild(box);
      page.box = box;
    });
  }

  function centreShift() {
    if (!window.navigator.standalone) return 0;
    var vp = viewport();
    var landscape = vp.width > vp.height;
    var full = landscape ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
    return -Math.max(0, full - vp.height) / 2;
  }

  function withDetails(item, callback) {
    if (details[item.id]) return callback(details[item.id]);
    api.photo(item.id).then(function (d) { details[item.id] = d; callback(d); }, function () {});
  }

  function showPage(index) {
    if (viewerIndex !== index) resetZoom(pages.children[viewerIndex]);
    viewerIndex = index;
    [index, index + 1, index - 1].forEach(fillPage);
    var item = photos[index];
    if (!item) return;
    $('viewer-count').textContent = (index + 1) + ' / ' + photos.length;
    each($('strip').querySelectorAll('img'), function (t, i) { t.classList.toggle('current', i === index); });
    var current = $('strip').querySelectorAll('img')[index];
    if (current) $('strip').scrollLeft = current.offsetLeft - viewport().width / 2 + 23;
    renderSave(item);
    withDetails(item, function (d) {
      if (viewerIndex !== index) return;
      $('viewer-title').textContent = d.name;
      $('viewer-title2').textContent = d.name;
      var narrow = viewport().width > viewport().height;
      var panel = $('viewer-info');
      panel.innerHTML = '';
      var box = panel.appendChild(el('div', 'info'));
      box.appendChild(el('span', 'info-date', d.date));
      var values = box.appendChild(el('div', 'exposure'));
      [formatExposure(d.exposureTime), 'F' + d.aperture, 'ISO ' + d.iso, Math.round(d.focalLength) + 'mm'].forEach(function (v) {
        values.appendChild(el('span', '', v));
      });
      box.appendChild(el('span', 'meta', narrow ? d.folder + '/' + d.name + '\n' + d.width + ' × ' + d.height
        : d.folder + '/' + d.name + ' · ' + d.width + ' × ' + d.height));
      layoutViewerInfo();
    });
  }

  // Upright the info sits under the photo, clear of the bottom bar
  function layoutViewerInfo() {
    var panel = $('viewer-info');
    var landscape = viewport().width > viewport().height;
    var barH = viewer.classList.contains('bare') ? 0 : $('viewer-bottom').offsetHeight;
    panel.style.paddingBottom = landscape ? '' : (barH + 8) + 'px';
  }

  var scrollTimer;
  pages.addEventListener('scroll', function () {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(function () {
      var i = Math.round(pages.scrollLeft / pages.clientWidth);
      if (i !== viewerIndex && photos[i]) showPage(i);
    }, 60);
  });

  // Tap: show or hide the bars
  pages.addEventListener('click', function () {
    if (zoom.moved) return;
    viewer.classList.toggle('bare');
    layoutViewerInfo();
  });
  $('viewer-info-toggle').onclick = function () {
    showInfo = !showInfo;
    $('viewer-info').hidden = !showInfo;
    viewer.classList.toggle('info-open', showInfo);
    $('viewer-info-toggle').firstChild.textContent = showInfo ? '' : '';
    layoutViewerInfo();
    setTimeout(function () { pages.scrollLeft = viewerIndex * pages.clientWidth; refitPages(); }, 0);
  };
  // The pages change size with the info panel or the orientation: lay the photos out again
  function refitPages() {
    each(pages.children, function (page) { if (page.filled) { page.innerHTML = ''; page.filled = false; } });
    [viewerIndex, viewerIndex + 1, viewerIndex - 1].forEach(fillPage);
  }

  // Pinch to zoom (ScrollView maximumZoomScale 5); past 1.5x the original loads; zoomed in, one
  // finger moves the photo and the pages stop paging
  var zoom = { scale: 1, x: 0, y: 0, moved: false };
  function applyZoom(page) {
    var layer = page && page.querySelector('.zoom-layer');
    if (layer) layer.style.transform = 'translate(' + zoom.x + 'px, ' + zoom.y + 'px) scale(' + zoom.scale + ')';
    pages.classList.toggle('zoomed', zoom.scale > 1.01);
    if (zoom.scale > 1.5 && page && page.box && !page.box.querySelector('.full')) {
      var full = el('img', 'full');
      full.src = '/api/photos/' + photos[viewerIndex].id + '/full';
      full.style.opacity = '0';
      full.onload = function () { full.style.transition = 'opacity .2s'; full.style.opacity = '1'; };
      page.box.appendChild(full);
    }
  }
  function resetZoom(page) {
    zoom = { scale: 1, x: 0, y: 0, moved: false };
    applyZoom(page);
  }
  var gesture = null;
  pages.addEventListener('touchstart', function (e) {
    var page = pages.children[viewerIndex];
    if (e.touches.length === 2) {
      var r = page.getBoundingClientRect();
      var cx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left;
      var cy = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top;
      gesture = { type: 'pinch', d: distance(e.touches), scale: zoom.scale, x: zoom.x, y: zoom.y, cx: cx, cy: cy };
    } else if (e.touches.length === 1 && zoom.scale > 1.01) {
      gesture = { type: 'pan', sx: e.touches[0].clientX, sy: e.touches[0].clientY, x: zoom.x, y: zoom.y };
      zoom.moved = false;
    }
  }, { passive: true });
  pages.addEventListener('touchmove', function (e) {
    if (!gesture) return;
    var page = pages.children[viewerIndex];
    var w = page.clientWidth, h = page.clientHeight;
    if (gesture.type === 'pinch' && e.touches.length === 2) {
      e.preventDefault();
      var scale = Math.max(1, Math.min(5, gesture.scale * distance(e.touches) / gesture.d));
      // Keep the point under the fingers in place
      var px = (gesture.cx - gesture.x) / gesture.scale, py = (gesture.cy - gesture.y) / gesture.scale;
      zoom.scale = scale;
      zoom.x = gesture.cx - px * scale;
      zoom.y = gesture.cy - py * scale;
    } else if (gesture.type === 'pan' && e.touches.length === 1) {
      e.preventDefault();
      var dx = e.touches[0].clientX - gesture.sx, dy = e.touches[0].clientY - gesture.sy;
      if (Math.abs(dx) + Math.abs(dy) > 4) zoom.moved = true;
      zoom.x = gesture.x + dx;
      zoom.y = gesture.y + dy;
    } else {
      return;
    }
    zoom.x = Math.min(0, Math.max(w - w * zoom.scale, zoom.x));
    zoom.y = Math.min(0, Math.max(h - h * zoom.scale, zoom.y));
    applyZoom(page);
  }, { passive: false });
  pages.addEventListener('touchend', function (e) {
    if (e.touches.length === 0) {
      gesture = null;
      if (zoom.scale <= 1.01) resetZoom(pages.children[viewerIndex]);
      setTimeout(function () { zoom.moved = false; }, 0);
    }
  });

  // SaveButton: the original with its progress, then a message in its place
  function renderSave(item, progress, message) {
    var wrap = $('viewer-save');
    wrap.innerHTML = '';
    if (progress) {
      var p = wrap.appendChild(el('div', 'progress'));
      var t = p.appendChild(el('div', 'progress-track'));
      var f = t.appendChild(el('div', 'progress-fill'));
      f.style.width = (progress.total > 0 ? Math.round(progress.written / progress.total * 100) : 0) + '%';
      p.appendChild(el('span', 'progress-text', progress.total > 0 ? mb(progress.written) + ' / ' + mb(progress.total) + ' MB' : 'Conectando...'));
    } else if (message) {
      var m = wrap.appendChild(el('button', 'save-message', message));
      m.onclick = function () { renderSave(item); };
    } else {
      // Shot as RAW + JPEG: the ARW has a button of its own
      if (item.raw) {
        var r = wrap.appendChild(el('button', 'raw-button'));
        r.setAttribute('aria-label', 'Baixar arquivo RAW (ARW)');
        r.title = 'Baixar arquivo RAW (ARW)';
        r.appendChild(el('i', 'ion', '\uf2ba'));
        r.appendChild(el('span', '', 'RAW'));
        r.onclick = function () { save(true); };
      }
      var b = wrap.appendChild(el('button', 'tool-button'));
      b.setAttribute('aria-label', 'Salvar original no app Fotos');
      b.title = 'Baixar JPEG original';
      var icon = b.appendChild(el('i', 'ion', '\uf2ba'));
      icon.style.fontSize = '25px';
      b.onclick = function () { save(false); };
    }
    function save(raw) {
      renderSave(item, { written: 0, total: -1 });
      download(item, function (got, totalBytes) {
        if (photos[viewerIndex] === item) renderSave(item, { written: got, total: totalBytes });
      }, raw).then(function () { if (photos[viewerIndex] === item) renderSave(item, null, raw ? 'RAW baixado' : 'Original baixado'); },
        function (e) { if (photos[viewerIndex] === item) renderSave(item, null, 'Falha ao salvar: ' + e.message); });
    }
  }

  // --- page behaviour ------------------------------------------------------------------------------
  // iOS Safari ignores user-scalable=no: stop its pinch zoom (the grid and the viewer read raw
  // touches for their own) and the long-press menu, except on photos in the viewer

  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (type) {
    document.addEventListener(type, function (e) { e.preventDefault(); }, { passive: false });
  });
  document.addEventListener('touchmove', function (e) {
    if (e.touches.length > 1 && !e.target.closest('#grid-scroll, #pages')) e.preventDefault();
  }, { passive: false });
  document.addEventListener('contextmenu', function (e) { if (!e.target.closest('.page img')) e.preventDefault(); });
  document.addEventListener('dragstart', function (e) { e.preventDefault(); });
  document.addEventListener('selectstart', function (e) { if (!e.target.closest || !e.target.closest('input')) e.preventDefault(); });

  // --- Vídeos ------------------------------------------------------------------------------------------
  // MP4 movies, listed apart from the photos ("Fotos | Vídeos" in the title bar). AVCHD isn't listed:
  // browsers can't play it

  var galleryKind = 'photos';
  var movies = [];
  var moviesLoading = false;
  each(document.querySelectorAll('#gallery-kind button'), function (b) {
    b.onclick = function () { setGalleryKind(b.getAttribute('data-kind')); };
  });
  function setGalleryKind(kind) {
    if (kind === galleryKind) return;
    galleryKind = kind;
    if (selecting) setSelecting(false);
    each(document.querySelectorAll('#gallery-kind button'), function (b) { b.classList.toggle('active', b.getAttribute('data-kind') === kind); });
    $('grid-scroll').hidden = kind !== 'photos';
    $('movie-scroll').hidden = kind !== 'movies';
    $('select-toggle').style.visibility = kind === 'photos' ? '' : 'hidden';
    if (kind === 'movies') { layoutMovies(); if (connected) loadMovies(); }
    else layoutGrid();
  }
  function layoutMovies() {
    $('movie-grid').style.gridTemplateColumns = 'repeat(' + Math.max(2, columns() - 1) + ', minmax(0, 1fr))';
  }
  // A short list, so it is loaded whole each time the tab is shown
  function loadMovies() {
    if (moviesLoading) return;
    moviesLoading = true;
    var footer = $('movie-footer');
    footer.classList.remove('error');
    if (!movies.length) { footer.innerHTML = ''; footer.appendChild(el('span', 'spinner')); }
    api.movies(0, 500).then(function (page) {
      moviesLoading = false;
      movies = page.items;
      var grid = $('movie-grid');
      grid.innerHTML = '';
      movies.forEach(function (item) {
        var cell = el('div', 'cell');
        cell.style.backgroundImage = 'url("/api/movies/' + item.id + '/thumb?v=' + item.date + '")';
        cell.appendChild(el('span', 'play'));
        if (item.duration > 0) cell.appendChild(el('span', 'duration', formatRecTime(Math.floor(item.duration))));
        cell.onclick = function () { openPlayer(item); };
        grid.appendChild(cell);
      });
      footer.textContent = movies.length ? page.total + ' vídeos' : 'Nenhum vídeo';
    }, function (e) {
      moviesLoading = false;
      footer.classList.add('error');
      footer.textContent = String(e.message);
    });
  }

  var player = $('player');
  var playerVideo = $('player-video');
  function openPlayer(item) {
    livePaused = true;
    live.removeAttribute('src');
    $('player-title').textContent = item.name;
    var url = '/api/movies/' + item.id + '/file';
    $('player-save').href = url;
    $('player-save').setAttribute('download', item.name);
    playerVideo.src = url;
    player.hidden = false;
    var started = playerVideo.play();
    if (started && started.catch) started.catch(function () { /* autoplay refused: the controls are there */ });
  }
  function closePlayer() {
    playerVideo.pause();
    playerVideo.removeAttribute('src');
    playerVideo.load();
    player.hidden = true;
    livePaused = false;
    if (connected) startLive();
  }
  $('player-back').onclick = closePlayer;
  playerVideo.onerror = function () {
    if (!player.hidden && playerVideo.getAttribute('src')) $('player-title').textContent += ' · não é possível reproduzir';
  };

  // --- keyboard (computers, tablets with one) --------------------------------------------------------
  // Space shoots, F held half-presses, W/T held zoom; in the photo viewer the arrows turn pages,
  // I shows the info and Esc closes; 1-3 switch tabs

  var KEY_TABS = { 1: 'shoot', 2: 'gallery', 3: 'connect' };
  var keyZoom = { w: 'wide', t: 'tele' };
  document.addEventListener('keydown', function (e) {
    if (e.target.closest && e.target.closest('input') || e.metaKey || e.ctrlKey || e.altKey) return;
    var key = e.key.toLowerCase();
    if (!player.hidden) {
      if (key === 'escape') closePlayer();
      else return;
    } else if (!$('sheet').hidden) {
      if (key === 'escape') closeSheet();
      else if (key === 'enter') $('sheet-done').onclick();
      else return;
    } else if (!viewer.hidden) {
      if (key === 'escape') closeViewer();
      else if (key === 'arrowleft' || key === 'arrowright') {
        var next = viewerIndex + (key === 'arrowleft' ? -1 : 1);
        if (photos[next]) { pages.scrollTo({ left: next * pages.clientWidth, behavior: 'smooth' }); showPage(next); }
      } else if (key === 'i') $('viewer-info-toggle').onclick();
      else return;
    } else if (KEY_TABS[key]) {
      showTab(KEY_TABS[key]);
    } else if (tab === 'gallery' && key === 'escape' && selecting) {
      setSelecting(false);
    } else if (tab === 'shoot' && (key === ' ' || key === 'enter')) {
      if (!e.repeat) shutter.onclick();
    } else if (tab === 'shoot' && key === 'r') {
      if (!e.repeat) recButton.onclick();
    } else if (tab === 'shoot' && key === 'f') {
      if (!e.repeat) afPress();
    } else if (tab === 'shoot' && keyZoom[key]) {
      zoomStart(keyZoom[key]);
    } else {
      return;
    }
    e.preventDefault();
  });
  document.addEventListener('keyup', function (e) {
    var key = e.key.toLowerCase();
    if (key === 'f') afRelease();
    if (keyZoom[key]) zoomStop(keyZoom[key]);
  });
  // A key held while the window loses focus never comes back up
  window.addEventListener('blur', function () { afRelease(); zoomStop('wide'); zoomStop('tele'); });

  // --- start ---------------------------------------------------------------------------------------

  function relayout() {
    applyWide();
    layoutGrid();
    layoutMovies();
    try { render(); } catch (e) { /* the shooting screen re-lays itself out when shown */ }
    if (!viewer.hidden) { sizeStrip(); refitPages(); pages.scrollLeft = viewerIndex * pages.clientWidth; showPage(viewerIndex); }
  }
  // iOS reports the new size a moment after it rotates
  window.addEventListener('resize', relayout);
  window.addEventListener('orientationchange', function () { setTimeout(relayout, 300); });
  document.body.classList.add('on-shoot');
  render();
  renderConnect();
  pollState();
  setInterval(pollState, STATE_POLL_MS);
  setInterval(function () { if (connected) refreshLatest(); }, LATEST_POLL_MS);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) live.removeAttribute('src');
    else if (connected) startLive();
  });
})();
