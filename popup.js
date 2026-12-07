const THUMB_PREFIX = 'thumb:';
const thumbKey = (tabId) => `${THUMB_PREFIX}${tabId}`;

const gridEl = document.getElementById('grid');
const searchEl = document.getElementById('search');
const countEl = document.getElementById('count');
const emptyEl = document.getElementById('empty');

/** @type {{tab: chrome.tabs.Tab, el: HTMLElement, haystack: string}[]} */
let items = [];
/** @type {typeof items} */
let visible = [];
let selected = 0;
let currentTabId = null;

function faviconUrl(pageUrl, size) {
  const url = new URL(chrome.runtime.getURL('/_favicon/'));
  url.searchParams.set('pageUrl', pageUrl || 'about:blank');
  url.searchParams.set('size', String(size));
  return url.toString();
}

function hostOf(url) {
  try {
    const u = new URL(url);
    return u.host || u.protocol.replace(':', '') + ':';
  } catch {
    return url || '';
  }
}

function sortTabs(tabs, mru) {
  const rank = new Map(mru.map((id, i) => [id, i]));
  return tabs.sort((a, b) => {
    if (a.id === currentTabId) return -1;
    if (b.id === currentTabId) return 1;
    const ra = rank.get(a.id);
    const rb = rank.get(b.id);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0);
  });
}

function setThumb(card, tab, dataUrl) {
  const thumb = card.querySelector('.thumb');
  const existing = thumb.querySelector('img');
  if (existing) existing.remove();
  const img = document.createElement('img');
  if (dataUrl) {
    img.className = 'shot';
    img.src = dataUrl;
  } else {
    img.className = 'placeholder';
    img.src = faviconUrl(tab.url || tab.pendingUrl, 64);
  }
  img.alt = '';
  img.draggable = false;
  thumb.prepend(img);
}

function buildCard(tab, thumbData, group) {
  const card = document.createElement('div');
  card.className = 'card';
  card.setAttribute('role', 'option');
  card.title = `${tab.title || ''}\n${tab.url || ''}`;
  if (group) {
    card.classList.add('grouped', `group-${group.color}`);
    if (group.title) card.title = `[${group.title}] ${card.title}`;
  }

  const thumb = document.createElement('div');
  thumb.className = 'thumb';
  const badges = document.createElement('div');
  badges.className = 'badges';
  if (group?.title) {
    badges.append(Object.assign(document.createElement('span'), { className: 'badge group', textContent: group.title }));
  }
  if (tab.id === currentTabId) {
    badges.append(Object.assign(document.createElement('span'), { className: 'badge current', textContent: 'Current' }));
  }
  thumb.append(badges);
  const closeBtn = document.createElement('button');
  closeBtn.className = 'close';
  closeBtn.type = 'button';
  closeBtn.tabIndex = -1;
  closeBtn.title = 'Close tab (Del)';
  closeBtn.setAttribute('aria-label', 'Close tab');
  closeBtn.textContent = '×';
  thumb.append(closeBtn);
  card.append(thumb);

  const meta = document.createElement('div');
  meta.className = 'meta';
  const icon = document.createElement('img');
  icon.src = faviconUrl(tab.url || tab.pendingUrl, 32);
  icon.alt = '';
  const text = document.createElement('div');
  text.className = 'text';
  text.append(
    Object.assign(document.createElement('div'), { className: 'title', textContent: tab.title || tab.url || 'Untitled' }),
    Object.assign(document.createElement('div'), { className: 'host', textContent: hostOf(tab.url || tab.pendingUrl) })
  );
  meta.append(icon, text);
  card.append(meta);

  setThumb(card, tab, thumbData);
  return card;
}

function columns() {
  return getComputedStyle(gridEl).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
}

function select(index, { scroll = true } = {}) {
  if (!visible.length) return;
  selected = Math.max(0, Math.min(index, visible.length - 1));
  for (const item of items) {
    item.el.classList.remove('selected');
    item.el.removeAttribute('aria-selected');
  }
  const el = visible[selected].el;
  el.classList.add('selected');
  el.setAttribute('aria-selected', 'true');
  if (scroll) el.scrollIntoView({ block: 'nearest' });
}

function applyFilter({ keepSelection = false } = {}) {
  const terms = searchEl.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  visible = [];
  for (const item of items) {
    const match = terms.every((t) => item.haystack.includes(t));
    item.el.hidden = !match;
    if (match) visible.push(item);
  }
  emptyEl.hidden = visible.length > 0;
  countEl.textContent = terms.length ? `${visible.length} / ${items.length}` : `${items.length} tabs`;
  if (keepSelection) select(selected);
  // With no filter, preselect the previously used tab (like Alt+Tab).
  else select(terms.length || visible.length < 2 ? 0 : 1);
}

async function activate(tab) {
  try {
    await chrome.tabs.update(tab.id, { active: true });
  } finally {
    window.close();
  }
}

function closeItem(item) {
  if (!item) return;
  chrome.tabs.remove(item.tab.id).catch(() => {});
  item.el.remove();
  items = items.filter((it) => it !== item);
  // Keep the selection at the same position so repeated Del closes tabs one after another.
  applyFilter({ keepSelection: true });
}

function onKeyDown(e) {
  if (e.isComposing) return;
  const cols = columns();
  switch (e.key) {
    case 'Escape':
      e.preventDefault();
      window.close();
      return;
    case 'ArrowRight':
      e.preventDefault();
      select(selected + 1);
      return;
    case 'ArrowLeft':
      e.preventDefault();
      select(selected - 1);
      return;
    case 'ArrowDown': {
      e.preventDefault();
      const lastRow = Math.floor((visible.length - 1) / cols);
      if (Math.floor(selected / cols) < lastRow) select(selected + cols);
      return;
    }
    case 'ArrowUp':
      e.preventDefault();
      if (selected - cols >= 0) select(selected - cols);
      return;
    case 'Tab':
      e.preventDefault();
      select((selected + (e.shiftKey ? -1 : 1) + visible.length) % visible.length);
      return;
    case 'Enter':
      e.preventDefault();
      if (visible[selected]) activate(visible[selected].tab);
      return;
    case ' ':
      // Space switches tabs unless the user is typing a multi-word filter.
      if (!searchEl.value) {
        e.preventDefault();
        if (visible[selected]) activate(visible[selected].tab);
      }
      return;
    case 'Delete': {
      // Let Delete edit the filter text unless the caret is at the end with nothing selected.
      const { value, selectionStart, selectionEnd } = searchEl;
      if (value && (selectionStart !== selectionEnd || selectionStart < value.length)) return;
      e.preventDefault();
      closeItem(visible[selected]);
      return;
    }
    case 'Backspace':
      // On macOS the "delete" key sends Backspace; only close tabs when not editing the filter.
      if (!searchEl.value) {
        e.preventDefault();
        closeItem(visible[selected]);
      }
      return;
    default:
      if (document.activeElement !== searchEl && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        searchEl.focus();
      }
  }
}

function wireMouse() {
  let lastPoint = null;
  gridEl.addEventListener('mousemove', (e) => {
    // Ignore the synthetic "move" when the popup opens under a stationary cursor.
    const point = `${e.screenX},${e.screenY}`;
    if (lastPoint === null) {
      lastPoint = point;
      return;
    }
    if (point === lastPoint) return;
    lastPoint = point;
    const card = e.target.closest('.card');
    const idx = visible.findIndex((item) => item.el === card);
    if (idx !== -1 && idx !== selected) select(idx, { scroll: false });
  });
  gridEl.addEventListener('click', (e) => {
    const card = e.target.closest('.card');
    const item = visible.find((it) => it.el === card);
    if (!item) return;
    if (e.target.closest('.close')) {
      closeItem(item);
      searchEl.focus();
    } else {
      activate(item.tab);
    }
  });
}

function watchThumbnails() {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'session') return;
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (!key.startsWith(THUMB_PREFIX) || !newValue) continue;
      const id = Number(key.slice(THUMB_PREFIX.length));
      const item = items.find((it) => it.tab.id === id);
      if (item) setThumb(item.el, item.tab, newValue);
    }
  });
}

async function showShortcutHint() {
  const commands = await chrome.commands.getAll();
  const action = commands.find((c) => c.name === '_execute_action');
  const hint = document.getElementById('shortcut-hint');
  if (action?.shortcut) {
    const keys = document.createElement('span');
    keys.className = 'shortcut-keys';
    renderShortcut(keys, action.shortcut);
    hint.replaceChildren('Open: ', keys);
  } else {
    hint.textContent = 'No shortcut set — see settings';
  }
}

async function init() {
  document.addEventListener('keydown', onKeyDown);
  searchEl.addEventListener('input', applyFilter);
  document.getElementById('settings').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
    window.close();
  });
  wireMouse();
  watchThumbnails();
  showShortcutHint();

  const [[current], tabs, { mru = [] }] = await Promise.all([
    chrome.tabs.query({ active: true, currentWindow: true }),
    chrome.tabs.query({ currentWindow: true }),
    chrome.storage.session.get('mru'),
  ]);
  currentTabId = current?.id ?? null;

  const groups = new Map();
  if (current && chrome.tabGroups) {
    const list = await chrome.tabGroups.query({ windowId: current.windowId }).catch(() => []);
    for (const g of list) groups.set(g.id, g);
  }

  const sorted = sortTabs(tabs, mru);
  const thumbs = await chrome.storage.session.get(sorted.map((t) => thumbKey(t.id)));

  const frag = document.createDocumentFragment();
  items = sorted.map((tab) => {
    const group = groups.get(tab.groupId);
    const el = buildCard(tab, thumbs[thumbKey(tab.id)], group);
    frag.append(el);
    return { tab, el, haystack: `${tab.title || ''} ${tab.url || ''} ${group?.title || ''}`.toLowerCase() };
  });
  gridEl.append(frag);
  applyFilter();
  searchEl.focus();

  // Refresh the current tab's preview so it reflects its latest state.
  chrome.runtime.sendMessage({ type: 'capture-now' }).catch(() => {});
}

init();
