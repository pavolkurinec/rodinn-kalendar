# Rodinný kalendár – serverová verzia (zdieľaná)

Kalendár pre Moniku, Pavla a Lukáška. Každý, kto otvorí odkaz, vidí tie isté
udalosti a úlohy a zmeny sa prejavia všetkým. Bez prihlásenia, bez účtu,
bez hesla – stačí link.

## Ako to funguje

- Stránka je `index.html` (mesačný kalendár, zoznam, úlohy pre Moniku / Pavla /
  Lukáška / celú rodinu, odškrtávanie hotových úloh, presúvanie úloh, prílohy,
  fulltextové hľadanie, filtre, export zálohy, import, export .ics).
- Zdieľané dáta nežijú v prehliadači, ale na serveri: funkcia
  `netlify/functions/calendar.mjs` (Functions v2) ukladá položky do
  Netlify Blobs (store `rodinny-kalendar`, kľúč `items.json`).
- Novinky (december 2026): úloha/udalosť môže mať viac členov naraz;
  vlastní členovia sa pridávajú v časti „Členovia rodiny" a zdieľajú sa
  ako skryté položky; pri vytváraní sa dá nastaviť opakovanie (denne,
  týždenne, každé 2 týždne, mesačne), ktoré vytvorí sériu samostatných
  položiek – úprava jednej z nich nemení ostatné.
- Klient pri otvorení načíta zdieľané položky, každú zmenu hneď odošle na
  server a každých 15 sekúnd kontroluje, či niekto iný niečo nepridal
  alebo nezmenil. Konflikty sa riešia podľa `updatedAt` – novšia verzia
  položky vyhráva, staršia kópia nič neprepíše.
- Keď server nie je dostupný (napr. stránka otvorená mimo Netlify), kalendár
  funguje z lokálnej zálohy v prehliadači a dole vľavo sa ukáže hláška
  „Offline – zmeny sa uložia len v tomto zariadení“. Po obnovení spojenia
  sa neodoslané zmeny samy odošlú.

## Nasadenie na Netlify – LEN PRE PAVLA

**Dôležité: pretiahnutie ZIP súboru do webového rozhrania Netlify (Deploy
manually / drag & drop) funkcie NESPUSTÍ.** Takto nasadená stránka by
vyzerala rovnako, ale zdieľanie by nefungovalo – každý by videl len svoje
vlastné položky. Funkcie sa nasadzujú jedným z týchto dvoch spôsobov:

### Možnosť A – Netlify CLI (najrýchlejšia, bez Git-u)

1. Nainštaluj Node.js (https://nodejs.org – stačí LTS verzia).
2. V termináli / príkazovom riadku:
   ```
   npm i -g netlify-cli
   netlify login
   ```
   (Otvorí sa prehliadač, prihlás sa do svojho Netlify účtu.)
3. Rozbaľ ZIP do prázdneho priečinka a v ňom spusti:
   ```
   netlify deploy --prod --dir=. --functions=netlify/functions
   ```
   Pri prvom nasadení sa ťa CLI spýta na názov stránky – môžeš potvrdiť
   navrhovaný, alebo zadať vlastný (napr. `rodinny-kalendar`).
4. Hotovo. CLI vypíše adresu stránky (napr. `https://rodinny-kalendar.netlify.app`).
   Túto adresu pošli rodine.

### Možnosť B – cez Git (odporúčané, keď budeš chcieť aktualizácie)

1. Obsah priečinka nahraj do nového Git repozitára (GitHub / GitLab).
2. V Netlify: Add new site → Import an existing project → vyber repozitár.
3. Build settings: Build command nechaj prázdny, Publish directory `.`
   (bodka), Functions directory `netlify/functions`.
4. Deploy site. Adresa je rovnaká ako pri CLI.

## Čo sa stane pri prvom otvorení

- Úložisko Blobs sa vytvorí automaticky pri prvom nasadení / prvom
  zápise – netreba nič nastavovať ani platiť.
- Prvý návštevník po nasadení nechá stránku otvorenú pár sekúnd – kalendár
  si vtedy prvýkrát načíta (zatiaľ prázdne) zdieľané úložisko.
- Staré položky z predchádzajúcej statickej verzie sa samy neprenesú:
  v starej verzii si sprav Export zálohy (JSON) a v novej verzii Import –
  položky sa nahrajú do zdieľaného úložiska pre všetkých.

## Prílohy

Prílohy sa ukladajú ako base64 priamo v zdieľanej položke, takže sa
zobrazujú aj ostatným. Drž ich malé – odporúčané max. 2 MB na súbor
(väčšie ako 3 MB kalendár vôbec nepridá). Veľa veľkých fotiek spomalí
načítanie kalendára pre všetkých.

## Bezpečnosť

V projekte nie sú žiadne heslá ani kľúče. Ktokoľvek s linkom môže čítať
aj meniť kalendár – link preto posielaj len rodine. Kto link nemá,
kalendár nenájde (adresa nie je verejný zoznam), ale nie je to
zabezpečenie heslom.
