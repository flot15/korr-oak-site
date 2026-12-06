// Netlify Function : crée une session de paiement Stripe Checkout
// pour un panier de plusieurs articles.
//
// Variables d'environnement à définir dans Netlify (Site settings > Environment variables) :
//   STRIPE_SECRET_KEY : clé secrète Stripe (sk_test_... pour les tests, sk_live_... en production)
//   SITE_URL          : adresse du site, ex. https://korroakparis.netlify.app (sans / final)

// Catalogue côté serveur : c'est ici que sont définis les prix réels.
// Le navigateur n'envoie que l'identifiant, la couleur et la quantité.
const PRODUITS = {
  compagnon: { nom: 'Le Compagnon Enveloppe', prix: 135 },
  double: { nom: "L'Essentiel à Double Bouton", prix: 145 }
};

const COULEURS = ['Marron Havane', 'Noir Asphalte'];
const QUANTITE_MAX = 100;

const reponse = (statut, corps) => ({
  statusCode: statut,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(corps)
});

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return reponse(405, { erreur: 'Méthode non autorisée' });
  }

  let articles;
  try {
    articles = JSON.parse(event.body || '{}').articles;
  } catch (e) {
    return reponse(400, { erreur: 'Requête invalide' });
  }

  if (!Array.isArray(articles) || articles.length === 0) {
    return reponse(400, { erreur: 'Le panier est vide' });
  }

  // Validation de chaque ligne
  const lignes = [];
  for (const a of articles) {
    const produit = PRODUITS[a.id];
    const quantite = Number(a.quantite);
    if (!produit || !COULEURS.includes(a.couleur)) {
      return reponse(400, { erreur: 'Article inconnu' });
    }
    if (!Number.isInteger(quantite) || quantite < 1 || quantite > QUANTITE_MAX) {
      return reponse(400, { erreur: 'Quantité invalide' });
    }
    lignes.push({ produit, couleur: a.couleur, quantite });
  }

  const siteUrl = process.env.SITE_URL;
  const cle = process.env.STRIPE_SECRET_KEY;
  if (!siteUrl || !cle) {
    return reponse(500, { erreur: 'Configuration du paiement incomplète' });
  }

  // Stripe Checkout attend des données de formulaire (application/x-www-form-urlencoded)
  const params = new URLSearchParams();
  params.append('mode', 'payment');
  params.append('success_url', `${siteUrl}/?commande=ok`);
  params.append('cancel_url', `${siteUrl}/?commande=annulee#collection`);
  params.append('locale', 'fr');
  params.append('shipping_address_collection[allowed_countries][0]', 'FR');
  params.append('shipping_address_collection[allowed_countries][1]', 'BE');
  params.append('shipping_address_collection[allowed_countries][2]', 'DE');
  params.append('shipping_address_collection[allowed_countries][3]', 'ES');
  params.append('shipping_address_collection[allowed_countries][4]', 'IT');
  params.append('shipping_address_collection[allowed_countries][5]', 'NL');
  params.append('billing_address_collection', 'auto');

  lignes.forEach((l, i) => {
    params.append(`line_items[${i}][quantity]`, String(l.quantite));
    params.append(`line_items[${i}][price_data][currency]`, 'eur');
    params.append(`line_items[${i}][price_data][unit_amount]`, String(l.produit.prix * 100));
    params.append(`line_items[${i}][price_data][product_data][name]`, `${l.produit.nom} — ${l.couleur}`);
  });

  try {
    const r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cle}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: params.toString()
    });
    const session = await r.json();
    if (!r.ok || !session.url) {
      console.error('Stripe a refusé la session :', session.error || session);
      return reponse(502, { erreur: 'Impossible de créer le paiement' });
    }
    return reponse(200, { url: session.url });
  } catch (e) {
    console.error(e);
    return reponse(502, { erreur: 'Impossible de joindre Stripe' });
  }
};
