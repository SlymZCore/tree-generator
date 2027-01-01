# Générateur d'arbres

Fait pousser des arbres réalistes de 35 espèces et les exporte en **GLB**, le format 3D que lisent Blender, Unity (avec le paquet glTFast), Unreal, Godot et three.js. Aucune dépendance, aucune installation.

![Huit arbres sortis du générateur](images/arbres.png)

## Installer

Sur GitHub : bouton vert **Code**, puis **Download ZIP**. Décompresse le zip avant d'ouvrir quoi que ce soit. Ou avec Git :

```
git clone https://github.com/SlymZCore/tree-generator.git
```

## Essayer

Ouvre `demo.html` d'un double-clic. Glisse pour tourner, molette pour zoomer, « Exporter en GLB » pour récupérer l'arbre affiché.

![La page de démo](images/demo.png)

## Mettre un arbre dans ton logiciel

- **Blender** : Fichier > Importer > glTF 2.0.
- **Godot** : glisse le fichier `.glb` dans le projet.
- **Unity** : installe le paquet glTFast, puis glisse le `.glb` dans `Assets`.
- **Unreal** : glisse le `.glb` dans le Content Browser.
- **three.js** : charge-le avec `GLTFLoader`.

## En ligne de commande (Node 18 ou plus)

Pour exporter beaucoup d'arbres d'un coup. `node export.js --help` donne toutes les options et les noms des espèces.

```
node export.js Oak --seed 3 --age 0.8 --out chene.glb
node export.js Spruce Birch --count 5 --forest --detail 1,0.3,0.1,0.03 --out arbres
node export.js all --out arbres
```

Plusieurs valeurs de `--detail` donnent les versions allégées à afficher de loin (les « LOD »).

## Dans ton code

```js
const TreeGenerator = require("./tree-generator.js"); // ou <script src="tree-generator.js"></script>, ou importScripts(…) dans un worker

const tree = TreeGenerator.grow("Oak", { seed: 3, age: 0.8, forest: false });
const mesh = TreeGenerator.mesh(tree, { detail: 1 });
```

| Réglage | Sens |
| --- | --- |
| `seed` | quel individu : tout nombre entier, le même redonne toujours le même arbre |
| `age` | de 0 (jeune) à 1 (vieux) |
| `forest` | `true` : a poussé serré, tronc plus haut et couronne plus étroite |
| `detail` | 1 pour tout, puis 0.3, 0.1, 0.03… de plus en plus loin |
| `shadows` | 1 par défaut ; 0 enlève l'ombre de la couronne peinte dans les couleurs des sommets |

`mesh.parts` contient une entrée par matière : `positions`, `normals`, `uvs`, `colors` (RGBA sur 8 bits, linéaires), `indices`, `texture`, `normalTexture` et `leaves` (à découper selon la transparence et à montrer des deux côtés). Unités en mètres, axe Y vers le haut, pied à l'origine.

- `TreeGenerator.species` : la liste des espèces, avec leur nom français et leur hauteur.
- `TreeGenerator.texturesOf(mesh)` : les images nécessaires, à prendre dans `textures/`.
- `TreeGenerator.glb(mesh, images)` : les octets du fichier GLB ; `images` donne les octets de chaque image par nom de fichier.

Un arbre demande en général 0,1 à 0,2 s. Pour une forêt, fais une dizaine d'individus par espèce et répète-les en les tournant.

Avec three.js, sans passer par un fichier :

```js
const geometry = new THREE.BufferGeometry();
geometry.setAttribute("position", new THREE.BufferAttribute(part.positions, 3));
geometry.setAttribute("normal", new THREE.BufferAttribute(part.normals, 3));
geometry.setAttribute("uv", new THREE.BufferAttribute(part.uvs, 2)); // textures avec flipY = false
geometry.setAttribute("color", new THREE.BufferAttribute(part.colors, 4, true));
geometry.setIndex(new THREE.BufferAttribute(part.indices, 1));
```

## Ce qu'il y a dedans

- `tree-generator.js` : tout le générateur, le seul fichier de code indispensable.
- `textures/` : feuilles et écorces, avec leurs reliefs.
- `export.js` : la ligne de commande.
- `demo.html` et `demo/` : la démo. `demo/pictures/` répète les textures sous une forme lisible sans serveur ; tu peux supprimer les deux si tu n'as pas besoin de la démo.

## Ce qui n'y est pas

Le vent, la mousse, le lichen et les images simplifiées pour les forêts lointaines font partie de l'affichage de WorldForge, pas des arbres eux-mêmes. À refaire dans ton moteur si tu en as besoin.
