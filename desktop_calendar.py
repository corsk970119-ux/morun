"""
바탕화면 구글 캘린더 위젯

구글 캘린더의 '비공개 iCal 주소'를 읽어서 오늘 이후 일정을
바탕화면에 작은 창으로 띄워 줍니다. 로그인/OAuth 설정이 필요 없습니다.

  - 창 아무 곳이나 드래그해서 옮길 수 있습니다 (위치는 저장됨)
  - 마우스 오른쪽 버튼: 새로고침 / 항상 위 / 설정 열기 / 종료
  - 설정은 같은 폴더의 config.json 에서 바꿉니다
"""

from __future__ import annotations

import calendar as pycal
import datetime as dt
import json
import os
import shutil
import subprocess
import sys
import threading
import tkinter as tk
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from tkinter import font as tkfont

try:
    import icalendar
    import recurring_ical_events
except ImportError:  # 처음 실행 시 친절한 안내
    import tkinter.messagebox as mb

    root = tk.Tk()
    root.withdraw()
    mb.showerror(
        "필요한 패키지가 없습니다",
        "명령 프롬프트에서 아래 명령을 실행한 뒤 다시 켜 주세요.\n\n"
        "pip install -r requirements.txt",
    )
    sys.exit(1)


# exe 로 묶었을 때는 exe 옆, 아니면 이 파일 옆에 설정을 둠
APP_DIR = Path(sys.executable).parent if getattr(sys, "frozen", False) else Path(__file__).resolve().parent
CONFIG_PATH = APP_DIR / "config.json"
EXAMPLE_CONFIG_PATH = APP_DIR / "config.example.json"
STATE_PATH = APP_DIR / "window_state.json"

DEFAULT_CONFIG = {
    "calendars": [],
    "days_ahead": 14,
    "refresh_minutes": 10,
    "width": 330,
    "height": 560,
    "opacity": 0.92,
    "always_on_top": False,
    "show_month": True,
    "theme": "dark",
    "font": "Malgun Gothic",
    "font_size": 10,
}

THEMES = {
    "dark": {
        "bg": "#1e1f24",
        "fg": "#e8e8ea",
        "sub": "#9a9ca5",
        "accent": "#8ab4f8",
        "today_bg": "#8ab4f8",
        "today_fg": "#1e1f24",
        "sunday": "#f28b82",
        "saturday": "#8ab4f8",
        "line": "#33353c",
    },
    "light": {
        "bg": "#ffffff",
        "fg": "#202124",
        "sub": "#70757a",
        "accent": "#1a73e8",
        "today_bg": "#1a73e8",
        "today_fg": "#ffffff",
        "sunday": "#d93025",
        "saturday": "#1a73e8",
        "line": "#e0e0e0",
    },
}

WEEKDAYS_KO = ["월", "화", "수", "목", "금", "토", "일"]


# --------------------------------------------------------------------------
# 데이터
# --------------------------------------------------------------------------

@dataclass
class Event:
    title: str
    start: dt.datetime  # 로컬 시간 (all-day 이면 자정)
    end: dt.datetime
    all_day: bool
    color: str
    calendar: str
    location: str = ""


def load_json(path: Path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def load_config() -> dict:
    if not CONFIG_PATH.exists():
        try:
            if EXAMPLE_CONFIG_PATH.exists():
                shutil.copy(EXAMPLE_CONFIG_PATH, CONFIG_PATH)
            else:  # exe 만 따로 받은 경우에도 설정 파일을 만들어 줌
                starter = dict(DEFAULT_CONFIG)
                starter["calendars"] = [{
                    "name": "내 캘린더",
                    "url": "여기에 구글 캘린더 비공개 iCal 주소를 붙여 넣으세요",
                    "color": "#8ab4f8",
                }]
                CONFIG_PATH.write_text(json.dumps(starter, ensure_ascii=False, indent=2), encoding="utf-8")
        except OSError:
            pass
    cfg = dict(DEFAULT_CONFIG)
    cfg.update(load_json(CONFIG_PATH, {}))
    return cfg


def to_local(value) -> tuple[dt.datetime, bool]:
    """iCal 의 date / datetime 값을 (로컬 naive datetime, 종일여부) 로 변환."""
    if isinstance(value, dt.datetime):
        if value.tzinfo is not None:
            value = value.astimezone().replace(tzinfo=None)
        return value, False
    return dt.datetime.combine(value, dt.time()), True


def fetch_calendar(url: str) -> icalendar.Calendar:
    url = url.strip()
    if url.startswith("webcal://"):
        url = "https://" + url[len("webcal://"):]
    req = urllib.request.Request(url, headers={"User-Agent": "desktop-calendar-widget"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return icalendar.Calendar.from_ical(resp.read())


def collect_events(cfg: dict, range_start: dt.datetime, range_end: dt.datetime):
    events: list[Event] = []
    errors: list[str] = []
    for cal_cfg in cfg.get("calendars", []):
        name = cal_cfg.get("name", "캘린더")
        url = cal_cfg.get("url", "")
        if not url or "여기에" in url:
            continue
        try:
            cal = fetch_calendar(url)
            occurrences = recurring_ical_events.of(cal).between(range_start, range_end)
        except Exception as e:  # 네트워크/파싱 오류는 화면 하단에 표시
            errors.append(f"{name}: {e}")
            continue
        for comp in occurrences:
            if comp.name != "VEVENT":
                continue
            if str(comp.get("STATUS", "")).upper() == "CANCELLED":
                continue
            dtstart = comp.get("DTSTART")
            if dtstart is None:
                continue
            start, all_day = to_local(dtstart.dt)
            dtend = comp.get("DTEND")
            if dtend is not None:
                end, _ = to_local(dtend.dt)
            elif comp.get("DURATION") is not None:
                end = start + comp.get("DURATION").dt
            else:
                end = start + (dt.timedelta(days=1) if all_day else dt.timedelta(0))
            events.append(Event(
                title=str(comp.get("SUMMARY", "(제목 없음)")),
                start=start,
                end=end,
                all_day=all_day,
                color=cal_cfg.get("color", "#8ab4f8"),
                calendar=name,
                location=str(comp.get("LOCATION", "") or ""),
            ))
    events.sort(key=lambda e: (e.start.date(), not e.all_day, e.start, e.title))
    return events, errors


def events_on(day: dt.date, events: list[Event]) -> list[Event]:
    day_start = dt.datetime.combine(day, dt.time())
    day_end = day_start + dt.timedelta(days=1)
    result = []
    for e in events:
        if e.start == e.end:  # 0분짜리 일정
            if day_start <= e.start < day_end:
                result.append(e)
        elif e.start < day_end and e.end > day_start:
            result.append(e)
    result.sort(key=lambda e: (not e.all_day, e.start, e.title))
    return result


# --------------------------------------------------------------------------
# 화면
# --------------------------------------------------------------------------

class CalendarWidget:
    def __init__(self, root: tk.Tk):
        self.root = root
        self.cfg = load_config()
        self.state = load_json(STATE_PATH, {})
        self.events: list[Event] = []
        self.errors: list[str] = []
        self.last_update: dt.datetime | None = None
        self.loading = False
        self.month_offset = 0  # 미니 달력에서 이전/다음 달 이동
        self.theme = THEMES.get(self.cfg.get("theme"), THEMES["dark"])
        self.always_on_top = bool(self.state.get("always_on_top", self.cfg["always_on_top"]))

        self._setup_window()
        self._setup_fonts()
        self._build_ui()
        self._build_menu()

        self.render()
        self.refresh()
        self._tick()

    # ---- 창 설정 ----------------------------------------------------------
    def _setup_window(self):
        r = self.root
        r.title("캘린더")
        r.overrideredirect(True)  # 제목 표시줄 없음, 작업 표시줄에도 안 뜸
        r.configure(bg=self.theme["bg"])
        r.attributes("-alpha", float(self.cfg.get("opacity", 0.92)))
        r.attributes("-topmost", self.always_on_top)

        # 화면 배율(125%, 150% …)이면 글꼴이 커지므로 창 크기도 같은 비율로 키움
        scale = max(1.0, r.winfo_fpixels("1i") / 96.0)
        w, h = round(int(self.cfg["width"]) * scale), round(int(self.cfg["height"]) * scale)
        sw, sh = r.winfo_screenwidth(), r.winfo_screenheight()
        x = self.state.get("x", sw - w - 30)
        y = self.state.get("y", 40)
        x = max(0, min(int(x), sw - 50))
        y = max(0, min(int(y), sh - 50))
        r.geometry(f"{w}x{h}+{x}+{y}")

        self._drag = None

    def _setup_fonts(self):
        family = self.cfg.get("font", "Malgun Gothic")
        if family not in tkfont.families(self.root):
            family = tkfont.nametofont("TkDefaultFont").actual("family")
        s = int(self.cfg.get("font_size", 10))
        self.f_big = tkfont.Font(family=family, size=s + 12, weight="bold")
        self.f_head = tkfont.Font(family=family, size=s + 1, weight="bold")
        self.f_norm = tkfont.Font(family=family, size=s)
        self.f_small = tkfont.Font(family=family, size=s - 1)
        self.f_bold = tkfont.Font(family=family, size=s, weight="bold")

    def _build_ui(self):
        t = self.theme
        pad = 14

        # 상단: 오늘 날짜 + 시계
        top = tk.Frame(self.root, bg=t["bg"])
        top.pack(fill="x", padx=pad, pady=(pad, 4))
        self.lbl_date = tk.Label(top, bg=t["bg"], fg=t["fg"], font=self.f_big, anchor="w")
        self.lbl_date.pack(side="left")
        self.lbl_clock = tk.Label(top, bg=t["bg"], fg=t["sub"], font=self.f_head, anchor="e")
        self.lbl_clock.pack(side="right", anchor="s", pady=(0, 3))

        # 미니 달력
        self.month_frame = tk.Frame(self.root, bg=t["bg"])
        if self.cfg.get("show_month", True):
            self.month_frame.pack(fill="x", padx=pad, pady=(4, 6))

        tk.Frame(self.root, bg=t["line"], height=1).pack(fill="x", padx=pad, pady=(2, 4))

        # 하단 상태줄
        self.lbl_status = tk.Label(self.root, bg=t["bg"], fg=t["sub"], font=self.f_small, anchor="w")
        self.lbl_status.pack(side="bottom", fill="x", padx=pad, pady=(4, 10))

        # 일정 목록 (Text 위젯 — 스크롤과 색상 표시가 쉬움)
        self.txt = tk.Text(
            self.root, bg=t["bg"], fg=t["fg"], font=self.f_norm, bd=0,
            highlightthickness=0, wrap="word", cursor="arrow",
            padx=0, pady=0, spacing1=1, spacing3=1,
        )
        self.txt.pack(fill="both", expand=True, padx=pad)
        # 시간 / 제목 열을 맞추기 위한 탭 위치
        col_time = self.f_head.measure("● ")
        col_title = col_time + max(self.f_small.measure("00:00"), self.f_small.measure("~00:00"), self.f_small.measure("종일")) + 10
        self.txt.configure(tabs=(col_title,))
        self.txt.tag_configure("indent", lmargin2=col_title)
        self.txt.tag_configure("dayhead", font=self.f_head, foreground=t["accent"], spacing1=10, spacing3=3)
        self.txt.tag_configure("dayhead_sub", font=self.f_small, foreground=t["sub"])
        self.txt.tag_configure("time", font=self.f_small, foreground=t["sub"])
        self.txt.tag_configure("title", font=self.f_norm, foreground=t["fg"])
        self.txt.tag_configure("past", foreground=t["sub"], overstrike=False)
        self.txt.tag_configure("loc", font=self.f_small, foreground=t["sub"])
        self.txt.tag_configure("empty", font=self.f_small, foreground=t["sub"])
        self.txt.tag_configure("msg", font=self.f_norm, foreground=t["fg"], spacing1=6)
        self.txt.configure(state="disabled")


        # 드래그 & 메뉴 바인딩 (모든 위젯에)
        for w in (self.root, top, self.lbl_date, self.lbl_clock, self.txt, self.lbl_status, self.month_frame):
            self._bind_common(w)
        self.txt.bind("<MouseWheel>", self._on_wheel)          # Windows / macOS
        self.txt.bind("<Button-4>", lambda e: self.txt.yview_scroll(-2, "units"))  # Linux
        self.txt.bind("<Button-5>", lambda e: self.txt.yview_scroll(2, "units"))

    def _bind_common(self, w):
        w.bind("<ButtonPress-1>", self._drag_start, add="+")
        w.bind("<B1-Motion>", self._drag_move, add="+")
        w.bind("<ButtonRelease-1>", self._drag_end, add="+")
        w.bind("<Button-3>", self._show_menu, add="+")
        w.bind("<Double-Button-1>", lambda e: self._open_google_calendar(), add="+")

    def _build_menu(self):
        self.menu = tk.Menu(self.root, tearoff=0)
        self.menu.add_command(label="새로고침", command=self.refresh)
        self.menu.add_command(label="구글 캘린더 열기", command=self._open_google_calendar)
        self.top_var = tk.BooleanVar(value=self.always_on_top)
        self.menu.add_checkbutton(label="항상 위에 표시", variable=self.top_var, command=self._toggle_top)
        self.menu.add_separator()
        self.menu.add_command(label="설정 파일 열기 (config.json)", command=self._open_config)
        self.menu.add_command(label="설정 다시 불러오기", command=self._reload)
        self.menu.add_separator()
        self.menu.add_command(label="종료", command=self.quit)

    # ---- 이벤트 핸들러 ----------------------------------------------------
    def _drag_start(self, e):
        self._drag = (e.x_root - self.root.winfo_x(), e.y_root - self.root.winfo_y())

    def _drag_move(self, e):
        if self._drag:
            self.root.geometry(f"+{e.x_root - self._drag[0]}+{e.y_root - self._drag[1]}")

    def _drag_end(self, e):
        if self._drag:
            self._drag = None
            self._save_state()

    def _on_wheel(self, e):
        self.txt.yview_scroll(int(-e.delta / 40) or (-1 if e.delta > 0 else 1), "units")
        return "break"

    def _show_menu(self, e):
        self.menu.tk_popup(e.x_root, e.y_root)

    def _toggle_top(self):
        self.always_on_top = self.top_var.get()
        self.root.attributes("-topmost", self.always_on_top)
        self._save_state()

    def _open_config(self):
        if not CONFIG_PATH.exists():
            CONFIG_PATH.write_text(json.dumps(DEFAULT_CONFIG, ensure_ascii=False, indent=2), encoding="utf-8")
        open_path(str(CONFIG_PATH))

    def _open_google_calendar(self):
        import webbrowser
        webbrowser.open("https://calendar.google.com/")

    def _reload(self):
        self._save_state()
        args = [sys.executable] if getattr(sys, "frozen", False) else [sys.executable, str(Path(__file__).resolve())]
        # onefile exe 는 자식 프로세스가 부모의 임시 폴더(_MEI…)를 같이 쓰는데, 부모가 꺼지면서
        # 그 폴더를 지워 버림. 새 인스턴스가 자기 임시 폴더를 따로 풀도록 PyInstaller 에 알려 줌.
        env = dict(os.environ, PYINSTALLER_RESET_ENVIRONMENT="1")
        subprocess.Popen(args, cwd=str(APP_DIR), env=env)
        self.root.destroy()

    def _save_state(self):
        self.state.update({
            "x": self.root.winfo_x(),
            "y": self.root.winfo_y(),
            "always_on_top": self.always_on_top,
        })
        try:
            STATE_PATH.write_text(json.dumps(self.state), encoding="utf-8")
        except OSError:
            pass

    def quit(self):
        self._save_state()
        self.root.destroy()

    # ---- 데이터 갱신 ------------------------------------------------------
    def refresh(self):
        if self.loading:
            return
        self.loading = True
        self.lbl_status.configure(text="불러오는 중…")
        threading.Thread(target=self._load_worker, daemon=True).start()

    def _load_worker(self):
        today = dt.date.today()
        # 미니 달력 표시를 위해 이번 달 1일부터 가져옴
        start = dt.datetime.combine(today.replace(day=1), dt.time())
        end = dt.datetime.combine(today, dt.time()) + dt.timedelta(days=int(self.cfg["days_ahead"]) + 1)
        month_end = dt.datetime.combine(today.replace(day=1) + dt.timedelta(days=62), dt.time())
        end = max(end, month_end.replace(day=1))
        events, errors = collect_events(self.cfg, start, end)
        self.root.after(0, self._on_loaded, events, errors)

    def _on_loaded(self, events, errors):
        self.loading = False
        self.events = events
        self.errors = errors
        self.last_update = dt.datetime.now()
        self.render()

    def _tick(self):
        now = dt.datetime.now()
        self.lbl_clock.configure(text=now.strftime("%H:%M"))
        # 날짜가 바뀌면 다시 그림
        if getattr(self, "_rendered_day", None) != now.date():
            self.render()
        # 주기적 새로고침
        interval = max(1, int(self.cfg.get("refresh_minutes", 10)))
        if self.last_update and (now - self.last_update).total_seconds() >= interval * 60:
            self.refresh()
        elif now.second == 0:
            self.render()  # 지난 일정 흐리게 처리 등
        self.root.after(1000 - now.microsecond // 1000, self._tick)

    # ---- 그리기 ------------------------------------------------------------
    def render(self):
        today = dt.date.today()
        self._rendered_day = today
        self.lbl_date.configure(text=f"{today.month}월 {today.day}일 {WEEKDAYS_KO[today.weekday()]}요일")
        if self.cfg.get("show_month", True):
            self._render_month(today)
        self._render_list(today)
        self._render_status()

    def _render_month(self, today: dt.date):
        t = self.theme
        for w in self.month_frame.winfo_children():
            w.destroy()

        y, m = today.year, today.month + self.month_offset
        y += (m - 1) // 12
        m = (m - 1) % 12 + 1

        nav = tk.Frame(self.month_frame, bg=t["bg"])
        nav.grid(row=0, column=0, columnspan=7, sticky="ew", pady=(0, 2))
        prev = tk.Label(nav, text="‹", bg=t["bg"], fg=t["sub"], font=self.f_head, cursor="hand2")
        prev.pack(side="left")
        tk.Label(nav, text=f"{y}년 {m}월", bg=t["bg"], fg=t["fg"], font=self.f_bold).pack(side="left", expand=True)
        nxt = tk.Label(nav, text="›", bg=t["bg"], fg=t["sub"], font=self.f_head, cursor="hand2")
        nxt.pack(side="right")
        prev.bind("<Button-1>", lambda e: self._shift_month(-1))
        nxt.bind("<Button-1>", lambda e: self._shift_month(1))

        headers = ["일", "월", "화", "수", "목", "금", "토"]
        for i, h in enumerate(headers):
            fg = t["sunday"] if i == 0 else t["saturday"] if i == 6 else t["sub"]
            tk.Label(self.month_frame, text=h, bg=t["bg"], fg=fg, font=self.f_small).grid(row=1, column=i, sticky="nsew")

        busy = set()
        for e in self.events:
            d = e.start.date()
            last = (e.end - dt.timedelta(seconds=1)).date() if e.end > e.start else d
            while d <= last:
                busy.add(d)
                d += dt.timedelta(days=1)

        cal = pycal.Calendar(firstweekday=6)  # 일요일 시작
        for r, week in enumerate(cal.monthdatescalendar(y, m)):
            for c, d in enumerate(week):
                cell = tk.Frame(self.month_frame, bg=t["bg"])
                cell.grid(row=r + 2, column=c, sticky="nsew", pady=0)
                in_month = d.month == m
                fg = t["sunday"] if c == 0 else t["saturday"] if c == 6 else t["fg"]
                if not in_month:
                    fg = t["line"]
                bg = t["bg"]
                if d == today:
                    bg, fg = t["today_bg"], t["today_fg"]
                lbl = tk.Label(cell, text=str(d.day), bg=bg, fg=fg, font=self.f_small, width=3)
                lbl.pack()
                dot = tk.Label(cell, text="•" if (d in busy and in_month) else " ",
                               bg=t["bg"], fg=t["accent"], font=self.f_small, height=1, pady=0, bd=0)
                dot.configure(font=(self.f_small.actual("family"), 6))
                dot.pack()
                for w in (cell, lbl, dot):
                    self._bind_common(w)
        for i in range(7):
            self.month_frame.grid_columnconfigure(i, weight=1, uniform="day")

    def _shift_month(self, delta):
        self.month_offset += delta
        self._render_month(dt.date.today())
        return "break"

    def _render_list(self, today: dt.date):
        txt = self.txt
        txt.configure(state="normal")
        txt.delete("1.0", "end")

        if not any(c.get("url") and "여기에" not in c.get("url", "") for c in self.cfg.get("calendars", [])):
            txt.insert("end", "아직 캘린더가 연결되지 않았어요.\n\n", "msg")
            txt.insert("end",
                       "1. 마우스 오른쪽 버튼 → '설정 파일 열기'\n"
                       "2. calendars 의 url 에 구글 캘린더의\n"
                       "   '비공개 주소(iCal 형식)'를 붙여 넣기\n"
                       "3. 저장 후 오른쪽 버튼 → '설정 다시 불러오기'\n\n"
                       "자세한 방법은 README.md 를 보세요.", "empty")
            txt.configure(state="disabled")
            return

        now = dt.datetime.now()
        days = int(self.cfg.get("days_ahead", 14))
        shown_any = False
        for i in range(days + 1):
            day = today + dt.timedelta(days=i)
            day_events = events_on(day, self.events)
            if i > 1 and not day_events:
                continue  # 오늘/내일은 비어 있어도 보여 줌
            shown_any = True
            label = "오늘" if i == 0 else "내일" if i == 1 else f"{day.month}월 {day.day}일"
            txt.insert("end", label, "dayhead")
            txt.insert("end", f"  {WEEKDAYS_KO[day.weekday()]}요일\n" if i <= 1 else f" ({WEEKDAYS_KO[day.weekday()]})\n",
                       ("dayhead", "dayhead_sub"))
            if not day_events:
                txt.insert("end", "    일정 없음\n", "empty")
                continue
            for e in day_events:
                past = (not e.all_day) and e.end <= now and e.end > e.start and day == today
                color_tag = f"c_{e.color}"
                txt.tag_configure(color_tag, foreground=e.color, font=self.f_head)
                txt.insert("end", "● ", (color_tag, "indent"))
                if e.all_day:
                    time_str = "종일"
                elif e.start.date() < day:
                    time_str = "~" + e.end.strftime("%H:%M") if e.end.date() == day else "종일"
                else:
                    time_str = e.start.strftime("%H:%M")
                tags = ("past",) if past else ()
                txt.insert("end", time_str, ("time", "indent") + tags)
                txt.insert("end", "\t" + e.title + "\n", ("title", "indent") + tags)
                if e.location and self.cfg.get("show_location", True):
                    txt.insert("end", "\t" + e.location + "\n", ("loc", "indent"))
        if not shown_any:
            txt.insert("end", "다가오는 일정이 없어요.", "empty")
        txt.configure(state="disabled")

    def _render_status(self):
        if self.loading:
            return
        if self.errors:
            self.lbl_status.configure(text="⚠ " + self.errors[0][:60], fg=self.theme["sunday"])
        elif self.last_update:
            self.lbl_status.configure(text=f"업데이트 {self.last_update:%H:%M}  ·  우클릭: 메뉴",
                                      fg=self.theme["sub"])


def open_path(path: str):
    if sys.platform.startswith("win"):
        os.startfile(path)  # type: ignore[attr-defined]
    elif sys.platform == "darwin":
        subprocess.Popen(["open", path])
    else:
        subprocess.Popen(["xdg-open", path])


def main():
    if sys.platform.startswith("win"):
        try:  # 고해상도 모니터에서 흐릿하지 않게
            import ctypes
            ctypes.windll.shcore.SetProcessDpiAwareness(1)
        except Exception:
            pass
    root = tk.Tk()
    CalendarWidget(root)
    root.mainloop()


if __name__ == "__main__":
    main()
