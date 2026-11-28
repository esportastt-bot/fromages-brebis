(function (global) {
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

  const MONTHS_FR_CAP = [
    'Janvier',
    'Février',
    'Mars',
    'Avril',
    'Mai',
    'Juin',
    'Juillet',
    'Août',
    'Septembre',
    'Octobre',
    'Novembre',
    'Décembre',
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

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function formatEuro(amount) {
    return `${Number(amount || 0).toFixed(2).replace('.', ',')} €`;
  }

  function parseLocalDate(dateStr) {
    if (!dateStr) return null;
    const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }

  function parseDeadlineLocal(dtStr) {
    if (!dtStr) return null;
    const match = String(dtStr)
      .trim()
      .match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
    if (match) {
      return new Date(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3]),
        match[4] !== undefined ? Number(match[4]) : 23,
        match[5] !== undefined ? Number(match[5]) : 59,
        match[6] !== undefined ? Number(match[6]) : 59,
        match[6] !== undefined ? 0 : 999
      );
    }
    const d = new Date(dtStr);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function formatDateFr(dateStr) {
    const d = parseLocalDate(dateStr);
    if (!d) return String(dateStr || '');
    return `${WEEKDAYS_FR[d.getDay()]} ${d.getDate()} ${MONTHS_FR[d.getMonth()]} ${d.getFullYear()}`;
  }

  function formatDateTimeFr(dtStr) {
    if (!dtStr) return '';
    const match = String(dtStr).match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
    if (!match) return formatDateFr(dtStr);
    const d = new Date(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3]),
      Number(match[4]),
      Number(match[5])
    );
    return `${WEEKDAYS_FR[d.getDay()]} ${d.getDate()} ${MONTHS_FR[d.getMonth()]} ${d.getFullYear()} à ${match[4]}h${match[5]}`;
  }

  function computeOrderTotal(q, h, w, pq, ph, pw) {
    return round2(q * pq + h * ph + w * pw);
  }

  function computeCampaignSummary(orders = []) {
    let totalQuarter = 0;
    let totalHalf = 0;
    let totalWhole = 0;
    let revenueQuarter = 0;
    let revenueHalf = 0;
    let revenueWhole = 0;
    let totalAmount = 0;
    let paidCount = 0;
    let paidAmount = 0;
    let deliveredCount = 0;

    for (const o of orders) {
      const q = Number(o.qty_quarter || 0);
      const h = Number(o.qty_half || 0);
      const w = Number(o.qty_whole || 0);
      const pq = Number(o.unit_price_quarter || 0);
      const ph = Number(o.unit_price_half || 0);
      const pw = Number(o.unit_price_whole || 0);
      const tot = Number(o.total_price || 0);

      totalQuarter += q;
      totalHalf += h;
      totalWhole += w;
      revenueQuarter += q * pq;
      revenueHalf += h * ph;
      revenueWhole += w * pw;
      totalAmount += tot;
      if (o.paid) {
        paidCount += 1;
        paidAmount += tot;
      }
      if (o.delivered) {
        deliveredCount += 1;
      }
    }

    const orderCount = orders.length;
    const roundedTotal = round2(totalAmount);
    const roundedPaid = round2(paidAmount);

    return {
      order_count: orderCount,
      total_quarter: totalQuarter,
      total_half: totalHalf,
      total_whole: totalWhole,
      total_whole_equivalent: round2(totalQuarter * 0.25 + totalHalf * 0.5 + totalWhole),
      revenue_quarter: round2(revenueQuarter),
      revenue_half: round2(revenueHalf),
      revenue_whole: round2(revenueWhole),
      total_amount: roundedTotal,
      paid_count: paidCount,
      paid_amount: roundedPaid,
      unpaid_amount: round2(Math.max(0, roundedTotal - roundedPaid)),
      delivered_count: deliveredCount,
      undelivered_count: Math.max(0, orderCount - deliveredCount),
    };
  }

  function generateRandomToken(bytes = 16) {
    const arr = new Uint8Array(bytes);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function getAppBaseUrl(publicBaseUrl = '') {
    const cleanCustom = String(publicBaseUrl || '').trim().replace(/\/+$/, '');
    if (cleanCustom) return cleanCustom;
    return new URL('./', window.location.href).href.replace(/\/+$/, '');
  }

  function isValidEmail(email) {
    if (!email || typeof email !== 'string') return false;
    const trimmed = email.trim();
    if (trimmed.length > 254) return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
  }

  function normalizeNameText(value) {
    return String(value || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function matchesFirstName(typedFirstName, fullName) {
    const typed = normalizeNameText(typedFirstName);
    const full = normalizeNameText(fullName);
    if (typed.length < 2 || !full) return false;
    const tokens = full.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return false;
    if (typed === tokens[0]) return true;
    if (tokens.length > 1 && typed === tokens[tokens.length - 1]) return true;
    return typed === full;
  }

  function inferNameFromEmail(email) {
    const local = String(email).split('@')[0] || 'Collègue';
    return local
      .split(/[._-]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }

  function parseBulkContactsText(rawText) {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const parsed = [];
    const invalid = [];

    for (const line of lines) {
      const angleMatch = line.match(/^([^<]*?)<([^>]+)>$/);
      if (angleMatch) {
        const email = angleMatch[2].trim().toLowerCase();
        const rawName = angleMatch[1].replace(/^["']|["']$/g, '').trim();
        if (isValidEmail(email)) {
          parsed.push({ name: rawName || inferNameFromEmail(email), email });
        } else {
          invalid.push(line);
        }
        continue;
      }

      const parts = line
        .split(/[;,\t]/)
        .map((p) => p.replace(/^["']|["']$/g, '').trim())
        .filter(Boolean);

      if (parts.length === 1) {
        const email = parts[0].toLowerCase();
        if (isValidEmail(email)) {
          parsed.push({ name: inferNameFromEmail(email), email });
        } else {
          invalid.push(line);
        }
        continue;
      }

      const emailIndex = parts.findIndex((p) => isValidEmail(p));
      if (emailIndex !== -1) {
        const allAreEmails = parts.every((p) => isValidEmail(p));
        if (allAreEmails) {
          for (const p of parts) {
            const email = p.toLowerCase();
            parsed.push({ name: inferNameFromEmail(email), email });
          }
        } else {
          const email = parts[emailIndex].toLowerCase();
          const nameParts = parts.filter((_, idx) => idx !== emailIndex);
          const name = nameParts.join(' ').trim() || inferNameFromEmail(email);
          parsed.push({ name, email });
        }
      } else {
        invalid.push(line);
      }
    }

    return { parsed, invalid };
  }

  function escapeCsvCell(value, { allowFormulaGuard = true } = {}) {
    let str = String(value ?? '');
    if (allowFormulaGuard && /^[=+\-@]/.test(str)) {
      str = `'${str}`;
    }
    if (/[;"\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function formatFrenchDecimal(num) {
    return Number(num || 0).toFixed(2).replace('.', ',');
  }

  function exportOrdersToCsv(campaign, orders = []) {
    const summary = computeCampaignSummary(orders);
    const header = [
      'ID',
      'Nom',
      'Email',
      '1/4',
      '1/2',
      'Entier',
      'Total (€)',
      'Payé',
      'Date paiement',
      'Note paiement',
      'Livré',
      'Date livraison',
      'Remarque client',
      'Date commande',
    ].join(';');

    const lines = [header];
    for (const o of orders) {
      lines.push(
        [
          escapeCsvCell(o.id, { allowFormulaGuard: false }),
          escapeCsvCell(o.customer_name),
          escapeCsvCell(o.customer_email),
          o.qty_quarter,
          o.qty_half,
          o.qty_whole,
          formatFrenchDecimal(o.total_price),
          o.paid ? 'Oui' : 'Non',
          escapeCsvCell(o.paid_at || ''),
          escapeCsvCell(o.payment_note || ''),
          o.delivered ? 'Oui' : 'Non',
          escapeCsvCell(o.delivered_at || ''),
          escapeCsvCell(o.customer_note || ''),
          escapeCsvCell(o.created_at || ''),
        ].join(';')
      );
    }

    lines.push(
      [
        '',
        escapeCsvCell(`TOTAL (${summary.order_count} commandes)`),
        '',
        summary.total_quarter,
        summary.total_half,
        summary.total_whole,
        formatFrenchDecimal(summary.total_amount),
        `${summary.paid_count} payé(s)`,
        '',
        '',
        `${summary.delivered_count} livré(s)`,
        '',
        '',
        '',
      ].join(';')
    );

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const slug = String((campaign && campaign.title) || 'commandes')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const a = document.createElement('a');
    a.href = url;
    a.download = `commandes-${slug || 'fromages'}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function compressImageToDataUrl(file, maxWidth = 1100, maxBytes = 420000) {
    if (!file || !file.type || !file.type.startsWith('image/')) {
      throw new Error('Veuillez choisir un fichier image (JPG, PNG, WebP...).');
    }

    const rawDataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Impossible de lire le fichier image.'));
      reader.readAsDataURL(file);
    });

    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image invalide ou corrompue.'));
      el.src = rawDataUrl;
    });

    let targetWidth = img.naturalWidth || img.width;
    let targetHeight = img.naturalHeight || img.height;
    if (targetWidth > maxWidth) {
      targetHeight = Math.round((targetHeight * maxWidth) / targetWidth);
      targetWidth = maxWidth;
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const qualities = [0.85, 0.72, 0.58, 0.45, 0.35];
    let bestUrl = '';

    for (const mime of ['image/webp', 'image/jpeg']) {
      for (const q of qualities) {
        const candidate = canvas.toDataURL(mime, q);
        if (mime === 'image/webp' && !candidate.startsWith('data:image/webp')) {
          break;
        }
        bestUrl = candidate;
        if (candidate.length <= maxBytes) {
          return { dataUrl: candidate, byteSize: candidate.length };
        }
      }
      if (bestUrl && bestUrl.length <= maxBytes) break;
    }

    if (bestUrl.length > 750000) {
      throw new Error('Image encore trop lourde après compression. Choisissez une image plus légère.');
    }
    return { dataUrl: bestUrl, byteSize: bestUrl.length };
  }

  function ensureToastContainer() {
    let el = document.getElementById('toast-container');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast-container';
      el.className = 'toast-container';
      document.body.appendChild(el);
    }
    return el;
  }

  function showToast(message, type = 'info') {
    const container = ensureToastContainer();
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      toast.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, 3800);
  }

  function openModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
  }

  function closeModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
  }

  function bindModalCloseHandlers() {
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) {
          closeModal(backdrop.id);
        }
      });
    });
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop.is-open').forEach((m) => closeModal(m.id));
      }
    });
  }

  function initScrollReveals() {
    const elements = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window)) {
      elements.forEach((el) => el.classList.add('is-visible'));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08 }
    );
    elements.forEach((el) => observer.observe(el));
  }

  function launchConfetti() {
    let canvas = document.getElementById('confetti-canvas');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = 'confetti-canvas';
      document.body.appendChild(canvas);
    }
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const colors = ['#C26D2D', '#D97706', '#1E4D3B', '#2D6A4F', '#F59E0B', '#FDE68A'];
    const particles = Array.from({ length: 85 }, () => ({
      x: canvas.width * (0.25 + Math.random() * 0.5),
      y: canvas.height * 0.45,
      vx: (Math.random() - 0.5) * 14,
      vy: -Math.random() * 14 - 4,
      size: 6 + Math.random() * 6,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.2,
      color: colors[Math.floor(Math.random() * colors.length)],
      alpha: 1,
    }));

    let frame = 0;
    function tick() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = false;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.36;
        p.rot += p.vRot;
        if (frame > 55) p.alpha -= 0.02;
        if (p.alpha > 0 && p.y < canvas.height + 40) {
          alive = true;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size * 0.55);
          ctx.restore();
        }
      }
      frame += 1;
      if (alive && frame < 140) {
        requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
    requestAnimationFrame(tick);
  }

  function renderCheeseSvg(type) {
    if (type === 'quarter') {
      return `<svg width="62" height="62" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <circle cx="32" cy="32" r="24" stroke="#E2D5C1" stroke-width="2" stroke-dasharray="4 4"/>
        <path d="M32 32 L32 8 A24 24 0 0 1 56 32 Z" fill="#FDE68A" stroke="#C26D2D" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M32 8 A24 24 0 0 1 56 32" stroke="#9F521A" stroke-width="4" stroke-linecap="round"/>
        <circle cx="40" cy="22" r="2.2" fill="#D97706" opacity="0.5"/>
        <circle cx="45" cy="27" r="1.5" fill="#D97706" opacity="0.5"/>
      </svg>`;
    }
    if (type === 'half') {
      return `<svg width="62" height="62" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <circle cx="32" cy="32" r="24" stroke="#E2D5C1" stroke-width="2" stroke-dasharray="4 4"/>
        <path d="M32 8 A24 24 0 0 1 32 56 Z" fill="#FCD34D" stroke="#C26D2D" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M32 8 A24 24 0 0 1 32 56" stroke="#9F521A" stroke-width="4" stroke-linecap="round"/>
        <circle cx="41" cy="23" r="2.5" fill="#B45309" opacity="0.45"/>
        <circle cx="45" cy="36" r="2" fill="#B45309" opacity="0.45"/>
        <circle cx="38" cy="43" r="1.6" fill="#B45309" opacity="0.45"/>
      </svg>`;
    }
    return `<svg width="62" height="62" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <circle cx="32" cy="32" r="24" fill="#FDE68A" stroke="#9F521A" stroke-width="3.5"/>
      <circle cx="32" cy="32" r="18" stroke="#D97706" stroke-width="1.5" stroke-dasharray="3 3" opacity="0.65"/>
      <circle cx="24" cy="24" r="2.6" fill="#B45309" opacity="0.4"/>
      <circle cx="40" cy="26" r="2.1" fill="#B45309" opacity="0.4"/>
      <circle cx="33" cy="41" r="2.8" fill="#B45309" opacity="0.4"/>
      <circle cx="22" cy="38" r="1.7" fill="#B45309" opacity="0.4"/>
    </svg>`;
  }

  async function copyText(text, successMsg = 'Copié dans le presse-papiers !') {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg, 'success');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(successMsg, 'success');
    }
  }

  global.FromagerieUtils = {
    MONTHS_FR,
    MONTHS_FR_CAP,
    escapeHtml,
    round2,
    formatEuro,
    formatDateFr,
    formatDateTimeFr,
    parseLocalDate,
    parseDeadlineLocal,
    computeOrderTotal,
    computeCampaignSummary,
    generateRandomToken,
    getAppBaseUrl,
    isValidEmail,
    matchesFirstName,
    inferNameFromEmail,
    parseBulkContactsText,
    exportOrdersToCsv,
    compressImageToDataUrl,
    showToast,
    openModal,
    closeModal,
    bindModalCloseHandlers,
    initScrollReveals,
    launchConfetti,
    renderCheeseSvg,
    copyText,
  };
})(window);
