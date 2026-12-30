import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateFlowSubmission } from '../src/contract/contractValidator.js';
import {
  WORK_TYPES,
  ACTIVE_WORK_TYPES,
  CATEGORY_CONFIGS,
  LAUNCH_MEASUREMENT_TYPES,
} from '../src/config/flowMapping.js';
import { validateStandardCategory } from '../src/contract/categories/standardCategoryHandler.js';
import { ValidationError } from '../src/utils/errors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FLOW_JSON_PATH = path.resolve(__dirname, '../flows/SurakshaPatra.json');

function baseParties() {
  return {
    owner_name: 'Aarav Sharma',
    owner_phone: '919876543210',
    owner_address: '12 MG Road, Pune',
    contractor_name: 'Ramesh Verma',
    contractor_phone: '919811112222',
    contractor_address: '45 Civil Lines, Pune',
  };
}

describe('contractValidator', () => {
  it('accepts Civil Lumpsum submission with total amount and defaults rate_unit to Lumpsum', () => {
    const result = validateFlowSubmission(
      JSON.stringify({
        flow_token: 'tok_civil_lumpsum_1',
        submission_stage: 'Final',
        work_type: 'Civil',
        contract_type: 'Labour Only',
        measurement_type: 'Lumpsum',
        civil_subcategories: ['Substructure', 'Superstructure'],
        superstructure_floors: 'G+1',
        rate: '450000',
        scope_notes: 'Excavation excluded',
        ...baseParties(),
      }),
    );

    assert.equal(result.workType, 'Civil');
    assert.equal(result.isTurnkey, false);
    assert.equal(result.contractType, 'Labour Only');
    assert.equal(result.measurementType, 'Lumpsum');
    assert.equal(result.rate, '450000');
    assert.equal(result.rateUnit, 'Lumpsum');
    assert.equal(result.submissionStage, 'FINAL');
    assert.equal(result.projectDetails.scopeNotes, 'Excavation excluded');
    assert.deepEqual(result.subcategoryDetails.selected, ['Substructure', 'Superstructure']);
    assert.equal(result.subcategoryDetails.superstructureFloors, 'G+1');
  });

  it('sums Civil Lumpsum section and per-floor fixed amounts when rate is empty', () => {
    const result = validateFlowSubmission({
      flow_token: 'tok_civil_lumpsum_floors',
      submission_stage: 'Final',
      work_type: 'Civil',
      contract_type: 'Labour Only',
      measurement_type: 'Lumpsum',
      civil_subcategories: ['Substructure', 'Superstructure', 'Compound Wall'],
      superstructure_floors: 'G+2',
      rate: '',
      rate_unit: 'Lumpsum',
      substructure_rate: '220000',
      ground_floor_rate: '300000',
      floor_1_rate: '250000',
      floor_2_rate: '250000',
      floor_3_rate: '999999', // above G+2, must be ignored
      compound_wall_rate: '130000',
      ...baseParties(),
    });

    assert.equal(result.rate, '1150000');
    assert.equal(result.rateUnit, 'Lumpsum');
    assert.equal(result.subcategoryDetails.substructureRate, '220000');
    assert.equal(result.subcategoryDetails.superstructureTotal, '800000');
    assert.equal(result.subcategoryDetails.compoundWallRate, '130000');
    assert.deepEqual(
      result.subcategoryDetails.floorRates.map((f) => [f.shortLabel, f.rate]),
      [
        ['GF', '300000'],
        ['Floor 1', '250000'],
        ['Floor 2', '250000'],
      ],
    );
  });

  it('supports Civil Per Unit floor-wise rates when rate and superstructure_rate are empty', () => {
    const result = validateFlowSubmission({
      submission_stage: 'Final',
      work_type: 'Civil',
      contract_type: 'Labour Only',
      measurement_type: 'Per Unit',
      civil_subcategories: ['Substructure', 'Superstructure'],
      superstructure_floors: 'G+1',
      rate: '',
      rate_unit: 'Per Sq. Ft.',
      substructure_rate: '320',
      ground_floor_rate: '350',
      floor_1_rate: '340',
      ...baseParties(),
    });

    assert.equal(result.rate, 'Substructure: 320 | Superstructure: GF: 350, Floor 1: 340');
    assert.equal(result.rateUnit, 'Per Sq. Ft.');
    assert.equal(result.subcategoryDetails.hasCompoundWall, false);
    assert.deepEqual(
      result.subcategoryDetails.floorRates.map((f) => [f.shortLabel, f.rate]),
      [
        ['GF', '350'],
        ['Floor 1', '340'],
      ],
    );
  });

  it('requires contract_type and measurement_type for Civil and rejects Coming Soon categories', () => {
    const validPerUnit = validateFlowSubmission({
      submission_stage: 'Final',
      work_type: 'civil',
      contract_type: 'Labour Only',
      measurement_type: 'Per Unit',
      rate: '1450',
      rate_unit: 'Per Sq. Ft.',
      ...baseParties(),
    });
    assert.equal(validPerUnit.workType, 'Civil');
    assert.equal(validPerUnit.contractType, 'Labour Only');
    assert.equal(validPerUnit.measurementType, 'Per Unit');

    assert.throws(
      () =>
        validateFlowSubmission({
          submission_stage: 'Final',
          work_type: 'Civil',
          contract_type: 'Labour + Material',
          measurement_type: 'Lumpsum',
          rate: '450000',
          ...baseParties(),
        }),
      ValidationError,
    );

    assert.throws(
      () =>
        validateFlowSubmission({
          submission_stage: 'Final',
          work_type: 'Civil',
          rate: '450',
          ...baseParties(),
        }),
      ValidationError,
    );

    for (const disabledType of ['Turnkey', 'Glass and Windows']) {
      assert.throws(
        () =>
          validateFlowSubmission({
            submission_stage: 'Final',
            work_type: disabledType,
            contract_type: 'Labour Only',
            measurement_type: 'Lumpsum',
            rate: '50000',
            ...baseParties(),
          }),
        ValidationError,
      );
    }
  });

  it('rejects draft submissions and never approves draft PDFs', () => {
    assert.throws(
      () =>
        validateFlowSubmission({
          submission_stage: 'Draft',
          work_type: 'Civil',
          contract_type: 'Labour Only',
          measurement_type: 'Lumpsum',
          rate: '450000',
          ...baseParties(),
        }),
      /Draft submissions/,
    );

    assert.throws(
      () =>
        validateFlowSubmission({
          is_final: false,
          work_type: 'Civil',
          contract_type: 'Labour Only',
          measurement_type: 'Lumpsum',
          rate: '450000',
          ...baseParties(),
        }),
      /Draft submissions/,
    );
  });

  it('supports nested owner_details and contractor_details objects', () => {
    const result = validateFlowSubmission({
      is_final: true,
      work_type: 'Civil',
      contract_type: 'Labour Only',
      measurement_type: 'Lumpsum',
      rate: '525000',
      owner_details: {
        name: 'Meera Joshi',
        phone: '919900112233',
        address: 'Plot 8, Baner, Pune',
        email: 'meera@example.com',
      },
      contractor_details: {
        name: 'Kiran Patil',
        phone: '919922334455',
        address: 'Shop 4, Kothrud, Pune',
        company: 'Patil Builders',
        gst: '27ABCDE1234F1Z5',
      },
    });

    assert.equal(result.ownerDetails.email, 'meera@example.com');
    assert.equal(result.contractorDetails.company, 'Patil Builders');
    assert.equal(result.contractorDetails.gst, '27ABCDE1234F1Z5');
  });

  it('parses and validates optional owner_age and contractor_age fields', () => {
    const valid = validateFlowSubmission({
      submission_stage: 'Final',
      work_type: 'Civil',
      contract_type: 'Labour Only',
      measurement_type: 'Per Unit',
      rate: '450',
      rate_unit: 'Per Sq. Ft.',
      owner_age: '38',
      contractor_age: '44',
      ...baseParties(),
    });

    assert.equal(valid.ownerDetails.age, '38');
    assert.equal(valid.contractorDetails.age, '44');

    assert.throws(
      () =>
        validateFlowSubmission({
          submission_stage: 'Final',
          work_type: 'Civil',
          contract_type: 'Labour Only',
          measurement_type: 'Per Unit',
          rate: '450',
          owner_age: '12',
          ...baseParties(),
        }),
      ValidationError,
    );
  });

  it('supports Civil Per Unit subcategories, superstructure floors, per-subcategory rates, and optional owner GST', () => {
    const result = validateFlowSubmission({
      submission_stage: 'Final',
      work_type: 'Civil',
      contract_type: 'Labour Only',
      measurement_type: 'Per Unit',
      civil_subcategories: ['Substructure', 'Superstructure'],
      superstructure_floors: 'G+2',
      rate: '',
      rate_unit: 'Per Sq. Metre',
      substructure_rate: '3400',
      superstructure_rate: '3800',
      owner_age: '40',
      owner_gst: '27OWNER1234F1Z9',
      contractor_age: '45',
      ...baseParties(),
    });

    assert.equal(result.ownerDetails.gst, '27OWNER1234F1Z9');
    assert.equal(result.rateUnit, 'Per Sq. Metre');
    assert.equal(result.rate, 'Substructure: 3400 | Superstructure: 3800');
    assert.equal(result.projectDetails.floorsCount, 'G+2');
    assert.deepEqual(result.subcategoryDetails.selected, ['Substructure', 'Superstructure']);
    assert.equal(result.subcategoryDetails.superstructureFloors, 'G+2');
    assert.equal(result.subcategoryDetails.hasCompoundWall, false);
    assert.equal(result.subcategoryDetails.substructureRate, '3400');
    assert.equal(result.subcategoryDetails.superstructureRate, '3800');
  });

  it('rejects Percentage measurement for Civil and enforces Lumpsum vs Per Unit rate rules', () => {
    assert.throws(
      () =>
        validateFlowSubmission({
          submission_stage: 'Final',
          work_type: 'Civil',
          contract_type: 'Labour Only',
          measurement_type: 'Percentage',
          rate: '10',
          ...baseParties(),
        }),
      ValidationError,
    );

    assert.throws(
      () =>
        validateFlowSubmission({
          submission_stage: 'Final',
          work_type: 'Civil',
          contract_type: 'Labour Only',
          measurement_type: 'Lumpsum',
          civil_subcategories: ['Superstructure'],
          superstructure_floors: 'G+1',
          rate: '',
          substructure_rate: '220000', // Substructure is not selected
          ...baseParties(),
        }),
      ValidationError,
    );

    assert.throws(
      () =>
        validateFlowSubmission({
          submission_stage: 'Final',
          work_type: 'Civil',
          contract_type: 'Labour Only',
          measurement_type: 'Per Unit',
          rate: '320',
          rate_unit: 'Lumpsum',
          ...baseParties(),
        }),
      ValidationError,
    );
  });

  it('rejects invalid work_type, invalid rate, missing details, and malformed JSON', () => {
    assert.throws(() => validateFlowSubmission('{bad-json'), ValidationError);

    assert.throws(
      () =>
        validateFlowSubmission({
          work_type: 'UnknownWork',
          rate: '100',
          ...baseParties(),
        }),
      ValidationError,
    );

    assert.throws(
      () =>
        validateFlowSubmission({
          work_type: 'Civil',
          contract_type: 'Labour Only',
          measurement_type: 'Lumpsum',
          rate: '0',
          ...baseParties(),
        }),
      ValidationError,
    );

    assert.throws(
      () =>
        validateFlowSubmission({
          work_type: 'Civil',
          contract_type: 'InvalidType',
          measurement_type: 'Percentage',
          rate: '12',
          ...baseParties(),
        }),
      ValidationError,
    );

    assert.throws(
      () =>
        validateFlowSubmission({
          work_type: 'Civil',
          contract_type: 'Labour Only',
          measurement_type: 'Lumpsum',
          rate: '150000',
          owner_name: 'Only Name',
        }),
      ValidationError,
    );
  });

  it('matches flows/SurakshaPatra.json multi-category Civil + Lumpsum trade routing', () => {
    const flowJson = JSON.parse(fs.readFileSync(FLOW_JSON_PATH, 'utf8'));
    const workScreen = flowJson.screens.find((s) => s.id === 'WORK_TYPE_SELECTION');
    const draftScreen = flowJson.screens.find((s) => s.id === 'DRAFT_CHECK');

    assert.ok(workScreen, 'WORK_TYPE_SELECTION screen must exist');
    assert.ok(draftScreen && draftScreen.terminal === true, 'DRAFT_CHECK terminal screen must exist');

    const rootChild = workScreen.layout.children[0];
    assert.equal(rootChild.type, 'RadioButtonsGroup');
    const items = rootChild['data-source'];
    assert.equal(items.length, WORK_TYPES.length);

    const enabledItems = items.filter((item) => item.enabled !== false);
    assert.deepEqual(
      enabledItems.map((item) => item.id),
      ACTIVE_WORK_TYPES,
    );

    const disabledItems = items.filter((item) => item.enabled === false);
    assert.equal(disabledItems.length, WORK_TYPES.length - ACTIVE_WORK_TYPES.length);
    for (const disabledItem of disabledItems) {
      assert.equal(disabledItem.description, 'Coming Soon');
    }

    const workFooter = workScreen.layout.children.find((c) => c.type === 'Footer');
    assert.equal(workFooter['on-click-action'].next.name, 'CONTRACT_TYPE_SELECTION');
    assert.equal(workFooter['on-click-action'].payload.work_type, '${form.work_type}');

    const contractScreen = flowJson.screens.find((s) => s.id === 'CONTRACT_TYPE_SELECTION');
    const contractRadio = contractScreen.layout.children.find(
      (c) => c.type === 'RadioButtonsGroup',
    );
    const popContractRadio = contractScreen.layout.children.find(
      (c) => c.type === 'RadioButtonsGroup' && c.name === 'pop_contract_type',
    );
    assert.deepEqual(
      contractRadio['data-source'].map((o) => o.id),
      CATEGORY_CONFIGS.Civil.contractTypes,
    );
    assert.ok(popContractRadio, 'CONTRACT_TYPE_SELECTION must have pop_contract_type');
    assert.deepEqual(
      popContractRadio['data-source'].map((o) => o.id),
      CATEGORY_CONFIGS.POP.contractTypes,
    );

    const measurementScreen = flowJson.screens.find((s) => s.id === 'MEASUREMENT_TYPE_SELECTION');
    const civilMeasureRadio = measurementScreen.layout.children.find(
      (c) => c.type === 'RadioButtonsGroup' && c.name === 'civil_measurement',
    );
    const tradeMeasureRadio = measurementScreen.layout.children.find(
      (c) => c.type === 'RadioButtonsGroup' && c.name === 'trade_measurement',
    );
    const unitTradeMeasureRadio = measurementScreen.layout.children.find(
      (c) => c.type === 'RadioButtonsGroup' && c.name === 'unit_trade_measurement',
    );
    const pctTradeMeasureRadio = measurementScreen.layout.children.find(
      (c) => c.type === 'RadioButtonsGroup' && c.name === 'percentage_trade_measurement',
    );
    const measurementFooter = measurementScreen.layout.children.find((c) => c.type === 'Footer');
    assert.ok(civilMeasureRadio, 'MEASUREMENT_TYPE_SELECTION must have civil_measurement');
    assert.ok(tradeMeasureRadio, 'MEASUREMENT_TYPE_SELECTION must have trade_measurement');
    assert.ok(unitTradeMeasureRadio, 'MEASUREMENT_TYPE_SELECTION must have unit_trade_measurement');
    assert.ok(pctTradeMeasureRadio, 'MEASUREMENT_TYPE_SELECTION must have percentage_trade_measurement');
    assert.deepEqual(
      civilMeasureRadio['data-source'].map((o) => o.id),
      LAUNCH_MEASUREMENT_TYPES,
    );
    assert.deepEqual(
      tradeMeasureRadio['data-source'].map((o) => o.id),
      ['Lumpsum'],
    );
    assert.deepEqual(
      unitTradeMeasureRadio['data-source'].map((o) => o.id),
      ['Per Unit'],
    );
    assert.deepEqual(
      pctTradeMeasureRadio['data-source'].map((o) => o.id),
      ['Percentage'],
    );
    assert.equal(measurementFooter['on-click-action'].next.name, 'WORK_SCOPE');

    const workScopeScreen = flowJson.screens.find((s) => s.id === 'WORK_SCOPE');
    const contractRateScreen = flowJson.screens.find((s) => s.id === 'CONTRACT_RATE');
    assert.ok(workScopeScreen, 'Expected WORK_SCOPE screen in Flow JSON');
    assert.ok(contractRateScreen, 'Expected CONTRACT_RATE screen in Flow JSON');
    for (const scopeGroupName of [
      'civil_subcategories',
      'elec_scopes',
      'plumbing_scopes',
      'painting_scopes',
      'tiling_scopes',
      'furniture_scopes',
      'pop_scopes',
      'waterproofing_scopes',
    ]) {
      assert.ok(
        workScopeScreen.layout.children.some((c) => c.name === scopeGroupName),
        `WORK_SCOPE missing ${scopeGroupName}`,
      );
    }
    assert.ok(
      contractRateScreen.layout.children.some((c) => c.name === 'unit_rate'),
      'CONTRACT_RATE missing unit_rate input',
    );
    assert.ok(
      contractRateScreen.layout.children.some((c) => c.name === 'percentage_rate'),
      'CONTRACT_RATE missing percentage_rate input',
    );

    const customFloorsResult = validateFlowSubmission({
      submission_stage: 'Final',
      work_type: 'Civil',
      contract_type: 'Labour Only',
      measurement_type: 'Lumpsum',
      civil_subcategories: ['Substructure', 'Superstructure'],
      superstructure_floors: 'G+6',
      floors_count: 'G+8',
      rate: '950000',
      rate_unit: 'Lumpsum',
      ...baseParties(),
    });
    assert.equal(customFloorsResult.subcategoryDetails.superstructureFloors, 'G+8');
    assert.equal(customFloorsResult.projectDetails.floorsCount, 'G+8');

    const completeFooter = draftScreen.layout.children.find((c) => c.type === 'Footer');
    const completeKeys = Object.keys(completeFooter['on-click-action'].payload);
    for (const key of [
      'submission_stage',
      'work_type',
      'contract_type',
      'measurement_type',
      'rate',
      'unit_rate',
      'percentage_rate',
      'rate_unit',
      'scope_notes',
      'owner_name',
      'owner_age',
      'owner_gst',
      'contractor_license',
      'civil_subcategories',
      'superstructure_floors',
      'ground_floor_rate',
      'floor_1_rate',
      'floor_6_rate',
      'trade_s1',
      'trade_s7',
      'trade_s16',
    ]) {
      assert.ok(completeKeys.includes(key), `Missing complete payload key ${key}`);
    }
  });

  it('supports Electrification, Plumbing, and Painting in Lumpsum-only mode and rejects Per Unit or Percentage', () => {
    const elec = validateFlowSubmission({
      submission_stage: 'Final',
      work_type: 'electrical',
      contract_type: 'Labour Only',
      measurement_type: 'Lumpsum',
      rate: '85000',
      superstructure_floors: 'G+1',
      trade_s1: 'Concealed Conduit',
      trade_s2: 'Wiring Work',
      contractor_license: 'EL-MH-9081',
      ...baseParties(),
    });
    assert.equal(elec.workType, 'Electrification');
    assert.equal(elec.measurementType, 'Lumpsum');
    assert.equal(elec.rate, '85000');
    assert.equal(elec.rateUnit, 'Lumpsum');
    assert.equal(elec.contractorDetails.license, 'EL-MH-9081');
    assert.deepEqual(elec.categoryDetails.selected, ['Concealed Conduit', 'Wiring Work']);

    const plumbing = validateFlowSubmission({
      submission_stage: 'Final',
      work_type: 'Plumbing',
      contract_type: 'Labour Only',
      measurement_type: 'Lumpsum',
      plumbing_subcategories: ['Water Supply', 'Drainage & Waste Water', 'Sanitary Fittings'],
      lumpsum_amount: '68000',
      ...baseParties(),
    });
    assert.equal(plumbing.workType, 'Plumbing');
    assert.equal(plumbing.rate, '68000');
    assert.equal(plumbing.categoryDetails.hasExplicitSelection, true);
    assert.equal(plumbing.categoryDetails.sections.filter((s) => s.included).length, 3);

    const painting = validateFlowSubmission({
      submission_stage: 'Final',
      work_type: 'Painting',
      contract_type: 'Labour Only',
      measurement_type: 'Lumpsum',
      rate: '92000',
      ...baseParties(),
    });
    assert.equal(painting.workType, 'Painting');
    assert.equal(painting.categoryDetails.hasExplicitSelection, false);
    assert.equal(painting.categoryDetails.sections.every((s) => s.included), true);
    assert.equal(painting.categoryDetails.flags.interiorWallPainting, true);
    assert.equal(painting.categoryDetails.flags.waterproofCoating, true);

    const paintingSelective = validateFlowSubmission({
      submission_stage: 'Final',
      work_type: 'Painting',
      contract_type: 'Labour Only',
      measurement_type: 'Lumpsum',
      trade_s1: 'Surface Prep & Putty',
      trade_s2: 'Interior Wall Painting',
      trade_s6: 'Waterproof Coating',
      rate: '62000',
      ...baseParties(),
    });
    assert.deepEqual(paintingSelective.categoryDetails.selected, [
      'Surface Prep & Putty',
      'Interior Wall Painting',
      'Waterproof Coating',
    ]);
    assert.equal(paintingSelective.categoryDetails.flags.surfacePrepPutty, true);
    assert.equal(paintingSelective.categoryDetails.flags.interiorWallPainting, true);
    assert.equal(paintingSelective.categoryDetails.flags.waterproofCoating, true);
    assert.equal(paintingSelective.categoryDetails.flags.ceilingPainting, false);

    for (const trade of ['Electrification', 'Plumbing', 'Painting']) {
      for (const badMeasurement of ['Per Unit', 'Percentage']) {
        assert.throws(
          () =>
            validateFlowSubmission({
              submission_stage: 'Final',
              work_type: trade,
              contract_type: 'Labour Only',
              measurement_type: badMeasurement,
              rate: '75000',
              ...baseParties(),
            }),
          ValidationError,
        );
      }

      assert.throws(
        () =>
          validateFlowSubmission({
            submission_stage: 'Final',
            work_type: trade,
            contract_type: 'Labour + Material',
            measurement_type: 'Lumpsum',
            rate: '75000',
            ...baseParties(),
          }),
        ValidationError,
      );
    }
  });

  it('supports Tiling (Per Unit), POP (Labour + Material Per Unit), Furniture (Percentage), and Waterproofing (Per Unit)', () => {
    const tiling = validateFlowSubmission({
      submission_stage: 'Final',
      work_type: 'Tiling',
      contract_type: 'Labour Only',
      measurement_type: 'Per Unit',
      unit_rate: '35',
      rate_unit: 'Per Sq. Ft.',
      trade_s1: 'Floor Tiles',
      trade_s6: 'Kitchen Platform Granite',
      trade_s10: 'Staircase Granite Tread',
      ...baseParties(),
    });
    assert.equal(tiling.workType, 'Tiling');
    assert.equal(tiling.contractType, 'Labour Only');
    assert.equal(tiling.measurementType, 'Per Unit');
    assert.equal(tiling.rate, '35');
    assert.equal(tiling.rateUnit, 'Per Sq. Ft.');
    assert.deepEqual(tiling.categoryDetails.selected, [
      'Floor Tiles',
      'Kitchen Platform Granite',
      'Staircase Granite Tread',
    ]);
    assert.equal(tiling.categoryDetails.flags.floorTiles, true);
    assert.equal(tiling.categoryDetails.flags.wallTiles, false);

    const pop = validateFlowSubmission({
      submission_stage: 'Final',
      work_type: 'POP',
      contract_type: 'Labour + Material',
      measurement_type: 'Per Unit',
      unit_rate: '95',
      rate_unit: 'Per Sq. Ft.',
      trade_s1: 'Plain POP Ceiling',
      trade_s5: 'Cove / Concealed Lighting Provision',
      trade_s11: 'PVC Ceiling Panels',
      trade_s16: 'Other External Work',
      ...baseParties(),
    });
    assert.equal(pop.workType, 'POP');
    assert.equal(pop.contractType, 'Labour + Material');
    assert.equal(pop.measurementType, 'Per Unit');
    assert.equal(pop.rate, '95');
    assert.equal(pop.categoryDetails.flags.plainPopCeiling, true);
    assert.equal(pop.categoryDetails.flags.coveConcealedLightingProvision, true);
    assert.equal(pop.categoryDetails.flags.pvcCeilingPanels, true);
    assert.equal(pop.categoryDetails.flags.otherExternalWork, true);
    assert.equal(pop.categoryDetails.flags.wpcCeilingPanels, false);

    const furniture = validateFlowSubmission({
      submission_stage: 'Final',
      work_type: 'Furniture',
      contract_type: 'Labour Only',
      measurement_type: 'Percentage',
      percentage_rate: '20%',
      contractor_license: 'FURN-55',
      furniture_scopes: ['Modular Kitchen', 'Wardrobe', 'TV Unit'],
      ...baseParties(),
    });
    assert.equal(furniture.workType, 'Furniture');
    assert.equal(furniture.contractType, 'Labour Only');
    assert.equal(furniture.measurementType, 'Percentage');
    assert.equal(furniture.rate, '20');
    assert.equal(furniture.rateUnit, '%');
    assert.equal(furniture.contractorDetails.license, 'FURN-55');
    assert.equal(furniture.categoryDetails.flags.modularKitchen, true);
    assert.equal(furniture.categoryDetails.flags.shoeRack, false);

    const waterproofing = validateFlowSubmission({
      submission_stage: 'Final',
      work_type: 'Waterproofing',
      contract_type: 'Labour Only',
      measurement_type: 'Per Unit',
      unit_rate: '42',
      rate_unit: 'Per Sq. Metre',
      waterproofing_scopes: ['Terrace Waterproofing', 'Sunken Slab Waterproofing'],
      ...baseParties(),
    });
    assert.equal(waterproofing.workType, 'Waterproofing');
    assert.equal(waterproofing.measurementType, 'Per Unit');
    assert.equal(waterproofing.rateUnit, 'Per Sq. Metre');
    assert.equal(waterproofing.categoryDetails.flags.terraceWaterproofing, true);
    assert.equal(waterproofing.categoryDetails.flags.sunkenSlabWaterproofing, true);

    // Enforce client constraints for each new category
    for (const badTiling of [
      { contract_type: 'Labour + Material', measurement_type: 'Per Unit', unit_rate: '35', rate_unit: 'Per Sq. Ft.' },
      { contract_type: 'Labour Only', measurement_type: 'Lumpsum', rate: '50000' },
      { contract_type: 'Labour Only', measurement_type: 'Percentage', percentage_rate: '15' },
      { contract_type: 'Labour Only', measurement_type: 'Per Unit', unit_rate: '35', rate_unit: 'Lumpsum' },
    ]) {
      assert.throws(
        () => validateFlowSubmission({ submission_stage: 'Final', work_type: 'Tiling', ...badTiling, ...baseParties() }),
        ValidationError,
      );
    }

    for (const badPop of [
      { contract_type: 'Labour Only', measurement_type: 'Per Unit', unit_rate: '95', rate_unit: 'Per Sq. Ft.' },
      { contract_type: 'Labour + Material', measurement_type: 'Lumpsum', rate: '95000' },
      { contract_type: 'Labour + Material', measurement_type: 'Percentage', percentage_rate: '15' },
    ]) {
      assert.throws(
        () => validateFlowSubmission({ submission_stage: 'Final', work_type: 'POP', ...badPop, ...baseParties() }),
        ValidationError,
      );
    }

    for (const badFurniture of [
      { contract_type: 'Labour + Material', measurement_type: 'Percentage', percentage_rate: '20' },
      { contract_type: 'Labour Only', measurement_type: 'Lumpsum', rate: '50000' },
      { contract_type: 'Labour Only', measurement_type: 'Per Unit', unit_rate: '150', rate_unit: 'Per Sq. Ft.' },
      { contract_type: 'Labour Only', measurement_type: 'Percentage', percentage_rate: '105' },
    ]) {
      assert.throws(
        () => validateFlowSubmission({ submission_stage: 'Final', work_type: 'Furniture', ...badFurniture, ...baseParties() }),
        ValidationError,
      );
    }

    for (const badWaterproofing of [
      { contract_type: 'Labour + Material', measurement_type: 'Per Unit', unit_rate: '42', rate_unit: 'Per Sq. Ft.' },
      { contract_type: 'Labour Only', measurement_type: 'Lumpsum', rate: '45000' },
      { contract_type: 'Labour Only', measurement_type: 'Percentage', percentage_rate: '15' },
    ]) {
      assert.throws(
        () => validateFlowSubmission({ submission_stage: 'Final', work_type: 'Waterproofing', ...badWaterproofing, ...baseParties() }),
        ValidationError,
      );
    }
  });

  it('provides reusable standard category validation for future categories', () => {
    const turnkeyLike = validateStandardCategory({
      payload: { rate: '1850', rate_unit: 'Per Sq. Ft.' },
      measurementType: null,
    });
    assert.equal(turnkeyLike.errors.length, 0);
    assert.equal(turnkeyLike.rate, '1850');
    assert.equal(turnkeyLike.rateUnit, 'Per Sq. Ft.');

    const lumpsumLike = validateStandardCategory({
      payload: { rate: '75000' },
      measurementType: 'Lumpsum',
    });
    assert.equal(lumpsumLike.errors.length, 0);
    assert.equal(lumpsumLike.rate, '75000');
    assert.equal(lumpsumLike.rateUnit, 'Lumpsum');
  });
});
