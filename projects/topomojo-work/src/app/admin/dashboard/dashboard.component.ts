// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { Component, OnInit } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { faMailBulk, faPaperPlane, faInfoCircle, faSortUp, faSortDown } from '@fortawesome/free-solid-svg-icons';
import { BehaviorSubject, interval, merge, Observable, of } from 'rxjs';
import { catchError, debounceTime, map, switchMap } from 'rxjs/operators';
import { AdminService, HypervisorCapacity } from '../../api/admin.service';
import { CachedConnection, JanitorReport } from '../../api/gen/models';

// The async pipe yields null before the first emission, so null means loading.
export type CapacityView = { data: HypervisorCapacity } | { error: string };

@Component({
    selector: 'app-dashboard',
    templateUrl: './dashboard.component.html',
    styleUrls: ['./dashboard.component.scss'],
    standalone: false
})
export class DashboardComponent implements OnInit {
  refresh$ = new BehaviorSubject<boolean>(true);
  connections!: Observable<CachedConnection[]>;
  capacityRefresh$ = new BehaviorSubject<boolean>(true);
  capacity!: Observable<CapacityView>;
  importResult!: Observable<string[]>;
  janitorResult!: Observable<JanitorReport[]>;
  janitorReports: JanitorReport[] = [];
  janitorSort = { column: 'age', ascending: false };
  announcement = '';
  exportIds = '';

  faSend = faPaperPlane;
  faInfoCircle = faInfoCircle;
  faSortUp = faSortUp;
  faSortDown = faSortDown;

  constructor(
    private api: AdminService
  ){
    this.connections = merge(
      this.refresh$,
      interval(60000)
    ).pipe(
      debounceTime(500),
      switchMap(() => api.listConnections())
    );

    this.capacity = merge(
      this.capacityRefresh$,
      interval(60000)
    ).pipe(
      debounceTime(500),
      switchMap(() => api.getCapacity().pipe(
        map((data): CapacityView => ({ data })),
        catchError((err: HttpErrorResponse) => {
          console.error('Hypervisor capacity read failed', err);
          return of<CapacityView>({ error: this.describeError(err) });
        })
      ))
    );
  }

  refreshCapacity(): void {
    this.capacityRefresh$.next(true);
  }

  describeError(err: HttpErrorResponse): string {
    if (!err?.status) {
      return 'The API could not be reached.';
    }
    if (err.status === 401 || err.status === 403) {
      return `Not authorized (HTTP ${err.status}).`;
    }
    return `The API returned HTTP ${err.status}.`;
  }

  percent(used: number, total: number): number {
    return total > 0 ? Math.round(used * 100 / total) : 0;
  }

  // Bar width and aria-valuenow stay within 0-100; vSphere CPU can exceed nominal (turbo).
  clamp(percent: number): number {
    return Math.min(100, Math.max(0, percent || 0));
  }

  // Bootstrap contextual class for a usage bar. Unavailable hosts get a neutral bar.
  level(percent: number, available = true): string {
    if (!available) {
      return 'bg-secondary';
    }
    return percent >= 90 ? 'bg-danger' : percent >= 75 ? 'bg-warning' : 'bg-success';
  }

  // Megabytes as GB, or TB at 1024 GB and above.
  size(mb: number): string {
    const gb = mb / 1024;
    if (gb >= 1024) {
      return `${(gb / 1024).toFixed(1)} TB`;
    }
    return `${gb.toFixed(gb >= 100 ? 0 : 1)} GB`;
  }

  providerName(provider: string): string {
    return ({ proxmox: 'Proxmox', vsphere: 'vSphere', mock: 'Mock' } as Record<string, string>)[provider] ?? provider;
  }

  ngOnInit(): void {
  }

  refresh(): void {
    this.refresh$.next(true);
  }

  announce(): void {
    this.api.createAnnouncement(this.announcement).subscribe(
      () => {
        this.announcement = '';
      }
    );
  }

  import(): void {
    this.importResult = this.api.import();
  }

  export(): void {
    const ids = this.exportIds.split(/[,\ ]/).map(v => +v);
    this.api.export(
      ids
    ).subscribe(() => this.exportIds = '');
  }

  trackById(i: number, item: CachedConnection): string {
    return item.id;
  }

  cleanup(): void {
    this.janitorResult = this.api.cleanup();
    this.janitorResult.subscribe(reports => {
      this.janitorReports = reports;
      this.sortJanitorReports();
    });
  }

  sortJanitor(column: string): void {
    if (this.janitorSort.column === column) {
      this.janitorSort.ascending = !this.janitorSort.ascending;
    } else {
      this.janitorSort.column = column;
      this.janitorSort.ascending = true;
    }
    this.sortJanitorReports();
  }

  private sortJanitorReports(): void {
    const column = this.janitorSort.column;
    const ascending = this.janitorSort.ascending;

    this.janitorReports.sort((a, b) => {
      let comparison = 0;

      switch (column) {
        case 'id':
          comparison = (a.id || '').localeCompare(b.id || '');
          break;
        case 'reason':
          comparison = (a.reason || '').localeCompare(b.reason || '');
          break;
        case 'name':
          comparison = (a.name || '').localeCompare(b.name || '');
          break;
        case 'age':
          comparison = new Date(a.age || 0).getTime() - new Date(b.age || 0).getTime();
          break;
        case 'owner':
          comparison = (a.ownerName || '').localeCompare(b.ownerName || '');
          break;
        case 'vmCount':
          comparison = (a.vmCount || 0) - (b.vmCount || 0);
          break;
      }

      return ascending ? comparison : -comparison;
    });
  }

  trackByReportId(index: number, item: JanitorReport): string {
    return item.id || index.toString();
  }
}
