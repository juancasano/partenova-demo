import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL, buildApiUrl } from '../config/api.config';
import type { HealthStatus } from '../models';

@Injectable({ providedIn: 'root' })
export class HealthService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = inject(API_BASE_URL);

  checkHealth(): Observable<HealthStatus> {
    return this.http.get<HealthStatus>(buildApiUrl(this.apiBaseUrl, '/health'));
  }
}
