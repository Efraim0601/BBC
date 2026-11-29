import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CardComponent, EmptyComponent, PageHeaderComponent, StatusPillComponent } from '../../core/ui';
import { I18nService } from '../../core/i18n.service';
import { MailboxView, MyMailboxApi } from './my-mailbox.api';

const MIN_LENGTH = 10;

/**
 * « Ma messagerie » — the signed-in employee sees their professional address,
 * opens the webmail, reads the Outlook/phone settings and chooses their mailbox
 * password. BBC never shows nor stores that password.
 */
@Component({
  selector: 'bbc-my-mailbox',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, CardComponent, EmptyComponent, PageHeaderComponent, StatusPillComponent],
  template: `
    <div class="fade-in max-w-4xl">
      <bbc-page-header [title]="fr() ? 'Ma messagerie' : 'My mailbox'"
        [subtitle]="fr() ? 'Votre adresse e-mail professionnelle BBC' : 'Your professional BBC e-mail address'" />

      @if (loading()) {
        <bbc-card><div class="text-sm text-mute py-6 text-center">{{ fr() ? 'Chargement…' : 'Loading…' }}</div></bbc-card>
      } @else if (loadError()) {
        <bbc-card><div class="text-sm text-rose-700 py-4">{{ loadError() }}</div></bbc-card>
      } @else if (!view()?.available) {
        <bbc-card>
          <bbc-empty icon="mail" [label]="fr()
            ? 'Aucune boîte de messagerie professionnelle n’est associée à votre compte. Rapprochez-vous de l’administration.'
            : 'No professional mailbox is linked to your account. Please contact the administration.'" />
        </bbc-card>
      } @else {
        @let v = view()!;

        @if (needsPassword()) {
          <div class="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <strong>{{ fr() ? 'Activez votre messagerie :' : 'Activate your mailbox:' }}</strong>
            {{ fr()
              ? 'choisissez ci-dessous votre mot de passe de messagerie, puis connectez-vous au webmail ou à Outlook.'
              : 'choose your mailbox password below, then sign in to the webmail or Outlook.' }}
          </div>
        }

        <!-- Adresse -->
        <bbc-card className="mb-4">
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div class="min-w-0">
              <div class="text-[11px] uppercase tracking-[0.18em] text-mute font-bold mb-1">{{ fr() ? 'Votre adresse' : 'Your address' }}</div>
              <div class="font-display text-xl sm:text-2xl font-bold text-ink break-all">{{ v.address }}</div>
              <div class="mt-2 flex items-center gap-2 flex-wrap">
                <bbc-status-pill [status]="statusTone()" [label]="statusLabel()" />
                @if (usage(); as u) {
                  <span class="text-xs text-mute">{{ u.used }} / {{ u.total }}</span>
                }
              </div>
            </div>
            <div class="flex gap-2 flex-wrap">
              <button type="button" class="btn-secondary" (click)="copy(v.address!)">
                {{ copied() ? (fr() ? 'Copiée ✓' : 'Copied ✓') : (fr() ? 'Copier l’adresse' : 'Copy address') }}
              </button>
              @if (v.settings?.webmailUrl) {
                <a class="btn-primary" [href]="v.settings!.webmailUrl" target="_blank" rel="noopener">
                  {{ fr() ? 'Ouvrir le webmail' : 'Open webmail' }}
                </a>
              }
            </div>
          </div>
          @if (usage(); as u) {
            <div class="mt-4 h-2 rounded-full bg-slate-100 overflow-hidden" role="progressbar"
              [attr.aria-valuenow]="u.percent" aria-valuemin="0" aria-valuemax="100">
              <div class="h-full rounded-full" [class]="u.percent >= 90 ? 'bg-rose-500' : 'bg-brand-600'" [style.width.%]="u.percent"></div>
            </div>
          }
        </bbc-card>

        <!-- Mot de passe -->
        <bbc-card className="mb-4" [title]="fr() ? 'Mot de passe de messagerie' : 'Mailbox password'"
          [subtitle]="fr()
            ? 'Il sert au webmail, à Outlook et au téléphone. Il est distinct de votre mot de passe BBC.'
            : 'Used for webmail, Outlook and your phone. It is separate from your BBC password.'">
          <form class="grid gap-3 sm:grid-cols-2" (ngSubmit)="submit()" autocomplete="off">
            <label class="sm:col-span-2">
              <span class="label">{{ fr() ? 'Votre mot de passe BBC actuel (vérification)' : 'Your current BBC password (verification)' }}</span>
              <input class="field mt-1" type="password" name="currentPassword" autocomplete="current-password"
                [(ngModel)]="currentPassword" required />
            </label>
            <label>
              <span class="label">{{ fr() ? 'Nouveau mot de passe de messagerie' : 'New mailbox password' }}</span>
              <input class="field mt-1" type="password" name="newPassword" autocomplete="new-password"
                [(ngModel)]="newPassword" required [attr.minlength]="minLength" />
            </label>
            <label>
              <span class="label">{{ fr() ? 'Confirmer le mot de passe' : 'Confirm password' }}</span>
              <input class="field mt-1" type="password" name="confirmPassword" autocomplete="new-password"
                [(ngModel)]="confirmPassword" required />
            </label>
            <p class="sm:col-span-2 text-xs text-mute">
              {{ fr()
                ? 'Au moins ' + minLength + ' caractères, avec au moins une lettre et un chiffre, sans espace ni votre adresse.'
                : 'At least ' + minLength + ' characters, with at least one letter and one digit, no spaces and not your address.' }}
            </p>
            @if (formError()) {
              <p class="sm:col-span-2 field-error text-sm text-rose-700" role="alert">{{ formError() }}</p>
            }
            @if (success()) {
              <p class="sm:col-span-2 text-sm text-emerald-700" role="status">
                {{ fr()
                  ? 'Mot de passe enregistré. Utilisez-le dès maintenant pour vous connecter au webmail ou à Outlook.'
                  : 'Password saved. Use it now to sign in to the webmail or Outlook.' }}
              </p>
            }
            <div class="sm:col-span-2">
              <button type="submit" class="btn-primary" [disabled]="saving()">
                {{ saving() ? (fr() ? 'Enregistrement…' : 'Saving…') : (fr() ? 'Enregistrer le mot de passe' : 'Save password') }}
              </button>
            </div>
          </form>
        </bbc-card>

        <!-- Réglages Outlook / téléphone -->
        @if (v.settings?.imapHost) {
          <bbc-card [title]="fr() ? 'Outlook, Thunderbird ou téléphone' : 'Outlook, Thunderbird or phone'"
            [subtitle]="fr()
              ? 'Ajoutez un compte avec votre adresse et votre mot de passe de messagerie : la configuration est automatique. Sinon, utilisez ces réglages.'
              : 'Add an account with your address and mailbox password: setup is automatic. Otherwise, use these settings.'">
            <div class="overflow-x-auto">
              <table class="w-full text-sm">
                <tbody class="divide-y divide-slate-100">
                  <tr><td class="py-2 pr-4 text-mute">{{ fr() ? 'Identifiant' : 'Username' }}</td><td class="py-2 font-semibold break-all">{{ v.address }}</td></tr>
                  <tr><td class="py-2 pr-4 text-mute">{{ fr() ? 'Réception (IMAP)' : 'Incoming (IMAP)' }}</td><td class="py-2 font-semibold">{{ v.settings!.imapHost }} · port {{ v.settings!.imapPort }} · SSL/TLS</td></tr>
                  <tr><td class="py-2 pr-4 text-mute">{{ fr() ? 'Envoi (SMTP)' : 'Outgoing (SMTP)' }}</td><td class="py-2 font-semibold">{{ v.settings!.smtpHost }} · port {{ v.settings!.smtpPort }} · STARTTLS</td></tr>
                  <tr><td class="py-2 pr-4 text-mute">{{ fr() ? 'Authentification' : 'Authentication' }}</td><td class="py-2 font-semibold">{{ fr() ? 'Mot de passe normal' : 'Normal password' }}</td></tr>
                </tbody>
              </table>
            </div>
          </bbc-card>
        }
      }
    </div>
  `,
})
export class MyMailboxComponent {
  private api = inject(MyMailboxApi);
  private i18n = inject(I18nService);

  protected fr = () => this.i18n.lang() === 'fr';
  protected readonly minLength = MIN_LENGTH;

  protected view = signal<MailboxView | null>(null);
  protected loading = signal(true);
  protected loadError = signal<string | null>(null);
  protected saving = signal(false);
  protected formError = signal<string | null>(null);
  protected success = signal(false);
  protected copied = signal(false);
  private passwordJustSet = signal(false);

  protected currentPassword = '';
  protected newPassword = '';
  protected confirmPassword = '';

  protected needsPassword = computed(() => !!this.view()?.mustSetPassword && !this.passwordJustSet());

  protected statusTone = computed(() => {
    switch (this.view()?.status) {
      case 'ACTIVE': return 'ok';
      case 'DISABLED':
      case 'MISSING': return 'absent';
      default: return 'unknown';
    }
  });

  protected statusLabel = computed(() => {
    const fr = this.fr();
    switch (this.view()?.status) {
      case 'ACTIVE': return fr ? 'Active' : 'Active';
      case 'DISABLED': return fr ? 'Désactivée' : 'Disabled';
      case 'MISSING': return fr ? 'Boîte introuvable' : 'Mailbox not found';
      default: return fr ? 'État indisponible' : 'Status unavailable';
    }
  });

  protected usage = computed(() => {
    const v = this.view();
    if (!v || v.quotaBytes == null || v.usedBytes == null || v.quotaBytes <= 0) return null;
    const percent = Math.min(100, Math.round((v.usedBytes / v.quotaBytes) * 100));
    return { used: formatBytes(v.usedBytes), total: formatBytes(v.quotaBytes), percent };
  });

  constructor() {
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.api.get().subscribe({
      next: (v) => { this.view.set(v); this.loading.set(false); },
      error: (err) => {
        this.loading.set(false);
        this.loadError.set(err?.error?.message ?? (this.fr()
          ? 'Impossible de charger votre messagerie pour le moment.'
          : 'Your mailbox could not be loaded right now.'));
      },
    });
  }

  protected submit(): void {
    this.formError.set(null);
    this.success.set(false);
    const local = (this.view()?.address ?? '').split('@')[0].toLowerCase();
    const p = this.newPassword;
    let problem: string | null = null;
    if (!this.currentPassword) problem = this.fr() ? 'Saisissez votre mot de passe BBC actuel.' : 'Enter your current BBC password.';
    else if (p.length < MIN_LENGTH) problem = this.fr() ? `Le mot de passe doit contenir au moins ${MIN_LENGTH} caractères.` : `The password must be at least ${MIN_LENGTH} characters long.`;
    else if (p !== this.confirmPassword) problem = this.fr() ? 'Les deux mots de passe ne correspondent pas.' : 'The two passwords do not match.';
    else if (!/[A-Za-zÀ-ÿ]/.test(p) || !/\d/.test(p)) problem = this.fr() ? 'Le mot de passe doit contenir au moins une lettre et un chiffre.' : 'The password must contain at least one letter and one digit.';
    else if (/\s/.test(p)) problem = this.fr() ? 'Le mot de passe ne doit pas contenir d’espace.' : 'The password must not contain spaces.';
    else if (local && p.toLowerCase().includes(local)) problem = this.fr() ? 'Le mot de passe ne doit pas contenir votre adresse.' : 'The password must not contain your address.';
    if (problem) { this.formError.set(problem); return; }

    this.saving.set(true);
    this.api.changePassword({
      currentPassword: this.currentPassword,
      newPassword: this.newPassword,
      confirmPassword: this.confirmPassword,
    }).subscribe({
      next: () => {
        this.saving.set(false);
        this.success.set(true);
        this.passwordJustSet.set(true);
        this.currentPassword = this.newPassword = this.confirmPassword = '';
      },
      error: (err) => {
        this.saving.set(false);
        this.formError.set(err?.error?.message ?? (this.fr()
          ? 'Le mot de passe n’a pas pu être enregistré. Réessayez plus tard.'
          : 'The password could not be saved. Please try again later.'));
      },
    });
  }

  protected copy(address: string): void {
    navigator.clipboard?.writeText(address).then(() => {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    }).catch(() => {});
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1).replace('.', ',')} Go`;
}
