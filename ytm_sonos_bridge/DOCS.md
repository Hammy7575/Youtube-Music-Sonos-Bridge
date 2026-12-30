# YTM Sonos Bridge

*[Deutsche Anleitung weiter unten](#deutsch)*

Your speakers appear in the cast list of the YouTube Music app. The bridge takes
the tracks from the app and plays them through Music Assistant.

## What you need

- Home Assistant OS or Supervised
- **Music Assistant** (app and integration) with your speakers in it
- **YouTube Music** set up as a music provider in Music Assistant and working there
- Phone and Home Assistant in the same network. Between VLANs the speakers do
  not show up unless SSDP/multicast is forwarded.

Try this first: play a YouTube Music track on the speaker in Music Assistant.
If that does not work, the bridge will not work either.

## Start

Install the app and start it. It finds all **Sonos** speakers in Music Assistant
and gives them the name they have in Home Assistant. The log shows one line per speaker:
`"Living room" (media_player.living_room) is ready as a cast target on port 8765.`

Then close the YouTube Music app completely, open it again and tap the cast icon.

To keep a speaker out of the list, add its entity under `exclude`.

## Set up speakers by hand

You need this for speakers from other brands, for your own names, or for `resync`.
Entries made by hand take priority over the automatic ones.

1. Go to **Settings > Devices & services > Music Assistant** and open your speaker.
   Note its media player entity, for example `media_player.living_room`.
   Speakers often exist twice in Home Assistant (from the Sonos integration and
   from Music Assistant). **Use the one from Music Assistant.**
2. Open the **Configuration** tab of this app and add one entry per speaker:

   ```yaml
   media_template: "ytmusic://track/{id}"
   tv_code: false
   auto_discover: true
   exclude: []
   players:
     - entity: media_player.living_room
       name: Living room
       port: 8765
       resync: true
     - entity: media_player.kitchen
       name: Kitchen
       port: 8766
   ```

3. Save and restart the app.

| Option | Meaning |
|---|---|
| `auto_discover` | Adds all Sonos speakers from Music Assistant. New ones show up within about five minutes. |
| `exclude` | List of entities that should not appear in the cast list |
| `entity` | Media player from Music Assistant |
| `name` | Name in the cast list, free choice |
| `port` | Any free port, **different for each speaker** |
| `resync` | Optional. Returns to your queue when Music Assistant plays other tracks. If another track is started directly in Music Assistant during a cast, it is replaced. TV sound, line-in and radio are left alone. |
| `blocked_by` | Optional. A device that locks the speaker while it is on, for example `media_player.tv`. Casts are refused until it is off. Music that is already playing goes on. |
| `media_template` | How a track is found in Music Assistant, `{id}` is the video ID |
| `tv_code` | Shows a pairing code per speaker. Pairing is lost when the app restarts. |

## Problems

**The speakers are gone after an internet outage.** The bridge signs in again by itself.
It can take up to five minutes once the internet is back. Then close the YouTube Music
app completely and open it again.

**The speaker is not in the cast list.** Look in the log whether it was found. It
must be available in Music Assistant. Check that the phone is in the same
network and not on VPN, and that each speaker has its own port.

**"The requested media item could not be found" for every track.** Your YouTube
Music provider has its own ID. Play a YouTube Music track in Music Assistant, open
**Developer tools > States** and look at `media_content_id` of the speaker, for
example `ytmusic--AbCd1234://track/...`. Enter the part before the track ID as
`media_template`: `ytmusic--AbCd1234://track/{id}`

**Single tracks are skipped.** Music Assistant could not load them. The bridge
tries three times and then goes on.

**Other tracks are played.** Turn off "Don't stop the music" for the speaker in
Music Assistant, or set `resync: true`.

**The volume keys do nothing.** The phone drops the connection when the app is in
the background for a while. Open the app again. The music keeps playing.

---

<a id="deutsch"></a>

# Deutsch

Deine Lautsprecher erscheinen in der Cast-Liste der YouTube-Music-App. Die Bridge
übernimmt die Titel aus der App und spielt sie über Music Assistant ab.

## Was du brauchst

- Home Assistant OS oder Supervised
- **Music Assistant** (App und Integration) mit deinen Lautsprechern
- **YouTube Music** als Musikquelle in Music Assistant, dort schon funktionierend
- Handy und Home Assistant im selben Netz. Über VLANs hinweg tauchen die
  Lautsprecher nur auf, wenn SSDP/Multicast weitergeleitet wird.

Probier zuerst: Spiel in Music Assistant einen Titel von YouTube Music auf dem
Lautsprecher ab. Geht das nicht, geht auch die Bridge nicht.

## Starten

Installier die App und starte sie. Sie findet alle **Sonos**-Lautsprecher in Music
Assistant und übernimmt deren Namen aus Home Assistant. Im Log steht für jeden
Lautsprecher eine Zeile mit `is ready as a cast target`.

Danach die YouTube-Music-App ganz schließen, neu öffnen und auf das Cast-Symbol tippen.

Soll ein Lautsprecher nicht in der Liste stehen, trag seine Entität bei `exclude` ein.

## Lautsprecher von Hand einrichten

Das brauchst du für andere Marken, für eigene Namen oder für `resync`. Eigene
Einträge haben Vorrang vor den automatischen.

1. Öffne unter **Einstellungen > Geräte & Dienste > Music Assistant** deinen
   Lautsprecher und notier dir die Media-Player-Entität, z. B.
   `media_player.wohnzimmer`. Oft gibt es Lautsprecher doppelt (von der
   Sonos-Integration und von Music Assistant). **Nimm den von Music Assistant.**
2. Trag im Reiter **Konfiguration** dieser App jeden Lautsprecher ein:

   ```yaml
   media_template: "ytmusic://track/{id}"
   tv_code: false
   auto_discover: true
   exclude: []
   players:
     - entity: media_player.wohnzimmer
       name: Wohnzimmer
       port: 8765
       resync: true
     - entity: media_player.kueche
       name: Küche
       port: 8766
   ```

3. Speichern und die App neu starten.

| Option | Bedeutung |
|---|---|
| `auto_discover` | Fügt alle Sonos-Lautsprecher aus Music Assistant hinzu. Neue kommen nach etwa fünf Minuten dazu. |
| `exclude` | Liste der Entitäten, die nicht in der Cast-Liste erscheinen sollen |
| `entity` | Media Player von Music Assistant |
| `name` | Name in der Cast-Liste, frei wählbar |
| `port` | Freier Port, **für jeden Lautsprecher ein anderer** |
| `resync` | Optional. Springt zurück zu deiner Liste, wenn Music Assistant andere Titel spielt. Startet während des Castens ein anderer Titel direkt in Music Assistant, wird er ersetzt. Fernsehton, Line-in und Radio bleiben unberührt. |
| `blocked_by` | Optional. Ein Gerät, das den Lautsprecher sperrt, solange es an ist, z. B. `media_player.fernseher`. Casten wird abgelehnt, bis es aus ist. Bereits laufende Musik läuft weiter. |
| `media_template` | So wird ein Titel in Music Assistant gefunden, `{id}` ist die Video-ID |
| `tv_code` | Zeigt je Lautsprecher einen Kopplungscode. Nach einem Neustart der App ist die Kopplung weg. |

## Probleme

**Der Lautsprecher fehlt in der Cast-Liste.** Schau im Log, ob er gefunden wurde. Er
muss in Music Assistant verfügbar sein. Ist das Handy im selben Netz und
nicht im VPN? Hat jeder Lautsprecher einen eigenen Port?

**„The requested media item could not be found“ bei jedem Titel.** Deine
YouTube-Music-Quelle hat eine eigene Kennung. Spiel in Music Assistant einen Titel
von YouTube Music ab und schau unter **Entwicklerwerkzeuge > Zustände** beim
Lautsprecher auf `media_content_id`, z. B. `ytmusic--AbCd1234://track/...`. Trag
als `media_template` dann `ytmusic--AbCd1234://track/{id}` ein.

**Einzelne Titel werden übersprungen.** Music Assistant konnte sie nicht laden.
Die Bridge versucht es dreimal und macht dann weiter.

**Es laufen fremde Titel.** Schalte in Music Assistant beim Lautsprecher „Don't
stop the music“ aus oder setz `resync: true`.

**Die Lautstärketasten reagieren nicht.** Das Handy trennt die Verbindung, wenn
die App länger im Hintergrund ist. Öffne die App wieder. Die Musik läuft weiter.
