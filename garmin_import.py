"""Read Garmin's activity summary and individual lap CSV exports."""

from pathlib import Path
import re

import pandas as pd


def duration_seconds(value: str) -> float:
    parts = str(value).strip().split(":")
    if len(parts) not in (2, 3):
        raise ValueError(f"Invalid duration: {value!r}")
    numbers = [float(part) for part in parts]
    if any(number < 0 for number in numbers) or any(number >= 60 for number in numbers[1:]):
        raise ValueError(f"Invalid duration: {value!r}")
    return sum(number * 60 ** position for position, number in enumerate(reversed(numbers)))


def load_garmin_data(directory: str | Path) -> tuple[pd.DataFrame, pd.DataFrame, list[str]]:
    """Return activities, individual laps, and warnings for unmatched exports."""
    directory = Path(directory)
    activities = pd.read_csv(directory / "Activities.csv", dtype=str, keep_default_na=False)
    activities = activities[activities["Activity Type"].str.lower().isin({
        "running", "trail running", "treadmill running", "virtual running", "ultra running",
    })].copy().reset_index(drop=True)
    activities["date"] = pd.to_datetime(activities["Date"], errors="raise")
    activities["distance_km"] = pd.to_numeric(activities["Distance"].str.replace(",", "", regex=False))
    activities["duration_s"] = activities["Time"].map(duration_seconds)
    activities["activity_id"] = [f"summary-{index}" for index in activities.index]
    activities["has_laps"] = False
    all_laps = []
    warnings = []
    matched_rows = set()
    conflicting_rows = set()
    for path in sorted(directory.glob("activity_*.csv")):
        match = re.fullmatch(r"activity_(\d+)\.csv", path.name, re.IGNORECASE)
        if not match:
            warnings.append(f"Ignored unrecognised split filename: {path.name}")
            continue
        frame = pd.read_csv(path, dtype=str, keep_default_na=False)
        number_column = "Lap" if "Lap" in frame.columns else "Laps"
        summary_column = "Interval" if "Interval" in frame.columns else "Laps"
        distance_column = "Distance" if "Distance" in frame.columns else "Distance km"
        hr_column = "Avg HR" if "Avg HR" in frame.columns else "Avg HR bpm"
        summary = frame[frame[summary_column].str.strip().str.lower() == "summary"]
        if len(summary) != 1:
            warnings.append(f"{path.name}: expected one summary row; not matched")
            continue
        distance = float(summary.iloc[0][distance_column].replace(",", ""))
        duration = duration_seconds(summary.iloc[0]["Time"])
        candidates = activities.index[
            (activities["distance_km"] == distance) & (activities["duration_s"] == duration)
        ].tolist()
        if len(candidates) != 1 or candidates[0] in conflicting_rows:
            warnings.append(f"{path.name}: no unique unmatched activity for {distance:g} km / {duration:g} s")
            continue
        activity_index = candidates[0]
        if activity_index in matched_rows:
            previous_id = activities.at[activity_index, "activity_id"]
            all_laps = [laps for laps in all_laps if laps.iloc[0]["activity_id"] != previous_id]
            activities.loc[activity_index, ["activity_id", "has_laps"]] = [f"summary-{activity_index}", False]
            matched_rows.remove(activity_index)
            conflicting_rows.add(activity_index)
            warnings.append(f"{path.name}: multiple split exports match the same activity; neither was matched")
            continue
        matched_rows.add(activity_index)
        activity_id = match.group(1)
        activities.loc[activity_index, ["activity_id", "has_laps"]] = [activity_id, True]
        laps = frame[frame[number_column].str.fullmatch(r"\d+")].copy()
        laps["activity_id"] = activity_id
        laps["lap"] = pd.to_numeric(laps[number_column])
        laps["distance_km"] = pd.to_numeric(laps[distance_column].str.replace(",", "", regex=False), errors="coerce")
        laps["duration_s"] = laps["Time"].map(duration_seconds)
        laps["avg_hr"] = pd.to_numeric(laps[hr_column], errors="coerce")
        laps.loc[laps["avg_hr"] <= 0, "avg_hr"] = float("nan")
        laps["step_type"] = laps["Step Type"] if "Step Type" in laps else ""
        if laps.empty:
            activities.loc[activity_index, ["activity_id", "has_laps"]] = [f"summary-{activity_index}", False]
            matched_rows.remove(activity_index)
            warnings.append(f"{path.name}: no individual laps found")
            continue
        all_laps.append(laps[["activity_id", "lap", "distance_km", "duration_s", "avg_hr", "step_type"]])
    columns = ["activity_id", "lap", "distance_km", "duration_s", "avg_hr", "step_type"]
    laps = pd.concat(all_laps, ignore_index=True) if all_laps else pd.DataFrame(columns=columns)
    return activities, laps, warnings