"""Generate running data for the static site from Garmin CSV exports."""

import argparse
import json
from datetime import date
from pathlib import Path

import pandas as pd

from analytics import classify_laps
from garmin_import import load_garmin_data


def build_site(data_dir: Path, output_dir: Path, analyse_from: date) -> None:
    activities, laps, warnings = load_garmin_data(data_dir)
    activities = activities[activities["date"] >= pd.Timestamp(analyse_from)].copy()
    if activities.empty:
        raise ValueError(f"No activities on or after {analyse_from}")
    laps = laps[laps["activity_id"].isin(activities["activity_id"])].copy()
    laps = classify_laps(laps)
    overrides_path = data_dir / "lap_overrides.csv"
    if overrides_path.exists():
        overrides = pd.read_csv(overrides_path, dtype=str, keep_default_na=False)
        required = {"activity_id", "lap", "intensity", "role"}
        if not required.issubset(overrides.columns):
            raise ValueError(f"{overrides_path}: expected columns {', '.join(sorted(required))}")
        if overrides.duplicated(["activity_id", "lap"]).any():
            raise ValueError(f"{overrides_path}: duplicate activity_id and lap")
        for override in overrides.to_dict("records"):
            intensity, role = override["intensity"].strip(), override["role"].strip()
            if intensity not in {"recovery", "easy", "moderate", "hard", "unclassified"}:
                raise ValueError(f"{overrides_path}: invalid intensity {intensity!r}")
            if role not in {"recovery", "continuous", "interval", "short effort", "unclassified"}:
                raise ValueError(f"{overrides_path}: invalid role {role!r}")
            mask = (laps["activity_id"] == override["activity_id"].strip()) & (laps["lap"] == int(override["lap"]))
            if mask.sum() != 1:
                warnings.append(f"Override for activity {override['activity_id']} lap {override['lap']} did not match one included lap")
                continue
            laps.loc[mask, ["intensity", "role", "reason"]] = [intensity, role, "Manual override"]
    activities = activities.sort_values("date", ascending=False)
    activities["date"] = activities["date"].dt.strftime("%Y-%m-%d %H:%M:%S")
    activities = activities.rename(columns={"Title": "title"})
    activities = activities[["activity_id", "date", "title", "distance_km", "duration_s", "has_laps"]]
    data = {
        "activities": json.loads(activities.to_json(orient="records")),
        "laps": json.loads(laps.to_json(orient="records")),
        "warnings": warnings,
        "analyse_from": analyse_from.isoformat(),
    }
    output_dir.mkdir(parents=True, exist_ok=True)
    output_file = output_dir / "generated_data.json"
    output_file.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Generated {output_file.resolve()} with {len(activities)} activities and {len(laps)} laps")
    for warning in warnings:
        print(f"Warning: {warning}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=Path("garmin_data"))
    parser.add_argument("--output", type=Path, default=Path("site"),
                        help="Directory for generated_data.json (default: site)")
    parser.add_argument("--analyse-from", type=date.fromisoformat, default=date(2026, 8, 10))
    arguments = parser.parse_args()
    try:
        build_site(arguments.data, arguments.output, arguments.analyse_from)
    except (OSError, ValueError) as error:
        parser.exit(1, f"Error: {error}\n")