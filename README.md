# Running log

## Interactive Prototype

Put Garmin's `Activities.csv` and `activity_<id>.csv` lap exports in
`garmin_data/`, then build and serve the site:

```powershell
python -m pip install -r requirements.txt
python build_site.py
python -m http.server 8000 --directory site
```

Open http://localhost:8000/. The HTTP server is needed for the browser to load
the separate JSON file locally; the `site/` folder can also be hosted as a
static site. Stop the server with Ctrl+C. Use `--analyse-from YYYY-MM-DD`,
`--data PATH`, or `--output PATH` to change the build inputs or JSON output
directory. A different output directory only receives JSON, not the site files.
The default start date is 2026-08-10, inclusive.

The build produces only `site/generated_data.json`; edit `site/index.html`,
`site/style.css`, and `site/app.js` directly. The JSON contains dates, titles,
lap data and classifications, so publishing it makes those details public.
Raw exports in `data/` and `garmin_data/` are
ignored by Git; ignore rules do not remove files already tracked by Git.

Activities without split files still contribute to weekly totals, shown as
unclassified. A split file is matched only if its summary distance and timer
duration identify exactly one running activity and no other split file matches
that activity. Unmatched or ambiguous exports produce build warnings and are
not used for lap analysis. Check the warnings before publishing: matching by
rounded totals alone cannot prove identity. Summary rows and workout-step
aggregate rows in split files are not treated as laps.

Classifications are provisional guesses, not physiological zones. Thresholds
are near the top of `analytics.py`; distances and paces in lap files are rounded,
particularly affecting short laps. The classifier ignores Garmin's workout-step
labels. It identifies recovery using pace, heart rate and neighbouring laps,
including shorter jogging laps substantially slower than adjacent efforts;
short efforts and faster laps between recoveries are assigned workout roles.
Laps at or faster than 5:05/km with average HR at least 155 bpm are also
classified as hard; both thresholds are configurable in `analytics.py`.
Check individual lap reasons before using a comparison. Weekly coloured distance
uses the recorded activity total, distributed by each lap's share of the rounded
lap distances. Interval HR is duration-weighted over laps with HR and reports
coverage; pace is total lap duration divided by total lap distance.

Chart colours are defined at the top of `site/style.css`. Interval and short
effort roles use their own colours instead of their intensity colour, so each
lap appears once in the stacked weekly chart. The easy number is kilometres in
the easy band; the harder-work number combines hard, interval, and short-effort
bands, including interval laps classified as moderate. In the activity list, total bar
length represents activity distance, while the segments represent each lap's
share of recorded timer time. Paused time is not included in timer duration.
In Compare, "All running laps" excludes laps classified as recovery by role or
intensity; unclassified laps with usable distance and duration remain included.

To correct individual classifications without changing Garmin exports, create
`garmin_data/lap_overrides.csv` with one row per lap:

```csv
activity_id,lap,intensity,role
25327113947,12,hard,interval
```

Intensity must be `recovery`, `easy`, `moderate`, `hard`, or `unclassified`.
Role must be `recovery`, `continuous`, `interval`, `short effort`, or
`unclassified`. Rebuild after editing; unmatched corrections produce warnings.

## Inspect a FIT File

Install the requirements in your Python environment, then inspect an activity:

```powershell
python decode_fit.py path/to/activity.fit
```

This prints message counts, the first and last GPS locations, route bounds, and
an OpenStreetMap link. It does not contact a map service or infer a place name.
To also export decoded messages, fields, and units:

```powershell
python decode_fit.py path/to/activity.fit --output decoded_activity.json
```

From Python, call `decode_fit(path)` from the `decode_fit` module. Coordinate
fields are converted from FIT semicircles to degrees. Dates are written in ISO
format in JSON, retaining the decoder's timezone information. Some proprietary
or newer messages may remain unnamed or only partially interpreted by the
library. Keep FIT files and JSON exports private: they contain precise locations
and may contain device and user-profile information. The interactive site still
uses the activities CSV; this is a separate inspection tool.

## Code Layout

- `garmin_import.py`: imports and matches Garmin activity and lap CSVs.
- `analytics.py`: configurable lap classification rules.
- `build_site.py`: imports and classifies data, then writes `generated_data.json`.
- `site/`: hand-edited HTML, JavaScript and CSS, plus generated data.
- `decode_fit.py`: independent FIT inspection utility.