<#
.SYNOPSIS
    Installs JarvisHub as a Windows startup background task (runs before user logon)
    and configures Windows Defender Firewall rules for P2P Mesh & Mobile PWA.
.DESCRIPTION
    Run in an elevated PowerShell (Administrator) window:
      powershell -ExecutionPolicy Bypass -File .\scripts\install-windows-service.ps1
#>

param(
    [string]$ExePath = "$env:LOCALAPPDATA\JarvisHub\jarvishub.exe",
    [int]$HttpPort = 47821,
    [int]$DiscoveryPort = 47822
)

$ErrorActionPreference = "Stop"

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Error "Please run this script as Administrator."
    exit 1
}

if (-not (Test-Path $ExePath)) {
    $fallback = Join-Path $PSScriptRoot "..\src-tauri\target\release\jarvishub.exe"
    if (Test-Path $fallback) {
        $ExePath = (Resolve-Path $fallback).Path
    } else {
        Write-Warning "Executable not found at '$ExePath'. Provide -ExePath <path-to-jarvishub.exe>."
    }
}

$TaskName = "JarvisHubBackgroundNode"
Write-Host "Registering Scheduled Task '$TaskName' for '$ExePath'..." -ForegroundColor Cyan

$Action = New-ScheduledTaskAction -Execute $ExePath
$Trigger = New-ScheduledTaskTrigger -AtStartup
$Principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Principal $Principal -Settings $Settings -Force | Out-Null

Write-Host "Configuring Windows Firewall rules (TCP $HttpPort, UDP $DiscoveryPort)..." -ForegroundColor Cyan
New-NetFirewallRule -DisplayName "JarvisHub HTTP & Mobile PWA ($HttpPort)" -Direction Inbound -Protocol TCP -LocalPort $HttpPort -Action Allow -Profile Private,Domain -ErrorAction SilentlyContinue | Out-Null
New-NetFirewallRule -DisplayName "JarvisHub LAN Discovery ($DiscoveryPort)" -Direction Inbound -Protocol UDP -LocalPort $DiscoveryPort -Action Allow -Profile Private,Domain -ErrorAction SilentlyContinue | Out-Null

Write-Host "Done! JarvisHub will start automatically with Windows before user login and accept connections on port $HttpPort." -ForegroundColor Green
