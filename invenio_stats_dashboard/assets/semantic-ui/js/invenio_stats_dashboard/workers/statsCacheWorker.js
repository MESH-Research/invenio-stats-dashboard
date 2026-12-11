/**
 * Part of Invenio-Stats-Dashboard
 * Copyright (C) 2025 Mesh Research
 *
 * Invenio-Stats-Dashboard is free software; you can redistribute it and/or modify
 * it under the terms of the MIT License; see LICENSE file for more details.
 *
 * Worker manager for async, non-blocking stats cache operations
 */

import { getCsrfTokenFromCookie } from "../api/apiClient";
import { generateCacheKey } from "../utils/statsCacheKey";
import { createStatsCacheWorker } from "./statsCacheWorkerFactory";

let worker = null;
let messageIdCounter = 0;
const pendingMessages = new Map();

/**
 * Get or create the Web Worker instance
 */
const getWorker = () => {
  if (!worker) {
    try {
      worker = createStatsCacheWorker();
    } catch (error) {
      console.error("Failed to create stats cache worker:", error);
      throw error;
    }

    worker.addEventListener("message", (event) => {
      const { id, type, result, cacheKey } = event.data;

      if (type === "CACHE_UPDATED") {
        if (typeof window !== "undefined" && window.dispatchEvent) {
          window.dispatchEvent(
            new CustomEvent("statsCacheUpdated", {
              detail: result, // Contains cacheKey, data, year, success, error
            }),
          );
        }
        return;
      }

      const pending = pendingMessages.get(id);
      if (pending) {
        pendingMessages.delete(id);
        if (result.success) {
          // GET_CACHED_STATS needs: data, serverFetchTimestamp, year
          // SET_CACHED_STATS needs: cacheKey, compressed (optional), objectSize (optional)
          // CLEAR operations return: success
          pending.resolve(result);
        } else {
          pending.reject(new Error(result.error || "Worker operation failed"));
        }
      }
    });

    worker.addEventListener("error", (error) => {
      console.error("Stats cache worker error:", error);
      // Reject all pending messages
      pendingMessages.forEach((pending) => {
        pending.reject(error);
      });
      pendingMessages.clear();
    });
  }

  return worker;
};

/**
 * Send message to worker and return a promise
 */
const sendMessage = (type, params = {}) => {
  return new Promise((resolve, reject) => {
    const id = ++messageIdCounter;

    // Store pending message
    pendingMessages.set(id, { resolve, reject });

    // Get worker and send message
    const workerInstance = getWorker();
    workerInstance.postMessage({ type, id, params });
  });
};

/**
 * Store stats data in cache (non-blocking, uses Web Worker)
 * @param {string} communityId - Community ID
 * @param {string} dashboardType - Dashboard type
 * @param {Object} transformedData - Transformed stats data (contains all 4 categories)
 * @param {string} dateBasis - Date basis ("added", "created", "published")
 * @param {string} blockStartDate - Start date (optional)
 * @param {string} blockEndDate - End date (optional)
 * @param {number} year - Year for this cache entry (optional, extracted from blockStartDate if not provided)
 * @param {boolean} compressionEnabled - Whether to compress data before caching (optional, default: false)
 * @returns {Promise<void>}
 */
export const setCachedStats = async (
  communityId,
  dashboardType,
  transformedData,
  dateBasis = "added",
  blockStartDate = null,
  blockEndDate = null,
  year = null,
  compressionEnabled = false,
) => {
  try {
    const normalizedCommunityId = communityId || "global";
    const startTime = performance.now();
    console.log("setCachedStats (worker) called with:", {
      communityId: normalizedCommunityId,
      dashboardType,
      dateBasis,
      blockStartDate,
      blockEndDate,
      year,
      compressionEnabled,
    });

    // Transfer the data to the worker - it will cache it (with optional compression)
    const result = await sendMessage("SET_CACHED_STATS", {
      communityId: normalizedCommunityId,
      dashboardType,
      transformedData,
      dateBasis,
      blockStartDate,
      blockEndDate,
      year,
      compressionEnabled,
    });

    if (result.objectSize) {
      console.log(
        `Successfully cached stats data: ${result.cacheKey} (size: ${(result.objectSize / 1024).toFixed(2)} KB)`,
      );
    } else {
      console.log(`Successfully cached stats data: ${result.cacheKey}`);
    }
  } catch (error) {
    console.warn("Failed to cache stats data (worker):", error);
    // Don't throw - caching failures shouldn't break the app
  }
};

/**
 * Retrieve stats data from cache (non-blocking, uses Web Worker)
 * @param {string} communityId - Community ID
 * @param {string} dashboardType - Dashboard type
 * @param {string} dateBasis - Date basis ("added", "created", "published")
 * @param {string} blockStartDate - Start date (optional)
 * @param {string} blockEndDate - End date (optional)
 * @returns {Promise<Object|null>} Cached stats data (contains all 4 categories) or null if not found/expired
 */
export const getCachedStats = async (
  communityId,
  dashboardType,
  dateBasis = "added",
  blockStartDate = null,
  blockEndDate = null,
  requestCompressedJson = false,
  cacheCompressedJson = false,
) => {
  try {
    // Normalize undefined/null communityId to 'global' for consistency
    const normalizedCommunityId = communityId || "global";
    const startTime = performance.now();
    console.log("getCachedStats (worker) called with:", {
      communityId: normalizedCommunityId,
      dashboardType,
      dateBasis,
      blockStartDate,
      blockEndDate,
    });

    // Get CSRF token from cookie (main thread can access cookies)
    const csrfToken = getCsrfTokenFromCookie();

    const result = await sendMessage("GET_CACHED_STATS", {
      communityId: normalizedCommunityId,
      dashboardType,
      dateBasis,
      blockStartDate,
      blockEndDate,
      requestCompressedJson,
      cacheCompressedJson,
      csrfToken, // Pass token so worker can use it for background updates
    });

    const duration = performance.now() - startTime;

    // Worker returns { success, data, serverFetchTimestamp, year, isExpired, refreshQueued }
    // We return the full object so API can access serverFetchTimestamp / refresh flags
    if (result && result.data) {
      const refreshQueued = result.refreshQueued === true;
      const logMessage = refreshQueued
        ? `Retrieved cached data for: ${normalizedCommunityId} ${dashboardType} ${dateBasis} ${blockStartDate}-${blockEndDate} (${duration.toFixed(2)}ms) - background refresh queued`
        : `Retrieved cached data for: ${normalizedCommunityId} ${dashboardType} ${dateBasis} ${blockStartDate}-${blockEndDate} (${duration.toFixed(2)}ms)`;
      console.log(logMessage);
      return {
        data: result.data,
        serverFetchTimestamp: result.serverFetchTimestamp || null,
        year: result.year || null,
        isExpired: result.isExpired || false,
        refreshQueued,
      };
    } else {
      console.log(
        `No cached data found for: ${normalizedCommunityId} ${dashboardType} ${dateBasis} ${blockStartDate}-${blockEndDate} (${duration.toFixed(2)}ms)`,
      );
      return null;
    }
  } catch (error) {
    console.warn("Failed to retrieve cached stats data (worker):", error);
    return null;
  }
};

/**
 * Force a background refresh for one or more yearly blocks.
 *
 * Bypasses IndexedDB TTL. The worker still applies
 * `FORCE_REFRESH_COOLDOWN_MS` (~60s) so rapid re-clicks do not spam the API.
 * Results arrive via `statsCacheUpdated` (including skipped cooldown results).
 *
 * Fire-and-forget: `UPDATE_CACHED_STATS` responds with `CACHE_UPDATED`, not a
 * request/response pair, so this does not await completion.
 *
 * @param {Object} params
 * @param {string} [params.communityId]
 * @param {string} params.dashboardType
 * @param {string} [params.dateBasis="added"]
 * @param {number[]} params.years - Calendar years to refresh
 * @param {boolean} [params.requestCompressedJson=false]
 * @param {boolean} [params.cacheCompressedJson=false]
 * @returns {{success: boolean, queuedYears: number[], error?: string}}
 */
export const forceRefreshCachedStats = ({
  communityId,
  dashboardType,
  dateBasis = "added",
  years = [],
  requestCompressedJson = false,
  cacheCompressedJson = false,
} = {}) => {
  const csrfToken = getCsrfTokenFromCookie();
  if (!csrfToken) {
    console.warn("forceRefreshCachedStats: CSRF token unavailable");
    return {
      success: false,
      queuedYears: [],
      error: "CSRF token unavailable",
    };
  }

  const uniqueYears = [
    ...new Set(
      (years || []).filter((year) => Number.isInteger(year) && year > 0),
    ),
  ];
  if (uniqueYears.length === 0) {
    return { success: false, queuedYears: [], error: "No years to refresh" };
  }

  const normalizedCommunityId = communityId || "global";
  const workerInstance = getWorker();
  const queuedYears = [];

  uniqueYears.forEach((year) => {
    const blockStartDate = `${year}-01-01`;
    const blockEndDate = `${year}-12-31`;
    const cacheKey = generateCacheKey(
      normalizedCommunityId,
      dashboardType,
      dateBasis,
      blockStartDate,
      blockEndDate,
    );
    // Advance the shared counter so these ids cannot collide with a later
    // sendMessage() pending GET/SET. Do not register pendingMessages: success
    // replies via CACHE_UPDATED only (thrown errors may still echo `id`).
    const id = ++messageIdCounter;
    workerInstance.postMessage({
      type: "UPDATE_CACHED_STATS",
      id,
      params: {
        communityId: normalizedCommunityId,
        dashboardType,
        dateBasis,
        blockStartDate,
        blockEndDate,
        requestCompressedJson,
        cacheCompressedJson,
        csrfToken,
        cacheKey,
        force: true,
      },
    });
    queuedYears.push(year);
  });

  console.log(
    `forceRefreshCachedStats queued ${queuedYears.length} year(s):`,
    queuedYears,
  );
  return { success: true, queuedYears };
};

/**
 * Clear cached stats for a specific key (non-blocking, uses Web Worker)
 * @param {string} cacheKey - Cache key
 * @returns {Promise<void>}
 */
export const clearCachedStatsForKey = async (cacheKey) => {
  try {
    console.log("clearCachedStatsForKey (worker) called for:", cacheKey);
    await sendMessage("CLEAR_CACHED_STATS_FOR_KEY", { cacheKey });
    console.log(`Successfully cleared cached stats data for key: ${cacheKey}`);
  } catch (error) {
    console.warn(
      "Failed to clear cached stats data for key (worker):",
      cacheKey,
      error,
    );
  }
};

/**
 * Clear all cached stats data (non-blocking, uses Web Worker)
 * @returns {Promise<void>}
 */
export const clearAllCachedStats = async () => {
  try {
    console.log("clearAllCachedStats (worker) called");
    await sendMessage("CLEAR_ALL_CACHED_STATS");
    console.log("Successfully cleared all cached stats data");
  } catch (error) {
    console.warn("Failed to clear all cached stats data (worker):", error);
  }
};

/**
 * Terminate the worker (for cleanup)
 */
export const terminateWorker = () => {
  if (worker) {
    worker.terminate();
    worker = null;
    pendingMessages.clear();
  }
};

// Export formatCacheTimestamp from dates utility (this doesn't need a worker)
export { formatCacheTimestamp } from "../utils/dates";
