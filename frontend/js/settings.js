/**
 * HostelOS - Settings & Backup Controller
 * PostgreSQL API backed System Info, JSON Backup Export/Restore, Demo Data Reset, Theme Preference
 */

document.addEventListener('DOMContentLoaded', async () => {
  const user = await HostelAPI.requireAuth({ adminOnly: true });
  if (!user) return;
  initThemeSetting();
  setupEventListeners();
  await renderStorageStats();
});

async function renderStorageStats() {
  try {
    const res = await HostelAPI.request('/api/settings/info');
    const info = res.data;
    safeSetText('settingTotalStudents', info.totalStudents);
    safeSetText('settingTotalRooms', info.totalRooms);
    safeSetText('settingTotalInvoices', info.totalInvoices);
    safeSetText('settingTotalComplaints', info.totalComplaints);
    safeSetText('settingStorageUsed', info.databaseSizeDisplay || 'PostgreSQL');
  } catch (err) {
    HostelUI.showToast('Error', 'Could not load database stats: ' + err.message, 'error');
  }
}

function initThemeSetting() {
  const themeSelect = document.getElementById('themeSelectSetting');
  if (!themeSelect) return;

  const currentTheme = localStorage.getItem('hostelos_theme') || 'light';
  themeSelect.value = currentTheme;

  themeSelect.addEventListener('change', (e) => {
    const newTheme = e.target.value;
    HostelUI.setTheme(newTheme);
    HostelUI.showToast('Theme Updated', `Switched application theme to ${newTheme} mode.`, 'info');
  });
}

function safeSetText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function setupEventListeners() {
  const exportBtn = document.getElementById('exportBackupJsonBtn');
  if (exportBtn) {
    exportBtn.addEventListener('click', async () => {
      exportBtn.disabled = true;
      try {
        const res = await HostelAPI.request('/api/settings/backup');
        const dateStr = new Date().toISOString().split('T')[0];
        HostelUtils.downloadJSON(`hostelos_pg_backup_${dateStr}.json`, res.data);
        HostelUI.showToast('Backup Generated', 'Full PostgreSQL JSON backup downloaded.', 'success');
      } catch (err) {
        HostelUI.showToast('Error', err.message, 'error');
      } finally {
        exportBtn.disabled = false;
      }
    });
  }

  const importFile = document.getElementById('importBackupFileInput');
  const importBtn = document.getElementById('importBackupBtn');

  if (importBtn && importFile) {
    importBtn.addEventListener('click', () => importFile.click());

    importFile.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (event) => {
        const content = event.target.result;
        HostelUI.showConfirm({
          title: 'Confirm Restore Database',
          message: 'Restoring from a backup will overwrite existing operational records in PostgreSQL. Do you wish to continue?',
          confirmText: 'Restore Database',
          confirmVariant: 'btn-danger',
          onConfirm: async () => {
            try {
              const parsed = JSON.parse(content);
              await HostelAPI.request('/api/settings/restore', {
                method: 'POST',
                body: parsed
              });
              HostelUI.showToast('Restored', 'PostgreSQL database backup successfully imported.', 'success');
              await renderStorageStats();
              HostelUI.updateNavBadges();
            } catch (err) {
              HostelUI.showToast('Import Error', err.message, 'error', 6000);
            }
          }
        });
      };
      reader.readAsText(file);
      importFile.value = '';
    });
  }

  const resetBtn = document.getElementById('resetDemoDataBtn');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      HostelUI.showConfirm({
        title: 'Reset to Sample Data',
        message: 'This will reset all students, rooms, fees, complaints, and visitor records back to initial demonstration state. Continue?',
        confirmText: 'Reset Data',
        confirmVariant: 'btn-danger',
        onConfirm: async () => {
          try {
            await HostelAPI.request('/api/settings/reset-demo', { method: 'POST' });
            HostelUI.showToast('System Reset', 'All records restored to sample demonstration data.', 'info');
            await renderStorageStats();
            HostelUI.updateNavBadges();
          } catch (err) {
            HostelUI.showToast('Error', err.message, 'error');
          }
        }
      });
    });
  }
}
