import copy9 from './copy/approval-queue.mjs';
import copy10 from './copy/basic-tools.mjs';
import copy11 from './copy/browser.mjs';
import copy12 from './copy/builtin-tools.mjs';
import copy13 from './copy/channel-kit.mjs';
import copy14 from './copy/cli-approve.mjs';
import copy15 from './copy/cli-guest.mjs';
import copy16 from './copy/cli.mjs';
import copy17 from './copy/command-tools.mjs';
import copy18 from './copy/dispatch.mjs';
import copy19 from './copy/dsh-loader.mjs';
import copy20 from './copy/effects.mjs';
import copy21 from './copy/entries.mjs';
import copy22 from './copy/guest-app.mjs';
import copy23 from './copy/image-tools.mjs';
import copy24 from './copy/knowledge.mjs';
import copy25 from './copy/learning-tools.mjs';
import copy26 from './copy/mcp-slim.mjs';
import copy27 from './copy/mcp.mjs';
import copy28 from './copy/menu.mjs';
import copy29 from './copy/model-retry.mjs';
import copy30 from './copy/model-tools.mjs';
import copy31 from './copy/model-wizard.mjs';
import copy32 from './copy/models.mjs';
import copy33 from './copy/permission-guard.mjs';
import copy34 from './copy/plugin-guard.mjs';
import copy35 from './copy/plugins-external.mjs';
import copy36 from './copy/plugins-full.mjs';
import copy37 from './copy/plugins-host.mjs';
import copy38 from './copy/plugins-manifest.mjs';
import copy39 from './copy/presets.mjs';
import copy40 from './copy/runtime.mjs';
import copy41 from './copy/send-tool.mjs';
import copy42 from './copy/settings.mjs';
import copy43 from './copy/theme.mjs';
import copy44 from './copy/tool-helper.mjs';
import copy45 from './copy/trigger-command.mjs';
import copy46 from './copy/triggers.mjs';
import copy47 from './copy/watchdog.mjs';
import copy48 from './copy/web-tools.mjs';
import copy53 from './copy/wipe.mjs';
import copy54 from './copy/workspace-tools.mjs';
import copy55 from './copy/write-lock.mjs';

export const catalogs = Object.freeze([copy9, copy10, copy11, copy12, copy13, copy14, copy15, copy16, copy17, copy18, copy19, copy20, copy21, copy22, copy23, copy24, copy25, copy26, copy27, copy28, copy29, copy30, copy31, copy32, copy33, copy34, copy35, copy36, copy37, copy38, copy39, copy40, copy41, copy42, copy43, copy44, copy45, copy46, copy47, copy48, copy53, copy54, copy55]);

const messages = {'zh-CN': Object.create(null), en: Object.create(null)};
for (const catalog of catalogs) {
 for (const lang of ['zh-CN', 'en']) {
  for (const [key, value] of Object.entries(catalog[lang])) {
   if (Object.hasOwn(messages[lang], key)) throw new Error(`Duplicate ${lang} i18n key: ${key}`);
   messages[lang][key] = value;
  }
 }
}

// Plugin catalogs belong to the host record, not the CLI import graph.
const pluginCatalogs = new Map();
export function registerPluginCatalog(id, catalog) {
 const prefix = 'plugin.' + id + '.';
 const normalized = {};
 for (const lang of ['zh-CN', 'en']) {
  normalized[lang] = Object.create(null);
  for (const [key, value] of Object.entries(catalog?.[lang] ?? {})) {
   if (!key.startsWith(prefix) || typeof value !== 'string') throw new Error('Invalid plugin translation: ' + key);
   normalized[lang][key] = value;
  }
 }
 const records = pluginCatalogs.get(id) ?? new Set();
 records.add(normalized);
 pluginCatalogs.set(id, records);
 return () => {
  records.delete(normalized);
  if (!records.size) pluginCatalogs.delete(id);
 };
}

function pluginMessage(lang, key) {
 const id = /^plugin\.([^.]+)\./.exec(key)?.[1];
 const records = pluginCatalogs.get(id);
 if (!records) return undefined;
 for (const catalog of [...records].reverse()) {
  const value = catalog[lang]?.[key] ?? catalog.en[key];
  if (value !== undefined) return value;
 }
 return undefined;
}

function normalize(locale) {
 const value = String(locale ?? '').trim().toLowerCase();
 if (/^zh(?:$|[-_.@])/.test(value)) return 'zh-CN';
 if (/^en(?:$|[-_.@])/.test(value)) return 'en';
 return undefined;
}

export function resolveLanguage(env = process.env, systemLocale = Intl.DateTimeFormat().resolvedOptions().locale, platform = process.platform, configured) {
 const candidates = platform === 'win32' ? [env.LANG, systemLocale] : [env.LC_ALL, env.LANG, systemLocale];
 const locale = candidates.find(value => String(value ?? '').trim());
 return normalize(env.SHEN_LANG) ?? normalize(configured) ?? normalize(locale) ?? normalize(systemLocale) ?? 'en';
}

export let language = resolveLanguage();
export function normalizeLanguage(value) {
 const normalized = normalize(value);
 if (!normalized) throw new Error(t('cli.lang.invalid', {value: String(value ?? '')}));
 return normalized;
}
export function setLanguage(value) {
 return language = normalizeLanguage(value);
}

// Default to the live locale. Explicit locale lookups remain available for catalogs.
export function translate(lang, key, vars) {
 if (typeof key !== 'string') [lang, key, vars] = [language, lang, key];
 const message = messages[lang]?.[key] ?? messages.en[key] ?? pluginMessage(lang, key) ?? key;
 return interpolate(message, vars);
}

export function interpolate(message, vars) {
 return vars ? message.replace(/\{\{([\w$]+)\}\}/g, (whole, name) => Object.hasOwn(vars, name) ? `${vars[name]}` : whole) : message;
}

export function t(key, vars) {
 return translate(key, vars);
}
