<!-- This file is part of Invenio Stats Dashboard. -->
<!-- Copyright (C) 2024-2026 Mesh Research. -->

# Changes

## 0.11.4 (2026-12-22)

- **Security**: Upgrade wcmatch dev dependency to v13.

## 0.11.3 (2026-12-18)

- **Security**: Ensure vulnerable orjson is excluded from dependencies.

## 0.11.2 (2026-12-17)

- **Testing**:
  - **config**: Update pytest fixture registration.
  - **users**: Add memberships to user fixture profile shape.

## 0.11.1 (2026-12-16)

- **Rebuild community events**: Add a service method and CLI command to drop one
  community's `added` and `removed` events, recreate `added` events for records
  currently in that community, then re-aggregate stats and regenerate the Redis
  cache for that community. The command requires `--yes-i-know`.
- **Theme**: Minor tweaks to filter selector layout/markup and refresh button
  community theming.

## 0.11.0 (2026-12-15)

- **Backdating community inclusion events**: Add service method and cli to
  backdate community event dates
  - Allows for cases like importing records with back-dated creation/inclusion
    history, where we want to push back the dates for the community event
    records that were initially recorded.
  - Includes
    - a CLI command as well as
    - a new CommunityStatsService.backdate_record_community_events() method
    - updates to the update_community_events_created_date function to include
      updating the event_date as well as the record_created_date
    - related tests and test fixture updates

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
