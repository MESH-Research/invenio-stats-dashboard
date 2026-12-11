/**
 * Part of Invenio-Stats-Dashboard
 * Copyright (C) 2025 Mesh Research
 *
 * Invenio-Stats-Dashboard is free software; you can redistribute it and/or modify
 * it under the terms of the MIT License; see LICENSE file for more details.
 */

// Polyfill TextEncoder/TextDecoder for Node.js test environment
global.TextEncoder =
  global.TextEncoder ||
  class TextEncoder {
    encode(str) {
      return new Uint8Array(Buffer.from(str, "utf8"));
    }
  };

global.TextDecoder =
  global.TextDecoder ||
  class TextDecoder {
    decode(bytes) {
      return Buffer.from(bytes).toString("utf8");
    }
  };

// Worker entry attaches message listeners at import time.
global.self = global.self || {
  addEventListener: jest.fn(),
  postMessage: jest.fn(),
};

jest.mock("pako", () => ({
  gzip: jest.fn((data) => {
    const encoder = new TextEncoder();
    return encoder.encode(data);
  }),
  ungzip: jest.fn((data) => {
    const decoder = new TextDecoder();
    return decoder.decode(data);
  }),
}));

jest.mock("../api/apiClient", () => ({
  statsApiClient: {
    getStats: jest.fn(),
  },
  getCsrfTokenFromCookie: jest.fn(() => "test-csrf-token"),
}));

/**
 * Minimal IndexedDB mock that fires request callbacks after handlers are assigned.
 */
const createIndexedDBMock = () => {
  const store = new Map();

  const makeRequest = (getResult) => {
    const request = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
    };
    queueMicrotask(() => {
      try {
        request.result = getResult();
        if (request.onsuccess) {
          request.onsuccess({ target: request });
        }
      } catch (error) {
        request.error = error;
        if (request.onerror) {
          request.onerror({ target: request });
        }
      }
    });
    return request;
  };

  const objectStore = {
    get: jest.fn((key) => makeRequest(() => store.get(key))),
    put: jest.fn((value) =>
      makeRequest(() => {
        store.set(value.key, value);
        return value.key;
      }),
    ),
    delete: jest.fn((key) =>
      makeRequest(() => {
        store.delete(key);
        return undefined;
      }),
    ),
    clear: jest.fn(() =>
      makeRequest(() => {
        store.clear();
        return undefined;
      }),
    ),
    getAll: jest.fn(() => makeRequest(() => Array.from(store.values()))),
    count: jest.fn(() => makeRequest(() => store.size)),
    indexNames: {
      contains: jest.fn(() => true),
    },
    createIndex: jest.fn(),
  };

  const transaction = {
    objectStore: jest.fn(() => objectStore),
  };

  const db = {
    objectStoreNames: {
      contains: jest.fn((name) => name === "stats_cache"),
    },
    transaction: jest.fn(() => transaction),
    createObjectStore: jest.fn(() => objectStore),
  };

  return {
    open: jest.fn(() => {
      const request = {
        result: db,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
      };
      queueMicrotask(() => {
        if (request.onupgradeneeded) {
          request.onupgradeneeded({
            target: { result: db, transaction },
          });
        }
        if (request.onsuccess) {
          request.onsuccess({ target: { result: db } });
        }
      });
      return request;
    }),
    store,
    db,
    objectStore,
  };
};

import { statsApiClient } from "../api/apiClient";
import { generateCacheKey } from "../utils/statsCacheKey";
import {
  CACHE_EXPIRY_DAYS_PAST,
  FORCE_REFRESH_COOLDOWN_MS,
  extractYear,
  isCurrentYear,
  isCacheValid,
  handleGetCachedStats,
  handleSetCachedStats,
  handleUpdateCachedStats,
  __resetWorkerStateForTests,
  __getMessageQueueForTests,
  __enqueueMessageForTests,
} from "./statsCache.worker";

describe("StatsCache Worker", () => {
  let mockIDB;
  let originalIndexedDB;
  let postMessageSpy;
  let addEventListenerSpy;

  beforeEach(() => {
    mockIDB = createIndexedDBMock();
    originalIndexedDB = global.indexedDB;
    global.indexedDB = mockIDB;

    // jsdom's `self` is window; replacing global.self does not rebind the
    // free `self` identifier the worker module uses. Spy in place instead.
    postMessageSpy = jest
      .spyOn(global.self, "postMessage")
      .mockImplementation(() => {});
    addEventListenerSpy = jest
      .spyOn(global.self, "addEventListener")
      .mockImplementation(() => {});

    __resetWorkerStateForTests();
    jest.clearAllMocks();
    statsApiClient.getStats.mockResolvedValue({ refreshed: true });
  });

  afterEach(() => {
    global.indexedDB = originalIndexedDB;
    postMessageSpy.mockRestore();
    addEventListenerSpy.mockRestore();
    __resetWorkerStateForTests();
  });

  describe("Year Extraction", () => {
    it("should extract year from date string", () => {
      expect(extractYear("2024-01-01")).toBe(2024);
      expect(extractYear("2023-12-31")).toBe(2023);
      expect(extractYear(null)).toBeNull();
      expect(extractYear("invalid")).toBeNull();
    });
  });

  describe("Current Year Detection", () => {
    it("should detect current year correctly", () => {
      const currentYear = new Date().getUTCFullYear();
      expect(isCurrentYear(currentYear)).toBe(true);
      expect(isCurrentYear(currentYear - 1)).toBe(false);
      expect(isCurrentYear(currentYear + 1)).toBe(false);
      expect(isCurrentYear(null)).toBe(false);
    });
  });

  describe("Cache Validity", () => {
    it("should return false for invalid cache data", () => {
      expect(isCacheValid(null)).toBe(false);
      expect(isCacheValid({})).toBe(false);
    });

    it("should return true for valid current year cache (within 1 hour)", () => {
      const currentYear = new Date().getUTCFullYear();
      expect(
        isCacheValid({
          timestamp: Date.now() - 30 * 60 * 1000,
          year: currentYear,
        }),
      ).toBe(true);
    });

    it("should return false for expired current year cache (over 1 hour)", () => {
      const currentYear = new Date().getUTCFullYear();
      expect(
        isCacheValid({
          timestamp: Date.now() - 2 * 60 * 60 * 1000,
          year: currentYear,
        }),
      ).toBe(false);
    });

    it("should return true for valid past year cache (within 1 week)", () => {
      const pastYear = new Date().getUTCFullYear() - 1;
      expect(
        isCacheValid({
          timestamp: Date.now() - 3 * 24 * 60 * 60 * 1000,
          year: pastYear,
        }),
      ).toBe(true);
    });

    it("should return false for expired past year cache (over 1 week)", () => {
      const pastYear = new Date().getUTCFullYear() - 1;
      expect(
        isCacheValid({
          timestamp:
            Date.now() - (CACHE_EXPIRY_DAYS_PAST + 1) * 24 * 60 * 60 * 1000,
          year: pastYear,
        }),
      ).toBe(false);
    });
  });

  describe("handleGetCachedStats", () => {
    const seedCacheRecord = async (overrides = {}) => {
      const year = overrides.year || new Date().getUTCFullYear();
      const blockStartDate = overrides.blockStartDate || `${year}-01-01`;
      const blockEndDate = overrides.blockEndDate || `${year}-12-31`;
      const communityId = overrides.communityId || "test-community";
      const dashboardType = overrides.dashboardType || "community";
      const dateBasis = overrides.dateBasis || "added";
      const cacheKey = generateCacheKey(
        communityId,
        dashboardType,
        dateBasis,
        blockStartDate,
        blockEndDate,
      );

      const timestamp =
        overrides.timestamp !== undefined ? overrides.timestamp : Date.now();
      const record = {
        key: cacheKey,
        data: overrides.data || { test: "data" },
        compressed: false,
        timestamp,
        lastAccessed: timestamp,
        communityId,
        dashboardType,
        dateBasis,
        blockStartDate,
        blockEndDate,
        year,
        serverFetchTimestamp:
          overrides.serverFetchTimestamp !== undefined
            ? overrides.serverFetchTimestamp
            : timestamp,
        ...overrides.extra,
      };
      mockIDB.store.set(cacheKey, record);
      return { cacheKey, record, communityId, dashboardType, dateBasis, blockStartDate, blockEndDate, year };
    };

    it("returns cached data and queues refresh when TTL expired", async () => {
      const currentYear = new Date().getUTCFullYear();
      const seeded = await seedCacheRecord({
        year: currentYear,
        timestamp: Date.now() - 2 * 60 * 60 * 1000,
        serverFetchTimestamp: Date.now() - 2 * 60 * 60 * 1000,
        data: { test: "expired data" },
      });

      const result = await handleGetCachedStats({
        communityId: seeded.communityId,
        dashboardType: seeded.dashboardType,
        dateBasis: seeded.dateBasis,
        blockStartDate: seeded.blockStartDate,
        blockEndDate: seeded.blockEndDate,
        csrfToken: "test-csrf-token",
      });

      expect(result.success).toBe(true);
      expect(result.data).toEqual({ test: "expired data" });
      expect(result.isExpired).toBe(true);
      expect(result.refreshQueued).toBe(true);

      // Wait for queued UPDATE to be processed
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(statsApiClient.getStats).toHaveBeenCalled();
      expect(postMessageSpy).toHaveBeenCalledWith(
        expect.objectContaining({ type: "CACHE_UPDATED" }),
      );
    });

    it("skips refresh queue when TTL still valid", async () => {
      const currentYear = new Date().getUTCFullYear();
      const seeded = await seedCacheRecord({
        year: currentYear,
        timestamp: Date.now() - 30 * 60 * 1000,
        serverFetchTimestamp: Date.now() - 30 * 60 * 1000,
        data: { test: "valid data" },
      });

      const result = await handleGetCachedStats({
        communityId: seeded.communityId,
        dashboardType: seeded.dashboardType,
        dateBasis: seeded.dateBasis,
        blockStartDate: seeded.blockStartDate,
        blockEndDate: seeded.blockEndDate,
        csrfToken: "test-csrf-token",
      });

      expect(result.success).toBe(true);
      expect(result.data).toEqual({ test: "valid data" });
      expect(result.isExpired).toBe(false);
      expect(result.refreshQueued).toBe(false);
      expect(__getMessageQueueForTests()).toHaveLength(0);
      expect(statsApiClient.getStats).not.toHaveBeenCalled();
    });

    it("does not auto-refresh past years that are still within weekly TTL", async () => {
      const pastYear = new Date().getUTCFullYear() - 1;
      const seeded = await seedCacheRecord({
        year: pastYear,
        // 2 days ago: still valid under 7-day past TTL
        timestamp: Date.now() - 2 * 24 * 60 * 60 * 1000,
        serverFetchTimestamp: Date.now() - 2 * 24 * 60 * 60 * 1000,
        data: { test: "past year data" },
      });

      const result = await handleGetCachedStats({
        communityId: seeded.communityId,
        dashboardType: seeded.dashboardType,
        dateBasis: seeded.dateBasis,
        blockStartDate: seeded.blockStartDate,
        blockEndDate: seeded.blockEndDate,
        csrfToken: "test-csrf-token",
      });

      expect(result.success).toBe(true);
      expect(result.isExpired).toBe(false);
      expect(result.refreshQueued).toBe(false);
      expect(statsApiClient.getStats).not.toHaveBeenCalled();
    });

    it("queues refresh for past years when weekly TTL expired", async () => {
      const pastYear = new Date().getUTCFullYear() - 1;
      const seeded = await seedCacheRecord({
        year: pastYear,
        timestamp:
          Date.now() - (CACHE_EXPIRY_DAYS_PAST + 1) * 24 * 60 * 60 * 1000,
        serverFetchTimestamp:
          Date.now() - (CACHE_EXPIRY_DAYS_PAST + 1) * 24 * 60 * 60 * 1000,
        data: { test: "stale past year data" },
      });

      const result = await handleGetCachedStats({
        communityId: seeded.communityId,
        dashboardType: seeded.dashboardType,
        dateBasis: seeded.dateBasis,
        blockStartDate: seeded.blockStartDate,
        blockEndDate: seeded.blockEndDate,
        csrfToken: "test-csrf-token",
      });

      expect(result.success).toBe(true);
      expect(result.isExpired).toBe(true);
      expect(result.refreshQueued).toBe(true);

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(statsApiClient.getStats).toHaveBeenCalled();
    });

    it("does not queue a duplicate refresh when an UPDATE is already queued", async () => {
      const currentYear = new Date().getUTCFullYear();
      const seeded = await seedCacheRecord({
        year: currentYear,
        timestamp: Date.now() - 2 * 60 * 60 * 1000,
        serverFetchTimestamp: Date.now() - 2 * 60 * 60 * 1000,
      });

      __enqueueMessageForTests({
        type: "UPDATE_CACHED_STATS",
        id: -1,
        params: {
          cacheKey: seeded.cacheKey,
          communityId: seeded.communityId,
          dashboardType: seeded.dashboardType,
          dateBasis: seeded.dateBasis,
          blockStartDate: seeded.blockStartDate,
          blockEndDate: seeded.blockEndDate,
          csrfToken: "test-csrf-token",
        },
      });

      const result = await handleGetCachedStats({
        communityId: seeded.communityId,
        dashboardType: seeded.dashboardType,
        dateBasis: seeded.dateBasis,
        blockStartDate: seeded.blockStartDate,
        blockEndDate: seeded.blockEndDate,
        csrfToken: "test-csrf-token",
      });

      expect(result.refreshQueued).toBe(true);
      const updates = __getMessageQueueForTests().filter(
        (message) =>
          message.type === "UPDATE_CACHED_STATS" &&
          message.params.cacheKey === seeded.cacheKey,
      );
      expect(updates).toHaveLength(1);
      expect(statsApiClient.getStats).not.toHaveBeenCalled();
    });

    it("does not queue a duplicate refresh while an UPDATE is mid-flight", async () => {
      const currentYear = new Date().getUTCFullYear();
      const seeded = await seedCacheRecord({
        year: currentYear,
        timestamp: Date.now() - 2 * 60 * 60 * 1000,
        serverFetchTimestamp: Date.now() - 2 * 60 * 60 * 1000,
      });

      let resolveStats;
      statsApiClient.getStats.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveStats = resolve;
          }),
      );

      const firstPromise = handleGetCachedStats({
        communityId: seeded.communityId,
        dashboardType: seeded.dashboardType,
        dateBasis: seeded.dateBasis,
        blockStartDate: seeded.blockStartDate,
        blockEndDate: seeded.blockEndDate,
        csrfToken: "test-csrf-token",
      });

      // Wait until processQueue has shifted the UPDATE and started getStats.
      for (let i = 0; i < 20 && statsApiClient.getStats.mock.calls.length === 0; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      expect(statsApiClient.getStats).toHaveBeenCalledTimes(1);

      const second = await handleGetCachedStats({
        communityId: seeded.communityId,
        dashboardType: seeded.dashboardType,
        dateBasis: seeded.dateBasis,
        blockStartDate: seeded.blockStartDate,
        blockEndDate: seeded.blockEndDate,
        csrfToken: "test-csrf-token",
      });

      expect(second.refreshQueued).toBe(true);
      expect(
        __getMessageQueueForTests().filter(
          (message) =>
            message.type === "UPDATE_CACHED_STATS" &&
            message.params.cacheKey === seeded.cacheKey,
        ),
      ).toHaveLength(0);

      resolveStats({ refreshed: true });
      await firstPromise;
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(statsApiClient.getStats).toHaveBeenCalledTimes(1);
    });

    it("returns null data when cache key is missing", async () => {
      const result = await handleGetCachedStats({
        communityId: "missing-community",
        dashboardType: "community",
        dateBasis: "added",
        blockStartDate: "2024-01-01",
        blockEndDate: "2024-12-31",
        csrfToken: "test-csrf-token",
      });

      expect(result).toEqual({ success: true, data: null });
      expect(statsApiClient.getStats).not.toHaveBeenCalled();
    });
  });

  describe("handleUpdateCachedStats force mulligan", () => {
    it("skips force refresh within the 60s cooldown", async () => {
      const currentYear = new Date().getUTCFullYear();
      const cacheKey = generateCacheKey(
        "test-community",
        "community",
        "added",
        `${currentYear}-01-01`,
        `${currentYear}-12-31`,
      );
      const recent = Date.now() - FORCE_REFRESH_COOLDOWN_MS / 2;
      mockIDB.store.set(cacheKey, {
        key: cacheKey,
        data: { test: "fresh" },
        timestamp: recent,
        serverFetchTimestamp: recent,
        year: currentYear,
      });

      const result = await handleUpdateCachedStats({
        communityId: "test-community",
        dashboardType: "community",
        dateBasis: "added",
        blockStartDate: `${currentYear}-01-01`,
        blockEndDate: `${currentYear}-12-31`,
        csrfToken: "test-csrf-token",
        cacheKey,
        force: true,
      });

      expect(result).toEqual(
        expect.objectContaining({
          success: false,
          skipped: true,
          reason: "force_refresh_cooldown",
          year: currentYear,
          cacheKey,
        }),
      );
      expect(statsApiClient.getStats).not.toHaveBeenCalled();
    });

    it("runs force refresh after the 60s cooldown even when TTL is still valid", async () => {
      const currentYear = new Date().getUTCFullYear();
      const cacheKey = generateCacheKey(
        "test-community",
        "community",
        "added",
        `${currentYear}-01-01`,
        `${currentYear}-12-31`,
      );
      // 90s old: past force mulligan, still inside 1h current-year TTL
      const aged = Date.now() - FORCE_REFRESH_COOLDOWN_MS - 30 * 1000;
      mockIDB.store.set(cacheKey, {
        key: cacheKey,
        data: { test: "stale-enough-for-force" },
        timestamp: aged,
        serverFetchTimestamp: aged,
        year: currentYear,
        compressed: false,
        communityId: "test-community",
        dashboardType: "community",
        dateBasis: "added",
        blockStartDate: `${currentYear}-01-01`,
        blockEndDate: `${currentYear}-12-31`,
      });

      const result = await handleUpdateCachedStats({
        communityId: "test-community",
        dashboardType: "community",
        dateBasis: "added",
        blockStartDate: `${currentYear}-01-01`,
        blockEndDate: `${currentYear}-12-31`,
        csrfToken: "test-csrf-token",
        cacheKey,
        force: true,
        cacheCompressedJson: false,
      });

      expect(result.success).toBe(true);
      expect(statsApiClient.getStats).toHaveBeenCalledTimes(1);
    });
  });

  describe("handleSetCachedStats", () => {
    it("stores uncompressed objects in IndexedDB", async () => {
      const result = await handleSetCachedStats({
        communityId: "test-community",
        dashboardType: "community",
        transformedData: { hello: "world" },
        dateBasis: "added",
        blockStartDate: "2024-01-01",
        blockEndDate: "2024-12-31",
        year: 2024,
        cacheCompressedJson: false,
      });

      expect(result.success).toBe(true);
      expect(result.cacheKey).toBe(
        "isd_test-com_community_added_2024-01-01_2024-12-31",
      );
      expect(result.compressed).toBe(false);

      const stored = mockIDB.store.get(result.cacheKey);
      expect(stored.data).toEqual({ hello: "world" });
      expect(stored.year).toBe(2024);
    });
  });
});
