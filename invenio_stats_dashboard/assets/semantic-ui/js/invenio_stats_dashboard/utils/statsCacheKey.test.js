// Part of the Invenio-Stats-Dashboard extension for InvenioRDM
// Copyright (C) 2025 Mesh Research
//
// Invenio-Stats-Dashboard is free software; you can redistribute it and/or modify
// it under the terms of the MIT License; see LICENSE file for more details.

import { generateCacheKey } from "./statsCacheKey";

describe("generateCacheKey", () => {
  it("should generate cache keys with community ID and dates", () => {
    const key = generateCacheKey(
      "test-community-123",
      "community",
      "added",
      "2024-01-01",
      "2024-01-31",
    );
    expect(key).toBe("isd_test-com_community_added_2024-01-01_2024-01-31");
  });

  it("should handle null dates in cache key generation", () => {
    const key = generateCacheKey("test-community", "community", "added", null, null);
    expect(key).toBe("isd_test-com_community_added_default_default");
  });
});
