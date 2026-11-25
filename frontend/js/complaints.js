/**
 * HostelOS - Complaints Management Controller
 * PostgreSQL API backed Complaint Submission (Admin & Student), Status Workflow & Audit History (Admin)
 */

let currentUser = null;
let currentComplaints = [];
let currentStudents = [];
let filteredComplaints = [];
let currentPage = 1;
let pageSize = 10;
let sortColumn = 'createdAt';
let sortDirection = 'desc';

document.addEventListener('DOMContentLoaded', async () => {
  currentUser = await HostelAPI.requireAuth();
  if (!currentUser) return;

  setupEventListeners();
  await loadComplaints();
  if (currentUser.role === 'Admin') {
    await loadStudentsDropdown();
  } else {
    // Student submits only for themselves; hide staff assignment field in complaint form
    const stuGroup = document.getElementById('complaintStudentId')?.closest('.form-group');
    if (stuGroup) stuGroup.style.display = 'none';
    const assignedGroup = document.getElementById('complaintAssignedInput')?.closest('.form-group');
    if (assignedGroup) assignedGroup.style.display = 'none';
  }
});

async function loadComplaints() {
  const tbody = document.getElementById('complaintsTableBody');
  if (tbody) HostelUI.showLoading(tbody, 'Loading complaints...');

  try {
    const res = await HostelAPI.request('/api/complaints');
    currentComplaints = res.data || [];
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
  const searchInput = document.getElementById('complaintSearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', HostelUtils.debounce(() => {
      currentPage = 1;
      applyFiltersAndRender();
    }, 250));
  }

  const statusFilter = document.getElementById('complaintStatusFilter');
  if (statusFilter) {
    statusFilter.addEventListener('change', () => {
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const priorityFilter = document.getElementById('complaintPriorityFilter');
  if (priorityFilter) {
    priorityFilter.addEventListener('change', () => {
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const categoryFilter = document.getElementById('complaintCategoryFilter');
  if (categoryFilter) {
    categoryFilter.addEventListener('change', () => {
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const clearBtn = document.getElementById('clearComplaintFiltersBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      if (statusFilter) statusFilter.value = 'all';
      if (priorityFilter) priorityFilter.value = 'all';
      if (categoryFilter) categoryFilter.value = 'all';
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const pageSizeSelect = document.getElementById('complaintPageSize');
  if (pageSizeSelect) {
    pageSizeSelect.addEventListener('change', (e) => {
      pageSize = parseInt(e.target.value, 10) || 10;
      currentPage = 1;
      renderTable();
    });
  }

  document.querySelectorAll('#complaintsTable th.sortable').forEach((th) => {
    th.addEventListener('click', () => {
      const col = th.getAttribute('data-sort');
      if (sortColumn === col) sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
      else { sortColumn = col; sortDirection = 'asc'; }
      applyFiltersAndRender();
    });
  });

  const addBtn = document.getElementById('newComplaintBtn');
  if (addBtn) addBtn.addEventListener('click', () => openComplaintModal());

  const form = document.getElementById('complaintForm');
  if (form) form.addEventListener('submit', handleComplaintFormSubmit);

  const statusForm = document.getElementById('updateComplaintStatusForm');
  if (statusForm) statusForm.addEventListener('submit', handleUpdateStatusSubmit);

  const exportBtn = document.getElementById('exportComplaintsCSV');
  if (exportBtn) exportBtn.addEventListener('click', exportComplaintsToCSV);
}

function populateStudentDropdown(selectedStudentId = null) {
  const studentSelect = document.getElementById('complaintStudentId');
  if (!studentSelect) return;

  studentSelect.innerHTML = '<option value="">-- Select Complaining Student --</option>';
  currentStudents.forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = `${s.name} (${s.rollNo}) - Room ${s.roomNumber || 'N/A'}`;
    if (Number(s.id) === Number(selectedStudentId)) opt.selected = true;
    studentSelect.appendChild(opt);
  });
}

function applyFiltersAndRender() {
  const searchTerm = (document.getElementById('complaintSearchInput')?.value || '').trim().toLowerCase();
  const statusVal = document.getElementById('complaintStatusFilter')?.value || 'all';
  const priorityVal = document.getElementById('complaintPriorityFilter')?.value || 'all';
  const categoryVal = document.getElementById('complaintCategoryFilter')?.value || 'all';

  filteredComplaints = currentComplaints.filter((c) => {
    const matchSearch = !searchTerm ||
      (c.title && c.title.toLowerCase().includes(searchTerm)) ||
      (c.ticketNo && c.ticketNo.toLowerCase().includes(searchTerm)) ||
      (c.studentName && c.studentName.toLowerCase().includes(searchTerm)) ||
      (c.description && c.description.toLowerCase().includes(searchTerm));

    const matchStatus = statusVal === 'all' || c.status.toLowerCase() === statusVal.toLowerCase();
    const matchPriority = priorityVal === 'all' || c.priority.toLowerCase() === priorityVal.toLowerCase();
    const matchCategory = categoryVal === 'all' || c.category.toLowerCase() === categoryVal.toLowerCase();
    return matchSearch && matchStatus && matchPriority && matchCategory;
  });

  filteredComplaints.sort((a, b) => {
    let valA = a[sortColumn] ?? '';
    let valB = b[sortColumn] ?? '';
    if (typeof valA === 'string') valA = valA.toLowerCase();
    if (typeof valB === 'string') valB = valB.toLowerCase();
    if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
    if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
    return 0;
  });

  document.querySelectorAll('#complaintsTable th.sortable').forEach((th) => {
    const col = th.getAttribute('data-sort');
    const baseText = th.textContent.replace(/[↕↑↓]/g, '').trim();
    if (col === sortColumn) {
      th.textContent = `${baseText} ${sortDirection === 'asc' ? '↑' : '↓'}`;
      th.classList.add('active-sort');
    } else {
      th.textContent = `${baseText} ↕`;
      th.classList.remove('active-sort');
    }
  });

  updateComplaintSummary();
  renderTable();
}

function updateComplaintSummary() {
  const pending = currentComplaints.filter((c) => c.status === 'Pending').length;
  const inProgress = currentComplaints.filter((c) => c.status === 'In Progress').length;
  const resolved = currentComplaints.filter((c) => c.status === 'Resolved').length;

  safeSetText('complaintSummaryTotal', currentComplaints.length);
  safeSetText('complaintSummaryPending', pending);
  safeSetText('complaintSummaryInProgress', inProgress);
  safeSetText('complaintSummaryResolved', resolved);
}

function safeSetText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function renderTable() {
  const tbody = document.getElementById('complaintsTableBody');
  const emptyState = document.getElementById('complaintsEmptyState');
  const paginationContainer = document.getElementById('complaintsPagination');
  const paginationInfo = document.getElementById('complaintsPaginationInfo');
  if (!tbody) return;

  const isAdmin = currentUser && currentUser.role === 'Admin';
  const pagination = HostelUtils.paginate(filteredComplaints, currentPage, pageSize);
  currentPage = pagination.page;

  if (pagination.totalItems === 0) {
    tbody.innerHTML = '';
    if (emptyState) emptyState.style.display = 'flex';
    if (paginationContainer) paginationContainer.style.display = 'none';
    return;
  }

  if (emptyState) emptyState.style.display = 'none';
  if (paginationContainer) paginationContainer.style.display = 'flex';

  tbody.innerHTML = pagination.items.map((c) => {
    let priorityClass = 'complaint-priority-low';
    if (c.priority === 'Urgent') priorityClass = 'complaint-priority-urgent';
    else if (c.priority === 'High') priorityClass = 'complaint-priority-high';
    else if (c.priority === 'Medium') priorityClass = 'complaint-priority-medium';

    let statusBadgeClass = 'badge-neutral';
    if (c.status === 'Pending') statusBadgeClass = 'badge-danger';
    else if (c.status === 'In Progress') statusBadgeClass = 'badge-warning';
    else if (c.status === 'Resolved') statusBadgeClass = 'badge-success';

    return `
      <tr>
        <td class="font-bold">${HostelUtils.escapeHTML(c.ticketNo)}</td>
        <td>
          <div class="font-semibold" style="max-width: 240px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
            ${HostelUtils.escapeHTML(c.title)}
          </div>
          <span class="badge badge-neutral" style="font-size: 11px;">${HostelUtils.escapeHTML(c.category)}</span>
        </td>
        <td>
          <div class="font-semibold">${HostelUtils.escapeHTML(c.studentName)}</div>
          <div class="text-muted" style="font-size: 11px;">${HostelUtils.escapeHTML(c.studentRoll)}</div>
        </td>
        <td><span class="badge ${priorityClass}">${HostelUtils.escapeHTML(c.priority)}</span></td>
        <td><span class="badge ${statusBadgeClass}"><span class="badge-dot"></span>${HostelUtils.escapeHTML(c.status)}</span></td>
        <td><div>${HostelUtils.escapeHTML(c.assignedTo || 'Unassigned')}</div></td>
        <td>${HostelUtils.formatDate(c.createdAt)}</td>
        <td class="text-right">
          <div style="display: inline-flex; gap: 6px;">
            ${isAdmin ? `
              <button class="btn btn-secondary btn-sm" onclick="openComplaintModal(${c.id})">Edit</button>
              <button class="btn btn-secondary btn-sm" onclick="openUpdateStatusModal(${c.id})">Status</button>
            ` : ''}
            <button class="btn btn-secondary btn-sm" onclick="viewComplaintDetails(${c.id})">View</button>
            ${isAdmin ? `<button class="btn btn-outline-danger btn-sm" onclick="confirmDeleteComplaint(${c.id})">Delete</button>` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');

  if (paginationInfo) {
    paginationInfo.textContent = `Showing ${pagination.startIndex} to ${pagination.endIndex} of ${pagination.totalItems} complaints`;
  }
  renderPaginationControls(pagination);
}

function renderPaginationControls(pagination) {
  const container = document.getElementById('complaintsPaginationControls');
  if (!container) return;

  let html = `<button class="pagination-btn" ${pagination.page === 1 ? 'disabled' : ''} onclick="goToComplaintPage(${pagination.page - 1})">&laquo;</button>`;
  for (let i = 1; i <= pagination.totalPages; i++) {
    if (i === 1 || i === pagination.totalPages || (i >= pagination.page - 1 && i <= pagination.page + 1)) {
      html += `<button class="pagination-btn ${i === pagination.page ? 'active' : ''}" onclick="goToComplaintPage(${i})">${i}</button>`;
    }
  }
  html += `<button class="pagination-btn" ${pagination.page === pagination.totalPages ? 'disabled' : ''} onclick="goToComplaintPage(${pagination.page + 1})">&raquo;</button>`;
  container.innerHTML = html;
}

window.goToComplaintPage = function (page) {
  currentPage = page;
  renderTable();
};

function openComplaintModal(complaintId = null) {
  const modal = document.getElementById('complaintModal');
  const form = document.getElementById('complaintForm');
  const title = document.getElementById('complaintModalTitle');
  if (!modal || !form) return;

  form.reset();
  document.getElementById('complaintId').value = '';
  const studentSelect = document.getElementById('complaintStudentId');
  if (currentUser.role === 'Student' && studentSelect) {
    studentSelect.required = false;
  }

  if (complaintId) {
    const comp = currentComplaints.find((c) => Number(c.id) === Number(complaintId));
    if (!comp) return;
    if (title) title.textContent = 'Edit Complaint ' + comp.ticketNo;
    document.getElementById('complaintId').value = comp.id;
    populateStudentDropdown(comp.studentId);
    document.getElementById('complaintCategorySelect').value = comp.category;
    document.getElementById('complaintTitleInput').value = comp.title;
    document.getElementById('complaintDescInput').value = comp.description;
    document.getElementById('complaintPrioritySelect').value = comp.priority;
    document.getElementById('complaintAssignedInput').value = comp.assignedTo || '';
  } else {
    if (title) title.textContent = 'Submit New Maintenance / Hostel Complaint';
    if (currentUser.role === 'Admin') populateStudentDropdown();
  }

  HostelUI.openModal('complaintModal');
}
window.openComplaintModal = openComplaintModal;

async function handleComplaintFormSubmit(e) {
  e.preventDefault();
  const complaintId = document.getElementById('complaintId').value || undefined;
  const data = {
    category: document.getElementById('complaintCategorySelect').value,
    title: document.getElementById('complaintTitleInput').value.trim(),
    description: document.getElementById('complaintDescInput').value.trim(),
    priority: document.getElementById('complaintPrioritySelect').value
  };

  if (currentUser.role === 'Admin') {
    data.studentId = parseInt(document.getElementById('complaintStudentId').value, 10);
    data.assignedTo = document.getElementById('complaintAssignedInput').value.trim() || 'Unassigned';
    if (!data.studentId) {
      HostelUI.showToast('Validation Error', 'Please select student.', 'warning');
      return;
    }
  }

  if (!data.title || !data.description) {
    HostelUI.showToast('Validation Error', 'Please enter complaint subject and description.', 'warning');
    return;
  }

  try {
    if (complaintId) {
      await HostelAPI.request(`/api/complaints/${complaintId}`, { method: 'PUT', body: data });
    } else {
      await HostelAPI.request('/api/complaints', { method: 'POST', body: data });
    }
    HostelUI.closeModal('complaintModal');
    HostelUI.showToast('Submitted', complaintId ? 'Complaint updated.' : 'Complaint registered with ticket number.', 'success');
    await loadComplaints();
    HostelUI.updateNavBadges();
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
  }
}

window.openUpdateStatusModal = function (complaintId) {
  const comp = currentComplaints.find((c) => Number(c.id) === Number(complaintId));
  if (!comp) return;

  document.getElementById('updateStatusComplaintId').value = comp.id;
  safeSetText('updateStatusTicketNo', comp.ticketNo);
  safeSetText('updateStatusTitle', comp.title);
  document.getElementById('updateStatusSelect').value = comp.status;
  document.getElementById('updateStatusAssigned').value = comp.assignedTo || '';
  document.getElementById('updateStatusNotes').value = comp.resolutionNotes || '';

  HostelUI.openModal('updateStatusModal');
};

async function handleUpdateStatusSubmit(e) {
  e.preventDefault();
  const id = document.getElementById('updateStatusComplaintId').value;
  const status = document.getElementById('updateStatusSelect').value;
  const assignedTo = document.getElementById('updateStatusAssigned').value.trim();
  const resolutionNotes = document.getElementById('updateStatusNotes').value.trim();

  try {
    await HostelAPI.request(`/api/complaints/${id}/status`, {
      method: 'PATCH',
      body: { status, resolutionNotes, assignedTo }
    });
    HostelUI.closeModal('updateStatusModal');
    HostelUI.showToast('Status Updated', `Ticket marked as ${status}.`, 'success');
    await loadComplaints();
    HostelUI.updateNavBadges();
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
  }
}

window.viewComplaintDetails = async function (complaintId) {
  const body = document.getElementById('complaintDetailsModalBody');
  if (body) HostelUI.showLoading(body, 'Loading complaint history...');
  HostelUI.openModal('complaintDetailsModal');

  try {
    const res = await HostelAPI.request(`/api/complaints/${complaintId}`);
    const comp = res.data;
    const updates = comp.updates || [];

    body.innerHTML = `
      <div style="border-bottom: 1px solid var(--border-color); padding-bottom: 16px; margin-bottom: 16px;">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px;">
          <div>
            <h2 style="font-size: 20px; font-weight: 700;">${HostelUtils.escapeHTML(comp.title)}</h2>
            <div class="text-muted" style="font-size: 13px;">Ticket: <strong>${HostelUtils.escapeHTML(comp.ticketNo)}</strong> • Category: <strong>${HostelUtils.escapeHTML(comp.category)}</strong></div>
          </div>
          <span class="badge ${comp.status === 'Resolved' ? 'badge-success' : 'badge-warning'}">${HostelUtils.escapeHTML(comp.status)}</span>
        </div>
        <div style="font-size: 12px; color: var(--text-muted);">
          Submitted by <strong>${HostelUtils.escapeHTML(comp.studentName)} (${HostelUtils.escapeHTML(comp.studentRoll)})</strong> on ${HostelUtils.formatDateTime(comp.createdAt)}
        </div>
      </div>

      <div class="card" style="padding: 16px; margin-bottom: 16px;">
        <h4 style="font-size: 13px; font-weight: 700; color: var(--text-muted); margin-bottom: 8px;">DESCRIPTION</h4>
        <p style="font-size: 14px; color: var(--text-main); line-height: 1.6; margin-bottom: 0;">${HostelUtils.escapeHTML(comp.description)}</p>
      </div>

      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px;">
        <div class="card" style="padding: 14px;">
          <div class="text-muted" style="font-size: 11px;">PRIORITY</div>
          <div style="font-weight: 700; font-size: 15px;">${HostelUtils.escapeHTML(comp.priority)}</div>
        </div>
        <div class="card" style="padding: 14px;">
          <div class="text-muted" style="font-size: 11px;">ASSIGNED STAFF</div>
          <div style="font-weight: 700; font-size: 15px;">${HostelUtils.escapeHTML(comp.assignedTo || 'Unassigned')}</div>
        </div>
      </div>

      <div class="card" style="padding: 16px; margin-bottom: 16px;">
        <h4 style="font-size: 13px; font-weight: 700; color: var(--text-muted); margin-bottom: 8px;">RESOLUTION DETAILS</h4>
        ${comp.resolutionNotes ? `
          <p style="font-size: 13px; color: var(--text-main); margin-bottom: 4px;">${HostelUtils.escapeHTML(comp.resolutionNotes)}</p>
          ${comp.resolvedAt ? `<div class="text-muted" style="font-size: 11px;">Resolved at: ${HostelUtils.formatDateTime(comp.resolvedAt)}</div>` : ''}
        ` : '<div class="text-muted" style="font-size: 13px;">Pending resolution by maintenance team.</div>'}
      </div>

      <div class="card" style="padding: 16px;">
        <h4 style="font-size: 13px; font-weight: 700; color: var(--text-muted); margin-bottom: 10px;">STATUS HISTORY</h4>
        ${updates.length ? updates.map((u) => `
          <div style="font-size: 12px; padding: 8px 0; border-bottom: 1px solid var(--border-color);">
            <div class="font-semibold">${HostelUtils.escapeHTML(u.newStatus)} ${u.assignedTo ? `• Staff: ${HostelUtils.escapeHTML(u.assignedTo)}` : ''}</div>
            <div class="text-muted">${HostelUtils.escapeHTML(u.notes)}</div>
            <div class="text-muted" style="font-size: 11px;">${HostelUtils.escapeHTML(u.updatedBy)} • ${HostelUtils.formatDateTime(u.createdAt)}</div>
          </div>
        `).join('') : '<div class="text-muted" style="font-size: 12px;">No history recorded.</div>'}
      </div>
    `;
  } catch (err) {
    if (body) body.innerHTML = `<div class="text-danger">${HostelUtils.escapeHTML(err.message)}</div>`;
    HostelUI.showToast('Error', err.message, 'error');
  }
};

window.confirmDeleteComplaint = function (complaintId) {
  const comp = currentComplaints.find((c) => Number(c.id) === Number(complaintId));
  const ticketNo = comp ? comp.ticketNo : `#${complaintId}`;
  HostelUI.showConfirm({
    title: 'Delete Complaint Ticket',
    message: `Are you sure you want to delete ${ticketNo}?`,
    confirmText: 'Delete',
    confirmVariant: 'btn-danger',
    onConfirm: async () => {
      try {
        await HostelAPI.request(`/api/complaints/${complaintId}`, { method: 'DELETE' });
        HostelUI.showToast('Deleted', `Ticket ${ticketNo} deleted.`, 'info');
        await loadComplaints();
        HostelUI.updateNavBadges();
      } catch (err) {
        HostelUI.showToast('Error', err.message, 'error');
      }
    }
  });
};

function exportComplaintsToCSV() {
  HostelUtils.exportToCSV('hostel_complaints_export.csv', currentComplaints, {
    ticketNo: 'Ticket Number',
    studentRoll: 'Student Roll No',
    studentName: 'Student Name',
    category: 'Category',
    title: 'Title',
    priority: 'Priority',
    status: 'Status',
    assignedTo: 'Assigned Staff',
    createdAt: 'Created At',
    resolvedAt: 'Resolved At'
  });
}
