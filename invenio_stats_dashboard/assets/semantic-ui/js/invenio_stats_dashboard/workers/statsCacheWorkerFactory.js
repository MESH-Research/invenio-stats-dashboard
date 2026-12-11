/**
 * Part of Invenio-Stats-Dashboard
 * Copyright (C) 2025 Mesh Research
 *
 * Invenio-Stats-Dashboard is free software; you can redistribute it and/or modify
 * it under the terms of the MIT License; see LICENSE file for more details.
 *
 * Isolated so Jest can mock worker construction without parsing `import.meta`.
 */

/**
 * Create the stats cache Web Worker instance.
 *
 * @returns {Worker}
 */
export const createStatsCacheWorker = () =>
  new Worker(new URL("./statsCache.worker.js", import.meta.url), {
    type: "module",
  });
