// Part of the Invenio-Stats-Dashboard extension for InvenioRDM
// Copyright (C) 2025 Mesh Research
//
// Invenio-Stats-Dashboard is free software; you can redistribute it and/or modify
// it under the terms of the MIT License; see LICENSE file for more details.

/**
 * Normalize a CSS color string to `#rrggbb`, or return null if unparseable.
 *
 * @param {string} value - Hex or `rgb()`/`rgba()` color from getComputedStyle.
 * @returns {string|null}
 */
export const toHexColor = (value) => {
  if (!value || typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const hexMatch = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const hex = hexMatch[1];
    if (hex.length === 3) {
      return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`.toLowerCase();
    }
    return `#${hex.toLowerCase()}`;
  }

  const rgbMatch = trimmed.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i,
  );
  if (rgbMatch) {
    const toChannel = (n) => {
      const hex = Math.min(255, Math.max(0, Math.round(Number(n)))).toString(16);
      return hex.length === 1 ? `0${hex}` : hex;
    };
    return `#${toChannel(rgbMatch[1])}${toChannel(rgbMatch[2])}${toChannel(rgbMatch[3])}`;
  }

  return null;
};

/**
 * Parse `#rrggbb` into an RGB triple.
 *
 * @param {string} hex
 * @returns {{r: number, g: number, b: number}|null}
 */
const hexToRgb = (hex) => {
  const normalized = toHexColor(hex);
  if (!normalized) {
    return null;
  }
  const raw = normalized.slice(1);
  return {
    r: parseInt(raw.slice(0, 2), 16),
    g: parseInt(raw.slice(2, 4), 16),
    b: parseInt(raw.slice(4, 6), 16),
  };
};

/**
 * @param {{r: number, g: number, b: number}} rgb
 * @returns {string}
 */
const rgbToHex = ({ r, g, b }) => {
  const toChannel = (n) => {
    const hex = Math.min(255, Math.max(0, Math.round(n))).toString(16);
    return hex.length === 1 ? `0${hex}` : hex;
  };
  return `#${toChannel(r)}${toChannel(g)}${toChannel(b)}`;
};

const clamp01 = (n) => Math.min(1, Math.max(0, n));

const normalizeHue = (h) => ((h % 360) + 360) % 360;

/**
 * Convert hex to HSL (h in degrees 0–360, s/l in 0–1).
 *
 * @param {string} hex
 * @returns {{h: number, s: number, l: number}|null}
 */
export const hexToHsl = (hex) => {
  const rgb = hexToRgb(hex);
  if (!rgb) {
    return null;
  }
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h *= 60;
  }

  return { h, s, l };
};

/**
 * Convert HSL to `#rrggbb`.
 *
 * @param {number} h - Hue in degrees.
 * @param {number} s - Saturation 0–1.
 * @param {number} l - Lightness 0–1.
 * @returns {string}
 */
export const hslToHex = (h, s, l) => {
  const hh = normalizeHue(h) / 360;
  const ss = clamp01(s);
  const ll = clamp01(l);

  if (ss === 0) {
    const v = Math.round(ll * 255);
    return rgbToHex({ r: v, g: v, b: v });
  }

  const hue2rgb = (p, q, t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  const q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss;
  const p = 2 * ll - q;

  return rgbToHex({
    r: hue2rgb(p, q, hh + 1 / 3) * 255,
    g: hue2rgb(p, q, hh) * 255,
    b: hue2rgb(p, q, hh - 1 / 3) * 255,
  });
};

/**
 * Euclidean RGB distance (0–~441).
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export const colorDistance = (a, b) => {
  const rgbA = hexToRgb(a);
  const rgbB = hexToRgb(b);
  if (!rgbA || !rgbB) {
    return Number.POSITIVE_INFINITY;
  }
  const dr = rgbA.r - rgbB.r;
  const dg = rgbA.g - rgbB.g;
  const db = rgbA.b - rgbB.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
};

/**
 * Lightens and desaturates a hex color by mixing with white and gray.
 *
 * @param {string} hex - Hex color string (e.g., "#c95f22")
 * @param {number} whiteMix - Amount to mix with white (0-1, default 0.3)
 * @param {number} grayMix - Amount to mix with gray for desaturation (0-1, default 0.05)
 * @returns {string} Modified hex color string
 */
export const lightenAndDesaturate = (hex, whiteMix = 0.3, grayMix = 0.05) => {
  const rgb = hexToRgb(hex);
  if (!rgb) {
    return hex;
  }
  const { r, g, b } = rgb;
  const gray = Math.round((r + g + b) / 3);

  return rgbToHex({
    r: r * (1 - whiteMix - grayMix) + 255 * whiteMix + gray * grayMix,
    g: g * (1 - whiteMix - grayMix) + 255 * whiteMix + gray * grayMix,
    b: b * (1 - whiteMix - grayMix) + 255 * whiteMix + gray * grayMix,
  });
};

/**
 * Hue offsets for a chart-friendly harmony from one seed:
 * seed, near-analogous, split-complementary, triadic, complement.
 *
 * @type {number[]}
 */
const HARMONY_HUE_OFFSETS = [0, 40, -40, 155, 205, 120, 240, 180];

/** Small lightness jitter so neighboring hues stay distinguishable. */
const HARMONY_LIGHTNESS_JITTER = [0, 0.04, -0.04, 0.02, -0.03, 0.05, -0.05, 0.01];

/**
 * Auto-generate a varied, harmonious hex palette from a seed color.
 *
 * Rotates hue in HSL (analogous + split-complementary + triadic + complement)
 * while clamping saturation/lightness into a chart-readable range.
 *
 * @param {string} seedHex - Seed color (`#rrggbb`).
 * @param {number} [count=8] - Number of colors to generate.
 * @returns {string[]} Hex colors.
 */
export const generateHarmoniousPalette = (seedHex, count = 8) => {
  const hsl = hexToHsl(seedHex);
  if (!hsl) {
    return [];
  }

  // Keep series colors punchy enough for charts on a light background.
  const baseS = Math.max(0.38, Math.min(0.72, hsl.s || 0.45));
  const baseL = Math.max(0.3, Math.min(0.52, hsl.l || 0.4));

  return Array.from({ length: count }, (_, index) => {
    const offset = HARMONY_HUE_OFFSETS[index % HARMONY_HUE_OFFSETS.length];
    const dl = HARMONY_LIGHTNESS_JITTER[index % HARMONY_LIGHTNESS_JITTER.length];
    const ds = index % 3 === 0 ? 0 : -0.04;
    return hslToHex(
      normalizeHue(hsl.h + offset),
      clamp01(baseS + ds),
      clamp01(baseL + dl),
    );
  });
};

/**
 * Prefer distinct theme tokens, then fill from a seed-derived harmony.
 *
 * @param {string[]} preferred - Theme colors to try first.
 * @param {string} seedHex - Seed for harmony generation.
 * @param {number} count
 * @param {number} [minDistance=48] - Minimum RGB distance to treat colors as distinct.
 * @returns {string[]}
 */
export const buildDistinctPalette = (
  preferred,
  seedHex,
  count,
  minDistance = 48,
) => {
  const result = [];
  const tryAdd = (hex) => {
    const normalized = toHexColor(hex);
    if (!normalized) {
      return;
    }
    if (result.some((existing) => colorDistance(existing, normalized) < minDistance)) {
      return;
    }
    result.push(normalized);
  };

  preferred.forEach(tryAdd);
  generateHarmoniousPalette(seedHex, count + preferred.length).forEach(tryAdd);

  return result.slice(0, count);
};

const COMMUNITY_COLOR_VARS = {
  primary: "--community-primary",
  secondary: "--community-secondary",
  accent: "--community-accent",
  textAccent: "--community-text-accent",
};

/**
 * Read community theme color tokens from `#stats-dashboard` (or a given root).
 *
 * @param {Element|null} [root] - Element with `--community-*` custom properties.
 * @returns {{primary: string, secondary: string, accent: string, textAccent: string}|null}
 */
export const readCommunityThemeColors = (root = null) => {
  if (typeof document === "undefined") {
    return null;
  }
  const el = root || document.getElementById("stats-dashboard");
  if (!el) {
    return null;
  }

  const style = getComputedStyle(el);
  const primary = toHexColor(style.getPropertyValue(COMMUNITY_COLOR_VARS.primary));
  if (!primary) {
    return null;
  }

  const secondary =
    toHexColor(style.getPropertyValue(COMMUNITY_COLOR_VARS.secondary)) || primary;
  const accent =
    toHexColor(style.getPropertyValue(COMMUNITY_COLOR_VARS.accent)) || secondary;
  const textAccent =
    toHexColor(style.getPropertyValue(COMMUNITY_COLOR_VARS.textAccent)) ||
    secondary;

  return { primary, secondary, accent, textAccent };
};

/**
 * Pair generated hexes with Semantic UI color names from the default palette.
 *
 * Metric-selector buttons use `color={CHART_COLORS.primary[i][0]}`; keeping the
 * stock names (`blue`, `red`, …) lets Less remap those classes via CSS vars.
 *
 * @param {Array<[string, string]>} defaultPairs
 * @param {string[]} hexes
 * @returns {Array<[string, string]>}
 */
const pairWithSemanticNames = (defaultPairs, hexes) =>
  hexes.map((hex, index) => {
    const name = defaultPairs[index]?.[0] || `theme-${index}`;
    return [name, hex];
  });

/**
 * Write `--stats-chart-{semanticName}` custom properties for button Less rules.
 *
 * @param {Element|null} root
 * @param {Array<[string, string]>} primaryPairs - `[semanticName, hex]` rows.
 */
export const applyChartButtonColorVars = (root, primaryPairs) => {
  if (!root || !primaryPairs?.length) {
    return;
  }
  primaryPairs.forEach(([name, hex]) => {
    if (name && hex) {
      root.style.setProperty(`--stats-chart-${name}`, hex);
    }
  });
};

/**
 * Build CHART_COLORS-shaped palettes from community theme tokens.
 *
 * Uses distinct theme colors when available, then fills remaining slots from an
 * HSL-harmony palette seeded by primary (so collapsed geopattern themes still
 * get varied series colors). Preserves Semantic UI color names so chart metric
 * buttons stay in sync with series colors.
 *
 * @param {object} defaultColors - Default `CHART_COLORS`-shaped object.
 * @param {Element|null} [root]
 * @returns {object} Palette object with `primary`, `secondary`, and `pastel` arrays.
 */
export const buildThemedChartColors = (defaultColors, root = null) => {
  const theme = readCommunityThemeColors(root);
  if (!theme || !defaultColors) {
    return defaultColors;
  }

  const slotCount = defaultColors.primary.length;
  const hexes = buildDistinctPalette(
    [theme.primary, theme.secondary, theme.accent, theme.textAccent],
    theme.primary,
    slotCount,
  );

  const primary = pairWithSemanticNames(defaultColors.primary, hexes);

  return {
    primary,
    secondary: pairWithSemanticNames(
      defaultColors.secondary,
      hexes.map((hex) => lightenAndDesaturate(hex, 0.15, 0.05)),
    ),
    pastel: pairWithSemanticNames(
      defaultColors.pastel,
      hexes
        .slice(0, defaultColors.pastel.length)
        .map((hex) => lightenAndDesaturate(hex, 0.85, 0.05)),
    ),
  };
};
