"""Makes every ringtone and message sound from scratch (no samples), as 22 kHz mono WAV files in the app."""
import math, random, struct, wave
from pathlib import Path

RATE = 22050
OUT = Path(__file__).resolve().parents[2] / "app/src/main/res/raw"
NOTE = {n: i for i, n in enumerate("C C# D D# E F F# G G# A A# B".split())}
hz = lambda n: 440 * 2 ** ((NOTE[n[:-1]] + 12 * int(n[-1]) - 57) / 12)


def tone(f, dur, kind="bell", vol=.5):
    n = int(dur * RATE)
    out = []
    pluck = [random.Random(int(f)).uniform(-1, 1) for _ in range(max(2, int(RATE / f)))] if kind == "oud" else None
    for i in range(n):
        t = i / RATE
        if kind == "bell":
            v = sum(a * math.sin(2 * math.pi * f * m * t) * math.exp(-t * d) for m, a, d in ((1, 1, 4), (2.01, .5, 6), (3.02, .25, 9), (5.4, .12, 14)))
        elif kind == "wood":
            v = (math.sin(2 * math.pi * f * t) + .35 * math.sin(2 * math.pi * f * 3.9 * t) * math.exp(-t * 30)) * math.exp(-t * 9)
        elif kind == "chip":
            v = (1 if math.sin(2 * math.pi * f * t) > 0 else -1) * .45 * math.exp(-t * 5)
        elif kind == "water":
            g = f * (1 + .9 * math.exp(-t * 28))
            v = math.sin(2 * math.pi * g * t) * math.exp(-t * 11)
        elif kind == "pad":
            v = sum(math.sin(2 * math.pi * f * m * t) for m in (1, 1.004, 2)) / 2.4 * min(1, t * 6) * max(0, 1 - t / dur)
        elif kind == "oud":
            k = i % len(pluck)
            v = pluck[k]
            pluck[k] = .4975 * (pluck[k] + pluck[(k + 1) % len(pluck)])
            v *= 1.1
        out.append(v * vol * min(1, i / 60) * min(1, (n - i) / 200))
    return out


def song(events, length):
    buf = [0.0] * int(length * RATE)
    for at, n, dur, kind, vol in events:
        for i, v in enumerate(tone(hz(n) if isinstance(n, str) else n, dur, kind, vol)):
            j = int(at * RATE) + i
            if j < len(buf):
                buf[j] += v
    # a short echo gives the dry tones some room
    d = int(.17 * RATE)
    for i in range(d, len(buf)):
        buf[i] += buf[i - d] * .22
    return buf


def save(name, buf):
    peak = max(map(abs, buf)) or 1
    with wave.open(str(OUT / f"{name}.wav"), "wb") as w:
        w.setparams((1, 2, RATE, 0, "NONE", ""))
        w.writeframes(b"".join(struct.pack("<h", int(v / peak * 29000)) for v in buf))


def line(notes, step, dur, kind, vol=.5, start=0):
    return [(start + i * step, n, dur, kind, vol) for i, n in enumerate(notes) if n]


ring = {
    "ring_ripple": (line(["E5", "B5", "G#5", "E6", None, "B5", "E6", "G#6"], .19, .9, "water") + line(["E4", None, None, None, "B3"], .19, 1.4, "pad", .25), 3.0),
    "ring_marimba": (line(["C5", "E5", "G5", "C6", "G5", "E5", "A5", "C6", "E6", "C6", "A5", "G5"], .15, .5, "wood") + line(["C4", None, None, None, None, None, "A3"], .15, .6, "wood", .5), 2.8),
    # Hijaz: D, E flat, F sharp, G
    "ring_oud": (line(["D4", "D#4", "F#4", "G4", "F#4", "D#4", "D4", None, "G4", "A4", "A#4", "A4", "G4", "F#4", "D#4", "D4"], .17, .8, "oud") + line(["D3", None, None, None, None, None, None, None, "G3"], .17, 1.3, "oud", .4), 3.6),
    "ring_arcade": (line(["C5", "G5", "C6", "E6", "C6", "G5", "D5", "A5", "D6", "F6", "D6", "A5"], .11, .16, "chip", .4), 2.0),
    # Bayati on oud with a hand drum under it
    "ring_cairo": (line(["D4", "F4", "G4", "A4", "G4", "F4", "D#4", "D4", "C4", "D4", None, "A4", "C5", "A#4", "A4", "G4"], .16, .7, "oud") + line(["D2", None, "A2", "D2", None, "D2", "A2", None] * 2, .16, .3, "wood", .7), 2.9),
    "ring_lofi": (line(["E4", "G4", "B4", "D5", "C5", "B4", "G4", "E4"], .32, 1.1, "wood", .5) + line(["C3", None, "G3", None, "A3", None, "E3"], .32, 1.6, "pad", .5), 3.4),
    "ring_space": (line(["A4", "E5", "B5", "C6", "B5", "E5"], .24, 1.6, "pad", .5) + line(["A5", None, "E6", None, "B6"], .24, .9, "water", .35), 3.2),
    "ring_rush": (line(["A4", "A4", "C5", "A4", "D5", "A4", "E5", "G5"] * 2, .12, .2, "chip", .35) + line(["A2", None] * 8, .12, .2, "wood", .8), 2.2),
    "ring_harp": (line(["C5", "D5", "E5", "G5", "A5", "C6", "D6", "E6", "G6"], .09, 1.8, "bell", .4) + line([None] * 14 + ["E6", "C6", "G5"], .09, 1.6, "bell", .35), 2.9),
    "ring_bells": (line(["G5", "D6", "B5", "G6"], .42, 1.8, "bell") + line(["G4", None, "E4"], .42, 2.0, "bell", .3), 3.4),
}
note = {
    "note_drop": ([(0, 620, .35, "water", .6), (.09, 930, .35, "water", .5)], .55),
    "note_pop": ([(0, "A5", .16, "wood", .6), (.07, "E6", .2, "wood", .6)], .4),
    "note_chime": (line(["E6", "B6"], .1, .8, "bell"), 1.0),
    "note_spark": (line(["G6", "C7", "E7"], .05, .5, "bell", .4), .7),
    "note_bubble": ([(0, 420, .2, "water", .6), (.08, 560, .2, "water", .6), (.16, 760, .3, "water", .6)], .5),
    "note_knock": ([(0, "G3", .14, "wood", .8), (.13, "G3", .14, "wood", .8)], .4),
    "note_coin": (line(["B5", "E6"], .07, .35, "chip", .35), .5),
    "note_soft": (line(["C5", "G5"], .12, .7, "pad", .5), .9),
    "note_glass": ([(0, "D7", .9, "bell", .5)], .9),
    "note_oud": (line(["D5", "F#5"], .11, .6, "oud"), .8),
}
OUT.mkdir(parents=True, exist_ok=True)
for name, (events, length) in {**ring, **note}.items():
    save(name, song(events, length))
print(sum(f.stat().st_size for f in OUT.glob("*.wav")) // 1024, "KB in", len(ring) + len(note), "sounds")
