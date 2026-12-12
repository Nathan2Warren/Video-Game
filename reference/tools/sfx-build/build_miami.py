"""Rebuild Miami's district loops (#1516) from the project's CC0 effects and three CC0 field recordings.
Run with numpy and ffmpeg, passing a directory for the Freesound downloads. Sources and licences in CREDITS.md.
"""
from pathlib import Path
import subprocess
import sys
from urllib.request import urlretrieve

import numpy as np

ROOT = Path(__file__).resolve().parents[3] / 'assets/audio/sfx/ambience'
RAW = Path(sys.argv[1])
RAW.mkdir(parents=True, exist_ok=True)
SR = 48000
N = 600 * 1024  # 12.8 s, integral frames for both AAC and 20 ms Opus
FADE = SR
T = np.arange(N) / SR
FF = ['ffmpeg', '-loglevel', 'error', '-y']
PCM = ['-ac', '1', '-ar', str(SR), '-f', 'f32le']


def level(x, rms=1):
    return x * (rms / np.sqrt(np.mean(x * x)))


def take(name, start=0, filters='highpass=f=55'):
    if name[0].isdigit():
        path = RAW / (name + '.mp3')
        if not path.exists():
            urlretrieve(f'https://cdn.freesound.org/previews/{name[:3]}/{name}-hq.mp3', path)
    else:
        path = ROOT / (name + '.ogg')
    samples = subprocess.check_output(FF + ['-i', str(path), '-af', filters, *PCM, '-'])
    x = np.frombuffer(samples, dtype='<f4').astype(float)
    a = int(start * SR)
    body = x[a:a + N].copy()
    tail = x[a + N:a + N + FADE]
    phase = np.linspace(0, np.pi / 2, FADE)
    body[:FADE] = body[:FADE] * np.sin(phase) + tail * np.cos(phase)
    return level(body)


def write(name, mix, rms):
    x = level(mix, rms)
    samples = (0.93 * np.tanh(x / 0.93)).astype('<f4').tobytes()
    for ext, codec in [('ogg', 'libopus'), ('m4a', 'aac')]:
        dest = ROOT / f'miami-{name}.{ext}'
        subprocess.run(FF + PCM + ['-i', '-', '-c:a', codec, '-b:a', '56k', str(dest)], input=samples, check=True)


# Atlantic breakers, then a more distant wash and wind in the bay. Mast slaps stand out over sheltered water.
water = take('tidal-lap', 2)
wind = take('pine-wind')
rigging = take('179899_266678', 1, 'highpass=f=180')
write('beach', water + 0.2 * wind, 0.145)
write('bay', 0.55 * np.roll(water, SR * 4) + wind, 0.105)
write('marina', 0.7 * water + 0.45 * wind + rigging, 0.12)
write('islands', take('marsh-day', 1) + 0.45 * wind, 0.095)
write('islands-night', take('night-woods') + 0.35 * wind, 0.07)

# Slow compressor beating behind traffic. Keep the plant running after rush hour.
traffic = take('neighborhood', 1)
plant = level(sum(amp * np.sin(2 * np.pi * round(freq * N / SR) * T * SR / N)
                  for amp, freq in [(0.45, 60), (1, 120), (0.38, 120.7), (0.18, 240)]))
write('towers', traffic + 0.25 * plant, 0.14)
write('towers-night', 0.48 * traffic + 0.25 * plant, 0.074)

# Layer unrelated stretches of the crowd at a distance. The bright layer is glasses and cutlery.
voices = [take('474740_3902754', t, 'highpass=f=160,lowpass=f=1600') for t in [0, 14, 28, 42]]
clinks = take('798017_2179561', 8, 'highpass=f=3000')
# A distant car stereo passes in the middle of the loop, with no sampled music.
phase = T % 0.5
stereo = np.sin(2 * np.pi * 65 * phase) * np.exp(-phase * 13) * np.exp(-((T - 6.5) / 1.7) ** 2)
write('drive', traffic + 0.65 * level(sum(voices[:3])) + 0.2 * clinks + 0.10 * level(stereo), 0.13)
write('drive-night', 0.48 * traffic + level(sum(voices)) + 0.1 * np.roll(clinks, SR * 5), 0.145)
