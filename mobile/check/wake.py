"""How well the phone hears its phrase: the same steps as WakeEar.kt and WakePhrase.kt, on synthetic Ukrainian voices.

    pip install sherpa-onnx==1.12.34 onnxruntime scipy
    python mobile/check/wake.py <folder with the unpacked archives>

The archives are from github.com/k2-fsa/sherpa-onnx/releases: asr-models/sherpa-onnx-nemo-fast-conformer-ctc-be-de-en-es-fr-hr-it-pl-ru-uk-20k-int8,
tts-models/vits-piper-uk_UA-ukrainian_tts-medium and vits-piper-uk_UA-lada-x_low. Synthetic voices are not people: the numbers compare
settings with each other and do not promise the same in a real room."""

import json
import sys
from difflib import SequenceMatcher
from pathlib import Path

import numpy as np
import onnxruntime as ort
import sherpa_onnx as so
from scipy.signal import butter, fftconvolve, lfilter, resample_poly

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from skynet_core.ears.phrases import bare  # noqa: E402

HERE, R = Path(sys.argv[1]), 16_000
rng = np.random.default_rng(1)
PHRASES = ["Скайнет, прокидайся", "Привіт, Скайнет", "Доброго ранку, друже"]
OTHER = ["Прокидайся, вже ранок, пора до школи", "Він завжди прокидається о сьомій", "Скільки коштує інтернет на місяць", "Скажи, де тут кабінет директора",
         "Я купив сканер і нову клавіатуру", "Привіт, як справи, що робиш сьогодні", "Гей, почекай мене біля входу", "Доброго ранку, шановні слухачі",
         "Добрий ранок усім, хто нас дивиться", "Скайп більше не працює", "Скинь мені фото, будь ласка", "Цей інтернет постійно пропадає", "Привіт, це знову я",
         "Дай мені хвилинку, я скоро", "Сьогодні ввечері буде дощ, візьми парасольку", "Команда готується до фінального матчу", "Прокидайся",
         "Скайнет хороша програма для компʼютера", "Друже, доброго здоровʼя тобі", "Не прокидайся так рано у вихідний"]


class Letters:
    """Three voices that read letters, not phonemes, so sherpa-onnx cannot run them."""

    def __init__(self):
        d = HERE / "vits-piper-uk_UA-ukrainian_tts-medium/uk_UA-ukrainian_tts-medium.onnx"
        self.about, self.net = json.loads(Path(f"{d}.json").read_text()), ort.InferenceSession(str(d), providers=["CPUExecutionProvider"])

    def __call__(self, text, sid, speed):
        m = self.about["phoneme_id_map"]
        ids = [*m["^"], *m["_"], *(i for c in text.lower() if c in m for i in m[c] + m["_"]), *m["$"]]
        x = self.net.run(None, {"input": np.array([ids], np.int64), "input_lengths": np.array([len(ids)], np.int64),
                                "scales": np.array([.667, 1 / speed, .8], np.float32), "sid": np.array([sid], np.int64)})[0]
        return x.squeeze().astype(np.float32), self.about["audio"]["sample_rate"]


class Lada:
    def __init__(self):
        d = HERE / "vits-piper-uk_UA-lada-x_low"
        self.net = so.OfflineTts(so.OfflineTtsConfig(model=so.OfflineTtsModelConfig(vits=so.OfflineTtsVitsModelConfig(
            model=str(d / "uk_UA-lada-x_low.onnx"), tokens=str(d / "tokens.txt"), data_dir=str(d / "espeak-ng-data")))))

    def __call__(self, text, sid, speed):
        a = self.net.generate(text, sid=0, speed=speed)
        return np.array(a.samples, np.float32), a.sample_rate


letters, lada = Letters(), Lada()
VOICES = [(letters, 0), (letters, 1), (letters, 2), (lada, 0)]


def say(text, voice, speed=1.0):
    net, sid = VOICES[voice]
    x, rate = net(text, sid, speed)
    return x if rate == R else resample_poly(x, R, rate).astype(np.float32)


def spoil(x, how):
    x = np.concatenate([np.zeros(int(.8 * R)), x, np.zeros(int(4 * R))]).astype(np.float32)
    x /= np.abs(x).max() + 1e-6
    if how == "far":  # the other end of a room: an echo, and quiet
        h = rng.standard_normal(int(.35 * R)) * np.exp(-np.arange(int(.35 * R)) / (.07 * R))
        h[0] = 6
        x = fftconvolve(x, h)[:len(x)]
        x = x / np.abs(x).max() * .12 + rng.standard_normal(len(x)) * .002
    elif how == "noise":  # a fan or a street, about 10 dB
        n = np.cumsum(rng.standard_normal(len(x)))
        n -= np.convolve(n, np.ones(400) / 400, "same")
        x = x * .4
        x += n / n.std() * np.sqrt((x[np.abs(x) > .01] ** 2).mean()) * .32
    elif how == "talk":  # a TV beside
        n = np.resize(say("Сьогодні в ефірі новини економіки, погоди та спорту, залишайтеся з нами цього вечора", 1), len(x))
        x = x * .5 + n / np.abs(n).max() * .13
    else:
        x = x * .5
    return x.astype(np.float32)


D = HERE / "sherpa-onnx-nemo-fast-conformer-ctc-be-de-en-es-fr-hr-it-pl-ru-uk-20k-int8"
asr = so.OfflineRecognizer.from_nemo_ctc(model=str(D / "model.int8.onnx"), tokens=str(D / "tokens.txt"), num_threads=2)


def read(x):
    s = asr.create_stream()
    s.accept_waveform(R, x * min(12, .6 / max(1e-3, float(np.abs(x).max()))))
    asr.decode_stream(s)
    return s.result.text


def pieces(x):
    """WakeEar.Pieces: what was said between two pauses, read also at a short pause; of a long speech a window goes by."""
    x, told = lfilter(*butter(2, 120 / (R / 2), "high"), x).astype(np.float32), False
    c = so.VadModelConfig()
    c.silero_vad.model = str(ROOT / "mobile/app/app/src/main/assets/silero_vad.onnx")
    c.silero_vad.threshold, c.silero_vad.min_silence_duration, c.silero_vad.min_speech_duration, c.sample_rate = .35, .1, .1, R
    vad, before, now, quiet, top = so.VoiceActivityDetector(c, buffer_size_in_seconds=30), [], [], 0.0, .05
    for i in range(0, len(x) - 1599, 1600):
        p = x[i:i + 1600]
        top = max(float(np.abs(p).max()), top * .97)
        vad.accept_waveform(p * min(8, max(1, .4 / max(top, .02))))
        while not vad.empty():
            vad.pop()
        voice = vad.is_speech_detected()
        quiet = 0.0 if voice else quiet + .1
        if not now and voice:
            now = list(before)
        if now or voice:
            now.append(p)
        before = [*before, p][-8:]
        told = told and not voice
        if now and (quiet >= .5 or len(now) >= 30):
            yield np.concatenate(now)
            now = [] if quiet >= .5 else now[-24:]
        elif now and quiet >= .25 and not told:
            told = True
            yield np.concatenate(now)


def like(a, b):
    return SequenceMatcher(None, a, b, autojunk=False).ratio()


def cut(part, words):
    if len(words) == 1:
        return like(part, words[0])
    near = int(len(part) * len(words[0]) / sum(map(len, words)))
    return max((min(like(part[:c], words[0]), cut(part[c:], words[1:])) for c in range(max(1, near - 3), min(len(part) - 1, near + 4) + 1)), default=0.0)


def there(said, phrase):
    want, have = bare(phrase), bare(said)
    whole, text, ends = "".join(want), "".join(have), [0]
    for w in have:
        ends.append(ends[-1] + len(w))
    weakest = .5 if len(whole) >= 15 else .56
    return any(.5 * len(whole) <= j - i <= 1.45 * len(whole) and like(text[i:j], whole) >= .65 and cut(text[i:j], want) >= weakest
               for a, i in enumerate(ends) for j in ends[a + 1:])


if __name__ == "__main__":
    for phrase in PHRASES:
        got = {how: sum(any(there(read(p), phrase) for p in pieces(spoil(say(phrase, v, speed), how))) for v in range(4) for speed in (.85, 1, 1.2))
               for how in ("near", "noise", "far", "talk")}
        print(phrase, "heard of 12:", got)
    heard = [read(p) for text in OTHER for v in range(4) for how in ("near", "noise") for p in pieces(spoil(say(text, v), how))]
    for phrase in PHRASES:
        print(phrase, "woke wrongly:", [t for t in heard if there(t, phrase)], "of", len(heard))
