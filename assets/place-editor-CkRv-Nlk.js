import{a as e,c as t,d as n,i as r,l as i,n as a,o,r as s,s as c,t as l,u}from"./index-PKUgNU7o.js";function d(e){let t=e?.properties;return{original:t?.id??``,name:t?.name??``,id:t?.id??``,category:t?.category??``,source:``,osm:t?.osm??``,confirmed:!1,pin:e?.geometry.coordinates??null}}function f(e,t){try{let n=JSON.parse(e);return!n||![`original`,`name`,`id`,`category`,`source`,`osm`].every(e=>typeof n[e]==`string`)||typeof n.confirmed!=`boolean`||n.original&&!t.some(e=>e.properties.id===n.original)||n.pin!==null&&!(Array.isArray(n.pin)&&n.pin.length===2&&n.pin.every(Number.isFinite)&&Math.abs(n.pin[0])<=180&&Math.abs(n.pin[1])<=90)?null:n}catch{return null}}function p(e,t){if(!e.pin)return[];let[n,r]=e.pin,i=111320,a=i*Math.cos(r*Math.PI/180);return t.filter(t=>{let[o,s]=t.geometry.coordinates;return t.properties.id!==e.original&&Math.hypot((o-n)*a,(s-r)*i)<=100})}function m(n,r){let d={},f=r.find(e=>e.properties.id===n.original),m=r.filter(e=>e!==f),h=f?.properties.id??n.id.trim(),g=n.name.trim(),_=n.osm.trim(),{category:v,pin:y,source:b}=n;if(n.original&&!f&&(d.original=`This place is no longer on the map. Choose another place.`),y?u(y)||(d.pin=`Move the pin inside the IIT Roorkee campus.`):d.pin=`Tap the map or use its centre to place the pin.`,g?p(n,m).some(({properties:e})=>[e.name,...e.aliases??[]].some(e=>o(e)===o(g)))&&(d.name=`A place with this name is nearby. Select it above to make a correction.`):d.name=`Enter the name on the building or sign.`,l.test(h)?m.some(e=>e.properties.id===h)&&(d.id=`This ID is taken. Choose another or correct the existing place.`):d.id=`Use lowercase letters, numbers and single hyphens, like central-library.`,i(v)||(d.category=`Choose the kind of place.`),b!==`visit`&&b!==`osm`&&(d.source=`Choose how you know this place.`),(_||b===`osm`)&&!a.test(_)?d.osm=`Enter the type and number from OpenStreetMap, like way/289730185.`:_&&m.some(e=>e.properties.osm===_)&&(d.osm=`That OpenStreetMap feature is already on the map. Select it above to correct it.`),n.confirmed||(d.confirmed=`Please confirm the source before continuing.`),Object.keys(d).length||!y||!i(v))return{errors:d};let x={type:`Feature`,properties:{...f?.properties,id:h,name:g,category:v,osm:_||void 0},geometry:{type:`Point`,coordinates:y}},S={type:`FeatureCollection`,features:[...m,x]},[C]=e(S);if(C)return{errors:{original:C}};let w=s(S),T=w.split(`
`).slice(1,-2),E=T.map(e=>JSON.parse(e.replace(/,$/,``)).properties.id),D=E.indexOf(h),O=T[D],k=`Replace the line for “${h}”.`;f||(E[D+1]?k=`Insert before the line for “${E[D+1]}”.`:D===0?k=`Insert inside the empty features list.`:(k=`Replace the last place (“${E[D-1]}”) with both lines.`,O=T[D-1]+`
`+O));let A=f&&f.geometry.coordinates.some((e,t)=>e!==y[t]),j=f?`Correct ${f.properties.name}`:`Add ${g}`,M=[f?`Correction for ${f.properties.name} (${h})`:`Missing place`,`Name: ${g}`,`Category: ${t[v].label}`,`Latitude: ${y[1].toFixed(6)}, longitude: ${y[0].toFixed(6)}`,`Source: ${b===`visit`?`Personal visit`:`OpenStreetMap`}`,c(_)].filter(Boolean).join(`
`),N=`https://github.com/IMGIITRoorkee/mergefest-naksha/issues/new?${new URLSearchParams({template:`place.yml`,title:j,place:f?.properties.name??g,problem:f?A?`It's in the wrong spot`:`Its name or category is wrong`:`It's missing`,details:M})}`;return{errors:d,result:{file:w,snippet:O,instruction:k,details:M,url:N}}}var h=`<header>
  <h2>Add a place</h2>
  <button type="button" id="toggle-sheet" aria-expanded="true" aria-controls="editor-content">Hide form</button>
  <button type="button" id="close-editor" aria-label="Close editor">×</button>
</header>
<div id="editor-content">
  <form novalidate>
    <label>What would you like to do?
      <select id="original"><option value="">Add a new place</option><optgroup label="Correct an existing place"></optgroup></select>
    </label>
    <section class="pin-card">
      <strong id="position" aria-live="polite">Tap the map to drop a pin</strong>
      <p id="pin-help">Drag the pin or focus the button below and use arrow keys. Hold Shift for smaller steps.</p>
      <button id="pin" type="button" aria-describedby="pin-help">Use map centre</button>
      <p id="nearby"></p>
    </section>
    <label>Place name
      <input id="name" autocomplete="off" placeholder="As written on the sign" />
    </label>
    <label>Category
      <select id="category"><option value="">Choose a category</option></select>
    </label>
    <label>Place ID
      <input id="id" autocapitalize="none" spellcheck="false" placeholder="Generated from the name" />
    </label>
    <label>Source
      <select id="source">
        <option value="">Choose a source</option>
        <option value="visit">I visited this place</option>
        <option value="osm">OpenStreetMap</option>
      </select>
    </label>
    <label id="osm-field">OpenStreetMap reference
      <input id="osm" autocapitalize="none" spellcheck="false" placeholder="e.g. way/289730185" />
    </label>
    <p>Only include public places. Other maps such as Google Maps don’t allow us to reuse their data.</p>
    <label class="confirmation"><input id="confirmed" type="checkbox" />I used only my visit or OpenStreetMap.</label>
    <button class="primary" type="submit">Review place</button>
  </form>
  <section id="review" hidden>
    <h3 tabindex="-1">Review your place</h3>
    <p id="details"></p>
    <button id="edit">Edit details</button>
    <h3>Send a request</h3>
    <p>Review the filled-in form on GitHub before submitting, or copy the request to share with a contributor.</p>
    <a class="primary" target="_blank" rel="noopener noreferrer">Suggest a place ↗</a>
    <button id="copy-request">Copy request</button>
    <h3>Use your fork</h3>
    <p>In <code>data/places.geojson</code></p>
    <p id="instruction"></p>
    <button id="copy-entry">Copy GeoJSON</button>
    <button id="download">Download places.geojson</button>
    <textarea hidden readonly aria-label="Select and copy this text"></textarea>
    <p role="status"></p>
  </section>
  <footer>
    <span id="saved" role="status"></span>
    <button id="discard">Discard draft</button>
  </footer>
</div>
`,g=`naksha.place-draft.v1`;function _(e,i,a){let o=document.createElement(`aside`);o.id=`place-editor`,o.setAttribute(`aria-label`,`Place editor`),o.innerHTML=h,document.body.append(o),e.resize();let s=e=>o.querySelector(e),c=s(`form`),l=s(`#review`),u=s(`#saved`),_=s(`#original`),v=s(`#name`),y=s(`#id`),b=s(`#category`),x=s(`#source`),S=s(`#osm`),C=s(`#confirmed`),w=s(`#pin`),T=s(`#toggle-sheet`),E=new n({draggable:!0,color:`#cf4626`}),D=null,O=!0;for(let{properties:e}of i)s(`optgroup`).append(new Option(e.name,e.id));for(let[e,n]of Object.entries(t))b.add(new Option(n.label,e));function k(){return{original:_.value,name:v.value,id:y.value,category:b.value,source:x.value,osm:S.value,confirmed:C.checked,pin:D}}function A(e=!1){try{e?localStorage.removeItem(g):localStorage.setItem(g,JSON.stringify(k())),u.textContent=e?`Draft discarded`:`Saved on this device`}catch{u.textContent=`Storage unavailable. Keep this tab open.`}}function j(e){for(let t of[_,w,v,b,y,x,S,C]){let n=e[t.id],r=`error-`+t.id;if(o.querySelector(`#`+r)?.remove(),t.removeAttribute(`aria-invalid`),t.removeAttribute(`aria-errormessage`),n){let e=document.createElement(`span`);e.className=`field-error`,e.id=r,e.textContent=n,t.setAttribute(`aria-invalid`,`true`),t.setAttribute(`aria-errormessage`,r),(t.closest(`label`)??t).after(e)}}}function M(t){o.classList.toggle(`collapsed`,!t),T.setAttribute(`aria-expanded`,String(t)),T.textContent=t?`Hide form`:`Show form`,e.resize(),D&&t&&e.setCenter(D)}T.onclick=()=>M(o.classList.contains(`collapsed`));function N(){l.hidden=!0,c.hidden=!1,E.setDraggable(!0),s(`#editor-content`).scrollTop=0}function P(t){D=t,D?(E.setLngLat(D),E.getElement().isConnected||E.addTo(e)):E.remove(),s(`#position`).textContent=D?`${D[1].toFixed(6)}° N, ${D[0].toFixed(6)}° E`:`Tap the map to drop a pin`;let n=p(k(),i);s(`#nearby`).textContent=n.length?`Within 100 m: `+n.map(e=>e.properties.name).join(`, `):``}function F(t){N(),j({}),_.value=t.original,s(`h2`).textContent=t.original?`Correct a place`:`Add a place`,v.value=t.name,y.value=t.id,y.readOnly=!!t.original,O=!t.original&&t.id===r(t.name),b.value=t.category,x.value=t.source,S.value=t.osm,s(`#osm-field`).hidden=x.value!==`osm`&&!S.value,C.checked=t.confirmed,P(t.pin),D&&e.jumpTo({center:D,zoom:Math.max(e.getZoom(),17)})}function I(){o.querySelector(`[aria-invalid]`)&&j(m(k(),i).errors),A()}c.oninput=e=>{e.target===_?F(d(i.find(e=>e.properties.id===_.value))):e.target===v&&O?y.value=r(v.value):e.target===y?O=!y.value||y.value===r(v.value):e.target===x&&(C.checked=!1,s(`#osm-field`).hidden=x.value!==`osm`&&!S.value),I()};function L(e){P(e),I()}function R(e){!c.hidden&&!E.getElement().contains(e.originalEvent.target)&&L(e.lngLat.toArray())}e.on(`click`,R),E.on(`dragend`,()=>L(E.getLngLat().toArray())),w.onclick=()=>L(e.getCenter().toArray()),w.onkeydown=t=>{let n={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[t.key];if(!n)return;t.preventDefault();let[r,i]=D??e.getCenter().toArray(),a=(t.shiftKey?.5:5)/111320;L([r+n[0]*a/Math.cos(i*Math.PI/180),i+n[1]*a]),D&&!e.getBounds().contains(D)&&e.setCenter(D)};let z=s(`textarea`),B=s(`#review [role=status]`);async function V(e){try{await navigator.clipboard.writeText(e),z.hidden=!0,B.textContent=`Copied to clipboard.`}catch{z.value=e,z.hidden=!1,z.select(),B.textContent=`Copy the selected text manually.`}}c.onsubmit=t=>{t.preventDefault();let{errors:n,result:r}=m(k(),i);j(n),r?(c.hidden=!0,l.hidden=!1,E.setDraggable(!1),D&&e.setCenter(D),s(`#details`).textContent=r.details,s(`#instruction`).textContent=r.instruction,s(`a`).href=r.url,s(`#copy-entry`).onclick=()=>V(r.snippet),s(`#copy-request`).onclick=()=>V(r.details),s(`#download`).onclick=()=>{let e=document.createElement(`a`);e.href=URL.createObjectURL(new Blob([r.file],{type:`application/geo+json`})),e.download=`places.geojson`,e.click(),setTimeout(()=>URL.revokeObjectURL(e.href),1e3)},B.textContent=``,z.hidden=!0,s(`#editor-content`).scrollTop=0,s(`h3`).focus()):s(`[aria-invalid]`).focus()},s(`#edit`).onclick=()=>{N(),v.focus()},s(`#discard`).onclick=()=>{F(d()),A(!0),_.focus()};function H(){document.removeEventListener(`keydown`,U),e.off(`click`,R),E.remove(),o.remove(),e.resize(),a()}function U(e){e.key!==`Escape`||e.defaultPrevented||e.isComposing||e.target instanceof Element&&e.target.matches(`input, select, textarea`)||H()}s(`#close-editor`).onclick=H,document.addEventListener(`keydown`,U);let W=null;try{W=f(localStorage.getItem(g)??`null`,i),W&&(u.textContent=`Draft restored`)}catch{u.textContent=`Storage unavailable. Keep this tab open.`}F(W??d()),_.focus()}export{_ as openPlaceEditor};