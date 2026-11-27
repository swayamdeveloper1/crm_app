import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { REPORT_TEMPLATES, getTemplate, catalogForPermissions } from './reportBuilder.catalog.ts';

describe('report builder catalog', () => {
  it('exposes unique template ids and safe field catalogs', () => {
    const ids = REPORT_TEMPLATES.map((template) => template.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const template of REPORT_TEMPLATES) {
      assert.ok(template.defaultColumns.every((column) => template.fields.some((field) => field.id === column)));
      assert.ok(template.fields.every((field) => /^[a-zA-Z][a-zA-Z0-9]*$/.test(field.id)));
    }
  });

  it('filters templates by permission codes', () => {
    const salesOnly = catalogForPermissions(['opportunities.read']);
    assert.ok(salesOnly.some((template) => template.id === 'sales_booked'));
    assert.equal(salesOnly.some((template) => template.id === 'complaints'), false);
    assert.equal(getTemplate('missing'), undefined);
  });
});
