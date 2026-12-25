"""Open Image Denoise from the Blender folder. A failure stops the run: a noisy map must never pass as a finished one."""
import ctypes as C, glob, os
import numpy as np
V = C.c_void_p; found = [q for q in glob.glob(os.path.expanduser('~/koreauni-gta/opt/blender/lib/*OpenImageDenoise.so*')) if 'device' not in q and 'core' not in q]
if not found: raise SystemExit('Open Image Denoise is missing from the Blender folder')
lib = C.CDLL(found[0], mode=C.RTLD_GLOBAL)
for name, res, args in (('oidnNewDevice', V, [C.c_int]), ('oidnCommitDevice', None, [V]), ('oidnNewFilter', V, [V, C.c_char_p]), ('oidnSetSharedFilterImage', None, [V, C.c_char_p, V, C.c_int] + [C.c_size_t] * 5), ('oidnSetFilterBool', None, [V, C.c_char_p, C.c_bool]), ('oidnCommitFilter', None, [V]), ('oidnExecuteFilter', None, [V]), ('oidnGetDeviceError', C.c_int, [V, C.POINTER(C.c_char_p)]), ('oidnSetDeviceInt', None, [V, C.c_char_p, C.c_int]), ('oidnReleaseFilter', None, [V])):
    f = getattr(lib, name); f.restype = res; f.argtypes = args
device = lib.oidnNewDevice(1); lib.oidnSetDeviceInt(device, b'numThreads', 8); lib.oidnCommitDevice(device)
def denoise(a):
    a = np.ascontiguousarray(np.nan_to_num(a), np.float32); o = np.zeros_like(a); h, w, _ = a.shape; f = lib.oidnNewFilter(device, b'RT')
    for n, x in ((b'color', a), (b'output', o)): lib.oidnSetSharedFilterImage(f, n, x.ctypes.data, 3, w, h, 0, 0, 0)
    lib.oidnSetFilterBool(f, b'hdr', True); lib.oidnCommitFilter(f); lib.oidnExecuteFilter(f); e = C.c_char_p(); code = lib.oidnGetDeviceError(device, C.byref(e)); lib.oidnReleaseFilter(f)
    if code: raise SystemExit(f'Open Image Denoise failed: {e.value.decode()}')
    return np.maximum(o, 0)
