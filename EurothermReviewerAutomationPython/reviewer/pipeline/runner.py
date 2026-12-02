"""Import verification, Custom selection, and resumable report orchestration."""
from dataclasses import replace

from ..instrument.metadata import read_interval
from ..instrument.identity import select_group, identity
from ..instrument.duplicates import import_evidence, check_duplicate
from ..instrument.importer import import_single_file
from ..ui.groups import all_groups
from ..ui.sources import inspect_sources
from ..ui.chart import open_chart, resume_chart, set_range_cursors
from ..health.preflight import run_preflight
from ..ranges import configured_interval, require_full_range, verify_import_interval
from ..reports.messages import SKIPPED_NO_MESSAGES, fetch_messages, write_filtered_messages
from ..reports.settings import configure_print
from ..reports.validation import report_date
from ..reports.preview import validate_preview
from ..reports.pdf import download_pdf, publish_shared_copy
from .configuration import PipelineConfig
from .selection import select_record, select_channels, validate_channels
from .profiles import profile_folder, profile_settings
from .journal import ExportJournal


REPORT_ATTEMPTS = 2


def timed_out(error):
    """True when Reviewer did not answer in time, directly or as the cause of a Preview failure."""
    from playwright.sync_api import TimeoutError as PlaywrightTimeout
    while error is not None:
        if isinstance(error, PlaywrightTimeout):
            return True
        error = error.__cause__
    return False


def tab_crashed(error):
    """True when the browser tab itself crashed, directly or as the cause of another failure."""
    from playwright.sync_api import Error as PlaywrightError
    while error is not None:
        if isinstance(error, PlaywrightError) and ('Page crashed' in str(error) or 'Target crashed' in str(error)):
            return True
        error = error.__cause__
    return False


def write_statistics_summary(page, group, interval, config, settings, run_folder, units, results, log):
    """Excel, CSV and PDF tables of the five statistics per channel, calculated from Reviewer's raw
    samples and compared with Reviewer's own statistics and the values printed in its PDFs."""
    from ..reports import statistics
    from .profiles import safe_name
    printed = {}
    for result in results:  # Channels Logs first; Pen Logs print the same table.
        for name, values in (result.get('statistics') or {}).items():
            printed.setdefault(name, values)
    sample, official = statistics.fetch(page, group, interval)
    offset = int(group.get('timezoneOffset') or 0)
    day = statistics.local(statistics.utc_ms(interval['end']), offset).strftime('%Y-%m-%d')
    rows, mismatches = statistics.build_rows(units, sample, official, printed, interval, group, day)
    folder = profile_folder(settings, 'graph', config, run_folder).parent / 'statistics'
    folder.mkdir(parents=True, exist_ok=True)
    stem = f"{safe_name(group['groupName'])}_{day}_statistics"
    outputs = dict(excel=folder / f'{stem}.xlsx', csv=folder / f'{stem}.csv', pdf=folder / f'{stem}.pdf')
    statistics.write_excel(outputs['excel'], rows)
    statistics.write_csv(outputs['csv'], rows)
    statistics.write_pdf(page, outputs['pdf'], rows, f"Range statistics {day}", settings.channel)
    if mismatches:
        log('statisticsMismatch', dict(channels=mismatches))
    log('statisticsSummary', dict({k: str(v) for k, v in outputs.items()}, channels=len(rows),
                                  matching=len(rows) - len(mismatches), mismatching=len(mismatches)))


def report_identity(config):
    """What defines the reports. The input is identified by its SHA-256, so its folder is left out
    and moving the same file to another input folder keeps the finished reports."""
    summary = config.summary()
    summary.pop('inputDirectory', None)
    return summary


def prepare_pipeline(settings):
    config = PipelineConfig.load()
    selected = config.select_input()
    return config, replace(settings, file=selected, reports=config.output_dir)


def execute_pipeline(command, settings, config, authorization, log, run_id, page, reopen=None):
    metadata = read_interval(settings)
    log('uhhMetadata', metadata)
    normal = all_groups(page)
    evidence = import_evidence(normal, metadata, settings.file)
    log('importEvidence', evidence)
    if evidence['status'] != 'already-imported':
        import os
        if os.environ.get('REVIEWER_BLOCK_IMPORTS', '').lower() == 'true':
            # Imports are blocked, so a file Reviewer does not have can never be used: say so at once.
            from ..common.errors import WorkflowError
            raise WorkflowError('INPUT_NOT_IN_REVIEWER', f'{settings.file.name} is not in Reviewer and imports are blocked. '
                                'Choose an input file that Reviewer has already imported.')
        if command == 'workflow:preview':
            raise RuntimeError('Preview requires a verified existing import; use the authorized workflow:run command first')
        verify_import_interval(page, settings, metadata, normal, log)
        import_single_file(page, settings, authorization['sha'], evidence['status'] == 'uncertain', authorization['token'], log)
        normal = all_groups(page)
    source = select_group(normal, metadata, '')
    if check_duplicate(source, settings.file)['status'] != 'already-imported':
        raise RuntimeError('Imported data did not match the source hash; no automatic resubmission')
    log('inputLoaded', dict(sha256=authorization['sha'], group=source['groupId']))
    sources = inspect_sources(page, settings, log, run_id)
    custom = all_groups(page, custom=True)
    record = select_record(custom, config.record_id, config.record_field)
    segment, history = identity(metadata)
    instrument = record.get('instrument') or {}
    if instrument.get('instrumentName') != segment['InstrumentName'] or instrument.get('macAddress') != history['MacAddr']:
        raise ValueError('Custom record instrument identity does not match the selected UHH; mapping requires review')
    log('customRecordSelected', dict(recordId=config.record_id, field=config.record_field, groupId=record['groupId']))
    interval = configured_interval(settings.start, settings.end) if settings.range_mode == 'env' else None
    interval = run_preflight(page, record, custom, metadata, sources, settings, log, run_id, interval)
    if config.range_statistics:
        require_full_range(record, interval)
    journal = ExportJournal(settings.logs / 'export-journal', dict(
        inputSha256=authorization['sha'], config=report_identity(config), mappings=config.channels,
        interval=interval, options=dict(cursor=config.cursor_statistics, paper=settings.paper,
                                       pages=settings.pages, major=settings.major, minor=settings.minor,
                                       rangeMode=settings.range_mode), output=str(config.output_dir), version=3))
    results = []
    profiles = {'workflow:channels': ('graph',), 'workflow:pen': ('pen-log',), 'workflow:messages': ('message-log',)}.get(command, ('graph', 'pen-log', 'message-log'))
    exporting = command != 'workflow:preview'
    run_folder = journal.run_folder(run_id)
    names = tuple(c['name'] for c in config.channels)
    # Combined: one report per type for all approved channels. Split: one report per type and unit,
    # a single channel or the channels of one combined report.
    units = config.report_units()
    from .batch import check_stop
    # The chart opened for this record and interval. Later reports return to it and re-verify
    # it (resume_chart) instead of reloading the records list and reopening it every time.
    opened = None
    current = record
    for profile in profiles:
        check_stop()
        log('profileStarted', dict(profile=profile, reports=len(units)))
        messages = source_channels = None
        skipped = None
        shared = None  # The verified Message Logs PDF reused by single_message_report.
        for unit in units:
            check_stop()
            key = profile if unit is None else f'{profile}/{unit[0]:02d}'
            label = {} if unit is None else dict(channel=unit[1], channelIndex=unit[0])
            wanted = names if unit is None else unit[2]
            cached = journal.cached(key, profile_folder(settings, profile, config, run_folder)) if exporting else None
            if cached:
                log('pdfVerified', dict(cached, reused=True, profile=profile, **label))
                results.append(cached)
                if profile == 'message-log':
                    shared = cached
                continue
            if (profile == 'message-log' and config.single_message_report and unit is not None and exporting
                    and shared and opened and messages):
                # Same native content for every channel: publish a verified copy, no new Reviewer report.
                mapped = validate_channels(opened['channels'], config.channels)
                chart = dict(opened, channels=[mapped[name] for name in wanted], previewPages=shared['pages'],
                             deselectedChannels=[c['channelName'] for c in opened['channels'] if c['channelName'] not in wanted])
                configured = profile_settings(settings, profile, config, run_folder, unit)
                result = publish_shared_copy(shared, current, chart, configured, log)
                result.update(label)
                result['supplementary'] = write_filtered_messages(result, messages, source_channels, wanted, current, interval, log)
                journal.commit(key, result)
                results.append(result)
                log('channelReportComplete', dict(profile=profile, downloaded=True, shared=True, **label, of=len(units)))
                continue
            step = f"{run_id}-{key.replace('/', '-')}"
            for attempt in range(1, REPORT_ATTEMPTS + 1):
                downloading = False
                try:
                    chart = resume_chart(page, record, opened, log) if opened else None
                    if chart is None:
                        groups = all_groups(page, custom=True)
                        current = select_record(groups, config.record_id, config.record_field)
                        if current['groupId'] != record['groupId']:
                            raise ValueError('Selected Custom record changed during execution')
                        opened = open_chart(page, current, interval, settings, log, step)
                        chart = dict(opened, channels=list(opened['channels']))
                    chart['deselectedChannels'] = [c['channelName'] for c in chart['channels'] if c['channelName'] not in wanted]
                    chart['channels'] = select_channels(page, chart['channels'], config.channels, wanted, log)
                    if config.range_statistics and profile != 'message-log':
                        set_range_cursors(page, chart, wanted, log)
                    if profile == 'message-log':
                        if messages is None:
                            # Reviewer scopes messages to the record, so one query serves every channel.
                            messages, source_channels = fetch_messages(page, current, interval)
                        if not messages:
                            # Reviewer confirms none exist, and would render a blank Preview and no PDF.
                            instrument = current['instrument']
                            skipped = dict(status=SKIPPED_NO_MESSAGES, profile=profile, date=settings.recording_date or report_date(chart),
                                           start=interval['start'], end=interval['end'], record=current['groupName'],
                                           instrument=instrument['instrumentName'], macAddress=instrument.get('macAddress'),
                                           reason='Reviewer reports no messages for this interval; no empty PDF was generated')
                            log('messageLogSkipped', skipped)
                            results.append(skipped)
                            break
                    configured = profile_settings(settings, profile, config, run_folder, unit)
                    configure_print(page, configured, log)
                    validate_preview(page, current, chart, configured, log, step)
                    if exporting:
                        downloading = True
                        result = download_pdf(page, current, chart, configured, log)
                    break
                except Exception as error:
                    # Only a crashed tab, or Reviewer not answering before the download, is retried;
                    # a report that fails a check never is.
                    crashed = reopen is not None and tab_crashed(error)
                    if attempt == REPORT_ATTEMPTS or not (crashed or (timed_out(error) and not downloading)):
                        raise
                    log('reportRetry', dict(profile=profile, attempt=attempt, reason=str(error), tabCrashed=crashed, **label))
                    opened = None  # The chart is gone; open it again from the records list.
                    if crashed:
                        page = reopen()
                    else:
                        page.reload(wait_until='load', timeout=120000)
            if skipped:
                break
            if exporting:
                result.update(label)
                if messages:
                    result['supplementary'] = write_filtered_messages(result, messages, source_channels, wanted, current, interval, log)
                journal.commit(key, result)
                results.append(result)
                if profile == 'message-log':
                    shared = result
            if unit is not None:
                log('channelReportComplete', dict(profile=profile, downloaded=exporting, **label, of=len(units)))
        if not skipped:
            log('profileComplete', dict(profile=profile, downloaded=exporting))
    if config.range_statistics and exporting and set(profiles) & {'graph', 'pen-log'}:
        write_statistics_summary(page, current, interval, config, settings, run_folder, units, results, log)
    log('workflowComplete', dict(profiles=len(profiles), outputs=results,
                                 skipped=[r['profile'] for r in results if r.get('status') == SKIPPED_NO_MESSAGES]))
    return results
