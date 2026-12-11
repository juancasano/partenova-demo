import { Injectable } from '@angular/core';

interface PendingPdfEmail {
  id: string;
  recipient: string;
  sendAnother: boolean;
  uncertain: boolean;
}

@Injectable({ providedIn: 'root' })
export class PendingPdfEmails {
  readonly requests = new Map<string, PendingPdfEmail>();
}
