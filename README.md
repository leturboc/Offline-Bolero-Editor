# Bolero Offline Editor

Outil **non officiel** pour créer ou modifier hors ligne les fichiers de configuration **Riedel Bolero** (`.bol`, « Net Config »), en mode **Standalone** (AES67 ou Link).

On prépare la config au bureau (Partylines, Profiles et touches, NSA-002A 4-wire/split/input/output, Triggers, plan d'appairage), puis on l'importe sur place avec **Settings ⚙ › Upload Net Config** dans la page web des antennes.

## Utilisation

1. Télécharger **`Bolero-Offline-Editor.html`**.
2. L'ouvrir dans Chrome, Edge, Firefox ou Safari (récents). Aucune installation, aucun réseau nécessaire.
3. **Nouveau** (modèle vierge) ou **Ouvrir .bol** (un fichier sauvegardé avec *Save Net Config*).
4. **Enregistrer .bol** : le fichier est relu et vérifié avant d'être téléchargé.
5. Le jour J : suivre la page **Après import** (import, appairage des beltpacks par ID, association des NSA).

L'écran reprend la page web des antennes (manuel Bolero 3.1, chap. 2.3) : même menu (Antennas, IO Devices, Beltpacks, Profiles, Partylines, Audio Channels, Triggers, System Logs), roue ⚙ Settings, bouton rond **+** pour les actions, sélection des lignes et *Select All*, crayon pour éditer, fenêtres *Edit …* à onglets avec **Cancel / Apply / Apply & Close**. Les actions qui ne peuvent se faire que sur place (Registration Mode, Assign Hardware, Locate…) sont visibles mais grisées.

Le bandeau du haut (propre à l'outil) contient Nouveau / Ouvrir / Enregistrer, le **Plan d'appairage**, la page **Après import** et le **Tuto**, qui explique chaque page et les termes Riedel.

Si une partie d'un fichier n'est pas reconnue (firmware plus récent par exemple), elle est signalée par un bandeau jaune, conservée telle quelle et réécrite à l'identique ; le reste reste modifiable. *⚙ › Copier le diagnostic* donne un résumé technique sans noms ni clés.

## Depuis une demande client (tableur)

**Tableur › Importer** lit un fichier Excel (.xlsx), LibreOffice (.ods), Google Sheets (téléchargé en .xlsx ou .ods) ou CSV.

- **Matrice « qui parle à qui »** (le plus courant) : postes en lignes, mêmes postes en colonnes, des X dans les cases. `LUMIERE x3` = 3 beltpacks avec le même profil ; une colonne `GENERAL` (ou `PL …`) = partyline imposée ; les autres colonnes (`PRGM`, `ORDRE HP`, `MATRICE (4 fils)`…) deviennent des canaux NSA. L'outil **déduit** les partylines (le moins possible, sans que personne n'entende quelqu'un qu'il ne doit pas entendre), les profils et leurs touches (6 max, dépassements signalés), les NSA et le plan d'appairage. Une forme liste (`Poste | Parle avec | Écoute`) marche aussi.
- **Modèle détaillé** : un onglet par partie (Partylines, NSA, Profiles, Beltpacks), pour tout préciser à la main. **Exporter** sort la config à ce format.

Tout est montré avant d'appliquer ; un import crée ou met à jour, il ne supprime rien.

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
| Plan d'appairage | Liste Nom / User ID / Profile à imprimer ou exporter en CSV (gardée dans le navigateur) |

Tous les réglages non gérés (audio des beltpacks, luminosité, quick menu, VOX…) sont **conservés tels quels**.

## Limites et précautions

- Le format `.bol` n'est pas documenté par Riedel. Il a été reconstitué à partir de fichiers réels (firmware 3.1 et plus récent). Les fichiers analysés sont relus puis réécrits **octet pour octet à l'identique**.
- Toujours garder une copie du fichier d'origine, et faire *Save Net Config* sur les antennes avant d'importer : l'import remplace la config sans confirmation.
- La création de configurations NSA hors ligne et les touches vers un beltpack sont les parties les moins éprouvées : à vérifier lors du premier import.
- Mode Integrated/Artist : les touches se configurent dans Director, pas dans ce fichier.

## Développement

- `src/bol-core.js` : lecture/écriture du format (navigateur + Node).
- `src/app.html` : interface.
- `src/template-blank.bol` : modèle vierge (sans aucune donnée personnelle).
- `node build.mjs` : génère `Bolero-Offline-Editor.html` (fichier unique).
- Tests sur tes propres fichiers (jamais commités) :
  - `node test/roundtrip.mjs dossier/` : relecture/réécriture à l'identique.
  - `node test/consistency.mjs dossier/` : recalculs + modifications + relecture.

Le format est décrit dans [FORMAT.md](FORMAT.md).
