"""Explicit, reviewable configuration for the approved-channel workflow.

Combined reports need exactly 25 approved channels. With split_by_channel, every approved
channel (up to MAX_SPLIT_CHANNELS) gets its own PDF for each report type.
"""
import json
import os
from dataclasses import dataclass
from pathlib import Path

from ..config import ROOT, WORKSPACE, inside_root

COMBINED_CHANNELS = 25
MAX_SPLIT_CHANNELS = 100


@dataclass(frozen=True)
class PipelineConfig:
    input_dir: Path
    output_dir: Path
    filename: str
    record_id: str
    record_field: str
    channels: tuple
    graph_channels: tuple
    cursor_statistics: bool
    split_by_channel: bool = False
    # With split_by_channel: build the native Message Logs PDF once and publish verified copies
    # for the other channels. Reviewer's message content does not depend on the selected channel.
    single_message_report: bool = False
    # Place Reviewer's two range cursors on the first and last sample, so the statistics page shows
    # Range Start, Range End, Min, Max and Avg for each channel instead of one cursor value.
    range_statistics: bool = False
    # With split_by_channel: channels that share one PDF, such as a room's temperature and humidity.
    # Each entry is (report name, (channel names)). Every other channel keeps its own PDF.
    combined_reports: tuple = ()

    @classmethod
    def load(cls, filename=None):
        path = inside_root(filename or os.environ.get('WORKFLOW_CONFIG', str(ROOT / 'workflow.json')))
        if not path.is_file():
            raise ValueError(f'Missing workflow configuration: copy workflow.example.json to {path} and complete the record/channel mapping')
        data = json.loads(path.read_text(encoding='utf-8-sig'))
        if not isinstance(data, dict):
            raise ValueError('Workflow configuration must be a JSON object')
        split = data.get('split_by_channel', False)
        if type(split) is not bool:
            raise ValueError('split_by_channel must be boolean')
        single = data.get('single_message_report', False)
        if type(single) is not bool:
            raise ValueError('single_message_report must be boolean')
        if single and not split:
            raise ValueError('single_message_report requires split_by_channel')
        channels = data.get('channels', [])
        if not isinstance(channels, list) or not all(isinstance(c, dict) for c in channels):
            raise ValueError('channels must be a list of name/selector mappings')
        if split and not 1 <= len(channels) <= MAX_SPLIT_CHANNELS:
            raise ValueError(f'split_by_channel requires 1 to {MAX_SPLIT_CHANNELS} approved channel mappings')
        if not split and len(channels) != COMBINED_CHANNELS:
            raise ValueError('Exactly 25 approved channel mappings are required')
        names = [c.get('name') for c in channels]
        if any(not isinstance(v, str) or not v.strip() for v in names):
            raise ValueError('Each channel requires an exact native name')
        if len(set(names)) != len(names):
            raise ValueError('Channel names must be unique')
        record_id, record_field = data.get('record_id'), data.get('record_field')
        if not record_id or record_field not in {'groupName', 'instrument.instrumentName'}:
            raise ValueError('Set record_id and an approved record_field: groupName or instrument.instrumentName')
        graph = data.get('graph_channels', names)
        if not isinstance(graph, list) or not all(isinstance(name, str) for name in graph):
            raise ValueError('graph_channels must be a list of channel names')
        if len(graph) != len(names) or set(graph) != set(names):
            raise ValueError(f'Channels Logs must select all {len(names)} approved channel names individually')
        cursor = data.get('cursor_statistics', True)
        if type(cursor) is not bool:
            raise ValueError('cursor_statistics must be boolean')
        statistics = data.get('range_statistics', False)
        if type(statistics) is not bool:
            raise ValueError('range_statistics must be boolean')
        if statistics and not (split and cursor):
            raise ValueError('range_statistics requires split_by_channel and cursor_statistics')
        combined = load_combined_reports(data.get('combined_reports', []), names, split)
        selected_file = data.get('input_file', '')
        if selected_file and (Path(selected_file).name != selected_file or '/' in selected_file or '\\' in selected_file):
            raise ValueError('input_file must be a filename within input_dir')
        return cls(inside_root(data.get('input_dir', str(WORKSPACE / 'Input_uhh_files'))),
                   inside_root(data.get('output_dir', str(WORKSPACE / 'Output_report_files'))),
                   selected_file, record_id, record_field, tuple(channels), tuple(graph), cursor, split, single,
                   statistics, combined)

    def select_input(self):
        from .inputs import select_unique_input
        return select_unique_input(self.input_dir, self.filename)

    def identity(self):
        """Values that define the reports; the split flag appears only when on, so combined runs keep their checkpoints."""
        from dataclasses import asdict
        values = asdict(self)
        if not self.split_by_channel:
            values.pop('split_by_channel')
        if not self.single_message_report:
            values.pop('single_message_report')
        if not self.range_statistics:
            values.pop('range_statistics')
        if not self.combined_reports:
            values.pop('combined_reports')
        return values

    def report_units(self):
        """The reports of each type, in list order: (position, report name, channel names).

        A combined report takes the position of its first channel. Combined runs have one unit, None.
        """
        if not self.split_by_channel:
            return [None]
        shared = {channel: (label, members) for label, members in self.combined_reports for channel in members}
        units, done = [], set()
        for name in (c['name'] for c in self.channels):
            label, members = shared.get(name, (name, (name,)))
            if label not in done:
                done.add(label)
                units.append((len(units) + 1, label, members))
        return units

    def summary(self):
        result = dict(inputDirectory=str(self.input_dir), outputDirectory=str(self.output_dir),
                      recordId=self.record_id, recordField=self.record_field,
                      channelCount=len(self.channels), graphChannels=list(self.graph_channels),
                      profiles=['graph', 'pen-log', 'message-log'], importRequiresShaAuthorization=True)
        if self.split_by_channel:
            result.update(splitByChannel=True, reportsPerRun=3 * len(self.report_units()))
        if self.single_message_report:
            result['singleMessageReport'] = True
        if self.range_statistics:
            result['rangeStatistics'] = True
        if self.combined_reports:
            result['combinedReports'] = [[label, list(members)] for label, members in self.combined_reports]
        return result


def load_combined_reports(entries, names, split):
    """Validate [{"name": ..., "channels": [...]}]: approved channels, each used once, with unique report names."""
    if not isinstance(entries, list) or not all(isinstance(e, dict) for e in entries):
        raise ValueError('combined_reports must be a list of name/channels entries')
    if entries and not split:
        raise ValueError('combined_reports requires split_by_channel')
    from .profiles import safe_name
    result, used = [], set()
    for entry in entries:
        label, members = entry.get('name'), entry.get('channels')
        if not isinstance(label, str) or not label.strip():
            raise ValueError('Each combined report requires a name')
        if not isinstance(members, list) or len(members) < 2 or not all(isinstance(m, str) for m in members):
            raise ValueError(f'Combined report {label} requires at least two channel names')
        unknown = [m for m in members if m not in names]
        if unknown:
            raise ValueError(f'Combined report {label} uses channels that are not approved: {unknown}')
        if len(set(members)) != len(members) or used & set(members):
            raise ValueError(f'Combined report {label} uses a channel that is already in a combined report')
        used |= set(members)
        result.append((label, tuple(members)))
    labels = [safe_name(label) for label, _ in result] + [safe_name(n) for n in names if n not in used]
    if len({label.lower() for label in labels}) != len(labels):
        raise ValueError('Combined report names must be unique and differ from the other channel names')
    return tuple(result)


def inspect_plan():
    result = dict(ready=False, mappingReady=False, inputDirectory=str(WORKSPACE / 'Input_uhh_files'),
                  outputDirectory=str(WORKSPACE / 'Output_report_files'), issues=[])
    try:
        # Show the folders actually in use even while the channel mapping is incomplete.
        from .inputs import workflow_folders
        result['inputDirectory'], result['outputDirectory'] = map(str, workflow_folders())
        config = PipelineConfig.load()
        result.update(config.summary())
        result['mappingReady'] = True
        result['selectedInput'] = str(config.select_input())
        result['ready'] = True
    except (ValueError, OSError, TypeError, KeyError) as error:
        result['issues'].append(str(error))
    directory = Path(result['inputDirectory'])
    from .calendar import discover
    result['inputFiles'] = [str(p.relative_to(directory)) for p in discover(directory)]
    if not result['inputFiles']:
        result['ready'] = False
        result['issues'].append(f'No .UHH files found in {directory}')
    return result
