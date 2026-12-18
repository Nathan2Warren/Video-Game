"""Render individual shots, distant reports and reloads for the weapon pack.

python tools/audio/firearms.py /path/to/range-audio
Requires numpy, scipy, soundfile and ffmpeg with libopus and AAC. See CREDITS.md
for sources. Extract m1014.wav, saw.wav, sniper.wav and g18.wav at 48 kHz mono
with ffmpeg -i SOURCE -vn -ar 48000 -ac 1 NAME.wav. Times below are milliseconds.
Only the rendered mixes ship. Existing Opus inputs are the game's CC0 library.
"""
from functools import cache
from pathlib import Path
import subprocess
import sys

import numpy as np
import soundfile as sf
from scipy.signal import butter, fftconvolve, sosfilt

WEAPONS = Path(__file__).resolve().parents[2] / 'assets/audio/sfx/weapons'
DEST = WEAPONS / 'firearms'
DEST.mkdir(exist_ok=True)
RANGE = Path(sys.argv[1])


@cache
def read(name):
    path = RANGE / (name + '.wav') if name in ('m1014', 'saw', 'sniper', 'g18') else WEAPONS / (name + '.ogg')
    x, rate = sf.read(path)
    assert rate == 48000 and x.ndim == 1
    return x


def eq(x, hz, kind='low'):
    return sosfilt(butter(2, hz, kind, fs=48000, output='sos'), x)


def peak(x):
    return x / max(.0001, np.max(np.abs(x)))


def cut(name, start, duration, speed=1, hp=65):
    x = read(name)[start*48:(start+duration)*48]
    y = eq(np.interp(np.arange(0, len(x), speed), np.arange(len(x)), x), hp, 'high')
    y[:24] *= np.linspace(0, 1, 24)
    n = min(len(y)//4, 2400)
    y[-n:] *= np.linspace(1, 0, n)**2
    return peak(y)


def add(out, t, x, amount=1):
    dst = out[t*48:t*48+len(x)]
    dst += x[:len(dst)] * amount


def encode(name, x, level=.8):
    x[-1440:] *= np.linspace(1, 0, 1440)
    raw = (peak(x)*level).astype('<f4').tobytes()
    for ext, codec, rate, bitrate in [('ogg', 'libopus', 48000, '80k'), ('m4a', 'aac', 44100, '96k')]:
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', '48000', '-ac', '1',
                        '-i', '-', '-ar', str(rate), '-c:a', codec, '-b:a', bitrate,
                        str(DEST / (name + '.' + ext))], input=raw, check=True)


# Three separate rounds. On the automatic weapons use the last report of
# each burst so the next trigger pull is always controlled by the simulation.
SOURCES = {
    'glock': ('g18', [38200, 39271, 40270], 375),
    'belt': ('saw', [24488, 30598, 35612], 310),
    'twelve': ('m1014', [50969, 52225, 115237], 510),
    'short': ('m1014', [102987, 104882, 120996], 260),
    'crack': ('sniper', [29408, 30344, 31173], 174),
}


def shot(source, i, rate):
    if source in SOURCES:
        name, offsets, length = SOURCES[source]
        x = cut(name, offsets[i], length, rate, 90)
    else:
        name, first = source.split('/')
        x = cut(f'{name}-{int(first)+i}', 0, 1500, rate)
    # Align transients even where a source has a few ms of encoder padding.
    start = max(0, np.flatnonzero(abs(x) > .18)[0]-48)
    return x[start:]


# Recorded slides, latches, charging handles, magazine locks and shell handling.
parts = {
    'out': ('g18', 34165, 165), 'in': ('g18', 34975, 220),
    'slide': ('g18', 35799, 152), 'lock': ('g18', 36316, 253),
    'lift': ('sniper', 21545, 219), 'push': ('sniper', 21930, 198),
    'rattle': ('sniper', 22105, 640), 'clamp': ('saw', 22009, 145),
    'cover': ('saw', 22727, 252), 'shell': ('m1014', 115914, 210),
    'latch': ('reload-carbine-1', 1500, 222), 'rack': ('reload-carbine-1', 2110, 337),
    'mag': ('reload-carbine-2', 205, 422), 'snap': ('reload-sidearm-1', 802, 228),
    'hinge': ('reload-rifle-1', 130, 360), 'seat': ('reload-shotgun-2', 871, 243),
    'brass': ('reload-rifle-2', 1812, 390), 'belt': ('reload-rifle-2', 2630, 870),
}


def action(out, t, key, rate, weight):
    add(out, t, cut(*parts[key], rate, 260), weight)


def reload_mix(style, length, speed):
    # Timing fractions keep the final lock-up just ahead of the first legal shot.
    patterns = {
        'pistol': [(5,'out'), (47,'in'), (74,'slide'), (81,'snap')],
        'uzi': [(3,'out'), (41,'latch'), (49,'in'), (76,'rack')],
        'cylinder': [(3,'hinge'), (16,'brass'), (49,'rattle'), (83,'snap')],
        'tube': [(4,'latch'), (18,'seat'), (33,'shell'), (47,'seat'), (62,'shell'), (76,'seat'), (87,'lock')],
        'break': [(4,'hinge'), (15,'brass'), (41,'shell'), (57,'seat'), (83,'push')],
        'belt': [(3,'cover'), (14,'rattle'), (40,'mag'), (52,'belt'), (77,'clamp'), (86,'rack')],
        'box': [(5,'mag'), (49,'latch'), (58,'snap'), (77,'rack')],
        'rock': [(4,'lift'), (12,'out'), (49,'mag'), (61,'clamp'), (81,'lock')],
        'heavy': [(3,'hinge'), (13,'mag'), (48,'in'), (59,'latch'), (73,'lift'), (85,'push')],
        'clip': [(4,'lift'), (21,'brass'), (42,'rattle'), (68,'seat'), (83,'push')],
    }
    y = np.zeros(length*48)
    for i,(pct, key) in enumerate(patterns[style]):
        action(y, length*pct//100, key, speed*(1+.024*(i%3)), .82 if i==0 else 1)
    return y


# Voice, primary and secondary takes, their playback rates, secondary level,
# body crossover (Hz), warmth, decay (ms), action, reload sequence, length and speed.
VOICES = [
    ('m9','sidearm/3','short',1.02,1.27,.62,340,.24,340,'slide','pistol',1500,1.04),
    ('g18','glock','sidearm/1',1.0,1.10,.24,270,.18,255,'slide','pistol',1600,1.19),
    ('m1917','crack','carbine/6',.84,1.18,.57,420,.48,590,None,'cylinder',2500,.93),
    ('desert-eagle','short','shotgun-boom/1',1.04,1.37,.28,260,.65,730,'lock','pistol',2000,.78),
    ('mini-uzi','sidearm/1','belt',1.16,1.19,.58,500,.28,235,'snap','uzi',1800,1.09),
    ('smg','coax/1','sidearm/3',1.26,1.03,.70,380,.36,285,'out','uzi',1900,1.17),
    ('m1014','twelve','short',1.0,1.01,.23,230,.48,680,'shell','tube',2800,1.0),
    ('m1873','short','twelve',.83,1.12,.75,320,.74,590,None,'break',2100,.84),
    ('m249','belt','carbine/2',1.0,.91,.44,285,.36,380,'clamp','belt',4200,.9),
    ('ak47','carbine/6','crack',.88,.77,.85,350,.58,465,'push','rock',2500,.86),
    ('m4a1','carbine/6','coax/1',1.06,1.05,.57,440,.18,385,'latch','box',2000,1.09),
    ('scar-l','crack','carbine/4',.97,.92,.8,235,.51,450,'lift','box',2300,.91),
    ('g36','coax/3','short',1.08,1.21,.72,570,.22,335,'snap','box',2100,1.16),
    ('groza','belt','short',.91,1.32,.49,360,.75,355,'clamp','rock',2600,1.03),
    ('an94','carbine/3','belt',1.11,1.09,.68,320,.31,320,'lock','rock',2700,1.14),
    ('m14','rifle/2','carbine/6',1.08,.95,.52,275,.35,680,'push','rock',2400,.81),
    ('awp','rifle/1','shotgun-boom/2',.93,1.16,.26,240,.41,1250,None,'heavy',3400,.86),
    ('kar98k','short','rifle/1',.74,.83,.82,460,.39,1010,None,'clip',3100,.98),
    ('m24','rifle/2','carbine/6',1.0,.81,.82,310,.21,1110,None,'heavy',3000,1.04),
    ('m82b','shotgun-boom/1','rifle/1',.81,.76,.93,195,.81,1620,'cover','heavy',4500,.7),
]


def render(name, main, layer, rate, second, blend, hz, body, length, mechanism, style, ms, speed):
    for i in range(3):
        y = np.zeros(length*48)
        add(y, 0, shot(main, i, rate))
        add(y, 2+i, shot(layer, (i+1)%3, second), blend)
        # Reinforce the recorded pressure wave without pitching down the attack.
        y += body * peak(eq(y, hz))
        if mechanism:
            action(y, 38+i*4, mechanism, speed*1.28, .105 if length < 500 else .16)
        # Short outdoor reflections with separate, progressively darker arrivals.
        direct = y.copy()
        for delay, amount in [(36,.115),(79,.084),(139,.057),(216,.04)]:
            add(y, delay+i, eq(direct, 110000/delay), amount)
        # Diffuse return after the first reflections. Leave room for the
        # separate indoor tail and positional reverb in the game.
        rng = np.random.default_rng(hz+i)
        t = np.arange(len(y))/48000
        ir = rng.normal(size=t.shape) * np.exp(-t/(.037+length*.00015))
        ir[:1250] = 0
        echo = eq(fftconvolve(direct[:4800], ir)[:len(y)], 3600)
        y += .18 * peak(echo)
        y *= np.exp(-np.arange(len(y))/(length*21))
        y = np.tanh(1.55 * peak(y))
        encode(f'{name}-{i+1}', y)
        if i < 2:
            # Distant sound uses the same shot, with reduced high frequencies
            # and an extended diffuse tail. Spatial delay is applied by the game.
            rng = np.random.default_rng(length*10+i)
            t = np.arange(48*(length+620))/48000
            ir = rng.normal(size=t.shape) * np.exp(-t/(.085+length*.00014))
            ir[:720] = 0
            distant = eq(y, 2250)
            tail = fftconvolve(distant, ir)
            far = .42 * peak(eq(tail[:len(t)], 1250))
            add(far, 0, peak(distant))
            encode(f'{name}-far-{i+1}', far)
    encode(name+'-reload', reload_mix(style, ms, speed), .67)


for voice in VOICES:
    render(*voice)
for step, a, b in [('open','hinge','lift'), ('close','push','clamp')]:
    y = np.zeros(340*48)
    action(y, 0, a, 1.08, .75)
    action(y, 135, b, 1.0, 1)
    encode('bolt-'+step, y, .55)
