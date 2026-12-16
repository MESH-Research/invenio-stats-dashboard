# Part of the Invenio-Stats-Dashboard extension for InvenioRDM
# Copyright (C) 2026 Mesh Research
#
# Invenio-Stats-Dashboard is free software; you can redistribute it and/or modify
# it under the terms of the MIT License; see LICENSE file for more details.

"""Tests for the community-events rebuild CLI command."""

from unittest.mock import patch

import arrow
from invenio_access.permissions import system_identity
from invenio_rdm_records.proxies import current_rdm_records
from invenio_search.proxies import current_search_client
from invenio_search.utils import prefix_index

from invenio_stats_dashboard.cli import cli
from invenio_stats_dashboard.proxies import current_community_stats_service


def _search_community_events(community_id: str) -> list[dict]:
    """Return add/remove events for one community.

    Args:
        community_id: Community UUID to search.

    Returns:
        Matching event hits.
    """
    current_search_client.indices.refresh(index="*stats-community-events*")
    result = current_search_client.search(
        index=prefix_index("stats-community-events"),
        body={
            "query": {
                "bool": {
                    "must": [
                        {"term": {"community_id": community_id}},
                        {"terms": {"event_type": ["added", "removed"]}},
                    ]
                }
            },
            "size": 50,
        },
    )
    return result["hits"]["hits"]


def test_rebuild_community_events_replaces_add_and_remove_history(
    running_app,
    db,
    search_clear,
    user_factory,
    minimal_community_factory,
    minimal_published_record_factory,
    record_metadata,
    create_stats_indices,
):
    """Rebuild drops one community's events and recreates current-member adds."""
    user = user_factory(email="rebuild@example.com")
    community = minimal_community_factory(slug="rebuild-coll", owner=user.user.id)
    extra_community = minimal_community_factory(
        slug="rebuild-extra", owner=user.user.id
    )
    created = "2019-06-15T12:00:00+00:00"
    metadata = record_metadata().metadata_in
    metadata["created"] = created
    metadata["files"] = {"enabled": False}

    kept = minimal_published_record_factory(
        metadata=metadata,
        community_list=[community.id, extra_community.id],
        update_community_event_dates=False,
    )
    departed = minimal_published_record_factory(
        metadata=metadata,
        community_list=[community.id],
        update_community_event_dates=False,
    )
    current_rdm_records.record_communities_service.remove(
        system_identity,
        departed.id,
        data={"communities": [{"id": community.id}]},
    )
    current_search_client.indices.refresh(index="*rdmrecords-records*")

    before = _search_community_events(community.id)
    assert any(hit["_source"]["event_type"] == "removed" for hit in before)
    extra_before = _search_community_events(extra_community.id)
    global_before = _search_community_events("global")

    summary = current_community_stats_service.rebuild_community_events(
        community_id=community.id
    )

    assert summary["records_processed"] == 1
    assert summary["events_created"] == 1
    assert summary["events_deleted"] >= 2
    assert arrow.get(summary["earliest_created"]) == arrow.get(created)

    after = _search_community_events(community.id)
    assert len(after) == 1
    source = after[0]["_source"]
    assert source["record_id"] == str(kept.id)
    assert source["event_type"] == "added"
    assert arrow.get(source["event_date"]) == arrow.get(created)
    assert source["is_deleted"] is False

    extra_after = _search_community_events(extra_community.id)
    assert [hit["_id"] for hit in extra_after] == [
        hit["_id"] for hit in extra_before
    ]
    global_after = _search_community_events("global")
    assert [hit["_id"] for hit in global_after] == [
        hit["_id"] for hit in global_before
    ]


def test_rebuild_requires_yes_flag(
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
    """CLI aborts without `--yes-i-know`."""
    user = user_factory(email="rebuild-confirm@example.com")
    community = minimal_community_factory(
        slug="rebuild-confirm", owner=user.user.id
    )
    metadata = record_metadata().metadata_in
    metadata["files"] = {"enabled": False}
    minimal_published_record_factory(
        metadata=metadata,
        community_list=[community.id],
        update_community_event_dates=False,
    )
    current_search_client.indices.refresh(index="*rdmrecords-records*")
    before = _search_community_events(community.id)

    result = cli_runner(
        cli,
        "community-events",
        "rebuild",
        "--community-id",
        community.id,
        input="n\n",
    )

    assert result.exit_code != 0
    after = _search_community_events(community.id)
    assert [hit["_id"] for hit in after] == [hit["_id"] for hit in before]


def test_rebuild_dry_run_does_not_rebuild(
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
    user = user_factory(email="rebuild-dry@example.com")
    community = minimal_community_factory(slug="rebuild-dry", owner=user.user.id)
    metadata = record_metadata().metadata_in
    metadata["created"] = "2018-01-02T00:00:00+00:00"
    metadata["files"] = {"enabled": False}
    minimal_published_record_factory(
        metadata=metadata,
        community_list=[community.id],
        update_community_event_dates=False,
    )
    current_search_client.indices.refresh(index="*rdmrecords-records*")
    before = _search_community_events(community.id)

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
            "rebuild",
            "--community-id",
            community.data["slug"],
            "--dry-run",
            "--yes-i-know",
        )

    assert result.exit_code == 0, result.output
    assert "Dry run" in result.output
    assert "Would re-aggregate stats" in result.output
    mock_aggregate.assert_not_called()
    mock_cache_cls.assert_not_called()

    after = _search_community_events(community.id)
    assert [hit["_id"] for hit in after] == [hit["_id"] for hit in before]


def test_rebuild_aggregates_stats_and_cache(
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
    """A full run rebuilds events, then aggregates and regenerates cache."""
    user = user_factory(email="rebuild-full@example.com")
    community = minimal_community_factory(slug="rebuild-full", owner=user.user.id)
    metadata = record_metadata().metadata_in
    metadata["created"] = "2017-11-20T08:00:00+00:00"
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
            "rebuild",
            "--community-id",
            community.id,
            "--force",
            "--yes-i-know",
        )

    assert result.exit_code == 0, result.output
    assert "Rebuild, aggregation, and cache rebuild complete." in result.output
    mock_aggregate.assert_called()
    called_ids = mock_aggregate.call_args.kwargs["community_ids"]
    assert called_ids == [community.id]
    mock_cache_cls.return_value.create.assert_called_once()
    cache_kwargs = mock_cache_cls.return_value.create.call_args.kwargs
    assert cache_kwargs["overwrite"] is True
    assert cache_kwargs["years"] == "auto"
    assert cache_kwargs["community_ids"] == [community.id]
