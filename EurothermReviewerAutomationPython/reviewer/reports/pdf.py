"""Native PDF download and parsed content verification."""
from datetime import datetime, timezone
import re
import shutil
from time import perf_counter
from .validation import message_only, verify_page_count, verify_statistics_page, verify_text


def _output_path(group, settings):
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    label = "HistoricalTest" if settings.range_mode == "latestAvailable" else "Report"
    name = re.sub(r"[^a-zA-Z0-9_-]", "-", group["groupName"])
    output = settings.reports / (settings.report_name or f"{name}_{label}_Python_{stamp}.pdf")
    if settings.report_name and output.exists():
        output = output.with_name(f'{output.stem}_{stamp}{output.suffix}')
    if output.exists():
        raise RuntimeError("Report output already exists")
    return output


def page_texts(path):
    """Text of every page, one string per page, with "\\n" line endings.

    Uses PDFium, about 17x faster than pypdf on Reviewer's reports. On all 105 PDFs of a
    35-channel run it gave the same footers, headers, timestamps, channel names and
    boundaries as pypdf. PDFium ends lines with "\\r\\n"; the checks expect "\\n".
    """
    import pypdfium2 as pdfium
    document = pdfium.PdfDocument(str(path))
    try:
        texts = []
        for index in range(len(document)):
            page = document[index]
            textpage = page.get_textpage()
            try:
                texts.append(textpage.get_text_bounded().replace("\r\n", "\n").replace("\r", "\n"))
            finally:
                textpage.close()
                page.close()
        return texts
    finally:
        document.close()


def _verify_and_publish(pending_output, output, group, chart, settings, log, native_filename, began, **extra):
    """Check a staged .part PDF completely; only a PDF that passes every check is renamed into place."""
    with pending_output.open('rb') as stream:
        signature = stream.read(5)
    if signature != b"%PDF-":
        raise RuntimeError("Downloaded artifact is not a PDF")
    texts = page_texts(pending_output)
    if not texts:
        raise RuntimeError("PDF contains no pages")
    text = "\n".join(texts)
    evidence = verify_text(text, group, chart, settings) or {}
    pages = verify_page_count(texts, settings, chart.get("previewPages"))
    if getattr(settings, "range_statistics", False) and not message_only(settings):
        verify_statistics_page(texts, settings)
    result = dict(output=str(output), size=pending_output.stat().st_size, pages=pages,
                  nativeFilename=native_filename, readable=True, channelCount=len(chart["channels"]),
                  **evidence, **extra)
    pending_output.replace(output)
    # Prefixed with the folder: split reports reuse names such as 01_ULTF-01.pdf in channel, pen and message.
    (settings.logs / f"{output.parent.name}_{output.name}.txt").write_text(text, encoding="utf-8")
    invalid = [name for name, values in evidence.get("statistics", {}).items() if values == "Invalid data"]
    if invalid:
        log("invalidStatistics", dict(output=str(output), channels=invalid,
                                      reason="Reviewer marks the statistics as invalid data for this range"))
    if evidence.get("deselectedChannelsInMessages"):
        log("messageScopeWarning", dict(channels=evidence["deselectedChannelsInMessages"],
                                        reason="Reviewer scopes messages to the source group, not the selected channels"))
    log("pdfVerified", dict(result, durationMs=round((perf_counter() - began) * 1000)))
    return result


def download_pdf(page, group, chart, settings, log):
    began = perf_counter()
    if shutil.disk_usage(settings.reports).free < 100 * 1024 * 1024:
        raise RuntimeError("Less than 100 MB available for report output")
    with page.expect_download(timeout=180000) as pending:
        page.get_by_role("button", name="Download PDF", exact=True).click()
    download = pending.value
    if download.failure():
        raise RuntimeError(f"Native PDF download failed: {download.failure()}")
    output = _output_path(group, settings)
    pending_output = output.with_suffix('.pdf.part')
    download.save_as(pending_output)
    return _verify_and_publish(pending_output, output, group, chart, settings, log, download.suggested_filename, began)


def publish_shared_copy(source, group, chart, settings, log):
    """Publish a byte-identical copy of an already verified native PDF under this report's name.

    Used only for Message Logs, whose native content does not depend on the selected channel.
    The copy is staged and checked again against this report's own channel selection.
    """
    began = perf_counter()
    output = _output_path(group, settings)
    pending_output = output.with_suffix('.pdf.part')
    shutil.copyfile(source["output"], pending_output)
    return _verify_and_publish(pending_output, output, group, chart, settings, log, source.get("nativeFilename"), began,
                               sharedFrom=source["output"])
