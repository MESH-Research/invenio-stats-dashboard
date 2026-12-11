/**
 * Part of Invenio-Stats-Dashboard
 * Copyright (C) 2025 Mesh Research
 *
 * Invenio-Stats-Dashboard is free software; you can redistribute it and/or modify
 * it under the terms of the MIT License; see LICENSE file for more details.
 */

import {
  findMissingBlocks,
  mergeYearlyStats,
  replaceYearlyStats,
} from './yearlyBlockManager';

describe('yearlyBlockManager', () => {
  describe('findMissingBlocks', () => {
    it('returns yearly blocks not already present in currentStats', () => {
      const missing = findMissingBlocks(
        new Date(Date.UTC(2024, 0, 1)),
        new Date(Date.UTC(2025, 5, 1)),
        [{ year: 2024 }],
      );

      expect(missing).toHaveLength(1);
      expect(missing[0].year).toBe(2025);
      expect(missing[0].startDate.toISOString()).toBe('2025-01-01T00:00:00.000Z');
      expect(missing[0].endDate.toISOString()).toBe('2025-12-31T00:00:00.000Z');
    });
  });

  describe('mergeYearlyStats', () => {
    it('adds only years that are not already present', () => {
      const merged = mergeYearlyStats(
        [{ year: 2024, value: 'old' }],
        [
          { year: 2024, value: 'ignored' },
          { year: 2025, value: 'new' },
        ],
      );

      expect(merged).toEqual([
        { year: 2024, value: 'old' },
        { year: 2025, value: 'new' },
      ]);
    });
  });

  describe('replaceYearlyStats', () => {
    it('replaces an existing year and inserts missing years', () => {
      const replaced = replaceYearlyStats(
        [
          { year: 2023, value: 'keep' },
          { year: 2024, value: 'stale' },
        ],
        [{ year: 2024, value: 'fresh' }, { year: 2025, value: 'new' }],
      );

      expect(replaced).toEqual([
        { year: 2023, value: 'keep' },
        { year: 2024, value: 'fresh' },
        { year: 2025, value: 'new' },
      ]);
    });

    it('returns current stats when there is nothing to replace', () => {
      const current = [{ year: 2024, value: 'same' }];
      expect(replaceYearlyStats(current, [])).toBe(current);
      expect(replaceYearlyStats(current, null)).toBe(current);
    });
  });
});
