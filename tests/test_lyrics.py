from skynet_core import desktop_media as media


def test_queries_understand_browser_titles():
    queries = media._queries("Kalush Orchestra - Stefania (Official Video)", "KalushVEVO")
    assert queries[0] == {"track_name": "Stefania", "artist_name": "Kalush Orchestra"}
    assert media._queries("Без бою (Official Audio)", "Океан Ельзи - Topic")[0] == {"track_name": "Без бою", "artist_name": "Океан Ельзи"}


def test_best_picks_length_and_keeps_word_times():
    words = "lines:\n- text: a b\n  start_ms: 1000\n  words:\n  - text: 'a '\n    start_ms: 1000\n  - text: b\n    start_ms: 1500\n"
    found = [
        {"duration": 300, "syncedLyrics": "[00:09.00] long"},
        {"duration": 180, "syncedLyrics": "[00:01.00] a b\n[00:05.00] c", "hasWordSync": True, "lyricsfile": words},
    ]
    assert media._best(found, 181) == [[1.0, "a b", [[1.0, "a"], [1.5, "b"]]], [5.0, "c"]]
    assert media._best([{"plainLyrics": "x"}], 0) == []
