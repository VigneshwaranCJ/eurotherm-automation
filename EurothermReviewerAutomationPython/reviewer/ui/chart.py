from time import perf_counter

from playwright.sync_api import TimeoutError as PlaywrightTimeout

from ..common.errors import WorkflowError
from ..common.time import utc_time
from .groups import group_card
from ..ranges import require_data

LOADED = """() => {
    const e=document.querySelector('#testAuto_chartdisplay_print');
    if(!e) return false;
    const s=window.angular.element(e).scope();
    return !s.chartDataLoading && !s.navigatorDataLoading;
}"""
PICKER_VALUE = "e => window.jQuery(e).find('.date').data('DateTimePicker').date().toISOString()"


def select_date(picker, stamp):
    picker.evaluate("""(e,stamp)=>{
        const p=window.jQuery(e).find('.date').data('DateTimePicker');
        if(!p) throw new Error('Reviewer date picker is not initialized');
        const scope=window.angular.element(e).isolateScope(), m=window.moment.utc(stamp);
        if(scope.chartSettings?.dateSettings) m.utcOffset(window.moment.calculateOffset(m,scope.chartSettings.dateSettings));
        p.show();p.date(m);p.hide();
    }""", stamp)


def open_chart(page, group, interval, settings, log, run_id):
    began = perf_counter()
    require_data(group, interval)
    with page.expect_response(lambda r: r.url.endswith("/api/groupsamples") and r.status == 200, timeout=90000):
        group_card(page, group).click()
    page.wait_for_url("**/#/visualizer?**", timeout=90000)
    if "chartType=linear" not in page.url:
        raise WorkflowError("CHART_LOAD_FAILED", "Selected chart is not linear")
    page.wait_for_function("() => window.jQuery('date-picker-start .date').data('DateTimePicker') && window.jQuery('date-picker-end .date').data('DateTimePicker')", timeout=90000)
    dates = page.locator("date-picker-start:visible,date-picker-end:visible")
    if dates.count() != 2:
        raise WorkflowError("CHART_LOAD_FAILED", "Expected two live chart date controls")
    start, end = interval["start"], interval["end"]
    def matches(response, match_end=False):
        if not response.url.endswith("/api/groupsamples") or response.status != 200:
            return False
        query = response.request.post_data_json
        return utc_time(query["start"]) == utc_time(start) and (not match_end or utc_time(query["end"]) == utc_time(end))
    with page.expect_response(matches, timeout=120000) as pending:
        select_date(dates.nth(0), start)
    data = pending.value.json()
    page.wait_for_function(LOADED, timeout=120000)
    if utc_time(dates.nth(1).evaluate(PICKER_VALUE)) != utc_time(end):
        with page.expect_response(lambda r: matches(r, True), timeout=120000) as pending:
            select_date(dates.nth(1), end)
        data = pending.value.json()
    channels = (data.get("groupSample") or {}).get("channels", [])
    if not any(c.get("dataPoints") for c in channels):
        raise WorkflowError("MISSING_DATA", "Selected interval has no measurement samples")
    page.wait_for_function(LOADED, timeout=120000)
    opened = page.locator("#testAuto_chartdisplay_print").evaluate("e => window.angular.element(e).scope().chartSettings.group")
    if opened != group["groupId"]:
        raise WorkflowError("CHART_LOAD_FAILED", f"Chart opened {opened!r} instead of the selected record {group['groupId']!r}")
    accepted = [dates.nth(i).evaluate(PICKER_VALUE) for i in range(2)]
    if [utc_time(s) for s in accepted] != [utc_time(start), utc_time(end)]:
        raise WorkflowError("CHART_LOAD_FAILED", "Chart dates changed from the requested interval")
    all_selected = page.locator("#testAuto_chartdisplay_print").evaluate("e => window.angular.element(e).scope().chartSettings.channelStatuses.allSelected")
    if not all_selected:
        page.get_by_text("Show/Hide All", exact=True).click()
    if not page.locator("svg:visible,canvas:visible").count():
        raise WorkflowError("CHART_LOAD_FAILED", "No visible chart graphic rendered")
    if settings.report_screenshots:
        page.screenshot(path=str(settings.screenshots / f"chart-{run_id}.png"), full_page=True)
    log("chart", dict(url=page.url, start=start, end=end, reused=False, durationMs=round((perf_counter() - began) * 1000),
                      channels=[dict(name=c["channelName"], units=c.get("units"), points=len(c.get("dataPoints", []))) for c in channels]))
    return dict(start=start, end=end, channels=channels,
                displayStart=dates.nth(0).locator("input").input_value(),
                displayEnd=dates.nth(1).locator("input").input_value())


# Reviewer's cursors, the visible range and the first/last sample of the wanted channels, all in
# Reviewer's own milliseconds. Segments are counted only where they overlap the visible range.
CURSOR_STATE = """(e, names) => {
    const s = window.angular.element(e).scope(), c = s.chartSettings, d = s.chartData.highResDataSet;
    const start = c.viewerDataPointOffsetStart, end = c.viewerDataPointOffsetEnd;
    const samples = d.channels.filter(x => names.includes(x.channelName)).map(x => {
        const p = x.dataPoints.map(v => v.recordedMilliseconds).filter(t => t >= start && t <= end);
        return {name: x.channelName, first: p.length ? p[0] : null, last: p.length ? p[p.length - 1] : null};
    });
    return {cursor: c.cursor.dateTimeOffset, dual: c.dualCursor.dateTimeOffset, ready: !!c.dualCursor.ready,
            start, end, width: c.currentChartWidth, axes: c.verticalAxes.length, samples,
            segments: d.segments.filter(g => g.startPosMs < end && g.endPosMs > start).length};
}"""
RANGE_MODE = "#testAuto_chartdisplay_dualCursor"
CURSOR_MOVED = """([selector, which, position]) => {
    const c = window.angular.element(document.querySelector(selector)).scope().chartSettings;
    return (which === 'dual' ? c.dualCursor : c.cursor).dateTimeOffset !== position;
}"""
MAX_CURSOR_STEPS = 30
AXIS_WIDTH = 40  # Reviewer reserves this many pixels for each vertical axis, left of the plot.


def set_range_cursors(page, chart, names, log):
    """Place Reviewer's two range cursors so its statistics cover every sample of `names` in the range.

    Uses Reviewer's own controls: a click sets the first cursor, Range mode and a second click set
    the second, and the arrow keys move a cursor to the next sample. The result is read back
    from Reviewer, and a range that cannot be covered is refused instead of reported in part.
    """
    began = perf_counter()
    names = list(names)
    control = page.locator("#testAuto_chartdisplay_print")

    def state():
        return control.evaluate(CURSOR_STATE, names)

    def covers(now):
        return (now["cursor"] is not None and now["dual"] is not None
                and now["cursor"] <= first and now["dual"] >= last)

    now = state()
    if now["segments"] > 1:
        raise WorkflowError("RECORDING_INTERRUPTED", f"The recording is split into {now['segments']} segments in this range, "
                            "for example by a power cut or restart. Reviewer cannot give one set of statistics across segments.")
    empty = [s["name"] for s in now["samples"] if s["first"] is None]
    if empty or len(now["samples"]) != len(names):
        raise WorkflowError("MISSING_DATA", f"Channels without samples in this range: {empty or names}")
    first, last = min(s["first"] for s in now["samples"]), max(s["last"] for s in now["samples"])
    reused = covers(now)
    if not reused:
        plot = page.locator(".plotter-container:visible").first
        if now["dual"] is not None or now["ready"]:
            page.locator(RANGE_MODE).click()  # Range mode is on: this turns it off and frees the first cursor.
            page.wait_for_timeout(100)

        def click_at(offset):
            current = state()
            plot.click(position=dict(x=current["axes"] * AXIS_WIDTH + offset, y=plot.bounding_box()["height"] / 2))
            page.wait_for_timeout(100)

        def step(key, which, arrived):
            # A click lands within a few samples of its target; one key press moves one sample.
            for _ in range(MAX_CURSOR_STEPS):
                position = state()[which]
                if position is None or arrived(position):
                    return
                page.keyboard.press(key)
                try:
                    page.wait_for_function(CURSOR_MOVED, arg=["#testAuto_chartdisplay_print", which, position], timeout=2000)
                except PlaywrightTimeout:
                    return  # Reviewer refused to move further.

        if state()["cursor"] is None or state()["cursor"] > first:
            click_at(1)
            step("ArrowLeft", "cursor", lambda position: position <= first)
        page.locator(RANGE_MODE).click()
        page.wait_for_timeout(100)
        click_at(now["width"] - 3)
        step("ArrowRight", "dual", lambda position: position >= last)
        now = state()
        if not covers(now):
            raise WorkflowError("RANGE_CURSORS_FAILED", "Reviewer's range cursors do not cover the whole requested range")
    chart["rangeCursors"] = dict(startOffsetMs=now["cursor"] - now["start"], endOffsetMs=now["dual"] - now["start"])
    log("rangeCursors", dict(chart["rangeCursors"], channels=names, reused=reused,
                             atRangeStart=now["cursor"] == now["start"], atRangeEnd=now["dual"] == now["end"],
                             durationMs=round((perf_counter() - began) * 1000)))


CLOSE_PRINT = "#testAuto_print_page_title ~ .fa-close"


def resume_chart(page, group, opened, log):
    """Return to the chart already open for this record and interval instead of reopening it.

    Closes the print view left by the previous report, then re-verifies what open_chart
    verified: linear chart, loaded data, the same record, both requested dates and a
    rendered graphic. Returns a fresh copy of `opened`, or None when the chart must be
    reopened from the records list.
    """
    began = perf_counter()
    try:
        title = page.locator("#testAuto_print_page_title")
        if title.count() and title.first.is_visible():
            page.locator(CLOSE_PRINT).first.click()
            title.first.wait_for(state="hidden", timeout=30000)
        if "#/visualizer?" not in page.url or "chartType=linear" not in page.url:
            raise WorkflowError("CHART_LOAD_FAILED", "Reviewer is no longer showing the linear chart")
        page.locator("#testAuto_chartdisplay_print").wait_for(state="visible", timeout=30000)
        page.wait_for_function(LOADED, timeout=120000)
        shown = page.locator("#testAuto_chartdisplay_print").evaluate("e => window.angular.element(e).scope().chartSettings.group")
        if shown != group["groupId"]:
            raise WorkflowError("CHART_LOAD_FAILED", f"Chart shows {shown!r} instead of {group['groupId']!r}")
        dates = page.locator("date-picker-start:visible,date-picker-end:visible")
        if dates.count() != 2:
            raise WorkflowError("CHART_LOAD_FAILED", "Expected two live chart date controls")
        accepted = [utc_time(dates.nth(i).evaluate(PICKER_VALUE)) for i in range(2)]
        if accepted != [utc_time(opened["start"]), utc_time(opened["end"])]:
            raise WorkflowError("CHART_LOAD_FAILED", "Chart dates changed from the requested interval")
        displayed = [dates.nth(i).locator("input").input_value() for i in range(2)]
        if displayed != [opened["displayStart"], opened["displayEnd"]]:
            raise WorkflowError("CHART_LOAD_FAILED", "Displayed chart dates changed")
        if not page.locator("svg:visible,canvas:visible").count():
            raise WorkflowError("CHART_LOAD_FAILED", "No visible chart graphic rendered")
    except Exception as error:
        log("chartReopened", dict(reason=str(error).splitlines()[0][:300]))
        return None
    log("chart", dict(url=page.url, start=opened["start"], end=opened["end"], reused=True,
                      durationMs=round((perf_counter() - began) * 1000)))
    return dict(opened, channels=list(opened["channels"]))
