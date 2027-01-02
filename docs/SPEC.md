# Tarkov Raid Helper : spécifications

## 1. But

Site web en français et en anglais qui répertorie les quêtes d'Escape from Tarkov **en PvE uniquement** et les montre sous plusieurs angles : par marchand, par carte, par dépendances, par objets à réunir. Les chapitres de l'histoire et les cartes qu'ils débloquent sont suivis à part.

Hors périmètre v1 : PvP, comptes utilisateurs, prix du marché.

## 2. Source de données

API JSON publique de [tarkov.dev](https://tarkov.dev/api), chemin `/pve/…`. L'ancienne API GraphQL est arrêtée (HTTP 410).

| Fichier source | Usage | Taille brute |
|---|---|---|
| `/pve/tasks`, `_fr`, `_en` | quêtes, objectifs, objets de quête | 2,1 Mo |
| `/pve/traders`, `_fr` | marchands | 60 Ko |
| `/pve/maps`, `_fr` | noms des cartes | 8,8 Mo |
| `/pve/items`, `_fr` | noms et icônes d'objets | 19 Mo |
| `/pve/hideout`, `_fr`, `_en` | installations de la planque, objets par niveau | 8 Ko compressé |

Ces volumes interdisent un appel direct depuis le navigateur. `npm run data` télécharge, réduit et valide les données, puis écrit `public/data/quests.fr.json` et `quests.en.json`. Le site ne lit que celui de la langue choisie. Les images restent servies par `assets.tarkov.dev`.

La génération échoue, sans toucher aux fichiers existants, si : une requête échoue, moins de 300 quêtes ou de 20 installations sont reçues, un prérequis, un marchand ou un objet référencé n'existe pas, ou un cycle apparaît dans les prérequis.

### Particularités constatées (24/12/2026)

- **Quêtes retirées du jeu** : la source les garde sans le signaler (33 sur 502 le 25/12/2026, dont Rite of Passage). Le wiki les marque « Historical content » et les ôte de sa liste. Les deux indices sont exigés, puis `npm run loyalty` note leurs identifiants et `npm run data` les écarte. Une offre de marchand qu'elles débloquaient est rattachée à la quête actuelle qui la donne en récompense.
- **Corrections maison** : tarkov.dev a des quêtes en moins et quelques valeurs périmées. `npm run corrections` compare trois sources et écrit `scripts/corrections.json`, que `npm run data` applique.
  - tarkov.dev reste la base : textes français, identifiants, zones.
  - Le wiki apporte les quêtes absentes (28 le 25/12/2026, soit 30 fiches : « Make Amends » a trois variantes), leurs prérequis et récompenses, et les cartes fausses ou absentes. Une carte n'est pas corrigée si le jeu y a placé une zone.
  - TarkovTracker (son dépôt, sinon la dernière copie publique) apporte identifiants du jeu et zones quand il les a. S'il ne répond pas, les valeurs précédentes sont gardées.
  - Une ancienne version d'une quête en double est écartée si le wiki contredit ses nombres et confirme ceux de l'autre.
  - Un nombre différent n'est jamais corrigé tout seul : il est listé dans `review`, à vérifier en jeu.
  - Dès que la source contient une quête ajoutée, sa version l'emporte. L'identifiant du site ne change pas, la progression est donc gardée.
  - Textes des quêtes ajoutées et des objectifs corrigés : en anglais.
- 502 quêtes dans la source, 469 en jeu, 11 marchands, aucun prérequis cassé, aucun cycle.
- **168 quêtes dépendent d'une variable interne du jeu** que la source n'explique pas. Chacune des 27 variables compte les quêtes terminées à un niveau d'un marchand (LL). Depuis le 02/01/2027, la source donne aussi la liste exacte des quêtes comptées (`questPool`) : elle est utilisée quand elle existe. Le wiki donne ces deux nombres par quête : 167 des 168 valeurs concordent, la dernière page n'est pas remplie mais partage une variable identifiée. `npm run loyalty` écrit la correspondance dans `scripts/loyalty.json`. Une variable non identifiée reste signalée comme condition inconnue.
- 38 quêtes n'ont leur niveau de marchand que sur le wiki. Sans elles, les nombres de quêtes requis seraient impossibles à atteindre.
- 99 autres quêtes ont un niveau de marchand directement dans la source.
- 243 quêtes n'ont aucun lien de prérequis : l'arbre les affiche sous les chaînes, par niveau de marchand.
- Certains textes n'existent qu'en anglais dans la source. Chaque quête garde son nom dans l'autre langue pour la recherche ; en français, le nom anglais est aussi affiché.
- Certaines quêtes existent en double, une par faction (BEAR, USEC).
- Variantes de carte (Point zéro 21+, Usine de nuit) : masquées quand la carte de base est aussi concernée, affichées sinon.

### Mise à jour automatique

Chaque nuit à 03:17 UTC : niveaux et quêtes retirées d'après le wiki, corrections, histoire, extractions, fonds de carte, données, tests, puis commit et publication si les quêtes ont changé. Si le wiki est indisponible, les niveaux, corrections et chapitres déjà connus sont gardés. Si l'API ou un test échoue, rien n'est publié et GitHub prévient par e-mail. La date affichée sur le site est celle du dernier changement.

## 3. Vues

| Route | Contenu |
|---|---|
| `/` | Liste des quêtes, groupée par marchand, par carte ou par niveau |
| `/histoire/:chapitre` | Chapitres de l'histoire : étapes à cocher, branches et fins, cartes débloquées |
| `/arbre` | Graphe des prérequis d'un marchand, de tous, ou de la chaîne d'une seule quête |
| `/cartes/:carte` | Carte interactive, puis quêtes d'une carte, limitées aux objectifs qui s'y déroulent, avec clés et matériel à emporter |
| `/raid/:carte` | Préparation d'un raid : quêtes proposées, équipement, objets à emporter et à rapporter |
| `/equipement` | Roulette : tirage au sort d'un équipement complet |
| `/arme` | Atelier : pièces, munitions, statistiques en direct, balistique |
| `/objets` | Objets nécessaires aux quêtes et à la planque, quantités cumulées, part « trouvé en raid », quêtes concernées |

**Fiche de quête** : panneau ouvert par `?quete=<slug>` dans toutes les vues, donc partageable. Elle montre marchand, niveau, faction, cartes, objectifs et leurs conditions, objets et quantités, clés, prérequis, quêtes débloquées, causes d'échec, récompenses, lien wiki.

**Filtres** (dans l'URL) : recherche FR/EN sans accents, marchand, carte, avancement.

**Langue** : français ou anglais, au choix dans l'en-tête, mémorisée dans le navigateur. Au premier passage, français si le navigateur est en français, anglais sinon. Les liens et la progression sont communs aux deux langues.

**Histoire** : voir la partie 10.

**Profil** (barre du haut, mémorisé dans le navigateur) : niveau du joueur, niveau de chaque marchand, réputation chez Fence. Départ : niveau 1 partout, réputation 0. « Disponibles seulement » retire les quêtes verrouillées des listes, cartes et objets ; l'arbre les estompe pour garder les chaînes lisibles.

Une quête est disponible si le marchand est débloqué, si le niveau du joueur, les niveaux de marchand, la réputation, le nombre de quêtes terminées et les quêtes préalables conviennent, et si aucune quête incompatible n'est terminée. Une quête en cours n'est jamais verrouillée. Jaeger et Ref se débloquent par une quête, les autres marchands par l'histoire si elle est suivie ; un niveau 2 ou plus, ou une quête déjà commencée chez eux, vaut aussi déblocage. Non pris en compte : accès à Lightkeeper et au conducteur du BTR (absent de la source), délais d'attente, dialogues, quêtes à échouer (l'échec n'est pas suivi). Un test simule une partie complète et vérifie que chaque quête devient accessible.

**Progression** (dans le navigateur, `localStorage`) : chaque quête est à faire, en cours ou terminée. La faction est un réglage global.

**Sauvegarde** : export et import d'un fichier JSON (progression, profil, faction, planque, stock, histoire). Une partie absente d'un ancien fichier garde sa valeur actuelle. L'import montre le contenu du fichier et demande confirmation avant de remplacer. Un fichier illisible, étranger ou d'une version plus récente est refusé sans rien modifier.

## 4. Règles de calcul des objets

1. Une quête demande souvent de *trouver* puis de *remettre* le même objet : compté une seule fois.
2. Les objectifs facultatifs ne sont pas comptés.
3. Un objectif acceptant plusieurs objets forme une ligne « au choix », jamais répartie entre les objets.
4. Les quêtes terminées sont retirées du total.
5. Sans faction choisie, les quêtes BEAR et USEC s'additionnent : la vue l'indique.
6. Limite connue : des quêtes mutuellement exclusives sont toutes comptées.

### Planque

- Le joueur indique le niveau construit de chaque installation (panneau « Ma planque » de la vue Objets, mémorisé dans le navigateur). Les objets de tous les niveaux restants s'ajoutent à ceux des quêtes, sur la même ligne.
- `?pour=quetes` ou `?pour=planque` limite la vue à une source. Les filtres Usage et Marchand ne concernent que les quêtes.
- `?station=<slug>` montre ce que demande le niveau suivant : installations, marchands, compétences, durée, objets.
- « Disponibles seulement » ne garde que les niveaux constructibles : installations et marchands requis atteints. Les compétences sont affichées mais pas suivies, donc jamais bloquantes.
- Un premier niveau sans aucune condition (réserve) est considéré comme construit. Une réserve plus grande due à l'édition du jeu se règle à la main.
- Changer un niveau ne modifie jamais les autres installations.
- Un test construit toute la planque et vérifie qu'aucun niveau n'est inaccessible.

### Stock (« J'en ai »)

- Deux quantités par objet, mémorisées dans le navigateur : trouvés en raid et autres. Un objet trouvé en raid convient à toute demande ; un autre ne compte jamais pour une demande « trouvé en raid ».
- La ligne montre ce qui reste à réunir, puis « Complet ». `?stock=manque` masque les lignes complètes.
- Le stock couvre les demandes affichées : avec un filtre, il est entièrement compté pour celles-ci.
- Pas de compteur sur les lignes « au choix » : un même objet y serait compté deux fois.
- Terminer une quête ou construire un niveau ne baisse pas le stock, le joueur le fait.

## 5. Carte interactive

- Chaque objectif localisé a un point et, si la source la donne, le contour de sa zone. Un objectif peut avoir plusieurs emplacements possibles.
- Une sortie imposée est placée grâce aux sorties de la carte.
- 552 objectifs sur les 762 liés à une carte ont une position (24/12/2026). Les autres, surtout des éliminations, se font en général partout : la vue en donne le nombre.
- L'étage se déduit de la hauteur et du bâtiment. Point plein : étage affiché. Point creux : autre étage.
- Cliquer un point ouvre la fiche. Si plusieurs quêtes se superposent, une liste s'affiche.
- Quête ouverte : ses points prennent le numéro de l'objectif, les autres s'estompent.
- `?objectif=<id>` cadre la carte sur un objectif. Le lien « Voir sur la carte » existe dans la fiche et dans la liste.
- Fonds : SVG de The Hideout, copiés dans `public/maps` (CC BY-NC-SA 4.0, crédit affiché, pas d'usage commercial). Le labo, Le labyrinthe et Brise-glace n'ont pas de SVG positionné : tuiles servies par tarkov.dev.
- Emplacements des objets de quête : ceux déjà vus sont gardés dans `scripts/places.json`, car la source en perd parfois (303 le 27/12/2026, 98 le 29). Un nouvel emplacement s'ajoute. S'ils sont tous à plus de 100 m des anciens, l'objet a été déplacé : les anciens sont remplacés.
- Extractions et transits : position, zone, coût et nom viennent de tarkov.dev; camp, conditions et clés du wiki (`npm run exits`, dans `scripts/exits.json`). Une sortie absente du wiki reste affichée, en pointillés et signalée. Une sortie d'une autre carte, hors limites, est retirée. Les boutons PMC, Scavs et Transits sont mémorisés dans le navigateur; scavs masqués au départ. Un nom n'est écrit que s'il n'en couvre pas un autre.
- Boss : zones, emplacements exacts, chances PvE, gardes et délais viennent de tarkov.dev, lieux vérifiés avec le wiki le 29/12/2026. Un repère par zone, un petit point par emplacement. Les PMC et soldats ordinaires sont ignorés. Un boss sans lieu fixe est cité sous la carte. Le bouton Boss est mémorisé.
- Nouvelle carte : ses quêtes arrivent avant son plan. En attendant, la page l'annonce et ses points sont ignorés. Le plan est cherché chaque nuit, les points reviennent avec lui.
- `npm run maps` refuse tout SVG contenant autre chose que du dessin (script, image, lien externe).

## 6. Préparation d'un raid

- **Quêtes** : seules les quêtes disponibles pour le profil. Proposition de 5 au plus, sans conflit entre elles : d'abord celles en cours, puis celles de la carte, celles qui s'y terminent entièrement, celles qui en débloquent le plus. Le choix est dans l'URL (`quetes`).
- **Armes** : l'arme qui sert le plus d'objectifs, vendue à ton niveau si possible, et capable de porter les modules exigés. Deux armes principales, un pistolet, une arme de mêlée au plus.
- **Tenue** : ce que les quêtes imposent ou interdisent. Une interdiction générale (« sans armure ») laisse la place vide.
- **Complément** : ce que les marchands vendent au niveau du joueur, déblocages par quête compris. « Le meilleur » : classe, pénétration ou capacité la plus haute. « Économique » : le moins cher au-dessus d'un minimum (classe 3, pénétration 20).
- **Conflits** : arme sans place, tenue ou horaire incompatible, signalés quête par quête.
- Non pris en compte : marché aux puces, trocs, objets déjà dans la planque. Les armes sont les modèles complets des marchands ; une plaque ou un module supplémentaire n'est pas chiffré.
- Données : `public/data/gear.<langue>.json`, chargé seulement par cette vue.

## 7. Roulette d'équipement

- Tirage d'un équipement complet parmi ce que les marchands vendent : au niveau du joueur, ou tout le stock.
- **Cohérence** : munitions du calibre de l'arme, incompatibilités casque, audio, masque et lunettes de la source, pas d'armure sous un porte-plaques. Le style (fauché, solide, blindé) fixe la tranche de prix commune à tout l'équipement ; « Hasard » en choisit un.
- **Cadenas** : garde un objet, le reste s'y adapte.
- **Écran** : repris de l'écran d'équipement du jeu. Les grilles du gilet et du sac sont les vraies, à leur place (relevé de tarkov.dev, `scripts/grid-layouts.json` ; un objet absent du relevé est disposé automatiquement) ; chargeurs, grenade et soins y sont rangés. Un porte-plaques occupe l'emplacement du gilet tactique.
- **Couteau** : choisi par le joueur et mémorisé dans le navigateur, car il dépend de l'édition du jeu. Ni tiré, ni dans le lien. Brassard et plaque sont absents.
- **Mode raid** (`?raid=<carte>&quetes=…`, bouton de l'onglet Raid) : chaque rouleau ne s'arrête que sur ce que les quêtes acceptent, les emplacements interdits restent vides. Clés, carte d'accès et objets à déposer ou utiliser sont rangés dans le sac, tiré parmi ceux où tout rentre si possible ; entre plusieurs objets acceptés, le moins encombrant est pris. Une exigence introuvable chez les marchands est signalée et l'emplacement tiré librement.
- **Rareté** : rang de prix parmi les objets du même emplacement.
- Nom d'opération, commentaire et défi dépendent seulement du tirage, donc identiques pour qui ouvre le lien (`?kit=`).
- **Animation** : rouleaux arrêtés l'un après l'autre, arme en dernier ; un second appui arrête tout. Sans animation si le système demande moins de mouvement.

## 8. Atelier d'armes

- **Pièces** : arbre des emplacements de l'arme et de chaque pièce montée, avec compatibilités et incompatibilités de la source. Remplacer une pièce garde ce qui reste montable dessus. Départ depuis un modèle du jeu.
- **Statistiques** : ergonomie = base + somme ; recul = base × (1 + somme) ; dispersion = somme des canons × usure ÷ 2,9089 × 100, puis correction des pièces et de la munition ; vitesse = munition × (1 + somme %). Ergonomie, recul et dispersion sans correction sont comparés par un test aux valeurs de tarkov.dev, sur tous les modèles sans pièce en double (tarkov.dev ne compte ces doublons qu'une fois). Corrections de dispersion et vitesse : formules communautaires, non vérifiées en jeu.
- **Distance** : traînée G1 par pas de 0,01 s, puis pénétration et dégâts × (0,5 + 0,5 × vitesse ÷ vitesse initiale). Contrôle : 5,45 PP gs à 36 de pénétration donne 34,78 à 50 m et 33,59 à 100 m, contre 34,75 et 33,56 dans une table publiée.
- **Chance de percer** : résistance = (121 − 5000 ÷ (45 + 2 × durabilité %)) × classe ÷ 10, formule communautaire. Fragmentation et ricochet ne sont pas pris en compte.
- Construction, munition chargée et courbes dans l'URL ; armes nommées dans le navigateur.
- Données : `arsenal.json` et un fichier de noms par langue, chargés seulement par cette vue.

## 9. Architecture

```
scripts/build-data.ts   téléchargement, écriture
scripts/transform.ts    source brute -> modèle du site (pur, testé)
scripts/build-loyalty.ts  conditions de niveau de marchand et quêtes retirées, d'après le wiki
scripts/wiki.ts         lecture du wiki
scripts/build-corrections.ts  compare les sources, écrit corrections.json
scripts/corrections.ts  règles de comparaison et application (pur, testé)
scripts/build-story.ts  lit les chapitres, écrit story.json
scripts/story.ts        étapes, branches, déblocages (pur, testé)
scripts/story.fr.json   textes français de l'histoire, écrits à la main
scripts/retired.ts      écarte les quêtes retirées du jeu (pur, testé)
scripts/build-maps.ts   fonds de carte et géométrie
scripts/config.ts       mode de jeu, langues, variantes de carte
src/domain/             modèle et calculs purs (testés), sans React
src/i18n/               textes de l'interface, un fichier par langue, même structure imposée par le typage
src/state/              progression, filtres d'URL, chargement
src/components/         fiche de quête et éléments partagés
src/views/              une vue par fichier, déclarées dans views/index.ts
```

Pile : Vite, React, TypeScript, React Router, React Flow + dagre (chargés seulement avec l'arbre), Leaflet (seulement avec les cartes), Vitest. Site statique, sans serveur.

Points d'extension :

- **Nouvelle vue** : un composant, une ligne dans `src/views/index.ts`.
- **Nouveau type d'objectif** : une ligne par langue dans `src/i18n`. Un type inconnu reste affiché avec son texte.
- **Autre langue** : un fichier dans `src/i18n`, une ligne dans `src/i18n/index.tsx`, un code dans `scripts/config.ts`, les noms d'étages dans `scripts/build-maps.ts`.
- **Autre mode** : `scripts/config.ts`.
- **Changement de l'API** : seul `scripts/transform.ts` est touché.

## 10. Histoire

- **Sources** : aucune n'a tout. `npm run story` les croise chaque nuit dans `scripts/story.json`.
  - Le wiki donne tous les chapitres, leurs étapes dans l'ordre, les branches (« Si tu as gardé la mallette... ») et les quatre fins.
  - TarkovTracker donne les identifiants du jeu, les positions, et ce que chaque étape débloque. tarkov.dev n'a rien sur l'histoire.
  - Le script échoue, et le fichier précédent reste, si un chapitre disparaît, si une étape de déblocage n'est plus retrouvée ou si TarkovTracker ne répond pas.
  - Une étape garde son identifiant même si son texte change : la progression n'est pas perdue.
- **Français** : aucune source ne publie ces textes. Ils sont écrits à la main dans `scripts/story.fr.json` (phrase anglaise, puis française). Une nouvelle étape s'affiche en anglais en attendant, et la mise à jour la signale.
- **Progression** : une case par étape. Les étapes facultatives ne comptent pas. Une étape détaillée est faite quand ses détails le sont. Une branche ne compte qu'une fois commencée, ou si elle mène à la fin visée. Le tutoriel est considéré comme fait.
- **Cartes** : une carte est ouverte quand son étape est faite. « Je l'ai » coche cette étape et celles qui la précèdent forcément, avec annulation possible. Brise-glace dépend d'une quête de marchand. Le labyrinthe et Terminal ne s'atteignent que par transit. Une carte fermée porte un cadenas et dit comment l'ouvrir ou par quel transit y aller; ses quêtes restent disponibles, avec la mention « Carte fermée ».
- **Rien n'est verrouillé** tant que le chapitre concerné n'est pas suivi : un joueur qui n'utilise pas cet écran ne voit pas ses quêtes disparaître.
- **Marchands** : ceux que l'histoire débloque sont verrouillés jusqu'à l'étape voulue, sauf preuve contraire (niveau 2 ou plus, quête commencée).
- **Quêtes liées** : six quêtes de marchand attendent une étape de l'histoire. Celle qui n'a pas d'étape correspondante est signalée « à vérifier en jeu ».
- **Autres vues** : Cartes et Raid montrent les 5 prochaines étapes des chapitres suivis. Objets compte ce que l'histoire demande de remettre, déposer ou utiliser.
- Limites : les choix d'un chapitre ne règlent pas tout seuls les branches d'un autre. Peu d'étapes ont une position (87 sur 462 le 02/01/2027).

## 11. Pistes suivantes

Fabrications de la planque et troc.
