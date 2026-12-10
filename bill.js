// DCS ATTENDANCE MARKER: Fees and bills (Phase 3, part 1)
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.50.0/+esm";

const sb = createClient("https://iidpssjgojndmyrewgfv.supabase.co", "sb_publishable_zfq74JKqjJJjAljxGF7M3Q_3pcLoK46");
const TERMS = ["1st Term", "2nd Term", "3rd Term"];
const ITEMS = ["School fee", "Exam fee", "Registration fee", "Uniform", "Sportswear", "After-school lessons", "Other"];
const ui = { tab: "families", session: "2026/2027", term: 1, familyId: "", billId: "" };
let profile = null, lastCheck = 0;

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const naira = n => (Number(n) < 0 ? "-" : "") + "₦" + Math.abs(Number(n || 0)).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const canWrite = () => profile && (profile.role === "admin" || profile.role === "bursar");
const isAdmin = () => profile && profile.role === "admin";

function toast(msg) {
  const t = $("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove("show"), 3500);
}

async function fetchAll(make) {
  let out = [], from = 0;
  while (true) {
    const { data, error } = await make(from, from + 999);
    if (error) throw new Error(error.message);
    out = out.concat(data || []);
    if (!data || data.length < 1000) return out;
    from += 1000;
  }
}

// Loads rows for a list of bill ids, 200 at a time
async function forBills(table, select, billIds) {
  const out = [];
  for (let i = 0; i < billIds.length; i += 200) {
    const chunk = billIds.slice(i, i + 200);
    out.push(...await fetchAll((f, t) => sb.from(table).select(select).in("bill_id", chunk).range(f, t)));
  }
  return out;
}

async function loadProfile() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;
  const { data } = await sb.from("profiles").select("id, full_name, role").eq("id", session.user.id).single();
  return data || null;
}

// ---------- Menu button ----------
function addMenuButton() {
  const nav = $("nav");
  if (!nav) return;
  if (!nav.dataset.billsHook) {
    nav.dataset.billsHook = "1";
    nav.addEventListener("click", e => {
      if (e.target.closest("[data-p]")) {
        const b = nav.querySelector("[data-bills]");
        if (b) b.setAttribute("aria-current", "false");
      }
    });
  }
  if (nav.querySelector("[data-bills]") || !profile || profile.role === "instructor" || profile.role === "parent") return;
  const b = document.createElement("button");
  b.className = "btn2 navbtn";
  b.dataset.bills = "1";
  b.textContent = "Fees & bills";
  b.onclick = () => {
    nav.querySelectorAll("[aria-current]").forEach(x => x.setAttribute("aria-current", "false"));
    b.setAttribute("aria-current", "true");
    renderBills();
  };
  nav.insertBefore(b, $("signOutBtn"));
}
async function watchMenu() {
  const nav = $("nav");
  if (!nav) return;
  if (!nav.querySelector("[data-bills]") && Date.now() - lastCheck > 4000) {
    lastCheck = Date.now();
    profile = await loadProfile();
  }
  addMenuButton();
}
setInterval(watchMenu, 800);

// ---------- Page shell ----------
async function renderBills() {
  if (!profile) profile = await loadProfile();
  const tabs = [["families", "Families & students"], ["bills", "Bills"], ["payments", "Payments & receipts"], ["adjustments", "Adjustments"]];
  if (isAdmin()) tabs.push(["roles", "Staff roles"]);
  $("main").innerHTML = `
    <div class="card">
      <h2>Fees and bills</h2>
      <div class="row">
        <label>Term<select id="bTerm">${TERMS.map((t, i) => `<option value="${i + 1}" ${i + 1 === ui.term ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label>Academic session<input id="bSess" value="${esc(ui.session)}" maxlength="9"></label>
        <span class="muted">Signed in as ${esc(profile ? profile.role : "unknown")}</span>
      </div>
      <div class="row">${tabs.map(([k, l]) => `<button class="${ui.tab === k ? "btn" : "btn2"} btn-sm" data-tab="${k}">${l}</button>`).join("")}</div>
    </div>
    <div id="bBody"></div>`;
  $("main").querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { ui.tab = b.dataset.tab; ui.familyId = ""; ui.billId = ""; renderBills(); });
  $("bTerm").onchange = e => { ui.term = +e.target.value; renderBills(); };
  $("bSess").onchange = e => {
    const v = e.target.value.trim();
    if (!/^\d{4}\/\d{4}$/.test(v)) { toast("Use the format 2026/2027."); return; }
    ui.session = v;
    renderBills();
  };
  const views = { families: viewFamilies, bills: viewBills, payments: viewPayments, adjustments: viewAdjustments, roles: viewRoles };
  try {
    await (views[ui.tab] || viewFamilies)();
  } catch (e) {
    $("bBody").innerHTML = `<div class="card">Could not load this page: ${esc(e.message)}</div>`;
  }
}

function wireBody(onClick, onSubmit, onChange) {
  const body = $("bBody");
  body.onclick = onClick;
  body.onsubmit = onSubmit;
  body.onchange = onChange;
}

// ---------- Families and students ----------
async function viewFamilies() {
  const [families, students] = await Promise.all([
    fetchAll((f, t) => sb.from("families").select("*").order("family_name").range(f, t)),
    fetchAll((f, t) => sb.from("students").select("id, full_name, admission_no, class_id, gender, is_new_intake, family_id").order("full_name").range(f, t))
  ]);
  const famName = id => families.find(x => x.id === id)?.family_name || "";

  if (ui.familyId) {
    const fam = families.find(x => x.id === ui.familyId);
    if (!fam) { ui.familyId = ""; return viewFamilies(); }
    const kids = students.filter(s => s.family_id === fam.id);
    const free = students.filter(s => !s.family_id);
    $("bBody").innerHTML = `
      <div class="card">
        <div class="row"><h2 style="margin:0">${esc(fam.family_name)}</h2>
          <button class="btn2 btn-sm" data-act="back-families">Back to families</button></div>
        <p class="muted">WhatsApp: ${esc(fam.whatsapp || "not set")} · Email: ${esc(fam.email || "not set")}</p>
        <div class="tablewrap"><table>
          <thead><tr><th style="text-align:left">Child</th><th>Admission No</th><th>Class</th><th>New intake</th><th></th></tr></thead>
          <tbody>${kids.map(s => `
            <tr>
              <td style="text-align:left">${esc(s.full_name)}</td>
              <td>${esc(s.admission_no)}</td>
              <td>${esc(s.class_id)}</td>
              <td><input type="checkbox" data-act="new" data-id="${s.id}" ${s.is_new_intake ? "checked" : ""} ${canWrite() ? "" : "disabled"}></td>
              <td>${canWrite() ? `<button class="btn3 btn-sm" data-act="remove-student" data-id="${s.id}">Remove from family</button>` : ""}</td>
            </tr>`).join("") || `<tr><td colspan="5" class="muted">No children linked yet.</td></tr>`}</tbody>
        </table></div>
        ${canWrite() ? `
        <div class="row" style="margin-top:12px">
          <label>Link a student<select id="assignSel">${free.map(s => `<option value="${s.id}">${esc(s.full_name)} (${esc(s.class_id)})</option>`).join("") || `<option value="">No unlinked students</option>`}</select></label>
          <button class="btn btn-sm" data-act="assign" data-id="${fam.id}">Link to this family</button>
        </div>` : ""}
        <p class="muted" style="margin-top:12px">Students are linked to one family only, so sibling discounts apply automatically.</p>
      </div>`;
    wireBody(onClick, onSubmit, onChange);
    return;
  }

  $("bBody").innerHTML = `
    ${canWrite() ? `
    <div class="card">
      <h2>Add a family</h2>
      <form id="addFamilyForm" class="grid2">
        <label>Family name *<input id="fName" required placeholder="e.g. Okafor Family"></label>
        <label>WhatsApp number<input id="fWa" placeholder="080..."></label>
        <label>Email<input id="fEmail" type="email"></label>
        <div class="row" style="grid-column:1/-1"><button class="btn" type="submit">Add family</button></div>
      </form>
    </div>` : ""}
    <div class="card">
      <h2>Families (${families.length})</h2>
      <div class="tablewrap"><table>
        <thead><tr><th style="text-align:left">Family</th><th>Children</th><th style="text-align:left">WhatsApp</th><th></th></tr></thead>
        <tbody>${families.map(f => `
          <tr>
            <td style="text-align:left">${esc(f.family_name)}</td>
            <td>${students.filter(s => s.family_id === f.id).length}</td>
            <td style="text-align:left">${esc(f.whatsapp || "")}</td>
            <td><button class="btn2 btn-sm" data-act="open-family" data-id="${f.id}">Open</button></td>
          </tr>`).join("") || `<tr><td colspan="4" class="muted">No families yet.</td></tr>`}</tbody>
      </table></div>
    </div>
    <div class="card">
      <h2>Students not yet in a family (${students.filter(s => !s.family_id).length})</h2>
      <p class="muted">Each student must belong to a family before a bill can be created. Open a family above to link them.</p>
      ${students.filter(s => !s.family_id).map(s => `<div class="row" style="margin:0;padding:6px 0"><span>${esc(s.full_name)}</span><span class="tag">${esc(s.class_id)}</span></div>`).join("") || `<p class="muted">Every student is linked.</p>`}
    </div>`;
  wireBody(onClick, onSubmit, onChange);
}

// ---------- Bills ----------
async function viewBills() {
  if (ui.billId) return viewBillSheet();
  const [families, bills] = await Promise.all([
    fetchAll((f, t) => sb.from("families").select("id, family_name").order("family_name").range(f, t)),
    fetchAll((f, t) => sb.from("bills").select("id, bill_no, family_id, session, term, status, issued_at")
      .eq("session", ui.session).eq("term", ui.term).order("bill_no").range(f, t))
  ]);
  const ids = bills.map(b => b.id);
  const lines = ids.length ? await forBills("bill_lines", "bill_id, amount", ids) : [];
  const adjs = ids.length ? await forBills("adjustments", "bill_id, amount, status", ids) : [];
  const allocs = ids.length ? await forBills("payment_allocations", "bill_id, amount", ids) : [];
  const sum = (arr, bid, pick) => arr.filter(x => x.bill_id === bid && pick(x)).reduce((s, x) => s + Number(x.amount), 0);
  const totals = bills.map(b => {
    const billed = sum(lines, b.id, () => true) + sum(adjs, b.id, a => a.status === "approved");
    const paid = sum(allocs, b.id, () => true);
    return { ...b, billed, paid, balance: billed - paid };
  });
  const withBill = new Set(bills.map(b => b.family_id));
  const noBill = families.filter(f => !withBill.has(f.id));
  const tot = k => totals.reduce((s, b) => s + b[k], 0);

  $("bBody").innerHTML = `
    <div class="stats">
      <div class="stat s1"><b>${totals.length}</b><span>Bills this term</span></div>
      <div class="stat s2"><b>${naira(tot("billed"))}</b><span>Billed</span></div>
      <div class="stat s3"><b>${naira(tot("paid"))}</b><span>Paid</span></div>
      <div class="stat s4"><b>${naira(tot("balance"))}</b><span>Outstanding</span></div>
    </div>
    ${canWrite() ? `
    <div class="card">
      <h2>Create draft bills</h2>
      <p class="muted">Drafts pick up the fee schedule for each child. You can then add or remove lines before the administrator issues the bill.</p>
      <div class="row">
        <button class="btn" data-act="create-all">Create drafts for ${noBill.length} families without a bill</button>
      </div>
    </div>` : ""}
    <div class="card">
      <h2>Bills for ${esc(TERMS[ui.term - 1])}, ${esc(ui.session)}</h2>
      <div class="tablewrap"><table>
        <thead><tr><th style="text-align:left">Bill</th><th style="text-align:left">Family</th><th>Status</th><th>Billed</th><th>Paid</th><th>Balance</th><th></th></tr></thead>
        <tbody>${totals.map(b => `
          <tr>
            <td style="text-align:left">${esc(b.bill_no)}</td>
            <td style="text-align:left">${esc(families.find(f => f.id === b.family_id)?.family_name || "")}</td>
            <td><span class="badge ${b.status === "issued" ? "" : "lock"}">${esc(b.status)}</span></td>
            <td>${naira(b.billed)}</td><td>${naira(b.paid)}</td><td><b>${naira(b.balance)}</b></td>
            <td><button class="btn2 btn-sm" data-act="view-bill" data-id="${b.id}">View</button></td>
          </tr>`).join("") || `<tr><td colspan="7" class="muted">No bills for this term yet.</td></tr>`}</tbody>
      </table></div>
    </div>`;
  wireBody(onClick, onSubmit, onChange);
}

async function viewBillSheet() {
  const { data: bill } = await sb.from("bills").select("*").eq("id", ui.billId).single();
  if (!bill) { ui.billId = ""; return viewBills(); }
  const { data: fam } = await sb.from("families").select("*").eq("id", bill.family_id).single();
  const { data: kids } = await sb.from("students").select("id, full_name, admission_no, class_id").eq("family_id", bill.family_id).order("full_name");
  const lines = await forBills("bill_lines", "id, bill_id, student_id, item, amount", [bill.id]);
  const adjs = await forBills("adjustments", "id, bill_id, student_id, kind, amount, reason, status", [bill.id]);
  const allocs = await forBills("payment_allocations", "bill_id, student_id, amount", [bill.id]);
  const draft = bill.status === "draft";
  const editable = draft && canWrite();

  const sections = (kids || []).map(k => {
    const kl = lines.filter(l => l.student_id === k.id);
    const ka = adjs.filter(a => a.student_id === k.id && a.status === "approved");
    const billed = kl.reduce((s, l) => s + Number(l.amount), 0) + ka.reduce((s, a) => s + Number(a.amount), 0);
    const paid = allocs.filter(a => a.student_id === k.id).reduce((s, a) => s + Number(a.amount), 0);
    return `
      <div class="card" style="margin:10px 0">
        <strong>${esc(k.full_name)}</strong> <span class="tag">${esc(k.class_id)}</span> <span class="muted">${esc(k.admission_no)}</span>
        <div class="tablewrap"><table style="min-width:0">
          <tbody>
            ${kl.map(l => `<tr><td style="text-align:left">${esc(l.item)}</td><td>${naira(l.amount)}</td>
              <td>${editable ? `<button class="btn3 btn-sm" data-act="del-line" data-id="${l.id}">Remove</button>` : ""}</td></tr>`).join("")}
            ${ka.map(a => `<tr><td style="text-align:left">Adjustment: ${esc(a.kind)} (${esc(a.reason)})</td><td>${naira(a.amount)}</td><td></td></tr>`).join("")}
          </tbody>
        </table></div>
        <p style="margin:8px 0 0"><b>Student total ${naira(billed)}</b> · Paid ${naira(paid)} · Balance <b>${naira(billed - paid)}</b></p>
      </div>`;
  }).join("");

  const billedAll = lines.reduce((s, l) => s + Number(l.amount), 0) + adjs.filter(a => a.status === "approved").reduce((s, a) => s + Number(a.amount), 0);
  const paidAll = allocs.reduce((s, a) => s + Number(a.amount), 0);
  const pending = adjs.filter(a => a.status === "requested");

  $("bBody").innerHTML = `
    <div class="card">
      <div class="row">
        <button class="btn2 btn-sm" data-act="back-bills">Back to bills</button>
        <span style="flex:1"></span>
        <span class="badge ${draft ? "lock" : ""}">${esc(bill.bill_no)} · ${esc(bill.status)}</span>
      </div>
      <h2>${esc(fam?.family_name || "")}</h2>
      <p class="muted">${esc(TERMS[bill.term - 1])}, ${esc(bill.session)}${bill.issued_at ? " · issued " + new Date(bill.issued_at).toLocaleDateString() : ""}</p>
      ${sections || `<p class="muted">No children in this family.</p>`}
      <div class="stats">
        <div class="stat s1"><b>${naira(billedAll)}</b><span>Family total</span></div>
        <div class="stat s3"><b>${naira(paidAll)}</b><span>Paid</span></div>
        <div class="stat s4"><b>${naira(billedAll - paidAll)}</b><span>Balance due</span></div>
      </div>
      <div class="row">
        ${canWrite() ? `<button class="btn2 btn-sm" data-act="copy-statement" data-id="${bill.family_id}">Copy statement text for WhatsApp</button>` : ""}
        ${isAdmin() && draft ? `<button class="btn btn-sm" data-act="issue" data-id="${bill.id}">Issue this bill (locks it)</button>` : ""}
      </div>
    </div>
    ${editable ? `
    <div class="card">
      <h2>Add a line to this bill</h2>
      <form id="addLineForm" class="grid2">
        <label>Child<select id="lnStu">${(kids || []).map(k => `<option value="${k.id}">${esc(k.full_name)}</option>`).join("")}</select></label>
        <label>Item<select id="lnItem">${ITEMS.map(i => `<option>${esc(i)}</option>`).join("")}</select></label>
        <label>Amount (₦)<input id="lnAmt" type="number" min="1" step="0.01" required></label>
        <div class="row" style="grid-column:1/-1"><button class="btn" type="submit">Add line</button></div>
      </form>
    </div>` : ""}
    ${!draft && canWrite() ? `
    <div class="card">
      <h2>Request an adjustment</h2>
      <p class="muted">Adjustments are recorded separately and take effect only after the administrator approves them.</p>
      <form id="reqAdjForm" class="grid2">
        <label>Child<select id="adStu">${(kids || []).map(k => `<option value="${k.id}">${esc(k.full_name)}</option>`).join("")}</select></label>
        <label>Type<select id="adKind"><option value="discount">Discount</option><option value="scholarship">Scholarship</option><option value="correction">Correction (add)</option></select></label>
        <label>Amount (₦)<input id="adAmt" type="number" min="1" step="0.01" required></label>
        <label>Reason (at least 5 characters)<input id="adReason" required minlength="5"></label>
        <div class="row" style="grid-column:1/-1"><button class="btn" type="submit">Send for approval</button></div>
      </form>
    </div>` : ""}
    ${pending.length ? `
    <div class="card">
      <h2>Adjustments awaiting approval</h2>
      ${pending.map(a => `
        <div class="row" style="margin:0;padding:6px 0">
          <span>${esc(a.kind)}: ${naira(a.amount)} · ${esc(a.reason)}</span>
          ${isAdmin() ? `<span>
            <button class="btn btn-sm" data-act="decide-adj" data-id="${a.id}" data-val="approved">Approve</button>
            <button class="btn3 btn-sm" data-act="decide-adj" data-id="${a.id}" data-val="rejected">Reject</button></span>` : `<span class="muted">pending</span>`}
        </div>`).join("")}
    </div>` : ""}`;
  wireBody(onClick, onSubmit, onChange);
}

// ---------- Actions ----------
async function onClick(e) {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const a = b.dataset.act, id = b.dataset.id;
  try {
    if (a === "open-family") { ui.familyId = id; return renderBills(); }
    if (a === "back-families") { ui.familyId = ""; return renderBills(); }
    if (a === "back-bills") { ui.billId = ""; return renderBills(); }
    if (a === "view-bill") { ui.billId = id; ui.tab = "bills"; return renderBills(); }
    if (a === "assign") {
      const sid = $("assignSel").value;
      if (!sid) return toast("Choose a student first.");
      const { error } = await sb.from("students").update({ family_id: id }).eq("id", sid);
      if (error) throw error;
      toast("Student linked to the family.");
      return renderBills();
    }
    if (a === "remove-student") {
      const { error } = await sb.from("students").update({ family_id: null }).eq("id", id);
      if (error) throw error;
      toast("Student removed from the family.");
      return renderBills();
    }
    if (a === "create-bill") {
      const { error } = await sb.rpc("generate_family_bill", { p_family: id, p_session: ui.session, p_term: ui.term });
      if (error) throw error;
      toast("Draft bill created.");
      return renderBills();
    }
    if (a === "create-all") {
      const { data: fams } = await sb.from("families").select("id");
      const { data: bills } = await sb.from("bills").select("family_id").eq("session", ui.session).eq("term", ui.term);
      const have = new Set((bills || []).map(x => x.family_id));
      let made = 0, failed = 0;
      for (const f of fams || []) {
        if (have.has(f.id)) continue;
        const { error } = await sb.rpc("generate_family_bill", { p_family: f.id, p_session: ui.session, p_term: ui.term });
        if (error) failed++; else made++;
      }
      toast(`${made} draft bill(s) created${failed ? `, ${failed} skipped (no students or no fee schedule)` : ""}.`);
      return renderBills();
    }
    if (a === "del-line") {
      const { error } = await sb.from("bill_lines").delete().eq("id", id);
      if (error) throw error;
      return renderBills();
    }
    if (a === "issue") {
      if (!confirm("Issue this bill? Once issued it is locked, and only adjustments can change it.")) return;
      const { error } = await sb.rpc("issue_bill", { p_bill: id });
      if (error) throw error;
      toast("Bill issued and locked.");
      return renderBills();
    }
    if (a === "decide-adj") {
      const { error } = await sb.from("adjustments").update({ status: b.dataset.val }).eq("id", id);
      if (error) throw error;
      toast(`Adjustment ${b.dataset.val}.`);
      return renderBills();
    }
    if (a === "copy-statement") return copyStatement(id);
  } catch (err) {
    toast(err.message || "Something went wrong.");
  }
}

async function onSubmit(e) {
  e.preventDefault();
  const form = e.target;
  try {
    if (form.id === "addFamilyForm") {
      const name = $("fName").value.trim();
      if (name.length < 3) return toast("Enter the family name.");
      const { error } = await sb.from("families").insert({ family_name: name, whatsapp: $("fWa").value.trim() || null, email: $("fEmail").value.trim() || null });
      if (error) throw error;
      toast("Family added.");
      return renderBills();
    }
    if (form.id === "addLineForm") {
      const amt = Number($("lnAmt").value);
      if (!(amt > 0)) return toast("Enter an amount above zero.");
      const billId = ui.billId;
      const { error } = await sb.from("bill_lines").insert({ bill_id: billId, student_id: $("lnStu").value, item: $("lnItem").value, amount: amt });
      if (error) throw error;
      toast("Line added.");
      return renderBills();
    }
    if (form.id === "reqAdjForm") {
      const v = Math.abs(Number($("adAmt").value));
      const kind = $("adKind").value;
      if (!(v > 0)) return toast("Enter an amount above zero.");
      const amount = kind === "correction" ? v : -v;
      const { error } = await sb.from("adjustments").insert({ bill_id: ui.billId, student_id: $("adStu").value, kind, amount, reason: $("adReason").value.trim() });
      if (error) throw error;
      toast("Sent for the administrator's approval.");
      return renderBills();
    }
  } catch (err) {
    toast(err.message || "Something went wrong.");
  }
}

function onChange(e) {
  const t = e.target;
  if (t.dataset.act === "new") {
    sb.from("students").update({ is_new_intake: t.checked }).eq("id", t.dataset.id).then(({ error }) => {
      if (error) { toast(error.message); t.checked = !t.checked; } else toast("Saved.");
    });
  }
}

async function copyStatement(familyId) {
  const { data: fam } = await sb.from("families").select("family_name").eq("id", familyId).single();
  const { data: bills } = await sb.from("bills").select("id, bill_no, session, term, status").eq("family_id", familyId).eq("status", "issued").order("session").order("term");
  const ids = (bills || []).map(b => b.id);
  const lines = ids.length ? await forBills("bill_lines", "bill_id, amount", ids) : [];
  const adjs = ids.length ? await forBills("adjustments", "bill_id, amount, status", ids) : [];
  const allocs = ids.length ? await forBills("payment_allocations", "bill_id, amount", ids) : [];
  let billed = 0, paid = 0;
  const rows = (bills || []).map(b => {
    const bt = lines.filter(l => l.bill_id === b.id).reduce((s, l) => s + Number(l.amount), 0)
      + adjs.filter(a => a.bill_id === b.id && a.status === "approved").reduce((s, a) => s + Number(a.amount), 0);
    const bp = allocs.filter(a => a.bill_id === b.id).reduce((s, a) => s + Number(a.amount), 0);
    billed += bt; paid += bp;
    return `${TERMS[b.term - 1]} ${b.session}: billed ${naira(bt)}, paid ${naira(bp)}, balance ${naira(bt - bp)}`;
  });
  const text = `DAYLIGHT COMPREHENSIVE SCHOOL\nStatement for ${fam?.family_name || "family"}\n\n` +
    (rows.join("\n") || "No issued bills yet.") +
    `\n\nTotal billed: ${naira(billed)}\nTotal paid: ${naira(paid)}\nBalance due: ${naira(billed - paid)}\n\nThank you.`;
  try {
    await navigator.clipboard.writeText(text);
    toast("Statement copied. Paste it into WhatsApp.");
  } catch (e) {
    window.prompt("Copy this statement:", text);
  }
}

// Placeholders for part 2
async function viewPayments() { $("bBody").innerHTML = `<div class="card"><p class="muted">Payments are added in part 2.</p></div>`; }
async function viewAdjustments() { $("bBody").innerHTML = `<div class="card"><p class="muted">Adjustments are added in part 2.</p></div>`; }
async function viewRoles() { $("bBody").innerHTML = `<div class="card"><p class="muted">Staff roles are added in part 2.</p></div>`; }
