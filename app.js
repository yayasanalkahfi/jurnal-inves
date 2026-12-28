import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, collection, addDoc, updateDoc, deleteDoc, serverTimestamp, onSnapshot, query, orderBy } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig, ADMIN_EMAIL } from "./firebase-config.js";

const app=initializeApp(firebaseConfig),auth=getAuth(app),db=getFirestore(app);
const $=id=>document.getElementById(id);
const rupiah=n=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n)||0);
const number=n=>Number(n)||0;
const pct=n=>`${(Number.isFinite(n)?n:0).toLocaleString("id-ID",{minimumFractionDigits:2,maximumFractionDigits:2})}%`;
const dateText=v=>{if(!v)return "—";const d=v.toDate?v.toDate():new Date(v+"T00:00:00");return new Intl.DateTimeFormat("id-ID",{day:"2-digit",month:"short",year:"numeric"}).format(d)};
const feeOf=t=>number(t.feeAmount??(number(t.amount)*number(t.feePercent)/100));
let isAdmin=false,settings={stockOpeningCash:0,stockOpeningCapital:0,stockRealized:0,stockFloating:0,savingsOpeningPrincipal:0,savingsRealized:0},stock=[],savings=[],unsubscribeSettings=null,unsubStock=null,unsubSavings=null;

function setStatus(s){$("syncStatus").textContent=s}
function updateRole(){document.body.classList.toggle("is-admin",isAdmin);$("adminBtn").classList.toggle("hidden",isAdmin);$("logoutBtn").classList.toggle("hidden",!isAdmin)}
function savingsKind(t){if(t.kind==="add")return "principal_add";if(t.kind==="remove")return "withdrawal";return t.kind}
function stockCashBalance(rows=stock,opening=number(settings.stockOpeningCash)){
 return opening+rows.reduce((a,t)=>a+(t.kind==="deposit"?number(t.amount):t.kind==="withdrawal"?-number(t.amount):t.kind==="buy"?-(number(t.amount)+feeOf(t)):t.kind==="sell"?number(t.amount)-feeOf(t):0),0);
}
function savingsBalance(rows=savings){
 return number(settings.savingsOpeningPrincipal)+number(settings.savingsRealized)+rows.reduce((a,t)=>{const k=savingsKind(t);return a+(k==="principal_add"||k==="interest_add"?number(t.amount):k==="withdrawal"?-number(t.amount):0)},0);
}
function realizedTotal(){
 return number(settings.stockRealized)+stock.reduce((sum,t)=>sum+(t.kind==="sell"?number(t.realizedProfit):0),0);
}
function render(){
 const cash=stockCashBalance();
 const capital=number(settings.stockOpeningCapital)+stock.reduce((a,t)=>a+(t.kind==="buy"?number(t.amount):t.kind==="sell"?-number(t.amount):0),0);
 const investment=capital+number(settings.stockFloating);
 const netInvestment=cash+investment;
 const realized=realizedTotal(),floating=number(settings.stockFloating);
 const savingsValue=savingsBalance();
 const savingsInterest=number(settings.savingsRealized)+savings.reduce((a,t)=>a+(savingsKind(t)==="interest_add"?number(t.amount):0),0);
 const realizedPct=(capital+cash)!==0?realized/(capital+cash)*100:0;
 const floatingPct=capital!==0?floating/capital*100:0;
 $("totalAssets").textContent=rupiah(netInvestment+savingsValue);
 $("stockCash").textContent=rupiah(cash);$("stockValue").textContent=rupiah(investment);$("stockNet").textContent=rupiah(netInvestment);$("stockCapital").textContent=rupiah(capital);
 function profitColor(value){return value>0?"profit-positive":value<0?"profit-negative":"profit-neutral";}
 $("stockRealized").textContent=rupiah(realized);$("stockRealized").className=profitColor(realized);
 $("stockFloating").textContent=rupiah(floating);$("stockFloating").className=profitColor(floating);
 $("stockRealizedPct").textContent=pct(realizedPct);$("stockRealizedPct").className=profitColor(realizedPct);
 $("stockFloatingPct").textContent=pct(floatingPct);$("stockFloatingPct").className=profitColor(floatingPct);
 $("savingsValue").textContent=rupiah(savingsValue);$("savingsProfit").textContent=rupiah(savingsInterest);
 renderRows("stockRows",stock,true);renderRows("savingsRows",savings,false);
}
function renderRows(id,rows,isStock){
 const body=$(id);body.innerHTML="";
 if(!rows.length){body.innerHTML=`<tr><td colspan="${isStock?7:6}" class="empty">Belum ada riwayat.</td></tr>`;return}
 [...rows].sort((a,b)=>(b.date||"").localeCompare(a.date||"")).forEach(t=>{
  const tr=document.createElement("tr"),k=isStock?t.kind:savingsKind(t);
  const labels={deposit:"Penambahan saldo investasi",withdrawal:"Penarikan saldo",buy:"Pembelian saham",sell:"Penjualan saham",principal_add:"Penambahan pokok",interest_add:"Keuntungan realisasi"};
  const out=["withdrawal","buy"].includes(k);
  const fee=isStock&&["buy","sell"].includes(k)?rupiah(feeOf(t))+` (${number(t.feePercent).toLocaleString("id-ID",{minimumFractionDigits:2,maximumFractionDigits:2})}%)`:"—";
  const nominal=(out?"−":"+")+rupiah(t.amount);
  tr.innerHTML=`<td>${dateText(t.date)}</td><td><span class="pill ${out?"out":""}">${labels[k]||k}</span></td><td></td><td>${nominal}</td>${isStock?`<td>${fee}</td>`:""}<td></td><td class="admin-only"><div class="row-actions"><button class="mini" data-edit="${t.id}">Edit</button><button class="mini" data-delete="${t.id}">Hapus</button></div></td>`;
  tr.children[2].textContent=t.source||"—";tr.children[isStock?5:4].textContent=t.note||"—";body.appendChild(tr);
 });
 body.querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>openTransaction(isStock,b.dataset.edit));
 body.querySelectorAll("[data-delete]").forEach(b=>b.onclick=()=>removeTransaction(isStock,b.dataset.delete));
}
async function ensureSettings(){const ref=doc(db,"portfolio_settings","main"),snap=await getDoc(ref);if(!snap.exists())await setDoc(ref,{...settings,updatedAt:serverTimestamp()},{merge:true})}
function subscribeData(){
 unsubscribeSettings?.();unsubStock?.();unsubSavings?.();
 unsubscribeSettings=onSnapshot(doc(db,"portfolio_settings","main"),s=>{if(s.exists()){settings={...settings,...s.data()};$("lastUpdated").textContent=settings.updatedAt?.toDate?new Intl.DateTimeFormat("id-ID",{dateStyle:"medium",timeStyle:"short"}).format(settings.updatedAt.toDate())+" WIB":"Belum tersedia";render()}});
 unsubStock=onSnapshot(query(collection(db,"stock_transactions"),orderBy("date","desc")),s=>{stock=s.docs.map(d=>({id:d.id,...d.data()}));render()});
 unsubSavings=onSnapshot(query(collection(db,"savings_transactions"),orderBy("date","desc")),s=>{savings=s.docs.map(d=>({id:d.id,...d.data()}));render()});
}
function openModal(title,fields,onSubmit){$("modalTitle").textContent=title;$("modalFields").innerHTML=fields;$("formError").textContent="";$("modal").classList.remove("hidden");$("modalForm").onsubmit=async e=>{e.preventDefault();$("formError").textContent="";try{await onSubmit(new FormData($("modalForm")));$("modal").classList.add("hidden")}catch(err){$("formError").textContent=err.message||"Terjadi kesalahan."}}}
const input=(name,label,type="text",value="",required=true,extra="")=>{
 const shown=type==="number"&&value!==""&&value!==null&&value!==undefined?Number(value).toFixed(2):String(value??"");
 const defaultStep=type==="number"&&!/\bstep=/.test(extra)?'step="0.01"':"";
 return `<div class="field"><label>${label}</label><input name="${name}" type="${type}" value="${String(shown).replace(/"/g,"&quot;")}" ${required?"required":""} ${defaultStep} ${extra}></div>`;
};
const area=(name,label,value="")=>`<div class="field"><label>${label}</label><textarea name="${name}">${String(value||"").replace(/</g,"&lt;")}</textarea></div>`;
function openLogin(){openModal("Masuk Admin",input("pin","PIN admin","password","",true,'autocomplete="current-password"'),async f=>{await signInWithEmailAndPassword(auth,ADMIN_EMAIL,f.get("pin"))});$("modalEyebrow").textContent="AKSES PENGELOLA"}
function openSettings(){
 const fields=`<h3 class="form-section-title">A. Nilai awal</h3><p class="form-help">Diisi sekali saat mulai menggunakan jurnal. Ubah hanya jika nilai awal memang perlu dikoreksi.</p>`+
 input("stockOpeningCash","Saldo awal kas saham (Rp)","number",settings.stockOpeningCash)+input("stockOpeningCapital","Modal awal saham (Rp)","number",settings.stockOpeningCapital)+input("savingsOpeningPrincipal","Saldo awal pasar uang (Rp)","number",settings.savingsOpeningPrincipal)+input("savingsRealized","Riwayat awal imbal hasil (Rp)","number",settings.savingsRealized)+
 `<hr class="form-divider"><h3 class="form-section-title">B. Pembaruan bulanan</h3><p class="form-help">Untung/rugi saat ini akan ditambahkan ke akumulasi realisasi. Setelah disimpan, kolom ini kembali nol.</p>`+
 `<div class="field"><label>Untung/rugi realisasi saham — akumulasi saat ini</label><input value="${realizedTotal()}" disabled><span class="hint">Dihitung otomatis dari pembaruan bulanan sebelumnya.</span></div>`+
 input("stockRealizedCurrent","Untung/rugi saat ini (Rp, boleh negatif)","number",0,false,'step="0.01"')+input("stockFloating","Untung/rugi mengambang saat ini (Rp, boleh negatif)","number",settings.stockFloating,false,'step="0.01"');
 openModal("Pengaturan nilai manual",fields,async f=>{
  const openingCash=number(f.get("stockOpeningCash")),openingCapital=number(f.get("stockOpeningCapital")),openingSavings=number(f.get("savingsOpeningPrincipal")),openingInterest=number(f.get("savingsRealized"));
  if([openingCash,openingCapital,openingSavings,openingInterest].some(v=>v<0))throw Error("Nilai awal tidak boleh negatif.");
  const delta=number(f.get("stockRealizedCurrent")),floating=number(f.get("stockFloating"));
  await setDoc(doc(db,"portfolio_settings","main"),{stockOpeningCash:openingCash,stockOpeningCapital:openingCapital,savingsOpeningPrincipal:openingSavings,savingsRealized:openingInterest,stockRealized:number(settings.stockRealized)+delta,stockFloating:floating,updatedAt:serverTimestamp()},{merge:true});
 });$("modalEyebrow").textContent="NILAI AWAL & PEMBARUAN BULANAN";
}
function openTransaction(isStock,id=null){
 const arr=isStock?stock:savings,old=id?arr.find(x=>x.id===id):null;
 const oldKind=old?(isStock?old.kind:savingsKind(old)):"";
 const options=isStock?[["deposit","Penambahan saldo investasi"],["withdrawal","Penarikan saldo"],["buy","Pembelian saham"],["sell","Penjualan saham"]]:[["principal_add","Penambahan pokok"],["interest_add","Keuntungan realisasi"],["withdrawal","Penarikan saldo"]];
 const select=`<div class="field"><label>Jenis transaksi</label><select name="kind" id="transactionKind">${options.map(([v,l])=>`<option value="${v}" ${oldKind===v?"selected":""}>${l}</option>`).join("")}</select></div>`;
 const feePercent=number(old?.feePercent),fields=select+input("date","Tanggal","date",old?.date||new Date().toISOString().slice(0,10))+input("amount",isStock?"Nilai transaksi sebelum fee (Rp)":"Nominal (Rp)","number",old?.amount??"",true,'min="1" step="0.01"')+
 (isStock?input("feePercent","Fee (%)","number",feePercent,false,'min="0" max="100" step="0.01"')+`<p class="hint" id="feePreview">Fee: ${rupiah(feeOf(old||{}))} · Nilai kas: ${rupiah(old?(old.kind==="buy"?old.amount+feeOf(old):old.kind==="sell"?old.amount-feeOf(old):old.amount):0)}</p><div id="realizedProfitWrap" style="display:${oldKind==="sell"?"block":"none"}">${input("realizedProfit","Untung/rugi realisasi dari penjualan (Rp, boleh negatif)","number",old?.realizedProfit??0,false,'step="0.01"')}<p class="hint">Nilai ini otomatis ditambahkan ke akumulasi untung/rugi realisasi.</p></div>`:"")+input("source","Sumber transaksi","text",old?.source||"",false)+area("note","Catatan",old?.note||"");
 openModal(old?"Edit riwayat":"Tambah riwayat",fields,async f=>{
  const kind=f.get("kind"),amount=number(f.get("amount"));if(amount<=0)throw Error("Nominal harus lebih besar dari nol.");
  const feePercent=isStock&&["buy","sell"].includes(kind)?number(f.get("feePercent")):0;if(feePercent<0||feePercent>100)throw Error("Fee harus antara 0% sampai 100%.");
  const feeAmount=Math.round(amount*feePercent/100);
  const realizedProfit=isStock&&kind==="sell"?number(f.get("realizedProfit")):0;
  const data={kind,date:f.get("date"),amount,feePercent,feeAmount,realizedProfit,source:(f.get("source")||"").trim(),note:(f.get("note")||"").trim(),updatedAt:serverTimestamp()};
  const rows=arr.filter(t=>t.id!==id).concat({...data,id:"__new__"});
  if(isStock){if(stockCashBalance(rows)<0)throw Error("Saldo kas tidak mencukupi untuk transaksi ini.")}
  else if(savingsBalance(rows)<0)throw Error("Penarikan melebihi saldo pasar uang yang tersedia.");
  const col=isStock?"stock_transactions":"savings_transactions";
  if(old)await updateDoc(doc(db,col,id),data);else await addDoc(collection(db,col),{...data,createdAt:serverTimestamp()});
  await setDoc(doc(db,"portfolio_settings","main"),{updatedAt:serverTimestamp()},{merge:true});
 });
 $("modalEyebrow").textContent=isStock?"RIWAYAT TRANSAKSI SAHAM":"RIWAYAT TRANSAKSI PASAR UANG";
 const updatePreview=()=>{const kind=$("transactionKind")?.value,amount=number($("modalForm").elements.amount?.value),p=number($("modalForm").elements.feePercent?.value),fee=Math.round(amount*p/100);if($("feePreview"))$("feePreview").textContent=`Fee: ${rupiah(fee)} · ${kind==="buy"?"Kas keluar":"Kas masuk"}: ${rupiah(kind==="buy"?amount+fee:kind==="sell"?amount-fee:amount)}`};
 $("modalForm").elements.amount?.addEventListener("input",updatePreview);$("modalForm").elements.feePercent?.addEventListener("input",updatePreview);
 $("transactionKind")?.addEventListener("change",()=>{updatePreview();const wrap=$("realizedProfitWrap");if(wrap)wrap.style.display=$("transactionKind").value==="sell"?"block":"none";});
}
async function removeTransaction(isStock,id){
 if(!confirm("Hapus riwayat ini? Perhitungan dashboard akan ikut berubah."))return;
 const rows=(isStock?stock:savings).filter(t=>t.id!==id);
 if(isStock&&stockCashBalance(rows)<0)throw Error("Penghapusan ini akan membuat saldo kas negatif.");
 if(!isStock&&savingsBalance(rows)<0)throw Error("Penghapusan ini akan membuat saldo pasar uang negatif.");
 await deleteDoc(doc(db,isStock?"stock_transactions":"savings_transactions",id));await setDoc(doc(db,"portfolio_settings","main"),{updatedAt:serverTimestamp()},{merge:true});
}
$("adminBtn").onclick=openLogin;$("logoutBtn").onclick=()=>signOut(auth);$("manualBtn").onclick=openSettings;
$("addStockBtn").onclick=()=>openTransaction(true);$("addSavingsBtn").onclick=()=>openTransaction(false);
$("closeModal").onclick=$("cancelModal").onclick=()=>$("modal").classList.add("hidden");
$("modal").addEventListener("click",e=>{if(e.target===$("modal"))$("modal").classList.add("hidden")});
document.querySelectorAll(".tab").forEach(b=>b.onclick=()=>{document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===b));$("stocksPanel").classList.toggle("hidden",b.dataset.tab!=="stocks");$("savingsPanel").classList.toggle("hidden",b.dataset.tab!=="savings")});
setStatus("Menyiapkan…");
onAuthStateChanged(auth,async user=>{isAdmin=!!user&&user.email===ADMIN_EMAIL;updateRole();try{if(isAdmin)await ensureSettings();subscribeData();setStatus(isAdmin?"Admin aktif · Tersinkron":"Mode tamu · Tersinkron")}catch(e){setStatus("Koneksi gagal");console.error(e)}});
