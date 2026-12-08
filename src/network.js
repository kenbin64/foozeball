const AVATARS = ['🐯', '🦊', '🐺', '🦅', '🐻', '🤖', '⚽', '🏆'];

function getClientId() {
  let id = localStorage.getItem('foosball-client-id');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('foosball-client-id', id);
  }
  return id;
}

function storedToken(code) {
  try { return JSON.parse(localStorage.getItem(`foosball-room:${code}`) || 'null'); } catch { return null; }
}

function rememberRoom(code, credentials) {
  localStorage.setItem(`foosball-room:${code}`, JSON.stringify(credentials));
}

export class FoosballRoomClient {
  constructor({ onRoom = () => {}, onStart = () => {}, onInput = () => {}, onSnapshot = () => {}, onAction = () => {}, onError = () => {} } = {}) {
    this.onRoom = onRoom;
    this.onStart = onStart;
    this.onInput = onInput;
    this.onSnapshot = onSnapshot;
    this.onAction = onAction;
    this.onError = onError;
    this.socket = null;
    this.code = '';
    this.seat = -1;
    this.isHost = false;
    this.room = null;
    this.latestInputs = new Map();
    this.snapshot = null;
    this.lastInputSend = 0;
  }

  async request(url, payload) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'The room request failed.');
    return data;
  }

  async create(details) {
    const result = await this.request('/foosball/api/room', { ...details, clientId: getClientId() });
    return this.attach(result, true);
  }

  async join(code, details) {
    const normalized = String(code || '').trim().toUpperCase();
    if (!/^[A-Z2-9]{5}$/.test(normalized)) throw new Error('Enter the five-letter room code.');
    const previous = storedToken(normalized);
    const result = await this.request(`/foosball/api/room/${normalized}/join`, {
      ...details,
      clientId: getClientId(),
      reconnectToken: previous?.token || '',
    });
    return this.attach(result, false);
  }

  async reconnect(code) {
    const normalized = String(code || '').trim().toUpperCase();
    const credentials = storedToken(normalized);
    if (!credentials?.token) return false;
    this.disconnect(false);
    this.code = normalized;
    this.seat = credentials.seat;
    return this.openSocket(normalized, credentials.token);
  }

  async attach(result, isHost) {
    this.disconnect(false);
    this.code = result.code;
    this.seat = result.seat;
    this.isHost = isHost;
    rememberRoom(this.code, { token: result.token, seat: result.seat });
    if (result.state) this.setRoom(result.state);
    return this.openSocket(this.code, result.token);
  }

  async openSocket(code, secret) {
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socketUrl = `${scheme}//${location.host}/foosball/room/${code}?token=${encodeURIComponent(secret)}`;
    await new Promise((resolve, reject) => {
      const socket = new WebSocket(socketUrl);
      this.socket = socket;
      const timeout = setTimeout(() => reject(new Error('The room connection timed out.')), 10000);
      socket.addEventListener('open', () => clearTimeout(timeout), { once: true });
      socket.addEventListener('message', event => {
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (message.t === 'welcome') {
          this.seat = message.seat;
          this.isHost = message.host === true;
          this.setRoom(message.room);
          resolve();
          return;
        }
        this.receive(message);
      });
      socket.addEventListener('error', () => {
        clearTimeout(timeout);
        reject(new Error('Could not connect to that room. Check the code and try again.'));
      }, { once: true });
      socket.addEventListener('close', event => {
        clearTimeout(timeout);
        if (this.socket === socket) this.onError(event.reason || 'Room connection closed.');
      });
    });
    return this;
  }

  setRoom(room) {
    this.room = room;
    this.onRoom(room);
  }

  receive(message) {
    if (message.t === 'room') this.setRoom(message.room);
    else if (message.t === 'start') this.onStart(message.config);
    else if (message.t === 'input') {
      this.latestInputs.set(message.seat, message.input);
      this.onInput(message.seat, message.input);
    } else if (message.t === 'snapshot') {
      this.snapshot = message.snapshot;
      this.onSnapshot(message.snapshot);
    } else if (message.t === 'action') this.onAction(message.seat, message.action, message.payload);
    else if (message.t === 'error') this.onError(message.message || 'The room sent an error.');
  }

  send(message) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  setBot(seat, enabled) { return this.send({ t: 'bot', seat, enabled }); }
  start(settings) { return this.send({ t: 'start', settings }); }
  rematch() { return this.send({ t: 'rematch' }); }

  sendInput(input) {
    const now = performance.now();
    if (now - this.lastInputSend < 24) return;
    this.lastInputSend = now;
    this.send({ t: 'input', input });
  }

  sendSnapshot(snapshot) { return this.isHost && this.send({ t: 'snapshot', snapshot }); }
  action(action, payload = null) { return this.send({ t: 'action', action, payload }); }

  disconnect(clear = true) {
    if (this.socket) {
      const previous = this.socket;
      this.socket = null;
      previous.onclose = null;
      try { previous.close(); } catch { }
    }
    if (clear) {
      this.code = '';
      this.seat = -1;
      this.isHost = false;
      this.room = null;
      this.latestInputs.clear();
      this.snapshot = null;
    }
  }
}

export function validAvatar(avatar) { return AVATARS.includes(avatar); }
