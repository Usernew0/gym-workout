/**
 * A name that is used but never declared, found by reading the source rather than trusting it.
 *
 * The audit proof used to assert that markup exists (`data-testid="cleanup-confirm"`), which is
 * true of a handler that throws the moment it runs. `currentAdmin` in AdminPanel's cleanup sat
 * in exactly that blind spot: the build passed because vite does not typecheck, the string check
 * passed because the button was there, and the shipped chunk carried a free `currentAdmin` that
 * resolved against `window` and threw. This walks the syntax tree and reports every identifier
 * that resolves to nothing in its own file and to no browser or ES global.
 *
 * Syntax only: no typechecking, so it runs in seconds and does not need the heap a full `tsc`
 * needs here.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export type UnresolvedIdentifier = { file: string; line: number; name: string };

/** Names the browser, ES2022 and the bundler provide. Anything else must be declared in the file. */
const GLOBALS = new Set([
  // ES / language
  'undefined', 'NaN', 'Infinity', 'globalThis', 'Object', 'Function', 'Array', 'Number', 'String',
  'Boolean', 'Symbol', 'BigInt', 'Math', 'JSON', 'Date', 'RegExp', 'Error', 'EvalError',
  'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'URIError', 'AggregateError', 'Map',
  'Set', 'WeakMap', 'WeakSet', 'WeakRef', 'Proxy', 'Reflect', 'Promise', 'Intl', 'ArrayBuffer',
  'SharedArrayBuffer', 'DataView', 'Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array',
  'Uint16Array', 'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array',
  'BigUint64Array', 'Atomics', 'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'encodeURI',
  'encodeURIComponent', 'decodeURI', 'decodeURIComponent', 'escape', 'unescape', 'eval',
  'structuredClone', 'queueMicrotask', 'setTimeout', 'clearTimeout', 'setInterval',
  'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback',
  'cancelIdleCallback', 'fetch', 'atob', 'btoa', 'crypto', 'performance', 'console', 'arguments',
  'require', 'module', 'exports', 'process', 'Buffer', 'global', '__dirname', '__filename',
  // DOM / browser
  'window', 'self', 'document', 'navigator', 'location', 'history', 'screen', 'localStorage',
  'sessionStorage', 'indexedDB', 'caches', 'alert', 'confirm', 'prompt', 'open', 'close', 'print',
  'addEventListener', 'removeEventListener', 'dispatchEvent', 'getComputedStyle', 'matchMedia',
  'scrollTo', 'scrollBy', 'innerWidth', 'innerHeight', 'devicePixelRatio', 'top', 'parent', 'frames',
  'URL', 'URLSearchParams', 'FormData', 'Headers', 'Request', 'Response', 'Blob', 'File',
  'FileReader', 'FileList', 'Image', 'Audio', 'VideoFrame', 'TextEncoder', 'TextDecoder',
  'AbortController', 'AbortSignal', 'Event', 'CustomEvent', 'EventTarget', 'MessageChannel',
  'MessagePort', 'BroadcastChannel', 'Worker', 'SharedWorker', 'ServiceWorker', 'WebSocket',
  'XMLHttpRequest', 'MutationObserver', 'IntersectionObserver', 'ResizeObserver',
  'PerformanceObserver', 'Notification', 'ClipboardItem', 'Clipboard', 'Storage', 'Node',
  'Element', 'HTMLElement', 'HTMLCanvasElement', 'HTMLInputElement', 'HTMLImageElement',
  'HTMLVideoElement', 'HTMLAudioElement', 'HTMLDivElement', 'HTMLAnchorElement', 'HTMLFormElement',
  'HTMLButtonElement', 'HTMLSelectElement', 'HTMLTextAreaElement', 'HTMLScriptElement',
  'SVGElement', 'Document', 'DocumentFragment', 'DOMParser', 'XMLSerializer', 'Range', 'Selection',
  'NodeList', 'NamedNodeMap', 'DOMRect', 'DOMException', 'KeyboardEvent', 'MouseEvent',
  'PointerEvent', 'TouchEvent', 'DragEvent', 'FocusEvent', 'InputEvent', 'WheelEvent',
  'SubmitEvent', 'MessageEvent', 'ErrorEvent', 'ProgressEvent', 'StorageEvent', 'CSS',
  'CSSStyleDeclaration', 'MediaQueryList', 'CanvasRenderingContext2D', 'ImageData', 'Path2D',
  'OffscreenCanvas', 'IDBDatabase', 'IDBKeyRange', 'IDBTransaction', 'IDBObjectStore',
  'PaymentRequest', 'NotificationOptions', 'GeolocationCoordinates', 'visualViewport',
  'customElements', 'trustedTypes', 'reportError', 'onerror', 'onunhandledrejection',
  // JSX runtime / React globals that appear without an import under react-jsx
  'React', 'JSX',
]);

/** Declarations that a scope owns, gathered before its children are read (hoisting). */
function collectBindingNames(name: ts.BindingName, into: Set<string>): void {
  if (ts.isIdentifier(name)) {
    into.add(name.text);
    return;
  }
  for (const element of name.elements) {
    if (ts.isBindingElement(element)) collectBindingNames(element.name, into);
  }
}

function collectImportBindings(decl: ts.ImportDeclaration, into: Set<string>): void {
  const clause = decl.importClause;
  if (!clause) return;
  if (clause.name) into.add(clause.name.text);
  const bindings = clause.namedBindings;
  if (!bindings) return;
  if (ts.isNamespaceImport(bindings)) into.add(bindings.name.text);
  else for (const spec of bindings.elements) into.add(spec.name.text);
}

function isFunctionLike(node: ts.Node): node is ts.FunctionLikeDeclaration {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  );
}

/**
 * Adds the names a scope owns. `intoFunctionScope` mirrors `var` hoisting: those names belong to
 * the function, not the block, and nested function bodies are not entered because their own
 * names are theirs.
 */
function prescan(node: ts.Node, into: Set<string>): void {
  const visit = (child: ts.Node): void => {
    // A nested function owns its own body; only its name belongs to this scope.
    if (isFunctionLike(child)) {
      if (ts.isFunctionDeclaration(child) && child.name) into.add(child.name.text);
      return;
    }
    if (ts.isClassDeclaration(child) || ts.isClassExpression(child)) {
      if (child.name) into.add(child.name.text);
      return;
    }
    if (ts.isVariableDeclaration(child)) collectBindingNames(child.name, into);
    if (ts.isFunctionDeclaration(child) && child.name) into.add(child.name.text);
    if (ts.isClassDeclaration(child) && child.name) into.add(child.name.text);
    if (ts.isEnumDeclaration(child)) into.add(child.name.text);
    if (ts.isInterfaceDeclaration(child) || ts.isTypeAliasDeclaration(child)) into.add(child.name.text);
    if (ts.isImportDeclaration(child)) collectImportBindings(child, into);
    ts.forEachChild(child, visit);
  };
  visit(node);
}

/** True when the identifier is a use of a value, not a label, key, member name or declaration. */
function isValueReference(id: ts.Identifier): boolean {
  const parent = id.parent;
  if (!parent) return false;
  if (ts.isPropertyAccessExpression(parent)) return parent.expression === id;
  if (ts.isQualifiedName(parent)) return false;
  if (ts.isMetaProperty(parent)) return false; // `import.meta` and `new.target`
  if (ts.isPropertyAssignment(parent)) return parent.initializer === id;
  if (ts.isShorthandPropertyAssignment(parent)) return parent.name === id;
  if (ts.isMethodDeclaration(parent) || ts.isMethodSignature(parent) || ts.isPropertyDeclaration(parent)) return false;
  if (ts.isPropertySignature(parent) || ts.isGetAccessorDeclaration(parent) || ts.isSetAccessorDeclaration(parent)) return false;
  if (ts.isBindingElement(parent)) return false;
  if (ts.isVariableDeclaration(parent) || ts.isParameter(parent)) return false;
  if (
    ts.isFunctionDeclaration(parent) ||
    ts.isFunctionExpression(parent) ||
    ts.isClassDeclaration(parent) ||
    ts.isClassExpression(parent) ||
    ts.isInterfaceDeclaration(parent) ||
    ts.isTypeAliasDeclaration(parent) ||
    ts.isEnumDeclaration(parent) ||
    ts.isEnumMember(parent) ||
    ts.isTypeParameterDeclaration(parent) ||
    ts.isModuleDeclaration(parent)
  ) {
    return false;
  }
  if (ts.isImportSpecifier(parent) || ts.isImportClause(parent) || ts.isNamespaceImport(parent) || ts.isImportEqualsDeclaration(parent)) return false;
  if (ts.isExportSpecifier(parent)) return false;
  if (ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent)) return false;
  if (ts.isJsxAttribute(parent)) return false;
  if (ts.isJsxOpeningElement(parent) || ts.isJsxSelfClosingElement(parent) || ts.isJsxClosingElement(parent)) {
    // `<div>` is intrinsic; `<Foo>` is a reference to something declared or imported.
    const first = id.text.charAt(0);
    return first >= 'A' && first <= 'Z';
  }
  return true;
}

function isTypeOnlyNode(node: ts.Node): boolean {
  return (
    ts.isTypeNode(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isTypeParameterDeclaration(node) ||
    ts.isHeritageClause(node) ||
    ts.isExpressionWithTypeArguments(node)
  );
}

function checkFile(file: string): UnresolvedIdentifier[] {
  return findUnresolvedIdentifiersInText(fs.readFileSync(file, 'utf8'), file);
}

/** The same check over a string, so the proof can show it catches a name that is not there. */
export function findUnresolvedIdentifiersInText(text: string, file = 'inline.tsx'): UnresolvedIdentifier[] {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true, kind);
  const findings: UnresolvedIdentifier[] = [];
  const lineOf = (node: ts.Node): number =>
    source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

  const moduleScope = new Set<string>();
  prescan(source, moduleScope);
  const scopes: Set<string>[] = [moduleScope];

  const resolves = (name: string): boolean =>
    GLOBALS.has(name) || scopes.some((scope) => scope.has(name));

  const walk = (node: ts.Node): void => {
    if (isTypeOnlyNode(node)) return;

    if (ts.isBlock(node) || ts.isModuleBlock(node) || ts.isCaseBlock(node)) {
      const scope = new Set<string>();
      prescan(node, scope);
      scopes.push(scope);
      ts.forEachChild(node, walk);
      scopes.pop();
      return;
    }

    if (ts.isCatchClause(node)) {
      const scope = new Set<string>();
      if (node.variable) collectBindingNames(node.variable.name, scope);
      scopes.push(scope);
      ts.forEachChild(node, walk);
      scopes.pop();
      return;
    }

    if (isFunctionLike(node)) {
      const scope = new Set<string>();
      if (node.name && ts.isIdentifier(node.name)) scope.add(node.name.text);
      for (const param of node.parameters) collectBindingNames(param.name, scope);
      if (node.body) prescan(node.body, scope);
      scopes.push(scope);
      ts.forEachChild(node, walk);
      scopes.pop();
      return;
    }

    if (ts.isIdentifier(node) && isValueReference(node) && !resolves(node.text)) {
      findings.push({ file, line: lineOf(node), name: node.text });
    }

    ts.forEachChild(node, walk);
  };

  walk(source);
  return findings;
}

export function findUnresolvedIdentifiers(files: string[]): UnresolvedIdentifier[] {
  const findings: UnresolvedIdentifier[] = [];
  for (const file of files) findings.push(...checkFile(file));
  return findings;
}

/** Every source file under `dir`, skipping declarations and build output. */
export function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue;
        walk(full);
        continue;
      }
      if (!/\.tsx?$/.test(entry.name) || /\.d\.ts$/.test(entry.name)) continue;
      out.push(full);
    }
  };
  walk(dir);
  return out.sort();
}

const invokedDirectly = (process.argv[1] || '').endsWith('check-unresolved-identifiers.ts');
if (invokedDirectly) {
  const targets = process.argv.slice(2);
  const files = targets.length ? targets : sourceFiles(path.join(process.cwd(), 'src'));
  const findings = findUnresolvedIdentifiers(files);
  console.log(`${files.length} files read, ${findings.length} unresolved identifier(s)`);
  for (const finding of findings.slice(0, 40)) {
    console.log(` - ${path.relative(process.cwd(), finding.file)}:${finding.line} ${finding.name}`);
  }
  if (findings.length > 40) console.log(` … ${findings.length - 40} more`);
  process.exit(findings.length ? 1 : 0);
}
