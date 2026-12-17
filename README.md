# Bolero Offline Editor

Outil **non officiel** pour créer ou modifier hors ligne les fichiers de configuration **Riedel Bolero** (`.bol`, « Net Config »), en mode **Standalone** (AES67 ou Link).

On prépare la config au bureau (Partylines, Profiles et touches, NSA-002A 4-wire/split/input/output, Triggers, plan d'appairage), puis on l'importe sur place avec **Settings ⚙ › Upload Net Config** dans la page web des antennes.

> ## 👉 Le seul fichier dont tu as besoin : [`Bolero-Offline-Editor.html`](Bolero-Offline-Editor.html)
>
> **Tout l'outil tient dans cette page HTML.** Pas d'installation, pas d'internet : tu la télécharges et tu l'ouvres dans ton navigateur (double-clic).
>
> **Pour la télécharger** : dans [Releases](https://github.com/leturboc/Offline-Bolero-Editor/releases), prends `Bolero-Offline-Editor.html` dans la dernière version. Ou ouvre [le fichier](Bolero-Offline-Editor.html) ici, puis le bouton **⬇ Download raw file** en haut à droite.
>
> Garde-la sur ton ordi (ou une clé USB) : elle marche sur place, sans réseau.
>
> Le reste du dépôt (`src/`, `test/`, `build.mjs`…) est le code source, utile seulement pour modifier l'outil.

## Utilisation

1. Télécharger **`Bolero-Offline-Editor.html`** (voir l'encadré ci-dessus).
2. L'ouvrir dans Chrome, Edge, Firefox ou Safari (récents). Aucune installation, aucun réseau nécessaire.
3. **Nouveau** (modèle vierge) ou **Ouvrir .bol** (un fichier sauvegardé avec *Save Net Config*).
4. **Enregistrer .bol** : le fichier est relu et vérifié avant d'être téléchargé.
5. Le jour J : suivre la page **Après import** (import, appairage des beltpacks par ID, association des NSA).

L'écran reprend la page web des antennes (manuel Bolero 3.1, chap. 2.3) : même menu (Antennas, IO Devices, Beltpacks, Profiles, Partylines, Audio Channels, Triggers, System Logs), roue ⚙ Settings, bouton rond **+** pour les actions, sélection des lignes et *Select All*, crayon pour éditer, fenêtres *Edit …* à onglets avec **Cancel / Apply / Apply & Close**. Les actions qui ne peuvent se faire que sur place (Registration Mode, Assign Hardware, Locate…) sont visibles mais grisées.

Le bandeau du haut (propre à l'outil) contient Nouveau / Ouvrir / Enregistrer, le **Plan d'appairage**, le **Parc**, la page **Après import** et le **Tuto**, qui explique chaque page et les termes Riedel.

Si une partie d'un fichier n'est pas reconnue (firmware plus récent par exemple), elle est signalée par un bandeau jaune, conservée telle quelle et réécrite à l'identique ; le reste reste modifiable. *⚙ › Copier le diagnostic* donne un résumé technique sans noms ni clés.

## Créateur de config (modèles)

Accueil (ou ⚙) › **Créateur de config** : on part d'un modèle et on modifie tout, puis **Créer la config**.

- **Modèles fournis** : *Captation / conférence* (réal, top, vision, cadreurs, son, light, vidéo, plateau, IEM présentateur via NSA) et *Congrès (régie ITC)* (ALL en Key 1, service en Key 2, ligne ITC en Key 5, Listen PRGM en Key 6, NSA PRGM en entrée et retour présentateur en sortie).
- **Depuis la config ouverte** : ouvre un .bol qui te sert de base (un congrès précédent, par exemple), le créateur en fait un modèle : partylines, canaux NSA, profils, touches et modes.
- **Tout se modifie** : partylines (renommer une partyline renomme aussi les touches qui y vont), canaux NSA (paire, type, nom), profils (nom, nom des beltpacks, nombre), chaque touche (fonction, destination, mode) et Reply. 
- **Touches communes** (ligne bleue) : une touche posée là vaut pour tous les profils, même ceux ajoutés ensuite, et elle est enregistrée avec le modèle (ex. Key 6 = Listen PRGM partout, Key 5 = T&L ITC partout). Destination spéciale **« son service »** : la partyline qui porte le nom du profil (SON → SON, LIGHT → LIGHT…). Boutons **raccourcis** : Key 1 = 1re partyline partout, Key 2 = son service, une partyline par profil, Key 6 = Listen de la 1re entrée NSA, Reply partout. Depuis un .bol, les touches identiques sur tous les profils deviennent des touches communes.
- **Mes modèles** : *Enregistrer le modèle* le garde dans le navigateur ; *Exporter / Importer .json* pour le garder ou le partager.
- Les problèmes (destination inexistante, fonction impossible vers ce type de canal, paire NSA en double, plus de 12 partylines…) sont listés avant la création.
- Crée une nouvelle config, ou s'ajoute à la config ouverte (ses beltpacks sont gardés). Le plan d'appairage est rempli (un beltpack par poste).
- Non repris d'un .bol : les réglages audio et menus des profils (ils partent du Default Profile), les touches vers un beltpack précis, les fonctions avancées non décodées.

## Depuis une demande client (tableur ou PDF)

**Tableur › Importer** lit Excel (.xlsx), LibreOffice (.ods), Google Sheets (téléchargé en .xlsx ou .ods), CSV et **PDF** (tableur exporté en PDF, même si le tableau est coupé sur deux pages ; un PDF scanné ou protégé par mot de passe n'est pas lisible).

Les clients n'envoient jamais la même chose, donc l'import reconnaît plusieurs mises en page :

- **Utilisateurs × partylines** (le plus courant) : une ligne par personne, une colonne par partyline, la fonction de la touche dans la case (`TaL`, `TL`, `Listen`, `Talk`, `Mon`, `X`, `TaL (auto latch)`…). Les touches suivent l'ordre des colonnes ; une colonne `ID` donne le User ID ; les personnes qui ont les mêmes touches et un nom commun (`SON1 (Mika)`, `SON1 (Paul)`) partagent un profil.
- **Matrice « qui parle à qui »** : postes en lignes et en colonnes, des X dans les cases. `LUMIERE x3` = 3 beltpacks ; une colonne `GENERAL` (ou `PL …`) = partyline imposée ; `PRGM`, `ORDRE HP`, `MATRICE (4 fils)`… = canaux NSA. L'outil **déduit** les partylines (le moins possible, sans que personne n'entende quelqu'un qu'il ne doit pas entendre), les profils et leurs touches (6 max, dépassements signalés).
- **Liste** : `Poste | Parle avec | Écoute`, noms séparés par des virgules.
- **Tableau à l'envers** (partylines en lignes, personnes en colonnes).
- **Modèle détaillé** : un onglet par partie (Partylines, NSA, Profiles, Beltpacks). Les colonnes `Key 1…6` / `Touche A…D` acceptent un simple nom de partyline ; une partyline citée mais non déclarée est créée.

L'aperçu montre tout avant d'appliquer. Le panneau **Lecture du tableau** affiche ce que l'outil a compris de chaque colonne (poste, partyline, source NSA, User ID, quantité, nom, ignorer) : on corrige d'un clic et tout est recalculé.

**Demande modifiée** : si une config est ouverte, l'aperçu liste chaque changement (avant / après) et propose de retirer ce qui n'est plus demandé.

## Ce qui est géré

| Page Riedel | Hors ligne |
|---|---|
| Antennas › Edit Network Space | Nom, DSCP, TTL |
| Partylines | Créer, renommer, Enabled, Show on Reply, supprimer (12 max) |
| Profiles | Créer, copier, supprimer, touches Key 1–6 + Reply (Talk, Talk - Always Listen, Talk & Listen, Listen, Monitor, Reply, Notification/Beep), mode Momentary/Latching/Auto |
| Beltpacks | Renommer, User ID, Change Profile, touches, Deregister. **Pas de création** : un beltpack reçoit sa clé d'appairage à l'enregistrement (OTA/NFC) |
| IO Devices | Créer une config NSA-002A, Multicast IP, mode des 6 paires (Unused / 4-Wire split / 4-Wire / Input only / Output only), Pin Mode des GPIO |
| Audio Channels | Nom, Input Gain, Priority Dim |
| Triggers | Nom, Enabled, Normal / Force On / Force Off |
| Parc | Suivi du matériel par numéro de série : les serials des beltpacks enregistrés et des NSA assignés sont lus dans les .bol sauvegardés sur l'antenne (plusieurs fichiers à la fois). Dernier nom, ID, config, historique, serial de l'étiquette (à noter une fois), n° d'inventaire, état (OK, en réparation, HS, prêté, perdu) et note. Import d'un inventaire existant (xlsx, ods, csv), fiche par prestation avec cases Départ / Retour. Gardé dans le navigateur, sauvegarde .json et export CSV. Accessible même sans config ouverte |
| Plan d'appairage | Liste Nom / User ID / Profile à imprimer ou exporter en CSV (gardée dans le navigateur). **Appliquer aux beltpacks enregistrés** : sur place, après l'enregistrement de tous les beltpacks et un Save Net Config, renomme / numérote / applique le profil à tous en un clic (association par n° de série, nom, ID ou ordre d'enregistrement). **Contrôler** : écarts entre le plan et les beltpacks enregistrés. **Étiquettes** : planche A4 à imprimer (24, 10 ou 40 par page) |

Tous les réglages non gérés (audio des beltpacks, luminosité, quick menu, VOX…) sont **conservés tels quels**.

## Limites et précautions

- Le format `.bol` n'est pas documenté par Riedel. Il a été reconstitué à partir de fichiers réels (firmware 3.1 et plus récent). Les fichiers analysés sont relus puis réécrits **octet pour octet à l'identique**.
- Toujours garder une copie du fichier d'origine, et faire *Save Net Config* sur les antennes avant d'importer : l'import remplace la config sans confirmation.
- La création de configurations NSA hors ligne et les touches vers un beltpack sont les parties les moins éprouvées : à vérifier lors du premier import.
- Mode Integrated/Artist : les touches se configurent dans Director, pas dans ce fichier.

## Développement

- `src/bol-core.js` : lecture/écriture du format (navigateur + Node).
- `src/sheet-io.js` : lecture xlsx / ods / csv, écriture xlsx, modèle détaillé.
- `src/matrix-infer.js` : déduction de la config depuis une matrice ou un tableau utilisateurs × partylines.
- `src/pdf-table.js` : lecture des tableaux d'un PDF.
- `src/app.html` : interface.
- `src/template-blank.bol` : modèle vierge (sans aucune donnée personnelle).
- `node build.mjs` : génère `Bolero-Offline-Editor.html` (fichier unique).
- Tests sur tes propres fichiers (jamais commités) :
  - `node test/roundtrip.mjs dossier/` : relecture/réécriture à l'identique.
  - `node test/consistency.mjs dossier/` : recalculs + modifications + relecture.
  - `node test/fuzz-core.cjs 1 fichiers.bol` : milliers de modifications au hasard, enregistrées et relues.
- [`docs/protocole-tests-reglages.md`](docs/protocole-tests-reglages.md) : tests à faire sur une antenne pour décoder les réglages encore en lecture seule.
- `node test/event-preset.cjs 1` : créateur de config, modèles fournis + 200 modèles au hasard ; chaque config doit se relire sans avertissement et redonner les mêmes touches.
- `node test/fuzz-infer.cjs 1` : matrices au hasard ; vérifie que personne n'entend qui il ne doit pas et que tout est couvert ou signalé.

Le format est décrit dans [FORMAT.md](FORMAT.md).
