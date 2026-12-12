import * as THREE from 'three';
import { GLTFLoader } from '../lib/GLTFLoader.js';
import { TABLE, ROD_LAYOUT, FoosballPhysics } from './physics.js?v=20261211-kick';
import { MatchRules } from './rules.js';
import { FoosballInput } from './input.js';
import { GameAudio } from './audio.js';
import { FoosballRoomClient } from './network.js';

const byId = (id) => document.getElementById(id);
const SERVE_MOUSE_BUTTON_KEY = 'foosball-serve-mouse-button';
function readServeMouseButton() {
  try {
    return localStorage.getItem(SERVE_MOUSE_BUTTON_KEY) === 'left' ? 'left' : 'right';
  } catch {
    return 'right';
  }
}

function serveMouseButtonCode() {
  return serveMouseButton === 'right' ? 2 : 0;
}

const ROD_ANGLE_LIMIT = 1.35;
const MOUSE_TURN_SENSITIVITY = 0.018;
const TOUCH_TURN_SENSITIVITY = 0.012;
const canvas = byId('game-canvas');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#10131a');
scene.fog = new THREE.Fog('#12141a', 5.8, 10.5);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const camera = new THREE.PerspectiveCamera(37, 1, 0.02, 40);
const cameraTarget = new THREE.Vector3(0, 0.83, 0);
let cameraDistance = 1.9;
let cameraTheta = 0;
let cameraPhi = 0.70;
let cameraMode = 'player';
let networkSession = null;
let roomClient = null;
let latestNetworkSnapshot = null;
let lastNetworkSnapshotSent = 0;
let lastNetworkInputSent = 0;
let lastNetworkAudioEvent = 0;
let networkAudioCounter = 0;
let latestNetworkAudioEvent = null;
const networkInputs = new Map();

function placeCamera() {
  const side = networkSession && networkAssignment()?.team === 'AWAY' ? Math.PI : 0;
  const maxTheta = cameraMode === 'player' ? 0.78 : Math.PI;
  cameraTheta = cameraMode === 'player'
    ? side + THREE.MathUtils.clamp(cameraTheta - side, -maxTheta, maxTheta)
    : THREE.MathUtils.clamp(cameraTheta, -maxTheta, maxTheta);
  cameraPhi = THREE.MathUtils.clamp(cameraPhi, 0.62, 1.42);
  const sinPhi = Math.sin(cameraPhi);
  camera.position.set(
    cameraTarget.x + cameraDistance * sinPhi * Math.sin(cameraTheta),
    cameraTarget.y + cameraDistance * Math.cos(cameraPhi),
    cameraTarget.z + cameraDistance * sinPhi * Math.cos(cameraTheta),
  );
  camera.lookAt(cameraTarget);
}

const ambient = new THREE.HemisphereLight(0xb8c5d5, 0x281b18, 1.15);
scene.add(ambient);
const coolFill = new THREE.DirectionalLight(0x8fb9ff, 2.1);
coolFill.position.set(-2.2, 2.7, 1.6);
scene.add(coolFill);
const pendant = new THREE.SpotLight(0xffc76e, 42, 8, Math.PI / 3.25, 0.48, 2);
pendant.position.set(0, 2.8, 0);
pendant.target.position.set(0, TABLE.fieldY, 0);
pendant.castShadow = true;
pendant.shadow.mapSize.set(1024, 1024);
pendant.shadow.camera.near = 0.2;
pendant.shadow.camera.far = 5.5;
scene.add(pendant, pendant.target);
const rimLight = new THREE.PointLight(0x4c9fe1, 3.5, 5, 2);
rimLight.position.set(0, 1.75, -1.2);
scene.add(rimLight);

const physics = new FoosballPhysics();
const input = new FoosballInput();
const audio = new GameAudio();
let loadedScene = null;
let rods = [];
let rodHandleMeshes = [];
let activeRod = null;
let practiceRod = null;
let selectedMouseRod = null;
let hoveredRod = null;
let activeControlRows = new Set();
let activeControlByTeam = { HOME: null, AWAY: null };
const rodRaycaster = new THREE.Raycaster();
const rodPointer = new THREE.Vector2();
let ballMesh = null;
let serveArrow = null;
let trailLine = null;
let trailPositions = [];
let gameStarted = false;
let paused = false;
let currentConfig = null;
let serveTeam = 'HOME';
let serveMouseButton = readServeMouseButton();
let currentPossession = '';
let possessionSeconds = 0;
let restartTimer = 0;
let restartTeam = 'HOME';
let restartAfterGame = false;
let restartPractice = false;
let toastTimer = 0;
let pendingServeTimer = 0;
let pendingServeRequestTeam = '';
let lastFrame = 0;
let accumulator = 0;
let pointerMode = '';
let pointerStart = null;
const touchRodPointers = new Map();
let previousStroke = null;
let strokeTurn = 0;
let strokeDistance = 0;
let lastAim = new THREE.Vector3(1, 0, 0);
let gameInfo = null;
let lastHudSignature = '';

const match = new MatchRules((info) => {
  gameInfo = info;
  renderHud(info);
});

function avatarOptions() {
  return ['🐯', '🦊', '🐺', '🦅', '🐻', '🤖', '⚽', '🏆'];
}

function playerSlotDefinitions(mode) {
  if (mode === 'solo') return [
    { id: 'p1', label: 'YOU · HOME', name: 'Ken', avatar: '🐯' },
  ];
  if (mode === 'singles') return [
    { id: 'p1', label: 'PLAYER 1 · HOME', name: 'Player 1', avatar: '🐯' },
    { id: 'p2', label: 'PLAYER 2 · AWAY', name: 'Player 2', avatar: '🦊' },
  ];
  if (mode === 'three') return [
    { id: 'p1', label: 'PLAYER 1 · HOST DEFAULT', name: 'Player 1', avatar: '🐯' },
    { id: 'p2', label: 'PLAYER 2', name: 'Player 2', avatar: '🦊' },
    { id: 'p3', label: 'PLAYER 3', name: 'Player 3', avatar: '🐺' },
  ];
  return [
    { id: 'p1', label: 'HOME · PLAYER 1', name: 'Player 1', avatar: '🐯' },
    { id: 'p2', label: 'HOME · PLAYER 2', name: 'Player 2', avatar: '🦅' },
    { id: 'p3', label: 'AWAY · PLAYER 1', name: 'Player 3', avatar: '🦊' },
    { id: 'p4', label: 'AWAY · PLAYER 2', name: 'Player 4', avatar: '🐺' },
  ];
}

function renderPlayerFields() {
  const mode = byId('mode-select').value;
  const host = byId('player-fields');
  const definitions = playerSlotDefinitions(mode);
  byId('local-three-side-field').classList.toggle('is-hidden', mode !== 'three');
  host.innerHTML = definitions.map((player) => {
    const options = avatarOptions().map((avatar) => `<option value="${avatar}" ${avatar === player.avatar ? 'selected' : ''}>${avatar}</option>`).join('');
    return `<label class="player-field"><span>${player.label}</span><div class="player-entry"><input id="name-${player.id}" maxlength="18" value="${player.name}" aria-label="${player.label} name"><select id="avatar-${player.id}" aria-label="${player.label} avatar">${options}</select></div></label>`;
  }).join('');
  byId('bot-options').classList.toggle('is-hidden', mode !== 'solo');
}

function renderOnlineFields() {
  byId('online-three-side-field').classList.toggle('is-hidden', byId('online-format').value !== 'three-split');
}

function readSetup() {
  const mode = byId('mode-select').value;
  const players = playerSlotDefinitions(mode).map((slot) => ({
    name: (byId(`name-${slot.id}`)?.value || slot.name).trim().slice(0, 18) || slot.name,
    avatar: byId(`avatar-${slot.id}`)?.value || slot.avatar,
  }));
  return {
    mode,
    scenario: byId('scenario-select').value,
    target: Number(byId('target-select').value),
    gamesToWin: Number(byId('format-select').value),
    difficulty: byId('difficulty-select').value,
    singleSide: byId('local-three-single-side').value,
    players,
  };
}

function setMatchStatus(label, live = false) {
  byId('match-status').textContent = label;
  byId('match-status').parentElement.classList.toggle('is-live', live);
}

function playerForTeam(info, team) {
  const players = info.playerNames || [];
  if (info.mode === 'solo') return team === 'HOME'
    ? { main: players[0] || { name: 'Player', avatar: '⚽' }, role: 'SOLO · BOTH ROD GROUPS' }
    : { main: { name: 'Robo Keeper', avatar: '🤖' }, role: `BOT · ${(currentConfig?.difficulty || 'normal').toUpperCase()}` };
  if (info.mode === 'three') {
    if (currentConfig?.networkFormat === 'three-tag') {
      const activeAway = info.round % 2 === 0 ? 1 : 2;
      const main = team === 'HOME' ? players[0] : players[activeAway];
      const sitting = players[activeAway === 1 ? 2 : 1];
      return { main: main || { name: 'Player', avatar: '⚽' }, role: team === 'HOME' ? 'ANCHOR · BOTH ROD GROUPS' : `TAG TEAM · ${sitting?.name || '—'} NEXT` };
    }
    const singleSide = currentConfig?.singleSide === 'AWAY' ? 'AWAY' : 'HOME';
    if (team === singleSide) {
      const soloPlayer = players[singleSide === 'HOME' ? 0 : 1];
      return { main: soloPlayer || { name: 'Player', avatar: '⚽' }, role: 'SINGLE · BOTH ROD GROUPS' };
    }
    const pair = singleSide === 'HOME' ? [players[1], players[2]] : [players[0], players[2]];
    const defense = info.rolesSwapped ? pair[1] : pair[0];
    const offense = info.rolesSwapped ? pair[0] : pair[1];
    return { main: defense || { name: 'Player', avatar: '⚽' }, role: `DEFENSE · ${defense?.name || 'Player'} / OFFENSE · ${offense?.name || 'Player'}` };
  }
  if (info.mode === 'doubles') {
    const teamOffset = team === 'HOME' ? 0 : 2;
    const first = players[teamOffset] || { name: 'Player', avatar: '⚽' };
    const partner = players[teamOffset + 1] || { name: 'Partner', avatar: '⚽' };
    const defense = info.rolesSwapped ? partner : first;
    const offense = info.rolesSwapped ? first : partner;
    return { main: defense, role: `DEFENSE · ${defense.name} / OFFENSE · ${offense.name}` };
  }
  const main = players[team === 'HOME' ? 0 : 1] || { name: 'Player', avatar: '⚽' };
  return { main, role: 'SINGLES · BOTH ROD GROUPS' };
}

function updateMobileControlScope(info = gameInfo) {
  const node = byId('mobile-control-scope');
  const slider = byId('mobile-rod-slider');
  if (!node || !slider) return;
  let scope = 'ALL RODS';
  if (networkSession) {
    const groups = networkAssignment(networkSession.seat, info)?.groups || [];
    if (groups.length === 1) scope = groups[0].toUpperCase();
    else if (!groups.length) scope = 'WAITING';
  } else if (currentConfig?.mode === 'doubles') {
    scope = info?.rolesSwapped ? 'OFFENSE' : 'DEFENSE';
  }
  node.textContent = scope;
  slider.setAttribute('aria-label', `Move ${scope.toLowerCase()} rods forward and back`);
}

function networkAssignment(seat = networkSession?.seat, info = gameInfo) {
  return networkSeatAssignment(seat, info);
}

function networkSeatAssignment(seat, info = gameInfo) {
  if (!networkSession || !Number.isInteger(seat) || seat < 0 || !info) return null;
  if (info.mode === 'singles') return seat < 2 ? { team: seat === 0 ? 'HOME' : 'AWAY', groups: ['defense', 'offense'] } : null;
  if (info.mode === 'three' && currentConfig?.networkFormat === 'three-split') {
    const singleSide = currentConfig.singleSide === 'AWAY' ? 'AWAY' : 'HOME';
    const roleGroup = (first) => info.rolesSwapped ? (first === 'defense' ? 'offense' : 'defense') : first;
    if (seat === 0) return {
      team: 'HOME',
      groups: singleSide === 'HOME' ? ['defense', 'offense'] : [roleGroup('defense')],
    };
    if (seat === 1) return {
      team: 'AWAY',
      groups: singleSide === 'AWAY' ? ['defense', 'offense'] : [roleGroup('defense')],
    };
    if (seat === 2) return {
      team: singleSide === 'HOME' ? 'AWAY' : 'HOME',
      groups: [roleGroup('offense')],
    };
    return null;
  }
  if (info.mode === 'three' && currentConfig?.networkFormat === 'three-tag') {
    if (seat === 0) return { team: 'HOME', groups: ['defense', 'offense'] };
    const activeSeat = info.round % 2 === 0 ? 1 : 2;
    return seat === activeSeat ? { team: 'AWAY', groups: ['defense', 'offense'] } : null;
  }
  if (info.mode === 'doubles' && seat < 4) {
    const initial = seat % 2 === 0 ? 'defense' : 'offense';
    return {
      team: seat < 2 ? 'HOME' : 'AWAY',
      groups: [info.rolesSwapped ? (initial === 'defense' ? 'offense' : 'defense') : initial],
    };
  }
  return null;
}

function renderHud(info = gameInfo) {
  if (!info) return;
  updateMobileControlScope(info);
  byId('score-home').textContent = String(info.points.HOME);
  byId('score-away').textContent = String(info.points.AWAY);
  byId('games-home').textContent = String(info.games.HOME);
  byId('games-away').textContent = String(info.games.AWAY);
  byId('target-label').textContent = String(info.target);
  byId('format-label').textContent = info.gamesToWin === 1 ? '1' : String(info.gamesToWin * 2 - 1);
  for (const team of ['HOME', 'AWAY']) {
    const prefix = team === 'HOME' ? 'home' : 'away';
    const player = playerForTeam(info, team);
    const playerNames = info.playerNames || [];
    const teamOffset = team === 'HOME' ? 0 : 2;
    let displayName = player.main.name;
    if (info.mode === 'doubles') {
      displayName = `${playerNames[teamOffset]?.name || player.main.name} + ${playerNames[teamOffset + 1]?.name || 'Partner'}`;
    } else if (info.mode === 'three' && currentConfig?.networkFormat !== 'three-tag'
      && team !== (currentConfig?.singleSide === 'AWAY' ? 'AWAY' : 'HOME')) {
      const pair = currentConfig?.singleSide === 'AWAY'
        ? [playerNames[0], playerNames[2]]
        : [playerNames[1], playerNames[2]];
      displayName = `${pair[0]?.name || player.main.name} + ${pair[1]?.name || 'Partner'}`;
    }
    byId(`${prefix}-name`).textContent = displayName;
    byId(`${prefix}-role`).textContent = player.role;
    byId(`${prefix}-avatar`).textContent = player.main.avatar || player.main.name[0]?.toUpperCase() || '⚽';
    const cube = loadedScene?.getObjectByName(`SCORE_${team}`);
    if (cube) {
      const score = info.points[team] / Math.max(1, info.target);
      cube.position.x = -0.47 + score * 0.94;
    }
  }
  const signature = `${info.mode}:${info.round}:${info.rolesSwapped}:${info.points.HOME}:${info.points.AWAY}:${info.games.HOME}:${info.games.AWAY}`;
  if (signature !== lastHudSignature) lastHudSignature = signature;
}

function showToast(message, duration = 2200) {
  const node = byId('toast');
  node.textContent = message;
  node.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('is-visible'), duration);
}

function setServeLabel(text) {
  byId('serve-label').textContent = text;
}

function makeBallTexture() {
  const surface = document.createElement('canvas');
  surface.width = 256;
  surface.height = 128;
  const ctx = surface.getContext('2d');
  ctx.fillStyle = '#d9a52a';
  ctx.fillRect(0, 0, surface.width, surface.height);
  ctx.fillStyle = '#edc34b';
  for (let y = 4; y < 128; y += 12) {
    for (let x = (y / 12 % 2) * 6 + 3; x < 256; x += 12) {
      ctx.beginPath();
      ctx.arc(x, y, 3.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.strokeStyle = 'rgba(130,87,20,.28)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(128, 64, 28, 62, 0.2, 0, Math.PI * 2);
  ctx.stroke();
  const texture = new THREE.CanvasTexture(surface);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function makeBall() {
  const material = new THREE.MeshStandardMaterial({
    map: makeBallTexture(),
    color: 0xffedaa,
    roughness: 0.5,
    metalness: 0.01,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(TABLE.ballRadius, 32, 22), material);
  mesh.name = 'LIVE_TOURNAMENT_BALL';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  ballMesh = mesh;
  serveArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(), 0.24, 0xffd16b, 0.045, 0.024);
  serveArrow.visible = false;
  scene.add(serveArrow);
  const trailGeometry = new THREE.BufferGeometry();
  trailGeometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(18), 3));
  const trailMaterial = new THREE.LineBasicMaterial({ color: 0xffd65f, transparent: true, opacity: 0.34 });
  trailLine = new THREE.Line(trailGeometry, trailMaterial);
  trailLine.frustumCulled = false;
  scene.add(trailLine);
}

function makeRodGlow(object, team) {
  const color = team === 'HOME' ? 0x41dfc3 : 0xff704d;
  const geometry = new THREE.CylinderGeometry(0.02, 0.02, TABLE.width + 0.08, 14);
  geometry.rotateX(Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const glow = new THREE.Mesh(geometry, material);
  glow.name = `ACTIVE_ROD_GLOW_${team}`;
  glow.frustumCulled = false;
  glow.renderOrder = 3;
  glow.visible = false;
  object.add(glow);
  return glow;
}

function makeRows(model) {
  rods = ROD_LAYOUT.map((definition) => {
    const object = model.getObjectByName(`ROD_${definition.id}`);
    if (!object) return null;
    const figures = object.children.filter((child) => child.name.startsWith('PLAYER_'));
    return {
      ...definition,
      object,
      figures,
      baseZ: object.position.z,
      baseX: object.position.x,
      slideRange: 0.105,
      angularVelocity: 0,
      previousAngle: object.rotation.z,
      manualSlide: 0,
      manualAngle: object.rotation.z,
      manualTurnSpeed: 0,
      controlHold: false,
      kickTimer: 0,
      kickDuration: 0.14,
      kickPower: 0.72,
      kickMaxSpeed: 16,
      kickMode: '',
      kickModeTimer: 0,
      kickDirection: 1,
      aiCooldown: 0,
      aiOffset: 0,
      activeGlow: makeRodGlow(object, definition.team),
    };
  }).filter(Boolean);
}

function rodForHandle(mesh) {
  let object = mesh;
  while (object && object !== loadedScene) {
    const row = rods.find((candidate) => object.name === `ROD_${candidate.id}`);
    if (row) return row;
    object = object.parent;
  }
  return null;
}

function canControlRod(row) {
  if (!row) return false;
  if (networkSession) {
    const assignment = networkAssignment();
    return !!assignment && assignment.team === row.team && assignment.groups.includes(row.group);
  }
  if (row.team === 'HOME') return true;
  if (currentConfig?.mode === 'three' && currentConfig?.networkFormat !== 'three-tag'
    && currentConfig.singleSide === 'AWAY') return true;
  return currentConfig?.mode !== 'solo' && cameraMode === 'free';
}

function canPracticeRod(row) {
  if (!row) return false;
  if (networkSession) return canControlRod(row);
  if (row.team === 'HOME') return true;
  if (currentConfig?.mode === 'three' && currentConfig?.networkFormat !== 'three-tag'
    && currentConfig.singleSide === 'AWAY') return true;
  return currentConfig?.mode !== 'solo' && cameraMode === 'free';
}

const handleScreenPoint = new THREE.Vector3();

function rowAtHandlePoint(point, pointerType = 'mouse', eligible = canPracticeRod) {
  if (!rodHandleMeshes.length) return null;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  rodPointer.set((point.x / rect.width) * 2 - 1, -(point.y / rect.height) * 2 + 1);
  rodRaycaster.setFromCamera(rodPointer, camera);
  for (const hit of rodRaycaster.intersectObjects(rodHandleMeshes, false)) {
    const row = rodForHandle(hit.object);
    if (eligible(row)) return row;
  }

  loadedScene?.updateMatrixWorld(true);
  camera.updateMatrixWorld();
  const radius = pointerType === 'touch' ? 48 : 28;
  let nearest = null;
  let nearestDistance = radius;
  for (const handle of rodHandleMeshes) {
    const row = rodForHandle(handle);
    if (!eligible(row)) continue;
    handle.getWorldPosition(handleScreenPoint).project(camera);
    if (handleScreenPoint.z < -1 || handleScreenPoint.z > 1
      || Math.abs(handleScreenPoint.x) > 1.08 || Math.abs(handleScreenPoint.y) > 1.08) continue;
    const x = (handleScreenPoint.x + 1) * 0.5 * rect.width;
    const y = (1 - handleScreenPoint.y) * 0.5 * rect.height;
    const distance = Math.hypot(point.x - x, point.y - y);
    if (distance < nearestDistance) {
      nearest = row;
      nearestDistance = distance;
    }
  }
  return nearest;
}

function updateActiveRodGlow() {
  const draggedRows = new Set(pointerMode === 'rod'
    ? pointerStart?.controlledRows || (pointerStart?.row ? [pointerStart.row] : [])
    : []);
  const touchRows = new Set([...touchRodPointers.values()].map((control) => control.row));
  for (const row of rods) {
    const available = gameStarted && physics.state === 'live' && canControlRod(row);
    const pointerSelected = canControlRod(row) && (row === selectedMouseRod || row === hoveredRod);
    const contactReady = row === activeRod || activeControlRows.has(row);
    const directlySelected = draggedRows.has(row) || touchRows.has(row) || row === practiceRod || pointerSelected;
    row.activeGlow.visible = available || contactReady || directlySelected;
    row.activeGlow.material.opacity = directlySelected ? 0.98 : contactReady ? 0.84 : available ? 0.62 : 0.28;
  }
}

function setActiveRod(row) {
  activeRod = row || null;
  updateActiveRodGlow();
}

function chooseControlRow(team, eligible = () => true) {
  const speed = Math.hypot(physics.velocity.x, physics.velocity.z);
  const activationRange = 0.28 + Math.min(speed, 4.5) * 0.12;
  const candidates = rods.map((row) => {
    if (row.team !== team || !eligible(row) || !row.figures.length || physics.position.y > TABLE.fieldY + 0.18) return null;
    const xDistance = Math.abs(physics.position.x - row.object.position.x);
    if (xDistance > activationRange) return null;
    const lateralDistance = Math.min(...row.figures.map((figure) => Math.abs(
      physics.position.z - (figure.position.z + row.object.position.z),
    )));
    if (lateralDistance > row.slideRange + 0.065) return null;
    return { row, score: xDistance + lateralDistance * 0.35 };
  }).filter(Boolean).sort((a, b) => a.score - b.score);
  if (!candidates.length) return null;
  const previous = activeControlByTeam[team];
  const previousCandidate = candidates.find((candidate) => candidate.row === previous);
  if (previousCandidate && previousCandidate.score <= candidates[0].score + 0.08) return previousCandidate.row;
  return candidates[0].row;
}

function rowInBallZone(team = null, eligible = canControlRod) {
  const teams = team ? [team] : ['HOME', 'AWAY'];
  return teams
    .map((candidateTeam) => chooseControlRow(candidateTeam, eligible))
    .filter(Boolean)
    .sort((a, b) => rowDistance(a) - rowDistance(b))[0] || null;
}

function updateControlRows() {
  if (physics.state !== 'live') {
    activeControlByTeam = { HOME: null, AWAY: null };
    activeControlRows = new Set();
    updateActiveRodGlow();
    return;
  }
  activeControlByTeam = {
    HOME: chooseControlRow('HOME'),
    AWAY: chooseControlRow('AWAY'),
  };
  activeControlRows = new Set(Object.values(activeControlByTeam).filter(Boolean));
  updateActiveRodGlow();
}

function mouseSlideRows(row) {
  if (!row) return [];
  if (networkSession) {
    const assignment = networkAssignment();
    if (!assignment || assignment.team !== row.team) return [row];
    return rods.filter((candidate) => candidate.team === row.team && assignment.groups.includes(candidate.group));
  }
  const mode = currentConfig?.mode;
  if (mode === 'solo' || mode === 'singles') return rods.filter((candidate) => candidate.team === row.team);
  if (mode === 'three' && currentConfig?.networkFormat !== 'three-tag') {
    const singleSide = currentConfig?.singleSide === 'AWAY' ? 'AWAY' : 'HOME';
    if (row.team === singleSide) return rods.filter((candidate) => candidate.team === row.team);
    return rods.filter((candidate) => candidate.team === row.team && candidate.group === row.group);
  }
  if (mode === 'doubles') return rods.filter((candidate) => candidate.team === row.team && candidate.group === row.group);
  return [row];
}

function beginMouseRodPointer(event, point, row) {
  if (!row || pointerMode) return false;
  const controlledRows = mouseSlideRows(row).filter(canControlRod);
  if (!controlledRows.includes(row)) controlledRows.unshift(row);
  event.preventDefault();
  pointerMode = 'rod';
  pointerStart = {
    row,
    pointerId: event.pointerId,
    pointerType: 'mouse',
    x: point.x,
    y: point.y,
    originX: point.x,
    originY: point.y,
    controlledRows,
    warmup: false,
  };
  selectedMouseRod = row;
  hoveredRod = row;
  row.controlHold = physics.state === 'live';
  for (const controlledRow of controlledRows) controlledRow.manualTurnSpeed = 0;
  canvas.setPointerCapture(event.pointerId);
  canvas.style.cursor = 'grabbing';
  updateActiveRodGlow();
  audio.unlock();
  return true;
}

function beginTouchRodPointer(event, point, row, warmup = false) {
  const rowAlreadyHeld = [...touchRodPointers.values()].some((control) => control.row === row);
  if (!row || rowAlreadyHeld || touchRodPointers.size >= 2) {
    event.preventDefault();
    return false;
  }
  touchRodPointers.set(event.pointerId, {
    row,
    x: point.x,
    y: point.y,
    kickDeltaX: 0,
    kickVelocityX: 0,
    lastMoveAt: event.timeStamp,
    warmup,
  });
  if (warmup) {
    practiceRod = row;
    row.manualAngle = row.object.rotation.z;
    row.manualSlide = THREE.MathUtils.clamp(row.object.position.z - row.baseZ, -row.slideRange, row.slideRange);
    row.manualTurnSpeed = 0;
  }
  event.preventDefault();
  pointerMode = 'touch-rod';
  canvas.setPointerCapture(event.pointerId);
  updateActiveRodGlow();
  audio.unlock();
  return true;
}

function onModelLoaded(gltf) {
  loadedScene = gltf.scene;
  loadedScene.name = 'Foosball Fever Full-Size Table';
  rodHandleMeshes = [];
  loadedScene.traverse((object) => {
    if (object.name === 'BALL' || object.name.startsWith('BALL_TEXTURE_DIMPLE_')) object.visible = false;
    if (object.isMesh) {
      if (object.name.startsWith('GOLD_HANDLE_') || object.name.startsWith('HANDLE_TEAM_BAND_')) rodHandleMeshes.push(object);
      object.castShadow = true;
      object.receiveShadow = true;
      if (Array.isArray(object.material)) object.material.forEach((mat) => { if (mat) mat.needsUpdate = true; });
      else if (object.material) object.material.needsUpdate = true;
    }
  });
  scene.add(loadedScene);
  makeRows(loadedScene);
  makeBall();
  syncBall();
  renderHud(gameInfo);
  placeCamera();
  byId('loading-screen').classList.add('is-done');
}

function loadScene() {
  return new Promise((resolve, reject) => {
    new GLTFLoader().load('./assets/foosball-table.glb', (gltf) => {
      onModelLoaded(gltf);
      resolve();
    }, undefined, reject);
  });
}

function syncBall() {
  if (!ballMesh) return;
  ballMesh.position.set(physics.position.x, physics.position.y, physics.position.z);
}

function rowDistance(row) {
  if (!row.figures.length) return Math.abs(physics.position.x - row.object.position.x) + 0.5;
  const lateral = Math.min(...row.figures.map((figure) => Math.abs(physics.position.z - (figure.position.z + row.object.position.z))));
  return Math.abs(physics.position.x - row.object.position.x) + lateral * 0.8;
}

function closestRow(team, group = null) {
  const possible = rods.filter((row) => row.team === team && (!group || row.group === group));
  return possible.sort((a, b) => rowDistance(a) - rowDistance(b))[0] || null;
}

function kickRow(row, mode = 'hard', strength = 1, direction = 1) {
  if (!row) return;
  const flickPower = THREE.MathUtils.clamp(strength, 0, 1);
  const kick = mode === 'soft'
    ? { duration: 0.48, power: 0.24, maxSpeed: 4.8 }
    : mode === 'straight'
      ? { duration: 0.44, power: 0.46, maxSpeed: 8 }
      : mode === 'flick'
        ? { duration: 0.44 - flickPower * 0.06, power: 0.26 + flickPower * 0.56, maxSpeed: 5.5 + flickPower * 4 }
        : { duration: 0.29, power: 1.0, maxSpeed: 22 };
  row.kickMode = mode;
  row.kickDirection = Math.sign(direction) || 1;
  const face = row.team === 'HOME' ? 1 : -1;
  const strokeDirection = face * row.kickDirection;
  const startAngle = row.object.rotation.z;
  const preloadedAngle = startAngle * strokeDirection < -0.12;
  const power = THREE.MathUtils.clamp(
    preloadedAngle ? Math.max(0.12, Math.abs(startAngle)) : kick.power + Math.max(0, startAngle * strokeDirection),
    0.12,
    ROD_ANGLE_LIMIT,
  );
  const backAngle = preloadedAngle
    ? startAngle
    : THREE.MathUtils.clamp(startAngle - strokeDirection * power, -ROD_ANGLE_LIMIT, ROD_ANGLE_LIMIT);
  const forwardAngle = THREE.MathUtils.clamp(
    backAngle + strokeDirection * power * 2,
    -ROD_ANGLE_LIMIT,
    ROD_ANGLE_LIMIT,
  );
  const driveScale = THREE.MathUtils.clamp(power / kick.power, 0.45, 1.6);
  row.kickStartAngle = startAngle;
  row.kickBackAngle = backAngle;
  row.kickForwardAngle = forwardAngle;
  row.kickWindupEnd = preloadedAngle ? 0.08 : 0.38;
  row.kickDuration = kick.duration / Math.sqrt(driveScale);
  row.kickPower = power;
  row.kickMaxSpeed = Math.min(26, kick.maxSpeed * Math.sqrt(driveScale));
  row.kickTimer = row.kickDuration;
  row.kickModeTimer = mode === 'straight' ? 0.58 : 0;
  row.aiCooldown = 0.45;
  audio.rod(mode === 'soft' ? 3.5 : mode === 'flick' ? 3 + flickPower * 5 : 7.5);
}

function mobileKick() {
  if (!gameStarted || paused || physics.state !== 'live') return;
  let team = 'HOME';
  let eligible = canControlRod;
  if (networkSession) {
    team = networkAssignment()?.team;
    if (!team) return;
  } else if (currentConfig?.mode === 'three' && currentConfig?.networkFormat !== 'three-tag') {
    team = currentConfig.singleSide === 'AWAY' ? 'AWAY' : 'HOME';
  } else if (currentConfig?.mode === 'doubles') {
    const group = gameInfo?.rolesSwapped ? 'offense' : 'defense';
    eligible = (row) => canControlRod(row) && row.group === group;
  }
  const row = rowInBallZone(team, eligible);
  if (!row) return;
  kickRow(row, 'hard');
  audio.unlock();
}

function desktopKickRow() {
  if (networkSession) return rowInBallZone(networkAssignment()?.team);
  if (currentConfig?.mode === 'three' && currentConfig?.networkFormat !== 'three-tag') {
    return rowInBallZone(currentConfig.singleSide === 'AWAY' ? 'AWAY' : 'HOME');
  }
  if (currentConfig?.mode === 'solo' || cameraMode === 'player') return rowInBallZone('HOME');
  return rowInBallZone();
}

function kickSwingAngle(row) {
  const progress = THREE.MathUtils.clamp(1 - row.kickTimer / row.kickDuration, 0, 1);
  const smooth = (value) => value * value * (3 - 2 * value);
  if (progress < row.kickWindupEnd) {
    const windup = smooth(progress / row.kickWindupEnd);
    return row.kickStartAngle + (row.kickBackAngle - row.kickStartAngle) * windup;
  }
  const strikeProgress = smooth((progress - row.kickWindupEnd) / (1 - row.kickWindupEnd));
  return row.kickBackAngle + (row.kickForwardAngle - row.kickBackAngle) * strikeProgress;
}

function setRowsToNeutral() {
  touchRodPointers.clear();
  if (pointerMode) {
    if ((pointerMode === 'rod' || pointerMode === 'touch-rod') && pointerStart?.row) pointerStart.row.manualTurnSpeed = 0;
    pointerMode = '';
    pointerStart = null;
    previousStroke = null;
    canvas.style.cursor = 'default';
  }
  practiceRod = null;
  selectedMouseRod = null;
  hoveredRod = null;
  activeControlByTeam = { HOME: null, AWAY: null };
  activeControlRows = new Set();
  setActiveRod(null);
  for (const row of rods) {
    row.controlHold = false;
    row.object.position.z = row.baseZ;
    row.object.rotation.z = 0;
    row.angularVelocity = 0;
    row.previousAngle = 0;
    row.manualSlide = 0;
    row.manualAngle = 0;
    row.manualTurnSpeed = 0;
    row.kickTimer = 0;
    row.kickMode = '';
    row.kickModeTimer = 0;
    row.kickDirection = 1;
    row.aiCooldown = 0;
    row.aiOffset = 0;
  }
}

function serveKind(scenario = currentConfig?.scenario) {
  return scenario === 'official' ? 'official' : scenario === 'random' ? 'random' : 'manual';
}

function isPracticeScenario(scenario = currentConfig?.scenario) {
  return ['power-roll', 'bank-shot', 'corner-return', 'soft-handoff'].includes(scenario);
}

function setupServePosition(team, kind) {
  clearPendingServe();
  const side = team === 'HOME' ? 1 : -1;
  if (kind === 'manual') {
    physics.reset({ x: 0, z: side * (TABLE.width / 2 - TABLE.ballRadius * 0.45) }, 'serve');
    setServeLabel('WARM-UP · drag any handle to position rods, then serve from the side hole', true);
  } else {
    physics.reset({ x: 0, z: 0 }, 'serve');
    const label = kind === 'official'
      ? 'WARM-UP · position rods, then drag the center ball to launch'
      : 'WARM-UP · position rods, then click to release a random fair serve';
    setServeLabel(label, true);
  }
  serveTeam = team;
  serveArrow.visible = false;
  syncBall();
  setMatchStatus('READY TO PLAY', false);
}

function clearPendingServe() {
  if (!pendingServeTimer) return;
  window.clearTimeout(pendingServeTimer);
  pendingServeTimer = 0;
}

function queueServe(launch) {
  if (!gameStarted || paused || physics.state !== 'serve' || pendingServeTimer) return false;
  setServeLabel('SERVING…', false);

  const finishServe = () => {
    if (physics.state !== 'serve' || !gameStarted) {
      pendingServeTimer = 0;
      return;
    }
    if (paused) {
      pendingServeTimer = window.setTimeout(finishServe, 50);
      return;
    }
    pendingServeTimer = 0;
    launch();
  };

  pendingServeTimer = window.setTimeout(finishServe, Math.random() * 1000);
  return true;
}

function randomServe(team) {
  return queueServe(() => randomServeNow(team));
}

function randomServeNow(team) {
  const x = (Math.random() - 0.5) * 0.07;
  const z = (Math.random() - 0.5) * 0.14;
  const direction = team === 'HOME' ? 1 : -1;
  const speed = 0.95 + Math.random() * 0.75;
  const lateral = (Math.random() - 0.5) * 0.8;
  physics.reset({ x, z }, 'serve');
  physics.launch(direction * speed, lateral, (Math.random() - 0.5) * 3);
  practiceRod = null;
  updateActiveRodGlow();
  serveTeam = team;
  setServeLabel('Random fair serve · make first contact to open scoring', false);
  setMatchStatus('LIVE PLAY', true);
}

function startPracticeScenario(scenario) {
  restartPractice = false;
  restartTimer = 0;
  if (scenario === 'power-roll') {
    physics.startPractice({ x: -0.26, z: -0.02 }, { x: 3.05, y: 0.02, z: 0.24 });
    setServeLabel('PRACTICE · power roll — hold the defense and strike the return', false);
  } else if (scenario === 'bank-shot') {
    physics.startPractice({ x: 0.20, z: 0.16 }, { x: 1.45, y: 0.05, z: 2.0 }, 8.5);
    setServeLabel('PRACTICE · bank shot — watch the side-wall rebound', false);
  } else if (scenario === 'corner-return') {
    physics.startPractice({ x: 0.535, y: TABLE.fieldY + TABLE.ballRadius + 0.018, z: 0.265 }, { x: 0.65, y: -0.18, z: 0.72 }, 3.2);
    setServeLabel('PRACTICE · corner return — the ramp should roll it back in', false);
  } else {
    physics.startPractice({ x: 0.03, z: -0.025 }, { x: 0.55, y: 0.02, z: 0.12 }, 1.2);
    setServeLabel('PRACTICE · soft handoff — control the pace through midfield', false);
  }
  setMatchStatus('PRACTICE', true);
}

function startGame(config = readSetup()) {
  currentConfig = { ...config, players: config.players.map((player) => ({ ...player })) };
  if (matchMedia('(pointer: coarse) and (max-width: 900px)').matches) {
    gameStage.classList.add('requires-landscape');
    const enterLandscape = async () => {
      try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        }
        await screen.orientation?.lock?.('landscape');
      } catch {}
    };
    void enterLandscape();
  }
  gameStarted = true;
  paused = false;
  restartTimer = 0;
  restartPractice = false;
  currentPossession = '';
  possessionSeconds = 0;
  match.configure({ mode: config.mode, target: config.target, gamesToWin: config.gamesToWin, playerNames: config.players });
  setRowsToNeutral();
  byId('setup-dialog').classList.add('is-hidden');
  byId('pause-dialog').classList.add('is-hidden');
  byId('end-dialog').classList.add('is-hidden');
  audio.startMusic();
  const scenario = config.scenario;
  if (['power-roll', 'bank-shot', 'corner-return', 'soft-handoff'].includes(scenario)) startPracticeScenario(scenario);
  else if (scenario === 'random') setupServePosition('HOME', 'random');
  else setupServePosition('HOME', serveKind(scenario));
  updateServeControlHint();
  if (scenario === 'random') showToast('Random serve. A foosman must touch the ball before a goal can count.');
}

function updateServeControlHint() {
  const serveClick = serveMouseButton.toUpperCase();
  byId('control-hint').innerHTML = `
    <span class="hint-key">${serveClick} CLICK</span> serve before play · <span class="hint-key">WHEEL CLICK</span> kick the rod in the ball's zone · <span class="hint-key">${serveClick.toUpperCase()} + DRAG</span> aim from the ball ·
    <span class="hint-key">WHEEL</span> slide assigned rods while over a handle · <span class="hint-key">HOLD HANDLE + LEFT/RIGHT</span> swivel your rods together · <span class="hint-key">W/D · E/F · R/G · T/H</span> position rods`;
}

function localNetworkControls(sampled) {
  const assignment = networkAssignment();
  const controls = {
    HOME: { defense: { slide: 0, tilt: 0, strike: false }, offense: { slide: 0, tilt: 0, strike: false } },
    AWAY: { defense: { slide: 0, tilt: 0, strike: false }, offense: { slide: 0, tilt: 0, strike: false } },
    rods: {},
    globalStrike: '',
  };
  if (!assignment) { input.consumeGlobalStrike(); return controls; }
  const sharedSlide = assignment.groups.length > 1 ? sampled.HOME[assignment.groups[0]].slide : null;
  for (const group of assignment.groups) controls[assignment.team][group] = {
    ...sampled.HOME[group],
    slide: sharedSlide ?? sampled.HOME[group].slide,
  };
  for (const row of rods) {
    if (!assignment.groups.includes(row.group)) continue;
    const source = row.id.replace(/^HOME_/, '');
    controls.rods[`${assignment.team}_${source}`] = sampled.rods?.[`HOME_${source}`] || 0;
  }
  if (input.consumeGlobalStrike()) controls.globalStrike = assignment.team;
  return controls;
}

function localMobileControls(sampled) {
  if (!input.mobileSlideActive || networkSession) return sampled;
  let team = 'HOME';
  let groups = ['defense', 'offense'];
  if (currentConfig?.mode === 'three' && currentConfig?.networkFormat !== 'three-tag') {
    team = currentConfig.singleSide === 'AWAY' ? 'AWAY' : 'HOME';
  } else if (currentConfig?.mode === 'doubles') {
    groups = [gameInfo?.rolesSwapped ? 'offense' : 'defense'];
  }
  for (const group of ['defense', 'offense']) {
    if (team !== 'HOME') sampled.HOME[group].slide = 0;
    if (team === 'HOME' && !groups.includes(group)) sampled.HOME[group].slide = 0;
    if (groups.includes(group)) sampled[team][group].slide = input.mobileSlide;
  }
  return sampled;
}

function linkFullSideControls(sampled) {
  if (networkSession) return sampled;
  const mode = currentConfig?.mode;
  const teams = mode === 'solo' ? ['HOME']
    : mode === 'singles' ? ['HOME', 'AWAY']
      : mode === 'three' && currentConfig?.networkFormat !== 'three-tag'
        ? [currentConfig.singleSide === 'AWAY' ? 'AWAY' : 'HOME']
        : [];
  for (const team of teams) {
    const defense = sampled[team].defense.slide;
    const offense = sampled[team].offense.slide;
    const sharedSlide = Math.abs(defense) >= Math.abs(offense) ? defense : offense;
    sampled[team].defense.slide = sharedSlide;
    sampled[team].offense.slide = sharedSlide;
  }
  return sampled;
}

function isNetworkBotGroup(team, group) {
  if (currentConfig?.mode === 'solo' && team === 'AWAY') return true;
  if (!networkSession?.host || !roomClient?.room) return false;
  return roomClient.room.seats.some(seat => {
    if (!seat.bot && seat.connected) return false;
    const assignment = networkSeatAssignment(seat.seat, gameInfo);
    return !!assignment && assignment.team === team && assignment.groups.includes(group);
  });
}

function isNetworkRemoteRow(row) {
  if (!networkSession?.host || !roomClient?.room) return false;
  return roomClient.room.seats.some(seat => {
    if (seat.seat === roomClient.seat || seat.bot || !seat.connected) return false;
    const assignment = networkSeatAssignment(seat.seat, gameInfo);
    return !!assignment && assignment.team === row.team && assignment.groups.includes(row.group);
  });
}

function networkInputPacket() {
  const assignment = networkAssignment();
  return {
    round: gameInfo?.round || 0,
    rods: assignment ? rods.filter(canControlRod).map(row => ({
      id: row.id,
      z: row.object.position.z,
      angle: row.object.rotation.z,
      omega: row.angularVelocity || 0,
      kickMode: row.kickMode || '',
      kickModeTimer: row.kickModeTimer || 0,
      kickTimer: row.kickTimer || 0,
      controlHold: row.controlHold === true,
    })) : [],
  };
}

function applyRemoteInputs() {
  if (!networkSession?.host) return;
  for (const [seat, packet] of networkInputs) {
    if (!packet || packet.round !== (gameInfo?.round || 0) || !Array.isArray(packet.rods)) continue;
    const player = roomClient?.room?.seats?.find(candidate => candidate.seat === Number(seat));
    if (!player?.connected || player.bot) continue;
    const assignment = networkSeatAssignment(Number(seat), gameInfo);
    if (!assignment) continue;
    for (const state of packet.rods) {
      const row = rods.find(candidate => candidate.id === state.id);
      if (!row || row.team !== assignment.team || !assignment.groups.includes(row.group)) continue;
      const oldZ = row.object.position.z;
      const oldAngle = row.object.rotation.z;
      const oldKickTimer = row.kickTimer || 0;
      if (Number.isFinite(state.z)) row.object.position.z = THREE.MathUtils.clamp(state.z, row.baseZ - row.slideRange, row.baseZ + row.slideRange);
      if (Number.isFinite(state.angle)) row.object.rotation.z = THREE.MathUtils.clamp(state.angle, -ROD_ANGLE_LIMIT, ROD_ANGLE_LIMIT);
      row.angularVelocity = Number.isFinite(state.omega) ? THREE.MathUtils.clamp(state.omega, -40, 40) : 0;
      row.kickMode = ['soft', 'hard', 'straight', 'flick'].includes(state.kickMode) ? state.kickMode : '';
      row.kickModeTimer = Number.isFinite(state.kickModeTimer) ? THREE.MathUtils.clamp(state.kickModeTimer, 0, 0.8) : 0;
      row.kickTimer = Number.isFinite(state.kickTimer) ? THREE.MathUtils.clamp(state.kickTimer, 0, 0.8) : 0;
      row.controlHold = state.controlHold === true;
      row.manualTurnSpeed = 0;
      if (oldKickTimer > 0 && row.kickTimer === 0) {
        row.manualAngle = 0;
        row.manualTurnSpeed = 0;
      }
      if (Math.abs(row.angularVelocity) > 2.4 || Math.abs(row.object.position.z - oldZ) > 0.002) audio.rod(Math.max(Math.abs(row.angularVelocity), Math.abs(row.object.position.z - oldZ) * 14, Math.abs(row.object.rotation.z - oldAngle) * 10));
    }
  }
}

function createNetworkSnapshot() {
  return {
    physics: {
      position: { ...physics.position }, velocity: { ...physics.velocity }, spinY: physics.spinY,
      state: physics.state, touchedSinceServe: physics.touchedSinceServe, servePortSide: physics.servePortSide,
      slowTime: physics.slowTime, lastHit: physics.lastHit,
    },
    rows: rods.map(row => ({ id: row.id, z: row.object.position.z, angle: row.object.rotation.z,
      omega: row.angularVelocity || 0, kickMode: row.kickMode || '', kickModeTimer: row.kickModeTimer || 0,
      kickTimer: row.kickTimer || 0, controlHold: row.controlHold === true })),
    match: gameInfo,
    paused,
    restartTimer,
    restartTeam,
    restartAfterGame,
    status: byId('match-status').textContent,
    statusLive: byId('match-status').parentElement.classList.contains('is-live'),
    serveLabel: byId('serve-label').textContent,
    serveTeam,
    endVisible: !byId('end-dialog').classList.contains('is-hidden'),
    ballRotation: ballMesh ? [ballMesh.rotation.x, ballMesh.rotation.y, ballMesh.rotation.z] : [0, 0, 0],
    audioEvent: latestNetworkAudioEvent,
  };
}

function applyNetworkSnapshot(snapshot, restoreHost = false) {
  if (!snapshot || (networkSession?.host && !restoreHost)) return;
  latestNetworkSnapshot = snapshot;
  if (snapshot.physics) Object.assign(physics, snapshot.physics, {
    position: { ...snapshot.physics.position }, velocity: { ...snapshot.physics.velocity },
  });
  if (Array.isArray(snapshot.rows)) {
    for (const state of snapshot.rows) {
      const row = rods.find(candidate => candidate.id === state.id);
      if (!row || (!restoreHost && canControlRod(row))) continue;
      const oldKickTimer = row.kickTimer || 0;
      if (Number.isFinite(state.z)) row.object.position.z = state.z;
      if (Number.isFinite(state.angle)) row.object.rotation.z = state.angle;
      row.angularVelocity = Number(state.omega) || 0;
      row.kickTimer = Number(state.kickTimer) || 0;
      row.controlHold = state.controlHold === true;
      if (oldKickTimer > 0 && row.kickTimer === 0) row.manualAngle = 0;
      row.kickMode = state.kickMode || '';
      row.kickModeTimer = Number(state.kickModeTimer) || 0;
    }
  }
  if (snapshot.match) match.restore(snapshot.match);
  if (snapshot.status) setMatchStatus(snapshot.status, snapshot.statusLive === true);
  if (snapshot.serveLabel) byId('serve-label').textContent = snapshot.serveLabel;
  if (snapshot.serveTeam === 'HOME' || snapshot.serveTeam === 'AWAY') serveTeam = snapshot.serveTeam;
  if (pendingServeRequestTeam && (snapshot.physics?.state !== 'serve' || snapshot.serveTeam !== pendingServeRequestTeam)) {
    pendingServeRequestTeam = '';
  }
  byId('pause-dialog').classList.toggle('is-hidden', snapshot.paused !== true);
  byId('end-dialog').classList.toggle('is-hidden', snapshot.endVisible !== true);
  paused = snapshot.paused === true;
  if (restoreHost) {
    restartTimer = Math.max(0, Number(snapshot.restartTimer) || 0);
    restartTeam = snapshot.restartTeam === 'AWAY' ? 'AWAY' : 'HOME';
    restartAfterGame = snapshot.restartAfterGame === true;
  }
  if (Array.isArray(snapshot.ballRotation) && ballMesh) ballMesh.rotation.set(...snapshot.ballRotation);
  if (snapshot.audioEvent?.id > lastNetworkAudioEvent) {
    lastNetworkAudioEvent = snapshot.audioEvent.id;
    if (snapshot.audioEvent.kind === 'goal') audio.goal();
    else audio.impact(snapshot.audioEvent.kind, snapshot.audioEvent.strength);
  }
  updateControlRows();
  updateActiveRodGlow();
}

function launchServeVector(team, dx, dy, spin = 0, fromNetwork = false) {
  if (physics.state !== 'serve' || pendingServeTimer) return;
  if (networkSession && !fromNetwork) {
    const assignment = networkAssignment();
    if (assignment?.team !== team || team !== serveTeam) return;
    if (!networkSession.host) {
      pendingServeRequestTeam = team;
      setServeLabel('SERVE REQUESTED…', false);
      roomClient.action('serve', { kind: 'aim', team, dx, dy, spin });
      return;
    }
  }
  queueServe(() => launchServeVectorNow(team, dx, dy, spin));
}

function launchServeVectorNow(team, dx, dy, spin = 0) {
  if (physics.state !== 'serve') return;
  const side = team === 'HOME' ? 1 : -1;
  let vx = dx;
  let vz = dy;
  if (Math.hypot(vx, vz) < 0.2) {
    vx = team === 'HOME' ? 1.25 : -1.25;
    vz = -side * 1.45;
  }
  const speed = Math.hypot(vx, vz);
  const power = THREE.MathUtils.clamp(speed, 0.65, 3.9);
  const factor = power / Math.max(0.001, speed);
  const servePortSide = currentConfig?.scenario === 'manual' ? Math.sign(physics.position.z) : 0;
  physics.launch(vx * factor, vz * factor, spin, servePortSide);
  practiceRod = null;
  updateActiveRodGlow();
  serveArrow.visible = false;
  setServeLabel('No goal until a foosman makes first contact', false);
  setMatchStatus('LIVE PLAY', true);
  audio.rod(3.5);
}

function defaultServe(team = serveTeam, fromNetwork = false) {
  const side = team === 'HOME' ? 1 : -1;
  if (physics.state !== 'serve' || pendingServeTimer) return;
  if (networkSession && !fromNetwork) {
    const assignment = networkAssignment();
    if (assignment?.team !== team || team !== serveTeam) return;
    if (!networkSession.host) {
      pendingServeRequestTeam = team;
      setServeLabel('SERVE REQUESTED…', false);
      roomClient.action('serve', { kind: 'default', team });
      return;
    }
  }
  const kind = serveKind();
  if (kind === 'random') {
    randomServe(team);
    return;
  }
  launchServeVector(team, team === 'HOME' ? 1.25 : -1.25, -side * 1.45, 0);
}

function onPhysicsGoal(team) {
  if (networkSession?.host) latestNetworkAudioEvent = { id: ++networkAudioCounter, kind: 'goal', strength: 1 };
  setActiveRod(null);
  updateControlRows();
  if (isPracticeScenario()) {
    audio.goal();
    showToast('Practice goal. The drill will reset for another try.');
    restartTimer = 0.95;
    restartPractice = true;
    setMatchStatus('PRACTICE', true);
    setServeLabel('PRACTICE · goal reached; resetting the drill', false);
    return;
  }
  const result = match.goal(team);
  if (result.ignored) return;
  audio.goal();
  setMatchStatus(result.matchWon ? `${team} WINS THE MATCH` : 'GOAL', false);
  setServeLabel('GOAL · the conceding team takes the kickoff', false);
  showToast(`${team === 'HOME' ? playerForTeam(gameInfo, 'HOME').main.name : playerForTeam(gameInfo, 'AWAY').main.name} scores!`, 1700);
  if (result.matchWon) {
    setTimeout(() => {
      if (!gameStarted) return;
      const winner = playerForTeam(gameInfo, team).main.name;
      byId('end-title').textContent = `${winner} wins!`;
      byId('end-copy').textContent = `${gameInfo.games.HOME} games to ${gameInfo.games.AWAY}.`;
      byId('next-round-button').classList.toggle('is-hidden', currentConfig.mode !== 'three' || currentConfig.networkFormat !== 'three-tag');
      byId('end-dialog').classList.remove('is-hidden');
    }, 950);
  } else {
    restartTimer = 0.95;
    restartTeam = result.server;
    restartAfterGame = result.gameWon;
  }
}

function restartAfterPoint(team, afterGame = false) {
  if (!gameStarted || match.finished || paused) return;
  if (isPracticeScenario()) {
    setRowsToNeutral();
    startPracticeScenario(currentConfig.scenario);
    return;
  }
  setRowsToNeutral();
  if (afterGame) showToast('New game · partners switch offense and defense.', 1700);
  const kind = serveKind();
  if (kind === 'random') setupServePosition(team, kind);
  else setupServePosition(team, kind);
}

function applyAI(dt) {
  if (physics.state !== 'live') return;
  const difficulty = currentConfig.difficulty || 'normal';
  const speed = difficulty === 'easy' ? 0.48 : difficulty === 'hard' ? 1.25 : 0.78;
  for (const team of ['HOME', 'AWAY']) {
    for (const group of ['defense', 'offense']) {
      if (!isNetworkBotGroup(team, group)) continue;
      const groupRows = rods.filter((row) => row.team === team && row.group === group);
      if (!groupRows.length) continue;
      const nearest = groupRows.slice().sort((a, b) => Math.abs(a.object.position.x - physics.position.x) - Math.abs(b.object.position.x - physics.position.x))[0];
      if (Math.abs(nearest.object.position.x - physics.position.x) < 0.27) {
        const figure = nearest.figures.slice().sort((a, b) => Math.abs(a.position.z + nearest.object.position.z - physics.position.z) - Math.abs(b.position.z + nearest.object.position.z - physics.position.z))[0];
        if (figure) {
          const target = THREE.MathUtils.clamp(physics.position.z - figure.position.z, -nearest.slideRange, nearest.slideRange);
          for (const row of groupRows) row.aiOffset = target;
        }
      } else {
        for (const row of groupRows) row.aiOffset *= Math.exp(-0.4 * dt);
      }
      for (const row of groupRows) {
        row.aiCooldown = Math.max(0, row.aiCooldown - dt);
        const towardOwnGoal = row.team === 'AWAY' ? physics.velocity.x > 0.05 : physics.velocity.x < -0.05;
        if (row.rodType === 'goalie') {
          const distanceToRod = row.object.position.x - physics.position.x;
          const timeToRod = towardOwnGoal && Math.sign(distanceToRod) === Math.sign(physics.velocity.x)
            ? THREE.MathUtils.clamp(Math.abs(distanceToRod / physics.velocity.x), 0, 0.65)
            : 0;
          const crossingZ = physics.position.z + physics.velocity.z * timeToRod;
          row.aiOffset = THREE.MathUtils.clamp(crossingZ - row.baseZ, -row.slideRange, row.slideRange);
        }
        const target = row.baseZ + row.aiOffset;
        row.object.position.z += THREE.MathUtils.clamp(target - row.object.position.z, -speed * dt, speed * dt);
        const nearestFigure = row.figures.slice().sort((a, b) => Math.abs(a.position.z + row.object.position.z - physics.position.z) - Math.abs(b.position.z + row.object.position.z - physics.position.z))[0];
        const safeToKick = row.rodType !== 'goalie' || !towardOwnGoal;
        if (safeToKick && nearestFigure && Math.abs(row.object.position.x - physics.position.x) < 0.05
          && Math.abs(nearestFigure.position.z + row.object.position.z - physics.position.z) < 0.038
          && row.aiCooldown <= 0) kickRow(row);
      }
    }
  }
}

function animateRows(dt, controls) {
  const touchControlledRows = new Set([...touchRodPointers.values()].map((controlPointer) => controlPointer.row));
  const mouseControlledRows = pointerMode === 'rod'
    ? new Set(pointerStart?.controlledRows || (pointerStart?.row ? [pointerStart.row] : []))
    : new Set();
  const globalStrike = controls.globalStrike ?? (physics.state === 'live' ? input.consumeGlobalStrike() : '');
  if (globalStrike && physics.state === 'live' && (globalStrike !== 'AWAY' || currentConfig?.mode !== 'solo')) {
    const permitted = rods.filter(row => row.team === globalStrike && (!networkSession || canControlRod(row)));
    const active = permitted.includes(activeControlByTeam[globalStrike]) ? activeControlByTeam[globalStrike] : null;
    const possessed = activeRod?.team === globalStrike && permitted.includes(activeRod) ? activeRod : null;
    const selected = active || possessed || permitted.sort((a, b) => Math.abs(a.object.position.x - physics.position.x) - Math.abs(b.object.position.x - physics.position.x))[0];
    if (selected) kickRow(selected, globalStrike === 'HOME' ? 'straight' : 'hard');
  }
  for (const team of ['HOME', 'AWAY']) {
    for (const group of ['defense', 'offense']) {
      const botGroup = isNetworkBotGroup(team, group);
      const groupRows = rods.filter((row) => row.team === team && row.group === group);
      if (!groupRows.length) continue;
      const control = botGroup ? { slide: 0, tilt: 0, strike: false } : controls[team][group];
      if (control.strike && physics.state === 'live') kickRow(closestRow(team, group));
      for (const row of groupRows) {
        if (networkSession && !networkSession.host && !canControlRod(row)) continue;
        if (isNetworkRemoteRow(row)) continue;
        const directRow = mouseControlledRows.has(row) || touchControlledRows.has(row);
        const rowKey = controls.rods?.[row.id] || 0;
        if (rowKey && !directRow) {
          row.manualSlide = THREE.MathUtils.clamp(row.manualSlide + rowKey * 0.52 * dt, -row.slideRange, row.slideRange);
        }
        const linkedSlide = control.slide * row.slideRange;
        const slideOffset = row.manualSlide + (directRow ? 0 : linkedSlide);
        const slideTarget = THREE.MathUtils.clamp(row.baseZ + slideOffset, row.baseZ - row.slideRange, row.baseZ + row.slideRange);
        const slideSpeed = botGroup ? 0 : directRow ? 1.25 : 0.72;
        const oldSlide = row.object.position.z;
        if (slideSpeed) row.object.position.z += THREE.MathUtils.clamp(slideTarget - row.object.position.z, -slideSpeed * dt, slideSpeed * dt);
        const wasKicking = row.kickTimer > 0;
        row.kickTimer = Math.max(0, row.kickTimer - dt);
        if (wasKicking && row.kickTimer === 0) {
          row.manualAngle = 0;
          row.manualTurnSpeed = 0;
        }
        row.kickModeTimer = Math.max(0, row.kickModeTimer - dt);
        if (row.kickModeTimer === 0) row.kickMode = '';
        row.aiCooldown = Math.max(0, row.aiCooldown - dt);
        if (Math.abs(row.manualTurnSpeed) > 0.01) {
          const oldAngle = row.object.rotation.z;
          const targetAngle = THREE.MathUtils.clamp(oldAngle + row.manualTurnSpeed * dt, -ROD_ANGLE_LIMIT, ROD_ANGLE_LIMIT);
          row.object.rotation.z = targetAngle;
          if (targetAngle === -ROD_ANGLE_LIMIT || targetAngle === ROD_ANGLE_LIMIT) row.manualTurnSpeed = 0;
          else row.manualTurnSpeed *= Math.exp(-9 * dt);
          row.manualAngle = targetAngle;
        } else {
          row.manualTurnSpeed = 0;
          const targetAngle = row.kickTimer > 0
            ? kickSwingAngle(row)
            : THREE.MathUtils.clamp(row.manualAngle + (directRow ? 0 : control.tilt * 0.34), -ROD_ANGLE_LIMIT, ROD_ANGLE_LIMIT);
          const oldAngle = row.object.rotation.z;
          const maxStep = (row.kickTimer > 0 ? row.kickMaxSpeed : 5.5) * dt;
          row.object.rotation.z += THREE.MathUtils.clamp(targetAngle - oldAngle, -maxStep, maxStep);
        }
        const oldAngle = row.previousAngle;
        row.angularVelocity = dt > 0 ? (row.object.rotation.z - oldAngle) / dt : 0;
        if (Math.abs(row.angularVelocity) > 2.4 || Math.abs(row.object.position.z - oldSlide) > 0.002) audio.rod(Math.max(Math.abs(row.angularVelocity), Math.abs(row.object.position.z - oldSlide) * 14));
        row.previousAngle = row.object.rotation.z;
      }
    }
  }
}

function reachableRow() {
  let best = null;
  let bestDistance = Infinity;
  for (const row of rods) {
    if (!row.figures.length) continue;
    const xDistance = Math.abs(physics.position.x - row.object.position.x);
    if (xDistance > 0.065) continue;
    const lateral = Math.min(...row.figures.map((figure) => Math.abs(physics.position.z - (figure.position.z + row.object.position.z))));
    if (lateral > 0.06 || physics.position.y > TABLE.fieldY + 0.12) continue;
    const distance = xDistance + lateral;
    if (distance < bestDistance) { best = row; bestDistance = distance; }
  }
  return best;
}

function trackPossession(dt) {
  if (physics.state !== 'live') return;
  const row = reachableRow();
  const key = row?.id || '';
  if (key !== currentPossession) {
    currentPossession = key;
    possessionSeconds = 0;
  }
  if (!row) {
    currentPossession = '';
    possessionSeconds = 0;
    setActiveRod(null);
    setMatchStatus(isPracticeScenario() ? 'PRACTICE' : 'LIVE PLAY', true);
    return;
  }
  setActiveRod(row);
  if (isPracticeScenario()) {
    setMatchStatus(`PRACTICE · ${row.team} ${row.rodType.toUpperCase()}`, true);
    return;
  }
  possessionSeconds += dt;
  const limit = row.rodType === 'midfield' ? 10 : 15;
  const remaining = Math.max(0, limit - possessionSeconds);
  setMatchStatus(`${row.team} ${row.rodType.toUpperCase()} · ${remaining.toFixed(1)}s`, true);
  if (possessionSeconds > limit) {
    const awarded = row.team === 'HOME' ? 'AWAY' : 'HOME';
    match.server = awarded;
    match.emit();
    showToast(`${row.rodType} possession limit. Restart awarded to the other team.`);
    currentPossession = '';
    possessionSeconds = 0;
    restartAfterPoint(awarded, false);
  }
}

function resetForRestart(team, reason) {
  if (paused || match.finished) return;
  setActiveRod(null);
  updateControlRows();
  showToast(reason);
  if (isPracticeScenario()) {
    restartTimer = 0.65;
    restartPractice = true;
    setMatchStatus('PRACTICE', true);
    setServeLabel(`PRACTICE · ${reason} resetting drill`, false);
    return;
  }
  const nextTeam = team || (physics.lastHit.startsWith('AWAY') ? 'AWAY' : physics.lastHit.startsWith('HOME') ? 'HOME' : match.server);
  match.server = nextTeam;
  match.emit();
  currentPossession = '';
  possessionSeconds = 0;
  restartAfterPoint(nextTeam, false);
}

function pushTrail() {
  if (!ballMesh || !trailLine) return;
  const speed = Math.hypot(physics.velocity.x, physics.velocity.z);
  if (physics.state === 'live' && speed > 0.4) {
    trailPositions.push(ballMesh.position.clone());
    if (trailPositions.length > 6) trailPositions.shift();
  } else if (trailPositions.length) {
    trailPositions.shift();
  }
  const attr = trailLine.geometry.attributes.position;
  for (let i = 0; i < 6; i++) {
    const point = trailPositions[i] || ballMesh.position;
    attr.setXYZ(i, point.x - physics.velocity.x * 0.012 * (5 - i), point.y, point.z - physics.velocity.z * 0.012 * (5 - i));
  }
  attr.needsUpdate = true;
  trailLine.geometry.setDrawRange(0, Math.max(0, trailPositions.length));
  trailLine.visible = trailPositions.length > 1;
}

function refreshServeAim() {
  if (!serveArrow || !ballMesh || pointerMode !== 'serve') return;
  const length = Math.hypot(pointerStart.dx, pointerStart.dy);
  if (length < 8) return;
  const direction = new THREE.Vector3(
    pointerStart.dx / length,
    0,
    pointerStart.dy / length * (serveTeam === 'HOME' ? 1 : -1),
  ).normalize();
  lastAim.copy(direction);
  serveArrow.position.copy(ballMesh.position);
  serveArrow.setDirection(direction);
  serveArrow.setLength(0.15 + Math.min(0.65, length * 0.0015), 0.055, 0.03);
  serveArrow.visible = true;
  byId('serve-label').textContent = `POWER ${Math.round(Math.min(100, 20 + length / 4))}% · CURVE ${Math.round(strokeTurn * 8)}°`;
}

function beginMouseServe(event, point) {
  event.preventDefault();
  canvas.setPointerCapture(event.pointerId);
  pointerMode = 'serve';
  pointerStart = {
    button: event.button,
    originX: point.x,
    originY: point.y,
    currentX: point.x,
    currentY: point.y,
    dx: 0,
    dy: 0,
  };
  previousStroke = null;
  strokeTurn = 0;
  strokeDistance = 0;
  audio.unlock();
}

canvas.addEventListener('pointerdown', (event) => {
  if (!gameStarted || paused || (event.button !== 0 && event.button !== 2)) return;
  const rect = canvas.getBoundingClientRect();
  const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  if (cameraMode === 'free' && event.button === 0 && event.altKey) {
    pointerMode = 'camera';
    pointerStart = { x: point.x, y: point.y };
    canvas.setPointerCapture(event.pointerId);
    canvas.style.cursor = 'grabbing';
    return;
  }
  const warmupRow = event.button === 0 && physics.state === 'serve' ? rowAtHandlePoint(point) : null;
  if (event.pointerType !== 'touch' && physics.state === 'serve' && ballMesh && !warmupRow) {
    const ballPoint = projectBallToScreen();
    const nearBall = Math.hypot(point.x - ballPoint.x, point.y - ballPoint.y) < 64;
    const isServeClick = event.button === serveMouseButtonCode();
    const isAimClick = event.button === 0 && nearBall;
    if (isServeClick || isAimClick) {
      if (networkSession && networkAssignment()?.team !== serveTeam) return;
      beginMouseServe(event, point);
      return;
    }
  }
  if (event.pointerType === 'touch' && physics.state === 'serve') {
    const row = rowAtHandlePoint(point);
    if (row) {
      beginTouchRodPointer(event, point, row, true);
      return;
    }
  }
  if (physics.state === 'live') {
    if (event.pointerType === 'touch') return;
    if (event.button === 0) {
      const row = rowAtHandlePoint(point, event.pointerType, canControlRod);
      if (row) beginMouseRodPointer(event, point, row);
      else event.preventDefault();
      return;
    }
  }
  const row = warmupRow;
  if (row) {
    event.preventDefault();
    pointerMode = 'rod';
    pointerStart = {
      row,
      pointerId: event.pointerId,
      x: point.x,
      y: point.y,
      originX: point.x,
      originY: point.y,
      controlledRows: [row],
      warmup: true,
    };
    practiceRod = row;
    row.manualAngle = row.object.rotation.z;
    row.manualSlide = THREE.MathUtils.clamp(row.object.position.z - row.baseZ, -row.slideRange, row.slideRange);
    row.manualTurnSpeed = 0;
    canvas.setPointerCapture(event.pointerId);
    canvas.style.cursor = 'grabbing';
    updateActiveRodGlow();
    audio.unlock();
    return;
  }
});

canvas.addEventListener('pointermove', (event) => {
  const rect = canvas.getBoundingClientRect();
  const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  const touchControl = touchRodPointers.get(event.pointerId);
  if (touchControl) {
    const dx = point.x - touchControl.x;
    const dy = point.y - touchControl.y;
    touchControl.kickDeltaX += dx;
    const moveSeconds = Math.max(0.01, (event.timeStamp - touchControl.lastMoveAt) / 1000);
    const horizontalSpeed = dx / moveSeconds;
    if (Math.abs(horizontalSpeed) > Math.abs(touchControl.kickVelocityX)) touchControl.kickVelocityX = horizontalSpeed;
    const row = touchControl.row;
    row.manualSlide = THREE.MathUtils.clamp(row.manualSlide + dy * 0.0028, -row.slideRange, row.slideRange);
    row.manualAngle = THREE.MathUtils.clamp(row.manualAngle + dx * TOUCH_TURN_SENSITIVITY, -ROD_ANGLE_LIMIT, ROD_ANGLE_LIMIT);
    row.manualTurnSpeed = 0;
    row.object.rotation.z = row.manualAngle;
    touchControl.x = point.x;
    touchControl.y = point.y;
    touchControl.lastMoveAt = event.timeStamp;
    updateActiveRodGlow();
    return;
  }
  if (!pointerStart || !pointerMode) {
    const row = gameStarted && !paused
      ? rowAtHandlePoint(point, event.pointerType, physics.state === 'live' ? canControlRod : canPracticeRod)
      : null;
    selectedMouseRod = row;
    hoveredRod = row;
    updateActiveRodGlow();
    canvas.style.cursor = row || cameraMode === 'free' ? 'grab' : 'default';
    return;
  }
  if (pointerStart.pointerId !== undefined && event.pointerId !== pointerStart.pointerId) return;
  if (pointerMode === 'camera') {
    const dx = point.x - pointerStart.x;
    const dy = point.y - pointerStart.y;
    pointerStart.x = point.x;
    pointerStart.y = point.y;
    cameraTheta -= dx * 0.0042;
    cameraPhi += dy * 0.0038;
    placeCamera();
    return;
  }
  if (pointerMode === 'rod') {
    const dx = point.x - pointerStart.x;
    const dy = point.y - pointerStart.y;
    const controlledRows = pointerStart.controlledRows || [pointerStart.row];
    if (pointerStart.warmup) {
      const row = pointerStart.row;
      row.manualSlide = THREE.MathUtils.clamp(row.manualSlide + dy * 0.0028, -row.slideRange, row.slideRange);
      row.manualAngle = THREE.MathUtils.clamp(row.manualAngle + dx * MOUSE_TURN_SENSITIVITY, -ROD_ANGLE_LIMIT, ROD_ANGLE_LIMIT);
      row.object.rotation.z = row.manualAngle;
      row.manualTurnSpeed = 0;
    } else if (Math.abs(dx) > 0.25) {
      for (const row of controlledRows) {
        row.manualAngle = THREE.MathUtils.clamp(row.manualAngle + dx * MOUSE_TURN_SENSITIVITY, -ROD_ANGLE_LIMIT, ROD_ANGLE_LIMIT);
        row.object.rotation.z = row.manualAngle;
        row.manualTurnSpeed = 0;
        updateRodAngleIndicator(row);
      }
    }
    pointerStart.x = point.x;
    pointerStart.y = point.y;
    canvas.style.cursor = 'grabbing';
    updateActiveRodGlow();
    return;
  }
  const dx = point.x - pointerStart.currentX;
  const dy = point.y - pointerStart.currentY;
  strokeDistance += Math.hypot(dx, dy);
  if (previousStroke && Math.hypot(dx, dy) > 1) {
    const a = Math.atan2(previousStroke.y, previousStroke.x);
    const b = Math.atan2(dy, dx);
    strokeTurn += Math.atan2(Math.sin(b - a), Math.cos(b - a));
  }
  if (Math.hypot(dx, dy) > 1) previousStroke = { x: dx, y: dy };
  pointerStart.currentX = point.x;
  pointerStart.currentY = point.y;
  pointerStart.dx = point.x - pointerStart.originX;
  pointerStart.dy = point.y - pointerStart.originY;
  refreshServeAim();
});

function releasePointer(event) {
  const touchControl = touchRodPointers.get(event.pointerId);
  if (touchControl) {
    if (!touchControl.warmup && event.type !== 'pointercancel'
      && Math.abs(touchControl.kickDeltaX) >= 24
      && Math.abs(touchControl.kickVelocityX) >= 220) {
      const flickSpeed = Math.abs(touchControl.kickVelocityX);
      const strength = THREE.MathUtils.clamp((flickSpeed - 80) / 900, 0.12, 1);
      kickRow(touchControl.row, 'flick', strength, touchControl.kickVelocityX);
      audio.unlock();
    }
    touchRodPointers.delete(event.pointerId);
    if (!touchRodPointers.size && pointerMode === 'touch-rod') pointerMode = '';
    updateActiveRodGlow();
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    return;
  }
  if (!pointerStart || !pointerMode
    || (pointerStart.pointerId !== undefined && event.pointerId !== pointerStart.pointerId)) return;
  const releasedMode = pointerMode;
  const rect = canvas.getBoundingClientRect();
  const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  if (pointerMode === 'serve') {
    const dx = pointerStart.dx;
    const dy = pointerStart.dy;
    const distance = Math.hypot(dx, dy);
    if (distance > 12) {
      const power = THREE.MathUtils.clamp(0.55 + distance * 0.014, 0.65, 4.6);
      const direction = new THREE.Vector3(dx, 0, dy * (serveTeam === 'HOME' ? 1 : -1)).normalize();
      const spin = THREE.MathUtils.clamp(strokeTurn * 4.8, -22, 22);
      launchServeVector(serveTeam, direction.x * power, direction.z * power, spin);
    } else if (event.type !== 'pointercancel' && pointerStart.button === serveMouseButtonCode()) {
      defaultServe(serveTeam);
    }
    serveArrow.visible = false;
  }
  if (releasedMode === 'rod' && event.type !== 'pointercancel' && physics.state === 'serve'
    && Math.hypot(point.x - pointerStart.originX, point.y - pointerStart.originY) < 8
    && (!networkSession || networkAssignment()?.team === serveTeam)) defaultServe(serveTeam);
  if (releasedMode === 'rod') {
    pointerStart.row.controlHold = false;
  }
  if (releasedMode === 'rod' && event.type === 'pointercancel') {
    for (const row of pointerStart.controlledRows || [pointerStart.row]) row.manualTurnSpeed = 0;
  }
  pointerMode = '';
  pointerStart = null;
  previousStroke = null;
  updateActiveRodGlow();
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  canvas.style.cursor = cameraMode === 'free' ? 'grab' : 'default';
}
canvas.addEventListener('pointerup', releasePointer);
canvas.addEventListener('pointercancel', releasePointer);
canvas.addEventListener('auxclick', (event) => {
  if (event.button !== 1) return;
  event.preventDefault();
  if (!gameStarted || paused || physics.state !== 'live') return;
  const row = desktopKickRow();
  if (!row) return;
  kickRow(row, 'hard', 1);
  audio.unlock();
});
canvas.addEventListener('contextmenu', (event) => { if (gameStarted) event.preventDefault(); });
canvas.addEventListener('pointerleave', () => {
  if (pointerMode === 'rod' || touchRodPointers.size) return;
  selectedMouseRod = null;
  hoveredRod = null;
  updateActiveRodGlow();
  if (pointerMode !== 'camera') canvas.style.cursor = 'default';
});
canvas.addEventListener('wheel', (event) => {
  const row = pointerStart?.row || selectedMouseRod || hoveredRod;
  const controlledRows = gameStarted && !paused && physics.state === 'live'
    ? mouseSlideRows(row).filter(canControlRod)
    : [];
  if (controlledRows.length) {
    event.preventDefault();
    const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? window.innerHeight : 1;
    const delta = THREE.MathUtils.clamp(event.deltaY * scale, -240, 240);
    for (const slideRow of controlledRows) {
      slideRow.manualSlide = THREE.MathUtils.clamp(
        slideRow.manualSlide + (delta / 600) * slideRow.slideRange,
        -slideRow.slideRange,
        slideRow.slideRange,
      );
      slideRow.object.position.z = slideRow.baseZ + slideRow.manualSlide;
    }
    audio.unlock();
    return;
  }
  event.preventDefault();
  cameraDistance = THREE.MathUtils.clamp(cameraDistance * (event.deltaY > 0 ? 1.08 : 0.92), 1.42, 3.6);
  placeCamera();
}, { passive: false });

function resize() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

function startServeFromGamepad(team, x, y) {
  const servingTeam = networkSession ? networkAssignment()?.team : team;
  if (!gameStarted || physics.state !== 'serve' || paused || serveTeam !== servingTeam) return;
  const side = servingTeam === 'HOME' ? 1 : -1;
  const forward = Math.hypot(x, y) > 0.2;
  if (!forward) return defaultServe(servingTeam);
  const magnitude = THREE.MathUtils.clamp(Math.hypot(x, y) * 3.2, 0.8, 4.3);
  launchServeVector(servingTeam, x * magnitude, y * side * magnitude, 0);
}
input.onServe = startServeFromGamepad;

input.attachMobileControls(byId('mobile-rod-slider'), byId('mobile-kick-button'), mobileKick);

const gameStage = byId('game-stage');
const footerActions = byId('footer-actions');
const mobileMenuButton = byId('mobile-menu-button');
const settingsButton = byId('settings-button');
const serveClickSelect = byId('serve-click-select');
serveClickSelect.value = serveMouseButton;
serveClickSelect.addEventListener('change', () => {
  serveMouseButton = serveClickSelect.value === 'right' ? 'right' : 'left';
  try {
    localStorage.setItem(SERVE_MOUSE_BUTTON_KEY, serveMouseButton);
  } catch {}
  updateServeControlHint();
});

function closeMobileMenu() {
  gameStage.classList.remove('is-menu-open');
  mobileMenuButton.setAttribute('aria-expanded', 'false');
  mobileMenuButton.setAttribute('aria-label', 'Open game menu');
  mobileMenuButton.textContent = '☰';
}
mobileMenuButton.addEventListener('click', () => {
  const open = gameStage.classList.toggle('is-menu-open');
  if (open) {
    byId('settings-panel').classList.remove('is-open');
    gameStage.classList.remove('settings-open');
    settingsButton.setAttribute('aria-expanded', 'false');
  }
  mobileMenuButton.setAttribute('aria-expanded', String(open));
  mobileMenuButton.setAttribute('aria-label', open ? 'Close game menu' : 'Open game menu');
  mobileMenuButton.textContent = open ? '×' : '☰';
});
footerActions.addEventListener('click', closeMobileMenu);

function setOnlineStatus(message, isError = false) {
  const node = byId('online-status');
  node.textContent = message;
  node.classList.toggle('is-error', isError);
}

function seatRole(room, seat) {
  if (room.format === 'singles') return seat === 0 ? 'HOME · BOTH ROD GROUPS' : 'AWAY · BOTH ROD GROUPS';
  if (room.format === 'three-split') {
    const singleSide = room.singleSide === 'AWAY' ? 'AWAY' : 'HOME';
    if (seat === 0) return singleSide === 'HOME' ? 'HOME · BOTH ROD GROUPS' : 'HOME · DEFENSE';
    if (seat === 1) return singleSide === 'AWAY' ? 'AWAY · BOTH ROD GROUPS' : 'AWAY · DEFENSE';
    return singleSide === 'HOME' ? 'AWAY · OFFENSE' : 'HOME · OFFENSE';
  }
  if (room.format === 'three-tag') {
    if (seat === 0) return 'HOME · BOTH ROD GROUPS';
    return seat === 1 ? 'AWAY · TAG PARTNER A' : 'AWAY · TAG PARTNER B';
  }
  return ['HOME · DEFENSE', 'HOME · OFFENSE', 'AWAY · DEFENSE', 'AWAY · OFFENSE'][seat] || 'PLAYER';
}

function updateRoomUrl(code = '') {
  const url = new URL(location.href);
  if (code) url.searchParams.set('room', code);
  else url.searchParams.delete('room');
  history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
}

function renderRoomState(room) {
  const lobby = byId('room-lobby');
  if (!room) { lobby.classList.add('is-hidden'); return; }
  lobby.classList.remove('is-hidden');
  byId('room-code-value').textContent = room.code;
  byId('join-room-code').value = room.code;
  updateRoomUrl(room.code);
  byId('room-invite-copy').textContent = room.hostConnected
    ? 'Send the link or code to your friends. A bot can be replaced by a friend before the match starts.'
    : 'Waiting for the host to reconnect.';
  const list = byId('room-seat-list');
  list.replaceChildren();
  for (const seat of room.seats) {
    const item = document.createElement('li');
    item.className = 'room-seat';
    const line = document.createElement('div'); line.className = 'room-seat-line';
    const avatar = document.createElement('span'); avatar.className = 'room-seat-avatar'; avatar.textContent = seat.avatar;
    const name = document.createElement('span'); name.className = 'room-seat-name'; name.textContent = seat.name;
    line.append(avatar, name); item.append(line);
    const role = document.createElement('span'); role.className = 'room-seat-role'; role.textContent = seatRole(room, seat.seat);
    const state = document.createElement('span'); state.className = 'room-seat-state';
    state.textContent = seat.bot ? 'BOT READY' : seat.host ? (seat.connected ? 'HOST · YOU' : 'HOST · OFFLINE') : seat.name === 'Open seat' ? 'WAITING FOR PLAYER' : seat.connected ? 'CONNECTED' : 'DISCONNECTED';
    item.append(role, state);
    if (roomClient?.isHost && !room.started && seat.seat !== roomClient.seat && (seat.bot || seat.name === 'Open seat' || !seat.connected)) {
      const botButton = document.createElement('button');
      botButton.type = 'button'; botButton.className = 'seat-bot-button';
      botButton.textContent = seat.bot ? 'REMOVE BOT' : seat.name === 'Open seat' ? 'ADD BOT' : 'REPLACE WITH BOT';
      botButton.addEventListener('click', () => roomClient.setBot(seat.seat, !seat.bot));
      item.append(botButton);
    }
    list.append(item);
  }
  const isHost = roomClient?.isHost === true;
  const allFilled = room.seats.length > 0 && room.seats.every(seat => seat.bot || (seat.name !== 'Open seat' && seat.connected));
  byId('fill-bots-button').classList.toggle('is-hidden', !isHost || room.started);
  byId('start-online-button').classList.toggle('is-hidden', !isHost || room.started);
  byId('start-online-button').disabled = !allFilled || !room.hostConnected || room.started;
  byId('leave-room-button').classList.toggle('is-hidden', room.started);
  if (!isHost && !room.started) {
    let note = byId('room-guest-note');
    if (!note) { note = document.createElement('p'); note.id = 'room-guest-note'; note.className = 'room-guest-note'; lobby.append(note); }
    note.textContent = 'You joined the table. The host will start the match when everyone is ready.';
  } else byId('room-guest-note')?.remove();
  if (room.started) setOnlineStatus(`Room ${room.code} is in play.`);
  else setOnlineStatus(isHost ? `Lobby ${room.code} is ready. Invite friends or fill seats with bots.` : `Joined lobby ${room.code}.`);
}

function onlineIdentity() {
  const name = byId('online-name').value.trim().slice(0, 16) || 'Player';
  const avatar = byId('online-avatar').value;
  return { name, avatar };
}

function onlineSettings() {
  return {
    format: byId('online-format').value,
    singleSide: byId('online-three-single-side').value,
    target: Number(byId('target-select').value),
    gamesToWin: Number(byId('format-select').value),
    scenario: byId('scenario-select').value,
    ...onlineIdentity(),
  };
}

function updateNetworkSession(config) {
  networkSession = { seat: roomClient.seat, host: roomClient.isHost, format: config.networkFormat };
  currentConfig = { ...config, networked: true, players: config.players.map(player => ({ ...player })) };
  networkInputs.clear();
  latestNetworkSnapshot = null;
  lastNetworkSnapshotSent = 0;
  lastNetworkAudioEvent = 0;
  latestNetworkAudioEvent = null;
  cameraMode = 'player';
  cameraTheta = networkAssignment()?.team === 'AWAY' ? Math.PI : 0;
  byId('camera-button').textContent = 'Camera: player';
  placeCamera();
  startGame(currentConfig);
}

function nextThreePlayerRound() {
  match.nextThreePlayerRound();
  byId('end-dialog').classList.add('is-hidden');
  paused = false;
  setRowsToNeutral();
  setupServePosition('HOME', serveKind(currentConfig.scenario));
  showToast(`Round ${gameInfo.round + 1}. One player sits out.`);
}

function handleNetworkAction(seat, action, payload) {
  if (!networkSession?.host) return;
  if (action === 'pause') {
    paused = true;
    byId('pause-dialog').classList.remove('is-hidden');
    setMatchStatus('PAUSED', false);
  } else if (action === 'resume') {
    paused = false;
    byId('pause-dialog').classList.add('is-hidden');
    setMatchStatus(physics.state === 'live' ? 'LIVE PLAY' : 'READY TO PLAY', physics.state === 'live');
  } else if (action === 'next-round' && gameInfo?.mode === 'three' && currentConfig?.networkFormat === 'three-tag') {
    nextThreePlayerRound();
  } else if (action === 'rematch' || action === 'new-game') {
    roomClient.rematch();
  } else if (action === 'serve' && payload?.team === serveTeam) {
    const assignment = networkSeatAssignment(seat, gameInfo);
    if (!assignment || assignment.team !== payload.team) return;
    if (payload.kind === 'aim') launchServeVector(payload.team, payload.dx, payload.dy, payload.spin || 0, true);
    else defaultServe(payload.team, true);
  }
}

roomClient = new FoosballRoomClient({
  onRoom: renderRoomState,
  onStart: updateNetworkSession,
  onInput: (seat, packet) => networkInputs.set(seat, packet),
  onSnapshot: snapshot => applyNetworkSnapshot(snapshot, roomClient?.isHost === true),
  onAction: handleNetworkAction,
  onError: message => setOnlineStatus(message, true),
});

byId('create-room-button').addEventListener('click', async () => {
  byId('create-room-button').disabled = true;
  setOnlineStatus('Creating your lobby…');
  try {
    await roomClient.create(onlineSettings());
    setOnlineStatus(`Lobby ${roomClient.code} created.`);
  } catch (error) { setOnlineStatus(error.message || 'Could not create the lobby.', true); }
  finally { byId('create-room-button').disabled = false; }
});

byId('join-room-button').addEventListener('click', async () => {
  byId('join-room-button').disabled = true;
  setOnlineStatus('Joining the lobby…');
  try {
    await roomClient.join(byId('join-room-code').value, onlineIdentity());
    setOnlineStatus(`Joined lobby ${roomClient.code}.`);
  } catch (error) { setOnlineStatus(error.message || 'Could not join the lobby.', true); }
  finally { byId('join-room-button').disabled = false; }
});

byId('join-room-code').addEventListener('input', event => { event.target.value = event.target.value.toUpperCase().replace(/[^A-Z2-9]/g, '').slice(0, 5); });
byId('copy-room-link').addEventListener('click', async () => {
  const link = `${location.origin}${location.pathname}?room=${roomClient.code}`;
  try { await navigator.clipboard.writeText(link); setOnlineStatus('Invite link copied.'); }
  catch { setOnlineStatus(`Copy this invite: ${link}`); }
});
byId('fill-bots-button').addEventListener('click', () => {
  const seats = roomClient.room?.seats || [];
  const open = seats.filter(seat => !seat.bot && seat.name === 'Open seat');
  if (open.length) for (const seat of open) roomClient.setBot(seat.seat, true);
  else for (const seat of seats.filter(candidate => candidate.bot)) roomClient.setBot(seat.seat, false);
});
byId('start-online-button').addEventListener('click', () => roomClient.start({
  target: Number(byId('target-select').value),
  gamesToWin: Number(byId('format-select').value),
  scenario: byId('scenario-select').value,
  singleSide: byId('online-three-single-side').value,
}));
byId('leave-room-button').addEventListener('click', () => {
  roomClient.disconnect();
  networkSession = null;
  networkInputs.clear();
  latestNetworkSnapshot = null;
  byId('room-lobby').classList.add('is-hidden');
  updateRoomUrl('');
  setOnlineStatus('You left the lobby.');
});

const requestedRoom = new URLSearchParams(location.search).get('room')?.toUpperCase();
if (requestedRoom) {
  byId('join-room-code').value = requestedRoom;
  setOnlineStatus('Invite code ready. Enter your name and join.');
  roomClient.reconnect(requestedRoom).then(reconnected => {
    if (!reconnected) setOnlineStatus('Invite code ready. Enter your name and join.');
  }).catch(error => setOnlineStatus(error.message || 'Could not reconnect to that room.', true));
}

byId('mode-select').addEventListener('change', renderPlayerFields);
byId('online-format').addEventListener('change', renderOnlineFields);
renderPlayerFields();
renderOnlineFields();
byId('setup-form').addEventListener('submit', (event) => {
  event.preventDefault();
  roomClient.disconnect();
  networkSession = null;
  networkInputs.clear();
  latestNetworkSnapshot = null;
  byId('room-lobby').classList.add('is-hidden');
  updateRoomUrl('');
  startGame(readSetup());
});
byId('rules-button').addEventListener('click', () => byId('rules-dialog').classList.remove('is-hidden'));
byId('close-rules').addEventListener('click', () => byId('rules-dialog').classList.add('is-hidden'));
byId('rules-dialog').addEventListener('pointerdown', (event) => { if (event.target === byId('rules-dialog')) byId('rules-dialog').classList.add('is-hidden'); });
byId('pause-button').addEventListener('click', () => {
  if (!gameStarted) return;
  if (networkSession && !networkSession.host) { roomClient.action('pause'); return; }
  paused = true;
  byId('pause-dialog').classList.remove('is-hidden');
  setMatchStatus('PAUSED', false);
});
byId('resume-button').addEventListener('click', () => {
  if (networkSession && !networkSession.host) { roomClient.action('resume'); return; }
  paused = false;
  byId('pause-dialog').classList.add('is-hidden');
  setMatchStatus(physics.state === 'live' ? 'LIVE PLAY' : 'READY TO PLAY', physics.state === 'live');
  audio.startMusic();
});
byId('new-game-button').addEventListener('click', () => {
  if (networkSession) {
    if (networkSession.host) roomClient.rematch();
    else roomClient.action('rematch');
    return;
  }
  paused = true;
  byId('pause-dialog').classList.add('is-hidden');
  byId('setup-dialog').classList.remove('is-hidden');
});
byId('rematch-button').addEventListener('click', () => {
  if (networkSession) {
    if (networkSession.host) roomClient.rematch();
    else roomClient.action('rematch');
  } else startGame(currentConfig || readSetup());
});
byId('next-round-button').addEventListener('click', () => {
  if (currentConfig?.networkFormat !== 'three-tag') return;
  if (networkSession && !networkSession.host) { roomClient.action('next-round'); return; }
  nextThreePlayerRound();
});
byId('camera-button').addEventListener('click', () => {
  cameraMode = cameraMode === 'player' ? 'free' : 'player';
  byId('camera-button').textContent = `Camera: ${cameraMode}`;
  if (cameraMode === 'player') {
    cameraTheta = networkSession && networkAssignment()?.team === 'AWAY' ? Math.PI : 0;
    cameraPhi = 0.70;
    cameraDistance = 1.9;
  }
  placeCamera();
});
byId('music-button').addEventListener('click', () => {
  audio.setMuted(!audio.muted);
  byId('music-button').textContent = audio.muted ? '♪̸' : '♫';
  if (!audio.muted) audio.startMusic();
});
settingsButton.addEventListener('click', () => {
  const open = !byId('settings-panel').classList.contains('is-open');
  byId('settings-panel').classList.toggle('is-open', open);
  gameStage.classList.toggle('settings-open', open);
  settingsButton.setAttribute('aria-expanded', String(open));
});
byId('music-volume').addEventListener('input', (event) => audio.setMusicVolume(event.target.value));
byId('sfx-volume').addEventListener('input', (event) => audio.setSfxVolume(event.target.value));

function physicsCallbacks() {
  return {
    onGoal: onPhysicsGoal,
    onImpact: (kind, strength) => {
      audio.impact(kind, strength);
      if (networkSession?.host) latestNetworkAudioEvent = { id: ++networkAudioCounter, kind, strength };
    },
    onContact: (row) => {
      currentPossession = row.id;
      byId('serve-label').textContent = isPracticeScenario()
        ? `PRACTICE · ${row.team} ${row.rodType.toUpperCase()} CONTACT`
        : `${row.team} ${row.rodType.toUpperCase()} CONTACT · scoring is live`;
    },
    onDeadBall: () => resetForRestart('', 'Dead ball · restart from the nearest rod.'),
    onOffTable: () => resetForRestart('', 'Ball off the table · reset and serve again.'),
  };
}

function loop(now) {
  requestAnimationFrame(loop);
  resize();
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000 || 0));
  lastFrame = now;
  const networkGuest = networkSession && !networkSession.host;
  if (networkGuest && gameStarted && loadedScene) {
    const controls = localNetworkControls(linkFullSideControls(localMobileControls(input.sample())));
    if (!paused) {
      updateControlRows();
      animateRows(dt, controls);
    }
    if (latestNetworkSnapshot) applyNetworkSnapshot(latestNetworkSnapshot);
    const timestamp = performance.now();
    if (roomClient && timestamp - lastNetworkInputSent >= 24) {
      lastNetworkInputSent = timestamp;
      roomClient.sendInput(networkInputPacket());
    }
    if (ballMesh) syncBall();
  } else if (gameStarted && !paused && loadedScene) {
    const sampledControls = linkFullSideControls(localMobileControls(input.sample()));
    const controls = networkSession ? localNetworkControls(sampledControls) : sampledControls;
    if (physics.state === 'serve') {
      animateRows(dt, controls);
      if (!networkSession && currentConfig?.mode === 'solo' && serveTeam === 'AWAY' && restartTimer <= 0) {
        restartTimer = 0.72;
      }
      if (restartTimer > 0) {
        restartTimer -= dt;
        if (restartTimer <= 0 && physics.state === 'serve' && !networkSession && currentConfig?.mode === 'solo' && serveTeam === 'AWAY') defaultServe('AWAY');
      }
      if (physics.state === 'serve') {
        const globalTeam = controls.globalStrike ?? input.consumeGlobalStrike();
        if (globalTeam === serveTeam) defaultServe(serveTeam);
      }
    } else if (physics.state === 'live') {
      updateControlRows();
      applyAI(dt);
      animateRows(dt, controls);
      if (networkSession?.host) applyRemoteInputs();
      accumulator += dt;
      const fixed = 1 / 120;
      const callbacks = physicsCallbacks();
      let subSteps = 0;
      while (accumulator >= fixed && subSteps < 8) {
        physics.step(fixed, rods, callbacks);
        accumulator -= fixed;
        subSteps++;
      }
      if (subSteps >= 8) accumulator = 0;
      trackPossession(dt);
      pushTrail();
    } else if (physics.state === 'dead' && !restartPractice) {
      resetForRestart('', 'Dead ball · restart from the nearest rod.');
    }
    if (restartTimer > 0 && (physics.state === 'goal' || restartPractice)) {
      restartTimer -= dt;
      if (restartTimer <= 0) {
        if (restartPractice) {
          restartPractice = false;
          restartTimer = 0;
          setRowsToNeutral();
          startPracticeScenario(currentConfig.scenario);
        } else {
          const team = restartTeam || match.server;
          const afterGame = restartAfterGame;
          restartTimer = 0;
          restartAfterGame = false;
          restartAfterPoint(team, afterGame);
        }
      }
    }
    if (ballMesh) {
      syncBall();
      if (physics.state === 'live') {
        const dtSpin = Math.min(0.05, dt);
        ballMesh.rotation.x += physics.velocity.z / TABLE.ballRadius * dtSpin;
        ballMesh.rotation.z -= physics.velocity.x / TABLE.ballRadius * dtSpin;
        ballMesh.rotation.y += physics.spinY * dtSpin * 0.05;
      }
    }
  }
  if (networkSession?.host && gameStarted && loadedScene && roomClient) {
    const timestamp = performance.now();
    if (timestamp - lastNetworkSnapshotSent >= 42) {
      lastNetworkSnapshotSent = timestamp;
      roomClient.sendSnapshot(createNetworkSnapshot());
    }
  }
  renderer.render(scene, camera);
}

resize();
placeCamera();
loadScene().catch((error) => {
  console.error('Foosball scene failed to load', error);
  byId('loading-screen').classList.add('is-done');
  showToast('The 3D table could not load. Refresh after the game assets finish building.', 5000);
});
requestAnimationFrame(loop);
