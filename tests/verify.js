const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { startDevServer } = require('../scripts/dev-server');

const ROOT = path.resolve(__dirname, '..');

async function runTests() {
  console.log('1. Audit des chemins relatifs pour compatibilité GitHub Pages...');
  const filesToAudit = [
    'index.html',
    'admin.html',
    'js/client.js',
    'js/admin.js',
    'js/store.js',
    'js/utils.js',
  ];

  const forbiddenPatterns = [
    /(?:href|src)=["']\/(?!\/)/g,
    /['"]\/(?:css|js|images|api)\//g,
    /['"]\/admin(?:['"#?]|$)/g,
  ];

  for (const rel of filesToAudit) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const pattern of forbiddenPatterns) {
      const match = content.match(pattern);
      assert.equal(
        match,
        null,
        `Chemin absolu interdit trouvé dans ${rel} : ${match && match.join(', ')}`
      );
    }
  }

  console.log('2. Vérification des fichiers essentiels & photo...');
  assert.ok(fs.existsSync(path.join(ROOT, 'images', 'default-cheese.png')));
  assert.ok(fs.statSync(path.join(ROOT, 'images', 'default-cheese.png')).size > 100000);
  assert.ok(fs.existsSync(path.join(ROOT, 'admin', 'index.html')));

  console.log('3. Audit des règles de sécurité Firestore...');
  const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  assert.ok(rules.includes('allow list: if isAdmin();'));
  assert.ok(rules.includes('allow get: if true;'));
  assert.ok(rules.includes('match /public_directory/{entryId}'));
  assert.ok(rules.includes('isValidDirectoryEntry()'));
  assert.ok(rules.includes('match /public_order_links/{linkId}'));
  assert.ok(rules.includes('isValidOrderLink()'));
  assert.ok(rules.includes('request.time <='));
  assert.ok(rules.includes('d.paid == false'));
  assert.ok(rules.includes('d.delivered == false'));
  assert.ok(rules.includes('math.abs'));

  console.log('4. Tests unitaires des modèles et liens Outlook (js/email-templates.js)...');
  const emailMod = await import(pathToFileURL(path.join(ROOT, 'js', 'email-templates.js')).href);
  const sampleCampaign = {
    title: 'Vente de Décembre 2026',
    delivery_date: '2026-12-13',
    delivery_info: 'Remise au bureau',
    deadline: '2026-12-08T18:00',
    price_quarter: 6.5,
    price_half: 12.5,
    price_whole: 24,
    notes: 'Affinage 4 mois',
  };
  const sampleShop = {
    shop_name: 'La Bergerie des Collègues',
    client_access_password: 'Fromage',
  };
  const orderUrl = 'https://exemple.github.io/fromages/';

  for (const tpl of ['opening', 'reminder', 'delivery_ready', 'custom']) {
    const res = emailMod.generateDefaultEmail({
      template: tpl,
      campaign: sampleCampaign,
      shop: sampleShop,
      orderUrl,
    });
    assert.ok(res.subject.includes('Vente de Décembre 2026'), `Objet invalide pour ${tpl}`);
    assert.ok(res.body.includes(orderUrl), `Lien absent pour ${tpl}`);
  }

  const opening = emailMod.generateDefaultEmail({
    template: 'opening',
    campaign: sampleCampaign,
    shop: sampleShop,
    orderUrl,
  });
  assert.ok(opening.body.includes('6,50 €'));
  assert.ok(opening.body.includes('12,50 €'));
  assert.ok(opening.body.includes('24,00 €'));
  assert.ok(opening.body.includes('Fromage'));
  assert.ok(!opening.body.includes('250 g'));
  assert.ok(!opening.body.includes('500 g'));
  assert.ok(!opening.body.includes('1 kg'));
  assert.ok(opening.body.includes('Affinage 4 mois'));

  const customSaved = emailMod.generateDefaultEmail({
    template: 'opening',
    campaign: sampleCampaign,
    shop: sampleShop,
    orderUrl,
    savedTemplates: {
      opening: {
        subject: 'Personnalisé {titre}',
        body: 'Salut ! Livraison {livraison} -> {lien}',
      },
    },
  });
  assert.equal(customSaved.subject, 'Personnalisé Vente de Décembre 2026');
  assert.ok(customSaved.body.includes(orderUrl));

  const previewHtml = emailMod.renderPreviewHtml({
    subject: 'Test <script>alert(1)</script>',
    body: 'Voir ici : https://exemple.github.io/fromages/',
    shopName: 'Test Shop',
    recipients: [{ email: 'a@b.fr' }, { email: 'c@d.fr' }],
  });
  assert.ok(!previewHtml.includes('<script>alert(1)</script>'));
  assert.ok(previewHtml.includes('&lt;script&gt;'));
  assert.ok(previewHtml.includes('<a href="https://exemple.github.io/fromages/"'));
  assert.ok(previewHtml.includes('2 destinataire(s)'));

  const outlookSmall = emailMod.buildOutlookDesktopUrl({
    recipients: [{ email: 'alice@outlook.fr' }, { email: 'bob@outlook.fr' }],
    subject: 'Sujet édité',
    body: 'Corps édité',
  });
  assert.ok(outlookSmall.url.startsWith('mailto:?bcc='));
  assert.equal(outlookSmall.bccSemicolon, 'alice@outlook.fr; bob@outlook.fr');
  assert.equal(outlookSmall.exceedsLimit, false);

  const manyRecipients = Array.from({ length: 85 }, (_, i) => ({
    email: `collegue.numero.${i}@entreprise-exemple.fr`,
  }));
  const outlookLong = emailMod.buildOutlookDesktopUrl({
    recipients: manyRecipients,
    subject: 'Test long',
    body: 'Message',
  });
  assert.equal(outlookLong.exceedsLimit, true);

  const o365 = emailMod.buildOutlookWebUrl({
    provider: 'office365',
    subject: 'Test',
    body: 'Corps',
  });
  assert.ok(o365.startsWith('https://outlook.office.com/mail/deeplink/compose?'));

  const olive = emailMod.buildOutlookWebUrl({
    provider: 'live',
    subject: 'Test',
    body: 'Corps',
  });
  assert.ok(olive.startsWith('https://outlook.live.com/mail/0/deeplink/compose?'));

  console.log('5. Vérification du serveur de prévisualisation statique...');
  const server = await startDevServer(0);
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const checks = [
      ['/', 'text/html'],
      ['/admin.html', 'text/html'],
      ['/admin/', 'text/html'],
      ['/css/styles.css', 'text/css'],
      ['/images/default-cheese.png', 'image/png'],
      ['/js/firebase-config.js', 'application/javascript'],
      ['/js/utils.js', 'application/javascript'],
      ['/js/email-templates.js', 'application/javascript'],
      ['/js/store.js', 'application/javascript'],
      ['/js/client.js', 'application/javascript'],
      ['/js/admin.js', 'application/javascript'],
    ];

    for (const [route, expectedMime] of checks) {
      const res = await fetch(`${base}${route}`);
      assert.equal(res.status, 200, `Statut HTTP inattendu pour ${route}`);
      const ct = res.headers.get('content-type') || '';
      assert.ok(ct.includes(expectedMime), `Type MIME inattendu pour ${route}: ${ct}`);
    }

    const traversalStatus = await new Promise((resolve, reject) => {
      http
        .get({ hostname: '127.0.0.1', port, path: '/../../outside-secret.txt' }, (res) => {
          res.resume();
          resolve(res.statusCode);
        })
        .on('error', reject);
    });
    assert.equal(traversalStatus, 403);
  } finally {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('');
  console.log('✅ TOUTES LES VÉRIFICATIONS GITHUB PAGES + FIREBASE + OUTLOOK SONT PASSÉES !');
}

runTests().catch((err) => {
  console.error('❌ ÉCHEC :', err);
  process.exit(1);
});
