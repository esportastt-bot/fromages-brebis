import { createStore } from './store.js';

const U = window.FromagerieUtils;
const GATE_STORAGE_KEY = 'fromagerie_client_session_pw';
const LEGACY_GATE_STORAGE_KEY = 'fromagerie_client_unlocked_pw';

const state = {
  store: null,
  shop: null,
  campaign: null,
  directory: [],
  adminUser: null,
  authResolved: false,
  adminManualLock: false,
  gateUnlocked: false,
  qty: { quarter: 0, half: 0, whole: 0 },
  editingToken: null,
  editingVersion: null,
  editingOriginalOrder: null,
  lockedExistingOrder: null,
  pendingSubmitPayload: null,
  idempotencyKey: U.generateRandomToken(12),
  countdownTimer: null,
  lastEditUrl: '',
  checkedEditUrlOnce: false,
};

function normalizeGatePassword(val) {
  return String(val || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function getExpectedClientPassword() {
  if (!state.shop) return 'Fromage';
  return String(state.shop.client_access_password ?? 'Fromage').trim();
}

function evaluateClientGate() {
  const expected = getExpectedClientPassword();
  const expectedNorm = normalizeGatePassword(expected);
  const gateScreen = document.getElementById('client-gate-screen');
  const appContent = document.getElementById('client-app-content');
  const demoHint = document.getElementById('client-gate-demo-hint');
  const lockBtn = document.getElementById('btn-lock-client-gate');

  if (state.shop) {
    document.getElementById('gate-shop-name').textContent = state.shop.shop_name;
  }

  if (state.store && state.store.mode === 'demo' && expected) {
    demoHint.innerHTML = `<span>🧪 <strong>Mode Démo :</strong> mot de passe partagé actuel : <strong>${U.escapeHtml(
      expected
    )}</strong></span>`;
    demoHint.classList.remove('hidden');
  } else {
    demoHint.classList.add('hidden');
  }

  if (lockBtn) {
    lockBtn.classList.toggle('hidden', !expectedNorm);
  }

  if (!state.authResolved) {
    gateScreen.classList.add('hidden');
    appContent.classList.add('hidden');
    return;
  }

  const adminBypass = Boolean(state.adminUser) && !state.adminManualLock;
  if (!expectedNorm || adminBypass) {
    state.gateUnlocked = true;
  } else {
    const stored = sessionStorage.getItem(GATE_STORAGE_KEY);
    state.gateUnlocked = Boolean(stored && stored === expectedNorm);
  }

  gateScreen.classList.toggle('hidden', state.gateUnlocked);
  appContent.classList.toggle('hidden', !state.gateUnlocked);
}

function renderSvgs() {
  document.getElementById('svg-quarter').innerHTML = U.renderCheeseSvg('quarter');
  document.getElementById('svg-half').innerHTML = U.renderCheeseSvg('half');
  document.getElementById('svg-whole').innerHTML = U.renderCheeseSvg('whole');
}

function updateCountdown() {
  const c = state.campaign;
  if (!c) return;
  const deadlineDate = U.parseDeadlineLocal(c.deadline);
  const diff = deadlineDate ? Math.max(0, deadlineDate.getTime() - Date.now()) : 0;

  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);

  document.getElementById('cd-days').textContent = String(days).padStart(2, '0');
  document.getElementById('cd-hours').textContent = String(hours).padStart(2, '0');
  document.getElementById('cd-mins').textContent = String(mins).padStart(2, '0');
  document.getElementById('cd-secs').textContent = String(secs).padStart(2, '0');

  if (diff === 0 && c.is_open_now) {
    c.is_open_now = false;
    renderHeroAndStatus();
  }
}

function renderDirectorySelect() {
  const wrap = document.getElementById('returning-customer-wrap');
  const select = document.getElementById('returning-customer-select');
  if (!state.directory || state.directory.length === 0) {
    wrap.classList.add('hidden');
    return;
  }

  const prevVal = select.value;
  select.innerHTML =
    '<option value="">— Nouvelle personne —</option>' +
    state.directory
      .map((entry, idx) => `<option value="${idx}">${U.escapeHtml(entry.name)}</option>`)
      .join('');
  if (prevVal && state.directory[Number(prevVal)]) {
    select.value = prevVal;
  }
  wrap.classList.remove('hidden');
}

function renderHeroAndStatus() {
  const { shop, campaign } = state;
  if (!shop) return;

  document.title = `${shop.shop_name} — Commandes de Fromages de Brebis`;
  document.getElementById('header-shop-name').textContent = shop.shop_name;
  document.getElementById('hero-title').textContent = shop.hero_title;
  document.getElementById('hero-subtitle').textContent = shop.hero_subtitle || '';
  document.getElementById('hero-text').textContent = shop.hero_text || '';
  document.getElementById('hero-photo').src = shop.hero_image_url || './images/default-cheese.png';

  const statusPill = document.getElementById('header-status-pill');
  const statusText = document.getElementById('header-status-text');
  const heroSection = document.getElementById('client-hero-section');
  const openWrap = document.getElementById('open-order-container');
  const closedWrap = document.getElementById('closed-order-container');
  const modBanner = document.getElementById('modification-banner');
  const lockedNotice = document.getElementById('locked-existing-order-notice');

  if (!campaign || !campaign.is_open_now) {
    if (state.countdownTimer) clearInterval(state.countdownTimer);
    statusPill.className = 'status-pill status-pill-closed';
    statusText.textContent = 'Commandes clôturées';
    heroSection.classList.add('hidden');
    openWrap.classList.add('hidden');
    modBanner.classList.add('hidden');
    lockedNotice.classList.add('hidden');
    closedWrap.classList.remove('hidden');

    if (campaign) {
      document.getElementById('closed-delivery-date').textContent = U.formatDateFr(
        campaign.delivery_date
      );
      document.getElementById('closed-delivery-info').textContent = campaign.delivery_info || '';
    } else {
      document.getElementById('closed-delivery-date').textContent = 'À confirmer';
      document.getElementById('closed-delivery-info').textContent = '';
    }
    return;
  }

  heroSection.classList.remove('hidden');
  openWrap.classList.remove('hidden');
  closedWrap.classList.add('hidden');

  document.getElementById('hero-campaign-kicker').textContent = `🧀 ${campaign.title}`;
  document.getElementById('ticket-campaign-name').textContent = campaign.title;
  document.getElementById('tile-delivery-date').textContent = U.formatDateFr(campaign.delivery_date);
  document.getElementById('tile-delivery-info').textContent = campaign.delivery_info || '';
  document.getElementById('tile-deadline-date').textContent = U.formatDateTimeFr(campaign.deadline);

  const noteEl = document.getElementById('hero-campaign-note');
  if (campaign.notes && campaign.notes.trim()) {
    noteEl.textContent = campaign.notes;
    noteEl.classList.remove('hidden');
  } else {
    noteEl.classList.add('hidden');
  }

  document.getElementById('price-quarter-val').textContent = U.formatEuro(campaign.price_quarter);
  document.getElementById('price-half-val').textContent = U.formatEuro(campaign.price_half);
  document.getElementById('price-whole-val').textContent = U.formatEuro(campaign.price_whole);

  statusPill.className = 'status-pill status-pill-open';
  statusText.textContent = 'Commandes ouvertes';

  if (state.countdownTimer) clearInterval(state.countdownTimer);
  updateCountdown();
  state.countdownTimer = setInterval(updateCountdown, 1000);
}

function updateSummaryTicket(animateTotal = false) {
  const c = state.campaign;
  if (!c) return;

  const { quarter: q, half: h, whole: w } = state.qty;
  const formats = [
    { key: 'quarter', label: '1/4 de fromage', qty: q, price: Number(c.price_quarter) },
    { key: 'half', label: '1/2 fromage', qty: h, price: Number(c.price_half) },
    { key: 'whole', label: '1 fromage entier', qty: w, price: Number(c.price_whole) },
  ];

  formats.forEach((f) => {
    const card = document.querySelector(`.cheese-card[data-format="${f.key}"]`);
    const input = document.getElementById(`qty-${f.key}`);
    const subEl = document.getElementById(`sub-${f.key}`);
    const minusBtn = card.querySelector('[data-step="-1"]');
    if (Number(input.value) !== f.qty) input.value = f.qty;
    minusBtn.disabled = f.qty <= 0;
    if (f.qty > 0) {
      card.classList.add('is-selected');
      subEl.textContent = `Sous-total : ${U.formatEuro(f.qty * f.price)}`;
    } else {
      card.classList.remove('is-selected');
      subEl.textContent = '';
    }
  });

  const linesEl = document.getElementById('ticket-lines');
  const selected = formats.filter((f) => f.qty > 0);
  if (selected.length === 0) {
    linesEl.innerHTML =
      '<div class="ticket-empty">Sélectionnez un ou plusieurs fromages ci-dessus.</div>';
  } else {
    linesEl.innerHTML = selected
      .map(
        (f) => `<div class="ticket-line">
          <span><strong>${f.qty} ×</strong> ${U.escapeHtml(f.label)}</span>
          <strong class="tabular">${U.formatEuro(f.qty * f.price)}</strong>
        </div>`
      )
      .join('');
  }

  const total = U.computeOrderTotal(q, h, w, c.price_quarter, c.price_half, c.price_whole);
  const totalEl = document.getElementById('ticket-total');
  totalEl.textContent = U.formatEuro(total);

  if (animateTotal) {
    totalEl.classList.remove('bump');
    void totalEl.offsetWidth;
    totalEl.classList.add('bump');
  }

  const submitBtn = document.getElementById('submit-order-btn');
  submitBtn.disabled = q + h + w < 1 || Boolean(state.lockedExistingOrder);
  submitBtn.textContent = state.editingToken
    ? '✏️ Enregistrer la modification'
    : 'Valider ma commande';
}

function bindSteppers() {
  document.querySelectorAll('.stepper-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.target;
      const delta = Number(btn.dataset.step);
      const next = Math.max(0, Math.min(99, state.qty[key] + delta));
      if (next !== state.qty[key]) {
        state.qty[key] = next;
        updateSummaryTicket(true);
      }
    });
  });

  ['quarter', 'half', 'whole'].forEach((key) => {
    const input = document.getElementById(`qty-${key}`);
    input.addEventListener('input', () => {
      const parsed = parseInt(input.value, 10);
      state.qty[key] = Number.isNaN(parsed) ? 0 : Math.max(0, Math.min(99, parsed));
      updateSummaryTicket(true);
    });
  });
}

function renderModificationUI() {
  const modBanner = document.getElementById('modification-banner');
  const coordNotice = document.getElementById('coord-edit-notice');
  const lockedNotice = document.getElementById('locked-existing-order-notice');
  const pill = document.getElementById('editing-mode-pill');

  if (state.lockedExistingOrder) {
    const lo = state.lockedExistingOrder;
    document.getElementById(
      'locked-existing-order-text'
    ).textContent = `🔒 La commande de ${lo.customer_name} a déjà été payée ou livrée. Contactez l’organisateur pour toute modification.`;
    lockedNotice.classList.remove('hidden');
  } else {
    lockedNotice.classList.add('hidden');
  }

  if (state.editingToken && state.editingOriginalOrder) {
    const orig = state.editingOriginalOrder;
    document.getElementById(
      'mod-banner-title'
    ).textContent = `✏️ Modification de la commande de ${orig.customer_name}`;
    document.getElementById('mod-banner-details').textContent =
      'Ajustez vos quantités ci-dessous puis enregistrez.';
    modBanner.classList.remove('hidden');

    coordNotice.textContent = `✏️ Modification en cours pour ${orig.customer_name}.`;
    coordNotice.classList.remove('hidden');
    pill.style.display = 'inline-flex';
  } else {
    modBanner.classList.add('hidden');
    coordNotice.classList.add('hidden');
    coordNotice.textContent = '';
    pill.style.display = 'none';
  }
}

function enterEditMode(order) {
  state.lockedExistingOrder = null;
  state.editingToken = order.edit_token;
  state.editingVersion = order.version;
  state.editingOriginalOrder = { ...order };
  state.qty = {
    quarter: order.qty_quarter,
    half: order.qty_half,
    whole: order.qty_whole,
  };
  document.getElementById('customer-name').value = order.customer_name;
  document.getElementById('customer-email').value = order.customer_email;
  document.getElementById('subscribe-field').classList.add('hidden');
  renderModificationUI();
  updateSummaryTicket(false);
}

function exitEditMode({ keepIdentity = false } = {}) {
  state.lockedExistingOrder = null;
  state.editingToken = null;
  state.editingVersion = null;
  state.editingOriginalOrder = null;
  state.qty = { quarter: 0, half: 0, whole: 0 };
  if (!keepIdentity) {
    document.getElementById('returning-customer-select').value = '';
    document.getElementById('customer-name').value = '';
    document.getElementById('customer-email').value = '';
  }
  document.getElementById('subscribe-field').classList.remove('hidden');
  state.idempotencyKey = U.generateRandomToken(12);
  renderModificationUI();
  updateSummaryTicket(false);
}

async function lookupAndLoadExistingOrder(email, { fromDirectory = false } = {}) {
  if (!state.campaign || !state.campaign.is_open_now || !U.isValidEmail(email)) return;

  try {
    const found = await state.store.findOrderForCampaignEmail(state.campaign.id, email);
    if (found && found.order) {
      const o = found.order;
      if (o.paid || o.delivered) {
        state.editingToken = null;
        state.editingVersion = null;
        state.editingOriginalOrder = null;
        state.lockedExistingOrder = o;
        state.qty = { quarter: 0, half: 0, whole: 0 };
        renderModificationUI();
        updateSummaryTicket(false);
        return;
      }
      if (found.can_edit) {
        enterEditMode(o);
        U.showToast(
          `Commande existante de ${o.customer_name} chargée — mode modification activé.`,
          'info'
        );
        return;
      }
    }

    // Aucune commande sur la vente active
    if (state.editingToken || state.lockedExistingOrder) {
      exitEditMode({ keepIdentity: fromDirectory });
    } else {
      state.lockedExistingOrder = null;
      renderModificationUI();
      updateSummaryTicket(false);
    }
  } catch {
    // Ignore lookup issues gracefully
  }
}

async function checkEditTokenFromUrl() {
  if (!state.campaign || state.checkedEditUrlOnce) return;
  state.checkedEditUrlOnce = true;

  const params = new URLSearchParams(window.location.search);
  const urlToken = params.get('edit');
  if (!urlToken) return;

  try {
    const data = await state.store.getOrderByToken(urlToken);
    if (!data || !data.order) return;
    if (data.order.paid || data.order.delivered) {
      state.lockedExistingOrder = data.order;
      state.qty = { quarter: 0, half: 0, whole: 0 };
      renderModificationUI();
      updateSummaryTicket(false);
    } else if (data.can_edit) {
      enterEditMode(data.order);
    }
  } catch {
    // Ignore invalid edit token in URL
  }
}

function showOrderConfirmationModal(order, campaign, editUrl, isUpdate) {
  state.lastEditUrl = editUrl;
  document.getElementById('confirm-modal-title').textContent = isUpdate
    ? 'Votre commande a bien été modifiée !'
    : 'Merci, votre commande est enregistrée !';

  const rows = [];
  if (order.qty_quarter > 0) {
    rows.push(`<div class="ticket-line"><span>${order.qty_quarter} × 1/4 de fromage</span><strong>${U.formatEuro(order.qty_quarter * order.unit_price_quarter)}</strong></div>`);
  }
  if (order.qty_half > 0) {
    rows.push(`<div class="ticket-line"><span>${order.qty_half} × 1/2 fromage</span><strong>${U.formatEuro(order.qty_half * order.unit_price_half)}</strong></div>`);
  }
  if (order.qty_whole > 0) {
    rows.push(`<div class="ticket-line"><span>${order.qty_whole} × 1 fromage entier</span><strong>${U.formatEuro(order.qty_whole * order.unit_price_whole)}</strong></div>`);
  }

  document.getElementById('confirm-modal-body').innerHTML = `
    <div class="card" style="padding:16px;background:var(--bg);">
      <div style="font-weight:700;margin-bottom:8px;">${U.escapeHtml(order.customer_name)} (${U.escapeHtml(order.customer_email)})</div>
      ${rows.join('')}
      <div class="ticket-divider"></div>
      <div class="ticket-line" style="font-size:1.1rem;">
        <strong>Total</strong>
        <strong style="color:var(--terracotta-dark);font-size:1.3rem;">${U.formatEuro(order.total_price)}</strong>
      </div>
    </div>
    <div class="small muted">
      📅 <strong>Livraison prévue :</strong> ${U.escapeHtml(U.formatDateFr(campaign.delivery_date))}${
    campaign.delivery_info ? ` — ${U.escapeHtml(campaign.delivery_info)}` : ''
  }<br>
      ✏️ <strong>Modifications possibles jusqu'au :</strong> ${U.escapeHtml(U.formatDateTimeFr(campaign.deadline))}
    </div>
    <div class="field">
      <label>Votre lien personnel de modification (sans compte)</label>
      <input type="text" readonly value="${U.escapeHtml(editUrl)}" onclick="this.select()">
    </div>
  `;

  U.openModal('confirm-modal');
  U.launchConfetti();
}

function openFirstNameConfirmModal(payload) {
  if (!state.editingToken || !state.editingOriginalOrder) return;
  state.pendingSubmitPayload = payload;
  const c = state.campaign;
  const expectedFullName = state.editingOriginalOrder.customer_name || payload.name;

  document.getElementById('fn-modal-title').textContent = '✏️ Confirmer la modification';

  const newTotal = U.computeOrderTotal(
    payload.quarter,
    payload.half,
    payload.whole,
    c.price_quarter,
    c.price_half,
    c.price_whole
  );

  const lines = [];
  if (payload.quarter > 0) lines.push(`${payload.quarter} × 1/4`);
  if (payload.half > 0) lines.push(`${payload.half} × 1/2`);
  if (payload.whole > 0) lines.push(`${payload.whole} × entier`);

  document.getElementById('fn-modal-recap').innerHTML = `
    <div style="font-weight:700;">${U.escapeHtml(expectedFullName)} <span class="small muted">(${U.escapeHtml(payload.email)})</span></div>
    <div style="margin-top:4px;font-weight:600;color:var(--forest);">${U.escapeHtml(lines.join(' + '))}</div>
    <div class="small muted" style="margin-top:4px;">Nouveau total : <strong>${U.formatEuro(newTotal)}</strong></div>
  `;

  const input = document.getElementById('fn-confirm-input');
  const errBox = document.getElementById('fn-confirm-error');
  input.value = '';
  errBox.textContent = '';
  errBox.classList.add('hidden');

  U.openModal('firstname-confirm-modal');
  setTimeout(() => input.focus(), 80);
}

async function executeSaveOrder(payload) {
  const submitBtn = document.getElementById('submit-order-btn');
  submitBtn.disabled = true;
  const prevLabel = submitBtn.textContent;
  submitBtn.textContent = 'Enregistrement...';

  const baseUrl = U.getAppBaseUrl(state.shop && state.shop.public_base_url);

  try {
    if (state.editingToken) {
      const res = await state.store.updatePublicOrder(state.editingToken, {
        customer_name: payload.name,
        customer_email: payload.email,
        qty_quarter: payload.quarter,
        qty_half: payload.half,
        qty_whole: payload.whole,
        version: state.editingVersion,
      });
      state.editingVersion = res.order.version;
      const editUrl = `${baseUrl}/?edit=${encodeURIComponent(res.order.edit_token)}`;
      showOrderConfirmationModal(res.order, res.campaign, editUrl, true);
      exitEditMode();
    } else {
      const res = await state.store.createPublicOrder({
        campaign_id: state.campaign.id,
        customer_name: payload.name,
        customer_email: payload.email,
        qty_quarter: payload.quarter,
        qty_half: payload.half,
        qty_whole: payload.whole,
        subscribe: payload.subscribe,
        idempotency_key: state.idempotencyKey,
      });

      state.idempotencyKey = U.generateRandomToken(12);
      document.getElementById('returning-customer-select').value = '';
      document.getElementById('customer-name').value = '';
      document.getElementById('customer-email').value = '';
      state.qty = { quarter: 0, half: 0, whole: 0 };
      updateSummaryTicket(false);
      const editUrl = `${baseUrl}/?edit=${encodeURIComponent(res.order.edit_token)}`;
      showOrderConfirmationModal(res.order, res.campaign, editUrl, false);
    }
  } catch (err) {
    U.showToast(err.message || 'Impossible d’enregistrer la commande.', 'error');
    if (err.status === 409 && err.order) {
      enterEditMode(err.order);
    }
  } finally {
    submitBtn.disabled = state.qty.quarter + state.qty.half + state.qty.whole < 1;
    submitBtn.textContent = prevLabel;
    updateSummaryTicket(false);
  }
}

async function handleOrderSubmit(e) {
  e.preventDefault();
  if (!state.campaign || !state.campaign.is_open_now) {
    U.showToast('Les commandes sont clôturées pour cette vente.', 'error');
    return;
  }
  if (state.lockedExistingOrder) {
    U.showToast('Cette commande est déjà payée ou livrée.', 'warning');
    return;
  }

  const name = document.getElementById('customer-name').value.trim();
  const email = document.getElementById('customer-email').value.trim();
  const subscribe = document.getElementById('customer-subscribe').checked;
  const { quarter, half, whole } = state.qty;

  if (quarter + half + whole < 1) {
    U.showToast('Sélectionnez au moins un morceau de fromage.', 'warning');
    return;
  }
  if (name.length < 2) {
    U.showToast('Veuillez saisir votre nom complet.', 'warning');
    document.getElementById('customer-name').focus();
    return;
  }
  if (!U.isValidEmail(email)) {
    U.showToast('Veuillez saisir une adresse e-mail valide.', 'warning');
    document.getElementById('customer-email').focus();
    return;
  }

  // If modifying an existing order OR user wasn't in edit mode yet, check once if email already ordered
  if (!state.editingToken) {
    try {
      const existing = await state.store.findOrderForCampaignEmail(state.campaign.id, email);
      if (existing && existing.order) {
        if (existing.order.paid || existing.order.delivered) {
          state.lockedExistingOrder = existing.order;
          state.qty = { quarter: 0, half: 0, whole: 0 };
          renderModificationUI();
          updateSummaryTicket(false);
          U.showToast('Une commande déjà payée ou livrée existe pour cet e-mail.', 'warning');
          return;
        }
        // Attach as modification of that existing order so there's never a duplicate
        state.editingToken = existing.order.edit_token;
        state.editingVersion = existing.order.version;
        state.editingOriginalOrder = { ...existing.order };
        renderModificationUI();
      }
    } catch {
      // Ignore lookup errors
    }
  }

  const payload = { name, email, quarter, half, whole, subscribe };

  // Demande du prénom UNIQUEMENT lors de la modification d'une commande existante
  if (state.editingToken) {
    openFirstNameConfirmModal(payload);
    return;
  }

  await executeSaveOrder(payload);
}

function openCancelModalForOrder(order) {
  if (!order) return;
  document.getElementById('cancel-target-name').textContent = order.customer_name;
  document.getElementById('cancel-firstname-input').value = '';
  const errBox = document.getElementById('cancel-firstname-error');
  errBox.textContent = '';
  errBox.classList.add('hidden');
  U.openModal('cancel-modal');
  setTimeout(() => document.getElementById('cancel-firstname-input').focus(), 80);
}

async function init() {
  localStorage.removeItem(LEGACY_GATE_STORAGE_KEY);
  renderSvgs();
  bindSteppers();
  U.bindModalCloseHandlers();
  U.initScrollReveals();

  const gateForm = document.getElementById('client-gate-form');
  const gateError = document.getElementById('client-gate-error');
  gateForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const entered = normalizeGatePassword(document.getElementById('client-gate-password').value);
    const expectedNorm = normalizeGatePassword(getExpectedClientPassword());
    if (!expectedNorm || entered === expectedNorm) {
      gateError.classList.add('hidden');
      gateError.textContent = '';
      state.adminManualLock = false;
      sessionStorage.setItem(GATE_STORAGE_KEY, expectedNorm);
      document.getElementById('client-gate-password').value = '';
      evaluateClientGate();
    } else {
      gateError.textContent = 'Mot de passe incorrect. Vérifiez l’e-mail reçu.';
      gateError.classList.remove('hidden');
      document.getElementById('client-gate-password').focus();
    }
  });

  document.getElementById('btn-lock-client-gate').addEventListener('click', () => {
    state.adminManualLock = true;
    sessionStorage.removeItem(GATE_STORAGE_KEY);
    evaluateClientGate();
    document.getElementById('client-gate-password').focus();
  });

  const returningSelect = document.getElementById('returning-customer-select');
  const nameInput = document.getElementById('customer-name');
  const emailInput = document.getElementById('customer-email');

  returningSelect.addEventListener('change', async () => {
    const idx = returningSelect.value;
    if (idx === '') {
      if (state.editingToken || state.lockedExistingOrder) {
        exitEditMode();
      } else {
        nameInput.value = '';
        emailInput.value = '';
      }
      return;
    }

    const entry = state.directory[Number(idx)];
    if (entry) {
      nameInput.value = entry.name;
      emailInput.value = entry.email;
      await lookupAndLoadExistingOrder(entry.email, { fromDirectory: true });
    }
  });

  [nameInput, emailInput].forEach((el) => {
    el.addEventListener('input', () => {
      if (returningSelect.value !== '') {
        const entry = state.directory[Number(returningSelect.value)];
        if (
          !entry ||
          nameInput.value.trim() !== entry.name ||
          emailInput.value.trim().toLowerCase() !== entry.email.toLowerCase()
        ) {
          returningSelect.value = '';
        }
      }
    });
  });

  emailInput.addEventListener('blur', () => {
    const val = emailInput.value.trim();
    if (!state.editingToken && U.isValidEmail(val)) {
      lookupAndLoadExistingOrder(val, { fromDirectory: false });
    }
  });

  document.getElementById('client-order-form').addEventListener('submit', handleOrderSubmit);

  document.getElementById('firstname-confirm-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = state.pendingSubmitPayload;
    if (!payload) return;

    const typed = document.getElementById('fn-confirm-input').value;
    const expectedName =
      (state.editingOriginalOrder && state.editingOriginalOrder.customer_name) || payload.name;

    if (!U.matchesFirstName(typed, expectedName)) {
      const errBox = document.getElementById('fn-confirm-error');
      errBox.textContent = `Le prénom saisi ne correspond pas à « ${expectedName} ».`;
      errBox.classList.remove('hidden');
      document.getElementById('fn-confirm-input').focus();
      return;
    }

    state.pendingSubmitPayload = null;
    U.closeModal('firstname-confirm-modal');
    await executeSaveOrder(payload);
  });

  document.getElementById('btn-mod-exit').addEventListener('click', () => exitEditMode());
  document.getElementById('btn-clear-locked-selection').addEventListener('click', () => exitEditMode());

  document.getElementById('btn-mod-cancel-order').addEventListener('click', () => {
    openCancelModalForOrder(state.editingOriginalOrder);
  });

  document.getElementById('btn-confirm-cancel-order').addEventListener('click', async () => {
    const targetOrder = state.editingOriginalOrder;
    if (!targetOrder) return;

    const typed = document.getElementById('cancel-firstname-input').value;
    if (!U.matchesFirstName(typed, targetOrder.customer_name)) {
      const errBox = document.getElementById('cancel-firstname-error');
      errBox.textContent = `Le prénom saisi ne correspond pas à « ${targetOrder.customer_name} ».`;
      errBox.classList.remove('hidden');
      document.getElementById('cancel-firstname-input').focus();
      return;
    }

    try {
      await state.store.deletePublicOrder(targetOrder.edit_token);
      exitEditMode();
      U.closeModal('cancel-modal');
      U.showToast('La commande a bien été annulée.', 'success');
    } catch (err) {
      U.showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-copy-edit-link').addEventListener('click', () => {
    if (state.lastEditUrl) {
      U.copyText(state.lastEditUrl, 'Lien de modification copié !');
    }
  });

  try {
    state.store = await createStore();

    if (typeof state.store.onAuthStateChanged === 'function') {
      state.store.onAuthStateChanged((user) => {
        state.adminUser = user || null;
        state.authResolved = true;
        if (!user) state.adminManualLock = false;
        evaluateClientGate();
      });
    } else {
      state.authResolved = true;
      evaluateClientGate();
    }

    state.store.subscribePublicData(({ shop, campaign }) => {
      state.shop = shop;
      state.campaign = campaign;
      evaluateClientGate();
      renderHeroAndStatus();
      updateSummaryTicket(false);
      checkEditTokenFromUrl();
    });

    if (typeof state.store.subscribePublicDirectory === 'function') {
      state.store.subscribePublicDirectory((entries) => {
        state.directory = entries || [];
        renderDirectorySelect();
      });
    }
  } catch (err) {
    state.authResolved = true;
    evaluateClientGate();
    U.showToast(err.message || 'Impossible d’initialiser le stockage.', 'error');
  }
}

document.addEventListener('DOMContentLoaded', init);
