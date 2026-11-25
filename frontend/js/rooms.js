/**
 * HostelOS - Room Management Controller
 * PostgreSQL API backed CRUD, Bed Allocation & Transfer, Deletion Prevention, Grid & Table Views, Pagination & Sorting
 */

let currentRooms = [];
let filteredRooms = [];
let currentViewMode = 'grid';
let currentPage = 1;
let pageSize = 12;
let currentSort = { column: 'roomNumber', asc: true };

document.addEventListener('DOMContentLoaded', async () => {
  const user = await HostelAPI.requireAuth({ adminOnly: true });
  if (!user) return;
  setupEventListeners();
  await loadRooms();
});

async function loadRooms() {
  const grid = document.getElementById('roomGridContainer');
  const tbody = document.getElementById('roomTableBody');
  if (currentViewMode === 'grid' && grid) HostelUI.showLoading(grid, 'Loading rooms...');
  if (currentViewMode === 'table' && tbody) HostelUI.showLoading(tbody, 'Loading rooms...');

  try {
    const res = await HostelAPI.request('/api/rooms');
    currentRooms = res.data || [];
    applyFiltersAndRender();
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
  }
}

function setupEventListeners() {
  const searchInput = document.getElementById('roomSearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', HostelUtils.debounce(() => {
      currentPage = 1;
      applyFiltersAndRender();
    }, 250));
  }

  const typeFilter = document.getElementById('roomTypeFilter');
  if (typeFilter) {
    typeFilter.addEventListener('change', () => {
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const statusFilter = document.getElementById('roomStatusFilter');
  if (statusFilter) {
    statusFilter.addEventListener('change', () => {
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const blockFilter = document.getElementById('roomBlockFilter');
  if (blockFilter) {
    blockFilter.addEventListener('change', () => {
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const clearBtn = document.getElementById('clearRoomFiltersBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      if (typeFilter) typeFilter.value = 'all';
      if (statusFilter) statusFilter.value = 'all';
      if (blockFilter) blockFilter.value = 'all';
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const pageSizeSelect = document.getElementById('roomPageSize');
  if (pageSizeSelect) {
    pageSizeSelect.addEventListener('change', (e) => {
      pageSize = parseInt(e.target.value, 10) || 12;
      currentPage = 1;
      renderCurrentView();
    });
  }

  const addBtn = document.getElementById('addRoomBtn');
  if (addBtn) {
    addBtn.addEventListener('click', () => openRoomFormModal());
  }

  const roomForm = document.getElementById('roomForm');
  if (roomForm) {
    roomForm.addEventListener('submit', handleRoomFormSubmit);
  }

  const viewGridBtn = document.getElementById('viewGridBtn');
  const viewTableBtn = document.getElementById('viewTableBtn');

  if (viewGridBtn && viewTableBtn) {
    viewGridBtn.addEventListener('click', () => {
      currentViewMode = 'grid';
      viewGridBtn.classList.add('active');
      viewTableBtn.classList.remove('active');
      document.getElementById('roomGridContainer').style.display = 'grid';
      document.getElementById('roomTableWrapper').style.display = 'none';
      renderGrid();
    });

    viewTableBtn.addEventListener('click', () => {
      currentViewMode = 'table';
      viewTableBtn.classList.add('active');
      viewGridBtn.classList.remove('active');
      document.getElementById('roomGridContainer').style.display = 'none';
      document.getElementById('roomTableWrapper').style.display = 'block';
      renderTable();
    });
  }

  document.querySelectorAll('#roomsTable th[data-sort]').forEach((th) => {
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

  const exportBtn = document.getElementById('exportRoomsCSV');
  if (exportBtn) {
    exportBtn.addEventListener('click', exportRoomsToCSV);
  }
}

function applyFiltersAndRender() {
  const searchTerm = (document.getElementById('roomSearchInput')?.value || '').trim().toLowerCase();
  const typeVal = document.getElementById('roomTypeFilter')?.value || 'all';
  const statusVal = document.getElementById('roomStatusFilter')?.value || 'all';
  const blockVal = document.getElementById('roomBlockFilter')?.value || 'all';

  filteredRooms = currentRooms.filter((r) => {
    const matchSearch = !searchTerm ||
      (r.roomNumber && String(r.roomNumber).toLowerCase().includes(searchTerm)) ||
      (r.block && r.block.toLowerCase().includes(searchTerm)) ||
      (r.type && r.type.toLowerCase().includes(searchTerm)) ||
      (r.floor && String(r.floor).includes(searchTerm));

    const matchType = typeVal === 'all' || r.type.toLowerCase() === typeVal.toLowerCase();
    const matchStatus = statusVal === 'all' || r.status.toLowerCase() === statusVal.toLowerCase();
    const matchBlock = blockVal === 'all' || r.block.toLowerCase() === blockVal.toLowerCase();

    return matchSearch && matchType && matchStatus && matchBlock;
  });

  filteredRooms.sort((a, b) => {
    let valA = a[currentSort.column] ?? '';
    let valB = b[currentSort.column] ?? '';

    if (['roomNumber', 'capacity', 'occupied', 'pricePerSem', 'floor'].includes(currentSort.column)) {
      valA = parseFloat(valA) || 0;
      valB = parseFloat(valB) || 0;
    } else {
      valA = String(valA).toLowerCase();
      valB = String(valB).toLowerCase();
    }

    if (valA < valB) return currentSort.asc ? -1 : 1;
    if (valA > valB) return currentSort.asc ? 1 : -1;
    return 0;
  });

  updateSummaryCards();
  renderCurrentView();
}

function renderCurrentView() {
  if (currentViewMode === 'grid') renderGrid();
  else renderTable();
}

function updateSummaryCards() {
  let totalBeds = 0;
  let occupiedBeds = 0;

  currentRooms.forEach((r) => {
    totalBeds += r.capacity;
    occupiedBeds += r.occupied;
  });

  const availableBeds = Math.max(0, totalBeds - occupiedBeds);
  safeSetText('roomSummaryTotalRooms', currentRooms.length);
  safeSetText('roomSummaryTotalBeds', totalBeds);
  safeSetText('roomSummaryOccupiedBeds', occupiedBeds);
  safeSetText('roomSummaryAvailableBeds', availableBeds);
}

function safeSetText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function renderGrid() {
  const container = document.getElementById('roomGridContainer');
  const emptyState = document.getElementById('roomEmptyState');
  const paginationContainer = document.getElementById('roomsPagination');
  const paginationInfo = document.getElementById('roomsPaginationInfo');
  if (!container) return;

  const pagination = HostelUtils.paginate(filteredRooms, currentPage, pageSize);
  currentPage = pagination.page;

  if (pagination.totalItems === 0) {
    container.innerHTML = '';
    if (emptyState) emptyState.style.display = 'flex';
    if (paginationContainer) paginationContainer.style.display = 'none';
    return;
  }

  if (emptyState) emptyState.style.display = 'none';
  if (paginationContainer) paginationContainer.style.display = 'flex';

  container.innerHTML = pagination.items.map((r) => {
    let statusBadgeClass = 'badge-success';
    if (r.status === 'Occupied') statusBadgeClass = 'badge-danger';
    else if (r.status === 'Partially Occupied') statusBadgeClass = 'badge-warning';
    else if (r.status === 'Maintenance') statusBadgeClass = 'badge-neutral';

    let bedSlotsHtml = '';
    for (let i = 0; i < r.capacity; i++) {
      const isOccupied = i < r.occupied;
      bedSlotsHtml += `<div class="bed-slot ${isOccupied ? 'occupied' : 'available'}">Bed ${i + 1}</div>`;
    }

    return `
      <div class="room-card">
        <div class="room-card-header">
          <div>
            <div class="room-number">Room ${HostelUtils.escapeHTML(r.roomNumber)}</div>
            <div class="text-muted" style="font-size: 12px;">Block ${HostelUtils.escapeHTML(r.block)} • Floor ${r.floor}</div>
          </div>
          <span class="badge ${statusBadgeClass}">
            <span class="badge-dot"></span>${HostelUtils.escapeHTML(r.status)}
          </span>
        </div>

        <div>
          <div style="display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 6px;">
            <span class="text-muted">Type: <strong>${HostelUtils.escapeHTML(r.type)}</strong></span>
            <span><strong>${r.occupied} / ${r.capacity}</strong> Beds</span>
          </div>
          <div class="bed-slots-visual">${bedSlotsHtml}</div>
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 13px; border-top: 1px solid var(--border-color); padding-top: 10px;">
          <span class="font-semibold text-primary">${HostelUtils.formatCurrency(r.pricePerSem)} <span style="font-size: 11px; font-weight: normal; color: var(--text-muted);">/ sem</span></span>
          <div style="display: flex; gap: 6px;">
            <button class="btn btn-secondary btn-sm" onclick="viewRoomDetails(${r.id})" title="View Occupants">View</button>
            <button class="btn btn-secondary btn-sm" onclick="openRoomFormModal(${r.id})" title="Edit Room">Edit</button>
            <button class="btn btn-outline-danger btn-sm" onclick="confirmDeleteRoom(${r.id})" title="Delete Room">Delete</button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  if (paginationInfo) {
    paginationInfo.textContent = `Showing ${pagination.startIndex} to ${pagination.endIndex} of ${pagination.totalItems} rooms`;
  }
  renderPaginationControls(pagination);
}

function renderTable() {
  const tbody = document.getElementById('roomTableBody');
  const emptyState = document.getElementById('roomEmptyState');
  const paginationContainer = document.getElementById('roomsPagination');
  const paginationInfo = document.getElementById('roomsPaginationInfo');
  if (!tbody) return;

  const pagination = HostelUtils.paginate(filteredRooms, currentPage, pageSize);
  currentPage = pagination.page;

  if (pagination.totalItems === 0) {
    tbody.innerHTML = '';
    if (emptyState) emptyState.style.display = 'flex';
    if (paginationContainer) paginationContainer.style.display = 'none';
    return;
  }

  if (emptyState) emptyState.style.display = 'none';
  if (paginationContainer) paginationContainer.style.display = 'flex';

  tbody.innerHTML = pagination.items.map((r) => {
    const availableBeds = Math.max(0, r.capacity - r.occupied);
    let statusBadgeClass = 'badge-success';
    if (r.status === 'Occupied') statusBadgeClass = 'badge-danger';
    else if (r.status === 'Partially Occupied') statusBadgeClass = 'badge-warning';
    else if (r.status === 'Maintenance') statusBadgeClass = 'badge-neutral';

    return `
      <tr>
        <td class="font-bold">Room ${HostelUtils.escapeHTML(r.roomNumber)}</td>
        <td>Block ${HostelUtils.escapeHTML(r.block)} - Floor ${r.floor}</td>
        <td>${HostelUtils.escapeHTML(r.type)}</td>
        <td>${r.capacity}</td>
        <td><strong class="${r.occupied > 0 ? 'text-danger' : 'text-success'}">${r.occupied}</strong></td>
        <td><strong class="text-success">${availableBeds}</strong></td>
        <td><span class="badge ${statusBadgeClass}"><span class="badge-dot"></span>${HostelUtils.escapeHTML(r.status)}</span></td>
        <td class="font-semibold">${HostelUtils.formatCurrency(r.pricePerSem)}</td>
        <td class="text-right">
          <div style="display: inline-flex; gap: 6px;">
            <button class="btn btn-secondary btn-sm" onclick="viewRoomDetails(${r.id})">View</button>
            <button class="btn btn-secondary btn-sm" onclick="openRoomFormModal(${r.id})">Edit</button>
            <button class="btn btn-outline-danger btn-sm" onclick="confirmDeleteRoom(${r.id})">Delete</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  if (paginationInfo) {
    paginationInfo.textContent = `Showing ${pagination.startIndex} to ${pagination.endIndex} of ${pagination.totalItems} rooms`;
  }
  renderPaginationControls(pagination);
}

function renderPaginationControls(pagination) {
  const container = document.getElementById('roomsPaginationControls');
  if (!container) return;

  let html = `<button class="pagination-btn" ${pagination.page === 1 ? 'disabled' : ''} onclick="goToRoomPage(${pagination.page - 1})">&laquo;</button>`;
  for (let i = 1; i <= pagination.totalPages; i++) {
    if (i === 1 || i === pagination.totalPages || (i >= pagination.page - 1 && i <= pagination.page + 1)) {
      html += `<button class="pagination-btn ${i === pagination.page ? 'active' : ''}" onclick="goToRoomPage(${i})">${i}</button>`;
    }
  }
  html += `<button class="pagination-btn" ${pagination.page === pagination.totalPages ? 'disabled' : ''} onclick="goToRoomPage(${pagination.page + 1})">&raquo;</button>`;
  container.innerHTML = html;
}

window.goToRoomPage = function (page) {
  currentPage = page;
  renderCurrentView();
};

function openRoomFormModal(roomId = null) {
  const modal = document.getElementById('roomModal');
  const title = document.getElementById('roomModalTitle');
  const form = document.getElementById('roomForm');
  if (!modal || !form) return;

  form.reset();
  document.getElementById('roomId').value = '';
  clearFormErrors(form);

  if (roomId) {
    const room = currentRooms.find((r) => Number(r.id) === Number(roomId));
    if (!room) return;
    if (title) title.textContent = 'Edit Room ' + room.roomNumber;
    document.getElementById('roomId').value = room.id;
    document.getElementById('roomNumberInput').value = room.roomNumber;
    document.getElementById('roomBlockInput').value = room.block;
    document.getElementById('roomFloorInput').value = room.floor;
    document.getElementById('roomTypeInput').value = room.type;
    document.getElementById('roomCapacityInput').value = room.capacity;
    document.getElementById('roomPriceInput').value = room.pricePerSem;
    document.getElementById('roomStatusInput').value = room.status === 'Maintenance' ? 'Maintenance' : 'Available';
    document.getElementById('roomAmenitiesInput').value = (room.amenities || []).join(', ');
  } else {
    if (title) title.textContent = 'Add New Room';
    document.getElementById('roomStatusInput').value = 'Available';
  }

  HostelUI.openModal('roomModal');
}
window.openRoomFormModal = openRoomFormModal;

async function handleRoomFormSubmit(e) {
  e.preventDefault();
  const form = e.target;
  clearFormErrors(form);

  const roomId = document.getElementById('roomId').value || undefined;
  const amenitiesRaw = document.getElementById('roomAmenitiesInput').value;
  const amenitiesList = amenitiesRaw ? amenitiesRaw.split(',').map((s) => s.trim()).filter(Boolean) : [];

  const roomData = {
    roomNumber: document.getElementById('roomNumberInput').value.trim(),
    block: document.getElementById('roomBlockInput').value.trim().toUpperCase(),
    floor: parseInt(document.getElementById('roomFloorInput').value, 10),
    type: document.getElementById('roomTypeInput').value,
    capacity: parseInt(document.getElementById('roomCapacityInput').value, 10),
    pricePerSem: parseFloat(document.getElementById('roomPriceInput').value) || 0,
    status: document.getElementById('roomStatusInput').value,
    amenities: amenitiesList
  };

  let hasError = false;
  if (!roomData.roomNumber) {
    showFieldError('roomNumberInput', 'Room number is required.');
    hasError = true;
  }
  if (isNaN(roomData.capacity) || roomData.capacity < 1) {
    showFieldError('roomCapacityInput', 'Capacity must be at least 1.');
    hasError = true;
  }
  if (hasError) return;

  const saveBtn = document.getElementById('saveRoomBtn');
  if (saveBtn) saveBtn.disabled = true;

  try {
    if (roomId) {
      await HostelAPI.request(`/api/rooms/${roomId}`, { method: 'PUT', body: roomData });
    } else {
      await HostelAPI.request('/api/rooms', { method: 'POST', body: roomData });
    }
    HostelUI.closeModal('roomModal');
    HostelUI.showToast('Success', roomId ? `Room ${roomData.roomNumber} updated.` : `Room ${roomData.roomNumber} created.`, 'success');
    await loadRooms();
    HostelUI.updateNavBadges();
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
  } finally {
    if (saveBtn) saveBtn.disabled = false;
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

window.viewRoomDetails = async function (roomId) {
  const detailsBody = document.getElementById('roomDetailsModalBody');
  if (detailsBody) HostelUI.showLoading(detailsBody, 'Loading room occupancy & beds...');
  HostelUI.openModal('roomDetailsModal');

  try {
    const [roomRes, stuRes] = await Promise.all([
      HostelAPI.request(`/api/rooms/${roomId}`),
      HostelAPI.request('/api/students')
    ]);
    const room = roomRes.data;
    const activeStudents = (stuRes.data || []).filter((s) => s.status === 'Active' && Number(s.roomId) !== Number(room.id));
    const occupants = room.occupants || [];
    const beds = room.beds || [];

    if (detailsBody) {
      detailsBody.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 14px; margin-bottom: 16px;">
          <div>
            <h2 style="font-size: 22px; font-weight: 700;">Room ${HostelUtils.escapeHTML(room.roomNumber)}</h2>
            <div class="text-muted" style="font-size: 13px;">Block ${HostelUtils.escapeHTML(room.block)} • Floor ${room.floor} • ${HostelUtils.escapeHTML(room.type)} Room</div>
          </div>
          <span class="badge ${room.status === 'Occupied' ? 'badge-danger' : (room.status === 'Available' ? 'badge-success' : 'badge-warning')}">${HostelUtils.escapeHTML(room.status)}</span>
        </div>

        <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 20px;">
          <div class="card" style="padding: 12px; text-align: center;">
            <div class="text-muted" style="font-size: 11px;">TOTAL CAPACITY</div>
            <div style="font-size: 18px; font-weight: 700;">${room.capacity} Beds</div>
          </div>
          <div class="card" style="padding: 12px; text-align: center;">
            <div class="text-muted" style="font-size: 11px;">OCCUPIED</div>
            <div style="font-size: 18px; font-weight: 700; color: var(--color-danger);">${room.occupied} Beds</div>
          </div>
          <div class="card" style="padding: 12px; text-align: center;">
            <div class="text-muted" style="font-size: 11px;">AVAILABLE</div>
            <div style="font-size: 18px; font-weight: 700; color: var(--color-success);">${Math.max(0, room.capacity - room.occupied)} Beds</div>
          </div>
        </div>

        <div class="card" style="padding: 16px; margin-bottom: 20px;">
          <h4 style="font-size: 14px; font-weight: 700; margin-bottom: 12px;">Bed Allocation Map (${occupants.length}/${room.capacity})</h4>
          ${beds.map((b) => `
            <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--border-color);">
              <div style="display: flex; align-items: center; gap: 10px;">
                <span class="badge ${b.isOccupied ? 'badge-danger' : 'badge-success'}">${HostelUtils.escapeHTML(b.bedLabel)}</span>
                ${b.occupant ? `
                  <div>
                    <div class="font-semibold">${HostelUtils.escapeHTML(b.occupant.name)}</div>
                    <div class="text-muted" style="font-size: 11px;">${HostelUtils.escapeHTML(b.occupant.rollNo)} • ${HostelUtils.escapeHTML(b.occupant.course || 'Student')}</div>
                  </div>
                ` : '<span class="text-muted" style="font-size: 13px;">Available for allocation</span>'}
              </div>
              ${b.occupant ? `<div style="font-size: 12px;">${HostelUtils.escapeHTML(b.occupant.phone || '—')}</div>` : ''}
            </div>
          `).join('')}
        </div>

        ${room.availableBeds > 0 && room.status !== 'Maintenance' ? `
          <div class="card" style="padding: 16px; margin-bottom: 20px;">
            <h4 style="font-size: 14px; font-weight: 700; margin-bottom: 10px;">Assign or Transfer Student to Room ${HostelUtils.escapeHTML(room.roomNumber)}</h4>
            <div style="display: flex; gap: 10px; align-items: center; flex-wrap: wrap;">
              <select class="form-control" id="assignRoomStudentSelect" style="flex: 1; min-width: 220px;">
                <option value="">-- Select Student --</option>
                ${activeStudents.map((s) => `<option value="${s.id}">${HostelUtils.escapeHTML(s.name)} (${HostelUtils.escapeHTML(s.rollNo)}) - Currently: ${HostelUtils.escapeHTML(s.roomNumber || 'Unassigned')}</option>`).join('')}
              </select>
              <button type="button" class="btn btn-primary btn-sm" onclick="assignStudentToRoom(${room.id})">Assign Bed</button>
            </div>
          </div>
        ` : ''}

        <div class="card" style="padding: 16px;">
          <h4 style="font-size: 14px; font-weight: 700; margin-bottom: 8px;">Room Amenities</h4>
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            ${(room.amenities && room.amenities.length) ? room.amenities.map((a) => `
              <span class="badge badge-neutral">${HostelUtils.escapeHTML(a)}</span>
            `).join('') : '<span class="text-muted" style="font-size: 13px;">Standard amenities included.</span>'}
          </div>
        </div>
      `;
    }
  } catch (err) {
    if (detailsBody) detailsBody.innerHTML = `<div class="text-danger">${HostelUtils.escapeHTML(err.message)}</div>`;
    HostelUI.showToast('Error', err.message, 'error');
  }
};

window.assignStudentToRoom = async function (roomId) {
  const select = document.getElementById('assignRoomStudentSelect');
  const studentId = select ? parseInt(select.value, 10) : 0;
  if (!studentId) {
    HostelUI.showToast('Validation', 'Please select a student to assign.', 'warning');
    return;
  }

  try {
    await HostelAPI.request(`/api/rooms/${roomId}/assign`, {
      method: 'POST',
      body: { studentId }
    });
    HostelUI.showToast('Bed Assigned', 'Student room allocation updated.', 'success');
    await Promise.all([loadRooms(), window.viewRoomDetails(roomId)]);
    HostelUI.updateNavBadges();
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
  }
};

window.confirmDeleteRoom = function (roomId) {
  const room = currentRooms.find((r) => Number(r.id) === Number(roomId));
  if (!room) return;
  const roomNumber = room.roomNumber;

  if (room.occupied > 0) {
    HostelUI.showToast(
      'Deletion Blocked',
      `Room ${roomNumber} currently has ${room.occupied} occupant(s). You must reassign or remove occupants before deleting this room.`,
      'error',
      5000
    );
    return;
  }

  HostelUI.showConfirm({
    title: 'Delete Room',
    message: `Are you sure you want to delete Room ${roomNumber}?`,
    confirmText: 'Delete Room',
    confirmVariant: 'btn-danger',
    onConfirm: async () => {
      try {
        await HostelAPI.request(`/api/rooms/${roomId}`, { method: 'DELETE' });
        HostelUI.showToast('Room Deleted', `Room ${roomNumber} was successfully removed.`, 'info');
        await loadRooms();
        HostelUI.updateNavBadges();
      } catch (err) {
        HostelUI.showToast('Error', err.message, 'error');
      }
    }
  });
};

function exportRoomsToCSV() {
  HostelUtils.exportToCSV('hostel_rooms_export.csv', currentRooms, {
    roomNumber: 'Room Number',
    block: 'Block',
    floor: 'Floor',
    type: 'Type',
    capacity: 'Capacity',
    occupied: 'Occupied Beds',
    status: 'Status',
    pricePerSem: 'Fee Per Semester (INR)'
  });
}
