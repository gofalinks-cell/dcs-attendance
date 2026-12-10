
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
