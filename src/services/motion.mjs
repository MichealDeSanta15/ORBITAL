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
