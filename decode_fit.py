"""Inspect a Garmin FIT activity and optionally export its decoded messages."""

import argparse
import json
from datetime import date, datetime
from pathlib import Path

import fitdecode


def decode_fit(path: str | Path) -> dict:
    """Decode messages, converting coordinate fields from semicircles to degrees."""
    messages = {}
    with fitdecode.FitReader(str(path)) as reader:
        for frame in reader:
            if not isinstance(frame, fitdecode.FitDataMessage):
                continue
            fields = []
            for field in frame.fields:
                value = field.value
                units = field.units
                if units == "semicircles" and isinstance(value, (int, float)):
                    value = value * 180 / (2 ** 31)
                    units = "degrees"
                fields.append({"name": field.name, "value": value, "units": units})
            messages.setdefault(frame.name, []).append(fields)
    return messages


def _json_value(value: object) -> str | list[int]:
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, bytes):
        return list(value)
    raise TypeError(f"Cannot export {type(value).__name__} to JSON")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fit", type=Path, help="Path to the activity FIT file")
    parser.add_argument("--output", type=Path, help="Optional decoded JSON output")
    args = parser.parse_args()
    if args.output and args.output.resolve() == args.fit.resolve():
        parser.error("Output must not overwrite the FIT file")
    try:
        messages = decode_fit(args.fit)
        print("Decoded message counts:")
        for name, entries in sorted(messages.items()):
            print(f"  {name}: {len(entries)}")
        records = [
            {field["name"]: field["value"] for field in fields}
            for fields in messages.get("record", [])
        ]
        positions = [
            record for record in records
            if isinstance(record.get("position_lat"), (int, float))
            and isinstance(record.get("position_long"), (int, float))
        ]
        if positions:
            start = positions[0]
            end = positions[-1]
            latitude = start["position_lat"]
            longitude = start["position_long"]
            print(f"\nGPS samples: {len(positions)}")
            print(f"First GPS timestamp: {start.get('timestamp')}")
            print(f"Start: {latitude:.6f}, {longitude:.6f}")
            print(f"Finish: {end['position_lat']:.6f}, {end['position_long']:.6f}")
            print(f"Latitude bounds: {min(point['position_lat'] for point in positions):.6f}"
                  f" to {max(point['position_lat'] for point in positions):.6f}")
            print(f"Longitude bounds: {min(point['position_long'] for point in positions):.6f}"
                  f" to {max(point['position_long'] for point in positions):.6f}")
            print(f"Map: https://www.openstreetmap.org/?mlat={latitude:.6f}"
                  f"&mlon={longitude:.6f}#map=14/{latitude:.6f}/{longitude:.6f}")
        else:
            print("\nNo recorded GPS coordinates found (this may be an indoor activity).")
        if args.output:
            exported = json.dumps(messages, default=_json_value, ensure_ascii=True, indent=2)
            args.output.parent.mkdir(parents=True, exist_ok=True)
            args.output.write_text(exported, encoding="utf-8")
            print(f"\nSaved decoded messages to {args.output.resolve()}")
    except (OSError, ValueError, fitdecode.FitError) as error:
        parser.exit(1, f"Error: {error}\n")