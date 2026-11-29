import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { LoadingScreen } from '../../../shared/components/loading-screen/loading-screen';

@Component({
  standalone: true,
  selector: 'app-register',
  imports: [CommonModule, FormsModule, RouterLink, LoadingScreen],
  templateUrl: './register.html',
  styleUrl: './register.scss'
})
export class Register {
  firstName = '';
  lastName = '';
  email = '';
  password = '';
  confirmPassword = '';
  phone = '';
  docType = '';
  docNumber = '';
  department = '';
  city = '';
  neighborhood = '';
  address = '';
  errorMessage = '';
  successMessage = '';
  loading = false;

  constructor(
    private authService: AuthService,
    private router: Router
  ) {}

  async onSubmit() {
    this.errorMessage = '';
    this.successMessage = '';
    this.loading = true;
    try {
      const fullName = `${this.firstName} ${this.lastName}`.trim();
      if (!fullName) {
        this.errorMessage = 'Ingresa tus nombres y apellidos';
        return;
      }

      if (this.password !== this.confirmPassword) {
        this.errorMessage = 'Las contraseñas no coinciden.';
        return;
      }

      const result = await Promise.race([
        this.authService.register({
          name: fullName,
          email: this.email,
          password: this.password
        }),
        new Promise<{ success: false; message: string }>((resolve) =>
          setTimeout(() => resolve({
            success: false,
            message: 'Tiempo de espera agotado. Revisa internet o la configuración de Supabase.'
          }), 15000)
        )
      ]);

      if (result.success) {
        const requiresConfirmation = result.message?.toLowerCase().includes('revisa tu correo');
        this.successMessage = requiresConfirmation
          ? '¡Felicidades! Tu cuenta se creó correctamente. Revisa tu correo para confirmar el registro.'
          : '¡Felicidades! Ya formas parte de la familia Techno Red.';
        setTimeout(() => {
          try {
            sessionStorage.setItem('registrationSuccess', 'true');
          } catch {}
          this.successMessage = '';
          void this.router.navigate(['/login']);
        }, 3000);
        return;
      }

      this.errorMessage = result.message ?? 'Error al registrar usuario';
    } catch {
      this.errorMessage = 'Ocurrió un error inesperado al registrar el usuario.';
    } finally {
      this.loading = false;
    }
  }

}
