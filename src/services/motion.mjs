/**
 * Motion system.
 *
 * One scroll listener drives everything that moves on the page: parallax,
 * scroll-linked type, pinned reveals and the chapter rail. Everything is
 * expressed as a CSS custom property so the animation stays on the compositor
 * and never causes a layout read in a scroll handler.
 *
 * Honours prefers-reduced-motion by disabling transforms entirely rather than
 * merely shortening them — a vestibular trigger is not a duration problem.
 */

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Write a 0…1 progress value and a signed −1…1 travel value to an element.
 * CSS does the rest, so this stays a property write, not a style recalculation.
 */
function setProgress(element, progress, travel) {
  element.style.setProperty('--p', progress.toFixed(4));
  if (travel !== undefined) element.style.setProperty('--travel', travel.toFixed(4));
}

/**
 * Initialise every declarative motion hook.
 *
 * Hooks (all optional attributes on any element):
 *   data-parallax="0.15"      translate by (scroll − element centre) × factor
 *   data-pin                  scale/fade the element while its section is pinned
 *   data-reveal-stagger       reveal children in sequence as they enter
 *   data-motion="eyebrow"     named effect handled below
 */
export function initMotion({ onProgress } = {}) {
  const parallax = [...document.querySelectorAll('[data-parallax]')];
  const pinned = [...document.querySelectorAll('[data-pin]')];
  const progressBars = [...document.querySelectorAll('[data-motion="progress"]')];

  if (reducedMotion()) {
    for (const element of parallax) element.style.removeProperty('transform');
    document.documentElement.classList.add('motion-reduced');
  }

  let ticking = false;
  let lastY = 0;

  const frame = () => {
    ticking = false;
    const y = scrollY;
    const height = innerHeight;

    if (!reducedMotion()) {
      for (const element of parallax) {
        const rect = element.getBoundingClientRect();
        // Only compute for things near the viewport; off-screen elements cost
        // nothing and the page has a lot of them.
        if (rect.bottom < -height || rect.top > height * 2) continue;
        const factor = Number(element.dataset.parallax) || 0.1;
        const centre = rect.top + rect.height / 2 - height / 2;
        const travel = (-centre / height) * factor;
        element.style.transform = `translate3d(0, ${travel.toFixed(2)}px, 0)`;
      }

      for (const element of pinned) {
        const rect = element.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > height) continue;
        // 0 when the element's top hits the viewport top, 1 when its bottom
        // reaches the top — i.e. how far through its own scroll it is.
        const total = Math.max(1, rect.height - height);
        const progress = Math.min(1, Math.max(0, -rect.top / total));
        setProgress(element, progress);
      }
    }

    for (const bar of progressBars) {
      const scrollable = document.documentElement.scrollHeight - height;
      setProgress(bar, scrollable > 0 ? y / scrollable : 0);
    }

    onProgress?.(y, lastY);
    lastY = y;
  };

  const request = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(frame);
  };

  addEventListener('scroll', request, { passive: true });
  addEventListener('resize', request, { passive: true });
  request();

  const media = matchMedia('(prefers-reduced-motion: reduce)');
  const onChange = () => {
    document.documentElement.classList.toggle('motion-reduced', media.matches);
    request();
  };
  media.addEventListener?.('change', onChange);

  return () => {
    removeEventListener('scroll', request);
    removeEventListener('resize', request);
    media.removeEventListener?.('change', onChange);
  };
}

/* ── magnetic cursor ──────────────────────────────────────────────────────── */

/**
 * A soft cursor that leans toward magnetic targets and swells over links.
 *
 * Skipped entirely on touch and when reduced motion is requested. It is
 * decorative, so it is `aria-hidden` and never intercepts pointer events.
 */
export function initMagneticCursor({ targets = 'a, button, [data-magnetic]' } = {}) {
  if (matchMedia('(hover: none)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return () => {};
  }

  const dot = document.createElement('div');
  dot.className = 'cursor-dot';
  dot.setAttribute('aria-hidden', 'true');
  const ring = document.createElement('div');
  ring.className = 'cursor-ring';
  ring.setAttribute('aria-hidden', 'true');
  document.body.append(dot, ring);
  document.documentElement.classList.add('has-custom-cursor');

  let pointerX = innerWidth / 2;
  let pointerY = innerHeight / 2;
  let ringX = pointerX;
  let ringY = pointerY;
  let target = null;

  const onMove = (event) => {
    pointerX = event.clientX;
    pointerY = event.clientY;
    const el = event.target.closest?.(targets);
    target = el ?? null;
    ring.classList.toggle('is-active', Boolean(el));
  };

  const onDown = () => ring.classList.add('is-down');
  const onUp = () => ring.classList.remove('is-down');

  const loop = () => {
    // The dot is exact; the ring lags with a simple spring so it trails.
    dot.style.transform = `translate3d(${pointerX}px, ${pointerY}px, 0) translate(-50%, -50%)`;

    let aimX = pointerX;
    let aimY = pointerY;
    if (target) {
      const rect = target.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      // Pull 18% toward the target's centre — enough to feel magnetic.
      aimX = pointerX + (cx - pointerX) * 0.18;
      aimY = pointerY + (cy - pointerY) * 0.18;
    }
    ringX += (aimX - ringX) * 0.18;
    ringY += (aimY - ringY) * 0.18;
    ring.style.transform = `translate3d(${ringX.toFixed(1)}px, ${ringY.toFixed(1)}px, 0) translate(-50%, -50%)`;
    raf = requestAnimationFrame(loop);
  };

  let raf = requestAnimationFrame(loop);
  addEventListener('pointermove', onMove, { passive: true });
  addEventListener('pointerdown', onDown, { passive: true });
  addEventListener('pointerup', onUp, { passive: true });

  return () => {
    cancelAnimationFrame(raf);
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerdown', onDown);
    removeEventListener('pointerup', onUp);
    dot.remove();
    ring.remove();
    document.documentElement.classList.remove('has-custom-cursor');
  };
}

/* ── scroll-linked split text ─────────────────────────────────────────────── */

/**
 * Split a headline into words for a per-word scroll reveal.
 *
 * Only text nodes are split: flattening `element.textContent` would destroy the
 * `<br>` line breaks and the italic `<em>` accents that carry the design, which
 * is exactly what happened the first time this ran (it rendered
 * "EVERYTHINGIS" with the emphasis gone).
 *
 * The wrapper keeps the original sentence in aria-label so screen readers still
 * hear one phrase rather than a word salad.
 */
export function splitForMotion(element) {
  if (!element || element.dataset.split === 'true') return;
  element.dataset.split = 'true';
  element.setAttribute('aria-label', element.textContent.replace(/\s+/g, ' ').trim());

  let index = 0;
  const splitTextNode = (node) => {
    const text = node.nodeValue;
    if (!text) return;
    const fragment = document.createDocumentFragment();
    for (const part of text.split(/(\s+)/)) {
      if (!part) continue;
      if (!part.trim()) { fragment.append(document.createTextNode(part)); continue; }
      const span = document.createElement('span');
      span.className = 'split-word';
      span.setAttribute('aria-hidden', 'true');
      span.style.setProperty('--i', String(index++));
      span.textContent = part;
      fragment.append(span);
    }
    node.replaceWith(fragment);
  };

  // Collect first: replacing nodes while iterating a live list skips siblings.
  const textNodes = [];
  const walk = (parent) => {
    for (const child of [...parent.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) textNodes.push(child);
      else if (child.nodeType === Node.ELEMENT_NODE) walk(child);
    }
  };
  walk(element);
  for (const node of textNodes) splitTextNode(node);
}

/* ── counters ─────────────────────────────────────────────────────────────── */

/**
 * Count a number up when it scrolls into view.
 *
 * Reads `data-count` (the target), `data-count-suffix` and `data-count-decimals`.
 * Values are written straight to the node, so nothing else has to know.
 */
export function initCounters() {
  const nodes = [...document.querySelectorAll('[data-count]')];
  if (!nodes.length) return;

  const reduce = reducedMotion();
  const settle = (node) => {
    const target = Number(node.dataset.count);
    const decimals = Number(node.dataset.countDecimals || 0);
    const suffix = node.dataset.countSuffix ?? '';
    if (!Number.isFinite(target)) return;
    if (reduce) { node.textContent = target.toFixed(decimals) + suffix; return; }

    const duration = 1500;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      // easeOutExpo: fast out of the gate, gentle landing.
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      node.textContent = (target * eased).toFixed(decimals) + suffix;
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      settle(entry.target);
      observer.unobserve(entry.target);
    }
  }, { threshold: 0.5 });

  for (const node of nodes) {
    // Leave the authored value visible until it animates, so no-JS and
    // pre-observer states still read correctly.
    if (node.dataset.countFrom !== 'blank') node.textContent = '0';
    observer.observe(node);
  }
}

/* ── tilt + spotlight ─────────────────────────────────────────────────────── */

/**
 * Pointer-driven tilt with a moving spotlight.
 *
 * Attached by delegation so cards built later (mission cards, live cards) get it
 * for free. Skipped on touch and under reduced motion.
 */
export function initTilt(selector = '.tilt') {
  if (matchMedia('(hover: none)').matches || reducedMotion()) return () => {};

  let current = null;
  const onMove = (event) => {
    const card = event.target.closest?.(selector);
    if (card !== current) {
      current?.style.removeProperty('--spot');
      current = card;
      current?.style.setProperty('--spot', '1');
    }
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width;
    const py = (event.clientY - rect.top) / rect.height;
    card.style.setProperty('--tilt-x', ((px - 0.5) * 7).toFixed(2));
    card.style.setProperty('--tilt-y', ((py - 0.5) * 7).toFixed(2));
    card.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    card.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    card.style.setProperty('--tilt-lift', '1');
  };

  const onLeave = () => {
    if (!current) return;
    current.style.removeProperty('--tilt-x');
    current.style.removeProperty('--tilt-y');
    current.style.removeProperty('--spot');
    current.style.removeProperty('--tilt-lift');
    current = null;
  };

  addEventListener('pointermove', onMove, { passive: true });
  addEventListener('pointerleave', onLeave);
  return () => {
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerleave', onLeave);
  };
}

/* ── scene veil ───────────────────────────────────────────────────────────── */

/**
 * Flash a veil when the active scene changes, so a chapter change reads as a
 * cut rather than as the background quietly swapping.
 */
export function initSceneVeil(getScene) {
  if (reducedMotion()) return () => {};

  const veil = document.createElement('div');
  veil.className = 'scene-veil';
  veil.setAttribute('aria-hidden', 'true');
  document.body.append(veil);

  let last = getScene();
  let timer = 0;
  const poll = setInterval(() => {
    const now = getScene();
    if (now === last) return;
    last = now;
    veil.classList.add('flash');
    clearTimeout(timer);
    timer = setTimeout(() => veil.classList.remove('flash'), 130);
  }, 120);

  return () => { clearInterval(poll); clearTimeout(timer); veil.remove(); };
}

/* ── marquee ──────────────────────────────────────────────────────────────── */

/**
 * Fill a marquee with items, duplicated once so the loop has no seam.
 * @param {HTMLElement} track
 * @param {string[]} htmlItems
 */
export function fillMarquee(track, htmlItems) {
  if (!track) return;
  const sep = '<span class="marquee-sep" aria-hidden="true">◉</span>';
  const half = htmlItems.map((html) => `<span class="marquee-item">${html}</span>`).join(sep);
  // Two identical halves and a -50% translate: the loop has no visible seam.
  track.innerHTML = half + sep + half + sep;
  track.setAttribute('aria-hidden', 'true');
}
