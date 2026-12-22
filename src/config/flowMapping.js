/**
 * Canonical domain values and WhatsApp Flow response_json field mappings.
 *
 * Since the Meta Flow JSON for `Way2Rise_Contract_Generator` will be connected
 * separately, this module centralizes every expected field name and alias.
 * Update FIELD_ALIASES below if your Meta Flow screens use different field names.
 */

export const WORK_TYPES = Object.freeze([
  'Turnkey',
  'Civil',
  'Electrification',
  'Plumbing',
  'Painting',
  'Tiling',
  'Furniture',
  'POP',
  'Glass and Windows',
  'Waterproofing',
]);

export const CATEGORY_CONFIGS = Object.freeze({
  Civil: Object.freeze({
    workType: 'Civil',
    enabled: true,
    requiresContractType: true,
    contractTypes: Object.freeze(['Labour Only']),
    requiresMeasurementType: true,
    measurementTypes: Object.freeze(['Lumpsum', 'Per Unit']),
    allowedRateUnits: Object.freeze({
      Lumpsum: Object.freeze(['Lumpsum']),
      'Per Unit': Object.freeze(['Per Sq. Ft.', 'Per Sq. Metre']),
    }),
  }),
  Turnkey: Object.freeze({
    workType: 'Turnkey',
    enabled: false,
    requiresContractType: false,
    contractTypes: Object.freeze([]),
    requiresMeasurementType: false,
    measurementTypes: Object.freeze([]),
  }),
  Electrification: Object.freeze({
    workType: 'Electrification',
    enabled: true,
    requiresContractType: true,
    contractTypes: Object.freeze(['Labour Only']),
    requiresMeasurementType: true,
    measurementTypes: Object.freeze(['Lumpsum']),
    allowedRateUnits: Object.freeze({
      Lumpsum: Object.freeze(['Lumpsum']),
    }),
  }),
  Plumbing: Object.freeze({
    workType: 'Plumbing',
    enabled: true,
    requiresContractType: true,
    contractTypes: Object.freeze(['Labour Only']),
    requiresMeasurementType: true,
    measurementTypes: Object.freeze(['Lumpsum']),
    allowedRateUnits: Object.freeze({
      Lumpsum: Object.freeze(['Lumpsum']),
    }),
  }),
  Painting: Object.freeze({
    workType: 'Painting',
    enabled: true,
    requiresContractType: true,
    contractTypes: Object.freeze(['Labour Only']),
    requiresMeasurementType: true,
    measurementTypes: Object.freeze(['Lumpsum']),
    allowedRateUnits: Object.freeze({
      Lumpsum: Object.freeze(['Lumpsum']),
    }),
  }),
  Tiling: Object.freeze({
    workType: 'Tiling',
    enabled: false,
    requiresContractType: true,
    contractTypes: Object.freeze(['Labour Only', 'Labour + Material']),
    requiresMeasurementType: true,
    measurementTypes: Object.freeze(['Lumpsum', 'Per Unit', 'Percentage']),
  }),
  Furniture: Object.freeze({
    workType: 'Furniture',
    enabled: false,
    requiresContractType: true,
    contractTypes: Object.freeze(['Labour Only', 'Labour + Material']),
    requiresMeasurementType: true,
    measurementTypes: Object.freeze(['Lumpsum', 'Per Unit', 'Percentage']),
  }),
  POP: Object.freeze({
    workType: 'POP',
    enabled: false,
    requiresContractType: true,
    contractTypes: Object.freeze(['Labour Only', 'Labour + Material']),
    requiresMeasurementType: true,
    measurementTypes: Object.freeze(['Lumpsum', 'Per Unit', 'Percentage']),
  }),
  'Glass and Windows': Object.freeze({
    workType: 'Glass and Windows',
    enabled: false,
    requiresContractType: true,
    contractTypes: Object.freeze(['Labour Only', 'Labour + Material']),
    requiresMeasurementType: true,
    measurementTypes: Object.freeze(['Lumpsum', 'Per Unit', 'Percentage']),
  }),
  Waterproofing: Object.freeze({
    workType: 'Waterproofing',
    enabled: false,
    requiresContractType: true,
    contractTypes: Object.freeze(['Labour Only', 'Labour + Material']),
    requiresMeasurementType: true,
    measurementTypes: Object.freeze(['Lumpsum', 'Per Unit', 'Percentage']),
  }),
});

export const LAUNCH_WORK_TYPES = Object.freeze(
  Object.values(CATEGORY_CONFIGS)
    .filter((cfg) => cfg.enabled)
    .map((cfg) => cfg.workType),
);

export const ACTIVE_WORK_TYPES = LAUNCH_WORK_TYPES;

export const WORK_TYPE_ALIASES = Object.freeze({
  electrical: 'Electrification',
  'electrical work': 'Electrification',
});

export const CONTRACT_TYPES = Object.freeze([
  'Labour Only',
  'Labour + Material',
]);

export const MEASUREMENT_TYPES = Object.freeze([
  'Lumpsum',
  'Per Unit',
  'Percentage',
]);

export const LAUNCH_MEASUREMENT_TYPES = Object.freeze([
  'Lumpsum',
  'Per Unit',
]);

export const RATE_UNITS = Object.freeze([
  'Per Sq. Ft.',
  'Per Sq. Metre',
]);

export const CIVIL_SUBCATEGORIES = Object.freeze([
  'Substructure',
  'Superstructure',
  'Compound Wall',
]);

export const SUPERSTRUCTURE_FLOORS = Object.freeze([
  'GF',
  'G+1',
  'G+2',
  'G+3',
  'G+4',
  'G+5',
  'G+6',
]);

export const TRADE_SCOPE_DEFINITIONS = Object.freeze({
  Electrification: Object.freeze([
    Object.freeze({
      id: 'Concealed Conduit',
      label: 'Concealed Conduit Work (कन्सिल्ड पाईप / जिर्री काम)',
      shortLabel: 'Concealed Conduit',
    }),
    Object.freeze({
      id: 'Wiring Work',
      label: 'Wiring & Cable Laying (वायरिंग व केबल काम)',
      shortLabel: 'Wiring Work',
    }),
    Object.freeze({
      id: 'Switches & Fittings',
      label: 'Switches, Sockets & Fixtures (स्विच बोर्ड व फिटिंग्ज)',
      shortLabel: 'Switches & Fittings',
    }),
    Object.freeze({
      id: 'DB & Protection',
      label: 'Distribution Board, MCB & ELCB (डी.बी. व सुरक्षा उपकरणे)',
      shortLabel: 'DB & Protection',
    }),
    Object.freeze({
      id: 'Earthing & Safety',
      label: 'Earthing & Inverter Backup (अर्थिंग व बॅकअप)',
      shortLabel: 'Earthing & Safety',
    }),
    Object.freeze({
      id: 'Testing & Commissioning',
      label: 'Testing & Commissioning (तपासणी व चाचणी)',
      shortLabel: 'Testing & Commissioning',
    }),
  ]),
  Plumbing: Object.freeze([
    Object.freeze({
      id: 'Water Supply',
      label: 'Cold & Hot Water Supply Piping (पाणी पुरवठा पाईपलाईन)',
      shortLabel: 'Water Supply',
    }),
    Object.freeze({
      id: 'Drainage & Waste Water',
      label: 'Drainage & Waste Water Piping (सांडपाणी व ड्रेनेज लाईन)',
      shortLabel: 'Drainage & Waste Water',
    }),
    Object.freeze({
      id: 'Sanitary Fittings',
      label: 'Sanitary & Bath Fittings (सॅनिटरी व बाथरूम फिटिंग्ज)',
      shortLabel: 'Sanitary Fittings',
    }),
    Object.freeze({
      id: 'Kitchen & Utility',
      label: 'Kitchen Sink & Utility Connections (किचन सिंक व युटिलिटी)',
      shortLabel: 'Kitchen & Utility',
    }),
    Object.freeze({
      id: 'Rainwater & Vent',
      label: 'Rainwater & Vent Pipes (रेनवॉटर व व्हेंट पाईप)',
      shortLabel: 'Rainwater & Vent',
    }),
    Object.freeze({
      id: 'Water Tank & Pump',
      label: 'Overhead Tank & Pump Connections (टाकी व पंप कनेक्शन)',
      shortLabel: 'Water Tank & Pump',
    }),
    Object.freeze({
      id: 'Testing & Commissioning',
      label: 'Pressure Testing & Commissioning (गळती व प्रेशर चाचणी)',
      shortLabel: 'Testing & Commissioning',
    }),
  ]),
  Painting: Object.freeze([
    Object.freeze({
      id: 'Surface Prep & Putty',
      label: 'Surface Preparation, Wall Putty & Primer (पृष्ठभाग तयारी, पुट्टी व प्रायमर)',
      shortLabel: 'Surface Prep & Putty',
      aliases: ['Wall Putty & Primer'],
    }),
    Object.freeze({
      id: 'Interior Wall Painting',
      label: 'Interior Wall Painting (अंतर्गत भिंतींचे रंगकाम)',
      shortLabel: 'Interior Wall Painting',
      aliases: ['Internal Wall Painting'],
    }),
    Object.freeze({
      id: 'Exterior Wall Painting',
      label: 'Exterior Wall Painting (बाह्य भिंतींचे रंगकाम)',
      shortLabel: 'Exterior Wall Painting',
      aliases: ['External Wall Painting'],
    }),
    Object.freeze({
      id: 'Ceiling Painting',
      label: 'Ceiling Painting (छताचे रंगकाम)',
      shortLabel: 'Ceiling Painting',
      aliases: [],
    }),
    Object.freeze({
      id: 'Wood & Metal Enamel',
      label: 'Door, Window, Grill & Enamel Painting (दरवाजे, खिडक्या, ग्रिल व एनॅमल)',
      shortLabel: 'Wood & Metal Enamel',
      aliases: ['Doors & Metal Enamel'],
    }),
    Object.freeze({
      id: 'Waterproof Coating',
      label: 'Waterproof & Damp-Proof Primer Coating (वॉटरप्रूफ कोटिंग)',
      shortLabel: 'Waterproof Coating',
      aliases: ['Texture / Decorative'],
    }),
  ]),
});

export const FLOOR_RATE_DEFINITIONS = Object.freeze([
  { key: 'groundFloorRate', label: 'Ground Floor (GF)', shortLabel: 'GF', level: 0 },
  { key: 'floor1Rate', label: 'Floor 1', shortLabel: 'Floor 1', level: 1 },
  { key: 'floor2Rate', label: 'Floor 2', shortLabel: 'Floor 2', level: 2 },
  { key: 'floor3Rate', label: 'Floor 3', shortLabel: 'Floor 3', level: 3 },
  { key: 'floor4Rate', label: 'Floor 4', shortLabel: 'Floor 4', level: 4 },
  { key: 'floor5Rate', label: 'Floor 5', shortLabel: 'Floor 5', level: 5 },
  { key: 'floor6Rate', label: 'Floor 6', shortLabel: 'Floor 6', level: 6 },
]);

export const TRIGGER_KEYWORDS = Object.freeze([
  'HI',
  'HII',
  'HELLO',
  'HEY',
  'START',
  'BEGIN',
  'MENU',
  'NAMASTE',
  'NAMASKAR',
  'GOOD MORNING',
  'GOOD AFTERNOON',
  'GOOD EVENING',
  'CONTRACT',
  'NEW CONTRACT',
  'CREATE CONTRACT',
  'GENERATE CONTRACT',
  'WAY2RISE',
  'SURAKSHAPATRA',
  'SURAKSHA PATRA',
  'नमस्कार',
  'हाय',
  'हॅलो',
  'सुरू',
  'सुरू करा',
  'करार',
  'करारनामा',
  'सुरक्षापत्र',
]);

export const FINAL_SUBMISSION_VALUES = Object.freeze(['final', 'submit_final', 'confirmed', 'yes', 'true']);

/**
 * Candidate keys looked up (in order) inside `interactive.nfm_reply.response_json`.
 * Supports flat payloads as well as nested `owner_details` / `contractor_details` objects.
 */
export const FIELD_ALIASES = Object.freeze({
  flowToken: ['flow_token', 'flowToken'],
  submissionStage: ['submission_stage', 'submission_type', 'draft_check_action', 'action', 'status'],
  isFinal: ['is_final', 'final_confirmed'],
  workType: ['work_type', 'workType', 'selected_work_type'],
  contractType: ['contract_type', 'contractType'],
  measurementType: ['measurement_type', 'measurementType'],
  rate: ['rate', 'lumpsum_amount', 'contract_rate', 'quoted_rate'],
  rateUnit: ['rate_unit', 'rateUnit', 'unit'],

  // Civil Labour Only subcategory & floor options
  civilSubcategories: ['civil_subcategories', 'subcategories', 'work_subcategories'],
  tradeSubcategories: [
    'trade_subcategories',
    'elec_subcategories',
    'plumbing_subcategories',
    'painting_subcategories',
    'work_scope_items',
    'scope_sections',
  ],
  superstructureFloors: [
    'superstructure_floors',
    'floor_option',
    'floors_option',
    'floors_count',
    'floors',
    'num_floors',
  ],
  substructureRate: ['substructure_rate', 'substructureRate'],
  superstructureRate: ['superstructure_rate', 'superstructureRate'],
  compoundWallRate: ['compound_wall_rate', 'compoundWallRate'],
  groundFloorRate: ['ground_floor_rate', 'groundFloorRate', 'gf_rate'],
  floor1Rate: ['floor_1_rate', 'floor1Rate'],
  floor2Rate: ['floor_2_rate', 'floor2Rate'],
  floor3Rate: ['floor_3_rate', 'floor3Rate'],
  floor4Rate: ['floor_4_rate', 'floor4Rate'],
  floor5Rate: ['floor_5_rate', 'floor5Rate'],
  floor6Rate: ['floor_6_rate', 'floor6Rate'],

  // Owner details (flat keys or inside owner_details / owner)
  ownerName: ['owner_name', 'ownerName', 'client_name'],
  ownerAge: ['owner_age', 'ownerAge', 'client_age'],
  ownerPhone: ['owner_phone', 'ownerPhone', 'owner_mobile', 'owner_contact'],
  ownerAddress: ['owner_address', 'ownerAddress'],
  ownerEmail: ['owner_email', 'ownerEmail'],
  ownerGst: ['owner_gst', 'ownerGst', 'owner_gst_number'],

  // Contractor details (flat keys or inside contractor_details / contractor)
  contractorName: ['contractor_name', 'contractorName'],
  contractorAge: ['contractor_age', 'contractorAge'],
  contractorPhone: ['contractor_phone', 'contractorPhone', 'contractor_mobile', 'contractor_contact'],
  contractorAddress: ['contractor_address', 'contractorAddress'],
  contractorCompany: ['contractor_company', 'contractorCompany', 'company_name'],
  contractorGst: ['contractor_gst', 'contractorGst', 'gst_number'],
  contractorLicense: [
    'contractor_license',
    'contractorLicense',
    'license_no',
    'registration_no',
  ],

  // Optional project / site metadata
  siteAddress: ['site_address', 'siteAddress', 'project_address', 'project_location'],
  siteVillageCity: ['site_village', 'site_city', 'village_city', 'village', 'city'],
  siteTaluka: ['site_taluka', 'taluka'],
  siteDistrict: ['site_district', 'district'],
  surveyNumber: ['survey_number', 'survey_no', 'gut_number', 'gat_no'],
  plotNumber: ['plot_number', 'plot_no'],
  plotArea: ['plot_area', 'area'],
  floorsCount: ['floors_count', 'floors', 'num_floors'],
  projectTitle: ['project_title', 'projectTitle', 'project_name'],
  scopeNotes: ['scope_notes', 'scopeNotes', 'notes', 'remarks'],
});
