/**
 * HostelOS - Utility Functions
 * Formatting, Pure SVG Charts, Validation, CSV Generation, Pagination, Sanitization
 */

const HostelUtils = (() => {
  // Format Currency in INR
  function formatCurrency(amount) {
    const val = parseFloat(amount) || 0;
    return '₹' + val.toLocaleString('en-IN');
  }

  // Format Date (YYYY-MM-DD -> DD MMM YYYY)
  function formatDate(dateStr) {
    if (!dateStr) return '—';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });
    } catch (e) {
      return dateStr;
    }
  }

  // Format Date & Time
  function formatDateTime(dateTimeStr) {
    if (!dateTimeStr) return '—';
    try {
      const d = new Date(dateTimeStr);
      if (isNaN(d.getTime())) return dateTimeStr;
      return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (e) {
      return dateTimeStr;
    }
  }

  // Relative Time (e.g. 5 mins ago, 2 hours ago)
  function timeAgo(dateInput) {
    if (!dateInput) return '';
    const date = new Date(dateInput);
    const now = new Date();
    const diffMs = now - date;
    const diffSecs = Math.floor(diffMs / 1000);
    const diffMins = Math.floor(diffSecs / 60);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffSecs < 60) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return `${diffDays}d ago`;
    return formatDate(dateInput);
  }

  // Escape HTML to prevent XSS
  function escapeHTML(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // Pagination Helper
  function paginate(items, currentPage = 1, pageSize = 10) {
    const list = Array.isArray(items) ? items : [];
    const totalItems = list.length;
    const totalPages = Math.ceil(totalItems / pageSize) || 1;
    const page = Math.max(1, Math.min(currentPage, totalPages));
    const startIndex = (page - 1) * pageSize;
    const endIndex = Math.min(startIndex + pageSize, totalItems);
    const paginatedItems = list.slice(startIndex, endIndex);

    return {
      items: paginatedItems,
      page,
      pageSize,
      totalItems,
      totalPages,
      startIndex: totalItems > 0 ? startIndex + 1 : 0,
      endIndex
    };
  }

  // CSV Generator and Downloader
  function exportToCSV(filename, rows, headers) {
    if (!rows || !rows.length) {
      alert('No data to export.');
      return;
    }

    const headerKeys = Object.keys(headers);
    const headerLabels = Object.values(headers);

    let csvContent = headerLabels.map(l => `"${String(l).replace(/"/g, '""')}"`).join(',') + '\r\n';

    rows.forEach(row => {
      const rowLine = headerKeys.map(k => {
        let val = row[k];
        if (val === null || val === undefined) val = '';
        if (Array.isArray(val)) val = val.join('; ');
        return `"${String(val).replace(/"/g, '""')}"`;
      }).join(',');
      csvContent += rowLine + '\r\n';
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', filename.endsWith('.csv') ? filename : filename + '.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  // JSON Downloader
  function downloadJSON(filename, jsonData) {
    const content = typeof jsonData === 'string' ? jsonData : JSON.stringify(jsonData, null, 2);
    const blob = new Blob([content], { type: 'application/json;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', filename.endsWith('.json') ? filename : filename + '.json');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  // Pure SVG Interactive Bar Chart Renderer (Zero External Dependency)
  function renderBarChart(containerId, options = {}) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const data = options.data || [];
    const labels = options.labels || [];
    const height = options.height || 240;
    const primaryColor = options.color || '#4f46e5';

    if (!data.length) {
      container.innerHTML = '<div class="text-muted text-center py-4">No data available</div>';
      return;
    }

    const maxVal = Math.max(...data, 1);
    const width = container.clientWidth || 500;
    const paddingLeft = 40;
    const paddingBottom = 30;
    const paddingTop = 20;
    const paddingRight = 20;

    const plotWidth = width - paddingLeft - paddingRight;
    const plotHeight = height - paddingTop - paddingBottom;
    const barWidth = Math.max(16, Math.min(48, (plotWidth / data.length) * 0.6));
    const step = plotWidth / data.length;

    let barsSVG = '';
    data.forEach((val, i) => {
      const barH = (val / maxVal) * plotHeight;
      const x = paddingLeft + (i * step) + (step - barWidth) / 2;
      const y = paddingTop + plotHeight - barH;
      const label = labels[i] || '';

      barsSVG += `
        <g class="chart-bar-group">
          <rect x="${x}" y="${y}" width="${barWidth}" height="${barH}" rx="4" fill="${primaryColor}">
            <title>${label}: ${val}</title>
          </rect>
          <text x="${x + barWidth / 2}" y="${y - 6}" font-size="11" font-weight="600" text-anchor="middle" fill="#64748b">${val}</text>
          <text x="${x + barWidth / 2}" y="${height - 8}" font-size="11" text-anchor="middle" fill="#94a3b8">${label}</text>
        </g>
      `;
    });

    // Horizontal grid lines
    let gridSVG = `
      <line x1="${paddingLeft}" y1="${paddingTop + plotHeight}" x2="${width - paddingRight}" y2="${paddingTop + plotHeight}" stroke="#e2e8f0" stroke-width="1" />
      <line x1="${paddingLeft}" y1="${paddingTop + plotHeight / 2}" x2="${width - paddingRight}" y2="${paddingTop + plotHeight / 2}" stroke="#f1f5f9" stroke-dasharray="4" stroke-width="1" />
    `;

    container.innerHTML = `
      <svg width="100%" height="${height}" viewBox="0 0 ${width} ${height}" class="chart-svg">
        ${gridSVG}
        ${barsSVG}
      </svg>
    `;
  }

  // Pure SVG Interactive Donut Chart Renderer
  function renderDonutChart(containerId, options = {}) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const items = options.items || []; // [{ label, value, color }]
    const total = items.reduce((acc, it) => acc + (it.value || 0), 0);
    const size = options.size || 220;
    const radius = 70;
    const strokeWidth = 24;
    const cx = size / 2;
    const cy = size / 2;
    const circumference = 2 * Math.PI * radius;

    if (total === 0) {
      container.innerHTML = '<div class="text-muted text-center py-4">No data available</div>';
      return;
    }

    let accumulatedAngle = -90; // Start at top
    let slicesSVG = '';

    items.forEach(item => {
      const percentage = (item.value / total);
      const strokeDashoffset = circumference * (1 - percentage);
      const angle = percentage * 360;

      slicesSVG += `
        <circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="${item.color}" stroke-width="${strokeWidth}"
          stroke-dasharray="${circumference}" stroke-dashoffset="${strokeDashoffset}"
          transform="rotate(${accumulatedAngle} ${cx} ${cy})">
          <title>${item.label}: ${item.value} (${Math.round(percentage * 100)}%)</title>
        </circle>
      `;
      accumulatedAngle += angle;
    });

    let legendHTML = '<div class="chart-legend" style="display: flex; flex-direction: column; gap: 8px; margin-top: 12px;">';
    items.forEach(item => {
      const pct = Math.round((item.value / total) * 100);
      legendHTML += `
        <div style="display: flex; align-items: center; justify-content: space-between; font-size: 13px;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="width: 10px; height: 10px; border-radius: 50%; background-color: ${item.color};"></span>
            <span style="color: var(--text-main); font-weight: 500;">${item.label}</span>
          </div>
          <span style="color: var(--text-muted); font-weight: 600;">${item.value} (${pct}%)</span>
        </div>
      `;
    });
    legendHTML += '</div>';

    container.innerHTML = `
      <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%;">
        <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
          <circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="var(--bg-subtle)" stroke-width="${strokeWidth}" />
          ${slicesSVG}
          <text x="${cx}" y="${cy}" text-anchor="middle" font-size="20" font-weight="700" fill="var(--text-main)" dy="6">${total}</text>
          <text x="${cx}" y="${cy + 22}" text-anchor="middle" font-size="11" fill="var(--text-muted)">Total</text>
        </svg>
        <div style="width: 100%; max-width: 280px;">${legendHTML}</div>
      </div>
    `;
  }

  // Debounce for high-performance search inputs
  function debounce(func, wait = 300) {
    let timeout;
    return function executedFunction(...args) {
      const later = () => {
        clearTimeout(timeout);
        func(...args);
      };
      clearTimeout(timeout);
      timeout = setTimeout(later, wait);
    };
  }

  return {
    formatCurrency,
    formatDate,
    formatDateTime,
    timeAgo,
    escapeHTML,
    paginate,
    exportToCSV,
    downloadJSON,
    renderBarChart,
    renderDonutChart,
    debounce
  };
})();

if (typeof window !== 'undefined') {
  window.HostelUtils = HostelUtils;
}

