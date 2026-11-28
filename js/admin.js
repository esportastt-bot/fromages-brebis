import { createStore } from './store.js';
import {
  generateDefaultEmail,
  renderPreviewHtml,
  buildOutlookDesktopUrl,
  buildOutlookWebUrl,
} from './email-templates.js';

const U = window.FromagerieUtils;

const state = {
  store: null,
  user: null,
  activeTab: 'orders',
  campaigns: [],
  allOrders: [],
  selectedCampaignId: null,
  orderFilter: 'all',
  orderSearch: '',
  contacts: [],
  contactSearch: '',
  emailLogs: [],
  shop: null,
  emailDirty: false,
  lastEmailTemplateKey: '',
  unsubs: [],
  pendingConfirmFn: null,
};

function showConfirmDialog(title, message, onConfirm) {
  document.getElementById('cdm-title').textContent = title;
  document.getElementById('cdm-message').textContent = message;
  state.pendingConfirmFn = onConfirm;
  U.openModal('confirm-delete-modal');
}

function getShareUrl() {
  return U.getAppBaseUrl(state.shop && state.shop.public_base_url);
}

function getSelectedCampaign() {
  return state.campaigns.find((c) => c.id === state.selectedCampaignId) || null;
}

function getOrdersForCampaign(campaignId) {
  return state.allOrders.filter((o) => o.campaign_id === campaignId);
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.admin-tab').forEach((sec) => {
    sec.classList.toggle('hidden', sec.id !== `tab-${tabName}`);
  });
  if (tabName === 'emails') {
    ensureEmailDraftPopulated(false);
    renderLiveEmailPreview();
  }
}

async function enterAdminShell(user) {
  state.user = user;
  document.getElementById('admin-login-screen').classList.add('hidden');
  document.getElementById('admin-shell').classList.remove('hidden');
  document.getElementById('sidebar-admin-email').textContent = user.email || '';

  const isDemo = state.store.mode === 'demo';
  document.getElementById('demo-mode-banner').classList.toggle('hidden', !isDemo);
  document.getElementById('sync-label').textContent = isDemo
    ? 'Mode Démo local'
    : 'En direct (Firebase)';
  document.getElementById('security-info-text').innerHTML = isDemo
    ? 'En <strong>Mode Démo local</strong>, le mot de passe est <code>fromage2026</code>. Une fois Firebase activé, votre compte est géré via <strong>Firebase Authentication</strong>.'
    : 'Votre accès est protégé par <strong>Firebase Authentication</strong> (plan gratuit Spark). Vous pouvez modifier ou réinitialiser votre mot de passe depuis la console Firebase → <em>Authentication → Users</em>.';

  await state.store.ensureInitialSeed();

  teardownSubscriptions();
  state.unsubs.push(
    state.store.subscribeShopSettings((shop) => {
      state.shop = shop;
      renderSettings(shop);
      if (!state.emailDirty) {
        ensureEmailDraftPopulated(false);
      }
      renderLiveEmailPreview();
    }),
    state.store.subscribeCampaigns((campaigns) => {
      state.campaigns = campaigns;
      if (
        !state.selectedCampaignId ||
        !campaigns.some((c) => c.id === state.selectedCampaignId)
      ) {
        const active = campaigns.find((c) => c.is_active) || campaigns[0];
        state.selectedCampaignId = active ? active.id : null;
      }
      renderCampaignSelectors();
      renderCampaignCards();
      renderDashboard();
      if (!state.emailDirty) {
        ensureEmailDraftPopulated(false);
      }
      renderLiveEmailPreview();
    }),
    state.store.subscribeAllOrders((orders) => {
      state.allOrders = orders;
      renderCampaignCards();
      renderDashboard();
      renderLiveEmailPreview();
    }),
    state.store.subscribeContacts((contacts) => {
      state.contacts = contacts;
      renderContactsTable();
      renderManualRecipientsChecklist();
      renderLiveEmailPreview();
    }),
    state.store.subscribeEmailLogs((logs) => {
      state.emailLogs = logs;
      renderEmailLogs();
    })
  );
}

function teardownSubscriptions() {
  for (const unsub of state.unsubs) {
    try {
      unsub();
    } catch {
      // Ignore cleanup errors
    }
  }
  state.unsubs = [];
}

// ---------- Campaigns ----------

function renderCampaignSelectors() {
  const selectOrders = document.getElementById('admin-campaign-select');
  const selectEmail = document.getElementById('email-campaign-select');

  const optionsHtml = state.campaigns.length
    ? state.campaigns
        .map(
          (c) =>
            `<option value="${U.escapeHtml(c.id)}">${U.escapeHtml(c.title)}${
              c.is_active ? ' (Active)' : ''
            }</option>`
        )
        .join('')
    : '<option value="">Aucune campagne</option>';

  const prevEmailVal = selectEmail.value;
  selectOrders.innerHTML = optionsHtml;
  selectEmail.innerHTML = optionsHtml;

  if (state.selectedCampaignId) {
    selectOrders.value = state.selectedCampaignId;
    if (selectEmail.dataset.userChanged && state.campaigns.some((c) => c.id === prevEmailVal)) {
      selectEmail.value = prevEmailVal;
    } else {
      selectEmail.value = state.selectedCampaignId;
    }
  }
}

function renderCampaignCards() {
  const grid = document.getElementById('campaigns-grid');
  if (state.campaigns.length === 0) {
    grid.innerHTML =
      '<div class="panel-box muted">Aucune campagne créée pour le moment. Cliquez sur « + Nouvelle ouverture ».</div>';
    return;
  }

  grid.innerHTML = state.campaigns
    .map((c) => {
      const s = U.computeCampaignSummary(getOrdersForCampaign(c.id));
      const pillClass = c.is_open_now ? 'status-pill-open' : 'status-pill-closed';
      const pillLabel = c.is_open_now ? 'Ouverte' : 'Fermée';
      return `<article class="panel-box" style="display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
          <div>
            <h3 style="font-size:1.25rem;">${U.escapeHtml(c.title)}</h3>
            <div class="small muted">Livraison : ${U.escapeHtml(U.formatDateFr(c.delivery_date))}</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
            ${c.is_active ? '<span class="status-pill status-pill-amber">Active</span>' : ''}
            <span class="status-pill ${pillClass}">${pillLabel}</span>
          </div>
        </div>
        <div class="small muted">
          ⏳ Butoir : <strong>${U.escapeHtml(U.formatDateTimeFr(c.deadline))}</strong><br>
          💶 Tarifs : ${U.formatEuro(c.price_quarter)} (1/4) • ${U.formatEuro(c.price_half)} (1/2) • ${U.formatEuro(c.price_whole)} (Entier)
        </div>
        <div class="card" style="padding:12px;background:var(--bg);display:flex;justify-content:space-between;gap:8px;">
          <div><span class="small muted">Commandes</span><br><strong>${s.order_count}</strong></div>
          <div><span class="small muted">1/4 • 1/2 • 1</span><br><strong>${s.total_quarter} • ${s.total_half} • ${s.total_whole}</strong></div>
          <div style="text-align:right;"><span class="small muted">Total</span><br><strong style="color:var(--terracotta-dark);">${U.formatEuro(s.total_amount)}</strong></div>
        </div>
        <div class="toolbar-group" style="margin-top:auto;">
          <button type="button" class="btn btn-forest btn-sm" data-camp-action="view" data-id="${U.escapeHtml(c.id)}">Commandes</button>
          <button type="button" class="btn btn-ghost btn-sm" data-camp-action="edit" data-id="${U.escapeHtml(c.id)}">Modifier</button>
          ${
            !c.is_active
              ? `<button type="button" class="btn btn-ghost btn-sm" data-camp-action="activate" data-id="${U.escapeHtml(c.id)}">Activer</button>`
              : ''
          }
          <button type="button" class="btn btn-ghost btn-sm" data-camp-action="toggle-status" data-id="${U.escapeHtml(c.id)}">${
        c.status === 'open' ? '🔒 Fermer la vente' : '🔓 Rouvrir la vente'
      }</button>
          <button type="button" class="btn btn-danger btn-sm" data-camp-action="delete" data-id="${U.escapeHtml(c.id)}">Suppr.</button>
        </div>
      </article>`;
    })
    .join('');

  grid.querySelectorAll('[data-camp-action]').forEach((btn) => {
    btn.addEventListener('click', () => handleCampaignAction(btn.dataset.campAction, btn.dataset.id));
  });
}

async function handleCampaignAction(action, id) {
  const camp = state.campaigns.find((c) => c.id === id);
  if (!camp) return;

  try {
    if (action === 'view') {
      state.selectedCampaignId = id;
      document.getElementById('admin-campaign-select').value = id;
      renderDashboard();
      switchTab('orders');
    } else if (action === 'edit') {
      openCampaignModal(camp);
    } else if (action === 'activate') {
      await state.store.updateCampaign(id, { is_active: true });
      U.showToast(`« ${camp.title} » est maintenant la vente active.`, 'success');
    } else if (action === 'toggle-status') {
      const nextStatus = camp.status === 'open' ? 'closed' : 'open';
      await state.store.updateCampaign(id, { status: nextStatus });
      U.showToast(nextStatus === 'open' ? 'Vente rouverte !' : 'Vente fermée.', 'success');
    } else if (action === 'delete') {
      showConfirmDialog(
        'Supprimer cette campagne ?',
        `Toutes les commandes associées à « ${camp.title} » seront définitivement supprimées.`,
        async () => {
          await state.store.deleteCampaign(id);
          U.showToast('Campagne supprimée.', 'success');
        }
      );
    }
  } catch (err) {
    U.showToast(err.message, 'error');
  }
}

function openCampaignModal(camp = null) {
  const s = state.shop || {};
  document.getElementById('campaign-modal-title').textContent = camp
    ? `Modifier « ${camp.title} »`
    : 'Nouvelle vente mensuelle';
  document.getElementById('cm-id').value = camp ? camp.id : '';
  document.getElementById('cm-title').value = camp ? camp.title : '';
  document.getElementById('cm-delivery-date').value = camp ? camp.delivery_date : '';
  document.getElementById('cm-deadline').value = camp ? camp.deadline : '';
  document.getElementById('cm-delivery-info').value = camp
    ? camp.delivery_info || ''
    : 'Remise en main propre au bureau';
  document.getElementById('cm-pq').value = camp ? camp.price_quarter : s.default_price_quarter ?? 6.5;
  document.getElementById('cm-ph').value = camp ? camp.price_half : s.default_price_half ?? 12.5;
  document.getElementById('cm-pw').value = camp ? camp.price_whole : s.default_price_whole ?? 24.0;
  document.getElementById('cm-notes').value = camp ? camp.notes || '' : '';
  document.getElementById('cm-active').checked = camp ? Boolean(camp.is_active) : true;
  document.getElementById('cm-recalc').checked = false;
  document.getElementById('cm-recalc-wrap').style.display = camp ? 'flex' : 'none';

  U.openModal('campaign-modal');
}

function openDeliveryDateModal() {
  const c = getSelectedCampaign();
  if (!c) {
    U.showToast('Sélectionnez d’abord une campagne.', 'warning');
    return;
  }
  document.getElementById('dd-date').value = c.delivery_date || '';
  document.getElementById('dd-info').value = c.delivery_info || '';
  U.openModal('delivery-date-modal');
}

// ---------- Orders & Dashboard ----------

function renderDashboard() {
  const c = getSelectedCampaign();
  const orders = c ? getOrdersForCampaign(c.id) : [];
  const s = U.computeCampaignSummary(orders);

  const metaEl = document.getElementById('orders-campaign-meta');
  const editDeliveryBtn = document.getElementById('btn-edit-delivery-date');

  if (c) {
    metaEl.textContent = `Livraison le ${U.formatDateFr(c.delivery_date)} • Date butoir : ${U.formatDateTimeFr(
      c.deadline
    )} • ${c.is_open_now ? 'Ouverte' : 'Fermée'}`;
    editDeliveryBtn.disabled = false;
  } else {
    metaEl.textContent = 'Aucune vente sélectionnée';
    editDeliveryBtn.disabled = true;
  }

  document.getElementById('kpi-qty-quarter').textContent = String(s.total_quarter);
  document.getElementById('kpi-qty-half').textContent = String(s.total_half);
  document.getElementById('kpi-qty-whole').textContent = String(s.total_whole);
  document.getElementById('kpi-revenue-breakdown').textContent = `Détail : ${U.formatEuro(
    s.revenue_quarter
  )} + ${U.formatEuro(s.revenue_half)} + ${U.formatEuro(s.revenue_whole)}`;

  document.getElementById('kpi-total-amount').textContent = U.formatEuro(s.total_amount);
  document.getElementById('kpi-paid-summary').textContent = `Encaissé : ${U.formatEuro(
    s.paid_amount
  )} • Reste : ${U.formatEuro(s.unpaid_amount)}`;
  const paidPct = s.total_amount > 0 ? Math.round((s.paid_amount / s.total_amount) * 100) : 0;
  document.getElementById('kpi-paid-bar').style.width = `${paidPct}%`;

  document.getElementById('kpi-delivered-count').textContent = `${s.delivered_count} / ${s.order_count}`;
  document.getElementById('kpi-delivered-sub').textContent =
    s.undelivered_count > 0
      ? `${s.undelivered_count} commande(s) en attente de remise`
      : s.order_count > 0
      ? 'Toutes les commandes ont été remises !'
      : 'Aucune commande pour le moment';
  const delivPct = s.order_count > 0 ? Math.round((s.delivered_count / s.order_count) * 100) : 0;
  document.getElementById('kpi-delivered-bar').style.width = `${delivPct}%`;

  renderOrdersTable(orders);
}

function getFilteredOrders(orders) {
  const q = state.orderSearch.trim().toLowerCase();
  return orders.filter((o) => {
    if (state.orderFilter === 'paid' && !o.paid) return false;
    if (state.orderFilter === 'unpaid' && o.paid) return false;
    if (state.orderFilter === 'delivered' && !o.delivered) return false;
    if (state.orderFilter === 'undelivered' && o.delivered) return false;
    if (q) {
      const hay = `${o.customer_name} ${o.customer_email} ${o.payment_note || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderOrdersTable(orders = getOrdersForCampaign(state.selectedCampaignId)) {
  const tbody = document.getElementById('orders-tbody');
  const tfoot = document.getElementById('orders-tfoot');
  const filtered = getFilteredOrders(orders);

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:28px;" class="muted">
      ${
        orders.length === 0
          ? 'Aucune commande enregistrée pour cette vente.'
          : 'Aucune commande ne correspond à votre recherche.'
      }
    </td></tr>`;
    tfoot.innerHTML = '';
    return;
  }

  let sumQ = 0;
  let sumH = 0;
  let sumW = 0;
  let sumTot = 0;
  let sumPaid = 0;
  let sumDeliv = 0;

  tbody.innerHTML = filtered
    .map((o) => {
      sumQ += o.qty_quarter;
      sumH += o.qty_half;
      sumW += o.qty_whole;
      sumTot += o.total_price;
      if (o.paid) sumPaid += 1;
      if (o.delivered) sumDeliv += 1;

      const paidChip = o.paid
        ? `<button type="button" class="toggle-chip chip-yes" data-order-toggle="paid" data-id="${U.escapeHtml(o.id)}">✓ Payé</button>`
        : `<button type="button" class="toggle-chip chip-warn" data-order-toggle="paid" data-id="${U.escapeHtml(o.id)}">Non payé</button>`;

      const delivChip = o.delivered
        ? `<button type="button" class="toggle-chip chip-yes" data-order-toggle="delivered" data-id="${U.escapeHtml(o.id)}">✓ Livré</button>`
        : `<button type="button" class="toggle-chip chip-no" data-order-toggle="delivered" data-id="${U.escapeHtml(o.id)}">À livrer</button>`;

      return `<tr>
        <td>
          <div style="font-weight:700;">${U.escapeHtml(o.customer_name)}</div>
          <div class="small muted">${U.escapeHtml(o.customer_email)}</div>
        </td>
        <td class="num-cell"><strong>${o.qty_quarter}</strong></td>
        <td class="num-cell"><strong>${o.qty_half}</strong></td>
        <td class="num-cell"><strong>${o.qty_whole}</strong></td>
        <td class="num-cell"><strong>${U.formatEuro(o.total_price)}</strong></td>
        <td>
          ${paidChip}
          ${o.payment_note ? `<div class="small muted" style="margin-top:3px;">${U.escapeHtml(o.payment_note)}</div>` : ''}
        </td>
        <td>${delivChip}</td>
        <td class="num-cell">
          <button type="button" class="btn btn-ghost btn-sm" data-order-edit="${U.escapeHtml(o.id)}">Modifier</button>
          <button type="button" class="btn btn-danger btn-sm" data-order-del="${U.escapeHtml(o.id)}">×</button>
        </td>
      </tr>`;
    })
    .join('');

  tfoot.innerHTML = `<tr>
    <td>TOTAL (${filtered.length} commande${filtered.length > 1 ? 's' : ''})</td>
    <td class="num-cell">${sumQ}</td>
    <td class="num-cell">${sumH}</td>
    <td class="num-cell">${sumW}</td>
    <td class="num-cell" style="color:var(--terracotta-dark);">${U.formatEuro(sumTot)}</td>
    <td>${sumPaid} / ${filtered.length} payé(s)</td>
    <td>${sumDeliv} / ${filtered.length} livré(s)</td>
    <td></td>
  </tr>`;

  tbody.querySelectorAll('[data-order-toggle]').forEach((btn) => {
    btn.addEventListener('click', () =>
      quickToggleOrder(btn.dataset.id, btn.dataset.orderToggle)
    );
  });
  tbody.querySelectorAll('[data-order-edit]').forEach((btn) => {
    btn.addEventListener('click', () => openOrderModal(btn.dataset.orderEdit));
  });
  tbody.querySelectorAll('[data-order-del]').forEach((btn) => {
    btn.addEventListener('click', () => deleteOrderWithConfirm(btn.dataset.orderDel));
  });
}

async function quickToggleOrder(orderId, field) {
  const order = state.allOrders.find((o) => o.id === orderId);
  if (!order) return;
  try {
    await state.store.updateAdminOrder(orderId, {
      [field]: !order[field],
      version: order.version,
    });
  } catch (err) {
    U.showToast(err.message, 'error');
  }
}

function updateOrderModalLiveTotal() {
  const c = getSelectedCampaign();
  if (!c) return;
  const orderId = document.getElementById('om-id').value;
  const existing = state.allOrders.find((o) => o.id === orderId);
  const pq = existing ? existing.unit_price_quarter : c.price_quarter;
  const ph = existing ? existing.unit_price_half : c.price_half;
  const pw = existing ? existing.unit_price_whole : c.price_whole;
  const q = Math.max(0, parseInt(document.getElementById('om-q').value || '0', 10) || 0);
  const h = Math.max(0, parseInt(document.getElementById('om-h').value || '0', 10) || 0);
  const w = Math.max(0, parseInt(document.getElementById('om-w').value || '0', 10) || 0);
  document.getElementById('om-live-total').textContent = U.formatEuro(q * pq + h * ph + w * pw);
}

function openOrderModal(orderId = null) {
  const c = getSelectedCampaign();
  if (!c) {
    U.showToast('Sélectionnez ou créez d’abord une campagne.', 'warning');
    return;
  }
  const order = orderId ? state.allOrders.find((o) => o.id === orderId) : null;
  document.getElementById('order-modal-title').textContent = order
    ? `Modifier la commande de ${order.customer_name}`
    : 'Ajouter une commande manuelle';
  document.getElementById('om-id').value = order ? order.id : '';
  document.getElementById('om-version').value = order ? order.version : '';
  document.getElementById('om-name').value = order ? order.customer_name : '';
  document.getElementById('om-email').value = order ? order.customer_email : '';
  document.getElementById('om-q').value = order ? order.qty_quarter : 0;
  document.getElementById('om-h').value = order ? order.qty_half : 0;
  document.getElementById('om-w').value = order ? order.qty_whole : 0;
  document.getElementById('om-paid').checked = order ? Boolean(order.paid) : false;
  document.getElementById('om-delivered').checked = order ? Boolean(order.delivered) : false;
  document.getElementById('om-payment-note').value = order ? order.payment_note || '' : '';

  updateOrderModalLiveTotal();
  U.openModal('order-modal');
}

function deleteOrderWithConfirm(orderId) {
  const order = state.allOrders.find((o) => o.id === orderId);
  if (!order) return;
  showConfirmDialog(
    'Supprimer cette commande ?',
    `La commande de ${order.customer_name} (${U.formatEuro(order.total_price)}) sera supprimée.`,
    async () => {
      await state.store.deleteAdminOrder(orderId);
      U.showToast('Commande supprimée.', 'success');
    }
  );
}

function openProducerSlipModal() {
  const c = getSelectedCampaign();
  if (!c) return;
  const s = U.computeCampaignSummary(getOrdersForCampaign(c.id));

  const slip = [
    `🧀 BON DE COMMANDE PRODUCTEUR`,
    `Vente : ${c.title}`,
    `----------------------------------------`,
    `• 1/4 de fromage  : ${s.total_quarter} pièce(s)  (${U.formatEuro(s.revenue_quarter)})`,
    `• 1/2 fromage     : ${s.total_half} pièce(s)  (${U.formatEuro(s.revenue_half)})`,
    `• Fromage entier  : ${s.total_whole} pièce(s)  (${U.formatEuro(s.revenue_whole)})`,
    `----------------------------------------`,
    `Nombre de commandes : ${s.order_count}`,
    `MONTANT TOTAL : ${U.formatEuro(s.total_amount)}`,
  ].join('\n');

  document.getElementById('producer-slip-text').textContent = slip;
  U.openModal('producer-modal');
}

// ---------- Outlook Editable Composer & Contacts ----------

function resolveEmailRecipients() {
  const campaignId = document.getElementById('email-campaign-select').value || state.selectedCampaignId;
  const filterMode = document.getElementById('email-filter-select').value;
  const activeContacts = state.contacts.filter((c) => c.active);

  if (filterMode === 'selected') {
    const selectedIds = new Set(
      Array.from(document.querySelectorAll('.manual-recip-cb:checked')).map((cb) => cb.value)
    );
    return activeContacts.filter((c) => selectedIds.has(c.id));
  }

  const orderEmails = new Set(
    getOrdersForCampaign(campaignId).map((o) => String(o.customer_email || '').toLowerCase())
  );

  if (filterMode === 'ordered') {
    return activeContacts.filter((c) => orderEmails.has(c.email.toLowerCase()));
  }
  if (filterMode === 'not_ordered') {
    return activeContacts.filter((c) => !orderEmails.has(c.email.toLowerCase()));
  }
  return activeContacts;
}

function ensureEmailDraftPopulated(force = false) {
  const campaignId = document.getElementById('email-campaign-select').value || state.selectedCampaignId;
  const template = document.getElementById('email-template-select').value || 'opening';
  const campaign = state.campaigns.find((c) => c.id === campaignId) || getSelectedCampaign();
  if (!campaign) return;

  const comboKey = `${campaign.id}:${template}`;
  if (!force && state.emailDirty && state.lastEmailTemplateKey === comboKey) {
    return;
  }

  const generated = generateDefaultEmail({
    template,
    campaign,
    shop: state.shop,
    orderUrl: getShareUrl(),
    savedTemplates: force ? null : (state.shop && state.shop.email_templates) || null,
  });

  document.getElementById('email-subject').value = generated.subject;
  document.getElementById('email-body').value = generated.body;
  state.emailDirty = false;
  state.lastEmailTemplateKey = comboKey;
}

function renderLiveEmailPreview() {
  const subject = document.getElementById('email-subject').value;
  const body = document.getElementById('email-body').value;
  const recipients = resolveEmailRecipients();
  const shopName = (state.shop && state.shop.shop_name) || 'La Bergerie des Collègues';

  document.getElementById('preview-subject-badge').textContent = subject;
  document.getElementById(
    'email-recipients-summary'
  ).textContent = `${recipients.length} destinataire(s) ciblé(s)`;
  document.getElementById('email-preview-iframe').srcdoc = renderPreviewHtml({
    subject,
    body,
    shopName,
    recipients,
  });
}

function renderContactsTable() {
  const q = state.contactSearch.trim().toLowerCase();
  const filtered = state.contacts.filter((c) => {
    if (!q) return true;
    return `${c.name} ${c.email}`.toLowerCase().includes(q);
  });

  const activeCount = state.contacts.filter((c) => c.active).length;
  document.getElementById('contacts-count-label').textContent = `${activeCount} actif(s) sur ${state.contacts.length}`;

  const tbody = document.getElementById('contacts-tbody');
  if (filtered.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="4" class="muted" style="text-align:center;padding:20px;">Aucun contact trouvé.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered
    .map(
      (c) => `<tr>
      <td><strong>${U.escapeHtml(c.name)}</strong></td>
      <td class="small">${U.escapeHtml(c.email)}</td>
      <td>
        <button type="button" class="toggle-chip ${c.active ? 'chip-yes' : 'chip-no'}" data-contact-toggle="${U.escapeHtml(c.id)}">
          ${c.active ? 'Actif' : 'Désabonné'}
        </button>
      </td>
      <td class="num-cell">
        <button type="button" class="btn btn-ghost btn-sm" data-contact-edit="${U.escapeHtml(c.id)}">Éditer</button>
        <button type="button" class="btn btn-danger btn-sm" data-contact-del="${U.escapeHtml(c.id)}">×</button>
      </td>
    </tr>`
    )
    .join('');

  tbody.querySelectorAll('[data-contact-toggle]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ct = state.contacts.find((item) => item.id === btn.dataset.contactToggle);
      if (!ct) return;
      await state.store.updateContact(ct.id, { active: !ct.active });
    });
  });

  tbody.querySelectorAll('[data-contact-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ct = state.contacts.find((item) => item.id === btn.dataset.contactEdit);
      if (!ct) return;
      document.getElementById('contact-modal-title').textContent = 'Modifier le contact';
      document.getElementById('ct-id').value = ct.id;
      document.getElementById('ct-name').value = ct.name;
      document.getElementById('ct-email').value = ct.email;
      U.openModal('contact-modal');
    });
  });

  tbody.querySelectorAll('[data-contact-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ct = state.contacts.find((item) => item.id === btn.dataset.contactDel);
      if (!ct) return;
      showConfirmDialog('Supprimer ce contact ?', `Retirer ${ct.name} (${ct.email}) de la liste ?`, async () => {
        await state.store.deleteContact(ct.id);
        U.showToast('Contact supprimé.', 'success');
      });
    });
  });
}

function renderManualRecipientsChecklist() {
  const box = document.getElementById('manual-recipients-box');
  const active = state.contacts.filter((c) => c.active);
  if (active.length === 0) {
    box.innerHTML = '<div class="small muted">Aucun contact actif dans le carnet.</div>';
    return;
  }
  box.innerHTML = active
    .map(
      (c) => `<label class="checkbox-row" style="padding:4px 0;">
        <input type="checkbox" class="manual-recip-cb" value="${U.escapeHtml(c.id)}" checked>
        <span><strong>${U.escapeHtml(c.name)}</strong> <span class="muted">(${U.escapeHtml(c.email)})</span></span>
      </label>`
    )
    .join('');

  box.querySelectorAll('.manual-recip-cb').forEach((cb) => {
    cb.addEventListener('change', renderLiveEmailPreview);
  });
}

function renderEmailLogs() {
  const tbody = document.getElementById('email-logs-tbody');
  if (state.emailLogs.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="4" class="muted" style="text-align:center;padding:20px;">Aucun envoi enregistré.</td></tr>';
    return;
  }
  tbody.innerHTML = state.emailLogs
    .map((l) => {
      const dt = l.sent_at ? new Date(l.sent_at).toLocaleString('fr-FR') : '';
      return `<tr>
        <td class="small muted">${U.escapeHtml(dt)}</td>
        <td><div style="font-weight:600;">${U.escapeHtml(l.subject)}</div></td>
        <td><span class="toggle-chip chip-yes">${U.escapeHtml(l.mode || 'Outlook')}</span></td>
        <td class="num-cell">${l.recipient_count}</td>
      </tr>`;
    })
    .join('');
}

// ---------- Settings ----------

function renderSettings(s) {
  if (!s) return;
  document.getElementById('login-shop-name').textContent = s.shop_name;
  document.getElementById('sidebar-shop-name').textContent = s.shop_name;
  document.getElementById('set-shop-name').value = s.shop_name || '';
  document.getElementById('set-hero-title').value = s.hero_title || '';
  document.getElementById('set-hero-subtitle').value = s.hero_subtitle || '';
  document.getElementById('set-hero-text').value = s.hero_text || '';
  document.getElementById('set-client-password').value = s.client_access_password ?? 'Fromage';
  document.getElementById('set-price-quarter').value = s.default_price_quarter ?? 6.5;
  document.getElementById('set-price-half').value = s.default_price_half ?? 12.5;
  document.getElementById('set-price-whole').value = s.default_price_whole ?? 24.0;
  document.getElementById('set-public-base-url').value = s.public_base_url || '';
  document.getElementById('settings-photo-preview').src =
    s.hero_image_url || './images/default-cheese.png';
}

async function handlePhotoUpload(file) {
  if (!file) return;
  const hint = document.getElementById('photo-upload-hint');
  hint.textContent = 'Compression de la photo en cours...';
  try {
    const { dataUrl, byteSize } = await U.compressImageToDataUrl(file);
    await state.store.updateShopSettings({ hero_image_url: dataUrl });
    const kb = Math.round(byteSize / 1024);
    hint.textContent = `✓ Photo enregistrée (${kb} Ko optimisés).`;
    U.showToast('Photo de la page client mise à jour !', 'success');
  } catch (err) {
    hint.textContent = 'Optimisée automatiquement pour Firestore gratuit (sans carte bancaire)';
    U.showToast(err.message, 'error');
  }
}

function bindEvents() {
  U.bindModalCloseHandlers();

  // Login
  const loginErrorBox = document.getElementById('login-error-box');
  function showLoginError(msg) {
    if (!msg) {
      loginErrorBox.textContent = '';
      loginErrorBox.classList.add('hidden');
    } else {
      loginErrorBox.textContent = msg;
      loginErrorBox.classList.remove('hidden');
    }
  }

  document.getElementById('admin-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    showLoginError('');
    const email = document.getElementById('login-email').value.trim();
    const pw = document.getElementById('login-password').value;

    if (state.store && state.store.mode !== 'demo' && !U.isValidEmail(email)) {
      const msg = 'Veuillez saisir une adresse e-mail valide.';
      showLoginError(msg);
      U.showToast(msg, 'warning');
      return;
    }
    if (!pw.trim()) {
      const msg = 'Veuillez saisir votre mot de passe.';
      showLoginError(msg);
      U.showToast(msg, 'warning');
      return;
    }

    const btn = document.getElementById('login-submit-btn');
    btn.disabled = true;
    try {
      await state.store.loginAdmin(email, pw);
      document.getElementById('login-password').value = '';
    } catch (err) {
      showLoginError(err.message);
      U.showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('btn-demo-quick-login').addEventListener('click', async () => {
    showLoginError('');
    const typedEmail = document.getElementById('login-email').value.trim() || 'admin@exemple.fr';
    try {
      await state.store.loginAdmin(typedEmail, 'fromage2026');
    } catch (err) {
      showLoginError(err.message);
      U.showToast(err.message, 'error');
    }
  });

  // Logout
  document.getElementById('btn-admin-logout').addEventListener('click', async () => {
    teardownSubscriptions();
    await state.store.logoutAdmin();
  });

  // Navigation Tabs
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Orders toolbar
  document.getElementById('admin-campaign-select').addEventListener('change', (e) => {
    state.selectedCampaignId = e.target.value;
    renderDashboard();
  });

  document.getElementById('btn-edit-delivery-date').addEventListener('click', openDeliveryDateModal);
  document.getElementById('delivery-date-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const c = getSelectedCampaign();
    if (!c) return;
    const delivery_date = document.getElementById('dd-date').value;
    const delivery_info = document.getElementById('dd-info').value.trim();
    if (!delivery_date) {
      U.showToast('Veuillez saisir une date de livraison.', 'warning');
      return;
    }
    try {
      await state.store.updateCampaign(c.id, { delivery_date, delivery_info });
      U.closeModal('delivery-date-modal');
      U.showToast('Date de livraison mise à jour !', 'success');
    } catch (err) {
      U.showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-open-add-order').addEventListener('click', () => openOrderModal(null));
  document.getElementById('btn-open-producer-slip').addEventListener('click', openProducerSlipModal);
  document.getElementById('btn-copy-producer-slip').addEventListener('click', () => {
    U.copyText(document.getElementById('producer-slip-text').textContent, 'Bon producteur copié !');
  });

  // Filters & search
  document.querySelectorAll('#order-filter-pills .pill-tab').forEach((pill) => {
    pill.addEventListener('click', () => {
      state.orderFilter = pill.dataset.filter;
      document.querySelectorAll('#order-filter-pills .pill-tab').forEach((p) => {
        p.classList.toggle('is-active', p === pill);
      });
      renderOrdersTable();
    });
  });

  document.getElementById('order-search-input').addEventListener('input', (e) => {
    state.orderSearch = e.target.value;
    renderOrdersTable();
  });

  // Order modal live calculation & submit
  ['om-q', 'om-h', 'om-w'].forEach((id) => {
    document.getElementById(id).addEventListener('input', updateOrderModalLiveTotal);
  });

  document.getElementById('admin-order-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('om-id').value;
    const body = {
      customer_name: document.getElementById('om-name').value.trim(),
      customer_email: document.getElementById('om-email').value.trim(),
      qty_quarter: Number(document.getElementById('om-q').value || 0),
      qty_half: Number(document.getElementById('om-h').value || 0),
      qty_whole: Number(document.getElementById('om-w').value || 0),
      paid: document.getElementById('om-paid').checked,
      delivered: document.getElementById('om-delivered').checked,
      payment_note: document.getElementById('om-payment-note').value.trim(),
    };

    try {
      if (id) {
        body.version = Number(document.getElementById('om-version').value);
        await state.store.updateAdminOrder(id, body);
        U.showToast('Commande mise à jour !', 'success');
      } else {
        await state.store.createAdminOrder(state.selectedCampaignId, body);
        U.showToast('Commande ajoutée !', 'success');
      }
      U.closeModal('order-modal');
    } catch (err) {
      U.showToast(err.message, 'error');
    }
  });

  // Campaigns modal
  document.getElementById('btn-new-campaign').addEventListener('click', () => openCampaignModal(null));
  document.getElementById('campaign-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('cm-id').value;
    const body = {
      title: document.getElementById('cm-title').value.trim(),
      delivery_date: document.getElementById('cm-delivery-date').value,
      deadline: document.getElementById('cm-deadline').value,
      delivery_info: document.getElementById('cm-delivery-info').value.trim(),
      price_quarter: Number(document.getElementById('cm-pq').value),
      price_half: Number(document.getElementById('cm-ph').value),
      price_whole: Number(document.getElementById('cm-pw').value),
      notes: document.getElementById('cm-notes').value.trim(),
      is_active: document.getElementById('cm-active').checked,
    };
    const recalc = document.getElementById('cm-recalc').checked;
    try {
      if (id) {
        await state.store.updateCampaign(id, body, recalc);
        U.showToast('Campagne mise à jour !', 'success');
      } else {
        const newId = await state.store.createCampaign(body);
        state.selectedCampaignId = newId;
        U.showToast('Nouvelle vente créée !', 'success');
      }
      U.closeModal('campaign-modal');
    } catch (err) {
      U.showToast(err.message, 'error');
    }
  });

  // Emails & Outlook Composer
  document.getElementById('email-campaign-select').addEventListener('change', (e) => {
    e.target.dataset.userChanged = '1';
    state.emailDirty = false;
    ensureEmailDraftPopulated(false);
    renderLiveEmailPreview();
  });

  document.getElementById('email-template-select').addEventListener('change', () => {
    state.emailDirty = false;
    ensureEmailDraftPopulated(false);
    renderLiveEmailPreview();
  });

  document.getElementById('email-subject').addEventListener('input', () => {
    state.emailDirty = true;
    renderLiveEmailPreview();
  });

  document.getElementById('email-body').addEventListener('input', () => {
    state.emailDirty = true;
    renderLiveEmailPreview();
  });

  document.getElementById('btn-reset-email-template').addEventListener('click', () => {
    ensureEmailDraftPopulated(true);
    renderLiveEmailPreview();
    U.showToast('Modèle par défaut restauré.', 'info');
  });

  document.getElementById('btn-save-email-template').addEventListener('click', async () => {
    const template = document.getElementById('email-template-select').value || 'opening';
    const subject = document.getElementById('email-subject').value;
    const body = document.getElementById('email-body').value;
    const existing = (state.shop && state.shop.email_templates) || {};
    await state.store.updateShopSettings({
      email_templates: {
        ...existing,
        [template]: { subject, body },
      },
    });
    U.showToast('Texte mémorisé pour vos prochains envois !', 'success');
  });

  document.getElementById('email-filter-select').addEventListener('change', (e) => {
    document
      .getElementById('manual-recipients-box')
      .classList.toggle('hidden', e.target.value !== 'selected');
    renderLiveEmailPreview();
  });

  document.getElementById('btn-open-outlook-desktop').addEventListener('click', async () => {
    const recipients = resolveEmailRecipients();
    const subject = document.getElementById('email-subject').value;
    const body = document.getElementById('email-body').value;
    if (recipients.length === 0) {
      U.showToast('Aucun destinataire sélectionné.', 'warning');
      return;
    }

    const built = buildOutlookDesktopUrl({ recipients, subject, body });
    const campId = document.getElementById('email-campaign-select').value;
    const camp = state.campaigns.find((c) => c.id === campId);

    await state.store.logEmailSend({
      campaign_id: campId,
      campaign_title: camp ? camp.title : '',
      subject,
      recipient_count: recipients.length,
      mode: 'Outlook (CCI)',
    });

    if (built.exceedsLimit) {
      await U.copyText(
        built.bccSemicolon,
        'Liste longue : adresses CCI copiées automatiquement — collez-les dans Cci !'
      );
      window.location.href = built.shortUrl;
    } else {
      window.location.href = built.url;
    }
  });

  async function launchOutlookWeb(provider) {
    const recipients = resolveEmailRecipients();
    const subject = document.getElementById('email-subject').value;
    const body = document.getElementById('email-body').value;
    const campId = document.getElementById('email-campaign-select').value;
    const camp = state.campaigns.find((c) => c.id === campId);

    if (recipients.length > 0) {
      const bccSemicolon = recipients.map((r) => r.email).join('; ');
      await U.copyText(
        bccSemicolon,
        `Adresses CCI copiées (${recipients.length}) — faites Ctrl+V dans le champ Cci d'Outlook Web !`
      );
    }

    await state.store.logEmailSend({
      campaign_id: campId,
      campaign_title: camp ? camp.title : '',
      subject,
      recipient_count: recipients.length,
      mode: provider === 'live' ? 'Outlook.com' : 'Outlook 365',
    });

    const webUrl = buildOutlookWebUrl({ provider, subject, body });
    window.open(webUrl, '_blank', 'noopener,noreferrer');
  }

  document
    .getElementById('btn-open-outlook-office365')
    .addEventListener('click', () => launchOutlookWeb('office365'));
  document
    .getElementById('btn-open-outlook-live')
    .addEventListener('click', () => launchOutlookWeb('live'));

  document.getElementById('btn-copy-bcc').addEventListener('click', () => {
    const recipients = resolveEmailRecipients();
    if (recipients.length === 0) {
      U.showToast('Aucun destinataire.', 'warning');
      return;
    }
    U.copyText(
      recipients.map((r) => r.email).join('; '),
      `${recipients.length} adresse(s) CCI copiée(s) !`
    );
  });

  document.getElementById('btn-copy-email-text').addEventListener('click', () => {
    const subject = document.getElementById('email-subject').value;
    const body = document.getElementById('email-body').value;
    U.copyText(`Objet : ${subject}\n\n${body}`, 'Objet et texte copiés !');
  });

  // Contacts
  document.getElementById('contact-search-input').addEventListener('input', (e) => {
    state.contactSearch = e.target.value;
    renderContactsTable();
  });

  document.getElementById('btn-open-add-contact').addEventListener('click', () => {
    document.getElementById('contact-modal-title').textContent = 'Ajouter un collègue';
    document.getElementById('ct-id').value = '';
    document.getElementById('ct-name').value = '';
    document.getElementById('ct-email').value = '';
    U.openModal('contact-modal');
  });

  document.getElementById('contact-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('ct-id').value;
    const body = {
      name: document.getElementById('ct-name').value.trim(),
      email: document.getElementById('ct-email').value.trim(),
    };
    try {
      if (id) {
        await state.store.updateContact(id, body);
        U.showToast('Contact modifié.', 'success');
      } else {
        await state.store.upsertContact({ ...body, source: 'manual' });
        U.showToast('Contact ajouté !', 'success');
      }
      U.closeModal('contact-modal');
    } catch (err) {
      U.showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-open-import-contacts').addEventListener('click', () => {
    document.getElementById('import-contacts-text').value = '';
    U.openModal('import-contacts-modal');
  });

  document.getElementById('btn-run-import-contacts').addEventListener('click', async () => {
    const text = document.getElementById('import-contacts-text').value;
    try {
      const res = await state.store.bulkImportContacts(text);
      U.closeModal('import-contacts-modal');
      U.showToast(
        `Import terminé : ${res.imported} ajouté(s), ${res.updated} mis à jour.`,
        'success'
      );
    } catch (err) {
      U.showToast(err.message, 'error');
    }
  });

  // Settings
  document.getElementById('settings-content-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await state.store.updateShopSettings({
        shop_name: document.getElementById('set-shop-name').value.trim(),
        hero_title: document.getElementById('set-hero-title').value.trim(),
        hero_subtitle: document.getElementById('set-hero-subtitle').value.trim(),
        hero_text: document.getElementById('set-hero-text').value,
        client_access_password: document.getElementById('set-client-password').value.trim(),
        default_price_quarter: Number(document.getElementById('set-price-quarter').value),
        default_price_half: Number(document.getElementById('set-price-half').value),
        default_price_whole: Number(document.getElementById('set-price-whole').value),
        public_base_url: document.getElementById('set-public-base-url').value.trim().replace(/\/+$/, ''),
      });
      U.showToast('Paramètres enregistrés !', 'success');
    } catch (err) {
      U.showToast(err.message, 'error');
    }
  });

  // Photo Dropzone
  const dropzone = document.getElementById('photo-dropzone');
  const fileInput = document.getElementById('photo-file-input');
  dropzone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => handlePhotoUpload(e.target.files[0]));
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handlePhotoUpload(e.dataTransfer.files[0]);
    }
  });

  document.getElementById('btn-reset-photo').addEventListener('click', async () => {
    await state.store.resetHeroPhoto();
    U.showToast('Photo par défaut rétablie.', 'success');
  });

  // Confirm delete modal button
  document.getElementById('cdm-confirm-btn').addEventListener('click', async () => {
    const fn = state.pendingConfirmFn;
    state.pendingConfirmFn = null;
    U.closeModal('confirm-delete-modal');
    if (fn) {
      try {
        await fn();
      } catch (err) {
        U.showToast(err.message, 'error');
      }
    }
  });
}

async function init() {
  bindEvents();
  try {
    state.store = await createStore();
    document
      .getElementById('login-demo-hint')
      .classList.toggle('hidden', state.store.mode !== 'demo');

    state.store.onAuthStateChanged(async (user) => {
      if (user) {
        await enterAdminShell(user);
      } else {
        teardownSubscriptions();
        state.user = null;
        document.getElementById('admin-shell').classList.add('hidden');
        document.getElementById('admin-login-screen').classList.remove('hidden');
      }
    });
  } catch (err) {
    U.showToast(err.message || 'Impossible de charger le module Firebase.', 'error');
  }
}

document.addEventListener('DOMContentLoaded', init);
