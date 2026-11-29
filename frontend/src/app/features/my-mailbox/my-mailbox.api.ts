import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, of } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface MailboxClientSettings {
  webmailUrl: string | null;
  imapHost: string | null;
  imapPort: number;
  smtpHost: string | null;
  smtpPort: number;
}

/** status: ACTIVE | DISABLED | MISSING | UNKNOWN */
export interface MailboxView {
  available: boolean;
  address: string | null;
  status: string | null;
  quotaBytes: number | null;
  usedBytes: number | null;
  mustSetPassword: boolean | null;
  settings: MailboxClientSettings | null;
}

export interface ChangeMailboxPassword {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

const NONE: MailboxView = {
  available: false, address: null, status: null, quotaBytes: null,
  usedBytes: null, mustSetPassword: null, settings: null,
};

@Injectable({ providedIn: 'root' })
export class MyMailboxApi {
  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/access/me/mailbox`;

  /** Fresh read (page). */
  get(): Observable<MailboxView> {
    return this.http.get<MailboxView>(this.base);
  }

  /**
   * Error-tolerant read for the shell and home page: a failure simply hides the
   * mailbox entry points. Deliberately not cached, so a new sign-in never shows
   * the previous user's mailbox.
   */
  summary(): Observable<MailboxView> {
    return this.http.get<MailboxView>(this.base).pipe(catchError(() => of(NONE)));
  }

  changePassword(body: ChangeMailboxPassword): Observable<void> {
    return this.http.post<void>(`${this.base}/password`, body);
  }
}
