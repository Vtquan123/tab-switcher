// Tab Switcher service worker: tracks most-recently-used (MRU) tab order and
// caches screenshots of tabs as they become visible (Chrome can only capture
// the currently visible tab of a window).

const MRU_KEY = 'mru';
const THUMB_PREFIX = 'thumb:';
const THUMB_WIDTH = 480;
const THUMB_QUALITY = 0.6;
const CAPTURE_DELAY_MS = 350;
// Chrome allows at most 2 captureVisibleTab calls per second.
const MIN_CAPTURE_INTERVAL_MS = 550;

const thumbKey = (tabId) => `${THUMB_PREFIX}${tabId}`;

// ---------- MRU tracking ----------

// Serialize read-modify-write operations on the MRU list.
let mruChain = Promise.resolve();
function updateMru(fn) {
  mruChain = mruChain
    .then(async () => {
      const { [MRU_KEY]: mru = [] } = await chrome.storage.session.get(MRU_KEY);
      const next = fn(mru);
      if (next) await chrome.storage.session.set({ [MRU_KEY]: next });
    })
    .catch((err) => console.warn('MRU update failed', err));
  return mruChain;
}

function touchTab(tabId) {
  return updateMru((mru) => (mru[0] === tabId ? null : [tabId, ...mru.filter((id) => id !== tabId)]));
}

async function seedMru() {
  const tabs = await chrome.tabs.query({});
  tabs.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
  const openIds = new Set(tabs.map((t) => t.id));
  await updateMru((mru) => {
    const known = mru.filter((id) => openIds.has(id));
    const rest = tabs.map((t) => t.id).filter((id) => !known.includes(id));
    return [...known, ...rest];
  });
}

// ---------- Thumbnail capture ----------

let captureTimer = null;
let lastCaptureAt = 0;
let captureInFlight = null;

function scheduleCapture(delay = CAPTURE_DELAY_MS) {
  clearTimeout(captureTimer);
  captureTimer = setTimeout(() => {
    captureActiveTab().catch(() => {});
  }, delay);
}

async function captureActiveTab() {
  if (captureInFlight) return captureInFlight;
  captureInFlight = doCapture().finally(() => {
    captureInFlight = null;
  });
  return captureInFlight;
}

async function waitForRateLimit() {
  const wait = lastCaptureAt + MIN_CAPTURE_INTERVAL_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCaptureAt = Date.now();
}

async function doCapture() {
  let win;
  try {
    win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
  } catch {
    return false;
  }
  if (!win || win.state === 'minimized') return false;

  const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
  if (!tab || tab.status !== 'complete') return false;

  let dataUrl;
  try {
    await waitForRateLimit();
    dataUrl = await chrome.tabs.captureVisibleTab(win.id, { format: 'jpeg', quality: 80 });
  } catch {
    // Restricted pages (chrome://, Web Store, etc.) can't be captured.
    return false;
  }

  // Make sure the user didn't switch away while we were capturing.
  const [stillActive] = await chrome.tabs.query({ active: true, windowId: win.id });
  if (!stillActive || stillActive.id !== tab.id) return false;

  await saveThumb(tab.id, await downscale(dataUrl));
  return true;
}

async function downscale(dataUrl) {
  const blob = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, THUMB_WIDTH / bitmap.width);
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const out = await canvas.convertToBlob({ type: 'image/jpeg', quality: THUMB_QUALITY });
  return blobToDataUrl(out);
}

async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return `data:${blob.type};base64,${btoa(binary)}`;
}

async function saveThumb(tabId, thumb) {
  try {
    await chrome.storage.session.set({ [thumbKey(tabId)]: thumb });
  } catch {
    // Session storage quota exceeded: drop thumbnails of least recently used tabs.
    await evictOldThumbs(tabId);
    await chrome.storage.session.set({ [thumbKey(tabId)]: thumb }).catch(() => {});
  }
}

async function evictOldThumbs(keepTabId) {
  const all = await chrome.storage.session.get(null);
  const mru = all[MRU_KEY] || [];
  const thumbIds = Object.keys(all)
    .filter((k) => k.startsWith(THUMB_PREFIX))
    .map((k) => Number(k.slice(THUMB_PREFIX.length)))
    .filter((id) => id !== keepTabId);
  const rank = (id) => {
    const i = mru.indexOf(id);
    return i === -1 ? Infinity : i;
  };
  thumbIds.sort((a, b) => rank(b) - rank(a));
  const toRemove = thumbIds.slice(0, Math.max(10, Math.ceil(thumbIds.length / 4)));
  await chrome.storage.session.remove(toRemove.map(thumbKey));
}

async function captureAllWindowsActiveTabs() {
  const wins = await chrome.windows.getAll({ windowTypes: ['normal'] });
  for (const win of wins) {
    if (win.state === 'minimized') continue;
    const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
    if (!tab) continue;
    try {
      await waitForRateLimit();
      const dataUrl = await chrome.tabs.captureVisibleTab(win.id, { format: 'jpeg', quality: 80 });
      await saveThumb(tab.id, await downscale(dataUrl));
    } catch {
      // ignore uncapturable pages
    }
  }
}

// ---------- Event wiring ----------

chrome.tabs.onActivated.addListener(({ tabId }) => {
  touchTab(tabId);
  scheduleCapture();
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  const [tab] = await chrome.tabs.query({ active: true, windowId }).catch(() => []);
  if (tab) {
    touchTab(tab.id);
    scheduleCapture();
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.active) scheduleCapture();
});

chrome.tabs.onRemoved.addListener((tabId) => {
  updateMru((mru) => mru.filter((id) => id !== tabId));
  chrome.storage.session.remove(thumbKey(tabId));
});

chrome.tabs.onReplaced.addListener(async (addedTabId, removedTabId) => {
  updateMru((mru) => mru.map((id) => (id === removedTabId ? addedTabId : id)));
  const key = thumbKey(removedTabId);
  const { [key]: thumb } = await chrome.storage.session.get(key);
  if (thumb) await chrome.storage.session.set({ [thumbKey(addedTabId)]: thumb });
  await chrome.storage.session.remove(key);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'capture-now') {
    clearTimeout(captureTimer);
    captureActiveTab()
      .then((ok) => sendResponse({ ok }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  return false;
});

// Switches to the most recently used other tab in the focused window; pressing again toggles back.
async function switchToPreviousTab() {
  const [current] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!current) return;
  const tabs = await chrome.tabs.query({ windowId: current.windowId });
  const others = tabs.filter((t) => t.id !== current.id);
  if (!others.length) return;

  await mruChain;
  const { [MRU_KEY]: mru = [] } = await chrome.storage.session.get(MRU_KEY);
  const otherIds = new Set(others.map((t) => t.id));
  let targetId = mru.find((id) => otherIds.has(id));
  if (targetId === undefined) {
    others.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
    targetId = others[0].id;
  }
  await chrome.tabs.update(targetId, { active: true });
}

chrome.commands.onCommand.addListener((command) => {
  if (command === 'switch-to-previous') switchToPreviousTab().catch(() => {});
});

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await seedMru();
  captureAllWindowsActiveTabs().catch(() => {});
  if (reason === chrome.runtime.OnInstalledReason.INSTALL) {
    // If a default shortcut couldn't be assigned (e.g. a conflict), guide the user to settings.
    const commands = await chrome.commands.getAll();
    if (commands.some((c) => !c.shortcut)) chrome.runtime.openOptionsPage();
  }
});

chrome.runtime.onStartup.addListener(() => {
  seedMru();
});
