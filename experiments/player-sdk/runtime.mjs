// Use the same verified WebGL build for the browser and the Node contracts.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { archives, checkVersion, defaultThree } from "./versions.mjs";

// r188's CJS entry delegates to Node's ESM loader. Its two prebuilt browser
// modules have only named imports and exports. Preserve their private scopes
// and expose exactly the entry's public names in our offline classic script.
function webgl(member) {
  const names="([A-Za-z0-9_$, ]+)";
  const expose=new RegExp("^export \\{ "+names+" \\};$","m");
  const fromCore=kind=>new RegExp("^"+kind+" \\{ "+names+" \\} from '\\./three\\.core\\.js';$","m");
  const core=member("build/three.core.js"), entry=member("build/three.module.js");
  if (!expose.test(core) || !expose.test(entry) || !fromCore("import").test(entry) || !fromCore("export").test(entry))
    throw new Error("Review Three.js browser module boundaries");
  return '"use strict";\nconst core=(()=>{\n'+core.replace(expose,"return { $1 };")+"\n})();\n"+
    "(()=>{\n"+entry.replace(fromCore("import"),"const { $1 } = core;")
      .replace(fromCore("export"),"for (const key of '$1'.split(', ')) exports[key]=core[key];")
      .replace(expose,"Object.assign(exports,{ $1 });")+"\n})();";
}

export function loadThree(out,version=defaultThree) {
  checkVersion(version);
  const archive=resolve(out,"three-"+version+".tgz");
  if (!existsSync(archive)) execFileSync("npm",["pack","three@"+version,"--registry=https://registry.npmjs.org","--ignore-scripts","--silent"],{cwd:out});
  const pkg=readFileSync(archive);
  if (createHash("sha512").update(pkg).digest("base64")!==archives[version])
    throw new Error("Unexpected Three.js archive for "+version);
  const member=name=>execFileSync("tar",["-xzOf","-","package/"+name],{
    input:pkg,encoding:"utf8",maxBuffer:5*1024*1024
  });
  const meta=JSON.parse(member("package.json"));
  if (meta.name!=="three" || meta.version!==version) throw Error("Unexpected Three.js package");
  const code=webgl(member);
  const license="/* "+member("LICENSE")+" */\n";
  writeFileSync(resolve(out,"three.cjs"),license+code);
  return {member,script:license+"const THREE = (() => { const exports = {};\n"+code+"\nreturn exports; })();"};
}
