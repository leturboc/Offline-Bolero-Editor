# Format .bol (reconstitué)

Entiers en big-endian. Chaînes en UTF-8 précédées de leur longueur (`str8` = longueur sur 1 octet, `str16` = sur 2 octets).

## Conteneur

| Octets | Contenu |
|---|---|
| 0–1 | CRC16-XMODEM (poly 0x1021, init 0) des octets 2…fin |
| 2 | version du conteneur (2) |
| 3–6 | taille des données décompressées |
| 7… | flux zlib |

## Données

`u16 format (6)`, `u8 nombre de blocs (9)`, 20 octets d'en-tête (horodatage de modification, identifiants d'antenne, horodatages), puis 9 blocs :
`u32 horodatage`, `u32 id appareil`, `u16 version du bloc`, `u32 longueur`, données.

| # | Bloc | Version (3.1 / récent) |
|---|---|---|
| 0 | Network Space : `str8 nom` + réglages (DSCP PTP/RTP/Control et TTL aux octets 65–68 après le nom) | 0x0a |
| 1 | Partylines : `u16 n` suppressions (`u16 id, u32 ts`), `u8 n`, puis `u16 id, str16 nom, u8 enabled, u32 ts, u8 showOnReply` | 2 |
| 2 | Profiles : suppressions (`u16 id, u32 ts`), `u8 n`, puis entrées (voir ci-dessous) | 0x10 / 0x11 |
| 3 | Beltpacks : `u16 n`, entrées, puis suppressions (`u16 id, u32 ts`) | 0x12 / 0x13 |
| 4, 5 | inconnus | 1 |
| 6 | IO Devices (NSA-002A) | 5 / 6 |
| 7 | Audio Channels | 5 / 6 |
| 8 | Triggers | 0xea60 |

### Profil
`str8 nom, u16 id, str8 nom des BP, u8, u8`, liste Audio Usage, 7 touches, réglages (bruts), `00 01 00 u32 ts`.

### Beltpack
`u16 identifiant interne, 8 octets id matériel, 32 octets clé d'appairage (propre au réseau), u16 profil, str8 nom, u16 User ID`, liste Audio Usage, 7 touches, réglages (bruts), puis `00 + u32 id antenne + 3 × u32 ts`.

L'identifiant interne est croissant mais pas forcément continu : 0, 1, 2… dans un réseau neuf, 6, 7, 8, 10… après des suppressions. Les identifiants supprimés (ou libres) figurent dans la liste de suppressions en fin de bloc. Les touches de type Beltpack et la liste Audio Usage y font référence.

### Liste Audio Usage
`u16 n` × (`u8 type, u16 id, u16 0, varint flags, u8 1`), triée par type puis id. Bit 0 : utilisé par une touche ; bit 7 : écoute permanente (Talk - Always Listen) ; bit 2 : appel reçu d'un autre beltpack.

### Touche (Key 1–6, Reply)
`u8 fonction, u8 mode (0 Momentary, 1 Latching, 2 Auto), u8, u8, u8 n` + n destinations.
Une destination fait `u8 type` (format 3.1) ou `u16 type` (format récent), suivi de `u16 id` si le type ≠ 0.
Types : 1 Beltpack (identifiant interne), 2 Partyline, 3 4-Wire, 5 Input, 6 Output, 7 Trigger In, 8 Trigger Out. Pour l'audio et les triggers, `id = config NSA << 8 | canal`.
Fonctions (3.1) : 0 None, 1 Talk, 2 Talk - Always Listen, 3 Talk & Listen, 4 Listen, 5 Monitor, 6 Monitor Select, 7 Notification/Beep Select, 8 Reply… Dans le format récent, une fonction est insérée avant Notification/Beep (qui passe à 8, et Reply à 9).

### IO Device (bloc 6)
`u8 n` × (`u8 id, u8 type (1 = NSA-002A), str8 nom, str8 description, 6 octets flux 1 (IP multicast + 2), 6 octets flux 2, u8 n paires` + paires, `u8 n + modes GPI, u8 n + modes GPO, 2 octets, 6 octets matériel assigné, u32 ts`).
Paire 3.1 : `01, mode, in, out`. Paire récente : `index, mode, in, out, inEn, in, outEn, out`. Modes : 0 Unused, 1 4-Wire split, 2 4-Wire, 3 Input only, 4 Output only.

### Audio Channel (bloc 7)
Suppressions (`u8 config, u32 ts`), `u16 n` × (`u8 type, u8 config, u8 canal, u32 ts`, lien (5 ou 8 octets), `str8 nom`, 20 octets de réglages : [1] Input Gain, [3] Priority Dim en dB signés).

### Trigger (bloc 8)
Suppressions (`u8 config, u32 ts`), `u16 n` × (`u8 type (7 in / 8 out), u8 config, u8 index, u32 ts, u8 config, u8 index, u8 enabled, str8 nom, u8 mode (0 Normal, 1 Force On, 2 Force Off)`).
