/**
 * HostelOS - Shared UI Framework
 * Modals, Toast Notifications, Confirmation Dialogs, Sidebar Toggle, Theme Manager
 */

const HostelUI = (() => {
  // Theme Manager
  function initTheme() {
    const savedTheme = localStorage.getItem('hostelos_theme') || 'light';
    document.documentElement.setAttribute('data-theme', savedTheme);
    updateThemeIcons(savedTheme);

    const toggleBtns = document.querySelectorAll('.theme-toggle-btn');
    toggleBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme') || 'light';
        const next = current === 'dark' ? 'light' : 'dark';
        setTheme(next);
      });
    });
  }

  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('hostelos_theme', theme);
    updateThemeIcons(theme);

    const select = document.getElementById('themeSelectSetting');
    if (select) select.value = theme;
  }

  function updateThemeIcons(theme) {
    const icons = document.querySelectorAll('.theme-toggle-icon');
    icons.forEach(el => {
      if (theme === 'dark') {
        el.innerHTML = `
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="5"></circle>
            <line x1="12" y1="1" x2="12" y2="3"></line>
            <line x1="12" y1="21" x2="12" y2="23"></line>
            <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line>
            <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line>
            <line x1="1" y1="12" x2="3" y2="12"></line>
            <line x1="21" y1="12" x2="23" y2="12"></line>
            <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line>
            <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>
          </svg>
        `;
      } else {
        el.innerHTML = `
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
          </svg>
        `;
      }
    });
  }

  // Mobile Sidebar & Backdrop
  function initSidebar() {
    const toggleBtn = document.querySelector('.sidebar-toggle-btn');
    const sidebar = document.querySelector('.app-sidebar');
    let backdrop = document.querySelector('.sidebar-backdrop');

    if (!backdrop && sidebar) {
      backdrop = document.createElement('div');
      backdrop.className = 'sidebar-backdrop';
      document.body.appendChild(backdrop);
    }

    if (toggleBtn && sidebar && backdrop) {
      toggleBtn.addEventListener('click', () => {
        sidebar.classList.toggle('open');
        backdrop.classList.toggle('active');
      });

      backdrop.addEventListener('click', () => {
        sidebar.classList.remove('open');
        backdrop.classList.remove('active');
      });
    }

    // Update active badges in sidebar
    updateNavBadges();
  }

  async function updateNavBadges() {
    if (window.HostelAPI) {
      try {
        const user = await HostelAPI.getCurrentUser();
        if (user) await HostelAPI.refreshNavBadges(user);
      } catch (_e) {
        // Ignored
      }
    }
  }

  function showLoading(elementOrId, message = 'Loading data...') {
    const el = typeof elementOrId === 'string' ? document.getElementById(elementOrId) : elementOrId;
    if (!el) return;
    if (el.tagName === 'TBODY') {
      const colSpan = el.closest('table')?.querySelectorAll('thead th').length || 6;
      el.innerHTML = `<tr><td colspan="${colSpan}"><div class="loading-state-box"><span class="loading-spinner"></span><span>${HostelUtils.escapeHTML(message)}</span></div></td></tr>`;
    } else {
      el.innerHTML = `<div class="loading-state-box"><span class="loading-spinner"></span><span>${HostelUtils.escapeHTML(message)}</span></div>`;
    }
  }

  // Toast Notification System
  function getToastContainer() {
    let container = document.querySelector('.toast-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    return container;
  }

  function showToast(title, message, type = 'info', duration = 3500) {
    const container = getToastContainer();
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.setAttribute('role', 'alert');
    toast.setAttribute('aria-live', 'assertive');

    let iconSvg = '';
    if (type === 'success') {
      iconSvg = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>';
    } else if (type === 'error') {
      iconSvg = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>';
    } else if (type === 'warning') {
      iconSvg = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>';
    } else {
      iconSvg = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>';
    }

    toast.innerHTML = `
      <div class="toast-icon">${iconSvg}</div>
      <div class="toast-content">
        <div class="toast-title">${HostelUtils.escapeHTML(title)}</div>
        ${message ? `<div class="toast-message">${HostelUtils.escapeHTML(message)}</div>` : ''}
      </div>
      <button class="toast-close" aria-label="Close notification">&times;</button>
    `;

    container.appendChild(toast);

    const closeBtn = toast.querySelector('.toast-close');
    const dismiss = () => {
      toast.classList.add('hide');
      setTimeout(() => {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 300);
    };

    closeBtn.addEventListener('click', dismiss);
    if (duration > 0) {
      setTimeout(dismiss, duration);
    }
  }

  // Modals Framework
  function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    modal.classList.add('show');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.style.overflow = 'hidden';

    // Focus on first input if available
    const firstInput = modal.querySelector('input:not([type="hidden"]), select, textarea');
    if (firstInput) {
      setTimeout(() => firstInput.focus(), 100);
    }
  }

  function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    modal.classList.remove('show');
    modal.removeAttribute('aria-modal');
    document.body.style.overflow = '';
  }

  function initModals() {
    // Backdrop click dismiss
    document.addEventListener('click', (e) => {
      if (e.target.classList.contains('modal-backdrop')) {
        closeModal(e.target.id);
      }
      if (e.target.closest('[data-dismiss="modal"]')) {
        const modal = e.target.closest('.modal-backdrop');
        if (modal) closeModal(modal.id);
      }
    });

    // Escape key dismiss
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const activeModal = document.querySelector('.modal-backdrop.show');
        if (activeModal) closeModal(activeModal.id);
      }
    });
  }

  // Universal Confirmation Dialog
  function showConfirm(options = {}) {
    const {
      title = 'Confirm Action',
      message = 'Are you sure you want to proceed?',
      confirmText = 'Confirm',
      cancelText = 'Cancel',
      confirmVariant = 'btn-danger',
      onConfirm = () => { }
    } = options;

    let confirmModal = document.getElementById('globalConfirmModal');
    if (!confirmModal) {
      confirmModal = document.createElement('div');
      confirmModal.id = 'globalConfirmModal';
      confirmModal.className = 'modal-backdrop';
      confirmModal.innerHTML = `
        <div class="modal-dialog modal-sm" role="dialog" aria-modal="true" aria-labelledby="globalConfirmTitle">
          <div class="modal-header">
            <h3 class="modal-title" id="globalConfirmTitle">Confirm</h3>
            <button class="modal-close" data-dismiss="modal" aria-label="Close dialog">&times;</button>
          </div>
          <div class="modal-body" id="globalConfirmMessage">Are you sure?</div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-dismiss="modal" id="globalConfirmCancelBtn">Cancel</button>
            <button type="button" class="btn" id="globalConfirmOkBtn">Confirm</button>
          </div>
        </div>
      `;
      document.body.appendChild(confirmModal);
    }

    document.getElementById('globalConfirmTitle').textContent = title;
    document.getElementById('globalConfirmMessage').textContent = message;

    const cancelBtn = document.getElementById('globalConfirmCancelBtn');
    cancelBtn.textContent = cancelText;

    const okBtn = document.getElementById('globalConfirmOkBtn');
    okBtn.className = `btn ${confirmVariant}`;
    okBtn.textContent = confirmText;

    const newOkBtn = okBtn.cloneNode(true);
    okBtn.parentNode.replaceChild(newOkBtn, okBtn);

    newOkBtn.addEventListener('click', () => {
      closeModal('globalConfirmModal');
      onConfirm();
    });

    openModal('globalConfirmModal');
  }

  // Auto init when DOM is loaded
  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    initSidebar();
    initModals();
  });

  return {
    initTheme,
    setTheme,
    initSidebar,
    initModals,
    openModal,
    closeModal,
    showToast,
    showConfirm,
    showLoading,
    updateNavBadges
  };
})();

if (typeof window !== 'undefined') {
  window.HostelUI = HostelUI;
}
