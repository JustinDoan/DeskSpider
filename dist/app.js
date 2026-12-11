import { clamp, colors, edges, outlinePoints, exampleScene, hit, shape, sides, spawn, valid, walk } from './geometry.js';

const $ = selector => document.querySelector(selector);
const scene = $('#scene');
const context = scene.getContext('2d');
const stage = $('#stage');
const records = new Map();
const view = { scale: 1, x: 0, y: 0, width: 0, height: 0 };
const toolHints = {
  select: 'Drag to move a label or resize it by a handle.',
  floor: 'Drag across a ledge. The character can pass upward through it.',
  wall: 'Drag down a vertical edge to make it climbable.',
  box: 'Drag a rectangle, then choose solid or enterable in Labels.',
};
let current, image, selected, gesture, draft, player, game, noticeTimer;
let notchTarget=null;
let tool = 'select', boxMode = 'solid', overlay = true, space = false, loading = 0, frame = 0;
const keys = new Set();

function notice(message) {
  const element = $('#notice');
  element.textContent = message;
  element.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { element.hidden = true; }, 6500);
}

async function api(route, options) {
  const response = await fetch('/api/screenshots' + route, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function record(item) {
  return { item, undo: [], redo: [], dirty: false, saving: false, error: '' };
}

function refreshStatus() {
  const status = $('#save-status');
  status.dataset.error = Boolean(current?.error);
  $('#retry-save').hidden = !current?.error;
  if (!current) status.textContent = '';
  else if (current.item.id === 'demo') status.textContent = 'Practice sample';
  else if (current.error) status.textContent = 'Save failed';
  else if (current.saving || current.dirty) status.textContent = 'Saving…';
  else status.textContent = 'Saved locally';
}

async function save(entry) {
  if (entry.item.id === 'demo' || entry.saving || !entry.dirty) return;
  clearTimeout(entry.timer);
  entry.saving = true;
  entry.error = '';
  refreshStatus();
  try {
    while (entry.dirty) {
      entry.dirty = false;
      const { revision, labels, reviewed, app } = entry.item;
      const updated = await api('/' + entry.item.id, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision, labels, reviewed, app }),
      });
      entry.item.revision = updated.revision;
    }
  } catch (error) {
    entry.dirty = true;
    entry.error = error.message;
    notice(error.message);
  } finally {
    entry.saving = false;
    refreshStatus();
  }
}

function modified(entry = current) {
  if (entry.item.id === 'demo') return;
  entry.dirty = true;
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => save(entry), 180);
  refreshStatus();
}

function changeLabels(labels, nextSelected = selected) {
  const entry = current;
  entry.undo.push(entry.item.labels);
  if (entry.undo.length > 100) entry.undo.shift();
  entry.redo = [];
  entry.item.labels = labels;
  entry.item.reviewed = false;
  selected = nextSelected;
  modified();
  update();
}

function history(direction) {
  if (!current || game) return;
  const source = current[direction];
  if (!source.length) return;
  const destination = direction === 'undo' ? current.redo : current.undo;
  destination.push(current.item.labels);
  current.item.labels = source.pop();
  current.item.reviewed = false;
  selected = null;
  modified();
  update();
}

function replaceLabel(replacement) {
  if (game) stopGame();
  changeLabels(current.item.labels.map(label => label.id === replacement.id ? replacement : label));
}

function removeSelected() {
  if (!selected || game) return;
  changeLabels(current.item.labels.filter(label => label.id !== selected), null);
}

function button(text, handler, attrs = {}) {
  const control = document.createElement('button');
  control.textContent = text;
  for (const [name, value] of Object.entries(attrs)) control.setAttribute(name, value);
  control.addEventListener('click', handler);
  return control;
}

function describe(label) {
  if(label.outline)return 'Stepped solid';
  return label.type === 'box' ? (label.mode === 'enterable' ? 'Enterable box' : 'Solid box')
    : label.type === 'wall' ? 'Wall' : 'Floor';
}

function refreshInspector() {
  const labels = current?.item.labels ?? [];
  for (const counter of $('#counts').children) {
    const type = counter.className;
    const count = labels.filter(label => label.type === type).length;
    counter.textContent = count + ' ' + (type === 'box' ? (count === 1 ? 'box' : 'boxes') : type + (count === 1 ? '' : 's'));
  }
  const list = $('#label-list');
  const scroll = list.scrollTop;
  list.replaceChildren(...labels.map(label => button(describe(label) + ' · ' + label.x1 + ', ' + label.y1, () => {
    if (game) stopGame();
    selected = label.id;
    overlay = true;
    setTool('select');
    update();
  }, { class: 'label-row ' + label.type, 'aria-current': label.id === selected })));
  list.scrollTop = scroll;

  const detail = $('#details');
  const active = labels.find(label => label.id === selected);
  if (!active) {
    const instruction = document.createElement('p');
    instruction.className = 'muted';
    instruction.textContent = tool === 'box' && current ? 'Draw a box to choose how the character can enter it.' : 'Select a label to edit it.';
    detail.replaceChildren(instruction);
    return;
  }
  const row = document.createElement('div');
  row.className = 'detail-line';
  const heading = document.createElement('strong');
  heading.textContent = describe(active);
  heading.className = active.type;
  row.append(heading, button('Delete', removeSelected, { id: 'delete-label' }));
  detail.replaceChildren(row);
  if (active.type !== 'box') return;

  const switcher = document.createElement('div');
  switcher.className = 'mode-switch';
  for (const mode of ['solid', 'enterable']) {
    switcher.append(button(mode === 'solid' ? 'Solid' : 'Enterable', () => {
      boxMode = mode;
      if(active.mode!==mode){
        const {outline,...box}=active;
        replaceLabel({...box,mode});
      }
    }, { 'aria-pressed': String(active.mode === mode) }));
  }
  detail.append(switcher);
  if(active.mode==='solid'){
    detail.append(button('Cut corner',()=>{
      notchTarget=active.id;
      notice('Click inside the box where the two cut edges should meet. The nearest corner will be removed.');
    }));
    if(active.outline)detail.append(button('Restore rectangle',()=>{
      const {outline,...box}=active;replaceLabel(box);
    }));
    return;
  }

  const fieldset = document.createElement('fieldset');
  const legend = document.createElement('legend');
  legend.textContent = 'Blocked sides';
  fieldset.append(legend);
  for (const side of sides) {
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = active.sides.includes(side);
    checkbox.addEventListener('change', () => {
      const blocked = new Set(active.sides);
      if (checkbox.checked) blocked.add(side);
      else blocked.delete(side);
      replaceLabel({ ...active, sides: [...blocked] });
      detail.querySelectorAll('input')[sides.indexOf(side)]?.focus();
    });
    label.append(checkbox, side[0].toUpperCase() + side.slice(1));
    fieldset.append(label);
  }
  detail.append(fieldset);
}

function refreshQueue() {
  const list = $('#queue');
  const scroll = list.scrollTop;
  const entries = [...records.values()].map(entry => entry.item);
  $('#review-count').textContent = entries.filter(item => item.reviewed).length + ' / ' + entries.length + ' reviewed';
  if (entries.length) {
    list.replaceChildren(...entries.map(item => {
      const row = button('', () => open(item.id), { 'aria-current': item.id === current?.item.id, class: 'queue-row', title: item.filename });
      const state = document.createElement('em');
      state.textContent = item.reviewed ? '✓ ' : '';
      row.append(state, item.filename);
      return row;
    }));
  } else {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'Imported screenshots appear here.';
    list.replaceChildren(empty);
  }
  list.scrollTop = scroll;
  const ready = $('#ready');
  ready.disabled = !current || current.item.id === 'demo';
  ready.textContent = current?.item.reviewed ? 'Reopen for editing' : 'Mark reviewed';
}

function update() {
  refreshStatus();
  refreshInspector();
  refreshQueue();
  $('#undo').disabled = Boolean(game) || !current?.undo.length;
  $('#redo').disabled = Boolean(game) || !current?.redo.length;
  $('#visibility').disabled = !current;
  $('#visibility').textContent = overlay ? 'Hide overlay' : 'Show overlay';
  $('#visibility').setAttribute('aria-pressed', overlay);
  repaint();
}

function setTool(next) {
  if (game) stopGame();
  tool = next;
  if (next !== 'select') overlay = true;
  scene.dataset.tool = next;
  document.querySelectorAll('[data-tool]:is(button)').forEach(control => {
    control.setAttribute('aria-pressed', String(control.dataset.tool === tool));
  });
  $('#tool-hint').textContent = toolHints[tool];
}

function show(entry, picture) {
  if (game) stopGame();
  if (current && current !== entry) void save(current);
  current = entry;
  image = picture;
  selected = null;
  gesture = null;
  draft = null;
  overlay = true;
  if (tool === 'select') setTool('floor');
  $('#file-name').textContent = entry.item.filename;
  $('#dimensions').textContent = entry.item.width + ' × ' + entry.item.height;
  $('#welcome').hidden = true;
  $('#app-field').hidden = entry.item.id === 'demo';
  $('#app-name').value = entry.item.app ?? '';
  $('#play').disabled = false;
  fit();
  update();
}

async function open(id) {
  const request = ++loading;
  const entry = records.get(id);
  try {
    const picture = new Image();
    picture.src = '/api/screenshots/' + id + '/image';
    await picture.decode();
    if (request === loading) show(entry, picture);
  } catch {
    if (request === loading) notice('Could not open that screenshot.');
  }
}

async function importImages(files) {
  const photos = [...files].filter(file => file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(file.name));
  if (!photos.length) return;
  $('#import').disabled = true;
  let first;
  const errors = [];
  try {
    for (const photo of photos) {
      try {
        const bitmap = await createImageBitmap(photo);
        try {
          if (bitmap.width > 10000 || bitmap.height > 10000 || bitmap.width * bitmap.height > 36_000_000) {
            throw new Error('Screenshot is too large.');
          }
          const buffer = document.createElement('canvas');
          buffer.width = bitmap.width;
          buffer.height = bitmap.height;
          buffer.getContext('2d').drawImage(bitmap, 0, 0);
          const png = await new Promise(resolve => buffer.toBlob(resolve, 'image/png'));
          if (!png) throw new Error('Could not encode the screenshot.');
          const name = photo.name === 'image.png' ? 'Screenshot ' + new Date().toLocaleString() + '.png' : photo.name;
          const item = await api('?name=' + encodeURIComponent(name), {
            method: 'POST', headers: { 'Content-Type': 'image/png' }, body: png,
          });
          records.set(item.id, record(item));
          first ??= item.id;
        } finally {
          bitmap.close();
        }
      } catch (error) {
        errors.push(photo.name + ' · ' + error.message);
      }
    }
    if (first) await open(first);
    if (errors.length) notice(errors.join(' · '));
  } finally {
    $('#import').disabled = false;
  }
}

function zoomLabel() { $('#zoom-level').textContent = Math.round(view.scale * 100) + '%'; }

function fitScale() {
  const item = current.item;
  return Math.max(.01, Math.min((view.width - 26) / item.width, (view.height - 26) / item.height));
}

function fit() {
  if (!current) return;
  view.scale = Math.min(2, fitScale());
  view.x = (view.width - current.item.width * view.scale) / 2;
  view.y = (view.height - current.item.height * view.scale) / 2;
  zoomLabel();
  repaint();
}

function zoom(factor, point = { x: view.width / 2, y: view.height / 2 }) {
  if (!current) return;
  const old = view.scale;
  view.scale = clamp(old * factor, fitScale() / 2, 12);
  view.x = point.x - (point.x - view.x) * view.scale / old;
  view.y = point.y - (point.y - view.y) * view.scale / old;
  zoomLabel();
  repaint();
}

function pointer(event) {
  const bounds = scene.getBoundingClientRect();
  return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
}

function coordinates(point) {
  const { width, height } = current.item;
  return {
    x: clamp(Math.round((point.x - view.x) / view.scale), 0, width),
    y: clamp(Math.round((point.y - view.y) / view.scale), 0, height),
  };
}

function drawLabel(label, active = false) {
  const { type, x1, x2, y1, y2 } = label;
  const ink = colors[type];
  context.lineWidth = (active ? 3 : 2) / view.scale;
  context.lineCap = 'round';
  context.strokeStyle = ink;
  context.fillStyle = ink;
  if(label.outline){
    context.beginPath();
    outlinePoints(label).forEach(([x,y],i)=>i?context.lineTo(x,y):context.moveTo(x,y));
    context.closePath();context.globalAlpha=.2;context.fill();context.globalAlpha=1;context.stroke();
  }else if (type === 'box') {
    if (label.mode === 'solid') {
      context.globalAlpha = .2;
      context.fillRect(x1, y1, x2 - x1, y2 - y1);
      context.globalAlpha = 1;
    } else {
      context.setLineDash([6 / view.scale, 5 / view.scale]);
    }
    context.strokeRect(x1, y1, x2 - x1, y2 - y1);
    context.setLineDash([]);
    if (label.mode === 'enterable') {
      for (const edge of edges(label)) {
        context.beginPath();
        if (edge.axis === 'x') {
          context.moveTo(edge.at, edge.min);
          context.lineTo(edge.at, edge.max);
        } else {
          context.moveTo(edge.min, edge.at);
          context.lineTo(edge.max, edge.at);
        }
        context.stroke();
      }
    }
  } else {
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
  }
  if (active) {
    const size = 6 / view.scale;
    for (const [x, y] of [[x1, y1], [x2, y2]]) context.fillRect(x - size / 2, y - size / 2, size, size);
  }
}

function repaint() {
  if (!frame) frame = requestAnimationFrame(draw);
}

function draw(now) {
  frame = 0;
  if (game) tick(now);
  const ratio = window.devicePixelRatio || 1;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, view.width, view.height);
  if (!image) return;
  context.translate(view.x, view.y);
  context.scale(view.scale, view.scale);
  context.drawImage(image, 0, 0);
  if (overlay) {
    context.save();
    context.beginPath();
    context.rect(0, 0, current.item.width, current.item.height);
    context.clip();
    for (const label of current.item.labels) {
      if (draft?.id !== label.id) drawLabel(label, label.id === selected && !game);
    }
    if (draft) drawLabel(draft, true);
    context.restore();
  }
  if (player) {
    context.fillStyle = '#fa687f';
    context.fillRect(player.x, player.y, player.w, player.h);
    context.fillStyle = '#281425';
    context.fillRect(player.x + player.w * .52, player.y + player.h * .24, player.w * .2, player.h * .13);
  }
  if (game) repaint();
}

new ResizeObserver(() => {
  const bounds = stage.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  view.width = bounds.width;
  view.height = bounds.height;
  scene.width = Math.round(view.width * ratio);
  scene.height = Math.round(view.height * ratio);
  if (current) fit();
  else repaint();
}).observe(stage);

scene.addEventListener('pointerdown', event => {
  if (!current || gesture || (event.button !== 0 && event.button !== 1)) return;
  event.preventDefault();
  const point = pointer(event);
  const pixel = coordinates(point);
  if(notchTarget && event.button===0 && !game){
    const box=current.item.labels.find(label=>label.id===notchTarget && label.id===selected);
    notchTarget=null;
    if(box && pixel.x>box.x1 && pixel.x<box.x2 && pixel.y>box.y1 && pixel.y<box.y2){
      const x=clamp(Math.round(1000*(pixel.x-box.x1)/(box.x2-box.x1)),1,999);
      const y=clamp(Math.round(1000*(pixel.y-box.y1)/(box.y2-box.y1)),1,999);
      const u=x<500?1000-x:x,v=y<500?1000-y:y;
      const outline=[[0,0],[1000,0],[1000,v],[u,v],[u,1000],[0,1000]]
        .map(([a,b])=>[x<500?1000-a:a,y<500?1000-b:b]);
      replaceLabel({...box,outline});return;
    }
  }
  if (event.button === 1 || (space && !game)) {
    gesture = { id: event.pointerId, type: 'pan', start: point, x: view.x, y: view.y };
  } else if (game) {
    const placed = spawn(pixel.x, pixel.y, current.item);
    if (placed) { player = placed; game.start = pixel; }
    else notice('Place the character outside solid boxes.');
    return;
  } else {
    const { width, height } = current.item;
    if (point.x < view.x || point.y < view.y ||
        point.x > view.x + width * view.scale || point.y > view.y + height * view.scale) return;
    if (tool === 'select') {
      const tolerance = 7 / view.scale;
      const active = overlay && current.item.labels.find(label => label.id === selected);
      const handles = active && [[active.x1, active.y1], [active.x2, active.y2]];
      const corner = handles ? handles.findIndex(([x, y]) => Math.hypot(pixel.x - x, pixel.y - y) <= tolerance) : -1;
      if (corner >= 0) {
        gesture = { id: event.pointerId, type: 'resize', label: active, corner };
      } else {
        const target = overlay && [...current.item.labels].reverse().find(label => hit(label, pixel, tolerance));
        selected = target?.id;
        update();
        if (!target) return;
        gesture = { id: event.pointerId, type: 'move', label: target, start: pixel };
      }
    } else {
      gesture = { id: event.pointerId, type: 'draw', tool, start: pixel, label: crypto.randomUUID() };
    }
  }
  scene.setPointerCapture(event.pointerId);
});

function movePointer(event) {
  if (!gesture || gesture.id !== event.pointerId) return;
  const point = pointer(event);
  const pixel = coordinates(point);
  if (gesture.type === 'pan') {
    view.x = gesture.x + point.x - gesture.start.x;
    view.y = gesture.y + point.y - gesture.start.y;
  } else if (gesture.type === 'draw') {
    draft = shape(gesture.tool, gesture.label, gesture.start, pixel, boxMode);
  } else if (gesture.type === 'resize') {
    const label = gesture.label;
    draft = { ...label };
    if (gesture.corner === 0) {
      if (label.type !== 'wall') draft.x1 = Math.min(pixel.x, label.x2 - 3);
      if (label.type !== 'floor') draft.y1 = Math.min(pixel.y, label.y2 - 3);
    } else {
      if (label.type !== 'wall') draft.x2 = Math.max(pixel.x, label.x1 + 3);
      if (label.type !== 'floor') draft.y2 = Math.max(pixel.y, label.y1 + 3);
    }
  } else {
    const label = gesture.label;
    const dx = clamp(pixel.x - gesture.start.x, -label.x1, current.item.width - label.x2);
    const dy = clamp(pixel.y - gesture.start.y, -label.y1, current.item.height - label.y2);
    draft = { ...label, x1: label.x1 + dx, x2: label.x2 + dx, y1: label.y1 + dy, y2: label.y2 + dy };
  }
  repaint();
}
scene.addEventListener('pointermove', movePointer);
scene.addEventListener('pointerup', event => {
  if (!gesture || gesture.id !== event.pointerId) return;
  movePointer(event);
  const completed = draft;
  const moved = gesture.label;
  const operation = gesture.type;
  draft = null;
  gesture = null;
  if (operation === 'draw' && completed && valid(completed)) {
    changeLabels([...current.item.labels, completed], completed.id);
  } else if (completed && ['move', 'resize'].includes(operation) &&
      ['x1', 'y1', 'x2', 'y2'].some(coordinate => completed[coordinate] !== moved[coordinate])) {
    replaceLabel(completed);
  }
  repaint();
});
for (const event of ['pointercancel', 'lostpointercapture']) {
  scene.addEventListener(event, () => {
    gesture = null;
    draft = null;
    repaint();
  });
}
scene.addEventListener('wheel', event => {
  if (!current) return;
  event.preventDefault();
  zoom(Math.exp(-clamp(event.deltaY, -140, 140) * .004), pointer(event));
}, { passive: false });

function startGame() {
  const item = current.item;
  const start = { x: item.width * .12, y: item.height * .18 };
  player = spawn(start.x, start.y, item);
  game = { start, geometry: item.labels.flatMap(edges), last: performance.now(), remainder: 0, jump: false };
  $('#play').textContent = 'Stop test';
  $('#play-hint').hidden = false;
  $('#tool-hint').textContent = 'Click the screenshot to move the starting point.';
  update();
}

function stopGame() {
  game = null;
  player = null;
  keys.clear();
  $('#play').textContent = 'Play test';
  $('#play-hint').hidden = true;
  $('#tool-hint').textContent = toolHints[tool];
  update();
}

function tick(now) {
  game.remainder += clamp(now - game.last, 0, 60) / 1000;
  game.last = now;
  const step = 1 / 120;
  const item = current.item;
  while (game.remainder >= step) {
    game.remainder -= step;
    if (!player) break;
    const left = keys.has('KeyA') || keys.has('ArrowLeft');
    const right = keys.has('KeyD') || keys.has('ArrowRight');
    walk(player, game.geometry, item, Number(right) - Number(left), game.jump, step);
    game.jump = false;
    if (player.y > item.height + player.h) player = spawn(game.start.x, game.start.y, item);
  }
}

document.addEventListener('keydown', event => {
  if (event.target.matches('input, textarea') || !current) return;
  const { code } = event;
  if (game && ['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
    if (code === 'Space' && event.target.closest('button')) event.target.blur();
    event.preventDefault();
    keys.add(code);
    if (code === 'Space' && !event.repeat) game.jump = true;
  } else if (code === 'Escape') {
    if (game) stopGame();
    else { selected = null; update(); }
  } else if (event.ctrlKey || event.metaKey) {
    if (code === 'KeyZ' || code === 'KeyY') {
      event.preventDefault();
      history(event.shiftKey || code === 'KeyY' ? 'redo' : 'undo');
    } else if (code === 'KeyS' && current.dirty) {
      event.preventDefault();
      void save(current);
    }
  } else if (code === 'Space' && !event.target.closest('button')) {
    space = true;
    scene.dataset.tool = 'pan';
    event.preventDefault();
  } else if (!game) {
    const next = { KeyV: 'select', KeyF: 'floor', KeyW: 'wall', KeyB: 'box' }[code];
    if (next) { setTool(next); update(); }
    if (code === 'Delete') removeSelected();
  }
});
document.addEventListener('keyup', event => {
  keys.delete(event.code);
  if (event.code === 'Space') { space = false; scene.dataset.tool = tool; }
});
window.addEventListener('blur', () => {
  keys.clear();
  space = false;
  scene.dataset.tool = tool;
});
window.addEventListener('beforeunload', event => {
  if ([...records.values()].some(entry => entry.dirty || entry.saving)) {
    event.preventDefault();
    event.returnValue = true;
  }
});
document.addEventListener('paste', event => {
  const files = event.clipboardData.files;
  if ([...files].some(file => file.type.startsWith('image/'))) {
    event.preventDefault();
    void importImages(files);
  }
});
document.addEventListener('dragover', event => {
  if (event.dataTransfer.types.includes('Files')) event.preventDefault();
});
document.addEventListener('drop', event => {
  if (!event.dataTransfer.files.length) return;
  event.preventDefault();
  stage.classList.remove('drop-active');
  void importImages(event.dataTransfer.files);
});
stage.addEventListener('dragenter', event => {
  if (event.dataTransfer.types.includes('Files')) stage.classList.add('drop-active');
});
stage.addEventListener('dragleave', event => {
  if (!stage.contains(event.relatedTarget)) stage.classList.remove('drop-active');
});

for (const control of document.querySelectorAll('button[data-tool]')) {
  control.addEventListener('click', () => { setTool(control.dataset.tool); update(); });
}
for (const id of ['#import', '#welcome-import']) $(id).onclick = () => $('#files').click();
$('#files').onchange = event => {
  const files = [...event.target.files];
  event.target.value = '';
  void importImages(files);
};
$('#example').onclick = () => {
  loading++;
  const example = exampleScene();
  show(record(example.item), example.image);
};
$('#retry-save').onclick = () => { if (current) void save(current); };
$('#undo').onclick = () => history('undo');
$('#redo').onclick = () => history('redo');
$('#zoom-in').onclick = () => zoom(1.28);
$('#zoom-out').onclick = () => zoom(1 / 1.28);
$('#fit').onclick = fit;
$('#play').onclick = () => { if (game) stopGame(); else startGame(); };
$('#visibility').onclick = () => { overlay = !overlay; update(); };
$('#app-name').oninput = event => {
  if (!current || current.item.id === 'demo') return;
  current.item.app = event.target.value;
  modified();
};
$('#ready').onclick = () => {
  if (!current || current.item.id === 'demo') return;
  current.item.reviewed = !current.item.reviewed;
  modified();
  void save(current);
  refreshQueue();
};

try {
  const items = await api('');
  for (const item of items) records.set(item.id, record(item));
  refreshQueue();
  const next = items.find(item => !item.reviewed) ?? items[0];
  if (next && !current && !loading) await open(next.id);
} catch (error) {
  notice(error.message);
}
