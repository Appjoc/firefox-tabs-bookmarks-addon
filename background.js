(function () {
  "use strict";

  const {
    STORAGE_KEYS,
    DEFAULT_SETTINGS,
    normalizeSettings,
    isContainerCookieStoreId,
    normalizeCookieStoreId,
    findEntryByTabId,
    rememberTab,
    toggleRememberTab,
    forgetEntryById,
    updateTrackedTab,
    handleTabAttached,
    handleTabRemoved,
    reconcileWithOpenTabs,
    renameEntry,
    setEntryTags,
    clearClosedEntries,
    moveEntry,
    reorderEntry,
    formatContextMenuTitle
  } = TabStore;

  const MENU_TAB_ID = "tab-bookmark-toggle-tab";
  const MENU_PAGE_ID = "tab-bookmark-toggle-page";
  const MENU_GOTO_PARENT_ID = "tab-bookmark-goto-parent";
  const MENU_GOTO_ITEM_PREFIX = "tab-bookmark-goto:";
  const MAX_MENU_ITEMS = 40;

  // Serialize storage reads/writes so rapid tab events cannot race.
  let opQueue = Promise.resolve();
  function enqueue(fn) {
    const next = opQueue.then(fn, fn);
    opQueue = next.catch(() => {});
    return next;
  }

  async function loadState() {
    const data = await browser.storage.local.get({
      [STORAGE_KEYS.ENTRIES]: [],
      [STORAGE_KEYS.SETTINGS]: DEFAULT_SETTINGS
    });
    const entries = Array.isArray(data[STORAGE_KEYS.ENTRIES])
      ? data[STORAGE_KEYS.ENTRIES]
      : [];
    const settings = normalizeSettings(data[STORAGE_KEYS.SETTINGS]);
    return { entries, settings };
  }

  async function saveEntries(entries) {
    await browser.storage.local.set({ [STORAGE_KEYS.ENTRIES]: entries });
    syncContextMenus(entries);
  }

  async function saveSettings(settings) {
    const normalized = normalizeSettings(settings);
    await browser.storage.local.set({ [STORAGE_KEYS.SETTINGS]: normalized });
    return normalized;
  }

  async function getActiveTabInLastFocusedWindow() {
    const tabs = await browser.tabs.query({ active: true, lastFocusedWindow: true });
    return tabs[0] || null;
  }

  async function updateBadge(entriesOverride) {
    try {
      const entries = entriesOverride || (await loadState()).entries;
      const liveCount = entries.filter((e) => e.tabId !== null).length;
      const activeTab = await getActiveTabInLastFocusedWindow();
      const isCurrentRemembered = Boolean(
        activeTab && findEntryByTabId(entries, activeTab.id)
      );

      await browser.action.setBadgeText({
        text: liveCount > 0 ? String(liveCount) : ""
      });

      await browser.action.setBadgeBackgroundColor({
        color: isCurrentRemembered ? "#2563eb" : "#475569"
      });

      if (typeof browser.action.setBadgeTextColor === "function") {
        await browser.action.setBadgeTextColor({ color: "#ffffff" });
      }

      const titleParts = ["Tab Bookmarks"];
      if (liveCount > 0) {
        titleParts.push(`${liveCount} active`);
      }
      if (isCurrentRemembered) {
        titleParts.push("Current tab remembered");
      }
      await browser.action.setTitle({ title: titleParts.join(" — ") });
    } catch {
      // Ignore transient errors when no window is focused.
    }
  }

  let menuQueue = Promise.resolve();
  let lastMenuSignature = null;

  function getMenuSignature(entries) {
    const slice = entries.slice(0, MAX_MENU_ITEMS).map((e) => [
      e.id,
      e.tabId === null ? 0 : 1,
      e.customTitle || "",
      e.title || "",
      e.url || ""
    ]);
    return JSON.stringify(slice) + ":" + entries.length;
  }

  function createMenuItems(entries, contexts) {
    if (contexts.includes("tab")) {
      browser.contextMenus.create({
        id: MENU_TAB_ID,
        title: "Remember Tab",
        contexts: ["tab"]
      });
    }
    browser.contextMenus.create({
      id: MENU_PAGE_ID,
      title: "Remember This Tab",
      contexts: ["page"]
    });
    browser.contextMenus.create({
      id: MENU_GOTO_PARENT_ID,
      title: "Go to tab",
      contexts,
      enabled: entries.length > 0
    });

    const visibleEntries = entries.slice(0, MAX_MENU_ITEMS);
    for (const entry of visibleEntries) {
      browser.contextMenus.create({
        id: MENU_GOTO_ITEM_PREFIX + entry.id,
        parentId: MENU_GOTO_PARENT_ID,
        title: formatContextMenuTitle(entry),
        contexts
      });
    }

    if (entries.length > MAX_MENU_ITEMS) {
      browser.contextMenus.create({
        id: "tab-bookmark-goto-more",
        parentId: MENU_GOTO_PARENT_ID,
        title: `… and ${entries.length - MAX_MENU_ITEMS} more (open popup)`,
        contexts,
        enabled: false
      });
    }
  }

  function syncContextMenus(entriesOverride, force = false) {
    if (!browser.contextMenus) return Promise.resolve();
    const nextOp = menuQueue.then(async () => {
      const entries = entriesOverride || (await loadState()).entries;
      const sig = getMenuSignature(entries);
      if (!force && sig === lastMenuSignature) return;
      lastMenuSignature = sig;

      try {
        await browser.contextMenus.removeAll();
        createMenuItems(entries, ["tab", "page"]);
      } catch {
        // Fallback if "tab" context is unavailable on a given platform.
        try {
          await browser.contextMenus.removeAll();
          createMenuItems(entries, ["page"]);
        } catch {
          // Ignore
        }
      }
    });
    menuQueue = nextOp.catch(() => {});
    return nextOp;
  }

  async function reconcileAndLoad() {
    const [{ entries, settings }, openTabs] = await Promise.all([
      loadState(),
      browser.tabs.query({})
    ]);
    const reconciled = reconcileWithOpenTabs(entries, openTabs);
    if (reconciled.changed) {
      await saveEntries(reconciled.entries);
    }
    return {
      entries: reconciled.entries,
      settings,
      openTabs
    };
  }

  async function focusLiveTab(liveTab) {
    await browser.windows.update(liveTab.windowId, { focused: true });
    await browser.tabs.update(liveTab.id, { active: true });
  }

  async function focusOpenTabById(tabId) {
    if (typeof tabId !== "number") {
      return { ok: false, error: "Invalid tab." };
    }
    try {
      const liveTab = await browser.tabs.get(tabId);
      if (!liveTab) {
        return { ok: false, error: "Tab is no longer open." };
      }
      await focusLiveTab(liveTab);
      return { ok: true, action: "focused" };
    } catch {
      return { ok: false, error: "That tab was closed." };
    }
  }

  async function queryContainers() {
    if (!browser.contextualIdentities || typeof browser.contextualIdentities.query !== "function") {
      return [];
    }
    try {
      const list = await browser.contextualIdentities.query({});
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  async function resolveReopenCookieStoreId(cookieStoreId) {
    if (!isContainerCookieStoreId(cookieStoreId)) {
      return null;
    }
    if (!browser.contextualIdentities || typeof browser.contextualIdentities.get !== "function") {
      return null;
    }
    try {
      const identity = await browser.contextualIdentities.get(cookieStoreId);
      return identity ? identity.cookieStoreId : null;
    } catch {
      return null;
    }
  }

  async function focusOrReopenEntry(entryId) {
    return enqueue(async () => {
      const { entries, openTabs } = await reconcileAndLoad();
      const entry = entries.find((e) => e.id === entryId);
      if (!entry) {
        return { ok: false, error: "Tab entry no longer exists." };
      }

      if (typeof entry.tabId === "number") {
        const liveTab = openTabs.find((t) => t.id === entry.tabId);
        if (liveTab) {
          await focusLiveTab(liveTab);
          return { ok: true, action: "focused" };
        }
      }

      if (!entry.url) {
        return { ok: false, error: "No URL stored for this closed tab." };
      }

      try {
        const createProps = {
          url: entry.url,
          active: true
        };
        const targetCookieStoreId = await resolveReopenCookieStoreId(entry.cookieStoreId);
        if (targetCookieStoreId) {
          createProps.cookieStoreId = targetCookieStoreId;
        }

        const createdTab = await browser.tabs.create(createProps);
        const nextEntries = entries.map((e) =>
          e.id === entry.id
            ? {
                ...e,
                tabId: createdTab.id,
                windowId: createdTab.windowId,
                cookieStoreId: normalizeCookieStoreId(createdTab.cookieStoreId),
                title: createdTab.title || e.title
              }
            : e
        );
        await saveEntries(nextEntries);
        await browser.windows.update(createdTab.windowId, { focused: true });
        await updateBadge(nextEntries);
        return { ok: true, action: "reopened" };
      } catch (err) {
        return {
          ok: false,
          error:
            err && err.message
              ? `Cannot reopen this URL (${err.message}).`
              : "Cannot reopen this restricted browser URL."
        };
      }
    });
  }

  async function toggleTab(tab) {
    if (!tab || typeof tab.id !== "number") {
      return { entries: [], remembered: false };
    }
    return enqueue(async () => {
      const { entries } = await loadState();
      const res = toggleRememberTab(entries, tab);
      await saveEntries(res.entries);
      await updateBadge(res.entries);
      return res;
    });
  }

  // Register listeners synchronously at top level for MV3 event page reliability.

  browser.runtime.onInstalled.addListener(() => {
    enqueue(async () => {
      const { entries } = await reconcileAndLoad();
      await syncContextMenus(entries, true);
      await updateBadge(entries);
    });
  });

  browser.runtime.onStartup.addListener(() => {
    enqueue(async () => {
      const { entries } = await reconcileAndLoad();
      await syncContextMenus(entries, true);
      await updateBadge(entries);
    });
  });

  if (browser.contextMenus) {
    if (browser.contextMenus.onShown) {
      browser.contextMenus.onShown.addListener(async (info, tab) => {
        if (!tab || typeof tab.id !== "number") return;
        const { entries } = await loadState();
        const isRemembered = Boolean(findEntryByTabId(entries, tab.id));
        const menuIds = info.menuIds || [];
        let updated = false;

        if (menuIds.includes(MENU_TAB_ID)) {
          await browser.contextMenus.update(MENU_TAB_ID, {
            title: isRemembered ? "Forget Tab" : "Remember Tab"
          });
          updated = true;
        }
        if (menuIds.includes(MENU_PAGE_ID)) {
          await browser.contextMenus.update(MENU_PAGE_ID, {
            title: isRemembered ? "Forget This Tab" : "Remember This Tab"
          });
          updated = true;
        }

        if (updated && typeof browser.contextMenus.refresh === "function") {
          browser.contextMenus.refresh();
        }
      });
    }

    browser.contextMenus.onClicked.addListener(async (info, tab) => {
      if (
        typeof info.menuItemId === "string" &&
        info.menuItemId.startsWith(MENU_GOTO_ITEM_PREFIX)
      ) {
        const entryId = info.menuItemId.slice(MENU_GOTO_ITEM_PREFIX.length);
        await focusOrReopenEntry(entryId);
        return;
      }
      if (info.menuItemId !== MENU_TAB_ID && info.menuItemId !== MENU_PAGE_ID) return;
      const targetTab = tab || (await getActiveTabInLastFocusedWindow());
      await toggleTab(targetTab);
    });
  }

  if (browser.commands && browser.commands.onCommand) {
    browser.commands.onCommand.addListener(async (command) => {
      if (command === "toggle-remember-tab") {
        const activeTab = await getActiveTabInLastFocusedWindow();
        await toggleTab(activeTab);
      }
    });
  }

  browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (
      !changeInfo.title &&
      !changeInfo.url &&
      !changeInfo.favIconUrl &&
      changeInfo.status !== "complete"
    ) {
      return;
    }
    enqueue(async () => {
      const { entries } = await loadState();
      const nextEntries = updateTrackedTab(entries, tab);
      if (nextEntries !== entries) {
        await saveEntries(nextEntries);
      }
    });
  });

  browser.tabs.onAttached.addListener((tabId, attachInfo) => {
    enqueue(async () => {
      const { entries } = await loadState();
      const nextEntries = handleTabAttached(entries, tabId, attachInfo.newWindowId);
      if (nextEntries !== entries) {
        await saveEntries(nextEntries);
      }
    });
  });

  browser.tabs.onRemoved.addListener((tabId, removeInfo) => {
    enqueue(async () => {
      const { entries, settings } = await loadState();
      const nextEntries = handleTabRemoved(entries, tabId, settings, removeInfo);
      if (nextEntries !== entries) {
        await saveEntries(nextEntries);
        await updateBadge(nextEntries);
      }
    });
  });

  browser.tabs.onActivated.addListener(() => {
    updateBadge();
  });

  browser.windows.onFocusChanged.addListener((windowId) => {
    if (windowId !== browser.windows.WINDOW_ID_NONE) {
      updateBadge();
    }
  });

  browser.runtime.onMessage.addListener((message) => {
    if (!message || typeof message.type !== "string") return undefined;

    switch (message.type) {
      case "get-state":
        return enqueue(async () => {
          const [{ entries, settings, openTabs }, activeTab, currentWindow, containers] =
            await Promise.all([
              reconcileAndLoad(),
              getActiveTabInLastFocusedWindow(),
              browser.windows.getLastFocused().catch(() => null),
              queryContainers()
            ]);
          await updateBadge(entries);
          return {
            entries,
            settings,
            openTabs,
            containers,
            activeTab,
            currentWindowId: currentWindow ? currentWindow.id : null
          };
        });

      case "toggle-current":
        return (async () => {
          const activeTab = await getActiveTabInLastFocusedWindow();
          return toggleTab(activeTab);
        })();

      case "remember-tab":
        return enqueue(async () => {
          const targetTab = message.tab || (await getActiveTabInLastFocusedWindow());
          if (!targetTab) return { ok: false };
          const { entries } = await loadState();
          const res = rememberTab(entries, targetTab);
          await saveEntries(res.entries);
          await updateBadge(res.entries);
          return { ok: true, entries: res.entries, entry: res.entry };
        });

      case "forget-entry":
        return enqueue(async () => {
          const { entries } = await loadState();
          const nextEntries = forgetEntryById(entries, message.entryId);
          if (nextEntries !== entries) {
            await saveEntries(nextEntries);
            await updateBadge(nextEntries);
          }
          return { ok: true, entries: nextEntries };
        });

      case "rename-entry":
        return enqueue(async () => {
          const { entries } = await loadState();
          const nextEntries = renameEntry(entries, message.entryId, message.customTitle);
          if (nextEntries !== entries) {
            await saveEntries(nextEntries);
          }
          return { ok: true, entries: nextEntries };
        });

      case "set-entry-tags":
        return enqueue(async () => {
          const { entries } = await loadState();
          const nextEntries = setEntryTags(entries, message.entryId, message.tags);
          if (nextEntries !== entries) {
            await saveEntries(nextEntries);
          }
          return { ok: true, entries: nextEntries };
        });

      case "move-entry":
        return enqueue(async () => {
          const { entries } = await loadState();
          const nextEntries = moveEntry(entries, message.entryId, message.delta);
          if (nextEntries !== entries) {
            await saveEntries(nextEntries);
          }
          return { ok: true, entries: nextEntries };
        });

      case "reorder-entry":
        return enqueue(async () => {
          const { entries } = await loadState();
          const nextEntries = reorderEntry(entries, message.sourceId, message.targetId);
          if (nextEntries !== entries) {
            await saveEntries(nextEntries);
          }
          return { ok: true, entries: nextEntries };
        });

      case "clear-closed":
        return enqueue(async () => {
          const { entries } = await loadState();
          const nextEntries = clearClosedEntries(entries);
          if (nextEntries !== entries) {
            await saveEntries(nextEntries);
            await updateBadge(nextEntries);
          }
          return { ok: true, entries: nextEntries };
        });

      case "update-settings":
        return enqueue(async () => {
          const saved = await saveSettings(message.settings);
          return { ok: true, settings: saved };
        });

      case "focus-entry":
        return focusOrReopenEntry(message.entryId);

      case "focus-tab":
        return focusOpenTabById(message.tabId);

      default:
        return undefined;
    }
  });

  // Initial setup when event page wakes.
  syncContextMenus(null, true);
  updateBadge();
})();
