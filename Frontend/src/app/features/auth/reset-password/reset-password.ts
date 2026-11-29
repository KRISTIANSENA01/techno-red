import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';

@Component({
  standalone: true,
  selector: 'app-reset-password',
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './reset-password.html'
})
export class ResetPassword {
  password = '';
  confirmPassword = '';
  loading = false;
  message = '';
  error = '';

  constructor(private supabase: SupabaseService, private router: Router) {}

  async onSubmit() {
    this.message = '';
    this.error = '';
    if (this.password.length < 8) {
      this.error = 'La contraseña debe tener al menos 8 caracteres.';
      return;
    }
    if (this.password !== this.confirmPassword) {
      this.error = 'Las contraseñas no coinciden.';
      return;
    }

    this.loading = true;
    try {
      const { data: { session } } = await this.supabase.client.auth.getSession();
      if (!session) {
        this.error = 'El enlace no es válido o ya venció. Solicita uno nuevo.';
        return;
      }
      const { error } = await this.supabase.client.auth.updateUser({ password: this.password });
      if (error) {
        const detail = `${error.code || ''} ${error.message || ''}`.toLowerCase();
        this.error = detail.includes('weak_password') || detail.includes('password')
          ? 'La contraseña no cumple los requisitos configurados. Usa al menos 8 caracteres.'
          : 'No se pudo actualizar la contraseña. Inténtalo de nuevo.';
        return;
      }
      await this.supabase.client.auth.signOut();
      this.message = 'Contraseña actualizada. Inicia sesión con tu nueva contraseña.';
      setTimeout(() => void this.router.navigate(['/login']), 1800);
    } catch {
      this.error = 'No se pudo actualizar la contraseña. Solicita un nuevo enlace.';
    } finally {
      this.loading = false;
    }
  }
}
