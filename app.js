import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  signInWithCustomToken,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, collection, addDoc, updateDoc, deleteDoc, serverTimestamp, onSnapshot, query, orderBy } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig, ADMIN_EMAIL, ACCESS_EMAIL } from "./firebase-config.js";
let passkeyModulePromise;

function getPasskeyModule() {
  if (!passkeyModulePromise) {
    passkeyModulePromise = import("./passkey-client.js");
  }
  return passkeyModulePromise;
}
const app=initializeApp(firebaseConfig),auth=getAuth(app),db=getFirestore(app),$=id=>document.getElementById(id);
const rupiah=n=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n)||0);
const number=n=>Number(n)||0;
const pct=n=>`${(Number.isFinite(n)?n:0).toLocaleString("id-ID",{minimumFractionDigits:2,maximumFractionDigits:2})}%`;
const dateText=v=>{if(!v)return "—";const d=v.toDate?v.toDate():new Date(v+"T00:00:00");return new Intl.DateTimeFormat("id-ID",{day:"2-digit",month:"short",year:"numeric"}).format(d)};
const feeOf=t=>number(t.feeAmount??(number(t.amount)*number(t.feePercent)/100));
let isAdmin=false,numbersHidden=true,accessGrantedThisLaunch=false,accessPinForSession="",switchingBackToViewer=false;
let settings={stockOpeningCash:0,stockOpeningCapital:0,stockRealized:0,stockFloating:0,savingsOpeningPrincipal:0,savingsRealized:0};
let stock=[],savings=[],unsubscribeSettings=null,unsubStock=null,unsubSavings=null;

function setStatus(s){$("syncStatus").textContent=s}
function showGate(show){$("accessGate").classList.toggle("hidden",!show);if(show){$("accessPin").value="";numbersHidden=true;applyNumberVisibility();}}
async function logoutAdmin(){
 switchingBackToViewer=true;
 try{
  await signOut(auth);
  if(accessPinForSession){const cred=await signInWithEmailAndPassword(auth,ACCESS_EMAIL,accessPinForSession);await handleAuthenticatedUser(cred.user);}
  else{accessGrantedThisLaunch=false;showGate(true);setStatus("Masukkan PIN akses");}
 }catch(e){accessGrantedThisLaunch=false;showGate(true);setStatus("Akses terkunci");console.error(e)}
 finally{switchingBackToViewer=false}
}
function stopSubscriptions(){unsubscribeSettings?.();unsubStock?.();unsubSavings?.();unsubscribeSettings=unsubStock=unsubSavings=null}


let passkeyStatusRequest = 0;

async function refreshPasskeyButton() {
  const btn = $("registerPasskeyBtn");
  if (!btn) return;

  const email = auth.currentUser?.email || "";

  const role = email === ADMIN_EMAIL
    ? "admin"
    : email === ACCESS_EMAIL
      ? "access"
      : null;

  const requestId = ++passkeyStatusRequest;

  btn.classList.add("hidden");

  if (!role) return;

  try {
    const { hasPasskey } = await getPasskeyModule();
    const registered = await hasPasskey(auth, role);

    if (requestId !== passkeyStatusRequest) return;
    if (auth.currentUser?.email !== email) return;

    btn.classList.toggle("hidden", registered);

  } catch (error) {
    btn.classList.add("hidden");
    console.error("Gagal memeriksa status Passkey:", error);
  }
}
async function refreshPasskeyButton() {
  const btn = $("registerPasskeyBtn");
  if (!btn) return;

  const email = auth.currentUser?.email || "";

  const role = email === ADMIN_EMAIL
    ? "admin"
    : email === ACCESS_EMAIL
      ? "access"
      : null;

  const requestId = ++passkeyStatusRequest;

  // Sembunyikan dahulu selama pemeriksaan berlangsung.
  btn.classList.add("hidden");

  if (!role) return;

  try {
    const { hasPasskey } = await getPasskeyModule();
    const registered = await hasPasskey(auth, role);

    if (requestId !== passkeyStatusRequest) return;
    if (auth.currentUser?.email !== email) return;

    // Tampilkan hanya jika backend memastikan perangkat belum terdaftar.
    btn.classList.toggle("hidden", registered);

  } catch (error) {
    // Jika pemeriksaan gagal, jangan tampilkan tombol pendaftaran.
    btn.classList.add("hidden");

    console.error(
      "Gagal memeriksa status Passkey perangkat:",
      error
    );
  }
}

function getCurrentPasskeyRole() {
  const email = auth.currentUser?.email || "";

  if (email === ADMIN_EMAIL) return "admin";
  if (email === ACCESS_EMAIL) return "access";

  return null;
}

function escapePasskeyText(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function passkeyDate(value) {
  if (!value) return "Belum tersedia";

  let date;

  if (typeof value === "object" && value._seconds) {
    date = new Date(value._seconds * 1000);
  } else if (typeof value === "number") {
    date = new Date(value);
  } else {
    date = new Date(value);
  }

  if (Number.isNaN(date.getTime())) return "Belum tersedia";

  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

async function openPasskeyManager() {
  const role = getCurrentPasskeyRole();

  if (!role) {
    alert("Akun tidak memiliki izin.");
    return;
  }

  const fields = `
    <p class="form-help">
      Daftar Passkey yang terhubung dengan akun
      ${role === "admin" ? "Admin" : "Dashboard"}.
      Mencabut satu Passkey tidak akan menghapus Passkey lainnya.
    </p>
    <div id="passkeyDeviceList">
      <p class="form-help">Memuat daftar perangkat…</p>
    </div>
  `;

  openModal("Kelola Perangkat", fields, async () => {});

  $("modalEyebrow").textContent = "KEAMANAN AKUN";

  $("modalForm").onsubmit = e => e.preventDefault();

  const listElement = $("passkeyDeviceList");

  try {
    const {
      listPasskeys,
      revokePasskey,
      getCurrentDeviceId
    } = await getPasskeyModule();

    const credentials = await listPasskeys(auth, role);
    const currentDeviceId = getCurrentDeviceId();

    if (auth.currentUser?.email !== (
      role === "admin" ? ADMIN_EMAIL : ACCESS_EMAIL
    )) return;

    if (!credentials.length) {
      listElement.innerHTML = `
        <div class="empty">
          Belum ada Passkey yang terdaftar.
        </div>
      `;
      return;
    }

    listElement.innerHTML = credentials.map((item, index) => {
      const isCurrent = item.deviceId &&
        item.deviceId === currentDeviceId;

      const name = escapePasskeyText(
        item.deviceName || "Perangkat lama / tidak diketahui"
      );

      const created = passkeyDate(item.createdAt);
      const used = passkeyDate(item.lastUsedAt);
      const credentialId = escapePasskeyText(item.id);

      return `
        <div class="passkey-device-item"
             style="border:1px solid var(--border,#ddd);
                    border-radius:12px;
                    padding:14px;
                    margin:10px 0;">

          <div style="display:flex;
                      justify-content:space-between;
                      align-items:center;
                      gap:8px;
                      flex-wrap:wrap;">

            <strong>${name}</strong>

            ${isCurrent
              ? `<span class="pill">Perangkat ini</span>`
              : ""}
          </div>

          <p class="form-help" style="margin:8px 0 4px">
            Terdaftar: ${escapePasskeyText(created)}
          </p>

          <p class="form-help" style="margin:4px 0 12px">
            Terakhir digunakan: ${escapePasskeyText(used)}
          </p>

          <button
            type="button"
            class="mini passkey-revoke-btn"
            data-credential-id="${credentialId}">
            Cabut Passkey
          </button>
        </div>
      `;
    }).join("");

    listElement.querySelectorAll(".passkey-revoke-btn")
      .forEach(button => {
        button.addEventListener("click", async () => {
          const credentialId = button.dataset.credentialId;

          if (!confirm(
            "Cabut Passkey perangkat ini? Perangkat tersebut tidak dapat lagi masuk menggunakan Passkey ini."
          )) return;

          button.disabled = true;
          button.textContent = "Memproses…";

          try {
            await revokePasskey(auth, role, credentialId);

            alert("Passkey berhasil dicabut.");

            await openPasskeyManager();
            await refreshPasskeyButton();

          } catch (error) {
            alert(error.message || "Gagal mencabut Passkey.");
            console.error(error);

            button.disabled = false;
            button.textContent = "Cabut Passkey";
          }
        });
      });

  } catch (error) {
    console.error("Pengelolaan Passkey:", error);

    listElement.innerHTML = `
      <p class="form-help">
        Gagal memuat daftar Passkey:
        ${escapePasskeyText(error.message)}
      </p>
    `;
  }
}


function updateRole() {
  document.body.classList.toggle("is-admin", isAdmin);

  $("adminBtn").classList.toggle("hidden", isAdmin);
  $("logoutBtn").classList.toggle("hidden", !isAdmin);

  const manageBtn = $("managePasskeysBtn");
  if (manageBtn) {
    manageBtn.classList.toggle("hidden", !getCurrentPasskeyRole());
  }

  void refreshPasskeyButton();
}


function setSensitive(el,value){if(!el)return;el.dataset.actual=String(value);el.classList.add("sensitive-number");el.textContent=numbersHidden?"••••••":String(value)}
function applyNumberVisibility(){
 document.body.classList.toggle("numbers-hidden",numbersHidden);
 document.querySelectorAll(".sensitive-number").forEach(el=>el.textContent=numbersHidden?"••••••":(el.dataset.actual??el.textContent));
 const eye=$("toggleNumbers");if(eye){eye.setAttribute("aria-label",numbersHidden?"Tampilkan angka":"Sembunyikan angka");eye.title=numbersHidden?"Tampilkan angka":"Sembunyikan angka";eye.innerHTML=numbersHidden?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 5.2A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.1 3.8M6.2 6.2C3.5 8.1 2 12 2 12s3.6 7 10 7c1.2 0 2.3-.2 3.3-.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>':'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>'}
}
function savingsKind(t){if(t.kind==="add")return "principal_add";if(t.kind==="remove")return "withdrawal";return t.kind}
function stockCashBalance(rows=stock,opening=number(settings.stockOpeningCash)){return opening+rows.reduce((a,t)=>a+(t.kind==="deposit"?number(t.amount):t.kind==="withdrawal"?-number(t.amount):t.kind==="buy"?-(number(t.amount)+feeOf(t)):t.kind==="sell"?number(t.amount)-feeOf(t):0),0)}
function savingsBalance(rows=savings){return number(settings.savingsOpeningPrincipal)+number(settings.savingsRealized)+rows.reduce((a,t)=>{const k=savingsKind(t);return a+(k==="principal_add"||k==="interest_add"?number(t.amount):k==="withdrawal"?-number(t.amount):0)},0)}
function realizedTotal(){return number(settings.stockRealized)+stock.reduce((sum,t)=>sum+(t.kind==="sell"?number(t.realizedProfit):0),0)}
function render(){
 const cash=stockCashBalance(),capital=number(settings.stockOpeningCapital)+stock.reduce((a,t)=>a+(t.kind==="buy"?number(t.amount):t.kind==="sell"?-number(t.amount):0),0),investment=capital+number(settings.stockFloating),netInvestment=cash+investment;
 const realized=realizedTotal(),floating=number(settings.stockFloating),savingsValue=savingsBalance(),savingsInterest=number(settings.savingsRealized)+savings.reduce((a,t)=>a+(savingsKind(t)==="interest_add"?number(t.amount):0),0);
 const realizedPct=(capital+cash)!==0?realized/(capital+cash)*100:0,floatingPct=capital!==0?floating/capital*100:0;
 setSensitive($("totalAssets"),rupiah(netInvestment+savingsValue));setSensitive($("stockCash"),rupiah(cash));setSensitive($("stockValue"),rupiah(investment));setSensitive($("stockNet"),rupiah(netInvestment));setSensitive($("stockCapital"),rupiah(capital));
 const color=v=>v>0?"profit-positive":v<0?"profit-negative":"profit-neutral";
 for(const [id,val] of [["stockRealized",rupiah(realized)],["stockFloating",rupiah(floating)],["stockRealizedPct",pct(realizedPct)],["stockFloatingPct",pct(floatingPct)]]){setSensitive($(id),val);$(id).className="sensitive-number "+color(id.includes("Realized")?(id.endsWith("Pct")?realizedPct:realized):(id.endsWith("Pct")?floatingPct:floating))}
 setSensitive($("savingsValue"),rupiah(savingsValue));setSensitive($("savingsProfit"),rupiah(savingsInterest));
 renderRows("stockRows",stock,true);renderRows("savingsRows",savings,false);applyNumberVisibility();
}
function renderRows(id,rows,isStock){
 const body=$(id);body.innerHTML="";
 if(!rows.length){body.innerHTML=`<tr><td colspan="${isStock?7:6}" class="empty">Belum ada riwayat.</td></tr>`;return}
 [...rows].sort((a,b)=>(b.date||"").localeCompare(a.date||"")).forEach(t=>{
  const tr=document.createElement("tr"),k=isStock?t.kind:savingsKind(t),labels={deposit:"Penambahan saldo investasi",withdrawal:"Penarikan saldo",buy:"Pembelian saham",sell:"Penjualan saham",principal_add:"Penambahan pokok",interest_add:"Keuntungan realisasi"},out=["withdrawal","buy"].includes(k);
  const fee=isStock&&["buy","sell"].includes(k)?rupiah(feeOf(t))+` (${number(t.feePercent).toLocaleString("id-ID",{minimumFractionDigits:2,maximumFractionDigits:2})}%)`:"—";
  tr.innerHTML=`<td>${dateText(t.date)}</td><td><span class="pill ${out?"out":""}">${labels[k]||k}</span></td><td></td><td><span class="sensitive-number"></span></td>${isStock?'<td><span class="sensitive-number"></span></td>':""}<td></td><td class="admin-only"><div class="row-actions"><button class="mini" data-edit="${t.id}">Edit</button><button class="mini" data-delete="${t.id}">Hapus</button></div></td>`;
  tr.children[2].textContent=t.source||"—";setSensitive(tr.querySelectorAll(".sensitive-number")[0],(out?"−":"+")+rupiah(t.amount));if(isStock)setSensitive(tr.querySelectorAll(".sensitive-number")[1],fee);tr.children[isStock?5:4].textContent=t.note||"—";body.appendChild(tr);
 });
 body.querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>openTransaction(isStock,b.dataset.edit));body.querySelectorAll("[data-delete]").forEach(b=>b.onclick=()=>removeTransaction(isStock,b.dataset.delete));
}
async function ensureSettings(){const ref=doc(db,"portfolio_settings","main"),snap=await getDoc(ref);if(!snap.exists())await setDoc(ref,{...settings,updatedAt:serverTimestamp()},{merge:true})}
function subscribeData(){
 stopSubscriptions();
 unsubscribeSettings=onSnapshot(doc(db,"portfolio_settings","main"),s=>{if(s.exists()){settings={...settings,...s.data()};$("lastUpdated").textContent=settings.updatedAt?.toDate?new Intl.DateTimeFormat("id-ID",{dateStyle:"medium",timeStyle:"short"}).format(settings.updatedAt.toDate())+" WIB":"Belum tersedia";render()}},e=>{setStatus("Gagal membaca pengaturan");console.error(e)});
 unsubStock=onSnapshot(query(collection(db,"stock_transactions"),orderBy("date","desc")),s=>{stock=s.docs.map(d=>({id:d.id,...d.data()}));render()},e=>{setStatus("Gagal membaca transaksi saham");console.error(e)});
 unsubSavings=onSnapshot(query(collection(db,"savings_transactions"),orderBy("date","desc")),s=>{savings=s.docs.map(d=>({id:d.id,...d.data()}));render()},e=>{setStatus("Gagal membaca transaksi pasar uang");console.error(e)});
}
function openModal(title,fields,onSubmit){$("modalTitle").textContent=title;$("modalFields").innerHTML=fields;$("formError").textContent="";$("modal").classList.remove("hidden");$("modalForm").onsubmit=async e=>{e.preventDefault();$("formError").textContent="";try{await onSubmit(new FormData($("modalForm")));$("modal").classList.add("hidden")}catch(err){$("formError").textContent=err.message||"Terjadi kesalahan."}}}
const input=(name,label,type="text",value="",required=true,extra="")=>{const shown=type==="number"&&value!==""&&value!==null&&value!==undefined?Number(value).toFixed(2):String(value??"");const step=type==="number"&&!/\bstep=/.test(extra)?'step="0.01"':"";return `<div class="field"><label>${label}</label><input name="${name}" type="${type}" value="${String(shown).replace(/"/g,"&quot;")}" ${required?"required":""} ${step} ${extra}></div>`};
const area=(name,label,value="")=>`<div class="field"><label>${label}</label><textarea name="${name}">${String(value||"").replace(/</g,"&lt;")}</textarea></div>`;
function openLogin(){
  openModal(
    "Masuk Admin",
    input(
      "pin",
      "PIN admin",
      "password",
      "",
      true,
      'autocomplete="current-password"'
    )+
    `<button type="button" id="adminPasskeyBtn" class="passkey-btn">
      <span>♧</span> Masuk dengan sidik jari
    </button>`,
    async f=>{
      await signInWithEmailAndPassword(
        auth,
        ADMIN_EMAIL,
        String(f.get("pin"))
      );
    }
  );

  $("modalEyebrow").textContent="AKSES PENGELOLA";

  $("adminPasskeyBtn").onclick=async()=>{
    const btn=$("adminPasskeyBtn");
    btn.disabled=true;
    btn.textContent="Memverifikasi Passkey…";

    try{
      const { loginWithPasskey } = await getPasskeyModule();
const user=await loginWithPasskey(auth,"admin");
      await handleAuthenticatedUser(user);
      $("modal").classList.add("hidden");
    }catch(e){
      $("formError").textContent=e.message||"Autentikasi Admin gagal.";
      btn.disabled=false;
      btn.textContent="Masuk dengan sidik jari";
    }
  };
}
function openSettings(){
 const fields=`<h3 class="form-section-title">A. Nilai awal</h3><p class="form-help">Diisi sekali saat mulai menggunakan jurnal. Ubah hanya jika nilai awal memang perlu dikoreksi.</p>`+input("stockOpeningCash","Saldo awal kas saham (Rp)","number",settings.stockOpeningCash)+input("stockOpeningCapital","Modal awal saham (Rp)","number",settings.stockOpeningCapital)+input("savingsOpeningPrincipal","Saldo awal pasar uang (Rp)","number",settings.savingsOpeningPrincipal)+input("savingsRealized","Riwayat awal imbal hasil (Rp)","number",settings.savingsRealized)+`<hr class="form-divider"><h3 class="form-section-title">B. Pembaruan bulanan</h3><p class="form-help">Untung/rugi saat ini akan ditambahkan ke akumulasi realisasi. Setelah disimpan, kolom ini kembali nol.</p><div class="field"><label>Untung/rugi realisasi saham — akumulasi saat ini</label><input value="${realizedTotal()}" disabled><span class="hint">Dihitung otomatis dari pembaruan bulanan sebelumnya.</span></div>`+input("stockRealizedCurrent","Untung/rugi saat ini (Rp, boleh negatif)","number",0,false,'step="0.01"')+input("stockFloating","Untung/rugi mengambang saat ini (Rp, boleh negatif)","number",settings.stockFloating,false,'step="0.01"');
 openModal("Pengaturan nilai manual",fields,async f=>{const a=number(f.get("stockOpeningCash")),b=number(f.get("stockOpeningCapital")),c=number(f.get("savingsOpeningPrincipal")),d=number(f.get("savingsRealized"));if([a,b,c,d].some(v=>v<0))throw Error("Nilai awal tidak boleh negatif.");await setDoc(doc(db,"portfolio_settings","main"),{stockOpeningCash:a,stockOpeningCapital:b,savingsOpeningPrincipal:c,savingsRealized:d,stockRealized:number(settings.stockRealized)+number(f.get("stockRealizedCurrent")),stockFloating:number(f.get("stockFloating")),updatedAt:serverTimestamp()},{merge:true})});$("modalEyebrow").textContent="NILAI AWAL & PEMBARUAN BULANAN";
}
function openTransaction(isStock,id=null){
 const arr=isStock?stock:savings,old=id?arr.find(x=>x.id===id):null,oldKind=old?(isStock?old.kind:savingsKind(old)):"",options=isStock?[["deposit","Penambahan saldo investasi"],["withdrawal","Penarikan saldo"],["buy","Pembelian saham"],["sell","Penjualan saham"]]:[["principal_add","Penambahan pokok"],["interest_add","Keuntungan realisasi"],["withdrawal","Penarikan saldo"]];
 const select=`<div class="field"><label>Jenis transaksi</label><select name="kind" id="transactionKind">${options.map(([v,l])=>`<option value="${v}" ${oldKind===v?"selected":""}>${l}</option>`).join("")}</select></div>`;
 const fields=select+input("date","Tanggal","date",old?.date||new Date().toISOString().slice(0,10))+input("amount",isStock?"Nilai transaksi sebelum fee (Rp)":"Nominal (Rp)","number",old?.amount??"",true,'min="1" step="0.01"')+(isStock?input("feePercent","Fee (%)","number",number(old?.feePercent),false,'min="0" max="100" step="0.01"')+`<p class="hint" id="feePreview">Fee: ${rupiah(feeOf(old||{}))}</p><div id="realizedProfitWrap" style="display:${oldKind==="sell"?"block":"none"}">${input("realizedProfit","Untung/rugi realisasi dari penjualan (Rp, boleh negatif)","number",old?.realizedProfit??0,false,'step="0.01"')}<p class="hint">Nilai ini otomatis ditambahkan ke akumulasi untung/rugi realisasi.</p></div>`:"")+input("source","Sumber transaksi","text",old?.source||"",false)+area("note","Catatan",old?.note||"");
 openModal(old?"Edit riwayat":"Tambah riwayat",fields,async f=>{const kind=f.get("kind"),amount=number(f.get("amount"));if(amount<=0)throw Error("Nominal harus lebih besar dari nol.");const feePercent=isStock&&["buy","sell"].includes(kind)?number(f.get("feePercent")):0;if(feePercent<0||feePercent>100)throw Error("Fee harus antara 0% sampai 100%.");const feeAmount=amount*feePercent/100,realizedProfit=isStock&&kind==="sell"?number(f.get("realizedProfit")):0,data={kind,date:f.get("date"),amount,feePercent,feeAmount,realizedProfit,source:(f.get("source")||"").trim(),note:(f.get("note")||"").trim(),updatedAt:serverTimestamp()},rows=arr.filter(t=>t.id!==id).concat({...data,id:"__new__"});if(isStock&&stockCashBalance(rows)<0)throw Error("Saldo kas tidak mencukupi untuk transaksi ini.");if(!isStock&&savingsBalance(rows)<0)throw Error("Penarikan melebihi saldo pasar uang yang tersedia.");const col=isStock?"stock_transactions":"savings_transactions";if(old)await updateDoc(doc(db,col,id),data);else await addDoc(collection(db,col),{...data,createdAt:serverTimestamp()});await setDoc(doc(db,"portfolio_settings","main"),{updatedAt:serverTimestamp()},{merge:true})});
 $("modalEyebrow").textContent=isStock?"RIWAYAT TRANSAKSI SAHAM":"RIWAYAT TRANSAKSI PASAR UANG";
 const preview=()=>{const kind=$("transactionKind")?.value,amount=number($("modalForm").elements.amount?.value),p=number($("modalForm").elements.feePercent?.value),fee=amount*p/100;if($("feePreview"))$("feePreview").textContent=`Fee: ${rupiah(fee)} · ${kind==="buy"?"Kas keluar":"Kas masuk"}: ${rupiah(kind==="buy"?amount+fee:kind==="sell"?amount-fee:amount)}`};
 $("modalForm").elements.amount?.addEventListener("input",preview);$("modalForm").elements.feePercent?.addEventListener("input",preview);$("transactionKind")?.addEventListener("change",()=>{preview();const w=$("realizedProfitWrap");if(w)w.style.display=$("transactionKind").value==="sell"?"block":"none"});
}
async function removeTransaction(isStock,id){if(!confirm("Hapus riwayat ini? Perhitungan dashboard akan ikut berubah."))return;const rows=(isStock?stock:savings).filter(t=>t.id!==id);if(isStock&&stockCashBalance(rows)<0)throw Error("Penghapusan ini akan membuat saldo kas negatif.");if(!isStock&&savingsBalance(rows)<0)throw Error("Penghapusan ini akan membuat saldo pasar uang negatif.");await deleteDoc(doc(db,isStock?"stock_transactions":"savings_transactions",id));await setDoc(doc(db,"portfolio_settings","main"),{updatedAt:serverTimestamp()},{merge:true})}

$("adminBtn").onclick=openLogin;$("logoutBtn").onclick=logoutAdmin;$("manualBtn").onclick=openSettings;$("addStockBtn").onclick=()=>openTransaction(true);$("addSavingsBtn").onclick=()=>openTransaction(false);
$("toggleNumbers").onclick=()=>{numbersHidden=!numbersHidden;applyNumberVisibility()};
applyNumberVisibility();
$("accessForm").addEventListener("submit",async e=>{e.preventDefault();$("accessError").textContent="";try{const pin=$("accessPin").value;await signInWithEmailAndPassword(auth,ACCESS_EMAIL,pin);accessPinForSession=pin;accessGrantedThisLaunch=true;await handleAuthenticatedUser(auth.currentUser);showGate(false)}catch(err){$("accessError").textContent="PIN akses salah atau akun akses belum tersedia.";console.error(err)}});
$("accessPasskeyBtn")?.addEventListener("click",async()=>{
  const btn=$("accessPasskeyBtn");

  $("accessError").textContent="";
  btn.disabled=true;
  btn.textContent="Memverifikasi Passkey…";

  accessGrantedThisLaunch=true;

  try{
    const { loginWithPasskey } = await getPasskeyModule();
const user=await loginWithPasskey(auth,"access");
    accessPinForSession="";
    await handleAuthenticatedUser(user);
    showGate(false);
  }catch(e){
    accessGrantedThisLaunch=false;
    $("accessError").textContent=
      e.message||"Autentikasi Passkey gagal.";
    console.error(e);
  }finally{
    btn.disabled=false;
    btn.textContent="Masuk dengan sidik jari";
  }
});
$("registerPasskeyBtn")?.addEventListener("click",async()=>{
  const email=auth.currentUser?.email;
  const role=email===ADMIN_EMAIL
    ?"admin"
    :email===ACCESS_EMAIL
      ?"access"
      :null;

  if(!role){
    alert("Akun tidak memiliki izin.");
    return;
  }

  const btn=$("registerPasskeyBtn");
  btn.disabled=true;

  try{
    const { registerPasskey } = await getPasskeyModule();
    const result = await registerPasskey(auth, role);
    await refreshPasskeyButton();
    alert(result.message||"Passkey berhasil didaftarkan.");
  }catch(e){
    alert(e.message||"Pendaftaran Passkey gagal.");
    console.error(e);
  }finally{
    btn.disabled=false;
  }
});

$("managePasskeysBtn")?.addEventListener("click", () => {
  openPasskeyManager();
});

$("closeModal").onclick=$("cancelModal").onclick=()=>$("modal").classList.add("hidden");$("modal").addEventListener("click",e=>{if(e.target===$("modal"))$("modal").classList.add("hidden")});
document.querySelectorAll(".tab").forEach(b=>b.onclick=()=>{document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===b));$("stocksPanel").classList.toggle("hidden",b.dataset.tab!=="stocks");$("savingsPanel").classList.toggle("hidden",b.dataset.tab!=="savings")});
$("speakTotalAssets")?.addEventListener("click",()=>{if(!("speechSynthesis" in window))return;const raw=$("totalAssets").dataset.actual||$("totalAssets").textContent;if(numbersHidden)return;const msg=new SpeechSynthesisUtterance("Total aset keseluruhan "+raw);msg.lang="id-ID";speechSynthesis.cancel();speechSynthesis.speak(msg)});
async function handleAuthenticatedUser(user){
 const email=user?.email||"",allowed=!!user&&(email===ACCESS_EMAIL||email===ADMIN_EMAIL);isAdmin=!!user&&email===ADMIN_EMAIL;updateRole();
 if(!allowed){accessGrantedThisLaunch=false;accessPinForSession="";stopSubscriptions();isAdmin=false;updateRole();numbersHidden=true;applyNumberVisibility();showGate(true);stock=[];savings=[];settings={stockOpeningCash:0,stockOpeningCapital:0,stockRealized:0,stockFloating:0,savingsOpeningPrincipal:0,savingsRealized:0};render();setStatus("Akses terkunci");return}
 showGate(false);$("accessError").textContent="";
 try{if(isAdmin)await ensureSettings();subscribeData();setStatus(isAdmin?"Admin aktif · Tersinkron":"Akses aktif · Tersinkron")}catch(e){setStatus("Koneksi gagal");console.error(e)}
}
showGate(true);setStatus("Menunggu PIN akses…");
onAuthStateChanged(auth,async user=>{
 if(!accessGrantedThisLaunch){if(!switchingBackToViewer){stopSubscriptions();isAdmin=false;updateRole();showGate(true);setStatus("Menunggu PIN akses…")}return}
 await handleAuthenticatedUser(user);
});
