// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { Component, OnInit } from '@angular/core';
import { faSearch, faSortUp, faSortDown, faInfoCircle } from '@fortawesome/free-solid-svg-icons';
import { BehaviorSubject, Observable, of } from 'rxjs';
import { catchError, debounceTime, switchMap, tap, map } from 'rxjs/operators';
import { Search, Vm, VmStateEnum } from '../../api/gen/models';
import { VmService } from '../../api/vm.service';

interface VmWithParsedGroup extends Vm {
  parsedGroup: { type: 'workspace' | 'gamespace' | 'orphaned', name: string, id: string };
}

@Component({
  selector: 'app-vm-browser',
  templateUrl: './vm-browser.component.html',
  styleUrls: ['./vm-browser.component.scss'],
  standalone: false
})
export class VmBrowserComponent implements OnInit {
  refresh$ = new BehaviorSubject<boolean>(true);
  source$: Observable<VmWithParsedGroup[]>;
  source: VmWithParsedGroup[] = [];
  search: Search = { term: '', take: 100 };
  loadFailed = false;

  faSearch = faSearch;
  faSortUp = faSortUp;
  faSortDown = faSortDown;
  faInfoCircle = faInfoCircle;
  VmStateEnum = VmStateEnum;

  sortAscending = true;
  sortField: 'name' | 'group' | 'state' | 'host' = 'name';

  constructor(private api: VmService) {
    this.source$ = this.refresh$.pipe(
      debounceTime(300),
      // Caught per load, so a failed load shows an empty list and the next search loads again.
      switchMap(() => this.api.list('').pipe(
        tap(() => this.loadFailed = false),
        catchError(() => {
          this.loadFailed = true;
          return of([] as Vm[]);
        })
      )),
      map(vms => this.filterVms(vms, this.search.term)),
      map(vms => vms.map(vm => ({
        ...vm,
        parsedGroup: this.parseGroupName(vm.groupName)
      }))),
      tap(r => {
        this.source = r;
        this.applySort();
      }),
      map(() => this.source)
    );
  }


  ngOnInit(): void {}

  private filterVms(vms: Vm[], termRaw: string): Vm[] {
    const term = (termRaw || '').trim().toLowerCase();
    if (!term) return [...vms];

    const matches = (value?: string | null) =>
      (value || '').toLowerCase().includes(term);

    return vms.filter(vm => {
      const hostShort = vm.host ? vm.host.split('.').shift() : '';
      return (
        matches(vm.name) ||
        matches(vm.groupName) ||
        matches(vm.host) ||
        matches(hostShort) ||
        matches(vm.id)
      );
    });
  }

  trackById(index: number, vm: VmWithParsedGroup): string {
    return vm.id || '';
  }

  parseGroupName(groupName?: string): { type: 'workspace' | 'gamespace' | 'orphaned', name: string, id: string } {
    if (!groupName) return { type: 'orphaned', name: 'Unknown', id: '' };

    const parts = groupName.split('#');
    if (parts.length !== 2) return { type: 'orphaned', name: groupName, id: '' };

    const [prefix, id] = parts;

    if (prefix === '__orphaned') {
      return { type: 'orphaned', name: 'Orphaned', id };
    }

    if (prefix.startsWith('workspace: ')) {
      return { type: 'workspace', name: prefix.substring(11), id };
    }

    if (prefix.startsWith('gamespace: ')) {
      return { type: 'gamespace', name: prefix.substring(11), id };
    }

    return { type: 'orphaned', name: prefix, id };
  }

  sortBy(field: 'name' | 'group' | 'state' | 'host'): void {
    if (this.sortField === field) {
      this.sortAscending = !this.sortAscending;
    } else {
      this.sortField = field;
      this.sortAscending = true;
    }
    this.applySort();
  }

  private applySort(): void {
    const dir = this.sortAscending ? 1 : -1;

    const hostShort = (vm: Vm) => (vm.host ? vm.host.split('.').shift() : '');

    const value = (vm: Vm) => {
      switch (this.sortField) {
        case 'group':
          return (vm.groupName || '').toLowerCase();
        case 'state':
          return (vm.state || '').toLowerCase();
        case 'host':
          return (hostShort(vm) || '').toLowerCase();
        default:
          return (vm.name || '').toLowerCase();
      }
    };

    this.source.sort((a, b) => {
      const av = value(a);
      const bv = value(b);
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return (a.id || '').localeCompare(b.id || '');
    });
  }

}
