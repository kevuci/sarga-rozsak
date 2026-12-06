# sárga rózsák

Interaktív ASCII sárga rózsacsokor koromfekete háttéren. Ha átviszed a kurzort a rózsákon, a karakterek szétrebbennek, felizzanak, aztán visszaugranak a helyükre. Kattintásra lökéshullám indul.

```
            $$$$##**........*
         $$$#*.!!!!.!!!!**#.....$######
        $#*...=....;::;;==!#$$@.#######$
    $$$.##**!.;:~~~~~.....~;::;=!.!#......$$$##$#.
   @##.#!!===.;~~---.,--~....~::=!...#$@@@.$$$##**.
   @##.#!==;......,.,..,,.,,:...=.**.!**##$.$$##*!*!
  @$#.#!!=;;.;:~~-..-....,,..;;..==*.!!**#$.$$##***.!!
                    \\.---@$@@@@--|\\--
                     \\. .-@-----//\\|
                       ---------  ||>
```

## Mit tud

- **3D rózsák ASCII-ben.** Minden virág szirmokból épített 3D modell: spirálisan feltekeredő bimbó, kelyhesen összehajló belső és visszahajló külső szirmok. A rózsákat donut.c-stílusban z-pufferrel és fényezéssel vetítjük karakterrácsra (`.,-~:;=!*#$@`), a szirmok határán kontúrral. A rózsák lassan forognak és ringanak a szélben.
- **Szétrebbenés.** A rács minden cellája rugóra kötött részecske. A kurzor kilöki, megsodorja és „felhevíti” a karaktereket (glitch-jelekre váltanak és kifehérednek), lehűlve pedig visszarugóznak.
- **Lökéshullám** kattintásra, koppintásra, illetve <kbd>Space</kbd> vagy <kbd>Enter</kbd> lenyomására.
- **Hangulat.** Hulló, „pörgő” szirmok, pislákoló por, bloom-fény, foszforos utánvilágítás, CRT-csíkok és vignetta. Ha egy darabig nem nyúlsz semmihez, egy láthatatlan szellő fut át a csokron.
- **Reszponzív.** A képernyő arányához igazodik: fekvő nézetben 5, álló nézetben 4 rózsa. A betűméret a kijelzőhöz skálázódik, érintőképernyőn is működik.
- A `prefers-reduced-motion` beállítást figyelembe veszi: visszafogott mozgás, nincs nyitó animáció.

## Futtatás

Nincs build és nincs függőség, csak statikus fájlok:

```bash
python3 -m http.server 8000
```

Utána nyisd meg a <http://localhost:8000> címet. Az `index.html` dupla kattintással is megy.

## GitHub Pages

*Settings → Pages → Build and deployment*: **Deploy from a branch**, `main` / `(root)`. Pár perc múlva az oldal elérhető a `https://<felhasználó>.github.io/<repo>/` címen.

## Fájlok

| fájl | tartalom |
|---|---|
| `index.html` | váz, feliratok |
| `style.css` | fekete háttér, bloom, vignetta, egyedi kurzor |
| `main.js` | rózsamodell, renderelés, fizika, interakció |

## Hogyan működik röviden

1. **Modell:** 5 szirom-gyűrű (3 + 4 + 5 + 5 + 6 szirom). Minden szirom egy ívelt felületdarab, amelynek nyílásszöge a tőtől a csúcsig nő.
2. **Vetítés:** forgatás és dőlés után cellánként a legközelebbi felületpont nyer. A fényerő Lambert-árnyalásból, a szirom tövénél árnyékolásból és egy kis csúcsfényből jön, ebből lesz a karakter. A szomszédos cellák szirom-azonosítójából kontúr készül.
3. **Gyorsítótár:** a 240 forgási fázist rózsánként csak egyszer rajzoljuk ki. A glifák egy előre renderelt atlaszból kerülnek a vászonra (`drawImage`).
4. **Fizika:** cellánként eltolás, sebesség és „hő”. A forró cella lazán lebeg, a hideg rugó visszahúzza.
