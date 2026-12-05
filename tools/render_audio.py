"""Regenerate the six dog cues and copy the BFV normal kill WAV to the other four styles."""
import argparse
import hashlib
from pathlib import Path
import numpy as np
import soundfile as sf

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("inputs", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
rate = 44100
levels = [1, 5, 10, 15, 20, 25]
rng = np.random.default_rng(6439)


def axis(seconds):
    return np.arange(round(seconds * rate)) / rate


def fade(x, attack=.002, release=.016):
    t = np.arange(len(x)) / rate
    return x * np.clip(t / attack, 0, 1) * np.clip((t[-1] - t) / release, 0, 1)


def recording(name, speed=1, cap=.4, skip=0):
    x, sr = sf.read(args.inputs / name, always_2d=True)
    x = x[int(sr * skip):].mean(axis=1)
    start = max(0, np.flatnonzero(np.abs(x) > np.max(np.abs(x)) * .025)[0] - int(.002 * sr))
    x = x[start:]
    p = np.arange(0, min(len(x)-1, cap * sr * speed), speed * sr / rate)
    y = np.interp(p, np.arange(len(x)), x)
    return fade(y / max(np.abs(y)))


def held_jiao():
    voice = recording("jiao.wav", cap=.46)
    # Move slowly through the voiced vowel, preserving the attack and final diphthong.
    seconds = 2.02
    size, hop = round(.044*rate), round(.011*rate)
    fade_window = np.hanning(size)
    output = np.zeros(round(seconds*rate))
    weights = np.zeros_like(output)
    for start in range(0, len(output)-size+1, hop):
        when = start/rate
        pos = np.interp(when, [0,.073,1.62,seconds], [0,.073,.257,(len(voice)-size)/rate])
        index = min(round(pos*rate),len(voice)-size)
        if start:
            # Align adjacent grains at matching vocal phases to keep a single continuous vowel.
            left = max(0,index-round(.004*rate))
            right = min(index+round(.004*rate),len(voice)-size)
            overlap = size-hop
            ref = output[start:start+overlap]/np.maximum(weights[start:start+overlap],1e-8)
            candidates = voice[left:right+overlap]
            energy = np.convolve(candidates**2,np.ones(overlap),mode="valid")
            score = np.correlate(candidates,ref,"valid")/np.sqrt(energy+1e-8)
            index = left + int(np.argmax(score))
        output[start:start+size] += voice[index:index+size]*fade_window
        weights[start:start+size] += fade_window
    output /= np.maximum(weights,1e-6)
    t = np.arange(len(output))/rate
    # A small pitch bend near the end reinforces the fall already in the recording.
    speed = 1 - .105*np.clip((t-1.36)/.48,0,1)
    phase = np.cumsum(speed)-speed[0]
    tail = np.interp(phase,np.arange(len(output)),output)
    return fade(tail,release=.14)


def dog(i):
    speed = [1, 1.15, 1.32, 1.52, 1.75, 2.0][i]
    da = recording("da.wav",speed,.24)
    gou = recording("gou.wav",speed,.20)
    gap = .035 / speed
    gou_at = len(da)/rate + gap
    notes = [(0,.95,da),(gou_at,1,gou)]
    if i == 5:
        at = gou_at+len(gou)/rate+gap
        notes.extend([(at,.93,da), (at+gou_at,1,gou)])
        notes.append((2*at,1.05,held_jiao()))
    return notes


bfv = (Path(__file__).resolve().parents[1]/"styles/fate-gray/01.wav").read_bytes()
if hashlib.sha256(bfv).hexdigest()!="c34a39340803fe8a491d635dfafae10bb31a0abf15a56337296fa84154dd6314":
    raise ValueError("BFV source WAV differs from the credited recording")
for key in ["00-ds-girl","fate-gray","rimuru-slime","frieren"]:
    folder=args.output/key
    folder.mkdir(parents=True,exist_ok=True)
    for level in levels:
        (folder/f"{level:02}.wav").write_bytes(bfv)
for name, composer in [("big-dog",dog)]:
    dest = args.output / name
    dest.mkdir(parents=True,exist_ok=True)
    for i, level in enumerate(levels):
        notes = composer(i)
        result = np.zeros(max(round(at*rate)+len(w) for at,_,w in notes))
        for at, gain, wave in notes:
            start = round(at*rate)
            result[start:start+len(wave)] += gain*wave
        ceiling = 10**(-2.5/20)
        target = 10**((-23.7+.4*i)/20)
        lo, hi = 0, 12
        for _ in range(45):
            mid = (lo+hi)/2
            y = ceiling*np.tanh(result*mid/ceiling)
            if np.sqrt(np.sum(y[:rate//4]**2)/(rate//4)) < target:
                lo = mid
            else:
                hi = mid
        sf.write(dest / f"{level:02}.wav",y,rate,subtype="PCM_16")

