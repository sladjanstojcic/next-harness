import type ts from "typescript";
import type { SourceFinding } from "../shape.ts";

export const POCKETBASE_LAYOUT = "(PocketBase layout)";
type Compiler = typeof ts;

const ENTRY_FILE = /^pb_hooks\/[^/]+\.pb\.ts$/;
const SHARED_FILE = /^shared\//;
/**
 * The values the vendored PocketBase 0.40.5 declarations give a hook script, besides the event hooks HOOK matches; its
 * lower-case namespaces (core, dbx and the rest) hold only types.
 */
const GLOBALS: ReadonlySet<string> = new Set(
  `$app $apis $dbx $filepath $filesystem $http $mails $os $security $template __hooks routerAdd routerUse cronAdd cronRemove
  migrate sleep toString toBytes readerToString arrayOf unmarshal nullString nullInt nullFloat nullBool nullArray nullObject
  Record RequestInfo DynamicModel Context Collection FieldsList Field NumberField BoolField TextField URLField EmailField
  EditorField PasswordField DateField AutodateField JSONField RelationField SelectField FileField GeoPointField MailerMessage
  Command Middleware Timezone DateTime Cookie SubscriptionMessage AppleClientSecretCreateForm RecordUpsertForm
  TestEmailSendForm TestS3FilesystemForm ApiError NotFoundError BadRequestError ForbiddenError UnauthorizedError
  TooManyRequestsError InternalServerError ValidationError`.split(/\s+/),
);
/** The event hooks the vendored declarations register, as in onBootstrap and onRecordAuthWithOAuth2Request. */
const HOOK =
  /^on(?:(?:Backup|Batch|Collections?|File|Mailer|Model|Realtime|Records?|Settings)[A-Z][A-Za-z0-9]*|(?:Bootstrap|Terminate)(?:[A-Z][A-Za-z0-9]*)?)$/;

const ENTRY_MODULE = `PocketBase loads an entry as a script, not a module: move this into pb_hooks/modules/<module>/ and require its index.js inside the handler; take types through import("...") expressions or ambient declarations in types/ ${POCKETBASE_LAYOUT}.`;
const REQUIRE_SCOPE = `Call require() inside the handler: PocketBase runs each handler in its own VM, where a value from the file's top level does not exist ${POCKETBASE_LAYOUT}.`;
const SHARED_PURE = `Keep shared/ to plain values and types: the PocketBase VM and the app both load this file, so it may not use require, a package, Node or a PocketBase global ${POCKETBASE_LAYOUT}.`;

function isModuleSyntax(ts: Compiler, statement: ts.Statement): boolean {
  if (ts.isImportDeclaration(statement)) return true;
  if (ts.isImportEqualsDeclaration(statement) && ts.isExternalModuleReference(statement.moduleReference)) return true;
  if (ts.isExportDeclaration(statement) || ts.isExportAssignment(statement)) return true;
  return ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword) === true;
}

export function isRequire(ts: Compiler, node: ts.Node): boolean {
  return ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require";
}

/** The specifier a node loads at run time: an import or re-export, a dynamic import() call, or an import assignment. */
function runtimeSpecifier(ts: Compiler, node: ts.Node): ts.Expression | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) return node.arguments[0];
  return ts.isExternalModuleReference(node) ? node.expression : undefined;
}

/** The names the file declares itself: a PocketBase global of the same name read there is the file's own value. */
export function declaredNames(ts: Compiler, source: ts.SourceFile): ReadonlySet<string> {
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    const declaration =
      ts.isVariableDeclaration(node) ||
      ts.isParameter(node) ||
      ts.isBindingElement(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isEnumDeclaration(node) ||
      ts.isImportClause(node) ||
      ts.isImportSpecifier(node) ||
      ts.isNamespaceImport(node) ||
      ts.isImportEqualsDeclaration(node);
    if (declaration && node.name !== undefined && ts.isIdentifier(node.name)) names.add(node.name.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

/** Whether `child` of `node` is a type the compiler erases; the base expression a class extends is not, since it runs when the class is defined. */
export function erasedType(ts: Compiler, node: ts.Node, child: ts.Node): boolean {
  const classBase = ts.isHeritageClause(node) && node.token === ts.SyntaxKind.ExtendsKeyword && ts.isClassLike(node.parent);
  return ts.isTypeNode(child) && !classBase;
}

/** A PocketBase global or hook function read as a value, not a property name, a renamed key, the name a declaration gives or a name the file declares; the caller skips types. */
export function isGlobalValue(ts: Compiler, node: ts.Node, declared: ReadonlySet<string>): boolean {
  if (!ts.isIdentifier(node) || declared.has(node.text) || !(GLOBALS.has(node.text) || HOOK.test(node.text))) return false;
  const { parent } = node;
  const renamedKey = (ts.isBindingElement(parent) || ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) && parent.propertyName === node;
  if (renamedKey) return false;
  return ts.isShorthandPropertyAssignment(parent) || !("name" in parent && parent.name === node);
}

/**
 * The rules a PocketBase backend has: an entry in pb_hooks/ is a script, with no module syntax at its top and require()
 * only inside a function body; shared/ is loaded by both the VM and the app, so it holds plain values and types.
 */
export function pocketbaseSourceRules(path: string, source: ts.SourceFile, ts: Compiler): SourceFinding[] {
  const findings: SourceFinding[] = [];
  const add = (rule: string, node: ts.Node, message: string): void => {
    findings.push({ rule, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, message });
  };
  if (ENTRY_FILE.test(path)) {
    for (const statement of source.statements) if (isModuleSyntax(ts, statement)) add("pb-entry-module", statement, ENTRY_MODULE);
    const visit = (node: ts.Node, inBody: boolean): void => {
      if (!inBody && isRequire(ts, node)) add("pb-require-scope", node, REQUIRE_SCOPE);
      const body = ts.isFunctionLike(node) && "body" in node ? node.body : undefined;
      ts.forEachChild(node, (child) => visit(child, inBody || child === body));
    };
    visit(source, false);
  }
  if (SHARED_FILE.test(path)) {
    const declared = declaredNames(ts, source);
    const visit = (node: ts.Node): void => {
      const specifier = runtimeSpecifier(ts, node);
      const external = specifier !== undefined && ts.isStringLiteralLike(specifier) && !specifier.text.startsWith(".");
      if (external || isRequire(ts, node) || isGlobalValue(ts, node, declared)) add("pb-shared-pure", node, SHARED_PURE);
      ts.forEachChild(node, (child) => {
        if (!erasedType(ts, node, child)) visit(child);
      });
    };
    visit(source);
  }
  return findings;
}
