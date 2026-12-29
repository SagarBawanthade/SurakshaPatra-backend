import ExcelJS from 'exceljs';

export const CONTRACT_EXPORT_COLUMNS = [
  { header: 'Contract No', key: 'contractNumber', width: 24 },
  { header: 'Created At', key: 'createdAt', width: 22 },
  { header: 'Customer Phone', key: 'customerPhone', width: 16 },
  { header: 'WhatsApp Name', key: 'customerProfileName', width: 20 },
  { header: 'Work Type', key: 'workType', width: 16 },
  { header: 'Contract Type', key: 'contractType', width: 15 },
  { header: 'Pricing Type', key: 'measurementType', width: 14 },
  { header: 'Rate / Value', key: 'rate', width: 16 },
  { header: 'Rate Unit', key: 'rateUnit', width: 14 },
  { header: 'Owner Name', key: 'ownerName', width: 22 },
  { header: 'Owner Age', key: 'ownerAge', width: 10 },
  { header: 'Owner Phone', key: 'ownerPhone', width: 16 },
  { header: 'Owner Address', key: 'ownerAddress', width: 28 },
  { header: 'Owner Email', key: 'ownerEmail', width: 24 },
  { header: 'Owner GST', key: 'ownerGst', width: 18 },
  { header: 'Contractor Name', key: 'contractorName', width: 22 },
  { header: 'Contractor Age', key: 'contractorAge', width: 14 },
  { header: 'Contractor Phone', key: 'contractorPhone', width: 16 },
  { header: 'Contractor Address', key: 'contractorAddress', width: 28 },
  { header: 'Contractor Company', key: 'contractorCompany', width: 22 },
  { header: 'Contractor GST', key: 'contractorGst', width: 18 },
  { header: 'Contractor License', key: 'contractorLicense', width: 18 },
  { header: 'Site Address', key: 'siteAddress', width: 28 },
  { header: 'Village / City', key: 'siteVillageCity', width: 16 },
  { header: 'Taluka', key: 'siteTaluka', width: 14 },
  { header: 'District', key: 'siteDistrict', width: 14 },
  { header: 'Survey / Gat No', key: 'surveyNumber', width: 16 },
  { header: 'Plot No', key: 'plotNumber', width: 12 },
  { header: 'Plot Area', key: 'plotArea', width: 14 },
  { header: 'Floors', key: 'floorsCount', width: 10 },
  { header: 'Scope / Subcategories', key: 'scopeSummary', width: 32 },
  { header: 'Scope Notes', key: 'scopeNotes', width: 28 },
  { header: 'Delivery Status', key: 'deliveryStatus', width: 16 },
  { header: 'WhatsApp Read Status', key: 'lastWhatsAppStatus', width: 18 },
  { header: 'PDF URL', key: 'pdfUrl', width: 48 },
  { header: 'Admin Notes', key: 'adminNotes', width: 26 },
];

export function flattenContractForExport(contract) {
  const owner = contract.ownerDetails || {};
  const contractor = contract.contractorDetails || {};
  const project = contract.projectDetails || {};
  const scopeSummary =
    contract.subcategoryDetails?.selectedText ||
    project.subcategoryDetails?.selectedText ||
    contract.categoryDetails?.selectedText ||
    project.categoryDetails?.selectedText ||
    '';

  return {
    contractNumber: contract.contractNumber || contract.contract_number || '',
    createdAt: contract.createdAt || contract.created_at || '',
    customerPhone: contract.customerPhone || contract.customer_phone || '',
    customerProfileName: contract.customerProfileName || contract.customer_profile_name || '',
    workType: contract.workType || contract.work_type || '',
    contractType: contract.contractType || contract.contract_type || '',
    measurementType: contract.measurementType || contract.measurement_type || '',
    rate: contract.rate || '',
    rateUnit: contract.rateUnit || contract.rate_unit || '',
    ownerName: owner.name || '',
    ownerAge: owner.age || '',
    ownerPhone: owner.phone || '',
    ownerAddress: owner.address || '',
    ownerEmail: owner.email || '',
    ownerGst: owner.gst || '',
    contractorName: contractor.name || '',
    contractorAge: contractor.age || '',
    contractorPhone: contractor.phone || '',
    contractorAddress: contractor.address || '',
    contractorCompany: contractor.company || '',
    contractorGst: contractor.gst || '',
    contractorLicense: contractor.license || '',
    siteAddress: project.siteAddress || '',
    siteVillageCity: project.siteVillageCity || '',
    siteTaluka: project.siteTaluka || '',
    siteDistrict: project.siteDistrict || '',
    surveyNumber: project.surveyNumber || '',
    plotNumber: project.plotNumber || '',
    plotArea: project.plotArea || '',
    floorsCount: project.floorsCount || '',
    scopeSummary,
    scopeNotes: project.scopeNotes || '',
    deliveryStatus: contract.deliveryStatus || contract.delivery_status || '',
    lastWhatsAppStatus: contract.lastWhatsAppStatus || '',
    pdfUrl: contract.pdfUrl || contract.pdf_url || contract.pdf?.url || contract.pdf?.publicUrl || '',
    adminNotes: contract.adminNotes || contract.admin_notes || '',
  };
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildContractsCsv(contracts = []) {
  const headerLine = CONTRACT_EXPORT_COLUMNS.map((c) => escapeCsvCell(c.header)).join(',');
  const rows = contracts.map((contract) => {
    const flat = flattenContractForExport(contract);
    return CONTRACT_EXPORT_COLUMNS.map((col) => escapeCsvCell(flat[col.key])).join(',');
  });
  return `\uFEFF${[headerLine, ...rows].join('\r\n')}\r\n`;
}

export async function buildContractsWorkbookBuffer({
  contracts = [],
  workflowSessions = [],
  campaigns = [],
} = {}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Suraksha Patra Admin';
  workbook.created = new Date();

  const contractsSheet = workbook.addWorksheet('Contracts', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  contractsSheet.columns = CONTRACT_EXPORT_COLUMNS;
  for (const contract of contracts) {
    const flat = flattenContractForExport(contract);
    const row = contractsSheet.addRow(flat);
    if (flat.pdfUrl && /^https?:\/\//i.test(flat.pdfUrl)) {
      const pdfCell = row.getCell('pdfUrl');
      pdfCell.value = { text: flat.pdfUrl, hyperlink: flat.pdfUrl };
      pdfCell.font = { color: { argb: 'FF1D4ED8' }, underline: true };
    }
  }
  styleHeaderRow(contractsSheet.getRow(1));

  const sessionsSheet = workbook.addWorksheet('Workflow Sessions', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  sessionsSheet.columns = [
    { header: 'Flow Token', key: 'flowToken', width: 34 },
    { header: 'Customer Phone', key: 'customerPhone', width: 16 },
    { header: 'WhatsApp Name', key: 'customerProfileName', width: 20 },
    { header: 'Stage', key: 'stage', width: 18 },
    { header: 'Trigger Message', key: 'triggerMessage', width: 20 },
    { header: 'Contract No', key: 'contractNumber', width: 24 },
    { header: 'Work Type', key: 'workType', width: 16 },
    { header: 'Error Message', key: 'errorMessage', width: 32 },
    { header: 'Updated At', key: 'updatedAt', width: 22 },
  ];
  for (const s of workflowSessions) {
    sessionsSheet.addRow({
      flowToken: s.flowToken || s.flow_token || '',
      customerPhone: s.customerPhone || s.customer_phone || '',
      customerProfileName: s.customerProfileName || s.customer_profile_name || '',
      stage: s.stage || '',
      triggerMessage: s.trigger?.messageText || '',
      contractNumber: s.contract?.contractNumber || s.contract_number || '',
      workType: s.contract?.workType || s.submission?.parsedPayload?.work_type || '',
      errorMessage: s.validationError?.message || s.errorMessage || s.error_message || '',
      updatedAt: s.updatedAt instanceof Date ? s.updatedAt.toISOString() : s.updatedAt || '',
    });
  }
  styleHeaderRow(sessionsSheet.getRow(1));

  const campaignsSheet = workbook.addWorksheet('Marketing Campaigns', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  campaignsSheet.columns = [
    { header: 'Campaign ID', key: 'campaignId', width: 24 },
    { header: 'Name', key: 'name', width: 24 },
    { header: 'Type', key: 'messageType', width: 12 },
    { header: 'Template', key: 'templateName', width: 22 },
    { header: 'Status', key: 'status', width: 18 },
    { header: 'Total', key: 'total', width: 10 },
    { header: 'Sent', key: 'sent', width: 10 },
    { header: 'Delivered', key: 'delivered', width: 12 },
    { header: 'Read', key: 'read', width: 10 },
    { header: 'Failed', key: 'failed', width: 10 },
    { header: 'Created At', key: 'createdAt', width: 22 },
  ];
  for (const camp of campaigns) {
    campaignsSheet.addRow({
      campaignId: camp.campaignId || camp.campaign_id || '',
      name: camp.name || '',
      messageType: camp.messageType || camp.message_type || '',
      templateName: camp.templateName || camp.template_name || '',
      status: camp.status || '',
      total: camp.stats?.total ?? 0,
      sent: camp.stats?.sent ?? 0,
      delivered: camp.stats?.delivered ?? 0,
      read: camp.stats?.read ?? 0,
      failed: camp.stats?.failed ?? 0,
      createdAt: camp.createdAt instanceof Date ? camp.createdAt.toISOString() : camp.createdAt || '',
    });
  }
  styleHeaderRow(campaignsSheet.getRow(1));

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

function styleHeaderRow(row) {
  row.height = 24;
  row.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F172A' },
    };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  });
}
