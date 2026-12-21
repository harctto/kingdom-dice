import { Sculpt, pi, save } from './sculpt.mjs';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Body, enamel, setting, pips, jewel, corner cut, signature metalwork.
const designs = {
  plain:     ['#b28550','#fff1cf','#d7a558','#321d20','#b5261f',.10,'classic'],
  golden:    ['#a54c0b','#ffbe23','#ffeb82','#592108','#c92b14',.09,'sun'],
  insurance: ['#286158','#f7f4cf','#d69e43','#0d6059','#12b99d',.13,'shield'],
  merchant:  ['#502617','#bd6639','#ffd078','#ffe9a5','#46e0bf',.06,'coffer'],
  builder:   ['#222f42','#dc851c','#ffe287','#302430','#7b251c',.055,'brick'],
  key:       ['#30415d','#b8d1e2','#f3bb41','#1d314a','#7933ac',.085,'key'],
  tycoon:    ['#211d2c','#322238','#ffbc4a','#ffdd77','#ff474c',.055,'crown'],
  oracle:    ['#463382','#482088','#fdd581','#fff3af','#4ef5ff',.14,'eye'],
  twin:      ['#753691','#da9dfd','#fff4fe','#602081','#d92cae',.14,'moon'],
  loaded:    ['#671e23','#be2821','#fe9642','#fff3b0','#ffc239',.045,'flame'],
  shield:    ['#112c62','#2259bc','#ffe398','#ffedaa','#80edff',.12,'shield'],
  thief:     ['#21152b','#382455','#a99ade','#f0d6ff','#ff497b',.065,'dagger'],
  frost:     ['#359acf','#a5efff','#eefaff','#155386','#2d79ac',.12,'snow'],
  swap:      ['#116463','#0a998c','#94fce4','#fffbcf','#ff8d33',.095,'arrows'],
  blockade:  ['#322637','#fdd24c','#302837','#241c29','#ba1c26',.04,'bars'],
  trap:      ['#2d3021','#425a36','#d28b51','#f5da96','#fb4c20',.07,'fangs'],
};
const axes = [[-pi/2,0,0],[0,0,0],[0,pi/2,0],[0,-pi/2,0],[0,pi,0],[pi/2,0,0]];
const spots = [
  [[0,0]], [[-1,1],[1,-1]], [[-1,1],[0,0],[1,-1]],
  [[-1,1],[1,1],[-1,-1],[1,-1]], [[-1,1],[1,1],[0,0],[-1,-1],[1,-1]],
  [[-1,1],[1,1],[-1,0],[1,0],[-1,-1],[1,-1]],
];
const metal = {finish:'metal'}, cut = {rot:[pi/2,0,0]};
function insignia(f, style, trim, jewel) {
  const line = (x,y,w,h,a=0,c=trim) => f.box(c,[x,y,.508],[w,h,.016],{rot:[0,0,a], ...metal});
  const ring = (r, y=0) => f.hoop(trim,[0,y,.511],r,.017,{n:24,...metal});
  const path = points => f.plate(trim,points,.499,.016,metal);
  const star = (n,inner,outer) => path(Array.from({length:n*2},(_,i)=>
    [Math.sin(pi*i/n)*(i%2?inner:outer),Math.cos(pi*i/n)*(i%2?inner:outer)]));
  switch(style) {
    case 'shield': path([[-.25,.17],[0,.26],[.25,.17],[.2,-.14],[0,-.30],[-.2,-.14]]);break;
    case 'coffer': ring(.23);ring(.28);break;
    case 'brick': for(const y of [-.21,.21])for(const x of [-.115,.115])line(x,y,.21,.07);break;
    case 'crown': path([[-.24,-.16],[-.31,.18],[-.14,.07],[0,.29],[.14,.07],[.31,.18],[.24,-.16]]);line(0,-.21,.46,.05);break;
    case 'key': ring(.18);line(0,-.22,.06,.20);line(.055,-.28,.14,.06);break;
    case 'sun': ring(.24);star(12,.18,.29);break;
    case 'eye': path([[-.32,0],[-.14,.15],[0,.19],[.14,.15],[.32,0],[.14,-.15],[0,-.19],[-.14,-.15]]);break;
    case 'moon': ring(.21);for(const x of [-.085,.085]) f.hoop(trim,[x,0,.51],.18,.018,metal);break;
    case 'flame': path([[-.22,-.10],[-.14,.19],[-.08,.1],[.02,.32],[.12,.05],[.20,.16],[.23,-.09],[0,-.28]]);break;
    case 'dagger': star(4,.13,.31);break;
    case 'snow': for(let i=0;i<3;i++)line(0,0,.61,.037,pi*i/3);break;
    case 'arrows': for (const d of [-1,1]) {line(0,d*.2,.46,.04);line(.2*d,.24*d,.14,.038,-.75);line(.2*d,.16*d,.14,.038,.75)}break;
    case 'bars': for (const d of [-1,1])for(let k=-1;k<=1;k++)line(d*.24,k*.18,.103,.11,-.5);break;
    case 'fangs': star(8,.2,.30);break;
    default: ring(.19);
  }
  f.drum('#2e1822',[0,0,.52],.14,.16,.025,{...cut,n:16});
  f.drum(jewel,[0,0,.542],.092,.135,.04,{...cut,n:10,finish:'gem'});
}
function die([body,face,trim,pip,jewel,r,style]) {
  const die = new Sculpt();
  die.add(new RoundedBoxGeometry(.974,.974,.974,3,r+.03),body,[0,0,0],metal);
  const panel = new Sculpt();
  function octagon(color,w,bevel,z,opts) {
    const a=w-bevel;
    panel.plate(color,[[-w,a],[-a,w],[a,w],[w,a],[w,-a],[a,-w],[-a,-w],[-w,-a]],z,.01,opts);
  }
  const w = .45-r*.57;
  octagon(trim,w,r,.482,metal);
  octagon(face,w-.023,r*.9,.491,{finish:'satin'});
  // Raised corner escutcheons, rails and pins.
  for (let i=0; i<4; i++) {
    const corner = new Sculpt();
    const k = w - r*.5;
    corner.box(trim,[k-.03,k-.03,.502],[.11,.033,.015],{...metal,rot:[0,0,-pi/4]});
    if (['coffer','bars','brick','key'].includes(style)) {
      for(const x of [-.24,0,.24]) corner.box(trim,[x,w-.041,.505],[.065,.03,.012],{...metal,rot:[0,0,.35]});
    } else if (style!=='classic') {
      corner.box(trim,[0,w-.038,.503],[.052,.052,.012],{...metal,rot:[0,0,pi/4]});
    }
    panel.put(corner,[0,0,0],[0,0,i*pi/2]);
  }
  for (const [i, coords] of spots.entries()) {
    const f = new Sculpt();
    f.put(panel,[0,0,0]);
    if(i===0) insignia(f,style,trim,jewel);
    else for (const [dx,dy] of coords) {
      const x=dx*.197, y=dy*.203;
      const sides = ['frost','oracle','thief','twin'].includes(style)?6:16;
      f.drum(body,[x,y,.504],.092,.103,.012,{...cut,n:sides});
      f.drum(trim,[x,y,.513],.084,.094,.015,{...cut,n:sides,...metal});
      f.drum(pip,[x,y,.52],.07,.074,.01,{...cut,n:sides,finish:'satin'});
    }
    die.put(f,[0,0,0],axes[i]);
  }
  return die;
}
for (const [id,design] of Object.entries(designs)) await save('die-'+id,die(design).group('Die_'+id));
