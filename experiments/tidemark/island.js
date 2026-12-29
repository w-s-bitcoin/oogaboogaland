// Tidemark. All scenery is local procedural geometry. Batch static instances by shape.
function makeIsland(scene) {
  "use strict";
  const T = THREE, tau = Math.PI * 2;
  let seed = 637;
  function rnd() {
    seed = Math.imul(seed, 1664525) + 1013904223 >>> 0;
    return seed / 4294967296;
  }
  const pick = a => a[Math.floor(rnd() * a.length)];
  scene.fog = new T.FogExp2(0xffe6ca, 0.021);
  const sky = new T.Mesh(new T.SphereGeometry(118, 32, 20), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false,
    vertexShader: `varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec3 v;
      void main(){
        vec3 d=normalize(v);
        float s=distance(d,normalize(vec3(.365,.148,-1.)));
        vec3 c=mix(vec3(1.,.73,.44),vec3(.26,.68,.80),smoothstep(-.04,.27,d.y));
        c=mix(c,vec3(.045,.24,.58),smoothstep(.22,.67,d.y));
        c+=vec3(1.,.56,.27)*(.25*exp(-5.*s)+.5*exp(-14.*s));
        c=mix(c,vec3(1.,.95,.71),1.-smoothstep(.057,.059,s));
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`
  }));
  scene.add(sky);
  scene.add(new T.HemisphereLight(0xfff5e7, 0xffd4c8, 1.82));
  const light = new T.DirectionalLight(0xffedd1, 2.03);
  light.position.set(9, 14, 6);
  light.castShadow = true;
  light.shadow.mapSize.set(1536, 1536);
  light.shadow.normalBias = 0.014;
  light.shadow.bias = -0.0004;
  Object.assign(light.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 0.1, far: 42 });
  scene.add(light);
  const objects = new Map(), shape = new T.Object3D();
  const cube = new T.BoxGeometry(), rock = new T.DodecahedronGeometry(1), oct = new T.OctahedronGeometry(1);
  const drum = new T.CylinderGeometry(1, 1, 1, 12), cone = new T.ConeGeometry(1, 1, 7);
  const mat = new T.MeshLambertMaterial({ flatShading: true });
  function put(geo, color, x, y, z, w, h, d, ry = 0, rz = 0, rx = 0) {
    if (!objects.has(geo)) objects.set(geo, []);
    shape.position.set(x, y, z);
    shape.rotation.set(rx, ry, rz, "YXZ");
    shape.scale.set(w, h, d);
    shape.updateMatrix();
    objects.get(geo).push({ matrix: shape.matrix.clone(), color: new T.Color(color) });
  }
  function pole(color, x, y, z, r, h) { put(drum, color, x, y, z, r, h, r); }
  function merge() {
    for (const [geo, rows] of objects) {
      const group = new T.InstancedMesh(geo, mat, rows.length);
      for (let i = 0; i < rows.length; i++) {
        group.setMatrixAt(i, rows[i].matrix);
        group.setColorAt(i, rows[i].color);
      }
      group.castShadow = group.receiveShadow = true;
      scene.add(group);
    }
    objects.clear();
  }
  function mesh(parent, geo, color, x, y, z, glow = false) {
    const obj = new T.Mesh(geo, glow ? new T.MeshBasicMaterial({ color }) : new T.MeshLambertMaterial({ color, flatShading: true }));
    obj.position.set(x, y, z);
    obj.castShadow = !glow;
    parent.add(obj);
    return obj;
  }
  // The shoreline shifts with the waves. Distant shoals fade into the horizon.
  const sea = new T.Mesh(new T.PlaneGeometry(190, 190, 190, 190), new T.ShaderMaterial({
    uniforms: { t: { value: 0 } },
    vertexShader: `uniform float t; varying vec3 p;
      void main(){
        p=(modelMatrix*vec4(position,1.)).xyz;
        p.y+=.07*sin(1.6*p.x+t)*cos(1.1*p.z+t);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `uniform float t; varying vec3 p;
      void main(){
        float depth=length(p.xz);
        float wave=sin(p.z*10.+sin(p.x*1.8+t)+sin(p.z*3.1+t))+cos(5.7*p.z-2.*t+p.x*.8);
        float fresnel=smoothstep(7.,32.,depth);
        vec3 c=mix(vec3(.024,.61,.57),vec3(.012,.23,.41),fresnel);
        c+=.027*wave;
        c=mix(c,vec3(.80,1.,.94),.56*smoothstep(1.78,1.93,wave));
        float sun=abs((p.x-cameraPosition.x)+.365*(p.z-cameraPosition.z));
        c+=vec3(1.,.68,.32)*exp(-sun*.48)*(.23+max(0.,wave))*fresnel;
        gl_FragColor=vec4(mix(c,vec3(1.,.79,.62),smoothstep(18.,74.,depth)),1.);
        #include <colorspace_fragment>
      }`
  }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -0.82;
  scene.add(sea);
  const stone = [0x384960, 0x50647a, 0x595d76, 0x415469], grass = [0x448446, 0x78a83a, 0xb1c951, 0x368452];
  const bark = 0x593339, vermilion = 0xb43621, gold = 0xffb830, tile = 0x193751;
  const bellZ = -4.4;
  function pine(x, y, z, s) {
    pole(bark, x, y + 0.65*s, z, s*0.11, 1.3*s);
    for (let i = 0; i < 3; i++) {
      const r = (0.87 - i*0.16)*s;
      put(cone, [0x164956,0x18635b,0x25816e][i], x,y+(1+i*0.53)*s,z,r,s*1.5,r,i);
    }
  }
  for (let i = 0; i < 48; i++) {
    const a = i * tau/48, r = 31 + rnd()*26, h = 3 + rnd()*14;
    const x = r*Math.cos(a), z = r*Math.sin(a);
    put(cone, pick([0x53738c,0x5a7893,0x607398]), x,h*0.29-1,z,8,h*1.4,9,a);
    if (h>11) put(cone, 0xffecd6, x,h*0.83-1,z,1.9,h*0.32,2.13,a);
    if (i%3 === 0) for (let j = 0; j < 5; j++) {
      put(rock,0xfff3dc,x+j*1.85,10+4*Math.sin(a*7)+rnd(),z,3.5,0.42+rnd()*0.82,1.4);
    }
  }
  for (let i = 0; i < 16; i++) {
    const a = i * tau/16, r = 16+rnd()*8, x = r*Math.cos(a), z = r*Math.sin(a);
    const h = 1+rnd()*2.4;
    put(rock,pick(stone),x,-0.9,z,2.8,h,2.7,a);
    if (i%2 === 0) for (let j = -1; j <= 1; j++) pine(x+j,h-1.6,z+rnd(),1+rnd());
  }
  // A striped lighthouse and distant boats give scale across the channel.
  const lx = 13.5, lz = -14.6;
  put(rock,0x41576a,lx,-1,lz,3.5,2.1,3.1);
  for (let i = 0; i < 5; i++) pole(i%2 ? vermilion : 0xffefca, lx,1.25+i*0.88,lz,0.92-i*0.08,0.9);
  pole(tile,lx,5.31,lz,1,0.22);
  pole(0xffca5a,lx,5.83,lz,0.62,0.9);
  for (let i = 0; i < 6; i++) pole(tile,lx+Math.cos(i*1.047)*0.63,5.83,lz+Math.sin(i*1.047)*0.63,0.06,1);
  put(cone,vermilion,lx,6.59,lz,1,0.82,1);
  pole(gold,lx,7.1,lz,0.06,0.64);
  for (const [x,z] of [[-9,-11],[9,1],[-13,5],[1,16]]) {
    put(rock,bark,x,-0.73,z,1.31,0.39,0.5);
    pole(bark,x,0.51,z,0.044,2.9);
    put(cone,0xfff1cb,x-0.36,0.72,z,0.78,2.1,0.19,0,-0.22);
    put(cone,0xe66b43,x+0.41,0.42,z,0.52,1.62,0.15,0,0.27);
  }
  // Grass shelf and stone walk, centred at (0,-2).
  pole(0x78a548,0,-0.44,-2,6.5,0.88);
  for (let i = 0; i < 62; i++) {
    const a = i * tau/62, x = Math.cos(a)*6.52, z = Math.sin(a)*6.52-2;
    if (z>2 && Math.abs(x)<2.8) continue;
    put(rock,pick(stone),x,-0.64,z,0.78,0.59+rnd()*0.74,0.96,a);
    put(rock,pick(grass),x*0.91,0.09,z*0.91-0.18,1.1,0.34+rnd()*0.34,1,a);
  }
  for (let i = 0; i < 16; i++) {
    const z = 3.05 - i * 0.57;
    for (let j = -1; j <= 1; j++) {
      put(cube,pick([0xc9b695,0xdec8a6,0xd9c6a9,0xe2ccac]),j*1.03+0.06*rnd(),0.008,z,1,0.08,0.538,rnd()*0.044);
    }
  }
  const planks = [0xb36942,0xb97a4d,0xd49257,0xbf7848,0xcf8b53];
  for (let i = 0; i < 14; i++) {
    const z = 3.54+i*0.42;
    put(cube,pick(planks),0,-0.01,z,4.73+rnd()*0.17,0.16,0.4);
    for (const s of [-1,1]) pole(0x694239,s*1.94,0.073,z,0.037,0.009);
  }
  function lamp(x,z,y) {
    pole(tile,x,y+0.08,z,0.29,0.16);
    pole(0xffb439,x,y+0.36,z,0.216,0.45);
    pole(0xffdf82,x,y+0.35,z,0.222,0.29);
    put(cone,tile,x,y+0.71,z,0.41,0.27,0.41);
    pole(gold,x,y+0.84,z,0.06,0.14);
  }
  for (const s of [-1,1]) {
    for (let j = 0; j < 3; j++) {
      const z = 3.61 + j*2.7;
      pole(bark,s*2.19,-0.26,z,0.162,2.08);
      for (let i = 0; i < 3; i++) pole(0xffd594,s*2.19,0.44+i*0.067,z,0.176,0.048);
      if (j !== 1) lamp(s*2.19,z,0.78);
    }
    for (const z of [-2.45,1.12]) {
      pole(0x506071,s*1.98,0.32,z,0.23,0.64);
      lamp(s*1.98,z,0.6);
    }
  }
  for (let i = 0; i < 1100; i++) {
    const x = rnd()*12-6, z = rnd()*12-8;
    if (Math.hypot(x,z+2)>6 || Math.abs(x)<1.59 || z>3.2 && Math.abs(x)<2.55) continue;
    const h = 0.1+rnd()*0.24;
    put(oct,pick(grass),x,h*0.38,z,0.055,h*0.7,0.064,rnd()*3,rnd()-0.5);
    if (i%4===0) put(rock,pick([0xffda4d,0xfff6cc,0xff7042,0xf57584]),x,h*0.94,z,0.1,0.085,0.1);
  }
  function tree(x,z,s,dir) {
    const colors = [0xcb4766,0xed6d85,0xff8594,0xff9ea2,0xffb3b0];
    put(drum,bark,x,1.27*s,z,0.254*s,2.8*s,0.27*s,0,dir*0.23);
    for (let j=0;j<4;j++) {
      const a = j*1.8, bx=x+Math.cos(a)*s*1.52-dir*0.32, bz=z+Math.sin(a)*s*1.4;
      put(drum,bark,x-dir*0.35+Math.cos(a)*0.73*s,2.53*s,z+Math.sin(a)*s*0.72,0.138*s,2.32*s,0.15*s,-a,-0.86);
      for (let k=0;k<14;k++) {
        const b = k*2.4, r = rnd()*1.52*s, y = 3.18 + rnd()*0.94 - r*0.1;
        put(rock,colors[Math.min(4,Math.max(0,Math.floor((y-3)*4.8)))],bx+Math.cos(b)*r,y*s,bz+Math.sin(b)*r,
          (0.7+rnd()*0.6)*s,0.69*s,(0.68+rnd()*0.43)*s,b);
      }
    }
    for (let i=0;i<31;i++) put(rock,pick(colors),x+6*rnd()-3,0.045,z+4*rnd()-2,0.073,0.017,0.042,rnd()*6);
  }
  tree(-4.31,-0.91,0.96,1);
  tree(4.7,-3.8,0.85,-1);
  tree(-3.9,-5.72,0.75,1);
  pine(4.52,0,0.7,0.92);
  pine(5.22,0,-0.65,0.7);
  // Carved timber belfry. Swing from its yoke when struck.
  for (const s of [-1,1]) {
    const x = s*1.72;
    pole(tile,x,0.24,bellZ,0.4,0.48);
    pole(vermilion,x,2.04,bellZ,0.237,3.51);
    for (const y of [0.48,0.64,2.98,3.55]) pole(gold,x,y,bellZ,0.255,0.084);
    put(cube,bark,x*0.89,3.27,bellZ,1.26,0.18,0.22,0,s*0.71);
    put(cube,vermilion,s*2.12,4.22,bellZ,1.65,0.26,0.76,0,s*0.18);
    put(cube,tile,s*2.12,4.4,bellZ,1.79,0.18,1.07,0,s*0.18);
    put(cube,gold,s*2.12,4.31,bellZ,1.79,0.043,1.08,0,s*0.18);
    pole(bark,s*2.35,3.45,bellZ,0.03,1.07);
    pole(0xff5634,s*2.35,2.93,bellZ,0.205,0.53);
    for (const y of [2.66,3.2]) pole(tile,s*2.35,y,bellZ,0.16,0.09);
    pole(gold,s*2.35,2.51,bellZ,0.031,0.26);
  }
  put(cube,vermilion,0,3.54,bellZ,4.49,0.24,0.41);
  put(cube,vermilion,0,4.08,bellZ,2.8,0.28,0.78);
  put(cube,tile,0,4.26,bellZ,2.79,0.18,1.08);
  put(cube,gold,0,4.17,bellZ,2.79,0.047,1.09);
  put(cube,tile,0,3.86,bellZ+0.47,0.54,0.78,0.15);
  put(oct,gold,0,3.86,bellZ+0.56,0.2,0.3,0.09);
  const bell = new T.Group();
  bell.position.set(0,3.46,bellZ);
  scene.add(bell);
  const profile = [[0,-0.23],[0.46,-0.29],[0.66,-0.52],[0.74,-1.24],[0.86,-1.55],[0.99,-1.64],[0.99,-1.78],[0.82,-1.78],[0.62,-0.81],[0,-0.81]];
  mesh(bell,new T.LatheGeometry(profile.reverse().map(p=>new T.Vector2(...p)),32),0xee9622,0,0,0);
  mesh(bell,new T.CylinderGeometry(0.085,0.085,2.12,8),bark,0,-0.92,0);
  mesh(bell,new T.IcosahedronGeometry(0.205,1),gold,0,-2.05,0);
  for (const [y,radius] of [[-0.52,0.68],[-0.66,0.697],[-1.26,0.755],[-1.64,0.986],[-1.77,0.994]]) {
    mesh(bell,new T.TorusGeometry(radius,0.039,6,32),0xffcd53,0,y,0).rotation.x = Math.PI/2;
  }
  for (let i=0;i<12;i++) {
    const a = i*tau/12;
    const gem = mesh(bell,oct,0xffd053,Math.sin(a)*0.722,-0.975,Math.cos(a)*0.722);
    gem.scale.set(0.103,0.202,0.105);
  }
  merge();
  const petals = new T.InstancedMesh(oct,new T.MeshBasicMaterial({ color:0xffbfba }),96);
  petals.frustumCulled = false;
  scene.add(petals);
  const echo = mesh(scene,new T.TorusGeometry(1,0.016,5,72),0xfff193,0,1.78,bellZ,true);
  echo.material.transparent = true;
  echo.rotation.x = Math.PI/2;
  function update(t, since, impact) {
    sea.material.uniforms.t.value = t;
    bell.rotation.x = since<5 ? Math.sin(6.7*since)*Math.exp(-since*1.02)*0.62*impact : 0;
    echo.visible = since<1.45;
    if (echo.visible) {
      echo.scale.setScalar(1+since*6*impact);
      echo.material.opacity = 1-since/1.45;
    }
    shape.scale.set(0.056,0.017,0.032);
    for (let i=0;i<petals.count;i++) {
      const h = (i*1.943+t*(0.57+0.13*Math.cos(i)))%5;
      shape.position.set(-5.6+Math.sin(i*8)*2.5+h*1.54,5.1-h,Math.cos(i*18)*6+Math.sin(i+t)*0.54);
      shape.rotation.set(i+t*2,i+t,i*3);
      shape.updateMatrix();
      petals.setMatrixAt(i,shape.matrix);
    }
    petals.instanceMatrix.needsUpdate = true;
  }
  return { update, bellZ };
}
