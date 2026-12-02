"""100% Python-stdlib procedural audio synthesiser (wave/struct/math/random only).

Run: py -3 tools/gen_audio.py     -> writes public/audio/*.wav and public/audio/barks/*.wav
Mono, 16-bit, 22.05 kHz. Deterministic (seeded). Every file is far below the 5 MB cap.
"""
import math
import os
import random
import struct
import wave

SR = 22050
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
OUT = os.path.join(ROOT, "public", "audio")
BARKS = os.path.join(OUT, "barks")
os.makedirs(BARKS, exist_ok=True)
rng = random.Random(1796)
TAU = 2 * math.pi


def n_samples(sec):
    return int(sec * SR)


def noise(n):
    return [rng.uniform(-1, 1) for _ in range(n)]


def env_exp(n, decay, attack=0.002):
    out = []
    a = max(1, int(attack * SR))
    for i in range(n):
        t = i / SR
        e = math.exp(-t * decay)
        if i < a:
            e *= i / a
        out.append(e)
    return out


def mul(a, b):
    return [x * y for x, y in zip(a, b)]


def add(*sigs):
    n = max(len(s) for s in sigs)
    out = [0.0] * n
    for s in sigs:
        for i, x in enumerate(s):
            out[i] += x
    return out


def gain(a, g):
    return [x * g for x in a]


def sine(freq_fn, n, phase=0.0):
    out = []
    ph = phase
    for i in range(n):
        f = freq_fn(i / SR) if callable(freq_fn) else freq_fn
        ph += TAU * f / SR
        out.append(math.sin(ph))
    return out


def lowpass(x, cutoff, q=0.7):
    w0 = TAU * cutoff / SR
    alpha = math.sin(w0) / (2 * q)
    cw = math.cos(w0)
    b0, b1, b2 = (1 - cw) / 2, 1 - cw, (1 - cw) / 2
    a0, a1, a2 = 1 + alpha, -2 * cw, 1 - alpha
    return biquad(x, b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0)


def highpass(x, cutoff, q=0.7):
    w0 = TAU * cutoff / SR
    alpha = math.sin(w0) / (2 * q)
    cw = math.cos(w0)
    b0, b1, b2 = (1 + cw) / 2, -(1 + cw), (1 + cw) / 2
    a0, a1, a2 = 1 + alpha, -2 * cw, 1 - alpha
    return biquad(x, b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0)


def bandpass(x, freq, q=4.0):
    w0 = TAU * freq / SR
    alpha = math.sin(w0) / (2 * q)
    cw = math.cos(w0)
    b0, b1, b2 = alpha, 0.0, -alpha
    a0, a1, a2 = 1 + alpha, -2 * cw, 1 - alpha
    return biquad(x, b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0)


def biquad(x, b0, b1, b2, a1, a2):
    y = []
    x1 = x2 = y1 = y2 = 0.0
    for s in x:
        o = b0 * s + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        x2, x1 = x1, s
        y2, y1 = y1, o
        y.append(o)
    return y


def normalize(x, peak=0.9):
    m = max(1e-9, max(abs(s) for s in x))
    return [s * peak / m for s in x]


def fade_edges(x, ms=4):
    n = int(ms * SR / 1000)
    x = list(x)
    for i in range(min(n, len(x))):
        g = i / n
        x[i] *= g
        x[-1 - i] *= g
    return x


def write(path, x, peak=0.9):
    x = fade_edges(normalize(x, peak))
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, s)) * 32767)) for s in x))
    print("[gen_audio]", os.path.relpath(path, ROOT), os.path.getsize(path), "bytes")


def musket():
    n = n_samples(0.9)
    crack = mul(highpass(noise(n), 1500), env_exp(n, 140, 0.0005))
    body = mul(lowpass(noise(n), 900), env_exp(n, 9, 0.001))
    boom = mul(sine(lambda t: 110 * math.exp(-t * 6) + 40, n), env_exp(n, 7))
    tail = mul(lowpass(noise(n), 400), env_exp(n, 3.5, 0.05))
    return add(gain(crack, 0.9), gain(body, 0.7), gain(boom, 0.8), gain(tail, 0.18))


def pistol():
    n = n_samples(0.55)
    crack = mul(highpass(noise(n), 2200), env_exp(n, 220, 0.0004))
    body = mul(lowpass(noise(n), 1400), env_exp(n, 16, 0.001))
    return add(gain(crack, 0.9), gain(body, 0.6), gain(mul(sine(lambda t: 160 * math.exp(-t * 14) + 60, n), env_exp(n, 12)), 0.5))


def cannon():
    n = n_samples(2.2)
    boom = mul(sine(lambda t: 78 * math.exp(-t * 2.2) + 28, n), env_exp(n, 2.2, 0.004))
    rumble = mul(lowpass(noise(n), 260), env_exp(n, 1.6, 0.01))
    snap = mul(highpass(noise(n), 800), env_exp(n, 40, 0.0006))
    tail = mul(lowpass(noise(n), 160), env_exp(n, 0.9, 0.2))
    return add(gain(boom, 1.0), gain(rumble, 1.2), gain(snap, 0.5), gain(tail, 0.4))


def whistle():
    n = n_samples(1.2)
    out = []
    ph = 0.0
    for i in range(n):
        t = i / SR
        u = t / 1.2
        f = 2100 - 1400 * u * u + 40 * math.sin(TAU * 7 * t)
        ph += TAU * f / SR
        amp = (0.15 + 0.85 * u) * (1 if u < 0.97 else (1 - u) / 0.03)
        out.append(math.sin(ph) * amp)
    air = [a * (0.05 + 0.2 * (i / n)) for i, a in enumerate(bandpass(noise(n), 1600, 2))]
    return add(out, air)


def hit(kill=False):
    n = n_samples(0.06 if not kill else 0.1)
    thud = mul(sine(lambda t: 110 + 310 * math.exp(-t * 90), n), env_exp(n, 55 if not kill else 28, 0.0006))
    tick = mul(highpass(noise(n), 3000), env_exp(n, 400, 0.0003))
    return add(thud, gain(tick, 0.35))


def rustle(sec, lo, hi, decay=6.0, grain=0.0):
    n = n_samples(sec)
    base = bandpass(noise(n), (lo + hi) / 2, 1.2)
    out = []
    for i, s in enumerate(base):
        mod = 1.0 + 0.8 * math.sin(i * 0.01 * (1 + grain))
        out.append(s * mod)
    return mul(out, env_exp(n, decay, 0.02))


def reload_pour():
    return add(rustle(0.55, 2500, 6000, 4.0, 3), gain(mul(highpass(noise(n_samples(0.55)), 5000), env_exp(n_samples(0.55), 12)), 0.2))


def reload_ram():
    n = n_samples(0.6)
    scrape = mul(bandpass(noise(n), 1800, 1.5), [0.0 if i < n * 0.1 else (1 - i / n) * 0.7 for i in range(n)])
    thump = [x if i > n * 0.55 else 0 for i, x in enumerate(mul(sine(lambda t: 120, n), env_exp(n, 30)))]
    thump = [0.0] * int(n * 0.55) + mul(sine(lambda t: 140 * math.exp(-t * 20) + 60, n - int(n * 0.55)), env_exp(n - int(n * 0.55), 28))
    return add(scrape, gain(thump, 0.9))


def click(freq=2600, sec=0.12):
    n = n_samples(sec)
    return add(mul(sine(freq, n), env_exp(n, 60)), gain(mul(highpass(noise(n), 3500), env_exp(n, 200)), 0.5))


def prime():
    return add(rustle(0.3, 3500, 7000, 8.0), [0.0] * 0)


def sabre_clash():
    n = n_samples(0.9)
    parts = []
    for f, a, d in ((1240, 1.0, 5), (1870, 0.7, 6), (2790, 0.6, 8), (3610, 0.4, 11), (4900, 0.25, 15)):
        parts.append(gain(mul(sine(f * (1 + rng.uniform(-0.004, 0.004)), n), env_exp(n, d, 0.0005)), a))
    parts.append(gain(mul(highpass(noise(n), 3000), env_exp(n, 90, 0.0004)), 0.8))
    return add(*parts)


def sabre_shing():
    n = n_samples(0.7)
    swish = mul(bandpass(noise(n), 5200, 1.0), [min(1, i / (n * 0.7)) * (1 - i / n) for i in range(n)])
    ring = mul(sine(lambda t: 3100 + 800 * t, n), [min(1, i / (n * 0.5)) * math.exp(-i / SR * 3) for i in range(n)])
    return add(gain(swish, 1.0), gain(ring, 0.35))


def bayonet_stab():
    n = n_samples(0.35)
    wet = mul(bandpass(noise(n), 700, 1.3), env_exp(n, 14, 0.004))
    thud = mul(sine(lambda t: 90 * math.exp(-t * 15) + 45, n), env_exp(n, 16, 0.002))
    return add(gain(wet, 0.9), gain(thud, 0.9))


def body_fall():
    n = n_samples(0.5)
    thud = mul(sine(lambda t: 70 * math.exp(-t * 10) + 36, n), env_exp(n, 9, 0.003))
    cloth = mul(lowpass(noise(n), 1200), env_exp(n, 12, 0.01))
    return add(thud, gain(cloth, 0.7))


def gore_hit():
    n = n_samples(0.28)
    return add(gain(mul(bandpass(noise(n), 500, 1.0), env_exp(n, 20, 0.002)), 1.0),
               gain(mul(sine(lambda t: 120 * math.exp(-t * 10) + 50, n), env_exp(n, 14)), 0.8))


def dismember():
    n = n_samples(0.5)
    return add(gain(mul(bandpass(noise(n), 400, 0.8), env_exp(n, 8, 0.002)), 1.0),
               gain(mul(highpass(noise(n), 2500), env_exp(n, 60, 0.001)), 0.5),
               gain(mul(sine(lambda t: 140 * math.exp(-t * 7) + 45, n), env_exp(n, 9)), 0.8))


def splinter():
    n = n_samples(0.45)
    out = [0.0] * n
    for k in range(6):
        start = int(rng.uniform(0, 0.25) * SR)
        f = rng.uniform(700, 2200)
        m = n - start
        burst = mul(bandpass(noise(m), f, 3.0), env_exp(m, 40, 0.0005))
        for i, s in enumerate(burst):
            out[start + i] += s
    return add(out, gain(mul(sine(lambda t: 100 * math.exp(-t * 20) + 60, n), env_exp(n, 22)), 0.7))


def step_mud():
    n = n_samples(0.25)
    return add(gain(mul(bandpass(noise(n), 350, 0.9), env_exp(n, 18, 0.004)), 1.0), gain(mul(highpass(noise(n), 3000), env_exp(n, 90)), 0.15))


def hoof():
    n = n_samples(0.25)
    return add(mul(sine(lambda t: 160 * math.exp(-t * 25) + 70, n), env_exp(n, 26, 0.001)), gain(mul(highpass(noise(n), 1500), env_exp(n, 70)), 0.3))


def neigh():
    n = n_samples(1.1)
    out = []
    ph = 0.0
    for i in range(n):
        t = i / SR
        u = t / 1.1
        f = 650 + 520 * math.sin(math.pi * u) - 260 * u * u + 30 * math.sin(TAU * 25 * t)
        ph += TAU * f / SR
        s = 0.0
        for h in range(1, 9):
            s += math.sin(ph * h) / h
        out.append(s * math.sin(math.pi * u) ** 0.6)
    return bandpass(out, 1500, 0.6) if False else add(gain(lowpass(out, 3200), 0.7), gain(bandpass(noise(n), 2400, 2), 0.04))


def drum(freq=140, sec=0.35, decay=11):
    n = n_samples(sec)
    return add(mul(sine(lambda t: freq * (1 + 0.6 * math.exp(-t * 40)), n), env_exp(n, decay, 0.001)), gain(mul(lowpass(noise(n), 900), env_exp(n, decay * 2)), 0.5))


def snare():
    n = n_samples(0.25)
    return add(gain(mul(highpass(noise(n), 1800), env_exp(n, 22, 0.0007)), 1.0), gain(mul(sine(190, n), env_exp(n, 28)), 0.5))


def bass_drum():
    n = n_samples(1.2)
    return add(mul(sine(lambda t: 52 * math.exp(-t * 2.5) + 36, n), env_exp(n, 3.2, 0.003)), gain(mul(lowpass(noise(n), 200), env_exp(n, 6)), 0.5))


def brass_note(freq, sec, bright=1.0, vib=0.0, attack=0.04):
    n = n_samples(sec)
    out = []
    ph = 0.0
    for i in range(n):
        t = i / SR
        f = freq * (1 + vib * math.sin(TAU * 5.2 * t))
        ph += TAU * f / SR
        s = 0.0
        for h in range(1, 10):
            s += math.sin(ph * h) * (bright ** (h - 1)) / h
        a = min(1.0, t / attack)
        r = min(1.0, (sec - t) / 0.06)
        out.append(s * a * max(0.0, r))
    return out


def bugle(notes, gap=0.03):
    out = []
    for (f, d) in notes:
        out += brass_note(f, d, 0.82, 0.004) + [0.0] * n_samples(gap)
    return out


def battle_roar():
    n = n_samples(6.0)
    base = lowpass(noise(n), 700)
    mid = bandpass(noise(n), 1200, 0.5)
    out = []
    for i in range(n):
        t = i / SR
        swell = 0.65 + 0.35 * math.sin(TAU * t / 6.0 * 1.0) * math.sin(TAU * t / 3.0)
        out.append((base[i] * 1.0 + mid[i] * 0.35) * swell)
    # crossfade ends so the bed loops seamlessly
    k = n_samples(0.5)
    for i in range(k):
        g = i / k
        out[i] = out[i] * g + out[n - k + i] * (1 - g) if False else out[i]
    for i in range(k):
        g = i / k
        out[n - k + i] = out[n - k + i] * (1 - g) + out[i] * g
    return out


def wax_stamp():
    n = n_samples(0.4)
    return add(gain(mul(sine(lambda t: 85 * math.exp(-t * 12) + 40, n), env_exp(n, 12, 0.002)), 1.0), gain(mul(bandpass(noise(n), 900, 1), env_exp(n, 25)), 0.5))


def paper():
    return rustle(0.5, 3000, 8000, 5.0, 5)


def watch_tick():
    n = n_samples(0.07)
    return add(mul(sine(3300, n), env_exp(n, 140, 0.0004)), gain(mul(highpass(noise(n), 4000), env_exp(n, 300)), 0.4))


def alarm_chime():
    n = n_samples(1.0)
    return add(mul(sine(1760, n), env_exp(n, 4)), gain(mul(sine(2637, n), env_exp(n, 5)), 0.5))


# ---- Marshal signature stingers (1 s each; muted forever on that marshal's death)
def lannes_horn():
    a = brass_note(130.8, 1.0, 0.7, 0.003, 0.08)
    b = brass_note(196.0, 1.0, 0.7, 0.003, 0.08)
    tap = mul(sine(lambda t: 800 * math.exp(-t * 40) + 200, n_samples(1.0)), env_exp(n_samples(1.0), 30))
    return add(gain(a, 0.6), gain(b, 0.4), gain(tap, 0.5))


def ney_whistle():
    out = []
    for f in (1500, 1900, 1650, 2200):
        n = n_samples(0.14)
        out += mul(sine(lambda t, f=f: f + 120 * math.sin(TAU * 18 * t), n), env_exp(n, 4, 0.005)) + [0.0] * n_samples(0.04)
    return add(out, [0.0] * n_samples(0.5) + gain(sabre_shing()[:n_samples(0.4)], 0.5))


def davout_snare():
    out = []
    for _ in range(3):
        out += snare() + [0.0] * n_samples(0.16)
    return out


def murat_spurs():
    jingle = []
    for _ in range(7):
        n = n_samples(0.08)
        f = rng.uniform(4200, 6800)
        jingle += mul(sine(f, n), env_exp(n, 40, 0.0005)) + [0.0] * n_samples(0.03)
    b = bugle([(392.0, 0.14), (392.0, 0.14), (523.3, 0.3)])
    return add(jingle, gain(b, 0.6))


def massena_stomp():
    n = n_samples(1.0)
    stomp = mul(sine(lambda t: 90 * math.exp(-t * 14) + 40, n), env_exp(n, 16, 0.002))
    cock = [0.0] * n_samples(0.35) + click(2200, 0.15)
    return add(gain(stomp, 1.0), gain(cock, 0.8))


def bernadotte_snap():
    n = n_samples(0.9)
    return add(gain(mul(highpass(noise(n), 2500), env_exp(n, 120, 0.0004)), 0.8), [0.0] * n_samples(0.25) + click(4200, 0.3))


def berthier_quill():
    n = n_samples(1.0)
    out = []
    for i in range(n):
        t = i / SR
        out.append(rng.uniform(-1, 1) * (0.5 + 0.5 * math.sin(TAU * 11 * t)) * (1 if (t * 3) % 1 < 0.7 else 0.1))
    return mul(bandpass(out, 4800, 0.8), env_exp(n, 1.6, 0.01))


def napoleon_thump():
    n = n_samples(1.0)
    return add([0.0] * n_samples(0.5) + mul(sine(lambda t: 58 * math.exp(-t * 4) + 32, n_samples(0.5)), env_exp(n_samples(0.5), 5, 0.004)),
               [0.0] * n_samples(0.5) + gain(mul(lowpass(noise(n_samples(0.5)), 160), env_exp(n_samples(0.5), 7)), 0.6))


def cold_snare():
    return snare() + [0.0] * n_samples(0.25)


def whisper_tone():
    n = n_samples(0.5)
    return mul(sine(520, n), [math.sin(math.pi * i / n) * 0.3 for i in range(n)])


# ---- Procedural barks (drop real .wav files over these names later: zero code changes)
VOWELS = {
    "a": (800, 1200, 2600), "e": (400, 2000, 2600), "i": (300, 2300, 3000), "o": (500, 900, 2500),
    "u": (320, 800, 2400), "an": (700, 1100, 2500), "eu": (400, 1500, 2500), "ai": (650, 1700, 2600),
}


def voiced(vowel, dur, f0a, f0b, loud=1.0):
    n = n_samples(dur)
    f1, f2, f3 = VOWELS[vowel]
    src = []
    ph = 0.0
    for i in range(n):
        u = i / max(1, n - 1)
        f0 = f0a + (f0b - f0a) * u + 4 * math.sin(TAU * 6 * i / SR)
        ph += f0 / SR
        frac = ph % 1.0
        src.append((1.0 - 2.0 * frac) + 0.15 * rng.uniform(-1, 1))   # sawtooth glottal source + breath
    voice = add(gain(bandpass(src, f1, 5), 1.0), gain(bandpass(src, f2, 7), 0.8), gain(bandpass(src, f3, 8), 0.35))
    env = [min(1.0, i / (0.02 * SR)) * min(1.0, (n - i) / (0.03 * SR)) for i in range(n)]
    return gain(mul(voice, env), loud)


def consonant(kind, dur=0.07):
    n = n_samples(dur)
    if kind == "f":
        return gain(mul(highpass(noise(n), 3500), env_exp(n, 22, 0.01)), 0.5)
    if kind == "sh":
        return gain(mul(bandpass(noise(n), 3000, 1.2), env_exp(n, 14, 0.01)), 0.7)
    if kind == "t":
        return gain(mul(highpass(noise(n), 2500), env_exp(n, 90, 0.0004)), 0.8)
    if kind == "r":
        return gain(mul(lowpass(noise(n), 600), env_exp(n, 20, 0.004)), 0.6)
    if kind == "l":
        return gain(mul(sine(300, n), env_exp(n, 18)), 0.4)
    if kind == "d":
        return gain(mul(lowpass(noise(n), 500), env_exp(n, 40, 0.0006)), 0.7)
    return [0.0] * n


def bark(segments, f0=125):
    out = []
    for seg in segments:
        if seg[0] == "v":
            _, vow, dur, a, b = seg
            out += voiced(vow, dur, f0 * a, f0 * b)
        else:
            out += consonant(seg[1], seg[2] if len(seg) > 2 else 0.07)
    echo = [0.0] * n_samples(0.09) + gain(out, 0.22)
    return add(out, echo)


def generate():
    files = {
        "musket.wav": musket(), "pistol.wav": pistol(), "cannon.wav": cannon(), "whistle.wav": whistle(),
        "hit.wav": hit(False), "hit_kill.wav": hit(True),
        "reload_pour.wav": reload_pour(), "reload_ram.wav": reload_ram(), "reload_prime.wav": prime(), "reload_ready.wav": click(),
        "sabre_clash.wav": sabre_clash(), "sabre_shing.wav": sabre_shing(), "bayonet_stab.wav": bayonet_stab(), "parry.wav": sabre_clash()[:n_samples(0.45)],
        "body_fall.wav": body_fall(), "gore_hit.wav": gore_hit(), "dismember.wav": dismember(), "splinter.wav": splinter(),
        "step_mud.wav": step_mud(), "hoof.wav": hoof(), "neigh.wav": neigh(),
        "drum.wav": drum(), "snare.wav": snare(), "bass_drum.wav": bass_drum(),
        "bugle_1.wav": brass_note(392.0, 0.5, 0.82, 0.004), "bugle_2.wav": brass_note(523.3, 0.5, 0.82, 0.004), "bugle_3.wav": brass_note(659.3, 0.7, 0.82, 0.004),
        "bugle_call.wav": bugle([(392.0, 0.4), (523.3, 0.4), (659.3, 0.7)]),
        "cav_bugle.wav": bugle([(523.3, 0.12), (523.3, 0.12), (659.3, 0.12), (784.0, 0.35)]),
        "battle_roar.wav": battle_roar(),
        "wax_stamp.wav": wax_stamp(), "paper.wav": paper(), "watch_tick.wav": watch_tick(), "alarm_chime.wav": alarm_chime(), "whisper.wav": whisper_tone(),
        "lannes_horn.wav": lannes_horn(), "ney_whistle.wav": ney_whistle(), "davout_snare.wav": davout_snare(), "murat_spurs.wav": murat_spurs(),
        "massena_stomp.wav": massena_stomp(), "bernadotte_snap.wav": bernadotte_snap(), "berthier_quill.wav": berthier_quill(),
        "napoleon_thump.wav": napoleon_thump(), "cold_snare.wav": cold_snare(),
    }
    for name, sig in files.items():
        peak = 0.8 if name != "battle_roar.wav" else 0.55
        write(os.path.join(OUT, name), sig, peak)
    barks = {
        "feu": bark([("c", "f", 0.08), ("v", "eu", 0.38, 1.15, 0.8)], 140),
        "en_avant": bark([("v", "an", 0.2, 1.0, 1.1), ("c", "t", 0.04), ("v", "a", 0.16, 1.1, 1.0), ("c", "d", 0.04), ("v", "an", 0.34, 1.1, 0.8)], 128),
        "chargez": bark([("c", "sh", 0.1), ("v", "a", 0.2, 1.0, 1.1), ("c", "r", 0.06), ("c", "sh", 0.08), ("v", "e", 0.4, 1.15, 0.85)], 135),
        "hold_the_line": bark([("v", "o", 0.22, 1.0, 1.1), ("c", "l", 0.05), ("c", "d", 0.05), ("v", "e", 0.1, 1.0, 1.0), ("c", "l", 0.05), ("v", "ai", 0.4, 1.1, 0.8), ("c", "d", 0.04)], 118),
        "marshal_is_down": bark([("v", "a", 0.14, 1.0, 1.0), ("c", "r", 0.05), ("c", "sh", 0.06), ("v", "u", 0.12, 1.0, 1.05), ("c", "d", 0.04), ("v", "ai", 0.2, 1.1, 1.0), ("v", "o", 0.38, 1.2, 0.75)], 122),
    }
    for name, sig in barks.items():
        write(os.path.join(BARKS, name + ".wav"), sig, 0.85)
    print("[gen_audio] DONE")


if __name__ == "__main__":
    generate()
