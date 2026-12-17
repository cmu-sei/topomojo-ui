// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { Component, ElementRef, OnInit, ViewChild } from '@angular/core';
import {
  faUpload,
  faDownload,
  faTrash,
  faList,
  faSearch,
  faPlus,
  faMinus,
  faTimes,
  faFile,
  faFolder,
  faSortUp,
  faSortDown,
  faInfoCircle,
} from '@fortawesome/free-solid-svg-icons';
import { BehaviorSubject, interval, merge, Observable, of, Subject } from 'rxjs';
import { catchError, debounceTime, filter, switchMap, tap } from 'rxjs/operators';
import { Search, Workspace, WorkspaceSummary } from '../../api/gen/models';
import { WorkspaceService } from '../../api/workspace.service';
import { faStar as faStarSolid } from '@fortawesome/free-solid-svg-icons';
import { faStar as faStarRegular } from '@fortawesome/free-regular-svg-icons';

@Component({
    selector: 'app-workspace-browser',
    templateUrl: './workspace-browser.component.html',
    standalone: false
})
export class WorkspaceBrowserComponent implements OnInit {
  refresh$ = new BehaviorSubject<boolean>(true);
  source$: Observable<WorkspaceSummary[]>;
  source: WorkspaceSummary[] = [];
  selected$ = new BehaviorSubject<WorkspaceSummary[]>([]);
  selected: WorkspaceSummary[] = [];
  viewed: WorkspaceSummary | undefined = undefined;
  viewChange$ = new BehaviorSubject<WorkspaceSummary | undefined>(this.viewed);
  uploaded$: Observable<string[] | null>;
  upload$ = new Subject<File[]>();
  detail$: Observable<Workspace>;
  search: Search = { term: '', skip: 0, take: 100 };
  skip = 0;
  take = 100;
  count = 0;
  error_msg = "";
  showCreatePanel = false;
  faPlus = faPlus;
  faMinus = faMinus;
  faTrash = faTrash;
  faList = faList;
  faSearch = faSearch;
  faUpload = faUpload;
  faDownload = faDownload;
  faTimes = faTimes;
  faFile = faFile;
  faFolder = faFolder;
  faSortUp = faSortUp;
  faSortDown = faSortDown;
  faInfoCircle = faInfoCircle;
  isDownloading = false;
  selectDownloads = false;
  sortAscending = false;
  sortField: 'name' | 'created' | 'activity' = 'created';
  @ViewChild('zipInput') zipInput!: ElementRef<HTMLInputElement>;
  faStarSolid = faStarSolid;
  faStarRegular = faStarRegular;

  favorites = new Set<string>();

  constructor(private api: WorkspaceService) {
    this.source$ = merge(this.refresh$, interval(60000)).pipe(
      debounceTime(500),
      switchMap(() => this.api.list(this.search)),
      // tap(r => r.forEach(g => g.checked = !!this.selected.find(s => s.id === g.id))),
      tap((r) => (this.source = r)),
      tap((r) => (this.count = r.length)),
      tap(() => this.applySort()),
      tap(() => this.review())
    );

    this.uploaded$ = this.upload$.pipe(
      tap(() => (this.error_msg = '')),
      switchMap(f => api.uploadWorkspaces(f as File[]).pipe(
        catchError(e => {
          this.error_msg = e.error?.message || `Upload failed (HTTP ${e.status}).`;
          // Clears the results of an earlier upload.
          return of(null);
        })
      )),
      tap(r => { if (r) { this.refresh$.next(true); } })
    );

    this.detail$ = this.viewChange$.pipe(
      filter((g) => !!g),
      switchMap((g) => api.load(g?.id || ''))
    );
  }

  ngOnInit(): void {
    this.api.syncWorkspaceFavorites().subscribe();

    this.api.workspaceFavorites$.subscribe(set => {
      this.favorites = set;
      this.applySort();
      this.refresh$.next(true);
    });
  }

  isFavorite(id: string): boolean {
    return this.favorites.has(id);
  }

  toggleFavorite(id: string): void {
    const currentlyFav = this.isFavorite(id);

    currentlyFav ? this.favorites.delete(id) : this.favorites.add(id);
    this.applySort();

    const req$ = currentlyFav
      ? this.api.unfavoriteWorkspace(id)
      : this.api.favoriteWorkspace(id);

    req$.subscribe({
      error: () => {
        currentlyFav ? this.favorites.add(id) : this.favorites.delete(id);
        this.applySort();
      }
    });
  }


  refresh(): void {
    this.search.skip = this.skip;
    this.search.take = this.take;
    this.refresh$.next(true);
  }

  paged(s: number): void {
    this.skip = s;
    this.refresh();
  }

  termed(): void {
    this.skip = 0;
    this.refresh();
  }

  view(w: WorkspaceSummary): void {
    this.viewed = this.viewed !== w ? w : undefined;
    this.viewChange$.next(this.viewed);
  }

  review(): void {
    this.viewed = this.source.find((g) => g.id === this.viewed?.id);
  }

  delete(w: WorkspaceSummary): void {
    this.api.delete(w.id).subscribe({
      next: () => {
        if (this.viewed?.id === w.id) {
          this.viewed = undefined;
          this.viewChange$.next(this.viewed);
        }

        const found = this.source.find((f) => f.id === w.id);
        if (found) {
          this.source.splice(this.source.indexOf(found), 1);
        }
        this.refresh$.next(true);
      },
    });
  }

  update(w: Workspace): void {
    this.api.privilegedUpdate(w).subscribe();
  }

  trackById(index: number, g: WorkspaceSummary): string {
    return g.id;
  }

  select(event: any, workspace: WorkspaceSummary): void {
    if (event.target.checked) {
      this.selected.push(workspace);
      this.selected.sort((a, b) =>
        a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1
      );
    } else {
      const index = this.selected.findIndex((w) => w.id === workspace.id);
      if (index > -1) {
        this.selected.splice(index, 1);
      }
    }
  }

  isSelected(workspaceId: string): boolean {
    return this.selected.some((w) => w.id === workspaceId);
  }

  selectAll(event: any): void {
    if (event.target.checked) {
      this.source.forEach((w) => {
        if (!this.selected.some((s) => s.id === w.id)) {
          this.selected.push(w);
        }
      });
      this.selected.sort((a, b) =>
        a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1
      );
    } else {
      this.selected.length = 0;
    }
  }

  areAllSelected(): boolean {
    return this.selected.length === this.source.length;
  }

  download(): void {
    this.error_msg = "";
    this.isDownloading = true;
    const workspaceIds = this.selected.map((w) => w.id);
    this.api.downloadWorkspaces(workspaceIds).pipe(
      catchError(e => of(e))
    ).subscribe(data => this.local_download(data));
  }

  local_download(data: any, type: string = "application/zip"): void {
    this.isDownloading = false;
    if (data.statusText) {
      this.error_msg = data.statusText;
      return;
    }
    const blob = new Blob([data], {type});
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.download = this.getCurrentDateTime() + '-workspaces.zip';
    this.resetDownload();
    link.click();
  }

  resetDownload(): void {
    this.selected.length = 0;
    this.isDownloading = false;
    this.selectDownloads = false;
    this.count = 0;
    this.skip = 0;
    this.refresh$.next(true);
  }

  /**
   * Selects the file(s) to be uploaded. Called when file selection is changed
   */
  upload(e: any) {
    this.upload$.next(e.target.files);
    this.zipInput.nativeElement.value = ""
  }

  getCurrentDateTime(): string {
    const currentDate = new Date();
    const year = currentDate.getFullYear();
    const month = (currentDate.getMonth() + 1).toString().padStart(2, '0');
    const day = currentDate.getDate().toString().padStart(2, '0');
    const hours = currentDate.getHours().toString().padStart(2, '0');
    const minutes = currentDate.getMinutes().toString().padStart(2, '0');
    const seconds = currentDate.getSeconds().toString().padStart(2, '0');
    return `${year}${month}${day}${hours}${minutes}${seconds}`;
  }

  sortBy(field: 'name' | 'created' | 'activity'): void {
    if (this.sortField === field) {
      this.sortAscending = !this.sortAscending;
    } else {
      this.sortField = field;
      this.sortAscending = field === 'name';
    }
    this.applySort();
  }

  private applySort(): void {
    const dir = this.sortAscending ? 1 : -1;

    this.source.sort((a, b) => {
      const af = this.isFavorite(a.id) ? 1 : 0;
      const bf = this.isFavorite(b.id) ? 1 : 0;
      if (af !== bf) return bf - af;

      let av: any;
      let bv: any;

      if (this.sortField === 'name') {
        av = (a.name || '').toLowerCase();
        bv = (b.name || '').toLowerCase();
      } else if (this.sortField === 'activity') {
        av = new Date((a as any).lastActivity).getTime();
        bv = new Date((b as any).lastActivity).getTime();
      } else {
        av = new Date(a.whenCreated as any).getTime();
        bv = new Date(b.whenCreated as any).getTime();
      }

      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;

      return (a.id < b.id ? -1 : 1);
    });
  }
}
