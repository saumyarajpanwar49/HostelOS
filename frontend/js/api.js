/**
 * HostelOS - Backend REST API & Session Auth Client
 * Replaces LocalStorage persistence with PostgreSQL-backed Express API calls via fetch()
 */

const HostelAPI = (() => {
  let currentUser = null;
  let csrfToken = null;

  async function request(url, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = {
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    };

    if (csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      headers['X-CSRF-Token'] = csrfToken;
    }

    const config = {
      method,
      credentials: 'include',
      headers
    };

    if (options.body !== undefined) {
      config.body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
    }

    const response = await fetch(url, config);
    const contentType = response.headers.get('content-type') || '';
    const payload = contentType.includes('application/json')
      ? await response.json()
      : { success: response.ok, message: await response.text() };

    if (payload && payload.csrfToken) {
      csrfToken = payload.csrfToken;
    }

    if (response.status === 401 && !options.skipAuthRedirect) {
      window.location.href = '/login.html';
      throw new Error(payload.message || 'Session expired. Redirecting to login...');
    }

    if (!response.ok || payload.success === false) {
      const err = new Error(payload.message || `Request failed with status ${response.status}`);
      err.status = response.status;
      err.details = payload.errors || payload.details || null;
      throw err;
    }

    return payload;
  }

  async function getCurrentUser(forceRefresh = false) {
    if (currentUser && !forceRefresh) return currentUser;
    const res = await request('/api/auth/me', { skipAuthRedirect: true });
    currentUser = res.user;
    if (res.csrfToken) csrfToken = res.csrfToken;
    return currentUser;
  }

  async function logout() {
    try {
      await request('/api/auth/logout', { method: 'POST', skipAuthRedirect: true });
    } finally {
      currentUser = null;
      csrfToken = null;
      window.location.href = '/login.html';
    }
  }

  function applyRoleNavigation(user) {
    if (!user) return;

    // Populate sidebar footer user info
    const avatarEl = document.querySelector('.sidebar-footer .user-avatar');
    const nameEl = document.querySelector('.sidebar-footer .user-name');
    const roleEl = document.querySelector('.sidebar-footer .user-role');
    if (avatarEl) avatarEl.textContent = user.avatar || (user.role === 'Admin' ? 'AD' : 'ST');
    if (nameEl) nameEl.textContent = user.fullName || user.email;
    if (roleEl) roleEl.textContent = user.role === 'Admin' ? 'Hostel Administrator' : `Student (${user.rollNo || 'Resident'})`;

    // Add logout button to header-right if not present
    const headerRight = document.querySelector('.app-header .header-right');
    if (headerRight && !document.getElementById('headerLogoutBtn')) {
      const logoutBtn = document.createElement('button');
      logoutBtn.id = 'headerLogoutBtn';
      logoutBtn.type = 'button';
      logoutBtn.className = 'btn btn-secondary btn-sm';
      logoutBtn.title = 'Sign Out';
      logoutBtn.textContent = 'Logout';
      logoutBtn.addEventListener('click', () => {
        logout();
      });
      headerRight.appendChild(logoutBtn);
    }

    // Role-based sidebar visibility
    if (user.role === 'Student') {
      const adminOnlyHrefs = new Set([
        'students.html',
        'rooms.html',
        'visitors.html',
        'reports.html',
        'settings.html'
      ]);

      document.querySelectorAll('.sidebar-nav a.nav-link').forEach((link) => {
        const href = (link.getAttribute('href') || '').trim();
        if (adminOnlyHrefs.has(href)) {
          const item = link.closest('.nav-item');
          if (item) item.style.display = 'none';
        }
      });

      // Hide Administration section title if all items under it are hidden
      document.querySelectorAll('.nav-section-title').forEach((titleEl) => {
        if (titleEl.textContent.trim().toLowerCase() === 'administration') {
          titleEl.style.display = 'none';
        }
      });
    }
  }

  async function refreshNavBadges(user) {
    try {
      if (user.role === 'Admin') {
        const res = await request('/api/dashboard/stats');
        const stats = res.data;
        const studentBadge = document.querySelector('[data-nav-badge="students"]');
        if (studentBadge) studentBadge.textContent = stats.totalStudents;

        const roomBadge = document.querySelector('[data-nav-badge="rooms"]');
        if (roomBadge) roomBadge.textContent = `${stats.occupiedRoomsCount}/${stats.totalRooms}`;

        const complaintBadge = document.querySelector('[data-nav-badge="complaints"]');
        if (complaintBadge) {
          complaintBadge.textContent = stats.activeComplaints;
          complaintBadge.style.display = stats.activeComplaints > 0 ? 'inline-block' : 'none';
        }

        const visitorBadge = document.querySelector('[data-nav-badge="visitors"]');
        if (visitorBadge) {
          visitorBadge.textContent = stats.activeVisitors;
          visitorBadge.style.display = stats.activeVisitors > 0 ? 'inline-block' : 'none';
        }
      } else if (user.role === 'Student') {
        const res = await request('/api/dashboard/student-summary');
        const summary = res.data;
        const complaintBadge = document.querySelector('[data-nav-badge="complaints"]');
        if (complaintBadge) {
          const active = summary.complaintsSummary?.active || 0;
          complaintBadge.textContent = active;
          complaintBadge.style.display = active > 0 ? 'inline-block' : 'none';
        }
      }
    } catch (_e) {
      // Non-fatal badge update failure
    }
  }

  async function requireAuth(options = {}) {
    try {
      const user = await getCurrentUser(true);
      if (!user) {
        window.location.href = '/login.html';
        return null;
      }

      if (options.adminOnly && user.role !== 'Admin') {
        if (window.HostelUI) {
          HostelUI.showToast('Access Denied', 'Administrator access is required for this module.', 'error');
        }
        window.location.href = '/index.html';
        return null;
      }

      applyRoleNavigation(user);
      refreshNavBadges(user);
      return user;
    } catch (_err) {
      window.location.href = '/login.html';
      return null;
    }
  }

  function buildQuery(params = {}) {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '' && v !== 'all') {
        qs.set(k, String(v));
      }
    });
    const str = qs.toString();
    return str ? `?${str}` : '';
  }

  return {
    request,
    getCurrentUser,
    requireAuth,
    logout,
    refreshNavBadges,
    buildQuery
  };
})();

if (typeof window !== 'undefined') {
  window.HostelAPI = HostelAPI;
}

