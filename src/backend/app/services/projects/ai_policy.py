"""Settings constraints shared by Project Settings and the LLM runtime."""

AI_INTERVALS = (
    "auto_summary_interval_minutes",
    "auto_extract_interval_minutes",
    "llm_cooldown_minutes",
)
AUTOMATIONS = (
    ("auto_summary_enabled", "auto_summary_interval_minutes"),
    ("auto_extract_enabled", "auto_extract_interval_minutes"),
)


def shared_settings(settings: dict) -> dict:
    adjusted = {name: settings[name] for name in (*AI_INTERVALS, "max_messages_per_llm_run")}
    for _, interval in AUTOMATIONS:
        if adjusted[interval] < 30:
            adjusted[interval] = 60

    enabled_intervals = [adjusted[field] for enabled, field in AUTOMATIONS if settings[enabled]]
    ceiling = min(enabled_intervals, default=adjusted["llm_cooldown_minutes"])
    if adjusted["llm_cooldown_minutes"] < 30:
        adjusted["llm_cooldown_minutes"] = min(60, *enabled_intervals) if enabled_intervals else 60
    elif enabled_intervals:
        # Legacy rows could predate the cooldown/interval invariant.
        adjusted["llm_cooldown_minutes"] = min(adjusted["llm_cooldown_minutes"], ceiling)

    adjusted["max_messages_per_llm_run"] = min(200, adjusted["max_messages_per_llm_run"])
    return adjusted
