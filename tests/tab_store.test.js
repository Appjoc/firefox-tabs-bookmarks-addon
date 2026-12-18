"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const TabStore = require("../lib/tab_store.js");

describe("TabStore", () => {
  it("remembers a tab without creating duplicates for the same tabId", () => {
    const tab = {
      id: 10,
      windowId: 1,
      url: "https://example.com/docs",
      title: "Example Docs",
      favIconUrl: "https://example.com/favicon.ico"
    };

    const first = TabStore.rememberTab([], tab, 1000);
    assert.equal(first.added, true);
    assert.equal(first.entries.length, 1);
    assert.equal(first.entries[0].tabId, 10);
    assert.equal(first.entries[0].title, "Example Docs");

    const updatedTab = { ...tab, title: "Example Docs v2" };
    const second = TabStore.rememberTab(first.entries, updatedTab, 2000);
    assert.equal(second.added, false);
    assert.equal(second.entries.length, 1);
    assert.equal(second.entries[0].title, "Example Docs v2");
  });

  it("toggles remembering and forgetting a tab", () => {
    const tab = { id: 5, windowId: 2, url: "https://mozilla.org", title: "Mozilla" };
    const added = TabStore.toggleRememberTab([], tab, 100);
    assert.equal(added.remembered, true);
    assert.equal(added.entries.length, 1);

    const removed = TabStore.toggleRememberTab(added.entries, tab, 200);
    assert.equal(removed.remembered, false);
    assert.equal(removed.entries.length, 0);
  });

  it("updates tracked tab metadata without overwriting customTitle", () => {
    const tab = { id: 7, windowId: 1, url: "https://github.com/a", title: "Repo A" };
    let entries = TabStore.rememberTab([], tab).entries;
    entries = TabStore.renameEntry(entries, entries[0].id, "Main PR");

    entries = TabStore.updateTrackedTab(entries, {
      id: 7,
      windowId: 1,
      url: "https://github.com/a/pulls",
      title: "Pull Requests"
    });

    assert.equal(entries[0].customTitle, "Main PR");
    assert.equal(entries[0].title, "Pull Requests");
    assert.equal(entries[0].url, "https://github.com/a/pulls");
  });

  it("updates windowId when a tab moves to another window", () => {
    const tab = { id: 12, windowId: 1, url: "https://news.ycombinator.com", title: "HN" };
    let entries = TabStore.rememberTab([], tab).entries;
    entries = TabStore.handleTabAttached(entries, 12, 9);
    assert.equal(entries[0].windowId, 9);
  });

  it("marks closed tabs as unlinked by default and removes when autoRemoveClosed is enabled", () => {
    const tab = { id: 20, windowId: 1, url: "https://example.org", title: "Ex" };
    const initial = TabStore.rememberTab([], tab).entries;

    const kept = TabStore.handleTabRemoved(initial, 20, { autoRemoveClosed: false }, { isWindowClosing: false });
    assert.equal(kept.length, 1);
    assert.equal(kept[0].tabId, null);
    assert.equal(kept[0].windowId, null);
    assert.equal(kept[0].url, "https://example.org");

    const autoRemoved = TabStore.handleTabRemoved(initial, 20, { autoRemoveClosed: true }, { isWindowClosing: false });
    assert.equal(autoRemoved.length, 0);

    // Do not wipe entries if window is closing (e.g., browser shutdown)
    const windowClosing = TabStore.handleTabRemoved(initial, 20, { autoRemoveClosed: true }, { isWindowClosing: true });
    assert.equal(windowClosing.length, 1);
    assert.equal(windowClosing[0].tabId, null);
  });

  it("reconciles and relinks tabs by URL after Firefox restart / new tabIds", () => {
    const oldEntries = [
      {
        id: "tb_1",
        tabId: 101,
        windowId: 1,
        url: "https://app.example.com/board",
        title: "Board",
        customTitle: "Sprint Board",
        favIconUrl: "",
        createdAt: 100
      },
      {
        id: "tb_2",
        tabId: 102,
        windowId: 2,
        url: "https://closed.example.com",
        title: "Closed One",
        customTitle: "",
        favIconUrl: "",
        createdAt: 200
      }
    ];

    const restoredOpenTabs = [
      {
        id: 505,
        windowId: 3,
        url: "https://app.example.com/board",
        title: "Board - Updated"
      }
    ];

    const res = TabStore.reconcileWithOpenTabs(oldEntries, restoredOpenTabs);
    assert.equal(res.changed, true);
    assert.equal(res.entries[0].tabId, 505);
    assert.equal(res.entries[0].windowId, 3);
    assert.equal(res.entries[0].customTitle, "Sprint Board");
    assert.equal(res.entries[0].title, "Board - Updated");

    assert.equal(res.entries[1].tabId, null);
    assert.equal(res.entries[1].windowId, null);
  });

  it("filters entries by customTitle, title, and url using multi-token search", () => {
    const entries = [
      { id: "1", tabId: 1, windowId: 1, url: "https://github.com/org/api", title: "PR #42", customTitle: "Auth Fix" },
      { id: "2", tabId: 2, windowId: 2, url: "https://grafana.internal/d/1", title: "Latency Dashboard", customTitle: "" }
    ];

    assert.equal(TabStore.filterEntries(entries, "auth github").length, 1);
    assert.equal(TabStore.filterEntries(entries, "auth github")[0].id, "1");
    assert.equal(TabStore.filterEntries(entries, "grafana").length, 1);
    assert.equal(TabStore.filterEntries(entries, "nonexistent").length, 0);
  });

  it("filters and sorts open tabs while excluding already-shown tabIds", () => {
    const openTabs = [
      { id: 1, windowId: 5, index: 2, title: "Docs API", url: "https://example.com/api" },
      { id: 2, windowId: 20, index: 1, title: "API Gateway", url: "https://gw.internal" },
      { id: 3, windowId: 20, index: 0, title: "Local Dashboard", url: "https://dash.internal" },
      { id: 4, windowId: 5, index: 0, title: "API Auth", url: "https://auth.internal" }
    ];

    const labels = TabStore.buildWindowLabels(openTabs, 20);
    const excluded = new Set([1]);
    const filtered = TabStore.filterOpenTabs(openTabs, "api", excluded);
    assert.deepEqual(filtered.map((t) => t.id), [2, 4]);

    const sorted = TabStore.sortOpenTabsForDisplay(filtered, 20, labels);
    // Current window (20) comes before Window 1 (5)
    assert.deepEqual(sorted.map((t) => t.id), [2, 4]);

    const allSorted = TabStore.sortOpenTabsForDisplay(openTabs, 20, labels);
    assert.deepEqual(allSorted.map((t) => t.id), [3, 2, 4, 1]);
  });

  it("reorders entries and builds deterministic window labels", () => {
    const entries = [
      { id: "a", tabId: 1 },
      { id: "b", tabId: 2 },
      { id: "c", tabId: 3 }
    ];
    const reordered = TabStore.reorderEntry(entries, "c", "a");
    assert.deepEqual(reordered.map((e) => e.id), ["c", "a", "b"]);

    const labels = TabStore.buildWindowLabels(
      [
        { id: 1, windowId: 20 },
        { id: 2, windowId: 5 },
        { id: 3, windowId: 20 }
      ],
      20
    );
    assert.equal(labels.get(5).label, "Window 1");
    assert.equal(labels.get(5).isCurrent, false);
    assert.equal(labels.get(20).label, "This window");
    assert.equal(labels.get(20).isCurrent, true);
  });

  it("preserves cookieStoreId for containers and relinks matching container on restore", () => {
    const workTab = {
      id: 30,
      windowId: 1,
      cookieStoreId: "firefox-container-1",
      url: "https://mail.example.com",
      title: "Work Mail"
    };
    const personalTab = {
      id: 31,
      windowId: 1,
      cookieStoreId: "firefox-container-2",
      url: "https://mail.example.com",
      title: "Personal Mail"
    };

    let entries = TabStore.rememberTab([], workTab, 100).entries;
    entries = TabStore.rememberTab(entries, personalTab, 200).entries;
    assert.equal(entries[0].cookieStoreId, "firefox-container-1");
    assert.equal(entries[1].cookieStoreId, "firefox-container-2");

    // Simulate closing workTab: cookieStoreId must be preserved
    entries = TabStore.handleTabRemoved(entries, 30, { autoRemoveClosed: false });
    assert.equal(entries[0].tabId, null);
    assert.equal(entries[0].cookieStoreId, "firefox-container-1");

    // Simulate restore with swapped tab order: relink must match container, not just URL
    const restoredTabs = [
      {
        id: 200,
        windowId: 2,
        cookieStoreId: "firefox-container-2",
        url: "https://mail.example.com",
        title: "Personal Mail"
      },
      {
        id: 201,
        windowId: 2,
        cookieStoreId: "firefox-container-1",
        url: "https://mail.example.com",
        title: "Work Mail"
      }
    ];
    const reconciled = TabStore.reconcileWithOpenTabs(entries, restoredTabs);
    assert.equal(reconciled.entries[0].tabId, 201);
    assert.equal(reconciled.entries[0].cookieStoreId, "firefox-container-1");
    assert.equal(reconciled.entries[1].tabId, 200);
    assert.equal(reconciled.entries[1].cookieStoreId, "firefox-container-2");

    const containersById = new Map([
      ["firefox-container-1", { cookieStoreId: "firefox-container-1", name: "Work" }],
      ["firefox-container-2", { cookieStoreId: "firefox-container-2", name: "Personal" }]
    ]);
    const filteredEntries = TabStore.filterEntries(reconciled.entries, "work", containersById);
    assert.deepEqual(filteredEntries.map((e) => e.tabId), [201]);

    const filteredOpen = TabStore.filterOpenTabs(restoredTabs, "personal", null, containersById);
    assert.deepEqual(filteredOpen.map((t) => t.id), [200]);
  });

  it("sets, normalizes, collects, and filters entry tags and migrates groupBy setting", () => {
    const tabA = { id: 40, windowId: 1, url: "https://a.example.com", title: "Alpha" };
    const tabB = { id: 41, windowId: 1, url: "https://b.example.com", title: "Beta" };

    let entries = TabStore.rememberTab([], tabA, 100).entries;
    entries = TabStore.rememberTab(entries, tabB, 200).entries;

    entries = TabStore.setEntryTags(entries, entries[0].id, " #Work, pr , work, ");
    assert.deepEqual(entries[0].tags, ["Work", "pr"]);

    // Preserve tags across metadata updates
    entries = TabStore.updateTrackedTab(entries, {
      id: 40,
      windowId: 1,
      url: "https://a.example.com/2",
      title: "Alpha 2"
    });
    assert.deepEqual(entries[0].tags, ["Work", "pr"]);

    const allTags = TabStore.collectAllTags(entries);
    assert.deepEqual(allTags, [
      { name: "pr", count: 1 },
      { name: "Work", count: 1 }
    ]);

    assert.deepEqual(
      TabStore.filterEntries(entries, "", null, "work").map((e) => e.tabId),
      [40]
    );
    assert.deepEqual(
      TabStore.filterEntries(entries, "", null, "__untagged__").map((e) => e.tabId),
      [41]
    );
    assert.deepEqual(
      TabStore.filterEntries(entries, "#pr", null, null).map((e) => e.tabId),
      [40]
    );

    assert.equal(TabStore.normalizeSettings({ groupByWindow: true }).groupBy, "window");
    assert.equal(TabStore.normalizeSettings({ groupBy: "tag" }).groupBy, "tag");
    assert.equal(TabStore.normalizeSettings({}).groupBy, "none");
  });

  it("formats context menu titles with closed prefix, truncation, and escaped ampersands", () => {
    assert.equal(
      TabStore.formatContextMenuTitle({
        tabId: 1,
        title: "R&D Docs",
        customTitle: ""
      }),
      "R&&D Docs"
    );
    assert.equal(
      TabStore.formatContextMenuTitle({
        tabId: null,
        title: "Original",
        customTitle: "Q&A Board"
      }),
      "[Closed] Q&&A Board"
    );
    const longTitle = TabStore.formatContextMenuTitle(
      { tabId: 2, title: "A".repeat(80), customTitle: "" },
      20
    );
    assert.equal(longTitle.length, 20);
    assert.ok(longTitle.endsWith("…"));
  });

  it("has valid manifest.json referencing existing files", () => {
    const rootDir = path.resolve(__dirname, "..");
    const manifest = JSON.parse(
      fs.readFileSync(path.join(rootDir, "manifest.json"), "utf8")
    );
    assert.equal(manifest.manifest_version, 3);
    assert.ok(manifest.browser_specific_settings.gecko.id);
    assert.equal(manifest.browser_specific_settings.gecko.strict_min_version, "140.0");
    assert.equal(manifest.browser_specific_settings.gecko_android.strict_min_version, "142.0");
    assert.ok(manifest.permissions.includes("contextualIdentities"));
    assert.ok(manifest.permissions.includes("cookies"));
    assert.deepEqual(
      manifest.browser_specific_settings.gecko.data_collection_permissions.required,
      ["none"]
    );
    assert.ok(fs.existsSync(path.join(rootDir, manifest.action.default_popup)));
    for (const iconPath of Object.values(manifest.icons)) {
      assert.ok(fs.existsSync(path.join(rootDir, iconPath)), `Missing ${iconPath}`);
    }
    for (const iconPath of Object.values(manifest.action.default_icon)) {
      assert.ok(fs.existsSync(path.join(rootDir, iconPath)), `Missing ${iconPath}`);
    }
    for (const scriptPath of manifest.background.scripts) {
      assert.ok(fs.existsSync(path.join(rootDir, scriptPath)), `Missing ${scriptPath}`);
    }
  });
});
