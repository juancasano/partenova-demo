import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_BASE_URL, buildApiUrl } from '../config/api.config';
import type { ApiResponse, BusinessProfile, UpdateBusinessProfileRequest } from '../models';

@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = inject(API_BASE_URL);

  getProfile(): Observable<BusinessProfile> {
    return this.http
      .get<ApiResponse<BusinessProfile>>(buildApiUrl(this.apiBaseUrl, '/profile'))
      .pipe(map((res) => res.data));
  }

  updateProfile(payload: UpdateBusinessProfileRequest): Observable<BusinessProfile> {
    return this.http
      .put<ApiResponse<BusinessProfile>>(buildApiUrl(this.apiBaseUrl, '/profile'), payload)
      .pipe(map((res) => res.data));
  }

  uploadLogo(file: File): Observable<BusinessProfile> {
    const formData = new FormData();
    formData.append('logo', file);

    return this.http
      .post<ApiResponse<BusinessProfile>>(buildApiUrl(this.apiBaseUrl, '/profile/logo'), formData)
      .pipe(map((res) => res.data));
  }

  deleteLogo(): Observable<BusinessProfile> {
    return this.http
      .delete<ApiResponse<BusinessProfile>>(buildApiUrl(this.apiBaseUrl, '/profile/logo'))
      .pipe(map((res) => res.data));
  }
}
