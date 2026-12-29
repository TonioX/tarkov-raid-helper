# Tarkov Raid Helper

Les quêtes **PvE** d'Escape from Tarkov par marchand, par carte, par dépendances et par objets nécessaires. En français et en anglais.

## Démarrer

Node 24 ou plus récent.

```sh
npm install
npm run dev
```

## Commandes

| Commande | Effet |
|---|---|
| `npm run dev` | serveur de développement |
| `npm run data` | récupère les dernières quêtes PvE et régénère `public/data/quests.fr.json` et `quests.en.json` |
| `npm run loyalty` | retrouve via le wiki les conditions de niveau de marchand ; à lancer si `npm run data` le demande |
| `npm run corrections` | compare tarkov.dev, le wiki et TarkovTracker, puis écrit `scripts/corrections.json` ; à lancer avant `npm run data` |
| `npm run layouts` | met à jour la disposition des compartiments des gilets et sacs |
| `npm run exits` | relit les conditions des extractions sur le wiki |
| `npm run maps` | met à jour les fonds de carte et leur géométrie |
| `npm test` | tests des calculs et du fichier de données |
| `npm run build` | vérification des types et site statique dans `dist/` |

Chaque nuit, GitHub récupère les données, lance les tests et publie seulement si les quêtes ont changé (`.github/workflows/update-data.yml`). Fais donc `git pull` avant de travailler. Les fonds de carte suivent aussi : une nouvelle carte apparaît d'abord sans plan, puis avec dès que tarkov.dev le publie.

En cas de données incohérentes, la commande échoue et garde les anciens fichiers.

## Publier

Site : <https://toniox.github.io/tarkov-raid-helper/>

Chaque envoi sur `main` lance les tests puis met le site à jour (`.github/workflows/deploy.yml`).

Sur un autre hébergeur statique : `BASE_PATH` donne le sous-dossier (`/` par défaut), et les routes inconnues doivent renvoyer `index.html`.

## Aller plus loin

Périmètre, règles de calcul, architecture et points d'extension : [docs/SPEC.md](docs/SPEC.md).

Balistique : modèle de vol documenté par [Tarkov Gunsmith](https://github.com/Xerxes-17/TarkovGunsmith), réécrit ici.

Fonds de carte : [tarkov-dev-svg-maps](https://github.com/the-hideout/tarkov-dev-svg-maps), licence [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), **usage commercial interdit**.

Niveaux de marchand et nombres de quêtes requis : [wiki Escape from Tarkov](https://escapefromtarkov.fandom.com).

Disposition des compartiments : [tarkov-dev](https://github.com/the-hideout/tarkov-dev), licence MIT.

Données et images : [tarkov.dev](https://tarkov.dev). Projet non affilié à Battlestate Games.
