@echo off
REM Daily Database Refresh Script
REM Called by Windows Task Scheduler before premarket open (3:30 AM ET)
REM Can also be run manually

cd /d "C:\Users\Owen\Desktop\MomentumScanner"

REM Create logs directory if needed
if not exist "scheduler\logs" mkdir scheduler\logs

REM Log file with date
set LOGFILE=scheduler\logs\refresh_%date:~-4,4%%date:~-10,2%%date:~-7,2%.log

echo ============================================== >> %LOGFILE%
echo Daily Refresh Started: %date% %time% >> %LOGFILE%
echo ============================================== >> %LOGFILE%

REM Run the refresh
python build_float_database.py refresh >> %LOGFILE% 2>&1

echo. >> %LOGFILE%
echo Refresh Completed: %date% %time% >> %LOGFILE%
echo ============================================== >> %LOGFILE%

REM Keep last 7 days of logs
forfiles /p "scheduler\logs" /m "refresh_*.log" /d -7 /c "cmd /c del @path" 2>nul

exit /b 0
