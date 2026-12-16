# Notes de version

## Prochaine version

- **Matrice de routage** : après la fonction, on choisit la touche (Auto, ou Key 1 à 6 avec son contenu actuel affiché, remplacée si prise) ; une case remplie peut être déplacée sur une autre touche.
- **Tuto Audio Channels** : rôle de chaque onglet (General, Always-On, Trigger, On-Talk, On-Notification/Beep, On-Vox, Audio Usage), ce que peut faire une Input, une Output ou un 4-Wire, Listen vs Monitor, priorités, VOX, exemples (car régie, enceinte déportée, lampe d'appel). Aide affichée aussi dans chaque onglet de l'édition. Priority Dim, VOX et Input Gain n'apparaissent que sur les canaux concernés.
- **Créateur de config (modèles)** (accueil ou ⚙) : modèles *Captation / conférence* et *Congrès (régie ITC)*, ou un modèle tiré de la config ouverte. Tout est modifiable : partylines, canaux NSA, profils, chaque touche (fonction, destination, mode), Reply, nombre de beltpacks ; **touches communes** enregistrées dans le modèle (ex. Key 6 = Listen PRGM sur tous les profils, y compris ajoutés plus tard), destination « son service » (partyline au nom du profil) et boutons raccourcis ; renommer une partyline met à jour les touches. Modèles enregistrables dans le navigateur et exportables / importables en .json. Problèmes listés avant création. Remplit le plan d'appairage.
- **Plan d'appairage › Appliquer aux beltpacks enregistrés** : sur place, on enregistre tous les beltpacks à la chaîne, on fait Save Net Config, on ouvre le fichier dans l'outil et un clic donne à chacun son Name, son ID, son Profile et ses touches. Association par n° de série noté dans le plan, même nom, même ID, sinon ordre d'enregistrement ; chaque ligne reste modifiable. Puis Enregistrer et Upload Net Config.
- Rappel : un beltpack ne se crée pas hors ligne, sa clé d'appairage est donnée par l'antenne à l'enregistrement (OTA/NFC).

## 0.1.2

#### Nouveautés

**Import de la demande client (Tableur › Importer)**
- Lit Excel (.xlsx), LibreOffice (.ods), Google Sheets (téléchargé en .xlsx ou .ods), CSV et **PDF** (tableur exporté en PDF, même coupé sur deux pages).
- Reconnaît plusieurs mises en page :
  - utilisateurs × partylines, avec la fonction dans la case (`TaL`, `TL`, `Listen`, `Talk`, `Mon`, `X`, `TaL (auto latch)`) ; colonne `ID` reprise comme User ID ; touches dans l'ordre des colonnes ;
  - matrice « qui parle à qui » : partylines, profils, touches et NSA **déduits**, sans que personne n'entende quelqu'un qu'il ne doit pas entendre ;
  - liste `Poste | Parle avec | Écoute` ;
  - tableau à l'envers (partylines en lignes) ;
  - modèle détaillé (Partylines, NSA, Profiles, Beltpacks), avec un simple nom de partyline accepté dans `Key 1…6` / `Touche A…`.
- Les personnes qui ont les mêmes touches et un nom en commun partagent un profil (`SON1 (Mika)`, `SON1 (Paul)` → profil SON1 ×2).
- Aperçu complet avant d'appliquer : partylines, touches de chaque profil, canaux NSA, plan d'appairage, alertes (plus de 6 touches, plus de 12 partylines…).
- Panneau **Lecture du tableau** : le rôle de chaque colonne (poste, partyline, source NSA, User ID, quantité, nom, ignorer) se corrige d'un clic, et tout est recalculé.
- **Demande modifiée** : sur une config ouverte, liste de chaque changement (avant / après), avec l'option de retirer ce qui n'est plus demandé.
- **Export** de la config au format tableur détaillé, et deux modèles à envoyer aux clients (matrice simple, détaillé).

**Outils**
- Matrice de routage : profils × partylines / canaux, un clic pour choisir la fonction.
- Fiche de configuration imprimable (A4 paysage, ou PDF).
- Contrôle avant enregistrement : erreurs et points à vérifier.
- Comparaison de deux `.bol`.
- Import de partylines, profils ou NSA depuis un autre `.bol`.
- Création de profils par services (GENERAL + une partyline et un profil par service + REGIE).

**Interface**
- Barre d'outils, tableaux et fenêtres d'édition plus sobres.

#### Correctifs
- L'enregistrement plantait après un import tableur dans une config déjà ouverte.
- Réimporter un export pouvait écraser les touches réglées à la main sur un beltpack.
- Comparaison d'une demande réimportée : un profil supprimé puis un profil ajouté apparaissaient comme un renommage.
- Déduction : postes comme « LX » regroupés à tort ; sens de lecture des X faussé par des cases T / L.

#### Fiabilité
- Tests aléatoires ajoutés (`test/fuzz-core.cjs`, `test/fuzz-infer.cjs`) : des milliers de modifications enregistrées et relues sans perte, et plus d'un millier de matrices sans fuite d'écoute.

#### Toujours en lecture seule
Audio, Always-On, On-Talk et priorité de touche : conservés tels quels à l'enregistrement, pas encore modifiables (décodage en cours).

**Full Changelog**: https://github.com/leturboc/Offline-Bolero-Editor/compare/v0.1.1...v0.1.2

## 0.1.1

- Beltpacks : identifiant interne non continu (fichiers réels après suppressions), correction du plantage à l'ouverture.
- Interface reprise de la page web des antennes.

## 0.1.0

- Première version : création et modification hors ligne des fichiers .bol (Standalone), NSA-002A, tuto, plan d'appairage.
