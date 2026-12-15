import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';
import { API } from 'typescript/unstable/sync';
import {
  isIdentifier,
  isJsxAttribute,
  isJsxElement,
  isJsxExpression,
  isJsxSelfClosingElement,
  isPropertyAccessExpression,
  isStringLiteral,
  type JsxAttributes,
  type JsxTagNameExpression,
  type Node,
  type SourceFile,
} from 'typescript/unstable/ast';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { escapeHtml, formatNumber, parseLocaleNumber } from '../src/utils/formatters';
import { Header } from '../src/components/Header';
import { NavigationTabs } from '../src/components/NavigationTabs';
import { ListView } from '../src/components/ListView';
import { ExportModal } from '../src/components/ExportModal';
import { ShareModal } from '../src/components/ShareModal';
import { ReplenishModal } from '../src/components/ReplenishModal';
import { PriceHistoryModal } from '../src/components/PriceHistoryModal';
import { saveStoredSuperMode } from '../src/utils/storage';
import { getTodayFullDate, getTomorrowFullDate } from '../src/utils/plannedDates';
import { ShoppingItem } from '../src/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

// ==========================================================================
// UTILIDADES DE ANÁLISIS DE CONTRASTE WCAG AA
// ==========================================================================

interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseCssColor(raw: string): RgbaColor {
  const value = raw.trim().toLowerCase();
  if (value.startsWith('#')) {
    const hex = value.slice(1);
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
        a: 1,
      };
    }
    if (hex.length === 6) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: 1,
      };
    }
  }

  const rgbaMatch = value.match(
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([0-9.]+))?\s*\)$/
  );
  if (rgbaMatch) {
    return {
      r: Number(rgbaMatch[1]),
      g: Number(rgbaMatch[2]),
      b: Number(rgbaMatch[3]),
      a: rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1,
    };
  }

  throw new Error(`Formato de color CSS no soportado: "${raw}"`);
}

function compositeOver(fg: RgbaColor, bg: RgbaColor): RgbaColor {
  const alpha = fg.a;
  return {
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
    a: 1,
  };
}

function linearizeChannel(channel255: number): number {
  const srgb = channel255 / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

function relativeLuminance(color: RgbaColor): number {
  const r = linearizeChannel(color.r);
  const g = linearizeChannel(color.g);
  const b = linearizeChannel(color.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgRaw: string, bgRaw: string, baseSurfaceRaw?: string): number {
  let bg = parseCssColor(bgRaw);
  if (bg.a < 1) {
    if (!baseSurfaceRaw) {
      throw new Error(`El fondo "${bgRaw}" es translúcido y requiere baseSurfaceRaw`);
    }
    bg = compositeOver(bg, parseCssColor(baseSurfaceRaw));
  }

  let fg = parseCssColor(fgRaw);
  if (fg.a < 1) {
    fg = compositeOver(fg, bg);
  }

  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractCssBlockTokens(cssContent: string, selectorRegex: RegExp): Record<string, string> {
  const match = cssContent.match(selectorRegex);
  assert.ok(match, `No se encontró el bloque CSS para ${selectorRegex}`);
  const blockBody = match[1];
  const tokens: Record<string, string> = {};
  const tokenRegex = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(blockBody)) !== null) {
    tokens[m[1]] = m[2].trim();
  }
  return tokens;
}

// ==========================================================================
// UTILIDAD DE INSPECCIÓN AST PARA CONTROLES INTERACTIVOS ANIDADOS
// ==========================================================================

interface AstViolation {
  file: string;
  line: number;
  containerTag: string;
  nestedTag: string;
  reason: string;
}

function getJsxTagName(tagName: JsxTagNameExpression, sourceFile: SourceFile): string {
  if (isIdentifier(tagName)) return tagName.text;
  if (isPropertyAccessExpression(tagName)) return tagName.getText(sourceFile);
  return tagName.getText(sourceFile);
}

function getJsxAttributeString(
  attrs: JsxAttributes,
  attrName: string
): string | undefined {
  for (const prop of attrs.properties) {
    if (
      isJsxAttribute(prop) &&
      isIdentifier(prop.name) &&
      prop.name.text === attrName &&
      prop.initializer
    ) {
      if (isStringLiteral(prop.initializer)) {
        return prop.initializer.text;
      }
      if (
        isJsxExpression(prop.initializer) &&
        prop.initializer.expression &&
        isStringLiteral(prop.initializer.expression)
      ) {
        return prop.initializer.expression.text;
      }
    }
  }
  return undefined;
}

function findNestedInteractiveControlsInSourceFile(
  sourceFile: SourceFile,
  filePath: string
): AstViolation[] {
  const violations: AstViolation[] = [];
  const fileName = path.basename(filePath);

  const FORBIDDEN_IN_ROLE_BUTTON = new Set(['button', 'a', 'input', 'select', 'textarea']);
  const FORBIDDEN_ROLES_IN_ROLE_BUTTON = new Set([
    'button',
    'link',
    'tab',
    'checkbox',
    'radio',
  ]);
  const FORBIDDEN_IN_LABEL = new Set(['button', 'a', 'select', 'textarea']);
  const FORBIDDEN_ROLES_IN_LABEL = new Set(['button', 'link']);

  function scanDescendants(
    node: Node,
    containerKind: 'role-button' | 'label',
    containerTag: string
  ) {
    node.forEachChild((child) => {
      if (isJsxElement(child) || isJsxSelfClosingElement(child)) {
        const opening = isJsxElement(child) ? child.openingElement : child;
        const tag = getJsxTagName(opening.tagName, sourceFile);
        const role = getJsxAttributeString(opening.attributes, 'role');
        const line =
          sourceFile.getLineAndCharacterOfPosition(opening.getStart(sourceFile)).line + 1;

        if (containerKind === 'role-button') {
          if (FORBIDDEN_IN_ROLE_BUTTON.has(tag)) {
            violations.push({
              file: fileName,
              line,
              containerTag,
              nestedTag: `<${tag}>`,
              reason: `Control interactivo <${tag}> anidado dentro de role="button"`,
            });
          } else if (role && FORBIDDEN_ROLES_IN_ROLE_BUTTON.has(role)) {
            violations.push({
              file: fileName,
              line,
              containerTag,
              nestedTag: `<${tag} role="${role}">`,
              reason: `Elemento con role="${role}" anidado dentro de role="button"`,
            });
          }
        } else {
          if (FORBIDDEN_IN_LABEL.has(tag)) {
            violations.push({
              file: fileName,
              line,
              containerTag,
              nestedTag: `<${tag}>`,
              reason: `Control interactivo <${tag}> anidado dentro de <label>`,
            });
          } else if (role && FORBIDDEN_ROLES_IN_LABEL.has(role)) {
            violations.push({
              file: fileName,
              line,
              containerTag,
              nestedTag: `<${tag} role="${role}">`,
              reason: `Elemento con role="${role}" anidado dentro de <label>`,
            });
          }
        }

        if (isJsxElement(child)) {
          for (const jsxChild of child.children) {
            scanDescendants(jsxChild, containerKind, containerTag);
          }
        }
        return;
      }

      scanDescendants(child, containerKind, containerTag);
    });
  }

  function visit(node: Node) {
    if (isJsxElement(node)) {
      const opening = node.openingElement;
      const tag = getJsxTagName(opening.tagName, sourceFile);
      const role = getJsxAttributeString(opening.attributes, 'role');

      if (role === 'button') {
        for (const jsxChild of node.children) {
          scanDescendants(jsxChild, 'role-button', `<${tag} role="button">`);
        }
      }
      if (tag === 'label') {
        for (const jsxChild of node.children) {
          scanDescendants(jsxChild, 'label', '<label>');
        }
      }
    }

    node.forEachChild(visit);
  }

  visit(sourceFile);
  return violations;
}

function makeItem(overrides: Partial<ShoppingItem> = {}): ShoppingItem {
  return {
    id: 'item_1',
    seqNumber: 1,
    skuCode: '#001',
    name: 'Café Molido 500g',
    quantity: 1,
    unitPrice: 4500,
    location: 'Carrefour',
    category: 'Almacén',
    completed: false,
    timestamp: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

// ==========================================================================
// SUITE PRINCIPAL
// ==========================================================================

describe('M1-M3: Verificación integral visual, WCAG AA, accesibilidad AST, seguridad y SSR', () => {
  afterEach(() => {
    saveStoredSuperMode(false);
  });

  describe('1. escapeHtml (src/utils/formatters.ts)', () => {
    it('escapa &, <, >, " y \' y maneja null, undefined y números de forma segura', () => {
      assert.strictEqual(escapeHtml('&'), '&amp;');
      assert.strictEqual(escapeHtml('<'), '&lt;');
      assert.strictEqual(escapeHtml('>'), '&gt;');
      assert.strictEqual(escapeHtml('"'), '&quot;');
      assert.strictEqual(escapeHtml("'"), '&#39;');
      assert.strictEqual(
        escapeHtml('<img src="x" onerror="alert(\'xss\' & 1)">'),
        '&lt;img src=&quot;x&quot; onerror=&quot;alert(&#39;xss&#39; &amp; 1)&quot;&gt;'
      );
      assert.strictEqual(escapeHtml(null), '');
      assert.strictEqual(escapeHtml(undefined), '');
      assert.strictEqual(escapeHtml(0), '0');
      assert.strictEqual(escapeHtml(1250.75), '1250.75');
      assert.strictEqual(escapeHtml('Carrefour Norte'), 'Carrefour Norte');
    });
  });

  describe('2. Renovación visual, tipografía, tokens WCAG AA y layout CSS', () => {
    it('index.html carga Outfit, Inter y JetBrains Mono de forma no bloqueante y manifest.json conserva theme_color actualizado', () => {
      const indexHtml = fs.readFileSync(path.join(PROJECT_ROOT, 'index.html'), 'utf8');
      const manifest = JSON.parse(
        fs.readFileSync(path.join(PROJECT_ROOT, 'public', 'manifest.json'), 'utf8')
      );

      assert.match(indexHtml, /family=Inter:/);
      assert.match(indexHtml, /family=JetBrains\+Mono:/);
      assert.match(indexHtml, /family=Outfit:/);
      assert.match(
        indexHtml,
        /<link[^>]*rel=["']preload["'][^>]*as=["']style["'][^>]*onload=["']this\.onload=null;this\.rel='stylesheet'["']/i
      );
      assert.match(indexHtml, /<noscript>[\s\S]*fonts\.googleapis\.com[\s\S]*<\/noscript>/i);

      assert.strictEqual(manifest.name, 'Lista de Compra | PRO');
      assert.strictEqual(manifest.theme_color, '#4338ca');
      assert.strictEqual(manifest.display, 'standalone');
      assert.strictEqual(manifest.start_url, '/');
    });

    it('src/index.css declara los tokens obligatorios de tipografía, paleta semántica, sticky offset y --text-muted: #475569', () => {
      const cssContent = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'index.css'), 'utf8');
      const lightTokens = extractCssBlockTokens(cssContent, /:root\s*\{([\s\S]*?)\}/);
      const darkTokens = extractCssBlockTokens(
        cssContent,
        /\[data-theme="dark"\]\s*\{([\s\S]*?)\}/
      );

      assert.strictEqual(lightTokens['--text-muted'], '#475569');
      assert.match(lightTokens['--font-display'] || '', /Outfit/);
      assert.match(lightTokens['--font-sans'] || '', /Inter/);
      assert.match(lightTokens['--font-mono'] || '', /JetBrains Mono/);

      const requiredLightTokens = [
        '--font-display',
        '--font-sans',
        '--font-mono',
        '--primary-solid',
        '--primary-gradient-end',
        '--primary-soft-fg',
        '--warning-soft-fg',
        '--success-soft-fg',
        '--danger-soft-fg',
        '--sticky-topbar-offset',
      ];
      for (const token of requiredLightTokens) {
        assert.ok(lightTokens[token], `Falta token ${token} en :root`);
      }

      assert.strictEqual(darkTokens['--primary-gradient-end'], '#0369a1');
      const requiredDarkTokens = [
        '--primary-solid',
        '--primary-gradient-end',
        '--primary-soft-fg',
        '--warning-soft-fg',
        '--success-soft-fg',
        '--danger-soft-fg',
      ];
      for (const token of requiredDarkTokens) {
        assert.ok(darkTokens[token], `Falta token ${token} en [data-theme="dark"]`);
      }
    });

    it('verifica programáticamente contraste WCAG AA (>= 4.5:1) en pares clave en modo claro y modo oscuro', () => {
      const cssContent = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'index.css'), 'utf8');
      const light = extractCssBlockTokens(cssContent, /:root\s*\{([\s\S]*?)\}/);
      const dark = extractCssBlockTokens(cssContent, /\[data-theme="dark"\]\s*\{([\s\S]*?)\}/);

      const lightChecks: Array<[string, string, string, string?]> = [
        ['claro: --text-main sobre --card-bg', light['--text-main'], light['--card-bg']],
        ['claro: --text-secondary sobre --card-bg', light['--text-secondary'], light['--card-bg']],
        ['claro: --text-muted sobre --card-bg', light['--text-muted'], light['--card-bg']],
        ['claro: --text-muted sobre --bg-body', light['--text-muted'], light['--bg-body']],
        ['claro: --primary sobre --card-bg', light['--primary'], light['--card-bg']],
        ['claro: --primary sobre --bg-surface-elevated', light['--primary'], light['--bg-surface-elevated']],
        ['claro: --accent-cyan sobre --card-bg', light['--accent-cyan'], light['--card-bg']],
        ['claro: --secondary sobre --card-bg', light['--secondary'], light['--card-bg']],
        ['claro: --success sobre --card-bg', light['--success'], light['--card-bg']],
        ['claro: --warning sobre --card-bg', light['--warning'], light['--card-bg']],
        ['claro: --danger sobre --card-bg', light['--danger'], light['--card-bg']],
        ['claro: #ffffff sobre --primary-solid', '#ffffff', light['--primary-solid']],
        ['claro: #ffffff sobre --primary-solid-hover', '#ffffff', light['--primary-solid-hover']],
        ['claro: #ffffff sobre --primary-gradient-end', '#ffffff', light['--primary-gradient-end']],
        ['claro: #ffffff sobre --success-solid', '#ffffff', light['--success-solid']],
        ['claro: #ffffff sobre --warning-solid', '#ffffff', light['--warning-solid']],
        ['claro: #ffffff sobre --danger-solid', '#ffffff', light['--danger-solid']],
        ['claro: --primary-soft-fg sobre --primary-soft', light['--primary-soft-fg'], light['--primary-soft'], light['--bg-surface-elevated']],
        ['claro: --success-soft-fg sobre --success-soft', light['--success-soft-fg'], light['--success-soft'], light['--bg-surface-elevated']],
        ['claro: --warning-soft-fg sobre --warning-soft', light['--warning-soft-fg'], light['--warning-soft'], light['--bg-surface-elevated']],
        ['claro: --danger-soft-fg sobre --danger-soft', light['--danger-soft-fg'], light['--danger-soft'], light['--bg-surface-elevated']],
      ];

      const darkChecks: Array<[string, string, string, string?]> = [
        ['oscuro: --text-main sobre --card-bg', dark['--text-main'], dark['--card-bg']],
        ['oscuro: --text-secondary sobre --bg-surface-elevated', dark['--text-secondary'], dark['--bg-surface-elevated']],
        ['oscuro: --text-muted sobre --card-bg', dark['--text-muted'], dark['--card-bg']],
        ['oscuro: --text-muted sobre --bg-surface-elevated', dark['--text-muted'], dark['--bg-surface-elevated']],
        ['oscuro: --primary sobre --card-bg', dark['--primary'], dark['--card-bg']],
        ['oscuro: --primary sobre --bg-surface-elevated', dark['--primary'], dark['--bg-surface-elevated']],
        ['oscuro: --primary-hover sobre --bg-surface-elevated', dark['--primary-hover'], dark['--bg-surface-elevated']],
        ['oscuro: --accent-cyan sobre --card-bg', dark['--accent-cyan'], dark['--card-bg']],
        ['oscuro: --secondary sobre --card-bg', dark['--secondary'], dark['--card-bg']],
        ['oscuro: --success sobre --card-bg', dark['--success'], dark['--card-bg']],
        ['oscuro: --warning sobre --card-bg', dark['--warning'], dark['--card-bg']],
        ['oscuro: --danger sobre --card-bg', dark['--danger'], dark['--card-bg']],
        ['oscuro: #ffffff sobre --primary-solid', '#ffffff', dark['--primary-solid']],
        ['oscuro: #ffffff sobre --primary-solid-hover', '#ffffff', dark['--primary-solid-hover']],
        ['oscuro: #ffffff sobre --primary-gradient-end', '#ffffff', dark['--primary-gradient-end']],
        ['oscuro: #ffffff sobre --success-solid', '#ffffff', dark['--success-solid']],
        ['oscuro: #ffffff sobre --warning-solid', '#ffffff', dark['--warning-solid']],
        ['oscuro: #ffffff sobre --danger-solid', '#ffffff', dark['--danger-solid']],
        ['oscuro: --primary-soft-fg sobre --primary-soft', dark['--primary-soft-fg'], dark['--primary-soft'], dark['--bg-surface-elevated']],
        ['oscuro: --success-soft-fg sobre --success-soft', dark['--success-soft-fg'], dark['--success-soft'], dark['--bg-surface-elevated']],
        ['oscuro: --warning-soft-fg sobre --warning-soft', dark['--warning-soft-fg'], dark['--warning-soft'], dark['--bg-surface-elevated']],
        ['oscuro: --danger-soft-fg sobre --danger-soft', dark['--danger-soft-fg'], dark['--danger-soft'], dark['--bg-surface-elevated']],
      ];

      for (const [label, fg, bg, base] of [...lightChecks, ...darkChecks]) {
        const ratio = contrastRatio(fg, bg, base);
        assert.ok(
          ratio >= 4.5,
          `${label} debe cumplir WCAG AA (>= 4.5:1), pero dio ${ratio.toFixed(2)}:1 (${fg} sobre ${bg})`
        );
      }
    });

    it('los 6 archivos CSS clave implementan @media (prefers-reduced-motion: reduce)', () => {
      const cssFiles = [
        path.join(PROJECT_ROOT, 'src', 'index.css'),
        path.join(PROJECT_ROOT, 'src', 'styles', 'TodayRouteSidePanel.css'),
        path.join(PROJECT_ROOT, 'src', 'styles', 'StatsView.css'),
        path.join(PROJECT_ROOT, 'src', 'styles', 'MapView.css'),
        path.join(PROJECT_ROOT, 'src', 'styles', 'ManageView.css'),
        path.join(PROJECT_ROOT, 'src', 'styles', 'ReceiptScannerModal.css'),
      ];

      for (const cssPath of cssFiles) {
        const content = fs.readFileSync(cssPath, 'utf8');
        assert.match(
          content,
          /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/,
          `${path.basename(cssPath)} debe incluir @media (prefers-reduced-motion: reduce)`
        );
      }
    });

    it('previene desbordamientos horizontales y solapamientos sticky en CSS', () => {
      const indexCss = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'index.css'), 'utf8');
      const statsCss = fs.readFileSync(
        path.join(PROJECT_ROOT, 'src', 'styles', 'StatsView.css'),
        'utf8'
      );
      const todayCss = fs.readFileSync(
        path.join(PROJECT_ROOT, 'src', 'styles', 'TodayRouteSidePanel.css'),
        'utf8'
      );

      // StatsView.css: minmax(0, 1fr) y min-width: 0
      assert.match(statsCss, /grid-template-columns:\s*minmax\(0,\s*1fr\)/);
      assert.match(statsCss, /\.stats-advanced-card\s*\{[\s\S]*?min-width:\s*0;/);
      assert.match(statsCss, /\.kpi-main-chart-card[\s\S]*?min-width:\s*0;/);

      // Dropdowns acotados en src/index.css
      assert.match(indexCss, /\.card-sug-dropdown\s*\{[\s\S]*?max-width:\s*calc\(100vw - 32px\)/);
      assert.match(
        indexCss,
        /\.store-inline-search-dropdown\s*\{[\s\S]*?max-width:\s*calc\(100vw - 32px\)/
      );

      // Sticky offset >= 1040px en TodayRouteSidePanel.css y desactivación en < 1040px
      assert.match(
        todayCss,
        /@media\s*\(\s*min-width:\s*1040px\s*\)\s*\{[\s\S]*?top:\s*var\(--sticky-topbar-offset/
      );
      assert.match(
        todayCss,
        /@media\s*\(\s*max-width:\s*1039\.98px\s*\)\s*\{[\s\S]*?position:\s*static;/
      );
    });
  });

  describe('3. Accesibilidad AST y seguridad contra XSS', () => {
    it('no hay controles interactivos anidados dentro de role="button" ni <label> en los componentes principales', () => {
      const componentFiles = [
        'ListView.tsx',
        'TodayRouteSidePanel.tsx',
        'StatsView.tsx',
        'ManageView.tsx',
        'ReceiptScannerModal.tsx',
      ];

      const tsconfigPath = path.join(PROJECT_ROOT, 'tsconfig.json');
      const api = new API({ cwd: PROJECT_ROOT });
      const allViolations: AstViolation[] = [];

      try {
        const snapshot = api.updateSnapshot({ openProjects: [tsconfigPath] });
        const project = snapshot.getProject(tsconfigPath);
        assert.ok(project, 'Debe poder abrir el proyecto tsconfig.json con TypeScript AST API');

        for (const fileName of componentFiles) {
          const fullPath = path.join(PROJECT_ROOT, 'src', 'components', fileName);
          const sourceFile = project.program.getSourceFile(fullPath);
          assert.ok(sourceFile, `Debe obtener SourceFile AST para ${fileName}`);
          allViolations.push(...findNestedInteractiveControlsInSourceFile(sourceFile, fullPath));
        }
      } finally {
        api.close();
      }

      assert.deepStrictEqual(
        allViolations,
        [],
        `Se detectaron controles interactivos anidados prohibidos:\n${JSON.stringify(allViolations, null, 2)}`
      );
    });

    it('MapView, TodayRouteSidePanel, StatsView y ModalEditStoreLocation importan y aplican escapeHtml', () => {
      const files = [
        'MapView.tsx',
        'TodayRouteSidePanel.tsx',
        'StatsView.tsx',
        'ModalEditStoreLocation.tsx',
      ];

      for (const fileName of files) {
        const content = fs.readFileSync(
          path.join(PROJECT_ROOT, 'src', 'components', fileName),
          'utf8'
        );
        assert.match(
          content,
          /import\s*\{[^}]*\bescapeHtml\b[^}]*\}\s*from\s*['"]\.\.\/utils\/formatters['"]/,
          `${fileName} debe importar escapeHtml desde ../utils/formatters`
        );
        const callCount = (content.match(/\bescapeHtml\s*\(/g) || []).length;
        assert.ok(
          callCount >= 2,
          `${fileName} debe invocar escapeHtml(...) en sus plantillas HTML (encontradas: ${callCount})`
        );
      }
    });
  });

  describe('4. Renderizado SSR, nuevas props e idioma 100 % español', () => {
    it('Header y NavigationTabs renderizan en español y soportan modo oscuro y contadores', () => {
      const headerHtml = renderToStaticMarkup(
        React.createElement(Header, {
          isOnline: true,
          theme: 'dark',
          onToggleTheme: () => {},
          onOpenReceiptScanner: () => {},
          receiptsCount: 3,
          totalItemsCount: 12,
          pendingCount: 5,
          totalPendingAmount: 18500,
          totalSpentAmount: 42000,
          onOpenShare: () => {},
          onPrint: () => {},
          onExport: () => {},
          onImportClick: () => {},
          onFileChange: () => {},
        })
      );

      assert.ok(headerHtml.includes('Lista de Compra'));
      assert.ok(headerHtml.includes('PRO'));
      assert.ok(!headerHtml.includes('Gestión corporativa de suministros'));
      assert.ok(headerHtml.includes('En línea'));
      assert.ok(headerHtml.includes('Subir Ticket'));
      assert.ok(headerHtml.includes('Catálogo'));
      assert.ok(headerHtml.includes('Por Comprar'));
      assert.ok(headerHtml.includes('Ejecutado'));
      assert.ok(headerHtml.includes('Cambiar a modo claro'));

      const navHtml = renderToStaticMarkup(
        React.createElement(NavigationTabs, {
          currentView: 'list',
          onSelectView: () => {},
          totalItemsCount: 12,
          storesCount: 4,
          receiptsCount: 3,
          duplicateCount: 2,
        })
      );

      assert.ok(navHtml.includes('Lista de Compras'));
      assert.ok(navHtml.includes('Estadísticas Financieras'));
      assert.ok(navHtml.includes('Ruta en Mapa'));
      assert.ok(navHtml.includes('Catálogo y Locales'));
      assert.ok(navHtml.includes('3 tickets'));
      assert.ok(navHtml.includes('4 paradas'));
      assert.ok(navHtml.includes('2 posibles duplicados detectados'));
    });

    it('ListView acepta theme="dark" y coordsVersion={2} y renderiza textos visibles en español', () => {
      saveStoredSuperMode(false);
      const todayStr = getTodayFullDate();
      const items: ShoppingItem[] = [
        makeItem({
          id: 'lv-1',
          name: 'Café Molido 500g',
          location: 'Carrefour',
          plannedDate: todayStr,
        }),
        makeItem({
          id: 'lv-2',
          seqNumber: 2,
          skuCode: '#002',
          name: 'Manzanas Rojas',
          location: 'Pendiente',
          category: 'Verdulería',
        }),
      ];

      const html = renderToStaticMarkup(
        React.createElement(ListView, {
          items,
          layoutMode: 'list',
          onToggleLayout: () => {},
          onAddItem: () => {},
          onUpdateItem: () => {},
          onDeleteItem: () => {},
          onToggleCompleted: () => {},
          onResetItem: () => {},
          onResetStoreCompleted: () => {},
          onResetAllCompleted: () => {},
          locationOrder: ['Carrefour'],
          onSetLocationOrder: () => {},
          collapsedGroups: [],
          onToggleGroupCollapse: () => {},
          onSetCollapsedGroups: () => {},
          onReorderLocation: () => {},
          grandTotalPending: 9000,
          theme: 'dark',
          coordsVersion: 2,
          onCoordsUpdated: () => {},
          onEditStoreLocation: () => {},
        })
      );

      assert.ok(html.includes('panel-list'));
      assert.ok(html.includes('Todas (2)'));
      assert.ok(html.includes('id="filterDropdownProducts"'));
      assert.ok(html.includes('id="filterDropdownStores"'));
      assert.ok(html.includes('Por averiguar / Sin lugar asignado'));
      assert.ok(html.includes('Modo Súper'));
      assert.ok(html.includes('Café Molido 500g'));
      assert.ok(html.includes('Manzanas Rojas'));
      assert.ok(html.includes('has-today-route'));
      assert.ok(html.includes('Cargando panel de ruta diaria'));
    });

    it('TodayRouteSidePanel renderiza con theme="dark", coordsVersion={2} y textos en español', async () => {
      const cssLoaderCode =
        "export async function load(url, ctx, next) { if (url.endsWith('.css')) return { format: 'module', shortCircuit: true, source: 'export default {};' }; return next(url, ctx); }";
      register(`data:text/javascript;base64,${Buffer.from(cssLoaderCode).toString('base64')}`);

      const g = globalThis as Record<string, unknown>;
      const prevWindow = g.window;
      const prevDocument = g.document;

      g.window = {
        screen: { deviceXDPI: 96, logicalXDPI: 96 },
        devicePixelRatio: 1,
        addEventListener: () => {},
        removeEventListener: () => {},
      };
      g.document = {
        documentElement: { style: {} },
        createElement: () => ({ style: {} }),
        getElementsByTagName: () => [],
      };

      try {
        const { TodayRouteSidePanel } = await import('../src/components/TodayRouteSidePanel');

        const todayItem = makeItem({
          id: 'td-1',
          name: 'Aceite de Oliva',
          location: 'Carrefour',
          plannedDate: getTodayFullDate(),
        });
        const tomorrowItem = makeItem({
          id: 'tm-1',
          seqNumber: 2,
          skuCode: '#002',
          name: 'Pan Artesanal',
          location: 'Panadería Sur',
          plannedDate: getTomorrowFullDate(),
        });

        const nextWeekDate = new Date();
        nextWeekDate.setDate(nextWeekDate.getDate() + 4);
        const upcomingDateStr = `${String(nextWeekDate.getDate()).padStart(2, '0')}/${String(
          nextWeekDate.getMonth() + 1
        ).padStart(2, '0')}/${nextWeekDate.getFullYear()}`;
        const upcomingItem = makeItem({
          id: 'up-1',
          seqNumber: 3,
          skuCode: '#003',
          name: 'Carbón Vegetal',
          location: 'Avícola Santa Ana',
          plannedDate: upcomingDateStr,
        });

        const html = renderToStaticMarkup(
          React.createElement(TodayRouteSidePanel, {
            todayItems: [todayItem],
            tomorrowItems: [tomorrowItem],
            upcomingWeekItems: [upcomingItem],
            theme: 'dark',
            coordsVersion: 2,
            onToggleCompleted: () => {},
            onClearTodayDate: () => {},
            onMoveToToday: () => {},
            onMoveToTomorrow: () => {},
            onEditStoreLocation: () => {},
          })
        );

        assert.ok(html.includes('Lugares a visitar'));
        assert.ok(html.includes('Paradas HOY'));
        assert.ok(html.includes('Trayecto HOY'));
        assert.ok(html.includes('Presupuesto HOY'));
        assert.ok(html.includes('Abrir recorrido de HOY en Google Maps'));
        assert.ok(html.includes('Ver también posible viaje de'));
        assert.ok(html.includes('Ver próximos viajes de la semana'));
        assert.ok(html.includes('PRÓX. SEMANA · 1 prod.'));
        assert.ok(html.includes('Avícola Santa Ana (1)'));
        assert.ok(html.includes('Mostrar en mapa y ver detalle'));
        assert.ok(html.includes('Aceite de Oliva'));
      } finally {
        if (prevWindow === undefined) delete g.window;
        else g.window = prevWindow;
        if (prevDocument === undefined) delete g.document;
        else g.document = prevDocument;
      }
    });

    it('ExportModal, ShareModal, ReplenishModal y PriceHistoryModal renderizan sus interfaces completas en español', () => {
      const sampleItem = makeItem({
        completed: true,
        lastPurchasedDate: '05/12/2026',
        purchaseHistory: [
          { date: '05/12/2026', storeName: 'Carrefour', unitPrice: 4500, quantity: 1 },
          { date: '15/11/2026', storeName: 'Impulso', unitPrice: 4000, quantity: 1 },
        ],
      });

      const exportHtml = renderToStaticMarkup(
        React.createElement(ExportModal, {
          items: [sampleItem],
          budget: 20000,
          isOpen: true,
          onClose: () => {},
        })
      );
      assert.ok(exportHtml.includes('Exportar Lista'));
      assert.ok(exportHtml.includes('Exportar como JSON'));
      assert.ok(exportHtml.includes('Exportar como CSV'));

      const shareHtml = renderToStaticMarkup(
        React.createElement(ShareModal, {
          items: [sampleItem],
          isOpen: true,
          onClose: () => {},
          distinctLocations: ['Carrefour'],
        })
      );
      assert.ok(shareHtml.includes('Compartir Lista de Compras'));
      assert.ok(shareHtml.includes('Copiar Texto'));

      const replenishHtml = renderToStaticMarkup(
        React.createElement(ReplenishModal, {
          items: [sampleItem],
          isOpen: true,
          onClose: () => {},
          onReplenishItems: () => {},
        })
      );
      assert.ok(replenishHtml.includes('Reponer Habituales'));
      assert.ok(replenishHtml.includes('Volver a Pendientes'));

      const historyHtml = renderToStaticMarkup(
        React.createElement(PriceHistoryModal, {
          item: sampleItem,
          isOpen: true,
          onClose: () => {},
        })
      );
      assert.ok(historyHtml.includes('Historial de Precios'));
      assert.ok(historyHtml.includes('Mejor comercio: Impulso'));
    });
  });

  describe('5. Regresiones Gate 2: parseLocaleNumber, contraste, layout responsive y accesibilidad', () => {
    it('parseLocaleNumber interpreta separadores de miles argentinos e internacionales sin romper decimales', () => {
      assert.strictEqual(parseLocaleNumber('1.500'), 1500);
      assert.strictEqual(parseLocaleNumber('10.000'), 10000);
      assert.strictEqual(parseLocaleNumber('250.000'), 250000);
      assert.strictEqual(parseLocaleNumber('-1.500'), -1500);
      assert.strictEqual(parseLocaleNumber(formatNumber(1500, 2)), 1500);
      assert.strictEqual(parseLocaleNumber('1,250,000'), 1250000);

      assert.strictEqual(parseLocaleNumber('12.34'), 12.34);
      assert.strictEqual(parseLocaleNumber('1250.50'), 1250.5);
      assert.strictEqual(parseLocaleNumber('0.125'), 0.125);
      assert.strictEqual(parseLocaleNumber('1.250,50'), 1250.5);
    });

    it('MapView.css y src/index.css garantizan contraste WCAG AA >= 4.5:1 en badges y pines neutros', () => {
      const mapCss = fs.readFileSync(
        path.join(PROJECT_ROOT, 'src', 'styles', 'MapView.css'),
        'utf8'
      );
      const indexCss = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'index.css'), 'utf8');

      const excludedBadgeMatch = mapCss.match(
        /\.route-stop-card\.excluded\s+\.stop-badge-idx\s*\{[\s\S]*?background:\s*(#[0-9a-fA-F]{3,6})\s*;/
      );
      assert.ok(
        excludedBadgeMatch,
        'MapView.css debe definir background hexadecimal explícito en .route-stop-card.excluded .stop-badge-idx'
      );
      const excludedRatio = contrastRatio('#ffffff', excludedBadgeMatch[1]);
      assert.ok(
        excludedRatio >= 4.5,
        `.route-stop-card.excluded .stop-badge-idx debe cumplir WCAG AA (>= 4.5:1), obtuvo ${excludedRatio.toFixed(2)}:1`
      );

      // Regresión: evitar compresión vertical de paradas en Itinerario y asegurar pantalla completa en Ruta en Mapa
      assert.match(
        mapCss,
        /\.route-stop-card\s*\{[\s\S]*?flex-shrink:\s*0;/,
        '.route-stop-card debe declarar flex-shrink: 0 para evitar que Flexbox aplaste las tarjetas'
      );
      assert.match(
        mapCss,
        /\.route-stops-card\s*\{[\s\S]*?flex-shrink:\s*0;/,
        '.route-stops-card debe declarar flex-shrink: 0 dentro de .map-sidebar'
      );
      assert.doesNotMatch(
        mapCss,
        /min\(\s*98vw\s*,\s*1920px\s*\)/,
        'MapView.css no debe limitar el ancho a min(98vw, 1920px) en modo pantalla completa'
      );

      const zeroPinMatch = mapCss.match(
        /\.map-pin-zero-pending\s*\{[\s\S]*?background:\s*(#[0-9a-fA-F]{3,6})\s*;/
      );
      assert.ok(
        zeroPinMatch,
        'MapView.css debe definir background hexadecimal explícito en .map-pin-zero-pending'
      );
      const zeroPinRatio = contrastRatio('#ffffff', zeroPinMatch[1]);
      assert.ok(
        zeroPinRatio >= 4.5,
        `.map-pin-zero-pending debe cumplir WCAG AA (>= 4.5:1), obtuvo ${zeroPinRatio.toFixed(2)}:1`
      );

      const badgeZeroMatch = indexCss.match(/\.location-count-badge\.badge-zero\s*\{([\s\S]*?)\}/);
      assert.ok(badgeZeroMatch, 'Debe existir regla .location-count-badge.badge-zero en src/index.css');
      assert.match(badgeZeroMatch[1], /color:\s*var\(--text-muted\)/);
      assert.doesNotMatch(
        badgeZeroMatch[1],
        /opacity\s*:/i,
        '.location-count-badge.badge-zero no debe aplicar opacity que degrade el contraste'
      );
    });

    it('src/index.css previene desbordamiento en .pending-items-grid, respeta :focus-visible y amplía reduced-motion', () => {
      const indexCss = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'index.css'), 'utf8');

      assert.match(
        indexCss,
        /\.pending-items-grid\s*\{[\s\S]*?minmax\(\s*min\(\s*100%\s*,\s*290px\s*\)\s*,\s*1fr\s*\)/
      );
      assert.match(
        indexCss,
        /input:focus:not\(:focus-visible\)\s*,\s*select:focus:not\(:focus-visible\)\s*\{[\s\S]*?outline:\s*none;/
      );
      assert.match(
        indexCss,
        /button:focus-visible[\s\S]*?input:focus-visible[\s\S]*?select:focus-visible[\s\S]*?outline:\s*2px\s+solid\s+var\(--primary\)/
      );

      const reducedMotionMatch = indexCss.match(
        /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{([\s\S]*?)\n\}/
      );
      assert.ok(reducedMotionMatch, 'Debe existir bloque @media (prefers-reduced-motion: reduce) en src/index.css');
      for (const selector of [
        '.skip-link',
        '.pending-item-card',
        '.location-group-card',
        '.category-chip',
        '.super-mode-toggle',
        '.price-trend-badge',
        '.store-inline-add-btn',
        '.store-inline-match-row',
      ]) {
        assert.ok(
          reducedMotionMatch[1].includes(selector),
          `@media (prefers-reduced-motion: reduce) en src/index.css debe incluir ${selector}`
        );
      }
    });

    it('ListView, TodayRouteSidePanel y StatsView conservan las correcciones de accesibilidad, deps y edición de presupuesto', () => {
      const listViewSrc = fs.readFileSync(
        path.join(PROJECT_ROOT, 'src', 'components', 'ListView.tsx'),
        'utf8'
      );
      const todaySrc = fs.readFileSync(
        path.join(PROJECT_ROOT, 'src', 'components', 'TodayRouteSidePanel.tsx'),
        'utf8'
      );
      const statsSrc = fs.readFileSync(
        path.join(PROJECT_ROOT, 'src', 'components', 'StatsView.tsx'),
        'utf8'
      );

      // ListView: aria-label en .product-store-search-input y onClick en opciones
      assert.match(
        listViewSrc,
        /<input[\s\S]*?className="product-store-search-input"[\s\S]*?aria-label=/
      );
      assert.match(
        listViewSrc,
        /className=\{`product-store-option[\s\S]*?onClick=\{\(\)\s*=>\s*handlePickStore\(/
      );
      assert.match(
        listViewSrc,
        /className=\{`store-inline-add-btn[\s\S]*?onClick=\{handleCreateNew\}/
      );
      assert.match(
        listViewSrc,
        /className=\{`store-inline-match-row[\s\S]*?onClick=\{\(\)\s*=>\s*handleSelectStoreItem\(/
      );

      // TodayRouteSidePanel: useEffect de autoactivación sin includeTomorrow en dependencias
      const autoShowEffectMatch = todaySrc.match(
        /useEffect\(\(\)\s*=>\s*\{[\s\S]*?setIncludeTomorrow\(true\)[\s\S]*?\},\s*\[([^\]]*)\]\)/
      );
      assert.ok(autoShowEffectMatch, 'Debe existir useEffect de autoactivación para Mañana');
      assert.doesNotMatch(
        autoShowEffectMatch[1],
        /\bincludeTomorrow\b/,
        'El useEffect de autoactivación no debe depender de includeTomorrow'
      );

      // StatsView: estado isEditingBudget con onFocus/onBlur en #budgetInput
      assert.match(statsSrc, /\bisEditingBudget\b/);
      assert.match(
        statsSrc,
        /id="budgetInput"[\s\S]*?onFocus=\{[\s\S]*?setIsEditingBudget\(true\)[\s\S]*?onBlur=\{[\s\S]*?setIsEditingBudget\(false\)/
      );
    });

    it('--sticky-topbar-offset en :root y sus fallbacks en TodayRouteSidePanel.css son >= 136px para evitar solapamiento bajo .executive-topbar-shell', () => {
      const indexCss = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'index.css'), 'utf8');
      const todayCss = fs.readFileSync(
        path.join(PROJECT_ROOT, 'src', 'styles', 'TodayRouteSidePanel.css'),
        'utf8'
      );

      const rootBlockMatch = indexCss.match(/:root\s*\{([\s\S]*?)\n\}/);
      assert.ok(rootBlockMatch, 'Debe existir bloque :root en src/index.css');

      const offsetMatch = rootBlockMatch[1].match(/--sticky-topbar-offset\s*:\s*(\d+(?:\.\d+)?)px\s*;/);
      assert.ok(
        offsetMatch,
        ':root en src/index.css debe definir --sticky-topbar-offset con valor numérico en px'
      );
      const offsetPx = Number(offsetMatch[1]);
      assert.ok(
        Number.isFinite(offsetPx) && offsetPx >= 136,
        `--sticky-topbar-offset en :root debe ser >= 136px para no solaparse con .executive-topbar-shell, obtuvo ${offsetPx}px`
      );

      const todayFallbacks = [...todayCss.matchAll(/var\(\s*--sticky-topbar-offset\s*,\s*([^)]+)\)/g)];
      assert.ok(
        todayFallbacks.length >= 3,
        'TodayRouteSidePanel.css debe declarar fallbacks explícitos para var(--sticky-topbar-offset, ...)'
      );
      for (const match of todayFallbacks) {
        const rawFallback = match[1].trim();
        const pxMatch = rawFallback.match(/^(\d+(?:\.\d+)?)px$/);
        assert.ok(
          pxMatch,
          `El fallback de --sticky-topbar-offset en TodayRouteSidePanel.css debe estar en px, obtuvo "${rawFallback}"`
        );
        const fbPx = Number(pxMatch[1]);
        assert.ok(
          Number.isFinite(fbPx) && fbPx >= 136,
          `El fallback de --sticky-topbar-offset en TodayRouteSidePanel.css debe ser >= 136px, obtuvo ${fbPx}px`
        );
      }

      const indexFallbacks = [...indexCss.matchAll(/var\(\s*--sticky-topbar-offset\s*,\s*([^)]+)\)/g)];
      for (const match of indexFallbacks) {
        const rawFallback = match[1].trim();
        const pxMatch = rawFallback.match(/^(\d+(?:\.\d+)?)px$/);
        assert.ok(
          pxMatch,
          `El fallback de --sticky-topbar-offset en src/index.css debe estar en px, obtuvo "${rawFallback}"`
        );
        const fbPx = Number(pxMatch[1]);
        assert.ok(
          Number.isFinite(fbPx) && fbPx >= 136,
          `El fallback de --sticky-topbar-offset en src/index.css debe ser >= 136px, obtuvo ${fbPx}px`
        );
      }
    });
  });
});
