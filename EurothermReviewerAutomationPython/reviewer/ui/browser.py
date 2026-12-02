from contextlib import contextmanager
from urllib.parse import urlparse

from playwright.sync_api import Error, sync_playwright


def _wait_ready(page):
    page.set_default_timeout(30000)
    page.wait_for_function(
        "() => window.angular?.element(document.body).scope()?.$root.globalSettings?.dateFormat",
        timeout=90000,
    )


def replace_page(page, settings):
    """Open Reviewer in a new tab of the same session and close the crashed one.

    The context is kept, so its TLS and localhost-only rules still apply.
    """
    fresh = page.context.new_page()
    fresh.goto(settings.url, timeout=90000)
    _wait_ready(fresh)
    try:
        page.close()
    except Error:
        pass  # The crashed tab is already unusable.
    return fresh


@contextmanager
def open_reviewer(settings):
    with sync_playwright() as playwright:
        options = {"headless": settings.headless}
        if settings.channel:
            options["channel"] = settings.channel
        browser = playwright.chromium.launch(**options)
        try:
            context = browser.new_context(accept_downloads=True)
            page = context.new_page()
            try:
                page.goto(settings.url, timeout=90000)
            except Error as error:
                if not settings.tls_exception or "CERT" not in str(error).upper():
                    raise
                context.close()
                context = browser.new_context(ignore_https_errors=True, accept_downloads=True)
                context.route(
                    "**/*",
                    lambda route: route.continue_()
                    if urlparse(route.request.url).hostname == "localhost"
                    else route.abort(),
                )
                page = context.new_page()
                page.goto(settings.url, timeout=90000)
            _wait_ready(page)
            yield page
        finally:
            browser.close()
