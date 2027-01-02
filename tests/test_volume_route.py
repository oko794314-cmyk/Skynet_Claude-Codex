from skynet_core import desktop_panels


def test_volume_body_is_a_body():
    router = desktop_panels.panels_router(lambda: None, lambda k, v: None)
    route = next(r for r in router.routes if r.path == "/system/volume" and "PUT" in r.methods)
    assert [p.name for p in route.dependant.body_params] == ["body"] and not route.dependant.query_params
