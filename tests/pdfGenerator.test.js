import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PdfGenerator } from '../src/pdf/pdfGenerator.js';
import { resolveTemplatePath, USED_TEMPLATES_DIR } from '../src/pdf/templateRegistry.js';

describe('PdfGenerator', () => {
  it('renders Civil Lumpsum and Per Unit HTML templates from used-templates with configurable stamp margin', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-html-'));
    const generator = new PdfGenerator({ outputDir: tempDir });

    const civilLumpsumHtml = generator.renderHtml({
      contractNumber: 'SP-2026-002',
      submissionStage: 'FINAL',
      workType: 'Civil',
      isTurnkey: false,
      contractType: 'Labour + Material',
      measurementType: 'Lumpsum',
      rate: '1850000',
      rateUnit: 'Lumpsum',
      ownerDetails: { name: 'Aarav', age: '38', phone: '911111111111', address: 'Pune' },
      contractorDetails: { name: 'Ramesh', age: '44', phone: '922222222222', address: 'Mumbai' },
      projectDetails: { scopeNotes: 'Boundary gate excluded' },
      subcategoryDetails: {
        selected: ['Substructure', 'Superstructure'],
        selectedText: 'Substructure, Superstructure (G+1)',
        hasSubstructure: true,
        hasSuperstructure: true,
        hasCompoundWall: false,
        superstructureFloors: 'G+1',
        substructureRate: '450000',
        floorRates: [
          { key: 'groundFloorRate', label: 'Ground Floor (GF)', shortLabel: 'GF', level: 0, rate: '800000' },
          { key: 'floor1Rate', label: 'Floor 1', shortLabel: 'Floor 1', level: 1, rate: '600000' },
        ],
        hasFloorRates: true,
      },
    });

    assert.match(civilLumpsumHtml, /LUMP SUM – CIVIL CONSTRUCTION AGREEMENT/);
    assert.match(civilLumpsumHtml, /MILESTONE PAYMENT SCHEDULE/);
    assert.match(civilLumpsumHtml, /Labour \+ Material/);
    assert.match(civilLumpsumHtml, /1850000/);
    assert.match(civilLumpsumHtml, /Ground Floor \(GF\)/);
    assert.match(civilLumpsumHtml, /800000/);
    assert.match(civilLumpsumHtml, /Floor 1/);
    assert.match(civilLumpsumHtml, /600000/);
    assert.match(civilLumpsumHtml, /Boundary gate excluded/);
    assert.match(civilLumpsumHtml, /Suraksha Patra करार सारांश/);
    assert.match(civilLumpsumHtml, /Generated automatically by Suraksha Patra Contract System/);
    assert.doesNotMatch(civilLumpsumHtml, /Way2Rise/i);
    assert.doesNotMatch(civilLumpsumHtml, /PER UNIT RATES/);

    const civilUnitHtml = generator.renderHtml({
      contractNumber: 'SP-2026-003',
      submissionStage: 'FINAL',
      workType: 'Civil',
      isTurnkey: false,
      contractType: 'Labour Only',
      measurementType: 'Per Unit',
      rate: 'Substructure: 320 | Superstructure: GF: 350, Floor 1: 340',
      rateUnit: 'Per Sq. Ft.',
      ownerDetails: {
        name: 'Aarav',
        age: '38',
        phone: '911111111111',
        address: 'Pune',
        gst: '27OWNER1234F1Z9',
      },
      contractorDetails: { name: 'Ramesh', age: '44', phone: '922222222222', address: 'Mumbai' },
      projectDetails: { floorsCount: 'G+1' },
      subcategoryDetails: {
        selected: ['Substructure', 'Superstructure'],
        selectedText: 'Substructure, Superstructure (G+1)',
        hasSubstructure: true,
        hasSuperstructure: true,
        hasCompoundWall: false,
        superstructureFloors: 'G+1',
        substructureRate: '320',
        superstructureRate: 'GF: 350, Floor 1: 340',
        floorRates: [
          { key: 'groundFloorRate', label: 'Ground Floor (GF)', shortLabel: 'GF', level: 0, rate: '350' },
          { key: 'floor1Rate', label: 'Floor 1', shortLabel: 'Floor 1', level: 1, rate: '340' },
        ],
        hasFloorRates: true,
        compoundWallRate: null,
      },
    });

    assert.match(civilUnitHtml, /बांधकाम मजुरी करारनामा/);
    assert.match(civilUnitHtml, /PER UNIT MEASUREMENT – CIVIL WORK AGREEMENT/);
    assert.match(civilUnitHtml, /38 वर्षे/);
    assert.match(civilUnitHtml, /44 वर्षे/);
    assert.match(civilUnitHtml, /27OWNER1234F1Z9/);
    assert.match(civilUnitHtml, /Superstructure \(G\+1\)/);
    assert.match(civilUnitHtml, /Ground Floor \(GF\)/);
    assert.match(civilUnitHtml, /350/);
    assert.match(civilUnitHtml, /340/);
    assert.match(civilUnitHtml, /Per Sq\. Ft\./);
    assert.match(civilUnitHtml, /final-signature-page/);

    const customMarginHtml = generator.renderHtml({
      contractNumber: 'SP-2026-MARGIN',
      submissionStage: 'FINAL',
      workType: 'Civil',
      isTurnkey: false,
      contractType: 'Labour Only',
      measurementType: 'Lumpsum',
      firstPageTopMargin: '105mm',
      rate: '450000',
      rateUnit: 'Lumpsum',
      ownerDetails: { name: 'Aarav', phone: '911111111111', address: 'Pune' },
      contractorDetails: { name: 'Ramesh', phone: '922222222222', address: 'Mumbai' },
    });

    assert.match(customMarginHtml, /@page :first\s*\{\s*margin:\s*105mm 15mm 16mm 15mm;/);
    assert.match(customMarginHtml, /class="section final-signature-page"/);
    assert.match(customMarginHtml, /करार संमती व स्वाक्षऱ्या/);
    assert.equal(
      resolveTemplatePath({ workType: 'Civil', measurementType: 'Lumpsum' }),
      path.join(USED_TEMPLATES_DIR, 'civil_lumpsum_mr.html'),
    );
    assert.equal(
      resolveTemplatePath({ workType: 'Civil', measurementType: 'Per Unit' }),
      path.join(USED_TEMPLATES_DIR, 'civil_unit_mr.html'),
    );
    assert.equal(
      resolveTemplatePath({ workType: 'Electrification', measurementType: 'Lumpsum' }),
      path.join(USED_TEMPLATES_DIR, 'electrical_lumpsum_mr.html'),
    );
    assert.equal(
      resolveTemplatePath({ workType: 'Plumbing', measurementType: 'Lumpsum' }),
      path.join(USED_TEMPLATES_DIR, 'plumbing_lumpsum_mr.html'),
    );
    assert.equal(
      resolveTemplatePath({ workType: 'Painting', measurementType: 'Lumpsum' }),
      path.join(USED_TEMPLATES_DIR, 'painting_lumpsum_mr.html'),
    );
    assert.throws(
      () => resolveTemplatePath({ workType: 'Electrification', measurementType: 'Per Unit' }),
      /No template registered in used-templates/,
    );
    assert.throws(
      () => resolveTemplatePath({ workType: 'Turnkey', measurementType: 'Lumpsum' }),
      /No template registered in used-templates/,
    );

    const elecHtml = generator.renderHtml({
      contractNumber: 'SP-2026-ELEC',
      submissionStage: 'FINAL',
      workType: 'Electrification',
      isTurnkey: false,
      contractType: 'Labour Only',
      measurementType: 'Lumpsum',
      rate: '85000',
      rateUnit: 'Lumpsum',
      ownerDetails: { name: 'Aarav', phone: '911111111111', address: 'Pune' },
      contractorDetails: {
        name: 'Mahesh',
        phone: '922222222222',
        address: 'Pune',
        license: 'EL-MH-2026',
      },
      projectDetails: { floorsCount: 'G+1', scopeNotes: 'Main DB included' },
      categoryDetails: {
        selected: ['Concealed Conduit', 'Wiring Work'],
        selectedText: 'Concealed Conduit, Wiring Work',
        sections: [
          { serial: 1, id: 'Concealed Conduit', label: 'Concealed Conduit Work', included: true },
          { serial: 2, id: 'Wiring Work', label: 'Wiring Work', included: true },
        ],
      },
    });
    assert.match(elecHtml, /विद्युत कामाचा करारनामा/);
    assert.match(elecHtml, /ELECTRICAL LABOUR &amp; INSTALLATION AGREEMENT/);
    assert.doesNotMatch(elecHtml, /&amp;amp;/);
    assert.match(elecHtml, /EL-MH-2026/);
    assert.match(elecHtml, /ANNEXURE A – साहित्य पुरवठा नोंद/);
    assert.match(elecHtml, /Suraksha Patra करार सारांश/);
    assert.match(elecHtml, /Generated automatically by Suraksha Patra Contract System/);
    assert.doesNotMatch(elecHtml, /Way2Rise/i);
    assert.match(elecHtml, /class="section final-signature-page"/);
    assert.match(elecHtml, /करार संमती व स्वाक्षऱ्या/);

    const plumbingHtml = generator.renderHtml({
      contractNumber: 'SP-2026-PLMB',
      submissionStage: 'FINAL',
      workType: 'Plumbing',
      isTurnkey: false,
      contractType: 'Labour Only',
      measurementType: 'Lumpsum',
      rate: '68000',
      rateUnit: 'Lumpsum',
      ownerDetails: { name: 'Aarav', phone: '911111111111', address: 'Pune' },
      contractorDetails: { name: 'Suresh', phone: '922222222222', address: 'Pune' },
    });
    assert.match(plumbingHtml, /प्लंबिंग कामाचा करारनामा/);
    assert.match(plumbingHtml, /PLUMBING LABOUR &amp; INSTALLATION AGREEMENT/);
    assert.doesNotMatch(plumbingHtml, /&amp;amp;/);
    assert.match(plumbingHtml, /ANNEXURE A – प्लंबिंग कामाच्या व्याप्तीचा तपशील/);
    assert.match(plumbingHtml, /ANNEXURE B – साहित्य पुरवठा नोंद/);
    assert.match(plumbingHtml, /class="section final-signature-page"/);
    assert.match(plumbingHtml, /करार संमती व स्वाक्षऱ्या/);

    const paintingHtml = generator.renderHtml({
      contractNumber: 'SP-2026-PNT',
      submissionStage: 'FINAL',
      workType: 'Painting',
      isTurnkey: false,
      contractType: 'Labour Only',
      measurementType: 'Lumpsum',
      rate: '92000',
      rateUnit: 'Lumpsum',
      ownerDetails: { name: 'Aarav', phone: '911111111111', address: 'Pune' },
      contractorDetails: { name: 'ganesh', phone: '922222222222', address: 'Pune' },
    });
    assert.match(paintingHtml, /रंगकामाचा करारनामा/);
    assert.match(paintingHtml, /LABOUR ONLY PAINTING WORK AGREEMENT/);
    assert.match(paintingHtml, /ANNEXURE A – कामाची व्याप्ती व तांत्रिक तपशील/);
    assert.match(paintingHtml, /ANNEXURE B – पेमेंट व करार रक्कम तपशील/);
    assert.match(paintingHtml, /class="section final-signature-page"/);
    assert.match(paintingHtml, /करार संमती व स्वाक्षऱ्या/);

    const tilingHtml = generator.renderHtml({
      contractNumber: 'SP-2026-TIL',
      submissionStage: 'FINAL',
      workType: 'Tiling',
      contractType: 'Labour Only',
      measurementType: 'Per Unit',
      rate: '35',
      rateUnit: 'Per Sq. Ft.',
      ownerDetails: { name: 'Aarav', age: '38', phone: '911111111111', address: 'Pune' },
      contractorDetails: { name: 'Mahesh', age: '41', phone: '922222222222', address: 'Pune' },
      categoryDetails: {
        selectedText: 'Floor Tiles, Kitchen Platform Granite',
        flags: { floorTiles: true, wallTiles: false, kitchenPlatformGranite: true },
        sections: [
          { serial: 1, id: 'Floor Tiles', label: 'Floor Tiles', included: true },
          { serial: 6, id: 'Kitchen Platform Granite', label: 'Kitchen Platform Granite', included: true },
        ],
      },
    });
    assert.match(tilingHtml, /टाईल्स व ग्रॅनाइट कामाचा करारनामा/);
    assert.match(tilingHtml, /TILING &amp; GRANITE WORK AGREEMENT – LABOUR ONLY, PER UNIT MEASUREMENT/);
    assert.match(tilingHtml, /₹ 35<\/strong> \(Per Sq\. Ft\.\)/);
    assert.match(tilingHtml, /ANNEXURE C – MEASUREMENT REGISTER/);
    assert.match(tilingHtml, /TILING CONTRACTOR/);
    assert.doesNotMatch(tilingHtml, /ELECTRICAL CONTRACTOR|Way2Rise/i);

    const popHtml = generator.renderHtml({
      contractNumber: 'SP-2026-POP',
      submissionStage: 'FINAL',
      workType: 'POP',
      contractType: 'Labour + Material',
      measurementType: 'Per Unit',
      rate: '95',
      rateUnit: 'Per Sq. Ft.',
      ownerDetails: { name: 'Aarav', age: '38', phone: '911111111111', address: 'Pune' },
      contractorDetails: { name: 'Imran', age: '39', phone: '933333333333', address: 'Pune' },
      categoryDetails: {
        selectedText: 'Plain POP Ceiling, PVC Ceiling Panels',
        flags: { plainPopCeiling: true, pvcCeilingPanels: true },
        sections: [{ serial: 1, id: 'Plain POP Ceiling', label: 'Plain POP Ceiling', included: true }],
      },
    });
    assert.match(popHtml, /POP, PVC व WPC सीलिंग कामाचा करारनामा/);
    assert.match(popHtml, /POP, PVC &amp; WPC CEILING WORK AGREEMENT – LABOUR &amp; MATERIAL, PER UNIT MEASUREMENT/);
    assert.match(popHtml, /POP CONTRACTOR/);
    assert.match(popHtml, /ANNEXURE C – MATERIAL DETAILS/);
    assert.doesNotMatch(popHtml, /ELECTRICAL CONTRACTOR|Way2Rise/i);

    const furnitureHtml = generator.renderHtml({
      contractNumber: 'SP-2026-FURN',
      submissionStage: 'FINAL',
      workType: 'Furniture',
      contractType: 'Labour Only',
      measurementType: 'Percentage',
      rate: '20',
      rateUnit: '%',
      ownerDetails: { name: 'Aarav', age: '38', phone: '911111111111', address: 'Pune' },
      contractorDetails: { name: 'Suresh', age: '42', phone: '944444444444', address: 'Pune', license: 'FURN-12' },
      categoryDetails: {
        selectedText: 'Modular Kitchen, Wardrobe',
        flags: { modularKitchen: true, wardrobe: true },
        sections: [{ serial: 1, id: 'Modular Kitchen', label: 'Modular Kitchen', included: true }],
      },
    });
    assert.match(furnitureHtml, /फर्निचर कामाचा करारनामा/);
    assert.match(furnitureHtml, /FURNITURE WORK AGREEMENT – LABOUR ONLY, PERCENTAGE BASIS/);
    assert.match(furnitureHtml, /20%/);
    assert.match(furnitureHtml, /FURN-12/);
    assert.match(furnitureHtml, /FURNITURE CONTRACTOR/);
    assert.doesNotMatch(furnitureHtml, /विद्युत कामाचा|ELECTRICAL CONTRACTOR|Way2Rise/i);

    const wpHtml = generator.renderHtml({
      contractNumber: 'SP-2026-WP',
      submissionStage: 'FINAL',
      workType: 'Waterproofing',
      contractType: 'Labour Only',
      measurementType: 'Per Unit',
      rate: '42',
      rateUnit: 'Per Sq. Metre',
      ownerDetails: { name: 'Aarav', age: '38', phone: '911111111111', address: 'Pune' },
      contractorDetails: { name: 'Nitin', age: '40', phone: '955555555555', address: 'Pune', license: 'WP-77' },
      categoryDetails: {
        selectedText: 'Terrace Waterproofing, Sunken Slab Waterproofing',
        flags: { terraceWaterproofing: true, sunkenSlabWaterproofing: true },
        sections: [{ serial: 1, id: 'Terrace Waterproofing', label: 'Terrace Waterproofing', included: true }],
      },
    });
    assert.match(wpHtml, /वॉटरप्रूफिंग कामाचा करारनामा/);
    assert.match(wpHtml, /WATERPROOFING WORK AGREEMENT – LABOUR ONLY, PER UNIT MEASUREMENT/);
    assert.match(wpHtml, /42<\/strong> \(Per Sq\. Metre\)/);
    assert.match(wpHtml, /WP-77/);
    assert.match(wpHtml, /WATERPROOFING CONTRACTOR/);
    assert.doesNotMatch(wpHtml, /विद्युत कामाचा|ELECTRICAL CONTRACTOR|Way2Rise/i);

    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('generates valid Civil Lumpsum and Per Unit PDF files', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-pdf-'));
    const generator = new PdfGenerator({ outputDir: tempDir });

    try {
      const civilLumpsumPdf = await generator.generateContractPdf({
        contractNumber: 'SP-TEST-CIVIL-LS',
        customerPhone: '919876543210',
        submissionStage: 'FINAL',
        workType: 'Civil',
        isTurnkey: false,
        contractType: 'Labour Only',
        measurementType: 'Lumpsum',
        rate: '450000',
        rateUnit: 'Lumpsum',
        ownerDetails: { name: 'Aarav Sharma', age: '38', phone: '919876543210', address: 'Pune' },
        contractorDetails: { name: 'Ramesh Verma', age: '44', phone: '919811112222', address: 'Pune' },
      });

      assert.equal(fs.existsSync(civilLumpsumPdf.filePath), true);
      assert.equal(
        civilLumpsumPdf.fileName,
        'SurakshaPatra_Civil_LumpSum_Aarav_Sharma_SP-TEST-CIVIL-LS.pdf',
      );
      assert.equal(civilLumpsumPdf.buffer.subarray(0, 5).toString('utf8'), '%PDF-');
      assert.ok(civilLumpsumPdf.buffer.length > 10000);

      const civilUnitPdf = await generator.generateContractPdf({
        contractNumber: 'SP-TEST-CIVIL-UNIT',
        customerPhone: '919876543210',
        submissionStage: 'FINAL',
        workType: 'Civil',
        isTurnkey: false,
        contractType: 'Labour Only',
        measurementType: 'Per Unit',
        rate: '320',
        rateUnit: 'Per Sq. Ft.',
        ownerDetails: { name: 'Aarav Sharma', age: '38', phone: '919876543210', address: 'Pune' },
        contractorDetails: { name: 'Ramesh Verma', age: '44', phone: '919811112222', address: 'Pune' },
      });

      assert.equal(fs.existsSync(civilUnitPdf.filePath), true);
      assert.equal(
        civilUnitPdf.fileName,
        'SurakshaPatra_Civil_Per_Unit_Aarav_Sharma_SP-TEST-CIVIL-UNIT.pdf',
      );
      assert.equal(civilUnitPdf.buffer.subarray(0, 5).toString('utf8'), '%PDF-');
      assert.ok(civilUnitPdf.buffer.length > 10000);

      for (const [workType, rate, expectedTag] of [
        ['Electrification', '85000', 'Electrification'],
        ['Plumbing', '68000', 'Plumbing'],
        ['Painting', '92000', 'Painting'],
      ]) {
        const tradePdf = await generator.generateContractPdf({
          contractNumber: `SP-TEST-${expectedTag.toUpperCase()}`,
          customerPhone: '919876543210',
          submissionStage: 'FINAL',
          workType,
          isTurnkey: false,
          contractType: 'Labour Only',
          measurementType: 'Lumpsum',
          rate,
          rateUnit: 'Lumpsum',
          ownerDetails: { name: 'Aarav Sharma', age: '38', phone: '919876543210', address: 'Pune' },
          contractorDetails: {
            name: 'Ramesh Verma',
            age: '44',
            phone: '919811112222',
            address: 'Pune',
            license: workType === 'Electrification' ? 'EL-101' : undefined,
          },
          projectDetails: { floorsCount: 'G+1' },
          categoryDetails: {
            selectedText: 'Standard Lump Sum Scope',
            sections: [{ serial: 1, id: 'Default', label: 'Standard Work', included: true }],
          },
        });
        assert.equal(fs.existsSync(tradePdf.filePath), true);
        assert.equal(
          tradePdf.fileName,
          `SurakshaPatra_${expectedTag}_LumpSum_Aarav_Sharma_SP-TEST-${expectedTag.toUpperCase()}.pdf`,
        );
        assert.equal(tradePdf.buffer.subarray(0, 5).toString('utf8'), '%PDF-');
        assert.ok(tradePdf.buffer.length > 10000);
      }

      for (const [workType, contractType, measurementType, rate, rateUnit, expectedTag] of [
        ['Tiling', 'Labour Only', 'Per Unit', '35', 'Per Sq. Ft.', 'Per_Unit'],
        ['POP', 'Labour + Material', 'Per Unit', '95', 'Per Sq. Ft.', 'Per_Unit'],
        ['Furniture', 'Labour Only', 'Percentage', '20', '%', 'Percentage'],
        ['Waterproofing', 'Labour Only', 'Per Unit', '42', 'Per Sq. Metre', 'Per_Unit'],
      ]) {
        const newTradePdf = await generator.generateContractPdf({
          contractNumber: `SP-TEST-${workType.toUpperCase()}`,
          customerPhone: '919876543210',
          submissionStage: 'FINAL',
          workType,
          isTurnkey: false,
          contractType,
          measurementType,
          rate,
          rateUnit,
          ownerDetails: { name: 'Aarav Sharma', age: '38', phone: '919876543210', address: 'Pune' },
          contractorDetails: { name: 'Ramesh Verma', age: '44', phone: '919811112222', address: 'Pune' },
          categoryDetails: {
            selectedText: 'Standard Scope',
            flags: {},
            sections: [{ serial: 1, id: 'Default', label: 'Standard Work', included: true }],
          },
        });
        assert.equal(fs.existsSync(newTradePdf.filePath), true);
        assert.equal(
          newTradePdf.fileName,
          `SurakshaPatra_${workType}_${expectedTag}_Aarav_Sharma_SP-TEST-${workType.toUpperCase()}.pdf`,
        );
        assert.equal(newTradePdf.buffer.subarray(0, 5).toString('utf8'), '%PDF-');
        assert.ok(newTradePdf.buffer.length > 10000);
      }
    } finally {
      await generator.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
