(function(){
'use strict';
var $=function(id){return document.getElementById(id)};
var chat=$('chat'),drop=$('drop'),file=$('file'),desc=$('desc'),goBtn=$('go'),mercyBtn=$('mercy'),copyBtn=$('copy');
var FAST=/[?&]fast/.test(location.search)||location.hash==='#selftest';
var currentCanvas=null,currentThumb='',busy=false,last=null,history=[],transcript=[];

function pick(a){return a[Math.floor(Math.random()*a.length)]}
function clamp(n,a,b){return Math.max(a,Math.min(b,n))}
function sleep(ms){return new Promise(function(r){setTimeout(r,FAST?0:ms)})}
function el(tag,cls,txt){var e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e}
function scroll(){chat.scrollTop=chat.scrollHeight}
function fmt(x,d){return x.toFixed(d==null?1:d)}

/* ---------- face ---------- */
var meter=$('meter');
for(var mi=0;mi<10;mi++)meter.appendChild(el('i'));
var meterLabel=el('b','','0/10');meter.appendChild(meterLabel);
var MOODS=['Mood: suspicious','Mood: unimpressed','Mood: unimpressed','Mood: irritated','Mood: irritated','Mood: pained','Mood: appalled','Mood: appalled','Mood: livid','Mood: livid','Mood: retiring early'];
function setMood(m){
  m=clamp(Math.round(m),0,10);
  var a=m*2.4-4;
  $('browL').setAttribute('transform','rotate('+a+' 44 47) translate(0 '+(m*.5-2)+')');
  $('browR').setAttribute('transform','rotate('+(-a)+' 76 47) translate(0 '+(m*.5-2)+')');
  $('mouth').setAttribute('d',m<3?'M48 94q12 8 24 0':m<6?'M48 97q12 0 24 0':'M48 100q12-8 24 0');
  var ons=meter.querySelectorAll('i');
  for(var k=0;k<ons.length;k++)ons[k].className=k<m?'on':'';
  meterLabel.textContent=m+'/10';
  $('mood').textContent=MOODS[m];
  if(m>=6){var f=$('face');f.classList.remove('shake');void f.getBoundingClientRect();f.classList.add('shake')}
}
setMood(0);

/* ---------- image analysis ---------- */
function rgb2hsv(r,g,b){r/=255;g/=255;b/=255;var mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn,h=0;
  if(d){if(mx===r)h=((g-b)/d)%6;else if(mx===g)h=(b-r)/d+2;else h=(r-g)/d+4;h*=60;if(h<0)h+=360}
  return [h,mx?d/mx:0,mx]}
function lin(c){c/=255;return c<=.03928?c/12.92:Math.pow((c+.055)/1.055,2.4)}
function analyzeCanvas(src){
  var max=240,sc=Math.min(1,max/Math.max(src.width,src.height));
  var w=Math.max(8,Math.round(src.width*sc)),h=Math.max(8,Math.round(src.height*sc));
  var c=document.createElement('canvas');c.width=w;c.height=h;
  var x=c.getContext('2d',{willReadFrequently:true});x.drawImage(src,0,0,w,h);
  var d=x.getImageData(0,0,w,h).data,n=w*h;
  var Y=new Float32Array(n),Lh=new Uint32Array(256),buckets={},hue=[0,0,0,0,0,0,0,0,0,0,0,0];
  var i,p;
  for(i=0;i<n;i++){p=i*4;
    var L=0.2126*lin(d[p])+0.7152*lin(d[p+1])+0.0722*lin(d[p+2]);Y[i]=L;
    Lh[Math.min(255,Math.floor(L*255))]++;
    var key=(d[p]>>4)<<8|(d[p+1]>>4)<<4|(d[p+2]>>4);buckets[key]=(buckets[key]||0)+1;
  }
  var cum=0,p5=0,p95=1,gotLo=false;
  for(i=0;i<256;i++){cum+=Lh[i];if(!gotLo&&cum>=n*.05){p5=i/255;gotLo=true}if(cum>=n*.95){p95=i/255;break}}
  var contrast=(p95+.05)/(p5+.05);
  var bgKey=-1,bgCount=0;for(var k in buckets){if(buckets[k]>bgCount){bgCount=buckets[k];bgKey=+k}}
  var bgR=((bgKey>>8)&15)*16+8,bgG=((bgKey>>4)&15)*16+8,bgB=(bgKey&15)*16+8;
  var inkN=0,satSum=0,minX=w,minY=h,maxX=0,maxY=0,left=0,right=0;
  for(i=0;i<n;i++){p=i*4;
    if(Math.abs(d[p]-bgR)+Math.abs(d[p+1]-bgG)+Math.abs(d[p+2]-bgB)>48){
      inkN++;var px=i%w,py=(i/w)|0;
      if(px<minX)minX=px;if(px>maxX)maxX=px;if(py<minY)minY=py;if(py>maxY)maxY=py;
      if(px<w/2)left++;else right++;
      var hv=rgb2hsv(d[p],d[p+1],d[p+2]);satSum+=hv[1];
      if(hv[1]>.3&&hv[2]>.25)hue[Math.floor(hv[0]/30)%12]++;
    }
  }
  var hueCount=0;for(i=0;i<12;i++){if(hue[i]/n>0.012)hueCount++}
  var edges=0;
  for(var yy=0;yy<h-1;yy++)for(var xx=0;xx<w-1;xx++){var q=yy*w+xx;
    if(Math.abs(Y[q]-Y[q+1])>0.08||Math.abs(Y[q]-Y[q+w])>0.08)edges++}
  var minMargin=inkN?Math.min(minX/w,1-(maxX+1)/w,minY/h,1-(maxY+1)/h):.5;
  return {w:src.width,h:src.height,contrast:contrast,whitespace:bgCount/n,hueCount:hueCount,edgeDensity:edges/n,
    avgSat:inkN?satSum/inkN:0,minMargin:minMargin,balanceLR:inkN?Math.abs(left-right)/(left+right):0,inkShare:inkN/n};
}

/* ---------- critique rules ---------- */
function imageCritiques(a){
  var o=[],pos=[];
  if(a.contrast<3)o.push({k:'Contrast',s:3,t:pick(['The darkest and lightest parts of this picture are only '+fmt(a.contrast)+' to 1 apart. That is not a design, that is fog.','I squinted. I have squinted for four decades and it still looks like '+fmt(a.contrast)+' to 1 between light and dark. Nobody can read that.']),f:'Push your text to at least 4.5:1 against its background. Darken the text before you lighten the background.'});
  else if(a.contrast<4.5)o.push({k:'Contrast',s:2,t:'Range between dark and light is a timid '+fmt(a.contrast)+' to 1. Somewhere in there, text is whispering.',f:'Check every text and background pair. Body text needs 4.5:1, large text 3:1.'});
  if(a.hueCount>=5)o.push({k:'Palette',s:3,t:pick(['I count '+a.hueCount+' different hues. Did the color picker win a war?','Every color in the box, '+a.hueCount+' hues, and none of them is the boss.']),f:'One brand hue, one accent, and neutrals. Everything else earns its place or leaves.'});
  else if(a.hueCount===4)o.push({k:'Palette',s:2,t:'Four hues competing for attention. Pick a lead and let the others follow.',f:'Demote two hues to tints of the first, or make them neutral.'});
  if(a.edgeDensity>0.16)o.push({k:'Clutter',s:3,t:pick(['Edges everywhere: about '+Math.round(a.edgeDensity*100)+'% of the picture is a boundary between something and something else. My eyes have nowhere to land.','This has more lines than a tax form. '+Math.round(a.edgeDensity*100)+'% of it is edges.']),f:'Remove half the borders and dividers. Use space and one subtle tone shift to group things instead.'});
  else if(a.edgeDensity>0.11)o.push({k:'Clutter',s:2,t:'Busy. About '+Math.round(a.edgeDensity*100)+'% of the picture is edges. Not a disaster, but nobody asked for all of that.',f:'Cut one container level. If a card is inside a card, ask which card is working.'});
  if(a.whitespace<0.22)o.push({k:'Breathing room',s:2,t:'Only '+Math.round(a.whitespace*100)+'% of this is empty background. It is packed like a commuter train.',f:'Double the padding between groups, and keep the gap inside a group smaller than the gap between groups.'});
  else if(a.whitespace>0.93&&a.inkShare<0.05)o.push({k:'Emptiness',s:1,t:'Is this a design or a very expensive blank page? Almost nothing is on it.',f:'Make sure the one thing that matters is clearly the biggest thing, and check the screenshot is not cropped.'});
  if(a.minMargin<0.02&&a.inkShare>0.05)o.push({k:'Margins',s:2,t:'Your content kisses the edge of the frame. A margin is not a suggestion.',f:'Give the outer edge a margin at least as big as your base spacing unit, ideally twice.'});
  if(a.balanceLR>0.45&&a.inkShare>0.05)o.push({k:'Balance',s:1,t:'Everything has run to one side, like the party is happening in the other room.',f:'Balance the visual weight: move an element across, or anchor the empty side with a quieter one.'});
  if(a.avgSat>0.62)o.push({k:'Volume',s:2,t:'Average saturation of '+Math.round(a.avgSat*100)+'%. Everything is shouting, so nothing is heard.',f:'Pull most surfaces down to muted tones and save the full color for the one action you want clicked.'});
  if(a.hueCount<=2&&a.edgeDensity<0.08&&a.whitespace>0.4&&a.contrast>=4.5)pos.push('Restrained palette, room to breathe, readable range. I hate that it works.');
  return {c:o,p:pos};
}
var WORD_RULES=[
 {re:/comic sans|papyrus|impact|lobster|brush script/,k:'Typeface',s:3,t:'You named a typeface that gets laughed out of print shops. I will not say which one. It starts with a C. Or a P. Or an I.',f:'Use one humanist or neo-grotesque sans for UI, and a second face only for a deliberate headline voice.'},
 {re:/lorem|ipsum|placeholder text/,k:'Content',s:3,t:'Lorem ipsum in a review. You are showing me a stage set and asking if the house is sturdy.',f:'Use real copy, even rough. Layout lies when the words are fake.'},
 {re:/gradient/,k:'Gradient',s:1,t:'A gradient. Of course there is a gradient.',f:'If you keep it, make it two close hues, low contrast, and never behind text.'},
 {re:/drop shadow|box-shadow|shadows\b/,k:'Shadows',s:1,t:'Shadows on everything. It is a design, not a hat shop.',f:'One elevation level for floating things only. Flat everywhere else.'},
 {re:/hamburger|icon[- ]only|icons only|no labels?|mystery icons?/,k:'Navigation',s:2,t:'Icons without labels. Nobody has ever known what the little squiggle means on first sight.',f:'Add text labels to anything that is not a universal icon (search, close, home).'},
 {re:/pop-?up|modal|newsletter|cookie banner|interstitial/,k:'Interruptions',s:2,t:'A popup. You have chosen to jump in front of the person at the exact moment they were reading.',f:'Show it after the person has done something useful, as an inline note, never on arrival.'},
 {re:/carousel|slider|auto-?play|auto-?rotat/,k:'Carousel',s:2,t:'A carousel. Six slides, one reader, and every click went to slide one.',f:'Stack the top two items in view and let the person scroll. It has worked since scrolling was invented.'},
 {re:/light gr[ae]y|low contrast|#(?:ccc|ddd|eee|bbb)\b|pale text/,k:'Contrast',s:3,t:'Light gray text. You have invented a way to hide information and call it elegant.',f:'Body text should be at least 4.5:1. Go darker, not bolder.'},
 {re:/placeholder[- ]?(as|only|instead)|placeholders? as label/,k:'Forms',s:2,t:'The label is the placeholder. It disappears the moment someone types. Cruel, and common.',f:'Keep a visible label above the field. Placeholders are for example values only.'},
 {re:/all[- ]?caps|uppercase paragraph|uppercase body/,k:'Shouting',s:1,t:'Capital letters in bulk. Reading a paragraph in capitals is like being yelled at in a lift.',f:'Keep all caps for short labels with extra letter-spacing. Sentence case for everything else.'},
 {re:/world[- ]class|seamless|revolution|synergy|delight(?:ful)?\b|ai[- ]powered|cutting[- ]edge|next[- ]gen/,k:'Copy',s:2,t:'Your words are doing the thing where they sound important and say nothing.',f:'Say what it does in plain verbs. If the sentence works with the company name swapped, rewrite it.'},
 {re:/animat|parallax|bounc|spin|confetti|auto-?scroll/,k:'Motion',s:1,t:'Motion everywhere. Everything wiggles. Nothing is still long enough to be read.',f:'Animate only to explain a change of state, under 250ms, and respect reduced motion.'},
 {re:/pixel[- ]?perfect/,k:'Pixel perfect',s:1,t:'"Pixel perfect." On whose screen? In which browser? At what zoom?',f:'Spec in relative units, test at three widths, and let the layout flex.'},
 {re:/centered everything|everything is centered|center(?:ed)? all|all centered/,k:'Alignment',s:1,t:'Everything centered. It is a wedding invitation, not an interface.',f:'Left-align text. Center only a single short heading or a single short action.'}
];
var GOOD_RE=/design system|8 ?pt|spacing scale|type scale|tokens?|wcag|accessib|contrast ratio|focus state|alt text|keyboard|grid\b/g;
var FONT_NAMES=['arial','helvetica','inter','roboto','times','georgia','impact','lobster','courier','open sans','poppins','montserrat','playfair','lato','comic sans','papyrus','verdana','futura','garamond','calibri','raleway','nunito','oswald','merriweather','source sans','brush script','trebuchet'];
function textCritiques(txt){
  var t=txt.toLowerCase(),o=[],pos=[],i;
  var fonts=[];for(i=0;i<FONT_NAMES.length;i++){if(t.indexOf(FONT_NAMES[i])>-1)fonts.push(FONT_NAMES[i])}
  var m=t.match(/(\d+)\s?(?:different\s)?(?:fonts?|typefaces?)/);
  var nf=Math.max(fonts.length,m?+m[1]:0);
  if(nf>=4)o.push({k:'Typefaces',s:3,t:nf+' typefaces. A font is not a souvenir. You do not need one from every city.',f:'Two families maximum, three weights each. Everything else is a size, not a new face.'});
  else if(nf===3)o.push({k:'Typefaces',s:2,t:'Three typefaces. Two is a pairing, three is an argument.',f:'Drop to two. Use weight and size for hierarchy before reaching for another family.'});
  WORD_RULES.forEach(function(r){if(r.re.test(t))o.push({k:r.k,s:r.s,t:r.t,f:r.f})});
  var sizes=(t.match(/(\d+)\s?px/g)||[]).map(function(s){return parseInt(s,10)});
  var tiny=sizes.filter(function(s){return s>0&&s<=11});
  if(tiny.length)o.push({k:'Text size',s:3,t:'You said '+tiny[0]+'px. For reading. By people. With eyes. At that size you are sending a legal notice, not a message.',f:'Body text at 16px, and never below 12px for anything people need to read.'});
  var hexes={};(t.match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/g)||[]).forEach(function(h){hexes[h]=1});
  var hc=Object.keys(hexes).length;
  if(hc>=6)o.push({k:'Palette',s:2,t:hc+' different hex codes in a description. That is not a palette, that is a paint shop.',f:'Name roles (brand, accent, text, surface, border) and give each one exactly one value.'});
  var words=t.trim().split(/\s+/).filter(Boolean).length;
  if(words>0&&words<6)o.push({k:'Effort',s:2,t:'"'+txt.trim()+'". That is a tweet. Give me something to chew on.',f:'Tell me who it is for, what the one main action is, and what you are least sure about.'});
  var good=t.match(GOOD_RE)||[];
  if(good.length){var u=[];good.forEach(function(g){if(u.indexOf(g)<0)u.push(g)});pos.push('You mentioned '+u.slice(0,3).join(', ')+'. Proof you have met a grown-up before. I will allow it.')}
  return {c:o,p:pos};
}
function buildReview(img,txt){
  var crit=[],pos=[],a=null;
  if(img){a=analyzeCanvas(img);var r=imageCritiques(a);crit=crit.concat(r.c);pos=pos.concat(r.p)}
  if(txt&&txt.trim()){var t=textCritiques(txt);crit=crit.concat(t.c);pos=pos.concat(t.p)}
  crit.sort(function(x,y){return y.s-x.s});
  var sum=crit.reduce(function(s,c){return s+c.s},0);
  var g=clamp(Math.round(sum+(crit.length?1:0)-pos.length*1.5),0,10);
  if(!crit.length&&!pos.length)g=2;
  return {a:a,crit:crit,pos:pos,g:g,hasImg:!!img,hasText:!!(txt&&txt.trim())};
}
function verdictFor(g){
  if(g<=2)return {h:'Ship it. Grudgingly.',s:pick(['I have no notes and I am furious about it.','Go before I find something.'])};
  if(g<=5)return {h:'Fix the list, then ship.',s:pick(['Nothing here is fatal. All of it is avoidable.','You are closer than you look. Do the list.'])};
  if(g<=7)return {h:'Not today.',s:pick(['Fix the top two and come back. I will be here. I am always here.','It has good bones. Sadly, they are under a lot of other things.'])};
  return {h:'Back to the drawing board.',s:pick(['Start with one font, one color and one job for the screen. Then add back only what hurts to lose.','I have retired twice. This is the third time.'])};
}

/* ---------- sample "bad" design, drawn by the page ---------- */
function drawSample(){
  var c=document.createElement('canvas');c.width=800;c.height=500;var x=c.getContext('2d');
  var g=x.createLinearGradient(0,0,800,500);g.addColorStop(0,'#7a2cf0');g.addColorStop(.5,'#ff3d8b');g.addColorStop(1,'#ffb300');
  x.fillStyle=g;x.fillRect(0,0,800,500);
  x.fillStyle='#e9e9e9';x.fillRect(0,0,420,500);
  var fonts=['Impact','"Comic Sans MS"','Georgia','"Courier New"'];
  x.fillStyle='#ddd';x.font='11px '+fonts[3];
  for(var i=0;i<12;i++)x.fillText('Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do',6,14+i*13);
  x.fillStyle='#00c853';x.font='34px '+fonts[0];x.fillText('MEGA SALE',6,220);
  x.fillStyle='#2979ff';x.fillRect(6,240,120,34);x.fillStyle='#ff1744';x.fillRect(136,240,120,34);x.fillStyle='#ffea00';x.fillRect(266,240,120,34);
  x.fillStyle='#00e5ff';x.fillRect(6,286,120,34);x.fillStyle='#76ff03';x.fillRect(136,286,120,34);
  x.fillStyle='#fff';x.font='16px '+fonts[1];x.fillText('Buy now',20,263);x.fillText('Sign up',150,263);
  x.fillStyle='#000';x.fillText('Learn',280,263);
  x.strokeStyle='#000';x.lineWidth=2;for(var j=0;j<8;j++)x.strokeRect(6+j*6,340+j*6,300,70);
  x.fillStyle='#fff';x.font='bold 40px '+fonts[2];x.fillText('Welcome!!!',460,80);
  x.fillStyle='#ccffee';x.font='italic 15px '+fonts[2];x.fillText('Delight in a seamless, world-class experience',440,120);
  x.fillStyle='#fff';x.beginPath();x.arc(620,300,90,0,7);x.fill();x.fillStyle='#000';x.beginPath();x.arc(620,300,60,0,7);x.fill();
  return c;
}

/* ---------- UI ---------- */
function say(cls){var m=el('div','msg w'+(cls?' '+cls:''));chat.appendChild(m);scroll();return m}
async function type(m,text){
  if(FAST){m.textContent=text;scroll();return}
  m.classList.add('caret');m.textContent='';
  for(var i=0;i<text.length;i+=2){m.textContent=text.slice(0,i+2);if(i%24===0)scroll();await sleep(14)}
  m.classList.remove('caret');scroll();
}
function addMe(txt,thumb){
  var m=el('div','msg me');
  if(thumb){var im=el('img','thumb');im.src=thumb;im.alt='Your screenshot';m.appendChild(im)}
  if(txt)m.appendChild(document.createTextNode(txt.length>240?txt.slice(0,240)+'...':txt));
  else m.appendChild(document.createTextNode('This one.'));
  chat.appendChild(m);scroll();
}
function critCard(i,c){
  var d=el('div','crit'),top=el('div','top'),pips=el('div','pips');
  top.appendChild(el('span','',(i+1)+'. '+c.k));
  for(var k=0;k<3;k++)pips.appendChild(el('i',k<c.s?'on':''));
  top.appendChild(pips);d.appendChild(top);
  var b=el('div','body');b.appendChild(el('div','',c.t));
  var f=el('div','fix');f.appendChild(el('b','','FIX: '));f.appendChild(document.createTextNode(c.f));
  b.appendChild(f);d.appendChild(b);chat.appendChild(d);scroll();
}
function intro(rev){
  if(history.length>=2)return pick(['That is number '+(history.length+1)+' today. My tea is cold.','Back again. You keep feeding me these and I keep not being impressed.']);
  if(rev.g>=8)return pick(['Sit down. Hold something. This will take a minute.','I need to put my glasses on. Both pairs.']);
  if(rev.g<=2)return 'Hm. Let me look at it again. I am sure I will find something.';
  return pick(['Let me see it. No, closer. Hm.','Right. I have measured it. I have opinions.']);
}
function numbersStrip(a){
  var n=$('numbers');n.textContent='';
  if(!a)return;
  var items=[['contrast range',fmt(a.contrast)+':1'],['hues',a.hueCount],['clutter',Math.round(a.edgeDensity*100)+'% edges'],['empty space',Math.round(a.whitespace*100)+'%'],['tightest margin',Math.round(a.minMargin*100)+'%'],['saturation',Math.round(a.avgSat*100)+'%']];
  n.appendChild(el('div','','What he measured in your image:'));
  items.forEach(function(it){n.appendChild(el('span','',it[0]+' '+it[1]))});
}
async function review(){
  if(busy)return;
  var img=currentCanvas,txt=desc.value;
  if(!img&&!txt.trim()){
    var w=say();await type(w,pick(['You have shown me nothing. Impressive, really. Still wrong, but impressive.','Empty hands. Give me a screenshot or a few words about the design.']));
    setMood(2);return;
  }
  busy=true;goBtn.disabled=true;mercyBtn.disabled=true;copyBtn.disabled=true;
  addMe(txt.trim(),img?currentThumb:'');
  transcript.push('YOU: '+(txt.trim()||'[screenshot]'));
  await sleep(450);
  var rev=buildReview(img,txt);
  last=rev;
  var w1=say(),i1=intro(rev);await type(w1,i1);transcript.push('WALTER: '+i1);
  setMood(Math.min(rev.g,4));
  await sleep(350);
  if(!rev.crit.length){
    var w2=say(),l='I looked for problems and found none, which is itself suspicious.'+(rev.hasImg&&!rev.hasText?' Tell me about it in words too, so I have more to work with.':'');
    await type(w2,l);transcript.push('WALTER: '+l);
  }
  var shown=rev.crit.slice(0,5);
  for(var i=0;i<shown.length;i++){
    await sleep(500);critCard(i,shown[i]);
    transcript.push((i+1)+'. '+shown[i].k+': '+shown[i].t+' FIX: '+shown[i].f);
    setMood(Math.min(rev.g,3+i*1.5));
  }
  if(rev.crit.length>5){var wm=say(),ml=(rev.crit.length-5)+' more things I am not going to list. Do these first.';await type(wm,ml);transcript.push('WALTER: '+ml)}
  if(rev.pos.length){await sleep(400);var wp=say(),pl=rev.pos[0];await type(wp,pl);transcript.push('WALTER: '+pl)}
  await sleep(500);
  setMood(rev.g);
  var v=verdictFor(rev.g);
  var vm=say('verdict');vm.appendChild(el('strong','',v.h));vm.appendChild(document.createTextNode(v.s+'  (Grumpiness '+rev.g+'/10)'));
  transcript.push('VERDICT: '+v.h+' '+v.s+' (Grumpiness '+rev.g+'/10)');
  numbersStrip(rev.a);
  history.push({g:rev.g});
  busy=false;goBtn.disabled=false;mercyBtn.disabled=false;copyBtn.disabled=false;scroll();
}
async function mercy(){
  if(busy||!last)return;
  var g=Math.max(0,last.g-2),w=say();
  var line=g<last.g?pick(['Mercy? In this business? ...Fine. One notch. Do not tell the others.','You asked nicely. Nobody asks nicely. I am knocking it down a bit.']):'I am already as soft as I get.';
  await type(w,line);transcript.push('WALTER: '+line);
  last.g=g;setMood(g);
}

/* ---------- inputs ---------- */
var DROP_HTML='Drop a screenshot here, paste one, or click to choose.<small>PNG, JPG or WebP. It never leaves your browser.</small>';
function setImage(canvas,thumbUrl){
  currentCanvas=canvas;currentThumb=thumbUrl;
  var inner=$('dropInner');inner.textContent='';
  var im=new Image();im.src=thumbUrl;im.alt='Your screenshot';inner.appendChild(im);
  inner.appendChild(el('small','','Click to swap it. '+canvas.width+' x '+canvas.height));
}
function loadFile(f){
  if(!f||!/^image\//.test(f.type))return;
  var url=URL.createObjectURL(f),im=new Image();
  im.onload=function(){
    var c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;
    c.getContext('2d').drawImage(im,0,0);
    var t=document.createElement('canvas'),sc=Math.min(1,360/im.naturalWidth);
    t.width=Math.max(1,Math.round(im.naturalWidth*sc));t.height=Math.max(1,Math.round(im.naturalHeight*sc));
    t.getContext('2d').drawImage(im,0,0,t.width,t.height);
    setImage(c,t.toDataURL('image/jpeg',.8));URL.revokeObjectURL(url);
  };
  im.onerror=function(){URL.revokeObjectURL(url)};
  im.src=url;
}
drop.addEventListener('click',function(){file.click()});
drop.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();file.click()}});
file.addEventListener('change',function(){loadFile(file.files[0]);file.value=''});
['dragenter','dragover'].forEach(function(ev){drop.addEventListener(ev,function(e){e.preventDefault();drop.classList.add('over')})});
['dragleave','drop'].forEach(function(ev){drop.addEventListener(ev,function(e){e.preventDefault();drop.classList.remove('over')})});
drop.addEventListener('drop',function(e){loadFile(e.dataTransfer.files[0])});
document.addEventListener('paste',function(e){var items=(e.clipboardData||{}).items||[];for(var i=0;i<items.length;i++){if(items[i].type.indexOf('image')===0){loadFile(items[i].getAsFile());break}}});
goBtn.addEventListener('click',review);
mercyBtn.addEventListener('click',mercy);
$('sample').addEventListener('click',function(){
  if(busy)return;
  var c=drawSample();setImage(c,c.toDataURL('image/jpeg',.8));
  desc.value='Landing page, 4 fonts including Comic Sans and Impact, purple to pink gradient, light gray text on white, a carousel and a newsletter popup, 9px legal text.';
  review();
});
$('clear').addEventListener('click',function(){
  if(busy)return;currentCanvas=null;currentThumb='';desc.value='';$('dropInner').innerHTML=DROP_HTML;
});
copyBtn.addEventListener('click',function(){
  var txt=transcript.join('\n\n');
  if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(txt).then(function(){copyBtn.textContent='Copied';setTimeout(function(){copyBtn.textContent='Copy review'},1500)},function(){})}
});

(async function(){
  var w=say();
  await type(w,'I am Walter. I have been an art director since before you had a mouse. Show me a screenshot, or tell me what you made, and I will tell you what is wrong with it. There is always something.');
})();

/* ---------- self test hook (#selftest) ---------- */
if(location.hash==='#selftest'){
  setTimeout(async function(){
    var res={},s=drawSample();
    var rb=buildReview(s,'Landing page, 4 fonts including Comic Sans and Impact, purple gradient, light gray text on white, a carousel and a newsletter popup, 9px legal text.');
    res.bad={g:rb.g,n:rb.crit.length,kinds:rb.crit.map(function(c){return c.k}),a:rb.a};
    var cl=document.createElement('canvas');cl.width=600;cl.height=400;var x=cl.getContext('2d');
    x.fillStyle='#fff';x.fillRect(0,0,600,400);x.fillStyle='#111';x.fillRect(60,60,300,22);x.fillStyle='#555';x.fillRect(60,110,420,8);x.fillRect(60,130,380,8);x.fillStyle='#0a5cff';x.fillRect(60,200,140,40);
    var rc=buildReview(cl,'Uses a design system with an 8pt grid and WCAG contrast. One typeface.');
    res.clean={g:rc.g,n:rc.crit.length,kinds:rc.crit.map(function(c){return c.k}),pos:rc.pos,a:rc.a};
    var rt=buildReview(null,'ok');res.tiny={g:rt.g,kinds:rt.crit.map(function(c){return c.k})};
    res.empty={g:buildReview(null,'').g};
    $('sample').click();
    await new Promise(function(r){setTimeout(r,500)});
    res.dom={msgs:chat.querySelectorAll('.msg').length,cards:chat.querySelectorAll('.crit').length,verdict:(chat.querySelector('.verdict strong')||{}).textContent,numbers:$('numbers').textContent.length,mood:$('mood').textContent,meter:meterLabel.textContent};
    var pre=document.createElement('pre');pre.id='selftest';pre.textContent=JSON.stringify(res);document.body.appendChild(pre);
  },100);
}
window.addEventListener('error',function(e){var p=document.createElement('pre');p.id='jserror';p.textContent=e.message;document.body.appendChild(p)});
})();
