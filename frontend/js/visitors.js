/**
 * HostelOS - Visitor Management Controller
 * PostgreSQL API backed Visitor Registration, Check-In/Check-Out, Search, Filter, Sorting, CSV Export
 */

let currentVisitors = [];
let currentStudents = [];
let filteredVisitors = [];
let currentPage = 1;
let pageSize = 10;
let currentSort = { column: 'checkInTime', asc: false };

document.addEventListener('DOMContentLoaded', async () => {
  const user = await HostelAPI.requireAuth({ adminOnly: true });
  if (!user) return;
  setupEventListeners();
  await Promise.all([loadVisitors(), loadStudentsDropdown()]);
});

async function loadVisitors() {
  const tbody = document.getElementById('visitorsTableBody');
  if (tbody) HostelUI.showLoading(tbody, 'Loading visitor records...');

  try {
    const res = await HostelAPI.request('/api/visitors');
    currentVisitors = res.data || [];
    applyFiltersAndRender();
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
    if (tbody) tbody.innerHTML = '';
  }
}

async function loadStudentsDropdown(selectedStudentId = null) {
  try {
    const res = await HostelAPI.request('/api/students');
    currentStudents = res.data || [];
    populateStudentDropdown(selectedStudentId);
  } catch (err) {
    HostelUI.showToast('Error', 'Could not load students: ' + err.message, 'error');
  }
}

function setupEventListeners() {
  const searchInput = document.getElementById('visitorSearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', HostelUtils.debounce(() => {
      currentPage = 1;
      applyFiltersAndRender();
    }, 250));
  }

  const statusFilter = document.getElementById('visitorStatusFilter');
  if (statusFilter) {
    statusFilter.addEventListener('change', () => {
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const dateFilter = document.getElementById('visitorDateFilter');
  if (dateFilter) {
    dateFilter.addEventListener('change', () => {
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const clearBtn = document.getElementById('clearVisitorFiltersBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      if (statusFilter) statusFilter.value = 'all';
      if (dateFilter) dateFilter.value = '';
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const pageSizeSelect = document.getElementById('visitorPageSize');
  if (pageSizeSelect) {
    pageSizeSelect.addEventListener('change', (e) => {
      pageSize = parseInt(e.target.value, 10) || 10;
      currentPage = 1;
      renderTable();
    });
  }

  const addBtn = document.getElementById('registerVisitorBtn');
  if (addBtn) addBtn.addEventListener('click', () => openVisitorModal());

  const form = document.getElementById('visitorForm');
  if (form) form.addEventListener('submit', handleVisitorFormSubmit);

  document.querySelectorAll('#visitorsTable th[data-sort]').forEach((th) => {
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

  const exportBtn = document.getElementById('exportVisitorsCSV');
  if (exportBtn) exportBtn.addEventListener('click', exportVisitorsToCSV);
}

function populateStudentDropdown(selectedStudentId = null) {
  const studentSelect = document.getElementById('visitorStudentId');
  if (!studentSelect) return;

  studentSelect.innerHTML = '<option value="">-- Select Student to Visit --</option>';
  currentStudents.forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = `${s.name} (${s.rollNo}) - Room ${s.roomNumber || 'N/A'}`;
    if (Number(s.id) === Number(selectedStudentId)) opt.selected = true;
    studentSelect.appendChild(opt);
  });
}

function applyFiltersAndRender() {
  const searchTerm = (document.getElementById('visitorSearchInput')?.value || '').trim().toLowerCase();
  const statusVal = document.getElementById('visitorStatusFilter')?.value || 'all';
  const dateVal = document.getElementById('visitorDateFilter')?.value || '';

  filteredVisitors = currentVisitors.filter((v) => {
    const matchSearch = !searchTerm ||
      (v.visitorName && v.visitorName.toLowerCase().includes(searchTerm)) ||
      (v.phone && v.phone.includes(searchTerm)) ||
      (v.studentName && v.studentName.toLowerCase().includes(searchTerm)) ||
      (v.studentRoll && v.studentRoll.toLowerCase().includes(searchTerm));

    const matchStatus = statusVal === 'all' || v.status.toLowerCase() === statusVal.toLowerCase();
    const matchDate = !dateVal || (v.checkInTime && String(v.checkInTime).slice(0, 10) === dateVal);
    return matchSearch && matchStatus && matchDate;
  });

  filteredVisitors.sort((a, b) => {
    let valA = a[currentSort.column] || '';
    let valB = b[currentSort.column] || '';
    if (currentSort.column === 'checkInTime') {
      valA = new Date(valA).getTime() || 0;
      valB = new Date(valB).getTime() || 0;
    } else {
      valA = String(valA).toLowerCase();
      valB = String(valB).toLowerCase();
    }
    if (valA < valB) return currentSort.asc ? -1 : 1;
    if (valA > valB) return currentSort.asc ? 1 : -1;
    return 0;
  });

  updateVisitorSummary();
  renderTable();
}

function updateVisitorSummary() {
  const inCampus = currentVisitors.filter((v) => v.status === 'In Campus').length;
  const checkedOut = currentVisitors.filter((v) => v.status === 'Checked Out').length;
  safeSetText('visitorSummaryTotal', currentVisitors.length);
  safeSetText('visitorSummaryInCampus', inCampus);
  safeSetText('visitorSummaryCheckedOut', checkedOut);
}

function safeSetText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function renderTable() {
  const tbody = document.getElementById('visitorsTableBody');
  const emptyState = document.getElementById('visitorsEmptyState');
  const paginationContainer = document.getElementById('visitorsPagination');
  const paginationInfo = document.getElementById('visitorsPaginationInfo');
  if (!tbody) return;

  const pagination = HostelUtils.paginate(filteredVisitors, currentPage, pageSize);
  currentPage = pagination.page;

  if (pagination.totalItems === 0) {
    tbody.innerHTML = '';
    if (emptyState) emptyState.style.display = 'flex';
    if (paginationContainer) paginationContainer.style.display = 'none';
    return;
  }

  if (emptyState) emptyState.style.display = 'none';
  if (paginationContainer) paginationContainer.style.display = 'flex';

  tbody.innerHTML = pagination.items.map((v) => {
    const isInCampus = v.status === 'In Campus';
    return `
      <tr>
        <td>
          <div class="font-semibold">${HostelUtils.escapeHTML(v.visitorName)}</div>
          <div class="text-muted" style="font-size: 11px;">${HostelUtils.escapeHTML(v.phone)}</div>
        </td>
        <td>
          <div class="font-semibold">${HostelUtils.escapeHTML(v.studentName)}</div>
          <div class="text-muted" style="font-size: 11px;">Relation: ${HostelUtils.escapeHTML(v.relation || '—')}</div>
        </td>
        <td>${HostelUtils.escapeHTML(v.purpose || '—')}</td>
        <td>${HostelUtils.formatDateTime(v.checkInTime)}</td>
        <td>${v.checkOutTime ? HostelUtils.formatDateTime(v.checkOutTime) : '<span class="text-muted">—</span>'}</td>
        <td><span class="badge ${isInCampus ? 'badge-warning' : 'badge-success'}"><span class="badge-dot"></span>${HostelUtils.escapeHTML(v.status)}</span></td>
        <td class="text-right">
          <div style="display: inline-flex; gap: 6px;">
            ${isInCampus ? `<button class="btn btn-success btn-sm" onclick="checkOutVisitor(${v.id})">Check Out</button>` : ''}
            <button class="btn btn-secondary btn-sm" onclick="openVisitorModal(${v.id})">Edit</button>
            <button class="btn btn-outline-danger btn-sm" onclick="confirmDeleteVisitor(${v.id})">Delete</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  if (paginationInfo) {
    paginationInfo.textContent = `Showing ${pagination.startIndex} to ${pagination.endIndex} of ${pagination.totalItems} visitor logs`;
  }
  renderPaginationControls(pagination);
}

function renderPaginationControls(pagination) {
  const container = document.getElementById('visitorsPaginationControls');
  if (!container) return;

  let html = `<button class="pagination-btn" ${pagination.page === 1 ? 'disabled' : ''} onclick="goToVisitorPage(${pagination.page - 1})">&laquo;</button>`;
  for (let i = 1; i <= pagination.totalPages; i++) {
    if (i === 1 || i === pagination.totalPages || (i >= pagination.page - 1 && i <= pagination.page + 1)) {
      html += `<button class="pagination-btn ${i === pagination.page ? 'active' : ''}" onclick="goToVisitorPage(${i})">${i}</button>`;
    }
  }
  html += `<button class="pagination-btn" ${pagination.page === pagination.totalPages ? 'disabled' : ''} onclick="goToVisitorPage(${pagination.page + 1})">&raquo;</button>`;
  container.innerHTML = html;
}

window.goToVisitorPage = function (page) {
  currentPage = page;
  renderTable();
};

function openVisitorModal(visitorId = null) {
  const modal = document.getElementById('visitorModal');
  const form = document.getElementById('visitorForm');
  const title = document.getElementById('visitorModalTitle');
  if (!modal || !form) return;

  form.reset();
  document.getElementById('visitorId').value = '';

  if (visitorId) {
    const visitor = currentVisitors.find((v) => Number(v.id) === Number(visitorId));
    if (!visitor) return;
    if (title) title.textContent = 'Edit Visitor Details';
    document.getElementById('visitorId').value = visitor.id;
    document.getElementById('visitorNameInput').value = visitor.visitorName;
    document.getElementById('visitorPhoneInput').value = visitor.phone;
    populateStudentDropdown(visitor.studentId);
    document.getElementById('visitorRelationInput').value = visitor.relation || '';
    document.getElementById('visitorPurposeInput').value = visitor.purpose || '';
    document.getElementById('visitorIdProofInput').value = visitor.idProof || '';
  } else {
    if (title) title.textContent = 'Register New Visitor';
    populateStudentDropdown();
  }

  HostelUI.openModal('visitorModal');
}
window.openVisitorModal = openVisitorModal;

async function handleVisitorFormSubmit(e) {
  e.preventDefault();
  const visitorId = document.getElementById('visitorId').value || undefined;
  const visitorData = {
    visitorName: document.getElementById('visitorNameInput').value.trim(),
    phone: document.getElementById('visitorPhoneInput').value.trim(),
    studentId: parseInt(document.getElementById('visitorStudentId').value, 10),
    relation: document.getElementById('visitorRelationInput').value.trim(),
    purpose: document.getElementById('visitorPurposeInput').value.trim(),
    idProof: document.getElementById('visitorIdProofInput').value.trim()
  };

  if (!visitorData.visitorName) {
    HostelUI.showToast('Validation Error', 'Visitor name is required.', 'warning');
    return;
  }
  if (!visitorData.studentId) {
    HostelUI.showToast('Validation Error', 'Please select the student being visited.', 'warning');
    return;
  }

  try {
    if (visitorId) {
      await HostelAPI.request(`/api/visitors/${visitorId}`, { method: 'PUT', body: visitorData });
    } else {
      await HostelAPI.request('/api/visitors', { method: 'POST', body: visitorData });
    }
    HostelUI.closeModal('visitorModal');
    HostelUI.showToast('Success', visitorId ? 'Visitor record updated.' : 'Visitor registered successfully.', 'success');
    await loadVisitors();
    HostelUI.updateNavBadges();
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
  }
}

window.checkOutVisitor = function (visitorId) {
  HostelUI.showConfirm({
    title: 'Confirm Visitor Check-Out',
    message: 'Mark this visitor as checked out of the hostel campus?',
    confirmText: 'Check Out',
    confirmVariant: 'btn-success',
    onConfirm: async () => {
      try {
        await HostelAPI.request(`/api/visitors/${visitorId}/checkout`, { method: 'PATCH' });
        HostelUI.showToast('Checked Out', 'Visitor exit recorded.', 'success');
        await loadVisitors();
        HostelUI.updateNavBadges();
      } catch (err) {
        HostelUI.showToast('Error', err.message, 'error');
      }
    }
  });
};

window.confirmDeleteVisitor = function (visitorId) {
  const visitor = currentVisitors.find((v) => Number(v.id) === Number(visitorId));
  const visitorName = visitor ? visitor.visitorName : `Visitor #${visitorId}`;
  HostelUI.showConfirm({
    title: 'Delete Visitor Record',
    message: `Are you sure you want to remove the record for ${visitorName}?`,
    confirmText: 'Delete',
    confirmVariant: 'btn-danger',
    onConfirm: async () => {
      try {
        await HostelAPI.request(`/api/visitors/${visitorId}`, { method: 'DELETE' });
        HostelUI.showToast('Deleted', 'Visitor log removed.', 'info');
        await loadVisitors();
        HostelUI.updateNavBadges();
      } catch (err) {
        HostelUI.showToast('Error', err.message, 'error');
      }
    }
  });
};

function exportVisitorsToCSV() {
  HostelUtils.exportToCSV('hostel_visitors_export.csv', currentVisitors, {
    visitorName: 'Visitor Name',
    phone: 'Phone',
    studentRoll: 'Student Roll No',
    studentName: 'Student Name',
    relation: 'Relationship',
    purpose: 'Purpose',
    idProof: 'ID Proof',
    checkInTime: 'Check-In Datetime',
    checkOutTime: 'Check-Out Datetime',
    status: 'Status'
  });
}
