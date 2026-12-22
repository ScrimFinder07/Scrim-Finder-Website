// Service worker: pages and scripts always prefer the network (updates show right away);
// images and icons are served from cache first and refreshed in the background.
var V="sf49";
self.addEventListener("install",function(){self.skipWaiting()});
self.addEventListener("activate",function(e){e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.filter(function(k){return k!==V}).map(function(k){return caches.delete(k)}))}).then(function(){return self.clients.claim()}))});
self.addEventListener("fetch",function(e){
  var rq=e.request;if(rq.method!=="GET")return;
  var u=new URL(rq.url);if(u.origin!==location.origin)return;
  if(/\.(mp4|webm)$/.test(u.pathname)||rq.headers.has("range"))return;
  if(/\.(png|jpg|jpeg|webp|svg|ico)$/.test(u.pathname)){
    e.respondWith(caches.open(V).then(function(c){return c.match(rq).then(function(m){
      var f=fetch(rq).then(function(r){if(r.ok)c.put(rq,r.clone());return r}).catch(function(){return m});
      return m||f})}));
    return;
  }
  e.respondWith(fetch(rq).then(function(r){
    if(r.ok&&(rq.mode==="navigate"||/\.(js|json|webmanifest)$/.test(u.pathname))){var c=r.clone();caches.open(V).then(function(ch){ch.put(rq.mode==="navigate"?"./":rq,c)})}
    return r;
  }).catch(function(){return caches.match(rq).then(function(m){return m||caches.match("./")})}));
});

self.addEventListener("notificationclick",function(e){e.notification.close();e.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(function(l){for(var i=0;i<l.length;i++){if("focus" in l[i])return l[i].focus()}return self.clients.openWindow("./")}))});
