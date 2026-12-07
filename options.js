const warningEl = document.getElementById('warning');

async function render() {
  const commands = await chrome.commands.getAll();
  let missing = false;
  for (const el of document.querySelectorAll('[data-command]')) {
    const shortcut = commands.find((c) => c.name === el.dataset.command)?.shortcut || '';
    if (shortcut) renderShortcut(el, shortcut);
    else {
      el.textContent = 'Not set';
      missing = true;
    }
  }
  warningEl.hidden = !missing;
}

document.getElementById('change').addEventListener('click', () => {
  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

// Re-read the shortcut when the user returns from chrome://extensions/shortcuts.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') render();
});
window.addEventListener('focus', render);

render();
