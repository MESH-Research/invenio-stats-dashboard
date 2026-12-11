/**
 * Part of Invenio-Stats-Dashboard
 * Copyright (C) 2025 Mesh Research
 *
 * Invenio-Stats-Dashboard is free software; you can redistribute it and/or modify
 * it under the terms of the MIT License; see LICENSE file for more details.
 */

// Mock performance API for Node.js test environment
global.performance = global.performance || {
  now: jest.fn(() => Date.now()),
};

// Mock the IndexedDB worker and HTTP client only. yearlyBlockManager stays real
// so these tests exercise actual missing-block / merge / replace behavior.
jest.mock('../workers/statsCacheWorker', () => ({
  getCachedStats: jest.fn(),
  setCachedStats: jest.fn(),
}));

// Mock axios for statsApiClient.getStats
jest.mock('axios', () => ({
  create: jest.fn(() => ({
    post: jest.fn().mockResolvedValue({
      data: {},
    }),
    get: jest.fn(),
  })),
}));

// Import after mocks
import { fetchStatsWithYearlyBlocks, updateStatsFromCache } from './api';
import { getCachedStats, setCachedStats } from '../workers/statsCacheWorker';

// Get statsApiClient from the actual module after import
import * as apiModule from './api';
const statsApiClient = apiModule.statsApiClient;

describe('API Cache Integration', () => {
  const mockCommunityId = 'test-community';
  const mockDashboardType = 'community';
  const mockDateBasis = 'added';
  const currentYear = new Date().getUTCFullYear();
  const pastYear = currentYear - 1;

  // Match yearlyBlockManager's UTC year-block boundaries so cache keys stay stable
  const yearStart = (year) => new Date(Date.UTC(year, 0, 1));
  const yearEnd = (year) => new Date(Date.UTC(year, 11, 31));

  beforeEach(() => {
    jest.clearAllMocks();

    // setCachedStats returns a resolved promise so callers can use .catch()
    setCachedStats.mockResolvedValue({ success: true });

    // Mock statsApiClient.getStats for all tests
    // Use a fresh mock implementation each time to avoid conflicts
    if (statsApiClient.getStats.mockRestore) {
      statsApiClient.getStats.mockRestore();
    }
    jest.spyOn(statsApiClient, 'getStats').mockImplementation(() =>
      Promise.resolve({
        recordDeltaDataAdded: {},
        recordSnapshotDataAdded: {},
        usageDeltaData: {},
        usageSnapshotData: {},
      }),
    );
  });

  describe('fetchStatsWithYearlyBlocks - Cache First Strategy', () => {
    it('should check cache before making API requests', async () => {
      const startDate = yearStart(currentYear);
      const endDate = yearEnd(currentYear);

      // Mock cache miss
      getCachedStats.mockResolvedValue(null);

      // Mock API response
      const mockStats = {
        recordDeltaDataAdded: {},
        recordSnapshotDataAdded: {},
        usageDeltaData: {},
        usageSnapshotData: {},
      };
      statsApiClient.getStats.mockResolvedValueOnce(mockStats);

      await fetchStatsWithYearlyBlocks({
        communityId: mockCommunityId,
        dashboardType: mockDashboardType,
        startDate,
        endDate,
        dateBasis: mockDateBasis,
        currentStats: [],
      });

      // Should check cache first
      expect(getCachedStats).toHaveBeenCalledWith(
        mockCommunityId,
        mockDashboardType,
        mockDateBasis,
        `${currentYear}-01-01`,
        `${currentYear}-12-31`,
        false, // requestCompressedJson
        false, // cacheCompressedJson
      );

      // Should fetch from API when cache miss
      expect(statsApiClient.getStats).toHaveBeenCalled();

      // Should cache the fetched data
      expect(setCachedStats).toHaveBeenCalled();
    });

    it('should use cached data when available and valid', async () => {
      const startDate = yearStart(pastYear);
      const endDate = yearEnd(pastYear);

      // Mock cache hit
      const mockCachedData = {
        recordDeltaDataAdded: {},
        recordSnapshotDataAdded: {},
        usageDeltaData: {},
        usageSnapshotData: {},
      };

      getCachedStats.mockResolvedValue({
        data: mockCachedData,
        serverFetchTimestamp: Date.now() - 1000,
        year: pastYear,
        refreshQueued: false,
        isExpired: false,
      });

      const result = await fetchStatsWithYearlyBlocks({
        communityId: mockCommunityId,
        dashboardType: mockDashboardType,
        startDate,
        endDate,
        dateBasis: mockDateBasis,
        currentStats: [],
      });

      // Should check cache
      expect(getCachedStats).toHaveBeenCalled();

      // Should NOT call API when cache hit
      expect(statsApiClient.getStats).not.toHaveBeenCalled();

      // Should NOT set cache again (already cached)
      expect(setCachedStats).not.toHaveBeenCalled();

      // Cached payload is merged into yearly stats with a year property
      expect(result.stats).toEqual([
        expect.objectContaining({
          ...mockCachedData,
          year: pastYear,
        }),
      ]);
    });

    it('should fetch from API when cache miss for current year', async () => {
      const startDate = yearStart(currentYear);
      const endDate = yearEnd(currentYear);

      // Mock cache miss
      getCachedStats.mockResolvedValue(null);

      // Mock API response (override default)
      const mockStats = {
        recordDeltaDataAdded: { global: { records: [] } },
        recordSnapshotDataAdded: { global: { records: [] } },
        usageDeltaData: { global: { downloads: [] } },
        usageSnapshotData: { global: { downloads: [] } },
      };
      statsApiClient.getStats.mockResolvedValueOnce(mockStats);

      const result = await fetchStatsWithYearlyBlocks({
        communityId: mockCommunityId,
        dashboardType: mockDashboardType,
        startDate,
        endDate,
        dateBasis: mockDateBasis,
        currentStats: [],
      });

      // Should check cache first
      expect(getCachedStats).toHaveBeenCalled();

      // Should fetch from API
      expect(statsApiClient.getStats).toHaveBeenCalledWith(
        mockCommunityId,
        mockDashboardType,
        `${currentYear}-01-01`,
        `${currentYear}-12-31`,
        mockDateBasis,
        false, // requestCompressedJson
      );

      // Should cache the result with year information
      expect(setCachedStats).toHaveBeenCalledWith(
        mockCommunityId,
        mockDashboardType,
        mockStats,
        mockDateBasis,
        `${currentYear}-01-01`,
        `${currentYear}-12-31`,
        currentYear,
        false, // compressionEnabled (default from empty dashboardConfig)
      );
      expect(result.stats).toEqual([
        expect.objectContaining({
          ...mockStats,
          year: currentYear,
        }),
      ]);
    });

    it('should fetch from API when cache miss for past year', async () => {
      const startDate = yearStart(pastYear);
      const endDate = yearEnd(pastYear);

      // Mock cache miss
      getCachedStats.mockResolvedValue(null);

      // Mock API response
      const mockStats = {
        recordDeltaDataAdded: {},
        recordSnapshotDataAdded: {},
        usageDeltaData: {},
        usageSnapshotData: {},
      };
      statsApiClient.getStats.mockResolvedValueOnce(mockStats);

      await fetchStatsWithYearlyBlocks({
        communityId: mockCommunityId,
        dashboardType: mockDashboardType,
        startDate,
        endDate,
        dateBasis: mockDateBasis,
        currentStats: [],
      });

      // Should cache with past year (no serverFetchTimestamp for past years)
      expect(setCachedStats).toHaveBeenCalledWith(
        mockCommunityId,
        mockDashboardType,
        mockStats,
        mockDateBasis,
        `${pastYear}-01-01`,
        `${pastYear}-12-31`,
        pastYear,
        false, // compressionEnabled (default from empty dashboardConfig)
      );
    });

    it('should set currentYearLastUpdated from cache for current year', async () => {
      const startDate = yearStart(currentYear);
      const endDate = yearEnd(currentYear);
      const mockServerFetchTime = Date.now() - 5000; // 5 seconds ago

      // Mock cache hit with server fetch timestamp
      getCachedStats.mockResolvedValue({
        data: {
          recordDeltaDataAdded: {},
          recordSnapshotDataAdded: {},
          usageDeltaData: {},
          usageSnapshotData: {},
        },
        serverFetchTimestamp: mockServerFetchTime,
        year: currentYear,
        refreshQueued: false,
        isExpired: false,
      });

      const result = await fetchStatsWithYearlyBlocks({
        communityId: mockCommunityId,
        dashboardType: mockDashboardType,
        startDate,
        endDate,
        dateBasis: mockDateBasis,
        currentStats: [],
      });

      expect(result.currentYearLastUpdated).toBe(mockServerFetchTime);
    });

    it('should treat cached years as stale when a background refresh is queued', async () => {
      const startDate = yearStart(pastYear);
      const endDate = yearEnd(pastYear);
      const onStateChange = jest.fn();

      // TTL-expired cache hit: worker returns data immediately and queues UPDATE
      getCachedStats.mockResolvedValue({
        data: {
          recordDeltaDataAdded: {},
          recordSnapshotDataAdded: {},
          usageDeltaData: {},
          usageSnapshotData: {},
        },
        serverFetchTimestamp: Date.now() - 1000,
        year: pastYear,
        refreshQueued: true,
        isExpired: true,
      });

      await fetchStatsWithYearlyBlocks({
        communityId: mockCommunityId,
        dashboardType: mockDashboardType,
        startDate,
        endDate,
        dateBasis: mockDateBasis,
        currentStats: [],
        onStateChange,
        isMounted: () => true,
      });

      // Cache hit + refreshQueued should paint immediately in "updating" state
      expect(onStateChange).toHaveBeenCalledWith(
        expect.objectContaining({
          isLoading: false,
          isUpdating: true,
          refreshingYears: [pastYear],
        }),
      );
    });

    it('updateStatsFromCache replaces an existing year instead of keeping stale data', () => {
      // Background CACHE_UPDATED must replace in-memory year blocks, not merge-skip them
      const staleYear = {
        year: pastYear,
        recordDeltaDataAdded: { stale: true },
      };
      const otherYear = {
        year: pastYear - 1,
        recordDeltaDataAdded: { keep: true },
      };
      const freshYearData = {
        recordDeltaDataAdded: { fresh: true },
      };

      const result = updateStatsFromCache(
        [otherYear, staleYear],
        freshYearData,
        pastYear,
      );

      expect(result).toEqual([
        otherYear,
        {
          ...freshYearData,
          year: pastYear,
        },
      ]);
    });

    it('should set currentYearLastUpdated from API fetch for current year', async () => {
      const startDate = yearStart(currentYear);
      const endDate = yearEnd(currentYear);

      // Mock cache miss
      getCachedStats.mockResolvedValue(null);

      // Mock API response - override the default mock for this test
      const mockStats = {
        recordDeltaDataAdded: {},
        recordSnapshotDataAdded: {},
        usageDeltaData: {},
        usageSnapshotData: {},
      };

      // Restore the spy and set up a fresh mock for this test
      if (statsApiClient.getStats.mockRestore) {
        statsApiClient.getStats.mockRestore();
      }
      jest.spyOn(statsApiClient, 'getStats').mockResolvedValue(mockStats);

      const beforeFetch = Date.now();
      const result = await fetchStatsWithYearlyBlocks({
        communityId: mockCommunityId,
        dashboardType: mockDashboardType,
        startDate,
        endDate,
        dateBasis: mockDateBasis,
        currentStats: [],
      });
      const afterFetch = Date.now();

      // Verify API was called
      expect(statsApiClient.getStats).toHaveBeenCalled();

      // Should have currentYearLastUpdated set from server fetch
      expect(result.currentYearLastUpdated).toBeGreaterThanOrEqual(beforeFetch);
      expect(result.currentYearLastUpdated).toBeLessThanOrEqual(afterFetch);
    });

    it('should handle mixed cache hits and misses', async () => {
      const startDate = yearStart(pastYear);
      const endDate = yearEnd(currentYear);

      // Mock cache hit for past year, miss for current year
      const mockCachedPastData = {
        recordDeltaDataAdded: { fromCache: true },
        recordSnapshotDataAdded: {},
        usageDeltaData: {},
        usageSnapshotData: {},
      };

      getCachedStats
        .mockResolvedValueOnce({
          data: mockCachedPastData,
          serverFetchTimestamp: null,
          year: pastYear,
          refreshQueued: false,
          isExpired: false,
        })
        .mockResolvedValueOnce(null); // Cache miss for current year

      // Mock API response for current year
      const mockStats = {
        recordDeltaDataAdded: { fromApi: true },
        recordSnapshotDataAdded: {},
        usageDeltaData: {},
        usageSnapshotData: {},
      };
      statsApiClient.getStats.mockResolvedValueOnce(mockStats);

      const result = await fetchStatsWithYearlyBlocks({
        communityId: mockCommunityId,
        dashboardType: mockDashboardType,
        startDate,
        endDate,
        dateBasis: mockDateBasis,
        currentStats: [],
      });

      // Should check cache for both blocks
      expect(getCachedStats).toHaveBeenCalledTimes(2);

      // Should only fetch API for current year
      expect(statsApiClient.getStats).toHaveBeenCalledTimes(1);

      // Should cache the current year data
      expect(setCachedStats).toHaveBeenCalledTimes(1);
      expect(setCachedStats).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        currentYear, // Should cache with current year
        false, // compressionEnabled (default from empty dashboardConfig)
      );
      expect(result.stats.map((block) => block.year)).toEqual([
        pastYear,
        currentYear,
      ]);
    });

    it('should not update lastUpdated when all data is cached', async () => {
      const startDate = yearStart(pastYear);
      const endDate = yearEnd(pastYear);

      // No missing blocks - all data already in memory
      const mockCurrentStats = [
        {
          year: pastYear,
          recordDeltaDataAdded: {},
          recordSnapshotDataAdded: {},
          usageDeltaData: {},
          usageSnapshotData: {},
        },
      ];

      const result = await fetchStatsWithYearlyBlocks({
        communityId: mockCommunityId,
        dashboardType: mockDashboardType,
        startDate,
        endDate,
        dateBasis: mockDateBasis,
        currentStats: mockCurrentStats,
      });

      // Should not check cache (no missing blocks)
      expect(getCachedStats).not.toHaveBeenCalled();

      // Should not fetch from API
      expect(statsApiClient.getStats).not.toHaveBeenCalled();

      // Should not update lastUpdated
      expect(result.lastUpdated).toBeUndefined();
      expect(result.currentYearLastUpdated).toBeUndefined();
      expect(result.stats).toBe(mockCurrentStats);
    });

    it('should call getCachedStats with correct parameters', async () => {
      const startDate = yearStart(currentYear);
      const endDate = yearEnd(currentYear);

      getCachedStats.mockResolvedValue(null);
      statsApiClient.getStats.mockResolvedValue({
        recordDeltaDataAdded: {},
        recordSnapshotDataAdded: {},
        usageDeltaData: {},
        usageSnapshotData: {},
      });

      await fetchStatsWithYearlyBlocks({
        communityId: mockCommunityId,
        dashboardType: mockDashboardType,
        startDate,
        endDate,
        dateBasis: mockDateBasis,
        currentStats: [],
      });

      expect(getCachedStats).toHaveBeenCalledWith(
        mockCommunityId,
        mockDashboardType,
        mockDateBasis,
        `${currentYear}-01-01`,
        `${currentYear}-12-31`,
        false, // requestCompressedJson
        false, // cacheCompressedJson
      );
    });

    it('should handle cache errors gracefully', async () => {
      const startDate = yearStart(currentYear);
      const endDate = yearEnd(currentYear);

      // Mock cache error - getCachedStats returns null on error (doesn't throw)
      getCachedStats.mockResolvedValue(null);

      // Mock API response
      const mockStats = {
        recordDeltaDataAdded: {},
        recordSnapshotDataAdded: {},
        usageDeltaData: {},
        usageSnapshotData: {},
      };
      statsApiClient.getStats.mockResolvedValueOnce(mockStats);

      // Should not throw, but fall back to API
      const result = await fetchStatsWithYearlyBlocks({
        communityId: mockCommunityId,
        dashboardType: mockDashboardType,
        startDate,
        endDate,
        dateBasis: mockDateBasis,
        currentStats: [],
      });

      // Should return result
      expect(result).toBeDefined();

      // Should check cache first
      expect(getCachedStats).toHaveBeenCalled();

      // Should fall back to API when cache fails/returns null
      expect(statsApiClient.getStats).toHaveBeenCalled();
    });
  });
});
