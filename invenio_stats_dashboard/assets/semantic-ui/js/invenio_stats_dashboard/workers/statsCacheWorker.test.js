/**
 * Part of Invenio-Stats-Dashboard
 * Copyright (C) 2025 Mesh Research
 *
 * Invenio-Stats-Dashboard is free software; you can redistribute it and/or modify
 * it under the terms of the MIT License; see LICENSE file for more details.
 */

jest.mock("../api/apiClient", () => ({
  getCsrfTokenFromCookie: jest.fn(() => "test-csrf-token"),
}));

jest.mock("./statsCacheWorkerFactory", () => ({
  createStatsCacheWorker: jest.fn(),
}));

import { getCsrfTokenFromCookie } from "../api/apiClient";
import { generateCacheKey } from "../utils/statsCacheKey";
import { createStatsCacheWorker } from "./statsCacheWorkerFactory";
import {
  forceRefreshCachedStats,
  terminateWorker,
} from "./statsCacheWorker";

/**
 * Boundary stand-in for `Worker`. Records `postMessage` and exposes the
 * message listener `getWorker` registers so CACHE_UPDATED can be simulated.
 * Does not implement cache/refresh logic.
 */
const createMockWorker = () => {
  const listeners = { message: [], error: [] };
  return {
    postMessage: jest.fn(),
    terminate: jest.fn(),
    addEventListener: jest.fn((type, handler) => {
      if (!listeners[type]) {
        listeners[type] = [];
      }
      listeners[type].push(handler);
    }),
    emitMessage(data) {
      (listeners.message || []).forEach((handler) => handler({ data }));
    },
  };
};

describe("forceRefreshCachedStats", () => {
  let mockWorker;

  beforeEach(() => {
    terminateWorker();
    jest.clearAllMocks();
    mockWorker = createMockWorker();
    createStatsCacheWorker.mockReturnValue(mockWorker);
    getCsrfTokenFromCookie.mockReturnValue("test-csrf-token");
  });

  afterEach(() => {
    terminateWorker();
  });

  it("posts UPDATE_CACHED_STATS with force: true and shared cache keys", () => {
    const communityId = "test-community-123";
    const years = [2024, 2025];

    const result = forceRefreshCachedStats({
      communityId,
      dashboardType: "community",
      dateBasis: "added",
      years,
      requestCompressedJson: true,
      cacheCompressedJson: false,
    });

    expect(result).toEqual({ success: true, queuedYears: [2024, 2025] });
    expect(createStatsCacheWorker).toHaveBeenCalledTimes(1);
    expect(mockWorker.postMessage).toHaveBeenCalledTimes(2);

    years.forEach((year, index) => {
      const expectedKey = generateCacheKey(
        communityId,
        "community",
        "added",
        `${year}-01-01`,
        `${year}-12-31`,
      );
      expect(mockWorker.postMessage).toHaveBeenNthCalledWith(index + 1, {
        type: "UPDATE_CACHED_STATS",
        id: expect.any(Number),
        params: {
          communityId,
          dashboardType: "community",
          dateBasis: "added",
          blockStartDate: `${year}-01-01`,
          blockEndDate: `${year}-12-31`,
          requestCompressedJson: true,
          cacheCompressedJson: false,
          csrfToken: "test-csrf-token",
          cacheKey: expectedKey,
          force: true,
        },
      });
    });
  });

  it("dedupes years and ignores non-positive values", () => {
    const result = forceRefreshCachedStats({
      communityId: "test-community",
      dashboardType: "community",
      years: [2024, 2024, 0, null, "2023", 2025],
    });

    expect(result.success).toBe(true);
    expect(result.queuedYears).toEqual([2024, 2025]);
    expect(mockWorker.postMessage).toHaveBeenCalledTimes(2);
  });

  it("returns an error when CSRF token is missing", () => {
    getCsrfTokenFromCookie.mockReturnValue(null);

    const result = forceRefreshCachedStats({
      communityId: "test-community",
      dashboardType: "community",
      years: [2024],
    });

    expect(result).toEqual({
      success: false,
      queuedYears: [],
      error: "CSRF token unavailable",
    });
    expect(createStatsCacheWorker).not.toHaveBeenCalled();
  });

  it("returns an error when no years are provided", () => {
    const result = forceRefreshCachedStats({
      communityId: "test-community",
      dashboardType: "community",
      years: [],
    });

    expect(result).toEqual({
      success: false,
      queuedYears: [],
      error: "No years to refresh",
    });
    expect(createStatsCacheWorker).not.toHaveBeenCalled();
  });

  it("re-dispatches worker CACHE_UPDATED as statsCacheUpdated (including skips)", () => {
    const dispatchSpy = jest.spyOn(window, "dispatchEvent");

    forceRefreshCachedStats({
      communityId: "test-community",
      dashboardType: "community",
      years: [2024],
    });

    const skippedResult = {
      success: false,
      skipped: true,
      reason: "force_refresh_cooldown",
      year: 2024,
      data: null,
      cacheKey: "isd_test-com_community_added_2024-01-01_2024-12-31",
    };

    mockWorker.emitMessage({ type: "CACHE_UPDATED", result: skippedResult });

    expect(dispatchSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "statsCacheUpdated",
        detail: skippedResult,
      }),
    );

    dispatchSpy.mockRestore();
  });
});
