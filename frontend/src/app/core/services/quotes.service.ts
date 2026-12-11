import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_BASE_URL, buildApiUrl } from '../config/api.config';
import type {
  ApiResponse,
  PaginatedResponse,
  PresignedPdfResponse,
  Quote,
  QuotePayload,
  QuoteStatus,
  UpdateQuoteStatusPayload,
  WorkOrder,
} from '../models';

export interface QuoteListQuery {
  status?: QuoteStatus | '';
  client_id?: number;
  search?: string;
  page?: number;
  per_page?: number;
}

@Injectable({ providedIn: 'root' })
export class QuotesService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = inject(API_BASE_URL);

  list(query: QuoteListQuery = {}): Observable<PaginatedResponse<Quote>> {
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

    return this.http.get<PaginatedResponse<Quote>>(buildApiUrl(this.apiBaseUrl, '/quotes'), {
      params,
    });
  }

  get(id: number): Observable<Quote> {
    return this.http
      .get<ApiResponse<Quote>>(buildApiUrl(this.apiBaseUrl, `/quotes/${id}`))
      .pipe(map((res) => res.data));
  }

  create(payload: QuotePayload): Observable<Quote> {
    return this.http
      .post<ApiResponse<Quote>>(buildApiUrl(this.apiBaseUrl, '/quotes'), payload)
      .pipe(map((res) => res.data));
  }

  update(id: number, payload: QuotePayload): Observable<Quote> {
    return this.http
      .put<ApiResponse<Quote>>(buildApiUrl(this.apiBaseUrl, `/quotes/${id}`), payload)
      .pipe(map((res) => res.data));
  }

  remove(id: number): Observable<void> {
    return this.http
      .delete(buildApiUrl(this.apiBaseUrl, `/quotes/${id}`))
      .pipe(map(() => undefined));
  }

  changeStatus(id: number, payload: UpdateQuoteStatusPayload): Observable<Quote> {
    return this.http
      .patch<ApiResponse<Quote>>(buildApiUrl(this.apiBaseUrl, `/quotes/${id}/status`), payload)
      .pipe(map((res) => res.data));
  }

  generatePdf(id: number): Observable<PresignedPdfResponse> {
    return this.http.post<PresignedPdfResponse>(
      buildApiUrl(this.apiBaseUrl, `/quotes/${id}/pdf`),
      {},
    );
  }

  getPdf(id: number): Observable<PresignedPdfResponse> {
    return this.http.get<PresignedPdfResponse>(buildApiUrl(this.apiBaseUrl, `/quotes/${id}/pdf`));
  }

  convertToWorkOrder(id: number): Observable<WorkOrder> {
    return this.http
      .post<ApiResponse<WorkOrder>>(
        buildApiUrl(this.apiBaseUrl, `/quotes/${id}/convert-to-work-order`),
        {},
      )
      .pipe(map((res) => res.data));
  }
}
