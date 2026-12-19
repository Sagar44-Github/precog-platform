"""Print this Windows machine's CPU, installed RAM in decimal GB, and OS."""
import ctypes
import platform
import winreg


class MEMORYSTATUSEX(ctypes.Structure):
    _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]


info = MEMORYSTATUSEX()
info.dwLength = ctypes.sizeof(info)
if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(info)):
    raise OSError("GlobalMemoryStatusEx failed")
with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as key:
    cpu = winreg.QueryValueEx(key, "ProcessorNameString")[0].strip()
print("CPU=" + cpu)
print("RAM_GB=" + repr(info.ullTotalPhys / 1_000_000_000))
print("OS=" + platform.platform())
print("Python=" + platform.python_version())
