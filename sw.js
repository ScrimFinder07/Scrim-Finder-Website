// Service worker: pages and scripts always prefer the network (updates show right away);
// images and icons are served from cache first and refreshed in the background.
// "sf-read" (chats that were read) and "sf-data" (the page's copy of the public data and pictures) belong to the page.
var V="sf62";
self.addEventListener("install",function(){self.skipWaiting()});
self.addEventListener("activate",function(e){e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.filter(function(k){return k!==V&&k!=="sf-read"&&k!=="sf-data"}).map(function(k){return caches.delete(k)}))}).then(function(){return self.clients.claim()}))});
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
    if(r.ok&&(rq.mode==="navigate"||/\.(js|json|webmanifest)$/.test(u.pathname))){var c=r.clone(),home=rq.mode==="navigate"&&/\/(index\.html)?$/.test(u.pathname);caches.open(V).then(function(ch){ch.put(home?"./":rq,c)})}
    return r;
  }).catch(function(){return caches.match(rq).then(function(m){return m||caches.match("./")})}));
});

/* Notifications from the SF Bot while the site is closed: {b: text, u: "#page", g: tag, m: match id, c: number of chat messages}.
   Nothing is shown when the site is open and visible (it shows its own notice) or when the chat was already read here. */
self.addEventListener("push",function(e){
  var d={};try{d=e.data.json()}catch(x){}
  if(!d.b)return;
  e.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(function(l){
    if(l.some(function(c){return c.visibilityState==="visible"}))return;
    var seen=d.m?caches.open("sf-read").then(function(c){return c.match("read/"+d.m)}).then(function(r){return r?r.text():"0"}).catch(function(){return "0"}):Promise.resolve("0");
    return seen.then(function(n){
      if(d.m&&+n>=+d.c)return;
      return self.registration.showNotification("Scrim Finder",{body:String(d.b).slice(0,300),icon:"icon-192.png",badge:"logo-gold.png",tag:d.g||"sf",renotify:false,data:{u:String(d.u||"")}});
    });
  }));
});
self.addEventListener("notificationclick",function(e){
  e.notification.close();var u=(e.notification.data||{}).u||"";if(!/^#[\w\/%-]*$/.test(u))u="";
  e.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(function(l){
    for(var i=0;i<l.length;i++){if("focus" in l[i]){if(u&&"navigate" in l[i])l[i].navigate("./"+u).catch(function(){});return l[i].focus()}}
    return self.clients.openWindow("./"+u);
  }));
});
