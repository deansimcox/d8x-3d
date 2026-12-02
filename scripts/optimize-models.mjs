// Rebuilds the shipped GLBs from the pristine copies in assets/originals/models.
//
// Pipeline: drop unused animation clips, dedupe/prune, resample animation,
// convert textures to WebP (capped at 1024px), quantize vertex attributes and
// apply EXT_meshopt_compression. drei's useGLTF registers MeshoptDecoder, and
// KHR_mesh_quantization is supported by three, so no loader changes are needed.
//
// Run with `npm run models:optimize`. To add a model, drop the original GLB in
// assets/originals/models, add it to the scene, then run the script.

import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  dedup,
  meshopt,
  prune,
  quantize,
  resample,
  textureCompress,
} from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = resolve(import.meta.dirname, '..');
const SOURCE = join(ROOT, 'assets/originals/models');
const PUBLIC = join(ROOT, 'public/models');
const ROBIN = join(ROOT, 'src/assets/americanRobin.glb');

// Clips referenced by src/world/*.tsx. Anything not listed is never played.
const KEEP_ANIMATIONS = {
  woodlandDeer: ['Eating', 'Walk'],
  americanRobin: ['A_Idle_01', 'A_Hop_01', 'A_Preen_01'],
};

// Textures larger than this are only ever seen at arm's length.
const TEXTURE_LIMIT = { familySwing: 512 };
const DEFAULT_TEXTURE_LIMIT = 1024;

const io = new NodeIO()
  .setLogger(new Logger(Logger.Verbosity.WARN))
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });

const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;

async function optimize(input, output) {
  const name = basename(input, '.glb');
  const doc = await io.read(input);
  const root = doc.getRoot();

  const keep = KEEP_ANIMATIONS[name];
  let removed = 0;
  if (keep) {
    for (const clip of root.listAnimations()) {
      if (!keep.includes(clip.getName())) {
        clip.dispose();
        removed++;
      }
    }
  }

  const limit = TEXTURE_LIMIT[name] ?? DEFAULT_TEXTURE_LIMIT;
  await doc.transform(
    dedup(),
    prune(),
    resample(),
    textureCompress({
      encoder: sharp,
      targetFormat: 'webp',
      resize: [limit, limit],
      quality: 82,
    }),
    quantize(),
    meshopt({ encoder: MeshoptEncoder, level: 'high' }),
  );

  await io.write(output, doc);
  const before = (await stat(input)).size;
  const after = (await stat(output)).size;
  return { name, before, after, removed };
}

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;

// Keep the manifest's provenance fields; sizes are refreshed below.
let manifest = [];
try {
  manifest = JSON.parse(await readFile(join(PUBLIC, 'manifest.json'), 'utf8'));
} catch {
  // First run: the manifest is generated from whatever the GLBs contain.
}

const files = (await readdir(SOURCE).catch(() => null))?.filter((file) => file.endsWith('.glb'));
if (!files?.length) {
  console.error(
    'No originals found in assets/originals/models.\n' +
    'Restore the uncompressed GLBs from git history (`git log -- public/models`) before running this script.',
  );
  process.exit(1);
}
const totals = { before: 0, after: 0 };

console.log('Optimising models\n');
for (const file of files) {
  const name = basename(file, '.glb');
  const target = name === 'americanRobin' ? ROBIN : join(PUBLIC, file);
  const result = await optimize(join(SOURCE, file), target);
  totals.before += result.before;
  totals.after += result.after;
  const clips = result.removed ? `, ${result.removed} unused clips removed` : '';
  console.log(`${name.padEnd(26)} ${kb(result.before).padStart(8)} -> ${kb(result.after).padStart(7)}${clips}`);
}

const byFile = new Map(manifest.map((entry) => [entry.file, entry]));
const entries = [];
for (const file of files.sort()) {
  if (file === 'americanRobin.glb') continue;
  const original = byFile.get(file) ?? { file };
  entries.push({ ...original, file, bytes: (await stat(join(PUBLIC, file))).size });
}
await writeFile(join(PUBLIC, 'manifest.json'), JSON.stringify(entries, null, 2) + '\n');

console.log(
  `\n${files.length} models: ${kb(totals.before)} -> ${kb(totals.after)} ` +
  `(${Math.round((1 - totals.after / totals.before) * 100)}% smaller)`,
);
