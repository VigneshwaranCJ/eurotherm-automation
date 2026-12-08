"""Small local server for the Report Runner page.

It serves index.html, style.css and app.js, and starts the existing command
`python -m reviewer workflow:run` for the date chosen on the page. A report day is fixed: from
DAY_CUT on the previous day to DAY_CUT on that day.
Imports into Reviewer stay blocked (REVIEWER_BLOCK_IMPORTS=true).
Only this PC can reach it: it listens on 127.0.0.1.

The run is started as its own process and its details are saved in runs/current.json,
so closing or restarting this server does not stop a run, and the page picks it up again.
"""
import json
import os
import re
import subprocess
import sys
import threading
import time
import traceback
from datetime import date, datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
# The automation project: REPORT_RUNNER_PROJECT if set, else the site install, else the copy beside this folder.
SITE_PROJECT = Path(r"D:\Ceiyone\EurothermReviewerAutomationPython")
PROJECT = Path(os.environ.get("REPORT_RUNNER_PROJECT")
               or (SITE_PROJECT if SITE_PROJECT.is_dir() else HERE.parent / "EurothermReviewerAutomationPython"))
PYTHON = PROJECT / ".venv" / "Scripts" / "python.exe"
CONFIG = PROJECT / ".tmp" / "e2e" / "r5" / "wf-day.json"
LOCK = PROJECT / ".tmp" / "automation.lock"
OFFSET = "+05:30"  # The instrument records in IST.
IST = timezone(timedelta(hours=5, minutes=30))
DAY_CUT = "23:58"  # A report day runs from this time on the previous day to this time on the chosen day.
HOST, PORT = "127.0.0.1", 8780
RUNS = HERE / "runs"
CURRENT = RUNS / "current.json"
FILES = {"/": ("index.html", "text/html"), "/index.html": ("index.html", "text/html"),
         "/style.css": ("style.css", "text/css"), "/app.js": ("app.js", "text/javascript")}
DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
PROFILE_NAMES = {"graph": "Channel log", "pen-log": "Pen log", "message-log": "Message log"}

sys.path.insert(0, str(PROJECT))
from reviewer.pipeline.recovery import owner_active  # noqa: E402  (the project's own process check)
from reviewer.config import WORKSPACE, inside_root  # noqa: E402
from reviewer.pipeline.calendar import discover  # noqa: E402
from reviewer.pipeline.inputs import select_unique_input  # noqa: E402
from reviewer.instrument.duplicates import archive_index, in_archive  # noqa: E402

MAX_LISTED = 200  # Input files shown on the page.

state_lock = threading.Lock()


def load_run():
    try:
        return json.loads(CURRENT.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def save_run(run):
    RUNS.mkdir(exist_ok=True)
    temporary = CURRENT.with_suffix(".tmp")
    temporary.write_text(json.dumps(run, indent=2), encoding="utf-8")
    temporary.replace(CURRENT)


def expected_reports():
    try:
        config = json.loads(CONFIG.read_text(encoding="utf-8-sig"))
        channels = len(config.get("channels", []))
        # Channels that share one PDF (such as a room's temperature and humidity) count as one report.
        shared = sum(len(entry.get("channels", [])) - 1 for entry in config.get("combined_reports", []))
        return (channels - shared) * 3 if config.get("split_by_channel") else 3, channels
    except (OSError, ValueError):
        return 0, 0


def lock_state():
    """'none', 'active' (its process is running) or 'stale' (left by a run that has ended)."""
    try:
        owner = int(LOCK.read_text().strip())
    except FileNotFoundError:
        return "none", None
    except (OSError, ValueError):
        return "active", None  # Unreadable: treat as active, never clear it.
    return ("stale" if owner_active(owner) is False else "active"), owner


def read_events(path):
    """Parse the run's output: JSON event lines plus any plain error lines."""
    events, errors = [], []
    try:
        lines = Path(path).read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return events, errors
    for line in lines:
        line = line.strip()
        if not line:
            continue
        try:
            item = json.loads(line)
            if isinstance(item, dict) and "event" in item:
                events.append(item)
        except ValueError:
            if re.match(r"^[A-Z_]+: ", line):
                errors.append(line)
    return events, errors


def record_id():
    try:
        return json.loads(CONFIG.read_text(encoding="utf-8-sig")).get("record_id")
    except (OSError, ValueError):
        return None


def data_range():
    """The record's data range in Reviewer, as seen by the most recent run that reached the check (IST)."""
    name = record_id()
    logs = sorted(RUNS.glob("*.log"), key=lambda p: p.stat().st_mtime, reverse=True) if RUNS.is_dir() else []
    for path in logs[:20]:
        events, _ = read_events(path)
        for e in reversed(events):
            if e["event"] != "recordingRanges":
                continue
            for group in (e.get("data") or {}).get("groups", []):
                if group.get("name") == name:
                    try:  # Reviewer's group range fields are UTC without a zone marker.
                        start, end = (datetime.fromisoformat(group[k][:19]).replace(tzinfo=timezone.utc).astimezone(IST)
                                      for k in ("start", "end"))
                    except (KeyError, TypeError, ValueError):
                        return None
                    seen = local_time(e)
                    return dict(record=name, start=start.strftime("%Y-%m-%dT%H:%M"), end=end.strftime("%Y-%m-%dT%H:%M"),
                                checked=seen.strftime("%d/%m/%Y %H:%M") if seen else None)
    return None


def local_time(event):
    try:  # Event times are UTC; the page shows IST whatever zone this PC is set to.
        return datetime.fromisoformat(event["time"].replace("Z", "+00:00")).astimezone(IST)
    except (KeyError, ValueError):
        return None


def describe(event):
    """A short readable line for the activity list, or None to hide the event."""
    name, data = event["event"], event.get("data") or {}
    when = local_time(event)
    at = when.strftime("%H:%M:%S") if when else ""
    if name == "start":
        return f"{at} Run started"
    if name == "fileVerified":
        return f"{at} Input file checked"
    if name == "applicationAccessible":
        return f"{at} Reviewer opened"
    if name == "profileStarted":
        return f"{at} Starting {PROFILE_NAMES.get(data.get('profile'), data.get('profile'))}"
    if name == "pdfVerified":
        output = Path(data.get("output", ""))
        return f"{at} {'Reused' if data.get('reused') else 'Saved'} {output.parent.name}\\{output.name}"
    if name == "reportRetry":
        return f"{at} Reviewer was slow; retrying {data.get('channel', 'the report')}"
    if name == "preflightWarning":
        return f"{at} Warning: {data.get('message', data.get('code', ''))}"
    if name == "messageLogSkipped":
        return f"{at} No messages in this time range; message PDFs skipped"
    if name == "failure":
        if "Stop requested" in (data.get("message") or ""):
            return f"{at} Stopped as requested; finished reports are kept"
        details = "; ".join(i.get("message", "") for i in data.get("details") or [] if isinstance(i, dict))
        return f"{at} FAILED: {details or data.get('message', '')}"
    if name == "statisticsSummary":
        if data.get("mismatching"):
            return f"{at} Warning: statistics saved, but {data['mismatching']} of {data.get('channels')} channels differ from Reviewer"
        return f"{at} Statistics saved (Excel, CSV, PDF); all {data.get('channels')} channels match Reviewer"
    if name == "complete":
        return f"{at} Finished"
    return None


def status():
    total, channels = expected_reports()
    lock, lock_owner = lock_state()
    with state_lock:
        run = load_run()
    try:
        config = read_config()
        input_folder, input_file = config.get("input_dir"), config.get("input_file", "")
    except (OSError, ValueError):
        input_folder = input_file = None
    result = dict(running=False, lock=lock, inputFolder=input_folder, inputFile=input_file, inputProblem=input_problem(),
                  totalReports=total, reportsPerDay=total, channels=channels, offset=OFFSET, dayCut=DAY_CUT,
                  dataRange=data_range())
    if run is None:
        return result
    running = owner_active(run["pid"]) is not False
    events, errors = read_events(run["log"])
    done = [e for e in events if e["event"] == "pdfVerified"]
    folder = str(Path(done[0]["data"]["output"]).parent.parent) if done else None
    channel = None
    for e in reversed(events):
        if e["event"] == "channelsSelected":
            selected = (e.get("data") or {}).get("selected") or []
            channel = " + ".join(selected) if 1 <= len(selected) <= 4 else None
            break
    profile = next((e["data"].get("profile") for e in reversed(events) if e["event"] == "profileStarted"), None)
    failure = None
    for e in reversed(events):
        if e["event"] == "failure":
            data = e.get("data") or {}
            # Include the code and each issue: "Reporting preflight failed" alone does not say why.
            details = "; ".join(i.get("message", "") for i in data.get("details") or [] if isinstance(i, dict))
            failure = f"{data.get('code', 'ERROR')}: {data.get('message', '')}" + (f" ({details})" if details else "")
            break
    stop_requested = Path(run["stop"]).exists()
    if running:
        outcome = "Stopping" if stop_requested else "Running"
    elif any(e["event"] == "complete" for e in events):
        outcome = "Completed"
    elif stop_requested:
        outcome = "Stopped"
    else:
        outcome = "Failed"
    error = None
    if outcome == "Failed":
        error = failure or (errors[-1] if errors else "The run ended unexpectedly (the process was closed).")
    last = local_time(events[-1]) if events else None
    end_time = time.time() if running or last is None else last.timestamp()
    # The settings may have changed since this run, so use the total it started with.
    result.update(totalReports=run.get("totalReports") or max(total, len(done)), running=running, ownRunActive=running and lock_owner == run["pid"], outcome=outcome,
                  start=run["start"], end=run["end"], startedAt=run["startedAt"], showBrowser=run.get("showBrowser"),
                  elapsedSeconds=max(0, int(end_time - run["began"])), reportsDone=len(done),
                  messagesSkipped=any(e["event"] == "messageLogSkipped" for e in events), folder=folder,
                  currentProfile=PROFILE_NAMES.get(profile), currentChannel=channel, error=error,
                  activity=[line for line in (describe(e) for e in events) if line][-12:], logFile=run["log"])
    return result


def read_config():
    return json.loads(CONFIG.read_text(encoding="utf-8-sig"))


def input_info(folder=None, filename=None):
    """The UHH input folder, the .uhh files in it (subfolders included) and the one a run would use."""
    config = read_config()
    folder = config.get("input_dir", str(WORKSPACE / "Input_uhh_files")) if folder is None else folder
    filename = config.get("input_file", "") if filename is None else filename
    result = dict(folder=str(folder), file=filename, files=[], total=0, selected=None, error=None,
                  workspace=str(WORKSPACE))
    try:
        if not isinstance(folder, str) or not folder.strip():
            raise ValueError("Enter the input folder")
        path = inside_root(folder.strip())
        result["folder"] = str(path)
        if not path.is_dir():
            raise ValueError(f"Folder not found: {path}")
        files = sorted(discover(path), key=lambda p: p.stat().st_mtime, reverse=True)
        index = archive_index()
        result["total"] = len(files)
        result["files"] = [dict(name=p.name, path=str(p.relative_to(path)), size=p.stat().st_size,
                                modified=datetime.fromtimestamp(p.stat().st_mtime, IST).strftime("%d/%m/%Y %H:%M"),
                                inReviewer=in_archive(p, index))
                           for p in files[:MAX_LISTED]]
        result["inReviewer"] = sum(1 for p in files if in_archive(p, index))
        if not files:
            raise ValueError(f"No .uhh files in {path} or its subfolders")
        if filename and (Path(filename).name != filename or not any(p.name == filename for p in files)):
            raise ValueError(f"{filename} is not in this folder")
        selected = select_unique_input(path, filename)
        result["selected"] = str(selected)
        # Imports are blocked, so the file must already be in Reviewer's archive (same content).
        if not in_archive(selected, index, exact=True):
            raise ValueError(f"{selected.name} is not in Reviewer (it was never imported), and this page does not "
                             "import files. Choose a file marked 'in Reviewer'.")
    except ValueError as error:
        message = str(error)
        if "Set input_file" in message:
            message = "This folder has more than one different .uhh file. Choose the file to use."
        result["error"] = message
    return result


def input_problem():
    """A quick check (no hashing) that the saved input can be used, or None. The run checks the content."""
    try:
        config = read_config()
        folder = inside_root(config.get("input_dir", str(WORKSPACE / "Input_uhh_files")))
        if not folder.is_dir():
            return f"Input folder not found: {folder}"
        files = discover(folder)
        name = config.get("input_file", "")
        if name:
            files = [p for p in files if p.name == name]
            if not files:
                return f"{name} is not in the input folder"
        if not files:
            return f"No .uhh files in {folder}"
        names = {p.name for p in files}
        if len(names) > 1 and not name:
            return "The input folder has several .uhh files; choose one under Input UHH file"
        index = archive_index()
        if not any(in_archive(p, index) for p in files):
            return f"{files[0].name} is not in Reviewer and imports are blocked; choose a file marked 'in Reviewer'"
    except (OSError, ValueError) as error:
        return str(error)
    return None


def set_input(body):
    """Save the input folder (and file, when the folder has several) into the workflow file."""
    with state_lock:
        run = load_run()
        if (run and owner_active(run["pid"]) is not False) or lock_state()[0] == "active":
            raise ValueError("The input cannot change while a run is in progress")
        folder, filename = body.get("folder"), body.get("file") or ""
        if not isinstance(filename, str):
            raise ValueError("Choose a file from the list")
        info = input_info(folder, filename)
        if info["error"]:
            raise ValueError(info["error"])
        config = read_config()
        config.update(input_dir=info["folder"], input_file=filename)
        temporary = CONFIG.with_suffix(".tmp")
        temporary.write_text(json.dumps(config, indent=2), encoding="utf-8")
        temporary.replace(CONFIG)
        return info


def report_day(value, now=None):
    """(start, end) of the fixed 24-hour report day, as IST wall-clock stamps."""
    if not isinstance(value, str) or not DAY.match(value):
        raise ValueError("Choose a report date")
    try:
        day = date.fromisoformat(value)
        start = f"{(day - timedelta(days=1)).isoformat()}T{DAY_CUT}"
    except (ValueError, OverflowError) as error:
        raise ValueError("Choose a valid report date") from error
    end = f"{day.isoformat()}T{DAY_CUT}"
    if datetime.fromisoformat(f"{end}:00{OFFSET}") > (now or datetime.now(timezone.utc)):
        raise ValueError(f"The report day {day.strftime('%d/%m/%Y')} has not finished yet. It ends at {DAY_CUT} IST on that date.")
    return start, end


def start_run(body):
    start, end = report_day(body.get("date"))
    problem = input_problem()
    if problem:
        raise ValueError(f"Cannot run: {problem}.")
    show = body.get("showBrowser", True)
    if type(show) is not bool:
        raise ValueError("showBrowser must be true or false")
    with state_lock:
        run = load_run()
        if run and owner_active(run["pid"]) is not False:
            raise ValueError("A run is already in progress")
        lock, _ = lock_state()
        if lock == "active":
            raise ValueError("Another automation run is active. Wait for it to finish.")
        if lock == "stale":
            raise ValueError("A previous run was interrupted and left a lock. Press 'Clear lock' first.")
        if not PYTHON.is_file():
            raise ValueError(f"Python not found: {PYTHON}")
        if not CONFIG.is_file():
            raise ValueError(f"Configuration not found: {CONFIG}")
        RUNS.mkdir(exist_ok=True)
        name = datetime.now(IST).strftime("%Y%m%d-%H%M%S")
        log, stop = RUNS / f"{name}.log", RUNS / f"{name}.stop"
        # These values override .env for this run only; .env itself is not changed.
        env = dict(os.environ, REVIEWER_BLOCK_IMPORTS="true", HEADLESS="false" if show else "true",
                   WORKFLOW_CONFIG=str(CONFIG), REPORT_MODE="env",
                   START_DATETIME=f"{start}:00{OFFSET}", END_DATETIME=f"{end}:00{OFFSET}",
                   BATCH_STOP_FILE=str(stop), PYTHONUNBUFFERED="1")
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        with log.open("wb") as stream:
            process = subprocess.Popen([str(PYTHON), "-m", "reviewer", "workflow:run"], cwd=PROJECT, env=env,
                                       stdout=stream, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                                       creationflags=flags, close_fds=True)
        save_run(dict(pid=process.pid, log=str(log), stop=str(stop), start=start, end=end, began=time.time(), totalReports=expected_reports()[0],
                      startedAt=datetime.now(IST).strftime("%d/%m/%Y %H:%M:%S"), showBrowser=show))


def stop_run():
    with state_lock:
        run = load_run()
        if not run or owner_active(run["pid"]) is False:
            raise ValueError("No run is in progress")
        # The automation checks this file between reports, so the current report finishes first.
        Path(run["stop"]).write_text("stop", encoding="utf-8")


def clear_lock():
    """Use the project's recovery command; it removes a lock only when its owner has ended."""
    if lock_state()[0] != "stale":
        raise ValueError("There is no interrupted-run lock to clear")
    done = subprocess.run([str(PYTHON), "-m", "reviewer", "batch:recover"], cwd=PROJECT, capture_output=True,
                          text=True, timeout=120, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if done.returncode != 0 or LOCK.exists():
        raise ValueError("The lock could not be cleared: " + (done.stderr or done.stdout).strip()[-300:])


def open_folder():
    folder = status().get("folder")
    if not folder or not Path(folder).is_dir():
        raise ValueError("No output folder yet")
    os.startfile(folder)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def allowed(self):
        # Refuse other websites and DNS rebinding: only this page on this PC may use the server.
        if self.headers.get("Host") not in (f"{HOST}:{PORT}", f"localhost:{PORT}"):
            return False
        origin = self.headers.get("Origin")
        return origin in (None, f"http://{HOST}:{PORT}", f"http://localhost:{PORT}")

    def send(self, code, payload, kind="application/json"):
        body = payload if isinstance(payload, bytes) else json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        """The request's JSON object (at most 10 kB)."""
        length = min(int(self.headers.get("Content-Length") or 0), 10000)
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
        except json.JSONDecodeError:
            raise ValueError("The request is not valid JSON") from None
        if not isinstance(body, dict):
            raise ValueError("The request must be a JSON object")
        return body

    def answer(self, handler):
        """Runs a request; a refusal is 400 and any other failure 500, both with the reason, so the page can show it."""
        try:
            handler()
        except (ValueError, OSError, subprocess.TimeoutExpired) as error:
            self.reply_error(400, str(error) or type(error).__name__)
        except Exception as error:  # noqa: BLE001  (a bug or damaged state file must not leave the page without an answer)
            traceback.print_exc()
            self.reply_error(500, f"Report Runner server error: {type(error).__name__}: {error}")

    def reply_error(self, code, message):
        try:
            self.send(code, dict(error=message))
        except OSError:
            pass  # the page went away before the answer

    def do_GET(self):
        self.answer(self.get)

    def do_POST(self):
        self.answer(self.post)

    def get(self):
        if not self.allowed():
            return self.send(403, dict(error="Forbidden"))
        if self.path == "/api/status":
            return self.send(200, status())
        if self.path == "/api/input" or self.path.startswith("/api/input?"):
            from urllib.parse import parse_qs, urlsplit
            # keep_blank_values: an empty file= means "no file chosen", not "use the saved one".
            query = parse_qs(urlsplit(self.path).query, keep_blank_values=True)
            folder, filename = query.get("folder", [None])[0], query.get("file", [None])[0]
            return self.send(200, input_info(folder, filename))
        if self.path in FILES:
            name, kind = FILES[self.path]
            return self.send(200, (HERE / name).read_bytes(), kind)
        self.send(404, dict(error="Not found"))

    def post(self):
        if not self.allowed() or self.headers.get("Content-Type") != "application/json":
            return self.send(403, dict(error="Forbidden"))
        if self.path == "/api/input":
            return self.send(200, set_input(self.body()))
        actions = {"/api/run": start_run, "/api/stop": lambda body: stop_run(),
                   "/api/clear-lock": lambda body: clear_lock(), "/api/open-folder": lambda body: open_folder()}
        if self.path not in actions:
            return self.send(404, dict(error="Not found"))
        actions[self.path](self.body())
        self.send(200, status())


if __name__ == "__main__":
    try:
        server = ThreadingHTTPServer((HOST, PORT), Handler)
    except OSError:
        print(f"Report Runner is already running. Open http://{HOST}:{PORT} in your browser.", flush=True)
        sys.exit(0)
    print(f"Report Runner: open http://{HOST}:{PORT} in your browser.", flush=True)
    print("Closing this window does not stop a run in progress; use Stop on the page.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
