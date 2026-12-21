// Render UI icons from the shipped geometry. Requires Playwright and Chromium.
import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {DICE_IDS} from '../../shared/dice.ts';
const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args:['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  page.on('pageerror',e=>console.error(e.message));
  page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log(m.text().slice(0,180))});
  await page.route('http://workshop.test/**',route=>{
    const path = new URL(route.request().url()).pathname.slice(1);
    if(!path)return route.fulfill({contentType:'text/html',body:'<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>'});
    if(path.startsWith('three/'))return route.fulfill({path:resolve('node_modules',path),contentType:'text/javascript'});
    if(path.endsWith('.glb'))return route.fulfill({path:resolve('client/public/assets',path)});
    return route.abort();
  });
  await page.goto('http://workshop.test/');
  const icons=await page.evaluate(async ids=>{
    const T=await import('three');
    const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
    const {RoomEnvironment}=await import('three/addons/environments/RoomEnvironment.js');
    const renderer=new T.WebGLRenderer({alpha:true,antialias:true});
    renderer.setSize(512,512);
    renderer.toneMapping=T.ACESFilmicToneMapping; renderer.toneMappingExposure=.80;
    const scene=new T.Scene();
    scene.environment=new T.PMREMGenerator(renderer).fromScene(new RoomEnvironment(),.04).texture;
    scene.environmentIntensity=.6;
    scene.add(new T.HemisphereLight('#fff6df','#aabbdc',.88));
    for(const [xyz,color,power] of [[[-4,6,3],'#ffefd3',2.55],[[4,3,-5],'#ffe79e',2.2],[[2,1,2],'#c9e6ff',.46]]){
      const sun=new T.DirectionalLight(color,power);
      sun.position.set(...xyz);
      scene.add(sun);
    }
    const loader=new GLTFLoader(),cam=new T.PerspectiveCamera(27,1,.05,80);
    const general=await loader.loadAsync('anims/Rig_Medium_General.glb');
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=256;
    const ctx=canvas.getContext('2d');
    const out={};
    for (const id of ids){
      const model=(await loader.loadAsync('realm/'+id+'.glb')).scene;
      scene.add(model);
      if(id.startsWith('die-')){
        cam.position.set(2.24,2.89,2.99);
        cam.lookAt(0,0,0);
      }else{
        const mixer=new T.AnimationMixer(model);
        mixer.clipAction(general.animations.find(a=>a.name==='Idle_A')).play();
        mixer.update(.25);
        cam.position.set(.88,2.19,4.31);
        cam.lookAt(0,1.695,0);
      }
      renderer.render(scene,cam);
      ctx.clearRect(0,0,256,256);
      ctx.drawImage(renderer.domElement,0,0,256,256);
      out[id]=canvas.toDataURL('image/webp',.95).split(',')[1];
      scene.remove(model);
    }
    renderer.dispose();
    return out;
  },[...['plain',...DICE_IDS].map(id=>'die-'+id),'Knight','Barbarian','Mage','Rogue']);
  for(const [id,bytes] of Object.entries(icons))writeFileSync('client/public/assets/realm/'+id+'.webp',Buffer.from(bytes,'base64'));
}finally{await browser.close()}
