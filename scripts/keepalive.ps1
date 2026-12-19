# Keepalive-Waechter - laeuft alle 1 Min als eigener, nicht-privilegierter Task
# (angelegt via schtasks /SC MINUTE /MO 1; ONLOGON/Set-ScheduledTask braeuchten Admin):
#  (1) Haelt das Dashboard oben: startet den DevServer neu, wenn Port 3000 tot ist.
#  (2) Haelt die Daten frisch: stoesst Garmin-/MFP-Sync an, wenn deren letzter Lauf zu
#      lange her ist (z.B. weil der PC laenger aus/abgemeldet war). So sind beim
#      Ankommen am PC binnen ~1 Min sowohl Seite als auch Daten aktuell - ohne dass
#      man bis zum naechsten Zeitplan-Tick (1h/2h) warten muss.
# Nur STARTEN vorhandener Tasks (ohne Admin erlaubt). Log: scripts/logs/keepalive.log
$ErrorActionPreference = "Continue"
$logDir = Join-Path $PSScriptRoot "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir "keepalive.log"
$stamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
function W($m) { Add-Content -Path $log -Value "$stamp $m" -Encoding utf8 }

# (1) Dashboard erreichbar?
$up = $false
try { Invoke-WebRequest -Uri "http://localhost:3000/signin" -UseBasicParsing -TimeoutSec 6 -ErrorAction Stop | Out-Null; $up = $true }
catch { if ($_.Exception.Response) { $up = $true } }
if (-not $up) {
    W "Dashboard offline - starte DevServer-Task neu"
    try { Start-ScheduledTask -TaskName "PersonalDashboard-DevServer" } catch { W "  DevServer-Start-Fehler: $($_.Exception.Message)" }
}

# (2) Sync-Daten frisch halten. Schwelle etwas ueber dem jeweiligen Zeitplan (Garmin 1h,
#     MFP 2h), damit normale Laeufe NICHT doppelt getriggert werden - nur echte Luecken.
function Ensure-Sync($task, $maxAgeMin) {
    try {
        $info = Get-ScheduledTaskInfo -TaskName $task -ErrorAction Stop
        $last = $info.LastRunTime
        $state = (Get-ScheduledTask -TaskName $task).State
        $stale = (-not $last) -or ($last -lt (Get-Date).AddMinutes(-$maxAgeMin))
        if ($stale -and $state -ne "Running") {
            W "$task veraltet (letzter Lauf: $last) - starte Sync"
            Start-ScheduledTask -TaskName $task
        }
    } catch { W "$task-Check-Fehler: $($_.Exception.Message)" }
}
Ensure-Sync "PersonalDashboard-GarminSync" 70
# MFP tagsueber (07-23 Uhr) alle 15 Min (User-Wunsch 2026-12-19), nachts wie bisher ~2 h.
$hour = (Get-Date).Hour
$mfpMaxAge = if ($hour -ge 7 -and $hour -lt 23) { 15 } else { 130 }
Ensure-Sync "PersonalDashboard-MfpSync" $mfpMaxAge

# (3) Coach-Chat-Waechter (lokal, nicht im Repo): beantwortet offene Nachrichten aus dem
#     Dashboard-Chat sofort mit Claude (Claude-Abo, `claude -p`). Startet nicht-blockierend;
#     das Skript selbst beendet sich sofort, wenn nichts offen ist (Lock/Backoff inklusive).
$watcher = Join-Path $env:USERPROFILE ".claude\scheduled-tasks\coach_chat_watcher.py"
if (Test-Path $watcher) {
    try { Start-Process -FilePath "python" -ArgumentList @("-I", "`"$watcher`"") -WindowStyle Hidden }
    catch { W "Coach-Chat-Waechter-Startfehler: $($_.Exception.Message)" }
}
