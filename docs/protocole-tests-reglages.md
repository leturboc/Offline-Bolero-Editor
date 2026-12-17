# Protocole de tests sur antenne : décoder les réglages encore en lecture seule

But : rendre modifiables dans l'outil les réglages qui sont aujourd'hui « conservés » (audio des profils, priorités et groupes de touches, Always-On, VOX, gains…), et vérifier qu'une antenne accepte bien les fichiers de l'outil.

Le principe : **un seul changement entre deux Save Net Config**. Je compare les deux fichiers octet par octet : ce qui a bougé, c'est le réglage.

## Avant de commencer

- [ ] Une antenne avec licence Standalone, sur un réseau de test (pas celui d'une presta en cours).
- [ ] Note la **version du firmware** de l'antenne (⚙ Settings › Firmware Manager).
- [ ] **Save Net Config** de l'état actuel, pour pouvoir tout remettre à la fin.
- [ ] Prépare la base :
  - 2 partylines : `PL A`, `PL B` ;
  - 1 profil `TEST` avec Key 1 = Talk - Always Listen › PL A, le reste vide ;
  - 1 configuration NSA `NSA TEST` (IO Devices › + › Create IO Device Configuration) : paire 1 en **Input only** `IN TEST`, paire 2 en **Output only** `OUT TEST`, paire 3 en **4-Wire** `4W TEST`. Le boîtier n'a pas besoin d'être branché.
  - Si possible, 1 ou 2 beltpacks enregistrés (seulement pour les tests de la partie A).
- [ ] **Save Net Config** → renomme le fichier `00_base.bol`.

## Les règles

1. **Un seul réglage changé** entre deux sauvegardes. Rien d'autre : pas de renommage, pas de beltpack allumé ou éteint entre-temps si possible.
2. **On enchaîne** : chaque fichier sert de base au suivant (pas besoin de revenir en arrière).
3. **Valeurs bien visibles** : pas la valeur par défaut, et un nombre facile à retrouver (ex. +7 dB plutôt que +1 dB).
4. **Nom du fichier = numéro + ce que tu as changé + la valeur**, par exemple `B01_key1_prio_high.bol`. Si tu ne peux pas renommer, note la correspondance sur papier.
5. Quand un réglage a plusieurs choix (High / Low, Off / Standard…), fais **un fichier par choix**.

Envoie-moi tous les fichiers ensemble, avec la version du firmware. Les fichiers restent chez moi (jamais mis sur GitHub).

---

## Où on en est (antenne BL-ANT-1010-19G, firmware 3.4.1-15)

- **A** : en partie fait. L'antenne accepte un fichier de l'outil (partylines, profils et touches conservés tels quels). L'enregistrement des beltpacks et l'auto-assignation des User ID sont compris. Reste : renvoyer le Save après Upload d'un fichier de l'outil qui renomme des beltpacks, et le test A05 (Upload d'un fichier sans beltpack).
- **B** : décodé et modifiable dans l'outil (Priority, Key Group, Action - Muted Key Pressed). L'outil reproduit l'antenne à l'octet près.
- **C** : décodé. Monitor Select, Monitor Trigger, Set Trigger et Talk / Listen vers un beltpack sont modifiables. Menu Shortcut, Toggle et Volume Increase / Decrease sont lus et conservés, mais pas encore modifiables. Reste à faire, voir **C bis** ci-dessous.

### C bis. Pour rendre Menu Shortcut, Toggle et Volume modifiables

| ✓ | Fichier | Key 2 = |
|---|---|---|
| ☐ | `Cb01_menu_<nom>.bol`… | Menu Shortcut, un fichier par menu proposé (note le nom de chacun) |
| ☐ | `Cb10_toggle_<nom>.bol`… | Toggle, un fichier par réglage proposé |
| ☐ | `Cb20_volplus_key1.bol` | Volume Increase avec **Key 1 seul** à ON (Main OFF) |
| ☐ | `Cb21_volplus_reply.bol` | Volume Increase avec **Reply Key seul** à ON |
| ☐ | `Cb22_volplus_bt_line_side.bol` | Volume Increase avec **Bluetooth + Line Input + Sidetone** à ON |
| ☐ | `Cb23_volplus_tout.bol` | Volume Increase avec **tout** à ON |

- **D** : décodé. Enabled, gains, mutes, Priority Dim et VOX sont modifiables. Les onglets de fonctions sont lus et affichés. Il manque encore le Noise Gate, et la correspondance entre les bits de l'Audio Usage et chaque onglet (pour pouvoir ajouter une fonction depuis l'outil).

- **E** : décodé. Les onglets de fonctions des profils sont lus, affichés et recopiés sur les beltpacks, comme sur l'antenne. Leur ajout depuis l'outil viendra avec les D bis (même format).

- **F** : décodé. L'onglet Audio des profils est modifiable (niveaux, limites, RSM, VOX, Bluetooth) et recopié sur les beltpacks.
- **G** : en partie fait (un seul fichier, tous les changements sur le BP 20). La liste du **Quick Menu** est lue et affichée. Elle a une longueur variable et décale les réglages VOX qui la suivent : l'outil en tient compte maintenant. Les octets des Rotaries et External Keys sont repérés, mais il faut savoir ce que tu as choisi pour chacun (voir **G bis**).

### G bis. Pour décoder les Rotaries et External Keys

Dans le fichier G, sur le BP 20, 4 octets ont changé (avant → après) : `80 → 01`, `80 → 40`, `00 → 01`, `02 → 03`. Pour les relier aux réglages, il me faut ce que tu as mis dans Rotary 1, Rotary 2, External Key 1 (Mode et touche), et les 2 entrées du Quick Menu dans l'ordre. Une capture des onglets Rotaries et Quick Menu du BP 20 suffit.

### D bis. Pour pouvoir ajouter des fonctions de canal depuis l'outil

| ✓ | Fichier | Sur IN 1 (PRGM) ou OUT 2 (TO PRESENTATEUR) |
|---|---|---|
| ☐ | `Db01_noisegate_on.bol` | PRGM › General › Noise Gate = ON, rien d'autre |
| ☐ | `Db02_trigger_talk.bol` | PRGM › onglet **Trigger** › Talk › TO PRESENTATEUR (seul) |
| ☐ | `Db03_ontalk_listen.bol` | TO PRESENTATEUR › **On-Incoming Talk** › Listen › une partyline (seul) |
| ☐ | `Db04_ao_volume.bol` | Reprendre l'Always-On Listen LIGHT 2, volume réglé à **-9 dB** |
| ☐ | `Db05_ao_2fonctions.bol` | Deux fonctions dans le même Always-On (Listen LIGHT 2 + Listen une partyline) |

Note aussi le **nom de la fonction n°7** : elle est dans la liste Function, entre Monitor Select et Notification / Beep.

## Priorité 1 : le plus utile

### A. Acceptation des fichiers de l'outil

| ✓ | Fichier | Action |
|---|---|---|
| ☐ | `A01_avant_upload.bol` | Save Net Config du réseau de test, tel quel |
| ☐ | `A02_apres_upload_outil.bol` | Upload Net Config d'un fichier fait par l'outil (ex. Vaujany), vérifier dans la page web que tout est là (partylines, profils, touches, NSA), puis Save Net Config |
| ☐ | `A03_reupload_identique.bol` | Upload Net Config de `A02` tel quel, puis Save Net Config (l'antenne change-t-elle quelque chose toute seule ?) |
| ☐ | `A04_bp_avant.bol` | Réseau avec 1 ou 2 beltpacks enregistrés : Save Net Config |
| ☐ | `A05_bp_apres_upload_sans_bp.bol` | Upload d'un fichier **sans beltpack** (fait par l'outil), puis Save Net Config. **Les beltpacks sont-ils encore appairés ?** Note si un beltpack affiche une erreur ou doit être réenregistré |

Note à côté : est-ce que l'Upload a affiché un message, a redémarré les antennes, combien de temps ça a pris.

### B. Touches du profil TEST (Key 1, Additional Settings)

| ✓ | Fichier | Changement |
|---|---|---|
| ☐ | `B01_key1_prio_high.bol` | Key 1 › Priority = **High** |
| ☐ | `B02_key1_prio_low.bol` | Key 1 › Priority = **Low** |
| ☐ | `B03_key1_prio_standard.bol` | Key 1 › Priority = **Standard** (retour) |
| ☐ | `B04_key1_group1.bol` | Key 1 › Key Group = **1** |
| ☐ | `B05_key1_group4.bol` | Key 1 › Key Group = **4** |
| ☐ | `B06_key1_mute_unmute.bol` | Key 1 › Action - Muted Key Pressed = **Unmute** |
| ☐ | `B07_key1_mute_momentary.bol` | Key 1 › Action - Muted Key Pressed = **Momentary Unmute** |

### C. Fonctions de touche pas encore gérées (profil TEST, Key 2)

Pour chacune, note le **nom exact** de la fonction dans la liste et ce qu'elle demande (destination, options).

| ✓ | Fichier | Key 2 = |
|---|---|---|
| ☐ | `C01_key2_monitor_select.bol` | Monitor Select (avec une destination) |
| ☐ | `C02_key2_fonction7.bol` | la fonction placée **entre Monitor Select et Notification / Beep** dans la liste (note son nom) |
| ☐ | `C03_key2_menu_shortcut.bol` | Menu Shortcut (note le menu choisi) |
| ☐ | `C04_key2_toggle.bol` | Toggle |
| ☐ | `C05_key2_monitor_trigger.bol` | Monitor Trigger |
| ☐ | `C06_key2_set_trigger.bol` | Set Trigger (sur une sortie de NSA TEST) |
| ☐ | `C07_key2_volume_plus.bol` | Volume Increase |
| ☐ | `C08_key2_volume_moins.bol` | Volume Decrease |
| ☐ | `C09_key2_talk_2dest.bol` | Talk avec **deux destinations** (PL A + PL B), si la page web le permet |

### D. Canaux audio (Audio Channels › Edit)

| ✓ | Fichier | Canal | Changement |
|---|---|---|---|
| ☐ | `D01_in_vox_standard.bol` | IN TEST | VOX Mode = **Standard** |
| ☐ | `D02_in_vox_threshold.bol` | IN TEST | Threshold = une valeur nette (note-la) |
| ☐ | `D03_in_vox_hold.bol` | IN TEST | Hold Time = une valeur nette |
| ☐ | `D04_in_vox_release.bol` | IN TEST | Release Time = une valeur nette |
| ☐ | `D05_in_mute.bol` | IN TEST | Mute Input = **On** |
| ☐ | `D06_out_gain.bol` | OUT TEST | Output Gain = **+5 dB** |
| ☐ | `D07_out_mute.bol` | OUT TEST | Mute Output = **On** |
| ☐ | `D08_out_disabled.bol` | OUT TEST | Enabled = **Off** |
| ☐ | `D09_in_alwayson_talk_out.bol` | IN TEST | Always-On › **Talk** › OUT TEST |
| ☐ | `D10_in_alwayson_prio_high.bol` | IN TEST | la même fonction en Priority **High** |
| ☐ | `D11_in_alwayson_volume.bol` | IN TEST | la même fonction, Volume changé (note la valeur) |
| ☐ | `D12_4w_alwayson_tal_pla.bol` | 4W TEST | Always-On › **Talk - Always Listen** › PL A |
| ☐ | `D13_out_alwayson_listen_plb.bol` | OUT TEST | Always-On › **Listen** › PL B |
| ☐ | `D14_out_ontalk_settrigger.bol` | OUT TEST | On-Talk › **Set Trigger** › une sortie de NSA TEST |
| ☐ | `D15_4w_onbeep_settrigger.bol` | 4W TEST | On-Notification/Beep › **Set Trigger** |
| ☐ | `D16_in_onvox_beep.bol` | IN TEST | On-Vox › **Notification/Beep** › PL A |
| ☐ | `D17_in_trigger_talk.bol` | IN TEST | Trigger › entrée 1 de NSA TEST › **Talk** › PL A |
| ☐ | `D18_out_usage_volume.bol` | OUT TEST | Audio Usage : volume d'une source changé |
| ☐ | `D19_out_usage_mute.bol` | OUT TEST | Audio Usage : une source en Mute |

### E. Onglets de fonctions du profil TEST

| ✓ | Fichier | Changement |
|---|---|---|
| ☐ | `E01_prof_alwayson_listen.bol` | Always-On › **Listen** › PL B |
| ☐ | `E02_prof_alwayson_2e.bol` | Always-On : ajouter une 2e fonction (**Talk** › PL A) |
| ☐ | `E03_prof_trigger.bol` | Trigger › entrée 1 de NSA TEST › **Talk** › PL A |
| ☐ | `E04_prof_ontalk.bol` | On-Talk › **Set Trigger** › une sortie de NSA TEST |
| ☐ | `E05_prof_onbeep.bol` | On-Notification/Beep › **Set Trigger** |
| ☐ | `E06_prof_onvox.bol` | On-VOX › **Talk** › PL A |

---

## Priorité 2 : à faire s'il reste du temps

### F. Onglet Audio du profil TEST

| ✓ | Fichier | Changement |
|---|---|---|
| ☐ | `F01_mic_filter.bol` | Microphone Filter : changer le choix (note lequel) |
| ☐ | `F02_hp_filter.bol` | Headphone Filter : changer le choix |
| ☐ | `F03_echo_off.bol` | Headset Echo Suppression = **Off** |
| ☐ | `F04_speaker_enable.bol` | Speaker Enable : inverser |
| ☐ | `F05_speaker_volume.bol` | Speaker Volume : valeur nette |
| ☐ | `F06_plug_headset.bol` | Plug - Activate Headset : inverser |
| ☐ | `F07_unplug_speaker.bol` | Unplug - Activate Speaker : inverser |
| ☐ | `F08_vox_standard.bol` | VOX Mode = **Standard** |
| ☐ | `F09_vox_threshold.bol` | VOX Threshold : valeur nette |
| ☐ | `F10_vox_hold.bol` | VOX Hold Time : valeur nette |
| ☐ | `F11_vox_release.bol` | VOX Release Time : valeur nette |
| ☐ | `F12_prio_dim.bol` | Levels › **Priority Dim** : valeur nette |
| ☐ | `F13_levels_autres.bol` | Chaque autre réglage de Levels (micro, casque, sidetone…) : **un fichier par réglage** |
| ☐ | `F14_bluetooth.bol` | Chaque réglage Bluetooth : un fichier par réglage |

### G. Rotaries et Quick Menu (profil TEST)

| ✓ | Fichier | Changement |
|---|---|---|
| ☐ | `G01_rotary1_key1.bol` | Rotary 1 = **Key 1** |
| ☐ | `G02_rotary2_reply.bol` | Rotary 2 = **Reply** |
| ☐ | `G03_extkey1_mode.bol` | External Key 1 › Mode = **Latching** |
| ☐ | `G04_extkey1_key2.bol` | External Key 1 = **Key 2** |
| ☐ | `G05_quickmenu_1.bol` | Quick Menu : **Clear all** |
| ☐ | `G06_quickmenu_2.bol` | Quick Menu : ajouter 1 entrée (note laquelle) |
| ☐ | `G07_quickmenu_ordre.bol` | Quick Menu : ajouter une 2e entrée puis échanger l'ordre des deux |

### H. User Rights et réglages généraux

| ✓ | Fichier | Changement |
|---|---|---|
| ☐ | `H01_user_rights.bol` | Profil TEST › User Rights : inverser **un** droit (note lequel). Recommence pour chaque droit si tu as le temps |
| ☐ | `H02_brightness.bol` | Beltpacks › un beltpack enregistré › General › Brightness : changer le choix |
| ☐ | `H03_multinet.bol` | Même beltpack › Allow Multi-Net : inverser |
| ☐ | `H04_autonet.bol` | Même beltpack › Automatic Net Change : inverser |
| ☐ | `H05_net_override.bol` | Edit Network Space › Net Override : changer **un** réglage (note lequel) |
| ☐ | `H06_io_description.bol` | IO Devices › NSA TEST › Description = `ABC` |
| ☐ | `H07_trigger_pinmode.bol` | IO Devices › NSA TEST › GPI 1 › Pin Mode = **Toggle** |

---

## À la fin

- [ ] Upload Net Config de ta sauvegarde du début : le réseau de test revient comme avant.
- [ ] Envoie-moi tous les fichiers, avec la version du firmware et tes notes (noms exacts des fonctions, valeurs choisies, ce qui s'est passé à l'Upload).
