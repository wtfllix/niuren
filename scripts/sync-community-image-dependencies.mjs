// Lock the community image runtime to the already reviewed root Sharp dependency graph.
import fs from 'node:fs';
const root=new URL('../',import.meta.url);
const lock=JSON.parse(fs.readFileSync(new URL('package-lock.json',root)));
const packages={};
function resolve(name, from) {
  let parent=from;
  while(true) {
    const key=(parent ? parent+'/' : '')+'node_modules/'+name;
    if(lock.packages[key])return key;
    if(!parent)throw Error('Missing locked dependency '+name);
    parent=parent.slice(0,Math.max(0,parent.lastIndexOf('/')));
    if(parent.endsWith('/node_modules'))parent=parent.slice(0,-13);
  }
}
function add(key) {
  if(packages[key])return;
  const entry=structuredClone(lock.packages[key]);delete entry.dev;delete entry.devOptional;
  packages[key]=entry;
  for(const name of Object.keys({...entry.dependencies,...entry.optionalDependencies}))add(resolve(name,key));
}
add('node_modules/sharp');
fs.writeFileSync(new URL('deploy/community/image-dependencies.json',root),JSON.stringify({version:packages['node_modules/sharp'].version,packages},null,2)+'\n');
console.log(Object.keys(packages).length+' locked image dependencies');
