/* hub-plus.js - adds search, categories, favorites, recently played and offline/install support to hub.html.
   Add this line right before </body> in hub.html:   <script src="hub-plus.js"></script>   */
(function(){
'use strict';
var CATS=[
 ['Puzzle','🧩',/2048|sudoku|slide|lights|pup|shape|maze|mine\s?sweeper|minesweeper|scramble|hangman|memory|color match|puzzle/i],
 ['Board & Cards','♟️',/chess|checkers|domino|tic.?tac|canadian|mystery|connect|card|board/i],
 ['Arcade','🕹️',/snake|pong|flappy|brick|whac|stack|pip|road hopper|bump|pop race|race|runner|arcade/i],
 ['Speed & Skill','⚡',/reaction|click speed|typing|tap the|math sprint|simon|stopwatch|timer|speed|sprint/i],
 ['Chance & Dice','🎲',/coin|dice|higher|number guess|rock.?paper|yahtzee|lucky/i],
 ['Sandbox & Tools','🛠️',/minicraft|fusion|draw|calculator|craft|sandbox|pad/i],
 ['2 Players','👥',/tic.?tac|checkers|chess|domino|canadian|mystery|bump|pop race|pong|two.?player|2.?player|multiplayer|players/i]
];
var FAVK='hubplus_favs_v1',RECK='hubplus_recent_v1';
function ld(k,def){try{var v=JSON.parse(localStorage.getItem(k));return v==null?def:v}catch(e){return def}}
function sv(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}
var favs=ld(FAVK,[]),recent=ld(RECK,[]);
function key(a){try{return new URL(a.getAttribute('href'),location.href).pathname}catch(e){return a.getAttribute('href')}}

function init(){
 var grid=document.getElementById('grid');if(!grid)return;
 var cards=[].slice.call(grid.querySelectorAll('a.card'));if(!cards.length){setTimeout(init,150);return}
 if(document.getElementById('hp-bar'))return;
 var css=document.createElement('style');css.textContent=
 '#hp-bar{max-width:900px;margin:6px auto 0;padding:0 16px}'+
 '#hp-search{width:100%;padding:13px 16px;border-radius:14px;border:2px solid #37474f;background:#1a2328;color:#fff;font-size:16px;outline:none;font-family:inherit}#hp-search:focus{border-color:#4caf50}'+
 '#hp-chips{display:flex;gap:7px;overflow-x:auto;padding:10px 0 4px;scrollbar-width:none}#hp-chips::-webkit-scrollbar{display:none}'+
 '.hp-chip{flex:none;padding:8px 13px;border-radius:99px;border:2px solid #37474f;background:transparent;color:#cfd8dc;font-size:14px;cursor:pointer;font-family:inherit;white-space:nowrap}.hp-chip.on{background:#4caf50;border-color:#4caf50;color:#fff;font-weight:bold}'+
 '#hp-recent{margin:10px 0 2px}#hp-recent h3{margin:0 0 6px;font-size:15px;opacity:.8;font-weight:600}#hp-rrow{display:flex;gap:10px;overflow-x:auto;padding-bottom:6px;scrollbar-width:none}'+
 '.hp-r{flex:none;width:92px;text-align:center;text-decoration:none;color:#fff;font-size:12px}.hp-r .ic{height:64px;border-radius:16px;display:flex;align-items:center;justify-content:center;font-size:34px;margin-bottom:4px;box-shadow:0 3px 10px rgba(0,0,0,.35)}.hp-r span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'+
 '#hp-tools{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0 2px;font-size:13px;color:#b0bec5}.hp-btn{padding:8px 12px;border-radius:12px;border:2px solid #4caf50;background:transparent;color:#a5d6a7;font-size:13px;cursor:pointer;font-family:inherit}.hp-btn:disabled{opacity:.5}'+
 '#hp-count{margin-left:auto}#hp-empty{display:none;text-align:center;padding:30px 10px;opacity:.75;font-size:16px}'+
 '.hp-star{position:absolute;left:10px;top:8px;width:38px;height:38px;border-radius:50%;border:0;background:rgba(0,0,0,.45);color:#fff;font-size:20px;line-height:38px;padding:0;cursor:pointer;z-index:2}.hp-star.on{color:#ffd54f;background:rgba(0,0,0,.6)}'+
 '.card.hp-hide{display:none!important}';
 document.head.appendChild(css);

 // categorize
 cards.forEach(function(a,i){a._i=i;a._k=key(a);var h=a.querySelector('h2'),p=a.querySelector('p'),tg=a.querySelector('.tags');a._title=h?h.textContent:'';a._text=(a._title+' '+(p?p.textContent:'')+' '+(tg?tg.textContent:'')).toLowerCase();
  a._cats=[];if(!a.classList.contains('soon')){CATS.forEach(function(c){if(c[2].test(a._title)||(c[0]==='2 Players'&&/2.?player|two.?player|multiplayer|vs player|pass.?and.?play/i.test(a._text)))a._cats.push(c[0])})}
  var art=a.querySelector('.art');if(art&&!a.classList.contains('soon')){art.style.position='relative';var st=document.createElement('button');st.className='hp-star';st.type='button';st.title='Favorite';st.setAttribute('aria-label','Favorite');a._star=st;art.appendChild(st);
   st.addEventListener('click',function(e){e.preventDefault();e.stopPropagation();toggleFav(a._k)});
   var ic=art.childNodes[0];a._icon=ic&&ic.nodeType===3?ic.nodeValue.trim():(art.textContent||'').trim().slice(0,2);a._bg=art.style.background||art.style.backgroundImage||'#37474f'}
  a.addEventListener('click',function(){addRecent(a)})});

 var bar=document.createElement('div');bar.id='hp-bar';
 bar.innerHTML='<input id="hp-search" type="search" placeholder="🔍 Search games..." autocomplete="off"><div id="hp-chips"></div><div id="hp-recent" style="display:none"><h3>🕘 Play again</h3><div id="hp-rrow"></div></div><div id="hp-tools"><button class="hp-btn" id="hp-install" style="display:none">📲 Install app</button><button class="hp-btn" id="hp-offline">⬇ Save games for offline</button><span id="hp-off-msg"></span><span id="hp-count"></span></div>';
 grid.parentNode.insertBefore(bar,grid);
 var empty=document.createElement('div');empty.id='hp-empty';empty.textContent='No games found. Try another word or filter.';grid.parentNode.insertBefore(empty,grid.nextSibling);

 var chips=[['all','🎮 All'],['fav','⭐ Favorites'],['recent','🕘 Recent']].concat(CATS.map(function(c){return [c[0],c[1]+' '+c[0]]})),cur='all',q='';
 var chipBox=document.getElementById('hp-chips');
 chips.forEach(function(c){var b=document.createElement('button');b.className='hp-chip'+(c[0]==='all'?' on':'');b.textContent=c[1];b.setAttribute('data-c',c[0]);b.onclick=function(){cur=c[0];apply()};chipBox.appendChild(b)});
 document.getElementById('hp-search').addEventListener('input',function(){q=this.value.trim().toLowerCase();apply()});

 function toggleFav(k){var i=favs.indexOf(k);if(i>-1)favs.splice(i,1);else favs.push(k);sv(FAVK,favs);apply()}
 function addRecent(a){var k=a._k;recent=recent.filter(function(x){return x!==k});recent.unshift(k);recent=recent.slice(0,8);sv(RECK,recent)}
 function byKey(k){for(var i=0;i<cards.length;i++)if(cards[i]._k===k)return cards[i];return null}
 function apply(){
  Array.prototype.forEach.call(chipBox.children,function(b){b.className='hp-chip'+(b.getAttribute('data-c')===cur?' on':'')});
  // order: favorites first
  var sorted=cards.slice().sort(function(a,b){var fa=favs.indexOf(a._k)>-1?0:1,fb=favs.indexOf(b._k)>-1?0:1;if(a.classList.contains('soon'))return 1;if(b.classList.contains('soon'))return -1;return fa-fb||a._i-b._i});
  if(cur==='recent')sorted=recent.map(byKey).filter(Boolean).concat(sorted.filter(function(a){return recent.indexOf(a._k)<0}));
  sorted.forEach(function(a){grid.appendChild(a)});
  var shown=0,filtering=q||cur!=='all';
  cards.forEach(function(a){var soon=a.classList.contains('soon'),ok=true;
   if(soon)ok=!filtering;
   else{if(q&&a._text.indexOf(q)<0)ok=false;
    if(ok&&cur==='fav')ok=favs.indexOf(a._k)>-1;
    else if(ok&&cur==='recent')ok=recent.indexOf(a._k)>-1;
    else if(ok&&cur!=='all'&&cur!=='fav'&&cur!=='recent')ok=a._cats.indexOf(cur)>-1}
   a.classList.toggle('hp-hide',!ok);if(ok&&!soon)shown++;
   if(a._star){var f=favs.indexOf(a._k)>-1;a._star.className='hp-star'+(f?' on':'');a._star.textContent=f?'★':'☆'}});
  document.getElementById('hp-count').textContent=shown+' game'+(shown===1?'':'s');
  empty.style.display=shown?'none':'block';
  if(!shown&&cur==='fav')empty.textContent='No favorites yet. Tap the ☆ on a game to add it.';else if(!shown&&cur==='recent')empty.textContent='Nothing played yet. Tap a game to start!';else empty.textContent='No games found. Try another word or filter.';
  // recent row
  var rr=document.getElementById('hp-recent'),row=document.getElementById('hp-rrow'),list=recent.map(byKey).filter(Boolean).slice(0,6);
  row.innerHTML='';if(list.length&&!filtering){list.forEach(function(a){var l=document.createElement('a');l.className='hp-r';l.href=a.getAttribute('href');l.innerHTML='<div class="ic"></div><span></span>';l.firstChild.style.background=a._bg;l.firstChild.textContent=a._icon||'🎮';l.lastChild.textContent=a._title;l.addEventListener('click',function(){addRecent(a)});row.appendChild(l)});rr.style.display=''}else rr.style.display='none'}
 apply();

 // ---- install + offline ----
 var deferred=null,ib=document.getElementById('hp-install'),ob=document.getElementById('hp-offline'),om=document.getElementById('hp-off-msg');
 window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();deferred=e;ib.style.display=''});
 ib.onclick=function(){if(deferred){deferred.prompt();deferred=null;ib.style.display='none'}};
 window.addEventListener('appinstalled',function(){ib.style.display='none'});
 var standalone=window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches||navigator.standalone;
 if(!standalone&&/iphone|ipad|ipod/i.test(navigator.userAgent)&&!deferred){om.textContent='iPhone: tap Share, then "Add to Home Screen" to install.'}
 if(!('serviceWorker' in navigator)||!window.caches){ob.style.display='none'}
 else{
  navigator.serviceWorker.register(new URL('sw.js',location.href).href).catch(function(){});
  ob.onclick=function(){
   var urls=[];cards.forEach(function(a){if(a.classList.contains('soon'))return;try{var u=new URL(a.getAttribute('href'),location.href);if(u.origin===location.origin&&u.hash==='')urls.push(u.href)}catch(e){}});
   urls=urls.filter(function(u,i){return urls.indexOf(u)===i});if(!urls.length)return;
   ob.disabled=true;var done=0,fail=0;om.textContent='Saving 0/'+urls.length+'...';
   caches.open('hub-games-v1').then(function(cache){
    var next=0;function worker(){if(next>=urls.length)return Promise.resolve();var u=urls[next++];
     return fetch(u,{cache:'reload'}).then(function(r){if(r&&r.ok)return cache.put(u,r.clone());fail++}).catch(function(){fail++}).then(function(){done++;om.textContent='Saving '+done+'/'+urls.length+'...';return worker()})}
    return Promise.all([worker(),worker(),worker()])}).then(function(){ob.disabled=false;om.textContent=fail?('Saved '+(urls.length-fail)+' games. '+fail+' could not be saved (online-only games).'):'✅ All '+urls.length+' games saved. They now work offline!';try{localStorage.setItem('hubplus_offline_done',String(Date.now()))}catch(e){}})
  }}
 var ensureLink=function(rel,href,extra){if(document.querySelector('link[rel="'+rel+'"]'))return;var l=document.createElement('link');l.rel=rel;l.href=href;if(extra)for(var k in extra)l.setAttribute(k,extra[k]);document.head.appendChild(l)};
 ensureLink('manifest','manifest.webmanifest');ensureLink('apple-touch-icon','data:image/png;base64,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');
 if(!document.querySelector('meta[name="theme-color"]')){var m=document.createElement('meta');m.name='theme-color';m.content='#141c14';document.head.appendChild(m)}
 var am=document.createElement('meta');am.name='apple-mobile-web-app-capable';am.content='yes';document.head.appendChild(am);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
