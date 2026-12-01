# mahlzeit – persönliches Ernährungstagebuch

Eine lokal betriebene Web-App mit SQLite, deutscher Oberfläche und serverseitiger Anbindung einer OpenAI-kompatiblen Chat-Completions-API. Node.js 24 oder neuer ist erforderlich. Es sind keine npm-Pakete erforderlich.

## GitHub Pages und iPhone

Lade die Dateien aus dem GitHub-Pages-Paket in das Hauptverzeichnis des Repositorys. In GitHub unter Settings → Pages veröffentlicht der Branch main aus /(root). Öffne anschließend die veröffentlichte URL in Safari und wähle Teilen → Zum Home-Bildschirm. Ein Computer oder Node-Server muss dafür nicht laufen.

Die Daten der GitHub-Pages-Version bleiben im Browser auf dem jeweiligen Gerät und werden nicht mit GitHub oder anderen Geräten synchronisiert. Vorhandene Einträge lassen sich über Einstellungen → Daten exportieren aus der alten Version und über Daten importieren auf dem iPhone übernehmen. Der Export enthält keinen API-Schlüssel.

Für KI auf dem iPhone trage unter Einstellungen die Base-URL, deinen Modellnamen und deinen Schlüssel ein. NanoGPT verwendet https://api.nano-gpt.com/api/v1. Die Anfrage geht vom geöffneten Browser direkt an den Anbieter. Der Schlüssel wird lokal verschlüsselt gespeichert und der Website-Quellcode enthält ihn nicht. Andere Anbieter müssen Anfragen aus dem Browser erlauben. Die lokale SQLite-Version kann weiterhin separat genutzt werden.

## Lokal mit Node starten

1. Node.js 24 oder neuer installieren.
2. In diesem Ordner `node server.js` ausführen.
3. Auf demselben Computer `http://localhost:3000` öffnen.
4. Unter Einstellungen API-Base-URL, Modell und API-Schlüssel eintragen und speichern. Danach die gespeicherte Verbindung testen. Base-URL ohne `/chat/completions` angeben.

SQLite legt `data.sqlite` automatisch im Projektordner an. Der Schlüssel zur Verschlüsselung des API-Schlüssels liegt in `.secret-key` im selben Ordner. Beide Dateien sicher aufbewahren und nicht veröffentlichen; sie getrennt zu speichern bietet stärkeren Schutz. Der JSON-Export enthält keinen API-Schlüssel. Die App lauscht nur auf localhost und ist für einen einzelnen lokalen Nutzer ausgelegt. Eine öffentliche Bereitstellung benötigt zusätzliche Authentifizierung, TLS und eine geeignete Schlüsselverwaltung.

## Benutzung

Erfassen über Texteingabe oder die browserspezifische deutsche Spracherkennung. Die KI benötigt eine konfigurierte API und gibt geschätzte Werte zurück. Gespeicherte Produkte können bearbeitet und als bestätigt gespeichert werden. Tagebucheinträge speichern einen eigenen Nährwert-Snapshot. Die KI ordnet gespeicherte Produkte anhand ihrer ID zu; bei mehrdeutigen Varianten sollte die Zuordnung geprüft werden. KI-Ausgaben sind Schätzungen und keine verifizierte Nährwertdatenbank.

Einheiten beziehen sich auf die eingegebenen Nährwerte pro Einheit. Für Nährwerte pro 100 g z. B. Einheit `Portion à 100 g` und Menge 2,5 für 250 g verwenden. Export und Import sind in den Einstellungen verfügbar; Import ersetzt die vorhandenen Datensätze.

Die optionale PWA-Installation hängt vom Browser ab. Die App benötigt den lokalen Server; sie ist nicht offline-fähig. Spracheingabe hängt von der Browserunterstützung ab.

## iPhone und iPad

Die Oberfläche berücksichtigt iOS-Sicherheitsabstände und enthält ein Home-Bildschirm-Icon. In Safari kann sie über „Teilen“ → „Zum Home-Bildschirm“ hinzugefügt werden, sobald sie über eine für das iPhone erreichbare HTTPS-Adresse bereitgestellt wird. Die mitgelieferte lokale Standardkonfiguration lauscht ausschließlich auf dem Computer unter localhost; diese Adresse ist vom iPhone aus nicht erreichbar. Für einen sicheren Zugriff von einem anderen Gerät sind eine geschützte Bereitstellung mit HTTPS und Authentifizierung erforderlich. Die iOS-Anpassung wurde nicht auf einem echten iPhone getestet.
