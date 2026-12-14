"""
Calibrate the engine to YOUR camera + clothes + MediaPipe, using many people.

Why: the model learned from tape/caliper numbers. A phone silhouette is a bit
different (clothes, hair, where MediaPipe puts joints). A straight-line fix
learned from 15+ different people corrects that for everyone, not just one person.

How:
 1. Run the app. Every measurement is saved in train/sessions.csv.
 2. For 15+ different people (mix of men/women, thin/heavy), also measure
    with a tape and type the tape value in the *_tape columns (cm).
 3. python train/calibrate.py
 4. Restart the server. It now uses calibration.json.

The script prints error before/after, checked on people left out of the fit,
and only keeps a correction where it really lowers the error.
"""
import csv, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
MIN_PEOPLE = 15


def fit_line(xs, ys, slope=True):
    n = len(xs)
    mx, my = sum(xs) / n, sum(ys) / n
    if not slope:
        return 1.0, my - mx
    sxx = sum((x - mx) ** 2 for x in xs)
    if sxx < 1e-9:
        return 1.0, my - mx
    a = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
    a = max(0.8, min(1.2, a))  # keep it a gentle correction
    return a, my - a * mx


def loo(xs, ys, slope):
    errs = []
    for i in range(len(xs)):
        a, b = fit_line(xs[:i] + xs[i + 1:], ys[:i] + ys[i + 1:], slope)
        errs.append(abs(a * xs[i] + b - ys[i]))
    return sum(errs) / len(errs)


def main():
    path = os.path.join(HERE, "sessions.csv")
    if not os.path.exists(path):
        sys.exit("No train/sessions.csv yet. Take measurements in the app first.")
    rows = list(csv.DictReader(open(path, newline="")))
    keys = sorted({c[:-5] for c in rows[0] if c.endswith("_pred")}) if rows else []
    out = {"people": 0, "targets": {}}
    print(f"{'measurement':12s} {'people':>6s} {'before':>8s} {'after':>8s}  used")
    people_used = set()
    for k in keys:
        xs, ys = [], []
        for r in rows:
            try:
                x, y = float(r[k + "_pred"]), float(r[k + "_tape"])
            except (ValueError, KeyError, TypeError):
                continue
            xs.append(x); ys.append(y); people_used.add(r["id"])
        if len(xs) < MIN_PEOPLE:
            print(f"{k:12s} {len(xs):6d}   need at least {MIN_PEOPLE} people with a tape value")
            continue
        before = sum(abs(x - y) for x, y in zip(xs, ys)) / len(xs)
        slope = len(xs) >= 30
        after = loo(xs, ys, slope)
        if after < before - 0.05:
            a, b = fit_line(xs, ys, slope)
            out["targets"][k] = {"a": round(a, 5), "b": round(b, 4), "n": len(xs), "mae_before_cm": round(before, 2), "mae_after_cm": round(after, 2)}
            used = "yes"
        else:
            used = "no (no gain)"
        print(f"{k:12s} {len(xs):6d} {before:7.2f}cm {after:7.2f}cm  {used}")
    out["people"] = len(people_used)
    if not out["targets"]:
        sys.exit("Nothing calibrated yet.")
    json.dump(out, open(os.path.join(ROOT, "calibration.json"), "w"), indent=1)
    print(f"\nSaved calibration.json ({out['people']} people). Restart the server.")


if __name__ == "__main__":
    main()
