# Part of the Invenio-Stats-Dashboard extension for InvenioRDM
# Copyright (C) 2026 Mesh Research
#
# Invenio-Stats-Dashboard is free software; you can redistribute it and/or modify
# it under the terms of the MIT License; see LICENSE file for more details.

"""Tests for the community-events backdate CLI command."""

from unittest.mock import patch

import arrow
from invenio_search.proxies import current_search_client
from invenio_search.utils import prefix_index

from invenio_stats_dashboard.cli import cli
from invenio_stats_dashboard.proxies import current_community_stats_service


def _search_added_events(record_id: str) -> list[dict]:
    """Return added community events for a record."""
    current_search_client.indices.refresh(index="*stats-community-events*")
    result = current_search_client.search(
        index=prefix_index("stats-community-events"),
        body={
            "query": {
                "bool": {
                    "must": [
                        {"term": {"record_id": record_id}},
                        {"term": {"event_type": "added"}},
                    ]
                }
            },
            "size": 20,
        },
    )
    return result["hits"]["hits"]


def test_backdate_record_community_events(
    running_app,
    db,
    search_clear,
    user_factory,
    minimal_community_factory,
    minimal_published_record_factory,
    record_metadata,
    create_stats_indices,
):
    """Records in one community get every added event backdated to created."""
    user = user_factory(email="backdate@example.com")
    community = minimal_community_factory(slug="backdate-coll", owner=user.user.id)
    extra_community = minimal_community_factory(
        slug="backdate-extra", owner=user.user.id
    )
    created = "2019-06-15T12:00:00+00:00"
    metadata = record_metadata().metadata_in
    metadata["created"] = created
    metadata["files"] = {"enabled": False}

    record = minimal_published_record_factory(
        metadata=metadata,
        community_list=[community.id, extra_community.id],
        update_community_event_dates=False,
    )
    record_id = str(record.id)
    current_search_client.indices.refresh(index="*rdmrecords-records*")

    before = _search_added_events(record_id)
    assert before
    assert any(
        not arrow.get(hit["_source"]["event_date"]) == arrow.get(created)
        for hit in before
    )

    summary = current_community_stats_service.backdate_record_community_events(
        community_id=community.id
    )

    assert summary["records_processed"] == 1
    assert summary["events_updated"] >= 1
    assert summary["updated_by_community"][community.id] >= 1
    assert summary["updated_by_community"][extra_community.id] >= 1
    assert summary["updated_by_community"]["global"] >= 1
    assert arrow.get(summary["earliest_created"]) == arrow.get(created)

    after = _search_added_events(record_id)
    assert after
    for hit in after:
        source = hit["_source"]
        assert arrow.get(source["event_date"]) == arrow.get(created)
        assert arrow.get(source["record_created_date"]) == arrow.get(created)


def test_backdate_dry_run_does_not_rebuild(
    running_app,
    db,
    search_clear,
    cli_runner,
    user_factory,
    minimal_community_factory,
    minimal_published_record_factory,
    record_metadata,
    create_stats_indices,
):
    """Dry run reports work without aggregating or writing cache."""
    user = user_factory(email="backdate-dry@example.com")
    community = minimal_community_factory(slug="backdate-dry", owner=user.user.id)
    created = "2018-01-02T00:00:00+00:00"
    metadata = record_metadata().metadata_in
    metadata["created"] = created
    metadata["files"] = {"enabled": False}
    record = minimal_published_record_factory(
        metadata=metadata,
        community_list=[community.id],
        update_community_event_dates=False,
    )
    current_search_client.indices.refresh(index="*rdmrecords-records*")
    before = _search_added_events(str(record.id))

    with (
        patch(
            "invenio_stats_dashboard.cli.community_events_cli."
            "current_community_stats_service.aggregate_stats"
        ) as mock_aggregate,
        patch(
            "invenio_stats_dashboard.cli.community_events_cli.CachedResponseService"
        ) as mock_cache_cls,
    ):
        result = cli_runner(
            cli,
            "community-events",
            "backdate",
            "--community-id",
            community.data["slug"],
            "--dry-run",
        )

    assert result.exit_code == 0
    assert "Dry run" in result.output
    assert "Would re-aggregate stats" in result.output
    mock_aggregate.assert_not_called()
    mock_cache_cls.assert_not_called()

    after = _search_added_events(str(record.id))
    assert [hit["_source"]["event_date"] for hit in after] == [
        hit["_source"]["event_date"] for hit in before
    ]


def test_backdate_rebuilds_stats_and_cache(
    running_app,
    db,
    search_clear,
    cli_runner,
    user_factory,
    minimal_community_factory,
    minimal_published_record_factory,
    record_metadata,
    create_stats_indices,
):
    """A full run backdates events, then aggregates and regenerates cache."""
    user = user_factory(email="backdate-full@example.com")
    community = minimal_community_factory(slug="backdate-full", owner=user.user.id)
    created = "2017-11-20T08:00:00+00:00"
    metadata = record_metadata().metadata_in
    metadata["created"] = created
    metadata["files"] = {"enabled": False}
    minimal_published_record_factory(
        metadata=metadata,
        community_list=[community.id],
        update_community_event_dates=False,
    )
    current_search_client.indices.refresh(index="*rdmrecords-records*")

    with (
        patch(
            "invenio_stats_dashboard.cli.community_events_cli."
            "current_community_stats_service.aggregate_stats"
        ) as mock_aggregate,
        patch(
            "invenio_stats_dashboard.cli.community_events_cli.CachedResponseService"
        ) as mock_cache_cls,
    ):
        mock_cache_cls.return_value.create.return_value = {
            "success": 1,
            "failed": 0,
            "skipped": 0,
            "errors": [],
        }
        result = cli_runner(
            cli,
            "community-events",
            "backdate",
            "--community-id",
            community.id,
            "--force",
        )

    assert result.exit_code == 0, result.output
    assert "Backdate, aggregation, and cache rebuild complete." in result.output
    mock_aggregate.assert_called()
    called_ids = mock_aggregate.call_args.kwargs["community_ids"]
    assert community.id in called_ids
    assert "global" in called_ids
    mock_cache_cls.return_value.create.assert_called_once()
    cache_kwargs = mock_cache_cls.return_value.create.call_args.kwargs
    assert cache_kwargs["overwrite"] is True
    assert cache_kwargs["years"] == "auto"
