const glyph="<svg class=\"glyph\" aria-hidden=\"true\" viewBox=\"0 11 58 51\"><path class=\"support left\" d=\"M25.628 21.572H32.3786L17.7523 57.5752H11.0017L25.628 21.572Z\"/><path class=\"support right\" d=\"M25.628 21.572H32.3786L47.0049 57.5752H40.2543L25.628 21.572Z\"/><path class=\"beam\" d=\"M2.00085 14.8214H56.0057V21.572H2.00085V14.8214Z\"/></svg>"; const icons={"ArrowRight":"<path d=\"M5 12h14\"/><path d=\"m12 5 7 7-7 7\"/>","House":"<path d=\"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8\"/><path d=\"M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"/>","Settings2":"<path d=\"M14 17H5\"/><path d=\"M19 7h-9\"/><circle cx=\"17\" cy=\"17\" r=\"3\"/><circle cx=\"7\" cy=\"7\" r=\"3\"/>","Type":"<path d=\"M12 4v16\"/><path d=\"M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2\"/><path d=\"M9 20h6\"/>","BriefcaseMedical":"<path d=\"M12 11v4\"/><path d=\"M14 13h-4\"/><path d=\"M16 6V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2\"/><path d=\"M18 6v14\"/><path d=\"M6 6v14\"/><rect width=\"20\" height=\"14\" x=\"2\" y=\"6\" rx=\"2\"/>","UserRound":"<circle cx=\"12\" cy=\"8\" r=\"5\"/><path d=\"M20 21a8 8 0 0 0-16 0\"/>","ArrowLeft":"<path d=\"m12 19-7-7 7-7\"/><path d=\"M19 12H5\"/>","ArrowUpRight":"<path d=\"M7 7h10v10\"/><path d=\"M7 17 17 7\"/>","ArrowDown":"<path d=\"M12 5v14\"/><path d=\"m19 12-7 7-7-7\"/>","ArrowUp":"<path d=\"m5 12 7-7 7 7\"/><path d=\"M12 19V5\"/>","ArrowDownRight":"<path d=\"m7 7 10 10\"/><path d=\"M17 7v10H7\"/>","CalendarDays":"<path d=\"M8 2v4\"/><path d=\"M16 2v4\"/><rect width=\"18\" height=\"18\" x=\"3\" y=\"4\" rx=\"2\"/><path d=\"M3 10h18\"/><path d=\"M8 14h.01\"/><path d=\"M12 14h.01\"/><path d=\"M16 14h.01\"/><path d=\"M8 18h.01\"/><path d=\"M12 18h.01\"/><path d=\"M16 18h.01\"/>","CalendarRange":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"4\" rx=\"2\"/><path d=\"M16 2v4\"/><path d=\"M3 10h18\"/><path d=\"M8 2v4\"/><path d=\"M17 14h-6\"/><path d=\"M13 18H7\"/><path d=\"M7 14h.01\"/><path d=\"M17 18h.01\"/>","FileText":"<path d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\"/><path d=\"M14 2v5a1 1 0 0 0 1 1h5\"/><path d=\"M10 9H8\"/><path d=\"M16 13H8\"/><path d=\"M16 17H8\"/>","FolderClosed":"<path d=\"M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z\"/><path d=\"M2 10h20\"/>","FolderOpen":"<path d=\"m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2\"/>","BookOpen":"<path d=\"M12 7v14\"/><path d=\"M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z\"/>","NotebookText":"<path d=\"M2 6h4\"/><path d=\"M2 10h4\"/><path d=\"M2 14h4\"/><path d=\"M2 18h4\"/><rect width=\"16\" height=\"20\" x=\"4\" y=\"2\" rx=\"2\"/><path d=\"M9.5 8h5\"/><path d=\"M9.5 12H16\"/><path d=\"M9.5 16H14\"/>","PanelRightOpen":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M15 3v18\"/><path d=\"m10 15-3-3 3-3\"/>","ClipboardList":"<rect width=\"8\" height=\"4\" x=\"8\" y=\"2\" rx=\"1\" ry=\"1\"/><path d=\"M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2\"/><path d=\"M12 11h4\"/><path d=\"M12 16h4\"/><path d=\"M8 11h.01\"/><path d=\"M8 16h.01\"/>","ChevronDown":"<path d=\"m6 9 6 6 6-6\"/>","ChevronRight":"<path d=\"m9 18 6-6-6-6\"/>","ChevronLeft":"<path d=\"m15 18-6-6 6-6\"/>","Check":"<path d=\"M20 6 9 17l-5-5\"/>","Clock3":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 6v6h4\"/>","CircleAlert":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><line x1=\"12\" x2=\"12\" y1=\"8\" y2=\"12\"/><line x1=\"12\" x2=\"12.01\" y1=\"16\" y2=\"16\"/>","TriangleAlert":"<path d=\"m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3\"/><path d=\"M12 9v4\"/><path d=\"M12 17h.01\"/>","X":"<path d=\"M18 6 6 18\"/><path d=\"m6 6 12 12\"/>","Plus":"<path d=\"M5 12h14\"/><path d=\"M12 5v14\"/>","Minus":"<path d=\"M5 12h14\"/>","Play":"<path d=\"M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z\"/>","Pause":"<rect x=\"14\" y=\"3\" width=\"5\" height=\"18\" rx=\"1\"/><rect x=\"5\" y=\"3\" width=\"5\" height=\"18\" rx=\"1\"/>","PlayCircle":"<path d=\"M9 9.003a1 1 0 0 1 1.517-.859l4.997 2.997a1 1 0 0 1 0 1.718l-4.997 2.997A1 1 0 0 1 9 14.996z\"/><circle cx=\"12\" cy=\"12\" r=\"10\"/>","MoveRight":"<path d=\"M18 8L22 12L18 16\"/><path d=\"M2 12H22\"/>","CircleUserRound":"<path d=\"M17.925 20.056a6 6 0 0 0-11.851.001\"/><circle cx=\"12\" cy=\"11\" r=\"4\"/><circle cx=\"12\" cy=\"12\" r=\"10\"/>","Timer":"<line x1=\"10\" x2=\"14\" y1=\"2\" y2=\"2\"/><line x1=\"12\" x2=\"15\" y1=\"14\" y2=\"11\"/><circle cx=\"12\" cy=\"14\" r=\"8\"/>","History":"<path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\"/><path d=\"M3 3v5h5\"/><path d=\"M12 7v5l4 2\"/>","Stethoscope":"<path d=\"M11 2v2\"/><path d=\"M5 2v2\"/><path d=\"M5 3H4a2 2 0 0 0-2 2v4a6 6 0 0 0 12 0V5a2 2 0 0 0-2-2h-1\"/><path d=\"M8 15a6 6 0 0 0 12 0v-3\"/><circle cx=\"20\" cy=\"10\" r=\"2\"/>","CalendarCheck2":"<path d=\"M8 2v4\"/><path d=\"M16 2v4\"/><path d=\"M21 14V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8\"/><path d=\"M3 10h18\"/><path d=\"m16 20 2 2 4-4\"/>","CircleHelp":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3\"/><path d=\"M12 17h.01\"/>","Activity":"<path d=\"M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2\"/>","ArrowLeftRight":"<path d=\"M8 3 4 7l4 4\"/><path d=\"M4 7h16\"/><path d=\"m16 21 4-4-4-4\"/><path d=\"M20 17H4\"/>","ExternalLink":"<path d=\"M15 3h6v6\"/><path d=\"M10 14 21 3\"/><path d=\"M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6\"/>","FileClock":"<path d=\"M16 22h2a2 2 0 0 0 2-2V8a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 14 2H6a2 2 0 0 0-2 2v2.85\"/><path d=\"M14 2v5a1 1 0 0 0 1 1h5\"/><path d=\"M8 14v2.2l1.6 1\"/><circle cx=\"8\" cy=\"16\" r=\"6\"/>","LockKeyhole":"<circle cx=\"12\" cy=\"16\" r=\"1\"/><rect x=\"3\" y=\"10\" width=\"18\" height=\"12\" rx=\"2\"/><path d=\"M7 10V7a5 5 0 0 1 10 0v3\"/>","Info":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 16v-4\"/><path d=\"M12 8h.01\"/>","ListFilter":"<path d=\"M2 5h20\"/><path d=\"M6 12h12\"/><path d=\"M9 19h6\"/>","Pill":"<path d=\"m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z\"/><path d=\"m8.5 8.5 7 7\"/>","FlaskConical":"<path d=\"M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2\"/><path d=\"M6.453 15h11.094\"/><path d=\"M8.5 2h7\"/>","ClipboardCheck":"<rect width=\"8\" height=\"4\" x=\"8\" y=\"2\" rx=\"1\" ry=\"1\"/><path d=\"M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2\"/><path d=\"m9 14 2 2 4-4\"/>","MessageSquareText":"<path d=\"M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z\"/><path d=\"M7 11h10\"/><path d=\"M7 15h6\"/><path d=\"M7 7h8\"/>","Quote":"<path d=\"M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z\"/><path d=\"M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z\"/>","Dot":"<circle cx=\"12.1\" cy=\"12.1\" r=\"1\"/>","RotateCcw":"<path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\"/><path d=\"M3 3v5h5\"/>","ListChecks":"<path d=\"M13 5h8\"/><path d=\"M13 12h8\"/><path d=\"M13 19h8\"/><path d=\"m3 17 2 2 4-4\"/><path d=\"m3 7 2 2 4-4\"/>","ArrowUpDown":"<path d=\"m21 16-4 4-4-4\"/><path d=\"M17 20V4\"/><path d=\"m3 8 4-4 4 4\"/><path d=\"M7 4v16\"/>","CornerDownRight":"<path d=\"m15 10 5 5-5 5\"/><path d=\"M4 4v7a4 4 0 0 0 4 4h12\"/>","Eye":"<path d=\"M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>","CirclePause":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><line x1=\"10\" x2=\"10\" y1=\"15\" y2=\"9\"/><line x1=\"14\" x2=\"14\" y1=\"15\" y2=\"9\"/>","CirclePlay":"<path d=\"M9 9.003a1 1 0 0 1 1.517-.859l4.997 2.997a1 1 0 0 1 0 1.718l-4.997 2.997A1 1 0 0 1 9 14.996z\"/><circle cx=\"12\" cy=\"12\" r=\"10\"/>"};
const $=id=>document.getElementById(id)
const icon=k=>'<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">'+icons[k]+'</svg>'
document.querySelectorAll('i[data-icon]').forEach(i=>i.outerHTML=icon(i.dataset.icon))
const declarations=[['2 novembre 2026','Préparation de visite','Je me souviens d’une réaction à la pénicilline dans ma jeunesse. Je ne sais plus laquelle.','prep'],['14 septembre 2026','Note de consultation','Aucune allergie connue, selon la déclaration recueillie ce jour.','note']]
let quote=0
function caption(){
 let [d,t,s,k]=declarations[quote];$('capdate').textContent=d+' · '+t;$('captext').textContent='« '+s+' »';document.querySelectorAll('[data-quote]').forEach(x=>x.setAttribute('aria-pressed',+x.dataset.quote===quote));document.querySelector('.dates').classList.toggle('earlier',quote===1);$('capsource').dataset.case=k;document.querySelector('.lead-ctas .primary').dataset.case=k
}
caption()
const doc=document,one=s=>doc.querySelector(s),all=s=>[...doc.querySelectorAll(s)]
const mobile=matchMedia('(max-width: 860px)')
const portrait='<img class="face" alt="">'
const arrow=icon('ArrowRight'),docName='Dr Nora Lefebvre'
const records={
 prep:[4,'2 nov.','09:10','Préparation de visite','Claire Martin','SRC-A-005','09:10','MessageSquareText','Réaction à la pénicilline évoquée.'],
 note:[5,'14 sept.','09:30','Note de consultation',docName,'SRC-A-001','09:45','NotebookText','Aucune allergie déclarée ce jour-là.'],
 weight:[1,'20 oct.','10:12','Poids',docName,'SRC-A-007-v1','10:13','History','68,4 kg · corrigé à 10 h 15'],
 sys:[2,'20 oct.','10:10','Pression artérielle',docName,'SRC-A-004','10:12','Activity','134/82 mmHg'],
 lab:[3,'12 oct.','08:00','Bilan biologique','Dr Sami Rahmani','SRC-A-003-v2','13 oct. à 10:01','FlaskConical','Créatinine · 104 µmol/L']
}
records.dia=records.sys
const keys=['prep','note','weight','sys','dia','lab']
const topic={prep:'Réaction rapportée à la pénicilline',note:'Aucune allergie déclarée',weight:'Poids',sys:'Pression systolique',dia:'Pression diastolique',lab:'Créatinine'}
let page='home',active='prep',latest=false,filter=0,slot=3,shown=false
const sourceTitles={
 prep:'Réponse de Claire', note:'Note de consultation', weight:'Mesure corrigée',
 sys:'Pression artérielle · mesure commune', dia:'Pression artérielle · mesure commune',lab:'Bilan biologique'
}
function reference(k){
 const pressure=k==='sys'||k==='dia'
 const pict=pressure?'<span class="anchor"></span>':icon(records[k][7])
 return '<span class="sourceKey" title="'+sourceTitles[k]+'"><span class="sr">Ouvrir la source · '+sourceTitles[k]+'</span><span class="ref">'+pict+'</span></span>'
}
function patient(){
 return '<div class="patient">'+portrait+'<div><strong>Claire Martin</strong><span>48 ans · Née le 18/04/1978 <em>· R-A-001</em></span></div><div class="visit">'+icon('CalendarDays')+'<span>3 novembre 2026 <b>10:30</b></span></div></div>'
}
function heading(t,sub,extra=''){
 return '<header class="heading"><div><h1 tabindex="-1">'+t+'</h1><p>'+sub+'</p></div>'+extra+'</header>'
}
const hours=['09:00','09:30','10:00','10:30','11:00','11:30','12:00']
function day(){
 return heading('Mardi 3 novembre','Matin · Dr Nora Lefebvre · 2026')+
 '<div class="layout"><section><div class="section"><h2>Consultations</h2><span>1 rendez-vous · 5 créneaux libres</span></div><div class="slots">'+hours.slice(0,6).map((h,i)=>'<button data-slot="'+i+'" aria-pressed="'+(i===slot)+'"><time>'+h+'</time><span class="appointment '+(i===3?'booked':'')+'">'+(i===3?portrait+'<b>Claire Martin</b> <span>Suivi</span>'+icon('ChevronRight'):'Libre')+'</span></button>').join('')+'</div></section><aside id="booking"></aside></div>'
}
function positionBooking(){
 const panel=$('booking')
 if(!panel)return
 const layout=panel.parentElement
 if(mobile.matches)layout.prepend(panel)
 else layout.append(panel)
}
function booking(){
 positionBooking()
 $('booking').innerHTML='<div class="booking"><div class="mono">'+icon('Clock3')+hours[slot]+' — '+hours[slot+1]+'</div>'+(slot===3?
 '<div class="person">'+portrait+'<div><h2>Claire Martin</h2><p>48 ans · Consultation de suivi</p></div></div><div class="section"><h3>Allergies à clarifier</h3></div><p>La réponse de Claire sur ses allergies diffère de la note de septembre.</p><div class="actions"><button class="primary" data-case="prep">Lire le brief '+arrow+'</button><button class="text-btn" data-page="record">Ouvrir le dossier '+icon('ArrowUpRight')+'</button></div>':
 '<h2>Créneau libre</h2><p>30 minutes</p><button class="text-btn" data-slot="3">Retour au rendez-vous de 10 h 30 '+arrow+'</button>')+'</div>'
 all('.slots button').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.slot===slot))
 faces()
}
function record(){
 return patient()+heading('Historique','2026','<button class="primary" data-page="brief">Lire le brief '+arrow+'</button>')+
 '<div class="layout"><section><div class="tabs">'+['Tout','Déclarations','Mesures','Biologie'].map((f,i)=>'<button aria-pressed="'+(i===filter)+'" data-filter="'+i+'">'+f+'</button>').join('')+'</div><div id="events"></div></section><aside class="snapshot"><div class="mono"><span class="indexline"></span>2 novembre · 09:10</div><h2>Les mots de Claire</h2><p class="excerpt">« '+declarations[0][2]+' »</p><button class="text-btn" data-case="prep">Comparer avec septembre '+arrow+'</button></aside></div>'
}
function timeline(){
 all('.tabs button').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.filter===filter))
 $('events').innerHTML=[['prep','weight','sys','lab','note'],['prep','note'],['weight','sys'],['lab']][filter].map((k,i)=>{
 const [n,d,h,t,by,id,s,ic,line]=records[k]
 return '<button class="event" style="--i:'+i+'" data-case="'+k+'" '+(k==='weight'?'data-current="1"':'')+'><time>'+d+'<small>'+h+'</small></time><span class="knot">'+icon(ic)+'</span><span class="entrytext"><b>'+t+'</b><span>'+line+'</span></span>'+icon('ChevronRight')+'</button>'
 }).join('')
}
function row(k,v,unit,remark){
 const [n,date]=records[k]
 return '<button class="citation" data-row="'+k+'" aria-controls="source" aria-pressed="'+(active===k)+'"><span class="rowtext"><b>'+topic[k]+'</b><small>'+date+' '+(remark?'<span class="'+(k==='weight'||k==='lab'?'warning':'')+'">· '+remark+'</span>':'')+'</small></span>'+(v?'<span class="value">'+v+' <small>'+unit+'</small></span>':'')+reference(k)+'</button>'
}
function brief(){
 return patient()+'<div class="layout reading" id="reading"><section class="summary">'+
 heading('Brief de préparation','Brouillon du 2 nov. à 14:05 · Version 1')+
 '<div class="section"><h2>Allergies</h2><span class="warning">'+icon('CircleAlert')+'À clarifier avec Claire</span></div>'+
 row('prep','','','Réponse de Claire')+row('note','','','Note de consultation')+
 '<div class="section"><h2>Mesures et biologie</h2><span>Valeurs citées</span></div>'+
 row('weight','86,4','kg','Valeur citée · corrigée à 68,4 kg')+'<div class="bpSet" role="group" aria-label="Pression artérielle, une mesure commune"><span class="bpUnity" aria-hidden="true">'+icon('Activity')+'</span>'+row('sys','134','mmHg')+row('dia','82','mmHg')+'</div>'+row('lab','104','µmol/L','Non contrôlée')+
 '<div class="missing"><b>Traitements</b><span>Non renseignés dans le brief</span></div>'+
 '<div class="footnote">'+icon('LockKeyhole')+'Réservé aux professionnels · Lecture non enregistrée</div></section>'+
 '<aside id="source" tabindex="-1" aria-label="Source du brief"></aside><svg aria-hidden="true" id="link"></svg></div>'
}
function sourceText(){
 let k=active,[n,d,h,t,author,id,stamp]=records[k],compare=n>3
 if(latest){id='SRC-A-007-v2';stamp='10:15'}
 const pos=keys.indexOf(k)
 const context='<div class="context"><b>Claire Martin</b><span>'+(k==='prep'?'Réaction rapportée à la pénicilline':k==='note'?'Aucune allergie déclarée en septembre':topic[k])+(k==='weight'?(latest?' · 68,4 kg · version 2':' · 86,4 kg · version 1'):k==='sys'?' · 134 mmHg':k==='dia'?' · 82 mmHg':k==='lab'?' · 104 µmol/L':'')+'</span></div>'
 let header='<div class="sourcebar"><div class="mono">'+'<span class="sourceSeal">'+glyph+'</span>'+(latest?'Correction':'Source citée')+'</div><div class="pager"><button class="square" aria-label="Citation précédente" data-dir="-1">'+icon('ChevronLeft')+'</button><span>'+(pos+1)+' / 6</span><button aria-label="Citation suivante" class="square" data-dir="1">'+icon('ChevronRight')+'</button><button class="square closeSource" aria-label="Revenir au brief" data-action="back">'+icon('X')+'</button></div></div>'
 let body=''
 if(compare){
 body='<h2>Deux déclarations</h2><div class="versions">'+declarations.map(([date,type,line,key])=>
 '<button data-evidence="'+key+'" class="quote" aria-pressed="'+(k===key)+'"><span class="point"></span><strong>'+date+' <small>· '+records[key][2]+'</small></strong><span>'+type+'</span><span class="excerpt">« '+line+' »</span></button>').join('')+'</div>'
 }else{
 let content=k==='weight'?'<div class="measure">'+(latest?'68,4':'86,4')+' <small>kg</small></div><p>'+(latest?'Version 2 · Correction de saisie':'Version 1 · Saisie initiale')+'</p>':n===2?
 '<div class="measure">134<span>/</span>82 <small>mmHg</small></div><p>Mesure au cabinet · '+topic[k]+' citée</p>':
 '<p class="excerpt">Créatinine 104 µmol/L, intervalle fourni 60–110 µmol/L. Glucose 5,2 mmol/L, intervalle fourni 4,1–6,1 mmol/L.</p>'
 body='<h2>'+t+'</h2><div class="original"><strong>'+d+' 2026 · '+h+'</strong>'+content+'</div>'
 }
 let note=['Éléments retrouvés dans la source',compare?'Le contrôle ne départage pas les déclarations.':'Même mesure pour les deux pressions. Une inversion passerait inaperçue.']
 if(n===1)note=latest?['Version plus récente, non citée','Le brief conserve la valeur initiale de 86,4 kg.']:['Source corrigée','Le brief cite la saisie initiale.']
 if(n===3)note=['Citation non contrôlée','Document original indisponible. Seul le texte saisi est visible.']
 let action=n===1?'<button class="text-btn" data-action="version">'+(latest?'Revenir à la version citée':'Lire la version 2')+arrow+'</button>':n===2?'<button class="text-btn" data-evidence="'+(k==='sys'?'dia':'sys')+'">Voir la '+(k==='sys'?'diastolique':'systolique')+arrow+'</button>':''
 return header+context+'<div class="sourcebody">'+body+
 '<div class="attribution"><div><b>'+author+'</b><span>Enregistré le '+(k==='lab'?'':d+' à ')+stamp+'</span></div><code>'+id+'</code></div>'+
 '<div class="control '+(n===1||n===3?'attention':'')+'">'+icon(n===1?'History':'Info')+'<div><strong>'+note[0]+'</strong><p>'+note[1]+'</p>'+action+'</div></div>'+
 (latest?'':'<p class="review">Contrôle automatique · Relecture humaine requise</p>')+'</div>'
}
function faces(){all('img.face').forEach(f=>f.src=one('.photograph img').src)}
function draw(animate){
 cancelAnimationFrame(draw.frame)
 const svg=$('link')
 if(!svg||mobile.matches||latest){if(svg)svg.innerHTML='';return}
 const a=one('.citation[aria-pressed=true] .ref').getBoundingClientRect(),b=one('.sourcebar .sourceSeal').getBoundingClientRect(),p=$('reading').getBoundingClientRect()
 const x=a.right-p.left-1,y=a.top-p.top+a.height/2,u=b.left-p.left-6,v=b.top-p.top+b.height/2,w=(u-x)*.47
 const old=Number(svg.dataset.start)
 const morph=animate&&svg.firstElementChild&&Number.isFinite(old)&&!$('reduce').checked
 const path=sy=>'M'+x+' '+sy+' C'+(x+w)+' '+sy+' '+(u-w)+' '+v+' '+u+' '+v
 const render=sy=>{svg.dataset.start=sy;svg.firstElementChild.setAttribute('d',path(sy))}
 if(!morph){
 svg.innerHTML='<path '+(animate?'class="trace"':'')+' pathLength="1"/>'
 render(y)
 }else{
 const t0=performance.now()
 svg.firstElementChild.removeAttribute('class')
 const move=t=>{
 const f=Math.min(1,Math.max(0,(t-t0)/390))
 render(y+(old-y)*(1-f)**4)
 if(f<1)draw.frame=requestAnimationFrame(move)
 }
 draw.frame=requestAnimationFrame(move)
 }
}
function reveal(k,correction=false,expand=true,focus=''){
 const previous=active
 active=k;latest=k==='weight'&&correction
 all('.citation').forEach(el=>el.setAttribute('aria-pressed',el.dataset.row===k))
 one('.bpSet').classList.toggle('paired',records[k][0]===2)
 const pane=$('source')
 pane.innerHTML=sourceText()
 const same=records[previous][0]===records[k][0]||[previous,k].every(x=>['prep','note'].includes(x))
 one(same?'.attribution':'.sourcebody').classList.add('appear')
 if(same&&k==='weight')one('.measure').classList.add('appear')
 shown=expand&&mobile.matches
 syncPanel()
 if(focus&&one(focus))one(focus).focus({preventScroll:true})
 else if(shown)pane.focus({preventScroll:true})
 if(shown){pane.scrollTop=0;if(focus&&one(focus))one(focus).scrollIntoView({block:'nearest'})}
 if(!mobile.matches&&expand){
 const row=one('.citation[aria-pressed=true]'),bounds=row.getBoundingClientRect()
 if(bounds.bottom>innerHeight-70||bounds.top<80)row.scrollIntoView({block:'center'})
 if(pane.getBoundingClientRect().top<72)pane.scrollIntoView({block:'start'})
 }
 draw(true);replay(one('.sourcebar .glyph'))
 $('status').textContent=topic[k]+' · '+(latest?'Version corrigée':records[k][3]+' du '+records[k][1])
}
function syncPanel(){
 const open=shown&&mobile.matches
 doc.body.classList.toggle('overlay',open)
 all('#top,.summary,.skip,.patient').forEach(el=>el.inert=open)
 if($('source')){
 $('source').hidden=mobile.matches&&!open
 $('source').setAttribute('role',open?'dialog':'complementary')
 if(open)$('source').setAttribute('aria-modal','true')
 else $('source').removeAttribute('aria-modal')
 }
}
function back(){
 shown=false;syncPanel()
 one('.citation[aria-pressed=true]')?.focus()
}
function navigate(to,...args){
 const hero=page==='home'||to==='home'
 if(!hero||!doc.startViewTransition||$('reduce').checked||innerHeight<480){
  go(to,...args);return
 }
 const root=doc.documentElement
 const coming=page==='home'
 const photo=one('.photograph img')
 const visible=coming?photo:one('.patient .face,.person .face')
 const rect=visible?.getBoundingClientRect()
 const follow=rect&&rect.top<innerHeight-65&&rect.bottom>50&&!(mobile.matches&&(to==='brief'||to==='day'||shown))&&!(slot!==3&&to==='day')
 root.classList.toggle('follow',!!follow)
 root.classList.toggle('entering',coming)
 const transition=doc.startViewTransition(()=>go(to,...args))
 transition.finished.finally(()=>root.classList.remove('follow','entering'))
}
function go(to,k=active,showSource=false,correct=false){
 const from=page;page=to;shown=false;closePrefs()
 $('entry').hidden=to!=='home';$('workspace').hidden=to==='home'
 doc.querySelector('.skip').href=to==='home'?'#content':'#main'
 $('main').innerHTML=({day,brief,record}[to]||(()=>''))()
 all('nav button').forEach(b=>b.dataset.page===to?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'))
 positionTab(from==='home'||from===to)
 if(to!=='home'&&from==='home')replay(one('.brand'))
 syncPanel();scrollTo(0,0)
 if(to==='day')booking()
 if(to==='record')timeline()
 faces()
 if(to==='brief')reveal(k,correct,showSource)
 else $('status').textContent=''
 if(!shown)(to==='home'?$('coverTitle'):one('main h1')).focus({preventScroll:true})
 doc.title='Étaye — '+({home:'Avant la consultation',day:'Journée',brief:'Brief de Claire Martin',record:'Dossier de Claire Martin'}[to])
}
const tour=[
 ['La consultation de 10 h 30',()=>{slot=3;go('day');if(mobile.matches)$('booking').scrollIntoView({block:'center'})}],
 ['La réponse de Claire',()=>{filter=0;go('record');if(mobile.matches)one('.snapshot').scrollIntoView({block:'center'})}],
 ...(mobile.matches?[['Les six lignes du brief',()=>go('brief','prep')]]:[]),
 ['Deux déclarations à rapprocher',()=>go('brief','prep',true)],
 ['Ce qui était écrit en septembre',()=>reveal('note')],
 ['Le poids cité dans le brief',()=>reveal('weight')],
 ['La correction de saisie',()=>reveal('weight',true)],
 ['La pression systolique',()=>reveal('sys')],
 ['La même source pour la diastolique',()=>reveal('dia')],
 ['Une citation sans contrôle',()=>reveal('lab')]]
let step=-1,paused=false,timer,deadline,timeLeft
function playPause(){
 clearTimeout(timer)
 $('pause').innerHTML=icon(paused?'Play':'Pause')
 $('pause').setAttribute('aria-label',paused?'Reprendre':'Mettre en pause')
 const m=one('.meter')
 if(paused){timeLeft=Math.max(0,deadline-performance.now());m.style.animationPlayState='paused'}
 else{deadline=performance.now()+timeLeft;timer=setTimeout(advance,timeLeft);m.style.animationPlayState='running'}
}
function end(){
 clearTimeout(timer);step=-1;$('player').hidden=true;doc.body.classList.remove('playing');positionTab(true)
}
function advance(){
 if(++step>=tour.length){end();go('brief','prep');return}
 $('player').hidden=false;doc.body.classList.add('playing')
 $('progress').textContent='VISITE GUIDÉE   '+(step+1)+' / '+tour.length
 $('stepname').textContent=tour[step][0]
 tour[step][1]()
 paused=false;timeLeft=5000
 const m=one('.meter');m.style.animation='none';void m.offsetWidth;m.style.animation=''
 playPause()
}
function replay(root){
 if($('reduce').checked)return
 const l=root.querySelector('.logo')||root
 l.classList.remove('stamp');void l.getBoundingClientRect();l.classList.add('stamp')
}
function positionTab(instant=false){
 const b=one('.routes [aria-current]')
 if(!b)return
 const c=$('cursor')
 if(instant)c.style.transition='none'
 c.style.width=b.offsetWidth+'px';c.style.transform='translateX('+b.offsetLeft+'px)'
 if(instant){void c.offsetWidth;c.style.transition=''}
}
function closePrefs(){
 $('prefs').hidden=true
 $('account').setAttribute('aria-expanded','false')
}
function togglePrefs(){
 if(!$('prefs').hidden){closePrefs();return}
 $('prefs').hidden=false
 $('account').setAttribute('aria-expanded','true')
}
doc.addEventListener('pointerdown',e=>{if(!e.target.closest('#prefs,#account'))closePrefs()})
doc.addEventListener('focusin',e=>{if(!e.target.closest('#prefs,#account'))closePrefs()})
$('bigger').onchange=()=>{
 doc.documentElement.classList.toggle('large',$('bigger').checked)
 positionTab(true);draw(false)
}
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
function quiet(){$('calm').checked=$('reduce').checked;doc.documentElement.classList.toggle('quiet',$('reduce').checked)}
$('reduce').checked=reduce.matches;quiet()
$('reduce').onchange=quiet
$('calm').onchange=()=>{$('reduce').checked=$('calm').checked;quiet()}
replay(one('.logoReplay'))
reduce.onchange=()=>{$('reduce').checked=reduce.matches;quiet()}
doc.addEventListener('click',e=>{
 let b=e.target.closest('button')
 if(!b){if(shown&&e.target===$('reading')){end();back()}return}
 const d=b.dataset,a=d.action
 if(a==='replay'){replay(b);return}
 if(a==='account'){togglePrefs();return}
 if(a==='pause'){paused=!paused;playPause();return}
 if(a==='next'){advance();return}
 if(step!==-1)end()
 if(a==='end'){(shown?$('source'):one('main h1'))?.focus({preventScroll:true});return}
 if(a==='tour'){$('about').close();closePrefs();advance();return}
 if(a==='about'){if(!$('prefs').hidden){$('account').focus();closePrefs()}$('about').showModal();replay(one('.signature'))}
 if(a==='close')$('about').close()
 if(d.quote!==undefined&&quote!==+d.quote){replay(one('.cap-date .glyph'));quote=+d.quote;caption();$('status').textContent=$('captext').textContent;const c=$('captext');c.classList.remove('appear');void c.offsetWidth;c.classList.add('appear')}
 if(d.page)navigate(d.page)
 if(d.case)navigate('brief',d.case,true,!!d.current)
 if(d.slot!==undefined){slot=+d.slot;booking();if(mobile.matches)$('booking').scrollIntoView({block:'nearest'});$('status').textContent=$('booking').innerText}
 if(d.filter!==undefined){filter=+d.filter;timeline();$('status').textContent=all('.event').length+' entrées'}
 if(d.row)reveal(d.row)
 if(d.evidence)reveal(d.evidence,false,true,records[d.evidence][0]===2?'#source .control button':'#source [aria-pressed=true]')
 if(d.dir)reveal(keys[(keys.indexOf(active)+ +d.dir+6)%6],false,true,'[data-dir="'+d.dir+'"]')
 if(a==='version')reveal('weight',!latest,true,'[data-action=version]')
 if(a==='back')back()
})
doc.addEventListener('keydown',e=>{
 if($('about').open)return
 if(e.key==='Escape'){if(!$('prefs').hidden){closePrefs();$('account').focus();return}if(step>=0)end();else if(shown)back();return}
 if(e.key==='Tab'&&shown){
 const buttons=all('#source button,#player:not([hidden]) button'),first=buttons[0],last=buttons.at(-1)
 if(e.shiftKey&&[first,$('source')].includes(doc.activeElement)){last.focus();e.preventDefault()}
 if(!e.shiftKey&&doc.activeElement===last){first.focus();e.preventDefault()}
 }
 if(page==='brief'&&['ArrowRight','ArrowLeft'].includes(e.key)){
 end();e.preventDefault()
 reveal(keys[(keys.indexOf(active)+(e.key==='ArrowRight'?1:5))%6])
 if(!mobile.matches)one('.citation[aria-pressed=true]').focus({preventScroll:true})
 }
})
doc.addEventListener('visibilitychange',()=>{if(doc.hidden&&step>=0&&!paused){paused=true;playPause()}})
mobile.onchange=()=>{positionBooking();shown=false;syncPanel();draw(false)}
window.addEventListener('resize',()=>{draw(false);positionTab(true)})
doc.fonts.ready.then(()=>{draw(false);positionTab(true)})

const entryPoint = new URLSearchParams(location.search);
const view = entryPoint.get('view');
const source = entryPoint.get('source');
if (['day','record','brief'].includes(view)) {
  go(view,keys.includes(source) ? source : 'prep',!!source,entryPoint.get('version')==='correction');
}
