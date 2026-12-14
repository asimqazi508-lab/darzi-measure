"""
Darzi measurement engine - training script.

Trains one model per tailor measurement on ANSUR II (6,068 real people,
men + women, tape/caliper measured, public domain).

Inputs the model uses are only things a phone camera can see
(silhouette widths/depths + pose landmark lengths, scaled by height)
plus what the user types (height, weight, gender).

Camera noise is added during training, so the model works on real photos,
not only on perfect numbers. Scores are on people the model never saw.

Run:
    pip install numpy pandas scikit-learn
    python train/train.py
Writes:
    public/model.json   (used by server.js)
    train/report.txt    (error per measurement)
"""
import json, os, sys, io, urllib.request
import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge
from sklearn.model_selection import GroupKFold

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(HERE, "data")
SRC = "https://raw.githubusercontent.com/senihberkay/US-Army-ANSUR-II/master/"
FILES = {"male": "ANSUR II MALE Public.csv", "female": "ANSUR II FEMALE Public.csv"}

# camera-visible inputs (mm), names = ANSUR columns
WIDTHS = ["chestbreadth", "waistbreadth", "hipbreadth", "bideltoidbreadth",
          "crotchheight"]                                                         # front silhouette (crotch = top of leg gap)
DEPTHS = ["chestdepth", "waistdepth", "buttockdepth"]                            # side silhouette
LANDM = ["biacromialbreadth", "acromionradialelength", "radialestylionlength",
         "acromialheight", "trochanterionheight", "kneeheightmidpatella", "wristheight"]         # pose landmarks
CAMERA = WIDTHS + DEPTHS + LANDM

# what the tailor gets: key, label, ANSUR column
TARGETS = [
    ("chest", "Chest (seena)", "chestcircumference"),
    ("waist", "Waist (kamar)", "waistcircumference"),
    ("hip", "Hip", "buttockcircumference"),
    ("neck", "Neck (gala)", "neckcircumferencebase"),
    ("shoulder", "Shoulder (teera)", "biacromialbreadth"),
    ("sleeve", "Sleeve (aastin)", "sleeveoutseam"),
    ("arm", "Arm round (bazu)", "bicepscircumferenceflexed"),
    ("wrist", "Wrist (kalai)", "wristcircumference"),
    ("thigh", "Thigh (ran)", "thighcircumference"),
    ("knee", "Above knee (ghutna)", "lowerthighcircumference"),
    ("calf", "Calf", "calfcircumference"),
    ("inseam", "Inseam", "crotchheight"),
    ("trouser", "Trouser length (waist to floor)", "waistheightomphalion"),
]

# camera noise used in training (mm / fraction). Tuned in the loop experiments.
NOISE_TRAIN = dict(edge=(3, 14), land=(6, 24), scale=(0.0, 0.012))
NOISE_TEST = dict(edge=10 / 3 ** 0.5, land=20 / 3 ** 0.5, scale=0.01 / 3 ** 0.5)  # phone, 3-shot median
COPIES = 6


def load():
    os.makedirs(DATA, exist_ok=True)
    frames = []
    for g, name in FILES.items():
        p = os.path.join(DATA, name)
        if not os.path.exists(p):
            print("Downloading", name)
            urllib.request.urlretrieve(SRC + urllib.request.quote(name), p)
        d = pd.read_csv(p, encoding="latin-1")
        d = d.rename(columns={"SubjectId": "subjectid"})
        frames.append(d)
    df = pd.concat(frames, ignore_index=True)
    df["male"] = (df["Gender"] == "Male").astype(float)
    df = df.copy()
    df["weight"] = df["weightkg"] / 10.0  # ANSUR stores hectograms
    return df.reset_index(drop=True)


def ellipse(w, d):
    a, b = w / 2, d / 2
    return np.pi * (3 * (a + b) - np.sqrt((3 * a + b) * (a + 3 * b)))


def features(c):
    """c: dict of numpy arrays with CAMERA + stature, weight, male. Same math as server.js."""
    s = c["stature"]
    F = {k: c[k] for k in CAMERA}
    F["stature"] = s
    F["weight"] = c["weight"]
    F["male"] = c["male"]
    F["bmi"] = c["weight"] / (s / 1000) ** 2
    F["ell_chest"] = ellipse(c["chestbreadth"], c["chestdepth"])
    F["ell_waist"] = ellipse(c["waistbreadth"], c["waistdepth"])
    F["ell_hip"] = ellipse(c["hipbreadth"], c["buttockdepth"])
    F["male_x_weight"] = c["male"] * c["weight"]
    return F


def observe(df, rng, edge, land, scale):
    """Simulate a photo of each person. edge/land/scale may be arrays (per row)."""
    n = len(df)
    c = {k: df[k].values.astype(float).copy() for k in CAMERA + ["stature", "weight", "male"]}
    for k in WIDTHS + DEPTHS:
        c[k] = c[k] + rng.normal(0, 1, n) * edge
    for k in LANDM:
        c[k] = c[k] + rng.normal(0, 1, n) * land
    s = 1 + rng.normal(0, 1, n) * scale
    for k in CAMERA:
        c[k] = c[k] * s
    return c


def augmented(df, rng):
    parts, groups = [], []
    for _ in range(COPIES):
        n = len(df)
        e = rng.uniform(*NOISE_TRAIN["edge"], n)
        l = rng.uniform(*NOISE_TRAIN["land"], n)
        s = rng.uniform(*NOISE_TRAIN["scale"], n)
        parts.append(pd.DataFrame(features(observe(df, rng, e, l, s))))
        groups.append(np.arange(n))
    return pd.concat(parts, ignore_index=True), np.concatenate(groups), np.tile(np.arange(len(df)), COPIES)


def fit(X, y, alpha=1.0):
    mu, sd = X.mean(0), X.std(0) + 1e-9
    r = Ridge(alpha=alpha).fit((X - mu) / sd, y)
    coef = r.coef_ / sd
    return coef, r.intercept_ - float((r.coef_ * mu / sd).sum())


def main():
    rng = np.random.default_rng(42)
    df = load()
    Xa, groups, rows = augmented(df, rng)
    names = list(Xa.columns)
    Xtest = pd.DataFrame(features(observe(df, np.random.default_rng(7), **NOISE_TEST)))[names].values
    Xa = Xa.values

    model = {"version": 1, "source": "ANSUR II (6,068 people)", "units": "mm", "features": names, "targets": []}
    lines = ["Held-out error (people never seen in training), phone photos, 3-shot median",
             f"{'Measurement':32s} {'avg error':>10s} {'90% within':>11s} {'within 1cm':>11s} {'within 2cm':>11s}"]
    for key, label, col in TARGETS:
        y_all = df[col].values.astype(float)
        pred = np.zeros(len(df))
        for tr_g, te_g in GroupKFold(5).split(np.arange(len(df)), groups=np.arange(len(df))):
            mask = np.isin(groups, tr_g)
            coef, b = fit(Xa[mask], y_all[rows[mask]])
            pred[te_g] = Xtest[te_g] @ coef + b
        e = np.abs(pred - y_all) / 10
        coef, b = fit(Xa, y_all[rows])
        stats = dict(mae_cm=round(float(e.mean()), 2), p90_cm=round(float(np.percentile(e, 90)), 2),
                     within1=round(float((e <= 1).mean() * 100), 1), within2=round(float((e <= 2).mean() * 100), 1))
        model["targets"].append(dict(key=key, label=label, coef=[float(x) for x in coef], intercept=float(b), **stats))
        lines.append(f"{label:32s} {stats['mae_cm']:>8.2f}cm {stats['p90_cm']:>9.2f}cm {stats['within1']:>10.1f}% {stats['within2']:>10.1f}%")

    os.makedirs(os.path.join(ROOT, "public"), exist_ok=True)
    with open(os.path.join(ROOT, "public", "model.json"), "w") as fh:
        json.dump(model, fh, indent=1)
    with open(os.path.join(HERE, "report.txt"), "w") as fh:
        fh.write("\n".join(lines) + "\n")
    print("\n".join(lines))
    print("\nSaved public/model.json")


if __name__ == "__main__":
    main()
