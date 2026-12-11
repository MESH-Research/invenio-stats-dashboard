<!-- This file is part of Invenio Stats Dashboard. -->
<!-- Copyright (C) 2024-2026 Mesh Research. -->

# Changes

## 0.10.1 (2026-12-11)

- **Index migration**: Ensure a memory limit short circuit during index
  migration aborts the migration run rather than failing silently (which could
  result in a wiped source index).

## 0.10.0 (2026-12-11)

- **Improved background refresh**:
  - Queue background refresh jobs more often
  - Ensure that refreshed data is presented without page refresh
  - Add proper handling of messages for refresh errors
  - Add proper handling of multiple simultaneous refresh requests

## 0.9.0 (2026-12-09)

- **Community theming**: Allow community dashboards to pick up
  community-specific theming if the community has any.

## 0.8.0 (2026-11-27)

**After several unnumbered releases not documented here**

- **Security**: Updated axios js dependency.

## 0.5.0

- Initial beta release.
