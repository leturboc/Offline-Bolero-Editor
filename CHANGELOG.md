# Notes de version

## 0.1.8

Suivi du matériel et préparation du jour J. Le numéro de version est affiché en haut de l'outil.

**Parc : suivi des beltpacks et NSA (nouvelle page, bouton Parc en haut, marche sans config ouverte)**
- Ajoute des .bol sauvegardés sur l'antenne (plusieurs à la fois) : chaque beltpack est reconnu par son ID matériel du .bol, le même d'un réseau à l'autre. Il garde son dernier nom, son ID, sa config et son historique.
- À compléter : **serial de l'étiquette** (il n'est pas dans le .bol), n° d'inventaire, état (OK, À vérifier, En réparation, HS, Prêté, Perdu) et note.
- **Importer un inventaire** existant (xlsx, ods, csv) : colonnes ID (.bol), Serial, N° inventaire, État, Note reconnues automatiquement. Les lignes sans ID reçoivent un champ à remplir, et se fusionnent avec le beltpack déjà connu.
- **Fiche prestation** : choisis un .bol dans la liste pour voir le matériel de cette prestation, avec les noms de ce jour-là et des cases **Départ / Retour** (gardées, et imprimables).
- Recherche, filtres, impression, export CSV, sauvegarde / restauration .json (avec fusion). Rien n'est écrit dans le .bol.

**Jour J (page Plan d'appairage)**
- **Étiquettes** : planche A4 à imprimer, une étiquette par beltpack (Name en gros, ID, Profile, réseau, serial). Formats 24, 10 ou 40 par page, depuis les beltpacks enregistrés ou le plan. « Sauter » pour reprendre une planche entamée.
- **Contrôler** : après le Save Net Config sur place, compare le plan aux beltpacks enregistrés : conformes, à corriger (nom, ID ou profil différent), pas enregistrés, hors plan, ID en double.

**Créateur de config : monitoring des partylines pour le chef ITC**
- Nouveau modèle **Congrès + chef ITC** : chaque partyline sort sur sa propre voie NSA (canaux Output « MON ALL », « MON SON »…, sur 2 NSA « MONITOR »), à brancher dans une petite console. Le beltpack CHEF ITC sert à parler (TaL ALL, Talk SON / LIGHT / VIDEO, T&L ITC, Listen PRGM).
- Dans le tableau NSA du créateur, la colonne **Sort la partyline** envoie une partyline en permanence sur un canal Output ou 4-Wire (onglet Always-On du canal, écrit à l'octet près comme l'antenne).
- Le bouton 🎧 de chaque profil permet aussi, si on le veut, une écoute permanente sur le beltpack (onglet Always-On du profil).

**Affichage**
- **Fenêtres en mode sombre**, comme le reste de l'outil (fenêtres, menus déroulants, messages).
- **Fenêtres d'édition revues** (profils surtout) : unités (dB, ms) et cases Mute / Off alignées sur la même ligne que le champ, onglets sur une seule ligne, taille de fenêtre fixe (plus de saut en changeant d'onglet), onglets en lecture seule grisés de façon cohérente (Audio modifiable sur un profil).

**Réglages (suite des tests sur antenne)**
- **Quick Menu** : la liste est lue et affichée (profils et beltpacks).
- **Correction** : l'onglet Audio des profils plaçait mal les réglages VOX quand le Quick Menu n'a pas 5 entrées. Les positions suivent maintenant la longueur du Quick Menu. Sur un firmware dont la mise en page n'est pas reconnue, l'onglet Audio reste conservé tel quel, sans rien modifier.
- **Audio Usage** : quand plusieurs touches visent la même destination, le compteur est mis à jour comme sur l'antenne (2 touches TaL vers la même partyline = 2).

## 0.1.4

Réglages décodés sur une antenne BL-ANT-1010-19G en firmware 3.4.1, fichier par fichier : l'outil refait à l'octet près ce que fait l'antenne.

**Touches : nouveaux réglages, décodés sur antenne (firmware 3.4.1)**
- Additional Settings de chaque touche : **Priority** (Standard, High, Low), **Key Group** (Off, 1 à 5) et **Action - Muted Key Pressed** (Keep Mute State, Unmute, Momentary Unmute). Ils sont modifiables, et la comparaison de fichiers les affiche.
- Nouvelles fonctions : **Monitor Select**, **Monitor Trigger** (vers un Trigger In) et **Set Trigger** (vers un Trigger Out).
- Menu Shortcut, Toggle et Volume Increase / Decrease : leur destination est affichée (Audio, Silent Mode, Main…). Ces touches sont conservées telles quelles.

**Canaux audio (NSA) : décodés sur antenne**
- Onglet General : **Enabled**, **Input Gain**, **Output Gain**, **Mute Input**, **Mute Output**, **Priority Dim**, **Noise Gate** et **VOX** (mode Off / Standard, Threshold, Hold Time, Release Time) sont modifiables.
- Les 5 onglets de fonctions (Always-On, Trigger, On-Incoming Talk, On-Notification/Beep, On-VOX) sont lus et affichés : fonction, destination, priorité, volume. Ils sont conservés tels quels, et leur modification se fait encore dans la page web.
- Avant, un canal avec une fonction (par exemple un Always-On console › enceinte) rendait toute la page Audio Channels non modifiable. C'est corrigé.
- Quand on supprime un beltpack, une partyline ou une NSA, les fonctions de canal qui le visaient sont retirées aussi, comme pour les touches.

**Profils et beltpacks : onglets de fonctions décodés**
- Always-On, Trigger (avec le trigger source), On-Incoming Talk, On-Notification/Beep et On-VOX s'affichent dans Edit Profile et Edit Beltpack. Ils sont conservés tels quels.
- Quand un profil est appliqué à un beltpack, ses onglets de fonctions et l'Audio Usage correspondant sont recopiés aussi, comme le fait l'antenne. Vérifié octet par octet sur un fichier d'antenne.
- Supprimer une partyline, un beltpack ou une NSA retire aussi les fonctions de profil qui les visaient.

**Audio des profils**
- Edit Profile › Audio : les niveaux, les limites, le Speaker Volume, le RSM, le Microphone VOX, le BT/Line Input VOX Dim et le volume Bluetooth sont modifiables. Ils sont appliqués aux beltpacks du profil, comme sur l'antenne, sauf Headset qui reste le volume actuel de chaque beltpack. Dans Edit Beltpack, ces valeurs sont affichées en lecture seule.


**Correction importante**
- Deux cas de beltpack étaient mal relus. Ce sont un beltpack dont une touche a une action « touche mutée » autre que Unmute, et un beltpack appelé directement par un autre (Talk vers un beltpack). Pour ces beltpacks, les touches affichées étaient fausses, et les modifier pouvait écrire un fichier incohérent. C'est corrigé, avec un contrôle de plausibilité de chaque touche à la lecture. Si tu as modifié dans l'outil les touches d'un tel beltpack, refais la manipulation avec cette version.

**Divers**
- Fichier enregistré : en-tête de compression zlib identique à celui des antennes (`78 01`). Purement cosmétique : les données et leur somme de contrôle ne changent pas.

## 0.1.3

#### Nouveautés

**Créateur de config (accueil ou ⚙)**
- Part d'un modèle et tout se modifie : partylines, canaux NSA (paire, type, nom), profils (nom, nom des beltpacks, nombre), chaque touche (fonction, destination, mode) et Reply.
- Modèles fournis : *Captation / conférence* (réal, top, vision, cadreurs, son, light, vidéo, plateau, IEM présentateur via NSA) et *Congrès (régie ITC)*.
- **Depuis la config ouverte** : un `.bol` existant devient un modèle (partylines, NSA, profils, touches et modes).
- **Touches communes** enregistrées avec le modèle : par exemple Key 6 = Listen PRGM sur tous les profils, y compris ceux ajoutés ensuite. Destination « son service » (la partyline qui porte le nom du profil).
- Boutons raccourcis : Key 1 = 1re partyline partout, Key 2 = son service, une partyline par profil, Key 6 = Listen de la 1re entrée NSA, Reply partout.
- Renommer une partyline ou un canal met à jour les touches qui y vont.
- Mes modèles : enregistrés dans le navigateur, exportables et importables en `.json`.
- Les problèmes (destination absente, fonction impossible vers ce canal, paire NSA en double, plus de 12 partylines) sont listés avant la création. Le plan d'appairage est rempli (un beltpack par poste).
- Crée une nouvelle config, ou s'ajoute à la config ouverte (ses beltpacks sont gardés).

**Plan d'appairage › Appliquer aux beltpacks enregistrés**
- Sur place : enregistrer tous les beltpacks à la chaîne, Save Net Config, ouvrir le fichier dans l'outil, puis un clic donne à chacun son Name, son ID, son Profile et ses touches.
- Association par n° de série noté dans le plan, même nom, même ID, sinon ordre d'enregistrement. Chaque ligne reste modifiable avant d'appliquer.
- Rappel : un beltpack ne se crée pas hors ligne. Sa clé d'appairage est donnée par l'antenne à l'enregistrement (OTA ou NFC).

**Matrice de routage**
- Après la fonction, on choisit la touche : Auto (la touche actuelle ou la 1re libre) ou Key 1 à 6, avec son contenu actuel affiché. Une touche prise est remplacée.
- Une case remplie peut être déplacée sur une autre touche.

**Tuto Audio Channels**
- Ce que peut faire une Input, une Output, un 4-Wire.
- Les 5 onglets de fonctions (Always-On, Trigger, On-Talk, On-Notification/Beep, On-Vox) : quand chacun s'active, exemples concrets (car régie dans une ligne, console vers une enceinte déportée, pédale, lampe d'appel, voyant) et pièges (boucles, souffle, seuil VOX).
- Listen et Monitor, priorités High / Standard / Low, Priority Dim, VOX.
- Une aide courte s'affiche aussi dans chaque onglet de l'édition d'un canal.

#### Correctifs
- Édition d'un canal audio : Priority Dim n'apparaît plus sur une entrée, ni VOX et Input Gain sur une sortie.

#### Fiabilité
- `test/event-preset.cjs` : les modèles fournis et 200 modèles au hasard. Chaque config se relit sans avertissement et redonne les mêmes touches.

#### Toujours en lecture seule
Les onglets de fonctions des canaux audio (Always-On, Trigger…), le VOX, l'Output Gain, l'audio et la priorité des touches des profils : conservés tels quels à l'enregistrement, pas encore modifiables (décodage en cours).

**Full Changelog**: https://github.com/leturboc/Offline-Bolero-Editor/compare/v0.1.2...v0.1.3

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
