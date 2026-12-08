// DCS ATTENDANCE MARKER: Analytics, weekly totals and student summaries
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.50.0/+esm";

const sb = createClient("https://iidpssjgojndmyrewgfv.supabase.co", "sb_publishable_zfq74JKqjJJjAljxGF7M3Q_3pcLoK46");
const LEVELS = ["Nursery 1","Nursery 2","Nursery 3","Basic 1","Basic 2","Basic 3","Basic 4","Basic 5","JSS 1","JSS 2","JSS 3","SS 1","SS 2","SS 3"];
const TERMS = ["1st Term","2nd Term","3rd Term"];
const view = { term: 1, session: "2026/2027", classId: "" };

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const pct = (a, d) => d ? Math.round((a / d) * 100) : null;
const shown = p => p === null ? "–" : p + "%";
const byName = (a, b) => a.name.localeCompare(b.name);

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
    nav.querySelectorAll("[data-p]").forEach(x => x.setAttribute("aria-current", "false"));
    b.setAttribute("aria-current", "true");
    renderAnalytics();
  };
  nav.insertBefore(b, $("signOutBtn"));
  nav.addEventListener("click", e => {
    if (e.target.closest("[data-p]")) b.setAttribute("aria-current", "false");
  });
}
setInterval(() => { if (!$("nav")?.querySelector("[data-analytics]")) addMenuButton(); }, 700);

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
    att.push(...await fetchAll((f, t) => sb.from("attendance").select("student_id, week, day, session, status")
      .in("student_id", chunk).eq("term", view.term).eq("academic_session", view.session).range(f, t)));
  }
  return { classes, students, subs, att };
}

// ---------- Calculations ----------
// Counts per session. Holidays and mid-term breaks are not school sessions,
// so they are kept out of "opened". Excused is left out of the percentage.
function blank() {
  return { marked: 0, opened: 0, present: 0, late: 0, absent: 0, excused: 0, holiday: 0, break: 0 };
}
function add(c, status) {
  if (!status) return;
  c.marked++;
  if (status === "holiday" || status === "break") { c[status]++; return; }
  c.opened++;
  c[status]++;
}

function compute(data) {
  const classOf = new Map(data.students.map(s => [s.id, s.class_id]));
  const scoped = data.students.filter(s => !view.classId || s.class_id === view.classId);
  const scopedIds = new Set(scoped.map(s => s.id));
  const per = new Map(scoped.map(s => [s.id, { name: s.full_name, cls: s.class_id, c: blank() }]));
  const weeks = Array.from({ length: 14 }, (_, i) => ({ week: i + 1, c: blank(), submitted: 0 }));
  const byClass = new Map();

  data.att.forEach(r => {
    const cls = classOf.get(r.student_id);
    if (!cls) return;
    if (!byClass.has(cls)) byClass.set(cls, blank());
    add(byClass.get(cls), r.status);
    if (!scopedIds.has(r.student_id)) return;
    add(per.get(r.student_id).c, r.status);
    if (r.week >= 1 && r.week <= 14) add(weeks[r.week - 1].c, r.status);
  });

  const classCount = new Set(data.students.map(s => s.class_id)).size;
  data.subs.forEach(s => {
    if (s.week < 1 || s.week > 14) return;
    if (!view.classId || s.class_id === view.classId) weeks[s.week - 1].submitted++;
  });

  const students = [...per.values()].sort(byName).map(p => {
    const attended = p.c.present + p.c.late;
    return {
      name: p.name, cls: p.cls,
      opened: p.c.opened,
      present: attended,
      punctual: p.c.present,
      absent: p.c.absent,
      pct: pct(attended, attended + p.c.absent)
    };
  });

  const flagged = students.filter(s => s.absent >= 3 || (s.present - s.punctual) >= 3);
  const withData = weeks.filter(w => w.c.marked > 0);
  const insights = [];
  if (!withData.length) {
    insights.push("No attendance has been marked for this term and session yet.");
  } else {
    const wp = w => pct(w.c.present + w.c.late, w.c.present + w.c.late + w.c.absent);
    const low = withData.filter(w => wp(w) !== null).sort((a, b) => wp(a) - wp(b))[0];
    if (low) insights.push(`Lowest week so far: ${weekLabel(low.week)}, at ${shown(wp(low))}.`);
    if (withData.length >= 4) {
      const sumAtt = arr => arr.reduce((s, w) => s + w.c.present + w.c.late, 0);
      const sumDen = arr => arr.reduce((s, w) => s + w.c.present + w.c.late + w.c.absent, 0);
      const early = pct(sumAtt(withData.slice(0, 2)), sumDen(withData.slice(0, 2)));
      const recent = pct(sumAtt(withData.slice(-2)), sumDen(withData.slice(-2)));
      if (early !== null && recent !== null) {
        const trend = recent > early ? "improving" : recent < early ? "falling" : "steady";
        insights.push(`Attendance is ${trend}: ${recent}% in the last two recorded weeks, compared with ${early}% in the first two.`);
      }
    }
  }
  if (!view.classId) {
    const ranked = [...byClass.entries()]
      .map(([cls, c]) => ({ cls, p: pct(c.present + c.late, c.present + c.late + c.absent) }))
      .filter(x => x.p !== null).sort((a, b) => a.p - b.p);
    if (ranked.length) insights.push(`Lowest class overall: ${ranked[0].cls}, at ${ranked[0].p}%.`);
  }
  insights.push(flagged.length
    ? `${flagged.length} student(s) have 3 or more absences or lates this term.`
    : "No students have 3 or more absences or lates this term.");
  const hol = weeks.reduce((s, w) => s + w.c.holiday, 0), brk = weeks.reduce((s, w) => s + w.c.break, 0);
  insights.push(`Public holiday sessions recorded: ${hol}. Mid-term break sessions recorded: ${brk}.`);

  return { students, weeks, flagged, insights, classCount, byClass };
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
  const T = k => res.weeks.reduce((s, w) => s + w.c[k], 0);
  const termPct = pct(T("present") + T("late"), T("present") + T("late") + T("absent"));

  const studentRows = res.students.map(s => `
    <tr>
      <td style="text-align:left">${esc(s.name)}</td>
      <td>${esc(s.cls)}</td>
      <td>${s.opened}</td>
      <td>${s.present}</td>
      <td>${s.punctual}</td>
      <td>${s.absent}</td>
      <td><b>${shown(s.pct)}</b></td>
    </tr>`).join("");

  const weekRows = res.weeks.map(w => {
    const p = pct(w.c.present + w.c.late, w.c.present + w.c.late + w.c.absent);
    return `<tr>
      <td style="text-align:left">${esc(weekLabel(w.week))}</td>
      <td>${w.c.marked}</td><td>${w.c.present}</td><td>${w.c.late}</td><td>${w.c.absent}</td>
      <td>${w.c.excused}</td><td>${w.c.holiday}</td><td>${w.c.break}</td>
      <td><b>${shown(p)}</b></td>
      <td>${view.classId ? (w.submitted ? "Yes" : "No") : `${w.submitted}/${res.classCount}`}</td>
    </tr>`;
  }).join("");

  const classTable = !view.classId ? `
    <div class="card"><h2>Totals by class</h2>
      <div class="tablewrap"><table>
        <thead><tr><th style="text-align:left">Class</th><th>Present</th><th>Late</th><th>Absent</th><th>Excused</th><th>Attendance %</th></tr></thead>
        <tbody>${[...res.byClass.entries()].sort((a, b) => LEVELS.indexOf(a[0]) - LEVELS.indexOf(b[0])).map(([cls, c]) => `
          <tr><td style="text-align:left">${esc(cls)}</td><td>${c.present}</td><td>${c.late}</td><td>${c.absent}</td><td>${c.excused}</td>
          <td>${shown(pct(c.present + c.late, c.present + c.late + c.absent))}</td></tr>`).join("") || `<tr><td colspan="6" class="muted">No attendance yet.</td></tr>`}</tbody>
      </table></div>
    </div>` : "";

  main.innerHTML = `
    <div class="card">
      <h2>Analytics and totals</h2>
      <div class="row">
        <label>Term<select id="anTerm">${TERMS.map((t, i) => `<option value="${i + 1}" ${i + 1 === view.term ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label>Academic session<input id="anSess" value="${esc(view.session)}" maxlength="9"></label>
        <label>Class<select id="anClass"><option value="">All classes</option>${classes.map(c => `<option ${c === view.classId ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
      </div>
      <p class="muted" style="margin:0">Term Attendance % = present (including late) ÷ (present + absent) × 100. Holidays, mid-term breaks and excused marks are not counted.</p>
    </div>

    <div class="card">
      <h2>Student summary for the term</h2>
      <div class="tablewrap"><table>
        <thead><tr>
          <th style="text-align:left">Student</th><th>Class</th>
          <th>No. of times school opened</th><th>No. of times present</th>
          <th>No. of times punctual</th><th>No. of times absent</th><th>Term Attendance %</th>
        </tr></thead>
        <tbody>${studentRows || `<tr><td colspan="7" class="muted">No students yet.</td></tr>`}</tbody>
        ${res.students.length ? `<tfoot><tr><th style="text-align:left">Total</th><th></th><th></th><th>${T("present") + T("late")}</th><th>${T("present")}</th><th>${T("absent")}</th><th><b>${shown(termPct)}</b></th></tr></tfoot>` : ""}
      </table></div>
    </div>

    <div class="card">
      <h2>Weekly totals ${view.classId ? "· " + esc(view.classId) : "· all classes"}</h2>
      <div class="tablewrap"><table>
        <thead><tr><th style="text-align:left">Week</th><th>Marked</th><th>P</th><th>L</th><th>A</th><th>E</th><th>Holiday (x)</th><th>Break (~)</th><th>Attendance %</th><th>Afternoon submitted</th></tr></thead>
        <tbody>${weekRows}</tbody>
      </table></div>
    </div>

    ${classTable}

    <div class="card"><h2>Students who need attention</h2>
      ${res.flagged.map(s => `
        <div class="row" style="margin:0;padding:6px 0">
          <span>${esc(s.name)} <span class="tag">${esc(s.cls)}</span></span>
          <span class="flag">${s.absent} absent · ${s.present - s.punctual} late</span>
        </div>`).join("") || `<p class="muted">No students are flagged.</p>`}
    </div>

    <div class="card"><h2>Insights</h2>
      ${res.insights.map(t => `<p style="margin:6px 0">${esc(t)}</p>`).join("")}
    </div>`;

  $("anTerm").onchange = e => { view.term = +e.target.value; renderAnalytics(); };
  $("anSess").onchange = e => {
    const v = e.target.value.trim();
    if (!/^\d{4}\/\d{4}$/.test(v)) { toast("Use the format 2026/2027."); return; }
    view.session = v;
    renderAnalytics();
  };
  $("anClass").onchange = e => { view.classId = e.target.value; renderAnalytics(); };
}
