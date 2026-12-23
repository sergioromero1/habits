// HabitSpark - Widget para Scriptable (tamaños pequeño, mediano y pantalla de bloqueo)
// Este código incluye tu dirección secreta: no lo compartas.
const DATA_URL = '__DATA_URL__';
const APP_URL = '__APP_URL__';

const COLORS = {
  top: new Color('#1e293b'), bottom: new Color('#0f172a'),
  text: new Color('#f8fafc'), muted: new Color('#94a3b8'),
  none: new Color('#334155'), some: new Color('#22c55e'), all: new Color('#f59e0b')
};

// --- Datos ---
const fm = FileManager.local();
let failure = '';
const cachePath = fm.joinPath(fm.documentsDirectory(), 'habitspark-widget.json');

async function loadSummary() {
  try {
    const req = new Request(DATA_URL);
    req.timeoutInterval = 15;
    const doc = await req.loadJSON();
    if (!doc.fields) throw new Error(doc.error ? doc.error.status : 'Sin datos');
    const text = doc.fields.summary.stringValue;
    fm.writeString(cachePath, text);
    return JSON.parse(text);
  } catch (e) {
    console.warn('HabitSpark: ' + e.message);
    failure = e.message;
    // Sin conexión: último resumen guardado. Si el acceso fue revocado, no se usa.
    const revoked = e.message === 'NOT_FOUND' || e.message === 'PERMISSION_DENIED';
    if (!revoked && fm.fileExists(cachePath)) return JSON.parse(fm.readString(cachePath));
    return null;
  }
}

// El resumen es del último día que cambió algo: lo adelanta hasta hoy (Bogotá, UTC-5)
function computeStats(summary) {
  const today = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
  const days = summary.days.slice();
  const gap = Math.round((Date.parse(today) - Date.parse(summary.today)) / 86400000);
  const active = days[days.length - 1][1];
  for (let i = 0; i < Math.min(gap, 365); i++) days.push([0, active]);

  // Días completos seguidos: hoy cuenta cuando está completo
  const full = d => d[1] > 0 && d[0] === d[1];
  let i = days.length - 1;
  let streak = 0;
  if (!full(days[i])) i--;
  while (i >= 0 && full(days[i])) { streak++; i--; }

  const [done, total] = days[days.length - 1];
  return { days, done, total, streak, complete: full([done, total]) };
}

// --- Dibujo ---
function addCell(row, day, size) {
  const cell = row.addStack();
  cell.size = new Size(size, size);
  cell.cornerRadius = size / 5;
  cell.backgroundColor = day[0] === 0 ? COLORS.none : day[0] === day[1] ? COLORS.all : COLORS.some;
}

function addText(parent, text, font, color) {
  const t = parent.addText(text);
  t.font = font;
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.6;
}

function addSummary(parent, s) {
  addText(parent, 'HabitSpark', Font.semiboldSystemFont(12), COLORS.muted);
  parent.addSpacer(4);
  addText(parent, `${s.done}/${s.total}`, Font.boldSystemFont(30), s.complete ? COLORS.all : COLORS.text);
  addText(parent, s.complete ? '¡Día completo! 🏆' : 'completados hoy', Font.systemFont(12), COLORS.muted);
  parent.addSpacer(4);
  addText(parent, `🔥 ${s.streak} ${s.streak === 1 ? 'día completo' : 'días completos'}`, Font.mediumSystemFont(12), COLORS.text);
}

function buildWidget(s, family) {
  const w = new ListWidget();
  w.url = APP_URL;
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);

  // Pantalla de bloqueo
  if (family && family.startsWith('accessory')) {
    const text = s ? `${s.done}/${s.total}` : '–';
    if (family === 'accessoryCircular') {
      w.addAccessoryWidgetBackground = true;
      const t = w.addText(text);
      t.font = Font.boldSystemFont(18);
      t.centerAlignText();
    } else {
      w.addText(s ? `✓ ${text} · 🔥 ${s.streak}` : 'HabitSpark');
    }
    return w;
  }

  const bg = new LinearGradient();
  bg.colors = [COLORS.top, COLORS.bottom];
  bg.locations = [0, 1];
  w.backgroundGradient = bg;
  w.setPadding(14, 14, 14, 14);

  if (!s) {
    addText(w, 'HabitSpark', Font.semiboldSystemFont(14), COLORS.text);
    w.addSpacer(6);
    const t = w.addText('Sin datos. Abre la app y revisa que el widget esté activado.');
    t.font = Font.systemFont(12);
    t.textColor = COLORS.muted;
    w.addSpacer(4);
    addText(w, failure, Font.systemFont(10), COLORS.muted);
    return w;
  }

  if (family === 'medium') {
    const row = w.addStack();
    row.centerAlignContent();
    const left = row.addStack();
    left.layoutVertically();
    addSummary(left, s);
    row.addSpacer();
    // Últimos 35 días
    const grid = row.addStack();
    grid.layoutVertically();
    grid.spacing = 4;
    const last = s.days.slice(-35);
    for (let r = 0; r < 5; r++) {
      const line = grid.addStack();
      line.spacing = 4;
      last.slice(r * 7, r * 7 + 7).forEach(d => addCell(line, d, 18));
    }
  } else {
    addSummary(w, s);
    w.addSpacer(8);
    // Últimos 7 días
    const line = w.addStack();
    line.spacing = 3;
    s.days.slice(-7).forEach(d => addCell(line, d, 14));
  }
  return w;
}

const summary = await loadSummary();
const widget = buildWidget(summary && computeStats(summary), config.widgetFamily);
if (config.runsInWidget || config.runsInAccessoryWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentSmall();
}
Script.complete();
