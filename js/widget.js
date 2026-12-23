/**
 * HabitSpark - iPhone widget (Scriptable)
 *
 * Opt-in. When enabled, a small summary (only counts and dates, never habit names) is saved in
 * users/{uid}/widget/{token}. The token is random and private (users/{uid}/settings/widget):
 * whoever has the full address can read the summary, but only its owner can write it.
 */

const WIDGET_DAYS = 365;
let widgetToken = null;
let lastWidgetJson = '';

function widgetSettingsRef(uid) {
    return db.collection('users').doc(uid).collection('settings').doc('widget');
}

function widgetSummaryRef(uid, token) {
    return db.collection('users').doc(uid).collection('widget').doc(token);
}

function resetWidget() {
    widgetToken = null;
    lastWidgetJson = '';
    closeWidgetModal();
}

async function loadWidgetToken(uid) {
    const snap = await widgetSettingsRef(uid).get();
    if (state.user?.uid !== uid) return; // Signed out or switched account meanwhile
    widgetToken = snap.exists ? snap.data().token : null;
}

async function initWidget(uid) {
    try {
        await loadWidgetToken(uid);
        publishWidgetSummary();
    } catch (e) {
        console.warn("Widget settings not loaded:", e.message);
    }
}

// --- Summary ---

// days: [done, active] per day, oldest first, the last one is `today`
function buildWidgetSummary() {
    const today = getBogotaDate();
    const days = [];
    for (let i = WIDGET_DAYS - 1; i >= 0; i--) {
        const d = new Date(today); // Parsed as UTC
        d.setUTCDate(d.getUTCDate() - i);
        const date = d.toISOString().split('T')[0];
        const active = state.habits.filter(h => i === 0 ? isHabitActive(h) : isHabitActiveOn(h, date));
        days.push([active.filter(h => h.completedDates?.includes(date)).length, active.length]);
    }
    return { v: 1, today, days };
}

async function publishWidgetSummary() {
    // habitsLoaded avoids publishing an empty list while offline
    if (!state.user || !widgetToken || !state.habitsLoaded) return;

    // Firestore rejects nested arrays, so the summary travels as text
    const json = JSON.stringify(buildWidgetSummary());
    if (json === lastWidgetJson) return;

    // Remember it before sending: a quick check/uncheck must publish both changes
    lastWidgetJson = json;
    try {
        await widgetSummaryRef(state.user.uid, widgetToken).set({ summary: json });
    } catch (e) {
        if (lastWidgetJson === json) lastWidgetJson = ''; // Retry on the next change
        console.warn("Widget summary not saved:", e.message);
    }
}

// --- Enable / Disable ---

async function enableWidget() {
    const uid = state.user?.uid;
    if (!uid) return;

    try {
        await loadWidgetToken(uid); // It may already be enabled from another device
        if (!widgetToken) {
            const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
            await widgetSettingsRef(uid).set({ token });
            if (state.user?.uid !== uid) return;
            widgetToken = token;
        }
        await publishWidgetSummary();
        await renderWidgetModal();
    } catch (e) {
        console.error("Error enabling widget:", e);
        alert("No se pudo activar el widget. Revisa tu conexión e inténtalo de nuevo.");
    }
}

async function disableWidget() {
    if (!state.user || !widgetToken) return;
    if (!confirm("Se borrará el resumen público y el widget dejará de funcionar. ¿Desactivarlo?")) return;

    const uid = state.user.uid;
    const token = widgetToken;
    widgetToken = null; // Stop publishing first
    lastWidgetJson = '';
    try {
        await widgetSummaryRef(uid, token).delete();
        await widgetSettingsRef(uid).delete();
    } catch (e) {
        widgetToken = token;
        console.error("Error disabling widget:", e);
        alert("No se pudo desactivar el widget. Inténtalo de nuevo.");
    }
    renderWidgetModal();
}

// --- Modal ---

async function renderWidgetModal() {
    const code = document.getElementById('widget-code');
    document.getElementById('widget-off').classList.toggle('hidden', !!widgetToken);
    document.getElementById('widget-on').classList.toggle('hidden', !widgetToken);
    document.getElementById('copy-widget').textContent = 'Copiar código';
    code.value = '';
    setWidgetStatus('Comprobando el resumen...');
    if (!widgetToken || !state.user) return;

    const dataUrl = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}` +
        `/databases/(default)/documents/users/${state.user.uid}/widget/${widgetToken}`;
    try {
        const res = await fetch('js/scriptable-widget.js');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const template = await res.text();
        code.value = template
            .replace('__DATA_URL__', dataUrl)
            .replace('__APP_URL__', location.origin + location.pathname);
    } catch (e) {
        console.error("Error loading widget code:", e);
        alert("No se pudo cargar el código del widget.");
    }

    await publishWidgetSummary(); // In case it was still pending
    checkWidgetSummary(dataUrl);
}

function setWidgetStatus(message) {
    document.getElementById('widget-status').textContent = message;
}

// Reads the summary the same way the widget does, without the user's session
async function checkWidgetSummary(dataUrl) {
    try {
        const res = await fetch(dataUrl, { cache: 'no-store' });
        if (res.ok) setWidgetStatus('✅ Resumen publicado: el widget ya puede leerlo.');
        else if (res.status === 404) setWidgetStatus('⚠️ El resumen aún no se ha publicado. Recarga la página y vuelve a abrir esta ventana.');
        else if (res.status === 403) setWidgetStatus('⚠️ Las reglas de Firestore no permiten leer el resumen.');
        else setWidgetStatus(`⚠️ No se pudo leer el resumen (error ${res.status}).`);
    } catch (e) {
        setWidgetStatus('⚠️ Sin conexión: no se pudo comprobar el resumen.');
    }
}

function openWidgetModal() {
    if (!state.user) return;
    renderWidgetModal();
    document.getElementById('widget-modal-overlay').classList.remove('hidden');
}

function closeWidgetModal() {
    document.getElementById('widget-modal-overlay').classList.add('hidden');
}

async function copyWidgetCode() {
    const code = document.getElementById('widget-code');
    if (!code.value) return;
    try {
        await navigator.clipboard.writeText(code.value);
    } catch (e) {
        code.select();
        document.execCommand('copy');
    }
    document.getElementById('copy-widget').textContent = '¡Copiado! ✓';
}

document.addEventListener('DOMContentLoaded', () => {
    const overlay = document.getElementById('widget-modal-overlay');
    document.getElementById('widget-btn').addEventListener('click', openWidgetModal);
    document.getElementById('enable-widget').addEventListener('click', enableWidget);
    document.getElementById('disable-widget').addEventListener('click', disableWidget);
    document.getElementById('copy-widget').addEventListener('click', copyWidgetCode);
    overlay.querySelectorAll('.close-widget').forEach(b => b.addEventListener('click', closeWidgetModal));
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeWidgetModal(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeWidgetModal(); });
});
