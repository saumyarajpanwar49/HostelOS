/**
 * HostelOS - Student Management Controller
 * PostgreSQL API backed CRUD, Room Synchronization, Student Portal Account Management, Search, Filter, Sort, Pagination, CSV Export
 */

let currentStudents = [];
let currentRooms = [];
let filteredStudents = [];
let currentPage = 1;
let pageSize = 10;
let currentSort = { column: 'name', asc: true };

document.addEventListener('DOMContentLoaded', async () => {
  const user = await HostelAPI.requireAuth({ adminOnly: true });
  if (!user) return;
  setupEventListeners();
  await Promise.all([loadStudents(), loadRoomsDropdown()]);
});

async function loadStudents() {
  const tbody = document.getElementById('studentsTableBody');
  if (tbody) HostelUI.showLoading(tbody, 'Loading students from PostgreSQL...');

  try {
    const res = await HostelAPI.request('/api/students');
    currentStudents = res.data || [];
    applyFiltersAndRender();
  } catch (err) {
    HostelUI.showToast('Load Failed', err.message, 'error');
    if (tbody) tbody.innerHTML = '';
  }
}

async function loadRoomsDropdown(selectedRoomId = null) {
  try {
    const res = await HostelAPI.request('/api/rooms');
    currentRooms = res.data || [];
    populateRoomDropdown(selectedRoomId);
  } catch (err) {
    HostelUI.showToast('Error', 'Could not load rooms: ' + err.message, 'error');
  }
}

function setupEventListeners() {
  const searchInput = document.getElementById('studentSearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', HostelUtils.debounce(() => {
      currentPage = 1;
      applyFiltersAndRender();
    }, 250));
  }

  const statusFilter = document.getElementById('studentStatusFilter');
  if (statusFilter) {
    statusFilter.addEventListener('change', () => {
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const roomFilter = document.getElementById('studentRoomFilter');
  if (roomFilter) {
    roomFilter.addEventListener('change', () => {
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const genderFilter = document.getElementById('studentGenderFilter');
  if (genderFilter) {
    genderFilter.addEventListener('change', () => {
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const clearBtn = document.getElementById('clearFiltersBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      if (statusFilter) statusFilter.value = 'all';
      if (roomFilter) roomFilter.value = 'all';
      if (genderFilter) genderFilter.value = 'all';
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const pageSizeSelect = document.getElementById('studentPageSize');
  if (pageSizeSelect) {
    pageSizeSelect.addEventListener('change', (e) => {
      pageSize = parseInt(e.target.value, 10) || 10;
      currentPage = 1;
      renderTable();
    });
  }

  const addBtn = document.getElementById('addStudentBtn');
  if (addBtn) {
    addBtn.addEventListener('click', () => openStudentFormModal());
  }

  const studentForm = document.getElementById('studentForm');
  if (studentForm) {
    studentForm.addEventListener('submit', handleStudentFormSubmit);
  }

  const accountForm = document.getElementById('studentAccountForm');
  if (accountForm) {
    accountForm.addEventListener('submit', handleStudentAccountSubmit);
  }

  const exportBtn = document.getElementById('exportStudentsCSV');
  if (exportBtn) {
    exportBtn.addEventListener('click', exportStudentsToCSV);
  }

  document.querySelectorAll('#studentsTable th[data-sort]').forEach((th) => {
    th.addEventListener('click', () => {
      const col = th.getAttribute('data-sort');
      if (currentSort.column === col) {
        currentSort.asc = !currentSort.asc;
      } else {
        currentSort.column = col;
        currentSort.asc = true;
      }
      applyFiltersAndRender();
    });
  });
}

function populateRoomDropdown(selectedRoomId = null) {
  const roomSelect = document.getElementById('studentRoomId');
  const roomFilter = document.getElementById('studentRoomFilter');

  if (roomSelect) {
    roomSelect.innerHTML = '<option value="">-- No Room Assigned --</option>';
    currentRooms.forEach((r) => {
      const availableBeds = r.capacity - r.occupied;
      const isFull = availableBeds <= 0 || r.status === 'Maintenance';
      const option = document.createElement('option');
      option.value = r.id;
      option.textContent = `Room ${r.roomNumber} (${r.type} - ${r.occupied}/${r.capacity} beds occupied, ${availableBeds} free)`;
      if (isFull && Number(r.id) !== Number(selectedRoomId)) {
        option.disabled = true;
        option.textContent += r.status === 'Maintenance' ? ' [MAINTENANCE]' : ' [FULL]';
      }
      if (Number(r.id) === Number(selectedRoomId)) option.selected = true;
      roomSelect.appendChild(option);
    });
  }

  if (roomFilter) {
    const currentVal = roomFilter.value;
    roomFilter.innerHTML = '<option value="all">All Rooms</option>';
    currentRooms.forEach((r) => {
      const opt = document.createElement('option');
      opt.value = r.roomNumber;
      opt.textContent = `Room ${r.roomNumber} (${r.type})`;
      if (currentVal === r.roomNumber) opt.selected = true;
      roomFilter.appendChild(opt);
    });
  }
}

function applyFiltersAndRender() {
  const searchTerm = (document.getElementById('studentSearchInput')?.value || '').trim().toLowerCase();
  const statusVal = document.getElementById('studentStatusFilter')?.value || 'all';
  const roomVal = document.getElementById('studentRoomFilter')?.value || 'all';
  const genderVal = document.getElementById('studentGenderFilter')?.value || 'all';

  filteredStudents = currentStudents.filter((s) => {
    const matchSearch = !searchTerm ||
      (s.name && s.name.toLowerCase().includes(searchTerm)) ||
      (s.rollNo && s.rollNo.toLowerCase().includes(searchTerm)) ||
      (s.email && s.email.toLowerCase().includes(searchTerm)) ||
      (s.phone && s.phone.includes(searchTerm)) ||
      (s.roomNumber && String(s.roomNumber).toLowerCase().includes(searchTerm));

    const matchStatus = statusVal === 'all' || s.status.toLowerCase() === statusVal.toLowerCase();
    const matchRoom = roomVal === 'all' || String(s.roomNumber) === String(roomVal);
    const matchGender = genderVal === 'all' || (s.gender && s.gender.toLowerCase() === genderVal.toLowerCase());

    return matchSearch && matchStatus && matchRoom && matchGender;
  });

  filteredStudents.sort((a, b) => {
    let valA = a[currentSort.column] || '';
    let valB = b[currentSort.column] || '';
    if (typeof valA === 'string') valA = valA.toLowerCase();
    if (typeof valB === 'string') valB = valB.toLowerCase();

    if (valA < valB) return currentSort.asc ? -1 : 1;
    if (valA > valB) return currentSort.asc ? 1 : -1;
    return 0;
  });

  renderTable();
}

function renderTable() {
  const tbody = document.getElementById('studentsTableBody');
  const emptyState = document.getElementById('studentsEmptyState');
  const paginationContainer = document.getElementById('studentsPagination');
  const paginationInfo = document.getElementById('studentsPaginationInfo');

  if (!tbody) return;

  const pagination = HostelUtils.paginate(filteredStudents, currentPage, pageSize);
  currentPage = pagination.page;

  if (pagination.totalItems === 0) {
    tbody.innerHTML = '';
    if (emptyState) emptyState.style.display = 'flex';
    if (paginationContainer) paginationContainer.style.display = 'none';
    return;
  }

  if (emptyState) emptyState.style.display = 'none';
  if (paginationContainer) paginationContainer.style.display = 'flex';

  tbody.innerHTML = pagination.items.map((s) => `
    <tr>
      <td>
        <div style="display: flex; align-items: center; gap: 12px;">
          <div class="user-avatar" style="width: 36px; height: 36px;">${HostelUtils.escapeHTML(s.avatar || 'ST')}</div>
          <div>
            <div class="font-semibold">${HostelUtils.escapeHTML(s.name)}</div>
            <div class="text-muted" style="font-size: 11px;">
              ${HostelUtils.escapeHTML(s.rollNo)}
              ${!s.portalEnabled
                ? '• <span style="color:var(--color-danger);">Portal Disabled</span>'
                : (s.isVerified
                  ? '• <span style="color:var(--color-success);">Portal Verified</span>'
                  : (s.hasLoginAccount ? '• <span style="color:var(--color-info);">Portal Active</span>' : '• <span>Pending Signup</span>'))}
            </div>
          </div>
        </div>
      </td>
      <td>
        <div>${HostelUtils.escapeHTML(s.course || '—')}</div>
        <div class="text-muted" style="font-size: 11px;">${HostelUtils.escapeHTML(s.year || '')}</div>
      </td>
      <td>
        ${s.roomNumber && s.roomNumber !== 'Unassigned'
          ? `<span class="badge badge-info font-semibold">Room ${HostelUtils.escapeHTML(s.roomNumber)}${s.bedLabel ? ` (${HostelUtils.escapeHTML(s.bedLabel)})` : ''}</span>`
          : `<span class="badge badge-neutral">Unassigned</span>`
        }
      </td>
      <td>
        <div>${HostelUtils.escapeHTML(s.phone || '—')}</div>
        <div class="text-muted" style="font-size: 11px;">${HostelUtils.escapeHTML(s.email || '')}</div>
      </td>
      <td>${HostelUtils.formatDate(s.admissionDate)}</td>
      <td>
        <span class="badge ${s.status === 'Active' ? 'badge-success' : 'badge-neutral'}">
          <span class="badge-dot"></span>${HostelUtils.escapeHTML(s.status)}
        </span>
      </td>
      <td class="text-right">
        <div style="display: inline-flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end;">
          <button class="btn btn-secondary btn-sm" onclick="viewStudentProfile(${s.id})" title="View Profile">View</button>
          <button class="btn btn-secondary btn-sm" onclick="openStudentFormModal(${s.id})" title="Edit Student">Edit</button>
          <button class="btn btn-secondary btn-sm" onclick="openStudentAccountModal(${s.id})" title="Manage Login Account">Account</button>
          <button class="btn btn-outline-danger btn-sm" onclick="confirmDeleteStudent(${s.id})" title="Delete Student">Delete</button>
        </div>
      </td>
    </tr>
  `).join('');

  if (paginationInfo) {
    paginationInfo.textContent = `Showing ${pagination.startIndex} to ${pagination.endIndex} of ${pagination.totalItems} students`;
  }

  renderPaginationControls(pagination);
}

function renderPaginationControls(pagination) {
  const container = document.getElementById('studentsPaginationControls');
  if (!container) return;

  let html = `
    <button class="pagination-btn" ${pagination.page === 1 ? 'disabled' : ''} onclick="goToPage(${pagination.page - 1})">&laquo;</button>
  `;

  for (let i = 1; i <= pagination.totalPages; i++) {
    if (i === 1 || i === pagination.totalPages || (i >= pagination.page - 1 && i <= pagination.page + 1)) {
      html += `<button class="pagination-btn ${i === pagination.page ? 'active' : ''}" onclick="goToPage(${i})">${i}</button>`;
    } else if (i === pagination.page - 2 || i === pagination.page + 2) {
      html += `<span style="padding: 0 4px; color: var(--text-subtle);">...</span>`;
    }
  }

  html += `
    <button class="pagination-btn" ${pagination.page === pagination.totalPages ? 'disabled' : ''} onclick="goToPage(${pagination.page + 1})">&raquo;</button>
  `;
  container.innerHTML = html;
}

window.goToPage = function (page) {
  currentPage = page;
  renderTable();
};

function openStudentFormModal(studentId = null) {
  const modal = document.getElementById('studentModal');
  const title = document.getElementById('studentModalTitle');
  const form = document.getElementById('studentForm');
  if (!modal || !form) return;

  form.reset();
  document.getElementById('studentId').value = '';
  clearFormErrors(form);

  if (studentId) {
    const student = currentStudents.find((s) => Number(s.id) === Number(studentId));
    if (!student) return;
    if (title) title.textContent = 'Edit Student Profile';
    document.getElementById('studentId').value = student.id;
    document.getElementById('studentRollNo').value = student.rollNo;
    document.getElementById('studentName').value = student.name;
    document.getElementById('studentEmail').value = student.email || '';
    document.getElementById('studentPhone').value = student.phone || '';
    document.getElementById('studentGender').value = student.gender || 'Male';
    document.getElementById('studentDob').value = student.dob || '';
    document.getElementById('studentBloodGroup').value = student.bloodGroup || '';
    document.getElementById('studentCourse').value = student.course || '';
    document.getElementById('studentYear').value = student.year || '1st Year';
    document.getElementById('studentAddress').value = student.address || '';
    document.getElementById('studentGuardianName').value = student.guardianName || '';
    document.getElementById('studentGuardianRelation').value = student.guardianRelation || 'Father';
    document.getElementById('studentGuardianPhone').value = student.guardianPhone || '';
    document.getElementById('studentAdmissionDate').value = student.admissionDate || '';
    document.getElementById('studentStatus').value = student.status || 'Active';
    populateRoomDropdown(student.roomId);
  } else {
    if (title) title.textContent = 'New Student Admission';
    document.getElementById('studentAdmissionDate').value = new Date().toISOString().split('T')[0];
    populateRoomDropdown();
  }

  HostelUI.openModal('studentModal');
}
window.openStudentFormModal = openStudentFormModal;

async function handleStudentFormSubmit(e) {
  e.preventDefault();
  const form = e.target;
  clearFormErrors(form);

  const studentId = document.getElementById('studentId').value || undefined;
  const studentData = {
    rollNo: document.getElementById('studentRollNo').value.trim(),
    name: document.getElementById('studentName').value.trim(),
    email: document.getElementById('studentEmail').value.trim(),
    phone: document.getElementById('studentPhone').value.trim(),
    gender: document.getElementById('studentGender').value,
    dob: document.getElementById('studentDob').value,
    bloodGroup: document.getElementById('studentBloodGroup').value,
    course: document.getElementById('studentCourse').value.trim(),
    year: document.getElementById('studentYear').value,
    address: document.getElementById('studentAddress').value.trim(),
    guardianName: document.getElementById('studentGuardianName').value.trim(),
    guardianRelation: document.getElementById('studentGuardianRelation').value,
    guardianPhone: document.getElementById('studentGuardianPhone').value.trim(),
    roomId: document.getElementById('studentRoomId').value ? parseInt(document.getElementById('studentRoomId').value, 10) : null,
    admissionDate: document.getElementById('studentAdmissionDate').value,
    status: document.getElementById('studentStatus').value
  };

  let hasError = false;
  if (!studentData.rollNo) {
    showFieldError('studentRollNo', 'Roll Number is required.');
    hasError = true;
  }
  if (!studentData.name) {
    showFieldError('studentName', 'Student Full Name is required.');
    hasError = true;
  }
  if (!studentData.admissionDate) {
    showFieldError('studentAdmissionDate', 'Admission Date is required.');
    hasError = true;
  }
  if (hasError) return;

  const submitBtn = document.getElementById('saveStudentBtn');
  if (submitBtn) submitBtn.disabled = true;

  try {
    if (studentId) {
      await HostelAPI.request(`/api/students/${studentId}`, { method: 'PUT', body: studentData });
    } else {
      await HostelAPI.request('/api/students', { method: 'POST', body: studentData });
    }
    HostelUI.closeModal('studentModal');
    HostelUI.showToast('Success', studentId ? 'Student record updated successfully.' : 'New student admitted successfully.', 'success');
    await Promise.all([loadStudents(), loadRoomsDropdown()]);
    HostelUI.updateNavBadges();
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

window.openStudentAccountModal = function (studentId) {
  const student = currentStudents.find((s) => Number(s.id) === Number(studentId));
  if (!student) return;

  document.getElementById('accountStudentId').value = student.id;
  document.getElementById('accountStudentName').textContent = `${student.name} (${student.rollNo})`;
  document.getElementById('accountEmailInput').value = student.email || '';
  document.getElementById('accountActiveSelect').value = student.portalEnabled ? 'true' : 'false';
  HostelUI.openModal('studentAccountModal');
};

async function handleStudentAccountSubmit(e) {
  e.preventDefault();
  const studentId = document.getElementById('accountStudentId').value;
  const email = document.getElementById('accountEmailInput').value.trim();
  const isActive = document.getElementById('accountActiveSelect').value === 'true';

  const body = { email, isActive };

  try {
    await HostelAPI.request(`/api/students/${studentId}/account`, {
      method: 'POST',
      body
    });
    HostelUI.closeModal('studentAccountModal');
    HostelUI.showToast('Portal Access Saved', `Student portal access ${isActive ? 'enabled' : 'disabled'}.`, 'success');
    await loadStudents();
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
  }
}

function showFieldError(fieldId, message) {
  const field = document.getElementById(fieldId);
  if (field) {
    field.classList.add('is-invalid');
    const feedback = field.parentElement.querySelector('.invalid-feedback');
    if (feedback) feedback.textContent = message;
  }
}

function clearFormErrors(form) {
  form.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'));
}

window.viewStudentProfile = async function (studentId) {
  const profileBody = document.getElementById('studentProfileModalBody');
  if (profileBody) HostelUI.showLoading(profileBody, 'Loading resident profile...');
  HostelUI.openModal('studentProfileModal');

  try {
    const res = await HostelAPI.request(`/api/students/${studentId}`);
    const student = res.data;
    const fees = student.fees || [];
    const complaints = student.complaints || [];
    const visitors = student.visitors || [];

    let totalFee = 0, paidFee = 0, balanceFee = 0;
    fees.forEach((f) => {
      totalFee += f.totalAmount;
      paidFee += f.paidAmount;
      balanceFee += f.balance;
    });

    if (profileBody) {
      profileBody.innerHTML = `
        <div style="display: flex; gap: 20px; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 16px; margin-bottom: 20px;">
          <div class="user-avatar" style="width: 64px; height: 64px; font-size: 24px;">${HostelUtils.escapeHTML(student.avatar || 'ST')}</div>
          <div>
            <h2 style="font-size: 20px; font-weight: 700; margin-bottom: 4px;">${HostelUtils.escapeHTML(student.name)}</h2>
            <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
              <span class="badge badge-info">${HostelUtils.escapeHTML(student.rollNo)}</span>
              <span class="badge ${student.status === 'Active' ? 'badge-success' : 'badge-neutral'}">${HostelUtils.escapeHTML(student.status)}</span>
              <span class="badge badge-neutral">${HostelUtils.escapeHTML(student.course || 'Student')} (${HostelUtils.escapeHTML(student.year || 'N/A')})</span>
            </div>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 20px;">
          <div class="card" style="padding: 16px;">
            <h4 style="font-size: 14px; font-weight: 700; margin-bottom: 12px; color: var(--color-primary);">Personal & Contact Info</h4>
            <p style="font-size: 13px; margin-bottom: 6px;"><strong>Email:</strong> ${HostelUtils.escapeHTML(student.email || '—')}</p>
            <p style="font-size: 13px; margin-bottom: 6px;"><strong>Phone:</strong> ${HostelUtils.escapeHTML(student.phone || '—')}</p>
            <p style="font-size: 13px; margin-bottom: 6px;"><strong>Gender / DOB:</strong> ${HostelUtils.escapeHTML(student.gender || '—')} / ${HostelUtils.formatDate(student.dob)}</p>
            <p style="font-size: 13px; margin-bottom: 6px;"><strong>Blood Group:</strong> ${HostelUtils.escapeHTML(student.bloodGroup || '—')}</p>
            <p style="font-size: 13px; margin-bottom: 0;"><strong>Address:</strong> ${HostelUtils.escapeHTML(student.address || '—')}</p>
          </div>

          <div class="card" style="padding: 16px;">
            <h4 style="font-size: 14px; font-weight: 700; margin-bottom: 12px; color: var(--color-primary);">Room & Guardian Details</h4>
            <p style="font-size: 13px; margin-bottom: 6px;">
              <strong>Room Assigned:</strong>
              ${student.roomId ? `Room ${HostelUtils.escapeHTML(student.roomNumber)} (${HostelUtils.escapeHTML(student.roomType || '')}, Floor ${student.roomFloor ?? '—'}, Block ${HostelUtils.escapeHTML(student.roomBlock || '')}, ${HostelUtils.escapeHTML(student.bedLabel || '')})` : 'None Assigned'}
            </p>
            <p style="font-size: 13px; margin-bottom: 6px;"><strong>Admission Date:</strong> ${HostelUtils.formatDate(student.admissionDate)}</p>
            <p style="font-size: 13px; margin-bottom: 6px;"><strong>Guardian:</strong> ${HostelUtils.escapeHTML(student.guardianName || '—')} (${HostelUtils.escapeHTML(student.guardianRelation || 'N/A')})</p>
            <p style="font-size: 13px; margin-bottom: 0;"><strong>Guardian Phone:</strong> ${HostelUtils.escapeHTML(student.guardianPhone || '—')}</p>
          </div>
        </div>

        <div class="card" style="padding: 16px; margin-bottom: 20px;">
          <h4 style="font-size: 14px; font-weight: 700; margin-bottom: 12px; color: var(--color-primary);">Fee Summary</h4>
          <div style="display: flex; gap: 20px;">
            <div><span class="text-muted" style="font-size: 12px;">Total Billed:</span> <strong style="display: block;">${HostelUtils.formatCurrency(totalFee)}</strong></div>
            <div><span class="text-muted" style="font-size: 12px;">Total Paid:</span> <strong class="text-success" style="display: block;">${HostelUtils.formatCurrency(paidFee)}</strong></div>
            <div><span class="text-muted" style="font-size: 12px;">Balance Due:</span> <strong class="${balanceFee > 0 ? 'text-danger' : 'text-success'}" style="display: block;">${HostelUtils.formatCurrency(balanceFee)}</strong></div>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px;">
          <div class="card" style="padding: 12px;">
            <h5 style="font-size: 13px; font-weight: 700; margin-bottom: 8px;">Complaints Logged (${complaints.length})</h5>
            ${complaints.length ? complaints.slice(0, 3).map((c) => `
              <div style="font-size: 12px; padding: 6px 0; border-bottom: 1px solid var(--border-color);">
                <div class="font-semibold">${HostelUtils.escapeHTML(c.title)}</div>
                <div class="text-muted">${HostelUtils.escapeHTML(c.category)} • <span class="badge badge-sm badge-info">${HostelUtils.escapeHTML(c.status)}</span></div>
              </div>
            `).join('') : '<div class="text-muted" style="font-size: 12px;">No complaints filed.</div>'}
          </div>

          <div class="card" style="padding: 12px;">
            <h5 style="font-size: 13px; font-weight: 700; margin-bottom: 8px;">Visitors (${visitors.length})</h5>
            ${visitors.length ? visitors.slice(0, 3).map((v) => `
              <div style="font-size: 12px; padding: 6px 0; border-bottom: 1px solid var(--border-color);">
                <div class="font-semibold">${HostelUtils.escapeHTML(v.visitorName)} (${HostelUtils.escapeHTML(v.relation)})</div>
                <div class="text-muted">${HostelUtils.formatDateTime(v.checkInTime)}</div>
              </div>
            `).join('') : '<div class="text-muted" style="font-size: 12px;">No visitor logs.</div>'}
          </div>
        </div>
      `;
    }
  } catch (err) {
    if (profileBody) profileBody.innerHTML = `<div class="text-danger">${HostelUtils.escapeHTML(err.message)}</div>`;
    HostelUI.showToast('Error', err.message, 'error');
  }
};

window.confirmDeleteStudent = function (studentId) {
  const student = currentStudents.find((s) => Number(s.id) === Number(studentId));
  const studentName = student ? student.name : `Student #${studentId}`;
  HostelUI.showConfirm({
    title: 'Delete Student Admission',
    message: `Are you sure you want to delete ${studentName}? This will automatically de-allocate their room bed and update occupancy.`,
    confirmText: 'Delete Student',
    confirmVariant: 'btn-danger',
    onConfirm: async () => {
      try {
        await HostelAPI.request(`/api/students/${studentId}`, { method: 'DELETE' });
        HostelUI.showToast('Deleted', `${studentName} was removed.`, 'info');
        await Promise.all([loadStudents(), loadRoomsDropdown()]);
        HostelUI.updateNavBadges();
      } catch (err) {
        HostelUI.showToast('Error', err.message, 'error');
      }
    }
  });
};

function exportStudentsToCSV() {
  HostelUtils.exportToCSV('hostel_students_export.csv', currentStudents, {
    rollNo: 'Roll Number',
    name: 'Full Name',
    gender: 'Gender',
    course: 'Course',
    year: 'Year',
    roomNumber: 'Room Number',
    phone: 'Phone',
    email: 'Email',
    guardianName: 'Guardian Name',
    guardianPhone: 'Guardian Phone',
    admissionDate: 'Admission Date',
    status: 'Status'
  });
}
