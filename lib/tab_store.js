(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.TabStore = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const STORAGE_KEYS = {
    ENTRIES: "rememberedTabs",
    SETTINGS: "settings"
  };

  const DEFAULT_COOKIE_STORE_ID = "firefox-default";

  const DEFAULT_SETTINGS = Object.freeze({
    autoRemoveClosed: false,
    groupBy: "none" // "none" | "window" | "tag"
  });

  function normalizeSettings(raw) {
    let groupBy = "none";
    if (raw && (raw.groupBy === "none" || raw.groupBy === "window" || raw.groupBy === "tag")) {
      groupBy = raw.groupBy;
    } else if (raw && raw.groupByWindow) {
      groupBy = "window";
    }
    return {
      autoRemoveClosed: Boolean(raw && raw.autoRemoveClosed),
      groupBy
    };
  }

  function normalizeTags(rawTags) {
    const list = Array.isArray(rawTags)
      ? rawTags
      : typeof rawTags === "string"
        ? rawTags.split(",")
        : [];
    const seen = new Set();
    const result = [];
    for (const item of list) {
      if (typeof item !== "string") continue;
      const cleaned = item.trim().replace(/^#+/, "").trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(cleaned);
    }
    return result;
  }

  function isContainerCookieStoreId(cookieStoreId) {
    return (
      typeof cookieStoreId === "string" &&
      cookieStoreId.startsWith("firefox-container-")
    );
  }

  function normalizeCookieStoreId(cookieStoreId) {
    return typeof cookieStoreId === "string" && cookieStoreId
      ? cookieStoreId
      : DEFAULT_COOKIE_STORE_ID;
  }

  function generateId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return "tb_" + crypto.randomUUID();
    }
    return "tb_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 10);
  }

  function sanitizeFavicon(url) {
    if (typeof url !== "string" || !url) return "";
    if (
      url.startsWith("https://") ||
      url.startsWith("http://") ||
      url.startsWith("data:image/")
    ) {
      return url;
    }
    return "";
  }

  function createEntry(tab, now = Date.now()) {
    return {
      id: generateId(),
      tabId: typeof tab.id === "number" ? tab.id : null,
      windowId: typeof tab.windowId === "number" ? tab.windowId : null,
      cookieStoreId: normalizeCookieStoreId(tab.cookieStoreId),
      url: typeof tab.url === "string" ? tab.url : "",
      title: typeof tab.title === "string" && tab.title ? tab.title : (tab.url || "Untitled tab"),
      customTitle: "",
      tags: [],
      favIconUrl: sanitizeFavicon(tab.favIconUrl),
      createdAt: now
    };
  }

  function mergeTabMetadata(entry, tab) {
    const nextUrl = typeof tab.url === "string" && tab.url ? tab.url : entry.url;
    const nextTitle = typeof tab.title === "string" && tab.title ? tab.title : entry.title;
    const nextFavicon = sanitizeFavicon(tab.favIconUrl) || entry.favIconUrl;
    const nextTabId = typeof tab.id === "number" ? tab.id : entry.tabId;
    const nextWindowId = typeof tab.windowId === "number" ? tab.windowId : entry.windowId;
    const nextCookieStoreId =
      typeof tab.cookieStoreId === "string" && tab.cookieStoreId
        ? tab.cookieStoreId
        : normalizeCookieStoreId(entry.cookieStoreId);

    if (
      entry.tabId === nextTabId &&
      entry.windowId === nextWindowId &&
      entry.cookieStoreId === nextCookieStoreId &&
      entry.url === nextUrl &&
      entry.title === nextTitle &&
      entry.favIconUrl === nextFavicon
    ) {
      return entry;
    }

    return {
      ...entry,
      tabId: nextTabId,
      windowId: nextWindowId,
      cookieStoreId: nextCookieStoreId,
      url: nextUrl,
      title: nextTitle,
      favIconUrl: nextFavicon
    };
  }

  function cookieStoreMatches(entry, tab) {
    if (!entry.cookieStoreId) return true;
    return entry.cookieStoreId === normalizeCookieStoreId(tab.cookieStoreId);
  }

  function findEntryByTabId(entries, tabId) {
    if (typeof tabId !== "number") return null;
    return entries.find((entry) => entry.tabId === tabId) || null;
  }

  function rememberTab(entries, tab, now = Date.now()) {
    if (!tab || typeof tab.id !== "number") {
      return { entries, entry: null, added: false };
    }

    const existingByTab = entries.findIndex((e) => e.tabId === tab.id);
    if (existingByTab !== -1) {
      const updated = mergeTabMetadata(entries[existingByTab], tab);
      const nextEntries = entries.slice();
      nextEntries[existingByTab] = updated;
      return { entries: nextEntries, entry: updated, added: false };
    }

    if (typeof tab.url === "string" && tab.url) {
      const closedMatchIdx = entries.findIndex(
        (e) => e.tabId === null && e.url === tab.url && cookieStoreMatches(e, tab)
      );
      if (closedMatchIdx !== -1) {
        const relinked = mergeTabMetadata(entries[closedMatchIdx], tab);
        const nextEntries = entries.slice();
        nextEntries[closedMatchIdx] = relinked;
        return { entries: nextEntries, entry: relinked, added: true };
      }
    }

    const entry = createEntry(tab, now);
    return {
      entries: [...entries, entry],
      entry,
      added: true
    };
  }

  function toggleRememberTab(entries, tab, now = Date.now()) {
    if (!tab || typeof tab.id !== "number") {
      return { entries, remembered: false, entry: null };
    }
    const existing = findEntryByTabId(entries, tab.id);
    if (existing) {
      return {
        entries: entries.filter((e) => e.id !== existing.id),
        remembered: false,
        entry: existing
      };
    }
    const res = rememberTab(entries, tab, now);
    return {
      entries: res.entries,
      remembered: true,
      entry: res.entry
    };
  }

  function forgetEntryById(entries, entryId) {
    const next = entries.filter((e) => e.id !== entryId);
    return next.length === entries.length ? entries : next;
  }

  function updateTrackedTab(entries, tab) {
    if (!tab || typeof tab.id !== "number") return entries;
    const idx = entries.findIndex((e) => e.tabId === tab.id);
    if (idx === -1) return entries;

    const updated = mergeTabMetadata(entries[idx], tab);
    if (updated === entries[idx]) return entries;

    const next = entries.slice();
    next[idx] = updated;
    return next;
  }

  function handleTabAttached(entries, tabId, newWindowId) {
    if (typeof tabId !== "number" || typeof newWindowId !== "number") return entries;
    const idx = entries.findIndex((e) => e.tabId === tabId);
    if (idx === -1 || entries[idx].windowId === newWindowId) return entries;

    const next = entries.slice();
    next[idx] = { ...entries[idx], windowId: newWindowId };
    return next;
  }

  function handleTabRemoved(entries, tabId, settings, removeInfo) {
    if (typeof tabId !== "number") return entries;
    const idx = entries.findIndex((e) => e.tabId === tabId);
    if (idx === -1) return entries;

    const cfg = normalizeSettings(settings);
    const isWindowClosing = Boolean(removeInfo && removeInfo.isWindowClosing);

    if (cfg.autoRemoveClosed && !isWindowClosing) {
      return entries.filter((e) => e.tabId !== tabId);
    }

    const next = entries.slice();
    next[idx] = {
      ...entries[idx],
      tabId: null,
      windowId: null
    };
    return next;
  }

  function reconcileWithOpenTabs(entries, openTabs) {
    const tabsById = new Map();
    for (const tab of openTabs) {
      if (typeof tab.id === "number") {
        tabsById.set(tab.id, tab);
      }
    }

    const claimedTabIds = new Set();
    let changed = false;

    // Pass 1: keep entries whose tabId is still open
    const interim = entries.map((entry) => {
      if (typeof entry.tabId === "number" && tabsById.has(entry.tabId)) {
        const liveTab = tabsById.get(entry.tabId);
        claimedTabIds.add(liveTab.id);
        const merged = mergeTabMetadata(entry, liveTab);
        if (merged !== entry) changed = true;
        return merged;
      }
      return entry;
    });

    // Pass 2: relink unlinked/missing entries by URL + container (useful after restart/session restore)
    const nextEntries = interim.map((entry) => {
      if (typeof entry.tabId === "number" && tabsById.has(entry.tabId)) {
        return entry;
      }

      let matchedTab = null;
      if (entry.url) {
        const candidates = openTabs.filter(
          (t) => typeof t.id === "number" && !claimedTabIds.has(t.id) && t.url === entry.url
        );
        if (candidates.length > 0) {
          const sameContainer = candidates.filter((t) => cookieStoreMatches(entry, t));
          const pool = sameContainer.length > 0 ? sameContainer : (!entry.cookieStoreId ? candidates : []);
          if (pool.length > 0) {
            matchedTab = pool.find((t) => t.windowId === entry.windowId) || pool[0];
          }
        }
      }

      if (matchedTab) {
        claimedTabIds.add(matchedTab.id);
        changed = true;
        return mergeTabMetadata(entry, matchedTab);
      }

      if (entry.tabId !== null || entry.windowId !== null) {
        changed = true;
        return {
          ...entry,
          tabId: null,
          windowId: null
        };
      }

      return entry;
    });

    return { entries: nextEntries, changed };
  }

  function renameEntry(entries, entryId, customTitle) {
    const clean = typeof customTitle === "string" ? customTitle.trim() : "";
    const idx = entries.findIndex((e) => e.id === entryId);
    if (idx === -1) return entries;
    if (entries[idx].customTitle === clean) return entries;

    const next = entries.slice();
    next[idx] = { ...entries[idx], customTitle: clean };
    return next;
  }

  function setEntryTags(entries, entryId, rawTags) {
    const idx = entries.findIndex((e) => e.id === entryId);
    if (idx === -1) return entries;
    const nextTags = normalizeTags(rawTags);
    const prevTags = Array.isArray(entries[idx].tags) ? entries[idx].tags : [];
    if (
      prevTags.length === nextTags.length &&
      prevTags.every((t, i) => t === nextTags[i])
    ) {
      return entries;
    }

    const next = entries.slice();
    next[idx] = { ...entries[idx], tags: nextTags };
    return next;
  }

  function collectAllTags(entries) {
    const map = new Map();
    for (const entry of entries) {
      const tags = Array.isArray(entry.tags) ? entry.tags : [];
      for (const tag of tags) {
        const key = tag.toLowerCase();
        if (!map.has(key)) {
          map.set(key, { name: tag, count: 0 });
        }
        map.get(key).count += 1;
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
    );
  }

  function clearClosedEntries(entries) {
    const next = entries.filter((e) => e.tabId !== null);
    return next.length === entries.length ? entries : next;
  }

  function moveEntry(entries, entryId, delta) {
    const idx = entries.findIndex((e) => e.id === entryId);
    if (idx === -1) return entries;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= entries.length) return entries;

    const next = entries.slice();
    const [item] = next.splice(idx, 1);
    next.splice(targetIdx, 0, item);
    return next;
  }

  function reorderEntry(entries, sourceId, targetId) {
    if (!sourceId || !targetId || sourceId === targetId) return entries;
    const fromIdx = entries.findIndex((e) => e.id === sourceId);
    const toIdx = entries.findIndex((e) => e.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return entries;

    const next = entries.slice();
    const [item] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, item);
    return next;
  }

  function buildWindowLabels(openTabs, currentWindowId) {
    const windowIdsSet = new Set();
    const tabCounts = new Map();

    for (const tab of openTabs) {
      if (typeof tab.windowId === "number") {
        windowIdsSet.add(tab.windowId);
        tabCounts.set(tab.windowId, (tabCounts.get(tab.windowId) || 0) + 1);
      }
    }

    const sortedIds = Array.from(windowIdsSet).sort((a, b) => a - b);
    const result = new Map();

    sortedIds.forEach((winId, i) => {
      const index = i + 1;
      const isCurrent = winId === currentWindowId;
      result.set(winId, {
        index,
        isCurrent,
        label: isCurrent ? "This window" : "Window " + index,
        shortLabel: isCurrent ? "This win" : "Win " + index,
        tabCount: tabCounts.get(winId) || 0
      });
    });

    return result;
  }

  function formatDisplayUrl(url) {
    if (typeof url !== "string" || !url) return "";
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        const host = parsed.hostname.replace(/^www\./, "");
        const path = parsed.pathname === "/" ? "" : parsed.pathname;
        const full = host + path;
        return full.length > 48 ? full.slice(0, 47) + "…" : full;
      }
      return url.length > 48 ? url.slice(0, 47) + "…" : url;
    } catch {
      return url.length > 48 ? url.slice(0, 47) + "…" : url;
    }
  }

  function formatContextMenuTitle(entry, maxLen = 56) {
    if (!entry) return "Untitled tab";
    const base = entry.customTitle || entry.title || entry.url || "Untitled tab";
    const prefixed = entry.tabId === null ? `[Closed] ${base}` : base;
    const clipped =
      prefixed.length > maxLen ? prefixed.slice(0, maxLen - 1) + "…" : prefixed;
    // Firefox interprets single '&' in context menu titles as an access-key mnemonic.
    return clipped.replace(/&/g, "&&");
  }

  function tokenizeQuery(query) {
    const q = typeof query === "string" ? query.trim().toLowerCase() : "";
    return q ? q.split(/\s+/).filter(Boolean) : [];
  }

  function matchesTokens(fields, tokens) {
    if (tokens.length === 0) return true;
    const haystack = fields.filter(Boolean).join(" ").toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  }

  function getContainerName(cookieStoreId, containersById) {
    if (!containersById || !isContainerCookieStoreId(cookieStoreId)) return "";
    const container =
      typeof containersById.get === "function"
        ? containersById.get(cookieStoreId)
        : containersById[cookieStoreId];
    return container && container.name ? container.name : "";
  }

  function filterEntries(entries, query, containersById, activeTagFilter) {
    let list = entries;
    if (activeTagFilter === "__untagged__") {
      list = list.filter((e) => !Array.isArray(e.tags) || e.tags.length === 0);
    } else if (typeof activeTagFilter === "string" && activeTagFilter) {
      const target = activeTagFilter.toLowerCase();
      list = list.filter(
        (e) =>
          Array.isArray(e.tags) &&
          e.tags.some((t) => t.toLowerCase() === target)
      );
    }

    const tokens = tokenizeQuery(query);
    if (tokens.length === 0) return list;

    return list.filter((entry) => {
      const tagFields = Array.isArray(entry.tags)
        ? entry.tags.flatMap((t) => [t, "#" + t])
        : [];
      return matchesTokens(
        [
          entry.customTitle,
          entry.title,
          entry.url,
          getContainerName(entry.cookieStoreId, containersById),
          ...tagFields
        ],
        tokens
      );
    });
  }

  function filterOpenTabs(openTabs, query, excludedTabIds, containersById) {
    const tokens = tokenizeQuery(query);
    return openTabs.filter((tab) => {
      if (typeof tab.id !== "number") return false;
      if (excludedTabIds && excludedTabIds.has(tab.id)) return false;
      if (tokens.length === 0) return true;
      return matchesTokens(
        [tab.title, tab.url, getContainerName(tab.cookieStoreId, containersById)],
        tokens
      );
    });
  }

  function sortOpenTabsForDisplay(openTabs, currentWindowId, windowLabels) {
    return openTabs.slice().sort((a, b) => {
      if (a.windowId !== b.windowId) {
        if (a.windowId === currentWindowId) return -1;
        if (b.windowId === currentWindowId) return 1;
        const infoA = windowLabels && windowLabels.get(a.windowId);
        const infoB = windowLabels && windowLabels.get(b.windowId);
        return (infoA ? infoA.index : a.windowId) - (infoB ? infoB.index : b.windowId);
      }
      return (a.index || 0) - (b.index || 0);
    });
  }

  return {
    STORAGE_KEYS,
    DEFAULT_COOKIE_STORE_ID,
    DEFAULT_SETTINGS,
    normalizeSettings,
    normalizeTags,
    isContainerCookieStoreId,
    normalizeCookieStoreId,
    sanitizeFavicon,
    createEntry,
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
    collectAllTags,
    clearClosedEntries,
    moveEntry,
    reorderEntry,
    buildWindowLabels,
    formatDisplayUrl,
    formatContextMenuTitle,
    filterEntries,
    filterOpenTabs,
    sortOpenTabsForDisplay
  };
});
