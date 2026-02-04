@echo off
REM Quick setup for daily refresh task
REM Run this from an Administrator command prompt

echo Creating scheduled task for daily database refresh...
echo.

schtasks /create /tn "MomentumScanner-DailyRefresh" /tr "C:\Users\Owen\Desktop\MomentumScanner\scheduler\daily_refresh.bat" /sc daily /st 03:30 /f

if %errorlevel% neq 0 goto :error

echo.
echo ============================================
echo SUCCESS! Task created.
echo ============================================
echo.
echo Schedule: Daily at 3:30 AM (before premarket at 4:00 AM)
echo Script:   scheduler\daily_refresh.bat
echo Logs:     scheduler\logs\refresh_YYYYMMDD.log
echo.
echo To run now:   schtasks /run /tn "MomentumScanner-DailyRefresh"
echo To delete:    schtasks /delete /tn "MomentumScanner-DailyRefresh" /f
echo To view:      schtasks /query /tn "MomentumScanner-DailyRefresh"
echo.
goto :done

:error
echo.
echo ERROR: Failed to create task.
echo Make sure you're running as Administrator.
echo.

:done
pause
