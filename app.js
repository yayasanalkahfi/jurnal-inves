import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, collection, addDoc, getDocs, query, orderBy, updateDoc, deleteDoc, serverTimestamp, onSnapshot } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig, ADMIN_EMAIL } from "./firebase-config.js";

const app=initializeApp(firebaseConfig), auth=getAuth(app), db=getFirestore(app);
const $=id=>document.getElementById(id);
const rupiah=n=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(Number(n)||0);
const number=n=>Number(n)||0;
const pct=n=>`${(Number.isFinite(n)?n:0).toLocaleString("id-ID",{minimumFractionDigits:2,maximumFractionDigits:2})}%`;
const dateText=v=>{if(!v)return "—";const d=v.toDate?v.toDate():new Date(v+"T00:00:00");return new Intl.DateTimeFormat("id-ID",{day:"2-digit",month:"short",year:"numeric"}).format(d)};
let isAdmin=false, settings={stockOpeningCash:0,stockOpeningCapital:0,savingsOpeningPrincipal:0,stockRealized:0,stockFloating:0,savingsRealized:0}, stock=[], savings=[], unsubscribeSettings=null, unsubStock=null, unsubSavings=null, modalMode="", editingId=null;

function setStatus(s){$("syncStatus").textContent=s}
function updateRole(){document.body.classList.toggle("is-admin",isAdmin);$("adminBtn").classList.toggle("hidden",isAdmin);$("logoutBtn").classList.toggle("hidden",!isAdmin)}
function render(){
 const stockCash=number(settings.stockOpeningCash)+stock.reduce((a,t)=>a+(t.kind==="deposit"?t.amount:t.kind==="withdrawal"?-t.amount:t.kind==="buy"?-t.amount:t.kind==="sell"?t.amount:0),0);
 const stockCapital=number(settings.stockOpeningCapital)+stock.reduce((a,t)=>a+(t.kind==="buy"?t.amount:t.kind==="sell"?-number(t.costBasis):0),0);
 const stockValue=stockCapital+number(settings.stockFloating);
 // Saldo awal lama tetap dipakai agar data versi sebelumnya tidak hilang.
 // savingsRealized menjadi saldo riwayat bunga awal, lalu ditambah transaksi interest_add.
 const savingsOpeningBalance=number(settings.savingsOpeningPrincipal)+number(settings.savingsRealized);
 const savingsBalanceRaw=savingsOpeningBalance+savings.reduce((a,t)=>a+(
  ["principal_add","interest_add","add"].includes(t.kind)?number(t.amount):
  ["withdrawal","remove"].includes(t.kind)?-number(t.amount):0
 ),0);
 const savingsValue=Math.max(0,savingsBalanceRaw);
 const savingsProfit=number(settings.savingsRealized)+savings.reduce((a,t)=>a+(t.kind==="interest_add"?number(t.amount):0),0);
 $("totalAssets").textContent=rupiah(stockValue+stockCash+savingsValue);
 $("stockValue").textContent=rupiah(stockValue);$("stockCapital").textContent=rupiah(stockCapital);$("stockCash").textContent=rupiah(stockCash);
 
// Menampilkan keuntungan dan kerugian saham
const realized = number(settings.stockRealized);
const floating = number(settings.stockFloating);

const realizedPct = stockCapital + stockCash
  ? realized / (stockCapital + stockCash) * 100
  : 0;

const floatingPct = stockCapital
  ? floating / stockCapital * 100
  : 0;

// Fungsi penentu warna
function profitColor(value) {
  if (value > 0) return "profit-positive";
  if (value < 0) return "profit-negative";
  return "profit-neutral";
}

// Nilai keuntungan realisasi
$("stockRealized").textContent = rupiah(realized);
$("stockRealized").className = profitColor(realized);

// Nilai keuntungan mengambang
$("stockFloating").textContent = rupiah(floating);
$("stockFloating").className = profitColor(floating);

// Persentase keuntungan realisasi
$("stockRealizedPct").textContent = pct(realizedPct);
$("stockRealizedPct").className = profitColor(realizedPct);

// Persentase keuntungan mengambang
$("stockFloatingPct").textContent = pct(floatingPct);
$("stockFloatingPct").className = profitColor(floatingPct);

 $("savingsValue").textContent=rupiah(savingsValue);$("savingsProfit").textContent=rupiah(savingsProfit);
 renderRows("stockRows",stock,true);renderRows("savingsRows",savings,false);
}
function renderRows(id,rows,isStock){
 const body=$(id);body.innerHTML="";
 if(!rows.length){body.innerHTML=`<tr><td colspan="${isStock?7:6}" class="empty">Belum ada riwayat.</td></tr>`;return}
 [...rows].sort((a,b)=>(b.date||"").localeCompare(a.date||"")).forEach(t=>{
  const tr=document.createElement("tr"),out=["withdrawal","buy"].includes(t.kind)||t.kind==="remove";
  const label=(!isStock&&t.kind==="withdrawal")?"Penarikan saldo":({deposit:"Setoran kas",withdrawal:"Penarikan kas",buy:"Pembelian saham",sell:"Penjualan saham",add:"Penambahan pokok",remove:"Penarikan saldo",principal_add:"Penambahan pokok",interest_add:"Keuntungan realisasi"}[t.kind]||t.kind);
  const amount=(t.kind==="withdrawal"||t.kind==="buy"||t.kind==="remove"?"−":"+")+rupiah(t.amount);
  tr.innerHTML=`<td>${dateText(t.date)}</td><td><span class="pill ${out?"out":""}">${label}</span></td><td></td><td>${amount}</td>${isStock?`<td>${t.kind==="sell"?rupiah(t.costBasis):"—"}</td>`:""}<td></td><td class="admin-only"><div class="row-actions"><button class="mini" data-edit="${t.id}">Edit</button><button class="mini" data-delete="${t.id}">Hapus</button></div></td>`;
  tr.children[2].textContent=t.source||"—";tr.children[isStock?5:4].textContent=t.note||"—";body.appendChild(tr);
 });
 body.querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>openTransaction(isStock,b.dataset.edit));
 body.querySelectorAll("[data-delete]").forEach(b=>b.onclick=()=>removeTransaction(isStock,b.dataset.delete));
}
async function ensureSettings(){const ref=doc(db,"portfolio_settings","main");const snap=await getDoc(ref);if(!snap.exists())await setDoc(ref,{...settings,updatedAt:serverTimestamp()},{merge:true})}
function subscribeData(){
 unsubscribeSettings?.();unsubStock?.();unsubSavings?.();
 unsubscribeSettings=onSnapshot(doc(db,"portfolio_settings","main"),s=>{if(s.exists()){settings={...settings,...s.data()};$("lastUpdated").textContent=settings.updatedAt?.toDate?new Intl.DateTimeFormat("id-ID",{dateStyle:"medium",timeStyle:"short"}).format(settings.updatedAt.toDate())+" WIB":"Belum tersedia";render()}});
 unsubStock=onSnapshot(query(collection(db,"stock_transactions"),orderBy("date","desc")),s=>{stock=s.docs.map(d=>({id:d.id,...d.data()}));render()});
 unsubSavings=onSnapshot(query(collection(db,"savings_transactions"),orderBy("date","desc")),s=>{savings=s.docs.map(d=>({id:d.id,...d.data()}));render()});
}
function openModal(title,fields,onSubmit){$("modalTitle").textContent=title;$("modalFields").innerHTML=fields;$("formError").textContent="";$("modal").classList.remove("hidden");$("modalForm").onsubmit=async e=>{e.preventDefault();$("formError").textContent="";try{await onSubmit(new FormData($("modalForm")));$("modal").classList.add("hidden")}catch(err){$("formError").textContent=err.message||"Terjadi kesalahan."}}}
const input=(name,label,type="text",value="",required=true,extra="")=>`<div class="field"><label>${label}</label><input name="${name}" type="${type}" value="${String(value??"").replace(/"/g,"&quot;")}" ${required?"required":""} ${extra}></div>`;
const area=(name,label,value="")=>`<div class="field"><label>${label}</label><textarea name="${name}">${value||""}</textarea></div>`;
function openLogin(){openModal("Masuk Admin",input("pin","PIN admin","password","",true,'autocomplete="current-password"'),async f=>{await signInWithEmailAndPassword(auth,ADMIN_EMAIL,f.get("pin"));});$("modalEyebrow").textContent="AKSES PENGELOLA"}
function openSettings(){openModal("Pengaturan nilai manual",input("stockOpeningCash","Saldo awal kas saham","number",settings.stockOpeningCash)+input("stockOpeningCapital","Modal saham awal (sebelum pencatatan)","number",settings.stockOpeningCapital)+input("stockRealized","Untung/rugi realisasi saham (boleh negatif)","number",settings.stockRealized)+input("stockFloating","Untung/rugi mengambang saham (boleh negatif)","number",settings.stockFloating)+input("savingsOpeningPrincipal","Saldo simpanan awal (sebelum riwayat)","number",settings.savingsOpeningPrincipal)+input("savingsRealized","Riwayat bunga awal (sebelum riwayat)","number",settings.savingsRealized),async f=>{const data={stockOpeningCash:number(f.get("stockOpeningCash")),stockOpeningCapital:number(f.get("stockOpeningCapital")),stockRealized:number(f.get("stockRealized")),stockFloating:number(f.get("stockFloating")),savingsOpeningPrincipal:number(f.get("savingsOpeningPrincipal")),savingsRealized:number(f.get("savingsRealized")),updatedAt:serverTimestamp()};if(data.savingsOpeningPrincipal<0||data.savingsRealized<0)throw Error("Saldo awal dan riwayat bunga awal tidak boleh negatif.");await setDoc(doc(db,"portfolio_settings","main"),data,{merge:true})});}
function openTransaction(isStock,id=null){
 const arr=isStock?stock:savings,old=id?arr.find(x=>x.id===id):null;editingId=id;
 const legacySavingsKind=old?.kind==="add"?"principal_add":old?.kind==="remove"?"withdrawal":old?.kind;
 const options=isStock?[["deposit","Setoran kas"],["withdrawal","Penarikan kas"],["buy","Pembelian saham"],["sell","Penjualan saham"]]:[["principal_add","Penambahan pokok"],["interest_add","Keuntungan realisasi"],["withdrawal","Penarikan saldo"]];
 const select=`<div class="field"><label>Jenis transaksi</label><select name="kind">${options.map(([v,l])=>`<option value="${v}" ${(isStock?old?.kind:legacySavingsKind)===v?"selected":""}>${l}</option>`).join("")}</select></div>`;
 const fields=select+input("date","Tanggal","date",old?.date||new Date().toISOString().slice(0,10))+input("amount",isStock?"Nominal kas (Rp)":"Nominal transaksi (Rp)","number",old?.amount??"",true,'min="1" step="1"')+(isStock?input("costBasis","Modal saham yang dilepas (khusus penjualan)","number",old?.costBasis??0,false,'min="0" step="1"'):"")+input("source","Sumber transaksi","text",old?.source||"")+area("note","Catatan",old?.note||"");
 openModal(old?"Edit riwayat":"Tambah riwayat",fields,async f=>{
  const kind=f.get("kind"),amount=number(f.get("amount"));if(amount<=0)throw Error("Nominal harus lebih besar dari nol.");
  const data={kind,date:f.get("date"),amount,source:f.get("source").trim(),note:f.get("note").trim(),updatedAt:serverTimestamp()};
  if(!isStock){
   const opening=number(settings.savingsOpeningPrincipal)+number(settings.savingsRealized);
   const effect=t=>["principal_add","interest_add","add"].includes(t.kind)?number(t.amount):(["withdrawal","remove"].includes(t.kind)?-number(t.amount):0);
   const balanceAfter=opening+savings.reduce((sum,t)=>sum+(old&&t.id===old.id?0:effect(t)),0)+effect(data);
   if(balanceAfter<0)throw Error("Transaksi ini membuat saldo simpanan negatif. Kurangi nominal penarikan atau periksa riwayat transaksi.");
  }
  if(isStock&&kind==="sell"){data.costBasis=number(f.get("costBasis"));if(data.costBasis<0)throw Error("Modal dilepas tidak boleh negatif.");}
  const col=collection(db,isStock?"stock_transactions":"savings_transactions");
  if(old)await updateDoc(doc(db,isStock?"stock_transactions":"savings_transactions",id),data);else await addDoc(col,{...data,createdAt:serverTimestamp()});
  await setDoc(doc(db,"portfolio_settings","main"),{updatedAt:serverTimestamp()},{merge:true});
 });
 $("modalEyebrow").textContent=isStock?"RIWAYAT KAS SAHAM":"RIWAYAT SALDO SIMPANAN";
}
async function removeTransaction(isStock,id){
 if(!confirm("Hapus riwayat ini? Perhitungan dashboard akan ikut berubah."))return;
 if(!isStock){
  const opening=number(settings.savingsOpeningPrincipal)+number(settings.savingsRealized);
  const effect=t=>["principal_add","interest_add","add"].includes(t.kind)?number(t.amount):(["withdrawal","remove"].includes(t.kind)?-number(t.amount):0);
  const balanceAfter=opening+savings.filter(t=>t.id!==id).reduce((sum,t)=>sum+effect(t),0);
  if(balanceAfter<0){alert("Riwayat ini tidak dapat dihapus karena akan membuat saldo simpanan negatif. Periksa transaksi penarikan terkait terlebih dahulu.");return;}
 }
 await deleteDoc(doc(db,isStock?"stock_transactions":"savings_transactions",id));
 await setDoc(doc(db,"portfolio_settings","main"),{updatedAt:serverTimestamp()},{merge:true})
}
$("adminBtn").onclick=openLogin;$("logoutBtn").onclick=()=>signOut(auth);$("manualBtn").onclick=openSettings;
$("addStockBtn").onclick=()=>openTransaction(true);$("addSavingsBtn").onclick=()=>openTransaction(false);
$("closeModal").onclick=$("cancelModal").onclick=()=>$("modal").classList.add("hidden");
$("modal").addEventListener("click",e=>{if(e.target===$("modal"))$("modal").classList.add("hidden")});
document.querySelectorAll(".tab").forEach(b=>b.onclick=()=>{document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===b));$("stocksPanel").classList.toggle("hidden",b.dataset.tab!=="stocks");$("savingsPanel").classList.toggle("hidden",b.dataset.tab!=="savings")});
$("syncStatus").textContent="Menyiapkan…";
onAuthStateChanged(auth,async user=>{isAdmin=!!user&&user.email===ADMIN_EMAIL;updateRole();try{if(isAdmin) await ensureSettings();subscribeData();setStatus(isAdmin?"Admin aktif · Tersinkron":"Mode tamu · Tersinkron")}catch(e){setStatus("Koneksi gagal");console.error(e)}});
