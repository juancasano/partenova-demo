import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { EMPTY, expand, map, Observable, reduce } from 'rxjs';
import { API_BASE_URL, buildApiUrl } from '../config/api.config';
import type { ApiResponse, Client, ClientPayload, PaginatedResponse } from '../models';

export interface ClientListQuery {
  search?: string;
  page?: number;
  per_page?: number;
}

@Injectable({ providedIn: 'root' })
export class ClientsService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = inject(API_BASE_URL);

  list(query: ClientListQuery = {}): Observable<PaginatedResponse<Client>> {
    let params = new HttpParams();
    if (query.search?.trim()) {
      params = params.set('search', query.search.trim());
    }
    if (query.page) {
      params = params.set('page', String(query.page));
    }
    if (query.per_page) {
      params = params.set('per_page', String(query.per_page));
    }

    return this.http.get<PaginatedResponse<Client>>(buildApiUrl(this.apiBaseUrl, '/clients'), {
      params,
    });
  }

  listForSelector(): Observable<Client[]> {
    const pageSize = 50;
    return this.list({ per_page: pageSize }).pipe(
      expand(({ meta }) =>
        meta.current_page < meta.last_page
          ? this.list({ page: meta.current_page + 1, per_page: pageSize })
          : EMPTY,
      ),
      reduce((clients, page) => clients.concat(page.data), [] as Client[]),
    );
  }

  get(id: number): Observable<Client> {
    return this.http
      .get<ApiResponse<Client>>(buildApiUrl(this.apiBaseUrl, `/clients/${id}`))
      .pipe(map((res) => res.data));
  }

  create(payload: ClientPayload): Observable<Client> {
    return this.http
      .post<ApiResponse<Client>>(buildApiUrl(this.apiBaseUrl, '/clients'), payload)
      .pipe(map((res) => res.data));
  }

  update(id: number, payload: ClientPayload): Observable<Client> {
    return this.http
      .put<ApiResponse<Client>>(buildApiUrl(this.apiBaseUrl, `/clients/${id}`), payload)
      .pipe(map((res) => res.data));
  }

  remove(id: number): Observable<void> {
    return this.http
      .delete(buildApiUrl(this.apiBaseUrl, `/clients/${id}`))
      .pipe(map(() => undefined));
  }
}
