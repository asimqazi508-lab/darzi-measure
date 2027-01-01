# Darzi measurement engine

Front + side photo -> 13 tailor measurements (cm and inches), for any body.

The old prototype used correction factors from one person's tape scan, so it only
fit that one body. This engine learned from **ANSUR II: 6,068 real people (4,082 men,
1,986 women)**, measured by trained measurers with tape and calipers. It is public-domain
US Army data.

## Start

Needs Node.js 18+ and Chrome or Edge. Internet is needed the first time, to load the pose model.

```powershell
npm.cmd install
npm.cmd start
```

Open http://127.0.0.1:3000. Enter height, weight and gender, then take the front and side photos.
The app takes 3 shots of each and uses the middle value.

## How it works

1. **Browser (MediaPipe Pose, heavy model):** finds the body outline and 33 joints. Photos never leave the device.
2. **Geometry (`public/measure-core.mjs`):** reads widths (front) and depths (side) at chest, waist
   and hip, the crotch gap, shoulder width, arm segments, and joint heights. All values are
   fractions of body height, so camera distance does not matter.
3. **Model (`public/model.json`):** one model per measurement, trained on ANSUR II with simulated
   phone-camera noise. It runs in `server.js`.
4. **Calibration (`calibration.json`, optional):** a straight-line fix learned from 15+ people
   you measured yourself. It removes the gap between this camera setup and the tape.

## Expected accuracy

These numbers are from `train/report.txt`. They are measured on people the model never saw,
with phone-quality noise and the 3-shot median.

| Measurement | Average error | Within 2 cm |
|---|---|---|
| Chest | 1.9 cm | 61% |
| Waist | 1.7 cm | 67% |
| Hip | 1.3 cm | 77% |
| Neck | 1.2 cm | 83% |
| Shoulder | 0.7 cm | 98% |
| Sleeve | 0.9 cm | 91% |
| Arm round | 1.2 cm | 81% |
| Wrist | 0.4 cm | 100% |
| Thigh | 1.4 cm | 74% |
| Above knee | 1.1 cm | 84% |
| Calf | 1.2 cm | 83% |
| Inseam | 0.6 cm | 100% |
| Trouser length | 1.2 cm | 82% |

These numbers assume the photo outline is as clean as simulated. Real photos have clothes,
hair and joint-placement offsets, so run calibration before trusting them.

**Limit:** zero error for everyone is not possible from photos. Two photos do not show the full
shape of the chest and waist. The loop tests showed that even a perfect camera stays around
1.5 cm average error on chest. Lengths and widths can reach under 1 cm.

## Calibrate (do this before real orders)

1. Use the app on 15 or more different people: men and women, thin and heavy. Every result is
   saved in `train/sessions.csv` as numbers only, no photos.
2. Measure the same people with a tape. Type the tape values in cm in the `*_tape` columns.
3. Run `python train/calibrate.py`, then restart the server.

The script checks each correction on people left out of the fit. It keeps a correction only
if the error really goes down.

## Retrain

```powershell
pip install numpy pandas scikit-learn
python train/train.py
```

## Test

```powershell
node tests/test.mjs
```

The tests check that the server and Python give the same numbers. They also check the geometry
on a drawn body with known sizes, the photo rejection rules, the 3-shot median, and the full API.

## Photo rules (the app checks these)

- Head to feet inside the photo, one person only, plain wall, bright light.
- Barefoot, fitted clothes, hair tied up.
- Front photo: feet a little apart, arms about 20 degrees away from the body.
- Side photo: turned fully 90 degrees, arms straight down.


## User interface

- Height in cm or feet and inches, with clear form errors.
- Camera guide outline, step text, loading spinners and a dark picture warning.
- Photo upload with preview and Retake, plus tips when a photo fails.
- Result cards with a cm / inch switch, Copy and Share with tailor.
- Custom section to type measurements by hand.
- Mobile layout for screens under 600px.
- Darzi.com demo at `/darzi-demo.html` (the real site and database are not connected yet).

Known limits: two people in one photo are not detected.

![Home](docs/screenshots/home.png)
![Results](docs/screenshots/results.png)
![Mobile](docs/screenshots/mobile.png)
![Darzi demo](docs/screenshots/darzi-demo.png)