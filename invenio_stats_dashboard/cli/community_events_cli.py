# Part of the Invenio-Stats-Dashboard extension for InvenioRDM
#
# Copyright (C) 2025 Mesh Research
#
# invenio-stats-dashboard is free software; you can redistribute it
# and/or modify it under the terms of the MIT License; see LICENSE file for
# more details.

"""Community events CLI commands for generating and managing community events.

This module provides CLI commands for generating, backdating, and rebuilding
community events that track when records are added to or removed from
communities.
"""

import arrow
import click
from flask import current_app
from flask.cli import with_appcontext
from halo import Halo
from invenio_access.permissions import system_identity
from invenio_communities.proxies import current_communities
from invenio_search.cli import abort_if_false

from ..proxies import current_community_stats_service
from ..services.cached_response_service import CachedResponseService
from ..utils.process_manager import ProcessManager
from .cache_cli import check_scheduled_tasks_enabled as check_cache_tasks_enabled
from .cache_cli import report_results
from .core_cli import check_scheduled_tasks_enabled, check_stats_enabled


@click.group(name="community-events")
def community_events_cli():
    """Community events commands."""
    pass


@community_events_cli.command(name="generate")
@click.option(
    "--community-id",
    type=str,
    multiple=True,
    help="The ID of the community to generate events for. "
    "Can be specified multiple times.",
)
@click.option(
    "--record-ids",
    type=str,
    multiple=True,
    help="The IDs of the records to generate events for. "
    "Can be specified multiple times.",
)
@click.option(
    "--start-date",
    type=str,
    help=(
        "Start date for filtering records by creation date (YYYY-MM-DD). "
        "If not provided, uses earliest record creation date."
    ),
)
@click.option(
    "--end-date",
    type=str,
    help=(
        "End date for filtering records by creation date (YYYY-MM-DD). "
        "If not provided, uses current date."
    ),
)
@click.option(
    "--show-progress/--no-show-progress",
    default=True,
    help="Show progress information during processing (default: True)",
)
@with_appcontext
def generate_community_events_command(
    community_id, record_ids, start_date, end_date, show_progress
):
    r"""Generate community add/remove events for records.

    This command creates "added" events in the community-event-stats index
    for records that do not already have them. Events are created for each
    community a record belongs to, plus a "global" community event for all
    records across the entire instance.

    Examples:
    \b
    - invenio community-stats community-events generate
    - invenio community-stats community-events generate --community-id my-community
    - invenio community-stats community-events generate --record-ids abc123 def456
    - invenio community-stats community-events generate --start-date 2024-01-01

    Note:
    Since we cannot establish when a record was originally added to a community,
    the record "created" date is used as the event date.
    """
    check_stats_enabled()

    # Show initial configuration
    click.echo("\nStarting to generate stats-community-events documents...")
    click.echo("\n" + "=" * 50)
    if community_id:
        click.echo(f"Communities to process: {', '.join(community_id)}")
    else:
        click.echo("Processing all communities")

    if record_ids:
        click.echo(f"Records to process: {len(record_ids)} specific records")
    else:
        click.echo("Processing all records")

    if start_date:
        click.echo(f"Start date: {start_date}")
    if end_date:
        click.echo(f"End date: {end_date}")

    # First, count how many records need events
    click.echo("\nAnalyzing records to determine scope...")
    with Halo(text="Counting records...", spinner="dots"):
        count_results = current_community_stats_service.count_records_needing_events(
            community_ids=list(community_id) if community_id else None,
            recids=list(record_ids) if record_ids else None,
            start_date=start_date,
            end_date=end_date,
        )

    click.echo(
        f"Found {count_results['records_needing_events']:,} records needing events"
    )
    click.echo(f"Total events to create: {count_results['total_events_needed']:,}")

    if count_results["records_needing_events"] == 0:
        click.echo("\nAll records already have the required community events!")
    else:

        click.echo("\nProcessing records and generating events...")

        with Halo(text="Generating community events...", spinner="dots"):
            results = current_community_stats_service.generate_record_community_events(
                community_ids=list(community_id) if community_id else None,
                recids=list(record_ids) if record_ids else None,
                start_date=start_date,
                end_date=end_date,
            )

        records_processed, new_events_created, old_events_found = results

        click.echo("\n" + "-" * 50)

        click.echo("Summary of community-record-events generation:")
        click.echo(f"  • Records processed: {records_processed:,}")
        click.echo(f"  • New events created: {new_events_created:,}")
        click.echo(f"  • Existing events found: {old_events_found:,}")
        total_events = new_events_created + old_events_found
        click.echo(f"  • Total events in system: {total_events:,}")

        if new_events_created > 0:
            click.echo(
                f"\nSuccessfully created {new_events_created:,} new community events!"
            )
        else:
            click.echo("\nNo new events were created (all events already existed)")

        if old_events_found > 0:
            click.echo(f"Found {old_events_found:,} existing events that were skipped")

    click.echo("\nNext steps:")
    click.echo("  • Check the stats-community-events index for the new events")
    click.echo("  • Use `invenio community-stats community-events status` for ")
    click.echo("      updated counts of records needing events")
    click.echo(
        "  • Run `invenio community-stats usage-events migrate --help` to see how "
    )
    click.echo("      to migrate view and download events to the enriched format")
    click.echo("  • Run `invenio community-stats aggregate --help` to see how to ")
    click.echo("      update community statistics")


@community_events_cli.command(name="status")
@click.option(
    "--community-id",
    type=str,
    multiple=True,
    help="The ID of the community to check. " "Can be specified multiple times.",
)
@click.option(
    "--record-ids",
    type=str,
    multiple=True,
    help="The IDs of the records to check. " "Can be specified multiple times.",
)
@click.option(
    "--start-date",
    type=str,
    help=(
        "Start date for filtering records by creation date (YYYY-MM-DD). "
        "If not provided, uses earliest record creation date."
    ),
)
@click.option(
    "--end-date",
    type=str,
    help=(
        "End date for filtering records by creation date (YYYY-MM-DD). "
        "If not provided, uses current date."
    ),
)
@click.option(
    "--community-details",
    is_flag=True,
    help="Show detailed community information.",
)
@with_appcontext
def community_events_status_command(
    community_id, record_ids, start_date, end_date, community_details
):
    r"""Count records that need community events created.

    This command analyzes records to determine how many need "added" events
    created for their communities and for the "global" community. It provides
    detailed status information about community event indexing progress.

    Examples:
    \b
    - invenio community-stats community-events status
    - invenio community-stats community-events status --community-id my-community
    - invenio community-stats community-events status --community-details
    - invenio community-stats community-events status --start-date 2024-01-01
    """
    check_stats_enabled()

    click.echo("\n" + "=" * 60)
    click.echo("Community addition/removal event indexing status")
    click.echo("=" * 60)
    click.echo("\nCounting records lacking events in stats-community-events index...")
    if community_id:
        click.echo(f"  Communities to check: {', '.join(community_id)}")
    else:
        click.echo("  Checking all communities")

    if record_ids:
        click.echo(f"  Records to check: {len(record_ids)} specific records")
    else:
        click.echo("  Checking all records")

    if start_date:
        click.echo(f"  Start date: {start_date}")
    if end_date:
        click.echo(f"  End date: {end_date}")

    with Halo(text="Analyzing records...", spinner="dots"):
        results = current_community_stats_service.count_records_needing_events(
            community_ids=list(community_id) if community_id else None,
            recids=list(record_ids) if record_ids else None,
            start_date=start_date,
            end_date=end_date,
        )

    # Display results
    click.echo("\n" + "-" * 50)

    click.echo("Summary of community-record-events indexing:")
    click.echo(f"  • Total records found: {results['total_records']:,}")
    click.echo(f"  • Records missing events: {results['records_needing_events']:,}")
    click.echo(f"  • Total events missing: {results['total_events_needed']:,}")

    if results["records_needing_events"] > 0 and community_details:
        click.echo("\nBreakdown by community:")
        for community_id, count in sorted(results["community_breakdown"].items()):
            click.echo(f"  • {community_id}: {count:,} events needed")

    if community_details:
        click.echo(
            f"\nCommunities checked: {', '.join(results['communities_checked'])}"
        )

    if results["records_needing_events"] > 0:
        click.echo("\nTo generate these events, run:")
        click.echo("  invenio community-stats community-events generate")
        if community_id:
            for cid in community_id:
                click.echo(f"    --community-id {cid}")
        if start_date:
            click.echo(f"    --start-date {start_date}")
        if end_date:
            click.echo(f"    --end-date {end_date}")
    click.echo("\n")


@community_events_cli.command(name="generate-background")
@click.option(
    "--community-id",
    type=str,
    multiple=True,
    help="The ID of the community to generate events for. "
    "Can be specified multiple times.",
)
@click.option(
    "--record-ids",
    type=str,
    multiple=True,
    help="The IDs of the records to generate events for. "
    "Can be specified multiple times.",
)
@click.option(
    "--start-date",
    type=str,
    help=(
        "Start date for filtering records by creation date (YYYY-MM-DD). "
        "If not provided, uses earliest record creation date."
    ),
)
@click.option(
    "--end-date",
    type=str,
    help=(
        "End date for filtering records by creation date (YYYY-MM-DD). "
        "If not provided, uses current date."
    ),
)
@click.option(
    "--pid-dir",
    type=str,
    default="/tmp",
    help="Directory to store PID and status files.",
)
@with_appcontext
def generate_community_events_background_command(
    community_id, record_ids, start_date, end_date, pid_dir
):
    r"""Start community event generation in the background with process management.

    This command provides the same functionality as `community-events generate` but runs
    in the background with full process management capabilities. It allows you to
    start long-running community event generation processes without blocking the
    terminal.

    Examples:
    \b
    - invenio community-stats community-events generate-background
    - invenio community-stats community-events generate-background \\
      --community-id my-community
    - invenio community-stats community-events generate-background \\
      --pid-dir /var/run/invenio-community-stats

    Process management:
    \b
    - Monitor progress: invenio community-stats processes status \\
      community-event-generation
    - Cancel process: invenio community-stats processes cancel \\
      community-event-generation
    - View logs: invenio community-stats processes status \\
      community-event-generation --show-log
    
    Returns:
        None: This is a CLI command function.
    """
    check_stats_enabled()

    # Build the command to run
    cmd = [
        "invenio",
        "community-stats",
        "community-events",
        "generate",
    ]

    # Define option mappings for cleaner command building
    option_mappings = [
        ("--start-date", start_date),
        ("--end-date", end_date),
    ]

    # Add single-value options
    for option, value in option_mappings:
        if value:
            cmd.extend([option, value])

    # Add multi-value options
    if community_id:
        for cid in community_id:
            cmd.extend(["--community-id", cid])

    if record_ids:
        for rid in record_ids:
            cmd.extend(["--record-ids", rid])

    process_manager = ProcessManager(
        "community-event-generation", pid_dir, package_prefix="invenio-community-stats"
    )

    try:
        pid = process_manager.start_background_process(cmd)
        click.echo("\nBackground event generation started successfully!")
        click.echo(f"Process ID: {pid}")
        click.echo(f"Command: {' '.join(cmd)}")

        click.echo("\nMonitor progress:")
        click.echo(
            "  invenio community-stats processes status community-event-generation"
        )
        click.echo(
            "  invenio community-stats processes status "
            "community-event-generation --show-log"
        )

        click.echo("\nCancel if needed:")
        click.echo(
            "  invenio community-stats processes cancel community-event-generation"
        )

    except RuntimeError as e:
        click.echo(f"Failed to start background event generation: {e}")
        return 1

    except Exception as e:
        click.echo(f"Unexpected error: {e}")
        return 1


def _aggregate_communities_until_caught_up(
    community_ids: list[str],
    start_date: str,
    verbose: bool,
) -> None:
    """Re-aggregate communities from `start_date` through today.

    Aggregation is limited to `COMMUNITY_STATS_CATCHUP_INTERVAL` days per
    pass, so this loops until the full range is covered.

    Args:
        community_ids: Community UUIDs, including `global` when needed.
        start_date: Earliest date to aggregate, as an ISO timestamp or date.
        verbose: Whether to request verbose aggregation output.
    """
    catchup_interval = current_app.config.get("COMMUNITY_STATS_CATCHUP_INTERVAL", 365)
    cursor = arrow.get(start_date).floor("day")
    today = arrow.utcnow().floor("day")

    while cursor <= today:
        window_end = cursor.shift(days=catchup_interval)
        if window_end > today:
            window_end = today
        click.echo(
            f"Aggregating {', '.join(community_ids)} from "
            f"{cursor.format('YYYY-MM-DD')} to {window_end.format('YYYY-MM-DD')}..."
        )
        current_community_stats_service.aggregate_stats(
            community_ids=community_ids,
            start_date=cursor.format("YYYY-MM-DD"),
            end_date=window_end.format("YYYY-MM-DD"),
            eager=True,
            update_bookmark=True,
            ignore_bookmark=True,
            verbose=verbose,
        )
        cursor = window_end.shift(days=1).floor("day")


@community_events_cli.command(name="backdate")
@click.option(
    "--community-id",
    required=True,
    help="UUID or slug of the community whose records should be backdated.",
)
@click.option(
    "--dry-run",
    is_flag=True,
    default=False,
    help="Show what would be updated without changing events, stats, or cache.",
)
@click.option(
    "--force",
    is_flag=True,
    default=False,
    help="Bypass scheduled aggregation and cache task disable flags.",
)
@click.option(
    "-v",
    "--verbose",
    is_flag=True,
    default=False,
    help="Show detailed aggregation output.",
)
@with_appcontext
def backdate_community_events_command(
    community_id: str,
    dry_run: bool,
    force: bool,
    verbose: bool,
) -> None:
    r"""Backdate community-added events, then rebuild stats and Redis cache.

    For every record currently in the given community, this sets `event_date`
    and `record_created_date` on all of that record's `added` events, including
    other communities and the `global` event, to the record's `created`
    timestamp. It then re-aggregates statistics and regenerates Redis cache
    objects for the requested community, `global`, and any other community
    whose added events were rewritten.

    Raises:
        click.ClickException: If the community cannot be resolved, stats are
            disabled, or scheduled aggregation/cache tasks are disabled without
            `--force`.

    Examples:
    \b
    - invenio community-stats community-events backdate \\
      --community-id my-community
    - invenio community-stats community-events backdate \\
      --community-id my-community --dry-run
    - invenio community-stats community-events backdate \\
      --community-id my-community --force --verbose
    """
    check_stats_enabled()
    if not dry_run:
        if not force:
            check_scheduled_tasks_enabled(command="aggregate")
            check_cache_tasks_enabled(command="cache")
        else:
            current_app.logger.info(
                "Bypassing scheduled aggregation and cache task checks "
                "due to --force."
            )

    try:
        community = current_communities.service.read(
            system_identity, id_=community_id
        )
    except Exception as e:
        raise click.ClickException(
            f"Community '{community_id}' not found: {e}"
        ) from e

    resolved_id = str(community.id)
    slug = str(community.data.get("slug") or "")

    click.echo(
        f"Backdating community-added events for records in "
        f"{slug or resolved_id} ({resolved_id})"
    )
    if dry_run:
        click.echo("Dry run: no events, aggregations, or cache entries will change.")

    with Halo(text="Updating community-added dates...", spinner="dots"):
        summary = (
            current_community_stats_service.backdate_record_community_events(
                community_id=resolved_id,
                dry_run=dry_run,
            )
        )

    click.echo(f"  Records processed: {summary['records_processed']:,}")
    if dry_run:
        click.echo(f"  Added events needing update: {summary['events_updated']:,}")
    else:
        click.echo(f"  Added events updated: {summary['events_updated']:,}")
    click.echo(
        "  Communities to rebuild: "
        + ", ".join(summary["affected_community_ids"])
    )

    if summary["records_processed"] == 0:
        click.echo("No records found in this community. Nothing to rebuild.")
        return

    rebuild_ids = summary["affected_community_ids"]
    start_date = summary["earliest_created"] or arrow.utcnow().isoformat()

    if dry_run:
        click.echo(
            "Would re-aggregate stats and regenerate Redis cache for: "
            + ", ".join(rebuild_ids)
        )
        return

    _aggregate_communities_until_caught_up(
        community_ids=rebuild_ids,
        start_date=start_date,
        verbose=verbose,
    )

    click.echo("Regenerating Redis stats cache...")
    cache_service = CachedResponseService()
    cache_results = cache_service.create(
        community_ids=rebuild_ids,
        years="auto",
        overwrite=True,
    )
    report_results(cache_results)
    click.echo("Backdate, aggregation, and cache rebuild complete.")


@community_events_cli.command(name="rebuild")
@click.option(
    "--community-id",
    required=True,
    help="UUID or slug of the community whose add/remove events should be rebuilt.",
)
@click.option(
    "--dry-run",
    is_flag=True,
    default=False,
    help="Show what would be updated without changing events, stats, or cache.",
)
@click.option(
    "--force",
    is_flag=True,
    default=False,
    help="Bypass scheduled aggregation and cache task disable flags.",
)
@click.option(
    "-v",
    "--verbose",
    is_flag=True,
    default=False,
    help="Show detailed aggregation output.",
)
@click.option(
    "--yes-i-know",
    is_flag=True,
    callback=abort_if_false,
    expose_value=False,
    prompt=(
        "Do you know that you are going to permanently drop and recreate "
        "this community's add/remove events?"
    ),
    help="Skip the confirmation prompt (required for non-interactive use).",
)
@with_appcontext
def rebuild_community_events_command(
    community_id: str,
    dry_run: bool,
    force: bool,
    verbose: bool,
) -> None:
    r"""Drop and recreate one community's add/remove events, then rebuild stats.

    Deletes `added` and `removed` events for the given community, writes a new
    `added` event for each record currently in that community, then
    re-aggregates statistics and regenerates Redis cache objects for the
    community.

    Raises:
        click.ClickException: If the community cannot be resolved, stats are
            disabled, or scheduled aggregation/cache tasks are disabled without
            `--force`.

    Examples:
    \b
    - invenio community-stats community-events rebuild \\
      --community-id my-community --yes-i-know
    - invenio community-stats community-events rebuild \\
      --community-id my-community --dry-run --yes-i-know
    - invenio community-stats community-events rebuild \\
      --community-id my-community --force --verbose --yes-i-know
    """
    check_stats_enabled()
    if not dry_run:
        if not force:
            check_scheduled_tasks_enabled(command="aggregate")
            check_cache_tasks_enabled(command="cache")
        else:
            current_app.logger.info(
                "Bypassing scheduled aggregation and cache task checks "
                "due to --force."
            )

    try:
        community = current_communities.service.read(
            system_identity, id_=community_id
        )
    except Exception as e:
        raise click.ClickException(
            f"Community '{community_id}' not found: {e}"
        ) from e

    resolved_id = str(community.id)
    slug = str(community.data.get("slug") or "")

    click.echo(
        f"Rebuilding community add/remove events for "
        f"{slug or resolved_id} ({resolved_id})"
    )
    if dry_run:
        click.echo("Dry run: no events, aggregations, or cache entries will change.")

    with Halo(text="Rebuilding community events...", spinner="dots"):
        summary = current_community_stats_service.rebuild_community_events(
            community_id=resolved_id,
            dry_run=dry_run,
        )

    if dry_run:
        click.echo(f"  Events to delete: {summary['events_deleted']:,}")
        click.echo(f"  Added events to create: {summary['events_created']:,}")
    else:
        click.echo(f"  Events deleted: {summary['events_deleted']:,}")
        click.echo(f"  Added events created: {summary['events_created']:,}")
    click.echo(f"  Records processed: {summary['records_processed']:,}")

    start_date = summary["earliest_rebuild"] or arrow.utcnow().isoformat()
    if dry_run:
        click.echo(
            f"Would re-aggregate stats and regenerate Redis cache for: "
            f"{resolved_id}"
        )
        return

    _aggregate_communities_until_caught_up(
        community_ids=[resolved_id],
        start_date=start_date,
        verbose=verbose,
    )

    click.echo("Regenerating Redis stats cache...")
    cache_service = CachedResponseService()
    cache_results = cache_service.create(
        community_ids=[resolved_id],
        years="auto",
        overwrite=True,
    )
    report_results(cache_results)
    click.echo("Rebuild, aggregation, and cache rebuild complete.")
