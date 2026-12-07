# Ton Media Kit

> Plateforme qui vend et livre l'outil de media kit créé par **Lys Sama** (Mélyssa K. COSSOU), prolongement de sa série de vidéos **« Du Lab à la Collab »**.

## Le but

Une marque écrit à une créatrice débutante, elle est intéressée, et elle demande : « tu peux nous envoyer ton media kit et tes tarifs ? ».
Trois jours passent, le document n'existe toujours pas, et la marque part avec quelqu'un d'autre. Ce n'est pas un problème de talent, c'est un problème de document.

Ton Media Kit règle ça : en une dizaine de minutes, la créatrice construit un media kit A4 professionnel sans partir d'une page blanche.
Elle choisit dans des listes, l'outil rédige les phrases (positionnement, comparaisons de chiffres, arguments) et met tout en page.
Elle repart avec un PDF prêt à envoyer, liens cliquables inclus, tarifs en FCFA.

## Le parcours

1. **Le site** (`/`) raconte l'histoire en chapitres : la marque qui écrit, les trois jours qui passent, le vrai problème, ce qu'une marque lit dans un media kit, la méthode, le style, le prix.
2. **La commande** (`/commencer`) recueille le prénom et l’adresse email. Le client choisit son moyen de paiement sur la page hébergée par FedaPay Sandbox. Le montant est fixé par le serveur en FCFA, 3 500 au lancement et 5 000 ensuite.
3. **La vérification** (`/paiement`) interroge FedaPay côté serveur. Le serveur vérifie l’identifiant, la référence de commande, le montant exact, la devise et le statut. Un webhook signé permet de traiter un paiement même si le navigateur est fermé.
4. **L'accès** : un email avec un lien personnel (lien magique) est envoyé. Il permet de revenir sur n'importe quel appareil. `/acces` renvoie ce lien si on l'a perdu.
5. **Le studio** (`/studio`) : l'outil de Lys Sama, repris fidèlement. Le brouillon est enregistré sur l'appareil **et** dans le compte.
6. **La fin** : « Recevoir par email » génère le PDF et l'envoie en pièce jointe (SMTP). Téléchargement PDF et JPG toujours possibles.

## Ce qui a changé par rapport à l'outil d'origine

- L'activation par clé (Supabase, désactivée et contournable) est remplacée par un vrai compte : paiement vérifié côté serveur, accès par cookie et lien magique. Le studio n'est servi qu'aux personnes qui ont payé.
- Le mode auteur (`#auteur`, Ctrl+Alt+E) est retiré : les textes se modifient dans le code (`server/studio/studio.html`, objet `TEXTES`).
- Le travail suit la personne d'un appareil à l'autre (brouillon enregistré dans le compte).
- Le PDF part par email, en plus du téléchargement.
- Les bibliothèques d'export et les images sont servies par le site (plus d'images en base64 dans la page, plus de CDN pour l'export).

Le reste (les 4 écrans, les listes, l'aperçu A4, les 5 dispositions, les styles, les versions sauvegardées) est inchangé.

## Technique

- **Nuxt 4** (Vue 3), **Tailwind CSS 4**, **GSAP** (ScrollTrigger) pour les animations, icônes **Lucide**.
- Polices hébergées par le site (Playfair Display, Inter, et celles proposées dans le studio).
- Couleurs reprises à l'identique de l'outil : bordeaux `#6D071A`, bordeaux profond `#2E0209`, rose `#F7EBEE`, orange `#E8631A` et bleu canard `#305861` du logo, etc. (`app/assets/css/main.css`).
- Animations désactivées automatiquement si l'appareil demande moins d'animations.
- Stockage : fichiers locaux (`.data/`) en développement, **Upstash Redis** en production.

```
app/
  pages/            index (récit), commencer (commande), paiement (retour FedaPay Sandbox), acces (retrouver son lien)
  components/       sections du récit (landing/) et réplique du media kit (kit/KitMini.vue)
server/
  api/orders/       création de commande, confirmation du paiement
  api/fedapay/       webhook FedaPay Sandbox (signature HMAC et horodatage vérifiés)
  api/access/       renvoi du lien d'accès
  api/studio/       brouillon, envoi du PDF par email
  routes/           /studio (servi seulement avec accès), /acces/:token (lien magique)
  studio/           l'outil de Lys Sama adapté à la plateforme
  utils/            stockage, session, FedaPay Sandbox, emails
```

## Tester FedaPay Sandbox

Cette branche est réservée aux essais. Elle utilise uniquement `https://sandbox-api.fedapay.com/v1`. Le lien de paiement est généré côté serveur. Le formulaire ne collecte ni coordonnées bancaires ni code de validation. Utiliser uniquement des données de test.

### Lancer le site

Avec Node.js 22.12 ou plus récent, installer les dépendances et créer le fichier local de configuration s’il n’existe pas encore.

```bash
npm ci
test -f .env || cp .env.example .env
```

Dans le tableau de bord FedaPay en mode sandbox, ouvrir la rubrique des clés API. Copier uniquement la clé secrète de test dans le fichier local `.env` ou dans les variables privées du déploiement de test. Aucune clé publique n’est nécessaire avec cette redirection. Ne jamais publier de secret dans Git, un ticket ou une capture d’écran.

| Variable | Valeur attendue |
| --- | --- |
| `NUXT_FEDAPAY_SECRET_KEY` | Clé API secrète de la sandbox. Une clé live est refusée. |
| `NUXT_PUBLIC_SITE_URL` | Adresse exacte utilisée par le navigateur, par exemple `http://localhost:3000` en local ou l’origine HTTPS publique de la prévisualisation. |
| `NUXT_FEDAPAY_WEBHOOK_SECRET` | Secret de signature propre au webhook sandbox, distinct de la clé API. |
| `NUXT_PUBLIC_PRICE_FCFA` | Prix normal en francs CFA entiers, 5 000 par défaut. |
| `NUXT_PUBLIC_PROMO_PRICE_FCFA` | Prix de lancement, 3 500 par défaut. |
| `NUXT_PUBLIC_PROMO_UNTIL` | Fin de la promotion, par défaut le 1er janvier 2027 à 00 h 00 à Cotonou. |

Lancer `npm run dev` après avoir enregistré les variables. Redémarrer le serveur après toute modification. En local, garder le même domaine et le même port pendant la commande et au retour de FedaPay. Pour tester à travers un tunnel HTTPS, utiliser également son adresse pour ouvrir le formulaire.

### Configurer le webhook

1. Ouvrir les webhooks du même compte sandbox et créer un point de terminaison HTTPS public qui accepte les requêtes POST de FedaPay sans page de connexion intermédiaire. Par exemple, `https://ton-domaine-de-test/api/fedapay/webhook`. FedaPay ne peut pas joindre directement localhost.
2. Sélectionner `transaction.approved` et `transaction.transferred`. Conserver la vérification TLS.
3. Copier le secret du point de terminaison dans `NUXT_FEDAPAY_WEBHOOK_SECRET`, puis redémarrer ou redéployer la prévisualisation. Le serveur vérifie la signature `X-FEDAPAY-SIGNATURE` et l’horodatage sur le corps brut avant de relire la transaction.
4. Pour une prévisualisation sur Vercel, configurer Upstash avec `UPSTASH_REDIS_REST_URL` et `UPSTASH_REDIS_REST_TOKEN`, ou `KV_REST_API_URL` et `KV_REST_API_TOKEN`. Le système de fichiers local convient aux essais sur une seule instance. Les données de test utilisent `.data/fedapay-sandbox/` ou le préfixe Redis `tmk:fedapay:sandbox`. Les accès historiques restent dans leur espace d’origine.
5. En développement, sans SMTP, les emails sont déposés dans `.data/outbox/`. Sur une prévisualisation hébergée, configurer les variables SMTP de `.env.example` avec une boîte de test. La sandbox de paiement ne bloque pas l’envoi de vrais emails.

### Vérifier le parcours

- Ouvrir `/commencer`, saisir une adresse de test, puis vérifier le montant sur la page FedaPay. Effectuer une simulation approuvée. Le navigateur de départ doit ouvrir `/studio` et un seul email d’accès doit être généré.
- Refaire un essai en annulant sur FedaPay. Le studio doit rester fermé dans cette nouvelle session.
- Refaire un essai validé puis fermer la page avant le retour. Vérifier le webhook dans le tableau de bord, puis ouvrir le lien reçu par email. Le retour seul nécessite le cookie du navigateur initial, valable une heure. Le statut fourni dans l’URL ne donne jamais accès au studio.
- Lancer `npm test` pour compiler et exécuter les tests d’intégration hors ligne avec une API simulée dans un processus isolé. Ils ne nécessitent aucune clé personnelle. Le bouton de paiement de l’application, lui, appelle la sandbox.

Documentation officielle de FedaPay · [Collectes](https://docs.fedapay.com/fr/integration-api/collects-management) · [Webhooks](https://docs.fedapay.com/fr/integration-api/webhooks) · [Gestion des clés](https://docs.fedapay.com/fr/integration-api/api-manage).

## Pistes

- Réécrire le studio en composants Vue (il reste aujourd'hui une page autonome, fidèle à l'original).
- PDF vectoriel (texte sélectionnable, fichier plus léger) au lieu d'images.
- Stocker les photos du brouillon à part (Vercel Blob) si les brouillons deviennent lourds.
- Petit tableau de bord pour Lys : ventes, renvoi d'un lien, remboursement.
