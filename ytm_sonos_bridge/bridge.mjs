for (const k of ['log','warn','error','info']) { const o = console[k].bind(console); console[k] = (...a) => o(new Date().toISOString().slice(11,23), ...a); }
// bridge.mjs
// Makes a server show up as a cast target in the YouTube Music app and plays
// each track on Sonos through Home Assistant + Music Assistant.
//
// Install:  npm install yt-cast-receiver
// Start:    HA_URL=http://homeassistant.local:8123 HA_TOKEN=xxx \
//           SONOS_ENTITY=media_player.living_room node bridge.mjs

import YouTubeCastReceiver, { Player, Constants, DefaultLogger } from 'yt-cast-receiver';

import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';

// Inside a HA add-on: options from /data/options.json, API via Supervisor.
let opts = {};
try { opts = JSON.parse(readFileSync('/data/options.json', 'utf8')); } catch {}
const SUP = process.env.SUPERVISOR_TOKEN;
const HA_URL = process.env.HA_URL ?? (SUP ? 'http://supervisor/core' : 'http://homeassistant.local:8123');
const HA_TOKEN = process.env.HA_TOKEN ?? SUP;
const MEDIA_TEMPLATE = process.env.MEDIA_TEMPLATE ?? opts.media_template ?? 'ytmusic://track/{id}';
const TV_CODE = (process.env.TV_CODE ?? String(opts.tv_code ?? false)) === 'true';
const POLL_MS = 2000;

// List of cast targets: [{ entity, name, port }]. Falls back to the old
// single-player options (entity / device_name / port).
let PLAYERS = Array.isArray(opts.players) && opts.players.length ? opts.players : null;
if (!PLAYERS && (process.env.SONOS_ENTITY ?? opts.entity)) {
  PLAYERS = [{
    entity: process.env.SONOS_ENTITY ?? opts.entity,
    name: process.env.DEVICE_NAME ?? opts.device_name ?? 'Sonos (Bridge)',
    port: Number(process.env.PORT ?? opts.port ?? 8765),
  }];
}

// Find Sonos speakers in Music Assistant by itself
const AUTO = (process.env.AUTO_DISCOVER ?? String(opts.auto_discover ?? false)) === 'true';
const EXCLUDE = new Set((opts.exclude ?? []).map((e) => String(e).trim()));
const FIRST_PORT = 8765;
const RESCAN_MS = 5 * 60 * 1000;

if (!HA_TOKEN || (!PLAYERS && !AUTO)) {
  console.error(PLAYERS || AUTO
    ? 'No Home Assistant token found.'
    : 'No speakers set up yet. Open the Configuration tab, turn on "auto_discover" or add an entry under "players", and start the app again.');
  process.exit(1);
}

// ---------- Home Assistant helpers ----------
async function haService(entity, domain, service, data) {
  const res = await fetch(`${HA_URL}/api/services/${domain}/${service}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${HA_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ entity_id: entity, ...data }),
  });
  if (!res.ok) throw new Error(`${domain}.${service}: HTTP ${res.status} ${await res.text()}`);
}

async function haState(entity) {
  const res = await fetch(`${HA_URL}/api/states/${entity}`, {
    headers: { Authorization: `Bearer ${HA_TOKEN}` },
  });
  if (!res.ok) throw new Error(`state: HTTP ${res.status}`);
  return res.json();
}

// ---------- Player: translates cast commands into HA calls ----------
class SonosPlayer extends Player {
  #state = null;          // last known HA state
  #expectPlaying = false; // we started a track and wait for it to end
  #timer = null;
  #advancing = false;

  #entity;
  #name;

  #resync;               // MA plays a foreign track → go back to the YTM queue

  #blockedBy;            // while this entity (e.g. the TV) is on: no casting

  constructor(entity, name, resync = false, blockedBy = '') {
    super();
    this.#entity = entity;
    this.#name = name;
    this.#resync = !!resync;
    this.#blockedBy = String(blockedBy ?? '').trim();
    this.#timer = setInterval(() => this.#poll().catch((e) => console.warn(`[${this.#name}] ${e.message}`)), POLL_MS);
  }

  #lastPos = 0;           // last position seen while playing
  #currentId = null;      // video ID that is playing now
  // Mirror of the Music Assistant queue around the current track:
  #maAhead = [];          // IDs queued after the current one (in order)
  #maBehind = [];         // IDs already played before the current one
  #autoAdvanceTo = null;  // MA moved on by itself (crossfade) → don't restart
  #stopTimer = null;      // deferred stop, cancelled if a play follows

  #settleUntil = 0;       // ignore track changes seen right after our own skip
  #seenNext = 0;          // polls in a row that showed the queued next track
  #idleEnded = 0;         // polls in a row: track over, queued next not starting
  #started = false;       // current track was really seen playing
  #deadSkips = 0;         // unplayable tracks skipped in a row
  #playNo = 0;            // counts play requests; an older one gives way
  #foreign = 0;           // polls in a row showing a track that is not ours
  #elsewhere = false;     // speaker plays TV sound, line-in or radio

  #volumeHold = 0;        // until then trust the volume set by the app
  #volumeWanted = null;   // newest volume from the app, not sent yet
  #volumeBusy = null;     // running volume transfer to HA

  get #queuedNextId() { return this.#maAhead[0] ?? null; }

  async #poll() {
    const prev = this.#state?.state;
    const wasPlaying = prev === 'playing';
    if (wasPlaying) this.#lastPos = await this.doGetPosition();
    const fresh = await haState(this.#entity);
    const oldVol = await this.doGetVolume();
    const hadState = !!this.#state;
    this.#state = fresh;
    // The app just moved the slider: keep its value until HA has caught up.
    if (hadState && Date.now() < this.#volumeHold) this.#setLocalVolume(oldVol);
    else if (hadState) await this.#reportVolume(oldVol);
    const now = this.#state.state;
    const S = Constants.PLAYER_STATUSES;

    // Music Assistant moved to the pre-queued track (crossfade) → move the
    // YTM queue along without restarting playback.
    const cid = String(this.#state.attributes?.media_content_id ?? '');
    const nextId = this.#queuedNextId;
    const settled = Date.now() >= this.#settleUntil && !this.#stopTimer;
    if (now === 'playing' && this.#currentId && cid.includes(this.#currentId)) {
      this.#started = true;
      this.#deadSkips = 0;
      // Our track plays again after the speaker was used for something else.
      if (settled && !this.#advancing && !this.#expectPlaying) {
        this.#expectPlaying = true;
        if (this.status === S.PAUSED) await this.notifyExternalStateChange(S.PLAYING);
      }
    }

    // The speaker plays something that is no track at all (TV sound over HDMI,
    // line-in, radio): somebody uses it for something else. Never take it back.
    const ours = [this.#currentId, ...this.#maAhead, ...this.#maBehind].filter(Boolean);
    this.#elsewhere = now === 'playing' && !!cid && !cid.includes('://track/')
        && !ours.some((id) => cid.includes(id));
    if (settled && this.#elsewhere) {
      if (this.#expectPlaying) {
        console.log(`[${this.#name}] ⏸ speaker is used for something else (${cid}), hands off`);
      }
      this.#expectPlaying = false;
      this.#seenNext = this.#foreign = this.#idleEnded = 0;
      if (this.status === S.PLAYING) await this.notifyExternalStateChange(S.PAUSED);
      return;
    }

    const onNext = settled && nextId && now === 'playing' && cid.includes(nextId)
        && !cid.includes(this.#currentId);
    // MA may flash the next track for a moment while skipping → confirm twice.
    this.#seenNext = onNext ? this.#seenNext + 1 : 0;
    if (this.#seenNext >= 2 && !this.#advancing) {
      this.#seenNext = 0;
      this.#advancing = true;
      this.#autoAdvanceTo = nextId;
      try {
        await this.next();
      } finally {
        this.#autoAdvanceTo = null;
        this.#advancing = false;
      }
      return;
    }

    // MA plays a track that is not from the YTM queue (e.g. "Don't stop the
    // music" filled up the queue) → go back to the next track of the YTM queue.
    const foreign = this.#resync && settled && now === 'playing' && this.#expectPlaying
        && this.#currentId && cid && !ours.some((id) => cid.includes(id))
        && !this.#advancing && this.status === S.PLAYING;
    this.#foreign = foreign ? this.#foreign + 1 : 0;
    if (this.#foreign >= 3) {
      this.#foreign = 0;
      console.warn(`[${this.#name}] ⤺ foreign track in Music Assistant (${cid}), back to the YTM queue`);
      this.#maAhead = [];
      this.#advancing = true;
      try { await this.next(); } finally { this.#advancing = false; }
      return;
    }

    // Track is over (or never started) because MA could not load a song:
    // go on with the next one instead of standing still.
    if (settled && now === 'idle' && this.#expectPlaying && !this.#advancing
        && this.status === S.PLAYING) {
      const d = this.#state.attributes?.media_duration ?? 0;
      const over = this.#started && nextId && d > 0 && this.#lastPos >= d - 6;
      this.#idleEnded = (over || !this.#started) ? this.#idleEnded + 1 : 0;
      if (this.#idleEnded >= (over ? 2 : 6) && this.#deadSkips < 3) {
        console.warn(`[${this.#name}] ⤼ song could not be played, going on`);
        this.#idleEnded = 0;
        this.#deadSkips++;
        this.#maAhead = [];
        this.#advancing = true;
        try { await this.next(); } finally { this.#advancing = false; }
        return;
      }
    } else {
      this.#idleEnded = 0;
    }

    if (wasPlaying && (now === 'idle' || now === 'off')) {
      // Music Assistant reports "idle" on pause too, so only treat it as the
      // end of a track when the position was close to the end.
      const dur = this.#state.attributes?.media_duration ?? 0;
      const ended = dur > 0 && this.#lastPos >= dur - 6;
      if (ended && this.#expectPlaying && !this.#queuedNextId && !this.#advancing) {
        this.#advancing = true;
        this.#expectPlaying = false;
        try {
          await this.pause();
          await this.next();
        } finally {
          this.#advancing = false;
        }
      } else if (!ended) {
        await this.notifyExternalStateChange(S.PAUSED);
      }
      return;
    }

    // Someone paused/resumed directly in Sonos/HA → tell the YTM app
    if (prev && prev !== now) {
      if (now === 'paused') await this.notifyExternalStateChange(S.PAUSED);
      else if (now === 'playing') await this.notifyExternalStateChange(S.PLAYING);
    }
  }

  // True while the TV is on. Music of this cast that is already playing may go on.
  async #blocked() {
    if (!this.#blockedBy) return false;
    try {
      const [tv, me] = await Promise.all([haState(this.#blockedBy), haState(this.#entity)]);
      if (['off', 'standby', 'unavailable', 'unknown'].includes(tv.state)) return false;
      const cid = String(me.attributes?.media_content_id ?? '');
      const ours = [this.#currentId, ...this.#maAhead, ...this.#maBehind].filter(Boolean);
      if (me.state === 'playing' && ours.some((id) => cid.includes(id))) return false;
    } catch (e) {
      console.warn(`[${this.#name}] blocked_by: ${e.message}`);
      return false; // better play than be stuck because of a wrong entity
    }
    console.log(`[${this.#name}] 🔒 ${this.#blockedBy} is on, casting is blocked`);
    return true;
  }

  #mediaId(id) { return MEDIA_TEMPLATE.replace('{id}', id); }

  // Make sure the track after `id` in the YTM queue is next in MA, so MA can
  // crossfade into it and a skip is instant.
  async #queueFollowing(id, attempt = 1) {
    const ids = this.queue?.videoIds ?? [];
    const i = ids.indexOf(id);
    const nextId = i >= 0 ? ids[i + 1] : undefined;
    if (!nextId || this.#maAhead[0] === nextId) return;
    try {
      await haService(this.#entity, 'music_assistant', 'play_media', {
        media_id: this.#mediaId(nextId),
        enqueue: 'next',
      });
      if (this.#currentId !== id) return;
      this.#maAhead.unshift(nextId);
      console.log(`[${this.#name}] ⏭ queued ${nextId}`);
    } catch (e) {
      console.warn(`[${this.#name}] could not queue next (${nextId}, attempt ${attempt}): ${e.message}`);
      if (attempt < 3) setTimeout(() => {
        if (this.#currentId === id) this.#queueFollowing(id, attempt + 1);
      }, 5000);
    }
  }

  // MA moved one track forward (crossfade or next_track).
  #stepForward() {
    if (this.#currentId) this.#maBehind.push(this.#currentId);
    this.#currentId = this.#maAhead.shift() ?? null;
    this.#expectPlaying = true;
  }

  async doPlay(video, position) {
    if (!this.#autoAdvanceTo && await this.#blocked()) {
      this.#playNo++;
      this.#expectPlaying = false;
      return false;
    }
    this.#seenNext = 0;
    this.#idleEnded = 0;
    this.#started = false;
    this.#settleUntil = Date.now() + 5000;
    try {
      return await this.#startTrack(video, position);
    } finally {
      this.#settleUntil = Date.now() + 5000;
    }
  }

  async #startTrack(video, position) {
    // The app sends stop() before every play(); skip that stop.
    if (this.#stopTimer) { clearTimeout(this.#stopTimer); this.#stopTimer = null; }

    // Already playing via crossfade: only update bookkeeping.
    if (this.#autoAdvanceTo && video.id === this.#autoAdvanceTo) {
      console.log(`[${this.#name}] ↪ ${video.id} (crossfaded)`);
      this.#stepForward();
      await this.#queueFollowing(video.id);
      return true;
    }
    // Always start the wanted track directly: Sonos sometimes ignores
    // next/previous and plays the old song to its end.
    const no = ++this.#playNo;
    this.#currentId = video.id;
    this.#maAhead = [];
    this.#maBehind = [];
    await new Promise((r) => setTimeout(r, 400)); // several quick skips → only the last
    if (no !== this.#playNo) return true;
    const mediaId = this.#mediaId(video.id);
    console.log(`[${this.#name}] ▶ ${video.id} → ${mediaId}`);
    try {
      // MA sometimes fails to find a song for a moment → try up to 3 times.
      for (let attempt = 1; ; attempt++) {
        this.#settleUntil = Date.now() + 30000; // no track checks while loading
        try {
          await haService(this.#entity, 'music_assistant', 'play_media', {
            media_id: mediaId,
            enqueue: 'replace',
            radio_mode: false, // queue is managed by the YTM app, not MA
          });
          break;
        } catch (e) {
          if (no !== this.#playNo) return true;
          if (attempt >= 3) throw e;
          console.warn(`[${this.#name}] ↻ ${video.id} attempt ${attempt} failed, trying again: ${e.message}`);
          await new Promise((r) => setTimeout(r, 1500));
          if (no !== this.#playNo) return true;
        }
      }
    } catch (e) {
      if (no !== this.#playNo) return true;
      console.warn(`[${this.#name}] ⤼ ${video.id} could not be played: ${e.message}`);
      this.#expectPlaying = false;
      if (this.#deadSkips++ >= 3) return false;
      setTimeout(() => {
        if (no === this.#playNo) this.next().catch((x) => console.warn(`[${this.#name}] ${x.message}`));
      }, 300);
      return true;
    }
    if (no !== this.#playNo) return true;
    if (position > 1) {
      await new Promise((r) => setTimeout(r, 1500));
      if (no !== this.#playNo) return true;
      await haService(this.#entity, 'media_player', 'media_seek', { seek_position: position });
    }
    this.#expectPlaying = true;
    await this.#queueFollowing(video.id);
    // Tell the app position and length of the new track, not of the old one.
    for (let i = 0; i < 8 && no === this.#playNo; i++) {
      this.#state = await haState(this.#entity);
      if (this.#state.state === 'playing'
          && String(this.#state.attributes?.media_content_id).includes(video.id)) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    if (no === this.#playNo && position > 1) this.#setPosition(position);
    return true;
  }

  #setPosition(position) {
    if (!this.#state) return;
    this.#state = { ...this.#state, attributes: { ...this.#state.attributes,
      media_position: position, media_position_updated_at: new Date().toISOString() } };
  }

  async doPause()  { if (this.#autoAdvanceTo) return true; await haService(this.#entity, 'media_player', 'media_pause', {}); return true; }
  async doResume() { if (await this.#blocked()) return false; await haService(this.#entity, 'media_player', 'media_play', {});  return true; }
  async doStop()   {
    if (this.#autoAdvanceTo) return true;
    // Deferred: the app calls stop() right before every play(). Only really
    // stop if no play follows within 1.5 s.
    if (this.#stopTimer) clearTimeout(this.#stopTimer);
    this.#stopTimer = setTimeout(async () => {
      this.#stopTimer = null;
      this.#playNo++;
      this.#expectPlaying = false;
      this.#maAhead = [];
      this.#maBehind = [];
      this.#currentId = null;
      if (this.#elsewhere) return; // don't cut off the TV sound
      try { await haService(this.#entity, 'media_player', 'media_stop', {}); }
      catch (e) { console.warn(`[${this.#name}] stop: ${e.message}`); }
    }, 1500);
    return true;
  }
  async doSeek(position) {
    await haService(this.#entity, 'media_player', 'media_seek', { seek_position: position });
    this.#setPosition(position);
    return true;
  }

  #setLocalVolume({ level, muted }) {
    if (!this.#state) return;
    this.#state = { ...this.#state, attributes: { ...this.#state.attributes,
      volume_level: level / 100, is_volume_muted: muted } };
  }

  // Volume was changed on the speaker, in Sonos or in HA → tell the YTM app.
  async #reportVolume(old) {
    const vol = await this.doGetVolume();
    if (vol.level === old.level && vol.muted === old.muted) return;
    const current = await this.getState();
    this.emit('state', { current, previous: { ...current, volume: old } });
  }

  async doSetVolume(volume) {
    // Remember it at once, otherwise the app is told the old volume and the
    // slider jumps back. Quick key presses: only the newest value is sent.
    this.#volumeHold = Date.now() + 3000;
    this.#setLocalVolume(volume);
    this.#volumeWanted = volume;
    this.#volumeBusy ??= this.#sendVolume().finally(() => { this.#volumeBusy = null; });
    await this.#volumeBusy;
    return true;
  }

  async #sendVolume() {
    while (this.#volumeWanted) {
      const { level, muted } = this.#volumeWanted;
      this.#volumeWanted = null;
      try {
        await haService(this.#entity, 'media_player', 'volume_set', { volume_level: level / 100 });
        await haService(this.#entity, 'media_player', 'volume_mute', { is_volume_muted: muted });
      } catch (e) {
        console.warn(`[${this.#name}] volume: ${e.message}`);
        this.#volumeHold = 0;
      }
    }
    if (this.#volumeHold) this.#volumeHold = Date.now() + 1500;
  }

  async doGetVolume() {
    const a = this.#state?.attributes ?? {};
    return { level: Math.round((a.volume_level ?? 0.3) * 100), muted: !!a.is_volume_muted };
  }

  async doGetPosition() {
    const a = this.#state?.attributes ?? {};
    if (a.media_position == null) return 0;
    let pos = a.media_position;
    if (this.#state.state === 'playing' && a.media_position_updated_at) {
      pos += (Date.now() - Date.parse(a.media_position_updated_at)) / 1000;
    }
    return pos;
  }

  async doGetDuration() {
    return this.#state?.attributes?.media_duration ?? 0;
  }
}

// ---------- Start ----------
// The library gives up for good when YouTube is out of reach for a minute or two.
// Then a fresh receiver is built, again and again until YouTube answers.
const RETRY_FIRST_MS = Number(process.env.RETRY_FIRST_MS ?? 10 * 1000);
const RETRY_MAX_MS = 5 * 60 * 1000;
const STUCK_MS = Number(process.env.STUCK_MS ?? 2 * 60 * 1000);
const speakers = [];

// Library logger that also notices when a session is lost and never comes back.
class WatchLogger extends DefaultLogger {
  #lost = new Map();
  #onStuck;
  constructor(onStuck) { super(); this.#onStuck = onStuck; }
  error(...msg) {
    super.error(...msg);
    const app = /\((.+?)\) RPC connection terminated/.exec(String(msg[0]))?.[1];
    if (app && !this.#lost.has(app)) this.#lost.set(app, setTimeout(this.#onStuck, STUCK_MS));
  }
  debug(...msg) {
    super.debug(...msg);
    const app = /\((.+?)\) Session established/.exec(String(msg[0]))?.[1];
    if (app) { clearTimeout(this.#lost.get(app)); this.#lost.delete(app); }
  }
  clear() { for (const t of this.#lost.values()) clearTimeout(t); this.#lost.clear(); }
}

async function startSpeaker(cfg) {
  const player = new SonosPlayer(cfg.entity, cfg.name, cfg.resync, cfg.blocked_by);
  const speaker = { ...cfg, player, receiver: null, tries: 0 };
  speakers.push(speaker);
  await connect(speaker);
}

async function connect(speaker) {
  const { entity, name, port, player } = speaker;
  let done = false; // this receiver is given up, a new one takes over
  let since = 0;
  const again = async (why) => {
    if (done || stopping) return;
    done = true;
    logger.clear();
    if (since && Date.now() - since > RETRY_MAX_MS) speaker.tries = 0;
    const wait = Math.min(RETRY_FIRST_MS * 2 ** speaker.tries++, RETRY_MAX_MS);
    console.warn(`[${name}] ${why}, trying again in ${Math.round(wait / 1000)} s`);
    // Free the port in case the library did not finish cleaning up.
    if (receiver.status === Constants.STATUSES.RUNNING) await receiver.stop().catch(() => {});
    setTimeout(() => { if (!stopping) connect(speaker); }, wait);
  };
  const logger = new WatchLogger(() => again('connection to YouTube is stuck'));
  const receiver = new YouTubeCastReceiver(player, {
    app: { resetPlayerOnDisconnectPolicy: 'allExplicitlyDisconnected' },
    device: { name, screenName: name },
    dial: { port: Number(port) },
    dataStore: false,
    logger,
  });
  speaker.receiver = receiver;
  receiver.on('senderConnect', (s) => console.log(`[${name}] Connected: ${s.name ?? 'sender'}`));
  receiver.on('senderDisconnect', (s, implicit) =>
    console.log(`[${name}] Disconnected${implicit ? ' (out of range)' : ''}`));
  receiver.on('terminate', () => again('connection to YouTube lost'));
  try {
    await receiver.start();
  } catch (e) {
    return again(`could not be started (${e.message})`);
  }
  if (done) return;
  since = Date.now();
  // Optional: pairing with a TV code (the code changes every few minutes)
  if (TV_CODE) {
    const pairing = receiver.getPairingCodeRequestService();
    pairing.on('response', (code) => {
      const pretty = String(code).trim().replace(/(\d{3})(?=\d)/g, '$1 ');
      console.log(`[${name}] TV code: ${pretty}`);
      haService(undefined, 'persistent_notification', 'create', {
        notification_id: `ytm_bridge_tvcode_${port}`,
        title: `YouTube TV code: ${name}`,
        message: `**${pretty}**\n\nYouTube Music → cast icon → "Link with TV code". The code changes every few minutes.`,
      }).catch((e) => console.error(`[${name}] TV code notification failed: ${e.message}`));
    });
    pairing.on('error', (e) => console.error(`[${name}] TV code error: ${e?.message ?? e}`));
    pairing.start();
  }
  console.log(`"${name}" (${entity}) is ready as a cast target on port ${port}.`);
}

let stopping = false;
for (const p of PLAYERS ?? []) await startSpeaker(p);

// ---------- Automatic discovery ----------
const DISCOVER_TEMPLATE = `{% set ns = namespace(l=[]) %}
{% for e in integration_entities('music_assistant') if e.startswith('media_player.')
   and states[e] is not none and states(e) not in ['unavailable', 'unknown']
   and (device_attr(e, 'manufacturer') or '') | lower == 'sonos' %}
{% set ns.l = ns.l + [{'entity': e, 'name': state_attr(e, 'friendly_name') or e}] %}
{% endfor %}{{ ns.l | to_json }}`;

const usedEntities = new Set((PLAYERS ?? []).map((p) => p.entity));
const usedNames = new Set((PLAYERS ?? []).map((p) => p.name));
const usedPorts = new Set((PLAYERS ?? []).map((p) => Number(p.port)));

async function findSonos() {
  const res = await fetch(`${HA_URL}/api/template`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${HA_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ template: DISCOVER_TEMPLATE }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${await res.text()}`);
  const list = JSON.parse(await res.text());
  return list.sort((x, y) => (x.entity < y.entity ? -1 : 1));
}

const portIsFree = (port) => new Promise((resolve) => {
  const srv = createServer();
  srv.once('error', () => resolve(false));
  srv.listen(port, () => srv.close(() => resolve(true)));
});

async function nextPort() {
  for (let port = FIRST_PORT; port < FIRST_PORT + 200; port++) {
    if (!usedPorts.has(port) && await portIsFree(port)) return port;
  }
  throw new Error('no free port found');
}

let hinted = false;
async function discover() {
  // Look more often at first: Music Assistant may still be starting.
  let wait = process.uptime() < 300 ? 30000 : RESCAN_MS;
  try {
    for (const { entity, name: wanted } of await findSonos()) {
      if (usedEntities.has(entity) || EXCLUDE.has(entity)) continue;
      let name = wanted;
      for (let n = 2; usedNames.has(name); n++) name = `${wanted} ${n}`;
      const port = await nextPort();
      usedEntities.add(entity);
      usedNames.add(name);
      usedPorts.add(port);
      console.log(`Found "${name}" (${entity})`);
      await startSpeaker({ entity, name, port, resync: false });
    }
    if (!usedEntities.size) {
      wait = 15000;
      if (!hinted) console.log('No Sonos speakers found in Music Assistant yet, still looking ...');
      hinted = true;
    }
  } catch (e) {
    wait = 15000;
    console.warn(`Search for speakers failed, trying again: ${e.message}`);
  }
  setTimeout(discover, wait);
}
if (AUTO) await discover();

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    stopping = true;
    await Promise.allSettled(speakers.map((s) => s.receiver?.stop()));
    process.exit(0);
  });
}
