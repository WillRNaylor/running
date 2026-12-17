"use strict";

const colors = { recovery: "var(--pace-recovery)", easy: "var(--pace-easy)", moderate: "var(--pace-moderate)", hard: "var(--pace-hard)", interval: "var(--pace-interval)", "short effort": "var(--pace-short)", unclassified: "var(--pace-unclassified)" };
const labels = { recovery: "Recovery", easy: "Easy", moderate: "Moderate", hard: "Hard", interval: "Interval", "short effort": "Short effort", unclassified: "Unclassified" };
const lapCategory = lap => ["short effort", "interval"].includes(lap.role) ? lap.role : lap.intensity;
const lapHighlight = lap => lap.role === "short effort" ? "lap-short-effort" : (lap.role === "interval" || lap.intensity === "hard" ? "lap-effort" : "");
const lapClassification = lap => {
  if (lap.role === "short effort" || lap.role === "recovery") return lap.role;
  if (lap.role === "unclassified" && lap.intensity === "unclassified") return "unclassified";
  if (lap.role === "unclassified") return `${lap.intensity} (role unclassified)`;
  if (lap.intensity === "unclassified") return `${lap.role} (intensity unclassified)`;
  if (lap.role === "continuous") return lap.intensity;
  return `${lap.intensity} ${lap.role}`;
};
let data = null;
let selectedActivity = null;
let selectedWorkouts = new Set();
let compareScrollInitialized = false;
const element = id => document.getElementById(id);
const text = value => String(value ?? "").replace(/[&<>"']/g, character => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"})[character]);
const pace = value => Number.isFinite(value) && value > 0 ? `${Math.floor(Math.round(value) / 60)}:${String(Math.round(value) % 60).padStart(2, "0")}` : "—";
const time = seconds => { const rounded = Math.round(seconds); return `${Math.floor(rounded / 3600)}:${String(Math.floor(rounded % 3600 / 60)).padStart(2, "0")}:${String(rounded % 60).padStart(2, "0")}`; };
const lapTimeText = seconds => { const rounded = Math.round(seconds); return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, "0")}`; };
const formatDate = value => {
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const year = String(date.getUTCFullYear()).slice(-2);
  return `${weekdays[date.getUTCDay()]} ${day}.${month}.${year}`;
};
const lapsFor = activity => data.laps.filter(lap => lap.activity_id === activity.activity_id);
const weekStart = date => { const day = new Date(`${date.slice(0, 10)}T00:00:00Z`); day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7); return day.toISOString().slice(0, 10); };

function renderOverview() {
  const activities = data.activities;
  const total = activities.reduce((sum, activity) => sum + activity.distance_km, 0);
  const seconds = activities.reduce((sum, activity) => sum + activity.duration_s, 0);
  element("summary").innerHTML = [["Distance", `${total.toFixed(1)} km`], ["Time on feet", `${(seconds / 3600).toFixed(1)} h`], ["Activities", activities.length], ["With splits", activities.filter(activity => activity.has_laps).length]].map(([label, value]) => `<div class="metric"><div class="metric-label">${label}</div><div class="metric-value">${value}</div></div>`).join("");
  const weeks = new Map();
  for (const activity of activities) {
    const key = weekStart(activity.date);
    if (!weeks.has(key)) weeks.set(key, { recovery: 0, easy: 0, moderate: 0, hard: 0, interval: 0, "short effort": 0, unclassified: 0, seconds: 0, activities: [] });
    const week = weeks.get(key);
    week.seconds += activity.duration_s;
    week.activities.push(activity);
    const laps = lapsFor(activity);
    const lapDistance = laps.reduce((sum, lap) => sum + (lap.distance_km > 0 ? lap.distance_km : 0), 0);
    if (!lapDistance) week.unclassified += activity.distance_km;
    else for (const lap of laps) week[lapCategory(lap)] += Math.max(0, lap.distance_km || 0) * activity.distance_km / lapDistance;
  }
  const keys = [...weeks.keys()].sort();
  const start = new Date(`${keys[0]}T00:00:00Z`), end = new Date(`${keys[keys.length - 1]}T00:00:00Z`);
  for (let cursor = new Date(start); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 7)) {
    const key = cursor.toISOString().slice(0, 10);
    if (!weeks.has(key)) weeks.set(key, { recovery: 0, easy: 0, moderate: 0, hard: 0, interval: 0, "short effort": 0, unclassified: 0, seconds: 0, activities: [] });
  }
  const ordered = [...weeks.entries()].sort(([first], [second]) => first.localeCompare(second));
  const maxDistance = Math.max(...ordered.map(([, week]) => Object.keys(colors).reduce((sum, key) => sum + week[key], 0)), 1);
  const maxHours = Math.max(...ordered.map(([, week]) => week.seconds / 3600), 1);
  element("weekly-chart").innerHTML = ordered.map(([date, week]) => {
    const total = Object.keys(colors).reduce((sum, key) => sum + week[key], 0);
    const easyPixels = week.easy / maxDistance * 140;
    const easyLabel = easyPixels >= 7 ? Math.round(week.easy) : "";
    const easyFontSize = Math.min(11, Math.max(5, easyPixels - 2));
    const hardTotal = week.hard + week.interval + week["short effort"];
    const hardPixels = hardTotal / maxDistance * 140;
    const hardLabel = hardPixels >= 7 ? Math.round(hardTotal) : "";
    const hardFontSize = Math.min(11, Math.max(5, hardPixels - 2));
    const band = key => `<div class="segment${key === "easy" ? " proportion-segment" : ""}" title="${labels[key]}: ${week[key].toFixed(2)} km" style="height:${week[key] / maxDistance * 100}%;background:${colors[key]}${key === "easy" ? `;font-size:${easyFontSize}px` : ""}">${key === "easy" ? easyLabel : ""}</div>`;
    const hardBands = ["hard", "interval", "short effort"].map(key => `<div class="segment" title="${labels[key]}: ${week[key].toFixed(2)} km" style="height:${hardTotal ? week[key] / hardTotal * 100 : 0}%;background:${colors[key]}"></div>`).join("");
    const hardGroup = `<div class="effort-group" title="Hard, interval and short effort: ${hardTotal.toFixed(2)} km" style="height:${hardTotal / maxDistance * 100}%">${hardBands}<span class="effort-label" style="font-size:${hardFontSize}px">${hardLabel}</span></div>`;
    return `<div class="week" title="Week of ${date}: ${total.toFixed(2)} km"><div class="week-value">${total.toFixed(1)}</div><div class="week-stack">${band("recovery")}${band("easy")}${band("moderate")}${hardGroup}${band("unclassified")}</div><div class="week-label">${date.slice(5)}</div></div>`;
  }).join("");
  element("distance-proportion-chart").innerHTML = ordered.map(([date, week]) => {
    const runs = week.activities.slice().sort((first, second) => first.date.localeCompare(second.date));
    const total = runs.reduce((sum, activity) => sum + activity.distance_km, 0);
    const segments = runs.map(activity => {
      const percent = total ? Math.round(activity.distance_km / total * 100) : 0;
      const height = activity.distance_km / maxDistance * 100;
      const pixels = height * 140 / 100;
      const fontSize = Math.min(11, Math.max(5, pixels - 2));
      const label = pixels >= 7 ? `${percent}%` : "";
      return `<div class="segment duration-segment proportion-segment" title="${text(activity.date.slice(0, 10))}: ${text(activity.title)} · ${activity.distance_km.toFixed(2)} km · ${percent}%" style="height:${height}%;font-size:${fontSize}px;background:var(--pace-easy)">${label}</div>`;
    }).join("");
    return `<div class="week" title="Week of ${date}: ${total.toFixed(2)} km"><div class="week-value">${total.toFixed(1)}</div><div class="week-stack">${segments}</div><div class="week-label">${date.slice(5)}</div></div>`;
  }).join("");
  element("time-chart").innerHTML = ordered.map(([date, week]) => {
    const runs = week.activities.slice().sort((first, second) => first.date.localeCompare(second.date));
    const segments = runs.map(activity => {
      const percent = week.seconds ? Math.round(activity.duration_s / week.seconds * 100) : 0;
      const height = activity.duration_s / 3600 / maxHours * 100;
      const pixels = height * 140 / 100;
      const fontSize = Math.min(11, Math.max(5, pixels - 2));
      const label = pixels >= 7 ? `${percent}%` : "";
      return `<div class="segment duration-segment proportion-segment" title="${text(activity.date.slice(0, 10))}: ${text(activity.title)} · ${time(activity.duration_s)} · ${percent}%" style="height:${height}%;font-size:${fontSize}px;background:var(--pace-easy)">${label}</div>`;
    }).join("");
    return `<div class="week" title="Week of ${date}: ${(week.seconds / 3600).toFixed(2)} hours"><div class="week-value">${(week.seconds / 3600).toFixed(1)}</div><div class="week-stack">${segments}</div><div class="week-label">${date.slice(5)}</div></div>`;
  }).join("");
  element("weekly-legend").innerHTML = Object.keys(colors).map(key => `<span><i class="swatch" style="background:${colors[key]}"></i>${labels[key]}</span>`).join("");
}

function renderLapSegments(laps) {
  const lapTime = laps.reduce((sum, lap) => sum + Math.max(0, lap.duration_s || 0), 0);
  return lapTime ? laps.map(lap => `<span class="segment" title="Lap ${lap.lap}: ${lapTimeText(lap.duration_s)} · ${Number.isFinite(lap.distance_km) ? `${lap.distance_km}k` : "—"} · ${text(lapClassification(lap))}" style="width:${Math.max(0, lap.duration_s || 0) / lapTime * 100}%;background:${colors[lapCategory(lap)]}"></span>`).join("") : `<span class="segment" style="width:100%;background:${colors.unclassified}"></span>`;
}

function renderActivities() {
  element("activity-count").textContent = `${data.activities.length} activities`;
  const maxDistance = Math.max(...data.activities.map(activity => activity.distance_km), 1);
  element("activity-list").innerHTML = data.activities.map(activity => {
    const laps = lapsFor(activity);
    const bar = renderLapSegments(laps);
    return `<button type="button" class="activity-row ${selectedActivity === activity.activity_id ? "selected" : ""}" data-activity="${text(activity.activity_id)}"><span class="activity-date">${formatDate(activity.date)}</span><span class="activity-title">${text(activity.title)}</span><span class="activity-bar" style="width:${activity.distance_km / maxDistance * 100}%">${bar}</span><span class="activity-distance">${activity.distance_km.toFixed(2)} km</span></button>`;
  }).join("");
  element("activity-list").querySelectorAll("button").forEach(button => button.addEventListener("click", () => { selectedActivity = button.dataset.activity; renderActivities(); renderDetail(); element("detail").scrollIntoView({ behavior: "smooth", block: "start" }); }));
}

function renderDetail() {
  const activity = data.activities.find(item => item.activity_id === selectedActivity);
  const laps = lapsFor(activity);
  const detail = element("detail");
  detail.hidden = false;
  detail.innerHTML = `<div class="section-heading"><div><p class="eyebrow">${formatDate(activity.date)}</p><h2>${text(activity.title)}</h2></div><span class="muted">${activity.distance_km.toFixed(2)} km · ${time(activity.duration_s)}</span></div>${laps.length ? `<div class="table-wrap"><table><thead><tr><th>Lap</th><th>Distance</th><th>Time</th><th>Pace /km</th><th>Avg HR</th><th>Classification</th><th class="reason">Reason</th></tr></thead><tbody>${laps.map(lap => `<tr class="${lapHighlight(lap)}"><td><span class="lap-number" style="background:${colors[lapCategory(lap)]}">${text(lap.lap)}</span></td><td>${lap.distance_km?.toFixed(2) ?? "—"} km</td><td>${lapTimeText(lap.duration_s)}</td><td>${pace(lap.pace_s_per_km)}</td><td>${lap.avg_hr || "—"}</td><td>${text(lapClassification(lap))}</td><td class="reason">${text(lap.reason)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted">No matched split file for this activity.</p>`}`;
}

function compareRows() {
  const selection = element("role-select").value;
  return data.activities.filter(activity => selectedWorkouts.has(activity.activity_id)).map(activity => {
    const laps = lapsFor(activity).filter(lap => (selection === "all" ? lap.role !== "recovery" && lap.intensity !== "recovery" : lap.role === selection || lap.intensity === selection) && lap.distance_km > 0 && lap.duration_s > 0);
    const seconds = laps.reduce((sum, lap) => sum + lap.duration_s, 0);
    const distance = laps.reduce((sum, lap) => sum + lap.distance_km, 0);
    const measured = laps.filter(lap => lap.avg_hr > 0);
    const hrTime = measured.reduce((sum, lap) => sum + lap.duration_s, 0);
    const hr = hrTime ? measured.reduce((sum, lap) => sum + lap.avg_hr * lap.duration_s, 0) / hrTime : null;
    return { activity, count: laps.length, distance, seconds, pace: distance ? seconds / distance : null, hr, hrTime };
  }).filter(row => row.count).sort((first, second) => first.activity.date.localeCompare(second.activity.date));
}

function renderCompare() {
  const available = data.activities.filter(activity => activity.has_laps);
  element("compare-options").innerHTML = available.map(activity => `<label class="compare-option"><input type="checkbox" value="${text(activity.activity_id)}" ${selectedWorkouts.has(activity.activity_id) ? "checked" : ""}><span class="compare-option-content"><span>${formatDate(activity.date)}</span><span class="activity-bar">${renderLapSegments(lapsFor(activity))}</span><span class="muted">${text(activity.title)} · ${activity.distance_km.toFixed(2)} km</span></span></label>`).join("");
  element("compare-options").querySelectorAll("input").forEach(box => box.addEventListener("change", () => { if (box.checked) selectedWorkouts.add(box.value); else selectedWorkouts.delete(box.value); element("select-from").value = ""; renderCompareChart(); }));
  renderCompareChart();
}

function renderCompareChart() {
  const previousPlot = element("compare-chart").querySelector(".compare-plot-scroll");
  const previousScroll = previousPlot ? previousPlot.scrollLeft : 0;
  const wasAtRight = !previousPlot || previousPlot.scrollWidth - previousPlot.clientWidth - previousScroll <= 1;
  const rows = compareRows();
  if (!rows.length) { element("compare-chart").innerHTML = '<p class="muted">Select activities with matching laps to compare.</p>'; element("compare-table").innerHTML = ""; return; }
  const availableWidth = Math.max(0, element("compare-chart").clientWidth - 104);
  const width = Math.max(availableWidth || 480, rows.length * 42, 100), height = 405, left = 16, right = width - 16, top = 52, bottom = 308;
  const paces = rows.map(row => row.pace), hrs = rows.map(row => row.hr).filter(value => value !== null);
  const pmin = Math.floor(Math.min(...paces) / 30) * 30 - 30, pmax = Math.ceil(Math.max(...paces) / 30) * 30 + 30;
  const hmin = hrs.length ? Math.floor(Math.min(...hrs) / 10) * 10 - 10 : 0, hmax = hrs.length ? Math.ceil(Math.max(...hrs) / 10) * 10 + 10 : 1;
  const x = index => rows.length === 1 ? (left + right) / 2 : left + index * (right - left) / (rows.length - 1);
  const py = value => top + (value - pmin) / (pmax - pmin) * (bottom - top);
  const hy = value => bottom - (value - hmin) / (hmax - hmin) * (bottom - top);
  const ticks = Array.from({ length: 10 }, (_, index) => {
    const fraction = index / 9;
    return { y: top + fraction * (bottom - top), pace: pmin + fraction * (pmax - pmin), hr: hmax - fraction * (hmax - hmin) };
  });
  const grid = ticks.map(tick => `<line x1="0" x2="${width}" y1="${tick.y}" y2="${tick.y}" stroke="var(--line)"/>`).join("");
  const paceTicks = ticks.map(tick => `<text x="44" y="${tick.y + 4}" text-anchor="end" fill="var(--muted)" font-size="11">${pace(tick.pace)}</text>`).join("");
  const hrTicks = hrs.length ? ticks.map(tick => `<text x="8" y="${tick.y + 4}" fill="var(--muted)" font-size="11">${Math.round(tick.hr)}</text>`).join("") : "";
  const points = rows.map((row, index) => `<circle cx="${x(index)}" cy="${py(row.pace)}" r="4" fill="var(--chart-pace)"><title>${formatDate(row.activity.date)}: ${pace(row.pace)}/km</title></circle>${row.hr === null ? "" : `<circle cx="${x(index)}" cy="${hy(row.hr)}" r="4" fill="var(--chart-hr)"><title>${formatDate(row.activity.date)}: ${Math.round(row.hr)} bpm</title></circle>`}<text x="${x(index)}" y="${bottom + 22}" text-anchor="${rows.length === 1 ? "middle" : index === 0 ? "start" : index === rows.length - 1 ? "end" : "middle"}" fill="var(--muted)" font-size="10">${row.activity.date.slice(8,10)}.${row.activity.date.slice(5,7)}</text>`).join("");
  const paceLine = rows.map((row, index) => `${x(index)},${py(row.pace)}`).join(" ");
  const hrLines = rows.slice(1).map((row, index) => row.hr !== null && rows[index].hr !== null ? `<line x1="${x(index)}" y1="${hy(rows[index].hr)}" x2="${x(index + 1)}" y2="${hy(row.hr)}" stroke="var(--chart-hr)" stroke-width="2"/>` : "").join("");
  element("compare-chart").innerHTML = `<div class="compare-plot"><svg class="compare-axis" viewBox="0 0 52 ${height}" aria-hidden="true"><text x="0" y="18" fill="var(--chart-pace)" font-size="10">PACE</text>${paceTicks}</svg><div class="compare-plot-scroll" tabindex="0" role="region" aria-label="Scroll workout comparison chart"><svg class="compare-series" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Selected session pace and heart rate over time">${grid}<polyline points="${paceLine}" fill="none" stroke="var(--chart-pace)" stroke-width="2"/>${hrLines}${points}</svg></div><svg class="compare-axis" viewBox="0 0 52 ${height}" aria-hidden="true"><text x="8" y="18" fill="var(--chart-hr)" font-size="10">HR</text>${hrTicks}</svg></div>`;
  const plot = element("compare-chart").querySelector(".compare-plot-scroll");
  if (!element("compare").hidden) {
    plot.scrollLeft = wasAtRight || !compareScrollInitialized ? plot.scrollWidth : previousScroll;
    compareScrollInitialized = true;
  }
  element("compare-table").innerHTML = `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Laps</th><th>Distance</th><th>Time</th><th>Pace /km</th><th>Avg HR</th><th>HR coverage</th></tr></thead><tbody>${rows.map(row => `<tr><td>${formatDate(row.activity.date)}</td><td>${row.count}</td><td>${row.distance.toFixed(2)} km</td><td>${time(row.seconds)}</td><td>${pace(row.pace)}</td><td>${row.hr === null ? "—" : Math.round(row.hr)}</td><td>${Math.round(row.hrTime / row.seconds * 100)}%</td></tr>`).join("")}</tbody></table></div>`;
}

document.querySelectorAll(".tab").forEach(tab => tab.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach(item => { item.classList.toggle("active", item === tab); if (item === tab) item.setAttribute("aria-current", "page"); else item.removeAttribute("aria-current"); });
  document.querySelectorAll(".view").forEach(view => { view.hidden = view.id !== tab.dataset.view; });
  if (tab.dataset.view === "compare") renderCompareChart();
}));
element("role-select").addEventListener("change", renderCompareChart);
element("select-from").addEventListener("change", event => {
  const start = event.target.value;
  selectedWorkouts = new Set(data.activities.filter(activity => activity.has_laps && (start === "all" || activity.date.slice(0, 10) >= start)).map(activity => activity.activity_id));
  renderCompare();
});
element("select-none").addEventListener("click", () => { selectedWorkouts.clear(); element("select-from").value = ""; renderCompare(); });
window.addEventListener("resize", () => { if (data && !element("compare").hidden) renderCompareChart(); });

fetch("generated_data.json").then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); }).then(result => {
  data = result;
  if (!data.activities.length) throw new Error("No activities found");
  const dates = data.activities.map(activity => activity.date.slice(0, 10)).sort();
  element("date-range").textContent = `${dates[0]} to ${dates[dates.length - 1]}`;
  element("status").textContent = data.warnings.length ? data.warnings.join(" · ") : "";
  const activityDates = [...new Set(data.activities.filter(activity => activity.has_laps).map(activity => activity.date.slice(0, 10)))].sort().reverse();
  element("select-from").insertAdjacentHTML("beforeend", activityDates.map(date => `<option value="${date}">${formatDate(date)}</option>`).join(""));
  selectedWorkouts = new Set(data.activities.filter(activity => activity.has_laps).map(activity => activity.activity_id));
  renderOverview(); renderActivities(); renderCompare();
}).catch(error => { element("status").textContent = `Unable to load data: ${error.message}. Serve this folder over HTTP.`; });
