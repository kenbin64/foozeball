const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 5;
const AVATARS = ['🐯', '🦊', '🐺', '🦅', '🐻', '🤖', '⚽', '🏆'];
const ROOM_TTL = 24 * 60 * 60 * 1000;
const MAX_BODY = 12_000;
const MAX_WS_MESSAGE = 48_000;

const json = (status, value) => new Response(JSON.stringify(value), {
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

function roomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, byte => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('');
}

function validRoomCode(code) {
  return typeof code === 'string' && code.length === CODE_LENGTH
    && [...code].every(character => CODE_ALPHABET.includes(character));
}

function cleanName(value) {
  return String(value || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 16) || 'Player';
}

function cleanAvatar(value) {
  return AVATARS.includes(value) ? value : '⚽';
}

function formatLimits(format) {
  if (format === 'singles') return { seats: 2, humans: 2, mode: 'singles' };
  if (format === 'three-split') return { seats: 3, humans: 3, mode: 'three' };
  if (format === 'three-tag') return { seats: 3, humans: 3, mode: 'three' };
  if (format === 'three-bot') return { seats: 4, humans: 3, mode: 'doubles' };
  if (format === 'doubles') return { seats: 4, humans: 4, mode: 'doubles' };
  return null;
}

function validSettings(value) {
  const limits = formatLimits(value?.format);
  if (!limits) return null;
  const target = [5, 7, 10].includes(Number(value.target)) ? Number(value.target) : 5;
  const gamesToWin = [1, 2, 3].includes(Number(value.gamesToWin)) ? Number(value.gamesToWin) : 2;
  const scenario = ['manual', 'official', 'random'].includes(value.scenario) ? value.scenario : 'official';
  const singleSide = value.singleSide === 'AWAY' ? 'AWAY' : 'HOME';
  return { ...limits, format: value.format, target, gamesToWin, scenario, singleSide };
}

function token() {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export class FoosballRoom {
  constructor(ctx) {
    this.ctx = ctx;
    this.room = null;
    this.restorePromise = null;
    this.sockets = new Map();
    this.lastInputAt = new Map();
    this.lastSnapshotAt = 0;
  }

  async restore() {
    if (!this.restorePromise) {
      this.restorePromise = (async () => {
        this.room = await this.ctx.storage.get('foosball-room') || null;
        if (this.room?.expiresAt && this.room.expiresAt < Date.now()) {
          this.room = null;
          await this.ctx.storage.deleteAll();
        }
      })();
    }
    await this.restorePromise;
  }

  async persist() {
    if (this.room) await this.ctx.storage.put('foosball-room', this.room);
  }

  view() {
    if (!this.room) return null;
    const { settings } = this.room;
    const seats = Array.from({ length: settings.seats }, (_, index) => {
      const person = this.room.players.find(player => player.seat === index);
      const bot = this.room.bots.find(player => player.seat === index);
      if (person) return { seat: index, name: person.name, avatar: person.avatar, host: person.clientId === this.room.hostClientId, connected: !!this.sockets.get(person.clientId), bot: false };
      if (bot) return { ...bot, connected: true, bot: true, host: false };
      return { seat: index, name: 'Open seat', avatar: '＋', connected: false, bot: false, host: false };
    });
    return {
      code: this.room.code,
      format: settings.format,
      mode: settings.mode,
      singleSide: settings.singleSide,
      target: settings.target,
      gamesToWin: settings.gamesToWin,
      scenario: settings.scenario,
      started: this.room.started,
      hostConnected: !!this.sockets.get(this.room.hostClientId),
      seats,
    };
  }

  send(socket, value) {
    try { socket.send(JSON.stringify(value)); } catch { }
  }

  broadcast(value, except = null) {
    const message = JSON.stringify(value);
    for (const socket of this.sockets.values()) {
      if (socket !== except) { try { socket.send(message); } catch { } }
    }
  }

  async fetch(request) {
    await this.restore();
    const url = new URL(request.url);
    if (url.pathname === '/create' && request.method === 'POST') return this.create(request);
    if (url.pathname === '/join' && request.method === 'POST') return this.join(request);
    if (url.pathname === '/socket') return this.connect(request, url);
    return new Response('Not found', { status: 404 });
  }

  async readBody(request) {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return null;
    try { return JSON.parse(raw); } catch { return null; }
  }

  async create(request) {
    if (this.room) return json(409, { error: 'That room code is already in use.' });
    const body = await this.readBody(request);
    const settings = validSettings(body);
    if (!settings) return json(400, { error: 'Choose a valid room format.' });
    const code = new URL(request.url).searchParams.get('code') || '';
    if (!validRoomCode(code)) return json(400, { error: 'Invalid room code.' });
    const clientId = String(body.clientId || '').slice(0, 64);
    if (clientId.length < 8) return json(400, { error: 'Reconnect identity is missing.' });
    const host = {
      seat: 0, clientId, token: token(), name: cleanName(body.name), avatar: cleanAvatar(body.avatar),
    };
    this.room = {
      code,
      settings,
      players: [host],
      bots: [],
      hostClientId: clientId,
      started: false,
      gameConfig: null,
      snapshot: null,
      createdAt: Date.now(),
      expiresAt: Date.now() + ROOM_TTL,
    };
    await this.persist();
    await this.ctx.storage.setAlarm(this.room.expiresAt);
    return json(201, { code, seat: host.seat, token: host.token, state: this.view() });
  }

  async join(request) {
    if (!this.room || this.room.started) return json(404, { error: 'That room is closed. Ask the host for a new invite.' });
    const body = await this.readBody(request);
    if (!body) return json(400, { error: 'Enter a name and avatar.' });
    const clientId = String(body.clientId || '').slice(0, 64);
    if (clientId.length < 8) return json(400, { error: 'Reconnect identity is missing.' });
    let person = this.room.players.find(player => player.clientId === clientId);
    if (person) {
      if (body.reconnectToken !== person.token) return json(403, { error: 'This browser does not own that room seat.' });
      person.name = cleanName(body.name);
      person.avatar = cleanAvatar(body.avatar);
    } else {
      if (this.room.players.length >= this.room.settings.humans) return json(409, { error: 'All player spots are taken.' });
      const seat = this.room.bots[0]?.seat ?? Array.from({ length: this.room.settings.seats }, (_, i) => i)
        .find(index => !this.room.players.some(player => player.seat === index));
      if (seat === undefined) return json(409, { error: 'The room is full.' });
      this.room.bots = this.room.bots.filter(bot => bot.seat !== seat);
      person = { seat, clientId, token: token(), name: cleanName(body.name), avatar: cleanAvatar(body.avatar) };
      this.room.players.push(person);
    }
    this.room.expiresAt = Date.now() + ROOM_TTL;
    await this.persist();
    this.broadcast({ t: 'room', room: this.view() });
    return json(200, { code: this.room.code, seat: person.seat, token: person.token, state: this.view() });
  }

  connect(request, url) {
    if (!this.room || request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket room not found', { status: 404 });
    const secret = url.searchParams.get('token') || '';
    const person = this.room.players.find(player => player.token === secret);
    if (!person) return new Response('Room seat is not authorized', { status: 403 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    this.sockets.set(person.clientId, server);
    server.addEventListener('message', event => void this.onMessage(person, server, event.data));
    server.addEventListener('close', () => this.onClose(person, server));
    server.addEventListener('error', () => this.onClose(person, server));
    this.send(server, { t: 'welcome', seat: person.seat, host: person.clientId === this.room.hostClientId, room: this.view() });
    if (this.room.started && this.room.gameConfig) {
      this.send(server, { t: 'start', config: this.room.gameConfig });
      if (this.room.snapshot) this.send(server, { t: 'snapshot', snapshot: this.room.snapshot });
    }
    this.broadcast({ t: 'room', room: this.view() }, server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async onMessage(person, socket, raw) {
    if (typeof raw !== 'string' || raw.length > MAX_WS_MESSAGE || !this.room) return;
    let message;
    try { message = JSON.parse(raw); } catch { return; }
    if (!message || typeof message.t !== 'string') return;
    const isHost = person.clientId === this.room.hostClientId;
    if (message.t === 'bot' && isHost && !this.room.started) {
      const seat = Number(message.seat);
      if (!Number.isInteger(seat) || seat < 0 || seat >= this.room.settings.seats || seat === 0) return;
      const currentPlayer = this.room.players.find(player => player.seat === seat);
      if (currentPlayer && this.sockets.has(currentPlayer.clientId)) return;
      if (currentPlayer) this.room.players = this.room.players.filter(player => player !== currentPlayer);
      this.room.bots = this.room.bots.filter(bot => bot.seat !== seat);
      if (message.enabled === true) this.room.bots.push({ seat, name: `Bot ${seat + 1}`, avatar: ['🤖', '🐺', '🦊', '🐯'][seat], bot: true });
      await this.persist();
      this.broadcast({ t: 'room', room: this.view() });
      return;
    }
    if (message.t === 'start' && isHost && !this.room.started) {
      if (!this.room.players.length) return;
      const complete = Array.from({ length: this.room.settings.seats }, (_, seat) => this.room.players.find(player => player.seat === seat) || this.room.bots.find(bot => bot.seat === seat));
      if (complete.some(player => !player)) {
        this.send(socket, { t: 'error', message: 'Fill every open position with a player or bot before starting.' });
        return;
      }
      const players = complete.map(player => ({ name: player.name, avatar: player.avatar, bot: !!player.bot, seat: player.seat }));
      const updates = validSettings({ ...this.room.settings, ...message.settings });
      if (!updates) return this.send(socket, { t: 'error', message: 'The match settings are invalid.' });
      this.room.settings = updates;
      const settings = this.room.settings;
      this.room.gameConfig = {
        mode: settings.mode,
        networkFormat: settings.format,
        singleSide: settings.singleSide,
        target: settings.target,
        gamesToWin: settings.gamesToWin,
        scenario: settings.scenario,
        difficulty: 'normal',
        players,
      };
      this.room.started = true;
      await this.persist();
      this.broadcast({ t: 'start', config: this.room.gameConfig });
      this.broadcast({ t: 'room', room: this.view() });
      return;
    }
    if (message.t === 'rematch' && isHost && this.room.started && this.room.gameConfig) {
      this.broadcast({ t: 'start', config: this.room.gameConfig });
      return;
    }
    if (message.t === 'input' && this.room.started && !isHost) {
      const now = Date.now();
      const previous = this.lastInputAt.get(person.seat) || 0;
      if (now - previous < 16) return;
      this.lastInputAt.set(person.seat, now);
      this.send(this.sockets.get(this.room.hostClientId), { t: 'input', seat: person.seat, input: message.input });
      return;
    }
    if (message.t === 'snapshot' && this.room.started && isHost) {
      const now = Date.now();
      if (now - this.lastSnapshotAt < 28) return;
      this.lastSnapshotAt = now;
      this.room.snapshot = message.snapshot;
      this.broadcast({ t: 'snapshot', snapshot: message.snapshot }, socket);
      return;
    }
    if (message.t === 'action' && this.room.started && !isHost) {
      if (!['pause', 'resume', 'new-game', 'next-round', 'serve', 'rematch'].includes(message.action)) return;
      this.send(this.sockets.get(this.room.hostClientId), { t: 'action', seat: person.seat, action: message.action, payload: message.payload || null });
    }
  }

  async onClose(person, socket) {
    if (this.sockets.get(person.clientId) !== socket) return;
    this.sockets.delete(person.clientId);
    if (this.room?.hostClientId === person.clientId && this.room.started) {
      this.broadcast({ t: 'error', message: 'The host disconnected. The room is waiting for the host to reconnect.' });
    }
    this.broadcast({ t: 'room', room: this.view() });
    if (this.room) {
      this.room.expiresAt = Date.now() + ROOM_TTL;
      await this.persist();
      await this.ctx.storage.setAlarm(this.room.expiresAt);
    }
  }

  async alarm() {
    await this.restore();
    if (!this.room || this.room.expiresAt > Date.now()) return;
    for (const socket of this.sockets.values()) { try { socket.close(4000, 'Room expired'); } catch { } }
    this.sockets.clear();
    this.room = null;
    await this.ctx.storage.deleteAll();
  }
}

async function readRequestJson(request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

export async function foosballRoomRoute(request, env, url) {
  if (url.pathname === '/foosball/api/room' && request.method === 'POST') {
    const body = await readRequestJson(request);
    if (!body) return json(400, { error: 'Invalid room request.' });
    const limits = validSettings(body);
    if (!limits) return json(400, { error: 'Choose a valid room format.' });
    const clientId = String(body.clientId || '').slice(0, 64);
    if (clientId.length < 8) return json(400, { error: 'Reconnect identity is missing.' });
    for (let attempt = 0; attempt < 6; attempt++) {
      const code = roomCode();
      const stub = env.FOOSBALL_ROOMS.get(env.FOOSBALL_ROOMS.idFromName(code));
      const response = await stub.fetch(`https://foosball/create?code=${code}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      if (response.status === 409) continue;
      return response;
    }
    return json(503, { error: 'Could not create a room. Try again.' });
  }

  const joinMatch = url.pathname.match(/^\/foosball\/api\/room\/([A-Z2-9]{5})\/join$/);
  if (joinMatch && request.method === 'POST') {
    const code = joinMatch[1];
    if (!validRoomCode(code)) return json(404, { error: 'Room not found.' });
    const stub = env.FOOSBALL_ROOMS.get(env.FOOSBALL_ROOMS.idFromName(code));
    return stub.fetch('https://foosball/join', { method: 'POST', headers: request.headers, body: request.body });
  }

  const socketMatch = url.pathname.match(/^\/foosball\/room\/([A-Z2-9]{5})$/);
  if (socketMatch && request.method === 'GET') {
    const code = socketMatch[1];
    if (!validRoomCode(code)) return new Response('Room not found', { status: 404 });
    const stub = env.FOOSBALL_ROOMS.get(env.FOOSBALL_ROOMS.idFromName(code));
    return stub.fetch(new Request(`https://foosball/socket${url.search}`, request));
  }
  return new Response('Not found', { status: 404 });
}
