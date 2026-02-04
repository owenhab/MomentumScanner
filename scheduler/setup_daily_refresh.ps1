# Setup Daily Database Refresh Task
# Runs build_float_database.py refresh at 3:30 AM ET (30 min before premarket open)
#
# Run this script as Administrator to create the scheduled task:
#   Right-click PowerShell -> Run as Administrator
#   .\setup_daily_refresh.ps1

$TaskName = "MomentumScanner-DailyRefresh"
$Description = "Refreshes stock database 30 minutes before premarket open"

# Path to Python and script
$PythonPath = "python"  # Uses system Python. Change to full path if needed (e.g., "C:\Python312\python.exe")
$ScriptPath = "C:\Users\Owen\Desktop\MomentumScanner\build_float_database.py"
$WorkingDir = "C:\Users\Owen\Desktop\MomentumScanner"
$LogFile = "C:\Users\Owen\Desktop\MomentumScanner\scheduler\logs\daily_refresh.log"

# Create logs directory if it doesn't exist
$LogDir = Split-Path $LogFile -Parent
if (!(Test-Path $LogDir)) {
    New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
    Write-Host "Created logs directory: $LogDir"
}

# Remove existing task if it exists
$existingTask = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existingTask) {
    Write-Host "Removing existing task..."
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
}

# Create the action - runs Python script and logs output
# Using cmd /c to handle the redirect properly
$Action = New-ScheduledTaskAction -Execute "cmd.exe" `
    -Argument "/c `"$PythonPath`" `"$ScriptPath`" refresh >> `"$LogFile`" 2>&1" `
    -WorkingDirectory $WorkingDir

# Create trigger for 3:30 AM ET every day (before premarket at 4:00 AM)
# Note: Windows uses local time, so adjust if your system isn't set to ET
$Trigger = New-ScheduledTaskTrigger -Daily -At "3:30AM"

# Only run on weekdays (Monday=2 through Friday=6 in Windows scheduler)
# We'll add this as a setting

# Task settings
$Settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Hours 1) `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 5)

# Create the principal (run whether user is logged in or not)
$Principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType S4U -RunLevel Limited

# Register the task
try {
    Register-ScheduledTask `
        -TaskName $TaskName `
        -Description $Description `
        -Action $Action `
        -Trigger $Trigger `
        -Settings $Settings `
        -Principal $Principal `
        -Force

    Write-Host ""
    Write-Host "=============================================="
    Write-Host "SUCCESS: Scheduled task created!"
    Write-Host "=============================================="
    Write-Host ""
    Write-Host "Task Name: $TaskName"
    Write-Host "Schedule:  Daily at 3:30 AM (30 min before premarket)"
    Write-Host "Action:    python build_float_database.py refresh"
    Write-Host "Log File:  $LogFile"
    Write-Host ""
    Write-Host "To modify the schedule:"
    Write-Host "  1. Open Task Scheduler (taskschd.msc)"
    Write-Host "  2. Find '$TaskName' in the list"
    Write-Host "  3. Right-click -> Properties -> Triggers"
    Write-Host ""
    Write-Host "To run manually:"
    Write-Host "  schtasks /run /tn `"$TaskName`""
    Write-Host ""
    Write-Host "To delete the task:"
    Write-Host "  schtasks /delete /tn `"$TaskName`" /f"
    Write-Host ""

    # Show the task details
    Get-ScheduledTask -TaskName $TaskName | Format-List TaskName, State, Description

} catch {
    Write-Host ""
    Write-Host "ERROR: Failed to create scheduled task"
    Write-Host $_.Exception.Message
    Write-Host ""
    Write-Host "Make sure you're running PowerShell as Administrator"
    Write-Host ""
}
