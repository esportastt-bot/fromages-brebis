const MONTHS_FR = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

const WEEKDAYS_FR = [
  'dimanche',
  'lundi',
  'mardi',
  'mercredi',
  'jeudi',
  'vendredi',
  'samedi',
];

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatEuroLocal(amount) {
  return `${Number(amount || 0).toFixed(2).replace('.', ',')} €`;
}

function formatDateFrLocal(dateStr) {
  if (!dateStr) return '';
  const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(dateStr);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return `${WEEKDAYS_FR[d.getDay()]} ${d.getDate()} ${MONTHS_FR[d.getMonth()]} ${d.getFullYear()}`;
}

function formatDateTimeFrLocal(dtStr) {
  if (!dtStr) return '';
  const m = String(dtStr).match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return formatDateFrLocal(dtStr);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return `${WEEKDAYS_FR[d.getDay()]} ${d.getDate()} ${MONTHS_FR[d.getMonth()]} ${d.getFullYear()} à ${m[4]}h${m[5]}`;
}

const DEFAULT_TEMPLATE_PATTERNS = {
  opening: {
    subject: '🧀 Ouverture des commandes : {titre} ({boutique})',
    body: [
      'Bonjour à toutes et à tous,',
      '',
      'Notre ami producteur passera nous livrer ses fromages de brebis fermiers le {livraison}{lieu}.',
      '',
      'Vous pouvez dès maintenant passer commande en ligne (par 1/4, 1/2 ou fromage entier), sans créer de compte :',
      '👉 {lien}',
      '🔑 Mot de passe d’accès : {mot_de_passe}',
      '',
      'Tarifs de cette vente :',
      '- 1/4 de fromage : {prix_quart}',
      '- 1/2 fromage : {prix_demi}',
      '- 1 fromage entier : {prix_entier}',
      '',
      '⏳ Date butoir pour commander : {butoir}',
      '{note_bloc}',
      'À bientôt,',
      '{boutique}',
    ].join('\n'),
  },
  reminder: {
    subject: '⏳ Rappel : clôture des commandes le {butoir} — {titre}',
    body: [
      'Bonjour,',
      '',
      'Petit rappel avant la fermeture des commandes pour « {titre} » !',
      '',
      'Si vous souhaitez des fromages de brebis pour la livraison du {livraison}{lieu}, merci de valider votre sélection avant le {butoir} :',
      '👉 {lien}',
      '🔑 Mot de passe d’accès : {mot_de_passe}',
      '',
      'Tarifs : {prix_quart} (1/4) • {prix_demi} (1/2) • {prix_entier} (entier)',
      '',
      'Bonne journée !',
      '{boutique}',
    ].join('\n'),
  },
  delivery_ready: {
    subject: '🎉 Vos fromages de brebis sont arrivés ! ({titre})',
    body: [
      'Bonjour à tous,',
      '',
      'Bonne nouvelle : la livraison de fromages de brebis pour « {titre} » vient d’arriver{lieu} !',
      '',
      'Vous pouvez venir récupérer votre commande.',
      'Rappel du lien de la vente : {lien}',
      '',
      'À tout de suite,',
      '{boutique}',
    ].join('\n'),
  },
  custom: {
    subject: 'Information — {titre} ({boutique})',
    body: [
      'Bonjour,',
      '',
      'Concernant la vente de fromages de brebis « {titre} » (livraison prévue le {livraison}) :',
      '',
      '[Écrivez votre message ici]',
      '',
      'Lien de commande : {lien}',
      '',
      'À bientôt,',
      '{boutique}',
    ].join('\n'),
  },
};

function buildPlaceholderMap({ campaign, shop, orderUrl }) {
  const c = campaign || {};
  const s = shop || {};
  const lieu = c.delivery_info ? ` (${c.delivery_info})` : '';
  const noteBloc = c.notes && c.notes.trim() ? `\nNote : ${c.notes.trim()}\n` : '';
  const password = String(s.client_access_password ?? 'Fromage').trim();

  return {
    '{titre}': c.title || 'Vente mensuelle',
    '{boutique}': s.shop_name || 'La Bergerie des Collègues',
    '{livraison}': formatDateFrLocal(c.delivery_date),
    '{lieu}': lieu,
    '{butoir}': formatDateTimeFrLocal(c.deadline),
    '{prix_quart}': formatEuroLocal(c.price_quarter),
    '{prix_demi}': formatEuroLocal(c.price_half),
    '{prix_entier}': formatEuroLocal(c.price_whole),
    '{lien}': orderUrl || '',
    '{mot_de_passe}': password || '(aucun)',
    '{note}': c.notes || '',
    '{note_bloc}': noteBloc,
  };
}

function interpolateTemplate(pattern, vars) {
  let out = String(pattern || '');
  for (const [token, replacement] of Object.entries(vars)) {
    out = out.split(token).join(replacement);
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Generate default editable subject and body for Outlook from a template.
 */
export function generateDefaultEmail({
  template = 'opening',
  campaign,
  shop,
  orderUrl = '',
  savedTemplates = null,
}) {
  const basePattern = DEFAULT_TEMPLATE_PATTERNS[template] || DEFAULT_TEMPLATE_PATTERNS.opening;
  const customSaved = savedTemplates && savedTemplates[template];
  const patternSubject = (customSaved && customSaved.subject) || basePattern.subject;
  const patternBody = (customSaved && customSaved.body) || basePattern.body;
  const vars = buildPlaceholderMap({ campaign, shop, orderUrl });

  return {
    subject: interpolateTemplate(patternSubject, vars),
    body: interpolateTemplate(patternBody, vars),
  };
}

/**
 * Render an Outlook-style HTML preview reflecting the user's live edited subject and body.
 */
export function renderPreviewHtml({ subject, body, shopName = 'La Bergerie des Collègues', recipients = [] }) {
  const escapedBody = escapeHtml(body || '')
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#C26D2D;">$1</a>')
    .replace(/\r?\n/g, '<br>');

  return `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:16px;background:#FAF6F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1F1A14;">
  <div style="background:#FFFFFF;border:1px solid #EAE0D2;border-radius:14px;overflow:hidden;">
    <div style="background:#FAF6F0;padding:12px 16px;border-bottom:1px solid #EAE0D2;font-size:12px;color:#6E5F51;">
      <div><strong>De :</strong> Votre adresse Outlook</div>
      <div><strong>CCI :</strong> ${escapeHtml(String(recipients.length))} destinataire(s)</div>
      <div style="margin-top:4px;font-size:14px;color:#1F1A14;"><strong>Objet :</strong> ${escapeHtml(subject || '(Sans objet)')}</div>
    </div>
    <div style="padding:18px 20px;font-size:14px;line-height:1.65;color:#2E261E;">
      ${escapedBody}
    </div>
    <div style="background:#FAF6F0;padding:10px 16px;border-top:1px solid #EAE0D2;font-size:11px;color:#7A6B5C;">
      ${escapeHtml(shopName)} — Aperçu du message Outlook
    </div>
  </div>
</body>
</html>`;
}

/**
 * Build mailto: URL for Outlook Desktop / Mail client with BCC and Outlook paste string.
 */
export function buildOutlookDesktopUrl({ recipients = [], subject = '', body = '' }) {
  const emails = recipients
    .map((r) => (typeof r === 'string' ? r : r && r.email))
    .filter(Boolean)
    .map((e) => e.trim());

  const bccComma = emails.join(',');
  const bccSemicolon = emails.join('; ');
  const url = `mailto:?bcc=${encodeURIComponent(bccComma)}&subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(body)}`;

  return {
    url,
    shortUrl: `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
    bccComma,
    bccSemicolon,
    exceedsLimit: url.length > 1900,
  };
}

/**
 * Build Outlook Web compose deeplink for Office 365 / Microsoft 365 or Outlook.com.
 */
export function buildOutlookWebUrl({ provider = 'office365', subject = '', body = '' }) {
  const base =
    provider === 'live'
      ? 'https://outlook.live.com/mail/0/deeplink/compose'
      : 'https://outlook.office.com/mail/deeplink/compose';
  return `${base}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
