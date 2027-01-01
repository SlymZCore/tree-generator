// Writes trees as .glb files: node export.js Oak --seed 3 --age 0.8 --forest --detail 1 --out oak.glb
const fs = require("node:fs"), path = require("node:path");
const TreeGenerator = require("./tree-generator.js");

const HELP = `node export.js <species | all> [options]
  --seed 0      which individual (a whole number)
  --count 1     how many individuals, from that seed on
  --age 0.7     0 young, 1 old
  --forest      grown among others: taller trunk, narrower crown
  --detail 1    0.3, 0.1, 0.03 for far away; several at once: 1,0.3,0.1
  --out .       folder, or a name that ends in .glb for a single tree
Species: ${TreeGenerator.species.map((s) => s.id).join(", ")}`;

const options = { seed: "0", count: "1", age: "0.7", detail: "1", out: ".", forest: false }, names = [], args = process.argv.slice(2);
const stop = (why) => { console.error(`${why}\n\n${HELP}`); process.exit(1); };
for (let i = 0; i < args.length; i++) {
  const key = args[i].replace(/^--/, "");
  if (!args[i].startsWith("--")) names.push(args[i]);
  else if (key === "forest") options.forest = true;
  else if (key in options && args[i + 1] !== undefined) options[key] = args[++i];
  else stop(key === "help" ? "Trees as .glb files" : `Unknown option or missing value: ${args[i]}`);
}
const number = (key, text) => { const v = Number(text); if (!Number.isFinite(v)) stop(`--${key} needs a number, not "${text}"`); return v; };
if (!names.length) stop("Which species?");
const wanted = names[0] === "all" ? TreeGenerator.species : names.map((n) => TreeGenerator.species.find((s) => [s.id, s.french].some((x) => x.toLowerCase() === n.toLowerCase())) || stop(`Unknown species: ${n}`));
const [seed, count, age] = ["seed", "count", "age"].map((k) => number(k, options[k])), details = options.detail.split(",").map((d) => number("detail", d));
const single = options.out.toLowerCase().endsWith(".glb");
if (single && wanted.length * count * details.length > 1) stop("Several trees need a folder after --out");
fs.mkdirSync(single ? path.dirname(options.out) : options.out, { recursive: true });

for (const s of wanted) for (let k = seed; k < seed + count; k++) {
  const tree = TreeGenerator.grow(s.id, { seed: k, age, forest: options.forest });
  for (const detail of details) {
    const mesh = TreeGenerator.mesh(tree, { detail }), pictures = Object.fromEntries(TreeGenerator.texturesOf(mesh).map((f) => [f, fs.readFileSync(path.join(__dirname, "textures", f))]));
    const file = single ? options.out : path.join(options.out, `${s.id}-${k}${options.forest ? "-forest" : ""}${details.length > 1 ? `-${detail}` : ""}.glb`);
    fs.writeFileSync(file, TreeGenerator.glb(mesh, pictures));
    console.log(`${file}  ${mesh.height.toFixed(1)} m, ${mesh.triangles} triangles`);
  }
}
