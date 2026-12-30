/**
 * Canonical domain values and WhatsApp Flow response_json field mappings.
 *
 * Since the Meta Flow JSON for `SurakshaPatra` will be connected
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
    enabled: true,
    requiresContractType: true,
    contractTypes: Object.freeze(['Labour Only']),
    requiresMeasurementType: true,
    measurementTypes: Object.freeze(['Per Unit']),
    allowedRateUnits: Object.freeze({
      'Per Unit': Object.freeze(['Per Sq. Ft.', 'Per Sq. Metre']),
    }),
  }),
  Furniture: Object.freeze({
    workType: 'Furniture',
    enabled: true,
    requiresContractType: true,
    contractTypes: Object.freeze(['Labour Only']),
    requiresMeasurementType: true,
    measurementTypes: Object.freeze(['Percentage']),
    allowedRateUnits: Object.freeze({
      Percentage: Object.freeze(['%', 'Percentage']),
    }),
  }),
  POP: Object.freeze({
    workType: 'POP',
    enabled: true,
    requiresContractType: true,
    contractTypes: Object.freeze(['Labour + Material']),
    requiresMeasurementType: true,
    measurementTypes: Object.freeze(['Per Unit']),
    allowedRateUnits: Object.freeze({
      'Per Unit': Object.freeze(['Per Sq. Ft.', 'Per Sq. Metre']),
    }),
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
    enabled: true,
    requiresContractType: true,
    contractTypes: Object.freeze(['Labour Only']),
    requiresMeasurementType: true,
    measurementTypes: Object.freeze(['Per Unit']),
    allowedRateUnits: Object.freeze({
      'Per Unit': Object.freeze(['Per Sq. Ft.', 'Per Sq. Metre']),
    }),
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
  Tiling: Object.freeze([
    Object.freeze({
      id: 'Floor Tiles',
      label: 'Floor Tiles (जमिनीवर टाईल्स बसविणे)',
      shortLabel: 'Floor Tiles',
      aliases: [],
    }),
    Object.freeze({
      id: 'Wall Tiles',
      label: 'Wall Tiles (भिंतींवर टाईल्स बसविणे)',
      shortLabel: 'Wall Tiles',
      aliases: [],
    }),
    Object.freeze({
      id: 'Skirting',
      label: 'Skirting (आवश्यक ठिकाणी स्कर्टिंग बसविणे)',
      shortLabel: 'Skirting',
      aliases: [],
    }),
    Object.freeze({
      id: 'Terrace Tiling',
      label: 'Terrace Tiling (टेरेसवर टाईल्स बसविणे)',
      shortLabel: 'Terrace Tiling',
      aliases: [],
    }),
    Object.freeze({
      id: 'Staircase Tiling',
      label: 'Staircase Tiling (जिन्याच्या पायऱ्यांवर टाईल्स बसविणे)',
      shortLabel: 'Staircase Tiling',
      aliases: [],
    }),
    Object.freeze({
      id: 'Kitchen Platform Granite',
      label: 'Kitchen Platform Granite Fitting (किचन प्लॅटफॉर्म ग्रॅनाइट)',
      shortLabel: 'Kitchen Platform Granite',
      aliases: ['Kitchen Platform Granite Fitting'],
    }),
    Object.freeze({
      id: 'Zero Moulding',
      label: 'Zero Moulding (झिरो मोल्डिंग)',
      shortLabel: 'Zero Moulding',
      aliases: [],
    }),
    Object.freeze({
      id: 'Single Edge Moulding',
      label: 'Single Edge Moulding (सिंगल एज मोल्डिंग)',
      shortLabel: 'Single Edge Moulding',
      aliases: [],
    }),
    Object.freeze({
      id: 'Double Edge Moulding',
      label: 'Double Edge Moulding (डबल एज मोल्डिंग)',
      shortLabel: 'Double Edge Moulding',
      aliases: [],
    }),
    Object.freeze({
      id: 'Staircase Granite Tread',
      label: 'Staircase Granite Tread (जिना ग्रॅनाइट ट्रेड)',
      shortLabel: 'Staircase Granite Tread',
      aliases: [],
    }),
    Object.freeze({
      id: 'Staircase Granite Riser',
      label: 'Staircase Granite Riser (जिना ग्रॅनाइट रायझर)',
      shortLabel: 'Staircase Granite Riser',
      aliases: [],
    }),
    Object.freeze({
      id: 'Other Work',
      label: 'Other Work (इतर टाईल्स / ग्रॅनाइट काम)',
      shortLabel: 'Other Work',
      aliases: ['Other Tiling Work'],
    }),
  ]),
  Furniture: Object.freeze([
    Object.freeze({
      id: 'Modular Kitchen',
      label: 'Kitchen Furniture / Modular Kitchen (मॉड्युलर किचन)',
      shortLabel: 'Modular Kitchen',
      aliases: ['Kitchen Furniture', 'Kitchen Furniture / Modular Kitchen'],
    }),
    Object.freeze({
      id: 'Wardrobe',
      label: 'Wardrobe / कपाट (वॉर्डरोब काम)',
      shortLabel: 'Wardrobe',
      aliases: ['Wardrobe / कपाट'],
    }),
    Object.freeze({
      id: 'TV Unit',
      label: 'TV Unit (टीव्ही युनिट)',
      shortLabel: 'TV Unit',
      aliases: [],
    }),
    Object.freeze({
      id: 'Bed / Storage Bed',
      label: 'Bed / Storage Bed (बेड / स्टोरेज बेड)',
      shortLabel: 'Bed / Storage Bed',
      aliases: [],
    }),
    Object.freeze({
      id: 'Shoe Rack',
      label: 'Shoe Rack (शू रॅक)',
      shortLabel: 'Shoe Rack',
      aliases: [],
    }),
    Object.freeze({
      id: 'Dressing Unit',
      label: 'Dressing Unit (ड्रेसिंग युनिट)',
      shortLabel: 'Dressing Unit',
      aliases: [],
    }),
    Object.freeze({
      id: 'Study / Office Table',
      label: 'Study Table / Office Furniture (स्टडी / ऑफिस टेबल)',
      shortLabel: 'Study / Office Table',
      aliases: ['Study Table / Office Furniture'],
    }),
    Object.freeze({
      id: 'Loft / Storage',
      label: 'Loft / Storage Units (लॉफ्ट / स्टोरेज)',
      shortLabel: 'Loft / Storage',
      aliases: ['Loft / Storage Units'],
    }),
    Object.freeze({
      id: 'Other Furniture Work',
      label: 'Other Furniture Work (इतर फर्निचर काम)',
      shortLabel: 'Other Furniture Work',
      aliases: ['Other Work'],
    }),
  ]),
  POP: Object.freeze([
    Object.freeze({
      id: 'Plain POP Ceiling',
      label: 'Plain POP Ceiling (प्लेन POP सीलिंग)',
      shortLabel: 'Plain POP Ceiling',
      group: 'Internal',
      aliases: [],
    }),
    Object.freeze({
      id: 'False / Suspended POP Ceiling',
      label: 'False / Suspended POP Ceiling (फॉल्स / सस्पेंडेड POP सीलिंग)',
      shortLabel: 'False / Suspended POP Ceiling',
      group: 'Internal',
      aliases: [],
    }),
    Object.freeze({
      id: 'Multi-Level POP Ceiling',
      label: 'Multi-Level POP Ceiling (मल्टी-लेव्हल POP सीलिंग)',
      shortLabel: 'Multi-Level POP Ceiling',
      group: 'Internal',
      aliases: [],
    }),
    Object.freeze({
      id: 'POP Border / Perimeter Design',
      label: 'POP Border / Perimeter Design (POP बॉर्डर / पेरिमीटर डिझाइन)',
      shortLabel: 'POP Border / Perimeter Design',
      group: 'Internal',
      aliases: ['POP Border / Perimeter'],
    }),
    Object.freeze({
      id: 'Cove / Concealed Lighting Provision',
      label: 'Cove / Concealed Lighting Provision (कोव्ह / कन्सिल्ड लाईट प्रोव्हिजन)',
      shortLabel: 'Cove / Concealed Lighting',
      group: 'Internal',
      aliases: ['Cove / Concealed Lighting'],
    }),
    Object.freeze({
      id: 'POP Cornice',
      label: 'POP Cornice (POP कॉर्निस)',
      shortLabel: 'POP Cornice',
      group: 'Internal',
      aliases: [],
    }),
    Object.freeze({
      id: 'POP Moulding',
      label: 'POP Moulding (POP मोल्डिंग)',
      shortLabel: 'POP Moulding',
      group: 'Internal',
      aliases: [],
    }),
    Object.freeze({
      id: 'Decorative Ceiling Design',
      label: 'Decorative Ceiling Design (डेकोरेटिव्ह सीलिंग व ड्रॉप्स)',
      shortLabel: 'Decorative Ceiling Design',
      group: 'Internal',
      aliases: ['Decorative Ceiling Patterns', 'Ceiling Drops & Boxes'],
    }),
    Object.freeze({
      id: 'Wall POP Design',
      label: 'Wall POP Design (वॉल POP डिझाइन)',
      shortLabel: 'Wall POP Design',
      group: 'Internal',
      aliases: [],
    }),
    Object.freeze({
      id: 'Other Internal Work',
      label: 'Other Internal Work (इतर अंतर्गत काम)',
      shortLabel: 'Other Internal Work',
      group: 'Internal',
      aliases: [],
    }),
    Object.freeze({
      id: 'PVC Ceiling Panels',
      label: 'PVC Ceiling Panels (PVC सीलिंग पॅनेल्स)',
      shortLabel: 'PVC Ceiling Panels',
      group: 'External',
      aliases: ['PVC Ceiling Panel Installation'],
    }),
    Object.freeze({
      id: 'WPC Ceiling Panels',
      label: 'WPC Ceiling Panels (WPC सीलिंग पॅनेल्स)',
      shortLabel: 'WPC Ceiling Panels',
      group: 'External',
      aliases: ['WPC Ceiling Panel Installation'],
    }),
    Object.freeze({
      id: 'Supporting Framework / Battens',
      label: 'Supporting Framework / Battens (सपोर्टिंग फ्रेमवर्क / बॅटन्स)',
      shortLabel: 'Supporting Framework',
      group: 'External',
      aliases: ['Supporting Framework'],
    }),
    Object.freeze({
      id: 'Panel Trims / Profiles',
      label: 'Panel Trims / Profiles (पॅनेल ट्रिम्स / प्रोफाइल्स)',
      shortLabel: 'Panel Trims / Profiles',
      group: 'External',
      aliases: [],
    }),
    Object.freeze({
      id: 'Edge & Corner Finishing',
      label: 'Edge & Corner Finishing (एज व कॉर्नर फिनिशिंग)',
      shortLabel: 'Edge & Corner Finishing',
      group: 'External',
      aliases: [],
    }),
    Object.freeze({
      id: 'Other External Work',
      label: 'Other External Work (इतर बाह्य काम)',
      shortLabel: 'Other External Work',
      group: 'External',
      aliases: [],
    }),
  ]),
  Waterproofing: Object.freeze([
    Object.freeze({
      id: 'Terrace Waterproofing',
      label: 'Terrace Waterproofing (टेरेस वॉटरप्रूफिंग)',
      shortLabel: 'Terrace Waterproofing',
      aliases: ['Terrace'],
    }),
    Object.freeze({
      id: 'Toilet / Bathroom Waterproofing',
      label: 'Toilet / Bathroom Waterproofing (टॉयलेट / बाथरूम वॉटरप्रूफिंग)',
      shortLabel: 'Toilet / Bathroom',
      aliases: ['Toilet / Bathroom'],
    }),
    Object.freeze({
      id: 'Balcony Waterproofing',
      label: 'Balcony Waterproofing (बाल्कनी वॉटरप्रूफिंग)',
      shortLabel: 'Balcony Waterproofing',
      aliases: ['Balcony'],
    }),
    Object.freeze({
      id: 'External Wall Waterproofing',
      label: 'External Wall Waterproofing (बाह्य भिंत वॉटरप्रूफिंग)',
      shortLabel: 'External Wall',
      aliases: ['External Wall'],
    }),
    Object.freeze({
      id: 'Water Tank Waterproofing',
      label: 'Water Tank Waterproofing (पाण्याची टाकी वॉटरप्रूफिंग)',
      shortLabel: 'Water Tank Waterproofing',
      aliases: ['Water Tank'],
    }),
    Object.freeze({
      id: 'Basement Waterproofing',
      label: 'Basement Waterproofing (बेसमेंट वॉटरप्रूफिंग)',
      shortLabel: 'Basement Waterproofing',
      aliases: ['Basement'],
    }),
    Object.freeze({
      id: 'Sunken Slab Waterproofing',
      label: 'Sunken Slab Waterproofing (संकन स्लॅब वॉटरप्रूफिंग)',
      shortLabel: 'Sunken Slab Waterproofing',
      aliases: ['Sunken Slab'],
    }),
    Object.freeze({
      id: 'Plinth / Foundation Waterproofing',
      label: 'Plinth / Foundation Waterproofing (प्लिंथ / फाउंडेशन वॉटरप्रूफिंग)',
      shortLabel: 'Plinth / Foundation',
      aliases: ['Plinth / Foundation'],
    }),
    Object.freeze({
      id: 'Other Work',
      label: 'Other Work (इतर वॉटरप्रूफिंग काम)',
      shortLabel: 'Other Work',
      aliases: ['Other Waterproofing Work', 'Other'],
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
  rate: ['rate', 'unit_rate', 'percentage_rate', 'lumpsum_amount', 'contract_rate', 'quoted_rate'],
  rateUnit: ['rate_unit', 'rateUnit', 'unit'],

  // Civil Labour Only subcategory & floor options
  civilSubcategories: ['civil_subcategories', 'subcategories', 'work_subcategories'],
  tradeSubcategories: [
    'trade_subcategories',
    'elec_subcategories',
    'plumbing_subcategories',
    'painting_subcategories',
    'tiling_subcategories',
    'tiling_scopes',
    'pop_subcategories',
    'pop_scopes',
    'furniture_subcategories',
    'furniture_scopes',
    'waterproofing_subcategories',
    'waterproofing_scopes',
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
