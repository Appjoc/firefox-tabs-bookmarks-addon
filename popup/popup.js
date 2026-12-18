(function () {
  "use strict";

  const FALLBACK_FAVICON =
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">' +
        '<rect x="2" y="2" width="12" height="12" rx="3" fill="#cbd5e1"/>' +
        '<path d="M5 6h6M5 9h4" stroke="#475569" stroke-width="1.5" stroke-linecap="round"/>' +
        "</svg>"
    );

  const state = {
    entries: [],
    settings: { ...TabStore.DEFAULT_SETTINGS },
    openTabs: [],
    openTabsById: new Map(),
    containersById: new Map(),
    windowLabels: new Map(),
    activeTab: null,
    currentWindowId: null,
    viewMode: "remembered", // "remembered" | "all"
    query: "",
    activeTagFilter: null, // null | "__untagged__" | string
    selectedKey: null,
    editingEntryId: null,
    tagEditingEntryId: null,
    visibleItems: [],
    dragSourceId: null
  };

  const els = {
    summaryPill: document.getElementById("summaryPill"),
    settingsToggleBtn: document.getElementById("settingsToggleBtn"),
    settingsPanel: document.getElementById("settingsPanel"),
    optGroupBy: document.getElementById("optGroupBy"),
    optAutoRemoveClosed: document.getElementById("optAutoRemoveClosed"),
    clearClosedBtn: document.getElementById("clearClosedBtn"),
    currentTabFavicon: document.getElementById("currentTabFavicon"),
    currentTabTitle: document.getElementById("currentTabTitle"),
    currentTabSubtitle: document.getElementById("currentTabSubtitle"),
    toggleCurrentBtn: document.getElementById("toggleCurrentBtn"),
    searchInput: document.getElementById("searchInput"),
    clearSearchBtn: document.getElementById("clearSearchBtn"),
    modeRememberedBtn: document.getElementById("modeRememberedBtn"),
    modeAllTabsBtn: document.getElementById("modeAllTabsBtn"),
    tagFilterBar: document.getElementById("tagFilterBar"),
    noticeBanner: document.getElementById("noticeBanner"),
    tabListContainer: document.getElementById("tabListContainer")
  };

  function showNotice(message) {
    if (!message) {
      els.noticeBanner.hidden = true;
      els.noticeBanner.textContent = "";
      return;
    }
    els.noticeBanner.textContent = message;
    els.noticeBanner.hidden = false;
  }

  function applyFavicon(imgEl, rawUrl) {
    const safeUrl = TabStore.sanitizeFavicon(rawUrl);
    imgEl.src = safeUrl || FALLBACK_FAVICON;
    imgEl.onerror = function () {
      imgEl.onerror = null;
      imgEl.src = FALLBACK_FAVICON;
    };
  }

  async function refreshState() {
    const [bgState, currentWin, activeTabs] = await Promise.all([
      browser.runtime.sendMessage({ type: "get-state" }),
      browser.windows.getCurrent().catch(() => null),
      browser.tabs.query({ active: true, currentWindow: true }).catch(() => [])
    ]);

    state.entries = Array.isArray(bgState.entries) ? bgState.entries : [];
    state.settings = TabStore.normalizeSettings(bgState.settings);
    state.openTabs = Array.isArray(bgState.openTabs) ? bgState.openTabs : [];
    state.currentWindowId = currentWin ? currentWin.id : bgState.currentWindowId;
    state.activeTab = activeTabs[0] || bgState.activeTab || null;

    state.openTabsById = new Map();
    for (const tab of state.openTabs) {
      if (typeof tab.id === "number") {
        state.openTabsById.set(tab.id, tab);
      }
    }

    state.containersById = new Map();
    if (Array.isArray(bgState.containers)) {
      for (const container of bgState.containers) {
        if (container && container.cookieStoreId) {
          state.containersById.set(container.cookieStoreId, container);
        }
      }
    }

    state.windowLabels = TabStore.buildWindowLabels(
      state.openTabs,
      state.currentWindowId
    );

    render();
  }

  function renderHeaderAndSettings() {
    const liveEntries = state.entries.filter((e) => e.tabId !== null);
    const closedCount = state.entries.length - liveEntries.length;
    const windowIds = new Set(
      liveEntries.map((e) => e.windowId).filter((id) => typeof id === "number")
    );

    if (state.entries.length === 0) {
      els.summaryPill.textContent = "0 remembered";
    } else if (liveEntries.length === 0) {
      els.summaryPill.textContent = `${closedCount} closed`;
    } else {
      const tabWord = liveEntries.length === 1 ? "tab" : "tabs";
      const winCount = windowIds.size;
      const winWord = winCount === 1 ? "win" : "wins";
      els.summaryPill.textContent =
        winCount > 1
          ? `${liveEntries.length} ${tabWord} · ${winCount} ${winWord}`
          : `${liveEntries.length} ${tabWord}`;
    }

    els.modeRememberedBtn.textContent = `Remembered (${state.entries.length})`;
    els.modeAllTabsBtn.textContent = `All open tabs (${state.openTabs.length})`;

    const isRememberedMode = state.viewMode === "remembered";
    els.modeRememberedBtn.classList.toggle("is-active", isRememberedMode);
    els.modeRememberedBtn.setAttribute("aria-selected", String(isRememberedMode));
    els.modeAllTabsBtn.classList.toggle("is-active", !isRememberedMode);
    els.modeAllTabsBtn.setAttribute("aria-selected", String(!isRememberedMode));

    els.searchInput.placeholder = isRememberedMode
      ? "Search remembered & open tabs…"
      : "Search all open tabs…";

    els.optGroupBy.value = state.settings.groupBy;
    els.optAutoRemoveClosed.checked = state.settings.autoRemoveClosed;
    els.clearClosedBtn.textContent = `Clear closed tabs (${closedCount})`;
    els.clearClosedBtn.disabled = closedCount === 0;
  }

  function renderTagFilterBar() {
    const allTags = TabStore.collectAllTags(state.entries);
    if (state.viewMode !== "remembered" || allTags.length === 0) {
      if (state.viewMode === "remembered" && allTags.length === 0) {
        state.activeTagFilter = null;
      }
      els.tagFilterBar.hidden = true;
      els.tagFilterBar.textContent = "";
      return;
    }

    if (
      state.activeTagFilter &&
      state.activeTagFilter !== "__untagged__" &&
      !allTags.some((t) => t.name.toLowerCase() === state.activeTagFilter.toLowerCase())
    ) {
      state.activeTagFilter = null;
    }

    const untaggedCount = state.entries.filter(
      (e) => !Array.isArray(e.tags) || e.tags.length === 0
    ).length;

    els.tagFilterBar.hidden = false;
    els.tagFilterBar.textContent = "";

    const makePill = (label, filterValue) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tag-pill";
      const isActive =
        filterValue === null
          ? state.activeTagFilter === null
          : state.activeTagFilter !== null &&
            state.activeTagFilter.toLowerCase() === filterValue.toLowerCase();
      if (isActive) btn.classList.add("is-active");
      btn.textContent = label;
      btn.addEventListener("click", () => {
        state.activeTagFilter = isActive && filterValue !== null ? null : filterValue;
        render();
        els.searchInput.focus();
      });
      return btn;
    };

    els.tagFilterBar.appendChild(makePill(`All (${state.entries.length})`, null));
    for (const t of allTags) {
      els.tagFilterBar.appendChild(makePill(`#${t.name} (${t.count})`, t.name));
    }
    if (untaggedCount > 0) {
      els.tagFilterBar.appendChild(makePill(`Untagged (${untaggedCount})`, "__untagged__"));
    }
  }

  function renderCurrentTabBar() {
    const tab = state.activeTab;
    if (!tab) {
      els.currentTabTitle.textContent = "No active tab";
      els.currentTabSubtitle.textContent = "";
      applyFavicon(els.currentTabFavicon, "");
      els.toggleCurrentBtn.disabled = true;
      return;
    }

    els.toggleCurrentBtn.disabled = false;
    applyFavicon(els.currentTabFavicon, tab.favIconUrl);
    els.currentTabTitle.textContent = tab.title || tab.url || "Untitled tab";

    const container = getContainerInfo(tab.cookieStoreId);
    const containerSuffix = container ? ` · ${container.name}` : "";
    const existing = TabStore.findEntryByTabId(state.entries, tab.id);
    if (existing) {
      els.currentTabSubtitle.textContent = existing.customTitle
        ? `Remembered as "${existing.customTitle}"${containerSuffix}`
        : `Already remembered${containerSuffix}`;
      els.toggleCurrentBtn.textContent = "Forget tab";
      els.toggleCurrentBtn.classList.add("is-remembered");
    } else {
      const displayUrl = TabStore.formatDisplayUrl(tab.url) || "Current active tab";
      els.currentTabSubtitle.textContent = `${displayUrl}${containerSuffix}`;
      els.toggleCurrentBtn.textContent = "+ Remember";
      els.toggleCurrentBtn.classList.remove("is-remembered");
    }
  }

  function getContainerInfo(cookieStoreId) {
    if (!TabStore.isContainerCookieStoreId(cookieStoreId)) {
      return null;
    }
    const found = state.containersById.get(cookieStoreId);
    if (found) {
      return {
        name: found.name || "Container",
        colorCode: found.colorCode || ""
      };
    }
    return {
      name: "Container",
      colorCode: ""
    };
  }

  function getBadgeInfo(isLive, isCurrentTab, windowId) {
    if (!isLive) {
      return { cls: "badge-closed", text: "Closed · Reopen" };
    }
    if (isCurrentTab) {
      return { cls: "badge-current", text: "Current" };
    }
    const winInfo =
      typeof windowId === "number" ? state.windowLabels.get(windowId) : null;
    if (winInfo && winInfo.isCurrent) {
      return { cls: "badge-this-window", text: "This window" };
    }
    if (winInfo) {
      return { cls: "badge-other-window", text: winInfo.label };
    }
    return { cls: "badge-other-window", text: "Open" };
  }

  function createBaseRow({
    rowKey,
    faviconUrl,
    titleContent,
    badge,
    containerInfo,
    tags,
    isClosed,
    isCurrentTab,
    isAudible,
    url,
    actionButtons,
    onClick
  }) {
    const row = document.createElement("div");
    row.className = "tab-row";
    row.setAttribute("role", "option");
    row.dataset.rowKey = rowKey;

    if (isClosed) row.classList.add("is-closed");
    if (isCurrentTab) row.classList.add("is-current");
    if (state.selectedKey === rowKey) {
      row.classList.add("is-selected");
      row.setAttribute("aria-selected", "true");
    } else {
      row.setAttribute("aria-selected", "false");
    }

    const favicon = document.createElement("img");
    favicon.className = "favicon";
    favicon.width = 16;
    favicon.height = 16;
    favicon.alt = "";
    applyFavicon(favicon, faviconUrl);

    const main = document.createElement("div");
    main.className = "tab-main";

    const titleLine = document.createElement("div");
    titleLine.className = "tab-title-line";
    titleLine.appendChild(titleContent);

    const meta = document.createElement("div");
    meta.className = "tab-meta";

    const badgeEl = document.createElement("span");
    badgeEl.className = `badge ${badge.cls}`;
    badgeEl.textContent = badge.text;
    meta.appendChild(badgeEl);

    if (containerInfo) {
      const containerEl = document.createElement("span");
      containerEl.className = "badge badge-container";
      containerEl.title = `Container: ${containerInfo.name}`;

      const dotEl = document.createElement("span");
      dotEl.className = "container-dot";
      if (containerInfo.colorCode) {
        dotEl.style.backgroundColor = containerInfo.colorCode;
      }

      const nameEl = document.createElement("span");
      nameEl.className = "container-label";
      nameEl.textContent = containerInfo.name;

      containerEl.appendChild(dotEl);
      containerEl.appendChild(nameEl);
      meta.appendChild(containerEl);
    }

    if (Array.isArray(tags) && tags.length > 0) {
      for (const tag of tags) {
        const tagBtn = document.createElement("button");
        tagBtn.type = "button";
        tagBtn.className = "badge badge-tag";
        tagBtn.title = `Filter by #${tag}`;
        tagBtn.textContent = `#${tag}`;
        tagBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          state.activeTagFilter =
            state.activeTagFilter &&
            state.activeTagFilter.toLowerCase() === tag.toLowerCase()
              ? null
              : tag;
          render();
        });
        meta.appendChild(tagBtn);
      }
    }

    if (isAudible) {
      const audio = document.createElement("span");
      audio.className = "badge-audio";
      audio.textContent = "🔊";
      audio.title = "Playing audio";
      meta.appendChild(audio);
    }

    const urlSpan = document.createElement("span");
    urlSpan.className = "tab-url";
    urlSpan.textContent = TabStore.formatDisplayUrl(url);
    meta.appendChild(urlSpan);

    main.appendChild(titleLine);
    main.appendChild(meta);

    const actions = document.createElement("div");
    actions.className = "row-actions";
    for (const btn of actionButtons) {
      actions.appendChild(btn);
    }

    row.appendChild(favicon);
    row.appendChild(main);
    row.appendChild(actions);
    row.addEventListener("click", onClick);

    return row;
  }

  function createEntryRow(entry, canDrag, rowKeyOverride) {
    const liveTab =
      typeof entry.tabId === "number" ? state.openTabsById.get(entry.tabId) : null;
    const isLive = Boolean(liveTab);
    const isCurrentTab = Boolean(
      isLive && state.activeTab && liveTab.id === state.activeTab.id
    );
    const title =
      entry.customTitle || (liveTab && liveTab.title) || entry.title || entry.url;
    const originalTitle = (liveTab && liveTab.title) || entry.title || "";
    const url = (liveTab && liveTab.url) || entry.url || "";
    const favIconUrl = (liveTab && liveTab.favIconUrl) || entry.favIconUrl || "";
    const rowKey = rowKeyOverride || `entry:${entry.id}`;

    let titleContent;
    if (state.editingEntryId === entry.id) {
      const input = document.createElement("input");
      input.type = "text";
      input.className = "rename-input";
      input.value = entry.customTitle || originalTitle;
      input.placeholder = originalTitle || "Custom label…";

      let handled = false;
      const commit = async () => {
        if (handled) return;
        handled = true;
        const val = input.value.trim();
        const nextCustom = val === originalTitle.trim() ? "" : val;
        state.editingEntryId = null;
        const res = await browser.runtime.sendMessage({
          type: "rename-entry",
          entryId: entry.id,
          customTitle: nextCustom
        });
        if (res && Array.isArray(res.entries)) {
          state.entries = res.entries;
        }
        render();
        els.searchInput.focus();
      };

      const cancel = () => {
        if (handled) return;
        handled = true;
        state.editingEntryId = null;
        render();
        els.searchInput.focus();
      };

      input.addEventListener("click", (e) => e.stopPropagation());
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          commit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          cancel();
        }
      });
      input.addEventListener("blur", commit);

      titleContent = input;
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    } else if (state.tagEditingEntryId === entry.id) {
      const wrapper = document.createElement("div");
      wrapper.className = "tag-editor";

      const input = document.createElement("input");
      input.type = "text";
      input.className = "rename-input";
      input.value = Array.isArray(entry.tags) ? entry.tags.join(", ") : "";
      input.placeholder = "Tags, comma-separated (e.g. Work, PR)";

      let handled = false;
      const commit = async () => {
        if (handled) return;
        handled = true;
        state.tagEditingEntryId = null;
        const res = await browser.runtime.sendMessage({
          type: "set-entry-tags",
          entryId: entry.id,
          tags: input.value
        });
        if (res && Array.isArray(res.entries)) {
          state.entries = res.entries;
        }
        render();
        els.searchInput.focus();
      };

      const cancel = () => {
        if (handled) return;
        handled = true;
        state.tagEditingEntryId = null;
        render();
        els.searchInput.focus();
      };

      input.addEventListener("click", (e) => e.stopPropagation());
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          commit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          cancel();
        }
      });
      input.addEventListener("blur", commit);

      wrapper.appendChild(input);

      const existingTags = TabStore.collectAllTags(state.entries);
      if (existingTags.length > 0) {
        const suggestRow = document.createElement("div");
        suggestRow.className = "tag-suggestions";

        const refreshChips = () => {
          const currentTags = TabStore.normalizeTags(input.value);
          const currentLower = new Set(currentTags.map((t) => t.toLowerCase()));
          suggestRow.textContent = "";
          for (const t of existingTags) {
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = "tag-suggest-chip";
            const isUsed = currentLower.has(t.name.toLowerCase());
            if (isUsed) chip.classList.add("is-used");
            chip.textContent = `#${t.name}`;
            chip.addEventListener("mousedown", (e) => {
              e.preventDefault();
              e.stopPropagation();
              const latest = TabStore.normalizeTags(input.value);
              const idx = latest.findIndex(
                (item) => item.toLowerCase() === t.name.toLowerCase()
              );
              if (idx !== -1) {
                latest.splice(idx, 1);
              } else {
                latest.push(t.name);
              }
              input.value = latest.join(", ");
              refreshChips();
            });
            suggestRow.appendChild(chip);
          }
        };

        input.addEventListener("input", refreshChips);
        refreshChips();
        wrapper.appendChild(suggestRow);
      }

      titleContent = wrapper;
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    } else {
      const titleSpan = document.createElement("span");
      titleSpan.className = "tab-title";
      titleSpan.textContent = title;
      titleSpan.title =
        entry.customTitle && originalTitle
          ? `${entry.customTitle} (${originalTitle})\n${url}`
          : `${title}\n${url}`;
      titleContent = titleSpan;
    }

    const tagBtn = document.createElement("button");
    tagBtn.type = "button";
    tagBtn.className = "row-btn";
    tagBtn.title = "Edit tags";
    tagBtn.textContent = "#";
    tagBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.editingEntryId = null;
      state.tagEditingEntryId = entry.id;
      render();
    });

    const renameBtn = document.createElement("button");
    renameBtn.type = "button";
    renameBtn.className = "row-btn";
    renameBtn.title = "Rename label";
    renameBtn.textContent = "✎";
    renameBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.tagEditingEntryId = null;
      state.editingEntryId = entry.id;
      render();
    });

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "row-btn is-remove";
    removeBtn.title = "Forget this tab";
    removeBtn.textContent = "×";
    removeBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const res = await browser.runtime.sendMessage({
        type: "forget-entry",
        entryId: entry.id
      });
      if (res && Array.isArray(res.entries)) {
        state.entries = res.entries;
        render();
      }
    });

    const cookieStoreId =
      (liveTab && liveTab.cookieStoreId) || entry.cookieStoreId || "";
    const row = createBaseRow({
      rowKey,
      faviconUrl: favIconUrl,
      titleContent,
      badge: getBadgeInfo(isLive, isCurrentTab, liveTab ? liveTab.windowId : null),
      containerInfo: getContainerInfo(cookieStoreId),
      tags: Array.isArray(entry.tags) ? entry.tags : [],
      isClosed: !isLive,
      isCurrentTab,
      isAudible: Boolean(liveTab && liveTab.audible),
      url,
      actionButtons: [tagBtn, renameBtn, removeBtn],
      onClick: () => {
        if (state.editingEntryId === entry.id || state.tagEditingEntryId === entry.id) {
          return;
        }
        focusEntry(entry.id);
      }
    });

    if (canDrag && state.editingEntryId !== entry.id && state.tagEditingEntryId !== entry.id) {
      row.draggable = true;
      row.addEventListener("dragstart", (e) => {
        state.dragSourceId = entry.id;
        row.classList.add("is-dragging");
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", entry.id);
        }
      });
      row.addEventListener("dragend", () => {
        state.dragSourceId = null;
        row.classList.remove("is-dragging");
        els.tabListContainer
          .querySelectorAll(".is-drag-over")
          .forEach((el) => el.classList.remove("is-drag-over"));
      });
      row.addEventListener("dragover", (e) => {
        if (!state.dragSourceId || state.dragSourceId === entry.id) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        row.classList.add("is-drag-over");
      });
      row.addEventListener("dragleave", () => {
        row.classList.remove("is-drag-over");
      });
      row.addEventListener("drop", async (e) => {
        e.preventDefault();
        row.classList.remove("is-drag-over");
        const sourceId = state.dragSourceId;
        state.dragSourceId = null;
        if (!sourceId || sourceId === entry.id) return;
        const res = await browser.runtime.sendMessage({
          type: "reorder-entry",
          sourceId,
          targetId: entry.id
        });
        if (res && Array.isArray(res.entries)) {
          state.entries = res.entries;
          render();
        }
      });
    }

    return row;
  }

  function createOpenTabRow(tab) {
    const existing = TabStore.findEntryByTabId(state.entries, tab.id);
    const isCurrentTab = Boolean(state.activeTab && tab.id === state.activeTab.id);
    const title = (existing && existing.customTitle) || tab.title || tab.url || "Untitled tab";
    const rowKey = `tab:${tab.id}`;

    const titleSpan = document.createElement("span");
    titleSpan.className = "tab-title";
    titleSpan.textContent = title;
    titleSpan.title = `${title}\n${tab.url || ""}`;

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    if (existing) {
      toggleBtn.className = "row-btn is-remember-star";
      toggleBtn.title = "Forget this tab";
      toggleBtn.textContent = "★";
      toggleBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const res = await browser.runtime.sendMessage({
          type: "forget-entry",
          entryId: existing.id
        });
        if (res && Array.isArray(res.entries)) {
          state.entries = res.entries;
          render();
        }
      });
    } else {
      toggleBtn.className = "row-btn is-remember-add";
      toggleBtn.title = "Remember this tab";
      toggleBtn.textContent = "+";
      toggleBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const res = await browser.runtime.sendMessage({
          type: "remember-tab",
          tab
        });
        if (res && Array.isArray(res.entries)) {
          state.entries = res.entries;
          render();
        }
      });
    }

    return createBaseRow({
      rowKey,
      faviconUrl: tab.favIconUrl,
      titleContent: titleSpan,
      badge: getBadgeInfo(true, isCurrentTab, tab.windowId),
      containerInfo: getContainerInfo(tab.cookieStoreId),
      isClosed: false,
      isCurrentTab,
      isAudible: Boolean(tab.audible),
      url: tab.url || "",
      actionButtons: [toggleBtn],
      onClick: () => focusOpenTab(tab.id)
    });
  }

  function groupItemsByWindow(items, getWindowId) {
    if (state.settings.groupBy !== "window") {
      return [{ label: null, items }];
    }

    const groups = new Map();
    const unlinked = [];

    for (const item of items) {
      const winId = getWindowId(item);
      if (typeof winId !== "number") {
        unlinked.push(item);
        continue;
      }
      if (!groups.has(winId)) {
        groups.set(winId, []);
      }
      groups.get(winId).push(item);
    }

    const sortedWinIds = Array.from(groups.keys()).sort((a, b) => {
      if (a === state.currentWindowId) return -1;
      if (b === state.currentWindowId) return 1;
      const infoA = state.windowLabels.get(a);
      const infoB = state.windowLabels.get(b);
      return (infoA ? infoA.index : a) - (infoB ? infoB.index : b);
    });

    const sections = sortedWinIds.map((winId) => {
      const info = state.windowLabels.get(winId);
      return {
        label: info ? info.label : "Window",
        items: groups.get(winId)
      };
    });

    if (unlinked.length > 0) {
      sections.push({ label: "Closed tabs", items: unlinked });
    }

    return sections;
  }

  function groupEntriesByTag(entries) {
    const groups = new Map();
    const untagged = [];

    for (const entry of entries) {
      const tags = Array.isArray(entry.tags) ? entry.tags : [];
      if (tags.length === 0) {
        untagged.push(entry);
        continue;
      }
      for (const tag of tags) {
        if (
          state.activeTagFilter &&
          state.activeTagFilter !== "__untagged__" &&
          tag.toLowerCase() !== state.activeTagFilter.toLowerCase()
        ) {
          continue;
        }
        const key = tag.toLowerCase();
        if (!groups.has(key)) {
          groups.set(key, { label: `#${tag}`, items: [] });
        }
        groups.get(key).items.push(entry);
      }
    }

    const sections = Array.from(groups.values()).sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { sensitivity: "base" })
    );
    if (untagged.length > 0) {
      sections.push({ label: "Untagged", items: untagged });
    }
    return sections;
  }

  function renderList() {
    const hasQuery = Boolean(state.query.trim());
    const sectionsToRender = [];

    if (state.viewMode === "remembered") {
      const filteredEntries = TabStore.filterEntries(
        state.entries,
        state.query,
        state.containersById,
        state.activeTagFilter
      );
      const entrySections =
        state.settings.groupBy === "tag"
          ? groupEntriesByTag(filteredEntries)
          : groupItemsByWindow(filteredEntries, (entry) => {
              const liveTab =
                typeof entry.tabId === "number"
                  ? state.openTabsById.get(entry.tabId)
                  : null;
              return liveTab ? liveTab.windowId : null;
            });

      const canDrag =
        !hasQuery && !state.activeTagFilter && state.settings.groupBy === "none";
      for (const sec of entrySections) {
        if (sec.items.length === 0) continue;
        sectionsToRender.push({
          label: sec.label || (hasQuery ? "Remembered tabs" : null),
          kind: "entry",
          canDrag,
          items: sec.items
        });
      }

      if (hasQuery) {
        const rememberedLiveIds = new Set(
          filteredEntries
            .map((e) => e.tabId)
            .filter((id) => typeof id === "number")
        );
        const matchingOpenTabs = TabStore.sortOpenTabsForDisplay(
          TabStore.filterOpenTabs(
            state.openTabs,
            state.query,
            rememberedLiveIds,
            state.containersById
          ),
          state.currentWindowId,
          state.windowLabels
        );
        if (matchingOpenTabs.length > 0) {
          sectionsToRender.push({
            label: "Other open tabs",
            kind: "tab",
            canDrag: false,
            items: matchingOpenTabs
          });
        }
      }
    } else {
      const matchingTabs = TabStore.sortOpenTabsForDisplay(
        TabStore.filterOpenTabs(
          state.openTabs,
          state.query,
          null,
          state.containersById
        ),
        state.currentWindowId,
        state.windowLabels
      );
      const tabSections = groupItemsByWindow(matchingTabs, (tab) => tab.windowId);
      for (const sec of tabSections) {
        if (sec.items.length === 0) continue;
        sectionsToRender.push({
          label: sec.label,
          kind: "tab",
          canDrag: false,
          items: sec.items
        });
      }
    }

    state.visibleItems = [];
    for (const sec of sectionsToRender) {
      for (const item of sec.items) {
        const key =
          sec.kind === "entry"
            ? state.settings.groupBy === "tag" && sec.label
              ? `entry:${item.id}:${sec.label}`
              : `entry:${item.id}`
            : `tab:${item.id}`;
        state.visibleItems.push({
          key,
          kind: sec.kind,
          id: item.id
        });
      }
    }

    const visibleKeys = state.visibleItems.map((v) => v.key);
    if (state.selectedKey && !visibleKeys.includes(state.selectedKey)) {
      state.selectedKey = visibleKeys[0] || null;
    } else if (!state.selectedKey && visibleKeys.length > 0) {
      state.selectedKey = visibleKeys[0];
    }

    els.tabListContainer.textContent = "";

    if (state.visibleItems.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      const t = document.createElement("div");
      t.className = "empty-title";
      const d = document.createElement("div");
      d.className = "empty-desc";

      if (hasQuery) {
        t.textContent = "No matching tabs";
        d.textContent = `No tabs match “${state.query}”.`;
      } else if (state.viewMode === "remembered") {
        t.textContent = "No remembered tabs yet";
        d.textContent =
          "Click “+ Remember” above, start typing to search all open tabs, or switch to “All open tabs”.";
      } else {
        t.textContent = "No open tabs found";
        d.textContent = "Open tabs across your Firefox windows will appear here.";
      }

      empty.appendChild(t);
      empty.appendChild(d);
      els.tabListContainer.appendChild(empty);
      return;
    }

    for (const sec of sectionsToRender) {
      if (sec.label) {
        const header = document.createElement("div");
        header.className = "group-header";
        header.textContent = sec.label;
        els.tabListContainer.appendChild(header);
      }
      for (const item of sec.items) {
        const rowKey =
          sec.kind === "entry" && state.settings.groupBy === "tag" && sec.label
            ? `entry:${item.id}:${sec.label}`
            : undefined;
        const row =
          sec.kind === "entry"
            ? createEntryRow(item, sec.canDrag, rowKey)
            : createOpenTabRow(item);
        els.tabListContainer.appendChild(row);
      }
    }
  }

  function render() {
    renderHeaderAndSettings();
    renderCurrentTabBar();
    renderTagFilterBar();
    renderList();
  }

  function moveSelection(delta) {
    if (state.visibleItems.length === 0) return;
    const currentIdx = state.visibleItems.findIndex(
      (item) => item.key === state.selectedKey
    );
    let nextIdx;
    if (currentIdx === -1) {
      nextIdx = delta > 0 ? 0 : state.visibleItems.length - 1;
    } else {
      nextIdx =
        (currentIdx + delta + state.visibleItems.length) %
        state.visibleItems.length;
    }
    state.selectedKey = state.visibleItems[nextIdx].key;
    renderList();

    const selectedEl = els.tabListContainer.querySelector(".tab-row.is-selected");
    if (selectedEl) {
      selectedEl.scrollIntoView({ block: "nearest" });
    }
  }

  async function focusEntry(entryId) {
    showNotice("");
    const res = await browser.runtime.sendMessage({
      type: "focus-entry",
      entryId
    });
    if (res && res.ok) {
      window.close();
      return;
    }
    showNotice((res && res.error) || "Could not switch to that tab.");
    await refreshState();
  }

  async function focusOpenTab(tabId) {
    showNotice("");
    const res = await browser.runtime.sendMessage({
      type: "focus-tab",
      tabId
    });
    if (res && res.ok) {
      window.close();
      return;
    }
    showNotice((res && res.error) || "Could not switch to that tab.");
    await refreshState();
  }

  // Event bindings

  els.toggleCurrentBtn.addEventListener("click", async () => {
    if (!state.activeTab) return;
    const existing = TabStore.findEntryByTabId(state.entries, state.activeTab.id);
    if (existing) {
      const res = await browser.runtime.sendMessage({
        type: "forget-entry",
        entryId: existing.id
      });
      if (res && Array.isArray(res.entries)) {
        state.entries = res.entries;
        render();
      }
    } else {
      const res = await browser.runtime.sendMessage({
        type: "remember-tab",
        tab: state.activeTab
      });
      if (res && Array.isArray(res.entries)) {
        state.entries = res.entries;
        if (res.entry) {
          state.selectedKey = `entry:${res.entry.id}`;
        }
        render();
      }
    }
    els.searchInput.focus();
  });

  els.modeRememberedBtn.addEventListener("click", () => {
    if (state.viewMode === "remembered") return;
    state.viewMode = "remembered";
    state.selectedKey = null;
    render();
    els.searchInput.focus();
  });

  els.modeAllTabsBtn.addEventListener("click", () => {
    if (state.viewMode === "all") return;
    state.viewMode = "all";
    state.selectedKey = null;
    render();
    els.searchInput.focus();
  });

  els.searchInput.addEventListener("input", () => {
    state.query = els.searchInput.value;
    els.clearSearchBtn.hidden = !state.query;
    renderList();
  });

  els.clearSearchBtn.addEventListener("click", () => {
    state.query = "";
    els.searchInput.value = "";
    els.clearSearchBtn.hidden = true;
    renderList();
    els.searchInput.focus();
  });

  els.settingsToggleBtn.addEventListener("click", () => {
    const isHidden = els.settingsPanel.hidden;
    els.settingsPanel.hidden = !isHidden;
    els.settingsToggleBtn.setAttribute("aria-expanded", String(isHidden));
  });

  async function saveSettingsChange() {
    const nextSettings = {
      groupBy: els.optGroupBy.value,
      autoRemoveClosed: els.optAutoRemoveClosed.checked
    };
    const res = await browser.runtime.sendMessage({
      type: "update-settings",
      settings: nextSettings
    });
    if (res && res.settings) {
      state.settings = res.settings;
      render();
    }
  }

  els.optGroupBy.addEventListener("change", saveSettingsChange);
  els.optAutoRemoveClosed.addEventListener("change", saveSettingsChange);

  els.clearClosedBtn.addEventListener("click", async () => {
    const res = await browser.runtime.sendMessage({ type: "clear-closed" });
    if (res && Array.isArray(res.entries)) {
      state.entries = res.entries;
      render();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (state.editingEntryId || state.tagEditingEntryId) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      moveSelection(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveSelection(-1);
    } else if (e.key === "Enter") {
      if (
        document.activeElement &&
        document.activeElement.tagName === "BUTTON" &&
        document.activeElement !== els.clearSearchBtn
      ) {
        return;
      }
      const selectedItem = state.visibleItems.find(
        (item) => item.key === state.selectedKey
      );
      if (selectedItem) {
        e.preventDefault();
        if (selectedItem.kind === "entry") {
          focusEntry(selectedItem.id);
        } else {
          focusOpenTab(selectedItem.id);
        }
      }
    } else if (e.key === "Escape") {
      if (state.query) {
        e.preventDefault();
        state.query = "";
        els.searchInput.value = "";
        els.clearSearchBtn.hidden = true;
        renderList();
      } else {
        window.close();
      }
    }
  });

  refreshState().then(() => {
    els.searchInput.focus();
  });
})();
