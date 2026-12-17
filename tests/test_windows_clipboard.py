"""Exercise the file clipboard only on an empty, noninteractive window station."""
import base64
import ctypes
from ctypes import wintypes as w
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4

import windows_clipboard as clipboard


GIF = base64.b64decode(
    "R0lGODlhAgACAIEAACJEAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQADwAAACwAAAAA"
    "AgACAAAIBgABCAQQEAAh+QQBDwABACwAAAAAAgACAIFEiCIAAAAAAAAAAAAIBgABCAQQEAA7")


@unittest.skipUnless(sys.platform == "win32", "Windows clipboard")
class ClipboardTests(unittest.TestCase):
    def test_reject_still_before_opening(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(clipboard.user, "OpenClipboard") as opened:
            for name in ("still.png", "still.gif", "still.webp"):
                path = Path(folder) / name
                path.write_bytes(b"\x89PNG\r\n\x1a\n")
                with self.assertRaises(OSError):
                    clipboard.copy_animation(path)
            opened.assert_not_called()

    def test_native_file_and_original_bytes(self):
        # A fresh subprocess keeps all desktop and station changes out of the runner.
        child = subprocess.run([sys.executable, "-B", "-c",
                                "from tests.test_windows_clipboard import ClipboardTests; ClipboardTests().probe()"],
                               cwd=Path(__file__).resolve().parents[1], capture_output=True, text=True, timeout=20)
        if child.returncode == 77:
            self.skipTest(child.stdout.strip())
        self.assertEqual(child.returncode, 0, child.stderr)

    def probe(self):
        user = clipboard.user
        kernel = clipboard.kernel
        bind = clipboard._bind
        bind(user.GetProcessWindowStation, w.HANDLE)
        bind(user.GetUserObjectInformationW, w.BOOL, w.HANDLE, w.INT, w.LPVOID, w.DWORD, w.LPVOID)
        bind(user.CreateWindowStationW, w.HANDLE, w.LPCWSTR, w.DWORD, w.DWORD, w.LPVOID)
        bind(user.SetProcessWindowStation, w.BOOL, w.HANDLE)
        bind(user.CreateDesktopW, w.HANDLE, w.LPCWSTR, w.LPCWSTR, w.LPVOID, w.DWORD, w.DWORD, w.LPVOID)
        bind(user.SetThreadDesktop, w.BOOL, w.HANDLE)
        bind(user.GetClipboardData, w.HANDLE, w.UINT)
        bind(kernel.GlobalSize, ctypes.c_size_t, w.HGLOBAL)
        query = ctypes.WinDLL("shell32").DragQueryFileW
        query.argtypes = w.HANDLE, w.UINT, w.LPWSTR, w.UINT
        query.restype = w.UINT

        def visible():
            flags = (w.DWORD * 3)()  # USEROBJECTFLAGS
            user.GetUserObjectInformationW(user.GetProcessWindowStation(), 1, flags, ctypes.sizeof(flags), None)
            return bool(flags[2] & 1)  # WSF_VISIBLE

        try:
            if not visible():
                print("No interactive station to isolate from")
                sys.exit(77)
            # NULL gives ordinary users their logon's noninteractive station.
            user.SetProcessWindowStation(user.CreateWindowStationW(None, 0, 0x37f, None))
            user.SetThreadDesktop(user.CreateDesktopW("Reactions" + uuid4().hex, None, None, 0, 0x1ff, None))
        except OSError as error:
            print("No isolated clipboard:", error)
            sys.exit(77)

        empty = user.EmptyClipboard

        def guarded_empty():
            # Check under the actual clipboard lock before permitting any write.
            self.assertFalse(visible(), "Refusing to alter the interactive clipboard")
            self.assertEqual(user.CountClipboardFormats(), 0, "Refusing to overwrite existing data")
            empty()

        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "dance 🐹.gif"
            path.write_bytes(GIF)
            with patch.object(user, "EmptyClipboard", guarded_empty):
                clipboard.copy_animation(path)
            self.assertFalse(visible())
            user.OpenClipboard(None)
            try:
                drop = user.GetClipboardData(15)
                self.assertEqual(query(drop, 0xffffffff, None, 0), 1)
                buffer = ctypes.create_unicode_buffer(32768)
                query(drop, 0, buffer, len(buffer))
                self.assertEqual(buffer.value, str(path))
                self.assertEqual(Path(buffer.value).read_bytes(), GIF)
                self.assertTrue(user.IsClipboardFormatAvailable(
                    user.RegisterClipboardFormatW("ExcludeClipboardContentFromMonitorProcessing")))
                for name in ("image/gif", "GIF"):
                    block = user.GetClipboardData(user.RegisterClipboardFormatW(name))
                    self.assertGreaterEqual(kernel.GlobalSize(block), len(GIF))
                    address = kernel.GlobalLock(block)
                    try:
                        self.assertEqual(ctypes.string_at(address, len(GIF)), GIF)
                    finally:
                        kernel.GlobalUnlock(block)
                for unwanted in (1, 2, 8, 13, user.RegisterClipboardFormatW("PNG")):
                    self.assertFalse(user.IsClipboardFormatAvailable(unwanted))
                # Clear only the synthetic payload we just verified under this lock.
                empty()
            finally:
                user.CloseClipboard()
