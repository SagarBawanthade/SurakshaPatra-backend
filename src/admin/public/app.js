const state = {
  user: null,
  activeTab: 'contracts',
  contracts: [],
  contractStats: null,
  workflows: [],
  workflowStageCounts: {},
  contacts: [],
  templates: [],
  campaigns: [],
  activeContract: null,
  activeWorkflow: null,
  inFlightRequests: 0,
};

function $(id) {
  return document.getElementById(id);
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInr(raw) {
  const cleaned = String(raw || '').replace(/,/g, '').trim();
  if (/^\d+(\.\d+)?$/.test(cleaned)) {
    return `₹ ${Number(cleaned).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  }
  return raw ? `₹ ${raw}` : '—';
}

function formatContractRateDisplay(contract) {
  const mType = contract.measurementType || contract.measurement_type || '';
  if (mType === 'Percentage') {
    const cleaned = String(contract.rate || '').replace(/%+/g, '').trim();
    return cleaned ? `${cleaned}%` : '—';
  }
  return formatInr(contract.rate);
}

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

function debounce(fn, waitMs = 250) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), waitMs);
  };
}

function beginProgress() {
  state.inFlightRequests += 1;
  $('topProgressBar')?.classList.remove('hidden');
}

function endProgress() {
  state.inFlightRequests = Math.max(0, state.inFlightRequests - 1);
  if (state.inFlightRequests === 0) {
    $('topProgressBar')?.classList.add('hidden');
  }
}

async function withBusy(btn, busyLabel, task) {
  if (!btn) return task();
  const labelEl = btn.querySelector('.btn-label') || btn;
  const prevText = labelEl.textContent;
  const spinner = document.createElement('span');
  spinner.className = 'btn-spinner';
  spinner.setAttribute('aria-hidden', 'true');

  const existingIco = btn.querySelector('svg');
  if (existingIco) existingIco.classList.add('hidden');
  btn.prepend(spinner);
  btn.disabled = true;
  labelEl.textContent = busyLabel;

  try {
    return await task();
  } finally {
    spinner.remove();
    if (existingIco) existingIco.classList.remove('hidden');
    btn.disabled = false;
    labelEl.textContent = prevText;
  }
}

function showToast(message, type = 'info') {
  const container = $('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type}`;

  const iconSvg =
    type === 'success'
      ? '<svg class="ico" viewBox="0 0 20 20" fill="none"><path d="M4.5 10.5 8.2 14l7.3-7.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      : type === 'error'
        ? '<svg class="ico" viewBox="0 0 20 20" fill="none"><path d="M10 6.5v4.2M10 13.5h.01M10 2.8 2.5 16.2h15L10 2.8Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
        : '<svg class="ico" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7.5" stroke="currentColor" stroke-width="1.6"/><path d="M10 9v4.5M10 6.5h.01" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

  el.innerHTML = `${iconSvg}<span>${escapeHtml(message)}</span>`;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

async function apiFetch(url, options = {}) {
  beginProgress();
  try {
    const opts = {
      credentials: 'same-origin',
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
      ...options,
    };
    const res = await fetch(url, opts);
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : await res.text();
    if (!res.ok) {
      if (res.status === 401) showLoginView();
      const errMsg = typeof data === 'object' ? data?.message || data?.error : data;
      throw new Error(errMsg || `Request failed (${res.status})`);
    }
    return data;
  } finally {
    endProgress();
  }
}

function showLoginView() {
  $('loginView').classList.remove('hidden');
  $('dashboardView').classList.add('hidden');
}

function showDashboardView(user) {
  state.user = user;
  $('signedInUser').textContent = user?.username || 'admin';
  $('loginView').classList.add('hidden');
  $('dashboardView').classList.remove('hidden');
}

async function bootstrap() {
  try {
    const health = await fetch('/health').then((r) => r.json());
    $('infraBadges').innerHTML = `
      <span class="infra-badge">DB: ${escapeHtml(health.database || '—')}</span>
      <span class="infra-badge">PDF: ${escapeHtml(health.pdfStorage || '—')}</span>
    `;
  } catch {
    // non-fatal
  }

  try {
    const me = await apiFetch('/api/admin/auth/me');
    showDashboardView(me.user);
    await loadAllData();
  } catch {
    showLoginView();
  }
}

async function loadAllData() {
  await Promise.all([
    loadContracts(),
    loadWorkflows(),
    loadMarketingData(),
    loadGoogleSheetsStatus(),
  ]);
}

function buildContractFilterQuery() {
  const params = new URLSearchParams();
  const search = $('contractSearch').value.trim();
  const workType = $('filterWorkType').value;
  const deliveryStatus = $('filterStatus').value;
  if (search) params.set('search', search);
  if (workType) params.set('workType', workType);
  if (deliveryStatus) params.set('deliveryStatus', deliveryStatus);
  return params.toString();
}

async function loadContracts() {
  const qs = buildContractFilterQuery();
  $('quickCsvBtn').href = `/api/admin/contracts/export.csv${qs ? `?${qs}` : ''}`;
  $('quickXlsxBtn').href = `/api/admin/contracts/export.xlsx${qs ? `?${qs}` : ''}`;

  const data = await apiFetch(`/api/admin/contracts${qs ? `?${qs}` : ''}`);
  state.contracts = data.items || [];
  state.contractStats = data.stats || {};

  renderContractKpis();
  renderContractsTable();
}

function renderContractKpis() {
  const s = state.contractStats || {};
  $('kpiTotal').textContent = s.totalContracts ?? 0;
  $('navContractCount').textContent = s.totalContracts ?? 0;
  $('kpiSent').textContent = s.sentCount ?? 0;
  $('kpiAttention').textContent = (s.failedCount ?? 0) + (s.pendingCount ?? 0);
  $('kpiFailedSub').textContent = `${s.failedCount ?? 0} failed, ${s.pendingCount ?? 0} pending`;
  $('kpiValue').textContent = formatInr(s.totalValue ?? 0);

  const breakdown = Object.entries(s.byWorkType || {})
    .map(([k, v]) => `${k}: ${v}`)
    .join(' • ');
  $('kpiCategories').textContent = breakdown || 'No contracts yet';
}

function renderContractsTable() {
  const tbody = $('contractsTableBody');
  if (!state.contracts.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty-cell">No contracts match your current filter.</td></tr>';
    return;
  }

  tbody.innerHTML = state.contracts
    .map((c) => {
      const cn = c.contractNumber || c.contract_number;
      const owner = c.ownerDetails || {};
      const contractor = c.contractorDetails || {};
      const status = c.deliveryStatus || c.delivery_status || 'pending';
      const waReceipt = c.lastWhatsAppStatus
        ? `<div class="cell-sub">WA: ${escapeHtml(c.lastWhatsAppStatus)}</div>`
        : '';
      const r2Link =
        c.pdfUrl || c.pdf_url
          ? `<a href="${escapeHtml(c.pdfUrl || c.pdf_url)}" target="_blank" rel="noreferrer" class="btn btn-outline btn-xs js-stop-prop">PDF</a>`
          : '';

      return `
        <tr class="clickable-row" data-number="${escapeHtml(cn)}">
          <td>
            <div class="cell-main">${escapeHtml(cn)}</div>
            <div class="cell-sub">${escapeHtml(c.customerPhone || c.customer_phone)}</div>
          </td>
          <td>
            <span class="badge badge-neutral">${escapeHtml(c.workType || c.work_type)}</span>
            <div class="cell-sub">${escapeHtml(c.measurementType || c.measurement_type || '')}</div>
          </td>
          <td>
            <div class="cell-main">${escapeHtml(owner.name || '—')}</div>
            <div class="cell-sub">${escapeHtml(owner.phone || '')}</div>
          </td>
          <td>
            <div class="cell-main">${escapeHtml(contractor.name || '—')}</div>
            <div class="cell-sub">${escapeHtml(contractor.company || contractor.phone || '')}</div>
          </td>
          <td>
            <div class="cell-main">${escapeHtml(formatContractRateDisplay(c))}</div>
            <div class="cell-sub">${escapeHtml(c.rateUnit || c.rate_unit || '')}</div>
          </td>
          <td>
            <span class="badge badge-${escapeHtml(status)}">${escapeHtml(status)}</span>
            ${waReceipt}
          </td>
          <td>${escapeHtml(formatDate(c.createdAt || c.created_at))}</td>
          <td>
            <div class="inline-actions">
              <button class="btn btn-primary btn-xs js-open-contract" data-number="${escapeHtml(cn)}">Edit &amp; PDF</button>
              ${r2Link}
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('.js-stop-prop').forEach((el) => {
    el.addEventListener('click', (e) => e.stopPropagation());
  });
  tbody.querySelectorAll('tr.clickable-row').forEach((row) => {
    row.addEventListener('click', () => openContractDrawer(row.dataset.number));
  });
}

async function loadWorkflows() {
  const params = new URLSearchParams();
  const search = $('workflowSearch').value.trim();
  const stage = $('filterWorkflowStage').value;
  if (search) params.set('search', search);
  if (stage) params.set('stage', stage);
  const data = await apiFetch(`/api/admin/workflows${params.toString() ? `?${params}` : ''}`);
  state.workflows = data.items || [];
  state.workflowStageCounts = data.stageCounts || {};
  $('navWorkflowCount').textContent = data.total ?? state.workflows.length;
  renderWorkflowStages();
  renderWorkflowsTable();
}

function renderWorkflowStages() {
  const strip = $('workflowStageStrip');
  const activeStage = $('filterWorkflowStage').value;
  const entries = Object.entries(state.workflowStageCounts);
  strip.innerHTML = [
    `<button class="stage-chip ${!activeStage ? 'active' : ''}" data-stage="">All Stages</button>`,
    ...entries.map(
      ([st, cnt]) =>
        `<button class="stage-chip ${activeStage === st ? 'active' : ''}" data-stage="${escapeHtml(st)}">${escapeHtml(st)} (${cnt})</button>`,
    ),
  ].join('');
  strip.querySelectorAll('.stage-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      $('filterWorkflowStage').value = chip.dataset.stage;
      loadWorkflows();
    });
  });
}

function renderWorkflowsTable() {
  const tbody = $('workflowsTableBody');
  if (!state.workflows.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">No workflow sessions recorded yet.</td></tr>';
    return;
  }

  tbody.innerHTML = state.workflows
    .map((w, idx) => {
      const stage = w.stage || 'unknown';
      const lastReceipt = w.lastMessageStatus?.status || '—';
      return `
        <tr>
          <td>
            <div class="cell-main">${escapeHtml(w.customerProfileName || w.customerPhone)}</div>
            <div class="cell-sub">${escapeHtml(w.customerPhone)}</div>
          </td>
          <td>${escapeHtml(w.trigger?.messageText || '—')}</td>
          <td><span class="badge badge-${escapeHtml(stage)}">${escapeHtml(stage)}</span></td>
          <td>${escapeHtml(w.contract?.contractNumber || w.contract_number || '—')}</td>
          <td>${escapeHtml(lastReceipt)}</td>
          <td>${escapeHtml(formatDate(w.updatedAt))}</td>
          <td><button class="btn btn-outline btn-xs js-open-workflow" data-index="${idx}">Inspect</button></td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('.js-open-workflow').forEach((btn) => {
    btn.addEventListener('click', () => {
      const w = state.workflows[Number(btn.dataset.index)];
      $('workflowModalSubtitle').textContent = `${w.customerPhone} • ${w.stage}`;
      $('workflowModalJson').textContent = JSON.stringify(w, null, 2);
      $('workflowModalBackdrop').classList.remove('hidden');
    });
  });
}

function renderCivilRatesEditor(contract) {
  const section = $('civilRatesSection');
  const grid = $('civilRatesGrid');
  const sub = contract.subcategoryDetails || contract.projectDetails?.subcategoryDetails || null;
  if (!sub || contract.workType !== 'Civil') {
    section.classList.add('hidden');
    grid.innerHTML = '';
    return;
  }

  const fields = [];
  if (sub.hasSubstructure) {
    fields.push({ id: 'substructureRate', label: 'Substructure Rate (₹)', value: sub.substructureRate || '' });
  }
  if (sub.hasSuperstructure) {
    if (Array.isArray(sub.floorRates) && sub.floorRates.length > 0) {
      for (const fl of sub.floorRates) {
        fields.push({ id: `floor:${fl.key}`, label: `${fl.label} (₹)`, value: fl.rate || '' });
      }
    } else {
      fields.push({
        id: 'superstructureRate',
        label: `Superstructure (${sub.superstructureFloors || 'GF'}) (₹)`,
        value: sub.superstructureRate || '',
      });
    }
  }
  if (sub.hasCompoundWall) {
    fields.push({ id: 'compoundWallRate', label: 'Compound Wall Rate (₹)', value: sub.compoundWallRate || '' });
  }

  if (!fields.length) {
    section.classList.add('hidden');
    return;
  }

  section.classList.remove('hidden');
  grid.innerHTML = fields
    .map(
      (f) => `
      <label>
        <span>${escapeHtml(f.label)}</span>
        <input type="text" class="js-civil-rate" data-rate-id="${escapeHtml(f.id)}" value="${escapeHtml(f.value)}" />
      </label>
    `,
    )
    .join('');

  grid.querySelectorAll('.js-civil-rate').forEach((input) => {
    input.addEventListener('input', () => {
      if ($('editMeasurementType').value === 'Lumpsum') {
        let sum = 0;
        let hasNumeric = false;
        grid.querySelectorAll('.js-civil-rate').forEach((el) => {
          const val = el.value.replace(/,/g, '').trim();
          if (/^\d+(\.\d+)?$/.test(val)) {
            sum += Number(val);
            hasNumeric = true;
          }
        });
        if (hasNumeric && sum > 0) {
          $('editRate').value = String(Math.round(sum * 100) / 100);
        }
      }
    });
  });
}

function renderTradeScopesEditor(contract) {
  const section = $('tradeScopesSection');
  const list = $('tradeScopesList');
  const cat = contract.categoryDetails || contract.projectDetails?.categoryDetails || null;
  if (!cat || !Array.isArray(cat.sections) || cat.sections.length === 0) {
    section.classList.add('hidden');
    list.innerHTML = '';
    return;
  }

  section.classList.remove('hidden');
  list.innerHTML = cat.sections
    .map(
      (sec) => `
      <label class="scope-item">
        <input type="checkbox" class="js-trade-scope" value="${escapeHtml(sec.id)}" ${sec.included ? 'checked' : ''} />
        <span>${escapeHtml(sec.serial)}. ${escapeHtml(sec.label)}</span>
      </label>
    `,
    )
    .join('');
}

async function openContractDrawer(contractNumber) {
  try {
    const data = await apiFetch(`/api/admin/contracts/${encodeURIComponent(contractNumber)}`);
    const c = data.contract;
    state.activeContract = c;
    state.activeWorkflow = data.workflowSession;

    $('drawerTitle').textContent = `${c.contractNumber} • ${c.workType}`;
    $('drawerSubtitle').textContent = `Customer: ${c.customerPhone}${c.customerProfileName ? ` (${c.customerProfileName})` : ''} • Status: ${c.deliveryStatus}`;

    $('editWorkType').value = c.workType || 'Civil';
    $('editContractType').value = c.contractType || '';
    $('editMeasurementType').value = c.measurementType || 'Lumpsum';
    $('editRate').value = c.rate || '';
    $('editRateUnit').value = c.rateUnit || '';
    $('editMarketingOptOut').checked = Boolean(c.marketingOptOut);

    renderCivilRatesEditor(c);
    renderTradeScopesEditor(c);

    const o = c.ownerDetails || {};
    $('editOwnerName').value = o.name || '';
    $('editOwnerAge').value = o.age || '';
    $('editOwnerPhone').value = o.phone || '';
    $('editOwnerEmail').value = o.email || '';
    $('editOwnerGst').value = o.gst || '';
    $('editOwnerAddress').value = o.address || '';

    const ctr = c.contractorDetails || {};
    $('editContractorName').value = ctr.name || '';
    $('editContractorAge').value = ctr.age || '';
    $('editContractorPhone').value = ctr.phone || '';
    $('editContractorCompany').value = ctr.company || '';
    $('editContractorGst').value = ctr.gst || '';
    $('editContractorLicense').value = ctr.license || '';
    $('editContractorAddress').value = ctr.address || '';

    const p = c.projectDetails || {};
    $('editProjectTitle').value = p.projectTitle || '';
    $('editSiteAddress').value = p.siteAddress || '';
    $('editSiteVillageCity').value = p.siteVillageCity || '';
    $('editSiteTaluka').value = p.siteTaluka || '';
    $('editSiteDistrict').value = p.siteDistrict || '';
    $('editSurveyNumber').value = p.surveyNumber || '';
    $('editPlotNumber').value = p.plotNumber || '';
    $('editPlotArea').value = p.plotArea || '';
    $('editFloorsCount').value = p.floorsCount || '';
    $('editScopeNotes').value = p.scopeNotes || '';
    $('editAdminNotes').value = c.adminNotes || '';

    $('workflowJsonPreview').textContent = JSON.stringify(
      { rawFlowSubmission: c.rawFlowSubmission, workflowSession: data.workflowSession },
      null,
      2,
    );

    const history = c.editHistory || [];
    $('editHistoryList').innerHTML = history.length
      ? history
          .slice()
          .reverse()
          .map(
            (h) => `
            <div class="audit-item">
              <strong>${escapeHtml(h.editedBy)}</strong> • ${escapeHtml(formatDate(h.editedAt))}
              <div class="cell-sub">Updated: ${escapeHtml((h.changedFields || []).join(', ') || '—')}</div>
            </div>
          `,
          )
          .join('')
      : '<p class="muted">No edits recorded yet.</p>';

    refreshDrawerPdfPreview(c);
    switchSubtab('edit');
    $('contractDrawerBackdrop').classList.remove('hidden');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function refreshDrawerPdfPreview(contract) {
  const cn = encodeURIComponent(contract.contractNumber || contract.contract_number);
  const cacheBust = Date.now();
  const frame = $('drawerPdfFrame');
  const overlay = $('pdfLoadingOverlay');

  overlay?.classList.remove('hidden');
  frame.onload = () => overlay?.classList.add('hidden');
  frame.src = `/api/admin/contracts/${cn}/pdf?v=${cacheBust}`;
  $('drawerDownloadPdfBtn').href = `/api/admin/contracts/${cn}/pdf?download=1&v=${cacheBust}`;

  const storageType = contract.pdf?.storage || contract.pdf_storage || 'local';
  $('pdfStorageBadge').textContent = `(${storageType.toUpperCase()})`;

  const r2Url = contract.pdfUrl || contract.pdf_url;
  if (r2Url) {
    $('drawerR2ExternalLink').href = r2Url;
    $('drawerR2ExternalLink').classList.remove('hidden');
    $('drawerCopyR2Btn').classList.remove('hidden');
  } else {
    $('drawerR2ExternalLink').classList.add('hidden');
    $('drawerCopyR2Btn').classList.add('hidden');
  }
}

function collectContractEditPayload(regeneratePdf = false) {
  const payload = {
    workType: $('editWorkType').value,
    contractType: $('editContractType').value.trim(),
    measurementType: $('editMeasurementType').value,
    rate: $('editRate').value.trim(),
    rateUnit: $('editRateUnit').value.trim(),
    marketingOptOut: $('editMarketingOptOut').checked,
    ownerDetails: {
      name: $('editOwnerName').value.trim(),
      age: $('editOwnerAge').value.trim() || undefined,
      phone: $('editOwnerPhone').value.trim(),
      email: $('editOwnerEmail').value.trim() || undefined,
      gst: $('editOwnerGst').value.trim() || undefined,
      address: $('editOwnerAddress').value.trim(),
    },
    contractorDetails: {
      name: $('editContractorName').value.trim(),
      age: $('editContractorAge').value.trim() || undefined,
      phone: $('editContractorPhone').value.trim(),
      company: $('editContractorCompany').value.trim() || undefined,
      gst: $('editContractorGst').value.trim() || undefined,
      license: $('editContractorLicense').value.trim() || undefined,
      address: $('editContractorAddress').value.trim(),
    },
    projectDetails: {
      projectTitle: $('editProjectTitle').value.trim() || null,
      siteAddress: $('editSiteAddress').value.trim() || null,
      siteVillageCity: $('editSiteVillageCity').value.trim() || null,
      siteTaluka: $('editSiteTaluka').value.trim() || null,
      siteDistrict: $('editSiteDistrict').value.trim() || null,
      surveyNumber: $('editSurveyNumber').value.trim() || null,
      plotNumber: $('editPlotNumber').value.trim() || null,
      plotArea: $('editPlotArea').value.trim() || null,
      floorsCount: $('editFloorsCount').value.trim() || null,
      scopeNotes: $('editScopeNotes').value.trim() || null,
    },
    adminNotes: $('editAdminNotes').value,
    regeneratePdf,
  };

  const existingSub =
    state.activeContract?.subcategoryDetails ||
    state.activeContract?.projectDetails?.subcategoryDetails;
  if (existingSub && !$('civilRatesSection').classList.contains('hidden')) {
    const nextSub = structuredClone(existingSub);
    $('civilRatesGrid')
      .querySelectorAll('.js-civil-rate')
      .forEach((input) => {
        const key = input.dataset.rateId;
        const val = input.value.trim();
        if (key === 'substructureRate') nextSub.substructureRate = val || null;
        else if (key === 'superstructureRate') nextSub.superstructureRate = val || null;
        else if (key === 'compoundWallRate') nextSub.compoundWallRate = val || null;
        else if (key.startsWith('floor:')) {
          const floorKey = key.slice('floor:'.length);
          const fl = (nextSub.floorRates || []).find((item) => item.key === floorKey);
          if (fl) {
            fl.rate = val;
            const num = Number(val.replace(/,/g, ''));
            if (!Number.isNaN(num)) fl.numericValue = num;
          }
        }
      });
    payload.subcategoryDetails = nextSub;
    payload.projectDetails.subcategoryDetails = nextSub;
  }

  const existingCat =
    state.activeContract?.categoryDetails ||
    state.activeContract?.projectDetails?.categoryDetails;
  if (existingCat && !$('tradeScopesSection').classList.contains('hidden')) {
    const checkedIds = new Set(
      Array.from($('tradeScopesList').querySelectorAll('.js-trade-scope:checked')).map((c) => c.value),
    );
    const nextCat = structuredClone(existingCat);
    nextCat.sections = (nextCat.sections || []).map((sec) => ({
      ...sec,
      included: checkedIds.has(sec.id),
    }));
    const activeLabels = nextCat.sections.filter((s) => s.included).map((s) => s.shortLabel);
    nextCat.selected = nextCat.sections.filter((s) => s.included).map((s) => s.id);
    nextCat.selectedText = activeLabels.join(', ');
    payload.categoryDetails = nextCat;
    payload.projectDetails.categoryDetails = nextCat;
  }

  return payload;
}

async function saveActiveContract(regeneratePdf = false) {
  if (!state.activeContract) return;
  const cn = state.activeContract.contractNumber;
  const btn = regeneratePdf ? $('saveAndRegenBtn') : $('saveOnlyBtn');
  await withBusy(btn, regeneratePdf ? 'Updating PDF...' : 'Saving...', async () => {
    try {
      const payload = collectContractEditPayload(regeneratePdf);
      const data = await apiFetch(`/api/admin/contracts/${encodeURIComponent(cn)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      state.activeContract = data.contract;
      refreshDrawerPdfPreview(data.contract);
      await loadContracts();
      showToast(
        regeneratePdf ? 'Details updated & new PDF saved to storage!' : 'Contract details saved!',
        'success',
      );
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

async function loadMarketingData() {
  await Promise.all([loadMarketingContacts(), loadMarketingCampaigns()]);
}

async function loadMarketingContacts() {
  const wt = $('audienceWorkFilter').value;
  const qs = wt ? `?workType=${encodeURIComponent(wt)}` : '';
  const data = await apiFetch(`/api/admin/marketing/contacts${qs}`);
  state.contacts = data.items || [];
  renderContactsPicker();
}

function updateSelectedAudienceCount() {
  const checked = document.querySelectorAll('.js-contact-check:checked').length;
  const customCount = $('campCustomPhones')
    .value.split(/[\s,;]+/)
    .filter((s) => s.trim().length >= 10).length;
  $('selectedAudienceCount').textContent = checked + customCount;
}

function renderContactsPicker() {
  const el = $('contactsPicker');
  if (!state.contacts.length) {
    el.innerHTML = '<p class="muted">No customer contacts available yet.</p>';
    updateSelectedAudienceCount();
    return;
  }
  el.innerHTML = state.contacts
    .map(
      (c) => `
      <label class="contact-item">
        <span class="contact-left">
          <input type="checkbox" class="js-contact-check" value="${escapeHtml(c.phone)}" data-name="${escapeHtml(c.name)}" ${c.marketingOptOut ? 'disabled' : 'checked'} />
          <span>${escapeHtml(c.name)} <span class="muted">(${escapeHtml(c.phone)})</span></span>
        </span>
        <span class="cell-sub">${c.marketingOptOut ? 'Opted out' : escapeHtml((c.workTypes || []).join(', ') || 'Lead')}</span>
      </label>
    `,
    )
    .join('');

  el.querySelectorAll('.js-contact-check').forEach((chk) => {
    chk.addEventListener('change', () => {
      updateSelectedAudienceCount();
      updateWhatsAppPreview();
    });
  });
  updateSelectedAudienceCount();
  updateWhatsAppPreview();
}

function updateWhatsAppPreview() {
  const firstChecked = document.querySelector('.js-contact-check:checked');
  const sampleName = firstChecked?.dataset.name || 'Sagar';
  const bubble = $('waPreviewBubble');

  if ($('campType').value === 'text') {
    const body = $('campTextBody').value.trim();
    bubble.textContent = body
      ? body.replace(/\{\{name\}\}/gi, sampleName)
      : 'Type a text message above to preview...';
    return;
  }

  const tplName = $('campTemplateName').value.trim();
  const tpl = state.templates.find((t) => t.name === tplName);
  const bodyComp = tpl?.components?.find((c) => c.type === 'BODY');
  const params = $('campBodyParams')
    .value.split(',')
    .map((s) => s.trim().replace(/\{\{name\}\}/gi, sampleName))
    .filter(Boolean);

  if (bodyComp?.text) {
    let preview = bodyComp.text;
    params.forEach((p, idx) => {
      preview = preview.replace(`{{${idx + 1}}}`, p);
    });
    bubble.textContent = preview;
  } else if (tplName) {
    bubble.textContent = `[Template: ${tplName}]\nVariables: ${params.join(', ') || 'None'}`;
  } else {
    bubble.textContent = 'Select a Meta template or enter template details to preview...';
  }
}

async function loadMarketingCampaigns() {
  const data = await apiFetch('/api/admin/marketing/campaigns');
  state.campaigns = data.items || [];
  $('navCampaignCount').textContent = state.campaigns.length;
  const list = $('campaignsList');
  if (!state.campaigns.length) {
    list.innerHTML = '<p class="muted">No marketing campaigns sent yet.</p>';
    return;
  }
  list.innerHTML = state.campaigns
    .map((camp) => {
      const s = camp.stats || {};
      return `
        <div class="campaign-card">
          <div class="campaign-top">
            <strong>${escapeHtml(camp.name)}</strong>
            <span class="badge badge-${escapeHtml(camp.status)}">${escapeHtml(camp.status)}</span>
          </div>
          <div class="cell-sub">
            ${escapeHtml(camp.messageType === 'template' ? `Template: ${camp.templateName} (${camp.languageCode})` : '24h Text Message')}
            • ${escapeHtml(formatDate(camp.createdAt))}
          </div>
          <div class="campaign-metrics" style="margin-top:8px;">
            <span>Total: <strong>${s.total ?? 0}</strong></span>
            <span>Sent: <strong>${s.sent ?? 0}</strong></span>
            <span>Delivered: <strong>${s.delivered ?? 0}</strong></span>
            <span>Read: <strong>${s.read ?? 0}</strong></span>
            <span>Failed: <strong>${s.failed ?? 0}</strong></span>
          </div>
        </div>
      `;
    })
    .join('');
}

async function fetchMetaTemplates() {
  await withBusy($('syncTemplatesBtn'), 'Fetching...', async () => {
    try {
      const data = await apiFetch('/api/admin/marketing/templates');
      state.templates = data.items || [];
      const sel = $('campTemplateSelect');
      sel.innerHTML = [
        '<option value="">-- Select Meta Template --</option>',
        ...state.templates.map(
          (t) =>
            `<option value="${escapeHtml(t.name)}" data-lang="${escapeHtml(t.language)}">${escapeHtml(t.name)} (${escapeHtml(t.language)} • ${escapeHtml(t.status)})</option>`,
        ),
      ].join('');
      showToast(`Fetched ${state.templates.length} Meta templates`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

async function loadGoogleSheetsStatus() {
  try {
    const s = await apiFetch('/api/admin/integrations/google-sheets');
    $('gsWebhookUrl').value = s.webhookUrl || '';
    $('gsSpreadsheetId').value = s.spreadsheetId || '';
    $('gsTabName').value = s.tabName || 'Contracts';
    $('gsStatusBadge').textContent = s.configured
      ? `Connected (${s.mode})${s.lastSyncedAt ? ` • Last synced: ${formatDate(s.lastSyncedAt)}` : ''}`
      : 'Not configured yet — enter Apps Script URL or Service Account';
  } catch {
    // non-fatal
  }
}

async function triggerGoogleSheetsSync(btn) {
  await withBusy(btn, 'Syncing...', async () => {
    try {
      const res = await apiFetch('/api/admin/integrations/google-sheets/sync', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await loadGoogleSheetsStatus();
      showToast(`Synced ${res.rowCount} contracts to Google Sheets (${res.tabName})!`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
  });
  const titles = {
    contracts: ['Contracts Overview', 'View, edit, update contract PDFs, and track deliveries in real time'],
    workflows: ['Workflow Funnel', 'Full WhatsApp Flow journey, triggers, drafts, and delivery receipts'],
    marketing: ['WhatsApp Marketing', 'Send Meta-approved template campaigns to customers & leads'],
    exports: ['Exports & Google Sheets', 'Export CSV/Excel files or sync directly to Google Sheets'],
  };
  const [title, sub] = titles[tabName] || titles.contracts;
  $('pageTitle').textContent = title;
  $('pageSubtitle').textContent = sub;
}

function switchSubtab(name) {
  document.querySelectorAll('.subtab').forEach((b) => {
    b.classList.toggle('active', b.dataset.subtab === name);
  });
  document.querySelectorAll('.subtab-panel').forEach((p) => {
    p.classList.toggle('hidden', p.dataset.subpanel !== name);
  });
}

// Event Wiring
$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('loginError').classList.add('hidden');
  await withBusy($('loginSubmitBtn'), 'Signing in...', async () => {
    try {
      const data = await apiFetch('/api/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          username: $('loginUsername').value.trim(),
          password: $('loginPassword').value,
        }),
      });
      $('loginPassword').value = '';
      showDashboardView(data.user);
      await loadAllData();
    } catch (err) {
      $('loginError').textContent = err.message;
      $('loginError').classList.remove('hidden');
    }
  });
});

$('logoutBtn').addEventListener('click', async () => {
  await apiFetch('/api/admin/auth/logout', { method: 'POST' }).catch(() => {});
  showLoginView();
});

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

document.querySelectorAll('.subtab').forEach((btn) => {
  btn.addEventListener('click', () => switchSubtab(btn.dataset.subtab));
});

$('refreshAllBtn').addEventListener('click', () => {
  const ico = $('refreshAllBtn').querySelector('.js-refresh-ico');
  ico?.classList.add('spin-active');
  return withBusy($('refreshAllBtn'), 'Refreshing...', () =>
    loadAllData()
      .then(() => showToast('Refreshed all data', 'success'))
      .finally(() => ico?.classList.remove('spin-active')),
  );
});

$('contractSearch').addEventListener('input', debounce(loadContracts, 250));
$('filterWorkType').addEventListener('change', loadContracts);
$('filterStatus').addEventListener('change', loadContracts);
$('workflowSearch').addEventListener('input', debounce(loadWorkflows, 250));
$('filterWorkflowStage').addEventListener('change', loadWorkflows);

$('closeDrawerBtn').addEventListener('click', () => $('contractDrawerBackdrop').classList.add('hidden'));
$('closeWorkflowModalBtn').addEventListener('click', () => $('workflowModalBackdrop').classList.add('hidden'));

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    $('contractDrawerBackdrop').classList.add('hidden');
    $('workflowModalBackdrop').classList.add('hidden');
  }
});

$('saveOnlyBtn').addEventListener('click', () => saveActiveContract(false));
$('saveAndRegenBtn').addEventListener('click', () => saveActiveContract(true));

$('resendWhatsappBtn').addEventListener('click', async () => {
  if (!state.activeContract) return;
  await withBusy($('resendWhatsappBtn'), 'Sending...', async () => {
    try {
      const res = await apiFetch(
        `/api/admin/contracts/${encodeURIComponent(state.activeContract.contractNumber)}/resend`,
        { method: 'POST' },
      );
      state.activeContract = res.contract;
      await loadContracts();
      showToast('Contract PDF sent on WhatsApp!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
});

$('deleteContractBtn').addEventListener('click', async () => {
  if (!state.activeContract) return;
  const cn = state.activeContract.contractNumber;
  if (!window.confirm(`Delete contract ${cn} from the database?`)) return;
  await withBusy($('deleteContractBtn'), 'Deleting...', async () => {
    try {
      await apiFetch(`/api/admin/contracts/${encodeURIComponent(cn)}`, { method: 'DELETE' });
      $('contractDrawerBackdrop').classList.add('hidden');
      await loadContracts();
      showToast(`Deleted contract ${cn}`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
});

$('drawerCopyR2Btn').addEventListener('click', async () => {
  const url = state.activeContract?.pdfUrl || state.activeContract?.pdf_url;
  if (!url) return;
  await navigator.clipboard.writeText(url);
  showToast('Copied Cloudflare R2 PDF link!', 'success');
});

$('campType').addEventListener('change', () => {
  const isTpl = $('campType').value === 'template';
  $('templateFields').classList.toggle('hidden', !isTpl);
  $('campLangGroup').classList.toggle('hidden', !isTpl);
  $('textFields').classList.toggle('hidden', isTpl);
  updateWhatsAppPreview();
});

$('campTemplateSelect').addEventListener('change', () => {
  const sel = $('campTemplateSelect');
  const opt = sel.selectedOptions[0];
  if (!opt || !opt.value) return;
  $('campTemplateName').value = opt.value;
  $('campLang').value = opt.dataset.lang || 'en';
  updateWhatsAppPreview();
});

$('campTemplateName').addEventListener('input', updateWhatsAppPreview);
$('campBodyParams').addEventListener('input', updateWhatsAppPreview);
$('campTextBody').addEventListener('input', updateWhatsAppPreview);
$('campCustomPhones').addEventListener('input', updateSelectedAudienceCount);

$('syncTemplatesBtn').addEventListener('click', fetchMetaTemplates);
$('refreshCampaignsBtn').addEventListener('click', () =>
  withBusy($('refreshCampaignsBtn'), 'Refreshing...', loadMarketingCampaigns),
);
$('audienceWorkFilter').addEventListener('change', loadMarketingContacts);
$('selectAllContactsBtn').addEventListener('click', () => {
  document.querySelectorAll('.js-contact-check:not(:disabled)').forEach((c) => {
    c.checked = true;
  });
  updateSelectedAudienceCount();
  updateWhatsAppPreview();
});
$('clearContactsBtn').addEventListener('click', () => {
  document.querySelectorAll('.js-contact-check').forEach((c) => {
    c.checked = false;
  });
  updateSelectedAudienceCount();
  updateWhatsAppPreview();
});

$('campaignForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const recipients = [];
  document.querySelectorAll('.js-contact-check:checked').forEach((chk) => {
    recipients.push({ phone: chk.value, name: chk.dataset.name });
  });
  const customRaw = $('campCustomPhones').value.trim();
  if (customRaw) {
    for (const part of customRaw.split(/[\s,;]+/)) {
      if (part.trim()) recipients.push({ phone: part.trim(), name: part.trim() });
    }
  }
  if (!recipients.length) {
    showToast('Select or enter at least one phone number', 'error');
    return;
  }

  const bodyParams = $('campBodyParams')
    .value.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  await withBusy($('launchCampaignBtn'), 'Sending Campaign...', async () => {
    try {
      const data = await apiFetch('/api/admin/marketing/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name: $('campName').value.trim(),
          messageType: $('campType').value,
          templateName: $('campTemplateName').value.trim(),
          languageCode: $('campLang').value.trim() || 'en',
          bodyParams,
          textBody: $('campTextBody').value.trim(),
          recipients,
        }),
      });
      const stats = data.campaign?.stats || {};
      showToast(`Campaign finished: ${stats.sent || 0} sent, ${stats.failed || 0} failed`, 'success');
      await loadMarketingCampaigns();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
});

$('googleSheetsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  await withBusy($('saveGsSettingsBtn'), 'Saving...', async () => {
    try {
      await apiFetch('/api/admin/integrations/google-sheets', {
        method: 'PUT',
        body: JSON.stringify({
          webhookUrl: $('gsWebhookUrl').value.trim(),
          spreadsheetId: $('gsSpreadsheetId').value.trim(),
          tabName: $('gsTabName').value.trim() || 'Contracts',
        }),
      });
      await loadGoogleSheetsStatus();
      showToast('Google Sheets settings saved!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
});

$('syncGoogleSheetsBtn').addEventListener('click', () => triggerGoogleSheetsSync($('syncGoogleSheetsBtn')));
$('syncSheetsQuickBtn').addEventListener('click', () => triggerGoogleSheetsSync($('syncSheetsQuickBtn')));
$('toggleAppsScriptHelpBtn').addEventListener('click', () => {
  $('appsScriptHelpBox').classList.toggle('hidden');
});

bootstrap();
