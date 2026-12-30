# Changelog

## 1.2.1

- Fixed: after an internet outage the speakers stayed away from the cast list until the
  app was restarted. The bridge now signs in again by itself (first try after 10
  seconds, then less and less often, at least every five minutes).
- Fixed: the app no longer stops when there is no internet at startup

## 1.2.0

- New: `blocked_by` locks a speaker while another device, such as the TV, is on

## 1.1.1

- Fixed: with `resync` on, music started again by itself when the speaker switched
  to TV sound (HDMI eARC). The bridge now leaves the speaker alone when it plays TV
  sound, line-in or radio.
- Fixed: ending the cast no longer stops the TV sound

## 1.1.0

- New: finds all Sonos speakers in Music Assistant by itself (option `auto_discover`)
- New: `exclude` keeps speakers out of the cast list
- Speakers entered by hand still work and take priority

## 1.0.0

First public version.

- Several speakers, each with its own name in the cast list
- Music keeps playing when the phone goes to sleep
- Volume works in both directions
- Tracks that fail to load are tried up to three times
- Optional: return to your YouTube Music queue when Music Assistant adds other tracks
- Optional: pairing with a TV code
