/**
 * HostelOS - Reports & Analytics Controller
 * PostgreSQL API backed 8 Live Data Reports, Date & Text Filtering, Sorting, SVG Charts, CSV/JSON Export, Print
 */

let currentReportType = 'students';
let reportData = [];
let filteredReportData = [];
let currentPage = 1;
let pageSize = 15;
let reportSortColumn = '';
let reportSortDirection = 'asc';

document.addEventListener('DOMContentLoaded', async () => {
  const user = await HostelAPI.requireAuth({ adminOnly: true });
  if (!user) return;
  setupEventListeners();
  await loadReport('students');
});

function setupEventListeners() {
  const reportSelect = document.getElementById('reportTypeSelect');
  if (reportSelect) {
    reportSelect.addEventListener('change', (e) => {
      currentReportType = e.target.value;
      reportSortColumn = '';
      reportSortDirection = 'asc';
      loadReport(currentReportType);
    });
  }

  const searchInput = document.getElementById('reportSearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', HostelUtils.debounce(() => {
      currentPage = 1;
      filterAndRenderReport();
    }, 200));
  }

  const startDateInput = document.getElementById('reportStartDate');
  const endDateInput = document.getElementById('reportEndDate');
  if (startDateInput) {
    startDateInput.addEventListener('change', () => {
      currentPage = 1;
      filterAndRenderReport();
    });
  }
  if (endDateInput) {
    endDateInput.addEventListener('change', () => {
      currentPage = 1;
      filterAndRenderReport();
    });
  }

  const clearBtn = document.getElementById('clearReportFiltersBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      if (startDateInput) startDateInput.value = '';
      if (endDateInput) endDateInput.value = '';
      reportSortColumn = '';
      reportSortDirection = 'asc';
      currentPage = 1;
      filterAndRenderReport();
    });
  }

  const exportCsvBtn = document.getElementById('exportReportCsvBtn');
  if (exportCsvBtn) exportCsvBtn.addEventListener('click', exportCurrentReportCSV);

  const exportJsonBtn = document.getElementById('exportReportJsonBtn');
  if (exportJsonBtn) exportJsonBtn.addEventListener('click', exportCurrentReportJSON);

  const printBtn = document.getElementById('printReportBtn');
  if (printBtn) printBtn.addEventListener('click', () => window.print());
}

async function loadReport(type) {
  currentPage = 1;
  safeSetText('printReportDate', new Date().toLocaleDateString('en-IN', {
    day: '2-digit', month: 'long', year: 'numeric'
  }));

  const tbody = document.getElementById('reportTableBody');
  if (tbody) HostelUI.showLoading(tbody, 'Generating report from PostgreSQL...');

  try {
    const res = await HostelAPI.request(`/api/reports/${type}`);
    reportData = res.data.records || [];

    switch (type) {
      case 'students': renderStudentReportHeader(); break;
      case 'occupancy': renderOccupancyReportHeader(); break;
      case 'available_rooms': renderAvailableRoomsReportHeader(); break;
      case 'fee_collection': renderFeeCollectionReportHeader(); break;
      case 'pending_fees': renderPendingFeesReportHeader(); break;
      case 'mess': renderMessAttendanceReportHeader(); break;
      case 'visitors': renderVisitorReportHeader(); break;
      case 'complaints': renderComplaintReportHeader(); break;
    }

    filterAndRenderReport();
  } catch (err) {
    HostelUI.showToast('Report Error', err.message, 'error');
    if (tbody) tbody.innerHTML = '';
  }
}

function renderStudentReportHeader() {
  safeSetText('reportTitleHeading', 'Student Directory & Room Allocation Report');
  safeSetText('reportSubHeading', 'Comprehensive list of all registered students, contact data, and active room assignments.');

  const activeCount = reportData.filter((s) => s.status === 'Active').length;
  renderSummaryMetrics([
    { label: 'Total Students', value: reportData.length },
    { label: 'Active Students', value: activeCount, color: 'text-success' },
    { label: 'Rooms Allocated', value: reportData.filter((s) => s.roomId).length }
  ]);

  renderReportChart('bar', {
    labels: ['Active', 'Graduated / Alumni', 'Inactive'],
    data: [
      activeCount,
      reportData.filter((s) => s.status === 'Graduated').length,
      reportData.filter((s) => s.status !== 'Active' && s.status !== 'Graduated').length
    ]
  });
}

function renderOccupancyReportHeader() {
  safeSetText('reportTitleHeading', 'Room Occupancy & Capacity Report');
  safeSetText('reportSubHeading', 'Overview of room distribution, total capacity, occupied beds, and block-level stats.');

  let totalBeds = 0, occupiedBeds = 0;
  reportData.forEach((r) => { totalBeds += r.capacity; occupiedBeds += r.occupied; });
  const rate = totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 100) : 0;

  renderSummaryMetrics([
    { label: 'Total Rooms', value: reportData.length },
    { label: 'Total Bed Capacity', value: totalBeds },
    { label: 'Occupied Beds', value: occupiedBeds, color: 'text-danger' },
    { label: 'Overall Occupancy Rate', value: `${rate}%`, color: 'text-primary' }
  ]);

  renderReportChart('donut', [
    { label: 'Occupied', value: occupiedBeds, color: '#ef4444' },
    { label: 'Vacant', value: Math.max(0, totalBeds - occupiedBeds), color: '#10b981' }
  ]);
}

function renderAvailableRoomsReportHeader() {
  safeSetText('reportTitleHeading', 'Available Rooms & Vacancy Report');
  safeSetText('reportSubHeading', 'List of all rooms with immediate bed vacancy available for new student admissions.');

  let freeBeds = 0;
  reportData.forEach((r) => { freeBeds += (r.capacity - r.occupied); });

  renderSummaryMetrics([
    { label: 'Available Rooms', value: reportData.length, color: 'text-success' },
    { label: 'Vacant Beds Ready', value: freeBeds, color: 'text-primary' }
  ]);

  renderReportChart('bar', {
    labels: reportData.map((r) => 'Rm ' + r.roomNumber),
    data: reportData.map((r) => (r.capacity - r.occupied))
  });
}

function renderFeeCollectionReportHeader() {
  safeSetText('reportTitleHeading', 'Fee Collection & Audit Report');
  safeSetText('reportSubHeading', 'Detailed breakdown of all hostel fee collections, payment methods, and timestamps.');

  const totalCollected = reportData.reduce((acc, p) => acc + p.amount, 0);
  renderSummaryMetrics([
    { label: 'Total Transactions', value: reportData.length },
    { label: 'Total Revenue Collected', value: HostelUtils.formatCurrency(totalCollected), color: 'text-success' }
  ]);

  let cash = 0, online = 0;
  reportData.forEach((p) => { if (p.method === 'Cash') cash += p.amount; else online += p.amount; });

  renderReportChart('donut', [
    { label: 'Digital / Bank / UPI', value: online, color: '#4f46e5' },
    { label: 'Cash Counter', value: cash, color: '#10b981' }
  ]);
}

function renderPendingFeesReportHeader() {
  safeSetText('reportTitleHeading', 'Outstanding & Overdue Fees Defaulters Report');
  safeSetText('reportSubHeading', 'List of all student invoices with remaining outstanding balance or overdue payment dates.');

  const totalOutstanding = reportData.reduce((acc, f) => acc + f.balance, 0);
  const overdueCount = reportData.filter((f) => f.status === 'Overdue').length;

  renderSummaryMetrics([
    { label: 'Pending Invoices', value: reportData.length, color: 'text-warning' },
    { label: 'Total Outstanding Amount', value: HostelUtils.formatCurrency(totalOutstanding), color: 'text-danger' },
    { label: 'Overdue Accounts', value: overdueCount, color: 'text-danger' }
  ]);

  renderReportChart('bar', {
    labels: reportData.slice(0, 6).map((f) => f.studentName.split(' ')[0]),
    data: reportData.slice(0, 6).map((f) => Math.round(f.balance / 1000))
  });
}

function renderMessAttendanceReportHeader() {
  safeSetText('reportTitleHeading', 'Mess Attendance & Meal Consumption Report');
  safeSetText('reportSubHeading', 'Daily attendance records across Breakfast, Lunch, Snacks, and Dinner.');

  const present = reportData.filter((a) => a.status === 'Present').length;
  const absent = reportData.filter((a) => a.status === 'Absent').length;

  renderSummaryMetrics([
    { label: 'Total Recorded Logs', value: reportData.length },
    { label: 'Present Count', value: present, color: 'text-success' },
    { label: 'Absent Count', value: absent, color: 'text-danger' }
  ]);

  renderReportChart('donut', [
    { label: 'Present', value: present, color: '#10b981' },
    { label: 'Absent', value: absent, color: '#ef4444' }
  ]);
}

function renderVisitorReportHeader() {
  safeSetText('reportTitleHeading', 'Hostel Visitor Gate Log Report');
  safeSetText('reportSubHeading', 'Gate security log of all parent and guardian visitations with check-in and check-out logs.');

  const inCampus = reportData.filter((v) => v.status === 'In Campus').length;
  const checkedOut = reportData.filter((v) => v.status === 'Checked Out').length;

  renderSummaryMetrics([
    { label: 'Total Visitors Logged', value: reportData.length },
    { label: 'Currently In Campus', value: inCampus, color: 'text-warning' },
    { label: 'Completed Visits', value: checkedOut, color: 'text-success' }
  ]);

  renderReportChart('donut', [
    { label: 'In Campus', value: inCampus, color: '#f59e0b' },
    { label: 'Checked Out', value: checkedOut, color: '#10b981' }
  ]);
}

function renderComplaintReportHeader() {
  safeSetText('reportTitleHeading', 'Maintenance Complaints & SLA Resolution Report');
  safeSetText('reportSubHeading', 'Summary of all reported hostel maintenance issues, current progress status, and resolution details.');

  const resolved = reportData.filter((c) => c.status === 'Resolved').length;
  const active = reportData.filter((c) => c.status !== 'Resolved').length;

  renderSummaryMetrics([
    { label: 'Total Complaints', value: reportData.length },
    { label: 'Resolved Tickets', value: resolved, color: 'text-success' },
    { label: 'Active / In Progress', value: active, color: 'text-danger' }
  ]);

  renderReportChart('bar', {
    labels: ['Electrical', 'Plumbing', 'Wi-Fi', 'Cleanliness', 'Other'],
    data: [
      reportData.filter((c) => c.category === 'Electrical').length,
      reportData.filter((c) => c.category === 'Plumbing').length,
      reportData.filter((c) => c.category.includes('Wi-Fi')).length,
      reportData.filter((c) => c.category === 'Cleanliness').length,
      reportData.filter((c) => !['Electrical', 'Plumbing', 'Cleanliness'].includes(c.category) && !c.category.includes('Wi-Fi')).length
    ]
  });
}

function renderSummaryMetrics(metrics = []) {
  const container = document.getElementById('reportSummaryCardsContainer');
  if (!container) return;
  container.innerHTML = metrics.map((m) => `
    <div class="card" style="padding: 16px; min-width: 160px; flex: 1;">
      <div class="text-muted" style="font-size: 11px; text-transform: uppercase; font-weight: 700; margin-bottom: 4px;">${HostelUtils.escapeHTML(m.label)}</div>
      <div style="font-size: 24px; font-weight: 800;" class="${m.color || ''}">${HostelUtils.escapeHTML(m.value)}</div>
    </div>
  `).join('');
}

function renderReportChart(chartType, chartData) {
  const container = document.getElementById('reportChartContainer');
  if (!container) return;
  if (chartType === 'donut') {
    HostelUtils.renderDonutChart('reportChartContainer', { items: chartData, size: 200 });
  } else {
    HostelUtils.renderBarChart('reportChartContainer', {
      labels: chartData.labels,
      data: chartData.data,
      height: 200,
      color: '#4f46e5'
    });
  }
}

function filterAndRenderReport() {
  const search = (document.getElementById('reportSearchInput')?.value || '').trim().toLowerCase();
  const startDate = document.getElementById('reportStartDate')?.value || '';
  const endDate = document.getElementById('reportEndDate')?.value || '';

  filteredReportData = reportData.filter((item) => {
    if (startDate || endDate) {
      let itemDate = '';
      if (currentReportType === 'students') itemDate = item.admissionDate || '';
      else if (currentReportType === 'fee_collection') itemDate = item.date || '';
      else if (currentReportType === 'pending_fees') itemDate = item.dueDate || '';
      else if (currentReportType === 'mess') itemDate = item.date || '';
      else if (currentReportType === 'visitors') itemDate = String(item.checkInTime || '').slice(0, 10);
      else if (currentReportType === 'complaints') itemDate = String(item.createdAt || '').slice(0, 10);

      if (itemDate) {
        if (startDate && itemDate < startDate) return false;
        if (endDate && itemDate > endDate) return false;
      }
    }

    if (search) {
      const str = JSON.stringify(item).toLowerCase();
      if (!str.includes(search)) return false;
    }
    return true;
  });

  if (reportSortColumn) {
    filteredReportData.sort((a, b) => {
      let valA = a[reportSortColumn] ?? '';
      let valB = b[reportSortColumn] ?? '';
      if (typeof valA === 'string') valA = valA.toLowerCase();
      if (typeof valB === 'string') valB = valB.toLowerCase();
      if (valA < valB) return reportSortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return reportSortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }

  renderReportTable();
}

window.sortReportTable = function (col) {
  if (reportSortColumn === col) reportSortDirection = reportSortDirection === 'asc' ? 'desc' : 'asc';
  else { reportSortColumn = col; reportSortDirection = 'asc'; }
  filterAndRenderReport();
};

function getSortHeader(columnKey, label) {
  let indicator = '↕';
  let activeClass = '';
  if (reportSortColumn === columnKey) {
    indicator = reportSortDirection === 'asc' ? '↑' : '↓';
    activeClass = 'active-sort';
  }
  return `<th class="sortable ${activeClass}" onclick="sortReportTable('${columnKey}')" style="cursor: pointer;">${label} ${indicator}</th>`;
}

function renderReportTable() {
  const thead = document.getElementById('reportTableHead');
  const tbody = document.getElementById('reportTableBody');
  const paginationInfo = document.getElementById('reportPaginationInfo');
  if (!thead || !tbody) return;

  const pagination = HostelUtils.paginate(filteredReportData, currentPage, pageSize);
  currentPage = pagination.page;

  if (currentReportType === 'students') {
    thead.innerHTML = `<tr>${getSortHeader('rollNo', 'Roll No')}${getSortHeader('name', 'Student Name')}${getSortHeader('course', 'Course & Year')}${getSortHeader('roomNumber', 'Room')}${getSortHeader('phone', 'Phone')}${getSortHeader('admissionDate', 'Admission Date')}${getSortHeader('status', 'Status')}</tr>`;
    tbody.innerHTML = pagination.items.map((s) => `
      <tr>
        <td class="font-bold">${HostelUtils.escapeHTML(s.rollNo)}</td>
        <td>${HostelUtils.escapeHTML(s.name)}</td>
        <td>${HostelUtils.escapeHTML(s.course)} (${HostelUtils.escapeHTML(s.year)})</td>
        <td>Room ${HostelUtils.escapeHTML(s.roomNumber || '—')}</td>
        <td>${HostelUtils.escapeHTML(s.phone)}</td>
        <td>${HostelUtils.formatDate(s.admissionDate)}</td>
        <td><span class="badge ${s.status === 'Active' ? 'badge-success' : 'badge-neutral'}">${HostelUtils.escapeHTML(s.status)}</span></td>
      </tr>
    `).join('');
  } else if (currentReportType === 'occupancy' || currentReportType === 'available_rooms') {
    thead.innerHTML = `<tr>${getSortHeader('roomNumber', 'Room Number')}${getSortHeader('block', 'Block & Floor')}${getSortHeader('type', 'Type')}${getSortHeader('capacity', 'Capacity')}${getSortHeader('occupied', 'Occupied Beds')}<th>Available Beds</th>${getSortHeader('pricePerSem', 'Fee / Sem')}${getSortHeader('status', 'Status')}</tr>`;
    tbody.innerHTML = pagination.items.map((r) => `
      <tr>
        <td class="font-bold">Room ${HostelUtils.escapeHTML(r.roomNumber)}</td>
        <td>Block ${HostelUtils.escapeHTML(r.block)} - Floor ${r.floor}</td>
        <td>${HostelUtils.escapeHTML(r.type)}</td>
        <td>${r.capacity} Beds</td>
        <td><strong>${r.occupied}</strong></td>
        <td><strong class="text-success">${Math.max(0, r.capacity - r.occupied)}</strong></td>
        <td>${HostelUtils.formatCurrency(r.pricePerSem)}</td>
        <td><span class="badge ${r.status === 'Occupied' ? 'badge-danger' : (r.status === 'Available' ? 'badge-success' : 'badge-warning')}">${HostelUtils.escapeHTML(r.status)}</span></td>
      </tr>
    `).join('');
  } else if (currentReportType === 'fee_collection') {
    thead.innerHTML = `<tr>${getSortHeader('invoiceNo', 'Invoice No')}${getSortHeader('studentName', 'Student Name')}${getSortHeader('studentRoll', 'Roll No')}${getSortHeader('amount', 'Amount Paid')}${getSortHeader('date', 'Payment Date')}${getSortHeader('method', 'Method')}${getSortHeader('transactionId', 'Transaction ID')}</tr>`;
    tbody.innerHTML = pagination.items.map((p) => `
      <tr>
        <td class="font-bold">${HostelUtils.escapeHTML(p.invoiceNo)}</td>
        <td>${HostelUtils.escapeHTML(p.studentName)}</td>
        <td>${HostelUtils.escapeHTML(p.studentRoll)}</td>
        <td class="font-bold text-success">${HostelUtils.formatCurrency(p.amount)}</td>
        <td>${HostelUtils.formatDate(p.date)}</td>
        <td><span class="badge badge-info">${HostelUtils.escapeHTML(p.method)}</span></td>
        <td>${HostelUtils.escapeHTML(p.transactionId || '—')}</td>
      </tr>
    `).join('');
  } else if (currentReportType === 'pending_fees') {
    thead.innerHTML = `<tr>${getSortHeader('invoiceNo', 'Invoice No')}${getSortHeader('studentName', 'Student Name')}${getSortHeader('studentRoll', 'Roll No')}${getSortHeader('totalAmount', 'Total Amount')}${getSortHeader('paidAmount', 'Paid')}${getSortHeader('balance', 'Outstanding Balance')}${getSortHeader('dueDate', 'Due Date')}${getSortHeader('status', 'Status')}</tr>`;
    tbody.innerHTML = pagination.items.map((f) => `
      <tr>
        <td class="font-bold">${HostelUtils.escapeHTML(f.invoiceNo)}</td>
        <td>${HostelUtils.escapeHTML(f.studentName)}</td>
        <td>${HostelUtils.escapeHTML(f.studentRoll)}</td>
        <td>${HostelUtils.formatCurrency(f.totalAmount)}</td>
        <td class="text-success">${HostelUtils.formatCurrency(f.paidAmount)}</td>
        <td class="font-bold text-danger">${HostelUtils.formatCurrency(f.balance)}</td>
        <td>${HostelUtils.formatDate(f.dueDate)}</td>
        <td><span class="badge ${f.status === 'Overdue' ? 'badge-danger' : 'badge-warning'}">${HostelUtils.escapeHTML(f.status)}</span></td>
      </tr>
    `).join('');
  } else if (currentReportType === 'mess') {
    thead.innerHTML = `<tr>${getSortHeader('date', 'Date')}${getSortHeader('mealType', 'Meal')}${getSortHeader('studentName', 'Student Name')}${getSortHeader('studentRoll', 'Roll No')}${getSortHeader('status', 'Status')}</tr>`;
    tbody.innerHTML = pagination.items.map((a) => `
      <tr>
        <td>${HostelUtils.formatDate(a.date)}</td>
        <td>${HostelUtils.escapeHTML(a.mealType)}</td>
        <td>${HostelUtils.escapeHTML(a.studentName)}</td>
        <td>${HostelUtils.escapeHTML(a.studentRoll)}</td>
        <td><span class="badge ${a.status === 'Present' ? 'badge-success' : 'badge-danger'}">${HostelUtils.escapeHTML(a.status)}</span></td>
      </tr>
    `).join('');
  } else if (currentReportType === 'visitors') {
    thead.innerHTML = `<tr>${getSortHeader('visitorName', 'Visitor Name')}${getSortHeader('phone', 'Phone')}${getSortHeader('studentName', 'Visiting Student')}${getSortHeader('relation', 'Relationship')}${getSortHeader('purpose', 'Purpose')}${getSortHeader('checkInTime', 'Check-In')}${getSortHeader('checkOutTime', 'Check-Out')}${getSortHeader('status', 'Status')}</tr>`;
    tbody.innerHTML = pagination.items.map((v) => `
      <tr>
        <td class="font-bold">${HostelUtils.escapeHTML(v.visitorName)}</td>
        <td>${HostelUtils.escapeHTML(v.phone)}</td>
        <td>${HostelUtils.escapeHTML(v.studentName)} (${HostelUtils.escapeHTML(v.studentRoll)})</td>
        <td>${HostelUtils.escapeHTML(v.relation)}</td>
        <td>${HostelUtils.escapeHTML(v.purpose)}</td>
        <td>${HostelUtils.formatDateTime(v.checkInTime)}</td>
        <td>${v.checkOutTime ? HostelUtils.formatDateTime(v.checkOutTime) : '—'}</td>
        <td><span class="badge ${v.status === 'In Campus' ? 'badge-warning' : 'badge-success'}">${HostelUtils.escapeHTML(v.status)}</span></td>
      </tr>
    `).join('');
  } else if (currentReportType === 'complaints') {
    thead.innerHTML = `<tr>${getSortHeader('ticketNo', 'Ticket No')}${getSortHeader('title', 'Title')}${getSortHeader('category', 'Category')}${getSortHeader('studentName', 'Student')}${getSortHeader('priority', 'Priority')}${getSortHeader('status', 'Status')}${getSortHeader('assignedTo', 'Assigned To')}${getSortHeader('createdAt', 'Date Reported')}</tr>`;
    tbody.innerHTML = pagination.items.map((c) => `
      <tr>
        <td class="font-bold">${HostelUtils.escapeHTML(c.ticketNo)}</td>
        <td>${HostelUtils.escapeHTML(c.title)}</td>
        <td>${HostelUtils.escapeHTML(c.category)}</td>
        <td>${HostelUtils.escapeHTML(c.studentName)}</td>
        <td>${HostelUtils.escapeHTML(c.priority)}</td>
        <td><span class="badge ${c.status === 'Resolved' ? 'badge-success' : 'badge-warning'}">${HostelUtils.escapeHTML(c.status)}</span></td>
        <td>${HostelUtils.escapeHTML(c.assignedTo || 'Unassigned')}</td>
        <td>${HostelUtils.formatDate(c.createdAt)}</td>
      </tr>
    `).join('');
  }

  if (paginationInfo) {
    paginationInfo.textContent = `Showing ${pagination.startIndex} to ${pagination.endIndex} of ${pagination.totalItems} records`;
  }
  renderPaginationControls(pagination);
}

function renderPaginationControls(pagination) {
  const container = document.getElementById('reportPaginationControls');
  if (!container) return;

  let html = `<button class="pagination-btn" ${pagination.page === 1 ? 'disabled' : ''} onclick="goToReportPage(${pagination.page - 1})">&laquo;</button>`;
  for (let i = 1; i <= pagination.totalPages; i++) {
    if (i === 1 || i === pagination.totalPages || (i >= pagination.page - 1 && i <= pagination.page + 1)) {
      html += `<button class="pagination-btn ${i === pagination.page ? 'active' : ''}" onclick="goToReportPage(${i})">${i}</button>`;
    }
  }
  html += `<button class="pagination-btn" ${pagination.page === pagination.totalPages ? 'disabled' : ''} onclick="goToReportPage(${pagination.page + 1})">&raquo;</button>`;
  container.innerHTML = html;
}

window.goToReportPage = function (page) {
  currentPage = page;
  renderReportTable();
};

function safeSetText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function exportCurrentReportCSV() {
  if (!filteredReportData.length) {
    HostelUI.showToast('Notice', 'No report data to export.', 'warning');
    return;
  }
  const headers = {};
  Object.keys(filteredReportData[0]).forEach((k) => { headers[k] = k.toUpperCase(); });
  HostelUtils.exportToCSV(`report_${currentReportType}_${Date.now()}.csv`, filteredReportData, headers);
}

function exportCurrentReportJSON() {
  if (!filteredReportData.length) {
    HostelUI.showToast('Notice', 'No report data to export.', 'warning');
    return;
  }
  HostelUtils.downloadJSON(`report_${currentReportType}_${Date.now()}.json`, filteredReportData);
}
