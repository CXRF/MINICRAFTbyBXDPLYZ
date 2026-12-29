/* sw.js - lets the games hub work offline. Keeps a copy of every page you open. */
var CORE='hub-core-v1',GAMES='hub-games-v1';
var CORE_FILES=['hub.html','hub-plus.js','manifest.webmanifest'];
self.addEventListener('install',function(e){e.waitUntil(caches.open(CORE).then(function(c){return Promise.all(CORE_FILES.map(function(f){return c.add(f).catch(function(){})}))}).then(function(){return self.skipWaiting()}))});
self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.filter(function(k){return k!==CORE&&k!==GAMES}).map(function(k){return caches.delete(k)}))}).then(function(){return self.clients.claim()}))});
self.addEventListener('fetch',function(e){var r=e.request;if(r.method!=='GET')return;var u=new URL(r.url);if(u.origin!==location.origin)return;if(/socket|\/api\/|\/ws/i.test(u.pathname))return;
 e.respondWith(caches.match(r,{ignoreSearch:false}).then(function(hit){
  var net=fetch(r).then(function(res){if(res&&res.ok&&res.type==='basic'){var copy=res.clone();caches.open(GAMES).then(function(c){c.put(r,copy)})}return res}).catch(function(){return null});
  if(hit){net.catch(function(){});return hit}
  return net.then(function(res){if(res)return res;if(r.mode==='navigate')return caches.match('hub.html').then(function(h){return h||new Response('You are offline and this page was not saved yet.',{status:503,headers:{'Content-Type':'text/plain'}})});return new Response('',{status:504})})}))});
