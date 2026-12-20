/* SFArt: original vector art for weapon, knife and glove skins and for the cases.
   Every shape is drawn by hand as paths; the skin colours, pattern, lighting and gloss are applied here. */
(function(){
"use strict";
var N=0;
function hx(c){c=String(c).replace("#","");if(c.length===3)c=c.replace(/./g,"$&$&");return[parseInt(c.substr(0,2),16),parseInt(c.substr(2,2),16),parseInt(c.substr(4,2),16)]}
function rgb(a){return"#"+a.map(function(v){v=Math.max(0,Math.min(255,Math.round(v)));return(v<16?"0":"")+v.toString(16)}).join("")}
function mix(a,b,t){var x=hx(a),y=hx(b);return rgb([0,1,2].map(function(i){return x[i]+(y[i]-x[i])*t}))}
function esc(s){return String(s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function stops(a){return a.map(function(s){return '<stop offset="'+s[0]+'" stop-color="'+s[1]+'"'+(s[2]!=null?' stop-opacity="'+s[2]+'"':'')+'/>'}).join("")}

var SHAPES={};   /* name -> {p:[[type,path],...]} ; types: b body (skinned), d dark, m steel, g glass, l light line, k shadow line, e accent line, c circle accent */
var BB={};       /* name -> [x0,y0,x1,y1], measured once by the build script */

/* tile patterns, drawn in the item's own units; s = pattern scale */
function pat(k,id,c1,c2,s){
  var o='<pattern id="'+id+'" patternUnits="userSpaceOnUse" patternTransform="scale('+s+')" ';
  var dk=mix(c1,"#000000",.45),lt=mix(c2,"#ffffff",.25);
  switch(k){
    case "stripes":return o+'width="26" height="26" x="0" y="0"><g transform="rotate(35)"><rect width="9" height="40" x="0" y="-8" fill="'+c2+'" opacity=".62"/><rect width="3" height="40" x="13" y="-8" fill="'+lt+'" opacity=".5"/></g></pattern>'.replace("<g transform","<g transform");
    case "dots":return o+'width="22" height="22"><circle cx="11" cy="11" r="4.4" fill="'+c2+'" opacity=".7"/><circle cx="0" cy="0" r="2.4" fill="'+lt+'" opacity=".5"/><circle cx="22" cy="22" r="2.4" fill="'+lt+'" opacity=".5"/><circle cx="22" cy="0" r="2.4" fill="'+lt+'" opacity=".5"/><circle cx="0" cy="22" r="2.4" fill="'+lt+'" opacity=".5"/></pattern>';
    case "hex":return o+'width="30" height="26"><path d="M15 2L27 8.5V21L15 27.5L3 21V8.5Z" fill="'+dk+'" fill-opacity=".28" stroke="'+c2+'" stroke-width="1.8" opacity=".8"/></pattern>';
    case "camo":return o+'width="76" height="56"><ellipse cx="16" cy="14" rx="15" ry="9" fill="'+dk+'" opacity=".6"/><ellipse cx="52" cy="34" rx="17" ry="11" fill="'+c2+'" opacity=".55"/><ellipse cx="26" cy="46" rx="12" ry="7" fill="'+dk+'" opacity=".55"/><ellipse cx="66" cy="8" rx="10" ry="6" fill="'+lt+'" opacity=".45"/></pattern>';
    case "bolt":return o+'width="40" height="30"><path d="M7 2L22 15L14 15L30 29" fill="none" stroke="'+c2+'" stroke-width="3" opacity=".85" stroke-linejoin="bevel"/><path d="M7 2L22 15L14 15L30 29" fill="none" stroke="#fff" stroke-width=".9" opacity=".8" stroke-linejoin="bevel"/></pattern>';
    case "flame":return o+'width="34" height="42"><path d="M17 41C3 31 11 21 15 14C17 20 21 20 21 12C32 22 32 32 17 41Z" fill="'+c2+'" opacity=".62"/><path d="M17 38C10 32 14 27 17 22C19 26 23 28 17 38Z" fill="'+lt+'" opacity=".6"/></pattern>';
    case "wave":return o+'width="46" height="22"><path d="M0 11Q11.5 -1 23 11T46 11" fill="none" stroke="'+c2+'" stroke-width="2.6" opacity=".75"/><path d="M0 18Q11.5 6 23 18T46 18" fill="none" stroke="'+lt+'" stroke-width="1" opacity=".55"/></pattern>';
    default:return o+'width="6" height="4"><rect width="6" height="1" y="0" fill="#fff" opacity=".07"/><rect width="6" height="1" y="2" fill="#000" opacity=".08"/></pattern>';
  }
}

var DK=[[0,"#5b6678"],[.14,"#3e4757"],[.6,"#232a36"],[1,"#0f1319"]];
var MT=[[0,"#f4f7fb"],[.16,"#c9d1dd"],[.44,"#7f8999"],[.5,"#a2abb9"],[.78,"#5a6477"],[1,"#2c3340"]];
var GL=[[0,"#bfe9ff"],[.35,"#4c9ad0"],[.6,"#1d4a78"],[1,"#0a1a2e"]];
var SH=[[0,"#ffffff",.46],[.2,"#ffffff",.14],[.5,"#ffffff",0],[.78,"#000000",.2],[1,"#000000",.55]];

function item(shape,sk,label,o){
  var S=SHAPES[shape];if(!S)return"";
  o=o||{};
  var id="a"+(++N),c1=sk[2],c2=sk[3],pk=sk[4],rar=sk[5]|0;
  var bb=BB[shape]||[0,0,400,180],bw=bb[2]-bb[0],bh=bb[3]-bb[1];
  var mx=o.mx!=null?o.mx:16,my=o.my!=null?o.my:14,sc=Math.min((400-2*mx)/bw,(180-2*my)/bh);
  var tx=200-(bb[0]+bw/2)*sc,ty=92-(bb[1]+bh/2)*sc;
  var ps=(.8/sc).toFixed(3);
  var base=[[0,c1],[.5,mix(c1,c2,.55)],[1,c2]];
  var d='<defs>'+
   '<linearGradient id="'+id+'s" gradientUnits="userSpaceOnUse" x1="'+bb[0]+'" y1="'+bb[1]+'" x2="'+bb[2]+'" y2="'+(bb[1]+bh*.8)+'">'+stops([[0,mix(c1,"#000",.25)],[.35,c1],[.7,mix(c1,c2,.6)],[1,c2]])+'</linearGradient>'+
   '<linearGradient id="'+id+'h" x1="0" y1="0" x2="0" y2="1">'+stops(SH)+'</linearGradient>'+
   '<linearGradient id="'+id+'d" x1="0" y1="0" x2="0" y2="1">'+stops(DK)+'</linearGradient>'+
   '<linearGradient id="'+id+'m" x1="0" y1="0" x2="0" y2="1">'+stops(MT)+'</linearGradient>'+
   '<linearGradient id="'+id+'g" x1="0" y1="0" x2="1" y2="1">'+stops(GL)+'</linearGradient>'+
   '<linearGradient id="'+id+'w" gradientUnits="userSpaceOnUse" x1="'+bb[0]+'" y1="'+bb[1]+'" x2="'+bb[2]+'" y2="'+bb[3]+'">'+stops([[0,"#fff",0],[.36,"#fff",0],[.47,"#fff",.26],[.56,"#fff",0],[.8,"#fff",.08],[1,"#fff",0]])+'</linearGradient>'+
   pat(pk,id+"p",c1,c2,ps)+
   '<radialGradient id="'+id+'o"><stop offset="0" stop-color="#000" stop-opacity=".5"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>'+
   (rar>=3?'<radialGradient id="'+id+'a"><stop offset="0" stop-color="'+c2+'" stop-opacity="'+(rar>3?.5:.34)+'"/><stop offset="1" stop-color="'+c2+'" stop-opacity="0"/></radialGradient>':'')+
   '<filter id="'+id+'f" x="-4%" y="-8%" width="108%" height="116%" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" stdDeviation="1.3" result="bl"/><feSpecularLighting in="bl" surfaceScale="3" specularConstant=".75" specularExponent="16" lighting-color="#ffffff" result="sp"><feDistantLight azimuth="235" elevation="50"/></feSpecularLighting><feComposite in="sp" in2="SourceAlpha" operator="in" result="s2"/><feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="s2"/></feMerge></filter>'+
  '</defs>';
  var bd="",body="";
  var k=0;
  S.p.forEach(function(q){
    var t=q[0],p=q[1];
    if(t==="b"){var u=id+"u"+(k++);
      bd+='<path id="'+u+'" d="'+p+'"/>';
      body+='<use href="#'+u+'" xlink:href="#'+u+'" fill="url(#'+id+'s)" stroke="rgba(0,0,0,.65)" stroke-width="1.5" fill-rule="evenodd"/>'+
        '<use href="#'+u+'" xlink:href="#'+u+'" fill="url(#'+id+'p)" stroke="none" fill-rule="evenodd"/>'+
        '<use href="#'+u+'" xlink:href="#'+u+'" fill="url(#'+id+'h)" stroke="none" fill-rule="evenodd"/>'+
        '<use href="#'+u+'" xlink:href="#'+u+'" fill="url(#'+id+'w)" stroke="none" fill-rule="evenodd"/>';
    }
    else if(t==="d")body+='<path d="'+p+'" fill="url(#'+id+'d)" stroke="rgba(0,0,0,.7)" stroke-width="1.2" fill-rule="evenodd"/>';
    else if(t==="m")body+='<path d="'+p+'" fill="url(#'+id+'m)" stroke="rgba(0,0,0,.6)" stroke-width="1.1" fill-rule="evenodd"/>';
    else if(t==="g")body+='<path d="'+p+'" fill="url(#'+id+'g)" stroke="rgba(0,0,0,.7)" stroke-width="1" fill-rule="evenodd"/>';
    else if(t==="l")body+='<path d="'+p+'" fill="none" stroke="rgba(255,255,255,.42)" stroke-width="1.3"/>';
    else if(t==="k")body+='<path d="'+p+'" fill="none" stroke="rgba(0,0,0,.55)" stroke-width="1.4"/>';
    else if(t==="e")body+='<path d="'+p+'" fill="none" stroke="'+c2+'" stroke-width="2" opacity=".9"/>';
    else if(t==="c")body+='<path d="'+p+'" fill="'+c2+'" stroke="rgba(0,0,0,.5)" stroke-width=".8"/>';
  });
  var out='<svg class="isvg" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 400 180" role="img" aria-label="'+esc(label||"")+'">'+d.replace("</defs>",bd+"</defs>");
  if(rar>=3)out+='<ellipse cx="200" cy="92" rx="190" ry="84" fill="url(#'+id+'a)"/>';
  out+='<ellipse cx="200" cy="'+(my+bh*sc+(180-2*my-bh*sc)/2+6).toFixed(1)+'" rx="'+Math.min(185,bw*sc*.46).toFixed(1)+'" ry="7" fill="url(#'+id+'o)"/>';
  out+='<g transform="translate('+tx.toFixed(2)+' '+ty.toFixed(2)+') scale('+sc.toFixed(4)+')"><g filter="url(#'+id+'f)" stroke-linejoin="round" stroke-linecap="round">'+body+'</g></g>';
  if(rar>=4)out+='<path d="M0 -9L2.2 -2.2L9 0L2.2 2.2L0 9L-2.2 2.2L-9 0L-2.2 -2.2Z" fill="#fff" opacity=".9" transform="translate(88 46)"/><path d="M0 -6L1.5 -1.5L6 0L1.5 1.5L0 6L-1.5 1.5L-6 0L-1.5 -1.5Z" fill="#fff" opacity=".8" transform="translate(318 62)"/>';
  return out+'</svg>';
}
window.SFArt={item:item,SHAPES:SHAPES,BB:BB,mix:mix,esc:esc,stops:stops,_n:function(){return++N}};
})();
(function(){
var S=window.SFArt.SHAPES;
function R(x,y,w,h,r){r=r||0;if(!r)return"M"+x+" "+y+"H"+(x+w)+"V"+(y+h)+"H"+x+"Z";return"M"+(x+r)+" "+y+"H"+(x+w-r)+"Q"+(x+w)+" "+y+" "+(x+w)+" "+(y+r)+"V"+(y+h-r)+"Q"+(x+w)+" "+(y+h)+" "+(x+w-r)+" "+(y+h)+"H"+(x+r)+"Q"+x+" "+(y+h)+" "+x+" "+(y+h-r)+"V"+(y+r)+"Q"+x+" "+y+" "+(x+r)+" "+y+"Z"}
function C(cx,cy,r){return"M"+(cx-r)+" "+cy+"a"+r+" "+r+" 0 1 0 "+(2*r)+" 0a"+r+" "+r+" 0 1 0 "+(-2*r)+" 0Z"}
function V(x0,x1,y0,y1,st){var s="";for(var x=x0;x<=x1;x+=st)s+="M"+x+" "+y0+"V"+y1;return s}
function Hl(y0,y1,x0,x1,st){var s="";for(var y=y0;y<=y1;y+=st)s+="M"+x0+" "+y+"H"+x1;return s}
function Dg(x0,x1,y0,y1,st,dx){var s="";for(var x=x0;x<=x1;x+=st)s+="M"+x+" "+y0+"L"+(x+dx)+" "+y1;return s}
function Cs(list,r){return list.map(function(p){return C(p[0],p[1],r)}).join("")}
window.SFArt.H={R:R,C:C,V:V,Hl:Hl,Dg:Dg,Cs:Cs};

/* ================= AKR ================= */
S.akr={p:[
["d",R(300,86,80,4,1)],
["d","M198 100 L234 100 C238 122 250 144 274 156 L258 172 C228 154 204 132 198 100 Z"],
["l","M236 104 C240 124 252 144 272 156"],
["k","M206 118 L230 110 M214 132 L236 122 M226 146 L246 134"],
["b","M12 62 L98 67 L99 100 L28 126 Q12 130 11 114 Z"],
["d","M6 60 L16 60 L18 126 Q12 130 6 126 Z"],
["k","M26 76 Q58 78 94 82 M24 92 Q58 92 94 94 M30 108 Q60 102 96 98"],
["b","M122 100 L150 100 L154 114 L148 142 Q146 148 138 148 L128 148 Q120 146 121 138 Z"],
["k","M126 112 L148 112 M125 122 L146 122 M124 132 L144 132"],
["d","M142 100 Q143 126 168 126 L192 123 L192 116 L170 118 Q155 117 153 100 Z"],
["b","M97 66 L101 58 L206 56 L214 66 L214 100 L97 103 Z"],
["b","M214 66 L296 68 Q302 70 302 78 L302 92 Q302 98 296 98 L214 100 Z"],
["d","M206 56 L308 58 L308 67 L206 67 Z"],
["d","M302 54 L322 54 L324 90 L302 90 Z"],
["d","M322 74 L388 75 L388 83 L322 84 Z"],
["d","M336 58 L356 58 L358 76 L334 76 Z"],
["d","M343 44 L349 44 L350 58 L342 58 Z"],
["d","M384 69 L398 71 L400 88 L384 90 Z"],
["d","M168 48 L196 49 L198 57 L166 57 Z"],
["k","M128 80 L198 78"],
["k","M110 60 L110 67 M150 58 L150 67 M190 57 L190 67"],
["k","M232 76 L232 92 M240 76 L240 92 M248 76 L248 92 M256 76 L256 92 M264 76 L264 92 M272 76 L272 92 M280 76 L280 92"],
["l","M102 60 L204 58"],
["l","M16 64 L96 69"],
["l","M218 69 L294 71"],
["e","M101 97 L212 95"],
["m",Cs([[112,90],[196,90],[152,70]],2.4)],
["k","M388 78 L398 78 M388 83 L398 83"]
]};

/* ================= M4 ================= */
S.m4={p:[
["d","M180 104 L204 104 L210 152 Q211 160 204 162 L192 164 Q184 164 184 158 Z"],
["k","M184 124 L206 122 M185 134 L208 132 M186 144 L209 142"],
["l","M182 106 L186 158"],
["d","M92 76 L124 76 L124 90 L92 90 Z"],
["b","M10 66 L96 70 L98 92 L58 112 L22 112 Q10 112 10 100 Z"],
["d","M5 64 L13 64 L15 110 Q10 114 5 110 Z"],
["k","M30 76 L90 80 M24 86 L92 88"],
["d","M132 100 L154 100 L154 112 L146 138 Q144 142 138 142 L130 142 Q124 142 125 136 Z"],
["k","M132 112 L152 110 M129 122 L149 120 M127 132 L144 130"],
["d","M152 102 Q154 120 172 120 L190 118 L190 112 L174 114 Q164 113 162 102 Z"],
["b","M108 62 L224 62 L224 84 L208 84 L206 104 L108 100 Z"],
["d","M112 52 L224 52 L224 62 L112 62 Z"],
["k",V(118,220,52,62,8)],
["d","M94 54 L116 54 L116 62 L94 62 Z"],
["d","M166 70 L178 70 L178 82 L166 82 Z"],
["k","M120 82 L200 82"],
["b","M224 58 L306 60 L306 92 L224 92 Z"],
["k","M236 60 L236 92 M248 60 L248 92 M260 60 L260 92 M272 60 L272 92 M284 60 L284 92 M296 60 L296 92"],
["l","M226 62 L304 64"],
["d","M306 70 L350 70 L350 78 L306 78 Z"],
["d","M326 46 L342 46 L344 72 L324 72 Z"],
["d","M332 32 L336 32 L337 46 L331 46 Z"],
["d","M346 64 L388 64 L390 84 L346 84 Z"],
["k","M356 64 L356 84 M366 64 L366 84 M376 64 L376 84"],
["e","M110 96 L206 100"],
["m",Cs([[136,74],[196,92]],2.2)]
]};

/* ================= FAL ================= */
S.fal={p:[
["d","M170 102 L210 102 L209 158 Q208 164 201 164 L180 164 Q172 164 172 158 Z"],
["k","M176 130 L208 130 M176 142 L208 142 M176 154 L208 154"],
["b","M10 68 L102 72 L102 100 L30 114 Q12 118 11 106 Z"],
["d","M5 66 L14 66 L16 114 Q10 118 5 114 Z"],
["k","M28 78 L96 80 M26 90 L98 90"],
["b","M126 102 L152 102 L154 116 L148 146 Q146 152 138 152 L130 152 Q122 150 123 144 Z"],
["d","M146 104 Q148 124 170 124 L192 122 L192 116 L172 118 Q158 117 156 104 Z"],
["b","M100 64 L218 60 L222 70 L222 100 L100 104 Z"],
["d","M108 48 L216 46 L216 60 L108 62 Z"],
["d","M116 38 L134 38 L136 48 L114 48 Z"],
["k","M110 62 L214 60 M150 48 L150 60 M180 47 L180 60"],
["b","M222 62 L318 64 L318 98 L222 100 Z"],
["d",R(236,72,24,9,4)+R(268,72,24,9,4)+R(236,84,24,9,4)+R(268,84,24,9,4)],
["l","M224 64 L316 66"],
["d","M318 56 L338 56 L338 92 L318 92 Z"],
["d","M334 44 L344 44 L344 92 L334 92 Z"],
["d","M338 72 L376 72 L376 80 L338 80 Z"],
["d","M370 62 L398 62 L400 90 L370 90 Z"],
["k","M380 62 L380 90 M390 62 L390 90"],
["e","M102 98 L220 96"],
["m",Cs([[116,92],[208,92]],2.4)]
]};

/* ================= AWM ================= */
S.sniper={p:[
["d","M156 106 L188 106 L188 130 L156 130 Z"],
["l","M158 110 L158 128"],
["b","M12 82 L56 78 L66 70 L112 70 L112 112 L76 118 L64 128 L14 132 Q10 132 10 128 Z M30 92 L62 90 Q70 90 70 98 L68 106 Q66 112 58 112 L30 114 Q24 114 24 106 L24 98 Q24 92 30 92 Z"],
["d","M6 80 L14 80 L16 134 Q10 136 6 132 Z"],
["b","M102 112 L124 112 L128 152 Q128 158 120 158 L110 158 Q102 158 102 152 Z"],
["k","M106 124 L126 124 M106 134 L126 134 M106 144 L127 144"],
["d","M122 112 Q124 134 146 134 L160 132 L160 124 L146 126 Q136 125 134 112 Z"],
["b","M110 76 L204 76 L206 106 L110 108 Z"],
["b","M206 82 L276 84 L276 106 L206 106 Z"],
["d","M120 60 L134 60 L134 76 L120 76 Z M180 60 L194 60 L194 76 L180 76 Z"],
["d","M96 44 L214 44 L214 60 L96 60 Z"],
["d","M82 46 L98 43 L98 61 L82 58 Z"],
["d","M204 38 L246 36 L246 68 L204 66 Z"],
["g","M246 38 L252 41 L252 64 L246 66 Z"],
["d","M142 34 L158 34 L158 44 L142 44 Z"],
["d","M168 50 L178 50 L178 58 L168 58 Z"],
["k","M110 52 L200 52 M214 44 L214 60 M204 50 L246 50"],
["l","M100 46 L212 46"],
["m","M124 90 L112 100 L106 98 Q103 94 107 91 L119 82 Z"],
["m",C(108,98,4.8)],
["d","M276 90 L376 90 L376 98 L276 98 Z"],
["d","M370 84 L400 84 L400 104 L370 104 Z"],
["k",V(378,396,84,104,6)],
["m","M238 104 L222 146 L229 149 L247 106 Z M256 104 L264 146 L271 144 L263 104 Z"],
["m",C(243,104,5)+C(259,104,4)],
["e","M112 104 L206 104"],
["m",C(130,96,2.4)+C(196,96,2.4)]
]};

/* ================= M40 ================= */
S.sniper2={p:[
["b","M8 88 L64 82 L112 84 L124 96 L130 100 L274 100 L278 106 L278 114 L152 122 L128 124 L110 122 L108 152 Q106 160 98 160 L84 160 Q76 160 78 152 L80 130 L26 142 Q8 144 8 130 Z"],
["d","M4 86 L13 86 L14 138 Q9 142 4 138 Z"],
["k","M24 100 Q60 98 100 98 M28 116 Q60 112 104 112 M150 108 L270 106 M150 114 L270 112"],
["d","M124 80 L198 80 L198 100 L124 100 Z"],
["d","M196 84 L384 84 L384 92 L196 92 Z"],
["l","M200 86 L382 86"],
["d","M378 80 L396 80 L396 96 L378 96 Z"],
["d","M346 76 L356 76 L356 84 L346 84 Z"],
["d","M132 62 L146 62 L146 80 L132 80 Z M178 62 L192 62 L192 80 L178 80 Z"],
["d","M110 46 L214 46 L214 62 L110 62 Z"],
["d","M96 48 L112 45 L112 63 L96 60 Z"],
["d","M204 42 L240 40 L240 68 L204 66 Z"],
["g","M240 42 L245 45 L245 64 L240 67 Z"],
["d","M150 36 L164 36 L164 46 L150 46 Z"],
["l","M112 48 L212 48"],
["m","M130 84 L118 96 L112 94 Q109 90 113 87 L125 77 Z"],
["m",C(114,93,4.5)],
["d","M150 120 L180 120 L180 128 L150 128 Z"],
["d","M130 122 Q132 140 152 140 L172 138 L172 130 L154 132 Q144 131 142 122 Z"],
["e","M126 96 L198 96"]
]};

/* ================= UMP45 ================= */
S.smg={p:[
["d","M146 100 L184 100 L186 168 L148 168 Z"],
["k",Hl(116,160,150,182,12)],
["l","M150 104 L152 164"],
["d","M12 68 L74 68 L74 76 L18 76 Z M12 74 L18 74 L18 104 L12 104 Z"],
["d","M4 62 L16 62 L16 108 L4 108 Z"],
["b","M70 58 L250 58 L262 66 L262 100 L70 100 Z"],
["d","M94 100 L124 100 L122 120 L110 152 Q108 158 100 158 L92 158 Q86 156 88 150 Z"],
["k","M96 112 L120 112 M94 124 L116 124 M92 136 L112 136"],
["d","M124 100 Q126 124 148 124 L168 122 L168 114 L150 116 Q138 115 136 100 Z"],
["d","M72 46 L240 46 L240 58 L72 58 Z"],
["k",V(80,236,46,58,8)],
["d","M236 38 L250 38 L252 46 L234 46 Z"],
["d","M82 38 L96 38 L98 46 L80 46 Z"],
["b","M262 66 L300 68 L300 94 L262 96 Z"],
["d","M300 72 L376 72 L376 88 L300 88 Z"],
["k","M312 72 L312 88 M326 72 L326 88 M340 72 L340 88 M354 72 L354 88"],
["d","M372 68 L398 68 L398 92 L372 92 Z"],
["k","M118 70 L240 70 M118 80 L240 80"],
["e","M72 96 L262 94"],
["m",Cs([[84,88],[250,88]],2.2)]
]};

/* ================= MP7 ================= */
S.mp7={p:[
["d","M124 96 L152 96 L156 172 L128 172 Z"],
["k",Hl(112,164,128,154,12)],
["d","M14 64 L84 64 L84 70 L20 70 Z M14 70 L20 70 L20 108 L14 108 Z M6 60 L16 60 L16 112 L6 112 Z"],
["b","M80 58 L226 58 L238 66 L238 98 L80 98 Z"],
["d","M98 98 L128 98 L126 120 L116 148 Q114 154 106 154 L98 154 Q92 152 94 146 Z"],
["d","M128 98 Q130 122 150 122 L170 120 L170 112 L152 114 Q142 113 140 98 Z"],
["d","M84 46 L222 46 L222 58 L84 58 Z"],
["k",V(92,218,46,58,7)],
["d","M150 30 L190 30 L192 46 L148 46 Z"],
["g","M172 33 L188 33 L188 44 L174 44 Z"],
["d","M226 66 L246 66 L246 98 L226 98 Z"],
["b","M236 70 L296 72 L296 94 L236 96 Z"],
["d","M296 78 L388 78 L388 92 L296 92 Z"],
["k","M312 78 L312 92 M328 78 L328 92 M344 78 L344 92 M360 78 L360 92 M376 78 L376 92"],
["d","M232 98 L262 98 L262 118 L232 118 Z"],
["k","M240 98 L240 118 M250 98 L250 118"],
["l","M86 60 L224 60"],
["e","M80 94 L238 94"],
["m",Cs([[96,80],[212,88]],2.2)]
]};

/* ================= Mac-10 ================= */
S.mac={p:[
["d","M110 100 L148 100 L152 172 L112 172 Z"],
["k",Hl(116,164,114,150,12)],
["d","M6 60 L14 60 L14 104 L6 104 Z M10 60 L122 60 L122 66 L16 66 Z M10 98 L122 98 L122 104 L16 104 Z"],
["b","M114 56 L260 56 L266 64 L266 100 L114 100 Z"],
["d","M132 44 L156 44 L158 56 L130 56 Z"],
["m",C(144,40,5)],
["d","M126 100 Q128 122 148 122 L172 120 L172 112 L150 114 Q140 113 138 100 Z"],
["d","M180 46 L196 46 L196 56 L180 56 Z M236 46 L252 46 L252 56 L236 56 Z"],
["d","M266 70 L296 70 L296 90 L266 90 Z"],
["d","M296 66 L398 66 L398 94 L296 94 Z"],
["k","M312 66 L312 94 M328 66 L328 94 M344 66 L344 94 M360 66 L360 94 M376 66 L376 94"],
["l","M298 68 L396 68"],
["k","M122 70 L256 70 M122 78 L256 78"],
["e","M114 96 L266 96"],
["m",Cs([[126,90],[252,90]],2.4)]
]};
})();
(function(){
var S=window.SFArt.SHAPES,H=window.SFArt.H,R=H.R,C=H.C,V=H.V,Dg=H.Dg,Cs=H.Cs,Hl=H.Hl;
/* ================= USP ================= */
S.usp={p:[
["d",R(236,42,98,24,4)],
["k",V(252,322,42,66,14)],
["l","M240 45 L332 45"],
["d","M58 64 L124 64 L118 80 L104 142 Q102 150 94 150 L60 150 Q50 150 52 141 L64 86 Q62 72 58 62 Z"],
["k","M68 86 L112 86 M66 96 L110 96 M64 106 L108 106 M62 116 L106 116 M60 126 L104 126 M58 136 L102 136"],
["d","M58 150 L100 150 L100 156 Q100 160 96 160 L62 160 Q58 160 58 156 Z"],
["d","M150 64 L234 64 L234 72 L182 74 L150 74 Z"],
["d","M136 72 L178 72 Q184 74 182 82 L178 90 Q172 102 148 102 L134 102 Z M146 82 L166 82 L164 88 Q160 94 150 94 L146 94 Z"],
["m","M140 80 L146 80 L146 96 L140 96 Z"],
["b","M62 38 L226 38 Q236 38 236 48 L236 64 L58 64 L56 48 Q56 38 62 38 Z"],
["k",V(66,92,42,62,6)+V(196,218,42,62,6)],
["d","M118 42 L170 42 L170 56 L118 56 Z"],
["l","M64 41 L226 41"],
["d","M62 30 L80 30 L82 38 L60 38 Z"],
["d","M212 30 L226 30 L227 38 L211 38 Z"],
["e","M58 60 L236 60"],
["m",C(246,88,0.1)]
]};

/* ================= G22 ================= */
S.g22={p:[
["d","M58 62 L124 62 L118 80 L104 142 Q102 150 94 150 L60 150 Q50 150 52 141 L64 86 Q62 72 58 62 Z"],
["k","M68 86 L112 86 M66 96 L110 96 M64 106 L108 106 M62 116 L106 116 M60 126 L104 126 M58 136 L102 136"],
["d","M146 62 L226 62 L226 74 L188 76 L156 76 Z"],
["l","M150 70 L224 70"],
["d","M140 72 L180 72 Q186 74 184 82 L180 90 Q174 102 150 102 L136 102 Z M148 82 L168 82 L166 88 Q162 94 152 94 L148 94 Z"],
["b","M60 36 L226 36 L238 46 L238 62 L56 62 L54 46 Q54 36 60 36 Z"],
["k",V(62,84,40,58,5)+"M120 40 L170 40"],
["d","M120 41 L170 41 L170 53 L120 53 Z"],
["l","M62 39 L224 39"],
["d","M60 28 L78 28 L80 36 L58 36 Z"],
["d","M210 28 L226 28 L227 36 L209 36 Z"],
["d","M58 150 L100 150 L100 156 Q100 160 96 160 L62 160 Q58 160 58 156 Z"],
["e","M56 58 L238 58"]
]};

/* ================= P350 ================= */
S.p350={p:[
["d","M58 62 L124 62 L118 80 L104 142 Q102 150 94 150 L60 150 Q50 150 52 141 L64 86 Q62 72 58 62 Z"],
["k","M68 86 L112 86 M66 96 L110 96 M64 106 L108 106 M62 116 L106 116 M60 126 L104 126 M58 136 L102 136"],
["d","M146 62 L232 62 L232 72 L190 76 L156 76 Z"],
["d","M140 72 L182 72 Q188 74 186 82 L182 90 Q176 102 152 102 L138 102 Z M148 82 L170 82 L168 88 Q164 94 154 94 L148 94 Z"],
["b","M60 34 L222 34 Q236 34 238 46 L238 62 L56 62 L54 44 Q54 34 60 34 Z"],
["d",R(78,38,38,22,6)+R(124,38,60,22,6)],
["l","M62 37 L224 37"],
["k",V(194,222,38,58,6)],
["d","M62 26 L82 26 L84 34 L60 34 Z"],
["d","M214 26 L228 26 L229 34 L213 34 Z"],
["d","M58 150 L100 150 L100 156 Q100 160 96 160 L62 160 Q58 160 58 156 Z"],
["e","M56 58 L238 58"]
]};

/* ================= Desert Eagle ================= */
S.deagle={p:[
["d","M58 70 L132 70 L126 88 L110 150 Q108 158 100 158 L60 158 Q50 158 52 149 L66 94 Q64 80 58 70 Z"],
["k","M68 96 L120 96 M66 108 L117 108 M63 120 L114 120 M60 132 L111 132 M58 144 L108 144"],
["d","M58 158 L106 158 L106 164 Q106 168 102 168 L62 168 Q58 168 58 164 Z"],
["d","M156 70 L252 70 L252 80 L196 84 L162 84 Z"],
["d","M144 80 L190 80 Q196 82 194 90 L190 98 Q184 110 158 110 L142 110 Z M154 90 L178 90 L176 96 Q172 102 160 102 L154 102 Z"],
["b","M58 34 L252 34 L266 44 L266 70 L58 70 L54 48 Q54 34 58 34 Z"],
["d","M246 40 L330 40 L330 62 L246 62 Z"],
["k",V(262,320,40,62,12)],
["l","M60 38 L260 38"],
["k","M70 54 L120 54 M130 54 L240 54"],
["d","M62 24 L90 24 L92 34 L60 34 Z"],
["d","M236 24 L254 24 L256 34 L234 34 Z"],
["e","M56 66 L264 66"],
["m",Cs([[100,52],[230,52]],2.6)]
]};

/* ================= FP6 ================= */
S.shotgun={p:[
["b","M8 84 L84 78 L124 84 L124 112 L44 128 Q10 134 8 116 Z"],
["d","M4 82 L13 82 L14 120 Q9 124 4 120 Z"],
["k","M26 94 L100 90 M26 106 L100 100"],
["d","M120 76 L204 76 L204 110 L120 110 Z"],
["d","M130 110 Q132 132 156 132 L176 130 L176 122 L158 124 Q146 123 144 110 Z"],
["d","M204 70 L396 70 L396 78 L204 78 Z"],
["k",V(212,390,70,78,6)],
["d","M204 80 L392 80 L392 90 L204 90 Z"],
["d","M204 94 L352 94 L352 102 L204 102 Z"],
["d","M346 92 L360 92 L360 104 L346 104 Z"],
["b","M236 98 L322 98 L322 120 Q322 126 316 126 L242 126 Q236 126 236 120 Z"],
["k",V(246,312,102,122,9)],
["l","M238 101 L320 101"],
["d","M388 66 L398 66 L398 92 L388 92 Z"],
["d","M376 62 L382 62 L382 70 L376 70 Z"],
["d","M128 100 L190 100 L190 108 L128 108 Z"],
["e","M122 106 L204 106"],
["m",Cs([[134,88],[196,88]],2.4)]
]};
})();
(function(){
var S=window.SFArt.SHAPES,H=window.SFArt.H,R=H.R,C=H.C,V=H.V,Dg=H.Dg,Cs=H.Cs,Hl=H.Hl;
/* ================= Knives ================= */
S.kara={p:[
["m","M64 108 a24 24 0 1 0 -48 0 a24 24 0 1 0 48 0Z M53 108 a13 13 0 1 1 -26 0 a13 13 0 1 1 26 0Z"],
["d","M56 92 Q58 82 70 82 L168 74 Q176 74 178 82 L184 104 Q186 112 176 114 L72 126 Q56 126 54 112 Z"],
["k","M86 86 L92 120 M102 85 L108 118 M118 83 L124 117 M134 81 L140 115 M150 79 L156 113"],
["l","M66 88 L168 78"],
["m","M164 70 L188 66 L198 112 L180 116 Z"],
["b","M184 68 C252 18 348 32 392 144 C350 100 284 86 198 110 Z"],
["l","M204 104 C286 82 350 98 388 138"],
["k","M196 80 C258 44 330 56 368 120"],
["m",C(176,94,3.2)]
]};
S.bfly={p:[
["d","M14 98 L206 94 L206 110 L14 114 Q6 114 6 106 Q6 98 14 98 Z"],
["m","M14 84 L206 80 L206 96 L14 100 Q6 100 6 92 Q6 84 14 84 Z"],
["d",R(30,86,160,8,4)],
["k",V(40,180,86,94,10)],
["m",C(196,96,6)+C(22,99,4)],
["b","M200 78 L330 66 Q372 62 394 96 L330 108 L200 112 Z"],
["l","M208 106 L330 102 L388 96"],
["k","M212 90 L322 82"],
["m",C(214,95,3)]
]};
S.kunai={p:[
["m","M60 92 a26 26 0 1 0 -52 0 a26 26 0 1 0 52 0Z M49 92 a15 15 0 1 1 -30 0 a15 15 0 1 1 30 0Z"],
["d","M56 82 L178 80 L178 104 L56 102 Z"],
["k",Dg(64,170,82,102,10,8)],
["m","M172 70 L190 70 L190 114 L172 114 Z"],
["b","M188 92 L250 52 Q318 36 394 92 Q318 148 250 132 Z"],
["l","M190 92 L392 92"],
["k","M200 84 L380 88 M200 100 L380 96"]
]};
S.tanto={p:[
["m","M14 78 L32 78 L32 112 L14 112 Q10 112 10 106 L10 84 Q10 78 14 78 Z"],
["d","M30 80 L152 78 L152 112 L30 110 Z"],
["k",Dg(36,140,80,110,12,10)+Dg(46,150,80,110,12,-10)],
["m","M150 66 L164 66 L164 124 L150 124 Z"],
["m","M164 74 L178 74 L178 116 L164 116 Z"],
["b","M178 78 L384 78 L396 86 L360 110 L178 110 Z"],
["l","M186 102 L352 102 L388 88"],
["k","M186 84 L380 82"]
]};
S.bayo={p:[
["m","M10 74 L30 74 L30 114 L10 114 Q6 114 6 108 L6 80 Q6 74 10 74 Z"],
["d","M28 76 L150 74 L150 112 L28 114 Z"],
["k",V(40,140,78,110,10)],
["m","M148 60 L166 60 L166 124 L148 124 Z"],
["m","M168 60 a11 11 0 1 0 -22 0 a11 11 0 1 0 22 0Z M161 60 a4 4 0 1 1 -8 0 a4 4 0 1 1 8 0Z"],
["b","M166 76 L340 68 L396 98 L330 112 L166 112 Z"],
["k","M186 76 L190 70 L194 76 L198 70 L202 76 L206 70 L210 76 L214 70 L218 76 L222 70 L226 76"],
["l","M182 92 L330 88"],
["l","M180 108 L330 106 L388 98"],
["d",C(300,96,5)]
]};
S.dag={p:[
["m",C(30,92,17)],
["d","M44 80 L158 78 L158 106 L44 104 Z"],
["k",V(56,150,80,104,9)],
["m","M156 50 L178 62 L178 122 L156 134 Q146 92 156 50 Z"],
["b","M178 70 L392 90 L396 94 L392 98 L178 118 Z"],
["l","M180 94 L394 94"],
["k","M184 86 L380 92 M184 102 L380 96"]
]};

/* ================= Gloves (fingers point right, thumb on top) ================= */
function fin(xb,yc,len,w,t){var h=w/2,x2=xb+len,y2=yc+t;return"M"+xb+" "+(yc-h)+"L"+(x2-h)+" "+(y2-h)+"A"+h+" "+h+" 0 0 1 "+(x2-h)+" "+(y2+h)+"L"+xb+" "+(yc+h)+"Z"}
var F=[[204,56,124,26,-6],[204,82,146,27,-2],[204,108,132,26,2],[204,132,98,22,6]];
function fingers(){return F.map(function(f){return["b",fin(f[0],f[1],f[2],f[3],f[4])]})}
function joints(){var s="";F.forEach(function(f){[.38,.68].forEach(function(t){var x=f[0]+f[2]*t,y=f[1]+f[4]*t,h=f[3]/2-2;s+="M"+x+" "+(y-h)+"Q"+(x+3)+" "+y+" "+x+" "+(y+h)})});return s}
var THUMB="M108 52 C118 34 150 16 188 10 Q208 6 212 20 Q214 32 198 38 C176 46 168 54 160 60 Z";
var HAND="M90 56 L150 44 L206 42 L212 94 L206 146 L150 142 L90 130 Z";
function cuff(x0,x1){return"M"+(x0+12)+" 54 Q"+x0+" 54 "+x0+" 66 L"+x0+" 120 Q"+x0+" 132 "+(x0+12)+" 132 L"+x1+" 130 L"+x1+" 56 Z"}
S.gsport={p:[
["b",cuff(12,94)],["d","M58 54 L92 56 L92 130 L58 132 Z"],["k",V(64,88,58,128,6)],
["b",HAND],["b",THUMB]].concat(fingers(),[
["d","M196 42 Q220 46 220 94 Q220 142 196 146 L208 146 Q234 140 234 94 Q234 48 208 42 Z"],
["d",Cs([[120,76],[134,74],[148,72],[120,92],[134,92],[148,92],[120,108],[134,110],[148,112]],3)],
["e","M96 66 L196 52 M96 122 L196 134"],
["k",joints()],
["l","M210 50 L320 44 M210 76 L344 74 M210 102 L330 104 M210 126 L296 132"]
])};
S.gracer={p:[
["b",cuff(30,96)],["d","M30 112 L96 112 L96 122 L30 124 Z"],
["b",HAND],["b",THUMB]].concat(fingers(),[
["d",R(196,44,22,24,8)+R(196,70,22,24,8)+R(196,96,22,24,8)+R(196,122,20,20,8)],
["d",R(262,46,16,18,6)+R(286,72,16,18,6)+R(274,98,16,18,6)+R(250,124,14,16,6)],
["e","M100 70 L190 58 M100 118 L190 128"],
["k",joints()],
["l","M104 80 L190 70"]
])};
S.gmoto={p:[
["b","M22 40 Q8 40 8 54 L8 134 Q8 148 22 148 L100 134 L100 54 Z"],["d","M26 80 L96 78 L96 92 L26 94 Z"],["m",R(52,78,18,16,3)],
["b",HAND],["b",THUMB]].concat(fingers(),[
["d","M112 54 L190 46 L198 94 L190 140 L112 128 Q100 94 112 54 Z"],
["k","M124 62 L184 54 M120 94 L192 94 M124 124 L184 134"],
["d",R(222,44,30,22,8)+R(228,70,34,23,8)+R(224,96,32,22,8)+R(218,121,24,20,8)],
["d",R(276,40,26,20,8)+R(300,68,30,20,8)+R(286,96,28,20,8)+R(250,124,22,18,8)],
["k",joints()]
])};
S.gwrap={p:[
["b",cuff(18,96)],
["b",HAND],["b",THUMB]].concat(fingers(),[
["k",Dg(26,90,56,130,12,10)],
["k",Dg(100,190,46,142,16,24)+Dg(110,200,46,142,16,-24)],
["d","M200 44 Q218 46 218 94 Q218 142 200 144 L212 144 Q226 140 226 94 Q226 48 212 44 Z"],
["k",joints()],
["l","M100 60 L196 48"]
])};
S.ghydra={p:[
["b",cuff(14,94)],["d","M14 66 L94 64 L94 74 L14 76 Z M14 104 L94 106 L94 116 L14 114 Z"],["m",R(46,62,14,16,3)+R(46,102,14,16,3)],
["b",HAND],["b",THUMB]].concat(fingers(),[
["d","M112 60 L150 50 L196 50 L196 140 L150 136 L112 126 Q104 94 112 60 Z"],
["c","M130 70 L142 60 L154 70 L142 80 Z M160 66 L172 56 L184 66 L172 76 Z M130 98 L142 88 L154 98 L142 108 Z M160 94 L172 84 L184 94 L172 104 Z M130 124 L142 114 L154 124 L142 134 Z M160 122 L172 112 L184 122 L172 132 Z"],
["m","M318 44 L344 51 L318 58 Z M340 70 L370 80 L340 90 Z M328 98 L358 108 L328 118 Z M292 124 L316 132 L292 140 Z M196 12 L220 10 L204 26 Z"],
["k",joints()]
])};
})();
(function(){var B=window.SFArt.BB,o={"akr": [6, 44, 400, 172], "m4": [5, 32, 390, 164], "fal": [5, 38, 400, 164], "sniper": [6, 34, 400, 158], "sniper2": [4, 36, 396, 160], "smg": [4, 38, 398, 168], "mp7": [6, 30, 388, 172], "mac": [6, 35, 398, 172], "usp": [51.7, 30, 334, 160], "g22": [51.7, 28, 238, 160], "p350": [51.7, 26, 238, 160], "deagle": [51.7, 24, 330, 168], "shotgun": [4, 62, 398, 132], "kara": [16, 40.5, 392, 144], "bfly": [6, 65.6, 394, 114], "kunai": [8, 48.4, 394, 135.6], "tanto": [10, 66, 396, 124], "bayo": [6, 49, 396, 124], "dag": [13, 50, 396, 134], "gsport": [12, 9.1, 350, 149], "gracer": [30, 9.1, 350, 149], "gmoto": [8, 9.1, 350, 149], "gwrap": [18, 9.1, 352, 149], "ghydra": [14, 9.1, 370, 149]};for(var k in o)B[k]=o[k]})();
(function(){
var A=window.SFArt,st=A.stops,mix=A.mix;
/* Case models: an isometric hard case with lid, metal corners, latches and an emblem per case. */
var CS={
  recon:{c:"#4f6b3a",a:"#9be15d",e:"M0 -14a14 14 0 1 0 .1 0Z M0 -8a8 8 0 1 1 -.1 0Z M-20 0H-10 M10 0H20 M0 -20V-10 M0 10V20"},
  arsenal:{c:"#2e4a74",a:"#4aa3ff",e:"M-12 12V-6L-8 -14L-4 -6V12Z M-2 12V-6L2 -14L6 -6V12Z M8 12V-6L12 -14L16 -6V12Z"},
  glove:{c:"#4b2e74",a:"#b066ff",e:"M-12 14V-2Q-12 -6 -9 -6Q-6 -6 -6 -2V-12Q-6 -16 -3 -16Q0 -16 0 -12V-14Q0 -18 3 -18Q6 -18 6 -14V-10Q6 -13 9 -13Q12 -13 12 -10V6Q12 14 4 14Z"},
  blade:{c:"#6b2a1a",a:"#ffc83d",e:"M-16 16L-10 10L-6 14L-12 20Z M-8 8L14 -14Q18 -18 20 -16L-2 10Z"}
};
function caseSvg(id,label){
  var c=CS[id]||CS.recon,n="k"+A._n(),b=c.c,a=c.a;
  var top=mix(b,"#ffffff",.18),left=mix(b,"#000000",.12),right=mix(b,"#000000",.38);
  var d='<defs><linearGradient id="'+n+'t" x1="0" y1="0" x2="1" y2="1">'+st([[0,mix(top,"#fff",.2)],[1,top]])+'</linearGradient>'+
    '<linearGradient id="'+n+'l" x1="0" y1="0" x2="0" y2="1">'+st([[0,left],[1,mix(left,"#000",.35)]])+'</linearGradient>'+
    '<linearGradient id="'+n+'r" x1="0" y1="0" x2="0" y2="1">'+st([[0,right],[1,mix(right,"#000",.4)]])+'</linearGradient>'+
    '<linearGradient id="'+n+'m" x1="0" y1="0" x2="0" y2="1">'+st([[0,"#e9eef5"],[.5,"#8a94a6"],[1,"#3b4352"]])+'</linearGradient>'+
    '<radialGradient id="'+n+'g">'+'<stop offset="0" stop-color="'+a+'" stop-opacity=".55"/><stop offset="1" stop-color="'+a+'" stop-opacity="0"/></radialGradient>'+
    '<radialGradient id="'+n+'o"><stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs>';
  var s='<svg class="csvg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 200" role="img" aria-label="'+A.esc(label||"")+'">'+d;
  s+='<ellipse cx="120" cy="104" rx="118" ry="92" fill="url(#'+n+'g)"/>';
  s+='<ellipse cx="122" cy="182" rx="96" ry="12" fill="url(#'+n+'o)"/>';
  /* body faces */
  s+='<path d="M28 78 L120 118 L120 180 L28 140 Z" fill="url(#'+n+'l)" stroke="rgba(0,0,0,.6)" stroke-width="1.5"/>';
  s+='<path d="M120 118 L212 78 L212 140 L120 180 Z" fill="url(#'+n+'r)" stroke="rgba(0,0,0,.6)" stroke-width="1.5"/>';
  /* lid */
  s+='<path d="M28 62 L120 22 L212 62 L212 78 L120 118 L28 78 Z" fill="'+mix(b,"#000",.2)+'" stroke="rgba(0,0,0,.6)" stroke-width="1.5"/>';
  s+='<path d="M28 62 L120 22 L212 62 L120 102 Z" fill="url(#'+n+'t)" stroke="rgba(0,0,0,.55)" stroke-width="1.5"/>';
  s+='<path d="M52 62 L120 32 L188 62 L120 92 Z" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="2"/>';
  s+='<path d="M60 62 L120 36 L180 62 L120 88 Z" fill="none" stroke="rgba(0,0,0,.25)" stroke-width="1.5"/>';
  /* glowing seam between lid and body */
  s+='<path d="M28 78 L120 118 L212 78" fill="none" stroke="'+a+'" stroke-width="2.5" opacity=".95"/>';
  /* side panels */
  s+='<path d="M40 92 L108 122 L108 164 L40 134 Z" fill="none" stroke="rgba(255,255,255,.14)" stroke-width="1.5"/>';
  s+='<path d="M132 122 L200 92 L200 134 L132 164 Z" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="1.5"/>';
  /* metal corners */
  s+='<path d="M28 62 L40 57 L40 72 L28 78 Z M200 57 L212 62 L212 78 L200 72 Z M28 128 L40 133 L40 145 L28 140 Z M200 133 L212 128 L212 140 L200 145 Z M114 115 L126 115 L126 180 L120 180 L114 177 Z" fill="url(#'+n+'m)" stroke="rgba(0,0,0,.5)" stroke-width="1"/>';
  /* latches */
  s+='<path d="M58 94 L72 100 L72 116 L58 110 Z M84 105 L98 111 L98 127 L84 121 Z" fill="url(#'+n+'m)" stroke="rgba(0,0,0,.6)" stroke-width="1"/>';
  s+='<path d="M142 111 L156 105 L156 121 L142 127 Z M168 100 L182 94 L182 110 L168 116 Z" fill="url(#'+n+'m)" stroke="rgba(0,0,0,.6)" stroke-width="1"/>';
  /* handle on the lid */
  s+='<path d="M98 56 Q120 40 142 56" fill="none" stroke="#1b1f28" stroke-width="7" stroke-linecap="round"/><path d="M98 56 Q120 40 142 56" fill="none" stroke="rgba(255,255,255,.3)" stroke-width="2" stroke-linecap="round"/>';
  /* emblem on the right face (skewed onto the face) */
  s+='<g transform="matrix(1 -.435 0 1 166 155)"><circle r="22" fill="rgba(0,0,0,.35)" stroke="'+a+'" stroke-width="2"/><path d="'+c.e+'" fill="'+a+'" stroke="'+a+'" stroke-width="1.6" stroke-linejoin="round" fill-rule="evenodd"/></g>';
  /* stencil stripes on the left face */
  s+='<path d="M46 108 L102 132 M46 116 L102 140" stroke="'+a+'" stroke-width="3" opacity=".7"/>';
  return s+'</svg>';
}
A.caseSvg=caseSvg;
})();
