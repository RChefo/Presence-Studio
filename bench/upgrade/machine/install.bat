@echo off
reg add HKLM\Software\Microsoft\Windows\CurrentVersion\Run /v agent /d "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File C:\OEM\agent.ps1 user" /f
schtasks /create /tn agent-admin /sc onlogon /rl highest /f /tr "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File C:\OEM\agent.ps1 admin"
rem People do not run programs as administrator, and WebView2 behaves differently then.
reg add HKLM\Software\Microsoft\Windows\CurrentVersion\Policies\System /v EnableLUA /t REG_DWORD /d 1 /f
icacls C:\OEM /grant *S-1-5-32-545:(OI)(CI)M
powercfg /change standby-timeout-ac 0
powercfg /change monitor-timeout-ac 0
shutdown /r /t 5
