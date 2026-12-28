# Mapart Archive Bot

Liest einmalig den Verlauf von `#mapart-archive` mit einem offiziellen Discord-Bot. Die SQLite-Datenbank enthält nur zusätzliche Post- und Reaktionsdaten sowie Attachment-IDs für den späteren Abgleich mit dem bestehenden CSV. Keine Map-Bilder und keine Nachrichtentexte werden gespeichert.

## Einrichten

1. Im [Discord Developer Portal](https://discord.com/developers/applications) eine Application mit Bot erstellen. Unter **Bot** den **Message Content Intent** aktivieren. Dieser ist nötig, damit Attachment- und Embed-Daten für den Abgleich verfügbar sind; bei verifizierten Apps kann Discord eine zusätzliche Genehmigung verlangen.
2. Den Bot durch einen Server-Admin auf den Server einladen. Dafür genügen `View Channel` und `Read Message History` im `#mapart-archive`; andere Kanäle müssen nicht freigegeben sein. Der Bot sendet keine Nachrichten. In OAuth2 URL Generator `bot` wählen und die genannten Berechtigungen setzen.
3. Discord-Entwicklermodus aktivieren, auf `#mapart-archive` rechtsklicken und **Copy Channel ID** auswählen.
4. PowerShell öffnen und starten:

```powershell
cd .\archive-bot
$env:DISCORD_CHANNEL_ID = 'HIER_CHANNEL_ID_EINTRAGEN'
python archive_bot.py
```

Das Programm fragt den **Bot-Token verdeckt** ab. Alternativ kann `DISCORD_BOT_TOKEN` als Umgebungsvariable gesetzt werden. Token nicht in Chat, Dateien, Screenshots oder Versionsverwaltung speichern. Nur einen offiziellen Bot-Token verwenden, niemals einen persönlichen Discord-Account-Token.

## VPS

Die optionale systemd-Unit liest den Token als Credential aus `/etc/mapartist-archive/discord-token`. Der Timer kann alle sechs Stunden und nach einem Neustart synchronisieren. Die Datenbank liegt unter `/var/lib/mapartist-archive/`; durch `DynamicUser` kann der physische Speicherpfad unter `/var/lib/private/` liegen. Den Token sicher und interaktiv einrichten, nicht in Shell-History oder Chat eintragen. Für Kontrollen: `systemctl status mapartist-archive.service` und `journalctl -u mapartist-archive.service`. Für `scripts/build_assets.py` den SSH-Host in `MAPART_ARCHIVE_HOST` setzen.

## Verhalten

- Zeitfenster: das aktuelle Kalenderjahr in UTC, einschliesslich 1. Januar 00:00:00 und ausschliesslich 1. Januar des Folgejahres. Beispiel 2026: `[2026-01-01T00:00:00Z, 2027-01-01T00:00:00Z)`.
- Eine Datei pro UTC-Jahr: `archive-2026.sqlite3` usw. Lokal entsteht sie im Bot-Ordner, auf dem VPS im oben genannten Datenbankordner. Frühere Jahresdateien bleiben unverändert.
- Ein Lauf liest den Verlauf einmalig. Erneuter Start aktualisiert Reaktionszahlen und ergänzt neue Nachrichten. Entfernte Discord-Nachrichten bleiben in der Datenbank erhalten.
- Speichert Message-, Server-, Channel- und Author-ID, Sendezeit, Abrufzeit, Attachment-IDs, Emoji, Anzahl und gegebenenfalls Normal-/Super-Reaktionszahlen. Keine Liste reagierender Personen.
- Unicode-Emoji werden als Unicode-Zeichen gespeichert; ihre Darstellung hängt von der Schrift des Geräts ab. Bei benutzerdefinierten Emoji speichert der Bot Name, ID, Animationsstatus, CDN-Link und die PNG-/GIF-Bilddaten. Für Map-Bilder werden ausschliesslich Attachment-IDs gespeichert.
- Falls ein benutzerdefiniertes Emoji nicht geladen werden kann, bleiben Metadaten und Reaktionszahlen erhalten; das Programm meldet einen Fehler und ein erneuter Lauf versucht den Download erneut.
- Die Daten sind ein Snapshot des Abrufs. Wenn nachträglich eine Reaktion dazukommt oder entfernt wird, ist ein erneuter Lauf nötig.
- Keine Attachment-IDs gefunden? Message Content Intent, Bot-Berechtigung und Nachrichtenformat prüfen. Leere Ergebnisse können auch durch fehlende Verlaufsberechtigung entstehen. Ein reibungsloser Lauf beweist nicht, dass jede erwartete Nachricht vorliegt.
- Die SQLite-Datei enthält IDs anderer Personen und gehört nicht in ein öffentliches Repository. Für das Wrapped erzeugt `export_snapshot.py --db PFAD_ZUR_SQLITE --year 2026` einen JSON-Snapshot auf stdout. Dieser enthält Post-IDs, Zeitpunkte, Attachment-Referenzen und Reaktionszahlen, aber keine Autor-IDs, Nachrichtentexte oder Bilddateien. Das Wrapped verbindet Archivdaten und Snapshot anhand eindeutiger Attachment-IDs.

## Tests

```powershell
python -m unittest -v test_archive_bot test_export_snapshot
```

Die Tests verwenden eine temporäre In-Memory-Datenbank und simulierte Discord-Antworten. Sie benötigen keinen Token und kontaktieren Discord nicht.
