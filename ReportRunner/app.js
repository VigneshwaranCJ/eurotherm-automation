"use strict";

const $ = (id) => document.getElementById(id);
const DAY_CUT = "23:58"; // A report day runs from this time on the previous day to this time on the chosen day.
let polling = null;
let available = null; // Reviewer's data range for the record, from the latest run that checked it.

function show(stamp) {
  const [d, t] = stamp.split("T"), [y, m, day] = d.split("-");
  return `${day}/${m}/${y} ${t}`;
}

function checkAvailable() {
  const box = $("available");
  if (!available) { box.hidden = true; return; }
  box.hidden = false;
  const day = readDay();
  const outside = day && (day.start < available.start || day.end > available.end);
  box.classList.toggle("outside", !!outside);
  box.textContent = `Reviewer has data for ${available.record} from ${show(available.start)} to ${show(available.end)} IST`
    + (available.checked ? ` (checked ${available.checked}).` : ".")
    + (outside ? " This day is not fully inside it, so the run will be refused unless new data has arrived since." : "");
}

function pad(n) { return String(n).padStart(2, "0"); }
function dateValue(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

// The chosen day as IST wall-clock stamps; the server works out the same range.
function readDay() {
  const date = $("reportDate").value;
  if (!date) return null;
  const [y, m, d] = date.split("-").map(Number);
  return { date, start: `${dateValue(new Date(y, m - 1, d - 1))}T${DAY_CUT}`, end: `${date}T${DAY_CUT}` };
}

function duration(minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ") || "0 min";
}

function updateSummary() {
  const day = readDay();
  if (!day) { $("summary").textContent = "Choose a date."; return false; }
  $("summary").textContent = `${show(day.start)} to ${show(day.end)} IST (24 h)`;
  checkAvailable();
  return true;
}

function elapsed(seconds) {
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
  return h ? `${h}h ${pad(m)}m` : `${m}m ${pad(s)}s`;
}

async function api(path, body) {
  const options = body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  };
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function render(s) {
  available = s.dataRange || null;
  checkAvailable();
  const otherActive = !s.running && s.lock === "active";
  $("run").disabled = s.running || s.lock !== "none";
  $("reportDate").disabled = s.running;
  $("showBrowser").disabled = s.running;
  $("stop").hidden = !s.running;
  $("stop").disabled = s.outcome === "Stopping";
  $("lockNotice").hidden = s.running || s.lock !== "stale";
  if (otherActive) {
    $("message").textContent = "Another automation run is active (started outside this page). Run is disabled until it finishes.";
    startPolling();
  } else if ($("message").dataset.kind === "lock") {
    $("message").textContent = "";
  }
  $("message").dataset.kind = otherActive ? "lock" : "";
  if (!s.outcome) { $("progressCard").hidden = true; return; }

  $("progressCard").hidden = false;
  const badge = $("badge");
  badge.textContent = s.outcome;
  badge.className = "badge " + ({ Running: "running", Stopping: "stopped", Completed: "done", Stopped: "stopped", Failed: "failed" }[s.outcome] || "");

  const total = s.messagesSkipped ? (s.totalReports / 3) * 2 : s.totalReports;
  const pct = total ? Math.min(100, Math.round((s.reportsDone / total) * 100)) : 0;
  $("barFill").style.width = pct + "%";
  let counts = `${s.reportsDone} of ${total} reports (${pct}%) · ${elapsed(s.elapsedSeconds)}`;
  if (s.running && s.reportsDone > 0 && s.reportsDone < total) {
    const left = Math.round((s.elapsedSeconds / s.reportsDone) * (total - s.reportsDone) / 60);
    counts += ` · about ${duration(left)} left`;
  }
  $("counts").textContent = counts;

  let now = `Range ${s.start.replace("T", " ")} to ${s.end.replace("T", " ")} IST, started ${s.startedAt}`;
  if (s.running && s.currentProfile) now = `Now: ${s.currentProfile}${s.currentChannel ? " – " + s.currentChannel : ""}`;
  if (s.messagesSkipped) now += " · no messages in this range, message PDFs skipped";
  $("now").textContent = now;

  const list = $("activity");
  list.replaceChildren(...(s.activity || []).map((line) => {
    const li = document.createElement("li");
    li.textContent = line;
    if (line.includes("FAILED")) li.className = "bad";
    return li;
  }));
  list.scrollTop = list.scrollHeight;

  if (s.outcome === "Failed" && s.error) {
    $("message").textContent = friendly(s.error);
  }
  $("openFolder").hidden = !s.folder;
  $("folder").textContent = s.folder || "";

  if (!s.running && !otherActive && polling) { clearInterval(polling); polling = null; }
}

function friendly(error) {
  if (error.includes("INPUT_NOT_IN_REVIEWER")) return "The input file is not in Reviewer and imports are blocked, so the run stopped before doing anything. In Input UHH file, choose a file marked 'in Reviewer'.";
  if (error.includes("INTERVAL_OUTSIDE_INPUT")) return "The input file still needs importing and does not cover that range. Pick dates inside the file's recording.";
  if (/MISSING_DATA|no measurement samples|no recording range/i.test(error)) {
    // The automation says exactly what was requested, what Reviewer has, and which side misses.
    const detail = (error.match(/(Requested .*?)\)?$/s) || [])[1];
    const range = detail || (available ? `Reviewer has data from ${show(available.start)} to ${show(available.end)} IST.` : "");
    return `No reports were made: Reviewer has no data for this record in that range. ${range} Pick dates inside the data range, or wait until newer recordings reach Reviewer.`;
  }
  if (error.includes("RECORDING_INTERRUPTED")) return "The recording was interrupted during this day, for example by a power cut or restart, so Reviewer cannot give one set of statistics for it. The run stopped. Choose another day.";
  if (error.includes("Timeout")) return "Reviewer did not respond in time. Check that Reviewer is working, then press Run again with the same dates to continue where it stopped.";
  if (error.includes("ended unexpectedly")) return "The run was closed before it finished. Press Run again with the same dates to continue where it stopped.";
  return error;
}

$("clearLock").addEventListener("click", async () => {
  $("message").textContent = "";
  try { render(await api("/api/clear-lock", {})); } catch (e) { $("message").textContent = e.message; }
});

async function refresh() {
  try { render(await api("/api/status")); }
  catch (e) { $("message").textContent = "Cannot reach the Report Runner server. Is the Start window still open?"; }
}

function startPolling() {
  if (!polling) polling = setInterval(refresh, 3000);
}

$("run").addEventListener("click", async () => {
  $("message").textContent = "";
  if (!updateSummary()) { $("message").textContent = "Choose a report date."; return; }
  try {
    render(await api("/api/run", { date: readDay().date, showBrowser: $("showBrowser").checked }));
    startPolling();
  } catch (e) { $("message").textContent = e.message; }
});

$("stop").addEventListener("click", async () => {
  try { render(await api("/api/stop", {})); } catch (e) { $("message").textContent = e.message; }
});

$("openFolder").addEventListener("click", async () => {
  try { await api("/api/open-folder", {}); } catch (e) { $("message").textContent = e.message; }
});

$("reportDate").addEventListener("input", updateSummary);

function syncHint() { $("browserHint").hidden = !$("showBrowser").checked; }
$("showBrowser").addEventListener("change", syncHint);

// Default: yesterday.
(() => {
  const today = new Date();
  $("reportDate").value = dateValue(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1));
  updateSummary();
})();

api("/api/status").then((s) => {
  render(s);
  if (s.running) {
    // A run started earlier (or before the server restarted): show its dates and follow it.
    $("reportDate").value = s.end.slice(0, 10);
    $("showBrowser").checked = !!s.showBrowser;
    syncHint();
    updateSummary();
    startPolling();
  }
}).catch(() => { $("message").textContent = "Cannot reach the Report Runner server. Is the Start window still open?"; });
