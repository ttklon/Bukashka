# -*- coding: utf-8 -*-
"""
HotKeyPaster v4.1
Глобальные горячие клавиши для вставки текста, без залипания клавиатуры.
Работает под Windows 10/11. Только stdlib.
"""

import sys
import os
import ctypes
import ctypes.wintypes as wt
import threading
import json
import time
import tkinter as tk
from tkinter import ttk, messagebox
import winreg

if sys.platform != "win32":
    print("HotKeyPaster работает только под Windows.")
    sys.exit(1)

APP_NAME    = "HotKeyPaster"
APP_VERSION = "4.1"
APP_DIR     = os.path.dirname(os.path.abspath(sys.argv[0]))
CONFIG_PATH = os.path.join(APP_DIR, "config.json")
LOG_PATH    = os.path.join(APP_DIR, "hotkey.log")
APP_EXE     = os.path.abspath(sys.argv[0])
SILENT_MODE = "--silent" in sys.argv or "/silent" in sys.argv

# --- ЛОГИРОВАНИЕ --------------------------------------------------------------
_log_lock = threading.Lock()
def log(msg):
    try:
        ts = time.strftime("%Y-%m-%d %H:%M:%S")
        line = f"[{ts}] {msg}\n"
        with _log_lock:
            try:
                if os.path.exists(LOG_PATH) and os.path.getsize(LOG_PATH) > 512*1024:
                    bak = LOG_PATH + ".bak"
                    if os.path.exists(bak): os.remove(bak)
                    os.rename(LOG_PATH, bak)
            except Exception:
                pass
            with open(LOG_PATH, "a", encoding="utf-8") as f:
                f.write(line)
    except Exception:
        pass

# --- WinAPI -------------------------------------------------------------------
user32   = ctypes.WinDLL("user32",   use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
shell32  = ctypes.WinDLL("shell32",  use_last_error=True)

MOD_ALT=0x0001; MOD_CONTROL=0x0002; MOD_SHIFT=0x0004; MOD_WIN=0x0008
MOD_NOREPEAT=0x4000
WM_HOTKEY=0x0312; WM_QUIT=0x0012; WM_APP=0x8000
WM_TRAYICON=WM_APP+1
WM_COMMAND=0x0111; WM_RBUTTONUP=0x0205
WM_LBUTTONUP=0x0202; WM_LBUTTONDBLCLK=0x0203
WM_DESTROY=0x0002

INPUT_KEYBOARD=1
KEYEVENTF_KEYUP=0x0002; KEYEVENTF_UNICODE=0x0004

VK_CONTROL=0x11; VK_LCONTROL=0xA2; VK_RCONTROL=0xA3
VK_MENU=0x12;    VK_LMENU=0xA4;   VK_RMENU=0xA5
VK_SHIFT=0x10;   VK_LSHIFT=0xA0;  VK_RSHIFT=0xA1
VK_LWIN=0x5B;    VK_RWIN=0x5C
VK_V=0x56
CF_UNICODETEXT=13; GMEM_MOVEABLE=0x0002

VK_MAP = {
    **{c:0x41+i for i,c in enumerate("ABCDEFGHIJKLMNOPQRSTUVWXYZ")},
    **{str(d):0x30+d for d in range(10)},
    **{f"F{i}":0x6F+i for i in range(1,13)},
    'SPACE':0x20,'ENTER':0x0D,'TAB':0x09,'ESC':0x1B,'BACKSPACE':0x08,
    'INSERT':0x2D,'DELETE':0x2E,'HOME':0x24,'END':0x23,
    'PAGEUP':0x21,'PAGEDOWN':0x22,
    'LEFT':0x25,'UP':0x26,'RIGHT':0x27,'DOWN':0x28,
    **{f"NUMPAD{i}":0x60+i for i in range(10)},
}

ULONG_PTR = ctypes.c_size_t
class KEYBDINPUT(ctypes.Structure):
    _fields_ = [("wVk",wt.WORD),("wScan",wt.WORD),("dwFlags",wt.DWORD),
                ("time",wt.DWORD),("dwExtraInfo",ULONG_PTR)]
class MOUSEINPUT(ctypes.Structure):
    _fields_ = [("dx",wt.LONG),("dy",wt.LONG),("mouseData",wt.DWORD),
                ("dwFlags",wt.DWORD),("time",wt.DWORD),("dwExtraInfo",ULONG_PTR)]
class HARDWAREINPUT(ctypes.Structure):
    _fields_ = [("uMsg",wt.DWORD),("wParamL",wt.WORD),("wParamH",wt.WORD)]
class _INPUT_UNION(ctypes.Union):
    _fields_ = [("ki",KEYBDINPUT),("mi",MOUSEINPUT),("hi",HARDWAREINPUT)]
class INPUT(ctypes.Structure):
    _anonymous_=("u",); _fields_=[("type",wt.DWORD),("u",_INPUT_UNION)]

user32.SendInput.argtypes=[wt.UINT, ctypes.POINTER(INPUT), ctypes.c_int]
user32.SendInput.restype=wt.UINT
user32.GetAsyncKeyState.argtypes=[ctypes.c_int]
user32.GetAsyncKeyState.restype=ctypes.c_short
user32.RegisterHotKey.argtypes=[wt.HWND, ctypes.c_int, wt.UINT, wt.UINT]
user32.RegisterHotKey.restype=wt.BOOL
user32.UnregisterHotKey.argtypes=[wt.HWND, ctypes.c_int]
user32.UnregisterHotKey.restype=wt.BOOL
user32.OpenClipboard.argtypes=[wt.HWND]; user32.OpenClipboard.restype=wt.BOOL
user32.EmptyClipboard.restype=wt.BOOL
user32.SetClipboardData.argtypes=[wt.UINT, wt.HANDLE]
user32.SetClipboardData.restype=wt.HANDLE
user32.GetClipboardData.argtypes=[wt.UINT]
user32.GetClipboardData.restype=wt.HANDLE
user32.CloseClipboard.restype=wt.BOOL
kernel32.GlobalAlloc.argtypes=[wt.UINT, ctypes.c_size_t]
kernel32.GlobalAlloc.restype=wt.HANDLE
kernel32.GlobalLock.argtypes=[wt.HANDLE]; kernel32.GlobalLock.restype=ctypes.c_void_p
kernel32.GlobalUnlock.argtypes=[wt.HANDLE]; kernel32.GlobalUnlock.restype=wt.BOOL
kernel32.GlobalSize.argtypes=[wt.HANDLE]; kernel32.GlobalSize.restype=ctypes.c_size_t
kernel32.CreateMutexW.argtypes=[ctypes.c_void_p, wt.BOOL, wt.LPCWSTR]
kernel32.CreateMutexW.restype=wt.HANDLE
kernel32.GetLastError.restype=wt.DWORD

# --- SINGLE INSTANCE ----------------------------------------------------------
ERROR_ALREADY_EXISTS = 183
def ensure_single_instance():
    h = kernel32.CreateMutexW(None, True, "Global\\HotKeyPaster_v41_Mutex")
    if not h: return None
    if kernel32.GetLastError() == ERROR_ALREADY_EXISTS:
        log("Уже запущено — выход")
        return None
    return h

# --- КОНФИГ -------------------------------------------------------------------
DEFAULT_CONFIG = {
    "hotkeys": [
        {"id":1,"name":"Пустая таблица 3x3","combo":"Ctrl+Alt+Z",
         "text":"| колонка 1 | колонка 2 | колонка 3 |\n|-----------|-----------|-----------|\n|           |           |           |\n|           |           |           |\n|           |           |           |\n"}
    ],
    "autostart": True,
    "paste_delay_ms": 40,
    "restore_delay_ms": 120
}
def load_config():
    try:
        if os.path.exists(CONFIG_PATH):
            with open(CONFIG_PATH,"r",encoding="utf-8") as f:
                cfg = json.load(f)
                for k,v in DEFAULT_CONFIG.items(): cfg.setdefault(k,v)
                return cfg
    except Exception as e:
        log(f"Ошибка чтения конфига: {e}")
    return json.loads(json.dumps(DEFAULT_CONFIG))
def save_config(cfg):
    try:
        tmp = CONFIG_PATH+".tmp"
        with open(tmp,"w",encoding="utf-8") as f:
            json.dump(cfg,f,ensure_ascii=False,indent=2)
        os.replace(tmp, CONFIG_PATH)
    except Exception as e:
        log(f"Ошибка сохранения: {e}")

# --- АВТОЗАПУСК ---------------------------------------------------------------
def set_autostart(enable: bool):
    try:
        key = winreg.OpenKey(winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Run",
            0, winreg.KEY_SET_VALUE)
        if enable:
            cmd = f'"{APP_EXE}" --silent'
            winreg.SetValueEx(key, APP_NAME, 0, winreg.REG_SZ, cmd)
        else:
            try: winreg.DeleteValue(key, APP_NAME)
            except FileNotFoundError: pass
        winreg.CloseKey(key); return True
    except Exception as e:
        log(f"Автозапуск: {e}"); return False

def get_autostart():
    try:
        key = winreg.OpenKey(winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Run",
            0, winreg.KEY_READ)
        try:
            winreg.QueryValueEx(key, APP_NAME); winreg.CloseKey(key); return True
        except FileNotFoundError:
            winreg.CloseKey(key); return False
    except Exception:
        return False

# --- РАЗБОР КОМБИНАЦИИ --------------------------------------------------------
def parse_combo(combo: str):
    if not combo: return None, None
    parts = [p.strip().upper() for p in combo.split("+") if p.strip()]
    mods = 0; key = None
    for p in parts:
        if p in ("CTRL","CONTROL"): mods |= MOD_CONTROL
        elif p == "ALT":            mods |= MOD_ALT
        elif p == "SHIFT":          mods |= MOD_SHIFT
        elif p in ("WIN","SUPER"):  mods |= MOD_WIN
        else: key = p
    if key is None: return None, None
    vk = VK_MAP.get(key)
    if vk is None: return None, None
    return mods | MOD_NOREPEAT, vk

# --- ВСТАВКА ------------------------------------------------------------------
_paste_lock = threading.Lock()

def _key_input(vk, flags=0):
    inp = INPUT(); inp.type = INPUT_KEYBOARD
    inp.ki.wVk = vk; inp.ki.wScan = 0
    inp.ki.dwFlags = flags; inp.ki.time = 0; inp.ki.dwExtraInfo = 0
    return inp

def _unicode_input(char, up=False):
    inp = INPUT(); inp.type = INPUT_KEYBOARD
    inp.ki.wVk = 0; inp.ki.wScan = ord(char)
    inp.ki.dwFlags = KEYEVENTF_UNICODE | (KEYEVENTF_KEYUP if up else 0)
    inp.ki.time = 0; inp.ki.dwExtraInfo = 0
    return inp

def release_modifiers():
    """КЛЮЧЕВОЙ ФИКС: отпускаем все физически зажатые модификаторы."""
    to_release = [vk for vk in (
        VK_CONTROL,VK_LCONTROL,VK_RCONTROL,
        VK_MENU,VK_LMENU,VK_RMENU,
        VK_SHIFT,VK_LSHIFT,VK_RSHIFT,
        VK_LWIN,VK_RWIN
    ) if user32.GetAsyncKeyState(vk) & 0x8000]
    if not to_release: return
    n = len(to_release)
    arr = (INPUT*n)(*[_key_input(vk, KEYEVENTF_KEYUP) for vk in to_release])
    user32.SendInput(n, arr, ctypes.sizeof(INPUT))
    log(f"Отпущены модификаторы: {[hex(v) for v in to_release]}")

def send_ctrl_v():
    seq = (INPUT*4)(
        _key_input(VK_CONTROL),
        _key_input(VK_V),
        _key_input(VK_V, KEYEVENTF_KEYUP),
        _key_input(VK_CONTROL, KEYEVENTF_KEYUP),
    )
    user32.SendInput(4, seq, ctypes.sizeof(INPUT))

def set_clipboard(text: str, retries=5):
    encoded = text.encode("utf-16-le") + b"\x00\x00"
    for attempt in range(retries):
        if user32.OpenClipboard(None):
            try:
                user32.EmptyClipboard()
                h = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(encoded))
                if not h: return False
                ptr = kernel32.GlobalLock(h)
                ctypes.memmove(ptr, encoded, len(encoded))
                kernel32.GlobalUnlock(h)
                if not user32.SetClipboardData(CF_UNICODETEXT, h): return False
                return True
            finally:
                user32.CloseClipboard()
        time.sleep(0.02*(attempt+1))
    return False

def get_clipboard():
    for attempt in range(5):
        if user32.OpenClipboard(None):
            try:
                h = user32.GetClipboardData(CF_UNICODETEXT)
                if not h: return ""
                ptr = kernel32.GlobalLock(h); size = kernel32.GlobalSize(h)
                if not ptr or not size: return ""
                buf = (ctypes.c_char*size)()
                ctypes.memmove(buf, ptr, size)
                kernel32.GlobalUnlock(h)
                return bytes(buf).split(b"\x00\x00")[0].decode("utf-16-le","replace")
            finally:
                user32.CloseClipboard()
        time.sleep(0.02*(attempt+1))
    return ""

def paste_text(text: str, paste_delay=0.04, restore_delay=0.12):
    if not _paste_lock.acquire(blocking=False):
        return
    try:
        log(f"paste_text: {len(text)} символов")
        release_modifiers()
        time.sleep(0.02)
        old_clip = get_clipboard()
        if not set_clipboard(text):
            log("fallback: Unicode-ввод")
            _fallback_unicode_type(text); return
        time.sleep(paste_delay)
        send_ctrl_v()
        time.sleep(restore_delay)
        if old_clip: set_clipboard(old_clip)
    except Exception as e:
        log(f"paste_text ошибка: {e}")
    finally:
        _paste_lock.release()

def _fallback_unicode_type(text: str):
    inputs = []
    for ch in text:
        if ch == "\r": continue
        inputs.append(_unicode_input(ch, False))
        inputs.append(_unicode_input(ch, True))
    CHUNK = 50
    for i in range(0, len(inputs), CHUNK):
        chunk = inputs[i:i+CHUNK]
        arr = (INPUT*len(chunk))(*chunk)
        user32.SendInput(len(chunk), arr, ctypes.sizeof(INPUT))
        time.sleep(0.005)

# --- ТРЕЙ ---------------------------------------------------------------------
NIM_ADD=0; NIM_MODIFY=1; NIM_DELETE=2
NIF_MESSAGE=1; NIF_ICON=2; NIF_TIP=4
IDI_APPLICATION=32512

class NOTIFYICONDATA(ctypes.Structure):
    _fields_ = [
        ("cbSize",wt.DWORD),("hWnd",wt.HWND),("uID",wt.UINT),("uFlags",wt.UINT),
        ("uCallbackMessage",wt.UINT),("hIcon",wt.HICON),("szTip",wt.WCHAR*128),
        ("dwState",wt.DWORD),("dwStateMask",wt.DWORD),("szInfo",wt.WCHAR*256),
        ("uVersion",wt.DWORD),("szInfoTitle",wt.WCHAR*64),("dwInfoFlags",wt.DWORD),
    ]

# --- ФОНОВЫЙ WORKER -----------------------------------------------------------
CMD_SHOW=1001; CMD_QUIT=1002

class BackgroundWorker(threading.Thread):
    def __init__(self, get_config, on_show_ui):
        super().__init__(daemon=True, name="HKP-Worker")
        self._get_config = get_config
        self._on_show_ui = on_show_ui
        self._hwnd = 0
        self._ready = threading.Event()
        self._registered_ids = []

    def run(self):
        WNDPROC = ctypes.WINFUNCTYPE(wt.LPARAM, wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM)
        def wnd_proc(hwnd, msg, wp, lp):
            if msg == WM_HOTKEY:
                self._on_hotkey(int(wp)); return 0
            if msg == WM_TRAYICON:
                lo = lp & 0xFFFF
                if lo == WM_RBUTTONUP: self._show_tray_menu(hwnd)
                elif lo in (WM_LBUTTONDBLCLK, WM_LBUTTONUP): self._post_show()
                return 0
            if msg == WM_COMMAND:
                cmd = wp & 0xFFFF
                if cmd == CMD_SHOW: self._post_show()
                elif cmd == CMD_QUIT: user32.PostQuitMessage(0)
                return 0
            if msg == WM_DESTROY:
                user32.PostQuitMessage(0); return 0
            return user32.DefWindowProcW(hwnd, msg, wp, lp)
        self._wnd_proc = WNDPROC(wnd_proc)

        class WNDCLASSEXW(ctypes.Structure):
            _fields_ = [("cbSize",wt.UINT),("style",wt.UINT),("lpfnWndProc",WNDPROC),
                        ("cbClsExtra",ctypes.c_int),("cbWndExtra",ctypes.c_int),
                        ("hInstance",wt.HANDLE),("hIcon",wt.HANDLE),
                        ("hCursor",wt.HANDLE),("hbrBackground",wt.HANDLE),
                        ("lpszMenuName",wt.LPCWSTR),("lpszClassName",wt.LPCWSTR),
                        ("hIconSm",wt.HANDLE)]
        cls_name = "HKP_v41_HiddenWnd"
        wc = WNDCLASSEXW(); wc.cbSize = ctypes.sizeof(WNDCLASSEXW)
        wc.lpfnWndProc = self._wnd_proc
        wc.hInstance = kernel32.GetModuleHandleW(None)
        wc.lpszClassName = cls_name
        user32.RegisterClassExW(ctypes.byref(wc))
        self._hwnd = user32.CreateWindowExW(0, cls_name, "HKP", 0, 0,0,0,0, 0,0, wc.hInstance, None)
        if not self._hwnd:
            log(f"CreateWindow err={kernel32.GetLastError()}"); return

        self._install_tray()
        self._register_all()
        self._ready.set()

        msg = wt.MSG()
        while True:
            ret = user32.GetMessageW(ctypes.byref(msg), None, 0, 0)
            if ret == 0 or ret == -1: break
            user32.TranslateMessage(ctypes.byref(msg))
            user32.DispatchMessageW(ctypes.byref(msg))

        self._remove_tray(); self._unregister_all()

    def _on_hotkey(self, hk_id):
        cfg = self._get_config()
        for hk in cfg.get("hotkeys", []):
            if hk.get("id") == hk_id:
                text = hk.get("text","")
                pd = cfg.get("paste_delay_ms",40)/1000.0
                rd = cfg.get("restore_delay_ms",120)/1000.0
                threading.Thread(target=paste_text, args=(text,pd,rd), daemon=True).start()
                return

    def _register_all(self):
        for hk in self._get_config().get("hotkeys", []):
            self._register_one(hk)

    def _register_one(self, hk):
        mods, vk = parse_combo(hk.get("combo",""))
        if mods is None: return False
        if user32.RegisterHotKey(self._hwnd, hk.get("id",0), mods, vk):
            self._registered_ids.append(hk.get("id",0)); return True
        log(f"RegisterHotKey FAIL combo={hk.get('combo')} err={kernel32.GetLastError()}")
        return False

    def _unregister_all(self):
        for hk_id in self._registered_ids:
            user32.UnregisterHotKey(self._hwnd, hk_id)
        self._registered_ids = []

    def reload(self):
        self._unregister_all(); self._register_all()

    def _install_tray(self):
        icon = user32.LoadIconW(None, wt.LPCWSTR(IDI_APPLICATION))
        nid = NOTIFYICONDATA()
        nid.cbSize = ctypes.sizeof(NOTIFYICONDATA)
        nid.hWnd = self._hwnd; nid.uID = 1
        nid.uFlags = NIF_MESSAGE|NIF_ICON|NIF_TIP
        nid.uCallbackMessage = WM_TRAYICON; nid.hIcon = icon
        nid.szTip = f"{APP_NAME} v{APP_VERSION}"
        shell32.Shell_NotifyIconW(NIM_ADD, ctypes.byref(nid))
        self._nid = nid

    def _remove_tray(self):
        try: shell32.Shell_NotifyIconW(NIM_DELETE, ctypes.byref(self._nid))
        except Exception: pass

    def _show_tray_menu(self, hwnd):
        hmenu = user32.CreatePopupMenu()
        user32.AppendMenuW(hmenu, 0, CMD_SHOW, "Открыть настройки")
        user32.AppendMenuW(hmenu, 0x800, 0, None)
        user32.AppendMenuW(hmenu, 0, CMD_QUIT, "Выход")
        pt = wt.POINT(); user32.GetCursorPos(ctypes.byref(pt))
        user32.SetForegroundWindow(hwnd)
        user32.TrackPopupMenu(hmenu, 0, pt.x, pt.y, 0, hwnd, None)
        user32.DestroyMenu(hmenu)

    def _post_show(self):
        try: self._on_show_ui()
        except Exception as e: log(f"show ошибка: {e}")

    def stop(self):
        if self._hwnd:
            user32.PostMessageW(self._hwnd, WM_DESTROY, 0, 0)

# --- GUI ---------------------------------------------------------------------
class App:
    def __init__(self):
        self.config = load_config()
        self._worker = None
        self.root = tk.Tk()
        self.root.title(f"{APP_NAME} v{APP_VERSION}")
        self.root.geometry("760x520")
        self.root.minsize(640, 400)
        self.root.configure(bg="#1e1e1e")
        self.root.protocol("WM_DELETE_WINDOW", self._on_close)
        self._build_ui()
        self._start_worker()
        if SILENT_MODE:
            self.root.after(100, self._hide_to_tray)
        self.root.after(1500, self._tick)

    def _start_worker(self):
        def show_ui_from_worker():
            self.root.after(0, self._restore_window)
        self._worker = BackgroundWorker(lambda: self.config, show_ui_from_worker)
        self._worker.start()
        self._worker._ready.wait(timeout=3)

    def _restore_window(self):
        self.root.deiconify(); self.root.lift(); self.root.focus_force()
    def _hide_to_tray(self):
        self.root.withdraw()

    def _build_ui(self):
        FG="#ffffff"; BG="#1e1e1e"; BG2="#2d2d2d"
        BLUE="#0078d4"; GREEN="#4caf50"; RED="#c0392b"
        s = ttk.Style(); s.theme_use("clam")
        s.configure("TFrame", background=BG)
        s.configure("TLabel", background=BG, foreground=FG, font=("Segoe UI",10))
        s.configure("H.TLabel", background=BG, foreground=FG, font=("Segoe UI",14,"bold"))
        s.configure("Stat.TLabel", background=BG, foreground=GREEN, font=("Segoe UI",9))
        s.configure("TButton", background=BLUE, foreground=FG, font=("Segoe UI",10), borderwidth=0)
        s.map("TButton", background=[("active","#005fa3")])
        s.configure("Del.TButton", background=RED, foreground=FG, font=("Segoe UI",10), borderwidth=0)
        s.map("Del.TButton", background=[("active","#a93226")])
        s.configure("Treeview", background=BG2, foreground=FG, fieldbackground=BG2,
                    rowheight=26, font=("Segoe UI",10))
        s.configure("Treeview.Heading", background="#3a3a3a", foreground=FG,
                    font=("Segoe UI",10,"bold"))
        s.map("Treeview", background=[("selected",BLUE)])

        hdr = ttk.Frame(self.root, padding=(12,10,12,0)); hdr.pack(fill="x")
        ttk.Label(hdr, text=APP_NAME, style="H.TLabel").pack(side="left")
        ttk.Label(hdr, text=f"v{APP_VERSION}", style="Stat.TLabel").pack(side="left", padx=(6,0), pady=6)
        self._status = tk.StringVar(value="Запуск...")
        ttk.Label(hdr, textvariable=self._status, style="Stat.TLabel").pack(side="right", pady=4)

        frm = ttk.Frame(self.root, padding=(12,8,12,0)); frm.pack(fill="both", expand=True)
        cols = ("name","combo","text")
        self._tree = ttk.Treeview(frm, columns=cols, show="headings", selectmode="browse")
        self._tree.heading("name", text="Название")
        self._tree.heading("combo", text="Комбинация")
        self._tree.heading("text", text="Вставляемый текст")
        self._tree.column("name", width=160)
        self._tree.column("combo", width=140)
        self._tree.column("text", width=380)
        sb = ttk.Scrollbar(frm, orient="vertical", command=self._tree.yview)
        self._tree.configure(yscrollcommand=sb.set)
        self._tree.pack(side="left", fill="both", expand=True); sb.pack(side="right", fill="y")
        self._tree.bind("<Double-1>", lambda e: self._edit())
        self._refresh()

        btns = ttk.Frame(self.root, padding=(12,6,12,0)); btns.pack(fill="x")
        ttk.Button(btns, text="+ Добавить", command=self._add).pack(side="left", padx=(0,4))
        ttk.Button(btns, text="Изменить", command=self._edit).pack(side="left", padx=4)
        ttk.Button(btns, text="Удалить", style="Del.TButton", command=self._del).pack(side="left", padx=4)
        ttk.Button(btns, text="Тест вставки", command=self._test).pack(side="left", padx=4)
        ttk.Button(btns, text="Свернуть в трей", command=self._hide_to_tray).pack(side="right")

        opt = ttk.Frame(self.root, padding=(12,6,12,4)); opt.pack(fill="x")
        self._as_var = tk.BooleanVar(value=get_autostart())
        tk.Checkbutton(opt, text="Запускать вместе с Windows (в трее)",
             variable=self._as_var, command=self._toggle_as,
             bg=BG, fg=FG, selectcolor=BG2, activebackground=BG,
             activeforeground=FG, font=("Segoe UI",10), bd=0).pack(side="left")

        st = ttk.Frame(self.root, padding=(12,2,12,6)); st.pack(fill="x")
        self._log_var = tk.StringVar(value="Готов к работе")
        ttk.Label(st, textvariable=self._log_var, style="Stat.TLabel", wraplength=720).pack(side="left")

    def _refresh(self):
        self._tree.delete(*self._tree.get_children())
        for hk in self.config.get("hotkeys", []):
            preview = hk.get("text","").replace("\n"," / ")
            if len(preview) > 60: preview = preview[:57]+"..."
            self._tree.insert("","end", iid=str(hk["id"]),
                values=(hk.get("name",""), hk.get("combo",""), preview))

    def _next_id(self):
        return max([h["id"] for h in self.config.get("hotkeys",[])], default=0)+1

    def _add(self):
        d = HotkeyDialog(self.root, "Новая горячая клавиша")
        if d.result:
            hk = {"id": self._next_id(), **d.result}
            self.config.setdefault("hotkeys", []).append(hk)
            save_config(self.config); self._worker.reload(); self._refresh()
            self._log(f"Добавлено: {hk['combo']}")

    def _edit(self):
        sel = self._tree.selection()
        if not sel: return
        hk_id = int(sel[0])
        hk = next((h for h in self.config["hotkeys"] if h["id"]==hk_id), None)
        if not hk: return
        d = HotkeyDialog(self.root, "Изменить", initial=hk)
        if d.result:
            hk.update(d.result); save_config(self.config)
            self._worker.reload(); self._refresh()
            self._log(f"Изменено: {hk['combo']}")

    def _del(self):
        sel = self._tree.selection()
        if not sel: return
        hk_id = int(sel[0])
        hk = next((h for h in self.config["hotkeys"] if h["id"]==hk_id), None)
        if not hk: return
        if messagebox.askyesno("Удалить", f'Удалить "{hk["name"]}"?'):
            self.config["hotkeys"] = [h for h in self.config["hotkeys"] if h["id"]!=hk_id]
            save_config(self.config); self._worker.reload(); self._refresh()
            self._log(f"Удалено: {hk['combo']}")

    def _test(self):
        self._log("Кликните в текстовое поле — вставка через 2 сек.")
        def run():
            time.sleep(2.0)
            paste_text("TEST_INSERT_OK_"+time.strftime("%H%M%S"))
        threading.Thread(target=run, daemon=True).start()

    def _toggle_as(self):
        ok = set_autostart(self._as_var.get())
        self._log("Автозапуск " + ("включён" if self._as_var.get() else "отключён"))

    def _tick(self):
        n = len(self.config.get("hotkeys",[]))
        if self._worker and self._worker._hwnd:
            self._status.set(f"● Активно · {n} хоткей(ев)")
        else:
            self._status.set("✗ Ошибка")
        self.root.after(5000, self._tick)

    def _log(self, msg):
        self._log_var.set(msg); log(msg)

    def _on_close(self):
        if messagebox.askyesno("Закрытие", "Свернуть в трей? (Нет = полный выход)", default="yes"):
            self._hide_to_tray()
        else:
            self._worker.stop(); self.root.destroy()

    def run(self):
        self.root.mainloop()

class HotkeyDialog(tk.Toplevel):
    def __init__(self, parent, title, initial=None):
        super().__init__(parent); self.title(title)
        self.resizable(False, False); self.configure(bg="#1e1e1e")
        self.grab_set(); self.result = None
        FG="#ffffff"; BG="#1e1e1e"; BG2="#2d2d2d"
        def lbl(t,r):
            tk.Label(self,text=t,bg=BG,fg=FG,font=("Segoe UI",10)
                    ).grid(row=r,column=0,sticky="nw",padx=12,pady=4)
        def entry(r,d=""):
            e = tk.Entry(self,bg=BG2,fg=FG,insertbackground=FG,
                         font=("Consolas",10),bd=1,relief="flat",width=44)
            e.grid(row=r,column=1,padx=12,pady=4); e.insert(0,d); return e
        lbl("Название:",0)
        self._name = entry(0, initial["name"] if initial else "Мой шаблон")
        lbl("Комбинация\n(Ctrl+Alt+Z):",1)
        self._combo = entry(1, initial["combo"] if initial else "Ctrl+Alt+Z")
        lbl("Текст:",2)
        self._text = tk.Text(self,bg=BG2,fg=FG,insertbackground=FG,
                             font=("Consolas",10),bd=1,relief="flat",
                             width=44,height=9,wrap="word")
        self._text.grid(row=2,column=1,padx=12,pady=4)
        if initial: self._text.insert("1.0", initial.get("text",""))
        bf = tk.Frame(self,bg=BG); bf.grid(row=4,column=0,columnspan=2,pady=10)
        tk.Button(bf,text="Сохранить",command=self._save,
                  bg="#0078d4",fg=FG,font=("Segoe UI",10),bd=0,padx=14,pady=5).pack(side="left",padx=8)
        tk.Button(bf,text="Отмена",command=self.destroy,
                  bg="#555",fg=FG,font=("Segoe UI",10),bd=0,padx=14,pady=5).pack(side="left",padx=8)
        self.geometry("+%d+%d" % (parent.winfo_rootx()+80, parent.winfo_rooty()+60))
        self.wait_window()

    def _save(self):
        name = self._name.get().strip()
        combo = self._combo.get().strip()
        text = self._text.get("1.0","end-1c")
        if not name: return messagebox.showerror("Ошибка","Введите название",parent=self)
        if not combo: return messagebox.showerror("Ошибка","Введите комбинацию",parent=self)
        mods,vk = parse_combo(combo)
        if mods is None:
            return messagebox.showerror("Ошибка", f'Не распознана комбинация "{combo}"', parent=self)
        if not text: return messagebox.showerror("Ошибка","Введите текст",parent=self)
        self.result = {"name":name, "combo":combo, "text":text}
        self.destroy()

def main():
    log("="*60)
    log(f"Запуск {APP_NAME} v{APP_VERSION} silent={SILENT_MODE}")
    mutex = ensure_single_instance()
    if mutex is None: sys.exit(0)
    try:
        App().run()
    finally:
        try:
            kernel32.ReleaseMutex(mutex); kernel32.CloseHandle(mutex)
        except Exception: pass

if __name__ == "__main__":
    main()
