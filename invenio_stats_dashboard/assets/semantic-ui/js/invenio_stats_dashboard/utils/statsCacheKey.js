// Part of the Invenio-Stats-Dashboard extension for InvenioRDM
// Copyright (C) 2025 Mesh Research
//
// Invenio-Stats-Dashboard is free software; you can redistribute it and/or modify
// it under the terms of the MIT License; see LICENSE file for more details.

/**
 * Build the IndexedDB cache key for a yearly stats block.
 *
 * Shared by the cache worker (storage owner) and the main-thread worker
 * manager (e.g. `forceRefreshCachedStats` stamping `params.cacheKey`).
 *
 * @param {string} communityId
 * @param {string} dashboardType
 * @param {string} [dateBasis="added"]
 * @param {string|null} [blockStartDate=null]
 * @param {string|null} [blockEndDate=null]
 * @returns {string}
 */
export const generateCacheKey = (
  communityId,
  dashboardType,
  dateBasis = "added",
  blockStartDate = null,
  blockEndDate = null,
) => {
  const communityIdShort = communityId ? communityId.substring(0, 8) : "global";
  const startDateShort = blockStartDate
    ? blockStartDate.substring(0, 10)
    : "default";
  const endDateShort = blockEndDate ? blockEndDate.substring(0, 10) : "default";
  return `isd_${communityIdShort}_${dashboardType}_${dateBasis}_${startDateShort}_${endDateShort}`;
};
