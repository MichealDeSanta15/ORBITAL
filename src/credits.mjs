/**
 * Credits page — builds the texture provenance table.
 *
 * The rows come from the same `asset-manifest.json` the build ships, so the
 * credits can never drift from the files on disk. Everything is constructed
 * with DOM nodes rather than innerHTML: the manifest carries upstream strings
 * from Wikimedia and NASA, and those must never be interpreted as markup.
 */

const tbody = document.querySelector('#texture-table tbody');

const cell = (tag, text) => {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
};

const humanName = (file) => file
  .replace(/\.(jpg|jpeg|png|webp)$/i, '')
  .replace(/[_-]+/g, ' ');

async function buildTable() {
  if (!tbody) return;

  try {
    const response = await fetch('./asset-manifest.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const manifest = await response.json();
    const credits = manifest?.credits ?? [];
    if (!credits.length) throw new Error('manifest has no credits');

    const fragment = document.createDocumentFragment();

    for (const entry of [...credits].sort((a, b) => a.file.localeCompare(b.file))) {
      const row = document.createElement('tr');

      const file = document.createElement('td');
      file.append(cell('code', entry.file));
      row.append(file);

      row.append(cell('td', entry.name ?? humanName(entry.file)));
      row.append(cell('td', entry.credit ?? '—'));

      const source = document.createElement('td');
      if (entry.source) {
        const link = cell('a', 'original ↗');
        link.href = entry.source;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        source.append(link);
      } else {
        source.textContent = '—';
      }
      row.append(source);

      fragment.append(row);
    }

    tbody.replaceChildren(fragment);
    document.documentElement.dataset.credits = String(credits.length);
  } catch (error) {
    const row = document.createElement('tr');
    const message = cell('td',
      `Could not load the asset manifest (${error.message}). `
      + 'The per-file provenance also lives in assets/textures/manifest.json.');
    message.colSpan = 4;
    row.append(message);
    tbody.replaceChildren(row);
  }
}

buildTable();
