# Tab Switcher (Chrome extension)

Quickly switch between open Chrome tabs using visual previews.

## Features

- Popup grid with a preview of every open tab in the current window, ordered by most recently used.
- The previously used tab is preselected, so **Alt+W → Enter** jumps back to your last tab.
- Open it from the toolbar icon or with **Alt+W** (macOS: **⌥W**). You can change the shortcut.
- Press **Alt+Q** (macOS: **⌥Q**) to jump straight to the previously used tab in the current window, without opening the popup. Press it again to jump back.
- Keyboard: `← ↑ → ↓` / `Tab` to move, `Enter` / `Space` to switch, `Esc` to close. Type to filter by title or URL.
- Close tabs from the popup with the **×** button on a preview or the `Del` key (macOS `delete` works when the filter box is empty).
- Mouse: click a preview to switch. Clicking outside closes the popup.
- Tabs in a tab group are highlighted with the group's color and show the group name; typing a group name filters to its tabs.
- Supports dark mode.

## Install (unpacked)

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select this folder.
4. Pin the extension from the puzzle-piece menu if you want the toolbar icon.

## Changing the shortcut

Open the extension's settings (gear icon in the popup, or right-click the toolbar icon → **Options**) and click
**Change shortcut…**. This opens `chrome://extensions/shortcuts`, the only place Chrome lets you change extension
shortcuts. If another extension already uses Alt+W, Chrome leaves the shortcut unassigned and the settings page
opens on install so you can choose another one.

## How previews work and their limits

Chrome only lets extensions screenshot the tab that is currently **visible** in a window. The extension takes a
screenshot whenever a tab becomes visible or finishes loading, then keeps a small copy in memory
(`chrome.storage.session`). This means:

- Tabs you haven't viewed since Chrome started (or since installing the extension) show their favicon until you visit them.
- Restricted pages (`chrome://…`, Chrome Web Store, other extensions' pages) can't be captured and show their favicon instead.
- Previews are cleared when Chrome restarts.

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | Extension manifest (MV3), permissions, default shortcut |
| `background.js` | Service worker: tracks recently used order and captures previews |
| `popup.html/css/js` | Switcher UI |
| `options.html/css/js` | Settings page (shortcut) |
| `shortcut.js` | Formats the shortcut as separate keys (e.g. ⌥ Option + W) |
| `icons/` | Extension icons |
