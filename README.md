# YTM Sonos Bridge for Home Assistant

Cast from the **YouTube Music app** to **Sonos** (or other speakers in Music Assistant).
Each speaker appears in the cast list under the name you choose.

*Deutsch: Mit dieser App erscheinen deine Lautsprecher in der Cast-Liste von YouTube
Music. Die Anleitung auf Deutsch steht in der [Dokumentation](ytm_sonos_bridge/DOCS.md#deutsch).*

## Features

- Several speakers, set up in the app configuration
- Queue, skip, seek and volume from the YouTube Music app
- Music keeps playing when the phone goes to sleep
- Returns to your queue when Music Assistant adds other tracks (optional)

## Requirements

Home Assistant OS or Supervised, and Music Assistant with YouTube Music as a provider.

## Installation

[![Add repository to Home Assistant](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2FHammy7575%2FYoutube-Music-Sonos-Bridge)

1. Click the button, or add `https://github.com/Hammy7575/Youtube-Music-Sonos-Bridge`
   as a repository in the app store of Home Assistant.
2. Install **YTM Sonos Bridge**. The first installation takes a few minutes.
3. Add your speakers in the **Configuration** tab. See the
   [documentation](ytm_sonos_bridge/DOCS.md).
4. Start the app and tap the cast icon in YouTube Music.

## Good to know

This is a hobby project. It is not affiliated with Google, YouTube, Sonos or Music
Assistant. It uses interfaces that YouTube does not document, so it can stop working
when YouTube changes something. It was tested with Sonos speakers only.

## Credits

Built on [yt-cast-receiver](https://github.com/patrickkfkan/yt-cast-receiver) (MIT)
by Patrick Kan. The code was written with the help of Claude.

## License

[MIT](LICENSE)
