"""Exact record matching and individually verified native channel selection."""

STATUSES = "(e, ids) => { const s = window.angular.element(e).scope().chartSettings.channelStatuses; return ids.map(id => !!s[id]?.selected); }"


def select_record(groups, record_id, field):
    def value(group):
        for key in field.split('.'):
            group = group.get(key) if isinstance(group, dict) else None
        return group
    matches = [group for group in groups if value(group) == record_id]
    if len(matches) != 1:
        raise ValueError(f'Expected one exact Custom record for {record_id}; found {len(matches)}')
    return matches[0]


def validate_channels(channels, mappings):
    """Require every approved channel within a record that may contain additional channels.

    The approved count (25 combined, or any count when split by channel) is enforced by PipelineConfig.
    """
    names = [c['channelName'] for c in channels]
    expected = [c['name'] for c in mappings]
    if not expected or len(set(expected)) != len(expected):
        raise ValueError(f'Approved channels must be unique and non-empty; got {len(set(expected))} unique of {len(expected)}')
    duplicates = sorted({name for name in names if names.count(name) > 1})
    missing = sorted(set(expected) - set(names))
    if duplicates or missing:
        raise ValueError(f'Channel mapping mismatch: missing={missing}; ambiguous={duplicates}; record channels={len(names)}')
    mapped = {c['channelName']: c for c in channels}
    empty = [name for name in expected if not mapped[name].get('dataPoints')]
    if empty:
        raise ValueError(f'Channels without samples: {empty}')
    return mapped


def select_channels(page, channels, mappings, wanted, log):
    """Set every record channel with Reviewer's Show/Hide Channel control, then verify all of them.

    Channel states are read in one call before and one call after; only channels in the
    wrong state are clicked. Moving from one channel to the next therefore takes two clicks.
    """
    from time import perf_counter
    began = perf_counter()
    mapped = validate_channels(channels, mappings)
    if not set(wanted) <= set(mapped) or len(set(wanted)) != len(wanted):
        raise ValueError('Selected channels must be unique names from the approved mapping')
    wanted = tuple(wanted)
    state = page.locator('#testAuto_chartdisplay_print')
    rows = page.locator('.channel-list:visible [ng-repeat]')
    ids = [c['channelUniqueId'] for c in channels]
    before = state.evaluate(STATUSES, ids)
    changed = []
    for channel, current in zip(channels, before):
        name, on = channel['channelName'], channel['channelName'] in wanted
        if current == on:
            continue
        row = rows.filter(has=page.locator('.channel-name').get_by_text(name, exact=True))
        if row.count() != 1:
            raise ValueError(f'Channel control is missing or ambiguous: {name}')
        row.locator('[title="Show/Hide Channel"]').click()
        changed.append(channel)
    # Verify every channel after the clicks, so a click that changed another channel is caught too.
    after = dict(zip(ids, state.evaluate(STATUSES, ids)))
    for channel in changed:
        if after[channel['channelUniqueId']] != (channel['channelName'] in wanted):
            raise ValueError(f"Reviewer did not accept the requested channel state: {channel['channelName']}")
    final = [c['channelName'] for c in channels if after[c['channelUniqueId']]]
    if set(final) != set(wanted):
        raise ValueError(f'Channel state changed unexpectedly: selected={sorted(final)}')
    deselected = [c['channelName'] for c in channels if c['channelName'] not in wanted]
    log('channelsSelected', dict(available=len(channels), selected=list(wanted), deselected=deselected, clicks=len(changed),
                                 durationMs=round((perf_counter() - began) * 1000)))
    return [mapped[name] for name in wanted]
