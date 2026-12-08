// DCS ATTENDANCE MARKER: Analytics and weekly totals
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.50.0/+esm";

const sb = createClient("https://iidpssjgojndmyrewgfv.supabase.co", "sb_publishable_zfq74JKqjJJjAljxGF7M3Q_3pcLoK46");
const LEVELS = ["Nursery 1","Nursery 2","Nursery 3","Basic 1","Basic 2","Basic 3","Basic 4","Basic 5","JSS 1","JSS 2","JSS 3","SS 1","SS 2","SS 3"];
const TERMS = ["1st Term","2nd Term","3rd Term"];
const view = { term: 1, session: "2026/2027", classId: "" };

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const rate = (att, denom) => denom ? Math.round((att / denom) * 100) : null;
const show = r => r === null || r === undefined ? "–" : r + "%";
function toast(msg) {
  const t = $("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove("show"), 3500);
}
function weekLabel(w) {
  const start = new Date(Date.UTC(2026, 8, 14 + (w - 1) * 7));
  const end = new Date(start.getTime() + 4 * 86400000);
  const f = d => String(d.getUTCDate()).padStart(2, "0") + "/" + String(d.getUTCMonth() + 1).padStart(2, "0");
  return `Week ${w}: (${f(start)}-${f(end)}/${String(end.getUTCFullYear()).slice(2)})`;
}

// ---------- Menu button ----------
function addMenuButton() {
  const nav = $("nav");
  if (!nav || nav.querySelector("[data-analytics]")) return;
  const b = document.createElement("button");
  b.className = "btn2 navbtn";
  b.dataset.analytics = "1";
  b.textContent = "Analytics & totals";
  b.onclick = () => {
    nav.querySelectorAll("[aria-current]").forEach(x => x.setAttribute("aria-current", "false"));
    b.setAttribute("aria-current", "true");
    renderAnalytics();
  };
  nav.insertBefore(b, nav.querySelector("#signOutBtn"));
  if (!nav.dataset.hooked) {
    nav.dataset.hooked = "1";
    nav.addEventListener("click", e => {
      if (e.target.closest("[data-p]")) {
        const mine = nav.querySelector("[data-analytics]");
        if (mine) mine.setAttribute("aria-current", "false");
      }
    });
  }
}
setInterval(addMenuButton, 700);

// ---------- Data ----------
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

async function loadData() {
  const classes = await fetchAll((f, t) => sb.from("classes").select("id").range(f, t));
  const students = await fetchAll((f, t) => sb.from("students").select("id, full_name, class_id").range(f, t));
  const subs = await fetchAll((f, t) => sb.from("afternoon_submissions").select("class_id, week")
    .eq("term", view.term).eq("academic_session", view.session).range(f, t));
  const ids = students.map(s => s.id);
  const att = [];
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const rows = await fetchAll((f, t) => sb.from("attendance").select("student_id, week, day, session, status")
      .in("student_id", chunk).eq("term", view.term).eq("academic_session", view.session).range(f, t));
    att.push(...rows);
  }
  return { classes, students, subs, att };
}

// ---------- Calculations ----------
function compute(data) {
  const scoped = data.students.filter(s => !view.classId || s.class_id === view.classId);
  const scopedIds = new Set(scoped.map(s => s.id));
  const classOf = new Map(data.students.map(s => [s.id, s.class_id]));
  const classCount = new Set(data.students.map(s => s.class_id)).size;

  const weeks = Array.from({ length: 14 }, (_, i) => ({
    week: i + 1, present: 0, late: 0, absent: 0, excused: 0, marked: 0, submitted: 0
  }));
  const perStudent = new Map(scoped.map(s => [s.id, { name: s.full_name, cls: s.class_id, present: 0, late: 0, absent: 0 }]));
  const overview = new Map();

  data.att.forEach(r => {
    const cls = classOf.get(r.student_id);
    if (!cls) return;
    if (!overview.has(cls)) overview.set(cls, { cls, present: 0, late: 0, absent: 0, excused: 0 });
    overview.get(cls)[r.status]++;
    if (!scopedIds.has(r.student_id)) return;
    const w = weeks[r.week - 1];
    if (!w) return;
    w[r.status]++;
    w.marked++;
    const p = perStudent.get(r.student_id);
    if (p && p[r.status] !== undefined) p[r.status]++;
  });

  data.subs.forEach(s => {
    if (s.week < 1 || s.week > 14) return;
    if (!view.classId || s.class_id === view.classId) weeks[s.week - 1].submitted++;
  });
  weeks.forEach(w => { w.submittedLabel = view.classId ? (w.submitted ? "Yes" : "No") : `${w.submitted}/${classCount}`; });

  const att = w => w.present + w.late;
  const den = w => w.present + w.late + w.absent;
  const marked = weeks.filter(w => w.marked > 0);
  const insights = [];

  if (!marked.length) {
    insights.push("No attendance has been marked for this term and session yet.");
  } else {
    const low = marked.reduce((a, b) => (rate(att(a), den(a)) ?? 101) <= (rate(att(b), den(b)) ?? 101) ? a : b);
    insights.push(`Lowest week so far: ${weekLabel(low.week)}, at ${show(rate(att(low), den(low)))}.`);
    if (marked.length >= 4) {
      const first = marked.slice(0, 2), last = marked.slice(-2);
      const sum = (arr, fn) => arr.reduce((s, w) => s + fn(w), 0);
      const early = rate(sum(first, att), sum(first, den));
      const recent = rate(sum(last, att), sum(last, den));
      if (early !== null && recent !== null) {
        const trend = recent > early ? "improving" : recent < early ? "falling" : "steady";
        insights.push(`Attendance is ${trend}: ${show(recent)} in the last two recorded weeks, compared with ${show(early)} in the first two.`);
      }
    }
  }

  const classRates = [...overview.values()].map(o => ({ cls: o.cls, r: rate(o.present + o.late, o.present + o.late + o.absent) }))
    .filter(c => c.r !== null).sort((a, b) => a.r - b.r);
  if (!view.classId && classRates.length) {
    insights.push(`Lowest class overall: ${classRates[0].cls}, at ${classRates[0].r}%.`);
  }

  const flagged = [...perStudent.values()]
    .filter(p => p.absent >= 3 || p.late >= 3)
    .sort((a, b) => a.name.localeCompare(b.name));
  insights.push(flagged.length
    ? `${flagged.length} student(s) have 3 or more absences or lates this term.`
    : "No students have 3 or more absences or lates this term.");

  const subCount = data.subs.filter(s => !view.classId || s.class_id === view.classId).length;
  insights.push(`Afternoon submissions recorded this term: ${subCount}.`);

  return { weeks, overview: [...overview.values()], flagged, insights, classCount };
}

// ---------- Page ----------
async function renderAnalytics() {
  const main = $("main");
  if (!main) return;
  main.innerHTML = `<div class="card"><p class="muted">Loading totals...</p></div>`;
  let data;
  try {
    data = await loadData();
  } catch (e) {
    main.innerHTML = `<div class="card">Could not load the totals: ${esc(e.message)}</div>`;
    return;
  }
  const classes = data.classes.map(c => c.id).sort((a, b) => LEVELS.indexOf(a) - LEVELS.indexOf(b));
  const res = compute(data);

  const weekRows = res.weeks.map(w => `
    <tr>
      <td style="text-align:left">${esc(weekLabel(w.week))}</td>
      <td>${w.marked}</td><td>${w.present}</td><td>${w.late}</td><td>${w.absent}</td><td>${w.excused}</td>
      <td>${show(rate(w.present + w.late, w.present + w.late + w.absent))}</td>
      <td>${esc(w.submittedLabel)}</td>
    </tr>`).join("");
  const T = k => res.weeks.reduce((s, w) => s + w[k], 0);
  const totalRate = rate(T("present") + T("late"), T("present") + T("late") + T("absent"));

  const classTable = !view.classId ? `
    <div class="card"><h2>Totals by class</h2>
      <div class="tablewrap"><table>
        <thead><tr><th style="text-align:left">Class</th><th>P</th><th>L</th><th>A</th><th>E</th><th>Attendance</th></tr></thead>
        <tbody>${res.overview.sort((a, b) => LEVELS.indexOf(a.cls) - LEVELS.indexOf(b.cls)).map(o => `
          <tr><td style="text-align:left">${esc(o.cls)}</td><td>${o.present}</td><td>${o.late}</td><td>${o.absent}</td><td>${o.excused}</td>
          <td>${show(rate(o.present + o.late, o.present + o.late + o.absent))}</td></tr>`).join("") || `<tr><td colspan="6" class="muted">No attendance yet.</td></tr>`}</tbody>
      </table></div>
    </div>` : "";

  main.innerHTML = `
    <div class="card">
      <h2>Analytics and weekly totals</h2>
      <div class="row">
        <label>Term<select id="anTerm">${TERMS.map((t, i) => `<option value="${i + 1}" ${i + 1 === view.term ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label>Academic session<input id="anSess" value="${esc(view.session)}" maxlength="9"></label>
        <label>Class<select id="anClass"><option value="">All classes</option>${classes.map(c => `<option ${c === view.classId ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
      </div>
    </div>

    <div class="card">
      <h2>Weekly totals ${view.classId ? "· " + esc(view.classId) : "· all classes"}</h2>
      <div class="tablewrap"><table>
        <thead><tr><th style="text-align:left">Week</th><th>Marked</th><th>P</th><th>L</th><th>A</th><th>E</th><th>Attendance</th><th>Afternoon submitted</th></tr></thead>
        <tbody>${weekRows}</tbody>
        <tfoot><tr>
          <th style="text-align:left">Term total</th><th>${T("marked")}</th><th>${T("present")}</th><th>${T("late")}</th>
          <th>${T("absent")}</th><th>${T("excused")}</th><th>${show(totalRate)}</th><th>–</th>
        </tr></tfoot>
      </table></div>
    </div>

    ${classTable}

    <div class="card"><h2>Students who need attention</h2>
      ${res.flagged.map(p => `
        <div class="row" style="margin:0;padding:6px 0">
          <span>${esc(p.name)} <span class="tag">${esc(p.cls)}</span></span>
          <span class="flag">${p.absent} absent · ${p.late} late</span>
        </div>`).join("") || `<p class="muted">No students are flagged.</p>`}
    </div>

    <div class="card"><h2>Insights</h2>
      ${res.insights.map(t => `<p style="margin:6px 0">${esc(t)}</p>`).join("")}
    </div>

    <div class="card"><h2>AI summary</h2>
      <p class="muted">A written AI summary needs an AI service connected through a secure server function. Your AI key must never be placed in this public page. The insights above are calculated from the attendance records and don't need AI.</p>
      <button class="btn2" id="anAi">Generate AI summary</button>
    </div>`;

  $("anTerm").onchange = e => { view.term = +e.target.value; renderAnalytics(); };
  $("anSess").onchange = e => {
    const v = e.target.value.trim();
    if (!/^\d{4}\/\d{4}$/.test(v)) { toast("Use the format 2026/2027."); return; }
    view.session = v;
    renderAnalytics();
  };
  $("anClass").onchange = e => { view.classId = e.target.value; renderAnalytics(); };
  $("anAi").onclick = () => toast("AI summaries are not connected yet.");
}
