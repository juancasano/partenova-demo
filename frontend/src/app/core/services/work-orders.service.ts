import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_BASE_URL, buildApiUrl } from '../config/api.config';
import type {
  ApiResponse,
  PaginatedResponse,
  PhotoPhase,
  PresignedPdfResponse,
  WorkOrder,
  WorkOrderPayload,
  WorkOrderPhoto,
  WorkOrderStatus,
} from '../models';

export interface WorkOrderListQuery {
  status?: WorkOrderStatus | '';
  client_id?: number;
  search?: string;
  page?: number;
  per_page?: number;
}

@Injectable({ providedIn: 'root' })
export class WorkOrdersService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = inject(API_BASE_URL);

  list(query: WorkOrderListQuery = {}): Observable<PaginatedResponse<WorkOrder>> {
    let params = new HttpParams();
    if (query.status) {
      params = params.set('status', query.status);
    }
    if (query.client_id) {
      params = params.set('client_id', String(query.client_id));
    }
    if (query.search?.trim()) {
      params = params.set('search', query.search.trim());
    }
    if (query.page) {
      params = params.set('page', String(query.page));
    }
    if (query.per_page) {
      params = params.set('per_page', String(query.per_page));
    }

    return this.http.get<PaginatedResponse<WorkOrder>>(
      buildApiUrl(this.apiBaseUrl, '/work-orders'),
      { params },
    );
  }

  get(id: number): Observable<WorkOrder> {
    return this.http
      .get<ApiResponse<WorkOrder>>(buildApiUrl(this.apiBaseUrl, `/work-orders/${id}`))
      .pipe(map((res) => res.data));
  }

  create(payload: WorkOrderPayload): Observable<WorkOrder> {
    return this.http
      .post<ApiResponse<WorkOrder>>(buildApiUrl(this.apiBaseUrl, '/work-orders'), payload)
      .pipe(map((res) => res.data));
  }

  update(id: number, payload: WorkOrderPayload): Observable<WorkOrder> {
    return this.http
      .put<ApiResponse<WorkOrder>>(buildApiUrl(this.apiBaseUrl, `/work-orders/${id}`), payload)
      .pipe(map((res) => res.data));
  }

  remove(id: number): Observable<void> {
    return this.http
      .delete(buildApiUrl(this.apiBaseUrl, `/work-orders/${id}`))
      .pipe(map(() => undefined));
  }

  uploadPhoto(
    id: number,
    file: File,
    phase: PhotoPhase,
    caption?: string | null,
  ): Observable<WorkOrderPhoto> {
    const formData = new FormData();
    formData.append('photo', file);
    formData.append('phase', phase);
    if (caption?.trim()) {
      formData.append('caption', caption.trim());
    }

    return this.http
      .post<ApiResponse<WorkOrderPhoto>>(
        buildApiUrl(this.apiBaseUrl, `/work-orders/${id}/photos`),
        formData,
      )
      .pipe(map((res) => res.data));
  }

  deletePhoto(id: number, photoId: number): Observable<void> {
    return this.http
      .delete(buildApiUrl(this.apiBaseUrl, `/work-orders/${id}/photos/${photoId}`))
      .pipe(map(() => undefined));
  }

  sign(
    id: number,
    signedByName: string,
    signatureBlob: Blob,
    revision: string,
  ): Observable<WorkOrder> {
    const formData = new FormData();
    formData.append('signed_by_name', signedByName.trim());
    formData.append('signing_revision', revision);
    formData.append('signature', signatureBlob, 'firma.png');

    return this.http
      .post<ApiResponse<WorkOrder>>(
        buildApiUrl(this.apiBaseUrl, `/work-orders/${id}/sign`),
        formData,
      )
      .pipe(map((res) => res.data));
  }

  generatePdf(id: number): Observable<PresignedPdfResponse> {
    return this.http.post<PresignedPdfResponse>(
      buildApiUrl(this.apiBaseUrl, `/work-orders/${id}/pdf`),
      {},
    );
  }

  getPdf(id: number): Observable<PresignedPdfResponse> {
    return this.http.get<PresignedPdfResponse>(
      buildApiUrl(this.apiBaseUrl, `/work-orders/${id}/pdf`),
    );
  }
}
