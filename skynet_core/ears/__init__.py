"""Skynet's ears: what the computer plays and what the microphone hears, turned into words while it is being said.

capture.py      sound in: the speakers (WASAPI loopback, any program) and the microphone, 16 kHz mono
recognizers.py  sound to words: Google live, Groq by phrase, or Whisper on this computer
engine.py       one listener for three jobs: subtitles over any program, recording a call, dictation into any window
media.py        a finished recording, video file or link to words
notes.py        words to a short summary, translation of a phrase
library.py      the saved recordings, <data>/records
routes.py       /ears/... for the window

The pipeline is ours; the speech models are ready-made ones. Sound is never written to disk, only the words are."""
