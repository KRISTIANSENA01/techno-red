import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { CommonModule } from '@angular/common';
import { AuthService } from '../../../core/services/auth.service';
import { CartService } from '../../../core/services/cart.service';
import { LoadingScreen } from '../../../shared/components/loading-screen/loading-screen';

@Component({
  standalone: true,
  selector: 'app-login',
  imports: [CommonModule, FormsModule, RouterLink, LoadingScreen],
  templateUrl: './login.html',
  styleUrl: './login.scss'
})
export class Login {

  email = '';
  password = '';
  errorMessage = '';
  successMessage = '';
  loading = false;
  showPassword = false;

  constructor(
    private authService: AuthService,
    private cartService: CartService,
    private router: Router
  ) {
    try {
      if (sessionStorage.getItem('registrationSuccess') === 'true') {
        this.successMessage = '¡Usuario registrado con éxito! Ahora puedes iniciar sesión.';
        sessionStorage.removeItem('registrationSuccess');
      }
    } catch {}
  }

  async onSubmit() {
    this.errorMessage = '';
    this.successMessage = '';

    if (!this.email.trim() || !this.password) {
      this.errorMessage = 'Ingresa tu correo y contraseña para iniciar sesión.';
      this.loading = false;
      return;
    }

    if (this.loading) return;
    this.loading = true;

    try {
      const result = await this.authService.login(this.email, this.password);

      if (result.success) {
        try {
          this.cartService.setActiveUser(this.authService.getCurrentUser()?.id ?? null);
        } catch {
          // Un error del carrito no debe impedir abrir la sesión.
        }
        const destination = this.authService.canAccessPanel() ? ['/panel'] : ['/'];
        this.loading = false;
        void this.router.navigate(destination).then((navigated) => {
          if (!navigated) {
            this.errorMessage = 'La sesión inició, pero no se pudo abrir la página. Intenta de nuevo.';
          }
        }).catch(() => {
          this.errorMessage = 'La sesión inició, pero no se pudo abrir la página. Intenta de nuevo.';
        });
        return;
      }

      this.errorMessage = result.message ?? 'Credenciales incorrectas';
    } catch {
      this.errorMessage = 'No se pudo completar el inicio de sesión. Verifica tu conexión e inténtalo de nuevo.';
    } finally {
      this.loading = false;
    }
  }

  togglePassword(event?: Event) {
    event?.preventDefault();
    event?.stopPropagation();
    this.showPassword = !this.showPassword;
  }
}
