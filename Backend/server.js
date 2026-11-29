const http = require('http');
require('./lib/supabase-dns');
const { createClient } = require('@supabase/supabase-js');
const { config } = require('./config');
const { sign, verify } = require('./lib/token');
const { normalizeRole } = require('./src_roles');

const supabaseAuth = createClient(config.supabaseUrl, config.supabaseAnonKey);
const supabase = createClient(
  config.supabaseUrl,
  config.supabaseServiceRoleKey || config.supabaseAnonKey
);
const revokedTokens = new Set();

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload)
  });
  res.end(payload);
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', config.corsOrigin);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return {};
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('JSON invalido');
  }
}

function splitName(fullName) {
  const raw = String(fullName || '').trim();
  if (!raw) {
    return { first_name: '', last_name: '' };
  }

  const parts = raw.split(/\s+/);
  if (parts.length === 1) {
    return { first_name: parts[0], last_name: '' };
  }

  return {
    first_name: parts.slice(0, -1).join(' '),
    last_name: parts.slice(-1).join(' ')
  };
}

function spanishAuthError(error, fallback) {
  const detail = `${error?.code || ''} ${error?.message || ''}`.toLowerCase();
  if (detail.includes('user_already_exists') || detail.includes('user already registered') || detail.includes('email_exists')) {
    return 'No se pudo completar el registro para ese correo. Verifica Authentication → Users en Supabase o consulta los registros de Auth.';
  }
  if (detail.includes('email_address_not_authorized') || detail.includes('over_email_send_rate_limit') || detail.includes('error sending confirmation email') || detail.includes('confirmation email')) {
    return 'Supabase no pudo enviar el correo de confirmación. Revisa la configuración de correo e inténtalo de nuevo.';
  }
  if (detail.includes('invalid email') || detail.includes('email address') && detail.includes('valid')) {
    return 'El formato del correo electrónico no es válido.';
  }
  if (detail.includes('weak_password') || detail.includes('password should') || detail.includes('password is too')) {
    return 'La contraseña no cumple los requisitos configurados.';
  }
  if (detail.includes('invalid login credentials') || detail.includes('invalid_credentials')) {
    return 'Credenciales incorrectas. Verifica tu correo y contraseña.';
  }
  if (detail.includes('email not confirmed')) {
    return 'Confirma el correo de la cuenta antes de iniciar sesión.';
  }
  return fallback;
}

function getTokenFromRequest(req) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return null;
  }
  return authHeader.slice('Bearer '.length).trim();
}

async function requireAuth(req, res) {
  const token = getTokenFromRequest(req);
  if (!token) {
    sendJson(res, 401, { success: false, message: 'No autenticado' });
    return null;
  }

  if (revokedTokens.has(token)) {
    sendJson(res, 401, { success: false, message: 'Sesión cerrada' });
    return null;
  }

  const checked = verify(token, config.jwtSecret);
  if (!checked.valid) {
    sendJson(res, 401, { success: false, message: checked.reason });
    return null;
  }

  const profile = await getProfileById(checked.payload.sub);
  if (!profile) {
    sendJson(res, 401, { success: false, message: 'Sesión no válida' });
    return null;
  }

  if (profile.is_active === false) {
    sendJson(res, 403, { success: false, message: 'Cuenta bloqueada' });
    return null;
  }

  return { ...checked.payload, role: normalizeRole(profile.role), email: profile.email || checked.payload.email };
}

async function confirmAdminPassword(authUser, password) {
  if (authUser.role !== 'admin' || typeof password !== 'string' || !password) return false;
  const { error } = await supabaseAuth.auth.signInWithPassword({ email: authUser.email, password });
  return !error;
}

async function getProfileById(userId) {
  const { data } = await supabase
    .from('profiles')
    .select('id, email, role, is_active, first_name, last_name')
    .eq('id', userId)
    .maybeSingle();
  return data || null;
}

async function loadProductMeta(productIds) {
  if (!Array.isArray(productIds) || productIds.length === 0) {
    return new Map();
  }

  const { data, error } = await supabase
    .from('product_meta')
    .select(
      'product_id, seller_email, brand, available_units, colors_available, technical_specs, terms_and_conditions'
    )
    .in('product_id', productIds);

  if (error || !data) {
    return new Map();
  }

  const map = new Map();
  for (const row of data) {
    map.set(row.product_id, row);
  }
  return map;
}

async function upsertProductMeta(productId, patch) {
  const safePatch = {
    product_id: productId,
    seller_email: patch.seller_email || null,
    brand: patch.brand || null,
    available_units: typeof patch.available_units === 'number' ? patch.available_units : null,
    colors_available: Array.isArray(patch.colors_available) ? patch.colors_available : [],
    technical_specs: Array.isArray(patch.technical_specs) ? patch.technical_specs : [],
    terms_and_conditions: patch.terms_and_conditions || null
  };

  await supabase.from('product_meta').upsert(safePatch, { onConflict: 'product_id' });
}

function mergeProducts(products, metaMap) {
  return products.map((product) => {
    const meta = metaMap.get(product.id);
    if (!meta) return product;
    return {
      ...product,
      seller_email: meta.seller_email || undefined,
      brand: meta.brand || undefined,
      available_units: meta.available_units ?? undefined,
      colors_available: Array.isArray(meta.colors_available) ? meta.colors_available : [],
      technical_specs: Array.isArray(meta.technical_specs) ? meta.technical_specs : [],
      terms_and_conditions: meta.terms_and_conditions || undefined
    };
  });
}

async function handleRegister(req, res) {
  const body = await readJsonBody(req);
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');

  if (!name || !email || password.length < 6) {
    sendJson(res, 400, { success: false, message: 'Datos invalidos' });
    return;
  }

  const { data, error } = await supabaseAuth.auth.signUp({
    email,
    password,
    options: { data: { full_name: name } }
  });

  if (error) {
    console.warn(`Registro Supabase rechazado (${error.code || error.status || 'sin código'}).`);
    sendJson(res, 400, {
      success: false,
      message: spanishAuthError(error, 'No se pudo crear la cuenta. Revisa los datos e inténtalo de nuevo.')
    });
    return;
  }

  const userId = data.user?.id;
  if (userId) {
    const { first_name, last_name } = splitName(name);
    const { error: profileError } = await supabase.from('profiles').upsert(
      {
        id: userId,
        email,
        full_name: name,
        first_name,
        last_name,
        role: 'user',
        is_active: true
      },
      { onConflict: 'id' }
    );
    if (profileError) {
      if (config.supabaseServiceRoleKey) {
        await supabase.auth.admin.deleteUser(userId);
      }
      console.error('No se pudo guardar el perfil del nuevo usuario:', profileError.message);
      sendJson(res, 500, {
        success: false,
        message: config.supabaseServiceRoleKey
          ? 'No se pudo guardar el perfil del usuario. Revisa la tabla profiles y los registros del backend.'
          : 'Falta configurar SUPABASE_SERVICE_ROLE_KEY en Backend/.env para guardar el perfil. Reinicia el backend después de agregarla.'
      });
      return;
    }
  }

  sendJson(res, 201, {
    success: true,
    message: data.session
      ? 'Usuario registrado correctamente'
      : 'Registro creado. Revisa tu correo para confirmar la cuenta.'
  });
}

async function handleLogin(req, res) {
  const body = await readJsonBody(req);
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');

  if (!email || !password) {
    sendJson(res, 400, { success: false, message: 'Email y contrasena requeridos' });
    return;
  }

  const { data, error } = await supabaseAuth.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    sendJson(res, 401, { success: false, message: 'Credenciales incorrectas. Verifica tu correo y contraseña.' });
    return;
  }

  const profile = await getProfileById(data.user.id);
  if (!profile) {
    sendJson(res, 503, {
      success: false,
      message: 'La autenticación funcionó, pero el backend no pudo leer el perfil de Supabase. Revisa SUPABASE_SERVICE_ROLE_KEY en Backend/.env.'
    });
    return;
  }

  const role = normalizeRole(profile?.role);
  const isActive = profile?.is_active !== false;
  const fullName =
    `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim() || email.split('@')[0];

  if (!isActive) {
    sendJson(res, 403, { success: false, message: 'Tu cuenta esta bloqueada' });
    return;
  }

  const token = sign(
    { sub: data.user.id, email, role, isActive: true, name: fullName },
    config.jwtSecret,
    60 * 60 * 12
  );

  sendJson(res, 200, {
    success: true,
    token,
    user: {
      id: data.user.id,
      name: fullName,
      email,
      role,
      isActive: true
    }
  });
}

async function handleGetMe(req, res, authUser) {
  const profile = await getProfileById(authUser.sub);
  const role = normalizeRole(profile?.role || authUser.role);
  const isActive = profile?.is_active !== false;
  const name =
    `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim() || authUser.name || 'Usuario';

  sendJson(res, 200, {
    success: true,
    user: {
      id: authUser.sub,
      name,
      email: profile?.email || authUser.email,
      role,
      isActive
    }
  });
}

async function handleChangePassword(req, res, authUser) {
  const body = await readJsonBody(req);
  const currentPassword = String(body.currentPassword || '');
  const newPassword = String(body.newPassword || '');
  if (!currentPassword || newPassword.length < 8) {
    sendJson(res, 400, { success: false, message: 'Ingresa tu contraseña actual y una nueva de al menos 8 caracteres' });
    return;
  }

  const { data: sessionData, error: signInError } = await supabaseAuth.auth.signInWithPassword({
    email: authUser.email,
    password: currentPassword
  });
  if (signInError || !sessionData.session) {
    sendJson(res, 401, { success: false, message: 'La contraseña actual no es correcta' });
    return;
  }

  const userClient = createClient(config.supabaseUrl, config.supabaseAnonKey);
  const { error: sessionError } = await userClient.auth.setSession({
    access_token: sessionData.session.access_token,
    refresh_token: sessionData.session.refresh_token
  });
  const { error } = sessionError
    ? { error: sessionError }
    : await userClient.auth.updateUser({ password: newPassword });
  if (error) {
    sendJson(res, 400, {
      success: false,
      message: spanishAuthError(error, 'No se pudo actualizar la contraseña. Revisa la contraseña actual y los requisitos.')
    });
    return;
  }

  sendJson(res, 200, { success: true });
}

async function handleGetUsers(req, res, authUser) {
  if (authUser.role !== 'admin') {
    sendJson(res, 403, { success: false, message: 'Sin permisos' });
    return;
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, role, is_active, first_name, last_name');

  if (error) {
    sendJson(res, 500, { success: false, message: 'No se pudieron cargar usuarios' });
    return;
  }

  const users = (data || []).map((u) => ({
    id: u.id,
    email: u.email || 'sin-email',
    role: normalizeRole(u.role),
    isActive: u.is_active !== false,
    name: `${u.first_name || ''} ${u.last_name || ''}`.trim() || 'Usuario'
  }));

  sendJson(res, 200, { success: true, users });
}

async function handleSetUserRole(req, res, authUser, userId) {
  if (authUser.role !== 'admin') {
    sendJson(res, 403, { success: false, message: 'Sin permisos' });
    return;
  }

  const body = await readJsonBody(req);
  if (!(await confirmAdminPassword(authUser, body.adminPassword))) {
    sendJson(res, 401, { success: false, message: 'Confirma tu contraseña de administrador' });
    return;
  }
  const role = normalizeRole(body.role);

  const { error } = await supabase.from('profiles').update({ role }).eq('id', userId);
  if (error) {
    sendJson(res, 500, { success: false, message: 'No se pudo actualizar rol' });
    return;
  }

  sendJson(res, 200, { success: true });
}

async function handleSetUserBlocked(req, res, authUser, userId) {
  if (authUser.role !== 'admin') {
    sendJson(res, 403, { success: false, message: 'Sin permisos' });
    return;
  }

  const body = await readJsonBody(req);
  if (!(await confirmAdminPassword(authUser, body.adminPassword))) {
    sendJson(res, 401, { success: false, message: 'Confirma tu contraseña de administrador' });
    return;
  }
  const blocked = Boolean(body.blocked);
  const { error } = await supabase.from('profiles').update({ is_active: !blocked }).eq('id', userId);

  if (error) {
    sendJson(res, 500, { success: false, message: 'No se pudo actualizar estado' });
    return;
  }

  sendJson(res, 200, { success: true });
}

async function handleAdminUpdateUserCredentials(req, res, authUser, userId) {
  if (authUser.role !== 'admin') {
    sendJson(res, 403, { success: false, message: 'Sin permisos' });
    return;
  }

  const body = await readJsonBody(req);
  if (!(await confirmAdminPassword(authUser, body.adminPassword))) {
    sendJson(res, 401, { success: false, message: 'Confirma tu contraseña de administrador' });
    return;
  }

  if (!config.supabaseServiceRoleKey) {
    sendJson(res, 503, { success: false, message: 'La administración de cuentas no está configurada' });
    return;
  }

  const name = String(body.name || '').trim();
  const newPassword = String(body.newPassword || '');
  if (!name && !newPassword) {
    sendJson(res, 400, { success: false, message: 'Ingresa un nombre o una nueva contraseña' });
    return;
  }
  if (newPassword && newPassword.length < 8) {
    sendJson(res, 400, { success: false, message: 'La nueva contraseña debe tener al menos 8 caracteres' });
    return;
  }

  if (name) {
    const { first_name, last_name } = splitName(name);
    const { error } = await supabase
      .from('profiles')
      .update({ full_name: name, first_name, last_name })
      .eq('id', userId);
    if (error) {
      sendJson(res, 500, { success: false, message: 'No se pudo actualizar el nombre del usuario' });
      return;
    }
  }

  if (newPassword) {
    const { error } = await supabase.auth.admin.updateUserById(userId, { password: newPassword });
    if (error) {
      sendJson(res, 400, { success: false, message: 'No se pudo actualizar la contraseña del usuario' });
      return;
    }
  }

  sendJson(res, 200, { success: true });
}

async function handleGetProducts(req, res) {
  const { data, error } = await supabase
    .from('products')
    .select('*, product_images(*)')
    .order('created_at', { ascending: false });

  if (error) {
    sendJson(res, 500, { success: false, message: 'No se pudieron cargar productos' });
    return;
  }

  const products = data || [];
  const metaMap = await loadProductMeta(products.map((p) => p.id));
  sendJson(res, 200, { success: true, products: mergeProducts(products, metaMap) });
}

async function handleGetProductById(req, res, productId) {
  const { data, error } = await supabase
    .from('products')
    .select('*, product_images(*)')
    .eq('id', productId)
    .maybeSingle();

  if (error || !data) {
    sendJson(res, 404, { success: false, message: 'Producto no encontrado' });
    return;
  }

  const metaMap = await loadProductMeta([productId]);
  const [product] = mergeProducts([data], metaMap);
  sendJson(res, 200, { success: true, product });
}

async function handleCreateProduct(req, res, authUser) {
  if (authUser.role !== 'admin' && authUser.role !== 'support') {
    sendJson(res, 403, { success: false, message: 'Sin permisos para crear productos' });
    return;
  }

  const body = await readJsonBody(req);
  const name = String(body.name || '').trim();
  const description = String(body.description || '').trim();
  const price = Number(body.price || 0);
  const stock = Number(body.availableUnits ?? body.stock ?? 0);

  if (!name || !description || !(price > 0)) {
    sendJson(res, 400, { success: false, message: 'Datos de producto invalidos' });
    return;
  }

  const { data, error } = await supabase
    .from('products')
    .insert({
      name,
      description,
      price,
      stock,
      is_active: true
    })
    .select('id, name, description, price, stock, created_at')
    .single();

  if (error || !data) {
    sendJson(res, 500, { success: false, message: error?.message || 'No se pudo crear producto' });
    return;
  }

  const imageUrl = String(body.imageUrl || '').trim();
  if (imageUrl) {
    await supabase.from('product_images').insert({
      product_id: data.id,
      image_url: imageUrl,
      is_primary: true
    });
  }

  await upsertProductMeta(data.id, {
    seller_email: authUser.email,
    brand: body.brand,
    available_units: stock,
    colors_available: body.colorsAvailable,
    technical_specs: body.technicalSpecs,
    terms_and_conditions: body.termsAndConditions
  });

  sendJson(res, 201, { success: true, productId: data.id });
}

async function handleUpdateProduct(req, res, authUser, productId) {
  if (authUser.role !== 'admin' && authUser.role !== 'support') {
    sendJson(res, 403, { success: false, message: 'Sin permisos para editar productos' });
    return;
  }

  const metaMap = await loadProductMeta([productId]);
  const meta = metaMap.get(productId);
  if (
    meta?.seller_email &&
    authUser.role !== 'admin' &&
    String(meta.seller_email).toLowerCase() !== String(authUser.email || '').toLowerCase()
  ) {
    sendJson(res, 403, { success: false, message: 'No puedes editar este producto' });
    return;
  }

  const body = await readJsonBody(req);
  const payload = {
    name: String(body.name || '').trim(),
    description: String(body.description || '').trim(),
    price: Number(body.price || 0),
    stock: Number(body.stock ?? body.availableUnits ?? 0)
  };

  if (!payload.name || !payload.description || !(payload.price > 0)) {
    sendJson(res, 400, { success: false, message: 'Datos de producto invalidos' });
    return;
  }

  const { error } = await supabase.from('products').update(payload).eq('id', productId);
  if (error) {
    sendJson(res, 500, { success: false, message: 'No se pudo actualizar producto' });
    return;
  }

  const imageUrl = String(body.imageUrl || '').trim();
  if (imageUrl) {
    const { data: existingImage } = await supabase
      .from('product_images')
      .select('id')
      .eq('product_id', productId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (existingImage?.id) {
      await supabase.from('product_images').update({ image_url: imageUrl }).eq('id', existingImage.id);
    } else {
      await supabase.from('product_images').insert({
        product_id: productId,
        image_url: imageUrl,
        is_primary: true
      });
    }
  }

  await upsertProductMeta(productId, {
    seller_email: meta?.seller_email || authUser.email,
    brand: body.brand ?? meta?.brand,
    available_units: payload.stock,
    colors_available: body.colorsAvailable ?? meta?.colors_available ?? [],
    technical_specs: body.technicalSpecs ?? meta?.technical_specs ?? [],
    terms_and_conditions: body.termsAndConditions ?? meta?.terms_and_conditions ?? null
  });

  sendJson(res, 200, { success: true });
}

async function handleDeleteProduct(req, res, authUser, productId) {
  if (authUser.role !== 'admin' && authUser.role !== 'support') {
    sendJson(res, 403, { success: false, message: 'Sin permisos para borrar productos' });
    return;
  }

  const metaMap = await loadProductMeta([productId]);
  const meta = metaMap.get(productId);
  if (
    meta?.seller_email &&
    authUser.role !== 'admin' &&
    String(meta.seller_email).toLowerCase() !== String(authUser.email || '').toLowerCase()
  ) {
    sendJson(res, 403, { success: false, message: 'No puedes borrar este producto' });
    return;
  }

  const { error } = await supabase.from('products').delete().eq('id', productId);
  if (error) {
    sendJson(res, 500, { success: false, message: 'No se pudo borrar producto' });
    return;
  }

  await supabase.from('product_meta').delete().eq('product_id', productId);
  sendJson(res, 200, { success: true });
}

const server = http.createServer(async (req, res) => {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const path = url.pathname;

  try {
    if (req.method === 'GET' && path === '/api/health') {
      sendJson(res, 200, { success: true, status: 'ok' });
      return;
    }

    if (req.method === 'POST' && path === '/api/auth/register') {
      await handleRegister(req, res);
      return;
    }

    if (req.method === 'POST' && path === '/api/auth/login') {
      await handleLogin(req, res);
      return;
    }

    if (req.method === 'POST' && path === '/api/auth/forgot-password') {
      const body = await readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      if (!email) {
        sendJson(res, 400, { success: false, message: 'Email requerido' });
        return;
      }
      const { error } = await supabaseAuth.auth.resetPasswordForEmail(email, {
        redirectTo: `${config.corsOrigin}/reset-password`
      });
      if (error) {
        sendJson(res, 400, { success: false, message: 'No se pudo enviar el correo de recuperación. Revisa la configuración de correo e inténtalo más tarde.' });
        return;
      }
      sendJson(res, 200, { success: true, message: 'Si la cuenta existe, recibirás instrucciones para cambiar la contraseña.' });
      return;
    }

    if (req.method === 'POST' && path === '/api/auth/logout') {
      const token = getTokenFromRequest(req);
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      if (token) revokedTokens.add(token);
      sendJson(res, 200, { success: true });
      return;
    }

    if (req.method === 'GET' && path === '/api/auth/me') {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      await handleGetMe(req, res, authUser);
      return;
    }

    if (req.method === 'POST' && path === '/api/auth/change-password') {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      await handleChangePassword(req, res, authUser);
      return;
    }

    if (req.method === 'GET' && path === '/api/users') {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      await handleGetUsers(req, res, authUser);
      return;
    }

    const roleMatch = path.match(/^\/api\/users\/([^/]+)\/role$/);
    if (req.method === 'PATCH' && roleMatch) {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      await handleSetUserRole(req, res, authUser, roleMatch[1]);
      return;
    }

    const blockedMatch = path.match(/^\/api\/users\/([^/]+)\/blocked$/);
    if (req.method === 'PATCH' && blockedMatch) {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      await handleSetUserBlocked(req, res, authUser, blockedMatch[1]);
      return;
    }

    const credentialsMatch = path.match(/^\/api\/users\/([^/]+)\/credentials$/);
    if (req.method === 'PATCH' && credentialsMatch) {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      await handleAdminUpdateUserCredentials(req, res, authUser, credentialsMatch[1]);
      return;
    }

    if (req.method === 'GET' && path === '/api/products') {
      await handleGetProducts(req, res);
      return;
    }

    const productIdMatch = path.match(/^\/api\/products\/([^/]+)$/);
    if (req.method === 'GET' && productIdMatch) {
      await handleGetProductById(req, res, productIdMatch[1]);
      return;
    }

    if (req.method === 'POST' && path === '/api/products') {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      await handleCreateProduct(req, res, authUser);
      return;
    }

    if (req.method === 'PUT' && productIdMatch) {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      await handleUpdateProduct(req, res, authUser, productIdMatch[1]);
      return;
    }

    if (req.method === 'DELETE' && productIdMatch) {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      await handleDeleteProduct(req, res, authUser, productIdMatch[1]);
      return;
    }

    sendJson(res, 404, { success: false, message: 'Ruta no encontrada' });
  } catch (error) {
    sendJson(res, 500, {
      success: false,
      message: error?.message || 'Error interno'
    });
  }
});

server.listen(config.port, () => {
  console.log(`API backend escuchando en http://localhost:${config.port}`);
  if (!config.supabaseServiceRoleKey) {
    console.warn('Falta SUPABASE_SERVICE_ROLE_KEY en Backend/.env; las operaciones sobre perfiles protegidos por RLS fallarán.');
  }
});
