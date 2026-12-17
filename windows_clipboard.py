"""Copy a launcher-approved animation as a Windows file, without decoding it."""

import ctypes
from ctypes import wintypes as w
from pathlib import Path
import struct
import sys
import time


def _check(result, function, arguments):
    if not result:
        raise ctypes.WinError(ctypes.get_last_error())
    return result


if sys.platform == "win32":
    user = ctypes.WinDLL("user32", use_last_error=True)
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)

    def _bind(fn, result, *args):
        fn.argtypes, fn.restype, fn.errcheck = args, result, _check

    _bind(user.CreateWindowExW, w.HWND, w.DWORD, w.LPCWSTR, w.LPCWSTR, w.DWORD,
          w.INT, w.INT, w.INT, w.INT, w.HWND, w.HMENU, w.HINSTANCE, w.LPVOID)
    _bind(user.DestroyWindow, w.BOOL, w.HWND)
    _bind(user.OpenClipboard, w.BOOL, w.HWND)
    _bind(user.CloseClipboard, w.BOOL)
    _bind(user.EmptyClipboard, w.BOOL)
    _bind(user.RegisterClipboardFormatW, w.UINT, w.LPCWSTR)
    _bind(user.SetClipboardData, w.HANDLE, w.UINT, w.HANDLE)
    _bind(kernel.GlobalAlloc, w.HGLOBAL, w.UINT, ctypes.c_size_t)
    _bind(kernel.GlobalLock, w.LPVOID, w.HGLOBAL)
    kernel.GlobalUnlock.argtypes = kernel.GlobalFree.argtypes = [w.HGLOBAL]
    kernel.GlobalFree.restype = w.HGLOBAL


def _put(format_id, data):
    block = kernel.GlobalAlloc(0x0042, len(data))  # GMEM_MOVEABLE | GMEM_ZEROINIT
    try:
        address = kernel.GlobalLock(block)
        try:
            ctypes.memmove(address, data, len(data))
        finally:
            kernel.GlobalUnlock(block)
        user.SetClipboardData(format_id, block)
    except BaseException:
        kernel.GlobalFree(block)
        raise
    # Once SetClipboardData succeeds, Windows owns the block.


def copy_animation(path: Path):
    """Publish the existing file and its original bytes, or raise OSError."""
    if sys.platform != "win32":
        raise OSError("The native clipboard requires Windows")
    suffix = path.suffix.lower()
    if not path.is_absolute() or suffix not in (".gif", ".webp"):
        raise OSError("Expected a local animation")
    data = path.read_bytes()
    is_gif = data.startswith((b"GIF87a", b"GIF89a"))
    is_webp = data.startswith(b"RIFF") and data[8:12] == b"WEBP"
    if (suffix == ".gif" and not is_gif) or (suffix == ".webp" and not is_webp):
        raise OSError("Unexpected animation format")

    # CF_HDROP contains DROPFILES followed by a double-NUL-terminated path list.
    drop = struct.pack("<IiiII", 20, 0, 0, 0, 1) + (str(path) + "\0\0").encode("utf-16le")
    register = user.RegisterClipboardFormatW
    formats = [
        # Windows recognizes this format as an opt-out from history and cloud sync.
        (register("ExcludeClipboardContentFromMonitorProcessing"), b"\0" * 4),
        (register("Preferred DropEffect"), struct.pack("<I", 1)),  # DROPEFFECT_COPY
        (15, drop),  # CF_HDROP
        (register("image/" + suffix[1:]), data),
    ]
    if suffix == ".gif":
        formats.append((register("GIF"), data))

    # EmptyClipboard needs a real owner. HWND_MESSAGE keeps this window invisible.
    owner = user.CreateWindowExW(0, "STATIC", None, 0, 0, 0, 0, 0, -3, None, None, None)
    try:
        for attempt in range(5):
            try:
                user.OpenClipboard(owner)
                break
            except OSError:
                if attempt == 4:
                    raise
                time.sleep(.015)
        try:
            user.EmptyClipboard()
            for format_id, payload in formats:
                _put(format_id, payload)
        finally:
            user.CloseClipboard()
    finally:
        user.DestroyWindow(owner)
