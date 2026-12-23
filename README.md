# Wiegen

Wiegen ist ein Schätzspiel für eine Gruppe. Die App führt auf einem gemeinsamen Handy durch die Partie und zeigt am Ende, wer am genauesten geschätzt hat.

## Lokal starten

Im Projektordner einen lokalen Webserver starten.

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Anschließend [die App im Browser öffnen](http://127.0.0.1:8000/).

## Auf GitHub Pages veröffentlichen

Im GitHub-Repository unter **Settings → Pages → Build and deployment** als Quelle **GitHub Actions** auswählen. Der Workflow läuft bei Änderungen auf `main` und lässt sich auf diesem Branch auch manuell starten. Nach erfolgreicher Bereitstellung zeigt **Settings → Pages** die URL der App an.
