/* nolanmillermedia.com
 *
 * Dependency-free. Without JS the page still works: every card links to a
 * plain in-page section with the project's details, and videos link out to
 * YouTube. With JS:
 *   - filter tabs (All / Lighting / Film)
 *   - project overlays with their own URL hash (#bogarts …), back button and
 *     Escape to close, focus trap, focus return, and a Copy link button
 *   - YouTube iframes only load when the poster is clicked
 *   - touch screens: images go to colour when they reach the middle of the screen
 *   - copyright year
 */
(function () {
  'use strict';

  var $  = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  /* --- Copyright year ---------------------------------------------------- */
  $$('[data-year]').forEach(function (el) { el.textContent = String(new Date().getFullYear()); });

  /* --- Filters ------------------------------------------------------------ */
  var grid = $('#grid');
  var cards = grid ? $$('.card', grid) : [];
  var allOrder = cards.slice();
  var filmOrder = cards
    .filter(function (c) { return c.hasAttribute('data-film-order'); })
    .sort(function (a, b) { return +a.dataset.filmOrder - +b.dataset.filmOrder; });

  function applyFilter(name) {
    if (!grid) return;
    $$('.filter').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.filter === name));
    });
    // Reorder the DOM (not just the visual order) so tab order matches.
    var order = name === 'film' ? filmOrder.concat(allOrder.filter(function (c) { return filmOrder.indexOf(c) < 0; })) : allOrder;
    order.forEach(function (c) {
      var tags = (c.dataset.tags || '').split(/\s+/);
      c.hidden = name !== 'all' && tags.indexOf(name) < 0;
      grid.appendChild(c);
    });
    numberCards();
  }

  // Catalogue numbers (01, 02 ...) for the visible cards, written as data-n on
  // each label. CSS counters can't do this reliably: every card is a size
  // container, and Safari scopes counters inside containers, so every card
  // read "01" on iPhone. The CSS counter stays as the no-JS fallback.
  function numberCards() {
    var n = 0;
    $$('.card', grid).forEach(function (c) {
      var label = $('.label', c);
      if (!label) return;
      if (c.hidden) { label.removeAttribute('data-n'); return; }
      n += 1;
      label.setAttribute('data-n', (n < 10 ? '0' : '') + n);
    });
  }

  // After switching filters from partway down the grid, jump back to the top of
  // the list so the first card of the new set is what you see — not whatever
  // happens to land mid-screen. Only ever scrolls up; above the grid, nothing moves.
  var filtersBar = $('.filters');
  function scrollToGridTop() {
    if (!grid) return;
    var y = grid.getBoundingClientRect().top + window.scrollY - (filtersBar ? filtersBar.offsetHeight : 0);
    if (window.scrollY <= y + 1) return;
    var smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: y, behavior: smooth ? 'smooth' : 'auto' });
  }

  if (grid) numberCards();

  $$('.filter').forEach(function (b) {
    b.addEventListener('click', function () {
      applyFilter(b.dataset.filter);
      scrollToGridTop();
    });
  });
  $$('[data-filter-link]').forEach(function (a) {
    a.addEventListener('click', function () { applyFilter(a.dataset.filterLink); });
  });

  /* --- Scroll hint: fade out once the visitor has started scrolling -------- */
  var cue = $('.scroll-cue');
  if (cue) {
    var onCueScroll = function () {
      if (window.scrollY > 60) {
        cue.classList.add('is-gone');
        window.removeEventListener('scroll', onCueScroll);
      }
    };
    window.addEventListener('scroll', onCueScroll, { passive: true });
    onCueScroll();
  }

  /* --- Colour on touch screens -------------------------------------------- */
  // Where there is no hover, an image goes to colour while it sits in the
  // middle band of the viewport.
  if (window.matchMedia('(hover: none)').matches && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { e.target.classList.toggle('is-centered', e.isIntersecting); });
    }, { rootMargin: '-35% 0px -35% 0px', threshold: 0 });
    $$('.bw').forEach(function (el) { io.observe(el); });
  }

  /* --- Overlay ------------------------------------------------------------ */
  var dialog = $('#overlay');
  var details = $('#details');
  if (!dialog || !details || typeof dialog.showModal !== 'function') return;

  var body = $('[data-overlay-body]', dialog);
  var copyBtn = $('[data-copy]', dialog);
  var copyStatus = $('[data-copy-status]', dialog);
  var closeBtn = $('[data-close]', dialog);

  var projects = {};
  $$('.project', details).forEach(function (a) { projects[a.id] = a; });

  var current = null;        // slug of the open project
  var savedPosters = [];     // [container, posterNode] pairs to restore on close

  /* View transitions: the clicked square morphs into the overlay's lead image
     and back. Skipped where unsupported or when reduced motion is set. */
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  function canMorph() { return typeof document.startViewTransition === 'function' && !reduced.matches; }
  function cardMedia(slug) {
    return $('#grid [data-open="' + slug + '"] .card-media img, #grid [data-open="' + slug + '"] .card-media .placeholder');
  }
  function leadMedia(slug) {
    var a = projects[slug];
    return a && $('.lead img, .lead .placeholder, .video-poster img, .video video', a);
  }
  function morph(fromEl, getTo, update) {
    if (!canMorph() || !fromEl || !fromEl.isConnected) { update(); return; }
    var to = null;
    fromEl.style.viewTransitionName = 'work';
    var t = document.startViewTransition(function () {
      fromEl.style.viewTransitionName = '';
      update();
      to = getTo();
      if (to) to.style.viewTransitionName = 'work';
    });
    t.finished.finally(function () { if (to) to.style.viewTransitionName = ''; });
  }

  function base() { return location.pathname + location.search; }
  function slugFromHash() { return decodeURIComponent(location.hash.replace(/^#/, '')); }

  function open(slug, push) {
    var article = projects[slug];
    if (!article) return;
    if (current === slug && dialog.open) return;
    if (current) teardown();

    current = slug;
    body.appendChild(article);
    dialog.setAttribute('aria-labelledby', article.getAttribute('aria-labelledby'));
    if (!dialog.open) dialog.showModal();
    document.body.classList.add('is-locked');
    dialog.scrollTop = 0;
    closeBtn.focus();

    if (push) history.pushState({ overlay: slug }, '', '#' + slug);
  }

  // Put the article back and reset any playing video. Does not touch history.
  function teardown() {
    savedPosters.forEach(function (p) { p[0].replaceChildren(p[1]); });
    savedPosters = [];
    if (projects[current]) $$('video', projects[current]).forEach(function (v) { v.pause(); });
    var article = projects[current];
    if (article) details.appendChild(article);
    current = null;
  }

  function closeNow() {
    if (!current) return;
    var slug = current;
    teardown();
    if (dialog.open) dialog.close();
    document.body.classList.remove('is-locked');
    resetCopy();
    // Return focus to the card (or the reel button) that matches this overlay.
    var opener = $('[data-open="' + slug + '"]');
    if (opener) opener.focus({ preventScroll: false });
  }

  // User-initiated close: step back through history so the back button and
  // the close button always agree.
  function requestClose() {
    if (history.state && history.state.overlay) {
      history.back();            // popstate → closeNow()
    } else {
      closeNow();
      history.replaceState(null, '', base());
    }
  }

  function route() {
    var slug = slugFromHash();
    if (projects[slug]) { open(slug, false); return; }
    if (!current) return;
    var was = current;
    morph(leadMedia(was), function () { return cardMedia(was); }, closeNow);
  }

  // Cards and the reel button.
  document.addEventListener('click', function (e) {
    var trigger = e.target.closest('[data-open]');
    if (!trigger || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    var slug = trigger.dataset.open;
    if (!projects[slug]) return;
    e.preventDefault();
    morph(cardMedia(slug), function () { return leadMedia(slug); }, function () { open(slug, true); });
  });

  closeBtn.addEventListener('click', requestClose);

  // Escape fires "cancel" on a modal dialog.
  dialog.addEventListener('cancel', function (e) { e.preventDefault(); requestClose(); });

  // If the browser closes the dialog some other way, keep state in sync.
  dialog.addEventListener('close', function () {
    if (!current) return;
    var hadState = history.state && history.state.overlay;
    closeNow();
    if (hadState) history.back();
    else history.replaceState(null, '', base());
  });

  // Click on the backdrop (outside the panel on desktop).
  dialog.addEventListener('click', function (e) { if (e.target === dialog) requestClose(); });

  window.addEventListener('popstate', route);

  // Focus trap. showModal() makes the page inert; this keeps Tab cycling inside.
  dialog.addEventListener('keydown', function (e) {
    if (e.key !== 'Tab') return;
    var f = $$('a[href], button:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])', dialog)
      .filter(function (el) { return el.offsetParent !== null || el === document.activeElement; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  /* --- Copy link ---------------------------------------------------------- */
  var copyTimer;
  function resetCopy() {
    clearTimeout(copyTimer);
    copyBtn.textContent = 'Copy link';
    copyStatus.textContent = '';
  }
  function copied() {
    copyBtn.textContent = 'Copied';
    copyStatus.textContent = 'Link copied';
    clearTimeout(copyTimer);
    copyTimer = setTimeout(resetCopy, 1800);
  }
  function fallbackCopy(text) {
    var t = document.createElement('textarea');
    t.value = text;
    t.setAttribute('readonly', '');
    t.style.position = 'fixed'; t.style.opacity = '0';
    dialog.appendChild(t);
    t.select();
    try { document.execCommand('copy'); copied(); } catch (err) { /* nothing to do */ }
    t.remove();
    copyBtn.focus();
  }
  copyBtn.addEventListener('click', function () {
    var url = location.origin + base() + '#' + current;
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(url).then(copied, function () { fallbackCopy(url); });
    } else {
      fallbackCopy(url);
    }
  });

  /* --- Lazy YouTube ------------------------------------------------------- */
  dialog.addEventListener('click', function (e) {
    var poster = e.target.closest('.video-poster');
    if (!poster || e.metaKey || e.ctrlKey || e.shiftKey) return;
    var box = poster.closest('.video');
    var id = box && box.dataset.yt;
    if (!id) return;
    e.preventDefault();
    var iframe = document.createElement('iframe');
    iframe.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) + '?autoplay=1&rel=0&playsinline=1';
    iframe.title = box.dataset.title || 'Video';
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    iframe.allowFullscreen = true;
    savedPosters.push([box, poster]);
    box.replaceChildren(iframe);
    iframe.focus();
  });

  /* --- Initial route ------------------------------------------------------ */
  // Loading /#bogarts opens that overlay. Rewrite history so Back closes it
  // instead of leaving the site.
  var initial = slugFromHash();
  if (projects[initial]) {
    history.replaceState(null, '', base());
    open(initial, true);
  }
})();
