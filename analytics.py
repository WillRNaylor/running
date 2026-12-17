"""Classify Garmin laps using configurable training heuristics."""


RECOVERY_PACE = 420
EASY_PACE = 340
HARD_PACE = 300
HARD_HR_PACE = 305
HARD_HR = 155
SHORT_EFFORT_PACE = 290
SHORT_EFFORT_SECONDS = 30
RECOVERY_HR = 135
RECOVERY_JOG_MAX_KM = 0.5
RECOVERY_PACE_GAP = 60


def format_pace(seconds: float) -> str:
    minutes, remainder = divmod(round(seconds), 60)
    return f"{minutes}:{remainder:02d}"


def classify_laps(laps):
    """Classify lap intensity and likely workout role using configurable heuristics."""
    import pandas as pd

    result = laps.copy().sort_values(["activity_id", "lap"])
    result["pace_s_per_km"] = result["duration_s"].div(result["distance_km"].where(result["distance_km"] > 0))
    result["intensity"] = "unclassified"
    result["role"] = "unclassified"
    result["reason"] = "Distance or duration unavailable"
    for _, workout in result.groupby("activity_id", sort=False):
        workout = workout.sort_values("lap")
        indices = list(workout.index)
        recovery = []
        for position, (_, lap) in enumerate(workout.iterrows()):
            previous_hr = workout.iloc[position - 1]["avg_hr"] if position else float("nan")
            falling = pd.notna(previous_hr) and pd.notna(lap["avg_hr"]) and lap["avg_hr"] < previous_hr
            low = pd.notna(lap["avg_hr"]) and lap["avg_hr"] < RECOVERY_HR
            between_efforts = (
                0 < position < len(workout) - 1 and lap["duration_s"] <= 90
                and workout.iloc[position - 1]["pace_s_per_km"] < EASY_PACE
                and workout.iloc[position + 1]["pace_s_per_km"] < EASY_PACE
            )
            jogging_recovery = (
                0 < position < len(workout) - 1
                and 0 < lap["distance_km"] <= RECOVERY_JOG_MAX_KM
                and lap["pace_s_per_km"] >= EASY_PACE
                and workout.iloc[position - 1]["pace_s_per_km"] < EASY_PACE
                and workout.iloc[position + 1]["pace_s_per_km"] < EASY_PACE
                and lap["pace_s_per_km"] - max(
                    workout.iloc[position - 1]["pace_s_per_km"],
                    workout.iloc[position + 1]["pace_s_per_km"],
                ) >= RECOVERY_PACE_GAP
            )
            recovery.append(jogging_recovery or (pd.notna(lap["pace_s_per_km"]) and lap["pace_s_per_km"] > RECOVERY_PACE and (low or falling or between_efforts)))
        for position, (_, lap) in enumerate(workout.iterrows()):
            pace = lap["pace_s_per_km"]
            hr_adjusted_hard = (
                pd.notna(lap["avg_hr"]) and lap["avg_hr"] >= HARD_HR
                and pd.notna(pace) and pace <= HARD_HR_PACE
            )
            between_recoveries = (
                0 < position < len(recovery) - 1
                and recovery[position - 1] and recovery[position + 1]
            )
            if recovery[position]:
                intensity, role, reason = "recovery", "recovery", "Slow lap with low/falling HR or a slower recovery between faster efforts"
            elif pd.isna(pace) or lap["duration_s"] <= 0:
                continue
            elif lap["duration_s"] < SHORT_EFFORT_SECONDS and pace <= SHORT_EFFORT_PACE:
                intensity, role, reason = "hard", "short effort", f"Under {SHORT_EFFORT_SECONDS} seconds and at or faster than {format_pace(SHORT_EFFORT_PACE)}/km"
            elif pace < EASY_PACE and between_recoveries:
                intensity, role, reason = ("hard" if pace <= HARD_PACE or hr_adjusted_hard else "moderate"), "interval", f"Faster than {format_pace(EASY_PACE)}/km between recovery laps"
                if pace > HARD_PACE and hr_adjusted_hard:
                    reason += f"; hard at or faster than {format_pace(HARD_HR_PACE)}/km with HR at least {HARD_HR} bpm"
            elif pace >= EASY_PACE:
                intensity, role, reason = "easy", "continuous", f"At or slower than {format_pace(EASY_PACE)}/km"
            elif pace <= HARD_PACE:
                intensity, role, reason = "hard", "continuous", f"At or faster than {format_pace(HARD_PACE)}/km"
            elif hr_adjusted_hard:
                intensity, role, reason = "hard", "continuous", f"At or faster than {format_pace(HARD_HR_PACE)}/km with HR at least {HARD_HR} bpm"
            else:
                intensity, role, reason = "moderate", "continuous", f"Between {format_pace(HARD_PACE)} and {format_pace(EASY_PACE)}/km"
            result.loc[indices[position], ["intensity", "role", "reason"]] = [intensity, role, reason]
    return result