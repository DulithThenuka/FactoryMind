from math import sin


def reading(i, tick):
    wave = sin(tick * 0.23 + i) + 0.55 * sin(tick * 0.71 + i * 3)
    wear = {7: 0.91, 34: 0.83, 12: 0.59, 23: 0.54, 48: 0.57}.get(
        i, 0.08 + (i * 17 % 31) / 100
    )
    kw = 5 + i * 7 % 13 + wave
    return [
        round(39 + 46 * wear + 0.65 * kw + wave * 1.6, 1),
        round(0.5 + 7 * wear + 0.24 * wave, 2),
        round(kw, 1),
    ]
