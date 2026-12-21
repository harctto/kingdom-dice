import { T, Sculpt, gold, brass, ink, iron, pi, save } from './sculpt.mjs';
import { readFileSync } from 'node:fs';

// Copy only the rest transforms and hierarchy, keeping all existing animation tracks compatible.
const source = readFileSync(new URL('../../client/public/assets/chars/Knight.glb',import.meta.url));
const { nodes } = JSON.parse(source.subarray(20,20+source.readUInt32LE(12)));
const metal = {finish:'metal'}, satin={finish:'satin'};
// Keep the original rig asset names. Costumes correspond to knight, hunter,
// mage and archer in shared/emotes.ts, independent of territory colours.
const classes = {
  Knight: ['#254d9f','#172e56','#9baec7','#326eda','#e99861'],
  Barbarian: ['#704026','#442b23','#291e21','#df972c','#d78a58'],
  Mage: ['#7835ad','#411965','#844124','#fa9e39','#f3ae80'],
  Rogue: ['#398342','#16432a','#f2b647','#68ba45','#ffbd87'],
};

function hero(name,[cloth,shade,hair,gem,skin]) {
  const joints = new Map();
  const root = new T.Group();
  root.name = name;
  function joint(index) {
    const n = nodes[index], o = new T.Group();
    o.name=n.name;
    if(n.translation)o.position.fromArray(n.translation);
    if(n.rotation)o.quaternion.fromArray(n.rotation);
    if(n.scale)o.scale.fromArray(n.scale);
    joints.set(o.name,o);
    for(const child of n.children??[])o.add(joint(child));
    return o;
  }
  root.add(joint(nodes.findIndex(n=>n.name==='root')));
  root.updateMatrixWorld(true);
  function wear(joint, sculpt) {
    const b = joints.get(joint);
    const obj = sculpt.group('Costume_'+joint.replace('.','_'));
    // Model in rest space, then bind each rigid part to its own joint.
    obj.traverse(o=>{if(o.isMesh)o.geometry.applyMatrix4(b.matrixWorld.clone().invert())});
    b.add(obj);
  }
  const knight=name==='Knight', hunter=name==='Barbarian', mage=name==='Mage';
  const coat=new Sculpt();
  coat.drum(cloth,[0,.87,0],.315,.247,.51,{scale:[1,1,.82]});
  coat.drum(shade,[0,.72,-.19],.28,.39,.81,{scale:[1,1,.52],rot:[.24,0,0]});
  coat.drum(gold,[0,1.14,0],.29,.325,.086,metal);
  coat.ball(gem,[0,1.11,.305],[.086,.107,.05],satin);
  coat.drum(hunter?'#fff0c3':cloth,[0,1.19,0],.32,.4,.1);
  coat.box(knight?'#a9c7de':shade,[0,.94,.166],[.41,.26,.115],{bevel:.05});
  coat.box(gold,[0,.96,.241],[.116,.116,.028],{rot:[0,0,pi/4],...metal});
  if (hunter) {
    for(let i=0;i<12;i++){
      const a=i*pi/6;
      coat.ball(i%2?'#c0a184':'#d4b99c',[.351*Math.sin(a),1.142,.32*Math.cos(a)],[.14,.138,.126],{n:8,rows:6});
    }
  }
  if (name==='Rogue') coat.box('#744525',[0,.96,.273],[.097,.622,.045],{rot:[0,0,-.71]});
  wear('chest',coat);
  const tunic=new Sculpt();
  tunic.drum(cloth,[0,.55,0],.24,.315,.28,{scale:[1,1,.84]});
  tunic.drum(shade,[0,.455,0],.31,.324,.07,{scale:[1,1,.86]});
  tunic.drum('#452630',[0,.68,0],.267,.273,.115);
  tunic.box(gold,[0,.68,.27],[.157,.12,.046],metal);
  wear('spine',tunic);
  for (const s of [-1,1]) {
    const suffix=s>0?'.l':'.r';
    const arm=new Sculpt(), fore=new Sculpt(), fist=new Sculpt();
    arm.rod(hunter?skin:cloth,[s*.21,1.107,0],[s*.49,1.107,-.01],.102);
    arm.ball(knight?'#8caace':cloth,[s*.292,1.118,0],[.169,.155,.159],satin);
    arm.rod(gold,[s*.38,1.107,0],[s*.411,1.107,0],.14,metal);
    fore.rod(shade,[s*.417,1.107,-.01],[s*.74,1.107,0],.101);
    fore.rod(knight?hair:cloth,[s*.51,1.107,0],[s*.71,1.107,0],.122,{tip:.103});
    fore.rod(gold,[s*.679,1.107,0],[s*.723,1.107,0],.114,metal);
    fist.ball('#512e26',[s*.80,1.07,0],[.13,.135,.124]);
    fist.ball('#774733',[s*.789,1.112,.096],[.064,.065,.052]);
    wear('upperarm'+suffix,arm); wear('lowerarm'+suffix,fore); wear('hand'+suffix,fist);
    const x=.171*s, thigh=new Sculpt(), leg=new Sculpt(), boot=new Sculpt();
    thigh.drum(ink,[x,.401,0],.116,.102,.268);
    leg.drum('#52312d',[x,.243,0],.124,.107,.227);
    leg.drum(brass,[x,.303,0],.134,.132,.058);
    boot.box('#482834',[x,.11,.046],[.24,.21,.39],{bevel:.074});
    boot.box(ink,[x,.039,.053],[.256,.073,.404],{bevel:.026});
    wear('upperleg'+suffix,thigh);wear('lowerleg'+suffix,leg);wear('foot'+suffix,boot);
  }
  const h=new Sculpt();
  // Carved toy faces, narrow chin and broad brows.
  h.ball(skin,[0,1.654,.045],[.464,.416,.42],{n:24,rows:16});
  for (const s of [-1,1]) {
    h.ball(skin,[s*.435,1.601,.047],[.09,.118,.062]);
    h.ball(ink,[s*.179,1.649,.429],[.047,.081,.03],satin);
    h.ball('#ffffff',[s*.166,1.682,.455],[.015,.022,.009]);
    h.ball('#eb8a6e',[s*.285,1.534,.365],[.067,.031,.015]);
    h.box(hunter?hair:ink,[s*.175,1.766,.434],[.155,.038,.033],{rot:[0,0,s*.16],bevel:.01});
  }
  h.ball('#b95135',[0,1.491,.431],[.052,.017,.012]);
  if(knight){
    // Steel sallet, cheek plates, brass brow and swept horsehair crest.
    h.ball(iron,[0,1.753,-.096],[.547,.523,.5],satin);
    h.drum('#91b4dc',[0,1.951,0],.448,.552,.29,{n:20,...metal});
    h.ball('#aec8e2',[0,2.067,0],[.47,.274,.47],{n:20,...metal});
    h.drum(gold,[0,1.832,0],.562,.573,.062,{n:20,...metal});
    h.box(gold,[0,2,.506],[.098,.356,.065],{rot:[-.26,0,0],...metal});
    for(const s of [-1,1]){
      h.box(hair,[.433*s,1.584,.179],[.177,.466,.384],{bevel:.069,rot:[0,s*.2,s*.12],...metal});
      h.ball(gold,[s*.526,1.704,.156],[.065,.099,.099],metal);

    }
    h.box('#7495b9',[0,1.379,.368],[.61,.222,.14],{bevel:.06,...metal});
    for(let i=-2;i<=2;i++)h.box(ink,[i*.092,1.388,.443],[.031,.116,.021]);
    h.drum(gold,[0,2.349,0],.102,.127,.128,metal);
    h.ball(gem,[0,2.46,-.162],[.112,.172,.334],{rot:[.15,0,0]});
    h.ball('#163883',[0,2.341,-.416],[.096,.24,.122],{rot:[.37,0,0]});
  } else if(hunter){
    h.ball(hair,[0,1.748,-.126],[.53,.466,.476]);
    h.ball(hair,[0,1.423,.22],[.434,.294,.259]);
    h.ball('#352325',[0,1.338,.393],[.219,.22,.13]);
    h.ball(hair,[0,1.964,-.07],[.526,.356,.498]);
    for(const s of [-1,1]){
      h.ball('#281919',[s*.131,1.495,.471],[.181,.076,.064],{rot:[0,0,-s*.26]});
      h.ball(hair,[s*.407,1.752,.17],[.114,.238,.148],{rot:[.31,0,s*.22]});
      h.ball('#392625',[s*.165,1.99,.288],[.325,.155,.156],{rot:[0,0,s*.34]});
      h.ball(hair,[s*.265,1.46,.302],[.134,.206,.126]);
    }
  } else if(mage) {
    h.ball(hair,[0,1.73,-.17],[.521,.47,.471]);
    for(const s of [-1,1]){
      h.ball(hair,[s*.398,1.57,.212],[.117,.281,.124]);
      h.hoop(gold,[s*.18,1.629,.471],.122,.015,metal);
      h.ball('#b96229',[s*.186,1.824,.388],[.222,.08,.069],{rot:[0,0,s*.22]});
    }
    h.box(brass,[0,1.63,.472],[.114,.026,.03]);
    h.drum(shade,[0,1.87,0],.674,.702,.079,{n:24});
    h.drum(gold,[0,1.846,0],.703,.706,.025,{n:24,...metal});
    h.drum(cloth,[0,2.102,0],.252,.524,.412,{n:16});
    h.drum(shade,[0,1.978,0],.469,.54,.131,{n:16});
    h.rod(cloth,[0,2.234,0],[.125,2.507,-.04],.277,{tip:.134,n:16});
    h.rod(cloth,[.105,2.498,-.04],[.402,2.578,-.113],.145,{tip:.004});
    h.ball(gold,[.4,2.55,-.115],[.058,.06,.058],metal);
    h.box(gold,[0,2.016,.516],[.173,.173,.051],{rot:[0,0,pi/4],...metal});
    h.box(gem,[0,2.016,.562],[.11,.11,.042],{rot:[0,0,pi/4],finish:'gem'});
  } else {
    h.ball(cloth,[0,1.767,-.099],[.554,.565,.51]);
    h.ball(shade,[0,1.936,.209],[.485,.241,.307]);
    for(const s of [-1,1]){
      h.ball(cloth,[s*.425,1.666,.179],[.121,.357,.215],{rot:[0,0,-s*.07]});
      h.ball(hair,[s*.166,1.929,.316],[.314,.139,.216],{rot:[0,0,s*.31]});
      h.rod(skin,[s*.413,1.605,.169],[s*.719,1.822,.138],.116,{tip:.005});
      h.rod('#df8b57',[s*.473,1.622,.237],[s*.651,1.761,.19],.052,{tip:.004});
      h.ball(gold,[s*.509,1.558,.229],[.042,.062,.041],metal);
      h.ball(hair,[s*.371,1.575,.289],[.072,.245,.086],{rot:[0,0,s*.075]});
    }
    h.ball(shade,[0,1.278,.102],[.416,.113,.206]);
    h.drum(gem,[0,1.26,0],.38,.398,.119,{scale:[1,1,1.13]});
    h.ball(gold,[-.31,1.326,.377],[.072,.072,.063],metal);
  }
  wear('head',h);
  return root;
}
for (const [name,colors] of Object.entries(classes)) await save(name,hero(name,colors));
