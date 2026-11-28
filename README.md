# 🧀 La Bergerie des Collègues — Commandes de Fromages de Brebis (100 % Gratuit en Ligne)

Application web moderne, **100 % gratuite (sans carte bancaire)** et multi-utilisateurs, hébergée sur **GitHub Pages** avec base temps réel **Firebase (Firestore + Auth)** et envoi d'e-mails via votre **adresse Outlook**.

---

## 🌟 Fonctionnalités principales

- **Page client (`index.html`)** — accessible 24h/24 sur PC ou mobile avec mot de passe partagé (par défaut `Fromage`, modifiable dans les paramètres) :
  - Texte de présentation personnalisable et photo du fromage (optimisée automatiquement sans besoin de Firebase Storage).
  - Date de livraison, date butoir avec **compte à rebours en direct** et tarifs affichés.
  - **Sélecteur 3 colonnes** (`1/4`, `1/2`, `1 fromage entier`) permettant toute combinaison.
  - Sélection rapide de son nom dans la liste pour les collègues ayant déjà commandé (remplissage automatique du nom et de l'e-mail).
  - Vue clôturée épurée affichant uniquement « Commandes clôturées » et la date de livraison.
- **Espace Pilotage (`admin.html`)** — protégé par Firebase Authentication :
  - Suivi en temps réel des commandes, boutons rapides **Payé / Non payé** et **Livré / À livrer**, modification de n'importe quelle commande et modification rapide de la date de livraison.
  - Calcul automatique des quantités (`1/4`, `1/2`, `1 entier`) + **Bon de commande producteur** prêt à copier.
  - Gestion de l'ouverture/fermeture sur chaque campagne dans **Campagnes Mensuelles**.
  - **Éditeur d'e-mails Outlook intégré** : modifiez librement l'objet et le texte avant d'ouvrir **Outlook (CCI)**, **Outlook Web (Office 365)** ou **Outlook.com** avec vos collègues en copie cachée.

---

## 🚀 Mise en ligne gratuite en 5 minutes (sans carte bancaire)

### Étape 1 — Créer le projet Firebase (plan Spark gratuit)
1. Rendez-vous sur [console.firebase.google.com](https://console.firebase.google.com/) et cliquez sur **Ajouter un projet** (ex : `fromages-collegues`).
2. Désactivez Google Analytics si vous le souhaitez puis validez.
3. Dans l'accueil du projet, cliquez sur l'icône Web **`</>`**, donnez un surnom à l'application (pas besoin de cocher Firebase Hosting) puis copiez l'objet `firebaseConfig`.
4. Ouvrez [`js/firebase-config.js`](js/firebase-config.js) et remplacez les valeurs `A_REMPLACER` par votre `firebaseConfig`.

### Étape 2 — Activer la base Cloud Firestore et les règles de sécurité
1. Dans le menu gauche de Firebase, ouvrez **Créer → Firestore Database → Créer une base de données**.
2. Choisissez un emplacement proche (ex : `eur3 (europe-west)`), démarrez en **mode production**.
3. Allez dans l'onglet **Règles**, supprimez le contenu existant, copiez-collez tout le contenu du fichier [`firestore.rules`](firestore.rules) puis cliquez sur **Publier**.
   *(Astuce : dans `firestore.rules`, vous pouvez décommenter la ligne avec votre adresse `@outlook.fr` pour verrouiller l'admin sur votre unique compte).*

### Étape 3 — Créer votre accès administrateur (Authentication)
1. Dans le menu gauche de Firebase, ouvrez **Créer → Authentication → Commencer**.
2. Activez le fournisseur **Adresse e-mail / Mot de passe**.
3. Allez dans l'onglet **Utilisateurs → Ajouter un utilisateur**, puis saisissez votre adresse e-mail Outlook et le mot de passe de votre choix pour vous connecter à l'Espace Pilotage.

### Étape 4 — Publier gratuitement sur GitHub Pages
1. Créez un dépôt sur GitHub et poussez tous les fichiers de ce dossier (branche `main`).
2. Sur GitHub, ouvrez **Settings → Pages**.
3. Dans *Build and deployment*, sélectionnez **Deploy from a branch**, choisissez **`main`** et **`/ (root)`**, puis cliquez sur **Save**.
4. Après 1 à 2 minutes, votre site est en ligne à l'adresse `https://VOTRE-PSEUDO.github.io/NOM-DU-DEPOT/` !
   - Page collègues : `https://VOTRE-PSEUDO.github.io/NOM-DU-DEPOT/`
   - Espace pilotage : `https://VOTRE-PSEUDO.github.io/NOM-DU-DEPOT/admin.html`

> **Première connexion :** connectez-vous une fois sur `admin.html` avec votre compte Firebase : la boutique et la première vente mensuelle sont créées automatiquement !

---

## 📧 Envoi des e-mails via votre adresse Outlook

Dans **Espace Pilotage → E-mails Outlook & Liste de diffusion** :
1. Choisissez un modèle de départ (*Nouvelle ouverture*, *Relance*, *Livraison arrivée*, *Message libre*).
2. **Modifiez librement l'objet et le texte** dans les champs dédiés (vous pouvez même cliquer sur *Mémoriser ce texte* pour le réutiliser le mois suivant).
3. Choisissez les destinataires ciblés (*Tous*, *Pas encore commandé*, etc.).
4. Cliquez sur :
   - **Ouvrir dans Outlook (CCI)** si vous utilisez Outlook sur votre PC ;
   - ou **Outlook Web (Pro / 365)** / **Outlook.com** : le texte et l'objet sont pré-remplis et les adresses CCI sont copiées automatiquement dans votre presse-papiers (il ne reste qu'à faire `Ctrl+V` dans le champ *Cci*).

---

## 🧪 Tester en local avant de publier

Tant que `js/firebase-config.js` contient `A_REMPLACER`, l'application fonctionne automatiquement en **Mode Démo local** (stockage dans le navigateur, mot de passe démo : `fromage2026`).

- Double-cliquez sur **`Apercu-Local.bat`** (ou lancez `npm start`) pour prévisualiser sur `http://localhost:3000`.
- Lancez `npm test` pour exécuter les vérifications automatiques (audit des chemins relatifs GitHub Pages, modèles Outlook, règles Firestore, serveur statique).
