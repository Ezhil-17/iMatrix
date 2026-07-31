// SmartPayroll HRMS & Payroll Application Engine
// Javascript (ES6)

(function () {
  'use strict';

  // --- 1. STATE OBJECT & PERSISTENCE ---
  let state = {
    settings: {},
    employees: [],
    attendance: {},
    savedRuns: []
  };

  // Generic API wrapper
  async function apiFetch(url, options = {}) {
    try {
      const response = await fetch(url, {
        headers: {
          'Content-Type': 'application/json',
          ...options.headers
        },
        ...options
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Server error');
      }
      return data;
    } catch (err) {
      console.error(err);
      showToast(err.message || "Network error", "danger");
      throw err;
    }
  }

  // Load state from SQLite via API
  async function loadState() {
    try {
      const auth = await apiFetch('/api/check-auth');
      if (!auth.authenticated) {
        return;
      }
      const [settings, employees, attendance, savedRuns] = await Promise.all([
        apiFetch('/api/settings'),
        apiFetch('/api/employees'),
        apiFetch('/api/attendance'),
        apiFetch('/api/runs')
      ]);

      state.settings = settings;
      state.employees = employees;
      state.attendance = attendance;
      state.savedRuns = savedRuns;
    } catch (err) {
      console.error("Failed to load state", err);
    }
  }

  // --- 2. PAYROLL CALCULATOR CORE ---
  function computePayroll() {
    let calculated = [];
    let totalGross = 0;
    let totalNet = 0;
    let totalAttendanceDays = 0;

    const daysInMonth = state.settings.daysMonth || 30;
    const workHours = state.settings.workHours || 8;
    const teaRate = state.settings.teaRate || 24;
    const totalPossibleAttendance = state.employees.length * daysInMonth;

    state.employees.forEach(emp => {
      const att = state.attendance[emp.id] || { daysPresent: daysInMonth, otHours: 0 };
      const daysPresent = parseFloat(att.daysPresent) || 0;
      const otHours = parseFloat(att.otHours) || 0;

      // Base salary earned based on days present
      const baseEarned = (emp.salary / daysInMonth) * daysPresent;

      // Tea Allowance (teaDays * teaRate)
      const teaAllowance = (emp.teaDays || 0) * teaRate;

      // Net pay before Overtime
      const netPayBeforeOT = baseEarned + teaAllowance;

      // Overtime calculations
      // OT hourly rate = base salary / (days in month * working hours per day)
      const otRate = emp.salary / (daysInMonth * workHours);
      const otAmount = otHours * otRate;

      // Salary pay (Grand Net Pay)
      const netPay = netPayBeforeOT + otAmount;

      totalGross += emp.salary;
      totalNet += netPay;
      totalAttendanceDays += daysPresent;

      calculated.push({
        employee: emp,
        daysPresent,
        baseEarned,
        teaAllowance,
        netPayBeforeOT,
        otRate,
        otHours,
        otAmount,
        netPay
      });
    });

    const avgAttendancePercent = totalPossibleAttendance > 0
      ? Math.round((totalAttendanceDays / totalPossibleAttendance) * 100)
      : 100;

    return {
      list: calculated,
      totalEmployees: state.employees.length,
      totalGross,
      totalNet: Math.round(totalNet),
      avgAttendancePercent
    };
  }

  // Helper to format currency
  function formatCurr(val) {
    const symbol = state.settings.currency || "₹";
    const num = Math.round(val);
    return `${symbol}${num.toLocaleString('en-IN')}`;
  }

  // --- 3. VIEW ROUTING SYSTEM ---
  function initRouting() {
    const menuItems = document.querySelectorAll('.sidebar-menu-item');
    const sections = document.querySelectorAll('.view-section');

    async function switchView(viewName) {
      sections.forEach(sec => {
        sec.classList.remove('active');
      });
      menuItems.forEach(item => {
        item.classList.remove('active');
      });

      const targetSection = document.getElementById(`${viewName}-view`);
      const targetMenuItem = document.querySelector(`.sidebar-menu-item[data-view="${viewName}"]`);

      if (targetSection) {
        targetSection.classList.add('active');
      }
      if (targetMenuItem) {
        targetMenuItem.classList.add('active');
      }

      // Close mobile sidebar if open
      document.getElementById('app-sidebar').classList.remove('mobile-active');

      // Sync state before rendering to verify backend updates
      const auth = await apiFetch('/api/check-auth');
      if (auth.authenticated) {
        await loadState();
      }

      // Trigger renders specific to view
      if (viewName === 'dashboard') {
        renderDashboardView();
      } else if (viewName === 'employees') {
        renderEmployeesView();
      } else if (viewName === 'attendance') {
        renderAttendanceView();
      } else if (viewName === 'payroll-run') {
        renderPayrollRunView();
      } else if (viewName === 'payslips') {
        renderPayslipsView();
      } else if (viewName === 'settings') {
        renderSettingsView();
      }
    }

    menuItems.forEach(item => {
      item.addEventListener('click', function (e) {
        e.preventDefault();
        const viewName = this.getAttribute('data-view');
        if (!viewName) return; // Skip logout or other non-view items
        switchView(viewName);
        window.location.hash = viewName;
      });
    });

    // Handle hash on page load
    window.addEventListener('load', async () => {
      const hash = window.location.hash.substring(1);
      if (hash && document.getElementById(`${hash}-view`)) {
        await switchView(hash);
      } else {
        await switchView('dashboard');
      }
    });

    // Mobile menu toggling
    document.getElementById('menu-toggle').addEventListener('click', () => {
      document.getElementById('app-sidebar').classList.toggle('mobile-active');
    });
  }

  // --- 4. RENDER LOGIC ---

  // A. DASHBOARD VIEW
  let deptChart = null; // Store chart instance to destroy/update

  function renderDashboardView() {
    const calc = computePayroll();

    // Header Display
    document.getElementById('current-period-display').innerHTML = `${state.settings.period || 'June 2026'} <i data-lucide="chevron-down"></i>`;
    document.getElementById('dashboard-subtitle').innerText = `Overview for ${state.settings.period || 'June 2026'}`;
    lucide.createIcons();

    // Stats
    document.getElementById('stat-total-employees').innerText = calc.totalEmployees;
    document.getElementById('stat-total-net').innerText = formatCurr(calc.totalNet + (state.settings.additionalExpenses || 0));
    document.getElementById('stat-total-gross').innerText = formatCurr(calc.totalGross);
    document.getElementById('stat-avg-attendance').innerText = `${calc.avgAttendancePercent}%`;

    // Preview Table (show first 5 employees)
    const tbody = document.querySelector('#dashboard-preview-table tbody');
    tbody.innerHTML = '';

    calc.list.slice(0, 5).forEach(item => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>
          <div class="emp-name-cell">
            <span class="emp-name">${item.employee.name}</span>
            <span class="emp-id">${item.employee.id}</span>
          </div>
        </td>
        <td>${item.employee.designation}</td>
        <td>${item.daysPresent} days</td>
        <td>${formatCurr(item.employee.salary)}</td>
        <td><b>${formatCurr(item.netPay)}</b></td>
      `;
      tbody.appendChild(tr);
    });

    // Render Mini Department Chart (Chart.js)
    const departments = {};
    state.employees.forEach(emp => {
      departments[emp.department] = (departments[emp.department] || 0) + 1;
    });

    const canvas = document.getElementById('dept-chart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (deptChart) {
      deptChart.destroy();
    }

    deptChart = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: Object.keys(departments),
        datasets: [{
          data: Object.values(departments),
          backgroundColor: ['#2563eb', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'],
          borderWidth: 2,
          borderColor: '#ffffff'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              boxWidth: 12,
              font: {
                family: 'Plus Jakarta Sans',
                size: 11
              }
            }
          },
          title: {
            display: true,
            text: 'Employee Distribution by Dept',
            font: {
              family: 'Plus Jakarta Sans',
              size: 12,
              weight: 'bold'
            }
          }
        }
      }
    });
  }

  // B. EMPLOYEES VIEW
  function renderEmployeesView() {
    const tbody = document.querySelector('#employees-table tbody');
    const searchVal = document.getElementById('employee-search').value.toLowerCase();
    const deptFilter = document.getElementById('employee-dept-filter').value;

    tbody.innerHTML = '';

    let filtered = state.employees.filter(emp => {
      const matchSearch = emp.name.toLowerCase().includes(searchVal) ||
        emp.id.toLowerCase().includes(searchVal) ||
        emp.designation.toLowerCase().includes(searchVal);
      const matchDept = deptFilter === 'all' || emp.department === deptFilter;
      return matchSearch && matchDept;
    });

    // Update subheading count
    document.getElementById('employee-count-sub').innerText = `${state.employees.length} employees on record`;

    filtered.forEach(emp => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><span class="badge badge-primary">${emp.id}</span></td>
        <td><b>${emp.name}</b></td>
        <td>${emp.designation}</td>
        <td><span class="badge badge-primary">${emp.department}</span></td>
        <td>${formatCurr(emp.salary)}</td>
        <td>${emp.teaDays} days</td>
        <td>
          <button class="btn btn-secondary btn-sm btn-icon-only edit-emp-btn" data-id="${emp.id}" title="Edit">
            <i data-lucide="edit-3" style="width:16px;height:16px;"></i>
          </button>
          <button class="btn btn-danger btn-sm btn-icon-only delete-emp-btn" data-id="${emp.id}" title="Delete">
            <i data-lucide="trash-2" style="width:16px;height:16px;"></i>
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });

    lucide.createIcons();
    attachEmployeeActionListeners();
  }

  // C. ATTENDANCE VIEW
  function renderAttendanceView() {
    document.getElementById('attendance-month-badge').innerText = state.settings.period || 'June 2026';
    const tbody = document.querySelector('#attendance-table tbody');
    tbody.innerHTML = '';

    state.employees.forEach(emp => {
      const att = state.attendance[emp.id] || { daysPresent: state.settings.daysMonth, otHours: 0 };
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>
          <div class="emp-name-cell">
            <span class="emp-name">${emp.name}</span>
            <span class="emp-id">${emp.id}</span>
          </div>
        </td>
        <td><span class="badge badge-primary">${emp.department}</span></td>
        <td>
          <input type="number" class="form-control att-days-input" data-id="${emp.id}" value="${att.daysPresent}" min="0" max="31" style="max-width: 100px;">
        </td>
        <td>
          <input type="number" class="form-control att-teadays-input" data-id="${emp.id}" value="${emp.teaDays || 0}" min="0" max="31" style="max-width: 100px;">
        </td>
        <td>
          <input type="number" class="form-control att-ot-input" data-id="${emp.id}" value="${att.otHours}" min="0" step="0.5" style="max-width: 100px;">
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  // D. PAYROLL RUN VIEW
  function renderPayrollRunView() {
    const calc = computePayroll();
    document.getElementById('payroll-run-title-month').innerText = state.settings.period || 'June 2026';

    // Stats
    document.getElementById('run-stat-employees').innerText = calc.totalEmployees;
    document.getElementById('run-stat-gross').innerText = formatCurr(calc.totalGross);
    document.getElementById('run-stat-net').innerText = formatCurr(calc.totalNet + (state.settings.additionalExpenses || 0));

    const tbody = document.querySelector('#payroll-run-table tbody');
    tbody.innerHTML = '';

    calc.list.forEach(item => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>
          <div class="emp-name-cell">
            <span class="emp-name">${item.employee.name}</span>
            <span class="emp-id">${item.employee.id}</span>
          </div>
        </td>
        <td>${formatCurr(item.employee.salary)}</td>
        <td>${(item.employee.salary / state.settings.daysMonth).toFixed(2)}</td>
        <td>${item.daysPresent}</td>
        <td>${formatCurr(item.baseEarned)}</td>
        <td>${formatCurr(item.teaAllowance)}</td>
        <td>${item.otHours}</td>
        <td>${formatCurr(item.otAmount)}</td>
        <td><b>${formatCurr(item.netPay)}</b></td>
        <td>
          <button class="btn btn-secondary btn-sm run-pdf-btn" data-id="${item.employee.id}">
            <i data-lucide="file-text" style="width:14px;height:14px;"></i> PDF
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });

    // Add extra expense row if active
    if (state.settings.additionalExpenses > 0) {
      const trExp = document.createElement('tr');
      trExp.style.background = '#fef3c7';
      trExp.innerHTML = `
        <td colspan="7"><b>Additional Corporate Payroll Expenses (Sundari Amma)</b></td>
        <td>&mdash;</td>
        <td><b>${formatCurr(state.settings.additionalExpenses)}</b></td>
        <td>&mdash;</td>
      `;
      tbody.appendChild(trExp);

      const trTotal = document.createElement('tr');
      trTotal.style.background = '#eff6ff';
      trTotal.innerHTML = `
        <td colspan="7"><b>Grand Total Net Payout (Saved Runs)</b></td>
        <td>&mdash;</td>
        <td><b style="color: var(--primary); font-size:15px;">${formatCurr(calc.totalNet + state.settings.additionalExpenses)}</b></td>
        <td>&mdash;</td>
      `;
      tbody.appendChild(trTotal);
    }

    lucide.createIcons();

    // Attach click listeners to individual PDF generators
    document.querySelectorAll('.run-pdf-btn').forEach(btn => {
      btn.addEventListener('click', function () {
        const id = this.getAttribute('data-id');
        const item = calc.list.find(x => x.employee.id === id);
        if (item) {
          generatePayslipPDF(item.employee, item, state.settings);
        }
      });
    });
  }

  // E. PAYSLIPS VIEW
  function renderPayslipsView() {
    const calc = computePayroll();
    const searchVal = document.getElementById('payslip-search').value.toLowerCase();

    // Render Saved Runs table
    const savedTbody = document.querySelector('#saved-runs-table tbody');
    savedTbody.innerHTML = '';

    document.getElementById('saved-runs-count').innerText = `${state.savedRuns.length} runs in database`;

    if (state.savedRuns.length === 0) {
      savedTbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color: var(--slate-400);">No runs saved yet. Process and save a run from the Dashboard or Payslips tab.</td></tr>';
    } else {
      state.savedRuns.forEach((run, index) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td><b>${run.period}</b></td>
          <td>${run.company}</td>
          <td>${run.employeesCount}</td>
          <td><b>${formatCurr(run.totalNet)}</b></td>
          <td>${run.date}</td>
          <td>
            <button class="btn btn-secondary btn-sm btn-icon-only view-saved-run-btn" data-index="${index}" title="Download Report">
              <i data-lucide="download" style="width:16px;height:16px;"></i>
            </button>
            <button class="btn btn-danger btn-sm btn-icon-only delete-saved-run-btn" data-index="${index}" title="Delete">
              <i data-lucide="trash-2" style="width:16px;height:16px;"></i>
            </button>
          </td>
        `;
        savedTbody.appendChild(tr);
      });
    }

    // Render Payslip grid cards
    const grid = document.getElementById('payslip-cards-container');
    grid.innerHTML = '';

    let filtered = calc.list.filter(item => {
      return item.employee.name.toLowerCase().includes(searchVal) ||
        item.employee.id.toLowerCase().includes(searchVal);
    });

    filtered.forEach(item => {
      const card = document.createElement('div');
      card.className = 'payslip-card';
      card.innerHTML = `
        <div class="payslip-card-header">
          <div>
            <h4 style="font-weight:700; color: var(--slate-900);">${item.employee.name}</h4>
            <span style="font-size:12px; color: var(--slate-400);">${item.employee.id} | ${item.employee.designation}</span>
          </div>
          <div class="payslip-icon">
            <i data-lucide="file-text"></i>
          </div>
        </div>
        
        <div class="payslip-details">
          <div class="payslip-detail-row">
            <span>Department:</span>
            <span class="val">${item.employee.department}</span>
          </div>
          <div class="payslip-detail-row">
            <span>Days Worked:</span>
            <span class="val">${item.daysPresent} days</span>
          </div>
          <div class="payslip-detail-row">
            <span>Gross Base:</span>
            <span class="val">${formatCurr(item.employee.salary)}</span>
          </div>
          <div class="payslip-detail-row">
            <span>Tea Allowance:</span>
            <span class="val">${formatCurr(item.teaAllowance)}</span>
          </div>
          <div class="payslip-detail-row">
            <span>Overtime (${item.otHours} hrs):</span>
            <span class="val">${formatCurr(item.otAmount)}</span>
          </div>
        </div>
        
        <div class="payslip-net-row">
          <span>Net Salary Pay:</span>
          <span class="val">${formatCurr(item.netPay)}</span>
        </div>
        
        <button class="btn btn-secondary card-download-pdf-btn" data-id="${item.employee.id}" style="width: 100%;">
          <i data-lucide="download"></i> Download PDF
        </button>
      `;
      grid.appendChild(card);
    });

    lucide.createIcons();

    // Attach listeners
    document.querySelectorAll('.card-download-pdf-btn').forEach(btn => {
      btn.addEventListener('click', function () {
        const id = this.getAttribute('data-id');
        const item = calc.list.find(x => x.employee.id === id);
        if (item) {
          generatePayslipPDF(item.employee, item, state.settings);
        }
      });
    });

    // Delete saved run listener
    document.querySelectorAll('.delete-saved-run-btn').forEach(btn => {
      btn.addEventListener('click', async function (e) {
        e.stopPropagation();
        const index = parseInt(this.getAttribute('data-index'));
        const run = state.savedRuns[index];
        if (confirm(`Are you sure you want to delete this saved payroll run for ${run.period}?`)) {
          try {
            await apiFetch(`/api/runs/${run.id}`, { method: 'DELETE' });
            showToast("Saved payroll run deleted successfully.", "success");
            await loadState();
            renderPayslipsView();
          } catch (err) {
            // Toast shown in apiFetch
          }
        }
      });
    });

    // Export saved run detail list
    document.querySelectorAll('.view-saved-run-btn').forEach(btn => {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        const index = parseInt(this.getAttribute('data-index'));
        const run = state.savedRuns[index];
        exportSavedRunToExcel(run);
      });
    });
  }

  // F. SETTINGS VIEW
  function renderSettingsView() {
    document.getElementById('set-company-name').value = state.settings.companyName || '';
    document.getElementById('set-company-address').value = state.settings.companyAddress || '';
    document.getElementById('set-currency').value = state.settings.currency || '';
    document.getElementById('set-period').value = state.settings.period || '';
    document.getElementById('set-tea-rate').value = state.settings.teaRate || '';
    document.getElementById('set-days-month').value = state.settings.daysMonth || '';
    document.getElementById('set-work-hours').value = state.settings.workHours || '';
    document.getElementById('set-additional-expenses').value = state.settings.additionalExpenses || '';
  }

  // --- 5. CRITICAL FUNCTIONALITIES: MODAL & CRUDS ---
  function attachEmployeeActionListeners() {
    // Edit Employee
    document.querySelectorAll('.edit-emp-btn').forEach(btn => {
      btn.addEventListener('click', function () {
        const id = this.getAttribute('data-id');
        const emp = state.employees.find(x => x.id === id);
        if (emp) {
          document.getElementById('employee-modal-title').innerText = "Edit Employee Details";
          document.getElementById('emp-action').value = "edit";
          document.getElementById('emp-uuid').value = emp.id;

          document.getElementById('emp-id-input').value = emp.id;
          document.getElementById('emp-id-input').disabled = true; // Lock ID on edit
          document.getElementById('emp-name-input').value = emp.name;
          document.getElementById('emp-designation-input').value = emp.designation;
          document.getElementById('emp-dept-input').value = emp.department;
          document.getElementById('emp-salary-input').value = emp.salary;
          document.getElementById('emp-teadays-input').value = emp.teaDays || 0;

          document.getElementById('employee-modal').classList.add('active');
        }
      });
    });

    // Delete Employee
    document.querySelectorAll('.delete-emp-btn').forEach(btn => {
      btn.addEventListener('click', async function () {
        const id = this.getAttribute('data-id');
        if (confirm(`Are you sure you want to remove employee ${id}?`)) {
          try {
            await apiFetch(`/api/employees/${id}`, { method: 'DELETE' });
            showToast(`Employee ${id} deleted successfully.`, "success");
            await loadState();
            renderEmployeesView();
          } catch (err) {
            // Toast shown in apiFetch
          }
        }
      });
    });
  }

  // Close modals
  function closeEmployeeModal() {
    document.getElementById('employee-modal').classList.remove('active');
    document.getElementById('employee-form').reset();
  }

  function initEmployeeModalEvents() {
    document.getElementById('add-employee-btn').addEventListener('click', () => {
      document.getElementById('employee-modal-title').innerText = "Add New Employee";
      document.getElementById('emp-action').value = "add";
      document.getElementById('emp-id-input').disabled = false;

      // Auto-generate employee ID
      const nextNum = state.employees.length + 1;
      const formattedNum = String(nextNum).padStart(4, '0');
      document.getElementById('emp-id-input').value = `EMP${formattedNum}`;
      document.getElementById('emp-teadays-input').value = 0;

      document.getElementById('employee-modal').classList.add('active');
    });

    document.getElementById('action-add-employee').addEventListener('click', () => {
      document.getElementById('add-employee-btn').click();
    });

    document.getElementById('employee-modal-close').addEventListener('click', closeEmployeeModal);
    document.getElementById('employee-modal-cancel').addEventListener('click', closeEmployeeModal);

    document.getElementById('employee-modal-save').addEventListener('click', async (e) => {
      e.preventDefault();
      const action = document.getElementById('emp-action').value;
      const id = document.getElementById('emp-id-input').value.trim();
      const name = document.getElementById('emp-name-input').value.trim();
      const designation = document.getElementById('emp-designation-input').value.trim();
      const department = document.getElementById('emp-dept-input').value;
      const salary = parseFloat(document.getElementById('emp-salary-input').value);
      const teaDays = parseInt(document.getElementById('emp-teadays-input').value) || 0;

      if (!id || !name || !designation || isNaN(salary) || salary < 0) {
        showToast("Please fill all required fields correctly.", "danger");
        return;
      }

      try {
        await apiFetch('/api/employees', {
          method: 'POST',
          body: JSON.stringify({ action, id, name, designation, department, salary, teaDays })
        });
        showToast(action === 'add' ? `Employee ${name} added successfully.` : `Employee ${name} updated successfully.`, "success");
        await loadState();
        closeEmployeeModal();
        renderEmployeesView();
      } catch (err) {
        // Toast shown in apiFetch
      }
    });
  }

  // --- 6. EXCEL IMPORT / PARSING ENGINE ---
  function initExcelEvents() {
    const zone = document.getElementById('attendance-upload-zone');
    const input = document.getElementById('attendance-file-input');
    const browse = document.getElementById('browse-files-btn');

    browse.addEventListener('click', () => input.click());

    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      zone.classList.add('dragover');
    });

    zone.addEventListener('dragleave', () => {
      zone.classList.remove('dragover');
    });

    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('dragover');
      const files = e.dataTransfer.files;
      if (files.length > 0) {
        parseExcelAttendance(files[0]);
      }
    });

    input.addEventListener('change', (e) => {
      if (e.target.files.length > 0) {
        parseExcelAttendance(e.target.files[0]);
      }
    });

    document.getElementById('action-import-excel').addEventListener('click', () => {
      input.click();
    });

    // Template Downloader
    document.getElementById('download-template-btn').addEventListener('click', () => {
      downloadExcelTemplate();
    });
  }

  function parseExcelAttendance(file) {
    const reader = new FileReader();
    reader.onload = function (e) {
      try {
        const data = e.target.result;
        const workbook = XLSX.read(data, { type: 'binary' });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];

        // Convert to array of arrays
        const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

        if (rows.length < 2) {
          showToast("Excel sheet appears to be empty.", "danger");
          return;
        }

        // Search for header row
        let headerRowIdx = -1;
        let colMap = { name: -1, salary: -1, days: -1, ot: -1, shift: -1, id: -1, designation: -1 };

        for (let i = 0; i < Math.min(20, rows.length); i++) {
          const r = rows[i];
          if (!r || r.length === 0) continue;

          // Look for 'Name' cell
          const nameIdx = r.findIndex(c => String(c).toLowerCase().trim() === 'name');
          if (nameIdx !== -1) {
            headerRowIdx = i;
            colMap.name = nameIdx;

            // Map remaining headers
            r.forEach((cell, idx) => {
              const val = String(cell).toLowerCase().trim();
              if (val === 'salary') colMap.salary = idx;
              else if (val === 'days present' || val === 'days' || val === 'days worked') colMap.days = idx;
              else if (val === 'ot hours' || val === 'ot hrs' || val === 'overtime hours') colMap.ot = idx;
              else if (val === 'shift allowance' || val === 'tea' || val === 'tea days' || val === 'allowance') colMap.shift = idx;
              else if (val === 'id' || val === 'employee id' || val === 'emp id' || val === '') {
                if (val === '' && idx === 0) colMap.id = idx;
                else if (val !== '') colMap.id = idx;
              }
              else if (val === 'designation') colMap.designation = idx;
            });
            break;
          }
        }

        if (headerRowIdx === -1) {
          showToast("Failed to find header row containing 'Name'. Ensure standard columns.", "danger");
          return;
        }

        // Loop rows below header
        let importedCount = 0;
        let uploadList = [];

        for (let i = headerRowIdx + 1; i < rows.length; i++) {
          const r = rows[i];
          if (!r || r.length === 0 || !r[colMap.name]) {
            continue;
          }

          const name = String(r[colMap.name]).trim();
          if (name === '' || name.toLowerCase().includes('total') || name.toLowerCase().includes('sundari')) {
            continue;
          }

          const salary = colMap.salary !== -1 ? parseFloat(r[colMap.salary]) || 10000 : 10000;
          const daysPresent = colMap.days !== -1 ? parseFloat(r[colMap.days]) || 30 : 30;
          const otHours = colMap.ot !== -1 ? parseFloat(r[colMap.ot]) || 0 : 0;
          const designation = colMap.designation !== -1 ? String(r[colMap.designation]).trim() : "Specialist";

          // Calculate tea days from shift allowance value or read directly
          let teaDays = 0;
          if (colMap.shift !== -1) {
            const shiftVal = parseFloat(r[colMap.shift]) || 0;
            if (shiftVal > 31) {
              teaDays = Math.round(shiftVal / (state.settings.teaRate || 24));
            } else {
              teaDays = Math.round(shiftVal);
            }
          }

          // Search if employee already exists by name
          let emp = state.employees.find(x => x.name.toLowerCase() === name.toLowerCase());
          let id = emp ? emp.id : `EMP${String(state.employees.length + uploadList.length + 1).padStart(4, '0')}`;

          uploadList.push({
            id,
            name,
            designation: designation || "Data Conversion Specialist",
            department: emp ? emp.department : ((state.employees.length + uploadList.length) % 2 === 0 ? "Operations" : "Production"),
            salary,
            teaDays,
            daysPresent,
            otHours
          });
          importedCount++;
        }

        // POST upload list to backend
        (async () => {
          try {
            await apiFetch('/api/attendance/upload', {
              method: 'POST',
              body: JSON.stringify({ employees: uploadList })
            });
            showToast(`Successfully processed attendance for ${importedCount} employees from Excel file.`, "success");
            await loadState();
            
            // Refresh views
            renderDashboardView();
            renderEmployeesView();
            renderAttendanceView();
            renderPayrollRunView();
            renderPayslipsView();
          } catch (err) {
            // Toast shown in apiFetch
          }
        })();

      } catch (err) {
        console.error(err);
        showToast("Error parsing Excel content. Ensure valid structure.", "danger");
      }
    };
    reader.readAsBinaryString(file);
  }

  // Generate template excel
  function downloadExcelTemplate() {
    const ws_data = [
      ["Employee ID", "Name", "Salary", "Days Present", "Tea Days", "OT Hours", "Designation"],
      ["EMP0001", "Akila R", 10000, 30, 26, 2.5, "Data Conversion Specialist"],
      ["EMP0002", "Ezhilarasi A", 10000, 30, 20, 0, "Data Conversion Specialist"],
      ["EMP0003", "Monika V", 10000, 30, 25, 0, "Data Conversion Specialist"],
      ["EMP0004", "Nadhiya Nani Kanniyappan", 10000, 30, 20, 0, "Data Conversion Specialist"]
    ];

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(ws_data);
    XLSX.utils.book_append_sheet(wb, ws, "AttendanceTemplate");

    // Download
    XLSX.writeFile(wb, "Payroll_Attendance_Template.xlsx");
    showToast("Template downloaded successfully.", "success");
  }

  // --- 7. EXCEL EXPORTER ENGINE ---
  function exportPayrollToExcel() {
    const calc = computePayroll();

    const ws_data = [
      [state.settings.companyName],
      [state.settings.companyAddress],
      ["Monthly Pay Slip Registry"],
      [],
      [`Salary Period: ${state.settings.period}`],
      [`Salary for the month ${state.settings.period}`],
      [],
      ["ID", "Name", "Salary", "per day", "days present", "Total Amt", "Shift Allowance (Tea)", "Net pay", "OT Rate/Hr", "OT Hours", "Amt in Hrs", "Salary pay (Grand Net)", "Designation"]
    ];

    calc.list.forEach((item, index) => {
      ws_data.push([
        item.employee.id,
        item.employee.name,
        item.employee.salary,
        Number((item.employee.salary / state.settings.daysMonth).toFixed(4)),
        item.daysPresent,
        Number(item.baseEarned.toFixed(2)),
        Number(item.teaAllowance.toFixed(2)),
        Number(item.netPayBeforeOT.toFixed(2)),
        Number(item.otRate.toFixed(4)),
        item.otHours,
        Number(item.otAmount.toFixed(4)),
        Number(item.netPay.toFixed(4)),
        item.employee.designation
      ]);
    });

    ws_data.push([]); // spacer row

    const totalRow = ["", "", calc.totalGross, "", "", "", "", "", "", "", "", calc.totalNet, ""];
    ws_data.push(totalRow);

    if (state.settings.additionalExpenses > 0) {
      ws_data.push(["", "", "", "", "", "", "", "", "", "Sundari Amma", "", state.settings.additionalExpenses, ""]);
      ws_data.push([]);
      ws_data.push(["", "", "", "", "", "", "", "", "", "", "", calc.totalNet + state.settings.additionalExpenses, ""]);
    }

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(ws_data);

    XLSX.utils.book_append_sheet(wb, ws, "Payroll Registry");

    const filename = `Salary_Register_${state.settings.period.replace(/\s+/g, '_')}.xlsx`;
    XLSX.writeFile(wb, filename);
    showToast(`Salary Register exported to ${filename} successfully.`, "success");
  }

  // Export detail sheet of a saved run
  function exportSavedRunToExcel(run) {
    const ws_data = [
      [run.company],
      ["Saved Payroll Run Record"],
      [],
      [`Salary Period: ${run.period}`],
      [`Calculation Date: ${run.date}`],
      [],
      ["ID", "Name", "Gross Base", "Days Present", "Tea Allowance", "OT Hours", "OT Amount", "Net Pay", "Designation"]
    ];

    run.details.forEach(item => {
      ws_data.push([
        item.employeeId,
        item.name,
        item.salary,
        item.daysPresent,
        item.teaAllowance,
        item.otHours,
        item.otAmount,
        item.netPay,
        item.designation
      ]);
    });

    ws_data.push([]);
    ws_data.push(["", "", "", "", "", "", "Total Net Pay:", run.totalNet, ""]);

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(ws_data);
    XLSX.utils.book_append_sheet(wb, ws, "Saved Run Record");
    XLSX.writeFile(wb, `Saved_Run_${run.period.replace(/\s+/g, '_')}.xlsx`);
    showToast("Saved payroll run exported successfully.", "success");
  }

  // --- 8. CLIENT-SIDE PDF PAYSLIP GENERATOR ---
  function generatePayslipPDF(employee, calcItem, settings) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF('p', 'mm', 'a4');
    const currency = settings.currency || "Rs. ";

    // Header Background Accent Card
    doc.setFillColor(30, 41, 59);
    doc.rect(0, 0, 210, 42, 'F');

    // Corporate Name and Header Text
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(22);
    doc.text(settings.companyName.toUpperCase(), 15, 18);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(203, 213, 225);
    doc.text(settings.companyAddress, 15, 25);
    doc.text(`Salary Pay Slip  |  Statement for the month of ${settings.period}`, 15, 31);

    // Left Border Stripe Accent
    doc.setFillColor(37, 99, 235);
    doc.rect(15, 52, 2, 28, 'F');

    // Employee & Payroll Info Grid
    doc.setTextColor(30, 41, 59);

    // Column 1
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("EMPLOYEE DETAILS", 20, 56);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text("Employee Name:", 20, 62);
    doc.setTextColor(30, 41, 59);
    doc.text(employee.name, 52, 62);

    doc.setTextColor(100, 116, 139);
    doc.text("Employee ID:", 20, 68);
    doc.setTextColor(30, 41, 59);
    doc.text(employee.id, 52, 68);

    doc.setTextColor(100, 116, 139);
    doc.text("Designation:", 20, 74);
    doc.setTextColor(30, 41, 59);
    doc.text(employee.designation, 52, 74);

    doc.setTextColor(100, 116, 139);
    doc.text("Department:", 20, 80);
    doc.setTextColor(30, 41, 59);
    doc.text(employee.department, 52, 80);

    // Column 2
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("PAYMENT SUMMARY", 120, 56);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text("Pay Period:", 120, 62);
    doc.setTextColor(30, 41, 59);
    doc.text(settings.period, 155, 62);

    doc.setTextColor(100, 116, 139);
    doc.text("Days in Month:", 120, 68);
    doc.setTextColor(30, 41, 59);
    doc.text(String(settings.daysMonth), 155, 68);

    doc.setTextColor(100, 116, 139);
    doc.text("Days Attended:", 120, 74);
    doc.setTextColor(30, 41, 59);
    doc.text(`${calcItem.daysPresent} days`, 155, 74);

    doc.setTextColor(100, 116, 139);
    doc.text("Payment Date:", 120, 80);
    doc.setTextColor(30, 41, 59);
    doc.text("1st of next month", 155, 80);

    // Divider Line
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.5);
    doc.line(15, 90, 195, 90);

    // Earnings Table Header
    doc.setFillColor(248, 250, 252);
    doc.rect(15, 96, 180, 8, 'F');
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text("EARNINGS & ALLOWANCES BREAKDOWN", 18, 101.5);
    doc.text("QTY / DAYS", 115, 101.5);
    doc.text("RATE", 150, 101.5);
    doc.text("TOTAL AMOUNT", 175, 101.5);

    // Table Content Rows
    doc.setFont("helvetica", "normal");
    doc.setTextColor(30, 41, 59);
    doc.setFontSize(9.5);

    let rowY = 112;

    // Row 1: Basic earned
    doc.text("Basic Earnings (Earned on Days Present)", 18, rowY);
    doc.text(`${calcItem.daysPresent} / ${settings.daysMonth} days`, 115, rowY);
    doc.text(`${currency}${(employee.salary / settings.daysMonth).toFixed(2)}`, 150, rowY);
    doc.text(`${currency}${Math.round(calcItem.baseEarned).toLocaleString()}`, 175, rowY);
    doc.line(15, rowY + 4, 195, rowY + 4);

    // Row 2: Tea Allowance
    rowY += 10;
    doc.text("Tea Allowance (Shift allowance)", 18, rowY);
    doc.text(`${employee.teaDays || 0} days`, 115, rowY);
    doc.text(`${currency}${settings.teaRate}`, 150, rowY);
    doc.text(`${currency}${Math.round(calcItem.teaAllowance).toLocaleString()}`, 175, rowY);
    doc.line(15, rowY + 4, 195, rowY + 4);

    // Row 3: Overtime amount
    rowY += 10;
    doc.text("Overtime Allowance (OT)", 18, rowY);
    doc.text(`${calcItem.otHours} hours`, 115, rowY);
    doc.text(`${currency}${calcItem.otRate.toFixed(2)}/hr`, 150, rowY);
    doc.text(`${currency}${Math.round(calcItem.otAmount).toLocaleString()}`, 175, rowY);
    doc.line(15, rowY + 4, 195, rowY + 4);

    // Row 4: Total Gross / Net pay
    rowY += 15;
    doc.setFillColor(239, 246, 255);
    doc.rect(15, rowY - 6, 180, 10, 'F');
    doc.setFont("helvetica", "bold");
    doc.setTextColor(37, 99, 235);
    doc.text("NET SALARY PAYOUT", 18, rowY);
    doc.text(`${currency}${Math.round(calcItem.netPay).toLocaleString()}`, 175, rowY);

    // Spell Amount In Words
    rowY += 12;
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    const amountInWords = convertNumberToWords(Math.round(calcItem.netPay)) + " Only";
    doc.text(`Amount in Words: ${amountInWords}`, 18, rowY);

    // Notes
    rowY += 18;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text("Remarks & Instructions:", 18, rowY);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text("1. This is a computer generated pay statement and does not require a physical signature.", 18, rowY + 6);
    doc.text("2. Please contact HR department for any inquiries relating to calculations or discrepancies.", 18, rowY + 11);

    // Signatures
    rowY += 45;
    doc.setDrawColor(203, 213, 225);
    doc.line(18, rowY, 78, rowY);
    doc.line(135, rowY, 195, rowY);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text("Employee Signature", 30, rowY + 5);
    doc.text("HR Manager Signature", 150, rowY + 5);

    // Download PDF Trigger
    const filename = `Payslip_${employee.name.replace(/\s+/g, '_')}_${settings.period.replace(/\s+/g, '_')}.pdf`;
    doc.save(filename);
    showToast(`Payslip PDF for ${employee.name} generated successfully.`, "success");
  }

  // Numbers to Words converter helper
  function convertNumberToWords(amount) {
    const words = {
      0: 'Zero', 1: 'One', 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine',
      10: 'Ten', 11: 'Eleven', 12: 'Twelve', 13: 'Thirteen', 14: 'Fourteen', 15: 'Fifteen', 16: 'Sixteen',
      17: 'Seventeen', 18: 'Eighteen', 19: 'Nineteen', 20: 'Twenty', 30: 'Thirty', 40: 'Forty', 50: 'Fifty',
      60: 'Sixty', 70: 'Seventy', 80: 'Eighty', 90: 'Ninety'
    };

    if (amount in words) return words[amount];

    let wordStr = '';

    if (amount >= 100000) {
      wordStr += convertNumberToWords(Math.floor(amount / 100000)) + ' Lakh ';
      amount %= 100000;
    }

    if (amount >= 1000) {
      wordStr += convertNumberToWords(Math.floor(amount / 1000)) + ' Thousand ';
      amount %= 1000;
    }

    if (amount >= 100) {
      wordStr += convertNumberToWords(Math.floor(amount / 100)) + ' Hundred ';
      amount %= 100;
    }

    if (amount > 0) {
      if (wordStr !== '') wordStr += 'and ';

      if (amount < 20) {
        wordStr += words[amount];
      } else {
        wordStr += words[Math.floor(amount / 10) * 10];
        if (amount % 10 > 0) {
          wordStr += '-' + words[amount % 10];
        }
      }
    }

    return wordStr.trim();
  }

  // --- 9. SAVED RUNS & CONTROL LOGICS ---
  async function saveCurrentPayrollRun() {
    const calc = computePayroll();
    const period = state.settings.period;

    const runDetails = calc.list.map(item => ({
      employeeId: item.employee.id,
      name: item.employee.name,
      salary: item.employee.salary,
      daysPresent: item.daysPresent,
      teaAllowance: item.teaAllowance,
      otHours: item.otHours,
      otAmount: item.otAmount,
      netPay: item.netPay,
      designation: item.employee.designation
    }));

    const runPayload = {
      period,
      company: state.settings.companyName,
      employeesCount: calc.totalEmployees,
      totalNet: calc.totalNet + (state.settings.additionalExpenses || 0),
      details: runDetails
    };

    try {
      const res = await apiFetch('/api/runs/save', {
        method: 'POST',
        body: JSON.stringify(runPayload)
      });
      showToast(res.message || "Payroll run saved successfully.", "success");
      await loadState();
      renderPayslipsView();
    } catch (err) {
      // Handled in apiFetch
    }
  }

  // Bulk PDF Downloader
  function downloadAllPayslips() {
    const calc = computePayroll();
    if (calc.list.length === 0) {
      showToast("No employee records to generate payslips for.", "danger");
      return;
    }

    if (confirm(`Generate and download all ${calc.list.length} payslips sequentially?`)) {
      calc.list.forEach((item, index) => {
        setTimeout(() => {
          generatePayslipPDF(item.employee, item, state.settings);
        }, index * 800);
      });
      showToast("Started bulk downloads of payslips.", "success");
    }
  }

  // --- 10. TOAST NOTIFICATIONS ---
  function showToast(message, type = "primary") {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;

    let iconName = "info";
    if (type === 'success') iconName = "check-circle";
    else if (type === 'warning') iconName = "alert-triangle";
    else if (type === 'danger') iconName = "x-circle";

    toast.innerHTML = `
      <i data-lucide="${iconName}"></i>
      <div class="toast-message">${message}</div>
      <button class="toast-close"><i data-lucide="x"></i></button>
    `;

    container.appendChild(toast);
    lucide.createIcons();

    // Trigger close action
    const closeBtn = toast.querySelector('.toast-close');
    closeBtn.addEventListener('click', () => {
      toast.style.animation = "fadeIn 0.2s reverse forwards";
      setTimeout(() => toast.remove(), 200);
    });

    // Auto-remove after 4 seconds
    setTimeout(() => {
      if (toast.parentNode) {
        toast.style.animation = "fadeIn 0.2s reverse forwards";
        setTimeout(() => toast.remove(), 200);
      }
    }, 4000);
  }

  // --- 11. HR AUTHENTICATION SYSTEM ---
  async function checkAuth() {
    try {
      const data = await apiFetch('/api/check-auth');
      const loginView = document.getElementById('login-view');
      if (data.authenticated) {
        loginView.classList.add('hidden');
        return true;
      } else {
        loginView.classList.remove('hidden');
        return false;
      }
    } catch (err) {
      document.getElementById('login-view').classList.remove('hidden');
      return false;
    }
  }

  // --- 12. APP INITIALIZATION & BINDINGS ---
  async function init() {
    const authenticated = await checkAuth();
    if (authenticated) {
      await loadState();
      renderDashboardView();
    }
    initRouting();
    initEmployeeModalEvents();
    initExcelEvents();

    // Bind HR Login Form
    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = document.getElementById('login-id').value.trim();
      const password = document.getElementById('login-password').value.trim();

      try {
        const response = await fetch('/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        const data = await response.json();
        if (response.ok) {
          showToast("HR Authentication successful. Welcome back!", "success");
          document.getElementById('login-id').value = '';
          document.getElementById('login-password').value = '';
          
          await checkAuth();
          await loadState();
          renderDashboardView();
        } else {
          showToast(data.error || "Invalid HR credentials. Access denied.", "danger");
        }
      } catch (err) {
        showToast("Connection to authentication server failed.", "danger");
      }
    });

    // Bind Logout Button
    document.getElementById('sidebar-logout-btn').addEventListener('click', async (e) => {
      e.preventDefault();
      try {
        await apiFetch('/api/logout', { method: 'POST' });
        await checkAuth();
        showToast("Logged out successfully.", "warning");
      } catch (err) {
        showToast("Logout failed.", "danger");
      }
    });

    // Bind settings save button
    document.getElementById('save-settings-btn').addEventListener('click', async () => {
      const updatedSettings = {
        companyName: document.getElementById('set-company-name').value.trim(),
        companyAddress: document.getElementById('set-company-address').value.trim(),
        currency: document.getElementById('set-currency').value.trim(),
        period: document.getElementById('set-period').value.trim(),
        teaRate: parseFloat(document.getElementById('set-tea-rate').value) || 24,
        daysMonth: parseInt(document.getElementById('set-days-month').value) || 30,
        workHours: parseFloat(document.getElementById('set-work-hours').value) || 8,
        additionalExpenses: parseFloat(document.getElementById('set-additional-expenses').value) || 0
      };

      try {
        await apiFetch('/api/settings', {
          method: 'POST',
          body: JSON.stringify(updatedSettings)
        });
        
        state.settings = updatedSettings;

        // Update global displays
        renderDashboardView();
        renderAttendanceView();
        renderPayrollRunView();
        renderPayslipsView();

        showToast("Calculation parameters and organization settings saved.", "success");
      } catch (err) {
        // Handled in apiFetch
      }
    });

    // Bind Topbar action buttons
    document.getElementById('header-upload-btn').addEventListener('click', () => {
      document.querySelector('.sidebar-menu-item[data-view="attendance"]').click();
    });

    document.getElementById('header-run-btn').addEventListener('click', () => {
      document.querySelector('.sidebar-menu-item[data-view="payroll-run"]').click();
    });

    document.getElementById('view-all-payroll-btn').addEventListener('click', () => {
      document.querySelector('.sidebar-menu-item[data-view="payroll-run"]').click();
    });

    // Bind Quick Dashboard controls
    document.getElementById('action-import-excel').addEventListener('click', () => {
      document.querySelector('.sidebar-menu-item[data-view="attendance"]').click();
    });

    document.getElementById('action-export-payroll').addEventListener('click', () => {
      exportPayrollToExcel();
    });

    document.getElementById('action-download-slips').addEventListener('click', () => {
      document.querySelector('.sidebar-menu-item[data-view="payslips"]').click();
      setTimeout(() => downloadAllPayslips(), 500);
    });

    // Employee Search filter typing
    document.getElementById('employee-search').addEventListener('input', renderEmployeesView);
    document.getElementById('employee-dept-filter').addEventListener('change', renderEmployeesView);

    // Save Attendance modifications
    document.getElementById('save-attendance-btn').addEventListener('click', async () => {
      const dayInputs = document.querySelectorAll('.att-days-input');
      const teaInputs = document.querySelectorAll('.att-teadays-input');
      const otInputs = document.querySelectorAll('.att-ot-input');

      const attendancePayload = {};
      const teaDaysPayload = {};

      dayInputs.forEach(inp => {
        const id = inp.getAttribute('data-id');
        const val = parseFloat(inp.value);
        if (!attendancePayload[id]) attendancePayload[id] = { daysPresent: state.settings.daysMonth, otHours: 0 };
        attendancePayload[id].daysPresent = isNaN(val) ? state.settings.daysMonth : Math.min(31, Math.max(0, val));
      });

      teaInputs.forEach(inp => {
        const id = inp.getAttribute('data-id');
        const val = parseInt(inp.value) || 0;
        teaDaysPayload[id] = Math.min(31, Math.max(0, val));
      });

      otInputs.forEach(inp => {
        const id = inp.getAttribute('data-id');
        const val = parseFloat(inp.value) || 0;
        if (!attendancePayload[id]) attendancePayload[id] = { daysPresent: state.settings.daysMonth, otHours: 0 };
        attendancePayload[id].otHours = Math.max(0, val);
      });

      try {
        await apiFetch('/api/attendance/save', {
          method: 'POST',
          body: JSON.stringify({
            attendance: attendancePayload,
            employeesTeaDays: teaDaysPayload
          })
        });

        showToast("Attendance register and overtime hours calculated and saved.", "success");
        await loadState();
        
        // Update displays
        renderDashboardView();
        renderAttendanceView();
        renderPayrollRunView();
        renderPayslipsView();
      } catch (err) {
        // Handled in apiFetch
      }
    });

    // Reset Attendance
    document.getElementById('reset-attendance-btn').addEventListener('click', async () => {
      if (confirm("Reset attendance register of all employees to default days?")) {
        try {
          await apiFetch('/api/attendance/reset', { method: 'POST' });
          showToast("Attendance settings reset to defaults.", "warning");
          await loadState();
          renderAttendanceView();
        } catch (err) {
          // Handled in apiFetch
        }
      }
    });

    // Run payroll confirmation save
    document.getElementById('run-payroll-confirm-btn').addEventListener('click', () => {
      saveCurrentPayrollRun();
    });

    document.getElementById('save-run-btn').addEventListener('click', () => {
      saveCurrentPayrollRun();
    });

    // Export Excel from Payroll Run
    document.getElementById('export-excel-btn').addEventListener('click', () => {
      exportPayrollToExcel();
    });

    // Payslips search
    document.getElementById('payslip-search').addEventListener('input', renderPayslipsView);

    // Bulk download slips
    document.getElementById('download-all-slips-btn').addEventListener('click', () => {
      downloadAllPayslips();
    });

    // Initialize Lucide Icons
    lucide.createIcons();
  }

  // Execute App Initialization
  document.addEventListener('DOMContentLoaded', init);

})();
