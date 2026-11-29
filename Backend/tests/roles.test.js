const test = require('node:test');
const assert = require('node:assert/strict');

const { ALLOWED_ROLES, normalizeRole } = require('../src_roles');

test('mantiene los tres roles usados por la aplicaci?n', () => {
  assert.deepEqual(ALLOWED_ROLES, ['user', 'support', 'admin']);
});

test('normaliza alias de cliente y ventas', () => {
  assert.equal(normalizeRole('clinetes'), 'user');
  assert.equal(normalizeRole('cliente'), 'user');
  assert.equal(normalizeRole('ventas'), 'support');
});

test('acepta roles v?lidos con variaciones de formato', () => {
  assert.equal(normalizeRole('  SUPPORT '), 'support');
  assert.equal(normalizeRole('Administrador'), 'admin');
});

test('rechaza roles fuera del cat?logo permitido', () => {
  assert.throws(() => normalizeRole('superadmin'), /Rol no permitido/);
});
