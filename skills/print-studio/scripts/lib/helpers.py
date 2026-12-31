"""param() and gap(), the two helpers every part file gets, whichever tool builds it."""
import math


class Helpers:
    def __init__(self, job):
        self.given, self.used, self.gaps = dict(job["set"]), {}, job["gaps"]

    def param(self, name, default, note=""):
        value = self.given.pop(name, None)
        if value is None:
            value = default
        elif isinstance(default, bool):
            value = str(value).lower() in ("1", "true", "yes", "on")
        elif isinstance(default, (int, float)):
            value = float(value)
            if not math.isfinite(value):
                raise ValueError(f"{name} must be an ordinary number")
            if isinstance(default, int) and value.is_integer():
                value = int(value)
        self.used[name] = {"value": value, "default": default, "note": note}
        return value

    def gap(self, kind="snug"):
        if kind not in self.gaps:
            raise ValueError(f"gap() knows {', '.join(self.gaps)}, not {kind!r}")
        return self.gaps[kind]

    def leftovers(self):
        if self.given:
            raise SystemExit(f"This part has no setting called {', '.join(self.given)}. It has: {', '.join(self.used) or 'none'}.")
