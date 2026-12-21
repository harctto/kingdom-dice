import { T, Sculpt, gold, brass, ink, wood, iron, pi, save } from './sculpt.mjs';

const library=new T.Group();
const ivory='#f6ddb0', stone='#b6a899', shadow='#756679', beam='#70392c', light='#ffbf54';
const metal={finish:'metal'}, face={rot:[pi/2,0,0]}, oct={n:8};
const livery={blue:'#2766be',red:'#c7303b',green:'#109569',yellow:'#f19c21'};
function model(name,s) { library.add(s.group(name)); }
function flag(c) {
  const p=new Sculpt();
  p.drum(iron,[0,.62,0],.03,.045,1.24,oct);
  p.drum(gold,[0,.082,0],.09,.14,.164,oct);
  p.drum(gold,[0,1.314,0],0,.083,.18,oct);
  const pennant=[[0,1.19],[.67,1.13],[.49,.95],[.69,.77],[0,.84]];
  p.plate(c,pennant,-.023,.046);
  for(const z of [-.03,.03]){
    p.box(gold,[.249,.992,z],[.159,.159,.014],{rot:[0,0,pi/4]});
    p.box('#fff6bb',[.249,.992,z*1.24],[.086,.086,.016],{rot:[0,0,pi/4]});
  }
  return p;
}
function spire(s,c,y,r,h) {
  for (let i=0;i<3;i++){
    const k=i/3;
    s.drum(c,[0,y+h*(k+1/6),0],r*(1-k-.334+.006),r*(1-k+.055),h*.344, {n:12});
    s.drum(i===0?gold:iron,[0,y+h*k,0],r*(1-k+.05),r*(1-k+.064),.044);
  }
  s.ball(gold,[0,y+h,0],[.083,.112,.083],oct);
}
function arch(s,x,y,z,r) {
  s.box(wood,[x,y+r*.65,z],[r*2,r*1.3,.058]);
  s.drum(wood,[x,y+r*1.24,z],r,r,.062,face);
  s.box(ink,[x,y+r*.65,z+.04],[r*1.52,r*1.3,.044]);
  s.drum(ink,[x,y+r*1.24,z+.04],r*.76,r*.76,.045,face);
  for(const side of [-1,1])s.box(brass,[x+r*.35*side,y+r*.68,z+.077],[r*.51,r*1.3,.052]);
}
function windowPane(s,x,y,z) {
  s.box(wood,[x,y,z],[.265,.36,.08]);
  s.box(light,[x,y,z+.042],[.194,.285,.026]);
  s.box(beam,[x,y,z+.066],[.026,.29,.021]);
  s.box(ivory,[x,y-.19,z+.036],[.31,.062,.14]);
}
function tower(c, banner=true) {
  const s=new Sculpt();
  s.drum(shadow,[0,.125,0],.75,.83,.25);
  s.drum(stone,[0,1,0],.575,.722,1.7);
  s.drum('#e4d7bd',[0,1.036,0],.604,.675,.96);
  for (const y of [.4,1.477,1.69])s.drum(shadow,[0,y,0],y<1?.723:.639,y<1?.731:.625,.074);
  for(let i=0;i<8;i++){
    const w=new Sculpt();
    w.box(iron,[0,1.174,.625],[.114,.374,.06],{rot:[-.074,0,0]});
    w.box(light,[0,1.194,.658],[.044,.25,.02]);
    w.box(ivory,[0,1.949,.642],[.333,.266,.203],{bevel:.04});
    s.put(w,[0,0,0],[0,i*pi/4,0]);
  }
  s.drum(ivory,[0,1.792,0],.789,.678,.2);
  spire(s,c,2,.779,1.064);
  if(banner)s.put(flag(c),[0,2.912,0],[0,.18,0],.748);
  return s;
}
function cottage(c) {
  const s=new Sculpt();
  s.box(shadow,[0,.109,0],[1.79,.218,1.545],{bevel:.058});
  s.box(ivory,[0,.659,0],[1.6,1,1.37]);
  s.plate(ivory,[[-.793,1.15],[.793,1.15],[0,1.963]],-.68,1.36);
  for(const x of [-.75,-.315,.315,.75]) s.box(beam,[x,.68,0],[.09,1.024,1.44]);
  for(const side of [-1,1]){
    windowPane(s,.536*side,.71,.694);
    const wing=new Sculpt();
    wing.box(beam,[0,0,0],[1.432,.125,1.774]);
    for(let j=0;j<4;j++) wing.box(c,[-.51+.339*j,.089,0],[.37,.104,1.79],{rot:[0,0,-.1]});
    s.put(wing,[.462*side,1.506,0],[0,0,-side*pi/4]);
    for(const z of [-.28,.28])s.box(beam,[.803*side,.69,z],[.071,.965,.09]);
  }
  s.box(wood,[0,1.128,0],[1.69,.126,1.438]);
  s.box(brass,[0,2.054,0],[.14,.138,1.87],{rot:[0,0,pi/4]});
  s.box(stone,[.484,1.817,-.207],[.245,.763,.265]);
  s.box(shadow,[.484,2.176,-.207],[.321,.115,.331]);
  s.drum(wood,[0,1.44,.701],.169,.169,.074,face);
  s.drum(light,[0,1.44,.745],.118,.118,.042,face);
  arch(s,0,.15,.701,.268);
  return s;
}
function keep(c) {
  const s=new Sculpt();
  s.box(stone,[0,.71,0],[1.78,1.42,1.31],{bevel:.096});
  s.box(ivory,[0,1.45,0],[1.914,.187,1.392]);
  arch(s,0,.006,.65,.443);
  for(let i=-2;i<=2;i++)s.box(ivory,[i*.375,1.591,.593],[.233,.22,.2]);
  s.put(tower(c),[0,.59,-.297],[0,0,0],.906);
  for(const side of [-1,1])s.put(tower(c,false),[side*.828,0,.292],[0,0,0],.613);
  return s;
}
for(const [id,c] of Object.entries(livery)){
  model('flag_'+id,flag(c));
  model('home_'+id,cottage(c));
  model('keep_'+id,keep(c));
  model('turret_'+id,tower(c));
}
{
  const s=new Sculpt();
  s.drum(shadow,[0,.12,0],1.08,1.14,.24);
  s.drum(ivory,[0,.893,0],.81,1.008,1.387);
  s.drum(beam,[0,1.532,0],.942,.961,.176);
  spire(s,'#be3931',1.61,1.076,.944);
  arch(s,0,.208,.94,.234);
  // Local origin at the axle lets the sails turn without moving the tower.
  const rotor=new Sculpt();
  s.drum(iron,[0,1.78,1.004],.114,.114,.42,face);
  for(let k=0;k<4;k++){
    const wing=new Sculpt();
    wing.box(wood,[0,.839,0],[.077,1.674,.091]);
    wing.box('#fff4bd',[.163,.998,0],[.274,1.162,.048]);
    for(let j=0;j<5;j++)wing.box(brass,[.162,.476+j*.266,.028],[.313,.052,.048]);
    rotor.put(wing,[0,0,0],[0,0,pi*.17+k*pi/2]);
  }
  rotor.drum(gold,[0,0,.02],.18,.21,.25,face);
  rotor.drum(iron,[0,0,.152],.084,.1,.065,face);
  const mill=s.group('mill'), sails=rotor.group('millSails');
  sails.position.set(0,1.78,1.179);
  mill.add(sails);
  library.add(mill);
}
{
  const s=new Sculpt();
  s.drum(shadow,[0,.174,0],1.153,1.284,.348);
  s.drum('#d8c5ae',[0,.873,0],.97,1.044,1.141);
  s.drum(gold,[0,1.443,0],1.13,1.129,.125);
  for(let i=0;i<10;i++){
    const part=new Sculpt();
    part.box(iron,[0,.942,1],[.212,.666,.044]);
    part.box('#7fdbdb',[0,.942,1.032],[.123,.535,.044]);
    s.put(part,[0,0,0],[0,i*pi/5,0]);
  }
  s.ball('#294393',[0,1.451,0],[1.071,1.061,1.071],{finish:'satin',n:20,rows:12});
  s.drum(gold,[0,2.25,0],.692,.804,.123);
  const rings=new Sculpt();
  for(const a of [0,1.2])rings.hoop(gold,[0,0,0],.525,.046,{rot:[.2,a,.28],n:24,...metal});
  rings.ball('#4ecbdc',[0,0,0],[.265,.265,.265],{finish:'gem'});
  rings.ball('#ffbe53',[.53,.05,0],[.081,.081,.081],metal);
  arch(s,0,.304,1.016,.319);
  const dome=s.group('orrery'), sphere=rings.group('starRings');
  sphere.position.set(0,2.717,0);
  dome.add(sphere);
  library.add(dome);
}
{
  const s=cottage('#149768');
  for(let i=-3;i<=3;i++)s.box(i%2===0?'#fff1c4':'#d43639',[i*.22,1.034,1.103],[.221,.09,.764],{rot:[.317,0,0]});
  for(const x of [-.69,.69])s.drum(wood,[x,.5,1.416],.036,.046,.99);
  s.box(wood,[0,.235,1.313],[1.334,.47,.427]);
  for(let i=0;i<9;i++)s.ball(['#df3c2c','#8dbf32','#ffd55a'][i%3],[-.554+.137*i,.51,1.349],[.09,.091,.09],{n:6,rows:4});
  model('market',s);
}
{
  const s=new Sculpt();
  s.box('#756275',[0,.34,0],[2,.68,.552]);
  s.box(stone,[0,.662,0],[2,.126,.656]);
  for(let i=0;i<4;i++)s.box('#d2c4ab',[-.75+i*.5,.823,0],[.291,.28,.465],{bevel:.028});
  for (const d of [-1,1])for(let i=0;i<3;i++)s.box('#aa8e80',[d*.501,.145+i*.182,0],[.952,.147,.576]);
  model('wall',s);
}
{
  const s=new Sculpt();
  for(let i=-8;i<=8;i++) {
    const y=.17-.0036*i*i;
    s.box(i%2?'#ae6740':'#b97b4d',[0,y,i*.41],[2.78,.187,.397]);
    for(const x of [-1.29,1.29]){
      s.box(beam,[x,y+.247,i*.41],[.131,.104,.427]);
      if(i%4===0){
        s.box(wood,[x,y-.58,i*.41],[.221,2.126,.221]);
        s.box(gold,[x,y+.455,i*.41],[.251,.06,.251]);
      }
    }
  }
  model('bridge',s);
}
{
  const s=new Sculpt();
  s.drum(iron,[0,.12,0],.116,.24,.24,oct);
  s.drum(iron,[0,.623,0],.053,.089,.881,oct);
  s.drum(brass,[0,1.1,0],.204,.125,.121,oct);
  s.drum('#ffdc72',[0,1.289,0],.19,.152,.291,{n:6,finish:'satin'});
  s.drum(iron,[0,1.501,0],.064,.247,.167,oct);
  s.ball(gold,[0,1.61,0],[.063,.091,.063],oct);
  model('lamp',s);
}
{
  const s=new Sculpt();
  s.drum(wood,[0,.35,0],.132,.188,.72,oct);
  for(const [i,c] of ['#144f46','#247359','#41a35b'].entries()){
    s.drum(c,[0,1.079+i*.611,0],.033,.95-i*.184,1.39,{n:9,angle:.2*i});
  }
  model('fir',s);
}
for(const [name,colors] of [['oak',['#548432','#80b442','#aed759']],['maple',['#b44728','#e97926','#ffb437']]]){
  const s=new Sculpt();
  s.drum(wood,[0,.724,0],.15,.262,1.45,oct);
  for(let i=0;i<5;i++){
    const a=i*2*pi/5, x=.565*Math.sin(a),z=.565*Math.cos(a);
    s.rod(wood,[0,.584,0],[x,1.397,z],.112,{n:6});
    s.add(new T.DodecahedronGeometry(.71),colors[i%2],[x,1.566+(i%2)*.31,z],{rot:[0,a,.33]});
  }
  s.add(new T.DodecahedronGeometry(.908),colors[2],[0,2.25,0]);
  model(name,s);
}
{
  const s=new Sculpt();
  for(let i=0;i<4;i++){
    s.add(new T.DodecahedronGeometry(.31),'#357841',[(i-1.5)*.352,.241,0]);
    for(let j=0;j<3;j++)s.add(new T.IcosahedronGeometry(.074),['#fff0af','#ff6960','#ffd844'][j],[(i-1.5)*.352+.123*(j-1),.518-.067*Math.abs(j-1),j*.109-.112]);
  }
  model('roses',s);
}
{
  const s=new Sculpt();
  s.drum('#713e25',[0,.08,0],.503,.301,.332,{n:8,scale:[1,1,2.32]});
  s.drum('#bc793f',[0,.228,0],.524,.524,.114,{n:8,scale:[1,1,2.32]});
  s.drum(wood,[0,1,0],.033,.062,1.737,oct);
  s.plate('#fff0bd',[[.052,.524],[.052,1.78],[.89,.524]],-.02,.04);
  s.plate('#b63239',[[-.067,.524],[-.067,1.584],[-.516,.524]],-.02,.04);
  for(const d of [-1,1]) s.rod(gold,[0,1.78,0],[0,.295,d*1.08],.013);
  model('skiff',s);
}
{
  const s=new Sculpt();
  for(let i=0;i<10;i++){
    const x=Math.sin(i*4.1)*.28,z=Math.cos(i*3.1)*.22;
    s.rod(i%2?'#86ac3e':'#539744',[x,-.12,z],[x*1.54,.27+.057*(i%5),z*1.32],.065,{tip:.006,n:5});
    if(i%3===0){
      s.rod('#99bc48',[x,-.06,z],[x,.66,z],.017);
      s.drum('#9a5429',[x,.684,z],.047,.044,.207,{n:6});
    }
  }
  model('reeds',s);
}
{
  const s=new Sculpt();
  for(const [x,z,r] of [[0,0,.29],[.33,.23,.201],[-.31,.19,.17],[-.26,-.29,.13]]){
    s.drum('#619d41',[x,0,z],r,r,.034,{n:10});
  }
  for(let i=0;i<6;i++){
    const a=i*pi/3;
    s.ball(i%2?'#fff0c5':'#ff92ae',[Math.cos(a)*.08,.073,Math.sin(a)*.08],[.072,.081,.072],{n:6,rows:4});
  }
  s.ball('#ffd651',[0,.121,0],[.065,.061,.065]);
  model('lilies',s);
}
{
  const s=new Sculpt();
  s.drum('#485567',[0,.8,0],.664,1.965,1.6,{n:7});
  s.drum('#6a8189',[0,1.61,0],.012,.939,1.622,{n:7});
  s.drum('#e0f2ec',[0,2.207,0],0,.314,.532,{n:7});
  model('peak',s);
}
{
  const s=new Sculpt();
  for(const [x,y,r] of [[-1,0,.732],[0,.34,1.02],[1,0,.612]])s.ball('#fff6de',[x,y,0],[r,r*.6,r*.779],{n:8,rows:5});
  model('cloud',s);
}
await save('kingdom',library);
