from skynet.tools import windows


def test_helper_windows_are_never_among_the_windows_to_minimize():
    for title in ("Skynet island", "Skynet pet", "Skynet snow", "Skynet quick"):
        assert windows.is_junk(title, "skynet.exe")
    assert not windows.is_junk("Скайнет", "skynet.exe")
