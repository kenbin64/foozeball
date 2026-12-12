const canvas = document.getElementById('tutorial-canvas');
const context = canvas.getContext('2d');
const promo = document.getElementById('promo-footage');
const renderButton = document.getElementById('render-button');
const downloadLink = document.getElementById('download-link');
const renderStatus = document.getElementById('render-status');

const WIDTH = canvas.width;
const HEIGHT = canvas.height;
const DURATION_SECONDS = 30;
const FRAME_RATE = 24;
const scenes = [
  {
    start: 0, end: 3, label: 'QUICK GUIDE', title: 'Serve · Move · Turn · Kick',
    lines: ['Foosball Fever ’76 in 30 seconds.'], icon: 'title',
  },
  {
    start: 3, end: 9, label: '01 · SERVE', title: 'Right-click to serve.',
    lines: ['Right-click serves by default; choose left-click in Settings.', 'Drag from the ball and release to aim with power.'], icon: 'right',
  },
  {
    start: 9, end: 15, label: '02 · MOVE', title: 'Hover, then scroll.',
    lines: ['Hover an assigned handle and use the wheel to slide rods.', 'One player moves all four, each through its full travel.'], icon: 'wheel',
  },
  {
    start: 15, end: 21, label: '03 · TURN', title: 'Hold a handle.',
    lines: ['Hold the left mouse button on any assigned handle.', 'Drag left or right to swivel those rods together.'], icon: 'turn',
  },
  {
    start: 21, end: 26, label: '04 · KICK', title: 'Middle-click to kick.',
    lines: ['Kick only when the ball is in a rod’s playing zone.', 'That kicker swings, then returns upright.'], icon: 'kick',
  },
  {
    start: 26, end: 30, label: '05 · TEAM ROLES', title: 'Keep your rods together.',
    lines: ['Solo: all four rods. Doubles: defense gets goalie + 2-man;', 'offense gets 5-man + 3-man.', 'Phone: left slider moves; right KICK button strikes; tap ball to serve.'], icon: 'roles',
  },
];

function roundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fill();
}

function drawArrow(ctx, x1, y1, x2, y2, color = '#f0c96f', width = 4) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - 12 * Math.cos(angle - Math.PI / 6), y2 - 12 * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(x2 - 12 * Math.cos(angle + Math.PI / 6), y2 - 12 * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
}

function drawMouse(ctx, type, time) {
  const x = 1055;
  const y = 445;
  const w = 76;
  const h = 112;
  ctx.fillStyle = '#d9cbaa';
  ctx.strokeStyle = '#d9cbaa';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 35);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#4a453c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x + w / 2, y + 1);
  ctx.lineTo(x + w / 2, y + 37);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + 5, y + 42);
  ctx.lineTo(x + w - 5, y + 42);
  ctx.stroke();

  if (type === 'right') {
    ctx.fillStyle = '#f0c96f';
    ctx.beginPath();
    ctx.roundRect(x + w / 2 + 3, y + 5, w / 2 - 7, 34, 14);
    ctx.fill();
    drawArrow(ctx, x + 10, y + 130, x + 76, y + 130, '#f0c96f', 3);
  } else if (type === 'wheel' || type === 'kick') {
    ctx.fillStyle = '#f0c96f';
    ctx.beginPath();
    ctx.roundRect(x + 30, y + 9, 16, 30, 7);
    ctx.fill();
    if (type === 'wheel') {
      drawArrow(ctx, x - 34, y + 40 + Math.sin(time * 5) * 7, x - 34, y + 97, '#f0c96f', 3);
      drawArrow(ctx, x + 110, y + 97, x + 110, y + 40 + Math.sin(time * 5) * 7, '#f0c96f', 3);
    } else {
      ctx.strokeStyle = '#f0c96f';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x + 38, y + 25, 31 + Math.sin(time * 7) * 3, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (type === 'turn') {
    drawArrow(ctx, x - 48, y + 132, x + 24, y + 132, '#f0c96f', 3);
    drawArrow(ctx, x + 124, y + 132, x + 52, y + 132, '#f0c96f', 3);
  }
}

function drawHandle(ctx, time) {
  const y = 500;
  const slide = Math.sin(time * 3) * 20;
  ctx.strokeStyle = '#b89a62';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(920, y + slide);
  ctx.lineTo(1035, y + slide);
  ctx.stroke();
  ctx.fillStyle = '#e1b858';
  roundedRect(ctx, 890, y - 20 + slide, 60, 40, 14);
  drawArrow(ctx, 850, y - 60, 950, y - 60, '#f0c96f', 3);
  drawArrow(ctx, 1100, y + 60, 1000, y + 60, '#f0c96f', 3);
}

function drawRoles(ctx) {
  const cards = [
    { x: 710, title: 'DEFENSE', rows: 'GOALIE + 2-MAN', color: '#52c9aa' },
    { x: 960, title: 'OFFENSE', rows: '5-MAN + 3-MAN', color: '#f28c57' },
  ];
  for (const card of cards) {
    ctx.fillStyle = 'rgba(255,255,255,.06)';
    roundedRect(ctx, card.x, 455, 220, 102, 10);
    ctx.fillStyle = card.color;
    ctx.font = '800 16px Arial';
    ctx.fillText(card.title, card.x + 18, 486);
    ctx.fillStyle = '#eee6d5';
    ctx.font = '700 18px Arial';
    ctx.fillText(card.rows, card.x + 18, 523);
  }
}

function drawScene(time) {
  if (promo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
    context.drawImage(promo, 0, 0, WIDTH, HEIGHT);
  } else {
    const gradient = context.createLinearGradient(0, 0, WIDTH, HEIGHT);
    gradient.addColorStop(0, '#18282a');
    gradient.addColorStop(1, '#080d12');
    context.fillStyle = gradient;
    context.fillRect(0, 0, WIDTH, HEIGHT);
  }

  context.fillStyle = 'rgba(7, 10, 12, .28)';
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = 'rgba(9, 14, 17, .90)';
  roundedRect(context, 635, 48, 590, 624, 18);
  context.fillStyle = '#e4b85c';
  context.fillRect(635, 48, 7, 624);

  const scene = scenes.find((item) => time >= item.start && time < item.end) || scenes[scenes.length - 1];
  const sceneIndex = scenes.indexOf(scene);
  const alpha = Math.min(1, (time - scene.start) / 0.22, (scene.end - time) / 0.22);
  context.save();
  context.globalAlpha = Math.max(0.35, alpha);
  context.fillStyle = '#e8bd64';
  context.font = '800 16px Arial';
  context.letterSpacing = '3px';
  context.fillText(scene.label, 685, 107);

  context.fillStyle = '#fff3d6';
  context.font = '800 38px Arial';
  const titleLines = scene.title.length > 28 ? [scene.title.slice(0, 27), scene.title.slice(27)] : [scene.title];
  titleLines.forEach((line, index) => context.fillText(line, 685, 166 + index * 45));

  let bodyY = 220 + (titleLines.length - 1) * 42;
  scene.lines.forEach((paragraph, index) => {
    const isLastMobileLine = scene.icon === 'roles' && index === 2;
    context.font = isLastMobileLine ? '19px Arial' : '23px Arial';
    context.fillStyle = isLastMobileLine ? '#bfc8c4' : '#d6d0c4';
    const maxWidth = 490;
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && context.measureText(candidate).width > maxWidth) {
        context.fillText(line, 685, bodyY);
        bodyY += isLastMobileLine ? 25 : 31;
        line = word;
      } else line = candidate;
    }
    if (line) context.fillText(line, 685, bodyY);
    bodyY += isLastMobileLine ? 30 : 39;
  });

  if (scene.icon === 'turn') drawHandle(context, time);
  else if (scene.icon === 'roles') drawRoles(context);
  else if (scene.icon !== 'title') drawMouse(context, scene.icon, time);
  else {
    context.fillStyle = '#e4b85c';
    context.font = '800 25px Arial';
    context.fillText('30-SECOND HOW-TO', 685, 490);
    context.fillStyle = '#d6d0c4';
    context.font = '20px Arial';
    context.fillText('Desktop mouse and phone touch controls', 685, 527);
  }

  context.fillStyle = 'rgba(255,255,255,.18)';
  roundedRect(context, 685, 622, 490, 5, 3);
  context.fillStyle = '#e4b85c';
  roundedRect(context, 685, 622, 490 * Math.min(1, Math.max(0, time / DURATION_SECONDS)), 5, 3);
  context.fillStyle = '#aaa18f';
  context.font = '700 12px Arial';
  context.fillText(sceneIndex === 0 ? 'FOOSBALL FEVER ’76' : `${String(sceneIndex).padStart(2, '0')} / 05`, 685, 652);
  context.fillText(`${Math.max(0, Math.ceil(DURATION_SECONDS - time))} SEC`, 1112, 652);
  context.restore();
}

function chooseMimeType() {
  const choices = [
    { mime: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' },
    { mime: 'video/mp4', extension: 'mp4' },
    { mime: 'video/webm;codecs=vp9', extension: 'webm' },
    { mime: 'video/webm', extension: 'webm' },
  ];
  return choices.find((choice) => MediaRecorder.isTypeSupported(choice.mime)) || null;
}

async function renderTutorial() {
  const format = chooseMimeType();
  if (!format || !canvas.captureStream || !window.MediaRecorder) {
    renderStatus.textContent = 'This browser cannot record the tutorial video format.';
    return;
  }
  renderButton.disabled = true;
  downloadLink.hidden = true;
  const hasPromoFootage = promo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
  if (hasPromoFootage) {
    promo.currentTime = 0;
    try {
      await promo.play();
    } catch {
      // The tutorial can still render with its animated control illustrations.
    }
  }

  const stream = canvas.captureStream(FRAME_RATE);
  const chunks = [];
  let recorder;
  try {
    recorder = new MediaRecorder(stream, { mimeType: format.mime, videoBitsPerSecond: 2800000 });
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    renderButton.disabled = false;
    renderStatus.textContent = `Could not start the video recorder: ${error.message}`;
    return;
  }
  recorder.addEventListener('dataavailable', (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  });
  recorder.addEventListener('stop', () => {
    const blob = new Blob(chunks, { type: format.mime });
    downloadLink.href = URL.createObjectURL(blob);
    downloadLink.download = `foosball-controls-tutorial.${format.extension}`;
    downloadLink.hidden = false;
    renderButton.disabled = false;
    if (hasPromoFootage) promo.pause();
    stream.getTracks().forEach((track) => track.stop());
    renderStatus.textContent = `Finished: 30 seconds, ${format.extension.toUpperCase()}, ${Math.round(blob.size / 1024 / 1024 * 10) / 10} MB. Click Download to save it.`;
  }, { once: true });

  recorder.start(1000);
  const startedAt = performance.now();
  function frame() {
    const time = Math.min(DURATION_SECONDS, (performance.now() - startedAt) / 1000);
    drawScene(time);
    renderStatus.textContent = `Rendering ${Math.min(DURATION_SECONDS, Math.floor(time))} / ${DURATION_SECONDS} seconds…`;
    if (time >= DURATION_SECONDS) recorder.stop();
    else requestAnimationFrame(frame);
  }
  frame();
}

function showInitialPreview() {
  drawScene(4.4);
  const formats = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  const available = window.MediaRecorder
    ? formats.find((type) => MediaRecorder.isTypeSupported(type)) || 'none'
    : 'not supported';
  renderStatus.textContent = `Ready · 30 seconds · ${available}`;
}

if (promo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) showInitialPreview();
else {
  promo.addEventListener('loadeddata', showInitialPreview, { once: true });
  setTimeout(() => {
    if (promo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) showInitialPreview();
  }, 1500);
}
renderButton.addEventListener('click', () => { void renderTutorial(); });
