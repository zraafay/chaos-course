@echo off
title CHAOS COURSE - Allow through Windows Firewall
rem Adds a Private-network firewall rule for the game server ports 3000-3020.
rem Right-click this file and choose "Run as administrator".

net session >nul 2>nul
if errorlevel 1 (
  echo This helper needs administrator rights.
  echo Right-click AllowFirewall.bat and choose "Run as administrator".
  pause
  exit /b 1
)

netsh advfirewall firewall delete rule name="Chaos Course LAN Server" >nul 2>nul
netsh advfirewall firewall add rule name="Chaos Course LAN Server" dir=in action=allow protocol=TCP localport=3000-3020 profile=private
if errorlevel 1 (
  echo Could not add the firewall rule.
) else (
  echo Done. Phones and other PCs on the same Wi-Fi can now reach this PC on ports 3000-3020.
)
pause
