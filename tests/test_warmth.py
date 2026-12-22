from skynet_core import warmth


def test_zero_is_the_normal_picture():
    red, green, blue = warmth.ramp(0)
    assert red == green == blue == [i * 257 for i in range(256)]


def test_warm_takes_away_blue_most():
    red, green, blue = warmth.ramp(100)
    assert red[255] > green[255] > blue[255] >= 30000 and warmth.ramp(500) == warmth.ramp(100)
