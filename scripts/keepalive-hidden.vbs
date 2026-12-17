' Startet keepalive.ps1 komplett ohne sichtbares Fenster.
' Der Parameter 0 im Run-Aufruf = Fenster versteckt; False = nicht auf Ende warten.
' Dadurch poppt beim 1-Minuten-Takt des Keepalive-Tasks KEIN PowerShell-Fenster mehr auf.
Set sh = CreateObject("WScript.Shell")
sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -File ""C:\Users\Nutzer\performance-coach\scripts\keepalive.ps1""", 0, False
