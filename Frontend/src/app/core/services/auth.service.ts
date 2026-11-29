import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';

export type UserRole = 'admin' | 'support' | 'user';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  token?: string;
}

export type PublicUser = Omit<AuthUser, 'token'>;

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private usersKey = 'users';
  private currentUserKey = 'currentUser';
  private apiBase = `${environment.apiUrl}/auth`;
  private usersApiBase = `${environment.apiUrl}/users`;

  constructor(private http: HttpClient) {
    this.removeStoredPasswords();
  }

  async register(user: { name: string; email: string; password: string }) {
    try {
      const result = await firstValueFrom(
        this.http.post<{ success: boolean; message?: string }>(`${this.apiBase}/register`, user)
      );

      if (!result.success) {
        return { success: false, message: result.message || 'No se pudo registrar' };
      }

      this.upsertLocalUser({
        id: `local-${Date.now()}`,
        name: user.name,
        email: user.email,
        role: 'user',
        isActive: true
      });

      return { success: true, message: result.message || 'Usuario registrado correctamente' };
    } catch (error: any) {
      return { success: false, message: this.authErrorMessage(error, 'No se pudo completar el registro. Revisa los datos e inténtalo de nuevo.') };
    }
  }

  async login(email: string, password: string) {
    try {
      const result = await firstValueFrom(
        this.http.post<{
          success: boolean;
          message?: string;
          token?: string;
          user?: Omit<AuthUser, 'token'>;
        }>(`${this.apiBase}/login`, { email, password }).pipe(timeout({ first: 8000 }))
      );

      if (!result.success || !result.user || !result.token) {
        return { success: false, message: result.message || 'Credenciales incorrectas' };
      }

      const current: AuthUser = {
        ...result.user,
        token: result.token
      };

      this.upsertLocalUser(current);
      localStorage.setItem(this.currentUserKey, JSON.stringify(current));
      return { success: true };
    } catch (error: any) {
      return { success: false, message: this.authErrorMessage(error, 'No se pudo iniciar sesión. Verifica tus datos e inténtalo de nuevo.') };
    }
  }

  async logout() {
    try {
      await firstValueFrom(
        this.http.post<{ success: boolean }>(`${this.apiBase}/logout`, {}, { headers: this.authHeaders() })
      );
    } catch {
      // no-op
    }

    localStorage.removeItem(this.currentUserKey);
  }

  async changePassword(currentPassword: string, newPassword: string) {
    try {
      const result = await firstValueFrom(
        this.http.post<{ success: boolean; message?: string }>(
          `${this.apiBase}/change-password`,
          { currentPassword, newPassword },
          { headers: this.authHeaders() }
        )
      );

      if (!result.success) {
        return { success: false, message: result.message || 'No se pudo cambiar la contrasena' };
      }

      await this.logout();
      return { success: true };
    } catch (error: any) {
      return { success: false, message: this.authErrorMessage(error, 'No se pudo cambiar la contraseña. Revisa la contraseña actual y los requisitos.') };
    }
  }

  isLoggedIn(): boolean {
    return this.getCurrentUser() !== null;
  }

  forgotPassword(email: string) {
    return firstValueFrom(this.http.post<{ success: boolean; message?: string }>(
      `${this.apiBase}/forgot-password`, { email }
    )).then((result) => ({ success: result.success, message: result.message || 'Si la cuenta existe, recibirás instrucciones para cambiar la contraseña.' }))
      .catch((error: any) => ({ success: false, message: this.authErrorMessage(error, 'No se pudo solicitar el cambio de contraseña. Inténtalo de nuevo.') }));
  }

  private authErrorMessage(error: any, fallback: string): string {
    const raw = String(error?.error?.message || error?.message || '').toLowerCase();
    if (error?.name === 'TimeoutError') {
      return 'El inicio de sesión tardó demasiado. Revisa que el backend esté activo e inténtalo de nuevo.';
    }
    if (error?.status === 0) {
      return 'No se pudo conectar con el servidor. Verifica que el backend esté activo en el puerto 3000.';
    }
    if (error?.status === 401) {
      return 'Correo o contraseña incorrectos. Si acabas de registrarte, confirma tu correo antes de iniciar sesión.';
    }
    if (error?.status === 503) {
      return error?.error?.message || 'El backend no pudo leer tu perfil en Supabase. Revisa la clave de servidor.';
    }
    if (raw.includes('user_already_exists') || raw.includes('user already registered') || raw.includes('email_exists')) {
      return 'No se pudo completar el registro para ese correo. Verifica Authentication → Users en Supabase o consulta los registros de Auth.';
    }
    if (raw.includes('error sending confirmation email') || raw.includes('email_address_not_authorized') || raw.includes('over_email_send_rate_limit')) {
      return 'No se pudo enviar el correo de confirmación. Revisa la configuración de correo de Supabase e inténtalo de nuevo.';
    }
    if (raw.includes('invalid login credentials') || raw.includes('invalid_credentials')) {
      return 'Correo o contraseña incorrectos.';
    }
    if (raw.includes('email not confirmed')) {
      return 'Confirma tu correo antes de iniciar sesión.';
    }
    if (raw.includes('weak_password') || raw.includes('password should') || raw.includes('password is too')) {
      return 'La contraseña no cumple los requisitos configurados.';
    }
    // Los errores del proveedor se muestran con mensajes claros en español.
    return fallback;
  }

  private removeStoredPasswords() {
    for (const key of [this.currentUserKey, this.usersKey]) {
      try {
        const stored = JSON.parse(localStorage.getItem(key) || (key === this.usersKey ? '[]' : 'null'));
        if (Array.isArray(stored)) {
          localStorage.setItem(key, JSON.stringify(stored.map(({ password: _password, ...user }) => user)));
        } else if (stored && typeof stored === 'object' && 'password' in stored) {
          const { password: _password, ...user } = stored;
          localStorage.setItem(key, JSON.stringify(user));
        }
      } catch { /* Ignore malformed legacy browser data. */ }
    }
  }

  getCurrentUser(): AuthUser | null {
    const raw = localStorage.getItem(this.currentUserKey);
    if (!raw) {
      return null;
    }

    try {
      return this.normalizeUser(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  getCurrentUserRole(): UserRole | null {
    return this.getCurrentUser()?.role ?? null;
  }

  isAdmin(): boolean {
    return this.getCurrentUserRole() === 'admin';
  }

  isSeller(): boolean {
    const role = this.getCurrentUserRole();
    return role === 'support' || role === 'admin';
  }

  canAccessPanel(): boolean {
    const role = this.getCurrentUserRole();
    return role === 'admin' || role === 'support';
  }

  async getUsers(): Promise<PublicUser[]> {
    try {
      const result = await firstValueFrom(
        this.http.get<{ success: boolean; users?: PublicUser[]; message?: string }>(this.usersApiBase, {
          headers: this.authHeaders()
        })
      );

      if (!result.success || !result.users) {
        return this.getUsersWithPasswordLocal().map(({ token, ...safe }) => safe);
      }

      for (const user of result.users) {
        this.upsertLocalUser({
          ...user,
          token: this.getCurrentUser()?.id === user.id ? this.getCurrentUser()?.token : undefined
        });
      }

      return result.users;
    } catch {
      return this.getUsersWithPasswordLocal().map(({ token, ...safe }) => safe);
    }
  }

  async setUserRole(userId: string, role: UserRole, adminPassword?: string) {
    if (!this.validateAdminPassword(adminPassword)) {
      return { success: false, message: 'Debes confirmar tu contrasena de admin' };
    }

    try {
      const result = await firstValueFrom(
        this.http.patch<{ success: boolean; message?: string }>(
          `${this.usersApiBase}/${userId}/role`,
          { role, adminPassword },
          { headers: this.authHeaders() }
        )
      );

      if (!result.success) {
        return { success: false, message: result.message || 'No se pudo actualizar rol' };
      }

      const users = this.getUsersWithPasswordLocal();
      const index = users.findIndex((u) => u.id === userId);
      if (index >= 0) {
        users[index].role = role;
        this.saveUsersLocal(users);
        this.syncCurrentUser(users[index]);
      }

      return { success: true };
    } catch (error: any) {
      return { success: false, message: error?.error?.message || 'No se pudo actualizar rol' };
    }
  }

  async setUserBlocked(userId: string, blocked: boolean, adminPassword?: string) {
    if (!this.validateAdminPassword(adminPassword)) {
      return { success: false, message: 'Debes confirmar tu contrasena de admin' };
    }

    try {
      const result = await firstValueFrom(
        this.http.patch<{ success: boolean; message?: string }>(
          `${this.usersApiBase}/${userId}/blocked`,
          { blocked, adminPassword },
          { headers: this.authHeaders() }
        )
      );

      if (!result.success) {
        return { success: false, message: result.message || 'No se pudo actualizar estado' };
      }

      const users = this.getUsersWithPasswordLocal();
      const index = users.findIndex((u) => u.id === userId);
      if (index >= 0) {
        users[index].isActive = !blocked;
        this.saveUsersLocal(users);
        this.syncCurrentUser(users[index]);
      }

      const current = this.getCurrentUser();
      if (current && current.id === userId && blocked) {
        await this.logout();
      }

      return { success: true };
    } catch (error: any) {
      return { success: false, message: error?.error?.message || 'No se pudo actualizar estado' };
    }
  }

  async adminUpdateUserCredentials(
    userId: string,
    changes: { name?: string; newPassword?: string },
    adminPassword?: string
  ) {
    if (!this.validateAdminPassword(adminPassword)) {
      return { success: false, message: 'Debes confirmar la contraseña de administrador.' };
    }

    try {
      const result = await firstValueFrom(
        this.http.patch<{ success: boolean; message?: string }>(
          `${this.usersApiBase}/${userId}/credentials`,
          { ...changes, adminPassword },
          { headers: this.authHeaders() }
        )
      );

      if (!result.success) {
        return { success: false, message: result.message || 'No se pudieron actualizar los datos del usuario.' };
      }

      const users = this.getUsersWithPasswordLocal();
      const index = users.findIndex((user) => user.id === userId);
      if (index >= 0 && changes.name?.trim()) {
        users[index].name = changes.name.trim();
        this.saveUsersLocal(users);
        this.syncCurrentUser(users[index]);
      }
      return { success: true };
    } catch (error: any) {
      return {
        success: false,
        message: this.authErrorMessage(error, 'No se pudieron actualizar los datos del usuario.')
      };
    }
  }

  async refreshCurrentUserFromProfile() {
    const current = this.getCurrentUser();
    if (!current?.token) {
      return;
    }

    try {
      const result = await firstValueFrom(
        this.http.get<{ success: boolean; user?: PublicUser }>(`${this.apiBase}/me`, {
          headers: this.authHeaders()
        })
      );

      if (!result.success || !result.user) {
        return;
      }

      const updated: AuthUser = {
        ...current,
        ...result.user
      };

      this.upsertLocalUser(updated);
      localStorage.setItem(this.currentUserKey, JSON.stringify(updated));
    } catch (error: any) {
      if (error?.status === 401 || error?.status === 403) {
        localStorage.removeItem(this.currentUserKey);
      }
    }
  }

  private authHeaders() {
    const token = this.getCurrentUser()?.token;
    if (!token) {
      return new HttpHeaders({ 'Content-Type': 'application/json' });
    }

    return new HttpHeaders({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    });
  }

  private getUsersWithPasswordLocal(): AuthUser[] {
    const users = JSON.parse(localStorage.getItem(this.usersKey) || '[]') as any[];
    const normalized = users.map((u) => {
      const { password: _discardedPassword, ...safeUser } = u || {};
      return this.normalizeUser(safeUser);
    });
    this.saveUsersLocal(normalized);
    return normalized;
  }

  private saveUsersLocal(users: AuthUser[]) {
    localStorage.setItem(this.usersKey, JSON.stringify(users));
  }

  private upsertLocalUser(user: AuthUser) {
    const users = this.getUsersWithPasswordLocal();
    const index = users.findIndex((u) => u.id === user.id || u.email === user.email);

    if (index >= 0) {
      users[index] = user;
    } else {
      users.push(user);
    }

    this.saveUsersLocal(users);
  }

  private normalizeUser(user: any): AuthUser {
    return {
      id: user?.id ?? '',
      name: user?.name ?? '',
      email: user?.email ?? '',
      role: this.normalizeRole(user?.role),
      isActive: user?.isActive !== false,
      token: user?.token
    };
  }

  private normalizeRole(role: any): UserRole {
    const normalized = String(role ?? '').trim().toLowerCase();
    if (normalized === 'admin') return 'admin';
    if (normalized === 'support' || normalized === 'seller' || normalized === 'ventas') return 'support';
    return 'user';
  }

  private syncCurrentUser(updatedUser: AuthUser) {
    const current = this.getCurrentUser();
    if (current && current.id === updatedUser.id) {
      localStorage.setItem(this.currentUserKey, JSON.stringify({ ...updatedUser, token: current.token }));
    }
  }

  private validateAdminPassword(adminPassword?: string) {
    const current = this.getCurrentUser();
    if (!current || current.role !== 'admin') {
      return true;
    }

    // The API validates the password with Supabase; never cache passwords in the browser.
    return !!adminPassword;
  }

  confirmAdminPassword(adminPassword?: string) {
    return this.validateAdminPassword(adminPassword);
  }
}
