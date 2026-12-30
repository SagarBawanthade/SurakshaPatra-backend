import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Handlebars from 'handlebars';
import puppeteer from 'puppeteer';
import { PARTIALS_DIR, resolveTemplatePath } from './templateRegistry.js';

const DEFAULT_FIRST_PAGE_TOP_MARGIN = '90mm';

function sanitizeFilenameSegment(value, maxLength = 24) {
  return String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLength);
}

export function buildContractFilename(contractData = {}) {
  const safeContractNum = String(contractData.contractNumber || 'Contract').replace(
    /[^a-zA-Z0-9_-]+/g,
    '_',
  );
  const workPart = sanitizeFilenameSegment(contractData.workType || 'Construction', 20);
  const measurementPart =
    contractData.measurementType === 'Lumpsum'
      ? 'LumpSum'
      : sanitizeFilenameSegment(contractData.measurementType || '', 16);
  const ownerPart = sanitizeFilenameSegment(contractData.ownerDetails?.name || '', 24);

  const parts = ['SurakshaPatra', workPart, measurementPart, ownerPart, safeContractNum].filter(Boolean);
  return `${parts.join('_')}.pdf`;
}

function sanitizeCssLength(value, fallback = DEFAULT_FIRST_PAGE_TOP_MARGIN) {
  const cleaned = String(value || '').trim();
  return /^\d+(\.\d+)?(mm|cm|in|px|pt)$/.test(cleaned) ? cleaned : fallback;
}

function normalizeFlagValue(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function formatDisplayDate(isoDate) {
  const match = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return String(isoDate || '');
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export class PdfGenerator {
  constructor({
    outputDir,
    templatePath = null,
    firstPageTopMargin = DEFAULT_FIRST_PAGE_TOP_MARGIN,
    logger = null,
  }) {
    this.outputDir = outputDir;
    this.templatePath = templatePath;
    this.firstPageTopMargin = sanitizeCssLength(firstPageTopMargin);
    this.logger = logger;
    this.compiledTemplates = new Map();
    this.partialsRegistered = false;
    this.browserPromise = null;
    this.userDataDir = null;
  }

  ensurePartialsRegistered() {
    if (this.partialsRegistered) return;
    if (fs.existsSync(PARTIALS_DIR)) {
      for (const file of fs.readdirSync(PARTIALS_DIR)) {
        if (!file.endsWith('.hbs')) continue;
        const partialName = path.basename(file, '.hbs');
        const content = fs.readFileSync(path.join(PARTIALS_DIR, file), 'utf8');
        Handlebars.registerPartial(partialName, content);
      }
    }
    this.partialsRegistered = true;
  }

  resolveTemplateForContract(contractData) {
    return resolveTemplatePath(contractData, this.templatePath);
  }

  getCompiledTemplate(templatePath) {
    this.ensurePartialsRegistered();
    let compiled = this.compiledTemplates.get(templatePath);
    if (!compiled) {
      const templateSource = fs.readFileSync(templatePath, 'utf8');
      compiled = Handlebars.compile(templateSource);
      this.compiledTemplates.set(templatePath, compiled);
    }
    return compiled;
  }

  renderHtml(contractData) {
    const resolvedPath = this.resolveTemplateForContract(contractData);
    const template = this.getCompiledTemplate(resolvedPath);
    const generatedDate = contractData.generatedDate || new Date().toISOString().slice(0, 10);
    const measurementNorm = normalizeFlagValue(contractData.measurementType);
    const contractTypeNorm = normalizeFlagValue(contractData.contractType);

    const firstPageTopMargin = sanitizeCssLength(
      contractData.firstPageTopMargin,
      this.firstPageTopMargin,
    );

    return template({
      ...contractData,
      firstPageTopMargin,
      rateUnitDisplay: contractData.rateUnit || contractData.measurementType || '',
      isLumpsum: measurementNorm === 'lumpsum',
      isPerUnit: measurementNorm === 'per unit',
      isPercentage: measurementNorm === 'percentage',
      isLabourOnly: contractTypeNorm === 'labour only',
      isLabourWithMaterial: contractTypeNorm === 'labour + material',
      generatedDate,
      generatedDateFormatted:
        contractData.generatedDateFormatted || formatDisplayDate(generatedDate),
    });
  }

  async getBrowser() {
    if (!this.browserPromise) {
      if (!this.userDataDir) {
        this.userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'surakshapatra-chrome-'));
      }
      const xdgConfigDir = path.join(this.userDataDir, 'xdg-config');
      const xdgCacheDir = path.join(this.userDataDir, 'xdg-cache');
      fs.mkdirSync(xdgConfigDir, { recursive: true });
      fs.mkdirSync(xdgCacheDir, { recursive: true });

      const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH;

      const launchPromise = puppeteer
        .launch({
          ...(executablePath ? { executablePath } : {}),
          headless: true,
          userDataDir: path.join(this.userDataDir, 'profile'),
          args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
          ],
          env: {
            ...process.env,
            XDG_CONFIG_HOME: xdgConfigDir,
            XDG_CACHE_HOME: xdgCacheDir,
          },
        })
        .then((browser) => {
          browser.on('disconnected', () => {
            if (this.browserPromise === launchPromise) {
              this.browserPromise = null;
            }
          });
          return browser;
        })
        .catch((err) => {
          if (this.browserPromise === launchPromise) {
            this.browserPromise = null;
          }
          throw err;
        });

      this.browserPromise = launchPromise;
    }
    return this.browserPromise;
  }

  async generateContractPdf(contractData) {
    fs.mkdirSync(this.outputDir, { recursive: true });

    const resolvedTemplatePath = this.resolveTemplateForContract(contractData);
    const html = this.renderHtml(contractData);
    const fileName = buildContractFilename(contractData);
    const filePath = path.join(this.outputDir, fileName);

    const browser = await this.getBrowser();
    const page = await browser.newPage();

    try {
      await page.setContent(html, { waitUntil: 'load' });
      const pdfUint8 = await page.pdf({
        format: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
      });
      const buffer = Buffer.from(pdfUint8);
      fs.writeFileSync(filePath, buffer);

      this.logger?.info('Generated contract PDF', {
        contractNumber: contractData.contractNumber,
        template: path.basename(resolvedTemplatePath),
        filePath,
        bytes: buffer.length,
      });

      return { filePath, fileName, buffer };
    } finally {
      await page.close();
    }
  }

  async close() {
    if (this.browserPromise) {
      const browser = await this.browserPromise;
      this.browserPromise = null;
      await browser.close();
    }
    if (this.userDataDir) {
      fs.rmSync(this.userDataDir, { recursive: true, force: true });
      this.userDataDir = null;
    }
  }
}
