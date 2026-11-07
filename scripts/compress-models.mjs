// Recompress the shipped GLBs with gltfpack: meshopt geometry + WebP textures.
// The native gltfpack build is required for texture compression; the npm/WASM
// build does not include WebP or BasisU support.
//
//   $env:GLTFPACK='C:\path\to\gltfpack.exe'
//   npm run compress:models
//
// Files that would grow are left alone. The asset manifest is refreshed after.
import {spawnSync} from 'node:child_process';
import {copyFile, mkdir, readFile, readdir, rm, stat, writeFile} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const models=resolve(root,'public/models');
const manifest=resolve(models,'manifest.json');
const gltfpack=process.env.GLTFPACK||'gltfpack';
const staging=resolve(tmpdir(),'d8x-gltfpack');
await mkdir(staging,{recursive:true});

const probe=spawnSync(gltfpack,['-v'],{encoding:'utf8'});
if(probe.error){console.error(`Could not run gltfpack (${gltfpack}). Set GLTFPACK to the native binary.`);process.exit(1)}

const files=(await readdir(models)).filter(name=>name.endsWith('.glb')).sort();
let before=0,after=0,changed=0;
for(const file of files){
  const input=join(models,file),output=join(staging,file);
  const oldSize=(await stat(input)).size;
  before+=oldSize;
  const source=await readFile(input);
  let extensions=[];
  try{
    const jsonLength=source.readUInt32LE(12);
    extensions=JSON.parse(source.subarray(20,20+jsonLength).toString()).extensionsUsed??[];
  }catch{}
  if(extensions.includes('EXT_meshopt_compression')||extensions.includes('EXT_texture_webp')){
    after+=oldSize;continue;
  }
  const result=spawnSync(gltfpack,['-i',input,'-o',output,'-cc','-tw','-tq','10'],{encoding:'utf8'});
  if(result.status!==0){console.warn(`skip ${file}: ${(result.stderr||'').trim()}`);after+=oldSize;continue}
  const newSize=(await stat(output)).size;
  if(newSize<oldSize){await copyFile(output,input);after+=newSize;changed++}
  else{after+=oldSize}
}
await rm(staging,{recursive:true,force:true});

if(await stat(manifest).then(()=>true,()=>false)){
  const data=JSON.parse(await readFile(manifest,'utf8'));
  for(const entry of data)entry.bytes=(await stat(join(models,entry.file))).size;
  await writeFile(manifest,JSON.stringify(data,null,2)+'\n');
}

console.log(`${changed}/${files.length} models recompressed: ${(before/1048576).toFixed(2)} MB -> ${(after/1048576).toFixed(2)} MB (${Math.round(after/before*100)}%)`);
