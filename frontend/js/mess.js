/**
 * HostelOS - Mess Management Controller
 * PostgreSQL API backed Menu Management & Attendance Tracker (Admin) + Read-Only Schedule & Own Attendance (Student)
 */

let currentUser = null;
let allMenus = [];
let activeStudents = [];
let activeMenuDay = 'Monday';
let selectedAttendanceDate = new Date().toISOString().split('T')[0];
let selectedAttendanceMeal = 'Breakfast';
let activeAttendanceMap = {};

document.addEventListener('DOMContentLoaded', async () => {
  currentUser = await HostelAPI.requireAuth();
  if (!currentUser) return;

  applyRolePermissions();
  setupSubTabs();
  setupMenuEventListeners();
  setupAttendanceEventListeners();

  await loadWeeklyMenus();
  if (currentUser.role === 'Admin') {
    await loadAttendanceSheet();
  } else {
    await loadStudentAttendanceHistory();
  }
});

function applyRolePermissions() {
  if (currentUser.role !== 'Admin') {
    const addMenuBtn = document.getElementById('addMenuItemBtn');
    if (addMenuBtn) addMenuBtn.style.display = 'none';

    const tabAttendanceBtn = document.getElementById('tabAttendanceBtn');
    if (tabAttendanceBtn) tabAttendanceBtn.textContent = 'My Meal Attendance';

    ['markAllPresentBtn', 'markAllAbsentBtn', 'saveAttendanceBtn', 'exportAttendanceCSV'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });

    const searchEl = document.getElementById('attendanceSearchInput');
    if (searchEl) searchEl.closest('.filter-search').style.display = 'none';

    const dateInput = document.getElementById('attendanceDateInput');
    if (dateInput) dateInput.value = '';
    selectedAttendanceDate = '';

    const mealSelect = document.getElementById('attendanceMealSelect');
    if (mealSelect) {
      const allOpt = document.createElement('option');
      allOpt.value = 'all';
      allOpt.textContent = 'All Meals';
      mealSelect.insertBefore(allOpt, mealSelect.firstChild);
      mealSelect.value = 'all';
    }
    selectedAttendanceMeal = 'all';

    const attHeaderRow = document.querySelector('#attendanceManagementSection thead tr');
    if (attHeaderRow) {
      attHeaderRow.innerHTML = `
        <th style="width: 50px;">#</th>
        <th>Student Name & Roll No</th>
        <th>Date</th>
        <th>Meal Slot</th>
        <th>Status</th>
      `;
    }
  }
}

function setupSubTabs() {
  const tabMenuBtn = document.getElementById('tabMenuBtn');
  const tabAttendanceBtn = document.getElementById('tabAttendanceBtn');
  const menuSection = document.getElementById('menuManagementSection');
  const attendanceSection = document.getElementById('attendanceManagementSection');

  if (tabMenuBtn && tabAttendanceBtn) {
    tabMenuBtn.addEventListener('click', () => {
      tabMenuBtn.classList.add('active');
      tabAttendanceBtn.classList.remove('active');
      if (menuSection) menuSection.style.display = 'block';
      if (attendanceSection) attendanceSection.style.display = 'none';
      renderWeeklyMenu();
    });

    tabAttendanceBtn.addEventListener('click', () => {
      tabAttendanceBtn.classList.add('active');
      tabMenuBtn.classList.remove('active');
      if (menuSection) menuSection.style.display = 'none';
      if (attendanceSection) attendanceSection.style.display = 'block';
      if (currentUser.role === 'Admin') loadAttendanceSheet();
      else loadStudentAttendanceHistory();
    });
  }
}

function setupMenuEventListeners() {
  const dayPills = document.querySelectorAll('.day-pill-btn');
  dayPills.forEach((btn) => {
    btn.addEventListener('click', () => {
      dayPills.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeMenuDay = btn.getAttribute('data-day');
      renderWeeklyMenu();
    });
  });

  const addBtn = document.getElementById('addMenuItemBtn');
  if (addBtn) {
    addBtn.addEventListener('click', () => openMenuItemModal());
  }

  const form = document.getElementById('menuItemForm');
  if (form) {
    form.addEventListener('submit', handleMenuItemSubmit);
  }
}

async function loadWeeklyMenus() {
  const container = document.getElementById('menuCardsGrid');
  if (container) HostelUI.showLoading(container, 'Loading weekly mess menu...');

  try {
    const res = await HostelAPI.request('/api/mess/menus');
    allMenus = res.data || [];
    renderWeeklyMenu();
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
  }
}

function renderWeeklyMenu() {
  const container = document.getElementById('menuCardsGrid');
  if (!container) return;

  const isAdmin = currentUser && currentUser.role === 'Admin';
  const dayMenu = allMenus.filter((m) => m.day.toLowerCase() === activeMenuDay.toLowerCase());
  const meals = ['Breakfast', 'Lunch', 'Snacks', 'Dinner'];

  container.innerHTML = meals.map((mealType) => {
    const item = dayMenu.find((m) => m.mealType.toLowerCase() === mealType.toLowerCase());
    return `
      <div class="menu-card">
        <div class="menu-card-title">
          <span>${mealType}</span>
          ${item && item.specialTag ? `<span class="badge badge-info">${HostelUtils.escapeHTML(item.specialTag)}</span>` : ''}
        </div>
        <div style="min-height: 80px; margin-bottom: 16px;">
          ${item
            ? `<p style="font-size: 14px; color: var(--text-main); line-height: 1.6;">${HostelUtils.escapeHTML(item.items)}</p>`
            : `<p class="text-muted" style="font-style: italic; font-size: 13px;">No menu planned yet for ${mealType}.</p>`}
        </div>
        ${isAdmin ? `
          <div style="display: flex; justify-content: flex-end; gap: 8px; border-top: 1px solid var(--border-color); padding-top: 10px;">
            ${item ? `
              <button class="btn btn-secondary btn-sm" onclick="openMenuItemModal(${item.id})">Edit</button>
              <button class="btn btn-outline-danger btn-sm" onclick="confirmDeleteMenuItem(${item.id})">Delete</button>
            ` : `
              <button class="btn btn-primary btn-sm" onclick="openMenuItemModalFor('${activeMenuDay}', '${mealType}')">+ Add Menu</button>
            `}
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

function openMenuItemModal(itemId = null) {
  const modal = document.getElementById('menuItemModal');
  const form = document.getElementById('menuItemForm');
  const title = document.getElementById('menuItemModalTitle');
  if (!modal || !form) return;

  form.reset();
  document.getElementById('menuItemId').value = '';

  if (itemId) {
    const item = allMenus.find((m) => Number(m.id) === Number(itemId));
    if (!item) return;
    if (title) title.textContent = `Edit ${item.day} ${item.mealType}`;
    document.getElementById('menuItemId').value = item.id;
    document.getElementById('menuDaySelect').value = item.day;
    document.getElementById('menuMealTypeSelect').value = item.mealType;
    document.getElementById('menuItemsInput').value = item.items;
    document.getElementById('menuTagInput').value = item.specialTag || '';
  } else {
    if (title) title.textContent = 'Add Menu Item';
    document.getElementById('menuDaySelect').value = activeMenuDay;
  }

  HostelUI.openModal('menuItemModal');
}
window.openMenuItemModal = openMenuItemModal;

window.openMenuItemModalFor = function (day, mealType) {
  openMenuItemModal();
  document.getElementById('menuDaySelect').value = day;
  document.getElementById('menuMealTypeSelect').value = mealType;
};

async function handleMenuItemSubmit(e) {
  e.preventDefault();
  const id = document.getElementById('menuItemId').value || undefined;
  const menuData = {
    day: document.getElementById('menuDaySelect').value,
    mealType: document.getElementById('menuMealTypeSelect').value,
    items: document.getElementById('menuItemsInput').value.trim(),
    specialTag: document.getElementById('menuTagInput').value.trim()
  };

  if (!menuData.items) {
    HostelUI.showToast('Validation Error', 'Please enter menu items.', 'warning');
    return;
  }

  try {
    if (id) {
      await HostelAPI.request(`/api/mess/menus/${id}`, { method: 'PUT', body: menuData });
    } else {
      await HostelAPI.request('/api/mess/menus', { method: 'POST', body: menuData });
    }
    HostelUI.closeModal('menuItemModal');
    HostelUI.showToast('Success', `${menuData.day} ${menuData.mealType} updated!`, 'success');
    await loadWeeklyMenus();
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
  }
}

window.confirmDeleteMenuItem = function (id) {
  HostelUI.showConfirm({
    title: 'Delete Menu Item',
    message: 'Are you sure you want to remove this meal from the schedule?',
    confirmText: 'Delete',
    confirmVariant: 'btn-danger',
    onConfirm: async () => {
      try {
        await HostelAPI.request(`/api/mess/menus/${id}`, { method: 'DELETE' });
        HostelUI.showToast('Deleted', 'Menu item removed.', 'info');
        await loadWeeklyMenus();
      } catch (err) {
        HostelUI.showToast('Error', err.message, 'error');
      }
    }
  });
};

function setupAttendanceEventListeners() {
  const dateInput = document.getElementById('attendanceDateInput');
  const mealSelect = document.getElementById('attendanceMealSelect');
  const searchInput = document.getElementById('attendanceSearchInput');
  const saveBtn = document.getElementById('saveAttendanceBtn');
  const markAllPresentBtn = document.getElementById('markAllPresentBtn');
  const markAllAbsentBtn = document.getElementById('markAllAbsentBtn');
  const exportBtn = document.getElementById('exportAttendanceCSV');

  if (dateInput) {
    dateInput.value = selectedAttendanceDate;
    dateInput.addEventListener('change', (e) => {
      selectedAttendanceDate = e.target.value;
      if (currentUser.role === 'Admin') loadAttendanceSheet();
      else loadStudentAttendanceHistory();
    });
  }

  if (mealSelect) {
    mealSelect.value = selectedAttendanceMeal;
    mealSelect.addEventListener('change', (e) => {
      selectedAttendanceMeal = e.target.value;
      if (currentUser.role === 'Admin') loadAttendanceSheet();
      else loadStudentAttendanceHistory();
    });
  }

  if (searchInput) {
    searchInput.addEventListener('input', HostelUtils.debounce(() => {
      if (currentUser.role === 'Admin') renderAttendanceTable();
    }, 200));
  }

  if (markAllPresentBtn) {
    markAllPresentBtn.addEventListener('click', () => {
      activeStudents.forEach((s) => { activeAttendanceMap[s.id] = 'Present'; });
      renderAttendanceTable();
    });
  }

  if (markAllAbsentBtn) {
    markAllAbsentBtn.addEventListener('click', () => {
      activeStudents.forEach((s) => { activeAttendanceMap[s.id] = 'Absent'; });
      renderAttendanceTable();
    });
  }

  if (saveBtn) saveBtn.addEventListener('click', saveAttendance);
  if (exportBtn) exportBtn.addEventListener('click', exportAttendanceToCSV);
}

async function loadAttendanceSheet() {
  const tbody = document.getElementById('attendanceTableBody');
  if (tbody) HostelUI.showLoading(tbody, 'Loading attendance sheet...');

  try {
    const [stuRes, attRes] = await Promise.all([
      HostelAPI.request('/api/students?status=Active'),
      HostelAPI.request(`/api/mess/attendance${HostelAPI.buildQuery({ date: selectedAttendanceDate, mealType: selectedAttendanceMeal })}`)
    ]);

    activeStudents = stuRes.data || [];
    const existingRecords = attRes.data || [];

    activeAttendanceMap = {};
    activeStudents.forEach((s) => {
      const found = existingRecords.find((r) => Number(r.studentId) === Number(s.id));
      activeAttendanceMap[s.id] = found ? found.status : 'Present';
    });

    renderAttendanceTable();
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
  }
}

async function loadStudentAttendanceHistory() {
  const tbody = document.getElementById('attendanceTableBody');
  if (tbody) HostelUI.showLoading(tbody, 'Loading your attendance records...');

  try {
    const qs = HostelAPI.buildQuery({
      date: selectedAttendanceDate || undefined,
      mealType: selectedAttendanceMeal !== 'all' ? selectedAttendanceMeal : undefined
    });
    const res = await HostelAPI.request(`/api/mess/attendance/me${qs}`);
    const records = res.data || [];
    const present = records.filter((r) => r.status === 'Present').length;
    const absent = records.filter((r) => r.status === 'Absent').length;
    const rate = records.length > 0 ? Math.round((present / records.length) * 100) : 0;

    safeSetText('attendanceStatsTotal', records.length);
    safeSetText('attendanceStatsPresent', present);
    safeSetText('attendanceStatsAbsent', absent);
    safeSetText('attendanceStatsRate', `${rate}%`);

    if (!tbody) return;
    if (records.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-4">No meal attendance records found.</td></tr>';
      return;
    }

    tbody.innerHTML = records.map((r, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td>
          <div class="font-semibold">${HostelUtils.escapeHTML(r.studentName)}</div>
          <div class="text-muted" style="font-size: 11px;">${HostelUtils.escapeHTML(r.studentRoll)}</div>
        </td>
        <td>${HostelUtils.formatDate(r.date)}</td>
        <td>${HostelUtils.escapeHTML(r.mealType)}</td>
        <td><span class="badge ${r.status === 'Present' ? 'badge-success' : 'badge-danger'}">${HostelUtils.escapeHTML(r.status)}</span></td>
      </tr>
    `).join('');
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
  }
}

function renderAttendanceTable() {
  const tbody = document.getElementById('attendanceTableBody');
  const search = (document.getElementById('attendanceSearchInput')?.value || '').trim().toLowerCase();

  const filtered = activeStudents.filter((s) => {
    return !search ||
      s.name.toLowerCase().includes(search) ||
      s.rollNo.toLowerCase().includes(search) ||
      String(s.roomNumber || '').toLowerCase().includes(search);
  });

  let presentCount = 0;
  let absentCount = 0;
  activeStudents.forEach((s) => {
    if (activeAttendanceMap[s.id] === 'Present') presentCount++;
    else absentCount++;
  });

  const total = activeStudents.length;
  const rate = total > 0 ? Math.round((presentCount / total) * 100) : 0;

  safeSetText('attendanceStatsTotal', total);
  safeSetText('attendanceStatsPresent', presentCount);
  safeSetText('attendanceStatsAbsent', absentCount);
  safeSetText('attendanceStatsRate', `${rate}%`);

  if (!tbody) return;
  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-4">No active students match search.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((s, idx) => {
    const status = activeAttendanceMap[s.id] || 'Present';
    const isPresent = status === 'Present';

    return `
      <tr>
        <td>${idx + 1}</td>
        <td>
          <div class="font-semibold">${HostelUtils.escapeHTML(s.name)}</div>
          <div class="text-muted" style="font-size: 11px;">${HostelUtils.escapeHTML(s.rollNo)}</div>
        </td>
        <td>Room ${HostelUtils.escapeHTML(s.roomNumber || '—')}</td>
        <td><span class="badge ${isPresent ? 'badge-success' : 'badge-danger'}">${status}</span></td>
        <td>
          <div class="attendance-actions">
            <button type="button" class="attendance-btn-toggle present ${isPresent ? 'active' : ''}" onclick="toggleStudentAttendance(${s.id}, 'Present')">Present</button>
            <button type="button" class="attendance-btn-toggle absent ${!isPresent ? 'active' : ''}" onclick="toggleStudentAttendance(${s.id}, 'Absent')">Absent</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

window.toggleStudentAttendance = function (studentId, newStatus) {
  activeAttendanceMap[studentId] = newStatus;
  renderAttendanceTable();
};

async function saveAttendance() {
  const saveBtn = document.getElementById('saveAttendanceBtn');
  if (saveBtn) saveBtn.disabled = true;

  try {
    await HostelAPI.request('/api/mess/attendance', {
      method: 'POST',
      body: {
        date: selectedAttendanceDate,
        mealType: selectedAttendanceMeal,
        attendanceMap: activeAttendanceMap
      }
    });
    HostelUI.showToast('Saved', `Attendance saved for ${selectedAttendanceMeal} on ${selectedAttendanceDate}.`, 'success');
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

function safeSetText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

async function exportAttendanceToCSV() {
  try {
    const res = await HostelAPI.request('/api/mess/attendance');
    HostelUtils.exportToCSV('mess_attendance_export.csv', res.data || [], {
      date: 'Date',
      mealType: 'Meal Type',
      studentRoll: 'Student Roll No',
      studentName: 'Student Name',
      status: 'Attendance Status'
    });
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
  }
}
