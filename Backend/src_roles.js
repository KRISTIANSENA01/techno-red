const ALLOWED_ROLES = Object.freeze(['user', 'support', 'admin']);

const ROLE_ALIASES = Object.freeze({
  cliente: 'user',
  clientes: 'user',
  clinetes: 'user',
  customer: 'user',
  ventas: 'support',
  seller: 'support',
  sales: 'support',
  administrador: 'admin',
  administrator: 'admin'
});

function normalizeRole(inputRole) {
  if (typeof inputRole !== 'string') {
    throw new Error('El rol debe ser un texto v?lido.');
  }

  const normalized = inputRole.trim().toLowerCase();
  const resolved = ROLE_ALIASES[normalized] || normalized;

  if (!ALLOWED_ROLES.includes(resolved)) {
    throw new Error(
      `Rol no permitido: "${inputRole}". Roles v?lidos: ${ALLOWED_ROLES.join(', ')}.`
    );
  }

  return resolved;
}

module.exports = { ALLOWED_ROLES, normalizeRole };
