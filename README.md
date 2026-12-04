# 바탕화면 구글 캘린더 위젯

구글 캘린더 일정을 바탕화면에 작은 창으로 띄워 두는 프로그램입니다 (Windows 기준).

- 상단: 오늘 날짜·시계, 미니 달력 (일정 있는 날에 점 표시, ‹ › 로 달 이동)
- 하단: 오늘·내일·앞으로 14일 일정 목록 (반복 일정, 종일·여러 날 일정 지원)
- 10분마다 자동 새로고침, 창 위치 기억
- 창을 끌어서 이동 / **오른쪽 클릭**으로 메뉴 / 더블클릭하면 구글 캘린더 웹 열기
- 설명이 적힌 일정은 제목 옆에 ▷ 표시가 붙고, **클릭**하면 설명이 펼쳐짐 (다시 클릭하면 접힘)

구글 로그인이나 API 키 설정 없이, 캘린더의 **비공개 iCal 주소** 하나만 있으면 됩니다.

## 1. 설치

1. [Python](https://www.python.org/downloads/) 설치 (설치 화면에서 **Add python.exe to PATH** 체크)
2. 이 폴더에서 명령 프롬프트를 열고:

```bash
pip install -r requirements.txt
```

## 2. 구글 캘린더 주소 가져오기

1. PC 브라우저에서 [구글 캘린더](https://calendar.google.com) → 오른쪽 위 ⚙ → **설정**
2. 왼쪽 **내 캘린더의 설정**에서 띄울 캘린더 클릭
3. 아래쪽 **캘린더 통합** → **iCal 형식의 비공개 주소** 복사
   (`https://calendar.google.com/calendar/ical/.../private-.../basic.ics` 형태)

> 이 주소를 아는 사람은 누구나 일정을 볼 수 있으니 다른 곳에 공유하지 마세요.

## 3. 설정

`config.example.json` 을 `config.json` 으로 복사하고 (처음 실행하면 자동으로 복사됨) `url` 에 붙여 넣습니다.
캘린더를 여러 개 띄우려면 항목을 더 추가하세요.

```json
{
  "calendars": [
    { "name": "내 캘린더", "url": "https://calendar.google.com/calendar/ical/.../basic.ics", "color": "#8ab4f8" },
    { "name": "회사",     "url": "https://calendar.google.com/calendar/ical/.../basic.ics", "color": "#81c995" }
  ],
  "days_ahead": 14
}
```

| 항목 | 설명 | 기본값 |
|---|---|---|
| `days_ahead` | 며칠 뒤 일정까지 보여 줄지 | 14 |
| `refresh_minutes` | 새로고침 간격(분) | 10 |
| `width`, `height` | 창 크기(px) | 330, 560 |
| `opacity` | 투명도 (0.3 ~ 1.0) | 0.92 |
| `always_on_top` | 다른 창보다 항상 위 | false |
| `show_month` | 미니 달력 표시 | true |
| `show_location` | 일정 장소 표시 | true |
| `theme` | `dark` 또는 `light` | dark |
| `font`, `font_size` | 글꼴, 글자 크기 | Malgun Gothic, 10 |

설정을 바꾼 뒤에는 위젯에서 오른쪽 클릭 → **설정 다시 불러오기**.

## 4. 실행

`run.bat` 더블클릭 (검은 콘솔 창 없이 위젯만 뜹니다).

### 컴퓨터 켤 때 자동 실행

1. `Win + R` → `shell:startup` 입력 → 엔터
2. 열린 폴더에 `run.bat` 의 **바로 가기**를 넣기

### exe 파일로 만들기 (선택)

`build_exe.bat` 을 실행하면 `dist\DesktopCalendar.exe` 가 생깁니다.
Python 이 없는 PC에서도 `DesktopCalendar.exe` 와 `config.json` 을 같은 폴더에 두면 실행됩니다.

## 참고

- 구글 캘린더에서 고친 일정은 구글 쪽 iCal 갱신 때문에 위젯에 보이기까지 몇 분 걸릴 수 있습니다.
- `Win + D`(바탕화면 보기)를 누르면 위젯도 같이 숨겨집니다. 항상 보이게 하려면 메뉴에서 **항상 위에 표시**를 켜세요.
- 읽기 전용입니다. 일정 추가·수정은 더블클릭해서 구글 캘린더에서 하세요.
