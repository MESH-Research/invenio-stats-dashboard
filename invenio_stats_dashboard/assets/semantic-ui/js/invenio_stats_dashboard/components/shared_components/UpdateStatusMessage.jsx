/**
 * Part of Invenio-Stats-Dashboard
 * Copyright (C) 2025 Mesh Research
 *
 * Invenio-Stats-Dashboard is free software; you can redistribute it and/or modify
 * it under the terms of the MIT License; see LICENSE file for more details.
 */

import React from "react";
import { Button, Icon, Loader } from "semantic-ui-react";
import { i18next } from "@translations/invenio_stats_dashboard/i18next";
import { formatCacheTimestamp } from "../../utils/dates";
import PropTypes from "prop-types";

/**
 * Component to display update status messages for the stats dashboard
 * Shows "last updated" with timestamp, and "updating" message while updating.
 * When `onRefresh` is provided, the last-updated control acts as a manual
 * refresh trigger (disabled while a refresh is already in flight).
 * After a background refresh fails, `hasUpdateError` shows "Update error" in
 * the same slot as the spinner once updating has finished.
 */
const UpdateStatusMessage = ({
  isUpdating,
  lastUpdated,
  isLoading,
  hasUpdateError = false,
  onRefresh = null,
  className = "",
  size = "small",
}) => {
  if (!isUpdating && !lastUpdated && !hasUpdateError) {
    return null;
  }

  const showUpdating = !isLoading && isUpdating;
  const showUpdateError = !isLoading && !isUpdating && hasUpdateError;
  const canRefresh = typeof onRefresh === "function" && !isUpdating && !isLoading;
  const timestampLabel = i18next.t("Last updated: {{timestamp}}", {
    timestamp: formatCacheTimestamp(lastUpdated),
  });

  return (
    <section
      className={`stats-update-status rel-mt-1 ${className}`}
      data-testid="update-status-message"
    >
      {lastUpdated && (
        <div className="stats-last-updated-container">
          {canRefresh ? (
            <Button
              type="button"
              basic
              compact
              fluid
              size={size}
              className="m-0 pt-10 pb-10"
              onClick={onRefresh}
              title={i18next.t("Refresh statistics")}
              aria-label={i18next.t("Refresh statistics. {{timestamp}}", {
                timestamp: formatCacheTimestamp(lastUpdated),
              })}
            >
              <Icon name="sync alternate" />
              <span className="stats-last-updated-text">{timestampLabel}</span>
            </Button>
          ) : (
            <>
              <Icon name={isUpdating ? "sync alternate" : "clock outline"} />
              <span className="stats-last-updated-text">{timestampLabel}</span>
            </>
          )}
        </div>
      )}
      {showUpdating && (
        <div className="stats-updating-container">
          <Loader active inline size="mini" />
          <span className="stats-updating-text">{i18next.t("Updating data...")}</span>
        </div>
      )}
      {showUpdateError && (
        <div className="stats-updating-container" role="status">
          <Icon name="exclamation triangle" color="red" />
          <span className="stats-updating-text red">{i18next.t("Update error")}</span>
        </div>
      )}
    </section>
  );
};

UpdateStatusMessage.propTypes = {
  isUpdating: PropTypes.bool,
  isLoading: PropTypes.bool,
  hasUpdateError: PropTypes.bool,
  lastUpdated: PropTypes.number,
  onRefresh: PropTypes.func,
  className: PropTypes.string,
  size: PropTypes.oneOf(["mini", "tiny", "small", "large", "big", "huge", "massive"]),
};

export { UpdateStatusMessage };
