/**
 * HostelOS - Dashboard Controller
 * Computes live statistics from PostgreSQL APIs for Admin, or renders Student Portal Summary for Student.
 */

let currentDashboardStats = null;
let currentDashboardRooms = [];

document.addEventListener('DOMContentLoaded', async () => {
  const user = await HostelAPI.requireAuth();
  if (!user) return;

  if (user.role === 'Admin') {
    await renderAdminDashboard();
    window.addEventListener('resize', HostelUtils.debounce(() => {
      if (currentDashboardStats) renderCharts(currentDashboardStats, currentDashboardRooms);
    }, 250));
  } else {
    await renderStudentDashboard(user);
  }
});

async function renderAdminDashboard() {
  const actContainer = document.getElementById('activityFeedContainer');
  const stuBody = document.getElementById('recentStudentsTableBody');
  const payBody = document.getElementById('recentPaymentsTableBody');
  if (actContainer) HostelUI.showLoading(actContainer, 'Loading activity...');
  if (stuBody) HostelUI.showLoading(stuBody, 'Loading admissions...');
  if (payBody) HostelUI.showLoading(payBody, 'Loading transactions...');

  try {
    const [statsRes, roomsRes, studentsRes, feesRes, activitiesRes] = await Promise.all([
      HostelAPI.request('/api/dashboard/stats'),
      HostelAPI.request('/api/rooms'),
      HostelAPI.request('/api/students'),
      HostelAPI.request('/api/fees'),
      HostelAPI.request('/api/dashboard/activities?limit=8')
    ]);

    const stats = statsRes.data;
    const rooms = roomsRes.data || [];
    const students = studentsRes.data || [];
    const fees = feesRes.data || [];
    const activities = activitiesRes.data || [];

    currentDashboardStats = stats;
    currentDashboardRooms = rooms;

    safeSetText('statTotalStudents', stats.totalStudents);
    safeSetText('statTotalRooms', stats.totalRooms);
    safeSetText('statOccupiedRooms', `${stats.occupiedRoomsCount} (${stats.occupancyPercentage}%)`);
    safeSetText('statAvailableRooms', stats.availableRoomsCount);
    safeSetText('statTotalCapacity', `${stats.occupiedBeds} / ${stats.totalCapacity} Beds`);
    safeSetText('statFeesCollected', HostelUtils.formatCurrency(stats.totalFeesCollected));
    safeSetText('statPendingFees', HostelUtils.formatCurrency(stats.pendingFees));
    safeSetText('statTotalVisitors', stats.totalVisitors);
    safeSetText('statActiveVisitors', `${stats.activeVisitors} In Campus`);
    safeSetText('statActiveComplaints', stats.activeComplaints);
    safeSetText('statResolvedComplaints', stats.resolvedComplaints);
    safeSetText('statMessAttendance', `${stats.attendanceRate}%`);
    safeSetText('statMessPresentCount', `${stats.todayPresentCount} of ${stats.todayAttendanceCount} logged`);

    const progFill = document.getElementById('occupancyProgressFill');
    if (progFill) {
      progFill.style.width = `${stats.occupancyPercentage}%`;
      progFill.style.backgroundColor = stats.occupancyPercentage > 85
        ? 'var(--color-danger)'
        : (stats.occupancyPercentage > 50 ? 'var(--color-warning)' : 'var(--color-success)');
    }
    safeSetText('occupancyProgressText', `${stats.occupiedBeds} of ${stats.totalCapacity} beds occupied (${stats.occupancyPercentage}%)`);

    renderCharts(stats, rooms);
    renderRecentStudents(students);
    renderRecentPayments(fees);
    renderActivityFeed(activities);
  } catch (err) {
    HostelUI.showToast('Dashboard Error', err.message, 'error');
  }
}

async function renderStudentDashboard(user) {
  const pageContent = document.querySelector('.page-content');
  if (!pageContent) return;

  HostelUI.showLoading(pageContent, 'Loading your student portal...');

  try {
    const res = await HostelAPI.request('/api/dashboard/student-summary');
    const summary = res.data;
    const stu = summary.student;
    const alloc = summary.roomAllocation;
    const fees = summary.feesSummary;
    const comp = summary.complaintsSummary;

    pageContent.innerHTML = `
      <div class="page-header">
        <div class="page-title-group">
          <h1>Welcome, ${HostelUtils.escapeHTML(stu.name)}</h1>
          <p class="page-subtitle">Roll No: ${HostelUtils.escapeHTML(stu.rollNo)} • ${HostelUtils.escapeHTML(stu.course || 'Resident')} (${HostelUtils.escapeHTML(stu.year || '')})</p>
        </div>
        <div class="page-actions">
          <a href="complaints.html" class="btn btn-primary">+ Submit Complaint</a>
          <a href="fees.html" class="btn btn-secondary">View My Fees</a>
          <a href="mess.html" class="btn btn-secondary">Mess Schedule</a>
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-content">
            <span class="stat-label">Room Allocation</span>
            <span class="stat-value">${alloc ? `Room ${HostelUtils.escapeHTML(alloc.room.roomNumber)}` : 'Unassigned'}</span>
            <span class="stat-subtext">${alloc ? `Block ${alloc.room.block} • Floor ${alloc.room.floor} • ${HostelUtils.escapeHTML(alloc.bed.bedLabel)}` : 'Contact Warden'}</span>
          </div>
          <div class="stat-icon-wrapper primary">🏠</div>
        </div>

        <div class="stat-card">
          <div class="stat-content">
            <span class="stat-label">Total Fees Paid</span>
            <span class="stat-value">${HostelUtils.formatCurrency(fees.totalPaid)}</span>
            <span class="stat-subtext ${fees.totalPending > 0 ? 'negative' : 'positive'}">
              Pending: ${HostelUtils.formatCurrency(fees.totalPending)}
            </span>
          </div>
          <div class="stat-icon-wrapper success">₹</div>
        </div>

        <div class="stat-card">
          <div class="stat-content">
            <span class="stat-label">My Complaints</span>
            <span class="stat-value">${comp.total}</span>
            <span class="stat-subtext">${comp.active} Active • ${comp.resolved} Resolved</span>
          </div>
          <div class="stat-icon-wrapper warning">!</div>
        </div>

        <div class="stat-card">
          <div class="stat-content">
            <span class="stat-label">Resident Status</span>
            <span class="stat-value">${HostelUtils.escapeHTML(stu.status)}</span>
            <span class="stat-subtext">Admitted ${HostelUtils.formatDate(stu.admissionDate)}</span>
          </div>
          <div class="stat-icon-wrapper info">✓</div>
        </div>
      </div>

      <div class="dashboard-tables-grid">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">My Resident Profile & Room</h3>
          </div>
          <div class="card-body">
            <p style="font-size: 13px; margin-bottom: 8px;"><strong>Email:</strong> ${HostelUtils.escapeHTML(stu.email || user.email)}</p>
            <p style="font-size: 13px; margin-bottom: 8px;"><strong>Phone:</strong> ${HostelUtils.escapeHTML(stu.phone || '—')}</p>
            <p style="font-size: 13px; margin-bottom: 8px;"><strong>Guardian:</strong> ${HostelUtils.escapeHTML(stu.guardianName || '—')} (${HostelUtils.escapeHTML(stu.guardianPhone || '—')})</p>
            <p style="font-size: 13px; margin-bottom: 8px;"><strong>Address:</strong> ${HostelUtils.escapeHTML(stu.address || '—')}</p>
            ${alloc ? `
              <div style="margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--border-color);">
                <div style="font-size: 13px; margin-bottom: 6px;"><strong>Room Type:</strong> ${HostelUtils.escapeHTML(alloc.room.type)} (${HostelUtils.formatCurrency(alloc.room.pricePerSem)} / sem)</div>
                <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                  ${(alloc.room.amenities || []).map((a) => `<span class="badge badge-neutral">${HostelUtils.escapeHTML(a)}</span>`).join('')}
                </div>
              </div>
            ` : ''}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Recent Complaints</h3>
            <a href="complaints.html" class="btn btn-secondary btn-sm">View All</a>
          </div>
          <div class="card-body">
            ${summary.recentComplaints.length ? summary.recentComplaints.map((c) => `
              <div style="padding: 10px 0; border-bottom: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center;">
                <div>
                  <div class="font-semibold" style="font-size: 13px;">${HostelUtils.escapeHTML(c.title)}</div>
                  <div class="text-muted" style="font-size: 11px;">${HostelUtils.escapeHTML(c.ticketNo)} • ${HostelUtils.escapeHTML(c.category)}</div>
                </div>
                <span class="badge ${c.status === 'Resolved' ? 'badge-success' : 'badge-warning'}">${HostelUtils.escapeHTML(c.status)}</span>
              </div>
            `).join('') : '<div class="text-muted">No complaints submitted yet.</div>'}
          </div>
        </div>
      </div>
    `;
  } catch (err) {
    pageContent.innerHTML = `<div class="card" style="padding:24px;"><h3>Error loading portal</h3><p class="text-muted">${HostelUtils.escapeHTML(err.message)}</p></div>`;
    HostelUI.showToast('Error', err.message, 'error');
  }
}

function safeSetText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function renderCharts(stats, rooms) {
  let fullCount = 0;
  let partialCount = 0;
  let emptyCount = 0;
  let maintCount = 0;

  rooms.forEach((r) => {
    if (r.status === 'Maintenance') maintCount++;
    else if (r.occupied === 0) emptyCount++;
    else if (r.occupied >= r.capacity) fullCount++;
    else partialCount++;
  });

  HostelUtils.renderDonutChart('roomOccupancyChart', {
    items: [
      { label: 'Fully Occupied', value: fullCount, color: '#ef4444' },
      { label: 'Partially Occupied', value: partialCount, color: '#f59e0b' },
      { label: 'Vacant / Available', value: emptyCount, color: '#10b981' },
      { label: 'Under Maintenance', value: maintCount, color: '#64748b' }
    ]
  });

  HostelUtils.renderBarChart('feesBarChart', {
    labels: ['Billed', 'Collected', 'Outstanding'],
    data: [
      Math.round(stats.totalFeesBilled / 1000),
      Math.round(stats.totalFeesCollected / 1000),
      Math.round(stats.pendingFees / 1000)
    ],
    color: '#4f46e5'
  });
}

function renderRecentStudents(students) {
  const container = document.getElementById('recentStudentsTableBody');
  if (!container) return;

  const recent = students.slice(0, 5);
  if (recent.length === 0) {
    container.innerHTML = '<tr><td colspan="4" class="text-center text-muted py-4">No students admitted yet.</td></tr>';
    return;
  }

  container.innerHTML = recent.map((s) => `
    <tr>
      <td>
        <div style="display: flex; align-items: center; gap: 10px;">
          <div class="user-avatar" style="width: 32px; height: 32px; font-size: 11px;">${HostelUtils.escapeHTML(s.avatar || 'ST')}</div>
          <div>
            <div class="font-semibold">${HostelUtils.escapeHTML(s.name)}</div>
            <div class="text-muted" style="font-size: 11px;">${HostelUtils.escapeHTML(s.rollNo)}</div>
          </div>
        </div>
      </td>
      <td>Room ${HostelUtils.escapeHTML(s.roomNumber || '—')}</td>
      <td>${HostelUtils.formatDate(s.admissionDate)}</td>
      <td>
        <span class="badge ${s.status === 'Active' ? 'badge-success' : 'badge-neutral'}">
          <span class="badge-dot"></span>${HostelUtils.escapeHTML(s.status)}
        </span>
      </td>
    </tr>
  `).join('');
}

function renderRecentPayments(fees) {
  const container = document.getElementById('recentPaymentsTableBody');
  if (!container) return;

  const allPayments = [];
  fees.forEach((f) => {
    (f.payments || []).forEach((p) => {
      allPayments.push({
        studentName: f.studentName,
        invoiceNo: f.invoiceNo,
        amount: p.amount,
        date: p.date,
        method: p.method
      });
    });
  });

  allPayments.sort((a, b) => new Date(b.date) - new Date(a.date));
  const recent = allPayments.slice(0, 5);

  if (recent.length === 0) {
    container.innerHTML = '<tr><td colspan="4" class="text-center text-muted py-4">No payments recorded yet.</td></tr>';
    return;
  }

  container.innerHTML = recent.map((p) => `
    <tr>
      <td>
        <div class="font-semibold">${HostelUtils.escapeHTML(p.studentName)}</div>
        <div class="text-muted" style="font-size: 11px;">${HostelUtils.escapeHTML(p.invoiceNo)}</div>
      </td>
      <td class="font-semibold text-success">${HostelUtils.formatCurrency(p.amount)}</td>
      <td><span class="badge badge-info">${HostelUtils.escapeHTML(p.method)}</span></td>
      <td>${HostelUtils.formatDate(p.date)}</td>
    </tr>
  `).join('');
}

function renderActivityFeed(activities) {
  const container = document.getElementById('activityFeedContainer');
  if (!container) return;

  if (activities.length === 0) {
    container.innerHTML = '<div class="text-muted text-center py-4">No recent activity recorded.</div>';
    return;
  }

  container.innerHTML = activities.map((act) => {
    let dotClass = 'primary';
    let icon = '•';
    if (act.type === 'fee') { dotClass = 'success'; icon = '₹'; }
    else if (act.type === 'complaint') { dotClass = 'warning'; icon = '!'; }
    else if (act.type === 'visitor') { dotClass = 'info'; icon = 'V'; }
    else if (act.type === 'student') { dotClass = 'primary'; icon = 'S'; }

    return `
      <div class="activity-item">
        <div class="activity-dot ${dotClass}">${icon}</div>
        <div class="activity-content">
          <div class="activity-title">${HostelUtils.escapeHTML(act.title)}</div>
          <p class="text-muted" style="font-size: 12px; margin-bottom: 2px;">${HostelUtils.escapeHTML(act.description)}</p>
          <div class="activity-time">${HostelUtils.timeAgo(act.timestamp)}</div>
        </div>
      </div>
    `;
  }).join('');
}
