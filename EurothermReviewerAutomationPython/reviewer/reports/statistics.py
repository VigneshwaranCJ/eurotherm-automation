"""Range statistics calculated from Reviewer's raw samples, and checked against Reviewer's own.

Method, established by comparing with Reviewer's statistics on 210 channel-days (6 windows x 35
channels of SLS733(EUT-01), 2 December 2026), every value equal to full precision:

- The range is inclusive: a sample exactly at Cursor 1 or Cursor 2 is counted.
- Range Start and Range End are the first and last recorded values in the range.
- Min and Max are the smallest and largest recorded values.
- Avg is the arithmetic mean of the recorded values. Each sample counts once, whatever the time
  to the next one; a time-weighted mean did not match across a 64-minute gap.
- Reviewer inserts a "No Data" marker (a sample without a value) 1 ms after the last sample
  before each break in the recording. Markers are not values and are left out.

Not observed in that data, so defined here rather than copied from Reviewer:
- Duplicate timestamps with the same value count once; with different values the channel's
  statistics are withheld, because the correct value cannot be told.
- Aggregated (not raw) samples are refused: Reviewer flags them in each sample.
- Reviewer's own containsInvalidDataForStatistics flag is reported as it is.
"""
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
import csv
import io
import math
import statistics as stats

EPOCH = datetime(1, 1, 1, tzinfo=timezone.utc)  # Reviewer counts milliseconds from 0001-01-01 UTC.
TOLERANCE = 1e-9
FIELDS = ("first", "last", "min", "max", "mean")
FETCH = """([path, body]) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Reviewer did not answer ' + path)), 120000);
    const injector = window.angular.element(document.body).injector(), http = injector.get('$http');
    const url = injector.get('configuration').api + path;
    (body ? http.post(url, body) : http.get(url)).then(
        r => { clearTimeout(timer); resolve(r.data); },
        e => { clearTimeout(timer); reject(new Error('Reviewer refused ' + path + ': ' + e.status)); });
})"""
POINTS_PER_DAY = 5000  # Enough for 2-minute samples; Reviewer returned no data for 20000.


@dataclass(frozen=True)
class Sample:
    ms: int
    value: float | None
    aggregated: bool
    shown: str


def parse_points(points):
    """Reviewer's samples: 'milliseconds,mode,value,aggregated,display'. An empty value is a No Data marker."""
    samples = []
    for point in points:
        parts = point.split(",", 4)
        if len(parts) < 4:
            raise ValueError(f"Unreadable Reviewer sample: {point!r}")
        value = float(parts[2]) if parts[2] != "" else None
        if value is not None and not math.isfinite(value):
            raise ValueError(f"Reviewer sample is not a finite number: {point!r}")
        samples.append(Sample(int(parts[0]), value, parts[3].lower() == "true", parts[4] if len(parts) > 4 else ""))
    return samples


def decimals(samples):
    """The channel's display decimals, read from Reviewer's own display text."""
    places = [len(s.shown.split(".")[1]) if "." in s.shown else 0
              for s in samples if s.value is not None and s.shown and s.shown[-1].isdigit()]
    return max(places) if places else 1


def rounded(value, places):
    if value is None:
        return None
    return float(Decimal(repr(value)).quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP))


def summarise(samples, start_ms, end_ms):
    """Statistics for start_ms <= t <= end_ms, with everything needed to trace them to the records."""
    inside = sorted((s for s in samples if start_ms <= s.ms <= end_ms), key=lambda s: s.ms)
    if any(s.aggregated for s in inside):
        raise ValueError("Reviewer returned aggregated samples, not raw records")
    markers = [s.ms for s in inside if s.value is None]
    by_time = {}
    for s in inside:
        if s.value is not None:
            by_time.setdefault(s.ms, []).append(s.value)
    duplicates = {t: v for t, v in by_time.items() if len(v) > 1}
    conflicting = sorted(t for t, v in duplicates.items() if len(set(v)) > 1)
    values = [(t, v[0]) for t, v in sorted(by_time.items())]
    result = dict(samples=len(values), noDataMarkers=markers, duplicateTimestamps=sorted(duplicates),
                  conflictingTimestamps=conflicting, gaps=[], decimals=decimals(inside))
    if conflicting:
        return dict(result, status="Withheld: the same time has different values")
    if not values:
        return dict(result, status="No data")
    steps = [b[0] - a[0] for a, b in zip(values, values[1:])]
    step = stats.median(steps) if steps else 0
    result["intervalMs"] = step
    result["gaps"] = [(a[0], b[0]) for a, b in zip(values, values[1:]) if step and b[0] - a[0] > 1.5 * step]
    low = min(values, key=lambda x: x[1])
    high = max(values, key=lambda x: x[1])
    return dict(result, status="OK", first=values[0][1], last=values[-1][1], min=low[1], max=high[1],
                mean=math.fsum(v for _, v in values) / len(values), firstTime=values[0][0], lastTime=values[-1][0],
                minTime=low[0], maxTime=high[0])


def compare(ours, reviewer, printed=None):
    """Agreement with Reviewer's statistics (full precision) and with the values printed in its PDF."""
    problems = []
    if ours.get("status") != "OK":
        return [ours.get("status", "Not calculated")]
    if reviewer is None:
        problems.append("Reviewer gave no statistics for this channel")
    else:
        if reviewer.get("containsInvalidDataForStatistics"):
            problems.append("Reviewer marks the data as invalid for statistics")
        for field in FIELDS:
            theirs = reviewer.get(field)
            if theirs is None or abs(ours[field] - theirs) > TOLERANCE * max(1.0, abs(theirs)):
                problems.append(f"{field}: calculated {ours[field]!r}, Reviewer {theirs!r}")
    if isinstance(printed, dict):
        names = dict(first="start", last="end", min="min", max="max", mean="mean")
        for field, key in names.items():
            if rounded(ours[field], ours["decimals"]) != printed.get(key):
                problems.append(f"{field}: calculated {rounded(ours[field], ours['decimals'])}, printed {printed.get(key)}")
    return problems


def local(ms, offset_ms):
    return EPOCH + timedelta(milliseconds=ms + offset_ms)


def stamp(ms, offset_ms):
    return local(ms, offset_ms).strftime("%d/%m/%Y %H:%M:%S")


def utc_ms(iso):
    value = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return round((value - EPOCH) / timedelta(milliseconds=1))


def fetch(page, group, interval):
    """Reviewer's raw samples and its own statistics for the whole record (read-only requests)."""
    start, end = (interval[k].replace("Z", "")[:23] for k in ("start", "end"))
    raw = page.evaluate(FETCH, ["groupsamples", dict(
        groupId=group["groupId"], start=start, end=end, numberOfPoints=POINTS_PER_DAY, messageTypes=[],
        includeMessages=False, includeValues=True, sampleInterval=0)])
    sample = raw.get("groupSample") if isinstance(raw, dict) else None
    if not sample or not isinstance(sample.get("channels"), list):
        raise RuntimeError("Reviewer returned no raw samples for the statistics")
    official = page.evaluate(FETCH, [f"groupsamples/statistics?groupId={group['groupId']}&start={start}&end={end}&sampleInterval=0", None])
    return sample, {s["channelName"]: s for s in (official or {}).get("statistics", [])}


COLUMNS = ("Record", "Instrument", "Report day", "Report", "Channel", "Units",
           "Range Start (time)", "Range End (time)", "Range Start", "Range End", "Min", "Max", "Avg",
           "Min at", "Max at", "Samples", "Sample interval (min)", "No Data markers", "Gaps", "Duplicate times",
           "Matches Reviewer", "Notes",
           "Avg (full precision)", "Reviewer Range Start", "Reviewer Range End", "Reviewer Min", "Reviewer Max", "Reviewer Avg")


def build_rows(units, sample, official, printed, interval, group, report_day):
    """One row per channel, in report order. `printed` maps channel name to the values read from the PDF."""
    offset = int(group.get("timezoneOffset") or 0)
    start_ms, end_ms = utc_ms(interval["start"]), utc_ms(interval["end"])
    channels = {c["channelName"]: c for c in sample["channels"]}
    rows, mismatches = [], []
    for _, label, members in units:
        for name in members:
            channel = channels.get(name)
            ours = summarise(parse_points(channel.get("dataPoints") or []), start_ms, end_ms) if channel else dict(status="No data", samples=0, noDataMarkers=[], gaps=[], duplicateTimestamps=[], decimals=1)
            theirs = official.get(name)
            problems = compare(ours, theirs, printed.get(name))
            ok = ours.get("status") == "OK" and not problems
            if not ok:
                mismatches.append(dict(channel=name, problems=problems))
            places = ours["decimals"]
            notes = list(problems) if not ok else []
            notes += [f"No Data marker at {stamp(t, offset)}" for t in ours["noDataMarkers"]]
            notes += [f"gap {stamp(a, offset)} to {stamp(b, offset)}" for a, b in ours["gaps"]]
            have = ours.get("status") == "OK"
            rows.append(dict(
                record=group["groupName"], instrument=group["instrument"]["instrumentName"], day=report_day, report=label,
                channel=name, units=(channel or {}).get("units") or "",
                startTime=stamp(start_ms, offset), endTime=stamp(end_ms, offset),
                first=rounded(ours.get("first"), places), last=rounded(ours.get("last"), places),
                min=rounded(ours.get("min"), places), max=rounded(ours.get("max"), places), mean=rounded(ours.get("mean"), places),
                minAt=stamp(ours["minTime"], offset) if have else "", maxAt=stamp(ours["maxTime"], offset) if have else "",
                samples=ours["samples"], interval=round(ours.get("intervalMs", 0) / 60000, 2),
                markers=len(ours["noDataMarkers"]), gaps=len(ours["gaps"]), duplicates=len(ours["duplicateTimestamps"]),
                matches=ok, notes="; ".join(notes), meanFull=ours.get("mean"),
                **{f"reviewer_{f}": (theirs or {}).get(f) for f in FIELDS}))
    return rows, mismatches


def as_table(rows):
    keys = ("record", "instrument", "day", "report", "channel", "units", "startTime", "endTime", "first", "last",
            "min", "max", "mean", "minAt", "maxAt", "samples", "interval", "markers", "gaps", "duplicates", "matches",
            "notes", "meanFull", *(f"reviewer_{f}" for f in FIELDS))
    return [list(COLUMNS)] + [[row[k] for k in keys] for row in rows]


METHOD = [["Item", "Definition"],
          ["Range", "From Range Start (time) to Range End (time), both included: 23:58 on the previous day to 23:58 on the report day (instrument time)."],
          ["Range Start / Range End", "The first and last recorded value in the range."],
          ["Min / Max", "The smallest and largest recorded value; 'Min at' and 'Max at' give the first time it occurred."],
          ["Avg", "Arithmetic mean of every recorded value in the range; each sample counts once. Same as Reviewer's Avg."],
          ["Rounding", "Shown with the channel's display decimals, half away from zero. 'Avg (full precision)' is unrounded."],
          ["No Data markers", "Reviewer marks each break in the recording with a sample without a value; markers are not values."],
          ["Gaps", "Spaces between samples longer than 1.5 times the usual sample interval."],
          ["Duplicate times", "Same time and value: counted once. Same time, different values: statistics withheld."],
          ["Matches Reviewer", "Yes when all five values equal Reviewer's own statistics to full precision and the values printed in its PDF."],
          ["Source", "Raw samples and statistics read from Reviewer (groupsamples and groupsamples/statistics). The native PDF is unchanged."]]


def write_csv(path, rows):
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    for row in as_table(rows):
        writer.writerow(["'" + c if isinstance(c, str) and c[:1] in ("=", "+", "-", "@") and not _number(c) else c for c in row])
    pending = path.with_name(path.name + ".part")
    pending.write_bytes(buffer.getvalue().encode("utf-8-sig"))
    pending.replace(path)


def _number(text):
    try:
        float(text)
        return True
    except ValueError:
        return False


def write_excel(path, rows):
    from .xlsx import write_xlsx
    pending = path.with_name(path.name + ".part")
    write_xlsx(pending, [("Statistics", as_table(rows)), ("Method", METHOD)])
    pending.replace(path)


def summary_html(rows, title):
    from html import escape
    head = "".join(f"<th>{escape(c)}</th>" for c in ("Report", "Channel", "Units", "Range Start", "Range End", "Min", "Max", "Avg", "Samples", "Matches Reviewer", "Notes"))
    body = "".join(
        "<tr>" + "".join(f"<td>{escape('' if v is None else str(v))}</td>" for v in (
            r["report"], r["channel"], r["units"], r["first"], r["last"], r["min"], r["max"], r["mean"], r["samples"],
            "Yes" if r["matches"] else "No", r["notes"])) + "</tr>" for r in rows)
    first = rows[0] if rows else {}
    return (f"<!doctype html><meta charset='utf-8'><title>{escape(title)}</title><style>"
            "body{font:9px Arial,sans-serif;margin:0}h1{font-size:14px;margin:0 0 4px}p{margin:0 0 8px}"
            "table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:2px 4px;text-align:left;vertical-align:top}"
            "th{background:#eee}tr{page-break-inside:avoid}</style>"
            f"<h1>{escape(title)}</h1><p>Record {escape(first.get('record', ''))} · Instrument {escape(first.get('instrument', ''))} · "
            f"Range {escape(first.get('startTime', ''))} to {escape(first.get('endTime', ''))} (both included). "
            "Calculated from Reviewer's raw samples and checked against Reviewer's own statistics. The native Reviewer PDFs remain the primary record.</p>"
            f"<table><tr>{head}</tr>{body}</table>")


def write_pdf(page, path, rows, title, channel):
    """Render the summary with a separate headless Chrome (PDF printing needs headless)."""
    browser = page.context.browser
    if browser is None:
        raise RuntimeError("No browser available to print the summary")
    options = {"headless": True}
    if channel:
        options["channel"] = channel
    printer = browser.browser_type.launch(**options)
    try:
        sheet = printer.new_page()
        sheet.set_content(summary_html(rows, title))
        pending = path.with_name(path.name + ".part")
        sheet.pdf(path=str(pending), format="A4", landscape=True, display_header_footer=True,
                  header_template="<span></span>",
                  footer_template="<div style='font-size:8px;width:100%;text-align:center'><span class='pageNumber'></span>/<span class='totalPages'></span></div>",
                  margin=dict(top="10mm", bottom="12mm", left="8mm", right="8mm"))
    finally:
        printer.close()
    from .pdf import page_texts
    text = " ".join(" ".join(page_texts(pending)).split())
    missing = [r["channel"] for r in rows if " ".join(r["channel"].split()) not in text]
    if missing:
        raise RuntimeError(f"Summary PDF lacks channels: {missing}")
    pending.replace(path)
