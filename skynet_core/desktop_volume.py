"""Reads and sets the Windows master volume (Core Audio), so a mode can put it back the way it was."""

from __future__ import annotations

from ctypes import POINTER, c_float, c_void_p
from ctypes.wintypes import BOOL, DWORD, UINT

import comtypes
from comtypes import CLSCTX_ALL, COMMETHOD, GUID, HRESULT, IUnknown


class _Endpoint(IUnknown):
    _iid_ = GUID("{5CDF2C82-841E-4546-9722-0CF74078229A}")
    # порядок методів задає Windows: пропускати не можна, навіть непотрібні
    _methods_ = [
        COMMETHOD([], HRESULT, name, *[(["in"], c_void_p, "a")] * count)
        for name, count in (("RegisterControlChangeNotify", 1), ("UnregisterControlChangeNotify", 1), ("GetChannelCount", 1))
    ] + [
        COMMETHOD([], HRESULT, "SetMasterVolumeLevel", (["in"], c_float, "level"), (["in"], POINTER(GUID), "ctx")),
        COMMETHOD([], HRESULT, "SetMasterVolumeLevelScalar", (["in"], c_float, "level"), (["in"], POINTER(GUID), "ctx")),
        COMMETHOD([], HRESULT, "GetMasterVolumeLevel", (["out"], POINTER(c_float), "level")),
        COMMETHOD([], HRESULT, "GetMasterVolumeLevelScalar", (["out"], POINTER(c_float), "level")),
        COMMETHOD([], HRESULT, "SetChannelVolumeLevel", (["in"], UINT, "n"), (["in"], c_float, "level"), (["in"], POINTER(GUID), "ctx")),
        COMMETHOD([], HRESULT, "SetChannelVolumeLevelScalar", (["in"], UINT, "n"), (["in"], c_float, "level"), (["in"], POINTER(GUID), "ctx")),
        COMMETHOD([], HRESULT, "GetChannelVolumeLevel", (["in"], UINT, "n"), (["out"], POINTER(c_float), "level")),
        COMMETHOD([], HRESULT, "GetChannelVolumeLevelScalar", (["in"], UINT, "n"), (["out"], POINTER(c_float), "level")),
        COMMETHOD([], HRESULT, "SetMute", (["in"], BOOL, "mute"), (["in"], POINTER(GUID), "ctx")),
    ]


class _Device(IUnknown):
    _iid_ = GUID("{D666063F-1587-4E43-81F1-B948E807363F}")
    _methods_ = [
        COMMETHOD([], HRESULT, "Activate", (["in"], POINTER(GUID), "iid"), (["in"], DWORD, "ctx"), (["in"], c_void_p, "params"), (["out"], POINTER(POINTER(IUnknown)), "out")),
    ]


class _Enumerator(IUnknown):
    _iid_ = GUID("{A95664D2-9614-4F35-A746-DE8DB63617E6}")
    _methods_ = [
        COMMETHOD([], HRESULT, "EnumAudioEndpoints", (["in"], DWORD, "flow"), (["in"], DWORD, "mask"), (["in"], c_void_p, "out")),
        COMMETHOD([], HRESULT, "GetDefaultAudioEndpoint", (["in"], DWORD, "flow"), (["in"], DWORD, "role"), (["out"], POINTER(POINTER(_Device)), "device")),
    ]


def set_volume(level: int) -> int:
    """Sets the volume (0-100), unmutes, and returns what it was before."""
    comtypes.CoInitialize()
    try:
        enum = comtypes.CoCreateInstance(GUID("{BCDE0395-E52F-467C-8E3D-C4579291692E}"), _Enumerator, CLSCTX_ALL)
        device = enum.GetDefaultAudioEndpoint(0, 1)
        endpoint = device.Activate(_Endpoint._iid_, CLSCTX_ALL, None).QueryInterface(_Endpoint)
        before = round(endpoint.GetMasterVolumeLevelScalar() * 100)
        endpoint.SetMasterVolumeLevelScalar(level / 100, None)
        if level:
            endpoint.SetMute(False, None)
        del endpoint, device, enum  # звільнити до CoUninitialize
        return before
    finally:
        comtypes.CoUninitialize()
