// ============================================================================
// Configuration Firebase — À compléter avec vos identifiants (100 % gratuit)
// ============================================================================
// Comment obtenir ces valeurs en 2 minutes (plan Spark gratuit, sans CB) :
// 1. Allez sur https://console.firebase.google.com/ -> "Ajouter un projet"
// 2. Dans votre projet, cliquez sur l'icône Web "</>" -> Enregistrer l'appli
// 3. Copiez le bloc firebaseConfig ci-dessous à la place des valeurs "A_REMPLACER"
//
// Tant que ces valeurs ne sont pas renseignées, l'application démarre en
// "Mode Démo local" (données enregistrées dans votre navigateur).
// ============================================================================

window.FIREBASE_CONFIG = {
  apiKey: 'AIzaSyA_IX9D8hAlxV5KBFfdVKSWhC3B9BFuEBw',
  authDomain: 'fromages-brebis-astt.firebaseapp.com',
  projectId: 'fromages-brebis-astt',
  storageBucket: 'fromages-brebis-astt.firebasestorage.app',
  messagingSenderId: '529494946452',
  appId: '1:529494946452:web:ed9193f6a9ce8bd9fdba81',
};

window.isFirebaseConfigured = function isFirebaseConfigured() {
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg || typeof cfg !== 'object') return false;
  const apiKey = String(cfg.apiKey || '').trim();
  const projectId = String(cfg.projectId || '').trim();
  return (
    apiKey.length > 10 &&
    projectId.length > 2 &&
    apiKey !== 'A_REMPLACER' &&
    projectId !== 'A_REMPLACER' &&
    !apiKey.startsWith('VOTRE_') &&
    !projectId.startsWith('VOTRE_')
  );
};
