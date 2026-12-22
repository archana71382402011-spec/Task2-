
const CONTACT_EMAIL = "yourmail@example.com";

const STORAGE_KEY = "sms_students";
const COUNTER_KEY = "sms_last_id";
const OPTIONS = {
  department: ["Computer Science and Engineering", "Information Technology", "Artificial Intelligence and Data Science",
    "Electronics and Communication Engineering", "Electrical and Electronics Engineering", "Mechanical Engineering", "Civil Engineering"],
  year: ["First Year", "Second Year", "Third Year", "Fourth Year"]
};
const LABELS = {
  student_id: "Student ID", full_name: "Full Name", roll_number: "Roll Number", date_of_birth: "Date of Birth",
  gender: "Gender", email: "Email Address", phone: "Phone Number", department: "Department",
  academic_year: "Academic Year", semester: "Semester", attendance: "Attendance %", address: "Address", status: "Status"
};
const FIELDS = Object.keys(LABELS);
const $ = (id) => document.getElementById(id);
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const sameText = (a, b) => a.toLowerCase() === b.toLowerCase();

function notify(message, type = "success") {
  const box = document.createElement("div");
  box.className = `alert alert-${type} alert-dismissible shadow`;
  box.setAttribute("role", "alert");
  box.textContent = message;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "btn-close";
  close.dataset.bsDismiss = "alert";
  close.ariaLabel = "Close";
  box.append(close);
  $("alerts").append(box);
  setTimeout(() => box.remove(), 6000);
}


function validate(s) {
  const errors = {};
  FIELDS.forEach((f) => {
    if (String(s[f] ?? "").trim() === "") errors[f] = `${LABELS[f]} is required.`;
  });
  const check = (field, ok, message) => { if (!errors[field] && !ok) errors[field] = message; };
  const year = OPTIONS.year.indexOf(s.academic_year) + 1;
  const dob = new Date(s.date_of_birth);
  check("student_id", /^STU\d{3,}$/.test(s.student_id), "Use the format STU001.");
  check("date_of_birth", /^\d{4}-\d{2}-\d{2}$/.test(s.date_of_birth) && dob.getFullYear() > 1900 && dob < new Date(), "Enter a valid past date.");
  check("gender", ["Female", "Male", "Other"].includes(s.gender), "Choose a gender.");
  check("email", isEmail(s.email), "Enter a valid email address.");
  check("phone", /^\+?[\d\s-]+$/.test(s.phone) && /^\d{10,15}$/.test(String(s.phone).replace(/\D/g, "")), "Enter 10 to 15 digits.");
  check("department", OPTIONS.department.includes(s.department), "Choose a listed department.");
  check("academic_year", year > 0, "Choose a listed year.");
  check("semester", [year * 2 - 1, year * 2].includes(Number(s.semester)), `${s.academic_year} has semester ${year * 2 - 1} or ${year * 2}.`);
  check("attendance", Number(s.attendance) >= 0 && Number(s.attendance) <= 100, "Enter a value from 0 to 100.");
  check("status", ["Active", "Inactive"].includes(s.status), "Choose Active or Inactive.");
  return errors;
}


function clean(raw) {
  const s = {};
  FIELDS.forEach((f) => { s[f] = String(raw[f] ?? "").trim(); });
  if (s.semester) s.semester = Number(s.semester);
  if (s.attendance) s.attendance = Number(s.attendance);
  return s;
}


function parseStudents(text) {
  const data = JSON.parse(text);
  if (!data || !Array.isArray(data.students)) throw new Error('Expected { "students": [] }.');
  return data.students.map((raw, i) => {
    const s = clean(raw || {});
    const problem = Object.values(validate(s))[0];
    if (problem) throw new Error(`Record ${i + 1}: ${problem}`);
    return s;
  });
}

function initStudentPage() {
  const form = $("studentForm");
  const viewModal = new bootstrap.Modal($("viewModal"));
  const deleteModal = new bootstrap.Modal($("deleteModal"));
  let students = [];
  let editingId = null;
  let deletingId = null;
  let fileHandle = null;
  let writeQueue = Promise.resolve();
  let storageBroken = false;

  document.querySelectorAll("[data-options]").forEach((select) => {
    OPTIONS[select.dataset.options].forEach((text) => select.add(new Option(text, text)));
  });

  function load() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      students = saved ? parseStudents(JSON.stringify({ students: JSON.parse(saved) })) : [];
      storageBroken = false;
    } catch (error) {
      storageBroken = true; 
      notify("Saved records could not be read. Saving is disabled. " + error.message, "danger");
    }
  }

  const highestId = (list) => list.reduce((max, s) => Math.max(max, Number(s.student_id.slice(3))), 0);

  function nextId() {
    let last = 0;
    try { last = Number(localStorage.getItem(COUNTER_KEY)) || 0; } catch { /* storage unavailable */ }
    return "STU" + String(Math.max(last, highestId(students)) + 1).padStart(3, "0");
  }

  function commit(list) {
    if (storageBroken) { notify("Saving is disabled because storage could not be read.", "danger"); return false; }
    try {
      const last = Math.max(Number(nextId().slice(3)) - 1, highestId(list));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
      localStorage.setItem(COUNTER_KEY, last);
    } catch {
      notify("Could not save. Browser storage is full or blocked.", "danger");
      return false;
    }
    students = list;
    render();
    syncFile();
    return true;
  }

  const toJson = () => JSON.stringify({ students }, null, 2);

  function setSync(active) {
    $("syncStatus").textContent = active ? `File sync: active (${fileHandle.name})` : "File sync: inactive";
    $("syncStatus").className = "badge " + (active ? "text-bg-success" : "text-bg-secondary");
  }

  
  function syncFile() {
    if (!fileHandle) return;
    const handle = fileHandle;
    const content = toJson();
    writeQueue = writeQueue.then(async () => {
      const writable = await handle.createWritable();
      await writable.write(content);
      await writable.close();
    }).catch(() => {
      fileHandle = null;
      setSync(false);
      notify("File sync stopped. Records are still saved in this browser; use Download JSON.", "warning");
    });
  }

  
  function merge(incoming) {
    const list = [...students];
    let added = 0, conflicts = 0;
    incoming.forEach((s) => {
      const match = list.find((x) => x.student_id === s.student_id || sameText(x.roll_number, s.roll_number));
      if (!match) { list.push(s); added++; }
      else if (JSON.stringify(match) !== JSON.stringify(s)) conflicts++;
    });
    return { list, added, conflicts };
  }

  function cell(row, content) {
    const td = row.insertCell();
    td.append(content);
    return td;
  }

  function render() {
    const average = students.reduce((sum, s) => sum + s.attendance, 0) / (students.length || 1);
    $("statTotal").textContent = students.length;
    $("statActive").textContent = students.filter((s) => s.status === "Active").length;
    $("statDept").textContent = new Set(students.map((s) => s.department)).size;
    $("statAttendance").textContent = average.toFixed(1) + "%";

    const query = $("search").value.trim().toLowerCase();
    const list = students.filter((s) =>
      [s.full_name, s.student_id, s.roll_number, s.department, s.email].some((v) => v.toLowerCase().includes(query)) &&
      (!$("fDept").value || s.department === $("fDept").value) &&
      (!$("fYear").value || s.academic_year === $("fYear").value) &&
      (!$("fStatus").value || s.status === $("fStatus").value)
    );
    if ($("sort").value === "name") list.sort((a, b) => a.full_name.localeCompare(b.full_name));
    else if ($("sort").value === "attendance") list.sort((a, b) => b.attendance - a.attendance);
    else list.reverse(); 

    $("rows").replaceChildren();
    list.forEach((s, i) => {
      const row = $("rows").insertRow();
      [i + 1, s.student_id, s.full_name, s.roll_number, s.department, s.academic_year, s.email, s.phone, s.attendance + "%"]
        .forEach((value) => cell(row, String(value)));
      const badge = document.createElement("span");
      badge.className = "badge " + (s.status === "Active" ? "text-bg-success" : "text-bg-secondary");
      badge.textContent = s.status;
      cell(row, badge);
      const actions = cell(row, "");
      [["View", "primary"], ["Edit", "warning"], ["Delete", "danger"]].forEach(([name, color]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `btn btn-sm btn-outline-${color} me-1`;
        button.textContent = name;
        button.dataset.action = name;
        button.dataset.id = s.student_id;
        actions.append(button);
      });
    });
    $("empty").textContent = !students.length ? "No student records available. Register a student to get started."
      : list.length ? "" : "No students match your search or filters.";
  }

  function showErrors(errors) {
    form.querySelectorAll(".is-invalid").forEach((el) => el.classList.remove("is-invalid"));
    form.querySelectorAll(".invalid-feedback").forEach((el) => el.remove());
    Object.entries(errors).forEach(([field, message]) => {
      const feedback = document.createElement("div");
      feedback.className = "invalid-feedback";
      feedback.textContent = message;
      $(field).classList.add("is-invalid");
      $(field).after(feedback);
    });
  }

  function resetForm() {
    editingId = null;
    form.reset();
    showErrors({});
    $("student_id").value = nextId();
    $("saveBtn").textContent = "Save Student";
    $("formTitle").textContent = "Student Registration";
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const student = clean(Object.fromEntries(FIELDS.map((f) => [f, $(f).value])));
    student.student_id = editingId || nextId(); // the original ID is preserved on edit
    const errors = validate(student);
    if (students.some((s) => s.student_id !== editingId && sameText(s.roll_number, student.roll_number))) {
      errors.roll_number = "This roll number is already registered.";
    }
    showErrors(errors);
    if (Object.keys(errors).length) return notify("Please correct the highlighted fields.", "danger");
    const updating = Boolean(editingId);
    const list = updating ? students.map((s) => (s.student_id === editingId ? student : s)) : [...students, student];
    if (!commit(list)) return;
    resetForm();
    notify(updating ? "Student updated." : "Student saved.");
  });

  
  form.querySelector('[type="reset"]').addEventListener("click", (event) => {
    event.preventDefault();
    resetForm();
  });

  $("rows").addEventListener("click", (event) => {
    const { action, id } = event.target.dataset;
    const student = students.find((s) => s.student_id === id);
    if (!student) return;
    if (action === "View") {
      $("details").replaceChildren();
      FIELDS.forEach((f) => {
        const term = document.createElement("dt");
        const value = document.createElement("dd");
        term.className = "col-sm-5";
        value.className = "col-sm-7";
        term.textContent = LABELS[f];
        value.textContent = student[f];
        $("details").append(term, value);
      });
      viewModal.show();
    } else if (action === "Edit") {
      resetForm();
      editingId = id;
      FIELDS.forEach((f) => { $(f).value = student[f]; });
      $("saveBtn").textContent = "Update Student";
      $("formTitle").textContent = "Edit Student";
      $("register").scrollIntoView();
    } else {
      deletingId = id;
      $("deleteText").textContent = `Delete ${student.full_name} (${id})? This cannot be undone.`;
      deleteModal.show();
    }
  });

  $("confirmDelete").addEventListener("click", () => {
    const removed = commit(students.filter((s) => s.student_id !== deletingId));
    deleteModal.hide();
    if (!removed) return;
    if (editingId === deletingId) resetForm();
    notify("Student deleted.");
  });

  ["search", "fDept", "fYear", "fStatus", "sort"].forEach((id) => $(id).addEventListener("input", render));

  $("exportBtn").addEventListener("click", () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([toJson()], { type: "application/json" }));
    link.download = "students.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });

  $("importBtn").addEventListener("click", () => $("importFile").click());
  $("importFile").addEventListener("change", async () => {
    const file = $("importFile").files[0];
    if (!file) return;
    try {
      const incoming = parseStudents(await file.text());
      const { list, added, conflicts } = merge(incoming);
      const skipped = incoming.length - added;
      if (commit(list)) {
        if (!editingId) $("student_id").value = nextId();
        notify(`Imported ${added}. Skipped ${skipped} duplicate ID or roll number (${conflicts} with different details).`, skipped ? "warning" : "success");
      }
    } catch (error) {
      notify("Import failed. " + error.message, "danger");
    }
    $("importFile").value = "";
  });

  $("syncBtn").addEventListener("click", async () => {
    if (!window.showOpenFilePicker) {
      return notify("This browser does not support direct file sync. Use Download JSON.", "warning");
    }
    try {
      const [handle] = await window.showOpenFilePicker({ types: [{ description: "JSON", accept: { "application/json": [".json"] } }] });
      if ((await handle.requestPermission({ mode: "readwrite" })) !== "granted") {
        return notify("Write permission was not granted.", "warning");
      }
      const text = await (await handle.getFile()).text();
      const { list, conflicts } = merge(text.trim() ? parseStudents(text) : []);
      
      if (conflicts) return notify(`Not connected: ${conflicts} record(s) in the file conflict with browser records.`, "danger");
      fileHandle = handle;
      if (!commit(list)) { fileHandle = null; return; }
      await writeQueue;
      if (!fileHandle) return;
      setSync(true);
      if (!editingId) $("student_id").value = nextId();
      notify("JSON file connected.");
    } catch (error) {
      if (error.name !== "AbortError") notify("Could not connect the file. " + error.message, "danger");
    }
  });

  
  window.addEventListener("storage", () => { load(); render(); });

  load();
  render();
  resetForm();
}

function initContactPage() {
  const form = $("contactForm");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const [name, email, subject, message] = ["cName", "cEmail", "cSubject", "cMessage"].map((id) => {
      const input = $(id);
      const value = input.value.trim();
      input.classList.toggle("is-invalid", !value || (id === "cEmail" && !isEmail(value)));
      return value;
    });
    if (form.querySelector(".is-invalid")) return notify("Fill in all fields with a valid email address.", "danger");
    const body = `Name: ${name}\nEmail: ${email}\n\n${message}`;
    window.location.href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    notify("Opening your email app. Review the message and press Send there.", "info");
  });
}

document.querySelectorAll("[data-email]").forEach((link) => {
  link.href = `mailto:${CONTACT_EMAIL}`;
  if ("show" in link.dataset) link.textContent = CONTACT_EMAIL;
});
document.querySelectorAll("[data-year]").forEach((el) => { el.textContent = new Date().getFullYear(); });
if ($("studentForm")) initStudentPage();
if ($("contactForm")) initContactPage();
