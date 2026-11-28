const U = window.FromagerieUtils;

const DEFAULT_SHOP = {
  shop_name: 'La Bergerie des Collègues',
  hero_title: 'Fromages de Brebis Fermiers',
  hero_subtitle: 'Vente mensuelle directe producteur — entre collègues',
  hero_text:
    'Une fois par mois, notre ami producteur nous rend visite avec ses fromages de brebis fermiers affinés avec soin. Choisissez vos formats ci-dessous (quart, moitié ou tomme entière) avant la date limite : tout est centralisé ici simplement et sans compte à créer.',
  hero_image_url: './images/default-cheese.png',
  default_price_quarter: 6.5,
  default_price_half: 12.5,
  default_price_whole: 24.0,
  client_access_password: 'Fromage',
  public_base_url: '',
  email_templates: {},
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatLocalDate(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function buildDefaultSeedCampaign() {
  const now = new Date();
  const deadlineDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 10);
  const deliveryDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 15);
  return {
    title: `Vente de ${U.MONTHS_FR_CAP[deliveryDate.getMonth()]} ${deliveryDate.getFullYear()}`,
    delivery_date: formatLocalDate(deliveryDate),
    delivery_info: 'Remise en main propre au bureau',
    deadline: `${formatLocalDate(deadlineDate)}T18:00`,
    price_quarter: 6.5,
    price_half: 12.5,
    price_whole: 24.0,
    status: 'open',
    is_active: true,
    notes: '',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

export function isCampaignOpenNow(campaign) {
  if (!campaign || campaign.status !== 'open') return false;
  const dl = U.parseDeadlineLocal(campaign.deadline);
  return Boolean(dl && Date.now() <= dl.getTime());
}

function sortCampaigns(list) {
  return [...list].sort((a, b) => {
    if (Boolean(b.is_active) !== Boolean(a.is_active)) {
      return b.is_active ? 1 : -1;
    }
    return String(b.created_at || '').localeCompare(String(a.created_at || ''));
  });
}

function pickActiveCampaign(campaigns) {
  if (!campaigns || campaigns.length === 0) return null;
  const sorted = sortCampaigns(campaigns);
  return sorted.find((c) => c.is_active) || sorted[0];
}

function emailToContactId(email) {
  const bytes = new TextEncoder().encode(String(email || '').trim().toLowerCase());
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function orderLinkId(campaignId, email) {
  return `${String(campaignId || '').trim()}_${emailToContactId(email)}`;
}

function translateFirebaseError(err) {
  const code = String((err && err.code) || '');
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found' ||
    code === 'auth/invalid-email'
  ) {
    return 'E-mail ou mot de passe incorrect.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Trop de tentatives. Patientez quelques minutes avant de réessayer.';
  }
  if (code === 'permission-denied') {
    return 'Action refusée par les règles Firestore (vérifiez vos droits ou la date butoir).';
  }
  if (code === 'unavailable') {
    return 'Connexion à Firebase momentanément indisponible. Vérifiez votre accès internet.';
  }
  return (err && err.message) || 'Erreur Firebase inattendue.';
}

// ============================================================================
// FIREBASE STORE (Production en ligne — Firestore + Auth)
// ============================================================================

async function createFirebaseStore() {
  const [appMod, fsMod, authMod] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js'),
    import('https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js'),
  ]);

  const app = appMod.getApps().length
    ? appMod.getApps()[0]
    : appMod.initializeApp(window.FIREBASE_CONFIG);
  const db = fsMod.getFirestore(app);
  const auth = authMod.getAuth(app);

  try {
    await authMod.setPersistence(auth, authMod.browserLocalPersistence);
  } catch {
    // Fallback gracefully if persistence is restricted
  }

  let syncedOrdersCache = new Set();

  async function mirrorToDirectory(name, email, active = true) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(name || '').trim();
    if (!cleanEmail || !cleanName) return;
    const cid = emailToContactId(cleanEmail);
    const ref = fsMod.doc(db, 'public_directory', cid);
    if (active) {
      await fsMod.setDoc(
        ref,
        {
          name: cleanName,
          email: cleanEmail,
          updated_at: new Date().toISOString(),
        },
        { merge: true }
      );
    } else {
      await fsMod.deleteDoc(ref).catch(() => {});
    }
  }

  async function syncOptInOrders(orders) {
    for (const o of orders) {
      if (o.subscribe && !o.contact_synced && !syncedOrdersCache.has(o.id)) {
        syncedOrdersCache.add(o.id);
        try {
          const cid = emailToContactId(o.customer_email);
          await fsMod.setDoc(
            fsMod.doc(db, 'contacts', cid),
            {
              name: o.customer_name,
              email: o.customer_email.toLowerCase(),
              active: true,
              source: 'order',
              created_at: new Date().toISOString(),
            },
            { merge: true }
          );
          await mirrorToDirectory(o.customer_name, o.customer_email, true);
          await fsMod.updateDoc(fsMod.doc(db, 'orders', o.id), { contact_synced: true });
        } catch {
          syncedOrdersCache.delete(o.id);
        }
      }
    }
  }

  return {
    mode: 'firebase',
    isCampaignOpenNow,

    onAuthStateChanged(cb) {
      return authMod.onAuthStateChanged(auth, (user) => cb(user ? { email: user.email, uid: user.uid } : null));
    },

    async loginAdmin(email, password) {
      try {
        const cred = await authMod.signInWithEmailAndPassword(auth, email.trim(), password);
        return { email: cred.user.email, uid: cred.user.uid };
      } catch (err) {
        throw new Error(translateFirebaseError(err));
      }
    },

    async logoutAdmin() {
      await authMod.signOut(auth);
    },

    async ensureInitialSeed() {
      const shopRef = fsMod.doc(db, 'public_config', 'shop');
      const shopSnap = await fsMod.getDoc(shopRef);
      if (!shopSnap.exists()) {
        await fsMod.setDoc(shopRef, { ...DEFAULT_SHOP, initial_seed_done: true });
        const campSnap = await fsMod.getDocs(fsMod.collection(db, 'campaigns'));
        if (campSnap.empty) {
          const seed = buildDefaultSeedCampaign();
          const dl = U.parseDeadlineLocal(seed.deadline);
          await fsMod.addDoc(fsMod.collection(db, 'campaigns'), {
            ...seed,
            deadline_ts: fsMod.Timestamp.fromDate(dl),
          });
        }
      }
    },

    subscribePublicData(callback) {
      let currentShop = { ...DEFAULT_SHOP };
      let currentCampaigns = [];

      const emit = () => {
        const active = pickActiveCampaign(currentCampaigns);
        callback({
          shop: currentShop,
          campaign: active ? { ...active, is_open_now: isCampaignOpenNow(active) } : null,
        });
      };

      const unsubShop = fsMod.onSnapshot(fsMod.doc(db, 'public_config', 'shop'), (snap) => {
        currentShop = snap.exists() ? { ...DEFAULT_SHOP, ...snap.data() } : { ...DEFAULT_SHOP };
        emit();
      });

      const unsubCamps = fsMod.onSnapshot(fsMod.collection(db, 'campaigns'), (snap) => {
        currentCampaigns = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        emit();
      });

      return () => {
        unsubShop();
        unsubCamps();
      };
    },

    subscribePublicDirectory(callback) {
      return fsMod.onSnapshot(fsMod.collection(db, 'public_directory'), (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'fr'));
        callback(list);
      });
    },

    async getOrderByToken(token) {
      const orderSnap = await fsMod.getDoc(fsMod.doc(db, 'orders', token));
      if (!orderSnap.exists()) {
        throw new Error('Commande introuvable.');
      }
      const order = { id: orderSnap.id, edit_token: orderSnap.id, ...orderSnap.data() };
      const campSnap = await fsMod.getDoc(fsMod.doc(db, 'campaigns', order.campaign_id));
      const campaign = campSnap.exists()
        ? { id: campSnap.id, ...campSnap.data(), is_open_now: isCampaignOpenNow(campSnap.data()) }
        : null;
      return {
        order,
        campaign,
        can_edit: isCampaignOpenNow(campaign),
      };
    },

    async findOrderForCampaignEmail(campaignId, email) {
      if (!campaignId || !email) return null;
      try {
        const linkSnap = await fsMod.getDoc(
          fsMod.doc(db, 'public_order_links', orderLinkId(campaignId, email))
        );
        if (!linkSnap.exists()) return null;
        const orderId = linkSnap.data().order_id;
        if (!orderId) return null;
        return await this.getOrderByToken(orderId);
      } catch {
        return null;
      }
    },

    async createPublicOrder(payload) {
      const idemStorageKey = payload.idempotency_key
        ? `fromagerie_fb_idem_${payload.idempotency_key}`
        : null;

      if (idemStorageKey) {
        const existingId = localStorage.getItem(idemStorageKey);
        if (existingId) {
          try {
            const existingSnap = await fsMod.getDoc(fsMod.doc(db, 'orders', existingId));
            if (existingSnap.exists()) {
              const existingOrder = {
                id: existingSnap.id,
                edit_token: existingSnap.id,
                ...existingSnap.data(),
              };
              const campSnap = await fsMod.getDoc(
                fsMod.doc(db, 'campaigns', existingOrder.campaign_id)
              );
              const camp = campSnap.exists() ? { id: campSnap.id, ...campSnap.data() } : null;
              return {
                order: existingOrder,
                campaign: camp ? { ...camp, is_open_now: isCampaignOpenNow(camp) } : null,
                deduplicated: true,
              };
            }
          } catch {
            // Proceed cleanly if unreadable
          }
        }
      }

      const campSnap = await fsMod.getDoc(fsMod.doc(db, 'campaigns', payload.campaign_id));
      if (!campSnap.exists()) {
        throw new Error('Cette vente est introuvable.');
      }
      const campaign = { id: campSnap.id, ...campSnap.data() };
      if (!isCampaignOpenNow(campaign)) {
        throw new Error('Les commandes sont fermées ou la date limite est dépassée.');
      }

      const q = Number(payload.qty_quarter || 0);
      const h = Number(payload.qty_half || 0);
      const w = Number(payload.qty_whole || 0);
      const pq = Number(campaign.price_quarter);
      const ph = Number(campaign.price_half);
      const pw = Number(campaign.price_whole);
      const totalPrice = U.computeOrderTotal(q, h, w, pq, ph, pw);
      const nowIso = new Date().toISOString();
      const orderId = U.generateRandomToken(16);

      const orderDoc = {
        campaign_id: campaign.id,
        customer_name: String(payload.customer_name || '').trim(),
        customer_email: String(payload.customer_email || '').trim().toLowerCase(),
        qty_quarter: q,
        qty_half: h,
        qty_whole: w,
        unit_price_quarter: pq,
        unit_price_half: ph,
        unit_price_whole: pw,
        total_price: totalPrice,
        paid: false,
        paid_at: null,
        payment_note: '',
        delivered: false,
        delivered_at: null,
        customer_note: String(payload.customer_note || '').trim().slice(0, 500),
        subscribe: payload.subscribe !== false,
        contact_synced: false,
        version: 1,
        created_at: nowIso,
        updated_at: nowIso,
      };

      try {
        await fsMod.setDoc(fsMod.doc(db, 'orders', orderId), orderDoc);
      } catch (err) {
        throw new Error(translateFirebaseError(err));
      }

      try {
        await fsMod.setDoc(
          fsMod.doc(db, 'public_order_links', orderLinkId(campaign.id, orderDoc.customer_email)),
          { order_id: orderId, updated_at: nowIso }
        );
        await mirrorToDirectory(orderDoc.customer_name, orderDoc.customer_email, true);
      } catch {
        // Ne pas bloquer la commande si public_directory / public_order_links échoue
      }

      if (idemStorageKey) {
        localStorage.setItem(idemStorageKey, orderId);
      }

      return {
        order: { id: orderId, edit_token: orderId, ...orderDoc },
        campaign: { ...campaign, is_open_now: isCampaignOpenNow(campaign) },
        deduplicated: false,
      };
    },

    async updatePublicOrder(token, patch) {
      const orderRef = fsMod.doc(db, 'orders', token);
      try {
        const updated = await fsMod.runTransaction(db, async (tx) => {
          const snap = await tx.get(orderRef);
          if (!snap.exists()) {
            throw new Error('Commande introuvable.');
          }
          const old = snap.data();
          if (patch.version !== undefined && Number(patch.version) !== old.version) {
            const conflict = new Error(
              'Cette commande vient d’être modifiée ailleurs. Rechargez-la avant de réessayer.'
            );
            conflict.status = 409;
            conflict.order = { id: snap.id, edit_token: snap.id, ...old };
            throw conflict;
          }

          const campSnap = await tx.get(fsMod.doc(db, 'campaigns', old.campaign_id));
          if (!campSnap.exists() || !isCampaignOpenNow(campSnap.data())) {
            throw new Error('La date limite est dépassée ou la vente est fermée : modification impossible.');
          }

          const q = Number(patch.qty_quarter ?? old.qty_quarter);
          const h = Number(patch.qty_half ?? old.qty_half);
          const w = Number(patch.qty_whole ?? old.qty_whole);
          const totalPrice = U.computeOrderTotal(
            q,
            h,
            w,
            old.unit_price_quarter,
            old.unit_price_half,
            old.unit_price_whole
          );

          const nextFields = {
            customer_name: String(patch.customer_name ?? old.customer_name).trim(),
            customer_email: String(patch.customer_email ?? old.customer_email).trim().toLowerCase(),
            qty_quarter: q,
            qty_half: h,
            qty_whole: w,
            total_price: totalPrice,
            customer_note: String(patch.customer_note ?? old.customer_note ?? '').trim().slice(0, 500),
            version: old.version + 1,
            updated_at: new Date().toISOString(),
          };
          tx.update(orderRef, nextFields);
          return {
            oldEmail: old.customer_email,
            order: { id: snap.id, edit_token: snap.id, ...old, ...nextFields },
            campaign: {
              id: campSnap.id,
              ...campSnap.data(),
              is_open_now: isCampaignOpenNow(campSnap.data()),
            },
          };
        });

        try {
          if (updated.oldEmail && updated.oldEmail !== updated.order.customer_email) {
            await fsMod
              .deleteDoc(
                fsMod.doc(db, 'public_order_links', orderLinkId(updated.order.campaign_id, updated.oldEmail))
              )
              .catch(() => {});
          }
          await fsMod.setDoc(
            fsMod.doc(
              db,
              'public_order_links',
              orderLinkId(updated.order.campaign_id, updated.order.customer_email)
            ),
            { order_id: updated.order.id, updated_at: updated.order.updated_at }
          );
          await mirrorToDirectory(updated.order.customer_name, updated.order.customer_email, true);
        } catch {
          // Best-effort link sync
        }

        return { order: updated.order, campaign: updated.campaign };
      } catch (err) {
        if (err.status === 409) throw err;
        throw new Error(translateFirebaseError(err));
      }
    },

    async deletePublicOrder(token) {
      try {
        const orderRef = fsMod.doc(db, 'orders', token);
        const snap = await fsMod.getDoc(orderRef);
        const data = snap.exists() ? snap.data() : null;
        await fsMod.deleteDoc(orderRef);
        if (data && data.campaign_id && data.customer_email) {
          await fsMod
            .deleteDoc(
              fsMod.doc(db, 'public_order_links', orderLinkId(data.campaign_id, data.customer_email))
            )
            .catch(() => {});
        }
      } catch (err) {
        throw new Error(translateFirebaseError(err));
      }
    },

    subscribeCampaigns(callback) {
      return fsMod.onSnapshot(fsMod.collection(db, 'campaigns'), (snap) => {
        const list = sortCampaigns(
          snap.docs.map((d) => {
            const data = d.data();
            return { id: d.id, ...data, is_open_now: isCampaignOpenNow(data) };
          })
        );
        callback(list);
      });
    },

    subscribeOrders(campaignId, callback) {
      if (!campaignId) {
        callback([]);
        return () => {};
      }
      const q = fsMod.query(
        fsMod.collection(db, 'orders'),
        fsMod.where('campaign_id', '==', campaignId)
      );
      return fsMod.onSnapshot(q, (snap) => {
        const orders = snap.docs
          .map((d) => ({ id: d.id, edit_token: d.id, ...d.data() }))
          .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        syncOptInOrders(orders);
        callback(orders);
      });
    },

    subscribeAllOrders(callback) {
      return fsMod.onSnapshot(fsMod.collection(db, 'orders'), (snap) => {
        const orders = snap.docs
          .map((d) => ({ id: d.id, edit_token: d.id, ...d.data() }))
          .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        syncOptInOrders(orders);
        callback(orders);
      });
    },

    subscribeContacts(callback) {
      return fsMod.onSnapshot(fsMod.collection(db, 'contacts'), (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => {
            if (Boolean(b.active) !== Boolean(a.active)) return b.active ? 1 : -1;
            return String(a.name || '').localeCompare(String(b.name || ''), 'fr');
          });
        callback(list);
      });
    },

    subscribeEmailLogs(callback) {
      return fsMod.onSnapshot(fsMod.collection(db, 'email_logs'), (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => String(b.sent_at || '').localeCompare(String(a.sent_at || '')))
          .slice(0, 50);
        callback(list);
      });
    },

    subscribeShopSettings(callback) {
      return fsMod.onSnapshot(fsMod.doc(db, 'public_config', 'shop'), (snap) => {
        callback(snap.exists() ? { ...DEFAULT_SHOP, ...snap.data() } : { ...DEFAULT_SHOP });
      });
    },

    async createCampaign(data) {
      const nowIso = new Date().toISOString();
      const batch = fsMod.writeBatch(db);
      if (data.is_active) {
        const existing = await fsMod.getDocs(fsMod.collection(db, 'campaigns'));
        existing.forEach((docSnap) => {
          if (docSnap.data().is_active) {
            batch.update(docSnap.ref, { is_active: false });
          }
        });
      }
      const newRef = fsMod.doc(fsMod.collection(db, 'campaigns'));
      const dl = U.parseDeadlineLocal(data.deadline);
      batch.set(newRef, {
        title: String(data.title || '').trim(),
        delivery_date: String(data.delivery_date || '').trim(),
        delivery_info: String(data.delivery_info || '').trim(),
        deadline: String(data.deadline || '').trim(),
        deadline_ts: fsMod.Timestamp.fromDate(dl),
        price_quarter: U.round2(data.price_quarter),
        price_half: U.round2(data.price_half),
        price_whole: U.round2(data.price_whole),
        status: data.status === 'closed' ? 'closed' : 'open',
        is_active: Boolean(data.is_active),
        notes: String(data.notes || '').trim(),
        created_at: nowIso,
        updated_at: nowIso,
      });
      await batch.commit();
      return newRef.id;
    },

    async updateCampaign(id, data, recalculateOrders = false) {
      const batch = fsMod.writeBatch(db);
      const targetRef = fsMod.doc(db, 'campaigns', id);
      const targetSnap = await fsMod.getDoc(targetRef);
      if (!targetSnap.exists()) throw new Error('Campagne introuvable.');
      const existing = targetSnap.data();

      if (data.is_active) {
        const all = await fsMod.getDocs(fsMod.collection(db, 'campaigns'));
        all.forEach((d) => {
          if (d.id !== id && d.data().is_active) {
            batch.update(d.ref, { is_active: false });
          }
        });
      }

      const nextDeadline = data.deadline !== undefined ? String(data.deadline).trim() : existing.deadline;
      const pq = data.price_quarter !== undefined ? U.round2(data.price_quarter) : existing.price_quarter;
      const ph = data.price_half !== undefined ? U.round2(data.price_half) : existing.price_half;
      const pw = data.price_whole !== undefined ? U.round2(data.price_whole) : existing.price_whole;

      batch.update(targetRef, {
        title: data.title !== undefined ? String(data.title).trim() : existing.title,
        delivery_date: data.delivery_date !== undefined ? String(data.delivery_date).trim() : existing.delivery_date,
        delivery_info: data.delivery_info !== undefined ? String(data.delivery_info).trim() : existing.delivery_info,
        deadline: nextDeadline,
        deadline_ts: fsMod.Timestamp.fromDate(U.parseDeadlineLocal(nextDeadline)),
        price_quarter: pq,
        price_half: ph,
        price_whole: pw,
        status: data.status !== undefined ? (data.status === 'closed' ? 'closed' : 'open') : existing.status,
        is_active: data.is_active !== undefined ? Boolean(data.is_active) : Boolean(existing.is_active),
        notes: data.notes !== undefined ? String(data.notes).trim() : existing.notes,
        updated_at: new Date().toISOString(),
      });

      if (recalculateOrders) {
        const ordSnap = await fsMod.getDocs(
          fsMod.query(fsMod.collection(db, 'orders'), fsMod.where('campaign_id', '==', id))
        );
        const nowIso = new Date().toISOString();
        ordSnap.forEach((oDoc) => {
          const o = oDoc.data();
          const newTotal = U.computeOrderTotal(o.qty_quarter, o.qty_half, o.qty_whole, pq, ph, pw);
          batch.update(oDoc.ref, {
            unit_price_quarter: pq,
            unit_price_half: ph,
            unit_price_whole: pw,
            total_price: newTotal,
            version: (o.version || 1) + 1,
            updated_at: nowIso,
          });
        });
      }

      await batch.commit();
    },

    async deleteCampaign(id) {
      const batch = fsMod.writeBatch(db);
      const targetSnap = await fsMod.getDoc(fsMod.doc(db, 'campaigns', id));
      const wasActive = targetSnap.exists() && Boolean(targetSnap.data().is_active);
      batch.delete(fsMod.doc(db, 'campaigns', id));

      const ordSnap = await fsMod.getDocs(
        fsMod.query(fsMod.collection(db, 'orders'), fsMod.where('campaign_id', '==', id))
      );
      ordSnap.forEach((oDoc) => {
        const oData = oDoc.data();
        batch.delete(oDoc.ref);
        if (oData && oData.customer_email) {
          batch.delete(fsMod.doc(db, 'public_order_links', orderLinkId(id, oData.customer_email)));
        }
      });

      if (wasActive) {
        const allCamps = await fsMod.getDocs(fsMod.collection(db, 'campaigns'));
        const remaining = sortCampaigns(
          allCamps.docs.filter((d) => d.id !== id).map((d) => ({ id: d.id, ...d.data() }))
        );
        if (remaining[0]) {
          batch.update(fsMod.doc(db, 'campaigns', remaining[0].id), { is_active: true });
        }
      }

      await batch.commit();
    },

    async createAdminOrder(campaignId, data) {
      const campSnap = await fsMod.getDoc(fsMod.doc(db, 'campaigns', campaignId));
      if (!campSnap.exists()) throw new Error('Campagne introuvable.');
      const c = campSnap.data();
      const q = Number(data.qty_quarter || 0);
      const h = Number(data.qty_half || 0);
      const w = Number(data.qty_whole || 0);
      const pq = Number(c.price_quarter);
      const ph = Number(c.price_half);
      const pw = Number(c.price_whole);
      const nowIso = new Date().toISOString();
      const orderId = U.generateRandomToken(16);
      const cleanEmail = String(data.customer_email || '').trim().toLowerCase();
      const cleanName = String(data.customer_name || '').trim();

      await fsMod.setDoc(fsMod.doc(db, 'orders', orderId), {
        campaign_id: campaignId,
        customer_name: cleanName,
        customer_email: cleanEmail,
        qty_quarter: q,
        qty_half: h,
        qty_whole: w,
        unit_price_quarter: pq,
        unit_price_half: ph,
        unit_price_whole: pw,
        total_price: U.computeOrderTotal(q, h, w, pq, ph, pw),
        paid: Boolean(data.paid),
        paid_at: data.paid ? nowIso : null,
        payment_note: String(data.payment_note || '').trim(),
        delivered: Boolean(data.delivered),
        delivered_at: data.delivered ? nowIso : null,
        customer_note: String(data.customer_note || '').trim(),
        subscribe: true,
        contact_synced: true,
        version: 1,
        created_at: nowIso,
        updated_at: nowIso,
      });

      await fsMod.setDoc(
        fsMod.doc(db, 'public_order_links', orderLinkId(campaignId, cleanEmail)),
        { order_id: orderId, updated_at: nowIso }
      );
      await this.upsertContact({ name: cleanName, email: cleanEmail, source: 'admin' });
      return orderId;
    },

    async updateAdminOrder(id, patch) {
      const orderRef = fsMod.doc(db, 'orders', id);
      const txResult = await fsMod.runTransaction(db, async (tx) => {
        const snap = await tx.get(orderRef);
        if (!snap.exists()) throw new Error('Commande introuvable.');
        const old = snap.data();

        if (patch.version !== undefined && Number(patch.version) !== old.version) {
          const err = new Error('Conflit de modification : cette commande a été mise à jour entre-temps.');
          err.status = 409;
          throw err;
        }

        const q = patch.qty_quarter !== undefined ? Number(patch.qty_quarter) : old.qty_quarter;
        const h = patch.qty_half !== undefined ? Number(patch.qty_half) : old.qty_half;
        const w = patch.qty_whole !== undefined ? Number(patch.qty_whole) : old.qty_whole;
        if (q + h + w < 1) throw new Error('Une commande doit contenir au moins un morceau.');

        const nowIso = new Date().toISOString();
        const nextPaid = patch.paid !== undefined ? Boolean(patch.paid) : Boolean(old.paid);
        const nextDelivered =
          patch.delivered !== undefined ? Boolean(patch.delivered) : Boolean(old.delivered);
        const nextName =
          patch.customer_name !== undefined ? String(patch.customer_name).trim() : old.customer_name;
        const nextEmail =
          patch.customer_email !== undefined
            ? String(patch.customer_email).trim().toLowerCase()
            : old.customer_email;

        tx.update(orderRef, {
          customer_name: nextName,
          customer_email: nextEmail,
          qty_quarter: q,
          qty_half: h,
          qty_whole: w,
          total_price: U.computeOrderTotal(
            q,
            h,
            w,
            old.unit_price_quarter,
            old.unit_price_half,
            old.unit_price_whole
          ),
          paid: nextPaid,
          paid_at: patch.paid !== undefined ? (nextPaid ? old.paid_at || nowIso : null) : old.paid_at,
          payment_note:
            patch.payment_note !== undefined ? String(patch.payment_note).trim() : old.payment_note,
          delivered: nextDelivered,
          delivered_at:
            patch.delivered !== undefined
              ? nextDelivered
                ? old.delivered_at || nowIso
                : null
              : old.delivered_at,
          customer_note:
            patch.customer_note !== undefined ? String(patch.customer_note).trim() : old.customer_note,
          version: old.version + 1,
          updated_at: nowIso,
        });

        return {
          campaignId: old.campaign_id,
          oldEmail: old.customer_email,
          nextEmail,
          nextName,
          nowIso,
        };
      });

      if (txResult.oldEmail !== txResult.nextEmail) {
        await fsMod
          .deleteDoc(
            fsMod.doc(db, 'public_order_links', orderLinkId(txResult.campaignId, txResult.oldEmail))
          )
          .catch(() => {});
        await fsMod.setDoc(
          fsMod.doc(db, 'public_order_links', orderLinkId(txResult.campaignId, txResult.nextEmail)),
          { order_id: id, updated_at: txResult.nowIso }
        );
      }
      await mirrorToDirectory(txResult.nextName, txResult.nextEmail, true);
    },

    async deleteAdminOrder(id) {
      const orderRef = fsMod.doc(db, 'orders', id);
      const snap = await fsMod.getDoc(orderRef);
      const data = snap.exists() ? snap.data() : null;
      await fsMod.deleteDoc(orderRef);
      if (data && data.campaign_id && data.customer_email) {
        await fsMod
          .deleteDoc(
            fsMod.doc(db, 'public_order_links', orderLinkId(data.campaign_id, data.customer_email))
          )
          .catch(() => {});
      }
    },

    async upsertContact({ name, email, active = true, source = 'manual' }) {
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!U.isValidEmail(cleanEmail)) throw new Error('Adresse e-mail invalide.');
      const cid = emailToContactId(cleanEmail);
      const ref = fsMod.doc(db, 'contacts', cid);
      const snap = await fsMod.getDoc(ref);
      const cleanName = String(name || '').trim() || U.inferNameFromEmail(cleanEmail);

      await fsMod.setDoc(
        ref,
        {
          name: cleanName,
          email: cleanEmail,
          active: Boolean(active),
          source: snap.exists() ? snap.data().source || source : source,
          created_at: snap.exists() ? snap.data().created_at : new Date().toISOString(),
        },
        { merge: true }
      );
      await mirrorToDirectory(cleanName, cleanEmail, Boolean(active));
    },

    async updateContact(id, patch) {
      const ref = fsMod.doc(db, 'contacts', id);
      const snap = await fsMod.getDoc(ref);
      if (!snap.exists()) throw new Error('Contact introuvable.');
      const old = snap.data();
      const nextEmail =
        patch.email !== undefined ? String(patch.email).trim().toLowerCase() : old.email;
      const nextName = patch.name !== undefined ? String(patch.name).trim() : old.name;
      const nextActive = patch.active !== undefined ? Boolean(patch.active) : Boolean(old.active);

      if (!nextName || !U.isValidEmail(nextEmail)) {
        throw new Error('Nom ou adresse e-mail invalide.');
      }

      const nextId = emailToContactId(nextEmail);
      if (nextId !== id) {
        const batch = fsMod.writeBatch(db);
        batch.delete(ref);
        batch.delete(fsMod.doc(db, 'public_directory', id));
        batch.set(fsMod.doc(db, 'contacts', nextId), {
          ...old,
          name: nextName,
          email: nextEmail,
          active: nextActive,
        });
        await batch.commit();
      } else {
        await fsMod.updateDoc(ref, {
          name: nextName,
          email: nextEmail,
          active: nextActive,
        });
      }
      await mirrorToDirectory(nextName, nextEmail, nextActive);
    },

    async deleteContact(id) {
      const batch = fsMod.writeBatch(db);
      batch.delete(fsMod.doc(db, 'contacts', id));
      batch.delete(fsMod.doc(db, 'public_directory', id));
      await batch.commit();
    },

    async bulkImportContacts(rawText) {
      const { parsed, invalid } = U.parseBulkContactsText(rawText);
      if (parsed.length === 0) {
        throw new Error('Aucune adresse e-mail valide détectée.');
      }
      const existingSnap = await fsMod.getDocs(fsMod.collection(db, 'contacts'));
      const existingIds = new Set(existingSnap.docs.map((d) => d.id));

      let imported = 0;
      let updated = 0;
      const seen = new Set();
      const batch = fsMod.writeBatch(db);
      const nowIso = new Date().toISOString();

      for (const item of parsed) {
        if (seen.has(item.email)) continue;
        seen.add(item.email);
        const cid = emailToContactId(item.email);
        if (existingIds.has(cid)) {
          batch.update(fsMod.doc(db, 'contacts', cid), { name: item.name, active: true });
          updated += 1;
        } else {
          batch.set(fsMod.doc(db, 'contacts', cid), {
            name: item.name,
            email: item.email,
            active: true,
            source: 'import',
            created_at: nowIso,
          });
          imported += 1;
        }
        batch.set(
          fsMod.doc(db, 'public_directory', cid),
          { name: item.name, email: item.email, updated_at: nowIso },
          { merge: true }
        );
      }

      await batch.commit();
      return { imported, updated, invalid };
    },

    async logEmailSend({ campaign_id, campaign_title, subject, recipient_count, mode = 'outlook' }) {
      await fsMod.addDoc(fsMod.collection(db, 'email_logs'), {
        campaign_id: campaign_id || null,
        campaign_title: campaign_title || '',
        subject: String(subject || 'E-mail groupé'),
        recipient_count: Number(recipient_count || 0),
        mode,
        sent_at: new Date().toISOString(),
      });
    },

    async updateShopSettings(patch) {
      await fsMod.setDoc(fsMod.doc(db, 'public_config', 'shop'), patch, { merge: true });
    },

    async resetHeroPhoto() {
      await fsMod.setDoc(
        fsMod.doc(db, 'public_config', 'shop'),
        { hero_image_url: './images/default-cheese.png' },
        { merge: true }
      );
      return './images/default-cheese.png';
    },
  };
}

// ============================================================================
// LOCAL DEMO STORE (Aperçu hors ligne / avant configuration Firebase)
// ============================================================================

function createLocalDemoStore() {
  const STORAGE_KEY = 'fromagerie_demo_db_v2';
  const channel =
    typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('fromagerie_demo_sync') : null;

  const authListeners = new Set();
  const publicListeners = new Set();
  const directoryListeners = new Set();
  const campaignListeners = new Set();
  const orderListeners = new Map();
  const allOrdersListeners = new Set();
  const contactListeners = new Set();
  const emailLogListeners = new Set();
  const shopListeners = new Set();

  function buildDemoDirectory(dbObj) {
    const map = new Map();
    for (const entry of dbObj.directory || []) {
      if (entry && entry.email) {
        map.set(entry.email.toLowerCase(), { ...entry });
      }
    }
    for (const ct of dbObj.contacts || []) {
      if (ct && ct.active && ct.email && !map.has(ct.email.toLowerCase())) {
        map.set(ct.email.toLowerCase(), { id: ct.id, name: ct.name, email: ct.email });
      }
    }
    for (const o of dbObj.orders || []) {
      if (o && o.customer_email && !map.has(o.customer_email.toLowerCase())) {
        map.set(o.customer_email.toLowerCase(), {
          id: emailToContactId(o.customer_email),
          name: o.customer_name,
          email: o.customer_email.toLowerCase(),
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'fr')
    );
  }

  function loadDb() {
    let raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed.directory)) {
          parsed.directory = buildDemoDirectory(parsed);
        }
        return parsed;
      } catch {
        // Re-seed if corrupted
      }
    }
    const seedCamp = { id: 'camp-demo-1', ...buildDefaultSeedCampaign() };
    const initial = {
      shop: { ...DEFAULT_SHOP },
      campaigns: [seedCamp],
      orders: [],
      contacts: [],
      directory: [],
      email_logs: [],
      admin_user: null,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
    return initial;
  }

  function saveDb(dbObj, broadcast = true) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dbObj));
    notifyAll(dbObj);
    if (broadcast && channel) {
      channel.postMessage({ type: 'sync', ts: Date.now() });
    }
  }

  function notifyAll(dbObj = loadDb()) {
    const active = pickActiveCampaign(dbObj.campaigns);
    for (const cb of publicListeners) {
      cb({
        shop: { ...DEFAULT_SHOP, ...dbObj.shop },
        campaign: active ? { ...active, is_open_now: isCampaignOpenNow(active) } : null,
      });
    }
    const dirList = buildDemoDirectory(dbObj);
    for (const cb of directoryListeners) cb(dirList);
    const sortedCamps = sortCampaigns(dbObj.campaigns).map((c) => ({
      ...c,
      is_open_now: isCampaignOpenNow(c),
    }));
    for (const cb of campaignListeners) cb(sortedCamps);

    for (const [campId, cbSet] of orderListeners.entries()) {
      const list = dbObj.orders
        .filter((o) => o.campaign_id === campId)
        .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
      for (const cb of cbSet) cb(list);
    }

    const allSortedOrders = [...dbObj.orders].sort((a, b) =>
      String(b.created_at || '').localeCompare(String(a.created_at || ''))
    );
    for (const cb of allOrdersListeners) cb(allSortedOrders);

    const sortedContacts = [...dbObj.contacts].sort((a, b) => {
      if (Boolean(b.active) !== Boolean(a.active)) return b.active ? 1 : -1;
      return String(a.name || '').localeCompare(String(b.name || ''), 'fr');
    });
    for (const cb of contactListeners) cb(sortedContacts);

    const sortedLogs = [...dbObj.email_logs]
      .sort((a, b) => String(b.sent_at || '').localeCompare(String(a.sent_at || '')))
      .slice(0, 50);
    for (const cb of emailLogListeners) cb(sortedLogs);

    for (const cb of shopListeners) cb({ ...DEFAULT_SHOP, ...dbObj.shop });
    for (const cb of authListeners) cb(dbObj.admin_user);
  }

  if (channel) {
    channel.onmessage = () => notifyAll();
  }
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) notifyAll();
  });

  function upsertDirectoryInternal(dbObj, { name, email, active = true }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(name || '').trim();
    if (!cleanEmail || !cleanName) return;
    if (!Array.isArray(dbObj.directory)) dbObj.directory = [];
    if (!active) {
      dbObj.directory = dbObj.directory.filter((d) => d.email.toLowerCase() !== cleanEmail);
      return;
    }
    const existing = dbObj.directory.find((d) => d.email.toLowerCase() === cleanEmail);
    if (existing) {
      existing.name = cleanName;
      existing.updated_at = new Date().toISOString();
    } else {
      dbObj.directory.push({
        id: emailToContactId(cleanEmail),
        name: cleanName,
        email: cleanEmail,
        updated_at: new Date().toISOString(),
      });
    }
  }

  function upsertContactInternal(dbObj, { name, email, active = true, source = 'manual' }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(name || '').trim() || U.inferNameFromEmail(cleanEmail);
    const existing = dbObj.contacts.find((c) => c.email.toLowerCase() === cleanEmail);
    upsertDirectoryInternal(dbObj, { name: cleanName, email: cleanEmail, active });
    if (existing) {
      existing.name = cleanName;
      existing.active = Boolean(active);
      return existing;
    }
    const created = {
      id: emailToContactId(cleanEmail),
      name: cleanName,
      email: cleanEmail,
      active: Boolean(active),
      source,
      created_at: new Date().toISOString(),
    };
    dbObj.contacts.push(created);
    return created;
  }

  return {
    mode: 'demo',
    isCampaignOpenNow,

    onAuthStateChanged(cb) {
      authListeners.add(cb);
      cb(loadDb().admin_user);
      return () => authListeners.delete(cb);
    },

    async loginAdmin(email, password) {
      if (String(password || '').trim().toLowerCase() !== 'fromage2026') {
        throw new Error('Mode Démo : le mot de passe est « fromage2026 ».');
      }
      const dbObj = loadDb();
      const user = {
        email: String(email || '').trim() || 'admin@exemple.fr',
        uid: 'demo-admin',
      };
      dbObj.admin_user = user;
      saveDb(dbObj);
      for (const cb of authListeners) cb(user);
      return user;
    },

    async logoutAdmin() {
      const dbObj = loadDb();
      dbObj.admin_user = null;
      saveDb(dbObj);
      for (const cb of authListeners) cb(null);
    },

    async ensureInitialSeed() {
      loadDb();
    },

    subscribePublicData(callback) {
      publicListeners.add(callback);
      const dbObj = loadDb();
      const active = pickActiveCampaign(dbObj.campaigns);
      callback({
        shop: { ...DEFAULT_SHOP, ...dbObj.shop },
        campaign: active ? { ...active, is_open_now: isCampaignOpenNow(active) } : null,
      });
      return () => publicListeners.delete(callback);
    },

    subscribePublicDirectory(callback) {
      directoryListeners.add(callback);
      callback(buildDemoDirectory(loadDb()));
      return () => directoryListeners.delete(callback);
    },

    async getOrderByToken(token) {
      const dbObj = loadDb();
      const order = dbObj.orders.find((o) => o.id === token || o.edit_token === token);
      if (!order) throw new Error('Commande introuvable.');
      const campaign = dbObj.campaigns.find((c) => c.id === order.campaign_id) || null;
      return {
        order: { ...order },
        campaign: campaign ? { ...campaign, is_open_now: isCampaignOpenNow(campaign) } : null,
        can_edit: isCampaignOpenNow(campaign),
      };
    },

    async findOrderForCampaignEmail(campaignId, email) {
      if (!campaignId || !email) return null;
      const cleanEmail = String(email).trim().toLowerCase();
      const dbObj = loadDb();
      const matching = dbObj.orders
        .filter(
          (o) =>
            o.campaign_id === campaignId &&
            String(o.customer_email || '').trim().toLowerCase() === cleanEmail
        )
        .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
      const order = matching[0];
      if (!order) return null;
      const campaign = dbObj.campaigns.find((c) => c.id === order.campaign_id) || null;
      return {
        order: { ...order },
        campaign: campaign ? { ...campaign, is_open_now: isCampaignOpenNow(campaign) } : null,
        can_edit: isCampaignOpenNow(campaign),
      };
    },

    async createPublicOrder(payload) {
      const dbObj = loadDb();
      if (payload.idempotency_key) {
        const dup = dbObj.orders.find((o) => o.idempotency_key === payload.idempotency_key);
        if (dup) {
          const camp = dbObj.campaigns.find((c) => c.id === dup.campaign_id);
          return {
            order: { ...dup },
            campaign: camp ? { ...camp, is_open_now: isCampaignOpenNow(camp) } : null,
            deduplicated: true,
          };
        }
      }

      const campaign = dbObj.campaigns.find((c) => c.id === payload.campaign_id);
      if (!campaign) throw new Error('Vente introuvable.');
      if (!isCampaignOpenNow(campaign)) {
        throw new Error('Les commandes sont fermées ou la date limite est dépassée.');
      }

      const q = Number(payload.qty_quarter || 0);
      const h = Number(payload.qty_half || 0);
      const w = Number(payload.qty_whole || 0);
      const pq = Number(campaign.price_quarter);
      const ph = Number(campaign.price_half);
      const pw = Number(campaign.price_whole);
      const nowIso = new Date().toISOString();
      const orderId = U.generateRandomToken(16);

      const created = {
        id: orderId,
        edit_token: orderId,
        campaign_id: campaign.id,
        customer_name: String(payload.customer_name || '').trim(),
        customer_email: String(payload.customer_email || '').trim().toLowerCase(),
        qty_quarter: q,
        qty_half: h,
        qty_whole: w,
        unit_price_quarter: pq,
        unit_price_half: ph,
        unit_price_whole: pw,
        total_price: U.computeOrderTotal(q, h, w, pq, ph, pw),
        paid: false,
        paid_at: null,
        payment_note: '',
        delivered: false,
        delivered_at: null,
        customer_note: String(payload.customer_note || '').trim().slice(0, 500),
        subscribe: payload.subscribe !== false,
        contact_synced: payload.subscribe !== false,
        idempotency_key: payload.idempotency_key || null,
        version: 1,
        created_at: nowIso,
        updated_at: nowIso,
      };

      dbObj.orders.push(created);
      upsertDirectoryInternal(dbObj, {
        name: created.customer_name,
        email: created.customer_email,
        active: true,
      });
      if (created.subscribe) {
        upsertContactInternal(dbObj, {
          name: created.customer_name,
          email: created.customer_email,
          source: 'order',
        });
      }
      saveDb(dbObj);

      return {
        order: created,
        campaign: { ...campaign, is_open_now: isCampaignOpenNow(campaign) },
        deduplicated: false,
      };
    },

    async updatePublicOrder(token, patch) {
      const dbObj = loadDb();
      const idx = dbObj.orders.findIndex((o) => o.id === token || o.edit_token === token);
      if (idx === -1) throw new Error('Commande introuvable.');
      const old = dbObj.orders[idx];

      if (patch.version !== undefined && Number(patch.version) !== old.version) {
        const err = new Error('Cette commande vient d’être modifiée ailleurs.');
        err.status = 409;
        err.order = old;
        throw err;
      }

      const campaign = dbObj.campaigns.find((c) => c.id === old.campaign_id);
      if (!isCampaignOpenNow(campaign)) {
        throw new Error('La date limite est dépassée ou la vente est fermée : modification impossible.');
      }

      const q = Number(patch.qty_quarter ?? old.qty_quarter);
      const h = Number(patch.qty_half ?? old.qty_half);
      const w = Number(patch.qty_whole ?? old.qty_whole);
      const updated = {
        ...old,
        customer_name: String(patch.customer_name ?? old.customer_name).trim(),
        customer_email: String(patch.customer_email ?? old.customer_email).trim().toLowerCase(),
        qty_quarter: q,
        qty_half: h,
        qty_whole: w,
        total_price: U.computeOrderTotal(
          q,
          h,
          w,
          old.unit_price_quarter,
          old.unit_price_half,
          old.unit_price_whole
        ),
        customer_note: String(patch.customer_note ?? old.customer_note ?? '').trim().slice(0, 500),
        version: old.version + 1,
        updated_at: new Date().toISOString(),
      };
      dbObj.orders[idx] = updated;
      saveDb(dbObj);

      return {
        order: updated,
        campaign: { ...campaign, is_open_now: isCampaignOpenNow(campaign) },
      };
    },

    async deletePublicOrder(token) {
      const dbObj = loadDb();
      dbObj.orders = dbObj.orders.filter((o) => o.id !== token && o.edit_token !== token);
      saveDb(dbObj);
    },

    subscribeCampaigns(callback) {
      campaignListeners.add(callback);
      callback(
        sortCampaigns(loadDb().campaigns).map((c) => ({ ...c, is_open_now: isCampaignOpenNow(c) }))
      );
      return () => campaignListeners.delete(callback);
    },

    subscribeOrders(campaignId, callback) {
      if (!campaignId) {
        callback([]);
        return () => {};
      }
      if (!orderListeners.has(campaignId)) orderListeners.set(campaignId, new Set());
      orderListeners.get(campaignId).add(callback);
      callback(
        loadDb()
          .orders.filter((o) => o.campaign_id === campaignId)
          .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
      );
      return () => {
        const set = orderListeners.get(campaignId);
        if (set) set.delete(callback);
      };
    },

    subscribeAllOrders(callback) {
      allOrdersListeners.add(callback);
      callback(
        [...loadDb().orders].sort((a, b) =>
          String(b.created_at || '').localeCompare(String(a.created_at || ''))
        )
      );
      return () => allOrdersListeners.delete(callback);
    },

    subscribeContacts(callback) {
      contactListeners.add(callback);
      const list = [...loadDb().contacts].sort((a, b) => {
        if (Boolean(b.active) !== Boolean(a.active)) return b.active ? 1 : -1;
        return String(a.name || '').localeCompare(String(b.name || ''), 'fr');
      });
      callback(list);
      return () => contactListeners.delete(callback);
    },

    subscribeEmailLogs(callback) {
      emailLogListeners.add(callback);
      callback(
        [...loadDb().email_logs]
          .sort((a, b) => String(b.sent_at || '').localeCompare(String(a.sent_at || '')))
          .slice(0, 50)
      );
      return () => emailLogListeners.delete(callback);
    },

    subscribeShopSettings(callback) {
      shopListeners.add(callback);
      callback({ ...DEFAULT_SHOP, ...loadDb().shop });
      return () => shopListeners.delete(callback);
    },

    async createCampaign(data) {
      const dbObj = loadDb();
      if (data.is_active) {
        dbObj.campaigns.forEach((c) => {
          c.is_active = false;
        });
      }
      const nowIso = new Date().toISOString();
      const id = `camp-${U.generateRandomToken(6)}`;
      dbObj.campaigns.push({
        id,
        title: String(data.title || '').trim(),
        delivery_date: String(data.delivery_date || '').trim(),
        delivery_info: String(data.delivery_info || '').trim(),
        deadline: String(data.deadline || '').trim(),
        price_quarter: U.round2(data.price_quarter),
        price_half: U.round2(data.price_half),
        price_whole: U.round2(data.price_whole),
        status: data.status === 'closed' ? 'closed' : 'open',
        is_active: Boolean(data.is_active),
        notes: String(data.notes || '').trim(),
        created_at: nowIso,
        updated_at: nowIso,
      });
      saveDb(dbObj);
      return id;
    },

    async updateCampaign(id, data, recalculateOrders = false) {
      const dbObj = loadDb();
      const target = dbObj.campaigns.find((c) => c.id === id);
      if (!target) throw new Error('Campagne introuvable.');
      if (data.is_active) {
        dbObj.campaigns.forEach((c) => {
          if (c.id !== id) c.is_active = false;
        });
      }
      if (data.title !== undefined) target.title = String(data.title).trim();
      if (data.delivery_date !== undefined) target.delivery_date = String(data.delivery_date).trim();
      if (data.delivery_info !== undefined) target.delivery_info = String(data.delivery_info).trim();
      if (data.deadline !== undefined) target.deadline = String(data.deadline).trim();
      if (data.price_quarter !== undefined) target.price_quarter = U.round2(data.price_quarter);
      if (data.price_half !== undefined) target.price_half = U.round2(data.price_half);
      if (data.price_whole !== undefined) target.price_whole = U.round2(data.price_whole);
      if (data.status !== undefined) target.status = data.status === 'closed' ? 'closed' : 'open';
      if (data.is_active !== undefined) target.is_active = Boolean(data.is_active);
      if (data.notes !== undefined) target.notes = String(data.notes).trim();
      target.updated_at = new Date().toISOString();

      if (recalculateOrders) {
        dbObj.orders.forEach((o) => {
          if (o.campaign_id === id) {
            o.unit_price_quarter = target.price_quarter;
            o.unit_price_half = target.price_half;
            o.unit_price_whole = target.price_whole;
            o.total_price = U.computeOrderTotal(
              o.qty_quarter,
              o.qty_half,
              o.qty_whole,
              target.price_quarter,
              target.price_half,
              target.price_whole
            );
            o.version += 1;
            o.updated_at = target.updated_at;
          }
        });
      }
      saveDb(dbObj);
    },

    async deleteCampaign(id) {
      const dbObj = loadDb();
      const old = dbObj.campaigns.find((c) => c.id === id);
      dbObj.campaigns = dbObj.campaigns.filter((c) => c.id !== id);
      dbObj.orders = dbObj.orders.filter((o) => o.campaign_id !== id);
      if (old && old.is_active && dbObj.campaigns.length > 0) {
        sortCampaigns(dbObj.campaigns)[0].is_active = true;
      }
      saveDb(dbObj);
    },

    async createAdminOrder(campaignId, data) {
      const dbObj = loadDb();
      const c = dbObj.campaigns.find((camp) => camp.id === campaignId);
      if (!c) throw new Error('Campagne introuvable.');
      const q = Number(data.qty_quarter || 0);
      const h = Number(data.qty_half || 0);
      const w = Number(data.qty_whole || 0);
      const nowIso = new Date().toISOString();
      const id = U.generateRandomToken(16);
      const cleanName = String(data.customer_name || '').trim();
      const cleanEmail = String(data.customer_email || '').trim().toLowerCase();

      dbObj.orders.push({
        id,
        edit_token: id,
        campaign_id: campaignId,
        customer_name: cleanName,
        customer_email: cleanEmail,
        qty_quarter: q,
        qty_half: h,
        qty_whole: w,
        unit_price_quarter: c.price_quarter,
        unit_price_half: c.price_half,
        unit_price_whole: c.price_whole,
        total_price: U.computeOrderTotal(q, h, w, c.price_quarter, c.price_half, c.price_whole),
        paid: Boolean(data.paid),
        paid_at: data.paid ? nowIso : null,
        payment_note: String(data.payment_note || '').trim(),
        delivered: Boolean(data.delivered),
        delivered_at: data.delivered ? nowIso : null,
        customer_note: String(data.customer_note || '').trim(),
        subscribe: true,
        contact_synced: true,
        version: 1,
        created_at: nowIso,
        updated_at: nowIso,
      });
      upsertContactInternal(dbObj, { name: cleanName, email: cleanEmail, source: 'admin' });
      saveDb(dbObj);
      return id;
    },

    async updateAdminOrder(id, patch) {
      const dbObj = loadDb();
      const o = dbObj.orders.find((item) => item.id === id);
      if (!o) throw new Error('Commande introuvable.');
      if (patch.version !== undefined && Number(patch.version) !== o.version) {
        const err = new Error('Conflit de modification.');
        err.status = 409;
        throw err;
      }
      const q = patch.qty_quarter !== undefined ? Number(patch.qty_quarter) : o.qty_quarter;
      const h = patch.qty_half !== undefined ? Number(patch.qty_half) : o.qty_half;
      const w = patch.qty_whole !== undefined ? Number(patch.qty_whole) : o.qty_whole;
      if (q + h + w < 1) throw new Error('Une commande doit contenir au moins un morceau.');

      const nowIso = new Date().toISOString();
      if (patch.customer_name !== undefined) o.customer_name = String(patch.customer_name).trim();
      if (patch.customer_email !== undefined)
        o.customer_email = String(patch.customer_email).trim().toLowerCase();
      o.qty_quarter = q;
      o.qty_half = h;
      o.qty_whole = w;
      o.total_price = U.computeOrderTotal(
        q,
        h,
        w,
        o.unit_price_quarter,
        o.unit_price_half,
        o.unit_price_whole
      );
      if (patch.paid !== undefined) {
        o.paid = Boolean(patch.paid);
        o.paid_at = o.paid ? o.paid_at || nowIso : null;
      }
      if (patch.payment_note !== undefined) o.payment_note = String(patch.payment_note).trim();
      if (patch.delivered !== undefined) {
        o.delivered = Boolean(patch.delivered);
        o.delivered_at = o.delivered ? o.delivered_at || nowIso : null;
      }
      if (patch.customer_note !== undefined) o.customer_note = String(patch.customer_note).trim();
      o.version += 1;
      o.updated_at = nowIso;
      saveDb(dbObj);
    },

    async deleteAdminOrder(id) {
      const dbObj = loadDb();
      dbObj.orders = dbObj.orders.filter((o) => o.id !== id);
      saveDb(dbObj);
    },

    async upsertContact(data) {
      const dbObj = loadDb();
      upsertContactInternal(dbObj, data);
      saveDb(dbObj);
    },

    async updateContact(id, patch) {
      const dbObj = loadDb();
      const ct = dbObj.contacts.find((c) => c.id === id);
      if (!ct) throw new Error('Contact introuvable.');
      const oldEmail = ct.email;
      if (patch.name !== undefined) ct.name = String(patch.name).trim();
      if (patch.email !== undefined) ct.email = String(patch.email).trim().toLowerCase();
      if (patch.active !== undefined) ct.active = Boolean(patch.active);
      if (oldEmail && oldEmail.toLowerCase() !== ct.email.toLowerCase()) {
        upsertDirectoryInternal(dbObj, { name: ct.name, email: oldEmail, active: false });
      }
      upsertDirectoryInternal(dbObj, { name: ct.name, email: ct.email, active: ct.active });
      saveDb(dbObj);
    },

    async deleteContact(id) {
      const dbObj = loadDb();
      const ct = dbObj.contacts.find((c) => c.id === id);
      dbObj.contacts = dbObj.contacts.filter((c) => c.id !== id);
      if (ct && Array.isArray(dbObj.directory)) {
        dbObj.directory = dbObj.directory.filter(
          (d) => d.email.toLowerCase() !== ct.email.toLowerCase()
        );
      }
      saveDb(dbObj);
    },

    async bulkImportContacts(rawText) {
      const { parsed, invalid } = U.parseBulkContactsText(rawText);
      if (parsed.length === 0) throw new Error('Aucune adresse e-mail valide détectée.');
      const dbObj = loadDb();
      let imported = 0;
      let updated = 0;
      const seen = new Set();

      for (const item of parsed) {
        if (seen.has(item.email)) continue;
        seen.add(item.email);
        const existing = dbObj.contacts.find((c) => c.email.toLowerCase() === item.email);
        if (existing) {
          existing.name = item.name;
          existing.active = true;
          updated += 1;
        } else {
          upsertContactInternal(dbObj, { name: item.name, email: item.email, source: 'import' });
          imported += 1;
        }
      }
      saveDb(dbObj);
      return { imported, updated, invalid };
    },

    async logEmailSend({ campaign_id, campaign_title, subject, recipient_count, mode = 'outlook' }) {
      const dbObj = loadDb();
      dbObj.email_logs.push({
        id: `log-${U.generateRandomToken(6)}`,
        campaign_id: campaign_id || null,
        campaign_title: campaign_title || '',
        subject: String(subject || 'E-mail groupé'),
        recipient_count: Number(recipient_count || 0),
        mode,
        sent_at: new Date().toISOString(),
      });
      saveDb(dbObj);
    },

    async updateShopSettings(patch) {
      const dbObj = loadDb();
      dbObj.shop = { ...dbObj.shop, ...patch };
      saveDb(dbObj);
    },

    async resetHeroPhoto() {
      const dbObj = loadDb();
      dbObj.shop.hero_image_url = './images/default-cheese.png';
      saveDb(dbObj);
      return './images/default-cheese.png';
    },
  };
}

export async function createStore() {
  if (typeof window.isFirebaseConfigured === 'function' && window.isFirebaseConfigured()) {
    return createFirebaseStore();
  }
  return createLocalDemoStore();
}
