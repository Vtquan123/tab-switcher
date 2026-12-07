// Turns Chrome's shortcut string ("Alt+W" or macOS-style "⌥W") into readable key labels.
const MAC_MODIFIERS = { '⌃': '⌃ Ctrl', '⌥': '⌥ Option', '⇧': '⇧ Shift', '⌘': '⌘ Cmd' };

function shortcutKeys(shortcut) {
  if (!shortcut) return [];
  if (shortcut.includes('+')) {
    return shortcut.split('+').map((k) => k.trim()).filter(Boolean);
  }
  const chars = [...shortcut];
  const keys = [];
  let i = 0;
  while (i < chars.length - 1 && MAC_MODIFIERS[chars[i]]) keys.push(MAC_MODIFIERS[chars[i++]]);
  keys.push(chars.slice(i).join(''));
  return keys;
}

function renderShortcut(container, shortcut) {
  container.replaceChildren();
  shortcutKeys(shortcut).forEach((key, i) => {
    if (i > 0) container.append(Object.assign(document.createElement('span'), { className: 'plus', textContent: '+' }));
    container.append(Object.assign(document.createElement('kbd'), { textContent: key }));
  });
}
