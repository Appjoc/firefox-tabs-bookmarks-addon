# Tab Bookmarks (Firefox Add-on)

A lightweight Firefox extension to remember specific open tabs across multiple windows and jump straight back to them from the toolbar icon.

## Features

- **Toolbar Quick Menu**: Click the **Tab Bookmarks** toolbar icon (or press `Alt+Shift+B`) to see your remembered tabs and jump directly to any of them—even across different Firefox windows.
- **One-Click Remember / Forget & Context Submenu**:
  - Click **+ Remember** in the popup for the active tab.
  - Right-click any tab in the Firefox tab bar → **Remember Tab** / **Forget Tab**, or use **Go to tab ▸** to jump straight to any remembered tab.
  - Right-click inside any page → **Remember This Tab** / **Forget This Tab**, or **Go to tab ▸**.
  - Press `Alt+Shift+M` to toggle remembering the current tab.
- **Multi-Window Aware**:
  - Clearly labels tabs as **Current**, **This window**, or **Window 2 / 3 / …**.
  - Optional **Group tabs by window** setting in the popup.
  - Clicking a remembered tab focuses its window and activates the tab.
- **Fast Search & Existing-Tab Lookup**:
  - Start typing immediately when the popup opens to search both your **remembered tabs** and **all other open tabs** across every Firefox window.
  - Switch to the **All open tabs** view to browse, filter, jump to, or remember (`+`) any currently open tab.
  - Use `↑` / `↓` to select and `Enter` to switch straight to that tab.
- **Tags, Nicknames & Grouping**:
  - Click `#` on any remembered tab to assign tags (with quick-toggle chips for existing tags), click tag pills to filter a subset of tabs, or switch **Group tabs** in settings to **By tag** or **By window**.
  - Click `✎` on any entry to give a tab a short custom label (without changing the page itself).
  - Drag and drop rows to reorder your list in custom order mode.
- **Survives Restarts & Multi-Account Containers**:
  - Automatically refreshes titles/URLs as tabs navigate or move between windows, and relinks remembered tabs by URL and container after a Firefox session restore.
  - Remembers each tab's Firefox Multi-Account Container (`cookieStoreId`), displays a colored container badge in the list (and lets you filter by container name), and reopens closed container tabs in the same container.
  - Closed tabs stay marked as **Closed · Reopen** so clicking them reopens the tab (or enable **Auto-remove entry when tab closes** in settings).

## Installing in Firefox (Temporary Add-on)

1. Open Firefox and navigate to `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**.
3. Select the `manifest.json` file in this folder.
4. (Optional) Pin **Tab Bookmarks** to your toolbar from the Firefox Extensions button (`🧩`) for 1-click access.

## Packaging for the Firefox Add-on Store (AMO)

Run the build script to validate `manifest.json`, run the unit tests, and produce clean store-ready archives in `dist/`:

```powershell
# PowerShell
.\build.ps1

# Or directly with Python (cross-platform)
python scripts/build.py
```

This generates:
- `dist/tab-bookmarks-<version>.zip` — upload this file directly to [Firefox Add-on Developer Hub](https://addons.mozilla.org/developers/).
- `dist/tab-bookmarks-<version>.xpi` — identical archive with `.xpi` extension for local/self-distributed testing (requires signing for standard Release Firefox).

### Before Submitting to addons.mozilla.org (AMO)

1. **Unique Add-on ID**: In `manifest.json`, consider changing `browser_specific_settings.gecko.id` from `"tab-bookmarks@local.extension"` to an ID unique to you (for example `"tab-bookmarks@yourdomain.com"` or a UUID like `"{xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx}"`).
2. **No separate source upload needed**: All JavaScript, HTML, and CSS in the package is unminified, human-readable source code, so AMO can review the uploaded `.zip` directly without a separate source archive.
3. **Data collection declaration**: `manifest.json` already includes `data_collection_permissions.required: ["none"]`, matching AMO's policy for add-ons that collect no user data.

## Running Tests

```bash
node --test tests/tab_store.test.js
```
