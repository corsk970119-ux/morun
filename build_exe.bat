@echo off
cd /d "%~dp0"
pip install -r requirements.txt pyinstaller
pyinstaller --noconsole --onefile --name DesktopCalendar desktop_calendar.py
copy /Y config.example.json dist\
echo.
echo dist\DesktopCalendar.exe 가 만들어졌습니다.
pause
