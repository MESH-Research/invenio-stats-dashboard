// Part of the Invenio-Stats-Dashboard extension for InvenioRDM
// Copyright (C) 2025 Mesh Research
//
// Invenio-Stats-Dashboard is free software; you can redistribute it and/or modify
// it under the terms of the MIT License; see LICENSE file for more details.

import {
  applyChartButtonColorVars,
  buildThemedChartColors,
} from "./utils/colorHelpers";

export const DASHBOARD_TYPES = {
  GLOBAL: "global",
  COMMUNITY: "community",
};

export const RECORD_START_BASES = {
  ADDED: "added",
  CREATED: "created",
  PUBLISHED: "published",
};

// Default (global / non-community) color arrays for charts and visualizations
export const DEFAULT_CHART_COLORS = {
  // Main color palette
  primary: [
    ["blue", "#276f86"], // Blue teal
    ["red", "#b54f1e"], // Red
    ["teal", "#547d7d"], // Teal
    ["purple", "#581c87"], // Purple
    ["yellow", "#b29017"], // Yellow
    ["green", "#1C4036"], // Dark green
    ["olive", "#6c7839"], // Olive
    ["grey", "#808080"], // Grey
  ],

  // Alternative color palette
  secondary: [
    ["blue", "#3189a2"], // Lighter blue teal
    ["red", "#c95f22"], // Lighter red
    ["teal", "#669999"], // Lighter teal
    ["purple", "#6b2ca3"], // Lighter purple
    ["yellow", "#c8a41b"], // Lighter yellow
    ["green", "#2c5c4c"], // Lighter green
    ["olive", "#7c8a43"], // Lighter olive
    ["grey", "#b8b8b8"], // Lighter grey
  ],

  // Pastel color palette
  pastel: [
    ["green", "#e8f0ee"], // Pastel green
    ["teal", "#e6efef"], // Pastel teal
    ["purple", "#efe6f0"], // Pastel purple
    ["olive", "#f0f1e6"], // Pastel olive
    ["yellow", "#f5f0e6"], // Pastel yellow
    ["blue", "#e6f0f5"], // Pastel blue teal
    ["red", "#f5e6e0"], // Pastel red
  ],
};

let _themedChartColorsCache = null;

/**
 * Return chart palettes, themed from `--community-*` CSS variables when present.
 *
 * Cached after first successful read so multi-displays share one palette.
 *
 * @returns {typeof DEFAULT_CHART_COLORS}
 */
export const getChartColors = () => {
  if (_themedChartColorsCache) {
    return _themedChartColorsCache;
  }
  const themed = buildThemedChartColors(DEFAULT_CHART_COLORS);
  const colors = themed || DEFAULT_CHART_COLORS;
  const dashboardRoot =
    typeof document !== "undefined"
      ? document.getElementById("stats-dashboard")
      : null;
  // Avoid caching defaults before `#stats-dashboard` exists (theme tokens unset yet).
  if (typeof document === "undefined" || dashboardRoot) {
    _themedChartColorsCache = colors;
    if (dashboardRoot) {
      // Sync Semantic UI button classes (blue/red/…) with the active chart palette.
      applyChartButtonColorVars(dashboardRoot, colors.primary);
    }
  }
  return colors;
};

/** Clear themed chart-color cache (tests / theme hot-reload). */
export const clearChartColorsCache = () => {
  _themedChartColorsCache = null;
};

/**
 * Lazy chart colors: reads community theme tokens at access time when available.
 * Existing `CHART_COLORS.secondary` call sites pick up theming without edits.
 */
export const CHART_COLORS = new Proxy(DEFAULT_CHART_COLORS, {
  get(target, prop) {
    if (prop === "__esModule" || typeof prop === "symbol") {
      return target[prop];
    }
    const colors = getChartColors();
    if (prop in colors) {
      return colors[prop];
    }
    return target[prop];
  },
});

// UI Colors (CSS variables cover community pages; these remain global fallbacks)
export const UI_COLORS = {
  background: {
    primary: "#eff6f4",
    secondary: "#f8f9fa",
  },
  border: {
    primary: "#DEEEEA",
  },
  text: {
    primary: "#1d4136",
    secondary: "#1C4036",
  },
};

// Chart configuration constants
export const CHART_CONFIG = {
  defaultHeight: 400,
  defaultWidth: "100%",
  animationDuration: 1000,
  tooltipDelay: 200,
};

// Date range constants
export const DATE_RANGE = {
  defaultPeriod: "30days",
  maxHistoryYears: 15,
};

// Cached subcount key mapping
let _subcountKeyMapping = null;

// Generate subcount key mapping from frontend to backend dynamically
const getSubcountKeyMapping = (frontendKeys, allowedSubcounts = {}) => {
  if (_subcountKeyMapping && Object.keys(_subcountKeyMapping).length > 0) {
    return _subcountKeyMapping;
  }

  const mapping = {};

  console.log("allowedSubcounts:", allowedSubcounts);
  console.log("frontendKeys:", frontendKeys);

  allowedSubcounts.forEach((backendKey) => {
    // Remove "by_" prefix first, then convert snake_case to camelCase
    let frontendKey = backendKey
      .replace(/^by_/, "")
      .replace(/_([a-z])/g, (match, letter) => letter.toUpperCase());
    console.log(`Converting ${backendKey} -> ${frontendKey}`);

    // Handle special case for filePresence
    if (backendKey === "by_file_presence") {
      frontendKey = "filePresence";
    }

    // Check if this frontend key exists in availableBreakdowns
    if (frontendKeys.includes(frontendKey)) {
      console.log(`MATCH: ${frontendKey} -> ${backendKey}`);
      mapping[frontendKey] = backendKey;
    } else {
      console.log(`NO MATCH: ${frontendKey} not found in frontendKeys`);
    }
  });

  console.log("Final mapping:", mapping);

  _subcountKeyMapping = mapping;
  return mapping;
};

// Export getSubcountKeyMapping as a named export
export { getSubcountKeyMapping };

// Function to clear the subcount key mapping cache (for testing)
export const clearSubcountKeyMappingCache = () => {
  _subcountKeyMapping = {};
};

/**
 * Configuration map of data category names to arrays of IDs that should be treated as "other".
 * These IDs will be excluded from individual series display and merged into the "other" category.
 *
 * @type {Object<string, string[]>}
 */
export const OTHER_IDS_BY_CATEGORY = {
  publishers: ["unknown"],
  publishersByView: ["unknown"],
  publishersByDownload: ["unknown"],
  countries: ["imported"],
  countriesByView: ["imported"],
  countriesByDownload: ["imported"],
};

// Export all constants as a single object
export default {
  CHART_COLORS,
  UI_COLORS,
  CHART_CONFIG,
  DATE_RANGE,
  OTHER_IDS_BY_CATEGORY,
  getSubcountKeyMapping,
};
