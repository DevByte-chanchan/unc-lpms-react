'use strict';

/**
 * Unified 4-Type Academic Reference Normalizer
 * Supports all 4 required types across Composition (M2) and Library Repository (M3):
 *   1. Textbook
 *   2. Open Educational Resources (alias: OER)
 *   3. Online Resources (alias: Online Resource)
 *   4. Online Subscriptions (alias: Online Subscription)
 */

const CANONICAL_REFERENCE_TYPES = Object.freeze([
  'Textbook',
  'Open Educational Resources',
  'Online Resources',
  'Online Subscriptions',
]);

const SHORT_TO_CANONICAL = Object.freeze({
  textbook: 'Textbook',
  textbooks: 'Textbook',
  book: 'Textbook',
  oer: 'Open Educational Resources',
  'open educational resource': 'Open Educational Resources',
  'open educational resources': 'Open Educational Resources',
  'online resource': 'Online Resources',
  'online resources': 'Online Resources',
  online: 'Online Resources',
  'online subscription': 'Online Subscriptions',
  'online subscriptions': 'Online Subscriptions',
  subscription: 'Online Subscriptions',
  subscriptions: 'Online Subscriptions',
});

const CANONICAL_TO_SHORT = Object.freeze({
  Textbook: 'Textbook',
  'Open Educational Resources': 'OER',
  'Online Resources': 'Online Resource',
  'Online Subscriptions': 'Online Subscription',
});

function normalizeReferenceType(raw) {
  if (!raw) return 'Textbook';
  const key = String(raw).trim().toLowerCase();
  return SHORT_TO_CANONICAL[key] || String(raw).trim();
}

function toShortReferenceType(raw) {
  const canonical = normalizeReferenceType(raw);
  return CANONICAL_TO_SHORT[canonical] || canonical;
}

function isTextbookType(raw) {
  return normalizeReferenceType(raw) === 'Textbook';
}

// The form's fields (ported from the Submissions module's config): key -> label, input kind and limits. Keys are what
// the Reference Library form sends (referenceStore.toPayload).
const FIELDS = Object.freeze({
  title: { label: 'Title', kind: 'text', max: 200 },
  authors: { label: 'Author(s)', kind: 'text', max: 200 },
  isbn: { label: 'ISBN', kind: 'isbn', max: 100 },
  year: { label: 'Publication year', kind: 'year' },
  link: { label: 'Link', kind: 'url', max: 500 },
  publisher: { label: 'Publisher', kind: 'text', max: 200 },
  copies: { label: 'Copies in the library', kind: 'count', max: 9999 },
  status: { label: 'Status', kind: 'choice', options: ['available', 'lost', 'withdrawn'], default: 'available' },
  category: { label: 'Subject / category', kind: 'text', max: 50 },
  received: { label: 'Date received', kind: 'date' },
});

// Per type, keyed by the name stored in References.type: the label, the heading its references appear under, the
// fields it must have and the ones it may have.
const TYPE_FIELDS = Object.freeze({
  Textbook: { label: 'Textbook', required: ['title', 'authors', 'isbn', 'year'], optional: ['publisher', 'copies', 'status', 'category', 'received'] },
  'Open Educational Resources': { label: 'Open Educational Resource (OER)', required: ['title', 'authors', 'year', 'link'], optional: ['publisher', 'status', 'category'] },
  'Online Resources': { label: 'Online Resource', required: ['title', 'authors', 'link'], optional: ['year', 'publisher', 'status', 'category'] },
  // a library database or e-journal the school subscribes to (e.g. ACM Digital Library): often no single author
  'Online Subscriptions': { label: 'Online Subscription', required: ['title', 'link'], optional: ['authors', 'year', 'publisher', 'status', 'category'] },
});

// What GET /api/references/types answers: [{ key, label, group, fields: [{ key, label, kind, required, max?, options? }] }]
function describeReferenceTypes() {
  return CANONICAL_REFERENCE_TYPES.map((key) => {
    const type = TYPE_FIELDS[key];
    const field = (fieldKey, required) => ({
      key: fieldKey, label: FIELDS[fieldKey].label, kind: FIELDS[fieldKey].kind, required,
      ...(FIELDS[fieldKey].max ? { max: FIELDS[fieldKey].max } : {}),
      ...(FIELDS[fieldKey].options ? { options: FIELDS[fieldKey].options, default: FIELDS[fieldKey].default } : {}),
    });
    return { key, label: type.label, group: key, fields: [...type.required.map((f) => field(f, true)), ...type.optional.map((f) => field(f, false))] };
  });
}

// The required fields a reference of this type is missing: { field: message }.
function missingRequiredFields(type, body = {}) {
  const def = TYPE_FIELDS[normalizeReferenceType(type)];
  if (!def) return { type: 'Unknown reference type.' };
  const value = (key) => body[key] ?? (key === 'authors' ? body.author : key === 'year' ? body.publication_year : undefined);
  return Object.fromEntries(def.required.filter((key) => !String(value(key) ?? '').trim()).map((key) => [key, `${FIELDS[key].label} is required.`]));
}

module.exports = {
  FIELDS,
  TYPE_FIELDS,
  describeReferenceTypes,
  missingRequiredFields,
  CANONICAL_REFERENCE_TYPES,
  normalizeReferenceType,
  toShortReferenceType,
  isTextbookType,
};
