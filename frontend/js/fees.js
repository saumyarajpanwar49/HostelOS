/**
 * HostelOS - Fees Management Controller
 * PostgreSQL API backed Invoicing, Partial Payments, Outstanding Balances, Official Receipts, CSV Export
 */

let currentUser = null;
let currentFees = [];
let currentStudents = [];
let filteredFees = [];
let currentPage = 1;
let pageSize = 10;

document.addEventListener('DOMContentLoaded', async () => {
  currentUser = await HostelAPI.requireAuth();
  if (!currentUser) return;

  if (currentUser.role !== 'Admin') {
    const addBtn = document.getElementById('addFeeInvoiceBtn');
    if (addBtn) addBtn.style.display = 'none';
  }

  setupEventListeners();
  await loadFees();
  if (currentUser.role === 'Admin') {
    await loadStudentsDropdown();
  }
});

async function loadFees() {
  const tbody = document.getElementById('feesTableBody');
  if (tbody) HostelUI.showLoading(tbody, 'Loading fee records...');

  try {
    const res = await HostelAPI.request('/api/fees');
    currentFees = res.data || [];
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
  const searchInput = document.getElementById('feeSearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', HostelUtils.debounce(() => {
      currentPage = 1;
      applyFiltersAndRender();
    }, 250));
  }

  const statusFilter = document.getElementById('feeStatusFilter');
  if (statusFilter) {
    statusFilter.addEventListener('change', () => {
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const clearBtn = document.getElementById('clearFeeFiltersBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      if (statusFilter) statusFilter.value = 'all';
      currentPage = 1;
      applyFiltersAndRender();
    });
  }

  const pageSizeSelect = document.getElementById('feePageSize');
  if (pageSizeSelect) {
    pageSizeSelect.addEventListener('change', (e) => {
      pageSize = parseInt(e.target.value, 10) || 10;
      currentPage = 1;
      renderTable();
    });
  }

  const addBtn = document.getElementById('addFeeInvoiceBtn');
  if (addBtn) addBtn.addEventListener('click', () => openFeeFormModal());

  const feeForm = document.getElementById('feeForm');
  if (feeForm) feeForm.addEventListener('submit', handleFeeFormSubmit);

  const paymentForm = document.getElementById('recordPaymentForm');
  if (paymentForm) paymentForm.addEventListener('submit', handlePaymentFormSubmit);

  const exportBtn = document.getElementById('exportFeesCSV');
  if (exportBtn) exportBtn.addEventListener('click', exportFeesToCSV);
}

function populateStudentDropdown(selectedStudentId = null) {
  const studentSelect = document.getElementById('feeStudentId');
  if (!studentSelect) return;

  studentSelect.innerHTML = '<option value="">-- Select Student --</option>';
  currentStudents.forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = `${s.name} (${s.rollNo}) - Room ${s.roomNumber || 'Unassigned'}`;
    if (Number(s.id) === Number(selectedStudentId)) opt.selected = true;
    studentSelect.appendChild(opt);
  });
}

function applyFiltersAndRender() {
  const searchTerm = (document.getElementById('feeSearchInput')?.value || '').trim().toLowerCase();
  const statusVal = document.getElementById('feeStatusFilter')?.value || 'all';

  filteredFees = currentFees.filter((f) => {
    const matchSearch = !searchTerm ||
      (f.studentName && f.studentName.toLowerCase().includes(searchTerm)) ||
      (f.studentRoll && f.studentRoll.toLowerCase().includes(searchTerm)) ||
      (f.invoiceNo && f.invoiceNo.toLowerCase().includes(searchTerm));

    const matchStatus = statusVal === 'all' || f.status.toLowerCase() === statusVal.toLowerCase();
    return matchSearch && matchStatus;
  });

  updateFeeSummaryCards();
  renderTable();
}

function updateFeeSummaryCards() {
  let totalBilled = 0;
  let totalCollected = 0;
  let pendingFees = 0;
  let overdueCount = 0;

  currentFees.forEach((f) => {
    totalBilled += f.totalAmount;
    totalCollected += f.paidAmount;
    pendingFees += f.balance;
    if (f.status === 'Overdue') overdueCount++;
  });

  safeSetText('feeSummaryBilled', HostelUtils.formatCurrency(totalBilled));
  safeSetText('feeSummaryCollected', HostelUtils.formatCurrency(totalCollected));
  safeSetText('feeSummaryPending', HostelUtils.formatCurrency(pendingFees));
  safeSetText('feeSummaryOverdue', `${overdueCount} Invoices`);
}

function safeSetText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function renderTable() {
  const tbody = document.getElementById('feesTableBody');
  const emptyState = document.getElementById('feesEmptyState');
  const paginationContainer = document.getElementById('feesPagination');
  const paginationInfo = document.getElementById('feesPaginationInfo');
  if (!tbody) return;

  const isAdmin = currentUser && currentUser.role === 'Admin';
  const pagination = HostelUtils.paginate(filteredFees, currentPage, pageSize);
  currentPage = pagination.page;

  if (pagination.totalItems === 0) {
    tbody.innerHTML = '';
    if (emptyState) emptyState.style.display = 'flex';
    if (paginationContainer) paginationContainer.style.display = 'none';
    return;
  }

  if (emptyState) emptyState.style.display = 'none';
  if (paginationContainer) paginationContainer.style.display = 'flex';

  tbody.innerHTML = pagination.items.map((f) => {
    let badgeClass = 'badge-neutral';
    if (f.status === 'Paid') badgeClass = 'badge-success';
    else if (f.status === 'Partial') badgeClass = 'badge-warning';
    else if (f.status === 'Overdue') badgeClass = 'badge-danger';
    else if (f.status === 'Pending') badgeClass = 'badge-info';

    return `
      <tr>
        <td class="font-bold">${HostelUtils.escapeHTML(f.invoiceNo)}</td>
        <td>
          <div class="font-semibold">${HostelUtils.escapeHTML(f.studentName)}</div>
          <div class="text-muted" style="font-size: 11px;">${HostelUtils.escapeHTML(f.studentRoll)}</div>
        </td>
        <td>${HostelUtils.escapeHTML(f.feeType)}</td>
        <td class="font-semibold">${HostelUtils.formatCurrency(f.totalAmount)}</td>
        <td class="font-semibold text-success">${HostelUtils.formatCurrency(f.paidAmount)}</td>
        <td class="font-semibold ${f.balance > 0 ? 'text-danger' : 'text-success'}">${HostelUtils.formatCurrency(f.balance)}</td>
        <td>${HostelUtils.formatDate(f.dueDate)}</td>
        <td><span class="badge ${badgeClass}"><span class="badge-dot"></span>${HostelUtils.escapeHTML(f.status)}</span></td>
        <td class="text-right">
          <div style="display: inline-flex; gap: 6px;">
            ${isAdmin && f.balance > 0 ? `<button class="btn btn-primary btn-sm" onclick="openRecordPaymentModal(${f.id})">Pay</button>` : ''}
            <button class="btn btn-secondary btn-sm" onclick="viewFeeReceipt(${f.id})">Receipt</button>
            ${isAdmin ? `
              <button class="btn btn-secondary btn-sm" onclick="openFeeFormModal(${f.id})">Edit</button>
              <button class="btn btn-outline-danger btn-sm" onclick="confirmDeleteFee(${f.id})">Delete</button>
            ` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');

  if (paginationInfo) {
    paginationInfo.textContent = `Showing ${pagination.startIndex} to ${pagination.endIndex} of ${pagination.totalItems} invoices`;
  }
  renderPaginationControls(pagination);
}

function renderPaginationControls(pagination) {
  const container = document.getElementById('feesPaginationControls');
  if (!container) return;

  let html = `<button class="pagination-btn" ${pagination.page === 1 ? 'disabled' : ''} onclick="goToFeePage(${pagination.page - 1})">&laquo;</button>`;
  for (let i = 1; i <= pagination.totalPages; i++) {
    if (i === 1 || i === pagination.totalPages || (i >= pagination.page - 1 && i <= pagination.page + 1)) {
      html += `<button class="pagination-btn ${i === pagination.page ? 'active' : ''}" onclick="goToFeePage(${i})">${i}</button>`;
    }
  }
  html += `<button class="pagination-btn" ${pagination.page === pagination.totalPages ? 'disabled' : ''} onclick="goToFeePage(${pagination.page + 1})">&raquo;</button>`;
  container.innerHTML = html;
}

window.goToFeePage = function (page) {
  currentPage = page;
  renderTable();
};

function openFeeFormModal(feeId = null) {
  const modal = document.getElementById('feeModal');
  const form = document.getElementById('feeForm');
  const title = document.getElementById('feeModalTitle');
  const payGroup = document.getElementById('feeInitialPaymentGroup');
  const methodGroup = document.getElementById('feeInitialMethodGroup');
  if (!modal || !form) return;

  form.reset();
  document.getElementById('feeId').value = '';

  if (feeId) {
    const fee = currentFees.find((f) => Number(f.id) === Number(feeId));
    if (!fee) return;
    if (title) title.textContent = `Edit Invoice ${fee.invoiceNo}`;
    document.getElementById('feeId').value = fee.id;
    populateStudentDropdown(fee.studentId);
    document.getElementById('feeTypeSelect').value = fee.feeType;
    document.getElementById('feeTotalAmount').value = fee.totalAmount;
    document.getElementById('feeDueDate').value = fee.dueDate;
    if (payGroup) payGroup.style.display = 'none';
    if (methodGroup) methodGroup.style.display = 'none';
  } else {
    if (title) title.textContent = 'Generate Student Fee Invoice';
    populateStudentDropdown();
    document.getElementById('feeDueDate').value = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
    if (payGroup) payGroup.style.display = 'block';
    if (methodGroup) methodGroup.style.display = 'block';
  }

  HostelUI.openModal('feeModal');
}
window.openFeeFormModal = openFeeFormModal;

async function handleFeeFormSubmit(e) {
  e.preventDefault();
  const feeId = document.getElementById('feeId').value || undefined;
  const totalAmount = parseFloat(document.getElementById('feeTotalAmount').value);
  const paidAmount = parseFloat(document.getElementById('feePaidAmount').value) || 0;

  if (!feeId && paidAmount < 0) {
    HostelUI.showToast('Validation Error', 'Paid amount cannot be negative.', 'warning');
    return;
  }
  if (!feeId && paidAmount > totalAmount) {
    HostelUI.showToast('Validation Error', 'Initial payment cannot exceed total fee amount.', 'warning');
    return;
  }

  const feeData = {
    studentId: parseInt(document.getElementById('feeStudentId').value, 10),
    feeType: document.getElementById('feeTypeSelect').value,
    totalAmount,
    dueDate: document.getElementById('feeDueDate').value
  };

  if (!feeId) {
    feeData.paidAmount = paidAmount;
    feeData.paymentMethod = document.getElementById('feeInitialPaymentMethod').value;
  }

  try {
    if (feeId) {
      await HostelAPI.request(`/api/fees/${feeId}`, { method: 'PUT', body: feeData });
    } else {
      await HostelAPI.request('/api/fees', { method: 'POST', body: feeData });
    }
    HostelUI.closeModal('feeModal');
    HostelUI.showToast('Success', feeId ? 'Fee invoice updated.' : 'New fee invoice generated.', 'success');
    await loadFees();
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
  }
}

window.openRecordPaymentModal = function (feeId) {
  const fee = currentFees.find((f) => Number(f.id) === Number(feeId));
  if (!fee) return;

  document.getElementById('paymentFeeId').value = fee.id;
  safeSetText('paymentModalStudent', `${fee.studentName} (${fee.studentRoll})`);
  safeSetText('paymentModalInvoice', fee.invoiceNo);
  safeSetText('paymentModalTotal', HostelUtils.formatCurrency(fee.totalAmount));
  safeSetText('paymentModalPaid', HostelUtils.formatCurrency(fee.paidAmount));
  safeSetText('paymentModalBalance', HostelUtils.formatCurrency(fee.balance));

  const amountInput = document.getElementById('paymentAmountInput');
  amountInput.value = fee.balance;
  amountInput.max = fee.balance;
  document.getElementById('paymentDateInput').value = new Date().toISOString().split('T')[0];

  HostelUI.openModal('recordPaymentModal');
};

async function handlePaymentFormSubmit(e) {
  e.preventDefault();
  const feeId = document.getElementById('paymentFeeId').value;
  const amount = parseFloat(document.getElementById('paymentAmountInput').value);
  const date = document.getElementById('paymentDateInput').value;
  const method = document.getElementById('paymentMethodSelect').value;
  const transactionId = document.getElementById('paymentTxnIdInput').value.trim();
  const notes = document.getElementById('paymentNotesInput').value.trim();

  try {
    await HostelAPI.request(`/api/fees/${feeId}/payments`, {
      method: 'POST',
      body: { amount, date, method, transactionId, notes }
    });
    HostelUI.closeModal('recordPaymentModal');
    HostelUI.showToast('Payment Recorded', `Received ₹${amount} successfully.`, 'success');
    await loadFees();
  } catch (err) {
    HostelUI.showToast('Error', err.message, 'error');
  }
}

window.viewFeeReceipt = async function (feeId) {
  const receiptBody = document.getElementById('feeReceiptModalBody');
  if (receiptBody) HostelUI.showLoading(receiptBody, 'Generating official receipt...');
  HostelUI.openModal('feeReceiptModal');

  try {
    const res = await HostelAPI.request(`/api/fees/${feeId}/receipt`);
    const fee = res.data.invoice;

    const paymentsHtml = (fee.payments && fee.payments.length) ? fee.payments.map((p, idx) => `
      <div class="payment-history-item">
        <div>
          <div class="font-semibold">Payment #${idx + 1} - ${HostelUtils.formatCurrency(p.amount)}</div>
          <div class="text-muted" style="font-size: 11px;">${HostelUtils.escapeHTML(p.method)} • Ref: ${HostelUtils.escapeHTML(p.transactionId || 'N/A')} • ${HostelUtils.formatDate(p.date)}</div>
        </div>
        <span class="badge badge-success">Completed</span>
      </div>
    `).join('') : '<div class="text-muted text-center py-2" style="font-size: 13px;">No payments recorded yet.</div>';

    receiptBody.innerHTML = `
      <div class="fee-receipt">
        <div class="receipt-header">
          <h2 style="font-size: 20px; font-weight: 800; color: var(--color-primary);">HOSTEL MANAGEMENT SYSTEM</h2>
          <div class="text-muted" style="font-size: 12px;">Official Fee Receipt & Payment Audit</div>
        </div>

        <div style="display: flex; justify-content: space-between; margin-bottom: 16px; font-size: 13px;">
          <div>
            <div><strong>Student:</strong> ${HostelUtils.escapeHTML(fee.studentName)}</div>
            <div><strong>Roll No:</strong> ${HostelUtils.escapeHTML(fee.studentRoll)}</div>
          </div>
          <div style="text-align: right;">
            <div><strong>Invoice No:</strong> ${HostelUtils.escapeHTML(fee.invoiceNo)}</div>
            <div><strong>Due Date:</strong> ${HostelUtils.formatDate(fee.dueDate)}</div>
          </div>
        </div>

        <div class="card" style="padding: 14px; margin-bottom: 16px; background-color: var(--bg-subtle);">
          <div style="display: flex; justify-content: space-between; margin-bottom: 6px; font-size: 14px;">
            <span>Fee Description:</span>
            <strong>${HostelUtils.escapeHTML(fee.feeType)}</strong>
          </div>
          <div style="display: flex; justify-content: space-between; margin-bottom: 6px; font-size: 14px;">
            <span>Total Fee:</span>
            <strong>${HostelUtils.formatCurrency(fee.totalAmount)}</strong>
          </div>
          <div style="display: flex; justify-content: space-between; margin-bottom: 6px; font-size: 14px;">
            <span>Total Paid:</span>
            <strong class="text-success">${HostelUtils.formatCurrency(fee.paidAmount)}</strong>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 15px; border-top: 1px solid var(--border-color); padding-top: 8px;">
            <span>Outstanding Balance:</span>
            <strong class="${fee.balance > 0 ? 'text-danger' : 'text-success'}">${HostelUtils.formatCurrency(fee.balance)}</strong>
          </div>
        </div>

        <div>
          <h4 style="font-size: 14px; font-weight: 700; margin-bottom: 10px;">Payment History</h4>
          ${paymentsHtml}
        </div>
      </div>
    `;
  } catch (err) {
    if (receiptBody) receiptBody.innerHTML = `<div class="text-danger">${HostelUtils.escapeHTML(err.message)}</div>`;
    HostelUI.showToast('Error', err.message, 'error');
  }
};

window.confirmDeleteFee = function (feeId) {
  const fee = currentFees.find((f) => Number(f.id) === Number(feeId));
  const invoiceNo = fee ? fee.invoiceNo : `#${feeId}`;
  HostelUI.showConfirm({
    title: 'Delete Fee Invoice',
    message: `Are you sure you want to delete invoice ${invoiceNo}?`,
    confirmText: 'Delete',
    confirmVariant: 'btn-danger',
    onConfirm: async () => {
      try {
        await HostelAPI.request(`/api/fees/${feeId}`, { method: 'DELETE' });
        HostelUI.showToast('Deleted', `Invoice ${invoiceNo} removed.`, 'info');
        await loadFees();
      } catch (err) {
        HostelUI.showToast('Error', err.message, 'error');
      }
    }
  });
};

function exportFeesToCSV() {
  HostelUtils.exportToCSV('hostel_fees_export.csv', currentFees, {
    invoiceNo: 'Invoice Number',
    studentRoll: 'Student Roll No',
    studentName: 'Student Name',
    feeType: 'Fee Category',
    totalAmount: 'Total Billed (INR)',
    paidAmount: 'Paid (INR)',
    balance: 'Balance Outstanding (INR)',
    dueDate: 'Due Date',
    status: 'Status'
  });
}
