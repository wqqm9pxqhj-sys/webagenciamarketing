/*
 * Gestor de consentimiento de cookies — AXIONA Systems.
 * Vanilla JS, sin dependencias. No carga nada por sí mismo: solo activa
 * scripts marcados como type="text/plain" data-categoria="..." una vez
 * hay consentimiento explícito para esa categoría.
 */
(function () {
  'use strict';

  var COOKIE_NAME = 'axiona_consent';
  var CONSENT_VERSION = '1.0';
  var MAX_AGE_DAYS = 730; // 24 meses

  // ---------- cookie helpers ----------
  function setCookie(name, value, days) {
    var expires = new Date();
    expires.setTime(expires.getTime() + days * 24 * 60 * 60 * 1000);
    var secure = location.protocol === 'https:' ? ';Secure' : '';
    document.cookie = name + '=' + encodeURIComponent(value) + ';expires=' + expires.toUTCString() + ';path=/;SameSite=Lax' + secure;
  }
  function getCookie(name) {
    var m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : null;
  }

  function readConsent() {
    var raw = getCookie(COOKIE_NAME);
    if (!raw) return null;
    try {
      var data = JSON.parse(raw);
      if (data.version !== CONSENT_VERSION) return null;
      return data;
    } catch (e) {
      return null;
    }
  }

  function writeConsent(categories) {
    var data = {
      necesarias: true,
      analiticas: !!categories.analiticas,
      marketing: !!categories.marketing,
      fecha: new Date().toISOString(),
      version: CONSENT_VERSION
    };
    setCookie(COOKIE_NAME, JSON.stringify(data), MAX_AGE_DAYS);
    return data;
  }

  // Activa los scripts de terceros correspondientes a las categorías consentidas.
  // Los scripts bloqueados deben marcarse en el HTML como:
  //   <script type="text/plain" data-categoria="analiticas" data-src="...">...</script>
  // Mientras no haya consentimiento para esa categoría, el navegador nunca
  // los ejecuta (type="text/plain" no es un tipo ejecutable).
  function activateScripts(consent) {
    var scripts = document.querySelectorAll('script[type="text/plain"][data-categoria]');
    for (var i = 0; i < scripts.length; i++) {
      var old = scripts[i];
      var cat = old.getAttribute('data-categoria');
      if (cat === 'necesarias' || consent[cat]) {
        var fresh = document.createElement('script');
        for (var j = 0; j < old.attributes.length; j++) {
          var attr = old.attributes[j];
          if (attr.name !== 'type') fresh.setAttribute(attr.name, attr.value);
        }
        fresh.type = 'text/javascript';
        if (old.getAttribute('data-src')) fresh.src = old.getAttribute('data-src');
        fresh.text = old.text;
        old.parentNode.replaceChild(fresh, old);
      }
    }
  }

  // ---------- UI ----------
  // Una sola tarjeta: el aviso, con las preferencias desplegables dentro.
  // En las páginas legales no bloquea la lectura; en el resto sale centrada.
  // Con ?cookies en la dirección se muestra siempre, para poder revisarla.
  var LEGAL = /^\/(aviso-legal|politica-)/.test(location.pathname);
  var FORCE = /[?&]cookies(=|&|$)/.test(location.search);
  var quiet = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var veil, card, closeBtn, mainBtn, inA, inM, toast;
  var returnFocusEl = null, fromFooter = false, blocking = false, outTimer, toastTimer;

  function el(html) {
    var t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function buildUI() {
    veil = el(
      '<div class="ck-veil" hidden>' +
        '<div class="ck" role="dialog" aria-labelledby="ckTitle" aria-describedby="ckText" tabindex="-1">' +
          '<button type="button" class="ck-x cookie-modal-close" data-action="close" aria-label="Cerrar sin cambiar nada" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>' +
          '<svg class="ck-ico" viewBox="0 0 76 76" aria-hidden="true">' +
            '<defs><linearGradient id="ckG" x1="0" y1="0" x2=".7" y2="1"><stop stop-color="#a9c6ff"/><stop offset="1" stop-color="#5f90ee"/></linearGradient>' +
            '<mask id="ckM"><rect width="76" height="76" fill="#fff"/><circle cx="62" cy="13" r="13" fill="#000"/><circle cx="69" cy="30" r="8" fill="#000"/></mask></defs>' +
            '<g class="ck-gal"><g mask="url(#ckM)"><circle cx="36" cy="42" r="31" fill="#2f63c9"/><circle cx="36" cy="38" r="31" fill="url(#ckG)"/><path d="M11 32a26 26 0 0 1 21-19" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="3" stroke-linecap="round"/></g>' +
            '<circle class="ck-chip" style="--i:0" cx="27" cy="29" r="4.500" fill="#0d1b33"/><circle class="ck-chip" style="--i:1" cx="45" cy="36" r="5" fill="#1d57c9"/><circle class="ck-chip" style="--i:2" cx="22" cy="46" r="4" fill="#1d57c9"/><circle class="ck-chip" style="--i:3" cx="37" cy="54" r="4.500" fill="#0d1b33"/><circle class="ck-chip" style="--i:4" cx="55" cy="49" r="3.200" fill="#0d1b33"/></g>' +
            '<circle class="ck-miga" cx="64" cy="14" r="3.500" fill="#7ca6f5"/><circle class="ck-miga" cx="72" cy="24" r="2.200" fill="#a9c6ff"/>' +
          '</svg>' +
          '<h2 id="ckTitle">Tú decides las cookies</h2>' +
          '<p id="ckText">Hoy usamos una sola: la que recuerda lo que elijas aquí. Si más adelante medimos visitas o campañas, será solo con tu permiso. <a href="/politica-cookies">Política de cookies</a></p>' +
          '<div class="ck-mas" id="ckMas"><div>' +
            '<div class="ck-cat"><b>Necesarias</b><small>Guardan tu elección para no preguntarte en cada visita.</small><i>Siempre activas</i></div>' +
            '<label class="ck-cat"><b>Analíticas</b><small>Medirían cómo se usa la web. Hoy no hay ninguna.</small><input type="checkbox" role="switch" data-cat="analiticas"></label>' +
            '<label class="ck-cat"><b>Marketing</b><small>Medirían campañas o mostrarían publicidad. Hoy no hay ninguna.</small><input type="checkbox" role="switch" data-cat="marketing"></label>' +
          '</div></div>' +
          '<div class="ck-btns">' +
            '<button type="button" class="btn-cookie btn-cookie-reject" data-action="reject">Rechazar todas</button>' +
            '<button type="button" class="btn-cookie btn-cookie-accept" data-action="accept">Aceptar todas</button>' +
            '<button type="button" class="btn-cookie btn-cookie-config" data-action="configure" aria-expanded="false" aria-controls="ckMas">Configurar</button>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
    toast = el('<div class="ck-toast" role="status" hidden></div>');
    // Al principio del documento, para que el teclado llegue antes al aviso.
    document.body.insertBefore(veil, document.body.firstChild);
    document.body.appendChild(toast);
    card = veil.querySelector('.ck');
    closeBtn = veil.querySelector('.ck-x');
    mainBtn = veil.querySelector('.btn-cookie-config');
    inA = veil.querySelector('[data-cat="analiticas"]');
    inM = veil.querySelector('[data-cat="marketing"]');
    veil.addEventListener('click', onAction);
    veil.addEventListener('keydown', function (e) {
      // Escape solo cierra si se abrió desde el pie: el aviso inicial pide una decisión.
      if (e.key === 'Escape' && fromFooter) { e.preventDefault(); close(); }
    });
  }

  function setExpanded(open) {
    card.classList.toggle('abierto', open);
    mainBtn.setAttribute('data-action', open ? 'save' : 'configure');
    mainBtn.textContent = open ? 'Guardar selección' : 'Configurar';
    if (open) mainBtn.removeAttribute('aria-expanded'); else mainBtn.setAttribute('aria-expanded', 'false');
  }

  // Con el aviso centrado, el resto de la página queda inactivo hasta decidir.
  function setBlocking(on) {
    blocking = on;
    document.documentElement.classList.toggle('ck-lock', on);
    var kids = document.body.children;
    for (var i = 0; i < kids.length; i++) {
      if (kids[i] !== veil && kids[i] !== toast) kids[i].inert = on;
    }
  }

  function open(footer) {
    var consent = readConsent();
    clearTimeout(outTimer);
    fromFooter = footer;
    returnFocusEl = footer ? document.activeElement : null;
    inA.checked = !!(consent && consent.analiticas);
    inM.checked = !!(consent && consent.marketing);
    setExpanded(footer);
    closeBtn.hidden = !footer;
    toast.hidden = true;
    var free = LEGAL && !footer;
    veil.classList.remove('fuera');
    veil.classList.toggle('libre', free);
    if (free) card.removeAttribute('aria-modal'); else card.setAttribute('aria-modal', 'true');
    veil.hidden = false;
    setBlocking(!free);
    if (!free) card.focus({ preventScroll: true });
  }

  function close() {
    if (blocking) setBlocking(false);
    veil.classList.add('fuera');
    outTimer = setTimeout(function () { veil.hidden = true; }, quiet ? 0 : 280);
    if (returnFocusEl && document.body.contains(returnFocusEl)) returnFocusEl.focus({ preventScroll: true });
    else if (veil.contains(document.activeElement)) document.activeElement.blur();
  }

  function confirmChoice(text) {
    clearTimeout(toastTimer);
    toast.classList.remove('fuera');
    toast.hidden = false;
    toast.innerHTML = '<svg viewBox="0 0 28 28" fill="none" aria-hidden="true"><circle cx="14" cy="14" r="14" fill="#1d57c9"/><path d="m8.500 14.500 3.800 3.800 7.200-8" stroke="#fff" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"/></svg><span></span>';
    toast.lastChild.textContent = text;
    toastTimer = setTimeout(function () {
      toast.classList.add('fuera');
      toastTimer = setTimeout(function () { toast.hidden = true; }, quiet ? 0 : 300);
    }, 4000);
  }

  function decide(a, m, text) {
    var consent = writeConsent({ analiticas: a, marketing: m });
    close();
    activateScripts(consent);
    confirmChoice(text + ' Puedes cambiarlo en el pie de la página.');
  }

  function onAction(e) {
    var btn = e.target.closest('[data-action]');
    if (!btn || veil.classList.contains('fuera')) return;
    var action = btn.getAttribute('data-action');
    if (action === 'accept') decide(true, true, 'Cookies aceptadas.');
    else if (action === 'reject') decide(false, false, 'Cookies rechazadas.');
    else if (action === 'save') decide(inA.checked, inM.checked, 'Selección guardada.');
    else if (action === 'configure') { setExpanded(true); inA.focus({ preventScroll: true }); }
    else if (action === 'close') close();
  }

  function init() {
    buildUI();
    var links = document.querySelectorAll('[data-cookie-settings]');
    for (var i = 0; i < links.length; i++) {
      links[i].addEventListener('click', function (e) { e.preventDefault(); open(true); });
    }
    var consent = readConsent();
    if (consent) activateScripts(consent);
    if (!consent || FORCE) setTimeout(function () { if (veil.hidden) open(false); }, 600);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
